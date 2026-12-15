import { useEffect, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from '../lib/supabase.ts';
import {
  CATEGORIES,
  SHOWCASE_PRODUCTS,
  type CatalogProduct,
  type ProductCategory,
  type VendorSummary,
} from '../lib/catalogData.ts';
import {
  kgToGrams,
  mapDbCatalogRowToProduct,
  mapDbCategories,
  mergeWithDemoFill,
  nairaToKobo,
  type DbCatalogProductRow,
  type VendorProductFormValues,
} from '../lib/catalogMappers.ts';
import { useSettings } from '../context/SettingsContext.tsx';

export type CatalogSortOption = 'newest' | 'price_asc' | 'price_desc' | 'rating';
export type CatalogModeFilter = 'all' | 'group' | 'lock' | 'gift';

export interface CatalogQueryParams {
  query?: string;
  categorySlug?: string;
  vendorSlug?: string;
  mode?: CatalogModeFilter;
  sort?: CatalogSortOption;
  limit?: number;
  allowDemoFill?: boolean;
}

/**
 * Subscribes to Supabase Realtime postgres_changes on public.products & public.product_variants.
 * When a vendor edits stock or an admin approves/suspends a listing, storefront caches refresh within seconds.
 */
export function useCatalogRealtimeSync() {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;

    const channel = supabase
      .channel('besidemall-catalog-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'products' },
        () => {
          queryClient.invalidateQueries({ queryKey: ['catalog'] });
          queryClient.invalidateQueries({ queryKey: ['vendor-catalog'] });
          queryClient.invalidateQueries({ queryKey: ['admin-moderation'] });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'product_variants' },
        () => {
          queryClient.invalidateQueries({ queryKey: ['catalog'] });
          queryClient.invalidateQueries({ queryKey: ['vendor-catalog'] });
        }
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [queryClient]);
}

export function useCatalogProducts(params: CatalogQueryParams = {}) {
  const { platformSettings } = useSettings();
  const {
    query = '',
    categorySlug = 'all',
    vendorSlug,
    mode = 'all',
    sort = 'newest',
    limit = 48,
    allowDemoFill = true,
  } = params;

  const queryRes = useQuery<CatalogProduct[]>({
    queryKey: ['catalog', 'products', { query, categorySlug, vendorSlug, mode, sort, limit }],
    staleTime: 15_000,
    queryFn: async () => {
      if (!isSupabaseConfigured || !supabase) return [];

      const { data, error } = await supabase.rpc('search_catalog_products', {
        p_query: query.trim() || null,
        p_category_slug: categorySlug === 'all' ? null : categorySlug,
        p_vendor_slug: vendorSlug || null,
        p_mode: mode,
        p_sort: sort,
        p_limit: limit,
      });

      if (error) {
        throw new Error(error.message);
      }

      const rows = Array.isArray(data) ? (data as DbCatalogProductRow[]) : [];
      return rows.map(mapDbCatalogRowToProduct);
    },
  });

  const merged = useMemo(() => {
    const live = queryRes.data ?? [];
    if (!allowDemoFill || vendorSlug) {
      return {
        products: live,
        liveCount: live.length,
        demoFillCount: 0,
        hasDemoFill: false,
      };
    }

    return mergeWithDemoFill(live, {
      showDemoFill: platformSettings.showDemoFill,
      threshold: platformSettings.demoFillThreshold,
      filter: { query, categorySlug, mode },
    });
  }, [
    queryRes.data,
    allowDemoFill,
    vendorSlug,
    platformSettings.showDemoFill,
    platformSettings.demoFillThreshold,
    query,
    categorySlug,
    mode,
  ]);

  return {
    ...queryRes,
    liveProducts: queryRes.data ?? [],
    products: merged.products,
    liveCount: merged.liveCount,
    demoFillCount: merged.demoFillCount,
    hasDemoFill: merged.hasDemoFill,
  };
}

export function useCatalogCategories() {
  return useQuery<ProductCategory[]>({
    queryKey: ['catalog', 'categories'],
    staleTime: 30_000,
    queryFn: async () => {
      if (!isSupabaseConfigured || !supabase) {
        return CATEGORIES.filter((c) => c.slug !== 'all').map((c) => ({ ...c, liveProductCount: 0 }));
      }
      const { data, error } = await supabase.rpc('get_catalog_categories_with_counts');
      if (error) {
        return CATEGORIES.filter((c) => c.slug !== 'all').map((c) => ({ ...c, liveProductCount: 0 }));
      }
      const mapped = mapDbCategories(data);
      return mapped.length > 0
        ? mapped
        : CATEGORIES.filter((c) => c.slug !== 'all').map((c) => ({ ...c, liveProductCount: 0 }));
    },
  });
}

export interface TopVendorItem extends VendorSummary {
  supplierType: string;
  ratingCount: number;
}

export function useTopVendors(limit = 6) {
  return useQuery<TopVendorItem[]>({
    queryKey: ['catalog', 'top-vendors', limit],
    staleTime: 30_000,
    queryFn: async () => {
      if (!isSupabaseConfigured || !supabase) return [];
      const { data, error } = await supabase
        .from('vendors_public')
        .select(
          'id, slug, business_name, pickup_city, pickup_state, supplier_type, overall_score, neatness_avg, timeliness_avg, packaging_avg, quality_avg, rating_count, is_gift_certified, logo_url, banner_url, tagline, bio, announcement_bar, brand_accent_hex, business_hours'
        )
        .eq('status', 'active')
        .order('overall_score', { ascending: false })
        .order('rating_count', { ascending: false })
        .limit(limit);

      if (error || !Array.isArray(data)) return [];
      return data.map((v) => ({
        id: String(v.id),
        slug: String(v.slug),
        businessName: String(v.business_name),
        pickupCity: String(v.pickup_city),
        pickupState: String(v.pickup_state),
        supplierType: String(v.supplier_type ?? 'trader'),
        overallScore: Number(v.overall_score ?? 5),
        neatnessAvg: Number(v.neatness_avg ?? 5),
        timelinessAvg: Number(v.timeliness_avg ?? 5),
        packagingAvg: Number(v.packaging_avg ?? 5),
        qualityAvg: Number(v.quality_avg ?? 5),
        ratingCount: Number(v.rating_count ?? 0),
        isGiftCertified: Boolean(v.is_gift_certified),
        logoUrl: v.logo_url ? String(v.logo_url) : null,
        bannerUrl: v.banner_url ? String(v.banner_url) : null,
        tagline: v.tagline ? String(v.tagline) : null,
        bio: v.bio ? String(v.bio) : null,
        announcementBar: v.announcement_bar ? String(v.announcement_bar) : null,
        brandAccentHex: v.brand_accent_hex ? String(v.brand_accent_hex) : '#0F3D3E',
        businessHours: v.business_hours ? String(v.business_hours) : null,
      }));
    },
  });
}

export function useProductBySlug(slug: string | undefined) {
  const { platformSettings } = useSettings();

  return useQuery<CatalogProduct | null>({
    queryKey: ['catalog', 'product', slug, platformSettings.showDemoFill],
    enabled: Boolean(slug),
    staleTime: 15_000,
    queryFn: async () => {
      if (!slug) return null;

      if (isSupabaseConfigured && supabase) {
        const { data, error } = await supabase
          .from('catalog_products_v')
          .select('*')
          .eq('slug', slug)
          .maybeSingle();

        if (!error && data) {
          return mapDbCatalogRowToProduct(data as unknown as DbCatalogProductRow);
        }
      }

      if (platformSettings.showDemoFill) {
        const sample = SHOWCASE_PRODUCTS.find((p) => p.slug === slug);
        if (sample) {
          return { ...sample, isDemoSample: true, isSoldOut: false };
        }
      }

      return null;
    },
  });
}

export interface VendorStoreResult {
  vendor: TopVendorItem | null;
  products: CatalogProduct[];
  isSampleStore: boolean;
}

export function useVendorStore(vendorSlug: string | undefined) {
  const { platformSettings } = useSettings();

  return useQuery<VendorStoreResult>({
    queryKey: ['catalog', 'vendor-store', vendorSlug, platformSettings.showDemoFill],
    enabled: Boolean(vendorSlug),
    staleTime: 15_000,
    queryFn: async () => {
      if (!vendorSlug) return { vendor: null, products: [], isSampleStore: false };

      if (isSupabaseConfigured && supabase) {
        const { data: vData } = await supabase
          .from('vendors_public')
          .select(
            'id, slug, business_name, pickup_city, pickup_state, supplier_type, overall_score, neatness_avg, timeliness_avg, packaging_avg, quality_avg, rating_count, is_gift_certified, logo_url, banner_url, tagline, bio, announcement_bar, brand_accent_hex, business_hours'
          )
          .eq('slug', vendorSlug.toLowerCase())
          .eq('status', 'active')
          .maybeSingle();

        if (vData) {
          const { data: prodData } = await supabase.rpc('search_catalog_products', {
            p_vendor_slug: vendorSlug.toLowerCase(),
            p_limit: 100,
          });
          const rows = Array.isArray(prodData) ? (prodData as DbCatalogProductRow[]) : [];
          return {
            vendor: {
              id: String(vData.id),
              slug: String(vData.slug),
              businessName: String(vData.business_name),
              pickupCity: String(vData.pickup_city),
              pickupState: String(vData.pickup_state),
              supplierType: String(vData.supplier_type ?? 'trader'),
              overallScore: Number(vData.overall_score ?? 5),
              neatnessAvg: Number(vData.neatness_avg ?? 5),
              timelinessAvg: Number(vData.timeliness_avg ?? 5),
              packagingAvg: Number(vData.packaging_avg ?? 5),
              qualityAvg: Number(vData.quality_avg ?? 5),
              ratingCount: Number(vData.rating_count ?? 0),
              isGiftCertified: Boolean(vData.is_gift_certified),
              logoUrl: vData.logo_url ? String(vData.logo_url) : null,
              bannerUrl: vData.banner_url ? String(vData.banner_url) : null,
              tagline: vData.tagline ? String(vData.tagline) : null,
              bio: vData.bio ? String(vData.bio) : null,
              announcementBar: vData.announcement_bar ? String(vData.announcement_bar) : null,
              brandAccentHex: vData.brand_accent_hex ? String(vData.brand_accent_hex) : '#0F3D3E',
              businessHours: vData.business_hours ? String(vData.business_hours) : null,
            },
            products: rows.map(mapDbCatalogRowToProduct),
            isSampleStore: false,
          };
        }
      }

      if (platformSettings.showDemoFill) {
        const demoItems = SHOWCASE_PRODUCTS.filter((p) => p.vendor.slug === vendorSlug);
        if (demoItems.length > 0) {
          const v = demoItems[0].vendor;
          return {
            vendor: { ...v, supplierType: 'trader', ratingCount: 0 },
            products: demoItems.map((p) => ({ ...p, isDemoSample: true })),
            isSampleStore: true,
          };
        }
      }

      return { vendor: null, products: [], isSampleStore: false };
    },
  });
}

// ---------------------------------------------------------------------------
// Vendor Portal Hooks (Real authenticated vendor CRUD)
// ---------------------------------------------------------------------------
export interface VendorDashboardProfile {
  id: string;
  business_name: string;
  slug: string;
  pickup_state: string;
  pickup_city: string;
  status: string;
  supplier_type: string;
  fulfillment_mode: string;
  commission_pct: number;
  overall_score: number;
  neatness_avg: number;
  timeliness_avg: number;
  packaging_avg: number;
  quality_avg: number;
  rating_count: number;
  is_gift_certified: boolean;
  logo_url?: string | null;
  banner_url?: string | null;
  tagline?: string | null;
  bio?: string | null;
  announcement_bar?: string | null;
  brand_accent_hex?: string | null;
  business_hours?: string | null;
}

export interface VendorDashboardVariant {
  id: string;
  sku: string;
  label: string;
  price_delta_kobo: number;
  weight_grams: number;
  stock_qty: number;
  reserved_qty: number;
  is_active: boolean;
}

export interface VendorDashboardProduct {
  id: string;
  slug: string;
  title: string;
  description: string;
  unit_label: string;
  category_slug: string;
  category_name: string;
  solo_price_kobo: number;
  group_price_kobo: number | null;
  group_target_slots: number;
  weight_grams: number;
  is_perishable: boolean;
  allow_lock_pay: boolean;
  allow_gift_drop: boolean;
  image_urls: string[];
  moderation_status: 'draft' | 'pending_approval' | 'active' | 'rejected' | 'archived';
  is_published: boolean;
  published_at: string | null;
  created_at: string;
  variants: VendorDashboardVariant[];
}

export interface VendorDashboardData {
  vendor: VendorDashboardProfile | null;
  products: VendorDashboardProduct[];
}

export function useMyVendorCatalog() {
  return useQuery<VendorDashboardData>({
    queryKey: ['vendor-catalog'],
    staleTime: 10_000,
    queryFn: async () => {
      if (!isSupabaseConfigured || !supabase) {
        return { vendor: null, products: [] };
      }
      const [dashRes, profRes] = await Promise.all([
        supabase.rpc('get_vendor_dashboard_catalog'),
        supabase.rpc('get_my_vendor_profile'),
      ]);
      if (dashRes.error) throw new Error(dashRes.error.message);
      const payload = (dashRes.data ?? {}) as Partial<VendorDashboardData>;
      const branding = (profRes.data ?? {}) as Partial<VendorDashboardProfile>;
      const mergedVendor = payload.vendor
        ? {
            ...payload.vendor,
            logo_url: branding.logo_url ?? payload.vendor.logo_url ?? null,
            banner_url: branding.banner_url ?? payload.vendor.banner_url ?? null,
            tagline: branding.tagline ?? payload.vendor.tagline ?? null,
            bio: branding.bio ?? payload.vendor.bio ?? null,
            announcement_bar: branding.announcement_bar ?? payload.vendor.announcement_bar ?? null,
            brand_accent_hex: branding.brand_accent_hex ?? payload.vendor.brand_accent_hex ?? '#0F3D3E',
            business_hours: branding.business_hours ?? payload.vendor.business_hours ?? null,
          }
        : null;
      return {
        vendor: mergedVendor,
        products: Array.isArray(payload.products) ? payload.products : [],
      };
    },
  });
}

export interface UpdateVendorStorefrontInput {
  logoUrl: string | null;
  bannerUrl: string | null;
  tagline: string;
  bio: string;
  announcementBar: string;
  brandAccentHex: string;
  businessHours: string;
  customSlug: string;
}

export function useUpdateVendorStorefront() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: UpdateVendorStorefrontInput) => {
      if (!isSupabaseConfigured || !supabase) {
        throw new Error('Supabase is not configured');
      }
      const { data, error } = await supabase.rpc('update_my_vendor_storefront', {
        p_logo_url: input.logoUrl || null,
        p_banner_url: input.bannerUrl || null,
        p_tagline: input.tagline || null,
        p_bio: input.bio || null,
        p_announcement_bar: input.announcementBar || null,
        p_brand_accent_hex: input.brandAccentHex || '#0F3D3E',
        p_business_hours: input.businessHours || null,
        p_custom_slug: input.customSlug || null,
      });
      if (error) throw new Error(error.message);
      return data as { ok: boolean; slug: string; brand_accent_hex: string };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vendor-catalog'] });
      queryClient.invalidateQueries({ queryKey: ['catalog'] });
    },
  });
}

export function useUpsertVendorProduct() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (values: VendorProductFormValues) => {
      if (!isSupabaseConfigured || !supabase) {
        throw new Error('Supabase is not configured');
      }
      const soloKobo = nairaToKobo(values.soloPriceNaira);
      const groupKobo =
        values.groupPriceNaira !== '' && values.groupPriceNaira !== undefined
          ? nairaToKobo(Number(values.groupPriceNaira))
          : null;

      const variantsPayload = values.variants.map((v) => ({
        ...(v.id ? { id: v.id } : {}),
        ...(v.sku ? { sku: v.sku } : {}),
        label: v.label,
        price_delta_kobo: nairaToKobo(v.priceDeltaNaira),
        weight_grams: kgToGrams(v.weightKg),
        stock_qty: v.stockQty,
      }));

      const { data, error } = await supabase.rpc('upsert_vendor_product', {
        p_product_id: values.productId ?? null,
        p_category_slug: values.categorySlug,
        p_title: values.title,
        p_description: values.description,
        p_unit_label: values.unitLabel,
        p_solo_price_kobo: soloKobo,
        p_group_price_kobo: groupKobo,
        p_group_target_slots: values.groupTargetSlots,
        p_weight_grams: kgToGrams(values.weightKg),
        p_is_perishable: values.isPerishable,
        p_allow_lock_pay: values.allowLockPay,
        p_allow_gift_drop: values.allowGiftDrop,
        p_image_urls: values.imageUrls,
        p_variants: variantsPayload,
      });

      if (error) throw new Error(error.message);
      return data as {
        ok: boolean;
        product_id: string;
        slug: string;
        moderation_status: string;
        is_published: boolean;
        auto_approved: boolean;
      };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vendor-catalog'] });
      queryClient.invalidateQueries({ queryKey: ['catalog'] });
      queryClient.invalidateQueries({ queryKey: ['admin-moderation'] });
    },
  });
}

export function useUpdateVariantStock() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: { variantId: string; stockQty: number; isActive?: boolean }) => {
      if (!isSupabaseConfigured || !supabase) throw new Error('Supabase is not configured');
      const { data, error } = await supabase.rpc('update_vendor_variant_stock', {
        p_variant_id: input.variantId,
        p_stock_qty: input.stockQty,
        p_is_active: input.isActive ?? true,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vendor-catalog'] });
      queryClient.invalidateQueries({ queryKey: ['catalog'] });
      queryClient.invalidateQueries({ queryKey: ['admin-moderation'] });
    },
  });
}

export function useToggleProductPublished() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: { productId: string; isPublished: boolean }) => {
      if (!isSupabaseConfigured || !supabase) throw new Error('Supabase is not configured');
      const { data, error } = await supabase.rpc('toggle_vendor_product_published', {
        p_product_id: input.productId,
        p_is_published: input.isPublished,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vendor-catalog'] });
      queryClient.invalidateQueries({ queryKey: ['catalog'] });
      queryClient.invalidateQueries({ queryKey: ['admin-moderation'] });
    },
  });
}

// ---------------------------------------------------------------------------
// Admin Moderation, Vendor Directory & Onboarding Queue Hooks
// ---------------------------------------------------------------------------
export interface AdminModerationProduct {
  id: string;
  slug: string;
  title: string;
  unit_label: string;
  category_name: string;
  vendor_id: string;
  vendor_name: string;
  vendor_slug: string;
  vendor_status: string;
  vendor_kyc_status?: 'unverified' | 'pending_review' | 'verified' | 'rejected';
  vendor_can_publish_products?: boolean;
  vendor_cac_document_url?: string | null;
  vendor_passport_photo_url?: string | null;
  solo_price_kobo: number;
  group_price_kobo: number | null;
  weight_grams: number;
  image_urls: string[];
  moderation_status: string;
  is_published: boolean;
  published_at: string | null;
  created_at: string;
  total_stock: number;
}

export interface AdminVendorRow {
  id: string;
  business_name: string;
  slug: string;
  pickup_state: string;
  pickup_city: string;
  supplier_type: string;
  status: 'pending' | 'active' | 'warning' | 'suspended';
  kyc_status?: 'unverified' | 'pending_review' | 'verified' | 'rejected';
  can_publish_products?: boolean;
  cac_or_nin?: string | null;
  cac_document_url?: string | null;
  passport_photo_url?: string | null;
  commission_pct: number;
  overall_score: number;
  product_count: number;
  created_at: string;
}

export interface AdminOnboardingApp {
  id: string;
  user_id: string | null;
  role_type: 'individual' | 'restaurant' | 'trader' | 'farmer';
  applicant_name: string;
  business_or_farm_name: string;
  proposed_slug: string | null;
  email: string;
  phone: string;
  state: string;
  lga_or_market: string;
  primary_items: string | null;
  fulfillment_mode: string | null;
  has_digital_scale: boolean;
  cac_or_nin?: string | null;
  cac_document_url?: string | null;
  passport_photo_url?: string | null;
  status: 'pending_review' | 'approved' | 'needs_info' | 'rejected';
  approved_commission_pct: number | null;
  review_note: string | null;
  created_at: string;
}

export function useAdminModerationQueue() {
  return useQuery<{ products: AdminModerationProduct[]; vendors: AdminVendorRow[] }>({
    queryKey: ['admin-moderation'],
    staleTime: 10_000,
    queryFn: async () => {
      if (!isSupabaseConfigured || !supabase) return { products: [], vendors: [] };
      const { data, error } = await supabase.rpc('get_admin_moderation_queue');
      if (error) throw new Error(error.message);
      const res = (data ?? {}) as { products?: AdminModerationProduct[]; vendors?: AdminVendorRow[] };
      return {
        products: Array.isArray(res.products) ? res.products : [],
        vendors: Array.isArray(res.vendors) ? res.vendors : [],
      };
    },
  });
}

export function useAdminOnboardingQueue() {
  return useQuery<AdminOnboardingApp[]>({
    queryKey: ['admin-onboarding'],
    staleTime: 10_000,
    queryFn: async () => {
      if (!isSupabaseConfigured || !supabase) return [];
      const { data, error } = await supabase.rpc('get_admin_onboarding_queue');
      if (error) throw new Error(error.message);
      return Array.isArray(data) ? (data as AdminOnboardingApp[]) : [];
    },
  });
}

export function useApproveOnboarding() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      applicationId: string;
      approvedCommissionPct?: number | null;
      reviewNote?: string;
    }) => {
      if (!isSupabaseConfigured || !supabase) throw new Error('Supabase is not configured');
      const { data, error } = await supabase.rpc('approve_onboarding_application', {
        p_application_id: input.applicationId,
        p_approved_commission_pct: input.approvedCommissionPct ?? null,
        p_review_note: input.reviewNote ?? null,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-onboarding'] });
      queryClient.invalidateQueries({ queryKey: ['admin-moderation'] });
      queryClient.invalidateQueries({ queryKey: ['catalog'] });
    },
  });
}

export function useReviewOnboardingDecision() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      applicationId: string;
      decision: 'needs_info' | 'rejected';
      reviewNote?: string;
    }) => {
      if (!isSupabaseConfigured || !supabase) throw new Error('Supabase is not configured');
      const { data, error } = await supabase.rpc('review_onboarding_decision', {
        p_application_id: input.applicationId,
        p_decision: input.decision,
        p_review_note: input.reviewNote ?? null,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-onboarding'] });
    },
  });
}

export function useModerateProduct() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      productId: string;
      decision: 'active' | 'rejected' | 'archived';
      note?: string;
    }) => {
      if (!isSupabaseConfigured || !supabase) throw new Error('Supabase is not configured');
      const { data, error } = await supabase.rpc('moderate_product', {
        p_product_id: input.productId,
        p_decision: input.decision,
        p_note: input.note ?? null,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-moderation'] });
      queryClient.invalidateQueries({ queryKey: ['catalog'] });
      queryClient.invalidateQueries({ queryKey: ['vendor-catalog'] });
    },
  });
}

export function useSetVendorStatus() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      vendorId: string;
      status: 'active' | 'warning' | 'suspended';
      reason?: string;
    }) => {
      if (!isSupabaseConfigured || !supabase) throw new Error('Supabase is not configured');
      const { data, error } = await supabase.rpc('set_vendor_status', {
        p_vendor_id: input.vendorId,
        p_status: input.status,
        p_reason: input.reason ?? null,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-moderation'] });
      queryClient.invalidateQueries({ queryKey: ['catalog'] });
      queryClient.invalidateQueries({ queryKey: ['vendor-catalog'] });
    },
  });
}

export function useAdminSetVendorKycAndPosting() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      vendorId: string;
      kycStatus?: 'unverified' | 'pending_review' | 'verified' | 'rejected';
      canPublishProducts?: boolean;
      note?: string;
    }) => {
      if (!isSupabaseConfigured || !supabase) throw new Error('Supabase is not configured');
      const { data, error } = await supabase.rpc('admin_set_vendor_kyc_and_posting', {
        p_vendor_id: input.vendorId,
        p_kyc_status: input.kycStatus ?? null,
        p_can_publish_products:
          typeof input.canPublishProducts === 'boolean' ? input.canPublishProducts : null,
        p_note: input.note ?? null,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-moderation'] });
      queryClient.invalidateQueries({ queryKey: ['admin-onboarding'] });
    },
  });
}
