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
  updateInstallmentSettings: (next: InstallmentSettings) => Promise<void>;
  updatePlatformSettings: (next: PlatformSettings) => Promise<void>;
  saveBankAccount: (acct: Omit<CorporateBankAccount, 'id'> & { id?: string }) => Promise<void>;
  toggleBankAccount: (id: string) => Promise<void>;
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
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>(INITIAL_PLATFORM_SETTINGS);
  const [installmentSettings, setInstallmentSettings] = useState<InstallmentSettings>(
    INITIAL_INSTALLMENT_SETTINGS
  );
  const [bankAccounts, setBankAccounts] = useState<CorporateBankAccount[]>([]);
  const [priceChangeRequests, setPriceChangeRequests] =
    useState<PriceChangeRequest[]>(INITIAL_PRICE_REQUESTS);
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

  const activeZone = resolveZoneForState(selectedState, preferHubPickup);

  const updateInstallmentSettings = async (next: InstallmentSettings) => {
    setInstallmentSettings(next);
    if (isSupabaseConfigured && supabase) {
      await supabase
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
    }
  };

  const updatePlatformSettings = async (next: PlatformSettings) => {
    setPlatformSettings(next);
    if (isSupabaseConfigured && supabase) {
      await supabase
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
        })
        .eq('id', 1);
    }
  };

  const saveBankAccount = async (acct: Omit<CorporateBankAccount, 'id'> & { id?: string }) => {
    const id = acct.id ?? `bank-${Date.now()}`;
    const record: CorporateBankAccount = { ...acct, id };
    setBankAccounts((prev) => {
      const exists = prev.some((b) => b.id === id);
      return exists ? prev.map((b) => (b.id === id ? record : b)) : [...prev, record];
    });
  };

  const toggleBankAccount = async (id: string) => {
    setBankAccounts((prev) =>
      prev.map((b) => (b.id === id ? { ...b, isActive: !b.isActive } : b))
    );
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
