-- =============================================================================
-- BesideMall Migration 0011: Supabase Storage Buckets & Payment Webhooks Schema
-- Idempotent migration (safe to re-run after 0010 in Supabase SQL Editor).
-- =============================================================================

-- 1. Storage Buckets (5 MB file cap, explicit MIME allowlists)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'product-media',
    'product-media',
    true,
    5242880,
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'video/mp4']
  ),
  (
    'payment-receipts',
    'payment-receipts',
    false,
    5242880,
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
  ),
  (
    'dispatch-proofs',
    'dispatch-proofs',
    false,
    5242880,
    ARRAY['image/jpeg', 'image/png', 'image/webp']
  ),
  (
    'kyc-documents',
    'kyc-documents',
    false,
    5242880,
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
  )
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 2. Storage Object RLS Policies
DROP POLICY IF EXISTS "Public read product media" ON storage.objects;
CREATE POLICY "Public read product media"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'product-media');

DROP POLICY IF EXISTS "Authenticated upload scoped BesideMall files" ON storage.objects;
CREATE POLICY "Authenticated upload scoped BesideMall files"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id IN ('product-media', 'payment-receipts', 'dispatch-proofs', 'kyc-documents')
    AND (storage.foldername(name))[1] IS NOT NULL
  );

DROP POLICY IF EXISTS "Staff or owner read private documents" ON storage.objects;
CREATE POLICY "Staff or owner read private documents"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id IN ('payment-receipts', 'dispatch-proofs', 'kyc-documents')
    AND (owner = (SELECT auth.uid()) OR private.is_staff())
  );

-- 3. Idempotent Payment Webhook Events (Paystack / Monnify replay protection)
CREATE TABLE IF NOT EXISTS public.payment_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL CHECK (provider IN ('paystack', 'monnify')),
  event_id TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  reference TEXT,
  amount_kobo BIGINT,
  status TEXT NOT NULL DEFAULT 'processed',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payment_webhooks_ref
  ON public.payment_webhook_events (reference, processed_at DESC);

ALTER TABLE public.payment_webhook_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff read payment webhook events" ON public.payment_webhook_events;
CREATE POLICY "Staff read payment webhook events"
  ON public.payment_webhook_events FOR SELECT
  TO authenticated
  USING (private.is_staff());
