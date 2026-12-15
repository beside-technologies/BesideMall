import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

type TargetBucket = 'product-media' | 'payment-receipts' | 'dispatch-proofs' | 'kyc-documents';

interface SignRequest {
  bucket: TargetBucket;
  folder?: string;
}

const BUCKET_RULES: Record<
  TargetBucket,
  { allowedFormats: string; deliveryType: 'upload' | 'authenticated'; requiresRole: 'any' | 'vendor_or_staff' | 'vendor_rider_or_staff' }
> = {
  'product-media': {
    allowedFormats: 'jpg,jpeg,png,webp,mp4',
    deliveryType: 'upload',
    requiresRole: 'vendor_or_staff',
  },
  'payment-receipts': {
    allowedFormats: 'jpg,jpeg,png,webp,pdf',
    deliveryType: 'authenticated',
    requiresRole: 'any',
  },
  'dispatch-proofs': {
    allowedFormats: 'jpg,jpeg,png,webp',
    deliveryType: 'authenticated',
    requiresRole: 'vendor_rider_or_staff',
  },
  'kyc-documents': {
    allowedFormats: 'jpg,jpeg,png,webp,pdf',
    deliveryType: 'authenticated',
    requiresRole: 'any',
  },
};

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
    const rule = BUCKET_RULES[payload.bucket];
    if (!rule) {
      return new Response(JSON.stringify({ error: 'Invalid target folder bucket' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Role enforcement per bucket (S14: stop arbitrary users signing into product-media or dispatch-proofs)
    if (rule.requiresRole !== 'any') {
      const adminClient = createClient(supabaseUrl, supabaseServiceKey);
      const [{ data: staffRow }, { data: vendorRow }, { data: riderRow }] = await Promise.all([
        adminClient
          .from('staff')
          .select('is_active')
          .eq('user_id', user.id)
          .eq('is_active', true)
          .maybeSingle(),
        adminClient
          .from('vendors')
          .select('status')
          .eq('owner_user_id', user.id)
          .in('status', ['active', 'warning'])
          .maybeSingle(),
        rule.requiresRole === 'vendor_rider_or_staff'
          ? adminClient
              .from('delivery_agents')
              .select('status')
              .eq('user_id', user.id)
              .eq('status', 'active')
              .maybeSingle()
          : Promise.resolve({ data: null }),
      ]);

      const permitted =
        Boolean(staffRow) ||
        Boolean(vendorRow) ||
        (rule.requiresRole === 'vendor_rider_or_staff' && Boolean(riderRow));

      if (!permitted) {
        return new Response(
          JSON.stringify({ error: `Forbidden: insufficient role to upload to ${payload.bucket}` }),
          { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
    }

    // Always scope uploads strictly under caller's auth.uid()
    const cleanSubfolder = (payload.folder ?? '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
    const folder = cleanSubfolder
      ? `besidemall/${payload.bucket}/${user.id}/${cleanSubfolder}`
      : `besidemall/${payload.bucket}/${user.id}`;
    const timestamp = Math.floor(Date.now() / 1000);

    // Cloudinary requires signed params sorted alphabetically before appending api_secret
    const params: Record<string, string> = {
      allowed_formats: rule.allowedFormats,
      folder,
      timestamp: String(timestamp),
      type: rule.deliveryType,
    };
    const toSign =
      Object.keys(params)
        .sort()
        .map((k) => `${k}=${params[k]}`)
        .join('&') + apiSecret;
    const signature = await sha1Hex(toSign);

    return new Response(
      JSON.stringify({
        cloudName,
        apiKey,
        timestamp,
        folder,
        allowedFormats: rule.allowedFormats,
        deliveryType: rule.deliveryType,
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
