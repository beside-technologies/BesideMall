import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from '../lib/supabase.ts';
import type { BusinessCreditType, PartnerCreditOffer } from '../lib/credit.ts';

export interface LiveCreditApplicationRow {
  id: string;
  reference_code: string;
  business_type: BusinessCreditType;
  business_name: string;
  applicant_name: string;
  email: string;
  phone: string;
  state: string;
  requested_amount_kobo: number;
  approved_amount_kobo: number | null;
  tenure_days: number;
  total_repayable_kobo: number;
  partner_lender_name: string;
  partner_reference: string | null;
  status: string;
  review_note: string | null;
  created_at: string;
  disbursed_at: string | null;
  offers: PartnerCreditOffer[];
  repayments: Array<{
    id: string;
    installment_number: number;
    due_date: string;
    amount_due_kobo: number;
    amount_paid_kobo: number;
    payment_reference: string | null;
    status: 'upcoming' | 'paid' | 'overdue';
    paid_at: string | null;
  }>;
}

export function useMyCreditApplications(enabled = true) {
  return useQuery<LiveCreditApplicationRow[]>({
    queryKey: ['my-credit-applications'],
    enabled: Boolean(enabled && isSupabaseConfigured && supabase),
    staleTime: 15_000,
    queryFn: async () => {
      if (!supabase) return [];
      const { data, error } = await supabase.rpc('get_my_credit_applications');
      if (error) throw new Error(error.message);
      return Array.isArray(data) ? (data as LiveCreditApplicationRow[]) : [];
    },
  });
}

export function useSubmitCreditApplication() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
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
      ndpaConsent: boolean;
    }) => {
      if (!isSupabaseConfigured || !supabase) {
        throw new Error('Supabase is not configured. Cannot submit finance application.');
      }
      const { data, error } = await supabase.rpc('submit_credit_application', {
        p_business_type: input.businessType,
        p_business_name: input.businessName,
        p_applicant_name: input.applicantName,
        p_email: input.email,
        p_phone: input.phone,
        p_state: input.state,
        p_cac_or_nin_ref: input.cacOrNinRef,
        p_bvn_last4: input.bvnLast4,
        p_monthly_revenue_kobo: input.monthlyRevenueKobo,
        p_purpose: input.purpose,
        p_guarantor_name: input.guarantorName,
        p_guarantor_phone: input.guarantorPhone,
        p_bank_name: input.bankName,
        p_account_name: input.accountName,
        p_account_number: input.accountNumber,
        p_requested_amount_kobo: input.requestedAmountKobo,
        p_tenure_days: input.tenureDays,
        p_ndpa_consent: input.ndpaConsent,
      });
      if (error) throw new Error(error.message);
      return data as { ok: boolean; id: string; reference_code: string; status: string };
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['my-credit-applications'] }),
  });
}

export function useAcceptCreditOffer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (offerId: string) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('accept_credit_offer', {
        p_offer_id: offerId,
        p_user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
      });
      if (error) throw new Error(error.message);
      return data as { ok: boolean; offer_id: string; installments_created: number };
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['my-credit-applications'] }),
  });
}
