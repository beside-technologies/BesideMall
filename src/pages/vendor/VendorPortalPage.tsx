import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  BarChart3,
  Camera,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  ImagePlus,
  Package,
  Palette,
  Plus,
  Share2,
  Trash2,
} from 'lucide-react';
import { VendorStorefrontEditor } from '../../components/vendor/VendorStorefrontEditor.tsx';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { buildCsvDownload } from '../../lib/financialGuards.ts';
import { useSettings } from '../../context/SettingsContext.tsx';
import {
  formatNairaFromKobo,
  formatWeightFromGrams,
} from '../../lib/money.ts';
import { uploadBesideMallFile } from '../../lib/storage.ts';
import { buildVendorStoreUrl, buildVendorStoreWhatsAppMessage } from '../../lib/shareLinks.ts';
import {
  vendorProductFormSchema,
  type VendorProductFormValues,
} from '../../lib/catalogMappers.ts';
import {
  useCatalogCategories,
  useCatalogRealtimeSync,
  useMyVendorCatalog,
  useToggleProductPublished,
  useUpdateVariantStock,
  useUpsertVendorProduct,
  type VendorDashboardProduct,
} from '../../hooks/useCatalog.ts';
import {
  useOrdersRealtimeSync,
  useVendorDecideOrder,
  useVendorOrders,
  useVendorStartPreparing,
} from '../../hooks/useOrders.ts';
import { useVendorMarkReadyForPickup } from '../../hooks/useLogistics.ts';
import {
  resolveDateRange,
  useVendorAnalytics,
  type DateRangePreset,
} from '../../hooks/useAnalytics.ts';

type VendorTab = 'catalog' | 'orders' | 'analytics' | 'storefront' | 'form';

interface VariantDraft {
  id?: string;
  sku?: string;
  label: string;
  weightKg: string;
  priceDeltaNaira: string;
  stockQty: string;
}

const EMPTY_VARIANT: VariantDraft = {
  label: '2 kg sealed pack',
  weightKg: '2',
  priceDeltaNaira: '0',
  stockQty: '10',
};

export const VendorPortalPage: React.FC = () => {
  useCatalogRealtimeSync();
  useOrdersRealtimeSync(true);
  const { platformSettings } = useSettings();
  const { data, isLoading, error } = useMyVendorCatalog();
  const { data: categories = [] } = useCatalogCategories();
  const { data: vendorOrders = [] } = useVendorOrders(Boolean(data?.vendor));

  const upsertMutation = useUpsertVendorProduct();
  const stockMutation = useUpdateVariantStock();
  const publishMutation = useToggleProductPublished();
  const decideOrder = useVendorDecideOrder();
  const startPreparing = useVendorStartPreparing();
  const markReady = useVendorMarkReadyForPickup();

  const [readyWeightDrafts, setReadyWeightDrafts] = useState<Record<string, string>>({});
  const [readyPhotoDrafts, setReadyPhotoDrafts] = useState<Record<string, string>>({});
  const [readyCodes, setReadyCodes] = useState<Record<string, string>>({});
  const [analyticsPreset, setAnalyticsPreset] = useState<DateRangePreset>('30d');
  const { fromIso: vFrom, toIso: vTo } = useMemo(
    () => resolveDateRange(analyticsPreset),
    [analyticsPreset]
  );
  const { data: vendorAnalytics } = useVendorAnalytics(vFrom, vTo, Boolean(data?.vendor));

  const [activeTab, setActiveTab] = useState<VendorTab>('catalog');
  const [copiedStore, setCopiedStore] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Inline stock input drafts keyed by variant ID
  const [stockDrafts, setStockDrafts] = useState<Record<string, string>>({});

  // Add / Edit Product Form State
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [categorySlug, setCategorySlug] = useState('grains-swallows');
  const [unitLabel, setUnitLabel] = useState('2 kg sealed pack');
  const [description, setDescription] = useState('');
  const [soloPriceNaira, setSoloPriceNaira] = useState('');
  const [groupPriceNaira, setGroupPriceNaira] = useState('');
  const [groupTargetSlots, setGroupTargetSlots] = useState('4');
  const [weightKg, setWeightKg] = useState('2');
  const [isPerishable, setIsPerishable] = useState(false);
  const [allowLockPay, setAllowLockPay] = useState(true);
  const [allowGiftDrop, setAllowGiftDrop] = useState(true);
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [variants, setVariants] = useState<VariantDraft[]>([{ ...EMPTY_VARIANT }]);
  const [formErrors, setFormErrors] = useState<string[]>([]);

  const vendor = data?.vendor ?? null;
  const products = data?.products ?? [];

  const stats = useMemo(() => {
    const live = products.filter((p) => p.is_published && p.moderation_status === 'active').length;
    const pending = products.filter((p) => p.moderation_status === 'pending_approval').length;
    const outOfStock = products.filter((p) => {
      const avail = p.variants.reduce((sum, v) => sum + Math.max(0, v.stock_qty - v.reserved_qty), 0);
      return avail <= 0;
    }).length;
    return { live, pending, outOfStock };
  }, [products]);

  const resetForm = () => {
    setEditingProductId(null);
    setTitle('');
    setCategorySlug(categories[0]?.slug ?? 'grains-swallows');
    setUnitLabel('2 kg sealed pack');
    setDescription('');
    setSoloPriceNaira('');
    setGroupPriceNaira('');
    setGroupTargetSlots('4');
    setWeightKg('2');
    setIsPerishable(false);
    setAllowLockPay(true);
    setAllowGiftDrop(true);
    setImageUrls([]);
    setVariants([{ ...EMPTY_VARIANT }]);
    setFormErrors([]);
  };

  const startEditProduct = (p: VendorDashboardProduct) => {
    setEditingProductId(p.id);
    setTitle(p.title);
    setCategorySlug(p.category_slug);
    setUnitLabel(p.unit_label || '1 kg pack');
    setDescription(p.description || '');
    setSoloPriceNaira(String(Math.round(p.solo_price_kobo / 100)));
    setGroupPriceNaira(p.group_price_kobo ? String(Math.round(p.group_price_kobo / 100)) : '');
    setGroupTargetSlots(String(p.group_target_slots || 3));
    setWeightKg(String(Number((p.weight_grams / 1000).toFixed(2))));
    setIsPerishable(Boolean(p.is_perishable));
    setAllowLockPay(Boolean(p.allow_lock_pay));
    setAllowGiftDrop(Boolean(p.allow_gift_drop));
    setImageUrls(Array.isArray(p.image_urls) ? p.image_urls : []);
    setVariants(
      p.variants.length > 0
        ? p.variants.map((v) => ({
            id: v.id,
            sku: v.sku,
            label: v.label,
            weightKg: String(Number((v.weight_grams / 1000).toFixed(2))),
            priceDeltaNaira: String(Math.round(v.price_delta_kobo / 100)),
            stockQty: String(v.stock_qty),
          }))
        : [{ ...EMPTY_VARIANT }]
    );
    setFormErrors([]);
    setActiveTab('form');
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (!files.length || !vendor) return;
    setUploadingImg(true);
    setToast(null);
    const uploaded: string[] = [];

    for (const file of files.slice(0, 5 - imageUrls.length)) {
      const res = await uploadBesideMallFile('product-media', vendor.slug, file);
      if (res.ok && (res.previewUrl || res.path)) {
        uploaded.push(res.path);
      } else if (res.error) {
        setToast({ type: 'err', text: res.error });
      }
    }

    if (uploaded.length > 0) {
      setImageUrls((prev) => [...prev, ...uploaded].slice(0, 5));
      setToast({
        type: 'ok',
        text: `Uploaded ${uploaded.length} product photo${uploaded.length === 1 ? '' : 's'} cleanly.`,
      });
    }
    setUploadingImg(false);
    e.target.value = '';
  };

  const handleSubmitProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErrors([]);
    setToast(null);

    const parsed = vendorProductFormSchema.safeParse({
      productId: editingProductId,
      title,
      categorySlug,
      description,
      unitLabel,
      soloPriceNaira,
      groupPriceNaira: groupPriceNaira.trim() === '' ? '' : groupPriceNaira,
      groupTargetSlots,
      weightKg,
      isPerishable,
      allowLockPay,
      allowGiftDrop,
      imageUrls,
      variants: variants.map((v) => ({
        id: v.id || '',
        sku: v.sku || '',
        label: v.label,
        weightKg: v.weightKg,
        priceDeltaNaira: v.priceDeltaNaira,
        stockQty: v.stockQty,
      })),
    });

    if (!parsed.success) {
      setFormErrors(parsed.error.issues.map((i) => i.message));
      return;
    }

    try {
      const res = await upsertMutation.mutateAsync(parsed.data as VendorProductFormValues);
      setToast({
        type: 'ok',
        text: res.auto_approved
          ? 'Product saved and auto-published live to BesideMall.'
          : 'Product submitted for Admin Moderation. It will go live once approved.',
      });
      resetForm();
      setActiveTab('catalog');
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save product.',
      });
    }
  };

  const handleSaveStock = async (variantId: string, currentQty: number) => {
    const raw = stockDrafts[variantId] ?? String(currentQty);
    const qty = Number(raw);
    if (!Number.isInteger(qty) || qty < 0) {
      setToast({ type: 'err', text: 'Stock quantity must be a whole number (0 or higher).' });
      return;
    }
    try {
      await stockMutation.mutateAsync({ variantId, stockQty: qty });
      setToast({
        type: 'ok',
        text:
          qty === 0
            ? 'Stock set to 0 - listing now displays Sold Out on storefront.'
            : `Stock updated to ${qty} unit${qty === 1 ? '' : 's'} live.`,
      });
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update stock.',
      });
    }
  };

  const handleTogglePublished = async (productId: string, nextVal: boolean) => {
    try {
      await publishMutation.mutateAsync({ productId, isPublished: nextVal });
      setToast({
        type: 'ok',
        text: nextVal ? 'Product is now visible on storefront.' : 'Product temporarily hidden.',
      });
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to change visibility.',
      });
    }
  };

  if (isLoading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8">
        <div className="animate-pulse space-y-4">
          <div className="h-24 rounded-2xl border border-line bg-surface" />
          <div className="h-64 rounded-2xl border border-line bg-surface" />
        </div>
      </div>
    );
  }

  if (error || !vendor) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12">
        <div className="rounded-2xl border border-line bg-surface p-8 text-center">
          <h1 className="text-xl font-bold text-ink">No Active Vendor Store Linked</h1>
          <p className="mt-2 text-sm text-ink-muted">
            {error
              ? error.message
              : 'Your account does not have an approved Trader or Farmer storefront yet. Submit an application or wait for Admin approval.'}
          </p>
          <Link
            to="/join?role=trader"
            className="mt-5 inline-flex items-center gap-1.5 rounded-brand bg-brand px-4 py-2.5 text-xs font-semibold text-brand-ink hover:bg-brand-hover"
          >
            Apply as Trader or Farmer
          </Link>
        </div>
      </div>
    );
  }

  const storeUrl = buildVendorStoreUrl(vendor.slug);
  const storeWhatsapp = buildVendorStoreWhatsAppMessage({
    vendorName: vendor.business_name,
    vendorSlug: vendor.slug,
    overallScore: Number(vendor.overall_score ?? 5),
  });

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      {/* Header & Live Scorecard */}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-brand">
            Vendor Portal &middot; <span className="capitalize">{vendor.supplier_type}</span>
          </p>
          <h1 className="mt-1 text-2xl font-bold text-ink">{vendor.business_name}</h1>
          <p className="mt-1 text-sm text-ink-muted">
            {vendor.pickup_city}, {vendor.pickup_state} &middot; Commission:{' '}
            <strong className="text-ink">{Number(vendor.commission_pct).toFixed(1)}%</strong>{' '}
            &middot; Status:{' '}
            <span className="font-semibold capitalize text-emerald">{vendor.status}</span>
          </p>
        </div>

        <div className="rounded-xl border border-line bg-surface px-4 py-3 text-xs">
          <div className="flex items-center justify-between gap-6">
            <span className="font-semibold text-ink">4-Factor Quality Scorecard</span>
            <span className="tabular-naira font-bold text-brand">
              {Number(vendor.overall_score).toFixed(2)} / 5.0
            </span>
          </div>
          <p className="mt-1 text-ink-muted">
            Neatness {Number(vendor.neatness_avg).toFixed(1)} | Timeliness{' '}
            {Number(vendor.timeliness_avg).toFixed(1)} | Packaging{' '}
            {Number(vendor.packaging_avg).toFixed(1)} | Quality{' '}
            {Number(vendor.quality_avg).toFixed(1)}
          </p>
        </div>
      </div>

      {/* Shareable Storefront Bar */}
      <div className="mb-6 flex flex-col justify-between gap-3 rounded-xl border border-line bg-surface p-4 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-ink">Your Shareable Storefront Link</p>
          <p className="mt-0.5 truncate font-mono text-xs text-brand">{storeUrl}</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2 text-xs">
          <Link
            to={`/store/${vendor.slug}`}
            className="rounded-lg border border-line bg-bg px-3 py-2 font-semibold text-ink hover:border-brand"
          >
            Preview Store
          </Link>
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(storeUrl).catch(() => {});
              setCopiedStore(true);
              setTimeout(() => setCopiedStore(false), 2000);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-bg px-3 py-2 font-semibold text-ink hover:border-brand"
          >
            {copiedStore ? <Check className="h-3.5 w-3.5 text-emerald" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedStore ? 'Copied' : 'Copy Link'}
          </button>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(storeWhatsapp)}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald px-3.5 py-2 font-semibold text-white hover:opacity-90"
          >
            <Share2 className="h-3.5 w-3.5" /> Share on WhatsApp
          </a>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-xs text-ink-muted">Total Listings</p>
          <p className="tabular-naira mt-1 text-xl font-bold text-ink">{products.length}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-xs text-ink-muted">Live on Storefront</p>
          <p className="tabular-naira mt-1 text-xl font-bold text-emerald">{stats.live}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-xs text-ink-muted">Pending Approval</p>
          <p className="tabular-naira mt-1 text-xl font-bold text-amber-600">{stats.pending}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-xs text-ink-muted">Sold Out (0 stock)</p>
          <p className="tabular-naira mt-1 text-xl font-bold text-red-600">{stats.outOfStock}</p>
        </div>
      </div>

      {toast && (
        <div
          className={`mb-5 flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
            toast.type === 'ok'
              ? 'border-emerald/30 bg-emerald-soft text-emerald'
              : 'border-red-300 bg-red-50 text-red-800'
          }`}
        >
          {toast.type === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('catalog')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition ${
              activeTab === 'catalog'
                ? 'bg-brand text-brand-ink'
                : 'bg-surface text-ink-muted hover:text-ink'
            }`}
          >
            <Package className="h-3.5 w-3.5" /> My Products &amp; Stock ({products.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition ${
              activeTab === 'orders'
                ? 'bg-brand text-brand-ink'
                : 'bg-surface text-ink-muted hover:text-ink'
            }`}
          >
            <ClipboardList className="h-3.5 w-3.5" /> Incoming Orders ({vendorOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('analytics')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition ${
              activeTab === 'analytics'
                ? 'bg-brand text-brand-ink'
                : 'bg-surface text-ink-muted hover:text-ink'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" /> Sales Analytics
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('storefront')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition ${
              activeTab === 'storefront'
                ? 'bg-brand text-brand-ink'
                : 'bg-surface text-ink-muted hover:text-ink'
            }`}
          >
            <Palette className="h-3.5 w-3.5" /> Storefront &amp; Share
          </button>
          <button
            type="button"
            onClick={() => {
              if (activeTab !== 'form') resetForm();
              setActiveTab('form');
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition ${
              activeTab === 'form'
                ? 'bg-brand text-brand-ink'
                : 'bg-surface text-ink-muted hover:text-ink'
            }`}
          >
            <Plus className="h-3.5 w-3.5" /> {editingProductId ? 'Edit Product' : 'Add New Product'}
          </button>
        </div>

        <p className="text-[11px] text-ink-muted">
          Scale tolerance cap: <strong>{platformSettings.weightTolerancePct}%</strong> &middot;
          Auto-approve threshold:{' '}
          <strong>{platformSettings.autoApproveVendorMinScore.toFixed(1)}★ (5+ ratings)</strong>
        </p>
      </div>

      {/* TAB 1: MY PRODUCTS & INLINE STOCK MANAGEMENT */}
      {activeTab === 'catalog' && (
        <div className="space-y-4">
          {products.length === 0 ? (
            <div className="rounded-2xl border border-line bg-surface p-10 text-center">
              <p className="text-base font-semibold text-ink">No foodstuff listed yet</p>
              <p className="mt-1 text-sm text-ink-muted">
                Add your first sealed foodstuff pack with exact kg weight, photos, and stock count.
              </p>
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setActiveTab('form');
                }}
                className="mt-4 inline-flex items-center gap-1.5 rounded-brand bg-brand px-4 py-2.5 text-xs font-semibold text-brand-ink hover:bg-brand-hover"
              >
                <Plus className="h-4 w-4" /> Create First Listing
              </button>
            </div>
          ) : (
            products.map((p) => {
              const thumb =
                Array.isArray(p.image_urls) && p.image_urls[0]
                  ? p.image_urls[0]
                  : '/images/products/garri-beans.jpg';

              const statusBadge =
                p.moderation_status === 'active' && p.is_published
                  ? { label: 'Live', cls: 'bg-emerald-soft text-emerald' }
                  : p.moderation_status === 'active' && !p.is_published
                    ? { label: 'Hidden', cls: 'bg-surface-soft text-ink-muted' }
                    : p.moderation_status === 'rejected'
                      ? { label: 'Rejected', cls: 'bg-red-100 text-red-800' }
                      : { label: 'Pending Approval', cls: 'bg-amber-100 text-amber-900' };

              return (
                <div
                  key={p.id}
                  className="rounded-xl border border-line bg-surface p-4 sm:p-5"
                >
                  <div className="flex flex-col justify-between gap-4 sm:flex-row">
                    <div className="flex gap-4">
                      <img
                        src={thumb}
                        alt={p.title}
                        className="h-20 w-24 shrink-0 rounded-lg border border-line object-cover"
                      />
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${statusBadge.cls}`}
                          >
                            {statusBadge.label}
                          </span>
                          <span className="text-xs text-ink-muted">{p.category_name}</span>
                        </div>
                        <h3 className="mt-1 text-base font-bold text-ink">{p.title}</h3>
                        <p className="mt-0.5 text-xs text-ink-muted">
                          Solo:{' '}
                          <strong className="tabular-naira text-ink">
                            {formatNairaFromKobo(p.solo_price_kobo)}
                          </strong>
                          {p.group_price_kobo && (
                            <>
                              {' '}
                              &middot; Buy Together:{' '}
                              <strong className="tabular-naira text-emerald">
                                {formatNairaFromKobo(p.group_price_kobo)}
                              </strong>
                            </>
                          )}{' '}
                          &middot; Base weight: {formatWeightFromGrams(p.weight_grams)}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-start gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => startEditProduct(p)}
                        className="inline-flex items-center gap-1 rounded-lg border border-line bg-bg px-3 py-2 font-semibold text-ink hover:border-brand"
                      >
                        <Edit3 className="h-3.5 w-3.5" /> Edit
                      </button>

                      {p.moderation_status === 'active' && (
                        <button
                          type="button"
                          disabled={publishMutation.isPending}
                          onClick={() => handleTogglePublished(p.id, !p.is_published)}
                          className="inline-flex items-center gap-1 rounded-lg border border-line bg-bg px-3 py-2 font-semibold text-ink hover:border-brand disabled:opacity-50"
                        >
                          {p.is_published ? (
                            <>
                              <EyeOff className="h-3.5 w-3.5" /> Hide
                            </>
                          ) : (
                            <>
                              <Eye className="h-3.5 w-3.5" /> Publish
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Variants & Inline Stock Controls */}
                  <div className="mt-4 border-t border-line pt-3">
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      Pack Sizes &amp; Live Stock Control
                    </p>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {p.variants.map((v) => {
                        const available = Math.max(0, v.stock_qty - v.reserved_qty);
                        const draftVal = stockDrafts[v.id] ?? String(v.stock_qty);
                        return (
                          <div
                            key={v.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-bg px-3 py-2 text-xs"
                          >
                            <div>
                              <p className="font-semibold text-ink">
                                {v.label} ({formatWeightFromGrams(v.weight_grams)})
                              </p>
                              <p className="text-[11px] text-ink-muted">
                                Available:{' '}
                                <strong
                                  className={available <= 0 ? 'text-red-600' : 'text-emerald'}
                                >
                                  {available <= 0 ? 'Sold Out (0)' : available}
                                </strong>
                                {v.reserved_qty > 0 && ` · ${v.reserved_qty} reserved`}
                              </p>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min={0}
                                max={100000}
                                aria-label={`Stock for ${v.label}`}
                                value={draftVal}
                                onChange={(e) =>
                                  setStockDrafts((prev) => ({ ...prev, [v.id]: e.target.value }))
                                }
                                className="tabular-naira w-20 rounded-md border border-line bg-surface px-2 py-1 text-xs font-semibold text-ink"
                              />
                              <button
                                type="button"
                                disabled={stockMutation.isPending}
                                onClick={() => handleSaveStock(v.id, v.stock_qty)}
                                className="rounded-md bg-brand px-2.5 py-1 text-[11px] font-semibold text-brand-ink hover:bg-brand-hover disabled:opacity-50"
                              >
                                Save
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: LIVE INCOMING ORDERS (Accept / Start Prep / Reject) */}
      {activeTab === 'orders' && (
        <div className="space-y-3">
          {vendorOrders.length === 0 ? (
            <div className="rounded-2xl border border-line bg-surface p-10 text-center">
              <p className="text-base font-semibold text-ink">No customer orders yet</p>
              <p className="mt-1 text-sm text-ink-muted">
                Once buyers complete payment and Finance verifies their transfer, paid orders appear
                here immediately for you to accept and prepare.
              </p>
            </div>
          ) : (
            vendorOrders.map((ord) => {
              const canDecide = ['paid', 'ready_for_prep'].includes(ord.status);
              const canStartPrep = ord.status === 'vendor_accepted';

              return (
                <div
                  key={ord.id}
                  className="rounded-xl border border-line bg-surface p-4 text-xs sm:p-5"
                >
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-ink">
                          {ord.order_number}
                        </span>
                        <span className="rounded bg-surface-soft px-2 py-0.5 text-[11px] font-semibold capitalize text-brand">
                          {ord.status.replace(/_/g, ' ')}
                        </span>
                        <span className="text-ink-muted">
                          {ord.delivery_city}, {ord.delivery_state}
                        </span>
                      </div>
                      <p className="mt-1 text-ink-muted">
                        Subtotal:{' '}
                        <strong className="tabular-naira text-ink">
                          {formatNairaFromKobo(ord.subtotal_kobo)}
                        </strong>{' '}
                        &middot; Total Weight: {formatWeightFromGrams(ord.total_weight_grams)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canDecide && (
                        <>
                          <button
                            type="button"
                            disabled={decideOrder.isPending}
                            onClick={async () => {
                              try {
                                await decideOrder.mutateAsync({
                                  orderId: ord.id,
                                  decision: 'accept',
                                });
                                setToast({
                                  type: 'ok',
                                  text: `Order ${ord.order_number} accepted.`,
                                });
                              } catch (err) {
                                setToast({
                                  type: 'err',
                                  text: err instanceof Error ? err.message : 'Accept failed.',
                                });
                              }
                            }}
                            className="rounded-lg bg-emerald px-3.5 py-2 font-semibold text-white hover:opacity-90 disabled:opacity-50"
                          >
                            Accept Order
                          </button>
                          <button
                            type="button"
                            disabled={decideOrder.isPending}
                            onClick={async () => {
                              try {
                                await decideOrder.mutateAsync({
                                  orderId: ord.id,
                                  decision: 'reject',
                                  reason: 'Out of stock at stall',
                                });
                                setToast({
                                  type: 'ok',
                                  text: `Order ${ord.order_number} rejected and stock restored.`,
                                });
                              } catch (err) {
                                setToast({
                                  type: 'err',
                                  text: err instanceof Error ? err.message : 'Reject failed.',
                                });
                              }
                            }}
                            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                          >
                            Reject
                          </button>
                        </>
                      )}

                      {canStartPrep && (
                        <button
                          type="button"
                          disabled={startPreparing.isPending}
                          onClick={async () => {
                            try {
                              await startPreparing.mutateAsync(ord.id);
                              setToast({
                                type: 'ok',
                                text: `Order ${ord.order_number} marked Preparing.`,
                              });
                            } catch (err) {
                              setToast({
                                type: 'err',
                                text: err instanceof Error ? err.message : 'Update failed.',
                              });
                            }
                          }}
                          className="rounded-lg bg-brand px-3.5 py-2 font-semibold text-brand-ink hover:bg-brand-hover disabled:opacity-50"
                        >
                          Start Preparing
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 rounded-lg border border-line bg-bg px-3 py-2">
                    {ord.items.map((item) => (
                      <div key={item.id} className="flex justify-between py-0.5">
                        <span className="text-ink">
                          {item.qty}x <strong>{item.title}</strong> ({item.variant_label})
                        </span>
                        <span className="tabular-naira font-semibold text-ink">
                          {formatNairaFromKobo(item.line_total_kobo)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {['vendor_accepted', 'preparing'].includes(ord.status) && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-brand/25 bg-surface-soft p-3">
                      <input
                        type="number"
                        step="0.1"
                        min={0.1}
                        value={
                          readyWeightDrafts[ord.id] ??
                          String(Number((ord.total_weight_grams / 1000).toFixed(2)))
                        }
                        onChange={(e) =>
                          setReadyWeightDrafts((prev) => ({ ...prev, [ord.id]: e.target.value }))
                        }
                        aria-label="Measured scale weight (kg)"
                        placeholder="Scale kg"
                        className="tabular-naira w-24 rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
                      />
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1.5 font-medium text-ink hover:border-brand">
                        <Camera className="h-3.5 w-3.5 text-brand" />
                        <span>{readyPhotoDrafts[ord.id] ? 'Photo Ready' : 'Pack Photo'}</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            const res = await uploadBesideMallFile(
                              'dispatch-proofs',
                              `pack-${ord.order_number}`,
                              f
                            );
                            if (res.ok && res.path) {
                              setReadyPhotoDrafts((prev) => ({ ...prev, [ord.id]: res.path }));
                              setToast({
                                type: 'ok',
                                text: `Pre-dispatch photo uploaded for ${ord.order_number}.`,
                              });
                            } else if (res.error) {
                              setToast({ type: 'err', text: res.error });
                            }
                          }}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={markReady.isPending}
                        onClick={async () => {
                          const photoPath = readyPhotoDrafts[ord.id];
                          if (!photoPath) {
                            setToast({
                              type: 'err',
                              text: 'Upload a sealed pre-dispatch packing photo first.',
                            });
                            return;
                          }
                          const kg = Number(
                            readyWeightDrafts[ord.id] ?? ord.total_weight_grams / 1000
                          );
                          try {
                            const res = await markReady.mutateAsync({
                              orderId: ord.id,
                              photoPath,
                              measuredWeightGrams: Math.round(kg * 1000),
                            });
                            setReadyCodes((prev) => ({
                              ...prev,
                              [ord.id]: res.pickup_handover_code,
                            }));
                            setToast({
                              type: 'ok',
                              text: `Order ${ord.order_number} marked Ready! Pickup Code: ${res.pickup_handover_code} (${res.offers_created} rider offer sent).`,
                            });
                          } catch (err) {
                            setToast({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Mark ready failed.',
                            });
                          }
                        }}
                        className="rounded-md bg-brand px-3 py-1.5 font-semibold text-brand-ink hover:bg-brand-hover disabled:opacity-50"
                      >
                        Mark Ready &amp; Dispatch Rider
                      </button>
                    </div>
                  )}

                  {readyCodes[ord.id] && (
                    <div className="mt-2 rounded-lg border border-emerald/30 bg-emerald-soft px-3 py-2 text-emerald">
                      <strong>6-Digit Rider Pickup Handover Code:</strong>{' '}
                      <span className="font-mono text-sm font-bold">{readyCodes[ord.id]}</span>{' '}
                      (read this only to the assigned BesideMall rider at handover).
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 3: VENDOR SALES ANALYTICS & LOW-STOCK ALERTS */}
      {activeTab === 'analytics' && (
        <div className="space-y-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2">
              {(['today', '7d', '30d'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setAnalyticsPreset(p)}
                  className={`rounded-lg px-3 py-1.5 font-semibold ${
                    analyticsPreset === p
                      ? 'bg-brand text-brand-ink'
                      : 'bg-surface text-ink-muted hover:text-ink'
                  }`}
                >
                  {p === 'today' ? 'Today' : p === '7d' ? '7 Days' : '30 Days'}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={!vendorAnalytics || vendorAnalytics.daily.length === 0}
              onClick={() => {
                if (!vendorAnalytics) return;
                buildCsvDownload(
                  `besidemall-vendor-${vendor.slug}-${analyticsPreset}.csv`,
                  ['Date', 'Orders', 'Revenue (Naira)'],
                  vendorAnalytics.daily.map((d) => [
                    d.day,
                    String(d.orders),
                    (d.revenue_kobo / 100).toFixed(2),
                  ])
                );
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 font-semibold text-ink hover:border-brand disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" /> Export Sales CSV
            </button>
          </div>

          {vendorAnalytics && (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-line bg-surface p-4">
                  <p className="text-ink-muted">Gross Revenue</p>
                  <p className="tabular-naira mt-1 text-lg font-bold text-ink">
                    {formatNairaFromKobo(vendorAnalytics.kpis.gross_revenue_kobo)}
                  </p>
                </div>
                <div className="rounded-xl border border-line bg-surface p-4">
                  <p className="text-ink-muted">Avg Basket ({vendorAnalytics.kpis.total_orders} orders)</p>
                  <p className="tabular-naira mt-1 text-lg font-bold text-brand">
                    {formatNairaFromKobo(vendorAnalytics.kpis.avg_basket_kobo)}
                  </p>
                </div>
                <div className="rounded-xl border border-line bg-surface p-4">
                  <p className="text-ink-muted">Pending / Paid Payouts</p>
                  <p className="tabular-naira mt-1 text-sm font-bold text-emerald">
                    {formatNairaFromKobo(vendorAnalytics.kpis.pending_payout_kobo)} /{' '}
                    {formatNairaFromKobo(vendorAnalytics.kpis.paid_payout_kobo)}
                  </p>
                </div>
                <div className="rounded-xl border border-line bg-surface p-4">
                  <p className="text-ink-muted">Customers (Repeat)</p>
                  <p className="tabular-naira mt-1 text-lg font-bold text-ink">
                    {vendorAnalytics.kpis.unique_customers} ({vendorAnalytics.kpis.repeat_customers})
                  </p>
                </div>
              </div>

              <div className="grid gap-5 lg:grid-cols-12">
                <div className="rounded-xl border border-line bg-surface p-5 lg:col-span-7">
                  <h3 className="text-sm font-bold text-ink">Daily Revenue (₦)</h3>
                  <div className="mt-3 h-56 w-full">
                    {vendorAnalytics.daily.length === 0 ? (
                      <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-line text-ink-muted">
                        No sales recorded in this period yet.
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={vendorAnalytics.daily.map((d) => ({
                            day: d.day.slice(5),
                            revenueNaira: Math.round(d.revenue_kobo / 100),
                          }))}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                          <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                          <YAxis tick={{ fontSize: 11 }} />
                          <Tooltip
                            formatter={(val) => [
                              `₦${Number(val ?? 0).toLocaleString()}`,
                              'Revenue',
                            ]}
                          />
                          <Bar dataKey="revenueNaira" fill="#0f766e" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </div>

                <div className="space-y-4 lg:col-span-5">
                  <div className="rounded-xl border border-line bg-surface p-4">
                    <h3 className="text-sm font-bold text-ink">Top Products</h3>
                    <div className="mt-2 space-y-1.5">
                      {vendorAnalytics.top_products.length === 0 ? (
                        <p className="text-ink-muted">No product sales yet.</p>
                      ) : (
                        vendorAnalytics.top_products.slice(0, 5).map((tp) => (
                          <div key={tp.product_id} className="flex justify-between">
                            <span className="truncate pr-2 text-ink">
                              {tp.title} ({tp.units_sold})
                            </span>
                            <span className="tabular-naira shrink-0 font-bold text-brand">
                              {formatNairaFromKobo(tp.revenue_kobo)}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-line bg-surface p-4">
                    <h3 className="text-sm font-bold text-ink">Low-Stock Alerts (&le; 5 left)</h3>
                    <div className="mt-2 space-y-1.5">
                      {vendorAnalytics.low_stock.length === 0 ? (
                        <p className="text-emerald">All active packs are well stocked.</p>
                      ) : (
                        vendorAnalytics.low_stock.map((ls) => (
                          <div key={ls.variant_id} className="flex justify-between">
                            <span className="truncate pr-2 text-ink">
                              {ls.product_title} ({ls.label})
                            </span>
                            <span className="shrink-0 font-bold text-red-600">
                              {ls.available_stock} left
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 4: ADD / EDIT PRODUCT FORM */}
      {activeTab === 'storefront' && <VendorStorefrontEditor vendor={vendor} />}

      {activeTab === 'form' && (
        <form
          onSubmit={handleSubmitProduct}
          className="space-y-6 rounded-2xl border border-line bg-surface p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-4">
            <div>
              <h2 className="text-lg font-bold text-ink">
                {editingProductId ? 'Edit Product Listing' : 'Add New Foodstuff Product'}
              </h2>
              <p className="text-xs text-ink-muted">
                All prices are stored in exact Naira/kobo and pack weights in grams/kg.
              </p>
            </div>
            {editingProductId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-semibold text-ink-muted hover:text-ink"
              >
                Cancel Edit
              </button>
            )}
          </div>

          {formErrors.length > 0 && (
            <div className="rounded-xl border border-red-300 bg-red-50 p-4 text-xs text-red-900">
              <p className="font-semibold">Please fix the following:</p>
              <ul className="mt-1 list-disc pl-4">
                {formErrors.map((errMsg, i) => (
                  <li key={i}>{errMsg}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-xs sm:col-span-2">
              <span className="font-semibold text-ink">Product Title *</span>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Stone-Free Ogun Ofada Rice (Clean Sealed Nylon)"
                className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink"
              />
            </label>

            <label className="block text-xs">
              <span className="font-semibold text-ink">Foodstuff Category *</span>
              <select
                value={categorySlug}
                onChange={(e) => setCategorySlug(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink"
              >
                {categories.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs">
              <span className="font-semibold text-ink">Primary Pack Unit Label *</span>
              <input
                type="text"
                required
                value={unitLabel}
                onChange={(e) => setUnitLabel(e.target.value)}
                placeholder="e.g. 5 kg nylon pack, 1 paint bucket"
                className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink"
              />
            </label>

            <label className="block text-xs sm:col-span-2">
              <span className="font-semibold text-ink">Description (Origin, Packaging &amp; Quality) *</span>
              <textarea
                rows={3}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe harvest source, how the item is cleaned and heat-sealed, and storage notes..."
                className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink"
              />
            </label>

            <label className="block text-xs">
              <span className="font-semibold text-ink">Solo Price (₦ Naira) *</span>
              <input
                type="number"
                required
                min={100}
                step="50"
                value={soloPriceNaira}
                onChange={(e) => setSoloPriceNaira(e.target.value)}
                placeholder="e.g. 12500"
                className="tabular-naira mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink"
              />
            </label>

            <label className="block text-xs">
              <span className="font-semibold text-ink">Buy Together Group Price (₦, optional)</span>
              <input
                type="number"
                min={100}
                step="50"
                value={groupPriceNaira}
                onChange={(e) => setGroupPriceNaira(e.target.value)}
                placeholder="Lower than Solo price"
                className="tabular-naira mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink"
              />
            </label>

            <label className="block text-xs">
              <span className="font-semibold text-ink">Base Pack Weight (kg) *</span>
              <input
                type="number"
                required
                min={0.1}
                max={500}
                step="0.1"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                className="tabular-naira mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink"
              />
            </label>

            <label className="block text-xs">
              <span className="font-semibold text-ink">Buy Together Target Slots</span>
              <input
                type="number"
                min={2}
                max={20}
                value={groupTargetSlots}
                onChange={(e) => setGroupTargetSlots(e.target.value)}
                className="tabular-naira mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-5 text-xs">
            <label className="inline-flex cursor-pointer items-center gap-2 text-ink">
              <input
                type="checkbox"
                checked={isPerishable}
                onChange={(e) => setIsPerishable(e.target.checked)}
                className="accent-brand"
              />
              Perishable / Fresh Produce (Metro Hubs only)
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-ink">
              <input
                type="checkbox"
                checked={allowLockPay}
                onChange={(e) => setAllowLockPay(e.target.checked)}
                className="accent-brand"
              />
              Allow Lock &amp; Pay installments
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-ink">
              <input
                type="checkbox"
                checked={allowGiftDrop}
                onChange={(e) => setAllowGiftDrop(e.target.checked)}
                className="accent-brand"
              />
              Allow Gift Drop hamper orders
            </label>
          </div>

          {/* Product Photos Upload (Cloudinary) */}
          <div className="space-y-2 border-t border-line pt-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-ink">
                Product Photos (Clean Packaged Item, up to 5)
              </span>
              <span className="text-[11px] text-ink-muted">{imageUrls.length} / 5 uploaded</span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {imageUrls.map((url, idx) => (
                <div key={url} className="relative">
                  <img
                    src={url}
                    alt={`Product photo ${idx + 1}`}
                    className="h-20 w-24 rounded-lg border border-line object-cover"
                  />
                  <button
                    type="button"
                    aria-label="Remove photo"
                    onClick={() => setImageUrls((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute -right-1.5 -top-1.5 rounded-full bg-red-600 p-1 text-white shadow"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}

              {imageUrls.length < 5 && (
                <label className="flex h-20 w-40 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-line-strong bg-surface-soft text-xs font-medium text-ink hover:border-brand">
                  <ImagePlus className="h-4 w-4 text-brand" />
                  <span className="mt-1">{uploadingImg ? 'Uploading...' : 'Upload Photo'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    disabled={uploadingImg}
                    onChange={handleImageUpload}
                    className="hidden"
                  />
                </label>
              )}
            </div>
          </div>

          {/* Pack Sizes / Variants */}
          <div className="space-y-3 border-t border-line pt-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-ink">Pack Sizes &amp; Opening Stock *</p>
                <p className="text-[11px] text-ink-muted">
                  First variant uses your Solo Price (add-on ₦0); add larger bags with a price
                  add-on.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setVariants((prev) => [
                    ...prev,
                    { label: '5 kg bag', weightKg: '5', priceDeltaNaira: '0', stockQty: '5' },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-bg px-3 py-1.5 text-xs font-semibold text-ink hover:border-brand"
              >
                <Plus className="h-3.5 w-3.5" /> Add Pack Size
              </button>
            </div>

            <div className="space-y-2.5">
              {variants.map((v, idx) => (
                <div
                  key={idx}
                  className="grid gap-2.5 rounded-xl border border-line bg-bg p-3 sm:grid-cols-12"
                >
                  <label className="block text-[11px] sm:col-span-4">
                    <span className="font-medium text-ink-muted">Pack Label</span>
                    <input
                      type="text"
                      required
                      value={v.label}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, label: e.target.value } : row))
                        )
                      }
                      className="mt-1 w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
                    />
                  </label>
                  <label className="block text-[11px] sm:col-span-2">
                    <span className="font-medium text-ink-muted">Weight (kg)</span>
                    <input
                      type="number"
                      step="0.1"
                      min={0.1}
                      required
                      value={v.weightKg}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, weightKg: e.target.value } : row
                          )
                        )
                      }
                      className="tabular-naira mt-1 w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
                    />
                  </label>
                  <label className="block text-[11px] sm:col-span-3">
                    <span className="font-medium text-ink-muted">Extra Price (+₦)</span>
                    <input
                      type="number"
                      min={0}
                      step="50"
                      required
                      value={v.priceDeltaNaira}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, priceDeltaNaira: e.target.value } : row
                          )
                        )
                      }
                      className="tabular-naira mt-1 w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
                    />
                  </label>
                  <label className="block text-[11px] sm:col-span-2">
                    <span className="font-medium text-ink-muted">Stock Qty</span>
                    <input
                      type="number"
                      min={0}
                      required
                      value={v.stockQty}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, stockQty: e.target.value } : row
                          )
                        )
                      }
                      className="tabular-naira mt-1 w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
                    />
                  </label>
                  <div className="flex items-end justify-end sm:col-span-1">
                    {variants.length > 1 && (
                      <button
                        type="button"
                        aria-label="Remove variant"
                        onClick={() => setVariants((prev) => prev.filter((_, i) => i !== idx))}
                        className="rounded-md p-2 text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-3 border-t border-line pt-4">
            <button
              type="button"
              onClick={() => {
                resetForm();
                setActiveTab('catalog');
              }}
              className="rounded-brand border border-line bg-bg px-4 py-2.5 text-xs font-semibold text-ink hover:border-brand"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={upsertMutation.isPending || uploadingImg}
              className="rounded-brand bg-brand px-5 py-2.5 text-xs font-semibold text-brand-ink transition hover:bg-brand-hover disabled:opacity-50"
            >
              {upsertMutation.isPending
                ? 'Saving...'
                : editingProductId
                  ? 'Save Product Changes'
                  : 'Submit Product Listing'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
