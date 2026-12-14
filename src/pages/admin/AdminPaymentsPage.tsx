import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download } from 'lucide-react';
import { formatNairaFromKobo } from '../../lib/money.ts';
import {
  buildCsvDownload,
  detectDuplicateBankSessionId,
} from '../../lib/financialGuards.ts';
import { isSupabaseConfigured, supabase } from '../../lib/supabase.ts';
import { reportError } from '../../lib/telemetry.ts';

interface PendingTransfer {
  id: string;
  reference: string;
  bankSessionId: string;
  orderNumber: string;
  mode: string;
  payerName: string;
  senderBank: string;
  amountKobo: number;
  status: 'pending' | 'approved' | 'rejected';
}

const INITIAL_TRANSFERS: PendingTransfer[] = [
  {
    id: 'tr-1',
    reference: 'BM-PAY-941022',
    bankSessionId: 'NIP-000014-998821-77',
    orderNumber: 'BM-884102',
    mode: 'Lock & Pay (50% Deposit)',
    payerName: 'Tunde Bakare',
    senderBank: 'GTBank',
    amountKobo: 2_600_000,
    status: 'pending',
  },
  {
    id: 'tr-2',
    reference: 'BM-PAY-941088',
    bankSessionId: 'NIP-000028-441209-12',
    orderNumber: 'BM-884119',
    mode: 'Buy Together Slot (BM-POOL-9012)',
    payerName: 'Ngozi Eze',
    senderBank: 'Kuda Bank',
    amountKobo: 4_650_000,
    status: 'pending',
  },
  {
    id: 'tr-3',
    reference: 'BM-PAY-941104',
    bankSessionId: 'NIP-000014-998821-77',
    orderNumber: 'BM-884155',
    mode: 'Direct Order (Suspected Duplicate NIP)',
    payerName: 'Unknown Replay Attempt',
    senderBank: 'GTBank',
    amountKobo: 2_600_000,
    status: 'pending',
  },
];

export const AdminPaymentsPage: React.FC = () => {
  const [transfers, setTransfers] = useState<PendingTransfer[]>(
    isSupabaseConfigured ? [] : INITIAL_TRANSFERS
  );
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    let active = true;

    async function loadProofs() {
      if (!supabase) return;
      try {
        const { data, error } = await supabase
          .from('payment_proofs')
          .select(
            'id, order_id, payment_stage, amount_kobo, sender_name, sender_bank, bank_session_id, status, orders(order_number, payment_reference)'
          )
          .order('created_at', { ascending: false })
          .limit(40);

        if (error) {
          reportError(error, { area: 'payments', action: 'load_proofs' });
          return;
        }
        if (active && data && data.length > 0) {
          const mapped: PendingTransfer[] = data.map((row: Record<string, unknown>) => {
            const ord = row.orders as { order_number?: string; payment_reference?: string } | null;
            return {
              id: String(row.id),
              reference: String(ord?.payment_reference ?? 'BM-PAY'),
              bankSessionId: String(row.bank_session_id ?? 'UNSPECIFIED-NIP'),
              orderNumber: String(ord?.order_number ?? row.order_id ?? ''),
              mode: String(row.payment_stage ?? 'full'),
              payerName: String(row.sender_name ?? ''),
              senderBank: String(row.sender_bank ?? ''),
              amountKobo: Number(row.amount_kobo ?? 0),
              status: (row.status as PendingTransfer['status']) ?? 'pending',
            };
          });
          setTransfers(mapped);
        }
      } catch (err) {
        reportError(err, { area: 'payments', action: 'load_proofs_exception' });
      }
    }

    void loadProofs();
    return () => {
      active = false;
    };
  }, []);

  const handleDecision = async (id: string, decision: 'approved' | 'rejected') => {
    const target = transfers.find((t) => t.id === id);

    if (isSupabaseConfigured && supabase && id.includes('-') && id.length > 10) {
      const { error } = await supabase.rpc('verify_payment_proof', {
        p_proof_id: id,
        p_decision: decision,
        p_note: `Reviewed in Finance Verification Queue (${decision})`,
      });
      if (error) {
        reportError(error, { area: 'payments', action: 'verify_payment_proof' });
        setToast(`Supabase verification notice: ${error.message}`);
        return;
      }
    }

    setTransfers((prev) => prev.map((t) => (t.id === id ? { ...t, status: decision } : t)));
    if (target) {
      setToast(
        `${decision === 'approved' ? 'Approved' : 'Rejected'} ${target.reference} (${formatNairaFromKobo(
          target.amountKobo
        )}).`
      );
    }
  };

  const activeSessionIds = transfers
    .filter((t) => t.status !== 'rejected')
    .map((t) => t.bankSessionId);

  const handleExportCsv = () => {
    buildCsvDownload(
      `besidemall-transfers-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Reference', 'NIP Session ID', 'Order', 'Mode', 'Payer', 'Bank', 'Amount (Naira)', 'Status'],
      transfers.map((t) => [
        t.reference,
        t.bankSessionId,
        t.orderNumber,
        t.mode,
        t.payerName,
        t.senderBank,
        (t.amountKobo / 100).toFixed(2),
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
            references. Duplicate receipts are automatically flagged and blocked from double-crediting.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface-alt"
        >
          <Download className="h-3.5 w-3.5" />
          Export Settlement CSV
        </button>
      </div>

      {toast && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald/30 bg-emerald-soft px-4 py-3 text-xs font-medium text-emerald">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      <div className="mt-6 space-y-3">
        {transfers.length === 0 ? (
          <div className="rounded-xl border border-line bg-surface p-6 text-center text-xs text-ink-muted">
            No bank transfer proofs awaiting verification right now.
          </div>
        ) : (
          transfers.map((tr) => {
          const dupCheck = detectDuplicateBankSessionId(activeSessionIds, tr.bankSessionId);
          return (
          <div
            key={tr.id}
            className={`flex flex-col justify-between gap-4 rounded-xl border p-4 text-xs sm:flex-row sm:items-center ${
              dupCheck.isDuplicate && tr.status === 'pending'
                ? 'border-danger/40 bg-danger/5'
                : 'border-line bg-surface'
            }`}
          >
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-bold text-ink">
                  {tr.reference} &mdash; {formatNairaFromKobo(tr.amountKobo)}
                </p>
                {dupCheck.isDuplicate && tr.status === 'pending' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-danger/15 px-2.5 py-0.5 text-[11px] font-semibold text-danger">
                    <AlertTriangle className="h-3 w-3" />
                    Duplicate NIP Session ID
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-ink-muted">
                {tr.mode} | Order {tr.orderNumber} | NIP: <strong>{tr.bankSessionId}</strong>
              </p>
              <p className="mt-0.5 text-ink-muted">
                Sender: {tr.payerName} ({tr.senderBank})
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {tr.status === 'pending' ? (
                <>
                  <button
                    type="button"
                    disabled={dupCheck.isDuplicate}
                    onClick={() => handleDecision(tr.id, 'approved')}
                    className="rounded-lg bg-brand px-3.5 py-2 font-semibold text-brand-ink hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {dupCheck.isDuplicate ? 'Approval Blocked' : 'Approve Payment'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDecision(tr.id, 'rejected')}
                    className="rounded-lg border border-line bg-bg px-3.5 py-2 font-semibold text-ink hover:bg-surface-soft"
                  >
                    Reject
                  </button>
                </>
              ) : (
                <span className="rounded-md bg-surface-soft px-3 py-1.5 font-semibold uppercase text-ink-muted">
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
