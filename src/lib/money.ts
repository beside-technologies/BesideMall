export interface LockAndPayPolicyInput {
  depositPct: number;
  windowMinDays: number;
  windowMaxDays: number;
  graceHours: number;
}

export interface LockAndPayBreakdown {
  totalKobo: number;
  depositPct: number;
  depositKobo: number;
  balanceKobo: number;
  windowMinDays: number;
  windowMaxDays: number;
  graceHours: number;
}

export type PoolBillingMode = 'split_pay' | 'creator_pays_all';
export type PoolSelectionMode = 'creator_locked' | 'member_choice';
export type PoolDeliveryMode = 'single_drop' | 'individual_addresses';

export interface GroupPoolShareInput {
  unitPriceKobo: number;
  targetSlots: number;
  memberSlots: number;
  billingMode: PoolBillingMode;
  deliveryMode: PoolDeliveryMode;
  sharedZoneFeeKobo: number;
  individualZoneFeeKobo: number;
}

export interface GroupPoolShareResult {
  amountDueNowKobo: number;
  itemsSubtotalKobo: number;
  deliveryShareKobo: number;
  isPayingFullPool: boolean;
}

export interface VendorFourFactorInput {
  neatness: number;
  timeliness: number;
  packaging: number;
  quality: number;
}

export interface RiderFiveFactorInput {
  timeliness: number;
  handling: number;
  etiquette: number;
  podCompliance: number;
  firstAttempt: number;
}

/**
 * Exact string-to-integer-kobo parser (immune to IEEE-754 errors such as 1.005 * 100 = 100.49999999999999).
 */
export function parseNairaToKobo(input: string | number): number {
  const raw = String(input ?? '').replace(/[₦,\s]/g, '').trim();
  if (!raw || raw === '-') return 0;

  const isNegative = raw.startsWith('-');
  const unsigned = isNegative ? raw.slice(1) : raw;
  const match = unsigned.match(/^(\d*)(?:\.(\d*))?$/);
  if (!match) {
    const fallback = Number(raw);
    return Number.isFinite(fallback) ? Math.round(fallback * 100) : 0;
  }

  const wholeDigits = match[1] || '0';
  const fracDigits = `${match[2] || ''}000`;
  const baseKobo = Number(wholeDigits) * 100 + Number(fracDigits.slice(0, 2));
  const roundUp = Number(fracDigits[2]) >= 5 ? 1 : 0;
  const magnitude = baseKobo + roundUp;
  return isNegative ? -magnitude : magnitude;
}

/**
 * Splits total integer kobo across N equal parts without losing or inventing a single kobo.
 * Remainder kobo are allocated +1 each to the first shares.
 */
export function allocateKoboShares(totalKobo: number, parts: number): number[] {
  const safeTotal = Math.max(0, Math.round(Number.isFinite(totalKobo) ? totalKobo : 0));
  const safeParts = Math.max(1, Math.round(Number.isFinite(parts) ? parts : 1));
  const base = Math.floor(safeTotal / safeParts);
  const remainder = safeTotal % safeParts;
  return Array.from({ length: safeParts }, (_, idx) => (idx < remainder ? base + 1 : base));
}

/**
 * Exact BigInt basis-point multiplication (1% = 100 bps) with integer half-up rounding.
 */
export function applyBasisPointsKobo(amountKobo: number, pct: number): number {
  const safeAmount = Math.max(0, Math.round(Number.isFinite(amountKobo) ? amountKobo : 0));
  const bps = Math.max(0, parseNairaToKobo(pct));
  const scaled = (BigInt(safeAmount) * BigInt(bps) + BigInt(5000)) / BigInt(10000);
  return Number(scaled);
}

/**
 * Formats integer kobo (never floating-point Naira) into crisp Naira display.
 */
export function formatNairaFromKobo(kobo: number): string {
  const safeKobo = Math.round(Number.isFinite(kobo) ? kobo : 0);
  const naira = safeKobo / 100;
  const hasKobo = safeKobo % 100 !== 0;
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    minimumFractionDigits: hasKobo ? 2 : 0,
    maximumFractionDigits: hasKobo ? 2 : 0,
  }).format(naira);
}

/**
 * Formats integer grams cleanly into kg or g (e.g., 25000 -> "25 kg", 2500 -> "2.5 kg", 500 -> "500 g").
 */
export function formatWeightFromGrams(grams: number): string {
  const safeGrams = Math.max(0, Math.round(Number.isFinite(grams) ? grams : 0));
  if (safeGrams < 1000) return `${safeGrams} g`;
  const kg = safeGrams / 1000;
  return `${Number.isInteger(kg) ? kg : Number(kg.toFixed(2))} kg`;
}

/**
 * Computes weight-based delivery fee from integer grams and Delivery Zone rates.
 * First 2 kg are included in baseFeeKobo; additional kg billed proportionally by integer grams.
 */
export function calculateWeightBasedDeliveryFee(
  totalGrams: number,
  baseFeeKobo: number,
  perKgFeeKobo: number
): number {
  if (baseFeeKobo === 0 && perKgFeeKobo === 0) return 0; // Hub Pickup
  const safeGrams = Math.max(0, Math.round(totalGrams));
  const extraGrams = Math.max(0, safeGrams - 2000);
  const weightSurcharge = Math.round((extraGrams * Math.max(0, perKgFeeKobo)) / 1000);
  return Math.max(0, Math.round(baseFeeKobo)) + weightSurcharge;
}

/**
 * Matches order total weight (in grams) against Owner-configured maxBikeWeightKg
 * so heavy sacks automatically route to Car or Van Delivery Agents.
 */
export function selectRequiredVehicleType(
  totalGrams: number,
  maxBikeWeightKg: number
): 'bike' | 'car_or_van' {
  const totalKg = Math.max(0, totalGrams) / 1000;
  return totalKg > Math.max(1, maxBikeWeightKg) ? 'car_or_van' : 'bike';
}

/**
 * Checks Vendor digital scale reading (measuredGrams) against orderedGrams and Owner tolerance %.
 */
export function checkScaleWeightVariance(
  orderedGrams: number,
  measuredGrams: number,
  tolerancePct: number
): { variancePct: number; isUnderweightFlagged: boolean } {
  const safeOrdered = Math.max(1, Math.round(orderedGrams));
  const safeMeasured = Math.max(0, Math.round(measuredGrams));
  const shortfallPct = ((safeOrdered - safeMeasured) / safeOrdered) * 100;
  const variancePct = Number(shortfallPct.toFixed(2));
  return {
    variancePct,
    isUnderweightFlagged: shortfallPct > Math.max(0, tolerancePct),
  };
}

/**
 * Zero-hardcode Lock & Pay breakdown driven purely by Owner settings or per-client override.
 */
export function calculateLockAndPay(
  totalKobo: number,
  policy: LockAndPayPolicyInput
): LockAndPayBreakdown {
  const safeTotal = Math.max(0, Math.round(totalKobo));
  const safePct = Math.min(99, Math.max(1, policy.depositPct));
  const depositKobo = applyBasisPointsKobo(safeTotal, safePct);
  const balanceKobo = safeTotal - depositKobo;

  return {
    totalKobo: safeTotal,
    depositPct: safePct,
    depositKobo,
    balanceKobo,
    windowMinDays: Math.max(1, Math.round(policy.windowMinDays)),
    windowMaxDays: Math.max(Math.round(policy.windowMinDays), Math.round(policy.windowMaxDays)),
    graceHours: Math.max(0, Math.round(policy.graceHours)),
  };
}

/**
 * Computes exact integer-kobo amount due across all 3-axis Buy Together modes.
 */
export function calculateGroupPoolShare(input: GroupPoolShareInput): GroupPoolShareResult {
  const safeUnit = Math.max(0, Math.round(input.unitPriceKobo));
  const safeTarget = Math.max(2, Math.round(input.targetSlots));
  const safeMemberSlots = Math.max(1, Math.min(safeTarget, Math.round(input.memberSlots)));

  if (input.billingMode === 'creator_pays_all') {
    const itemsSubtotalKobo = safeUnit * safeTarget;
    const deliveryShareKobo =
      input.deliveryMode === 'single_drop'
        ? Math.max(0, Math.round(input.sharedZoneFeeKobo))
        : Math.max(0, Math.round(input.individualZoneFeeKobo)) * safeTarget;

    return {
      amountDueNowKobo: itemsSubtotalKobo + deliveryShareKobo,
      itemsSubtotalKobo,
      deliveryShareKobo,
      isPayingFullPool: true,
    };
  }

  const itemsSubtotalKobo = safeUnit * safeMemberSlots;
  let deliveryShareKobo = Math.max(0, Math.round(input.individualZoneFeeKobo));
  if (input.deliveryMode === 'single_drop') {
    const shares = allocateKoboShares(Math.max(0, input.sharedZoneFeeKobo), safeTarget);
    deliveryShareKobo = shares
      .slice(0, safeMemberSlots)
      .reduce((sum, val) => sum + val, 0);
  }

  return {
    amountDueNowKobo: itemsSubtotalKobo + deliveryShareKobo,
    itemsSubtotalKobo,
    deliveryShareKobo,
    isPayingFullPool: false,
  };
}

function clampScore(v: number): number {
  return Math.min(5, Math.max(1, Number.isFinite(v) ? v : 5));
}

export function calculateVendorScorecard(
  scores: VendorFourFactorInput,
  giftReadyMinScore = 4.2
): { overallScore: number; isGiftCertified: boolean } {
  const n = clampScore(scores.neatness);
  const t = clampScore(scores.timeliness);
  const p = clampScore(scores.packaging);
  const q = clampScore(scores.quality);

  const overallScore = Number(((n + t + p + q) / 4).toFixed(2));
  const isGiftCertified =
    overallScore >= giftReadyMinScore && p >= giftReadyMinScore && n >= giftReadyMinScore;

  return { overallScore, isGiftCertified };
}

export function calculateRiderScorecard(
  scores: RiderFiveFactorInput,
  giftReadyMinScore = 4.2,
  unresolvedGiftQueries = 0
): { overallScore: number; isGiftEligible: boolean } {
  const weighted =
    clampScore(scores.timeliness) * 0.3 +
    clampScore(scores.handling) * 0.25 +
    clampScore(scores.etiquette) * 0.2 +
    clampScore(scores.podCompliance) * 0.15 +
    clampScore(scores.firstAttempt) * 0.1;

  const overallScore = Number(weighted.toFixed(2));
  const isGiftEligible = overallScore >= giftReadyMinScore && unresolvedGiftQueries === 0;

  return { overallScore, isGiftEligible };
}
