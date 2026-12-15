import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  Clock,
  Copy,
  Gift,
  MessageCircle,
  Plus,
  QrCode,
  Search,
  Share2,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { formatNairaFromKobo } from '../../lib/money.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useCatalogProducts } from '../../hooks/useCatalog.ts';
import {
  useCreateGroupPool,
  useGroupPoolByCode,
  useJoinGroupPoolSlots,
  useOpenGroupPools,
  useSetPoolExpiryPreference,
} from '../../hooks/useCommerceFlows.ts';
import { Button } from '../../components/ui/Button.tsx';
import { StateBlock } from '../../components/ui/StateBlock.tsx';
import { StoreQrCode } from '../../components/ui/StoreQrCode.tsx';

type PoolPreset = 'split_friends' | 'host_covers' | 'gift_chip_in';

const PRESET_CONFIG: Record<
  PoolPreset,
  {
    title: string;
    desc: string;
    billingMode: 'split_pay' | 'creator_pays_all';
    selectionMode: 'creator_locked' | 'member_choice';
    deliveryMode: 'single_drop' | 'individual_addresses';
  }
> = {
  split_friends: {
    title: 'Split with friends',
    desc: 'Everyone pays their own share and receives their sealed portion.',
    billingMode: 'split_pay',
    selectionMode: 'member_choice',
    deliveryMode: 'individual_addresses',
  },
  host_covers: {
    title: "I'll cover everyone",
    desc: 'One host covers the whole bulk order and sends portions to one hub.',
    billingMode: 'creator_pays_all',
    selectionMode: 'creator_locked',
    deliveryMode: 'single_drop',
  },
  gift_chip_in: {
    title: 'Gift chip-in',
    desc: 'Friends chip in together to send one big food hamper to a recipient.',
    billingMode: 'split_pay',
    selectionMode: 'creator_locked',
    deliveryMode: 'single_drop',
  },
};

export const GroupPoolPage: React.FC = () => {
  const { poolCode } = useParams<{ poolCode?: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [poolProductSearch, setPoolProductSearch] = useState('');
  const { data: openPools = [], isLoading: loadingOpen } = useOpenGroupPools(12);
  const { data: pool, isLoading: loadingPool, error: poolError } = useGroupPoolByCode(poolCode);
  const { liveProducts } = useCatalogProducts({
    query: poolProductSearch,
    mode: 'group',
    allowDemoFill: false,
    limit: 30,
  });

  const createPool = useCreateGroupPool();
  const joinPool = useJoinGroupPoolSlots();
  const setExpiryPref = useSetPoolExpiryPreference();

  // Create Pool Modal / Drawer state
  const [showCreate, setShowCreate] = useState(false);
  const [preset, setPreset] = useState<PoolPreset>('split_friends');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [billingMode, setBillingMode] = useState<'split_pay' | 'creator_pays_all'>('split_pay');
  const [selectionMode, setSelectionMode] = useState<'creator_locked' | 'member_choice'>('member_choice');
  const [deliveryMode, setDeliveryMode] = useState<'single_drop' | 'individual_addresses'>('individual_addresses');
  const [selectedProdId, setSelectedProdId] = useState('');
  const [createErr, setCreateErr] = useState<string | null>(null);

  // Join Pool state
  const [slotCount, setSlotCount] = useState(1);
  const [selectedVariantId, setSelectedVariantId] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [joinNotice, setJoinNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);

  useEffect(() => {
    const cfg = PRESET_CONFIG[preset];
    setBillingMode(cfg.billingMode);
    setSelectionMode(cfg.selectionMode);
    setDeliveryMode(cfg.deliveryMode);
  }, [preset]);

  useEffect(() => {
    if (!selectedVariantId && pool?.product?.variants?.[0]) {
      setSelectedVariantId(pool.locked_variant_id || pool.product.variants[0].id);
    }
  }, [pool, selectedVariantId]);

  useEffect(() => {
    if (!selectedProdId && liveProducts[0]) {
      setSelectedProdId(liveProducts[0].id);
    }
  }, [liveProducts, selectedProdId]);

  const handleCreatePool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      navigate('/auth?next=%2Fgroup');
      return;
    }
    const prod = liveProducts.find((p) => p.id === selectedProdId);
    if (!prod || !prod.variants[0]) {
      setCreateErr('Select an eligible Buy Together product first.');
      return;
    }
    setCreateErr(null);
    try {
      const res = await createPool.mutateAsync({
        productId: prod.id,
        variantId: prod.variants[0].id,
        billingMode,
        selectionMode,
        deliveryMode,
        deliveryAddress,
      });
      setShowCreate(false);
      navigate(`/group/${res.pool_code}`);
    } catch (err) {
      setCreateErr(err instanceof Error ? err.message : 'Unable to create pool.');
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pool) return;
    if (!user) {
      navigate(`/auth?next=${encodeURIComponent(`/group/${pool.pool_code}`)}`);
      return;
    }
    setJoinNotice(null);
    try {
      const res = await joinPool.mutateAsync({
        poolCode: pool.pool_code,
        variantId: selectedVariantId || pool.product.variants[0]?.id,
        slotCount,
        deliveryAddress,
      });
      setJoinNotice({
        type: 'ok',
        text:
          res.status === 'completed'
            ? `You claimed ${res.slots_claimed} slot(s) and completed the pool!`
            : `You claimed ${res.slots_claimed} slot(s) (${res.filled_slots}/${res.target_slots} filled).`,
      });
    } catch (err) {
      setJoinNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to join pool.',
      });
    }
  };

  // DETAIL VIEW: /group/:poolCode
  if (poolCode) {
    if (loadingPool) {
      return (
        <div className="mx-auto max-w-4xl px-4 py-14">
          <StateBlock mode="loading" title="Loading live pool status" />
        </div>
      );
    }

    if (poolError || !pool) {
      return (
        <div className="mx-auto max-w-2xl px-4 py-14">
          <StateBlock
            mode="error"
            title="Buy Together pool not found"
            description={`No active pool matched code "${poolCode}". Check the invite link or browse open pools below.`}
            action={
              <Link to="/group">
                <Button size="sm">View Open Pools</Button>
              </Link>
            }
          />
        </div>
      );
    }

    const shareUrl = `https://besidemall.com/group/${pool.pool_code}`;
    const pct = Math.min(100, Math.round((pool.filled_slots / Math.max(1, pool.target_slots)) * 100));
    const coverImg =
      (Array.isArray(pool.product.image_urls) && pool.product.image_urls[0]) ||
      '/images/products/garri-beans.jpg';

    return (
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <div className="mb-4 flex items-center justify-between">
          <Link to="/group" className="text-xs font-semibold text-brand hover:underline">
            &larr; All Open Pools
          </Link>
          <span className="font-mono-tabular rounded-full border border-line bg-surface px-3 py-1 text-xs font-semibold text-ink">
            {pool.pool_code}
          </span>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-6 shadow-card sm:p-8">
          <div className="grid gap-6 md:grid-cols-12">
            <div className="md:col-span-5">
              <img
                src={coverImg}
                alt={pool.product.title}
                className="aspect-[4/3] w-full rounded-xl border border-line object-cover"
              />
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(shareUrl).catch(() => {});
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1800);
                  }}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-bg px-3 text-xs font-semibold text-ink hover:bg-surface-soft"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy Link'}
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(
                    `Join my BesideMall Buy Together pool for ${pool.product.title} at ${formatNairaFromKobo(
                      pool.unit_price_snapshot_kobo
                    )}/slot (${pool.slots_remaining} slot(s) left): ${shareUrl}`
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald px-3 text-xs font-semibold text-white hover:opacity-90"
                >
                  <Share2 className="h-3.5 w-3.5" /> WhatsApp
                </a>
                <button
                  type="button"
                  onClick={() => setShowQr((v) => !v)}
                  aria-label="Toggle pool QR code"
                  className="inline-flex h-10 items-center justify-center rounded-lg border border-line-strong bg-bg px-3 text-xs font-semibold text-ink hover:bg-surface-soft"
                >
                  <QrCode className="h-4 w-4" />
                </button>
              </div>
              {showQr && (
                <div className="mt-4 flex justify-center rounded-xl border border-line bg-bg p-4">
                  <StoreQrCode url={shareUrl} storeName={pool.product.title} size={140} />
                </div>
              )}
            </div>

            <div className="md:col-span-7">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase ${
                    pool.status === 'completed'
                      ? 'bg-emerald-soft text-emerald'
                      : pool.status === 'open'
                        ? 'bg-tint text-accent'
                        : 'bg-surface-soft text-ink-muted'
                  }`}
                >
                  {pool.status}
                </span>
                <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
                  <Clock className="h-3.5 w-3.5" />
                  Ends {new Date(pool.expires_at).toLocaleString()}
                </span>
              </div>

              <h1 className="mt-2 text-2xl font-bold text-ink">{pool.product.title}</h1>
              <p className="mt-1 text-sm text-ink-muted">
                Supplied by <strong className="text-ink">{pool.product.vendor_name}</strong>
              </p>

              <div className="mt-4 flex items-baseline gap-3">
                <span className="font-mono-tabular text-2xl font-bold text-brand">
                  {formatNairaFromKobo(pool.unit_price_snapshot_kobo)}
                </span>
                <span className="text-xs text-ink-muted">per slot</span>
                {pool.product.solo_price_kobo > pool.unit_price_snapshot_kobo && (
                  <span className="font-mono-tabular text-xs text-ink-muted line-through">
                    {formatNairaFromKobo(pool.product.solo_price_kobo)}
                  </span>
                )}
              </div>

              {/* Live Slot Fill Bar + Member Avatars */}
              <div className="mt-5 rounded-xl border border-line bg-bg p-4">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="text-ink">
                    {pool.filled_slots} of {pool.target_slots} slots claimed
                  </span>
                  <span className="text-brand">{pool.slots_remaining} remaining</span>
                </div>
                <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-surface-subtle">
                  <div
                    style={{ width: `${pct}%` }}
                    className="h-full rounded-full bg-brand transition-all duration-500"
                  />
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {pool.members.map((m, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink"
                    >
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand text-[10px] font-bold text-brand-ink">
                        {m.initials}
                      </span>
                      <span>
                        {m.is_me ? 'You' : m.is_creator ? 'Host' : `Member ${i + 1}`} (
                        {m.slot_count} {m.slot_count === 1 ? 'slot' : 'slots'})
                      </span>
                    </span>
                  ))}
                </div>
              </div>

              {/* Join Form (if open and not already joined) */}
              {pool.status === 'open' && !pool.my_membership && pool.slots_remaining > 0 && (
                <form onSubmit={handleJoin} className="mt-5 space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="pool-slots" className="block text-xs font-semibold text-ink">
                        How many slots?
                      </label>
                      <select
                        id="pool-slots"
                        value={slotCount}
                        onChange={(e) => setSlotCount(Number(e.target.value))}
                        className="mt-1 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3 text-sm text-ink"
                      >
                        {Array.from({ length: pool.slots_remaining }, (_, i) => i + 1).map((n) => (
                          <option key={n} value={n}>
                            {n} {n === 1 ? 'slot' : 'slots'} (
                            {formatNairaFromKobo(n * pool.unit_price_snapshot_kobo)})
                          </option>
                        ))}
                      </select>
                    </div>

                    {pool.selection_mode === 'member_choice' && pool.product.variants.length > 1 && (
                      <div>
                        <label htmlFor="pool-var" className="block text-xs font-semibold text-ink">
                          Pack Option
                        </label>
                        <select
                          id="pool-var"
                          value={selectedVariantId}
                          onChange={(e) => setSelectedVariantId(e.target.value)}
                          className="mt-1 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3 text-sm text-ink"
                        >
                          {pool.product.variants.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  <div>
                    <label htmlFor="pool-addr" className="block text-xs font-semibold text-ink">
                      Your Delivery Address
                    </label>
                    <input
                      id="pool-addr"
                      type="text"
                      required
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder="Street address, city, state"
                      className="mt-1 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3.5 text-sm text-ink"
                    />
                  </div>

                  <Button type="submit" size="lg" className="w-full" loading={joinPool.isPending}>
                    Claim {slotCount} {slotCount === 1 ? 'Slot' : 'Slots'} Now
                  </Button>
                  <p className="text-xs text-ink-muted">
                    Your slot is recorded on BesideMall immediately. If the pool does not fill
                    before expiry, choose below whether to refund to store credit or top up to a
                    solo order.
                  </p>
                </form>
              )}

              {/* Member Expiry Preference Selector (Guide 2.2) */}
              {pool.my_membership && (
                <div className="mt-5 rounded-xl border border-brand/25 bg-emerald-soft/40 p-4">
                  <p className="text-xs font-bold text-ink">
                    You&apos;re in this pool ({pool.my_membership.slot_count} slot
                    {pool.my_membership.slot_count === 1 ? '' : 's'})
                  </p>
                  <p className="mt-1 text-xs text-ink-muted">
                    If this pool expires before filling, what should BesideMall do with your slot?
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {[
                      { id: 'wallet_credit', label: 'Refund to Store Credit' },
                      { id: 'topup_solo', label: 'Top up to Solo Order' },
                      { id: 'admin_fulfilled', label: 'Let Admin Match Pool' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          void setExpiryPref.mutateAsync({
                            poolId: pool.id,
                            poolCode: pool.pool_code,
                            choice: opt.id as 'wallet_credit' | 'topup_solo' | 'admin_fulfilled',
                          })
                        }
                        className={`h-9 rounded-lg border px-3 text-xs font-semibold transition ${
                          pool.my_membership?.expiry_choice === opt.id
                            ? 'border-brand bg-brand text-brand-ink'
                            : 'border-line-strong bg-surface text-ink hover:bg-surface-soft'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {joinNotice && (
                <p
                  className={`mt-4 rounded-lg px-3.5 py-2.5 text-xs font-medium ${
                    joinNotice.type === 'ok'
                      ? 'bg-emerald-soft text-emerald'
                      : 'border border-danger/30 bg-danger/10 text-danger'
                  }`}
                >
                  {joinNotice.text}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // DIRECTORY VIEW: /group
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">
            Buy Together Pools
          </p>
          <h1 className="mt-1 text-2xl font-bold text-ink sm:text-3xl">
            Split bulk foodstuff sacks &amp; unlock market-day prices
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-ink-muted">
            Join an open live pool below or start your own in 30 seconds and invite neighbours on
            WhatsApp.
          </p>
        </div>

        <Button onClick={() => setShowCreate((v) => !v)}>
          <Plus className="h-4 w-4" />
          <span>{showCreate ? 'Close Pool Builder' : 'Start a Buy Together Pool'}</span>
        </Button>
      </div>

      {/* Private Buying Rooms Banner */}
      <div className="mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-brand/25 bg-brand/5 p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand text-brand-ink">
            <MessageCircle className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-ink">
                Want a private Buying Group with live chat &amp; custom rules?
              </h2>
              <span className="rounded-full bg-brand/10 px-2 py-0.5 text-[10px] font-bold uppercase text-brand">
                New
              </span>
            </div>
            <p className="mt-0.5 text-xs text-ink-muted">
              Create an invite-code room, chat live, let everyone pick any foodstuff (or tie the
              group to your chosen products &amp; equal quantities), and dispatch to one hub or each
              member’s own doorstep.
            </p>
          </div>
        </div>
        <Link to="/rooms" className="shrink-0">
          <Button variant="primary" size="sm">
            Open Buying Rooms
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </Link>
      </div>

      {/* Simple 3-Preset Pool Creator (Guide 4.3) */}
      {showCreate && (
        <form
          onSubmit={handleCreatePool}
          className="mt-6 space-y-5 rounded-2xl border border-line bg-surface p-6 shadow-card"
        >
          <h2 className="text-base font-bold text-ink">1. Choose how your pool works</h2>
          <div className="grid gap-3 md:grid-cols-3">
            {(Object.keys(PRESET_CONFIG) as PoolPreset[]).map((key) => {
              const cfg = PRESET_CONFIG[key];
              const active = preset === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPreset(key)}
                  className={`rounded-xl border p-4 text-left transition ${
                    active
                      ? 'border-brand bg-emerald-soft/60'
                      : 'border-line bg-bg hover:border-line-strong'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold text-ink">
                    {key === 'gift_chip_in' ? (
                      <Gift className="h-4 w-4 text-accent" />
                    ) : (
                      <Users className="h-4 w-4 text-brand" />
                    )}
                    <span>{cfg.title}</span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-ink-muted">{cfg.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="create-pool-search" className="block text-xs font-semibold text-ink">
                  2. Search &amp; Select Eligible Foodstuff Pack
                </label>
                <Link to="/catalog?mode=group" className="text-[11px] font-semibold text-brand hover:underline">
                  Browse full aisle
                </Link>
              </div>
              <div className="relative mt-1.5">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                <input
                  id="create-pool-search"
                  type="text"
                  value={poolProductSearch}
                  onChange={(e) => setPoolProductSearch(e.target.value)}
                  placeholder="Search rice, palm oil, garri, honey beans, vendor..."
                  className="h-10 w-full rounded-lg border border-line-strong bg-surface-soft pl-9 pr-3 text-sm text-ink focus:border-brand focus:bg-surface focus:outline-none"
                />
              </div>
              <div className="mt-2 max-h-48 overflow-y-auto rounded-xl border border-line bg-surface-soft/50 p-1.5 space-y-1">
                {liveProducts.length === 0 ? (
                  <p className="px-3 py-4 text-center text-xs text-ink-muted">
                    {poolProductSearch.trim()
                      ? `No group-buy products matched "${poolProductSearch.trim()}".`
                      : 'No live group-buy products published yet.'}
                  </p>
                ) : (
                  liveProducts.map((p) => {
                    const isSelected = p.id === selectedProdId;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedProdId(p.id)}
                        className={`flex w-full items-center gap-2.5 rounded-lg border p-2 text-left transition ${
                          isSelected
                            ? 'border-brand bg-emerald-soft/70 ring-1 ring-brand'
                            : 'border-transparent bg-surface hover:border-line-strong'
                        }`}
                      >
                        <img
                          src={p.imageUrl}
                          alt={p.title}
                          className="h-10 w-10 shrink-0 rounded-md border border-line object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-bold text-ink">{p.title}</div>
                          <div className="truncate text-[11px] text-ink-muted">
                            {p.vendor.businessName} · {p.groupTargetSlots} slots
                          </div>
                        </div>
                        <div className="shrink-0 text-right font-mono-tabular text-xs font-bold text-brand">
                          {formatNairaFromKobo(p.groupPriceKobo ?? p.soloPriceKobo)}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div>
              <label htmlFor="create-pool-addr" className="block text-xs font-semibold text-ink">
                3. Primary Drop Address / Hub
              </label>
              <input
                id="create-pool-addr"
                type="text"
                required
                value={deliveryAddress}
                onChange={(e) => setDeliveryAddress(e.target.value)}
                placeholder="Estate gate, office, or street address"
                className="mt-1.5 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3.5 text-sm text-ink"
              />
            </div>
          </div>

          <div>
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted hover:text-ink"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              {showAdvanced ? 'Hide advanced pool rules' : 'Advanced pool rules'}
            </button>

            {showAdvanced && (
              <div className="mt-3 grid gap-3 rounded-xl border border-line bg-bg p-4 sm:grid-cols-3">
                <label className="text-xs">
                  <span className="font-semibold text-ink">Billing</span>
                  <select
                    value={billingMode}
                    onChange={(e) =>
                      setBillingMode(e.target.value as 'split_pay' | 'creator_pays_all')
                    }
                    className="mt-1 h-10 w-full rounded-lg border border-line bg-surface px-2.5 text-xs"
                  >
                    <option value="split_pay">Each member pays their share</option>
                    <option value="creator_pays_all">Host pays for everyone</option>
                  </select>
                </label>
                <label className="text-xs">
                  <span className="font-semibold text-ink">Pack Selection</span>
                  <select
                    value={selectionMode}
                    onChange={(e) =>
                      setSelectionMode(e.target.value as 'creator_locked' | 'member_choice')
                    }
                    className="mt-1 h-10 w-full rounded-lg border border-line bg-surface px-2.5 text-xs"
                  >
                    <option value="member_choice">Members pick pack size</option>
                    <option value="creator_locked">Locked to host pack</option>
                  </select>
                </label>
                <label className="text-xs">
                  <span className="font-semibold text-ink">Delivery</span>
                  <select
                    value={deliveryMode}
                    onChange={(e) =>
                      setDeliveryMode(e.target.value as 'single_drop' | 'individual_addresses')
                    }
                    className="mt-1 h-10 w-full rounded-lg border border-line bg-surface px-2.5 text-xs"
                  >
                    <option value="individual_addresses">Deliver to each member</option>
                    <option value="single_drop">Single shared drop point</option>
                  </select>
                </label>
              </div>
            )}
          </div>

          {createErr && <p className="text-xs font-medium text-danger">{createErr}</p>}

          <div className="flex justify-end">
            <Button
              type="submit"
              loading={createPool.isPending}
              disabled={liveProducts.length === 0}
            >
              Launch Live Pool &amp; Get Invite Link
            </Button>
          </div>
        </form>
      )}

      {/* Open Live Pools Grid */}
      <div className="mt-8">
        {loadingOpen ? (
          <StateBlock mode="loading" title="Loading open Buy Together pools" />
        ) : openPools.length === 0 ? (
          <StateBlock
            mode="empty"
            title="No open public pools right now"
            description="Start the first Buy Together pool on any eligible bulk staple and share your invite link on WhatsApp."
            action={
              <Button size="sm" onClick={() => setShowCreate(true)}>
                Start a Pool
              </Button>
            }
          />
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {openPools.map((p) => {
              const img =
                (Array.isArray(p.image_urls) && p.image_urls[0]) ||
                '/images/products/garri-beans.jpg';
              const pct = Math.min(100, Math.round((p.filled_slots / Math.max(1, p.target_slots)) * 100));
              return (
                <Link
                  key={p.id}
                  to={`/group/${p.pool_code}`}
                  className="group overflow-hidden rounded-xl border border-line bg-surface shadow-card transition hover:border-brand"
                >
                  <div className="aspect-[16/10] overflow-hidden bg-surface-soft">
                    <img
                      src={img}
                      alt={p.product_title}
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                    />
                  </div>
                  <div className="p-4">
                    <div className="flex items-center justify-between text-xs text-ink-muted">
                      <span className="font-mono-tabular font-semibold text-brand">
                        {p.pool_code}
                      </span>
                      <span>{p.slots_remaining} left</span>
                    </div>
                    <h3 className="mt-1 line-clamp-1 text-base font-bold text-ink">
                      {p.product_title}
                    </h3>
                    <p className="text-xs text-ink-muted">{p.vendor_name}</p>
                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-subtle">
                      <div style={{ width: `${pct}%` }} className="h-full rounded-full bg-brand" />
                    </div>
                    <div className="mt-3 flex items-center justify-between">
                      <span className="font-mono-tabular text-base font-bold text-ink">
                        {formatNairaFromKobo(p.unit_price_snapshot_kobo)}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand">
                        Join <ArrowRight className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
