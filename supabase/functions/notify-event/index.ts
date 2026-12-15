import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

interface NotifyEventRequest {
  eventType:
    | 'order_created'
    | 'payment_verified'
    | 'onboarding_reviewed'
    | 'credit_updated';
  toEmail: string;
  recipientName?: string;
  subject?: string;
  headline?: string;
  body: string;
  ctaLabel?: string;
  ctaUrl?: string;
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

const ALLOWED_CTA_HOSTS = new Set(['besidemall.com', 'www.besidemall.com']);

const EVENT_TEMPLATES: Record<
  NotifyEventRequest['eventType'],
  { subjectPrefix: string; defaultHeadline: string; badge: string }
> = {
  order_created: {
    subjectPrefix: 'BesideMall Order Confirmation',
    defaultHeadline: 'Your BesideMall order has been received',
    badge: 'Order Confirmation',
  },
  payment_verified: {
    subjectPrefix: 'BesideMall Payment Verified',
    defaultHeadline: 'Your payment has been verified',
    badge: 'Payment Update',
  },
  onboarding_reviewed: {
    subjectPrefix: 'BesideMall Onboarding Update',
    defaultHeadline: 'Your BesideMall onboarding status changed',
    badge: 'Partner Onboarding',
  },
  credit_updated: {
    subjectPrefix: 'BesideMall Finance Update',
    defaultHeadline: 'Update on your BesideMall Finance application',
    badge: 'BesideMall Finance',
  },
};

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

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function sanitizeCtaUrl(rawUrl?: string): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  const trimmed = rawUrl.trim();
  try {
    const parsed = trimmed.startsWith('/')
      ? new URL(trimmed, 'https://besidemall.com')
      : new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (!ALLOWED_CTA_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function renderTransactionalHtml(reqData: NotifyEventRequest, isStaff: boolean): {
  subject: string;
  html: string;
} {
  const tpl = EVENT_TEMPLATES[reqData.eventType];
  const safeBadge = escapeHtml(tpl.badge);
  const safeHeadline = escapeHtml(
    (isStaff && reqData.headline?.trim()) ? reqData.headline.trim().slice(0, 140) : tpl.defaultHeadline
  );
  const safeSubject =
    isStaff && reqData.subject?.trim()
      ? reqData.subject.trim().slice(0, 140)
      : tpl.subjectPrefix;
  const greeting = reqData.recipientName?.trim()
    ? `Hello ${escapeHtml(reqData.recipientName.trim().slice(0, 80))},`
    : 'Hello,';
  const safeBody = escapeHtml(reqData.body.trim().slice(0, 2000)).replaceAll('\n', '<br />');
  const safeUrl = sanitizeCtaUrl(reqData.ctaUrl);
  const safeCtaLabel = reqData.ctaLabel?.trim()
    ? escapeHtml(reqData.ctaLabel.trim().slice(0, 60))
    : null;

  const ctaHtml =
    safeCtaLabel && safeUrl
      ? `<p style="margin:24px 0 0;"><a href="${escapeHtml(safeUrl)}" style="display:inline-block;background:#0F3D3E;color:#FFFFFF;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:10px;">${safeCtaLabel}</a></p>`
      : '';

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#F9F8F6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111827;">
    <div style="max-width:580px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E7EB;border-radius:16px;padding:32px;">
      <img src="https://besidemall.com/brand/besidemall-logo.png" alt="BesideMall" width="146" height="36" style="display:block;border:0;outline:none;text-decoration:none;margin-bottom:14px;" />
      <p style="margin:0;font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#0F3D3E;">
        ${safeBadge}
      </p>
      <h1 style="margin:12px 0 8px;font-size:21px;line-height:1.3;color:#111827;">${safeHeadline}</h1>
      <p style="margin:0 0 14px;font-size:14px;color:#374151;">${greeting}</p>
      <p style="margin:0;font-size:15px;line-height:1.6;color:#374151;">${safeBody}</p>
      ${ctaHtml}
      <hr style="border:none;border-top:1px solid #E5E7EB;margin:26px 0 14px;" />
      <p style="margin:0;font-size:12px;color:#6B7280;">
        BesideMall Foodstuff &amp; Pantry Market · sales@besidemall.com
      </p>
    </div>
  </body>
</html>`;

  return { subject: safeSubject, html };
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
    const resendApiKey = Deno.env.get('RESEND_API_KEY') ?? '';
    const fromEmail =
      Deno.env.get('RESEND_FROM_EMAIL') ?? 'BesideMall <noreply@mail.besidemall.com>';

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

    const payload = (await req.json()) as NotifyEventRequest;
    if (
      !payload.eventType ||
      !(payload.eventType in EVENT_TEMPLATES) ||
      !payload.toEmail ||
      !payload.toEmail.includes('@') ||
      !payload.body?.trim()
    ) {
      return new Response(
        JSON.stringify({ error: 'Valid eventType, toEmail, and body are required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const adminClient = createClient(supabaseUrl, supabaseServiceKey);
    const { data: staffRow } = await adminClient
      .from('staff')
      .select('is_active')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .maybeSingle();

    const isStaff = Boolean(staffRow);
    if (!isStaff && payload.toEmail.trim().toLowerCase() !== (user.email ?? '').toLowerCase()) {
      return new Response(
        JSON.stringify({ error: 'Forbidden: non-staff cannot email third parties' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Per-user rate limit: max 5 transactional sends per 15 minutes for non-staff, 60 for staff
    const maxAllowed = isStaff ? 60 : 5;
    const windowIso = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const { count: recentCount } = await adminClient
      .from('audit_logs')
      .select('id', { count: 'exact', head: true })
      .eq('actor_user_id', user.id)
      .eq('entity_type', 'transactional_email')
      .gte('created_at', windowIso);

    if ((recentCount ?? 0) >= maxAllowed) {
      return new Response(
        JSON.stringify({ error: 'Rate limit exceeded for transactional notifications. Try again later.' }),
        { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!resendApiKey) {
      return new Response(JSON.stringify({ error: 'RESEND_API_KEY is not configured' }), {
        status: 503,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const rendered = renderTransactionalHtml(payload, isStaff);

    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [payload.toEmail.trim()],
        subject: rendered.subject,
        html: rendered.html,
      }),
    });

    const resendJson = await resendRes.json();
    if (!resendRes.ok) {
      return new Response(
        JSON.stringify({ error: 'Resend delivery failed', details: resendJson }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    await adminClient.from('audit_logs').insert({
      actor_user_id: user.id,
      action: `notify_${payload.eventType}`,
      entity_type: 'transactional_email',
      entity_id: String(resendJson?.id ?? payload.toEmail),
      reason: `Dispatched transactional alert "${rendered.subject}"`,
    });

    return new Response(
      JSON.stringify({ ok: true, id: resendJson?.id ?? null }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Notification error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
