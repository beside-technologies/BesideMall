import { allocateKoboShares, applyBasisPointsKobo } from './money.ts';

export type BusinessCreditType = 'restaurant' | 'trader' | 'farmer';

export type CreditApplicationStatus =
  | 'submitted'
  | 'under_review'
  | 'partner_submitted'
  | 'approved'
  | 'disbursed'
  | 'repaying'
  | 'repaid'
  | 'rejected'
  | 'defaulted';

export interface CreditSettings {
  isEnabled: boolean;
  partnerLenderName: string;
  defaultMonthlyInterestPct: number;
  originationFeePct: number;
  minLoanKobo: number;
  maxRestaurantLoanKobo: number;
  maxTraderLoanKobo: number;
  maxFarmerLoanKobo: number;
  allowedTenuresDays: number[];
  latePenaltyPct: number;
  graceDays: number;
}

export interface CreditRepaymentItem {
  id?: string;
  installmentNumber: number;
  dueDate: string;
  amountDueKobo: number;
  amountPaidKobo: number;
  paymentReference?: string;
  status: 'upcoming' | 'paid' | 'overdue';
  paidAt?: string;
}

export interface PartnerCreditOffer {
  id: string;
  application_id: string;
  partner_name: string;
  partner_reference: string;
  principal_kobo: number;
  interest_basis: 'flat' | 'reducing';
  monthly_rate_pct: number;
  origination_fee_kobo: number;
  net_disbursement_kobo: number;
  total_repayable_kobo: number;
  effective_apr_pct: number | null;
  tenure_days: number;
  late_penalty_terms: string;
  installment_schedule_json: Array<{
    installment_number: number;
    due_date: string;
    amount_due_kobo: number;
  }>;
  offer_status: 'offered' | 'accepted' | 'declined' | 'expired';
  expires_at: string;
  accepted_at: string | null;
  created_at: string;
}

export interface BusinessCreditApplication {
  id: string;
  referenceCode: string;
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
  approvedAmountKobo: number | null;
  tenureDays: number;
  monthlyInterestPct: number;
  originationFeePct: number;
  totalRepayableKobo: number;
  partnerLenderName: string;
  partnerReference?: string;
  disbursedAt?: string;
  status: CreditApplicationStatus;
  reviewNote?: string;
  createdAt: string;
  repayments: CreditRepaymentItem[];
}

export const INITIAL_CREDIT_SETTINGS: CreditSettings = {
  isEnabled: true,
  partnerLenderName: 'Licensed Partner Microfinance Bank',
  defaultMonthlyInterestPct: 4.5,
  originationFeePct: 1.5,
  minLoanKobo: 10_000_000, // ₦100,000
  maxRestaurantLoanKobo: 500_000_000, // ₦5,000,000
  maxTraderLoanKobo: 300_000_000, // ₦3,000,000
  maxFarmerLoanKobo: 250_000_000, // ₦2,500,000
  allowedTenuresDays: [30, 60, 90],
  latePenaltyPct: 2.0,
  graceDays: 3,
};

export function getMaxCreditLimitKobo(
  businessType: BusinessCreditType,
  settings: CreditSettings
): number {
  if (businessType === 'restaurant') return settings.maxRestaurantLoanKobo;
  if (businessType === 'farmer') return settings.maxFarmerLoanKobo;
  return settings.maxTraderLoanKobo;
}

/**
 * Shared single-source-of-truth installment schedule builder (Guide 3.4).
 * Uses allocateKoboShares so quoted installment amounts and generated schedules
 * match down to the exact single kobo.
 */
export function buildCreditInstallmentSchedule(
  totalRepayableKobo: number,
  installmentCount: number,
  startIsoDate = new Date().toISOString()
): CreditRepaymentItem[] {
  const safeCount = Math.max(1, Math.round(installmentCount));
  const shares = allocateKoboShares(Math.max(0, Math.round(totalRepayableKobo)), safeCount);
  const baseMs = Date.parse(startIsoDate) || Date.now();

  return shares.map((shareKobo, idx) => {
    const due = new Date(baseMs + (idx + 1) * 30 * 24 * 60 * 60 * 1000);
    return {
      installmentNumber: idx + 1,
      dueDate: due.toISOString().slice(0, 10),
      amountDueKobo: shareKobo,
      amountPaidKobo: 0,
      status: 'upcoming',
    };
  });
}

/**
 * Indicative estimator ONLY - final terms are set by the licensed partner lender.
 */
export function calculateBusinessLoanQuote(
  principalKobo: number,
  tenureDays: number,
  monthlyInterestPct: number,
  originationFeePct: number
): {
  principalKobo: number;
  months: number;
  interestKobo: number;
  originationFeeKobo: number;
  netDisbursementKobo: number;
  totalRepayableKobo: number;
  totalCostKobo: number;
  effectiveAnnualizedPct: number;
  installmentCount: number;
  installmentSharesKobo: number[];
  perInstallmentKobo: number;
} {
  const safePrincipal = Math.max(0, Math.round(principalKobo));
  const safeTenure = Math.max(30, Math.round(tenureDays));
  const months = Math.max(1, Math.round(safeTenure / 30));
  const interestKobo = applyBasisPointsKobo(safePrincipal, monthlyInterestPct * months);
  const originationFeeKobo = applyBasisPointsKobo(safePrincipal, originationFeePct);
  const netDisbursementKobo = Math.max(0, safePrincipal - originationFeeKobo);
  const totalRepayableKobo = safePrincipal + interestKobo;
  const totalCostKobo = interestKobo + originationFeeKobo;
  const installmentCount = months;
  const installmentSharesKobo = allocateKoboShares(totalRepayableKobo, installmentCount);

  // Honest simple annualized cost relative to actual net cash received
  const effectiveAnnualizedPct =
    netDisbursementKobo > 0
      ? Number((((totalCostKobo / netDisbursementKobo) * (365 / safeTenure)) * 100).toFixed(1))
      : 0;

  return {
    principalKobo: safePrincipal,
    months,
    interestKobo,
    originationFeeKobo,
    netDisbursementKobo,
    totalRepayableKobo,
    totalCostKobo,
    effectiveAnnualizedPct,
    installmentCount,
    installmentSharesKobo,
    perInstallmentKobo: installmentSharesKobo[0] ?? 0,
  };
}
