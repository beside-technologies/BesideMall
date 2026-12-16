import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  INITIAL_AD_CAMPAIGNS,
  INITIAL_INSTALLMENT_SETTINGS,
  INITIAL_PLATFORM_SETTINGS,
  INITIAL_PRICE_REQUESTS,
  type AdCampaign,
  type CorporateBankAccount,
  type InstallmentSettings,
  type PlatformSettings,
  type PriceChangeRequest,
} from '../lib/settings.ts';
import { resolveZoneForState, type DeliveryZone } from '../lib/catalogData.ts';
import { isSupabaseConfigured, supabase } from '../lib/supabase.ts';
import { useAuth } from './AuthContext.tsx';

interface SettingsContextValue {
  platformSettings: PlatformSettings;
  installmentSettings: InstallmentSettings;
  bankAccounts: CorporateBankAccount[];
  priceChangeRequests: PriceChangeRequest[];
  approvedPriceOverrides: Record<string, { soloPriceKobo: number; groupPriceKobo: number | null }>;
  adCampaigns: AdCampaign[];
  selectedState: string;
  preferHubPickup: boolean;
  activeZone: DeliveryZone;
  setSelectedState: (stateName: string) => void;
  setPreferHubPickup: (val: boolean) => void;
  updateInstallmentSettings: (next: InstallmentSettings) => Promise<{ ok: boolean; error?: string }>;
  updatePlatformSettings: (next: PlatformSettings) => Promise<{ ok: boolean; error?: string }>;
  saveBankAccount: (acct: Omit<CorporateBankAccount, 'id'> & { id?: string }) => Promise<{ ok: boolean; error?: string }>;
  toggleBankAccount: (id: string) => Promise<{ ok: boolean; error?: string }>;
  submitPriceChangeRequest: (
    req: Omit<PriceChangeRequest, 'id' | 'status' | 'createdAt'>
  ) => void;
  reviewPriceChangeRequest: (
    id: string,
    decision: 'approved' | 'rejected',
    note?: string
  ) => void;
  createAdCampaign: (ad: Omit<AdCampaign, 'id'>) => void;
  updateAdStatus: (id: string, status: AdCampaign['status']) => void;
}

const SettingsContext = createContext<SettingsContextValue | undefined>(undefined);

export const SettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>(INITIAL_PLATFORM_SETTINGS);
  const [installmentSettings, setInstallmentSettings] = useState<InstallmentSettings>(
    INITIAL_INSTALLMENT_SETTINGS
  );
  const [bankAccounts, setBankAccounts] = useState<CorporateBankAccount[]>([]);
  const [priceChangeRequests, setPriceChangeRequests] = useState<PriceChangeRequest[]>(
    isSupabaseConfigured ? [] : INITIAL_PRICE_REQUESTS
  );
  const [approvedPriceOverrides, setApprovedPriceOverrides] = useState<
    Record<string, { soloPriceKobo: number; groupPriceKobo: number | null }>
  >({});
  const [adCampaigns, setAdCampaigns] = useState<AdCampaign[]>(INITIAL_AD_CAMPAIGNS);
  const [selectedState, setSelectedState] = useState<string>('Lagos');
  const [preferHubPickup, setPreferHubPickup] = useState<boolean>(false);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    let active = true;

    async function loadSettings() {
      if (!supabase) return;
      const [platRes, instRes] = await Promise.all([
        supabase.from('platform_settings').select('*').eq('id', 1).maybeSingle(),
        supabase.from('installment_settings').select('*').eq('id', 1).maybeSingle(),
      ]);

      if (!active) return;

      if (platRes.data) {
        const d = platRes.data;
        setPlatformSettings((prev) => ({
          ...prev,
          defaultVendorCommissionPct: Number(d.default_vendor_commission_pct),
          defaultFarmerCommissionPct: Number(d.default_farmer_commission_pct ?? prev.defaultFarmerCommissionPct),
          defaultTraderCommissionPct: Number(d.default_trader_commission_pct ?? prev.defaultTraderCommissionPct),
          defaultRestaurantCommissionPct: Number(d.default_restaurant_commission_pct ?? prev.defaultRestaurantCommissionPct),
          giftWrapFeeKobo: Number(d.gift_wrap_fee_kobo),
          poolCaptainRewardType: d.pool_captain_reward_type,
          poolCaptainRewardValue: Number(d.pool_captain_reward_value),
          escrowInspectionHours: Number(d.escrow_inspection_hours),
          nonPerishableReturnWindowDays: Number(d.non_perishable_return_window_days),
          perishablePhotoDisputeHours: Number(d.perishable_photo_dispute_hours),
          defaultReturnShippingPayer: d.default_return_shipping_payer,
          wave1RiderMinScore: Number(d.wave1_rider_min_score),
          wave1DurationMins: Number(d.wave1_duration_mins),
          opsEscalationTimeoutMins: Number(d.ops_escalation_timeout_mins),
          giftReadyMinScore: Number(d.gift_ready_min_score),
          vendorWarningScore: Number(d.vendor_warning_score),
          vendorSuspendScore: Number(d.vendor_suspend_score),
          riderQueryResponseHours: Number(d.rider_query_response_hours),
          riderStrikeLimit: Number(d.rider_strike_limit),
          riderStrikeWindowDays: Number(d.rider_strike_window_days),
          giftClaimExpiryDays: Number(d.gift_claim_expiry_days),
          stockHoldMinutes: Number(d.stock_hold_minutes),
          maxBikeWeightKg: Number(d.max_bike_weight_kg ?? prev.maxBikeWeightKg),
          weightTolerancePct: Number(d.weight_tolerance_pct ?? prev.weightTolerancePct),
          showDemoFill: d.show_demo_fill !== undefined ? Boolean(d.show_demo_fill) : prev.showDemoFill,
          demoFillThreshold: Number(d.demo_fill_threshold ?? prev.demoFillThreshold),
          autoApproveVendorMinScore: Number(d.auto_approve_vendor_min_score ?? prev.autoApproveVendorMinScore),
          enableBankTransfer:
            d.enable_bank_transfer !== undefined ? Boolean(d.enable_bank_transfer) : prev.enableBankTransfer,
          enablePaystack:
            d.enable_paystack !== undefined ? Boolean(d.enable_paystack) : prev.enablePaystack,
          enableFlutterwave:
            d.enable_flutterwave !== undefined ? Boolean(d.enable_flutterwave) : prev.enableFlutterwave,
          defaultPaymentMethod:
            d.default_payment_method === 'paystack' || d.default_payment_method === 'flutterwave'
              ? d.default_payment_method
              : 'bank_transfer',
          referralProgramEnabled:
            d.referral_program_enabled !== undefined
              ? Boolean(d.referral_program_enabled)
              : prev.referralProgramEnabled,
          referralRewardKobo:
            d.referral_reward_kobo !== undefined
              ? Number(d.referral_reward_kobo)
              : prev.referralRewardKobo,
          adminIdleTimeoutMins:
            typeof d.extra_config?.admin_idle_timeout_mins === 'number'
              ? Math.max(5, Math.min(240, Number(d.extra_config.admin_idle_timeout_mins)))
              : prev.adminIdleTimeoutMins,
          adminLockOnPortalLeave:
            typeof d.extra_config?.admin_lock_on_portal_leave === 'boolean'
              ? Boolean(d.extra_config.admin_lock_on_portal_leave)
              : prev.adminLockOnPortalLeave,
        }));
      }

      if (instRes.data) {
        const d = instRes.data;
        setInstallmentSettings({
          isEnabled: Boolean(d.is_enabled),
          defaultDepositPct: Number(d.default_deposit_pct),
          defaultWindowMinDays: Number(d.default_window_min_days),
          defaultWindowMaxDays: Number(d.default_window_max_days),
          defaultGraceHours: Number(d.default_grace_hours),
          minOrderAmountKobo: Number(d.min_order_amount_kobo),
          reminderOffsetsDays: Array.isArray(d.reminder_offsets_days)
            ? d.reminder_offsets_days.map(Number)
            : [5, 7, 10],
        });
      }
    }

    loadSettings();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase || !user) {
      if (isSupabaseConfigured) setBankAccounts([]);
      return;
    }
    let active = true;
    async function loadBankAccounts() {
      if (!supabase) return;
      const { data } = await supabase
        .from('bank_accounts')
        .select('id, bank_name, account_name, account_number, instructions, is_active')
        .order('created_at', { ascending: false });
      if (active && Array.isArray(data)) {
        setBankAccounts(
          data.map((b) => ({
            id: String(b.id),
            bankName: String(b.bank_name),
            accountName: String(b.account_name),
            accountNumber: String(b.account_number),
            instructions: String(b.instructions ?? ''),
            isActive: Boolean(b.is_active),
          }))
        );
      }
    }
    void loadBankAccounts();
    return () => {
      active = false;
    };
  }, [user?.id]);

  const activeZone = resolveZoneForState(selectedState, preferHubPickup);

  const updateInstallmentSettings = async (
    next: InstallmentSettings
  ): Promise<{ ok: boolean; error?: string }> => {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('installment_settings')
        .update({
          is_enabled: next.isEnabled,
          default_deposit_pct: next.defaultDepositPct,
          default_window_min_days: next.defaultWindowMinDays,
          default_window_max_days: next.defaultWindowMaxDays,
          default_grace_hours: next.defaultGraceHours,
          min_order_amount_kobo: next.minOrderAmountKobo,
          reminder_offsets_days: next.reminderOffsetsDays,
        })
        .eq('id', 1);
      if (error) return { ok: false, error: error.message };
    }
    setInstallmentSettings(next);
    return { ok: true };
  };

  const updatePlatformSettings = async (
    next: PlatformSettings
  ): Promise<{ ok: boolean; error?: string }> => {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('platform_settings')
        .update({
          default_vendor_commission_pct: next.defaultVendorCommissionPct,
          default_farmer_commission_pct: next.defaultFarmerCommissionPct,
          default_trader_commission_pct: next.defaultTraderCommissionPct,
          default_restaurant_commission_pct: next.defaultRestaurantCommissionPct,
          gift_wrap_fee_kobo: next.giftWrapFeeKobo,
          pool_captain_reward_type: next.poolCaptainRewardType,
          pool_captain_reward_value: next.poolCaptainRewardValue,
          escrow_inspection_hours: next.escrowInspectionHours,
          non_perishable_return_window_days: next.nonPerishableReturnWindowDays,
          perishable_photo_dispute_hours: next.perishablePhotoDisputeHours,
          default_return_shipping_payer: next.defaultReturnShippingPayer,
          wave1_rider_min_score: next.wave1RiderMinScore,
          wave1_duration_mins: next.wave1DurationMins,
          ops_escalation_timeout_mins: next.opsEscalationTimeoutMins,
          gift_ready_min_score: next.giftReadyMinScore,
          vendor_warning_score: next.vendorWarningScore,
          vendor_suspend_score: next.vendorSuspendScore,
          rider_query_response_hours: next.riderQueryResponseHours,
          rider_strike_limit: next.riderStrikeLimit,
          rider_strike_window_days: next.riderStrikeWindowDays,
          gift_claim_expiry_days: next.giftClaimExpiryDays,
          stock_hold_minutes: next.stockHoldMinutes,
          max_bike_weight_kg: next.maxBikeWeightKg,
          weight_tolerance_pct: next.weightTolerancePct,
          show_demo_fill: next.showDemoFill,
          demo_fill_threshold: next.demoFillThreshold,
          auto_approve_vendor_min_score: next.autoApproveVendorMinScore,
          enable_bank_transfer: next.enableBankTransfer,
          enable_paystack: next.enablePaystack,
          enable_flutterwave: next.enableFlutterwave,
          default_payment_method: next.defaultPaymentMethod,
          referral_program_enabled: next.referralProgramEnabled,
          referral_reward_kobo: next.referralRewardKobo,
          extra_config: {
            admin_idle_timeout_mins: Math.max(5, Math.min(240, Math.round(next.adminIdleTimeoutMins || 30))),
            admin_lock_on_portal_leave: Boolean(next.adminLockOnPortalLeave),
          },
        })
        .eq('id', 1);
      if (error) return { ok: false, error: error.message };
    }
    setPlatformSettings(next);
    return { ok: true };
  };

  const saveBankAccount = async (
    acct: Omit<CorporateBankAccount, 'id'> & { id?: string }
  ): Promise<{ ok: boolean; error?: string }> => {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.rpc('upsert_corporate_bank_account', {
        p_account_id: acct.id ?? null,
        p_bank_name: acct.bankName,
        p_account_name: acct.accountName,
        p_account_number: acct.accountNumber,
        p_instructions: acct.instructions,
        p_is_active: acct.isActive,
      });
      if (error) return { ok: false, error: error.message };
      const savedId = String((data as { id?: string } | null)?.id ?? acct.id ?? `bank-${Date.now()}`);
      const record: CorporateBankAccount = { ...acct, id: savedId };
      setBankAccounts((prev) => {
        const exists = prev.some((b) => b.id === savedId);
        return exists ? prev.map((b) => (b.id === savedId ? record : b)) : [record, ...prev];
      });
      return { ok: true };
    }

    const id = acct.id ?? `bank-${Date.now()}`;
    const record: CorporateBankAccount = { ...acct, id };
    setBankAccounts((prev) => {
      const exists = prev.some((b) => b.id === id);
      return exists ? prev.map((b) => (b.id === id ? record : b)) : [record, ...prev];
    });
    return { ok: true };
  };

  const toggleBankAccount = async (id: string): Promise<{ ok: boolean; error?: string }> => {
    const target = bankAccounts.find((b) => b.id === id);
    if (!target) return { ok: false, error: 'Account not found' };
    const nextActive = !target.isActive;

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.rpc('toggle_corporate_bank_account', {
        p_account_id: id,
        p_is_active: nextActive,
      });
      if (error) return { ok: false, error: error.message };
    }

    setBankAccounts((prev) =>
      prev.map((b) => (b.id === id ? { ...b, isActive: nextActive } : b))
    );
    return { ok: true };
  };

  const submitPriceChangeRequest = (
    req: Omit<PriceChangeRequest, 'id' | 'status' | 'createdAt'>
  ) => {
    setPriceChangeRequests((prev) => [
      {
        ...req,
        id: `pcr-${Date.now()}`,
        status: 'pending_review',
        createdAt: new Date().toISOString(),
      },
      ...prev,
    ]);
  };

  const reviewPriceChangeRequest = (
    id: string,
    decision: 'approved' | 'rejected',
    note?: string
  ) => {
    const target = priceChangeRequests.find((r) => r.id === id);
    if (!target) return;

    setPriceChangeRequests((prev) =>
      prev.map((r) => (r.id === id ? { ...r, status: decision, reviewNote: note } : r))
    );

    if (decision === 'approved') {
      setApprovedPriceOverrides((prev) => ({
        ...prev,
        [target.productId]: {
          soloPriceKobo: target.requestedSoloPriceKobo,
          groupPriceKobo: target.requestedGroupPriceKobo,
        },
      }));
    }
  };

  const createAdCampaign = (ad: Omit<AdCampaign, 'id'>) => {
    setAdCampaigns((prev) => [{ ...ad, id: `ad-${Date.now()}` }, ...prev]);
  };

  const updateAdStatus = (id: string, status: AdCampaign['status']) => {
    setAdCampaigns((prev) => prev.map((a) => (a.id === id ? { ...a, status } : a)));
  };

  return (
    <SettingsContext.Provider
      value={{
        platformSettings,
        installmentSettings,
        bankAccounts,
        priceChangeRequests,
        approvedPriceOverrides,
        adCampaigns,
        selectedState,
        preferHubPickup,
        activeZone,
        setSelectedState,
        setPreferHubPickup,
        updateInstallmentSettings,
        updatePlatformSettings,
        saveBankAccount,
        toggleBankAccount,
        submitPriceChangeRequest,
        reviewPriceChangeRequest,
        createAdCampaign,
        updateAdStatus,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
};

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used inside SettingsProvider');
  return ctx;
}
