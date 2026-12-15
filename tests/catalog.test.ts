import { describe, expect, it } from 'vitest';
import {
  kgToGrams,
  mapDbCatalogRowToProduct,
  mergeWithDemoFill,
  nairaToKobo,
  optimizeCatalogImageUrl,
  vendorProductFormSchema,
  type DbCatalogProductRow,
} from '../src/lib/catalogMappers.ts';
import { SHOWCASE_PRODUCTS, type CatalogProduct } from '../src/lib/catalogData.ts';

function makeLiveProduct(idx: number, slug?: string): CatalogProduct {
  return {
    ...SHOWCASE_PRODUCTS[0],
    id: `live-prod-${idx}`,
    slug: slug ?? `live-ofada-rice-${idx}`,
    title: `Live Vendor Product #${idx}`,
    isDemoSample: false,
    isSoldOut: false,
    totalAvailableStock: 10,
  };
}

describe('Phase 1 Catalog Mappers & Demo-Fill Rules', () => {
  it('shows real products first and fills only remaining slots with labeled Sample items', () => {
    const live = [makeLiveProduct(1), makeLiveProduct(2)];
    const res = mergeWithDemoFill(live, {
      showDemoFill: true,
      threshold: 5,
    });

    expect(res.liveCount).toBe(2);
    expect(res.demoFillCount).toBe(3);
    expect(res.hasDemoFill).toBe(true);
    expect(res.products).toHaveLength(5);
    expect(res.products[0].id).toBe('live-prod-1');
    expect(res.products[1].id).toBe('live-prod-2');
    expect(res.products[0].isDemoSample).toBe(false);
    expect(res.products[2].isDemoSample).toBe(true);
    expect(res.products[4].isDemoSample).toBe(true);
  });

  it('drops all demo-fill samples once live product count reaches threshold (12)', () => {
    const live = Array.from({ length: 12 }, (_, i) => makeLiveProduct(i + 1));
    const res = mergeWithDemoFill(live, {
      showDemoFill: true,
      threshold: 12,
    });

    expect(res.liveCount).toBe(12);
    expect(res.demoFillCount).toBe(0);
    expect(res.hasDemoFill).toBe(false);
    expect(res.products).toHaveLength(12);
    expect(res.products.every((p) => !p.isDemoSample)).toBe(true);
  });

  it('returns zero demo items when showDemoFill is false in platform_settings', () => {
    const res = mergeWithDemoFill([], {
      showDemoFill: false,
      threshold: 12,
    });

    expect(res.products).toHaveLength(0);
    expect(res.hasDemoFill).toBe(false);
  });

  it('maps catalog_products_v rows accurately including sold-out state and Cloudinary optimization', () => {
    const dbRow: DbCatalogProductRow = {
      id: '11111111-1111-4111-8111-111111111111',
      slug: 'ogun-ofada-rice-2kg',
      title: 'Ogun Ofada Rice',
      description: 'Clean local rice.',
      unit_label: '2 kg pack',
      solo_price_kobo: 750000,
      group_price_kobo: 680000,
      group_target_slots: 4,
      pool_duration_hours: 48,
      allow_lock_pay: true,
      allow_gift_drop: true,
      is_perishable: false,
      allowed_zone_codes: null,
      weight_grams: 2000,
      image_urls: ['https://res.cloudinary.com/besidemall/image/upload/v123/ofada.jpg'],
      published_at: '2026-12-15T10:00:00Z',
      created_at: '2026-12-15T09:00:00Z',
      category_id: '22222222-2222-4222-8222-222222222222',
      category_slug: 'grains-swallows',
      category_name: 'Grains & Swallows',
      vendor_id: '33333333-3333-4333-8333-333333333333',
      vendor_slug: 'amina-mile-12-agro',
      vendor_business_name: 'Amina Mile 12 Agro',
      vendor_pickup_city: 'Mile 12',
      vendor_pickup_state: 'Lagos',
      vendor_supplier_type: 'trader',
      vendor_overall_score: 4.9,
      vendor_neatness_avg: 4.9,
      vendor_timeliness_avg: 4.8,
      vendor_packaging_avg: 5.0,
      vendor_quality_avg: 4.9,
      vendor_is_gift_certified: true,
      variants: [
        { id: 'v2', sku: 'BM-5KG', label: '5 kg bag', price_delta_kobo: 1050000, weight_grams: 5000, stock_qty: 0 },
        { id: 'v1', sku: 'BM-2KG', label: '2 kg pack', price_delta_kobo: 0, weight_grams: 2000, stock_qty: 0 },
      ],
      total_available_stock: 0,
      is_sold_out: true,
    };

    const mapped = mapDbCatalogRowToProduct(dbRow);
    expect(mapped.isDemoSample).toBe(false);
    expect(mapped.isSoldOut).toBe(true);
    expect(mapped.totalAvailableStock).toBe(0);
    expect(mapped.variants[0].id).toBe('v1');
    expect(mapped.imageUrl).toBe(
      'https://res.cloudinary.com/besidemall/image/upload/f_auto,q_auto,w_800/v123/ofada.jpg'
    );
    expect(optimizeCatalogImageUrl(mapped.imageUrl, 800)).toBe(mapped.imageUrl);
  });

  it('validates vendor product form strictly with Zod and converts Naira/kg to integer kobo/grams', () => {
    const valid = vendorProductFormSchema.safeParse({
      title: 'Stone-Free Ogun Ofada Rice',
      categorySlug: 'grains-swallows',
      description: 'Cleanly destoned and sealed in 2 kg transparent nylon bags.',
      unitLabel: '2 kg nylon pack',
      soloPriceNaira: 7500,
      groupPriceNaira: 6800,
      groupTargetSlots: 4,
      weightKg: 2,
      isPerishable: false,
      allowLockPay: true,
      allowGiftDrop: true,
      imageUrls: [],
      variants: [{ label: '2 kg pack', weightKg: 2, priceDeltaNaira: 0, stockQty: 15 }],
    });
    expect(valid.success).toBe(true);
    expect(nairaToKobo(7500)).toBe(750000);
    expect(kgToGrams(2.5)).toBe(2500);

    const invalidGroupPrice = vendorProductFormSchema.safeParse({
      title: 'Bad Price Rice',
      categorySlug: 'grains-swallows',
      description: 'Cleanly destoned and sealed in 2 kg transparent nylon bags.',
      unitLabel: '2 kg pack',
      soloPriceNaira: 5000,
      groupPriceNaira: 5500,
      groupTargetSlots: 3,
      weightKg: 2,
      variants: [{ label: '2 kg pack', weightKg: 2, priceDeltaNaira: 0, stockQty: 5 }],
    });
    expect(invalidGroupPrice.success).toBe(false);

    const negativeStock = vendorProductFormSchema.safeParse({
      title: 'Bad Stock Rice',
      categorySlug: 'grains-swallows',
      description: 'Cleanly destoned and sealed in 2 kg transparent nylon bags.',
      unitLabel: '2 kg pack',
      soloPriceNaira: 5000,
      groupTargetSlots: 3,
      weightKg: 2,
      variants: [{ label: '2 kg pack', weightKg: 2, priceDeltaNaira: 0, stockQty: -1 }],
    });
    expect(negativeStock.success).toBe(false);
  });
});
