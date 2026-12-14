-- =============================================================================
-- BesideMall Migration 0006: Admin CRM Messaging, Support Threads & Email Marketing
-- Idempotent migration (safe to re-run in Supabase SQL Editor).
-- =============================================================================

-- 1. Platform Notifications (Admin -> Client / Vendor / Rider / All)
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  audience_role TEXT NOT NULL CHECK (audience_role IN ('all', 'client', 'vendor', 'rider', 'direct')),
  channel TEXT NOT NULL DEFAULT 'in_app' CHECK (channel IN ('in_app', 'email', 'both')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  action_url TEXT,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  is_read BOOLEAN NOT NULL DEFAULT false,
  sent_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created
  ON public.notifications (recipient_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_audience_created
  ON public.notifications (audience_role, created_at DESC);

-- 2. Two-Way CRM Support Threads & Messages
CREATE TABLE IF NOT EXISTS public.support_threads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  participant_role TEXT NOT NULL CHECK (participant_role IN ('client', 'vendor', 'rider')),
  participant_name TEXT NOT NULL,
  subject TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general' CHECK (category IN ('general', 'order', 'payment', 'logistics', 'catalog')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'pending_reply', 'resolved')),
  assigned_staff_id UUID REFERENCES public.profiles(id),
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.support_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id UUID NOT NULL REFERENCES public.support_threads(id) ON DELETE CASCADE,
  sender_user_id UUID REFERENCES public.profiles(id),
  sender_role TEXT NOT NULL CHECK (sender_role IN ('admin', 'client', 'vendor', 'rider')),
  sender_name TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_threads_status_last
  ON public.support_threads (status, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_messages_thread_created
  ON public.support_messages (thread_id, created_at ASC);

-- 3. Email Marketing Subscribers & Resend Broadcast Campaigns
CREATE TABLE IF NOT EXISTS public.marketing_subscribers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT,
  segment TEXT NOT NULL DEFAULT 'all_clients'
    CHECK (segment IN ('all_clients', 'vip_buyers', 'lock_and_pay_active', 'group_organizers', 'vendors', 'riders')),
  state TEXT,
  is_subscribed BOOLEAN NOT NULL DEFAULT true,
  unsubscribed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.marketing_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  subject TEXT NOT NULL,
  preview_text TEXT,
  segment TEXT NOT NULL
    CHECK (segment IN ('all_clients', 'vip_buyers', 'lock_and_pay_active', 'group_organizers', 'vendors', 'riders')),
  html_body TEXT NOT NULL,
  cta_label TEXT,
  cta_url TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'sent', 'failed')),
  recipient_count INT NOT NULL DEFAULT 0 CHECK (recipient_count >= 0),
  delivered_count INT NOT NULL DEFAULT 0 CHECK (delivered_count >= 0),
  resend_batch_id TEXT,
  scheduled_for TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_marketing_subscribers_segment_active
  ON public.marketing_subscribers (segment, is_subscribed);
CREATE INDEX IF NOT EXISTS idx_marketing_campaigns_status_created
  ON public.marketing_campaigns (status, created_at DESC);

-- 4. Enable Row-Level Security
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_subscribers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_campaigns ENABLE ROW LEVEL SECURITY;

-- 5. Least-Privilege RLS Policies
DROP POLICY IF EXISTS "Users view own or role notifications" ON public.notifications;
CREATE POLICY "Users view own or role notifications"
  ON public.notifications FOR SELECT
  TO authenticated
  USING (
    private.is_staff()
    OR recipient_user_id = (SELECT auth.uid())
    OR audience_role = 'all'
    OR (audience_role = 'client' AND NOT EXISTS (
      SELECT 1 FROM public.vendors v WHERE v.owner_user_id = (SELECT auth.uid())
    ))
    OR (audience_role = 'vendor' AND EXISTS (
      SELECT 1 FROM public.vendors v WHERE v.owner_user_id = (SELECT auth.uid())
    ))
    OR (audience_role = 'rider' AND EXISTS (
      SELECT 1 FROM public.delivery_agents d WHERE d.user_id = (SELECT auth.uid())
    ))
  );

DROP POLICY IF EXISTS "Users mark own notifications read" ON public.notifications;
CREATE POLICY "Users mark own notifications read"
  ON public.notifications FOR UPDATE
  TO authenticated
  USING (recipient_user_id = (SELECT auth.uid()) OR private.is_staff())
  WITH CHECK (recipient_user_id = (SELECT auth.uid()) OR private.is_staff());

DROP POLICY IF EXISTS "Staff manage all notifications" ON public.notifications;
CREATE POLICY "Staff manage all notifications"
  ON public.notifications FOR ALL
  TO authenticated
  USING (private.is_staff())
  WITH CHECK (private.is_staff());

DROP POLICY IF EXISTS "Participants view own support threads" ON public.support_threads;
CREATE POLICY "Participants view own support threads"
  ON public.support_threads FOR SELECT
  TO authenticated
  USING (participant_user_id = (SELECT auth.uid()) OR private.is_staff());

DROP POLICY IF EXISTS "Participants create support threads" ON public.support_threads;
CREATE POLICY "Participants create support threads"
  ON public.support_threads FOR INSERT
  TO authenticated
  WITH CHECK (participant_user_id = (SELECT auth.uid()) OR private.is_staff());

DROP POLICY IF EXISTS "Staff update support threads" ON public.support_threads;
CREATE POLICY "Staff update support threads"
  ON public.support_threads FOR UPDATE
  TO authenticated
  USING (private.is_staff())
  WITH CHECK (private.is_staff());

DROP POLICY IF EXISTS "Thread participants view messages" ON public.support_messages;
CREATE POLICY "Thread participants view messages"
  ON public.support_messages FOR SELECT
  TO authenticated
  USING (
    private.is_staff()
    OR EXISTS (
      SELECT 1 FROM public.support_threads st
      WHERE st.id = thread_id
        AND st.participant_user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "Thread participants post messages" ON public.support_messages;
CREATE POLICY "Thread participants post messages"
  ON public.support_messages FOR INSERT
  TO authenticated
  WITH CHECK (
    private.is_staff()
    OR EXISTS (
      SELECT 1 FROM public.support_threads st
      WHERE st.id = thread_id
        AND st.participant_user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "Staff manage marketing subscribers" ON public.marketing_subscribers;
CREATE POLICY "Staff manage marketing subscribers"
  ON public.marketing_subscribers FOR ALL
  TO authenticated
  USING (private.is_staff())
  WITH CHECK (private.is_staff());

DROP POLICY IF EXISTS "Users manage own subscription" ON public.marketing_subscribers;
CREATE POLICY "Users manage own subscription"
  ON public.marketing_subscribers FOR ALL
  TO authenticated
  USING (profile_id = (SELECT auth.uid()))
  WITH CHECK (profile_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Staff manage marketing campaigns" ON public.marketing_campaigns;
CREATE POLICY "Staff manage marketing campaigns"
  ON public.marketing_campaigns FOR ALL
  TO authenticated
  USING (private.is_staff())
  WITH CHECK (private.is_staff());
