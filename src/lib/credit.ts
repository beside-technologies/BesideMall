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
  installmentNumber: number;
  dueDate: string;
  amountDueKobo: number;
  amountPaidKobo: number;
  paymentReference?: string;
  status: 'upcoming' | 'paid' | 'overdue';
  paidAt?: string;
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
  partnerLenderName: 'Partner Lending Institution',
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
  installmentCount: number;
  perInstallmentKobo: number;
} {
  const safePrincipal = Math.max(0, Math.round(principalKobo));
  const months = Math.max(1, Math.round(tenureDays / 30));
  const interestKobo = applyBasisPointsKobo(safePrincipal, monthlyInterestPct * months);
  const originationFeeKobo = applyBasisPointsKobo(safePrincipal, originationFeePct);
  const netDisbursementKobo = Math.max(0, safePrincipal - originationFeeKobo);
  const totalRepayableKobo = safePrincipal + interestKobo;
  const installmentCount = months;
  const perInstallmentKobo = allocateKoboShares(totalRepayableKobo, installmentCount)[0];

  return {
    principalKobo: safePrincipal,
    months,
    interestKobo,
    originationFeeKobo,
    netDisbursementKobo,
    totalRepayableKobo,
    installmentCount,
    perInstallmentKobo,
  };
}
