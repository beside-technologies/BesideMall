import { formatNairaFromKobo, type PoolBillingMode, type PoolDeliveryMode } from './money.ts';

export function buildPoolShareUrl(poolCode: string, origin?: string): string {
  const base =
    origin ?? (typeof window !== 'undefined' ? window.location.origin : 'https://besidemall.com');
  return `${base.replace(/\/$/, '')}/group/${encodeURIComponent(poolCode.trim().toUpperCase())}`;
}

export function buildPoolWhatsAppInvite(input: {
  poolCode: string;
  productTitle: string;
  groupPriceKobo: number;
  soloPriceKobo: number;
  remainingSlots: number;
  billingMode: PoolBillingMode;
  deliveryMode: PoolDeliveryMode;
  origin?: string;
}): string {
  const url = buildPoolShareUrl(input.poolCode, input.origin);
  const savings = Math.max(0, input.soloPriceKobo - input.groupPriceKobo);
  const billText =
    input.billingMode === 'creator_pays_all'
      ? 'Host is covering the bill — just claim your slot and delivery details.'
      : `Each person pays ${formatNairaFromKobo(input.groupPriceKobo)} (save ${formatNairaFromKobo(savings)}).`;
  const deliveryText =
    input.deliveryMode === 'single_drop'
      ? 'Shared drop address splits one delivery fee.'
      : 'Separate Nigeria-wide delivery addresses supported.';

  return [
    `Join my BesideMall Buy Together Pool (${input.poolCode.toUpperCase()}):`,
    `${input.productTitle} — ${input.remainingSlots} slot(s) left`,
    billText,
    deliveryText,
    `Join here: ${url}`,
  ].join('\n');
}

export function buildGiftShareLink(giftCode: string, origin?: string): string {
  const base =
    origin ?? (typeof window !== 'undefined' ? window.location.origin : 'https://besidemall.com');
  return `${base.replace(/\/$/, '')}/gift/${encodeURIComponent(giftCode.trim().toUpperCase())}`;
}

export function buildGiftWhatsAppMessage(input: {
  giftCode: string;
  senderName: string;
  origin?: string;
}): string {
  const link = buildGiftShareLink(input.giftCode, input.origin);
  return `${input.senderName} sent you a surprise foodstuff Gift Drop on BesideMall. Open your private claim link to choose your pack and enter your delivery address (no prices shown): ${link}`;
}

export function buildVendorStoreUrl(vendorSlug: string, origin?: string): string {
  const base =
    origin ?? (typeof window !== 'undefined' ? window.location.origin : 'https://besidemall.com');
  return `${base.replace(/\/$/, '')}/store/${encodeURIComponent(vendorSlug.trim().toLowerCase())}`;
}

export function buildVendorStoreWhatsAppMessage(input: {
  vendorName: string;
  vendorSlug: string;
  overallScore: number;
  origin?: string;
}): string {
  const url = buildVendorStoreUrl(input.vendorSlug, input.origin);
  return `Shop clean, verified Nigerian foodstuff from ${input.vendorName} (${input.overallScore.toFixed(2)}/5.0 rated) on BesideMall. Supports Buy Together pools, Lock & Pay installments, and Gift Drops: ${url}`;
}
