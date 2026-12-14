import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  BusinessCreditApplication,
  BusinessCreditType,
  calculateBusinessLoanQuote,
  CreditApplicationStatus,
  CreditRepaymentItem,
  CreditSettings,
  INITIAL_CREDIT_SETTINGS,
} from '../lib/credit.ts';
import { formatNairaFromKobo } from '../lib/money.ts';
import { isSupabaseConfigured, supabase } from '../lib/supabase.ts';
import { reportError } from '../lib/telemetry.ts';
import { useAdminCrm } from './AdminCrmContext.tsx';

function buildRepaymentSchedule(
  totalRepayableKobo: number,
  tenureDays: number
): CreditRepaymentItem[] {
  const count = Math.max(1, Math.round(tenureDays / 30));
  const baseInstallment = Math.floor(totalRepayableKobo / count);
  const remainder = totalRepayableKobo - baseInstallment * count;
  const now = new Date();

  return Array.from({ length: count }, (_, idx) => {
    const due = new Date(now);
    due.setDate(now.getDate() + (idx + 1) * 30);
    return {
      installmentNumber: idx + 1,
      dueDate: due.toISOString().slice(0, 10),
      amountDueKobo: idx === count - 1 ? baseInstallment + remainder : baseInstallment,
      amountPaidKobo: 0,
      status: 'upcoming',
    };
  });
}

const INITIAL_CREDIT_APPLICATIONS: BusinessCreditApplication[] = [
  {
    id: 'crd-1',
    referenceCode: 'BM-CRD-9041',
    businessType: 'restaurant',
    businessName: 'Buka House Kitchen',
    applicantName: 'Toluwanimi Bankole',
    email: 'procurement@bukahouse.ng',
    phone: '+234 809 884 1120',
    state: 'Lagos',
    cacOrNinRef: 'CAC-RC-882311',
    bvnLast4: '4912',
    monthlyRevenueKobo: 1_200_000_000,
    purpose: 'Monthly wholesale grain, palm oil & dried protein stock across two Lagos kitchens',
    guarantorName: 'Seyi Olagunju',
    guarantorPhone: '+234 803 552 8091',
    bankName: 'Zenith Bank',
    accountName: 'Buka House Kitchen Ltd',
    accountNumber: '1220489184',
    requestedAmountKobo: 250_000_000,
    approvedAmountKobo: 250_000_000,
    tenureDays: 90,
    monthlyInterestPct: 4.5,
    originationFeePct: 1.5,
    totalRepayableKobo: 283_750_000,
    partnerLenderName: 'Partner Lending Institution',
    partnerReference: 'PLP-NG-2026-4410',
    disbursedAt: '2026-11-14',
    status: 'repaying',
    reviewNote: 'Strong verified restaurant order history; partner disbursed to Zenith account.',
    createdAt: '2026-11-12',
    repayments: [
      {
        installmentNumber: 1,
        dueDate: '2026-12-14',
        amountDueKobo: 94_583_300,
        amountPaidKobo: 94_583_300,
        paymentReference: 'REP-ZN-881201',
        status: 'paid',
        paidAt: '2026-12-13',
      },
      {
        installmentNumber: 2,
        dueDate: '2027-01-13',
        amountDueKobo: 94_583_300,
        amountPaidKobo: 0,
        status: 'upcoming',
      },
      {
        installmentNumber: 3,
        dueDate: '2027-02-12',
        amountDueKobo: 94_583_400,
        amountPaidKobo: 0,
        status: 'upcoming',
      },
    ],
  },
  {
    id: 'crd-2',
    referenceCode: 'BM-CRD-9085',
    businessType: 'farmer',
    businessName: 'Oche Agro Farms',
    applicantName: 'Oche Sunday',
    email: 'harvest@ocheagro.ng',
    phone: '+234 805 612 9901',
    state: 'Benue',
    cacOrNinRef: 'NIN-7721-BENUE',
    bvnLast4: '8830',
    monthlyRevenueKobo: 420_000_000,
    purpose: 'Dry-season tomato & yam harvest sorting, sealed sacks, and hub freight working capital',
    guarantorName: 'Agnes Ochayi',
    guarantorPhone: '+234 806 334 1190',
    bankName: 'First Bank',
    accountName: 'Oche Agro Farms',
    accountNumber: '3091824412',
    requestedAmountKobo: 120_000_000,
    approvedAmountKobo: null,
    tenureDays: 60,
    monthlyInterestPct: 4.5,
    originationFeePct: 1.5,
    totalRepayableKobo: 130_800_000,
    partnerLenderName: 'Partner Lending Institution',
    status: 'under_review',
    createdAt: '2026-12-13',
    repayments: [],
  },
  {
    id: 'crd-3',
    referenceCode: 'BM-CRD-9102',
    businessType: 'trader',
    businessName: 'Dawanau Select Grains',
    applicantName: 'Bala Danjuma',
    email: 'sales@dawanauselect.ng',
    phone: '+234 803 771 2098',
    state: 'Kano',
    cacOrNinRef: 'CAC-BN-441092',
    bvnLast4: '1904',
    monthlyRevenueKobo: 850_000_000,
    purpose: 'Procuring 80 bags of 50kg honey beans & stone-free local rice for Lagos/Abuja pools',
    guarantorName: 'Sani Abdullahi',
    guarantorPhone: '+234 802 901 7742',
    bankName: 'GTBank',
    accountName: 'Dawanau Select Grains Ent',
    accountNumber: '0148201944',
    requestedAmountKobo: 180_000_000,
    approvedAmountKobo: 180_000_000,
    tenureDays: 60,
    monthlyInterestPct: 4.5,
    originationFeePct: 1.5,
    totalRepayableKobo: 196_200_000,
    partnerLenderName: 'Partner Lending Institution',
    partnerReference: 'PLP-PENDING-9102',
    status: 'partner_submitted',
    reviewNote: 'Forwarded KYC & GMV transcript to lending partner for final disbursement sign-off.',
    createdAt: 'Today, 09:40 WAT',
    repayments: [],
  },
];

interface CreditContextValue {
  creditSettings: CreditSettings;
  applications: BusinessCreditApplication[];
  updateCreditSettings: (next: CreditSettings) => void;
  submitCreditApplication: (input: {
    businessType: BusinessCreditType;
    businessName: string;
    applicantName: string;
    email: string;
    phone: string;
    state: string;
    cacOrNinRef: string;
    bvnLast4: string;
    monthlyRevenueKobo: number;
    purpose: string;
    guarantorName: string;
    guarantorPhone: string;
    bankName: string;
    accountName: string;
    accountNumber: string;
    requestedAmountKobo: number;
    tenureDays: number;
  }) => BusinessCreditApplication;
  advanceCreditApplication: (
    appId: string,
    input: {
      status: CreditApplicationStatus;
      approvedAmountKobo?: number;
      monthlyInterestPct?: number;
      partnerReference?: string;
      reviewNote?: string;
    }
  ) => void;
  markRepaymentPaid: (
    appId: string,
    installmentNumber: number,
    paymentReference: string
  ) => void;
}

const CreditContext = createContext<CreditContextValue | undefined>(undefined);

export const CreditProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { recordAuditEvent, sendPlatformNotification } = useAdminCrm();
  const [creditSettings, setCreditSettings] =
    useState<CreditSettings>(INITIAL_CREDIT_SETTINGS);
  const [applications, setApplications] = useState<BusinessCreditApplication[]>(
    isSupabaseConfigured ? [] : INITIAL_CREDIT_APPLICATIONS
  );

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    let active = true;

    async function loadCreditData() {
      if (!supabase) return;
      try {
        const [settingsRes, appsRes] = await Promise.all([
          supabase.from('credit_settings').select('*').eq('id', true).maybeSingle(),
          supabase
            .from('business_credit_applications')
            .select('*, business_credit_repayments(*)')
            .order('created_at', { ascending: false })
            .limit(50),
        ]);

        if (!active) return;

        if (settingsRes.data) {
          const s = settingsRes.data as Record<string, unknown>;
          setCreditSettings({
            isEnabled: Boolean(s.is_enabled),
            partnerLenderName: String(s.partner_lender_name ?? 'Partner Lending Institution'),
            defaultMonthlyInterestPct: Number(s.default_monthly_interest_pct ?? 4.5),
            originationFeePct: Number(s.origination_fee_pct ?? 1.5),
            minLoanKobo: Number(s.min_loan_kobo ?? 10_000_000),
            maxRestaurantLoanKobo: Number(s.max_restaurant_loan_kobo ?? 500_000_000),
            maxTraderLoanKobo: Number(s.max_trader_loan_kobo ?? 300_000_000),
            maxFarmerLoanKobo: Number(s.max_farmer_loan_kobo ?? 250_000_000),
            allowedTenuresDays: Array.isArray(s.allowed_tenures_days)
              ? (s.allowed_tenures_days as number[])
              : [30, 60, 90],
            latePenaltyPct: Number(s.late_penalty_pct ?? 2),
            graceDays: Number(s.grace_days ?? 3),
          });
        }

        if (appsRes.data && appsRes.data.length > 0) {
          const mappedApps: BusinessCreditApplication[] = appsRes.data.map(
            (row: Record<string, unknown>) => {
              const repsRaw = Array.isArray(row.business_credit_repayments)
                ? (row.business_credit_repayments as Array<Record<string, unknown>>)
                : [];
              return {
                id: String(row.id),
                referenceCode: String(row.reference_code),
                businessType: row.business_type as BusinessCreditType,
                businessName: String(row.business_name),
                applicantName: String(row.applicant_name),
                email: String(row.email),
                phone: String(row.phone),
                state: String(row.state),
                cacOrNinRef: String(row.cac_or_nin_ref),
                bvnLast4: String(row.bvn_last4),
                monthlyRevenueKobo: Number(row.monthly_revenue_kobo ?? 0),
                purpose: String(row.purpose),
                guarantorName: String(row.guarantor_name),
                guarantorPhone: String(row.guarantor_phone),
                bankName: String(row.bank_name),
                accountName: String(row.account_name),
                accountNumber: String(row.account_number),
                requestedAmountKobo: Number(row.requested_amount_kobo ?? 0),
                approvedAmountKobo:
                  row.approved_amount_kobo !== null ? Number(row.approved_amount_kobo) : null,
                tenureDays: Number(row.tenure_days ?? 60),
                monthlyInterestPct: Number(row.monthly_interest_pct ?? 4.5),
                originationFeePct: Number(row.origination_fee_pct ?? 1.5),
                totalRepayableKobo: Number(row.total_repayable_kobo ?? 0),
                partnerLenderName: String(row.partner_lender_name ?? 'Partner Lending Institution'),
                partnerReference: row.partner_reference ? String(row.partner_reference) : undefined,
                disbursedAt: row.disbursed_at ? String(row.disbursed_at).slice(0, 10) : undefined,
                status: row.status as CreditApplicationStatus,
                reviewNote: row.review_note ? String(row.review_note) : undefined,
                createdAt: String(row.created_at).slice(0, 10),
                repayments: repsRaw.map((r) => ({
                  installmentNumber: Number(r.installment_number),
                  dueDate: String(r.due_date),
                  amountDueKobo: Number(r.amount_due_kobo),
                  amountPaidKobo: Number(r.amount_paid_kobo ?? 0),
                  paymentReference: r.payment_reference ? String(r.payment_reference) : undefined,
                  status: r.status as CreditRepaymentItem['status'],
                  paidAt: r.paid_at ? String(r.paid_at).slice(0, 10) : undefined,
                })),
              };
            }
          );
          setApplications(mappedApps);
        }
      } catch (err) {
        reportError(err, { area: 'credit', action: 'hydrate_credit_data' });
      }
    }

    void loadCreditData();
    return () => {
      active = false;
    };
  }, []);

  const updateCreditSettings = (next: CreditSettings) => {
    setCreditSettings(next);
    if (isSupabaseConfigured && supabase) {
      void supabase
        .from('credit_settings')
        .update({
          is_enabled: next.isEnabled,
          partner_lender_name: next.partnerLenderName,
          default_monthly_interest_pct: next.defaultMonthlyInterestPct,
          origination_fee_pct: next.originationFeePct,
          min_loan_kobo: next.minLoanKobo,
          max_restaurant_loan_kobo: next.maxRestaurantLoanKobo,
          max_trader_loan_kobo: next.maxTraderLoanKobo,
          max_farmer_loan_kobo: next.maxFarmerLoanKobo,
          allowed_tenures_days: next.allowedTenuresDays,
          late_penalty_pct: next.latePenaltyPct,
          grace_days: next.graceDays,
          updated_at: new Date().toISOString(),
        })
        .eq('id', true)
        .then(({ error }) => {
          if (error) reportError(error, { area: 'credit', action: 'update_credit_settings' });
        });
    }
    recordAuditEvent(
      'credit_settings_updated',
      next.partnerLenderName,
      `Updated BesideMall Credit defaults: ${next.defaultMonthlyInterestPct}%/mo interest, ${next.originationFeePct}% fee, enabled=${String(
        next.isEnabled
      )}.`
    );
  };

  const submitCreditApplication: CreditContextValue['submitCreditApplication'] = (input) => {
    const quote = calculateBusinessLoanQuote(
      input.requestedAmountKobo,
      input.tenureDays,
      creditSettings.defaultMonthlyInterestPct,
      creditSettings.originationFeePct
    );
    const refCode = `BM-CRD-${Math.floor(1000 + Math.random() * 8999)}`;

    const created: BusinessCreditApplication = {
      id: `crd-${Date.now()}`,
      referenceCode: refCode,
      businessType: input.businessType,
      businessName: input.businessName.trim(),
      applicantName: input.applicantName.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone.trim(),
      state: input.state,
      cacOrNinRef: input.cacOrNinRef.trim(),
      bvnLast4: input.bvnLast4.trim(),
      monthlyRevenueKobo: input.monthlyRevenueKobo,
      purpose: input.purpose.trim(),
      guarantorName: input.guarantorName.trim(),
      guarantorPhone: input.guarantorPhone.trim(),
      bankName: input.bankName.trim(),
      accountName: input.accountName.trim(),
      accountNumber: input.accountNumber.trim(),
      requestedAmountKobo: quote.principalKobo,
      approvedAmountKobo: null,
      tenureDays: input.tenureDays,
      monthlyInterestPct: creditSettings.defaultMonthlyInterestPct,
      originationFeePct: creditSettings.originationFeePct,
      totalRepayableKobo: quote.totalRepayableKobo,
      partnerLenderName: creditSettings.partnerLenderName,
      status: 'submitted',
      createdAt: 'Just now',
      repayments: [],
    };

    setApplications((prev) => [created, ...prev]);

    if (isSupabaseConfigured && supabase) {
      void supabase
        .from('business_credit_applications')
        .insert({
          reference_code: created.referenceCode,
          business_type: created.businessType,
          business_name: created.businessName,
          applicant_name: created.applicantName,
          email: created.email,
          phone: created.phone,
          state: created.state,
          cac_or_nin_ref: created.cacOrNinRef,
          bvn_last4: created.bvnLast4,
          monthly_revenue_kobo: created.monthlyRevenueKobo,
          purpose: created.purpose,
          guarantor_name: created.guarantorName,
          guarantor_phone: created.guarantorPhone,
          bank_name: created.bankName,
          account_name: created.accountName,
          account_number: created.accountNumber,
          requested_amount_kobo: created.requestedAmountKobo,
          tenure_days: created.tenureDays,
          monthly_interest_pct: created.monthlyInterestPct,
          origination_fee_pct: created.originationFeePct,
          total_repayable_kobo: created.totalRepayableKobo,
          partner_lender_name: created.partnerLenderName,
          ndpa_consent_accepted: true,
          ndpa_consent_at: new Date().toISOString(),
        })
        .then(({ error }) => {
          if (error) reportError(error, { area: 'credit', action: 'submit_credit_application' });
        });
    }

    sendPlatformNotification({
      audienceRole: 'direct',
      recipientName: `${created.businessName} (${created.businessType})`,
      channel: 'both',
      title: `BesideMall Credit Application Received (${refCode})`,
      body: `Requested ${formatNairaFromKobo(
        created.requestedAmountKobo
      )} for ${created.tenureDays} days. Once approved by our lending partner, proceeds disburse to ${created.bankName} (${created.accountNumber}).`,
      priority: 'normal',
    });
    recordAuditEvent(
      'business_credit_submitted',
      `${created.businessName} (${created.businessType})`,
      `Submitted ${refCode} for ${formatNairaFromKobo(
        created.requestedAmountKobo
      )} (${created.tenureDays}d) to ${created.bankName}.`
    );

    return created;
  };

  const advanceCreditApplication: CreditContextValue['advanceCreditApplication'] = (
    appId,
    input
  ) => {
    const target = applications.find((a) => a.id === appId);
    if (!target) return;

    const effectivePrincipal =
      input.approvedAmountKobo ?? target.approvedAmountKobo ?? target.requestedAmountKobo;
    const effectiveInterest = input.monthlyInterestPct ?? target.monthlyInterestPct;
    const quote = calculateBusinessLoanQuote(
      effectivePrincipal,
      target.tenureDays,
      effectiveInterest,
      target.originationFeePct
    );

    const isDisbursing =
      input.status === 'disbursed' || input.status === 'repaying';
    const nextRepayments =
      isDisbursing && target.repayments.length === 0
        ? buildRepaymentSchedule(quote.totalRepayableKobo, target.tenureDays)
        : target.repayments;

    setApplications((prev) =>
      prev.map((a) =>
        a.id === appId
          ? {
              ...a,
              status: isDisbursing ? 'repaying' : input.status,
              approvedAmountKobo: quote.principalKobo,
              monthlyInterestPct: effectiveInterest,
              totalRepayableKobo: quote.totalRepayableKobo,
              partnerReference: input.partnerReference?.trim() || a.partnerReference,
              reviewNote: input.reviewNote?.trim() || a.reviewNote,
              disbursedAt: isDisbursing
                ? a.disbursedAt ?? new Date().toISOString().slice(0, 10)
                : a.disbursedAt,
              repayments: nextRepayments,
            }
          : a
      )
    );

    sendPlatformNotification({
      audienceRole: 'direct',
      recipientName: `${target.businessName} (${target.businessType})`,
      channel: 'both',
      title: `BesideMall Credit Update (${target.referenceCode})`,
      body: isDisbursing
        ? `Partner disbursement confirmed (${input.partnerReference || target.partnerReference || 'settled'}). Net funds sent to ${target.bankName} ${target.accountNumber}.`
        : `Your business credit status moved to ${input.status.replace('_', ' ')}.`,
      priority: 'high',
    });

    recordAuditEvent(
      `business_credit_${input.status}`,
      `${target.businessName} (${target.referenceCode})`,
      `Amount ${formatNairaFromKobo(quote.principalKobo)} @ ${effectiveInterest}%/mo · Partner ref: ${
        input.partnerReference || target.partnerReference || 'N/A'
      }.`
    );
  };

  const markRepaymentPaid: CreditContextValue['markRepaymentPaid'] = (
    appId,
    installmentNumber,
    paymentReference
  ) => {
    const target = applications.find((a) => a.id === appId);
    if (!target) return;

    const today = new Date().toISOString().slice(0, 10);
    setApplications((prev) =>
      prev.map((a) => {
        if (a.id !== appId) return a;
        const updatedRepayments = a.repayments.map((r) =>
          r.installmentNumber === installmentNumber
            ? {
                ...r,
                status: 'paid' as const,
                amountPaidKobo: r.amountDueKobo,
                paymentReference: paymentReference.trim() || `REP-${Date.now().toString().slice(-6)}`,
                paidAt: today,
              }
            : r
        );
        const allPaid =
          updatedRepayments.length > 0 &&
          updatedRepayments.every((r) => r.status === 'paid');
        return {
          ...a,
          repayments: updatedRepayments,
          status: allPaid ? 'repaid' : 'repaying',
        };
      })
    );

    recordAuditEvent(
      'business_credit_repayment_verified',
      `${target.businessName} (${target.referenceCode})`,
      `Marked installment #${installmentNumber} paid (${paymentReference || 'verified'}).`
    );
  };

  return (
    <CreditContext.Provider
      value={{
        creditSettings,
        applications,
        updateCreditSettings,
        submitCreditApplication,
        advanceCreditApplication,
        markRepaymentPaid,
      }}
    >
      {children}
    </CreditContext.Provider>
  );
};

export function useCredit(): CreditContextValue {
  const ctx = useContext(CreditContext);
  if (!ctx) {
    throw new Error('useCredit must be used inside CreditProvider');
  }
  return ctx;
}
