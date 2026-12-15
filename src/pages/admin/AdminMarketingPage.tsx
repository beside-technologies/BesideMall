import React, { useState } from 'react';
import { CheckCircle2, Mail, Send, Sparkles } from 'lucide-react';
import { ClientSegment, useAdminCrm } from '../../context/AdminCrmContext.tsx';

const SEGMENT_LABELS: Record<ClientSegment, string> = {
  all_clients: 'All Subscribed Clients',
  vip_buyers: 'VIP Pantry Buyers',
  lock_and_pay_active: 'Active Lock & Pay Balances',
  group_organizers: 'Group Pool Organizers',
  vendors: 'Verified Food Vendors',
  riders: 'Active Dispatch Fleet',
};

const QUICK_TEMPLATES: Array<{
  name: string;
  subject: string;
  previewText: string;
  segment: ClientSegment;
  htmlBody: string;
  ctaLabel: string;
  ctaUrl: string;
}> = [
  {
    name: 'Weekend Pantry Pool',
    subject: 'Save 12% on Sealed 25kg Ofada & 5L Groundnut Oil Pools',
    previewText: 'Join your estate pool or lock at 50% upfront before Sunday 6pm.',
    segment: 'all_clients',
    htmlBody:
      'Neighborhood pools for fresh sealed 5kg garri pouches, palm oil kegs, and 25kg parboiled rice bags are closing soon. Lock now or split delivery cost across your street.',
    ctaLabel: 'Browse Food Pools',
    ctaUrl: '/group',
  },
  {
    name: 'Lock & Pay Nudge',
    subject: 'Reminder: Complete Your Pantry Balance to Release Dispatch',
    previewText: 'Keep locked market prices valid and choose hub pickup or door drop.',
    segment: 'lock_and_pay_active',
    htmlBody:
      'Your locked pantry bag is held safely at current catalog rates. Settle your balance via verified corporate transfer inside your Account Wallet.',
    ctaLabel: 'Open My Wallet',
    ctaUrl: '/account',
  },
  {
    name: 'Vendor Price & Weighing Update',
    subject: 'New Sealed-Nylon Kg Verification & Ad Placement Slots Open',
    previewText: 'Keep catalog pricing fresh and showcase harvest specials on BesideMall.',
    segment: 'vendors',
    htmlBody:
      'Use the Price Review tab in your Vendor Portal for fast approval on grain & produce adjustments, and record accurate kg measurements prior to Wave-1 dispatch.',
    ctaLabel: 'Open Vendor Portal',
    ctaUrl: '/vendor',
  },
];

export const AdminMarketingPage: React.FC = () => {
  const {
    campaigns,
    dailyEmailLimit,
    emailsSentToday,
    segmentCounts,
    createMarketingCampaign,
  } = useAdminCrm();

  const [title, setTitle] = useState('Friday Harvest Pantry Deals');
  const [subject, setSubject] = useState(
    'Fresh Benue Produce & Sealed Garri Pouches - Up to 14% Pool Savings'
  );
  const [previewText, setPreviewText] = useState(
    'Order before Friday noon or Lock & Pay 50% upfront.'
  );
  const [segment, setSegment] = useState<ClientSegment>('all_clients');
  const [htmlBody, setHtmlBody] = useState(
    'Cleanly packaged foodstuff directly from verified state markets. Pay in full, split with family via Group Buy, or Pay For Me links.'
  );
  const [ctaLabel, setCtaLabel] = useState('Shop Pantry Deals');
  const [ctaUrl, setCtaUrl] = useState('/catalog');
  const [statusMessage, setStatusMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [sending, setSending] = useState(false);

  const quotaPct = Math.min(100, Math.round((emailsSentToday / dailyEmailLimit) * 100));

  const applyTemplate = (tpl: (typeof QUICK_TEMPLATES)[number]) => {
    setTitle(tpl.name);
    setSubject(tpl.subject);
    setPreviewText(tpl.previewText);
    setSegment(tpl.segment);
    setHtmlBody(tpl.htmlBody);
    setCtaLabel(tpl.ctaLabel);
    setCtaUrl(tpl.ctaUrl);
  };

  const handleDispatch = async (sendNow: boolean) => {
    setSending(true);
    const result = await createMarketingCampaign({
      title: title.trim() || 'Untitled Campaign',
      subject: subject.trim(),
      previewText: previewText.trim(),
      segment,
      htmlBody: htmlBody.trim(),
      ctaLabel: ctaLabel.trim(),
      ctaUrl: ctaUrl.trim(),
      sendNow,
    });
    setStatusMessage({ ok: result.ok, text: result.note });
    setSending(false);
  };

  return (
    <div className="space-y-6">
      {/* Resend Daily Quota + Segment Audience Strip */}
      <div className="grid gap-4 lg:grid-cols-[1fr_2fr]">
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
          <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
            <span>Resend Free Daily Quota</span>
            <Mail className="h-4 w-4 text-brand" />
          </div>
          <p className="mt-2 text-2xl font-bold text-ink">
            {emailsSentToday} / {dailyEmailLimit} emails
          </p>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-surface-alt">
            <div
              className="h-full rounded-full bg-brand transition-all"
              style={{ width: `${quotaPct}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-ink-muted">
            Zero-cost email broadcasting via Cloudflare + Supabase Edge Function `send-marketing-broadcast`.
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
          <h2 className="text-sm font-semibold text-ink">Audience Segments</h2>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
            {(Object.keys(SEGMENT_LABELS) as ClientSegment[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setSegment(key)}
                className={`rounded-xl border p-3 text-left text-xs transition-colors ${
                  segment === key
                    ? 'border-brand bg-brand/5'
                    : 'border-line bg-bg hover:bg-surface-alt'
                }`}
              >
                <p className="font-semibold text-ink">{SEGMENT_LABELS[key]}</p>
                <p className="mt-1 text-ink-muted">{segmentCounts[key]} active contacts</p>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Composer + Live Email Preview */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-ink">Campaign Studio</h2>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.name}
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  className="inline-flex items-center gap-1 rounded-full border border-line bg-bg px-2.5 py-1 text-[11px] font-medium text-ink hover:border-brand"
                >
                  <Sparkles className="h-3 w-3 text-brand" />
                  {tpl.name}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 space-y-3 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-medium text-ink-muted">Campaign Name</span>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-ink-muted">Target Segment</span>
                <select
                  value={segment}
                  onChange={(e) => setSegment(e.target.value as ClientSegment)}
                  className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
                >
                  {(Object.keys(SEGMENT_LABELS) as ClientSegment[]).map((key) => (
                    <option key={key} value={key}>
                      {SEGMENT_LABELS[key]} ({segmentCounts[key]})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block">
              <span className="text-xs font-medium text-ink-muted">Email Subject Line</span>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-ink-muted">Inbox Preview Subtext</span>
              <input
                type="text"
                value={previewText}
                onChange={(e) => setPreviewText(e.target.value)}
                className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-ink-muted">Email Body Copy</span>
              <textarea
                rows={4}
                value={htmlBody}
                onChange={(e) => setHtmlBody(e.target.value)}
                className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-medium text-ink-muted">Button Label</span>
                <input
                  type="text"
                  value={ctaLabel}
                  onChange={(e) => setCtaLabel(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-ink-muted">Destination Route</span>
                <input
                  type="text"
                  value={ctaUrl}
                  onChange={(e) => setCtaUrl(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
                />
              </label>
            </div>

            {statusMessage && (
              <div
                className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium ${
                  statusMessage.ok
                    ? 'bg-success/10 text-success'
                    : 'bg-danger/10 text-danger'
                }`}
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {statusMessage.text}
              </div>
            )}

            <div className="flex flex-wrap gap-2.5 pt-1">
              <button
                type="button"
                disabled={sending}
                onClick={() => handleDispatch(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
              >
                <Send className="h-3.5 w-3.5" />
                Send Broadcast ({segmentCounts[segment]} contacts)
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() => handleDispatch(false)}
                className="rounded-xl border border-line bg-bg px-4 py-2.5 text-xs font-semibold text-ink hover:bg-surface-alt"
              >
                Save Draft
              </button>
            </div>
          </div>
        </div>

        {/* Live Mobile-Clean Email Preview */}
        <div className="rounded-2xl border border-line bg-bg p-5 shadow-soft">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
            Live Inbox Preview
          </p>
          <div className="mt-3 rounded-2xl border border-line bg-surface p-6">
            <p className="text-[11px] font-bold uppercase tracking-wider text-brand">
              BesideMall Pantry Market
            </p>
            <h3 className="mt-2 text-lg font-bold text-ink">{subject || 'Email Subject'}</h3>
            {previewText && (
              <p className="mt-1 text-xs text-ink-muted">{previewText}</p>
            )}
            <p className="mt-4 text-sm leading-relaxed text-ink-muted">
              {htmlBody || 'Your email message preview appears here.'}
            </p>
            {ctaLabel && (
              <div className="mt-5">
                <span className="inline-block rounded-xl bg-brand px-4 py-2.5 text-xs font-semibold text-white">
                  {ctaLabel}
                </span>
              </div>
            )}
            <p className="mt-6 border-t border-line pt-3 text-[11px] text-ink-muted">
              Sent to segment: {SEGMENT_LABELS[segment]} · Unsubscribe link managed automatically.
            </p>
          </div>
        </div>
      </div>

      {/* Campaign History */}
      <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
        <h2 className="text-base font-semibold text-ink">
          Campaign History ({campaigns.length})
        </h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-line text-ink-muted">
                <th className="pb-2.5 font-medium">Campaign</th>
                <th className="pb-2.5 font-medium">Segment</th>
                <th className="pb-2.5 font-medium">Status</th>
                <th className="pb-2.5 font-medium">Delivered</th>
                <th className="pb-2.5 font-medium">Resend Reference</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {campaigns.map((c) => (
                <tr key={c.id}>
                  <td className="py-3 pr-4">
                    <p className="font-semibold text-ink">{c.title}</p>
                    <p className="text-ink-muted">{c.subject}</p>
                  </td>
                  <td className="py-3 pr-4 text-ink-muted">{SEGMENT_LABELS[c.segment]}</td>
                  <td className="py-3 pr-4">
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-semibold uppercase ${
                        c.status === 'sent'
                          ? 'bg-success/15 text-success'
                          : c.status === 'failed'
                          ? 'bg-danger/15 text-danger'
                          : 'bg-surface-alt text-ink-muted'
                      }`}
                    >
                      {c.status}
                    </span>
                  </td>
                  <td className="py-3 pr-4 font-semibold text-ink">
                    {c.deliveredCount} / {c.recipientCount}
                  </td>
                  <td className="py-3 text-ink-muted">
                    {c.resendBatchId ?? 'Draft only'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
