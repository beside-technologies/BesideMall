import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

async function verifyPaystackSignature(
  rawBody: string,
  signatureHeader: string,
  secretKey: string
): Promise<boolean> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secretKey),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['sign']
  );
  const sigBuffer = await crypto.subtle.sign('HMAC', key, encoder.encode(rawBody));
  const expectedHex = Array.from(new Uint8Array(sigBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return expectedHex.toLowerCase() === signatureHeader.trim().toLowerCase();
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const paystackSecret = Deno.env.get('PAYSTACK_SECRET_KEY') ?? '';
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    if (!paystackSecret) {
      return new Response(
        JSON.stringify({ error: 'PAYSTACK_SECRET_KEY not configured on server' }),
        { status: 503, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const rawBody = await req.text();
    const signature = req.headers.get('x-paystack-signature') ?? '';
    const valid = await verifyPaystackSignature(rawBody, signature, paystackSecret);

    if (!valid) {
      return new Response(JSON.stringify({ error: 'Invalid Paystack HMAC signature' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const payload = JSON.parse(rawBody) as {
      event?: string;
      data?: { id?: number | string; reference?: string; amount?: number; status?: string };
    };

    const eventType = payload.event ?? 'unknown';
    const data = payload.data ?? {};
    const eventId = `paystack:${data.id ?? data.reference ?? crypto.randomUUID()}:${eventType}`;
    const reference = data.reference ?? '';
    const amountKobo = Number(data.amount ?? 0);

    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    // Idempotent check via payment_webhook_events unique event_id
    const { data: existing } = await adminClient
      .from('payment_webhook_events')
      .select('id')
      .eq('event_id', eventId)
      .maybeSingle();

    if (existing) {
      return new Response(JSON.stringify({ ok: true, deduplicated: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    await adminClient.from('payment_webhook_events').insert({
      provider: 'paystack',
      event_id: eventId,
      event_type: eventType,
      reference,
      amount_kobo: amountKobo,
      payload,
    });

    if (eventType === 'charge.success' && reference) {
      const { data: order } = await adminClient
        .from('orders')
        .select('id, paid_kobo, total_kobo, order_mode')
        .eq('payment_reference', reference)
        .maybeSingle();

      if (order) {
        const nextPaid = Number(order.paid_kobo ?? 0) + amountKobo;
        const nextStatus =
          nextPaid >= Number(order.total_kobo ?? 0)
            ? order.order_mode === 'group_buy'
              ? 'pool_waiting'
              : 'ready_for_prep'
            : 'deposit_paid';

        await adminClient
          .from('orders')
          .update({ paid_kobo: nextPaid, status: nextStatus, updated_at: new Date().toISOString() })
          .eq('id', order.id);

        await adminClient.from('audit_logs').insert({
          actor_user_id: null,
          action: 'paystack_webhook_settled',
          entity_type: 'orders',
          entity_id: String(order.id),
          reason: `Verified charge.success ${reference} (+${amountKobo} kobo)`,
        });
      }
    }

    return new Response(JSON.stringify({ ok: true, eventId }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Webhook processing failed' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
});
