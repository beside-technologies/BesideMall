import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  ImagePlus,
  MapPin,
  Palette,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Button } from '../ui/Button.tsx';
import { StoreQrCode } from '../ui/StoreQrCode.tsx';
import { uploadBesideMallFile } from '../../lib/storage.ts';
import { buildVendorStoreUrl, buildVendorStoreWhatsAppMessage } from '../../lib/shareLinks.ts';
import {
  useUpdateVendorStorefront,
  type VendorDashboardProfile,
} from '../../hooks/useCatalog.ts';

const BRAND_SWATCHES = [
  { name: 'Deep Pine', hex: '#0F3D3E' },
  { name: 'Terracotta', hex: '#EA580C' },
  { name: 'Farm Forest', hex: '#166534' },
  { name: 'Espresso', hex: '#292524' },
  { name: 'Royal Navy', hex: '#1E3A8A' },
  { name: 'Burgundy', hex: '#881337' },
];

interface VendorStorefrontEditorProps {
  vendor: VendorDashboardProfile;
}

export const VendorStorefrontEditor: React.FC<VendorStorefrontEditorProps> = ({ vendor }) => {
  const updateStorefront = useUpdateVendorStorefront();

  const [logoUrl, setLogoUrl] = useState<string | null>(vendor.logo_url ?? null);
  const [bannerUrl, setBannerUrl] = useState<string | null>(vendor.banner_url ?? null);
  const [customSlug, setCustomSlug] = useState(vendor.slug);
  const [tagline, setTagline] = useState(vendor.tagline ?? '');
  const [announcementBar, setAnnouncementBar] = useState(vendor.announcement_bar ?? '');
  const [businessHours, setBusinessHours] = useState(vendor.business_hours ?? '');
  const [bio, setBio] = useState(vendor.bio ?? '');
  const [accentHex, setAccentHex] = useState(vendor.brand_accent_hex || '#0F3D3E');

  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setLogoUrl(vendor.logo_url ?? null);
    setBannerUrl(vendor.banner_url ?? null);
    setCustomSlug(vendor.slug);
    setTagline(vendor.tagline ?? '');
    setAnnouncementBar(vendor.announcement_bar ?? '');
    setBusinessHours(vendor.business_hours ?? '');
    setBio(vendor.bio ?? '');
    setAccentHex(vendor.brand_accent_hex || '#0F3D3E');
  }, [vendor]);

  const cleanSlugPreview =
    customSlug
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '') || vendor.slug;
  const storeUrl = buildVendorStoreUrl(cleanSlugPreview);
  const whatsappText = buildVendorStoreWhatsAppMessage({
    vendorName: vendor.business_name,
    vendorSlug: cleanSlugPreview,
    overallScore: Number(vendor.overall_score || 5),
  });

  const handleUploadAsset = async (
    kind: 'logo' | 'banner',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (kind === 'logo') setUploadingLogo(true);
    else setUploadingBanner(true);
    setFeedback(null);

    const res = await uploadBesideMallFile('product-media', `store-${kind}`, file);
    if (kind === 'logo') setUploadingLogo(false);
    else setUploadingBanner(false);

    if (res.ok && res.path) {
      if (kind === 'logo') setLogoUrl(res.path);
      else setBannerUrl(res.path);
    } else {
      setFeedback({ type: 'err', text: res.error || `Could not upload ${kind} image.` });
    }
    e.target.value = '';
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const saved = await updateStorefront.mutateAsync({
        logoUrl,
        bannerUrl,
        tagline,
        bio,
        announcementBar,
        brandAccentHex: accentHex,
        businessHours,
        customSlug: cleanSlugPreview,
      });
      setCustomSlug(saved.slug);
      setFeedback({
        type: 'ok',
        text: `Storefront saved live! Your public store is active at besidemall.com/store/${saved.slug}`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save storefront changes.',
      });
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left: Shopify-Style Branding & Store Settings Form */}
      <form
        onSubmit={handleSave}
        className="space-y-5 rounded-2xl border border-line bg-surface p-5 shadow-card lg:col-span-7 sm:p-6"
      >
        <div>
          <h2 className="text-base font-bold text-ink">Customize Your Storefront</h2>
          <p className="mt-1 text-xs text-ink-muted">
            Upload your logo and cover banner, pick a brand color, and customize your shareable
            BesideMall store link.
          </p>
        </div>

        {/* Logo & Banner Uploaders */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-line bg-bg p-4">
            <p className="text-xs font-semibold text-ink">Store Logo (Square)</p>
            <p className="mt-0.5 text-[11px] text-ink-muted">Recommended 400×400 JPG or PNG.</p>
            <div className="mt-3 flex items-center gap-3">
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt="Store logo"
                  className="h-14 w-14 rounded-xl border border-line object-cover"
                />
              ) : (
                <div
                  style={{ backgroundColor: accentHex }}
                  className="flex h-14 w-14 items-center justify-center rounded-xl text-base font-bold text-white"
                >
                  {vendor.business_name.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="flex flex-col gap-1.5">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-soft">
                  <ImagePlus className="h-3.5 w-3.5 text-brand" />
                  <span>{uploadingLogo ? 'Uploading...' : 'Upload Logo'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => void handleUploadAsset('logo', e)}
                    className="hidden"
                  />
                </label>
                {logoUrl && (
                  <button
                    type="button"
                    onClick={() => setLogoUrl(null)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-danger hover:underline"
                  >
                    <Trash2 className="h-3 w-3" /> Remove logo
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-line bg-bg p-4">
            <p className="text-xs font-semibold text-ink">Cover Banner (Wide)</p>
            <p className="mt-0.5 text-[11px] text-ink-muted">Recommended 1600×500 landscape photo.</p>
            <div className="mt-3 space-y-2">
              {bannerUrl ? (
                <img
                  src={bannerUrl}
                  alt="Cover banner preview"
                  className="h-14 w-full rounded-lg border border-line object-cover"
                />
              ) : (
                <div
                  style={{
                    background: `linear-gradient(135deg, ${accentHex} 0%, #0A2627 100%)`,
                  }}
                  className="flex h-14 w-full items-center justify-center rounded-lg text-[11px] font-medium text-white/85"
                >
                  Default Brand Gradient
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-soft">
                  <ImagePlus className="h-3.5 w-3.5 text-brand" />
                  <span>{uploadingBanner ? 'Uploading...' : 'Upload Banner'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => void handleUploadAsset('banner', e)}
                    className="hidden"
                  />
                </label>
                {bannerUrl && (
                  <button
                    type="button"
                    onClick={() => setBannerUrl(null)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-danger hover:underline"
                  >
                    <Trash2 className="h-3 w-3" /> Remove
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Custom Store Link Handle */}
        <div>
          <label htmlFor="store-slug" className="block text-xs font-semibold text-ink">
            Custom Storefront Link
          </label>
          <div className="mt-1 flex items-center overflow-hidden rounded-lg border border-line-strong bg-surface-soft">
            <span className="border-r border-line px-3 py-2 text-xs text-ink-muted">
              besidemall.com/store/
            </span>
            <input
              id="store-slug"
              type="text"
              value={customSlug}
              onChange={(e) => setCustomSlug(e.target.value)}
              placeholder="your-store-name"
              className="font-mono-tabular flex-1 bg-transparent px-3 py-2 text-xs font-semibold text-ink focus:outline-none"
            />
          </div>
        </div>

        {/* Brand Accent Swatches */}
        <div>
          <span className="flex items-center gap-1.5 text-xs font-semibold text-ink">
            <Palette className="h-3.5 w-3.5 text-brand" /> Store Theme Accent Color
          </span>
          <div className="mt-2 flex flex-wrap gap-2">
            {BRAND_SWATCHES.map((swatch) => {
              const selected = accentHex.toLowerCase() === swatch.hex.toLowerCase();
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  onClick={() => setAccentHex(swatch.hex)}
                  className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                    selected
                      ? 'border-ink bg-surface text-ink shadow-sm'
                      : 'border-line bg-bg text-ink-muted hover:text-ink'
                  }`}
                >
                  <span
                    style={{ backgroundColor: swatch.hex }}
                    className="h-3.5 w-3.5 rounded-full"
                  />
                  <span>{swatch.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Announcement Bar + Tagline */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="store-announcement" className="block text-xs font-semibold text-ink">
              Top Announcement Bar (Optional)
            </label>
            <input
              id="store-announcement"
              type="text"
              maxLength={140}
              value={announcementBar}
              onChange={(e) => setAnnouncementBar(e.target.value)}
              placeholder="e.g. Fresh Friday harvest — same-day Lagos dispatch"
              className="mt-1 w-full rounded-lg border border-line-strong bg-surface-soft px-3 py-2 text-xs text-ink"
            />
          </div>

          <div>
            <label htmlFor="store-hours" className="block text-xs font-semibold text-ink">
              Operating Hours (Optional)
            </label>
            <input
              id="store-hours"
              type="text"
              maxLength={120}
              value={businessHours}
              onChange={(e) => setBusinessHours(e.target.value)}
              placeholder="e.g. Mon – Sat, 8:00 AM – 6:00 PM"
              className="mt-1 w-full rounded-lg border border-line-strong bg-surface-soft px-3 py-2 text-xs text-ink"
            />
          </div>
        </div>

        <div>
          <label htmlFor="store-tagline" className="block text-xs font-semibold text-ink">
            Store Tagline
          </label>
          <input
            id="store-tagline"
            type="text"
            maxLength={160}
            value={tagline}
            onChange={(e) => setTagline(e.target.value)}
            placeholder="e.g. Direct Ogun farm-gate garri, honey beans & unadulterated palm oil"
            className="mt-1 w-full rounded-lg border border-line-strong bg-surface-soft px-3 py-2 text-xs text-ink"
          />
        </div>

        <div>
          <label htmlFor="store-bio" className="block text-xs font-semibold text-ink">
            About Your Store / Quality Standards
          </label>
          <textarea
            id="store-bio"
            rows={4}
            maxLength={1000}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Tell shoppers how you source, clean, weigh, and package your foodstuff..."
            className="mt-1 w-full rounded-lg border border-line-strong bg-surface-soft px-3 py-2 text-xs text-ink"
          />
        </div>

        {feedback && (
          <div
            className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
              feedback.type === 'ok'
                ? 'border-emerald/30 bg-emerald-soft text-emerald'
                : 'border-danger/30 bg-danger/10 text-danger'
            }`}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="flex justify-end">
          <Button type="submit" loading={updateStorefront.isPending}>
            <Sparkles className="h-4 w-4" />
            <span>Save Storefront Branding</span>
          </Button>
        </div>
      </form>

      {/* Right: Live Mini Preview + Printable QR Share Kit */}
      <div className="space-y-5 lg:col-span-5">
        {/* Live Preview Card */}
        <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5 text-xs">
            <span className="font-semibold text-ink">Live Storefront Preview</span>
            <Link
              to={`/store/${vendor.slug}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-brand hover:underline"
            >
              Open Live <ExternalLink className="h-3 w-3" />
            </Link>
          </div>

          {announcementBar && (
            <div
              style={{ backgroundColor: accentHex }}
              className="px-3 py-1.5 text-center text-[11px] font-medium text-white"
            >
              {announcementBar}
            </div>
          )}

          <div className="relative h-28 w-full overflow-hidden">
            {bannerUrl ? (
              <img src={bannerUrl} alt="Banner preview" className="h-full w-full object-cover" />
            ) : (
              <div
                style={{
                  background: `linear-gradient(135deg, ${accentHex} 0%, #0A2627 100%)`,
                }}
                className="bm-hero-grid h-full w-full"
              />
            )}
          </div>

          <div className="relative -mt-8 px-4 pb-5">
            {logoUrl ? (
              <img
                src={logoUrl}
                alt={vendor.business_name}
                className="h-16 w-16 rounded-2xl border-4 border-surface bg-surface object-cover shadow"
              />
            ) : (
              <div
                style={{ backgroundColor: accentHex }}
                className="flex h-16 w-16 items-center justify-center rounded-2xl border-4 border-surface text-lg font-bold text-white shadow"
              >
                {vendor.business_name.slice(0, 2).toUpperCase()}
              </div>
            )}

            <div className="mt-2.5">
              <span
                style={{ color: accentHex }}
                className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider"
              >
                <ShieldCheck className="h-3 w-3" /> Verified BesideMall Store
              </span>
              <h3 className="mt-0.5 text-base font-bold text-ink">{vendor.business_name}</h3>
              <p className="mt-0.5 text-xs text-ink-muted">
                {tagline || 'Add a short tagline to describe your foodstuff specialties.'}
              </p>
              <p className="mt-2 inline-flex items-center gap-1 text-[11px] text-ink-muted">
                <MapPin className="h-3 w-3" />
                {vendor.pickup_city}, {vendor.pickup_state}
              </p>
            </div>
          </div>
        </div>

        {/* Share & Print QR Kit */}
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-card">
          <h3 className="text-sm font-bold text-ink">Share &amp; Print Storefront Kit</h3>
          <p className="mt-1 text-xs text-ink-muted">
            Put this QR poster on your market stall, delivery nylon, or WhatsApp Status so buyers
            order directly from your store.
          </p>

          <div className="mt-4 flex justify-center">
            <StoreQrCode
              url={storeUrl}
              storeName={vendor.business_name}
              accentHex={accentHex}
              size={168}
            />
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(storeUrl).catch(() => {});
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-bg px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-soft"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy Link'}
            </button>

            <a
              href={`https://wa.me/?text=${encodeURIComponent(whatsappText)}`}
              target="_blank"
              rel="noreferrer"
              style={{ backgroundColor: accentHex }}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white hover:opacity-90"
            >
              <Share2 className="h-3.5 w-3.5" />
              Share WhatsApp
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
