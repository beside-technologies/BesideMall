import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { formatNairaFromKobo } from '../../lib/money.ts';
import { uploadBesideMallFile } from '../../lib/storage.ts';
import { Button } from '../../components/ui/Button.tsx';
import { StateBlock } from '../../components/ui/StateBlock.tsx';
import {
  usePayForMeRequest,
  useSubmitPayForMePayment,
} from '../../hooks/useCommerceFlows.ts';

export const PayForMePage: React.FC = () => {
  const { code } = useParams<{ code: string }>();
  const { data: req, isLoading, error } = usePayForMeRequest(code);
  const submitPayment = useSubmitPayForMePayment();

  const [bankAccountId, setBankAccountId] = useState('');
  const [payerName, setPayerName] = useState('');
  const [payerBank, setPayerBank] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [receiptPath, setReceiptPath] = useState('');
  const [receiptName, setReceiptName] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmedRef, setConfirmedRef] = useState<string | null>(null);

  useEffect(() => {
    if (!bankAccountId && req?.bank_accounts?.[0]) {
      setBankAccountId(req.bank_accounts[0].id);
    }
  }, [bankAccountId, req?.bank_accounts]);

  const handleReceiptUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !req) return;
    setUploading(true);
    setSubmitError(null);
    const res = await uploadBesideMallFile('payment-receipts', req.payment_reference, file);
    setUploading(false);
    if (res.ok && res.path) {
      setReceiptPath(res.path);
      setReceiptName(file.name);
    } else {
      setSubmitError(res.error || 'Receipt upload failed. Please try again.');
    }
    e.target.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!req) return;
    setSubmitError(null);
    if (!receiptPath) {
      setSubmitError('Please upload your bank transfer receipt image or PDF before submitting.');
      return;
    }

    try {
      const res = await submitPayment.mutateAsync({
        token: req.token,
        bankAccountId: bankAccountId || null,
        payerName: payerName.trim(),
        payerBank: payerBank.trim(),
        bankSessionId: sessionId.trim(),
        receiptPath,
      });
      setConfirmedRef(res.order_number);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to record transfer proof. Please retry.'
      );
    }
  };

  if (isLoading) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-14">
        <StateBlock mode="loading" title="Loading Pay-for-Me request" />
      </div>
    );
  }

  if (error || !req) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-14">
        <StateBlock
          mode="error"
          title="Pay-for-Me link not found or expired"
          description="This payment request link is invalid or no longer active. Ask the shopper to generate a fresh Pay-for-Me link from their order."
          action={
            <Link to="/catalog">
              <Button size="sm">Browse BesideMall Market</Button>
            </Link>
          }
        />
      </div>
    );
  }

  if (req.status === 'expired' || req.status === 'cancelled') {
    return (
      <div className="mx-auto max-w-2xl px-4 py-14">
        <StateBlock
          mode="empty"
          title={`This Pay-for-Me link has ${req.status}`}
          description={`Payment reference ${req.payment_reference} is no longer open for settlement.`}
          action={
            <Link to="/catalog">
              <Button size="sm">Return to Store</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const alreadySubmitted = Boolean(confirmedRef || req.submitted_at || req.status === 'paid');

  return (
    <div className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
      <div className="rounded-2xl border border-line bg-surface p-6 shadow-card sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-soft px-3 py-1 text-xs font-semibold text-brand">
            <CreditCard className="h-3.5 w-3.5" />
            BesideMall Pay-for-Me Request
          </div>
          <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
            <Clock className="h-3.5 w-3.5" />
            Expires {new Date(req.expires_at).toLocaleString()}
          </span>
        </div>

        <h1 className="mt-4 text-2xl font-bold text-ink">
          {req.requester_first_name} invited you to settle their foodstuff basket
        </h1>
        <p className="mt-1.5 text-sm text-ink-muted">
          Delivery hub: <strong className="text-ink">{req.destination_summary}</strong> (street
          address &amp; phone kept private for shopper safety).
        </p>

        {req.requester_note && (
          <blockquote className="mt-4 rounded-xl border-l-4 border-brand bg-surface-soft px-4 py-3 text-sm italic text-ink">
            &ldquo;{req.requester_note}&rdquo;
          </blockquote>
        )}

        {/* Order Items Summary */}
        <div className="mt-6 rounded-xl border border-line bg-bg p-4">
          <div className="mb-3 flex items-center justify-between text-xs text-ink-muted">
            <span>Order {req.order_number}</span>
            <span className="font-mono-tabular font-semibold text-brand">
              Ref: {req.payment_reference}
            </span>
          </div>

          <div className="divide-y divide-line text-sm">
            {(req.items ?? []).map((item, idx) => (
              <div key={idx} className="flex items-center justify-between gap-3 py-2.5">
                <div>
                  <p className="font-semibold text-ink">{item.title}</p>
                  <p className="text-xs text-ink-muted">
                    {item.variant_label} &times; {item.qty}
                  </p>
                </div>
                <span className="font-mono-tabular font-semibold text-ink">
                  {formatNairaFromKobo(item.line_total_kobo)}
                </span>
              </div>
            ))}
          </div>

          <div className="mt-3 space-y-1.5 border-t border-line pt-3 text-sm">
            <div className="flex justify-between text-ink-muted">
              <span>Items Subtotal</span>
              <span className="font-mono-tabular">{formatNairaFromKobo(req.subtotal_kobo)}</span>
            </div>
            <div className="flex justify-between text-ink-muted">
              <span>Delivery Fee</span>
              <span className="font-mono-tabular">
                {formatNairaFromKobo(req.delivery_fee_kobo)}
              </span>
            </div>
            <div className="flex justify-between border-t border-line pt-2 text-base font-bold text-ink">
              <span>Total to Transfer</span>
              <span className="font-mono-tabular text-brand">
                {formatNairaFromKobo(req.total_kobo)}
              </span>
            </div>
          </div>
        </div>

        {/* Corporate Escrow Account Details */}
        {!alreadySubmitted && (req.bank_accounts ?? []).length > 0 && (
          <div className="mt-5 rounded-xl border border-brand/25 bg-emerald-soft/40 p-4 text-sm">
            <p className="text-xs font-semibold uppercase tracking-wider text-brand">
              Transfer Into BesideMall Corporate Escrow Account
            </p>
            <div className="mt-2.5 space-y-2">
              {(req.bank_accounts ?? []).map((acct) => (
                <label
                  key={acct.id}
                  className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-line bg-surface p-3"
                >
                  <input
                    type="radio"
                    name="pfm_bank"
                    checked={bankAccountId === acct.id}
                    onChange={() => setBankAccountId(acct.id)}
                    className="mt-1 accent-brand"
                  />
                  <div className="text-xs">
                    <p className="font-bold text-ink">{acct.bank_name}</p>
                    <p className="text-ink-muted">{acct.account_name}</p>
                    <p className="font-mono-tabular mt-0.5 text-sm font-bold text-brand">
                      {acct.account_number}
                    </p>
                  </div>
                </label>
              ))}
            </div>
          </div>
        )}

        {alreadySubmitted ? (
          <div className="mt-6 rounded-xl border border-emerald/30 bg-emerald-soft p-5 text-center">
            <CheckCircle2 className="mx-auto h-8 w-8 text-emerald" />
            <h2 className="mt-2 text-lg font-bold text-ink">
              {req.status === 'paid'
                ? 'Order Paid & Confirmed'
                : 'Transfer Proof Recorded for Verification'}
            </h2>
            <p className="mt-1 text-sm text-ink-muted">
              {req.status === 'paid'
                ? `Payment for order ${req.order_number} has been verified and sent to the vendor.`
                : `Your bank transfer proof for ${confirmedRef || req.order_number} has been stored securely. BesideMall Finance will verify it shortly.`}
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="pfm-sender-name" className="block text-xs font-semibold text-ink">
                  Your Account Name (Sender)
                </label>
                <input
                  id="pfm-sender-name"
                  type="text"
                  required
                  value={payerName}
                  onChange={(e) => setPayerName(e.target.value)}
                  placeholder="e.g. Emeka Nwosu"
                  className="mt-1.5 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3.5 text-sm text-ink"
                />
              </div>

              <div>
                <label htmlFor="pfm-sender-bank" className="block text-xs font-semibold text-ink">
                  Your Bank Name
                </label>
                <input
                  id="pfm-sender-bank"
                  type="text"
                  required
                  value={payerBank}
                  onChange={(e) => setPayerBank(e.target.value)}
                  placeholder="e.g. GTBank, OPay, Zenith"
                  className="mt-1.5 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3.5 text-sm text-ink"
                />
              </div>
            </div>

            <div>
              <label htmlFor="pfm-nip-ref" className="block text-xs font-semibold text-ink">
                Bank Transfer Reference / NIP Session ID
              </label>
              <input
                id="pfm-nip-ref"
                type="text"
                required
                value={sessionId}
                onChange={(e) => setSessionId(e.target.value)}
                placeholder={`Include ${req.payment_reference} in narration, paste bank ref here`}
                className="font-mono-tabular mt-1.5 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3.5 text-sm text-ink"
              />
            </div>

            <div>
              <span className="block text-xs font-semibold text-ink">
                Upload Transfer Receipt (JPG, PNG, PDF)
              </span>
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-line-strong bg-surface-soft p-3.5">
                <span className="text-xs text-ink-muted">
                  {receiptName ? `Attached: ${receiptName}` : 'No receipt uploaded yet'}
                </span>
                <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3.5 text-xs font-semibold text-ink hover:bg-surface-soft">
                  <Upload className="h-3.5 w-3.5 text-brand" />
                  <span>{uploading ? 'Uploading...' : 'Upload Receipt'}</span>
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={handleReceiptUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            {submitError && (
              <div className="rounded-lg border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-xs font-medium text-danger">
                {submitError}
              </div>
            )}

            <div className="flex items-start gap-2 rounded-lg bg-surface-soft p-3 text-xs text-ink-muted">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
              <span>
                <strong>Escrow Protection:</strong> Your payment is held safely by BesideMall until
                the foodstuff is weighed, photographed, and delivered with a 6-digit handoff PIN.
              </span>
            </div>

            <Button
              type="submit"
              size="lg"
              className="w-full"
              loading={submitPayment.isPending}
              disabled={uploading || !receiptPath}
            >
              Submit Transfer Proof ({formatNairaFromKobo(req.total_kobo)})
            </Button>
          </form>
        )}
      </div>
    </div>
  );
};
