import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ALLOWED_VENDOR_PORTAL_STATUSES,
  escapeHtml,
  isValidSupabaseEnv,
  sanitizeBesideMallUrl,
  shouldFailClosedPortal,
  timingSafeEqualHex,
} from '../src/lib/securityUtils.ts';

const ROOT = process.cwd();

describe('Phase 0 Security Utilities', () => {
  it('escapes HTML tags and quotes to prevent email/HTML injection', () => {
    const payload = `<script>alert("xss")</script> & 'quoted'`;
    expect(escapeHtml(payload)).toBe(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;quoted&#39;'
    );
  });

  it('allows only BesideMall HTTPS links or safe relative paths for email CTAs', () => {
    expect(sanitizeBesideMallUrl('/account')).toBe('https://besidemall.com/account');
    expect(sanitizeBesideMallUrl('https://besidemall.com/orders/123')).toBe(
      'https://besidemall.com/orders/123'
    );
    expect(sanitizeBesideMallUrl('https://www.besidemall.com/catalog')).toBe(
      'https://www.besidemall.com/catalog'
    );
    expect(sanitizeBesideMallUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeBesideMallUrl('http://besidemall.com/orders')).toBeNull();
    expect(sanitizeBesideMallUrl('https://besidemall.com.evil.test/phish')).toBeNull();
    expect(sanitizeBesideMallUrl('https://evil.example.com/steal')).toBeNull();
  });

  it('compares HMAC hex signatures in constant time', () => {
    expect(timingSafeEqualHex('abcdef012345', 'ABCDEF012345')).toBe(true);
    expect(timingSafeEqualHex('abcdef012345', 'abcdef012346')).toBe(false);
    expect(timingSafeEqualHex('abcdef', 'abcdef00')).toBe(false);
    expect(timingSafeEqualHex('', '')).toBe(false);
  });

  it('rejects missing or placeholder Supabase env vars and enforces production fail-closed', () => {
    expect(isValidSupabaseEnv('', '')).toBe(false);
    expect(isValidSupabaseEnv('https://YOUR_PROJECT_REF.supabase.co', 'YOUR_KEY_HERE')).toBe(
      false
    );
    expect(isValidSupabaseEnv('https://abc123.supabase.co', 'sb_publishable_real')).toBe(true);

    expect(shouldFailClosedPortal(true, false)).toBe(true);
    expect(shouldFailClosedPortal(true, true)).toBe(false);
    expect(shouldFailClosedPortal(false, false)).toBe(false);
  });

  it('uses canonical vendor statuses active and warning (not invalid approved)', () => {
    expect(ALLOWED_VENDOR_PORTAL_STATUSES).toEqual(['active', 'warning']);
  });
});

describe('Phase 0 Static Security Guardrails', () => {
  const migration0012 = [
    'supabase/migrations/202612150012_phase0_1_rbac_views_and_rls.sql',
    'supabase/migrations/202612150013_phase0_2_orders_and_dispatch_rpcs.sql',
    'supabase/migrations/202612150014_phase0_3_payments_maker_checker_and_grants.sql',
  ]
    .map((rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8'))
    .join('\n\n');

  it('revokes PUBLIC and anon execute grants and sets default function privileges', () => {
    expect(migration0012).toContain(
      'ALTER DEFAULT PRIVILEGES IN SCHEMA public\n  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon;'
    );
    expect(migration0012).toContain(
      'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated;'
    );
  });

  it('contains zero USING (true) RLS bypasses in Migration 0012', () => {
    expect(migration0012).not.toMatch(/USING\s*\(\s*true\s*\)/i);
    expect(migration0012).not.toMatch(/WITH\s+CHECK\s*\(\s*true\s*\)/i);
  });

  it('defines explicit RLS policies for all 17 previously empty tables', () => {
    const requiredTables = [
      'staff',
      'staff_roles',
      'delivery_agents',
      'delivery_assignments',
      'delivery_agent_queries',
      'delivery_agent_ratings',
      'delivery_agent_payouts',
      'disputes',
      'gift_drops',
      'installment_plans',
      'order_items',
      'pay_for_me_links',
      'payment_proofs',
      'pre_dispatch_proofs',
      'stock_holds',
      'vendor_payouts',
      'vendor_ratings',
    ];

    for (const tbl of requiredTables) {
      expect(migration0012).toMatch(new RegExp(`ON public\\.${tbl}\\b`, 'i'));
    }
  });

  it('sets search_path to empty string on every SECURITY DEFINER function in Migration 0012', () => {
    const uncommentedSql = migration0012.replace(/--.*$/gm, '');
    const definerBlocks = uncommentedSql.split(/SECURITY DEFINER/i).slice(1);
    expect(definerBlocks.length).toBeGreaterThanOrEqual(20);
    for (const block of definerBlocks) {
      expect(block.slice(0, 120)).toMatch(/SET\s+search_path\s*=\s*''/i);
    }
  });

  it('never schema-qualifies SQL keyword expressions in Migration 0012', () => {
    expect(migration0012).not.toMatch(/pg_catalog\.(nullif|substring|char_length|right)\s*\(/i);
  });

  it('ships browser security headers (HSTS, CSP, frame-ancestors none, nosniff)', () => {
    const headersFile = fs.readFileSync(path.join(ROOT, 'public/_headers'), 'utf8');
    expect(headersFile).toContain('Strict-Transport-Security:');
    expect(headersFile).toContain('X-Content-Type-Options: nosniff');
    expect(headersFile).toContain("frame-ancestors 'none'");
    expect(headersFile).toContain('Content-Security-Policy:');
  });

  it('never uses secrets.* in GitHub Actions job-level if conditions', () => {
    const workflow = fs.readFileSync(
      path.join(ROOT, '.github/workflows/ci-and-backup.yml'),
      'utf8'
    );
    expect(workflow).not.toMatch(/^\s*if:.*\bsecrets\./m);
  });

  it('uses constant-time HMAC, Paystack verify API, and apply_payment_webhook RPC in payment-webhook', () => {
    const webhook = fs.readFileSync(
      path.join(ROOT, 'supabase/functions/payment-webhook/index.ts'),
      'utf8'
    );
    expect(webhook).toContain('timingSafeEqualHex');
    expect(webhook).toContain('https://api.paystack.co/transaction/verify/');
    expect(webhook).toContain("rpc('apply_payment_webhook'");
  });
});
