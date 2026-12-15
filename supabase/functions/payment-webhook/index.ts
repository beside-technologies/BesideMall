import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

function timingSafeEqualHex(aHex: string, bHex: string): boolean {
  const a = aHex.trim().toLowerCase();
  const b = bHex.trim().toLowerCase();
  if (a.length === 0 || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyPaystackSignature(
  rawBody: string,
  signatureHeader: string,
  secretKey: string
): Promise<boolean> {
  if (!signatureHeader || !secretKey) return false;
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

  return timingSafeEqualHex(expectedHex, signatureHeader);
}

interface PaystackVerifyResponse {
  status?: boolean;
  data?: {
    status?: string;
    reference?: string;
    amount?: number;
    currency?: string;
    id?: number | string;
  };
}

async function verifyTransactionWithPaystack(
  reference: string,
  secretKey: string
): Promise<PaystackVerifyResponse['data'] | null> {
  const res = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(10_000),
    }
  );
  if (!res.ok) return null;
  const json = (await res.json()) as PaystackVerifyResponse;
  if (!json.status || !json.data) return null;
  return json.data;
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const paystackSecret = (Deno.env.get('PAYSTACK_SECRET_KEY') ?? '').trim();
    const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim();
    const supabaseServiceKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();

    if (!paystackSecret || !supabaseUrl || !supabaseServiceKey) {
      return new Response(
        JSON.stringify({ error: 'Payment webhook server environment is incomplete' }),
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
      data?: {
        id?: number | string;
        reference?: string;
        amount?: number;
        currency?: string;
        status?: string;
      };
    };

    const eventType = String(payload.event ?? 'unknown');
    const data = payload.data ?? {};
    const reference = String(data.reference ?? '').trim();
    const rawAmountKobo = Number(data.amount ?? 0);
    const eventId = `paystack:${String(data.id ?? reference || crypto.randomUUID())}:${eventType}`;

    let verifiedAmountKobo = Number.isInteger(rawAmountKobo) ? rawAmountKobo : 0;
    let verifiedCurrency = String(data.currency ?? '').toUpperCase();
    let verifiedGatewayStatus = String(data.status ?? '').toLowerCase();

    // For charge.success, verify directly with Paystack API before mutating any database state
    if (eventType === 'charge.success') {
      if (!reference || verifiedAmountKobo <= 0) {
        return new Response(JSON.stringify({ error: 'Missing reference or amount in charge.success' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const verified = await verifyTransactionWithPaystack(reference, paystackSecret);
      if (!verified) {
        return new Response(JSON.stringify({ error: 'Unable to verify transaction with Paystack' }), {
          status: 502,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const apiAmount = Number(verified.amount ?? 0);
      const apiCurrency = String(verified.currency ?? '').toUpperCase();
      const apiStatus = String(verified.status ?? '').toLowerCase();
      const apiRef = String(verified.reference ?? '').trim();

      if (
        apiStatus !== 'success' ||
        apiCurrency !== 'NGN' ||
        apiRef !== reference ||
        !Number.isInteger(apiAmount) ||
        apiAmount !== verifiedAmountKobo
      ) {
        return new Response(
          JSON.stringify({ error: 'Paystack verification mismatch on status, currency, reference, or amount' }),
          { status: 422, headers: { 'Content-Type': 'application/json' } }
        );
      }

      verifiedAmountKobo = apiAmount;
      verifiedCurrency = apiCurrency;
      verifiedGatewayStatus = apiStatus;
    }

    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    // Single transactional, idempotent database RPC (UNIQUE event_id + FOR UPDATE lock)
    const { data: rpcResult, error: rpcError } = await adminClient.rpc('apply_payment_webhook', {
      p_provider: 'paystack',
      p_event_id: eventId,
      p_event_type: eventType,
      p_reference: reference,
      p_amount_kobo: verifiedAmountKobo,
      p_currency: verifiedCurrency,
      p_gateway_status: verifiedGatewayStatus,
      p_payload: payload,
    });

    if (rpcError) {
      return new Response(JSON.stringify({ error: rpcError.message }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify(rpcResult ?? { ok: true, eventId }), {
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
