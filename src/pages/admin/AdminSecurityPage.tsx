import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Download,
  History,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../../lib/supabase.ts';
import { buildCsvDownload } from '../../lib/financialGuards.ts';
import { Button } from '../../components/ui/Button.tsx';

type DbStaffRole =
  | 'owner'
  | 'ops_manager'
  | 'finance_controller'
  | 'vendor_manager'
  | 'ads_manager'
  | 'support_agent';

const ALL_ROLES: Array<{
  key: DbStaffRole;
  label: string;
  desc: string;
  canDo: string[];
  cannotDo: string;
}> = [
  {
    key: 'owner',
    label: 'Owner',
    desc: 'Full platform control, settings, bank accounts & staff roles',
    canDo: [
      'Edit global commissions, Lock & Pay %, referrals & payment providers',
      'Add/edit corporate escrow bank accounts & manage all staff roles',
      'Full access to all dashboards, approvals, ads, KYC & audit logs',
    ],
    cannotDo: 'Cannot deactivate own Owner account or remove the last active Owner',
  },
  {
    key: 'ops_manager',
    label: 'Ops Manager',
    desc: 'Logistics dispatch, disputes, rider queries & order overrides',
    canDo: [
      'Manage delivery zones, manual rider dispatch & rider query verdicts',
      'Resolve customer/vendor disputes & approve Lock & Pay extensions',
      'Review vendor onboarding, KYC documents & product moderation',
    ],
    cannotDo: 'Cannot edit Owner Settings, bank accounts, or staff roles',
  },
  {
    key: 'finance_controller',
    label: 'Finance Controller',
    desc: 'Bank transfer verification, escrow releases & payouts',
    canDo: [
      'Verify or reject customer bank transfer proofs',
      'Release/freeze escrow balances and approve vendor & rider payouts',
      'Reconcile kobo ledgers and review trade finance disbursements',
    ],
    cannotDo: 'Cannot edit corporate bank accounts, commissions, or staff roles',
  },
  {
    key: 'vendor_manager',
    label: 'Vendor Manager',
    desc: 'Business KYC/KYB verification, store approvals & catalog quality',
    canDo: [
      'Inspect uploaded CAC documents & passport photos and verify KYC',
      'Approve/reject vendor onboarding & moderate product listings',
      'Restrict/allow product posting for unverified stores & monitor scorecards',
    ],
    cannotDo: 'Cannot access bank accounts, payouts, or Owner Settings',
  },
  {
    key: 'ads_manager',
    label: 'Ads Manager',
    desc: 'Platform ad placements & Homepage Hero product curation',
    canDo: [
      'Create, schedule, activate, and pause sponsored ad campaigns',
      'Track ad impressions/clicks and pin featured products to Homepage Hero',
    ],
    cannotDo: 'Zero access to financials, escrow, payouts, orders, or staff roles',
  },
  {
    key: 'support_agent',
    label: 'Support Agent',
    desc: 'Customer support tickets & read-only order/handoff visibility',
    canDo: [
      'Respond to customer/vendor support threads and alerts',
      'Inspect order status, pre-dispatch photos & handoff chats (read-only)',
    ],
    cannotDo: 'No financial write access, no payouts, no settings or role changes',
  },
];

interface LiveStaffRow {
  user_id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  mfa_enforced: boolean;
  is_me: boolean;
  created_at: string;
  roles: DbStaffRole[];
}

interface LiveAuditLogRow {
  id: string;
  actor_name: string;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  reason: string | null;
  created_at: string;
}

interface StaffRbacResponse {
  is_owner: boolean;
  staff: LiveStaffRow[];
  audit_logs: LiveAuditLogRow[];
}

export const AdminSecurityPage: React.FC = () => {
  const qc = useQueryClient();
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<DbStaffRole>('ads_manager');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const { data, isLoading, error } = useQuery<StaffRbacResponse>({
    queryKey: ['admin-staff-rbac'],
    enabled: isSupabaseConfigured && Boolean(supabase),
    staleTime: 10_000,
    queryFn: async () => {
      if (!supabase) return { is_owner: false, staff: [], audit_logs: [] };
      const { data: res, error: rpcErr } = await supabase.rpc('admin_list_staff_rbac');
      if (rpcErr) throw new Error(rpcErr.message);
      const parsed = (res ?? {}) as Partial<StaffRbacResponse>;
      return {
        is_owner: Boolean(parsed.is_owner),
        staff: Array.isArray(parsed.staff) ? parsed.staff : [],
        audit_logs: Array.isArray(parsed.audit_logs) ? parsed.audit_logs : [],
      };
    },
  });

  const addStaff = useMutation({
    mutationFn: async (input: { email: string; role: DbStaffRole }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data: res, error: rpcErr } = await supabase.rpc('owner_add_staff_by_email', {
        p_email: input.email.trim(),
        p_role: input.role,
      });
      if (rpcErr) throw new Error(rpcErr.message);
      return res;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-staff-rbac'] });
    },
  });

  const toggleRole = useMutation({
    mutationFn: async (input: { userId: string; role: DbStaffRole }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data: res, error: rpcErr } = await supabase.rpc('owner_toggle_staff_role', {
        p_target_user_id: input.userId,
        p_role: input.role,
      });
      if (rpcErr) throw new Error(rpcErr.message);
      return res;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-staff-rbac'] });
    },
  });

  const setStaffActive = useMutation({
    mutationFn: async (input: { userId: string; isActive: boolean }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data: res, error: rpcErr } = await supabase.rpc('owner_set_staff_active', {
        p_target_user_id: input.userId,
        p_is_active: input.isActive,
      });
      if (rpcErr) throw new Error(rpcErr.message);
      return res;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-staff-rbac'] });
    },
  });

  const staffMembers = data?.staff ?? [];
  const auditLogs = data?.audit_logs ?? [];
  const isOwner = Boolean(data?.is_owner);

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setFeedback(null);
    try {
      await addStaff.mutateAsync({ email: inviteEmail.trim(), role: inviteRole });
      setFeedback({
        ok: true,
        text: `Added ${inviteEmail.trim()} with role ${inviteRole.replace(/_/g, ' ')}.`,
      });
      setInviteEmail('');
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Could not add staff member.',
      });
    }
  };

  const handleExportAuditCsv = () => {
    buildCsvDownload(
      `besidemall-audit-log-${new Date().toISOString().slice(0, 10)}.csv`,
      ['ID', 'Actor', 'Action', 'Entity', 'Target ID', 'Reason', 'Timestamp'],
      auditLogs.map((l) => [
        l.id,
        l.actor_name,
        l.action,
        l.entity_type ?? '',
        l.entity_id ?? '',
        l.reason ?? '',
        l.created_at,
      ])
    );
  };

  return (
    <div className="space-y-6">
      {/* Staff Role-Based Access Control (RBAC) */}
      <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-brand" />
              <h2 className="text-base font-semibold text-ink">
                Staff Role-Based Access Control (RBAC)
              </h2>
            </div>
            <p className="mt-1 text-xs text-ink-muted">
              Live permission matrix backed by PostgreSQL <code>staff</code> and{' '}
              <code>staff_roles</code>. Every grant, revoke, or deactivation is recorded in the
              immutable audit log below.
            </p>
          </div>
          {!isOwner && !isLoading && (
            <span className="rounded-full bg-surface-soft px-3 py-1 text-[11px] font-semibold text-ink-muted">
              Read-only (Owner required to edit roles)
            </span>
          )}
        </div>

        {/* Owner Add Staff Form */}
        {isOwner && (
          <form
            onSubmit={handleAddStaff}
            className="mt-4 space-y-2.5 rounded-xl border border-line bg-bg p-3.5"
          >
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
              <div className="flex-1">
                <label htmlFor="staff-email-input" className="block text-[11px] font-semibold text-ink-muted">
                  Promote Registered User by Email
                </label>
                <input
                  id="staff-email-input"
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="staff.member@besidemall.com (must have signed in once)"
                  className="mt-1 h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink focus:border-brand focus:outline-none"
                />
              </div>
              <div className="sm:w-52">
                <label htmlFor="staff-role-select" className="block text-[11px] font-semibold text-ink-muted">
                  Initial Role
                </label>
                <select
                  id="staff-role-select"
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as DbStaffRole)}
                  className="mt-1 h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink focus:border-brand focus:outline-none"
                >
                  {ALL_ROLES.map((r) => (
                    <option key={r.key} value={r.key}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
              <Button type="submit" size="md" loading={addStaff.isPending} className="shrink-0">
                <UserPlus className="h-4 w-4" />
                <span>Add Staff</span>
              </Button>
            </div>
            {(() => {
              const selected = ALL_ROLES.find((r) => r.key === inviteRole);
              return selected ? (
                <p className="text-[11px] text-ink-muted">
                  <strong className="text-ink">{selected.label}:</strong> {selected.desc}.{' '}
                  <span className="text-ink-subtle">({selected.cannotDo})</span>
                </p>
              ) : null;
            })()}
          </form>
        )}

        {feedback && (
          <div
            className={`mt-3 flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-medium ${
              feedback.ok
                ? 'bg-emerald-soft text-emerald'
                : 'border border-danger/30 bg-danger/10 text-danger'
            }`}
          >
            {feedback.ok ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <ShieldAlert className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {error && (
          <div className="mt-3 rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-xs font-medium text-danger">
            {error instanceof Error ? error.message : 'Unable to load staff roles. Run migration 0028 in Supabase SQL Editor.'}
          </div>
        )}

        <div className="mt-4 space-y-3">
          {isLoading ? (
            <div className="h-24 animate-pulse rounded-xl border border-line bg-bg" />
          ) : staffMembers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line bg-bg p-6 text-center text-xs text-ink-muted">
              No staff rows loaded yet. Ensure migration 0028 has been executed in Supabase.
            </div>
          ) : (
            staffMembers.map((member) => (
              <div
                key={member.user_id}
                className="rounded-xl border border-line bg-bg p-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-ink">{member.full_name}</span>
                      {member.is_me && (
                        <span className="rounded bg-brand/10 px-1.5 py-0.5 text-[10px] font-bold text-brand">
                          You
                        </span>
                      )}
                      {member.mfa_enforced && (
                        <span className="rounded bg-emerald-soft px-1.5 py-0.5 text-[10px] font-semibold text-emerald">
                          MFA Required
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-ink-muted">{member.email}</p>
                  </div>

                  {isOwner && !member.is_me && (
                    <button
                      type="button"
                      disabled={setStaffActive.isPending}
                      onClick={async () => {
                        setFeedback(null);
                        try {
                          await setStaffActive.mutateAsync({
                            userId: member.user_id,
                            isActive: !member.is_active,
                          });
                          setFeedback({
                            ok: true,
                            text: `${member.email} is now ${!member.is_active ? 'active' : 'deactivated'}.`,
                          });
                        } catch (err) {
                          setFeedback({
                            ok: false,
                            text: err instanceof Error ? err.message : 'Update failed.',
                          });
                        }
                      }}
                      className={`rounded-lg border px-3 py-1 font-semibold transition ${
                        member.is_active
                          ? 'border-line bg-surface text-ink hover:border-danger hover:text-danger'
                          : 'border-emerald/40 bg-emerald-soft text-emerald'
                      }`}
                    >
                      {member.is_active ? 'Active (Deactivate)' : 'Inactive (Reactivate)'}
                    </button>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {ALL_ROLES.map((role) => {
                    const hasRole = member.roles.includes(role.key);
                    return (
                      <button
                        key={role.key}
                        type="button"
                        disabled={!isOwner || toggleRole.isPending}
                        title={role.desc}
                        onClick={async () => {
                          setFeedback(null);
                          try {
                            await toggleRole.mutateAsync({
                              userId: member.user_id,
                              role: role.key,
                            });
                            setFeedback({
                              ok: true,
                              text: `${hasRole ? 'Revoked' : 'Granted'} ${role.label} for ${member.email}.`,
                            });
                          } catch (err) {
                            setFeedback({
                              ok: false,
                              text: err instanceof Error ? err.message : 'Unable to update role.',
                            });
                          }
                        }}
                        className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                          hasRole
                            ? 'border-brand bg-brand text-brand-ink'
                            : 'border-line bg-surface text-ink-muted hover:border-brand hover:text-ink'
                        } disabled:cursor-not-allowed disabled:opacity-65`}
                      >
                        {hasRole ? `✓ ${role.label}` : `+ ${role.label}`}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Role Permissions Guide */}
      <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-brand" />
          <h2 className="text-base font-semibold text-ink">Role Access &amp; Boundaries Guide</h2>
        </div>
        <p className="mt-1 text-xs text-ink-muted">
          Exact permissions enforced at both the Admin UI and PostgreSQL Row-Level Security layer.
        </p>

        <div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {ALL_ROLES.map((role) => (
            <div
              key={role.key}
              className="flex flex-col justify-between rounded-xl border border-line bg-bg p-4 text-xs"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-ink">{role.label}</span>
                  <span className="font-mono-tabular rounded bg-surface-soft px-2 py-0.5 text-[10px] font-semibold text-brand">
                    {role.key}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-ink-muted">{role.desc}</p>
                <ul className="mt-2.5 space-y-1 text-[11px] text-ink">
                  {role.canDo.map((item) => (
                    <li key={item} className="flex items-start gap-1.5">
                      <span className="mt-0.5 font-bold text-emerald">+</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <p className="mt-3 border-t border-line pt-2 text-[11px] text-ink-muted">
                <strong className="text-ink">Limit:</strong> {role.cannotDo}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Immutable Audit Log */}
      <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-brand" />
            <h2 className="text-base font-semibold text-ink">
              Immutable Admin Audit Log ({auditLogs.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={handleExportAuditCsv}
            disabled={auditLogs.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-bg px-3 py-1.5 text-xs font-semibold text-ink hover:border-brand disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export Audit CSV
          </button>
        </div>

        <div className="mt-4 max-h-96 space-y-2 overflow-y-auto">
          {auditLogs.length === 0 ? (
            <p className="py-4 text-center text-xs text-ink-muted">
              No admin audit events recorded yet.
            </p>
          ) : (
            auditLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-line bg-bg px-3.5 py-2.5 text-xs"
              >
                <div>
                  <span className="font-semibold text-ink">{log.actor_name}</span>{' '}
                  <span className="rounded bg-surface-soft px-1.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-brand">
                    {log.action}
                  </span>
                  {log.entity_type && (
                    <span className="ml-1.5 text-ink-muted">
                      ({log.entity_type}
                      {log.entity_id ? `: ${log.entity_id.slice(0, 8)}` : ''})
                    </span>
                  )}
                  {log.reason && <p className="mt-0.5 text-ink-muted">{log.reason}</p>}
                </div>
                <span className="shrink-0 font-mono-tabular text-[11px] text-ink-muted">
                  {new Date(log.created_at).toLocaleString()}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
