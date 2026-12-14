import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

interface BroadcastRequest {
  campaignId?: string;
  subject: string;
  previewText?: string;
  segment: 'all_clients' | 'vip_buyers' | 'lock_and_pay_active' | 'group_organizers' | 'vendors' | 'riders';
  htmlBody: string;
  ctaLabel?: string;
  ctaUrl?: string;
  directEmails?: string[];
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
  const resolvedOrigin = origin && allowed.includes(origin) ? origin : allowed[0];

  return {
    'Access-Control-Allow-Origin': resolvedOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

function renderEmailHtml(payload: BroadcastRequest): string {
  const ctaBlock =
    payload.ctaLabel && payload.ctaUrl
      ? `<p style="margin:24px 0 0;"><a href="${payload.ctaUrl}" style="display:inline-block;background:#0F3D3E;color:#FFFFFF;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:10px;">${payload.ctaLabel}</a></p>`
      : '';

  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#F9F8F6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111827;">
    <div style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E7EB;border-radius:16px;padding:32px;">
      <div style="font-size:13px;font-weight:700;color:#0F3D3E;letter-spacing:0.04em;text-transform:uppercase;">BesideMall Pantry Market</div>
      <h1 style="font-size:22px;line-height:1.3;margin:14px 0 10px;color:#111827;">${payload.subject}</h1>
      ${payload.previewText ? `<p style="margin:0 0 18px;font-size:14px;color:#6B7280;">${payload.previewText}</p>` : ''}
      <div style="font-size:15px;line-height:1.6;color:#374151;">${payload.htmlBody}</div>
      ${ctaBlock}
      <hr style="border:none;border-top:1px solid #E5E7EB;margin:28px 0 16px;" />
      <p style="margin:0;font-size:12px;color:#6B7280;">Sent via BesideMall Admin Command Center. Pantry foodstuffs delivered nationwide.</p>
    </div>
  </body>
</html>`;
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
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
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
      return new Response(JSON.stringify({ error: 'Unauthorized caller' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    const { data: staffRows } = await adminClient
      .from('staff_roles')
      .select('role')
      .eq('user_id', user.id);

    const roles = (staffRows ?? []).map((r: { role: string }) => r.role);
    const isAuthorized = roles.some((r: string) =>
      ['owner', 'ops_manager', 'finance_admin', 'finance_controller'].includes(r)
    );

    if (!isAuthorized) {
      return new Response(JSON.stringify({ error: 'Forbidden: staff marketing clearance required' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const payload = (await req.json()) as BroadcastRequest;
    if (!payload.subject || !payload.htmlBody) {
      return new Response(JSON.stringify({ error: 'subject and htmlBody are required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    let recipients = (payload.directEmails ?? []).filter((e) => e.includes('@'));

    if (recipients.length === 0) {
      const { data: subs, error: subsError } = await adminClient
        .from('marketing_subscribers')
        .select('email')
        .eq('segment', payload.segment)
        .eq('is_subscribed', true)
        .limit(100);

      if (subsError) {
        return new Response(JSON.stringify({ error: subsError.message }), {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      recipients = (subs ?? []).map((row: { email: string }) => row.email);
    }

    if (recipients.length === 0) {
      return new Response(JSON.stringify({ error: 'No active subscribers found for segment' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!resendApiKey) {
      return new Response(
        JSON.stringify({
          error: 'RESEND_API_KEY is not configured in Supabase Edge Function secrets',
        }),
        {
          status: 503,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        },
      );
    }

    const html = renderEmailHtml(payload);
    const batchPayload = recipients.slice(0, 100).map((email) => ({
      from: fromEmail,
      to: [email],
      subject: payload.subject,
      html,
    }));

    const resendRes = await fetch('https://api.resend.com/emails/batch', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(batchPayload),
    });

    const resendJson = await resendRes.json();

    if (!resendRes.ok) {
      if (payload.campaignId) {
        await adminClient
          .from('marketing_campaigns')
          .update({ status: 'failed' })
          .eq('id', payload.campaignId);
      }

      return new Response(JSON.stringify({ error: 'Resend API rejected batch', details: resendJson }), {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const deliveredCount = batchPayload.length;
    const resendBatchId = resendJson?.data?.[0]?.id ?? 'resend-batch-dispatched';

    if (payload.campaignId) {
      await adminClient
        .from('marketing_campaigns')
        .update({
          status: 'sent',
          recipient_count: deliveredCount,
          delivered_count: deliveredCount,
          resend_batch_id: resendBatchId,
          sent_at: new Date().toISOString(),
        })
        .eq('id', payload.campaignId);
    }

    await adminClient.from('audit_logs').insert({
      actor_user_id: user.id,
      action: 'marketing_broadcast_sent',
      entity_type: 'marketing_campaigns',
      entity_id: payload.campaignId ?? payload.segment,
      metadata: {
        segment: payload.segment,
        deliveredCount,
        resendBatchId,
      },
    });

    return new Response(
      JSON.stringify({
        ok: true,
        deliveredCount,
        resendBatchId,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Unexpected broadcast error' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    );
  }
});
