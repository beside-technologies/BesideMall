import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
} from 'lucide-react';
import { formatNairaFromKobo } from '../../lib/money.ts';
import {
  buildCsvDownload,
  detectDuplicateBankSessionId,
} from '../../lib/financialGuards.ts';
import {
  useAdminPaymentProofs,
  useOrdersRealtimeSync,
  useVerifyPaymentProof,
} from '../../hooks/useOrders.ts';

export const AdminPaymentsPage: React.FC = () => {
  useOrdersRealtimeSync(true);
  const { data: proofs = [], isLoading, error } = useAdminPaymentProofs();
  const verifyProof = useVerifyPaymentProof();

  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const activeSessionIds = proofs
    .filter((p) => p.status !== 'rejected' && p.bank_session_id)
    .map((p) => p.bank_session_id);

  const handleDecision = async (
    proofId: string,
    reference: string,
    amountKobo: number,
    decision: 'approved' | 'rejected'
  ) => {
    setToast(null);
    try {
      await verifyProof.mutateAsync({
        proofId,
        decision,
        note:
          noteDrafts[proofId]?.trim() ||
          `Reviewed in Finance Verification Queue (${decision})`,
      });
      setToast({
        type: 'ok',
        text: `${decision === 'approved' ? 'Approved' : 'Rejected'} ${reference} (${formatNairaFromKobo(
          amountKobo
        )}).`,
      });
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to process verification.',
      });
    }
  };

  const handleExportCsv = () => {
    buildCsvDownload(
      `besidemall-transfers-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Reference',
        'NIP Session ID',
        'Order',
        'Stage',
        'Payer',
        'Bank',
        'Vendor',
        'Amount (Naira)',
        'Status',
      ],
      proofs.map((t) => [
        t.payment_reference,
        t.bank_session_id || 'UNSPECIFIED',
        t.order_number,
        t.payment_stage,
        t.sender_name,
        t.sender_bank,
        t.vendor_name,
        (t.amount_kobo / 100).toFixed(2),
        t.status,
      ])
    );
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-brand">
            Finance Controller Queue
          </p>
          <h1 className="mt-1 text-2xl font-bold text-ink">Bank Transfer Verification Queue</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Match incoming corporate bank inflows and unique NIP Session IDs against BM-PAY
            references. Approved transfers consume held stock and alert the vendor immediately.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={proofs.length === 0}
          className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface-alt disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" />
          Export Settlement CSV
        </button>
      </div>

      {toast && (
        <div
          className={`mt-4 flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
            toast.type === 'ok'
              ? 'border-emerald/30 bg-emerald-soft text-emerald'
              : 'border-red-300 bg-red-50 text-red-900'
          }`}
        >
          {toast.type === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {error && (
        <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
          {error.message}
        </div>
      )}

      <div className="mt-6 space-y-3">
        {isLoading ? (
          <div className="h-40 animate-pulse rounded-xl border border-line bg-surface" />
        ) : proofs.length === 0 ? (
          <div className="rounded-xl border border-line bg-surface p-8 text-center text-xs text-ink-muted">
            No bank transfer proofs awaiting verification right now.
          </div>
        ) : (
          proofs.map((tr) => {
            const dupCheck = tr.bank_session_id
              ? detectDuplicateBankSessionId(activeSessionIds, tr.bank_session_id)
              : { isDuplicate: false };
            const isUrlReceipt =
              tr.receipt_path.startsWith('http://') || tr.receipt_path.startsWith('https://');

            return (
              <div
                key={tr.id}
                className={`flex flex-col justify-between gap-4 rounded-xl border p-4 text-xs lg:flex-row lg:items-center ${
                  dupCheck.isDuplicate && tr.status === 'pending'
                    ? 'border-danger/40 bg-danger/5'
                    : 'border-line bg-surface'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-bold text-ink">
                      {tr.payment_reference} &mdash; {formatNairaFromKobo(tr.amount_kobo)}
                    </p>
                    <span className="rounded bg-surface-soft px-2 py-0.5 text-[10px] font-semibold uppercase text-ink-muted">
                      {tr.payment_stage}
                    </span>
                    {dupCheck.isDuplicate && tr.status === 'pending' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-danger/15 px-2.5 py-0.5 text-[11px] font-semibold text-danger">
                        <AlertTriangle className="h-3 w-3" />
                        Duplicate NIP Session ID
                      </span>
                    )}
                  </div>
                  <p className="text-ink-muted">
                    Order <strong>{tr.order_number}</strong> ({tr.vendor_name}) | NIP:{' '}
                    <strong className="font-mono text-ink">
                      {tr.bank_session_id || 'UNSPECIFIED'}
                    </strong>
                  </p>
                  <p className="text-ink-muted">
                    Sender: <strong className="text-ink">{tr.sender_name}</strong> ({tr.sender_bank})
                    &middot; Buyer: {tr.buyer_email}
                  </p>
                  {isUrlReceipt ? (
                    <a
                      href={tr.receipt_path}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-brand hover:underline"
                    >
                      View Uploaded Receipt <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : (
                    <p className="font-mono text-[11px] text-ink-muted">
                      Receipt ref: {tr.receipt_path}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {tr.status === 'pending' ? (
                    <>
                      <input
                        type="text"
                        value={noteDrafts[tr.id] ?? ''}
                        onChange={(e) =>
                          setNoteDrafts((prev) => ({ ...prev, [tr.id]: e.target.value }))
                        }
                        placeholder="Verification note"
                        className="rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs text-ink"
                      />
                      <button
                        type="button"
                        disabled={dupCheck.isDuplicate || verifyProof.isPending}
                        onClick={() =>
                          handleDecision(tr.id, tr.payment_reference, tr.amount_kobo, 'approved')
                        }
                        className="rounded-lg bg-brand px-3.5 py-2 font-semibold text-brand-ink hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        {dupCheck.isDuplicate ? 'Approval Blocked' : 'Approve Payment'}
                      </button>
                      <button
                        type="button"
                        disabled={verifyProof.isPending}
                        onClick={() =>
                          handleDecision(tr.id, tr.payment_reference, tr.amount_kobo, 'rejected')
                        }
                        className="rounded-lg border border-line bg-bg px-3.5 py-2 font-semibold text-ink hover:bg-surface-soft disabled:opacity-45"
                      >
                        Reject
                      </button>
                    </>
                  ) : (
                    <span
                      className={`rounded-md px-3 py-1.5 font-semibold uppercase ${
                        tr.status === 'approved'
                          ? 'bg-emerald-soft text-emerald'
                          : 'bg-red-100 text-red-800'
                      }`}
                    >
                      {tr.status}
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
