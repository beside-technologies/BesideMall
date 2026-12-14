import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

interface VerifyKycRequest {
  accountNumber: string;
  bankCode?: string;
  cacOrNinRef?: string;
}

const DEFAULT_ALLOWED_ORIGINS = [
  'https://besidemall.com',
  'https://www.besidemall.com',
  'http://localhost:5173',
  'http://127.0.0.1:4173',
];

function getCorsHeaders(origin: string | null): Record<string, string> {
  const siteUrl = Deno.env.get('SITE_URL');
  const allowed = siteUrl ? [...DEFAULT_ALLOWED_ORIGINS, siteUrl] : DEFAULT_ALLOWED_ORIGINS;
  const resolved = origin && allowed.includes(origin) ? origin : allowed[0];

  return {
    'Access-Control-Allow-Origin': resolved,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req.headers.get('Origin'));

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const paystackSecret = Deno.env.get('PAYSTACK_SECRET_KEY') ?? '';

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Authentication required' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const callerClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: authError,
    } = await callerClient.auth.getUser();

    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Invalid caller session' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = (await req.json()) as VerifyKycRequest;
    const cleanNuban = (body.accountNumber ?? '').replace(/\D/g, '');
    if (cleanNuban.length !== 10) {
      return new Response(JSON.stringify({ error: 'A valid 10-digit NUBAN is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!paystackSecret || !body.bankCode) {
      return new Response(
        JSON.stringify({
          verified: false,
          mode: 'manual_review',
          note: 'Set PAYSTACK_SECRET_KEY & bankCode to enable automated NUBAN name enquiry.',
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const res = await fetch(
      `https://api.paystack.co/bank/resolve?account_number=${encodeURIComponent(
        cleanNuban
      )}&bank_code=${encodeURIComponent(body.bankCode)}`,
      {
        headers: { Authorization: `Bearer ${paystackSecret}` },
      }
    );
    const json = await res.json();

    if (!res.ok || !json?.status) {
      return new Response(
        JSON.stringify({ verified: false, error: json?.message ?? 'NUBAN lookup failed' }),
        { status: 422, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        verified: true,
        accountName: json.data?.account_name ?? '',
        accountNumber: json.data?.account_number ?? cleanNuban,
        cacOrNinRef: body.cacOrNinRef ?? null,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Verification error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
