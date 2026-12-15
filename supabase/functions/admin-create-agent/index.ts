import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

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

function decodeJwtPayload(authHeader: string): Record<string, unknown> | null {
  try {
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(base64);
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

interface CreateAgentPayload {
  email: string;
  fullName: string;
  phone: string;
  agentType: 'in_house_rider' | 'freelance_rider' | 'courier_partner';
  vehicleType: 'bike' | 'car' | 'van' | 'interstate_bus';
  plateNumber?: string;
  assignedZoneCodes?: string[];
  guarantorName?: string;
  guarantorPhone?: string;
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

    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
      return new Response(JSON.stringify({ error: 'Supabase environment not configured' }), {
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
      data: { user: caller },
      error: authErr,
    } = await callerClient.auth.getUser();

    if (authErr || !caller) {
      return new Response(JSON.stringify({ error: 'Invalid session' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    // Enforce Owner or Ops Manager staff clearance + MFA (aal2)
    const [{ data: staffRow }, { data: rolesRows }] = await Promise.all([
      adminClient
        .from('staff')
        .select('is_active, mfa_enforced')
        .eq('user_id', caller.id)
        .maybeSingle(),
      adminClient.from('staff_roles').select('role').eq('user_id', caller.id),
    ]);

    const roles = (rolesRows ?? []).map((r: { role: string }) => r.role);
    const hasClearance = roles.includes('owner') || roles.includes('ops_manager');

    if (!staffRow?.is_active || !hasClearance) {
      return new Response(
        JSON.stringify({ error: 'Forbidden: Only Owner or Ops Manager can create Delivery Agents' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const jwtPayload = decodeJwtPayload(authHeader);
    if (staffRow.mfa_enforced && jwtPayload?.aal !== 'aal2') {
      return new Response(
        JSON.stringify({ error: 'MFA verification (aal2) is required to invite Delivery Agents' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const body = (await req.json()) as Partial<CreateAgentPayload>;
    const email = (body.email ?? '').trim().toLowerCase();
    const fullName = (body.fullName ?? '').trim();
    const phone = (body.phone ?? '').trim();
    const agentType = body.agentType ?? 'in_house_rider';
    const vehicleType = body.vehicleType ?? 'bike';
    const plateNumber = (body.plateNumber ?? '').trim().toUpperCase() || null;
    const assignedZoneCodes = Array.isArray(body.assignedZoneCodes) && body.assignedZoneCodes.length > 0
      ? body.assignedZoneCodes
      : ['ZONE_1_METRO'];

    if (!email || !email.includes('@') || !fullName || !phone) {
      return new Response(
        JSON.stringify({ error: 'Valid email, fullName, and phone are required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!['in_house_rider', 'freelance_rider', 'courier_partner'].includes(agentType)) {
      return new Response(JSON.stringify({ error: 'Invalid agentType' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!['bike', 'car', 'van', 'interstate_bus'].includes(vehicleType)) {
      return new Response(JSON.stringify({ error: 'Invalid vehicleType' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const siteUrl = (Deno.env.get('SITE_URL') ?? 'https://besidemall.com').replace(/\/$/, '');

    // Invite user via Supabase Auth Admin API (or reuse existing profile user_id)
    let targetUserId: string | null = null;
    let invited = false;

    const { data: existingProfile } = await adminClient
      .from('profiles')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    if (existingProfile?.id) {
      targetUserId = existingProfile.id;
    } else {
      const { data: inviteData, error: inviteError } =
        await adminClient.auth.admin.inviteUserByEmail(email, {
          redirectTo: `${siteUrl}/rider`,
          data: { full_name: fullName, role_intent: 'delivery_agent' },
        });

      if (inviteError || !inviteData?.user?.id) {
        return new Response(
          JSON.stringify({
            error: inviteError?.message ?? 'Unable to invite delivery agent via Supabase Auth',
          }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      targetUserId = inviteData.user.id;
      invited = true;
    }

    // Ensure profile row exists
    await adminClient.from('profiles').upsert(
      {
        id: targetUserId,
        email,
        full_name: fullName,
        phone,
      },
      { onConflict: 'id' }
    );

    // Create delivery_agents row strictly as pending_review (Ops flips to active after KYC check)
    const { data: agentRow, error: agentError } = await adminClient
      .from('delivery_agents')
      .insert({
        user_id: targetUserId,
        agent_type: agentType,
        full_name: fullName,
        phone,
        vehicle_type: vehicleType,
        plate_number: plateNumber,
        assigned_zone_codes: assignedZoneCodes,
        guarantor_name: (body.guarantorName ?? '').trim() || null,
        guarantor_phone: (body.guarantorPhone ?? '').trim() || null,
        status: 'pending_review',
        is_available: false,
        is_gift_eligible: false,
      })
      .select('id, status, full_name, vehicle_type, plate_number')
      .single();

    if (agentError) {
      return new Response(JSON.stringify({ error: agentError.message }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    await adminClient.from('audit_logs').insert({
      actor_user_id: caller.id,
      action: 'admin_create_delivery_agent',
      entity_type: 'delivery_agents',
      entity_id: String(agentRow.id),
      after_state: { email, vehicleType, agentType, assignedZoneCodes, invited },
      reason: 'Created via admin-create-agent Edge Function',
    });

    return new Response(
      JSON.stringify({
        ok: true,
        invited,
        agent: agentRow,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Unexpected server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
