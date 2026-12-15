import { z } from 'zod';
import {
  SHOWCASE_PRODUCTS,
  type CatalogProduct,
  type ProductCategory,
  type ProductVariant,
} from './catalogData.ts';

const FALLBACK_PRODUCT_IMAGE = '/images/products/garri-beans.jpg';

export interface DbCatalogVariantRow {
  id: string;
  sku: string;
  label: string;
  price_delta_kobo: number;
  weight_grams: number;
  stock_qty: number;
  is_variable_weight?: boolean;
  min_order_grams?: number;
  step_grams?: number;
}

export interface DbCatalogProductRow {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  unit_label: string | null;
  solo_price_kobo: number;
  group_price_kobo: number | null;
  group_target_slots: number;
  pool_duration_hours: number;
  allow_lock_pay: boolean;
  allow_gift_drop: boolean;
  is_perishable: boolean;
  allowed_zone_codes: string[] | null;
  weight_grams: number;
  image_urls: unknown;
  published_at: string | null;
  created_at: string;
  category_id: string;
  category_slug: string;
  category_name: string;
  vendor_id: string;
  vendor_slug: string;
  vendor_business_name: string;
  vendor_pickup_city: string;
  vendor_pickup_state: string;
  vendor_supplier_type?: string | null;
  vendor_overall_score: number;
  vendor_neatness_avg: number;
  vendor_timeliness_avg: number;
  vendor_packaging_avg: number;
  vendor_quality_avg: number;
  vendor_is_gift_certified: boolean;
  variants: DbCatalogVariantRow[] | null;
  total_available_stock: number;
  is_sold_out: boolean;
  min_weight_grams?: number;
  min_price_kobo?: number;
}

export function optimizeCatalogImageUrl(url: string, width = 800): string {
  const safeWidth = Math.max(80, Math.min(2400, Math.round(width)));
  if (
    !url ||
    !url.includes('res.cloudinary.com') ||
    !url.includes('/upload/') ||
    url.includes('/upload/f_auto')
  ) {
    return url;
  }
  return url.replace('/upload/', `/upload/f_auto,q_auto,w_${safeWidth}/`);
}

export function extractFirstImageUrl(imageUrls: unknown): string {
  if (Array.isArray(imageUrls)) {
    const first = imageUrls.find((u) => typeof u === 'string' && u.trim().length > 0);
    if (typeof first === 'string') return optimizeCatalogImageUrl(first.trim(), 800);
  }
  return FALLBACK_PRODUCT_IMAGE;
}

export function mapDbCatalogRowToProduct(row: DbCatalogProductRow): CatalogProduct {
  const rawVariants = Array.isArray(row.variants) ? row.variants : [];
  const variants: ProductVariant[] = rawVariants
    .map((v) => ({
      id: String(v.id),
      sku: String(v.sku ?? ''),
      label: String(v.label ?? row.unit_label ?? 'Standard Pack'),
      priceDeltaKobo: Math.max(0, Math.round(Number(v.price_delta_kobo ?? 0))),
      weightGrams: Math.max(100, Math.round(Number(v.weight_grams ?? row.weight_grams ?? 1000))),
      stockQty: Math.max(0, Math.round(Number(v.stock_qty ?? 0))),
    }))
    .sort((a, b) => a.priceDeltaKobo - b.priceDeltaKobo || a.weightGrams - b.weightGrams);

  const fallbackVariants: ProductVariant[] =
    variants.length > 0
      ? variants
      : [
          {
            id: `${row.id}-default`,
            sku: 'BM-STD',
            label: row.unit_label || 'Standard Pack',
            priceDeltaKobo: 0,
            weightGrams: Math.max(100, Math.round(Number(row.weight_grams ?? 1000))),
            stockQty: Math.max(0, Math.round(Number(row.total_available_stock ?? 0))),
          },
        ];

  const firstVar = rawVariants[0];
  const totalAvailableStock = Math.max(0, Math.round(Number(row.total_available_stock ?? 0)));
  const isSoldOut = Boolean(row.is_sold_out) || totalAvailableStock <= 0;

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    unitLabel: row.unit_label || fallbackVariants[0].label || '1 kg pack',
    weightGrams: Math.max(100, Math.round(Number(row.weight_grams ?? fallbackVariants[0].weightGrams))),
    isVariableWeight: Boolean(firstVar?.is_variable_weight),
    minOrderGrams: Number(firstVar?.min_order_grams ?? row.weight_grams ?? 1000),
    stepGrams: Number(firstVar?.step_grams ?? 500),
    categorySlug: row.category_slug,
    categoryName: row.category_name,
    imageUrl: extractFirstImageUrl(row.image_urls),
    description: row.description ?? '',
    soloPriceKobo: Math.round(Number(row.solo_price_kobo)),
    groupPriceKobo:
      row.group_price_kobo !== null && row.group_price_kobo !== undefined
        ? Math.round(Number(row.group_price_kobo))
        : null,
    groupTargetSlots: Number(row.group_target_slots ?? 3),
    openPoolFilledSlots: 0,
    openPoolCode: null,
    poolHoursLeft: Number(row.pool_duration_hours ?? 48),
    allowLockPay: Boolean(row.allow_lock_pay),
    allowGiftDrop: Boolean(row.allow_gift_drop),
    isPerishable: Boolean(row.is_perishable),
    allowedZoneCodes: Array.isArray(row.allowed_zone_codes) ? row.allowed_zone_codes : null,
    vendor: {
      id: row.vendor_id,
      slug: row.vendor_slug,
      businessName: row.vendor_business_name,
      pickupCity: row.vendor_pickup_city,
      pickupState: row.vendor_pickup_state,
      overallScore: Number(row.vendor_overall_score ?? 5.0),
      neatnessAvg: Number(row.vendor_neatness_avg ?? 5.0),
      timelinessAvg: Number(row.vendor_timeliness_avg ?? 5.0),
      packagingAvg: Number(row.vendor_packaging_avg ?? 5.0),
      qualityAvg: Number(row.vendor_quality_avg ?? 5.0),
      isGiftCertified: Boolean(row.vendor_is_gift_certified),
    },
    variants: fallbackVariants,
    isDemoSample: false,
    isSoldOut,
    totalAvailableStock,
    publishedAt: row.published_at,
    supplierType: row.vendor_supplier_type ?? undefined,
  };
}

export interface DemoFillFilter {
  query?: string;
  categorySlug?: string;
  mode?: 'all' | 'group' | 'lock' | 'gift';
}

export interface MergedCatalogResult {
  products: CatalogProduct[];
  liveCount: number;
  demoFillCount: number;
  hasDemoFill: boolean;
}

/**
 * Implements guide.md Phase 1 Demo-Fill rule:
 * - Real products always appear FIRST.
 * - Demo showcase items fill ONLY remaining slots up to `threshold` when `showDemoFill` is true
 *   and `liveProducts.length < threshold`.
 * - Every demo-fill product is explicitly flagged `isDemoSample: true` so the UI displays a
 *   "Sample" badge and disables Add-to-Basket / Checkout.
 */
export function mergeWithDemoFill(
  liveProducts: CatalogProduct[],
  options: {
    showDemoFill: boolean;
    threshold: number;
    filter?: DemoFillFilter;
    sampleSource?: CatalogProduct[];
  }
): MergedCatalogResult {
  const safeThreshold = Math.max(0, Math.round(options.threshold));
  const liveCount = liveProducts.length;

  if (!options.showDemoFill || liveCount >= safeThreshold) {
    return {
      products: liveProducts,
      liveCount,
      demoFillCount: 0,
      hasDemoFill: false,
    };
  }

  const slotsNeeded = safeThreshold - liveCount;
  const liveSlugs = new Set(liveProducts.map((p) => p.slug));
  const filter = options.filter ?? {};
  const q = (filter.query ?? '').trim().toLowerCase();
  const cat = filter.categorySlug && filter.categorySlug !== 'all' ? filter.categorySlug : null;
  const mode = filter.mode ?? 'all';

  const source = options.sampleSource ?? SHOWCASE_PRODUCTS;
  const matchingSamples = source
    .filter((p) => !liveSlugs.has(p.slug))
    .filter((p) => (!cat ? true : p.categorySlug === cat))
    .filter((p) => {
      if (mode === 'group') return p.groupPriceKobo !== null;
      if (mode === 'lock') return p.allowLockPay;
      if (mode === 'gift') return p.allowGiftDrop;
      return true;
    })
    .filter((p) => {
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.vendor.businessName.toLowerCase().includes(q) ||
        p.categoryName.toLowerCase().includes(q)
      );
    })
    .slice(0, slotsNeeded)
    .map((p) => ({
      ...p,
      isDemoSample: true,
      isSoldOut: false,
    }));

  return {
    products: [...liveProducts, ...matchingSamples],
    liveCount,
    demoFillCount: matchingSamples.length,
    hasDemoFill: matchingSamples.length > 0,
  };
}

export function mapDbCategories(rows: unknown): ProductCategory[] {
  if (!Array.isArray(rows)) return [];
  return rows.map((raw) => {
    const r = raw as Record<string, unknown>;
    return {
      id: typeof r.id === 'string' ? r.id : undefined,
      slug: String(r.slug ?? ''),
      name: String(r.name ?? ''),
      isPerishableDefault: Boolean(r.is_perishable_default),
      liveProductCount: Number(r.live_product_count ?? 0),
    };
  });
}

// ---------------------------------------------------------------------------
// Zod v4 Validation Schema for Vendor Product Listing Form
// ---------------------------------------------------------------------------
export const vendorVariantInputSchema = z.object({
  id: z.string().uuid().optional().or(z.literal('')),
  sku: z.string().max(48).optional().default(''),
  label: z.string().trim().min(2, 'Pack label is required (e.g. 5 kg nylon pack)').max(80),
  weightKg: z.coerce.number().positive('Weight must be > 0 kg').max(500, 'Max 500 kg per pack'),
  priceDeltaNaira: z.coerce.number().min(0, 'Price add-on cannot be negative').max(50_000_000),
  stockQty: z.coerce.number().int('Stock must be a whole number').min(0, 'Stock cannot be negative').max(100_000),
});

export const vendorProductFormSchema = z
  .object({
    productId: z.string().uuid().optional().nullable(),
    title: z.string().trim().min(4, 'Product title must be at least 4 characters').max(140),
    categorySlug: z.string().trim().min(2, 'Select a food category'),
    description: z.string().trim().min(10, 'Add a clear description (pack seal, origin, freshness)').max(1500),
    unitLabel: z.string().trim().min(2, 'Unit label is required (e.g. 5 kg pack)').max(60),
    soloPriceNaira: z.coerce.number().positive('Solo price must be > ₦0').max(50_000_000),
    groupPriceNaira: z.union([z.literal(''), z.coerce.number().positive().max(50_000_000)]).optional(),
    groupTargetSlots: z.coerce.number().int().min(2).max(20).default(3),
    weightKg: z.coerce.number().positive('Weight must be > 0 kg').max(500),
    isPerishable: z.boolean().default(false),
    allowLockPay: z.boolean().default(true),
    allowGiftDrop: z.boolean().default(true),
    imageUrls: z.array(z.string().min(1)).max(5).default([]),
    variants: z.array(vendorVariantInputSchema).min(1, 'Add at least one pack size / variant').max(10),
  })
  .refine(
    (data) => {
      if (data.groupPriceNaira === '' || data.groupPriceNaira === undefined) return true;
      return Number(data.groupPriceNaira) < data.soloPriceNaira;
    },
    {
      message: 'Buy Together group price must be strictly lower than the Solo price',
      path: ['groupPriceNaira'],
    }
  );

export type VendorProductFormValues = z.infer<typeof vendorProductFormSchema>;

export function nairaToKobo(naira: number): number {
  return Math.round(naira * 100);
}

export function kgToGrams(kg: number): number {
  return Math.round(kg * 1000);
}
