import React, { useState } from 'react';
import { Download, History, ShieldAlert, ShieldCheck } from 'lucide-react';
import { StaffRole, useAdminCrm } from '../../context/AdminCrmContext.tsx';
import { buildCsvDownload } from '../../lib/financialGuards.ts';

const ALL_ROLES: Array<{ key: StaffRole; label: string }> = [
  { key: 'owner', label: 'Owner' },
  { key: 'ops_manager', label: 'Ops Manager' },
  { key: 'finance_admin', label: 'Finance Admin' },
  { key: 'catalog_admin', label: 'Catalog Admin' },
  { key: 'ads_manager', label: 'Ads Manager' },
  { key: 'logistics_lead', label: 'Logistics Lead' },
  { key: 'support_agent', label: 'Support Agent' },
];

export const AdminSecurityPage: React.FC = () => {
  const {
    staffMembers,
    auditLogs,
    makerCheckerQueue,
    decideMakerCheckerRequest,
    toggleStaffRole,
    toggleStaffActive,
  } = useAdminCrm();

  const [activeReviewerEmail, setActiveReviewerEmail] = useState(
    staffMembers[0]?.email ?? 'owner@besidemall.com'
  );
  const [checkerNotes, setCheckerNotes] = useState<Record<string, string>>({});
  const [mcFeedback, setMcFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleExportAuditCsv = () => {
    buildCsvDownload(
      `besidemall-audit-log-${new Date().toISOString().slice(0, 10)}.csv`,
      ['ID', 'Actor', 'Action', 'Target', 'Summary', 'Timestamp'],
      auditLogs.map((l) => [l.id, l.actorName, l.action, l.target, l.summary, l.createdAt])
    );
  };

  return (
    <div className="space-y-6">
      {/* Maker-Checker Dual Approval Queue */}
      <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-brand" />
              <h2 className="text-base font-semibold text-ink">
                Maker-Checker Dual Approval Queue
              </h2>
            </div>
            <p className="mt-1 text-xs text-ink-muted">
              High-risk bank changes, credit disbursements, and high-value refunds require a
              different second reviewer (self-approval is blocked at both API &amp; DB constraint
              level).
            </p>
          </div>

          <label className="text-xs">
            <span className="mr-2 text-ink-muted">Acting Checker:</span>
            <select
              value={activeReviewerEmail}
              onChange={(e) => setActiveReviewerEmail(e.target.value)}
              className="rounded-xl border border-line bg-bg px-3 py-1.5 font-semibold text-ink"
            >
              {staffMembers.map((s) => (
                <option key={s.id} value={s.email}>
                  {s.fullName} ({s.email})
                </option>
              ))}
            </select>
          </label>
        </div>

        {mcFeedback && (
          <div
            className={`mt-3 rounded-xl px-3.5 py-2.5 text-xs font-medium ${
              mcFeedback.ok ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'
            }`}
          >
            {mcFeedback.text}
          </div>
        )}

        <div className="mt-4 space-y-3">
          {makerCheckerQueue.map((item) => {
            const isSamePerson =
              item.makerEmail.toLowerCase() === activeReviewerEmail.toLowerCase();
            return (
              <div
                key={item.id}
                className="rounded-xl border border-line bg-bg p-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-ink">
                    {item.actionType.replace(/_/g, ' ').toUpperCase()} · {item.entityId}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
                      item.status === 'approved'
                        ? 'bg-success/15 text-success'
                        : item.status === 'rejected'
                        ? 'bg-danger/15 text-danger'
                        : 'bg-accent/15 text-accent'
                    }`}
                  >
                    {item.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="mt-1 text-sm font-medium text-ink">{item.summary}</p>
                <p className="mt-1 text-ink-muted">
                  Initiated by: {item.makerName} ({item.makerEmail}) · {item.createdAt}
                </p>

                {item.status === 'pending_second_approval' ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={checkerNotes[item.id] ?? ''}
                      onChange={(e) =>
                        setCheckerNotes((p) => ({ ...p, [item.id]: e.target.value }))
                      }
                      placeholder="Second-approver note..."
                      className="min-w-[200px] flex-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const res = decideMakerCheckerRequest(
                          item.id,
                          'approved',
                          activeReviewerEmail,
                          checkerNotes[item.id] ?? ''
                        );
                        setMcFeedback(
                          res.ok
                            ? {
                                ok: true,
                                text: `Second-approved ${item.entityId} as ${activeReviewerEmail}.`,
                              }
                            : { ok: false, text: res.error ?? 'Blocked.' }
                        );
                      }}
                      className={`rounded-lg px-3 py-1.5 font-semibold ${
                        isSamePerson
                          ? 'border border-danger/30 bg-danger/10 text-danger'
                          : 'bg-brand text-white hover:bg-brand-hover'
                      }`}
                    >
                      {isSamePerson ? 'Blocked (You are Maker)' : 'Approve (2nd Check)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const res = decideMakerCheckerRequest(
                          item.id,
                          'rejected',
                          activeReviewerEmail,
                          checkerNotes[item.id] ?? ''
                        );
                        setMcFeedback(
                          res.ok
                            ? {
                                ok: true,
                                text: `Rejected ${item.entityId} as ${activeReviewerEmail}.`,
                              }
                            : { ok: false, text: res.error ?? 'Blocked.' }
                        );
                      }}
                      className="rounded-lg border border-line bg-surface px-3 py-1.5 font-semibold text-ink hover:bg-surface-alt"
                    >
                      Reject
                    </button>
                  </div>
                ) : (
                  <p className="mt-2 text-ink-muted">
                    Checked by {item.checkerEmail} · {item.checkerNote}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Staff RBAC Matrix */}
      <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-brand" />
          <h2 className="text-base font-semibold text-ink">
            Staff Role-Based Access Control (RBAC)
          </h2>
        </div>
        <p className="mt-1 text-xs text-ink-muted">
          Multi-role permission matrix synchronized with Supabase `staff_roles` policies. Every change is logged immutably below.
        </p>

        <div className="mt-4 space-y-3">
          {staffMembers.map((member) => (
            <div
              key={member.id}
              className="rounded-xl border border-line bg-bg p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-ink">{member.fullName}</h3>
                  <p className="text-xs text-ink-muted">
                    {member.email} · Last session: {member.lastLoginAt}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleStaffActive(member.id)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    member.isActive
                      ? 'bg-success/15 text-success'
                      : 'bg-danger/15 text-danger'
                  }`}
                >
                  {member.isActive ? 'Active Access' : 'Suspended'}
                </button>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                {ALL_ROLES.map((r) => {
                  const enabled = member.roles.includes(r.key);
                  return (
                    <button
                      key={r.key}
                      type="button"
                      onClick={() => toggleStaffRole(member.id, r.key)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                        enabled
                          ? 'border-brand bg-brand text-white'
                          : 'border-line bg-surface text-ink-muted hover:text-ink'
                      }`}
                    >
                      {r.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Immutable Audit Trail */}
      <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-brand" />
            <h2 className="text-base font-semibold text-ink">
              Immutable Admin Audit Log ({auditLogs.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={handleExportAuditCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-bg px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-alt"
          >
            <Download className="h-3.5 w-3.5" />
            Export Audit CSV
          </button>
        </div>

        <div className="mt-4 space-y-2.5">
          {auditLogs.map((log) => (
            <div
              key={log.id}
              className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-line bg-bg p-3.5 text-xs"
            >
              <div>
                <p className="font-semibold text-ink">
                  {log.actorName} · <span className="text-brand">{log.action}</span>
                </p>
                <p className="mt-0.5 text-ink-muted">
                  Target: <strong className="text-ink">{log.target}</strong> - {log.summary}
                </p>
              </div>
              <span className="shrink-0 text-ink-muted">{log.createdAt}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
