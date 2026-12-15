import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

interface DownloadSignRequest {
  publicId: string;
  resourceType?: 'image' | 'raw' | 'video';
}

const ALLOWED_PRODUCTION_ORIGINS = [
  'https://besidemall.com',
  'https://www.besidemall.com',
];

const LOCAL_DEV_ORIGINS = [
  'http://localhost:3000',
  'http://localhost:5173',
  'http://127.0.0.1:4173',
];

function getCorsHeaders(origin: string | null): Record<string, string> {
  const siteUrl = (Deno.env.get('SITE_URL') ?? '').trim();
  const allowLocal = Deno.env.get('ALLOW_LOCAL_DEV_ORIGINS') === 'true';
  const allowed = [
    ...ALLOWED_PRODUCTION_ORIGINS,
    ...(siteUrl ? [siteUrl] : []),
    ...(allowLocal ? LOCAL_DEV_ORIGINS : []),
  ];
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
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const cloudName = Deno.env.get('CLOUDINARY_CLOUD_NAME') ?? '';
    const apiKey = Deno.env.get('CLOUDINARY_API_KEY') ?? '';
    const apiSecret = Deno.env.get('CLOUDINARY_API_SECRET') ?? '';

    if (!cloudName || !apiKey || !apiSecret) {
      return new Response(JSON.stringify({ error: 'Cloudinary secrets not configured' }), {
        status: 503,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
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

    const payload = (await req.json()) as DownloadSignRequest;
    const publicId = (payload.publicId ?? '').trim();
    if (!publicId || !publicId.startsWith('besidemall/') || publicId.includes('..')) {
      return new Response(JSON.stringify({ error: 'Valid BesideMall publicId required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const adminClient = createClient(supabaseUrl, supabaseServiceKey);
    const { data: staffRow } = await adminClient
      .from('staff')
      .select('is_active')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .maybeSingle();

    const isOwnerOfPath = publicId.includes(`/${user.id}/`);

    if (!staffRow && !isOwnerOfPath) {
      return new Response(
        JSON.stringify({ error: 'Forbidden: staff clearance or document ownership required' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const resourceType = payload.resourceType ?? 'image';
    if (!['image', 'raw', 'video'].includes(resourceType)) {
      return new Response(JSON.stringify({ error: 'Invalid resourceType' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const expiresAt = timestamp + 300; // 5-minute short-lived signed download URL

    const toSign = `expires_at=${expiresAt}&public_id=${publicId}&timestamp=${timestamp}&type=authenticated${apiSecret}`;
    const signature = await sha1Hex(toSign);

    const downloadUrl =
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${resourceType}/download` +
      `?api_key=${encodeURIComponent(apiKey)}` +
      `&expires_at=${expiresAt}` +
      `&public_id=${encodeURIComponent(publicId)}` +
      `&signature=${signature}` +
      `&timestamp=${timestamp}` +
      `&type=authenticated`;

    return new Response(
      JSON.stringify({
        downloadUrl,
        expiresAt,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Signed download error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
