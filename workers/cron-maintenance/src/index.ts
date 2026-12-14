// Cloudflare Scheduled Worker: releases expired soft holds, auto-converts missed
// Lock & Pay plans to BesideMall Wallet credit, and keeps Supabase active.

export interface Env {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
}

export default {
  async scheduled(_controller: unknown, env: Env): Promise<void> {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY Worker secrets');
    }

    const headers: Record<string, string> = {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      'Content-Type': 'application/json',
    };
    if (env.SUPABASE_SERVICE_ROLE_KEY.startsWith('eyJ')) {
      headers.Authorization = `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`;
    }

    const response = await fetch(
      `${env.SUPABASE_URL}/rest/v1/rpc/release_expired_holds_and_plans`,
      { method: 'POST', headers, body: '{}' }
    );

    if (!response.ok) {
      const detail = await response.text();
      console.error(JSON.stringify({ event: 'cron_maintenance_failed', status: response.status, detail }));
      throw new Error(`Cron maintenance RPC failed (${response.status}): ${detail}`);
    }

    const result = await response.json().catch(() => ({}));
    console.log(JSON.stringify({ event: 'cron_maintenance_ok', result }));
  },
};
