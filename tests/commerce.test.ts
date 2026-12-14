import { describe, expect, it } from 'vitest';
import {
  allocateKoboShares,
  applyBasisPointsKobo,
  calculateGroupPoolShare,
  calculateLockAndPay,
  calculateRiderScorecard,
  calculateVendorScorecard,
  calculateWeightBasedDeliveryFee,
  checkScaleWeightVariance,
  formatNairaFromKobo,
  formatWeightFromGrams,
  parseNairaToKobo,
  selectRequiredVehicleType,
} from '../src/lib/money.ts';
import { resolveZoneForState } from '../src/lib/catalogData.ts';
import {
  buildGiftWhatsAppMessage,
  buildPoolWhatsAppInvite,
  buildVendorStoreUrl,
  buildVendorStoreWhatsAppMessage,
} from '../src/lib/shareLinks.ts';
import {
  resolveEffectiveInstallmentTerms,
  slugifyBusinessName,
} from '../src/context/AdminCrmContext.tsx';
import {
  INITIAL_INSTALLMENT_SETTINGS,
  INITIAL_PLATFORM_SETTINGS,
  resolveEffectiveCommissionPct,
} from '../src/lib/settings.ts';
import {
  INITIAL_CREDIT_SETTINGS,
  calculateBusinessLoanQuote,
  getMaxCreditLimitKobo,
} from '../src/lib/credit.ts';
import {
  applyAppendOnlyLedgerEntry,
  detectDuplicateBankSessionId,
  validateMakerCheckerDecision,
} from '../src/lib/financialGuards.ts';
import { getOptimizedCloudinaryUrl } from '../src/lib/storage.ts';

describe('BesideMall Gate 1: Money, KG Measurement, Dynamic Policies, 3-Axis Pools & Scorecards', () => {
  it('formats integer kobo and integer grams accurately', () => {
    expect(formatNairaFromKobo(8_800_000)).toBe('₦88,000');
    expect(formatNairaFromKobo(0)).toBe('₦0');
    expect(formatNairaFromKobo(150_050)).toBe('₦1,500.50');

    expect(formatWeightFromGrams(25_000)).toBe('25 kg');
    expect(formatWeightFromGrams(2_500)).toBe('2.5 kg');
    expect(formatWeightFromGrams(500)).toBe('500 g');
  });

  it('computes weight-based delivery fees, bike-vs-van fleet routing, and scale variance', () => {
    // Metro Zone: ₦2,500 base (includes first 2 kg) + ₦300/kg extra; 5 kg total = ₦2,500 + 3 * ₦300 = ₦3,400
    expect(calculateWeightBasedDeliveryFee(5_000, 250_000, 30_000)).toBe(340_000);
    // Hub Pickup always ₦0
    expect(calculateWeightBasedDeliveryFee(25_000, 0, 0)).toBe(0);

    // Bike cap = 25 kg
    expect(selectRequiredVehicleType(18_000, 25)).toBe('bike');
    expect(selectRequiredVehicleType(25_500, 25)).toBe('car_or_van');

    // Digital scale verification: 25,000 g ordered, 24,700 g measured = 1.2% shortfall (within 2% tolerance)
    expect(checkScaleWeightVariance(25_000, 24_700, 2)).toEqual({
      variancePct: 1.2,
      isUnderweightFlagged: false,
    });
    // 23,500 g measured = 6% shortfall (flagged!)
    expect(checkScaleWeightVariance(25_000, 23_500, 2)).toEqual({
      variancePct: 6,
      isUnderweightFlagged: true,
    });
  });

  it('computes Lock & Pay dynamically from Owner settings & per-client overrides (zero hardcode)', () => {
    const defaultPlan = calculateLockAndPay(8_800_000, {
      depositPct: 50,
      windowMinDays: 7,
      windowMaxDays: 10,
      graceHours: 24,
    });
    expect(defaultPlan.depositKobo).toBe(4_400_000);
    expect(defaultPlan.balanceKobo).toBe(4_400_000);

    const vipPlan = calculateLockAndPay(10_000_000, {
      depositPct: 30,
      windowMinDays: 14,
      windowMaxDays: 21,
      graceHours: 48,
    });
    expect(vipPlan.depositKobo).toBe(3_000_000);
    expect(vipPlan.balanceKobo).toBe(7_000_000);
    expect(vipPlan.windowMinDays).toBe(14);
    expect(vipPlan.windowMaxDays).toBe(21);
  });

  it('computes 3-axis Buy Together shares for split_pay vs creator_pays_all and single_drop vs individual', () => {
    const splitSingle = calculateGroupPoolShare({
      unitPriceKobo: 4_550_000,
      targetSlots: 4,
      memberSlots: 1,
      billingMode: 'split_pay',
      deliveryMode: 'single_drop',
      sharedZoneFeeKobo: 400_000,
      individualZoneFeeKobo: 400_000,
    });
    expect(splitSingle.amountDueNowKobo).toBe(4_650_000);
    expect(splitSingle.isPayingFullPool).toBe(false);

    const creatorIndividual = calculateGroupPoolShare({
      unitPriceKobo: 7_200_000,
      targetSlots: 3,
      memberSlots: 1,
      billingMode: 'creator_pays_all',
      deliveryMode: 'individual_addresses',
      sharedZoneFeeKobo: 250_000,
      individualZoneFeeKobo: 380_000,
    });
    expect(creatorIndividual.amountDueNowKobo).toBe(22_740_000);
    expect(creatorIndividual.isPayingFullPool).toBe(true);
  });

  it('scores Vendors on 4 equal factors and Riders on 5 weighted factors', () => {
    const highVendor = calculateVendorScorecard({
      neatness: 4.9,
      timeliness: 4.7,
      packaging: 4.9,
      quality: 4.8,
    });
    expect(highVendor.overallScore).toBe(4.83);
    expect(highVendor.isGiftCertified).toBe(true);

    const weakPackaging = calculateVendorScorecard({
      neatness: 4.8,
      timeliness: 4.8,
      packaging: 3.8,
      quality: 4.8,
    });
    expect(weakPackaging.isGiftCertified).toBe(false);

    const queriedRider = calculateRiderScorecard(
      {
        timeliness: 4.8,
        handling: 4.9,
        etiquette: 4.7,
        podCompliance: 5.0,
        firstAttempt: 4.6,
      },
      4.2,
      1
    );
    expect(queriedRider.isGiftEligible).toBe(false);
  });

  it('resolves nationwide Nigeria delivery zones across metro, interstate, and ₦0 Hub Pickup', () => {
    expect(resolveZoneForState('Lagos', true).baseFeeKobo).toBe(0);
    expect(resolveZoneForState('Kano', false).code).toBe('ZONE_4_NORTH');
    expect(resolveZoneForState('Enugu', false).code).toBe('ZONE_3_SE_NC');
  });

  it('builds 3-axis WhatsApp pool invites and strictly price-hidden Gift Drop links', () => {
    const poolMsg = buildPoolWhatsAppInvite({
      poolCode: 'bm-pool-9012',
      productTitle: 'Stone-Free Parboiled Local Rice',
      groupPriceKobo: 4_550_000,
      soloPriceKobo: 5_200_000,
      remainingSlots: 1,
      billingMode: 'split_pay',
      deliveryMode: 'single_drop',
      origin: 'https://besidemall.com',
    });
    expect(poolMsg).toContain('BM-POOL-9012');
    expect(poolMsg).toContain('https://besidemall.com/group/BM-POOL-9012');
    expect(poolMsg).toContain('Shared drop address splits one delivery fee');

    const giftMsg = buildGiftWhatsAppMessage({
      giftCode: 'bm-gift-3310',
      senderName: 'Chinedu',
      origin: 'https://besidemall.com',
    });
    expect(giftMsg).toContain('https://besidemall.com/gift/BM-GIFT-3310');
    expect(giftMsg).not.toContain('₦');

    const storeUrl = buildVendorStoreUrl('agrobridge-mills-abuja', 'https://besidemall.com');
    expect(storeUrl).toBe('https://besidemall.com/store/agrobridge-mills-abuja');
    const storeMsg = buildVendorStoreWhatsAppMessage({
      vendorName: 'AgroBridge Mills Abuja',
      vendorSlug: 'agrobridge-mills-abuja',
      overallScore: 4.82,
      origin: 'https://besidemall.com',
    });
    expect(storeMsg).toContain('https://besidemall.com/store/agrobridge-mills-abuja');
  });

  it('resolves per-client Lock & Pay CRM overrides cleanly over global defaults', () => {
    const defaultResolved = resolveEffectiveInstallmentTerms(INITIAL_INSTALLMENT_SETTINGS, null);
    expect(defaultResolved.isCustomOverride).toBe(false);
    expect(defaultResolved.depositPct).toBe(50);
    expect(defaultResolved.minDays).toBe(7);
    expect(defaultResolved.maxDays).toBe(10);

    const overrideResolved = resolveEffectiveInstallmentTerms(INITIAL_INSTALLMENT_SETTINGS, {
      enabled: true,
      depositPct: 30,
      minDays: 7,
      maxDays: 14,
      graceHours: 48,
      reason: 'Approved VIP pantry organizer',
    });
    expect(overrideResolved.isCustomOverride).toBe(true);
    expect(overrideResolved.depositPct).toBe(30);
    expect(overrideResolved.maxDays).toBe(14);
    expect(overrideResolved.graceHours).toBe(48);
  });

  it('generates clean shareable storefront slugs during farmer and trader onboarding', () => {
    expect(slugifyBusinessName('Oche Agro Farms')).toBe('oche-agro-farms');
    expect(slugifyBusinessName('Kano Grains & Tubers')).toBe('kano-grains-and-tubers');
    expect(slugifyBusinessName('  !!!  ')).toBe('besidemall-store');
  });

  it('resolves dynamic role and per-account commissions for farmers, traders, and restaurants', () => {
    expect(resolveEffectiveCommissionPct('farmer', INITIAL_PLATFORM_SETTINGS)).toEqual({
      commissionPct: 6,
      isCustomOverride: false,
    });
    expect(resolveEffectiveCommissionPct('trader', INITIAL_PLATFORM_SETTINGS)).toEqual({
      commissionPct: 8,
      isCustomOverride: false,
    });
    expect(resolveEffectiveCommissionPct('restaurant', INITIAL_PLATFORM_SETTINGS)).toEqual({
      commissionPct: 3,
      isCustomOverride: false,
    });

    // Per-account custom override (including 0% zero-fee promo)
    expect(resolveEffectiveCommissionPct('farmer', INITIAL_PLATFORM_SETTINGS, 0)).toEqual({
      commissionPct: 0,
      isCustomOverride: true,
    });
    expect(resolveEffectiveCommissionPct('restaurant', INITIAL_PLATFORM_SETTINGS, 1.5)).toEqual({
      commissionPct: 1.5,
      isCustomOverride: true,
    });
  });

  it('computes BesideMall Credit role limits and third-party disbursement loan quotes accurately', () => {
    expect(getMaxCreditLimitKobo('restaurant', INITIAL_CREDIT_SETTINGS)).toBe(500_000_000);
    expect(getMaxCreditLimitKobo('trader', INITIAL_CREDIT_SETTINGS)).toBe(300_000_000);
    expect(getMaxCreditLimitKobo('farmer', INITIAL_CREDIT_SETTINGS)).toBe(250_000_000);

    // ₦1,000,000 facility for 60 days (2 months) @ 4.5%/mo + 1.5% origination fee
    const quote = calculateBusinessLoanQuote(100_000_000, 60, 4.5, 1.5);
    expect(quote.principalKobo).toBe(100_000_000);
    expect(quote.originationFeeKobo).toBe(1_500_000); // ₦15,000
    expect(quote.netDisbursementKobo).toBe(98_500_000); // ₦985,000 sent to preferred bank
    expect(quote.interestKobo).toBe(9_000_000); // 9% across 2 months
    expect(quote.totalRepayableKobo).toBe(109_000_000);
    expect(quote.installmentCount).toBe(2);
    expect(quote.perInstallmentKobo).toBe(54_500_000);
  });

  it('guards append-only ledger integrity, blocks negative balances, enforces maker-checker, and catches duplicate NIP sessions', () => {
    // 1. Initial credit of ₦50,000
    const step1 = applyAppendOnlyLedgerEntry([], {
      userId: 'user-1',
      idempotencyKey: 'key-credit-1',
      entryType: 'captain_reward',
      deltaKobo: 5_000_000,
    });
    expect(step1.balanceAfterKobo).toBe(5_000_000);
    expect(step1.deduplicated).toBe(false);

    // 2. Idempotent retry must NOT double-credit
    const retry = applyAppendOnlyLedgerEntry(step1.entries, {
      userId: 'user-1',
      idempotencyKey: 'key-credit-1',
      entryType: 'captain_reward',
      deltaKobo: 5_000_000,
    });
    expect(retry.deduplicated).toBe(true);
    expect(retry.entries.length).toBe(1);
    expect(retry.balanceAfterKobo).toBe(5_000_000);

    // 3. Overdraft attempt must throw before mutation
    expect(() =>
      applyAppendOnlyLedgerEntry(step1.entries, {
        userId: 'user-1',
        idempotencyKey: 'key-debit-too-high',
        entryType: 'order_debit',
        deltaKobo: -5_000_100,
      })
    ).toThrow('Insufficient balance');

    // 4. Maker-Checker blocks self-approval
    expect(
      validateMakerCheckerDecision('finance@besidemall.com', 'FINANCE@besidemall.com').valid
    ).toBe(false);
    expect(
      validateMakerCheckerDecision('finance@besidemall.com', 'owner@besidemall.com').valid
    ).toBe(true);

    // 5. Duplicate NIP session detection catches recycled receipts
    const nipIds = ['NIP-001', 'NIP-002', 'nip-001 '];
    expect(detectDuplicateBankSessionId(nipIds, 'NIP-001').isDuplicate).toBe(true);
    expect(detectDuplicateBankSessionId(nipIds, 'NIP-002').isDuplicate).toBe(false);
  });

  it('prevents IEEE-754 float drift and penny-allocation rounding loss across financial math', () => {
    // Classic JS float trap: 1.005 * 100 === 100.49999999999999 (rounds wrong with Math.round!)
    expect(parseNairaToKobo('1.005')).toBe(101);
    expect(parseNairaToKobo('₦52,000.50')).toBe(5_200_050);
    expect(parseNairaToKobo('4500')).toBe(450_000);

    // BigInt basis-point multiplication (4.5% of ₦1,000,000 = ₦45,000)
    expect(applyBasisPointsKobo(100_000_000, 4.5)).toBe(4_500_000);
    expect(applyBasisPointsKobo(100_000_000, 1.5)).toBe(1_500_000);

    // Exact penny allocation across 3 uneven shares sums to exact 250,000 kobo
    const shares = allocateKoboShares(250_000, 3);
    expect(shares).toEqual([83_334, 83_333, 83_333]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(250_000);

    // 3-slot single-drop group share preserves total kobo exactly across 1+2 split
    const s1 = calculateGroupPoolShare({
      unitPriceKobo: 1_000_000,
      targetSlots: 3,
      memberSlots: 1,
      billingMode: 'split_pay',
      deliveryMode: 'single_drop',
      sharedZoneFeeKobo: 250_000,
      individualZoneFeeKobo: 250_000,
    });
    expect(s1.deliveryShareKobo).toBe(83_334);
  });

  it('injects Cloudinary optimization transforms cleanly without breaking local or pre-transformed URLs', () => {
    expect(
      getOptimizedCloudinaryUrl(
        'https://res.cloudinary.com/besidemall/image/upload/v17341/besidemall/product-media/rice.jpg',
        640
      )
    ).toBe(
      'https://res.cloudinary.com/besidemall/image/upload/f_auto,q_auto,w_640/v17341/besidemall/product-media/rice.jpg'
    );
    expect(getOptimizedCloudinaryUrl('/images/products/cooking-oils.jpg')).toBe(
      '/images/products/cooking-oils.jpg'
    );
  });
});
