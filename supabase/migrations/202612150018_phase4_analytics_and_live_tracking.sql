-- =============================================================================
-- BesideMall Migration 0018: Phase 4 — Role-Scoped Analytics Schema Functions,
-- Order Funnel, Vendor/Rider/Customer Analytics, Reorder & Live Order Tracking
-- Idempotent migration (runs cleanly on top of migrations 0001-0017).
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS analytics;
REVOKE ALL ON SCHEMA analytics FROM PUBLIC, anon, authenticated;

-- Composite performance indexes for dashboard aggregations (guide.md line 194)
CREATE INDEX IF NOT EXISTS idx_orders_buyer_created ON public.orders (buyer_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_items_product ON public.order_items (product_id, order_id);
CREATE INDEX IF NOT EXISTS idx_delivery_assignments_agent_created ON public.delivery_assignments (agent_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 1. ADMIN & OPS ANALYTICS (Staff-scoped, date-range filtered)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION analytics.admin_overview(
  p_from TIMESTAMPTZ,
  p_to TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_from TIMESTAMPTZ := COALESCE(p_from, now() - INTERVAL '30 days');
  v_to TIMESTAMPTZ := COALESCE(p_to, now() + INTERVAL '1 minute');
  v_kpis JSONB;
  v_funnel JSONB;
  v_daily JSONB;
  v_top_vendors JSONB;
  v_cat_health JSONB;
  v_queues JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL OR NOT (SELECT private.has_any_staff_role(ARRAY[
    'owner', 'ops_manager', 'finance_controller', 'finance_admin', 'vendor_manager', 'logistics_lead'
  ])) THEN
    RAISE EXCEPTION 'Forbidden: Admin analytics clearance required';
  END IF;

  -- Core KPIs strictly derived from live tables
  SELECT jsonb_build_object(
    'gmv_kobo', COALESCE(SUM(CASE WHEN o.status NOT IN ('awaiting_payment', 'awaiting_verification', 'cancelled', 'vendor_rejected') THEN o.total_kobo ELSE 0 END), 0)::BIGINT,
    'collected_kobo', COALESCE(SUM(o.paid_kobo), 0)::BIGINT,
    'total_orders', COUNT(*)::INT,
    'paid_orders', COUNT(*) FILTER (WHERE o.paid_kobo > 0)::INT,
    'delivered_orders', COUNT(*) FILTER (WHERE o.status IN ('delivered', 'completed'))::INT,
    'cancelled_orders', COUNT(*) FILTER (WHERE o.status IN ('cancelled', 'vendor_rejected', 'failed_delivery'))::INT,
    'disputed_orders', COUNT(*) FILTER (WHERE o.status = 'disputed')::INT,
    'commission_revenue_kobo', COALESCE((
      SELECT SUM(le.credit_kobo - le.debit_kobo)::BIGINT
      FROM public.ledger_entries le
      WHERE le.account_code = '4000_COMMISSION_REVENUE'
        AND le.created_at >= v_from AND le.created_at <= v_to
    ), 0)::BIGINT,
    'delivery_revenue_kobo', COALESCE((
      SELECT SUM(le.credit_kobo - le.debit_kobo)::BIGINT
      FROM public.ledger_entries le
      WHERE le.account_code = '4100_DELIVERY_REVENUE'
        AND le.created_at >= v_from AND le.created_at <= v_to
    ), 0)::BIGINT,
    'pending_vendor_payouts_kobo', COALESCE((SELECT SUM(net_kobo)::BIGINT FROM public.vendor_payouts WHERE status <> 'paid'), 0)::BIGINT,
    'pending_rider_payouts_kobo', COALESCE((SELECT SUM(net_kobo)::BIGINT FROM public.delivery_agent_payouts WHERE status <> 'paid'), 0)::BIGINT,
    'wallet_liability_kobo', COALESCE((SELECT SUM(delta_kobo)::BIGINT FROM public.wallet_ledger_entries), 0)::BIGINT,
    'unique_buyers', COUNT(DISTINCT o.buyer_user_id)::INT,
    'repeat_buyers', (
      SELECT COUNT(*)::INT FROM (
        SELECT buyer_user_id FROM public.orders
        WHERE created_at >= v_from AND created_at <= v_to
        GROUP BY buyer_user_id HAVING COUNT(*) >= 2
      ) rb
    ),
    'rejected_proofs', COALESCE((
      SELECT COUNT(*)::INT FROM public.payment_proofs
      WHERE status = 'rejected' AND created_at >= v_from AND created_at <= v_to
    ), 0)
  ) INTO v_kpis
  FROM public.orders o
  WHERE o.created_at >= v_from AND o.created_at <= v_to;

  -- Order Funnel
  SELECT jsonb_build_array(
    jsonb_build_object('stage', 'Placed', 'count', COUNT(*)::INT),
    jsonb_build_object('stage', 'Paid / Verified', 'count', COUNT(*) FILTER (WHERE paid_kobo > 0)::INT),
    jsonb_build_object('stage', 'Accepted', 'count', COUNT(*) FILTER (WHERE status IN ('vendor_accepted', 'preparing', 'ready_for_pickup', 'rider_assigned', 'picked_up', 'in_transit', 'delivered', 'completed'))::INT),
    jsonb_build_object('stage', 'Ready / Dispatched', 'count', COUNT(*) FILTER (WHERE status IN ('ready_for_pickup', 'rider_assigned', 'picked_up', 'in_transit', 'delivered', 'completed'))::INT),
    jsonb_build_object('stage', 'Delivered', 'count', COUNT(*) FILTER (WHERE status IN ('delivered', 'completed'))::INT)
  ) INTO v_funnel
  FROM public.orders
  WHERE created_at >= v_from AND created_at <= v_to;

  -- Daily GMV & Orders series
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'day', to_char(d.day, 'YYYY-MM-DD'),
        'orders', d.order_cnt,
        'gmv_kobo', d.gmv_kobo
      )
      ORDER BY d.day ASC
    ),
    '[]'::jsonb
  ) INTO v_daily
  FROM (
    SELECT
      date_trunc('day', o.created_at)::DATE AS day,
      COUNT(*)::INT AS order_cnt,
      COALESCE(SUM(CASE WHEN o.status NOT IN ('awaiting_payment', 'awaiting_verification', 'cancelled', 'vendor_rejected') THEN o.total_kobo ELSE 0 END), 0)::BIGINT AS gmv_kobo
    FROM public.orders o
    WHERE o.created_at >= v_from AND o.created_at <= v_to
    GROUP BY date_trunc('day', o.created_at)::DATE
  ) d;

  -- Vendor Leaderboard (Top 10 by GMV in range)
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'vendor_id', t.id,
        'business_name', t.business_name,
        'slug', t.slug,
        'overall_score', t.overall_score,
        'order_count', t.order_cnt,
        'gmv_kobo', t.gmv_kobo
      )
      ORDER BY t.gmv_kobo DESC, t.order_cnt DESC
    ),
    '[]'::jsonb
  ) INTO v_top_vendors
  FROM (
    SELECT
      v.id, v.business_name, v.slug, v.overall_score,
      COUNT(o.id)::INT AS order_cnt,
      COALESCE(SUM(CASE WHEN o.status NOT IN ('cancelled', 'vendor_rejected') THEN o.subtotal_kobo ELSE 0 END), 0)::BIGINT AS gmv_kobo
    FROM public.vendors v
    LEFT JOIN public.orders o ON o.vendor_id = v.id AND o.created_at >= v_from AND o.created_at <= v_to
    WHERE v.status = 'active'
    GROUP BY v.id
    ORDER BY gmv_kobo DESC, order_cnt DESC
    LIMIT 10
  ) t;

  -- Active Listings per Category
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'category_name', c.name,
        'live_listings', COALESCE(cnt.live_cnt, 0)
      )
      ORDER BY COALESCE(cnt.live_cnt, 0) DESC, c.name ASC
    ),
    '[]'::jsonb
  ) INTO v_cat_health
  FROM public.categories c
  LEFT JOIN (
    SELECT category_id, COUNT(*)::INT AS live_cnt
    FROM public.catalog_products_v
    GROUP BY category_id
  ) cnt ON cnt.category_id = c.id
  WHERE c.is_active = true;

  -- Live Ops Action Queue Counts
  SELECT jsonb_build_object(
    'pending_payment_proofs', (SELECT COUNT(*)::INT FROM public.payment_proofs WHERE status = 'pending'),
    'pending_products', (SELECT COUNT(*)::INT FROM public.products WHERE moderation_status = 'pending_approval'),
    'pending_onboarding', (SELECT COUNT(*)::INT FROM public.onboarding_applications WHERE status IN ('pending_review', 'needs_info')),
    'open_disputes', (SELECT COUNT(*)::INT FROM public.disputes WHERE status IN ('open', 'under_review')),
    'open_rider_queries', (SELECT COUNT(*)::INT FROM public.delivery_agent_queries WHERE status <> 'resolved'),
    'active_vendors', (SELECT COUNT(*)::INT FROM public.vendors WHERE status = 'active'),
    'active_riders', (SELECT COUNT(*)::INT FROM public.delivery_agents WHERE status = 'active')
  ) INTO v_queues;

  RETURN jsonb_build_object(
    'from', v_from,
    'to', v_to,
    'kpis', v_kpis,
    'funnel', v_funnel,
    'daily', v_daily,
    'top_vendors', v_top_vendors,
    'catalog_health', v_cat_health,
    'queues', v_queues
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. VENDOR ANALYTICS (Strictly scoped to signed-in vendor owner_user_id)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION analytics.vendor_overview(
  p_from TIMESTAMPTZ,
  p_to TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_vendor RECORD;
  v_from TIMESTAMPTZ := COALESCE(p_from, now() - INTERVAL '30 days');
  v_to TIMESTAMPTZ := COALESCE(p_to, now() + INTERVAL '1 minute');
  v_kpis JSONB;
  v_daily JSONB;
  v_top_products JSONB;
  v_low_stock JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT * INTO v_vendor FROM public.vendors WHERE owner_user_id = v_uid;
  IF v_vendor IS NULL THEN
    RAISE EXCEPTION 'No vendor storefront found for your account';
  END IF;

  SELECT jsonb_build_object(
    'gross_revenue_kobo', COALESCE(SUM(CASE WHEN o.status NOT IN ('awaiting_payment', 'awaiting_verification', 'cancelled', 'vendor_rejected') THEN o.subtotal_kobo ELSE 0 END), 0)::BIGINT,
    'total_orders', COUNT(*)::INT,
    'completed_orders', COUNT(*) FILTER (WHERE o.status IN ('delivered', 'completed'))::INT,
    'rejected_or_cancelled', COUNT(*) FILTER (WHERE o.status IN ('cancelled', 'vendor_rejected'))::INT,
    'avg_basket_kobo', COALESCE(
      pg_catalog.round(AVG(o.subtotal_kobo) FILTER (WHERE o.status NOT IN ('cancelled', 'vendor_rejected')))::BIGINT,
      0
    ),
    'unique_customers', COUNT(DISTINCT o.buyer_user_id)::INT,
    'repeat_customers', (
      SELECT COUNT(*)::INT FROM (
        SELECT buyer_user_id FROM public.orders
        WHERE vendor_id = v_vendor.id AND created_at >= v_from AND created_at <= v_to
        GROUP BY buyer_user_id HAVING COUNT(*) >= 2
      ) rc
    ),
    'commission_paid_kobo', COALESCE((SELECT SUM(commission_kobo)::BIGINT FROM public.vendor_payouts WHERE vendor_id = v_vendor.id), 0)::BIGINT,
    'pending_payout_kobo', COALESCE((SELECT SUM(net_kobo)::BIGINT FROM public.vendor_payouts WHERE vendor_id = v_vendor.id AND status <> 'paid'), 0)::BIGINT,
    'paid_payout_kobo', COALESCE((SELECT SUM(net_kobo)::BIGINT FROM public.vendor_payouts WHERE vendor_id = v_vendor.id AND status = 'paid'), 0)::BIGINT
  ) INTO v_kpis
  FROM public.orders o
  WHERE o.vendor_id = v_vendor.id AND o.created_at >= v_from AND o.created_at <= v_to;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object('day', to_char(d.day, 'YYYY-MM-DD'), 'orders', d.cnt, 'revenue_kobo', d.rev)
      ORDER BY d.day ASC
    ), '[]'::jsonb
  ) INTO v_daily
  FROM (
    SELECT
      date_trunc('day', o.created_at)::DATE AS day,
      COUNT(*)::INT AS cnt,
      COALESCE(SUM(CASE WHEN o.status NOT IN ('awaiting_payment', 'awaiting_verification', 'cancelled', 'vendor_rejected') THEN o.subtotal_kobo ELSE 0 END), 0)::BIGINT AS rev
    FROM public.orders o
    WHERE o.vendor_id = v_vendor.id AND o.created_at >= v_from AND o.created_at <= v_to
    GROUP BY date_trunc('day', o.created_at)::DATE
  ) d;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object('product_id', tp.product_id, 'title', tp.title, 'units_sold', tp.units, 'revenue_kobo', tp.rev)
      ORDER BY tp.rev DESC
    ), '[]'::jsonb
  ) INTO v_top_products
  FROM (
    SELECT
      oi.product_id,
      MAX(oi.title_snapshot) AS title,
      SUM(oi.qty)::INT AS units,
      SUM(oi.line_total_kobo)::BIGINT AS rev
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    WHERE o.vendor_id = v_vendor.id
      AND o.status NOT IN ('cancelled', 'vendor_rejected')
      AND o.created_at >= v_from AND o.created_at <= v_to
    GROUP BY oi.product_id
    ORDER BY rev DESC
    LIMIT 10
  ) tp;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'variant_id', pv.id,
        'product_title', p.title,
        'label', pv.label,
        'available_stock', GREATEST(0, pv.stock_qty - pv.reserved_qty)
      )
      ORDER BY GREATEST(0, pv.stock_qty - pv.reserved_qty) ASC
    ), '[]'::jsonb
  ) INTO v_low_stock
  FROM public.product_variants pv
  JOIN public.products p ON p.id = pv.product_id
  WHERE p.vendor_id = v_vendor.id
    AND pv.is_active = true
    AND GREATEST(0, pv.stock_qty - pv.reserved_qty) <= 5;

  RETURN jsonb_build_object(
    'vendor_id', v_vendor.id,
    'business_name', v_vendor.business_name,
    'from', v_from,
    'to', v_to,
    'kpis', v_kpis,
    'daily', v_daily,
    'top_products', v_top_products,
    'low_stock', v_low_stock
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. RIDER ANALYTICS (Strictly scoped to signed-in delivery agent)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION analytics.rider_overview(
  p_from TIMESTAMPTZ,
  p_to TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_agent RECORD;
  v_from TIMESTAMPTZ := COALESCE(p_from, now() - INTERVAL '30 days');
  v_to TIMESTAMPTZ := COALESCE(p_to, now() + INTERVAL '1 minute');
  v_kpis JSONB;
  v_daily JSONB;
  v_offers_total INT;
  v_offers_accepted INT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT * INTO v_agent FROM public.delivery_agents WHERE user_id = v_uid;
  IF v_agent IS NULL THEN
    RAISE EXCEPTION 'No delivery agent profile found for your account';
  END IF;

  SELECT
    COUNT(*)::INT,
    COUNT(*) FILTER (WHERE status = 'accepted')::INT
  INTO v_offers_total, v_offers_accepted
  FROM public.dispatch_offers
  WHERE agent_id = v_agent.id AND created_at >= v_from AND created_at <= v_to;

  SELECT jsonb_build_object(
    'earnings_period_kobo', COALESCE(SUM(CASE WHEN da.status = 'delivered' THEN da.trip_pay_kobo ELSE 0 END), 0)::BIGINT,
    'earnings_today_kobo', COALESCE(SUM(CASE WHEN da.status = 'delivered' AND da.delivered_at >= date_trunc('day', now()) THEN da.trip_pay_kobo ELSE 0 END), 0)::BIGINT,
    'trips_completed', COUNT(*) FILTER (WHERE da.status = 'delivered')::INT,
    'acceptance_rate_pct', CASE WHEN v_offers_total > 0 THEN pg_catalog.round((v_offers_accepted::NUMERIC / v_offers_total) * 100.0, 1) ELSE 100.0 END,
    'on_time_rate_pct', v_agent.on_time_rate_pct,
    'pod_compliance_pct', v_agent.pod_compliance_pct,
    'overall_score', v_agent.overall_score,
    'active_strikes', v_agent.active_strikes,
    'fines_total_kobo', COALESCE((SELECT SUM(fine_kobo)::BIGINT FROM public.delivery_agent_queries WHERE agent_id = v_agent.id AND status = 'resolved'), 0)::BIGINT,
    'pending_payout_kobo', COALESCE((SELECT SUM(net_kobo)::BIGINT FROM public.delivery_agent_payouts WHERE agent_id = v_agent.id AND status <> 'paid'), 0)::BIGINT,
    'paid_payout_kobo', COALESCE((SELECT SUM(net_kobo)::BIGINT FROM public.delivery_agent_payouts WHERE agent_id = v_agent.id AND status = 'paid'), 0)::BIGINT
  ) INTO v_kpis
  FROM public.delivery_assignments da
  WHERE da.agent_id = v_agent.id AND da.created_at >= v_from AND da.created_at <= v_to;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object('day', to_char(d.day, 'YYYY-MM-DD'), 'trips', d.trips, 'earnings_kobo', d.earn)
      ORDER BY d.day ASC
    ), '[]'::jsonb
  ) INTO v_daily
  FROM (
    SELECT
      date_trunc('day', COALESCE(da.delivered_at, da.created_at))::DATE AS day,
      COUNT(*) FILTER (WHERE da.status = 'delivered')::INT AS trips,
      COALESCE(SUM(CASE WHEN da.status = 'delivered' THEN da.trip_pay_kobo ELSE 0 END), 0)::BIGINT AS earn
    FROM public.delivery_assignments da
    WHERE da.agent_id = v_agent.id AND da.created_at >= v_from AND da.created_at <= v_to
    GROUP BY date_trunc('day', COALESCE(da.delivered_at, da.created_at))::DATE
  ) d;

  RETURN jsonb_build_object(
    'agent_id', v_agent.id,
    'full_name', v_agent.full_name,
    'from', v_from,
    'to', v_to,
    'kpis', v_kpis,
    'daily', v_daily
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. CUSTOMER ANALYTICS, REORDER & ACTIVE LIVE ORDER GPS TRACKING
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION analytics.customer_overview()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_summary JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT jsonb_build_object(
    'spend_this_month_kobo', COALESCE(SUM(CASE WHEN created_at >= date_trunc('month', now()) AND paid_kobo > 0 THEN paid_kobo ELSE 0 END), 0)::BIGINT,
    'lifetime_spend_kobo', COALESCE(SUM(paid_kobo), 0)::BIGINT,
    'total_orders', COUNT(*)::INT,
    'delivered_orders', COUNT(*) FILTER (WHERE status IN ('delivered', 'completed'))::INT,
    'active_orders', COUNT(*) FILTER (WHERE status NOT IN ('delivered', 'completed', 'cancelled', 'vendor_rejected', 'refunded', 'refunded_wallet'))::INT
  ) INTO v_summary
  FROM public.orders
  WHERE buyer_user_id = v_uid;

  RETURN v_summary;
END;
$$;

-- Thin public RPC wrappers for PostgREST
CREATE OR REPLACE FUNCTION public.get_admin_analytics(
  p_from TIMESTAMPTZ DEFAULT (now() - INTERVAL '30 days'),
  p_to TIMESTAMPTZ DEFAULT now()
)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT analytics.admin_overview(p_from, p_to);
$$;

CREATE OR REPLACE FUNCTION public.get_vendor_analytics(
  p_from TIMESTAMPTZ DEFAULT (now() - INTERVAL '30 days'),
  p_to TIMESTAMPTZ DEFAULT now()
)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT analytics.vendor_overview(p_from, p_to);
$$;

CREATE OR REPLACE FUNCTION public.get_rider_analytics(
  p_from TIMESTAMPTZ DEFAULT (now() - INTERVAL '30 days'),
  p_to TIMESTAMPTZ DEFAULT now()
)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT analytics.rider_overview(p_from, p_to);
$$;

CREATE OR REPLACE FUNCTION public.get_customer_analytics()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT analytics.customer_overview();
$$;

-- Buyer Live Order GPS Tracking RPC (returns coordinates ONLY while active in-transit!)
CREATE OR REPLACE FUNCTION public.get_order_live_tracking(p_order_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_row RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT
    o.id AS order_id,
    o.order_number,
    o.status AS order_status,
    o.buyer_user_id,
    da.id AS assignment_id,
    da.status AS assignment_status,
    da.last_lat,
    da.last_lng,
    da.last_ping_at,
    ag.full_name AS rider_full_name,
    ag.vehicle_type,
    ag.plate_number
  INTO v_row
  FROM public.orders o
  LEFT JOIN public.delivery_assignments da ON da.order_id = o.id
  LEFT JOIN public.delivery_agents ag ON ag.id = da.agent_id
  WHERE o.id = p_order_id;

  IF v_row IS NULL THEN RAISE EXCEPTION 'Order not found'; END IF;

  IF v_row.buyer_user_id IS DISTINCT FROM v_uid
     AND NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead', 'support_agent'])) THEN
    RAISE EXCEPTION 'Forbidden: you do not own this order';
  END IF;

  IF v_row.order_status NOT IN ('rider_assigned', 'picked_up', 'in_transit') THEN
    RETURN jsonb_build_object(
      'active', false,
      'order_status', v_row.order_status,
      'last_lat', NULL,
      'last_lng', NULL,
      'last_ping_at', NULL
    );
  END IF;

  RETURN jsonb_build_object(
    'active', true,
    'order_status', v_row.order_status,
    'assignment_status', v_row.assignment_status,
    'rider_first_name', pg_catalog.split_part(COALESCE(v_row.rider_full_name, 'Rider'), ' ', 1),
    'vehicle_type', v_row.vehicle_type,
    'plate_number', v_row.plate_number,
    'last_lat', v_row.last_lat,
    'last_lng', v_row.last_lng,
    'last_ping_at', v_row.last_ping_at
  );
END;
$$;

-- One-click Customer Reorder lookup (returns live available variants & current DB prices)
CREATE OR REPLACE FUNCTION public.get_reorder_items(p_order_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_items JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  IF NOT EXISTS (SELECT 1 FROM public.orders WHERE id = p_order_id AND buyer_user_id = v_uid) THEN
    RAISE EXCEPTION 'Order not found for your account';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'product_id', p.id,
        'variant_id', pv.id,
        'title', p.title,
        'variant_label', pv.label,
        'qty', oi.qty,
        'unit_price_kobo', (p.solo_price_kobo + pv.price_delta_kobo),
        'weight_grams', pv.weight_grams,
        'available_stock', GREATEST(0, pv.stock_qty - pv.reserved_qty)
      )
    ), '[]'::jsonb
  ) INTO v_items
  FROM public.order_items oi
  JOIN public.product_variants pv ON pv.id = oi.variant_id AND pv.is_active = true
  JOIN public.products p ON p.id = pv.product_id AND p.is_published = true AND p.moderation_status = 'active'
  JOIN public.vendors v ON v.id = p.vendor_id AND v.status = 'active'
  WHERE oi.order_id = p_order_id
    AND GREATEST(0, pv.stock_qty - pv.reserved_qty) > 0;

  RETURN v_items;
END;
$$;

-- Explicit Least-Privilege Function Grants
REVOKE ALL ON FUNCTION analytics.admin_overview(TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION analytics.vendor_overview(TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION analytics.rider_overview(TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION analytics.customer_overview() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.get_admin_analytics(TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_vendor_analytics(TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_rider_analytics(TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_customer_analytics() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_order_live_tracking(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_reorder_items(UUID) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.get_admin_analytics(TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_vendor_analytics(TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_rider_analytics(TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_customer_analytics() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_order_live_tracking(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_reorder_items(UUID) TO authenticated;
