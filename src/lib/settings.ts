export interface InstallmentSettings {
  isEnabled: boolean;
  defaultDepositPct: number;
  defaultWindowMinDays: number;
  defaultWindowMaxDays: number;
  defaultGraceHours: number;
  minOrderAmountKobo: number;
  reminderOffsetsDays: number[];
}

export type PaymentMethodOption = 'bank_transfer' | 'paystack' | 'flutterwave';

export interface PlatformSettings {
  defaultVendorCommissionPct: number;
  defaultFarmerCommissionPct: number;
  defaultTraderCommissionPct: number;
  defaultRestaurantCommissionPct: number;
  giftWrapFeeKobo: number;
  poolCaptainRewardType: 'percent' | 'flat_kobo' | 'disabled';
  poolCaptainRewardValue: number;
  escrowInspectionHours: number;
  nonPerishableReturnWindowDays: number;
  perishablePhotoDisputeHours: number;
  defaultReturnShippingPayer: 'vendor' | 'customer' | 'rider' | 'platform' | 'split';
  wave1RiderMinScore: number;
  wave1DurationMins: number;
  opsEscalationTimeoutMins: number;
  giftReadyMinScore: number;
  vendorWarningScore: number;
  vendorSuspendScore: number;
  riderQueryResponseHours: number;
  riderStrikeLimit: number;
  riderStrikeWindowDays: number;
  giftClaimExpiryDays: number;
  stockHoldMinutes: number;
  maxBikeWeightKg: number;
  weightTolerancePct: number;
  showDemoFill: boolean;
  demoFillThreshold: number;
  autoApproveVendorMinScore: number;
  enableBankTransfer: boolean;
  enablePaystack: boolean;
  enableFlutterwave: boolean;
  defaultPaymentMethod: PaymentMethodOption;
  referralProgramEnabled: boolean;
  referralRewardKobo: number;
  adminIdleTimeoutMins: number;
  adminLockOnPortalLeave: boolean;
}

export function getEnabledPaymentMethods(settings: PlatformSettings): {
  methods: PaymentMethodOption[];
  defaultMethod: PaymentMethodOption | null;
} {
  const methods: PaymentMethodOption[] = [];
  if (settings.enableBankTransfer) methods.push('bank_transfer');
  if (settings.enablePaystack) methods.push('paystack');
  if (settings.enableFlutterwave) methods.push('flutterwave');

  const defaultMethod = methods.includes(settings.defaultPaymentMethod)
    ? settings.defaultPaymentMethod
    : methods[0] ?? null;

  return { methods, defaultMethod };
}

export interface CorporateBankAccount {
  id: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
  instructions: string;
  isActive: boolean;
}

export interface PriceChangeRequest {
  id: string;
  productId: string;
  productTitle: string;
  vendorName: string;
  currentSoloPriceKobo: number;
  requestedSoloPriceKobo: number;
  currentGroupPriceKobo: number | null;
  requestedGroupPriceKobo: number | null;
  reason: string;
  status: 'pending_review' | 'approved' | 'rejected';
  reviewNote?: string;
  createdAt: string;
}

export interface AdCampaign {
  id: string;
  placement: 'home_banner' | 'category_top' | 'search_boost';
  title: string;
  subtitle: string;
  ctaLabel: string;
  targetUrl: string;
  targetStates: string[] | null;
  feeKobo: number;
  status: 'pending_approval' | 'active' | 'paused' | 'ended' | 'rejected';
}

export function resolveEffectiveCommissionPct(
  role: 'farmer' | 'trader' | 'restaurant',
  settings: PlatformSettings,
  customOverridePct?: number | null
): { commissionPct: number; isCustomOverride: boolean } {
  if (customOverridePct !== null && customOverridePct !== undefined && Number.isFinite(customOverridePct)) {
    return {
      commissionPct: Math.max(0, Math.min(50, Number(customOverridePct))),
      isCustomOverride: true,
    };
  }

  const roleDefault =
    role === 'farmer'
      ? settings.defaultFarmerCommissionPct
      : role === 'restaurant'
      ? settings.defaultRestaurantCommissionPct
      : settings.defaultTraderCommissionPct;

  return {
    commissionPct: Math.max(0, Math.min(50, roleDefault)),
    isCustomOverride: false,
  };
}

export const INITIAL_INSTALLMENT_SETTINGS: InstallmentSettings = {
  isEnabled: true,
  defaultDepositPct: 50,
  defaultWindowMinDays: 7,
  defaultWindowMaxDays: 10,
  defaultGraceHours: 24,
  minOrderAmountKobo: 1_000_000,
  reminderOffsetsDays: [5, 7, 10],
};

export const INITIAL_PLATFORM_SETTINGS: PlatformSettings = {
  defaultVendorCommissionPct: 8,
  defaultFarmerCommissionPct: 6,
  defaultTraderCommissionPct: 8,
  defaultRestaurantCommissionPct: 3,
  giftWrapFeeKobo: 150_000,
  poolCaptainRewardType: 'percent',
  poolCaptainRewardValue: 2,
  escrowInspectionHours: 24,
  nonPerishableReturnWindowDays: 7,
  perishablePhotoDisputeHours: 6,
  defaultReturnShippingPayer: 'vendor',
  wave1RiderMinScore: 4.2,
  wave1DurationMins: 5,
  opsEscalationTimeoutMins: 15,
  giftReadyMinScore: 4.2,
  vendorWarningScore: 3.5,
  vendorSuspendScore: 3.0,
  riderQueryResponseHours: 24,
  riderStrikeLimit: 3,
  riderStrikeWindowDays: 30,
  giftClaimExpiryDays: 14,
  stockHoldMinutes: 60,
  maxBikeWeightKg: 25,
  weightTolerancePct: 2,
  showDemoFill: true,
  demoFillThreshold: 12,
  autoApproveVendorMinScore: 4.7,
  enableBankTransfer: true,
  enablePaystack: false,
  enableFlutterwave: false,
  defaultPaymentMethod: 'bank_transfer',
  referralProgramEnabled: false,
  referralRewardKobo: 100_000,
  adminIdleTimeoutMins: 30,
  adminLockOnPortalLeave: true,
};

export const INITIAL_PRICE_REQUESTS: PriceChangeRequest[] = [
  {
    id: 'pcr-1',
    productId: 'prod-rice-25kg',
    productTitle: 'Stone-Free Parboiled Local Rice (25 kg)',
    vendorName: 'AgroBridge Mills Abuja',
    currentSoloPriceKobo: 5_200_000,
    requestedSoloPriceKobo: 5_450_000,
    currentGroupPriceKobo: 4_550_000,
    requestedGroupPriceKobo: 4_750_000,
    reason: 'New paddy harvest transport adjustment from Niger corridor.',
    status: 'pending_review',
    createdAt: '2026-12-13T10:15:00Z',
  },
  {
    id: 'pcr-2',
    productId: 'prod-garri-beans',
    productTitle: 'Crispy Ijebu Garri & Oloyin Honey Beans Pack (10 kg)',
    vendorName: 'Ogun Staples Depot',
    currentSoloPriceKobo: 2_800_000,
    requestedSoloPriceKobo: 2_650_000,
    currentGroupPriceKobo: 2_400_000,
    requestedGroupPriceKobo: 2_250_000,
    reason: 'Direct bulk cassava batch discount passed to buyers.',
    status: 'pending_review',
    createdAt: '2026-12-13T14:20:00Z',
  },
];

export const INITIAL_AD_CAMPAIGNS: AdCampaign[] = [
  {
    id: 'ad-1',
    placement: 'home_banner',
    title: 'Weekend Stew & Pantry Pool Drive',
    subtitle: 'Join open 4-slot Buy Together pools on sealed local rice and palm oil packs with nationwide drop options.',
    ctaLabel: 'Browse Open Pools',
    targetUrl: '/catalog?mode=group',
    targetStates: null,
    feeKobo: 2_500_000,
    status: 'active',
  },
];
