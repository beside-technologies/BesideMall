import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { Scale, ShieldCheck, FileText } from 'lucide-react';

type LegalDocKey = 'privacy' | 'terms' | 'escrow-returns';

const DOC_TABS: Array<{ key: LegalDocKey; label: string; icon: React.FC<{ className?: string }> }> = [
  { key: 'privacy', label: 'Privacy & NDPA 2023', icon: ShieldCheck },
  { key: 'terms', label: 'Terms & B2B Credit', icon: FileText },
  { key: 'escrow-returns', label: 'Escrow, Weight & Returns', icon: Scale },
];

export const LegalPage: React.FC = () => {
  const { docType } = useParams<{ docType: string }>();
  const activeKey: LegalDocKey =
    docType === 'terms' || docType === 'escrow-returns' ? docType : 'privacy';

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
      <p className="text-xs font-semibold uppercase tracking-wide text-brand">
        BesideMall Trust &amp; Compliance
      </p>
      <h1 className="mt-1 text-3xl font-bold text-ink">
        Legal, NDPA Data Protection &amp; Escrow Policies
      </h1>

      <div className="mt-6 flex flex-wrap gap-2">
        {DOC_TABS.map((t) => {
          const Icon = t.icon;
          const active = t.key === activeKey;
          return (
            <Link
              key={t.key}
              to={`/legal/${t.key}`}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                active
                  ? 'border-brand bg-brand text-white'
                  : 'border-line bg-surface text-ink hover:bg-surface-alt'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </Link>
          );
        })}
      </div>

      <article className="mt-6 space-y-5 rounded-2xl border border-line bg-surface p-6 text-sm leading-relaxed text-ink-muted shadow-soft sm:p-8">
        {activeKey === 'privacy' && (
          <>
            <h2 className="text-xl font-bold text-ink">
              Privacy Policy &amp; Nigeria Data Protection Act (NDPA 2023) Notice
            </h2>
            <p>
              BesideMall processes personal and business information strictly to operate verified
              foodstuff commerce, dispatch coordination, Escrow settlement, and third-party B2B
              credit referrals in accordance with the Nigeria Data Protection Act (NDPA 2023).
            </p>
            <div>
              <h3 className="font-semibold text-ink">1. Data We Collect &amp; Purpose Limitation</h3>
              <ul className="mt-1.5 list-disc space-y-1 pl-5">
                <li>
                  <strong className="text-ink">Shoppers &amp; Gift Recipients:</strong> Name, email,
                  phone number, and delivery address solely to fulfill deliveries and verify PIN
                  handover. Gift Claim recipients never receive pricing disclosures.
                </li>
                <li>
                  <strong className="text-ink">Farmers, Traders &amp; Restaurants:</strong>{' '}
                  Business/farm address, CAC/NIN reference, bank settlement details, and guarantor
                  details strictly for supplier vetting, payout settlement, and B2B credit screening.
                </li>
                <li>
                  <strong className="text-ink">Credit KYC Minimisation:</strong> Only BVN last 4
                  digits and CAC/NIN references are recorded during intake; partner institutions handle
                  formal underwriting under licensed confidentiality agreements.
                </li>
              </ul>
            </div>
            <div>
              <h3 className="font-semibold text-ink">2. Your Rights &amp; Data Protection Contact</h3>
              <p className="mt-1">
                You may request access, correction, marketing opt-out, or statutory erasure of your
                non-ledger personal data by contacting{' '}
                <strong className="text-brand">sales@besidemall.com</strong>. Financial ledger and
                audit records are retained immutably for statutory accounting integrity.
              </p>
            </div>
          </>
        )}

        {activeKey === 'terms' && (
          <>
            <h2 className="text-xl font-bold text-ink">
              Marketplace Terms of Service &amp; BesideMall Credit Disclosure
            </h2>
            <p>
              By creating a BesideMall account or submitting onboarding / financing requests, you
              agree to accurate identity disclosure, weight-verified commerce standards, and anti-fraud
              review controls.
            </p>
            <div>
              <h3 className="font-semibold text-ink">1. Lock &amp; Pay &amp; Group Buy Pools</h3>
              <p className="mt-1">
                Upfront deposit percentages, completion windows, and grace periods are governed live
                by Owner Settings and any approved Per-Client override. Unpaid soft stock holds are
                rate-limited to prevent inventory abuse and automatically release upon expiry.
              </p>
            </div>
            <div>
              <h3 className="font-semibold text-ink">2. BesideMall Credit (Business Only)</h3>
              <p className="mt-1">
                BesideMall Credit is open strictly to verified Restaurants, Foodstuff Traders, and
                Farmers — not individual consumer accounts. Credit underwriting and direct bank
                disbursement are executed by BesideMall&apos;s designated third-party lending partner
                subject to CAC/NIN verification, NUBAN account matching, and guarantor approval.
              </p>
            </div>
          </>
        )}

        {activeKey === 'escrow-returns' && (
          <>
            <h2 className="text-xl font-bold text-ink">
              Escrow Hold, KG Weight Verification &amp; Return Shipping Rules
            </h2>
            <p>
              BesideMall holds buyer funds in Escrow until digital-scale weigh-in, sealed packaging
              proof, 4-digit handover codes, and post-delivery inspection windows clear.
            </p>
            <div>
              <h3 className="font-semibold text-ink">1. Digital Scale Variance Guard</h3>
              <p className="mt-1">
                Vendors and Farmers record actual scale weight and packing photos prior to Wave-1
                auto-dispatch. Short-weight consignments beyond the Owner-configured tolerance are
                flagged before dispatch for Buyer protection.
              </p>
            </div>
            <div>
              <h3 className="font-semibold text-ink">2. Disputes &amp; Fault Allocation</h3>
              <p className="mt-1">
                Ops Managers adjudicate quality, handling, or weight disputes and assign refund and
                return-shipping liability (Vendor, Rider, Customer, Platform, or Split) with full
                audit trail transparency.
              </p>
            </div>
          </>
        )}
      </article>
    </div>
  );
};
