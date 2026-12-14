import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

interface SignRequest {
  bucket: 'product-media' | 'payment-receipts' | 'dispatch-proofs' | 'kyc-documents';
  folder?: string;
}

const ALLOWED_BUCKETS = new Set([
  'product-media',
  'payment-receipts',
  'dispatch-proofs',
  'kyc-documents',
]);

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

async function sha1Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-1', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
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
    const cloudName = Deno.env.get('CLOUDINARY_CLOUD_NAME') ?? '';
    const apiKey = Deno.env.get('CLOUDINARY_API_KEY') ?? '';
    const apiSecret = Deno.env.get('CLOUDINARY_API_SECRET') ?? '';

    if (!cloudName || !apiKey || !apiSecret) {
      return new Response(
        JSON.stringify({ error: 'Cloudinary server secrets are not configured' }),
        { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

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
      return new Response(JSON.stringify({ error: 'Invalid session' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const payload = (await req.json()) as SignRequest;
    if (!ALLOWED_BUCKETS.has(payload.bucket)) {
      return new Response(JSON.stringify({ error: 'Invalid target folder bucket' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const cleanSubfolder = (payload.folder ?? 'uploads').replace(/[^a-zA-Z0-9_-]/g, '');
    const folder = `besidemall/${payload.bucket}/${cleanSubfolder || 'uploads'}`;
    const timestamp = Math.floor(Date.now() / 1000);

    // Cloudinary signatures require parameters sorted alphabetically before appending api_secret
    const toSign = `folder=${folder}&timestamp=${timestamp}${apiSecret}`;
    const signature = await sha1Hex(toSign);

    return new Response(
      JSON.stringify({
        cloudName,
        apiKey,
        timestamp,
        folder,
        signature,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Cloudinary signing error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
