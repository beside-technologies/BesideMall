import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  Copy,
  Crown,
  KeyRound,
  Lock,
  MapPin,
  MessageCircle,
  Minus,
  Package,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Send,
  Settings2,
  Share2,
  ShieldCheck,
  ShoppingBasket,
  Sparkles,
  Store,
  Trash2,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useCart } from '../../context/CartContext.tsx';
import { useActiveBuyingRoom } from '../../context/ActiveBuyingRoomContext.tsx';
import { useSettings } from '../../context/SettingsContext.tsx';
import { useCatalogProducts, useTopVendors } from '../../hooks/useCatalog.ts';
import {
  useAddBuyingGroupItem,
  useBuyingGroupDetail,
  useCreateBuyingGroup,
  useJoinBuyingGroup,
  useMyBuyingGroups,
  useRemoveBuyingGroupItem,
  useSendBuyingGroupMessage,
  useStartNewGroupRound,
  useUpdateBuyingGroupRules,
  useUpdateMyGroupDelivery,
  type BuyingGroupBillingMode,
  type BuyingGroupDeliveryMode,
  type BuyingGroupFullDetail,
  type BuyingGroupItem,
  type BuyingGroupMember,
  type BuyingGroupProductScope,
  type BuyingGroupQuantityRule,
} from '../../hooks/useBuyingGroups.ts';
import { ALL_NIGERIA_STATES } from '../../lib/catalogData.ts';
import { formatNairaFromKobo as formatNaira, formatWeightFromGrams as formatWeightKg } from '../../lib/money.ts';
import { supabase } from '../../lib/supabase.ts';
import { GroupProductPickerModal } from '../../components/store/GroupProductPickerModal.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { StoreQrCode } from '../../components/ui/StoreQrCode.tsx';

const ACCENT_SWATCHES = [
  { hex: '#0F3D3E', label: 'Deep Pine' },
  { hex: '#EA580C', label: 'Terracotta' },
  { hex: '#1D4ED8', label: 'Royal Blue' },
  { hex: '#7C3AED', label: 'Plum' },
  { hex: '#047857', label: 'Emerald' },
  { hex: '#B45309', label: 'Amber' },
];

type RoomTab = 'basket' | 'chat' | 'delivery';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'BM';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function formatShortTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export const BuyingGroupsPage: React.FC = () => {
  const { inviteCode: routeCode } = useParams<{ inviteCode?: string }>();
  const navigate = useNavigate();
  const { user, profile, refreshAccountData } = useAuth();
  const { addItem, clearCart, setDrawerOpen } = useCart();
  const { enterGroupShoppingMode } = useActiveBuyingRoom();
  const { selectedState, setSelectedState, setPreferHubPickup } = useSettings();

  const [groupSearch, setGroupSearch] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joinFeedback, setJoinFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [activeTab, setActiveTab] = useState<RoomTab>('basket');

  // Modals / Popovers
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showProductPicker, setShowProductPicker] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Create group form state
  const [createName, setCreateName] = useState('');
  const [createDesc, setCreateDesc] = useState('');
  const [createAccent, setCreateAccent] = useState('#0F3D3E');
  const [createBillingMode, setCreateBillingMode] = useState<BuyingGroupBillingMode>('split_pay');
  const [createProductScope, setCreateProductScope] = useState<BuyingGroupProductScope>('any_catalog');
  const [createVendorId, setCreateVendorId] = useState<string>('');
  const [createSelectedProductIds, setCreateSelectedProductIds] = useState<string[]>([]);
  const [hostProductSearch, setHostProductSearch] = useState('');
  const [createQuantityRule, setCreateQuantityRule] = useState<BuyingGroupQuantityRule>('member_choice');
  const [createFixedQty, setCreateFixedQty] = useState<number>(1);
  const [createFeaturedId, setCreateFeaturedId] = useState('');
  const [createDropState, setCreateDropState] = useState(
    profile?.default_state || selectedState || 'Lagos'
  );
  const [createDropCity, setCreateDropCity] = useState(profile?.default_city || '');
  const [createDropAddress, setCreateDropAddress] = useState(profile?.default_address || '');
  const [createError, setCreateError] = useState<string | null>(null);

  // Host rules modal state
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [editScope, setEditScope] = useState<BuyingGroupProductScope>('any_catalog');
  const [editVendorId, setEditVendorId] = useState<string>('');
  const [editProductIds, setEditProductIds] = useState<string[]>([]);
  const [editQtyRule, setEditQtyRule] = useState<BuyingGroupQuantityRule>('member_choice');
  const [editFixedQty, setEditFixedQty] = useState<number>(1);
  const [rulesError, setRulesError] = useState<string | null>(null);

  // Curated product card quick-add state (variant & qty per productId)
  const [curatedVariantByProd, setCuratedVariantByProd] = useState<Record<string, string>>({});
  const [curatedQtyByProd, setCuratedQtyByProd] = useState<Record<string, number>>({});

  // Chat composer
  const [chatText, setChatText] = useState('');
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  // Delivery preference editor
  const [myDeliveryMode, setMyDeliveryMode] = useState<BuyingGroupDeliveryMode>('shared_drop');
  const [myDelState, setMyDelState] = useState(profile?.default_state || selectedState || 'Lagos');
  const [myDelCity, setMyDelCity] = useState(profile?.default_city || '');
  const [myDelAddress, setMyDelAddress] = useState(profile?.default_address || '');
  const [myDelName, setMyDelName] = useState(profile?.full_name || '');
  const [myDelPhone, setMyDelPhone] = useState(profile?.phone || '');
  const [deliverySavedNotice, setDeliverySavedNotice] = useState<string | null>(null);
  const [roomActionNotice, setRoomActionNotice] = useState<string | null>(null);

  const isSignedIn = Boolean(user);

  const { data: myGroups = [], isLoading: loadingGroups } = useMyBuyingGroups(isSignedIn);
  const activeInviteCode = routeCode?.trim().toUpperCase() || myGroups[0]?.invite_code || null;

  const {
    data: detail,
    isLoading: loadingDetail,
    error: detailError,
  } = useBuyingGroupDetail(activeInviteCode, isSignedIn && Boolean(activeInviteCode));

  const { products: liveCatalog = [] } = useCatalogProducts({
    query: hostProductSearch,
    limit: 40,
    allowDemoFill: false,
  });
  const { data: activeVendors = [] } = useTopVendors(50);

  const createGroup = useCreateBuyingGroup();
  const joinGroup = useJoinBuyingGroup();
  const addGroupItem = useAddBuyingGroupItem();
  const removeGroupItem = useRemoveBuyingGroupItem();
  const updateMyDelivery = useUpdateMyGroupDelivery();
  const sendMessage = useSendBuyingGroupMessage();
  const startNewRound = useStartNewGroupRound();
  const updateGroupRules = useUpdateBuyingGroupRules();

  const fullDetail: BuyingGroupFullDetail | null =
    detail && !detail.requires_join ? detail : null;

  // Sync member's saved delivery preference into local editor when room changes
  const myMemberRecord: BuyingGroupMember | undefined = useMemo(
    () => fullDetail?.members.find((m) => m.is_me),
    [fullDetail]
  );

  useEffect(() => {
    if (!myMemberRecord) return;
    setMyDeliveryMode(myMemberRecord.delivery_mode);
    setMyDelState(myMemberRecord.delivery_state || profile?.default_state || selectedState || 'Lagos');
    setMyDelCity(myMemberRecord.delivery_city || profile?.default_city || '');
    setMyDelAddress(myMemberRecord.delivery_address || profile?.default_address || '');
    setMyDelName(myMemberRecord.recipient_name || profile?.full_name || '');
    setMyDelPhone(myMemberRecord.recipient_phone || profile?.phone || '');
  }, [
    myMemberRecord?.user_id,
    myMemberRecord?.delivery_mode,
    myMemberRecord?.delivery_state,
    myMemberRecord?.delivery_city,
    myMemberRecord?.delivery_address,
    myMemberRecord?.recipient_name,
    myMemberRecord?.recipient_phone,
    profile?.default_address,
    profile?.default_city,
    profile?.default_state,
    profile?.full_name,
    profile?.phone,
    selectedState,
  ]);

  // Auto-scroll chat to bottom when switching to chat or receiving new messages
  useEffect(() => {
    if (activeTab === 'chat' && chatBottomRef.current) {
      chatBottomRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activeTab, fullDetail?.messages.length]);

  const filteredGroups = useMemo(() => {
    const q = groupSearch.trim().toLowerCase();
    if (!q) return myGroups;
    return myGroups.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.invite_code.toLowerCase().includes(q) ||
        (g.description || '').toLowerCase().includes(q)
    );
  }, [myGroups, groupSearch]);

  // Group items by member for crystal-clear visibility of "what everyone bought"
  const basketByMember = useMemo(() => {
    if (!fullDetail) return [];
    const memberMap = new Map<string, BuyingGroupMember>();
    fullDetail.members.forEach((m) => memberMap.set(m.user_id, m));

    const grouped = new Map<
      string,
      {
        member: BuyingGroupMember;
        items: BuyingGroupItem[];
        subtotalKobo: number;
      }
    >();

    for (const item of fullDetail.items) {
      const member = memberMap.get(item.member_user_id) ?? {
        user_id: item.member_user_id,
        display_name: item.member_name,
        initials: getInitials(item.member_name),
        role: 'member' as const,
        delivery_mode: 'shared_drop' as const,
        delivery_state: fullDetail.shared_drop_state,
        delivery_city: fullDetail.shared_drop_city,
        delivery_address: null,
        recipient_name: null,
        recipient_phone: null,
        is_me: item.is_mine,
        joined_at: item.created_at,
      };
      const entry = grouped.get(item.member_user_id) ?? {
        member,
        items: [],
        subtotalKobo: 0,
      };
      entry.items.push(item);
      entry.subtotalKobo += item.line_total_kobo;
      grouped.set(item.member_user_id, entry);
    }

    return Array.from(grouped.values()).sort((a, b) => {
      if (a.member.is_me && !b.member.is_me) return -1;
      if (!a.member.is_me && b.member.is_me) return 1;
      return b.subtotalKobo - a.subtotalKobo;
    });
  }, [fullDetail]);

  const kpis = useMemo(() => {
    if (!fullDetail) {
      return { totalKobo: 0, totalWeightGrams: 0, distinctDrops: 0, myUnpaidItems: [] as BuyingGroupItem[], myUnpaidKobo: 0 };
    }
    const totalKobo = fullDetail.items.reduce((sum, i) => sum + i.line_total_kobo, 0);
    const totalWeightGrams = fullDetail.items.reduce((sum, i) => sum + i.weight_grams, 0);
    const ownDrops = fullDetail.members.filter((m) => m.delivery_mode === 'own_address').length;
    const hasShared = fullDetail.members.some((m) => m.delivery_mode === 'shared_drop');
    const distinctDrops = ownDrops + (hasShared ? 1 : 0);
    const myUnpaidItems = fullDetail.items.filter(
      (i) => i.is_mine && i.payment_status === 'unpaid'
    );
    const myUnpaidKobo = myUnpaidItems.reduce((sum, i) => sum + i.line_total_kobo, 0);
    return { totalKobo, totalWeightGrams, distinctDrops, myUnpaidItems, myUnpaidKobo };
  }, [fullDetail]);

  const inviteUrl = fullDetail
    ? `${window.location.origin}/rooms/${fullDetail.invite_code}`
    : '';

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCodeInput.trim().toUpperCase();
    if (!cleaned) return;
    setJoinFeedback(null);
    try {
      const res = await joinGroup.mutateAsync(cleaned);
      setJoinCodeInput('');
      setJoinFeedback({
        type: 'ok',
        text: res.already_member
          ? `Opened "${res.name}"`
          : `Joined "${res.name}"! Add any foodstuff you need.`,
      });
      navigate(`/rooms/${res.invite_code}`);
    } catch (err) {
      setJoinFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Invalid invite code.',
      });
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    if (createName.trim().length < 2) {
      setCreateError('Give your Buying Group a clear name (e.g. "Lekki Estate Food Club").');
      return;
    }
    if (createProductScope === 'single_vendor' && !createVendorId) {
      setCreateError('Select an active vendor store for a Single-Store Buying Group.');
      return;
    }
    if (createProductScope === 'curated_list' && createSelectedProductIds.length === 0) {
      setCreateError('Select at least 1 product for a curated group, or switch to Open Marketplace.');
      return;
    }
    try {
      const res = await createGroup.mutateAsync({
        name: createName.trim(),
        description: createDesc.trim() || undefined,
        featuredProductId:
          createProductScope === 'curated_list'
            ? createSelectedProductIds[0]
            : createProductScope === 'any_catalog'
              ? createFeaturedId || null
              : null,
        billingMode: createBillingMode,
        sharedDropState: createDropState,
        sharedDropCity: createDropCity.trim() || undefined,
        sharedDropAddress: createDropAddress.trim() || undefined,
        accentHex: createAccent,
        productScope: createProductScope,
        vendorId: createProductScope === 'single_vendor' ? createVendorId : null,
        allowedProductIds: createProductScope === 'curated_list' ? createSelectedProductIds : [],
        quantityRule: createQuantityRule,
        fixedQtyPerMember: createQuantityRule === 'equal_fixed' ? createFixedQty : 1,
      });
      setShowCreateModal(false);
      setCreateName('');
      setCreateDesc('');
      setCreateFeaturedId('');
      setCreateProductScope('any_catalog');
      setCreateVendorId('');
      setCreateSelectedProductIds([]);
      setHostProductSearch('');
      setCreateQuantityRule('member_choice');
      setCreateFixedQty(1);
      navigate(`/rooms/${res.invite_code}`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Could not create buying group.');
    }
  };

  const openRulesEditor = () => {
    if (!fullDetail) return;
    setEditScope(fullDetail.product_scope || 'any_catalog');
    setEditVendorId(fullDetail.vendor_id || '');
    setEditProductIds(fullDetail.allowed_product_ids || []);
    setHostProductSearch('');
    setEditQtyRule(fullDetail.quantity_rule || 'member_choice');
    setEditFixedQty(fullDetail.fixed_qty_per_member || 1);
    setRulesError(null);
    setShowRulesModal(true);
  };

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullDetail) return;
    setRulesError(null);
    if (editScope === 'single_vendor' && !editVendorId) {
      setRulesError('Select an active vendor store for Single-Store mode.');
      return;
    }
    if (editScope === 'curated_list' && editProductIds.length === 0) {
      setRulesError('Select at least 1 product for a curated group.');
      return;
    }
    try {
      await updateGroupRules.mutateAsync({
        groupId: fullDetail.id,
        productScope: editScope,
        vendorId: editScope === 'single_vendor' ? editVendorId : null,
        allowedProductIds: editScope === 'curated_list' ? editProductIds : [],
        quantityRule: editQtyRule,
        fixedQtyPerMember: editQtyRule === 'equal_fixed' ? editFixedQty : 1,
      });
      setShowRulesModal(false);
      setRoomActionNotice('Group product & quantity rules updated.');
      setTimeout(() => setRoomActionNotice(null), 3000);
    } catch (err) {
      setRulesError(err instanceof Error ? err.message : 'Could not update group rules.');
    }
  };

  const handleBrowseFullCatalogForRoom = () => {
    if (!fullDetail) return;
    enterGroupShoppingMode({
      id: fullDetail.id,
      inviteCode: fullDetail.invite_code,
      name: fullDetail.name,
      accentHex: fullDetail.accent_hex || '#0F3D3E',
      roundNumber: fullDetail.round_number,
      productScope: fullDetail.product_scope || 'any_catalog',
      vendorId: fullDetail.vendor_id || null,
      vendorSlug: fullDetail.vendor_slug || null,
      vendorName: fullDetail.vendor_name || null,
      quantityRule: fullDetail.quantity_rule || 'member_choice',
      fixedQtyPerMember: fullDetail.fixed_qty_per_member || 1,
    });
    if (fullDetail.product_scope === 'single_vendor' && fullDetail.vendor_slug) {
      navigate(`/store/${fullDetail.vendor_slug}`);
    } else {
      navigate('/catalog');
    }
  };

  const toggleProductSelection = (id: string, list: string[], setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const handleAddFeaturedItem = async () => {
    if (!fullDetail?.featured_product?.default_variant_id) return;
    setRoomActionNotice(null);
    try {
      await addGroupItem.mutateAsync({
        groupId: fullDetail.id,
        productId: fullDetail.featured_product.id,
        variantId: fullDetail.featured_product.default_variant_id,
        qty: 1,
      });
      setRoomActionNotice(`Added 1× ${fullDetail.featured_product.title} to your share.`);
      setTimeout(() => setRoomActionNotice(null), 3000);
    } catch (err) {
      setRoomActionNotice(err instanceof Error ? err.message : 'Could not add featured item.');
    }
  };

  const handleSaveMyDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullDetail) return;
    setDeliverySavedNotice(null);
    if (myDeliveryMode === 'own_address' && (!myDelCity.trim() || !myDelAddress.trim())) {
      setDeliverySavedNotice('Enter your city/LGA and street address for independent doorstep delivery.');
      return;
    }
    try {
      await updateMyDelivery.mutateAsync({
        groupId: fullDetail.id,
        deliveryMode: myDeliveryMode,
        deliveryState: myDeliveryMode === 'own_address' ? myDelState : fullDetail.shared_drop_state || myDelState,
        deliveryCity: myDeliveryMode === 'own_address' ? myDelCity : fullDetail.shared_drop_city || '',
        deliveryAddress: myDeliveryMode === 'own_address' ? myDelAddress : fullDetail.shared_drop_address || '',
        recipientName: myDelName,
        recipientPhone: myDelPhone,
      });
      setDeliverySavedNotice(
        myDeliveryMode === 'own_address'
          ? 'Saved! Your items will be dispatched to your own address by an independent rider.'
          : 'Saved! Your items will route to the group’s Shared Drop Hub.'
      );
      setTimeout(() => setDeliverySavedNotice(null), 4000);
    } catch (err) {
      setDeliverySavedNotice(err instanceof Error ? err.message : 'Could not update delivery.');
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullDetail || !chatText.trim()) return;
    const body = chatText.trim();
    setChatText('');
    try {
      await sendMessage.mutateAsync({ groupId: fullDetail.id, body });
    } catch {
      setChatText(body);
    }
  };

  const handlePayMyShare = async () => {
    if (!fullDetail || kpis.myUnpaidItems.length === 0) return;

    // Sync member's chosen delivery destination (own address vs shared hub) straight into checkout
    const targetState =
      myMemberRecord?.delivery_mode === 'own_address'
        ? myMemberRecord.delivery_state || selectedState
        : fullDetail.shared_drop_state || selectedState;
    const targetCity =
      myMemberRecord?.delivery_mode === 'own_address'
        ? myMemberRecord.delivery_city || profile?.default_city || ''
        : fullDetail.shared_drop_city || '';
    const targetAddress =
      myMemberRecord?.delivery_mode === 'own_address'
        ? myMemberRecord.delivery_address || profile?.default_address || ''
        : fullDetail.shared_drop_address || '';

    setSelectedState(targetState);
    setPreferHubPickup(false);

    if (targetAddress && user && supabase) {
      await supabase
        .from('profiles')
        .update({
          default_state: targetState,
          default_city: targetCity,
          default_address: targetAddress,
          phone: myMemberRecord?.recipient_phone || profile?.phone || null,
        })
        .eq('id', user.id);
      await refreshAccountData().catch(() => {});
    }

    clearCart();
    for (const item of kpis.myUnpaidItems) {
      addItem({
        key: `room-${item.id}`,
        productId: item.product_id,
        variantId: item.variant_id,
        title: item.product_title,
        variantLabel: item.variant_label,
        mode: 'solo',
        qty: item.qty,
        unitPriceKobo: item.unit_price_kobo,
        weightGrams: Math.max(100, Math.round(item.weight_grams / Math.max(1, item.qty))),
      });
    }
    setDrawerOpen(true);
  };

  const handleCopyCode = () => {
    if (!fullDetail) return;
    navigator.clipboard.writeText(fullDetail.invite_code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleCopyInviteLink = () => {
    if (!inviteUrl) return;
    navigator.clipboard.writeText(inviteUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleWhatsAppShare = () => {
    if (!fullDetail) return;
    const msg = `Join our BesideMall Buying Group "${fullDetail.name}"!\n\nPick any foodstuff you want (rice, palm oil, beans, garri, produce) & choose either our shared drop hub or delivery to your own address.\n\nInvite Code: ${fullDetail.invite_code}\nJoin here: ${inviteUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  // Unauthenticated Welcome & Auth Gate
  if (!isSignedIn) {
    const nextPath = routeCode ? `/rooms/${routeCode}` : '/rooms';
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 sm:py-16">
        <div className="overflow-hidden rounded-3xl border border-line bg-surface shadow-xl">
          <div className="bg-brand px-6 py-10 sm:px-10 text-brand-ink">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold tracking-wide">
              <MessageCircle className="h-3.5 w-3.5" />
              Private Shared Buying Rooms
            </div>
            <h1 className="mt-4 font-display text-2xl sm:text-4xl font-bold tracking-tight">
              Shop Together. Pick What You Want. Deliver Where You Want.
            </h1>
            <p className="mt-3 max-w-2xl text-sm sm:text-base text-white/85 leading-relaxed">
              Create a private foodstuff buying group for your family, office, estate, or church.
              Members join with a private invite code, add <strong>any foodstuff</strong> they want,
              chat live, and choose either a <strong>Shared Drop Hub</strong> or{' '}
              <strong>independent rider delivery to their own doorstep</strong>.
            </p>
          </div>

          <div className="p-6 sm:p-10 space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-2xl border border-line bg-surface-soft p-4">
                <Lock className="h-5 w-5 text-brand mb-2" />
                <h3 className="text-sm font-bold text-ink">Private Invite Code</h3>
                <p className="mt-1 text-xs text-ink-muted">
                  Only people with your <span className="font-mono-tabular font-semibold">BM-GRP</span>{' '}
                  code can join or view the group basket & chat.
                </p>
              </div>
              <div className="rounded-2xl border border-line bg-surface-soft p-4">
                <ShoppingBasket className="h-5 w-5 text-accent mb-2" />
                <h3 className="text-sm font-bold text-ink">Not Locked to 1 Item</h3>
                <p className="mt-1 text-xs text-ink-muted">
                  Pin a general featured deal or let every member pick their own rice, palm oil,
                  beans, or hampers from the live catalog.
                </p>
              </div>
              <div className="rounded-2xl border border-line bg-surface-soft p-4">
                <Truck className="h-5 w-5 text-brand mb-2" />
                <h3 className="text-sm font-bold text-ink">Multi-Address Dispatch</h3>
                <p className="mt-1 text-xs text-ink-muted">
                  Share one drop hub or send each member’s share to their own address via
                  independent delivery riders.
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 rounded-2xl border border-brand/20 bg-brand/5 p-5">
              <div>
                <p className="text-sm font-bold text-ink">
                  {routeCode
                    ? `Sign in to unlock group ${routeCode.toUpperCase()}`
                    : 'Sign in with your email code to create or join a Buying Group'}
                </p>
                <p className="text-xs text-ink-muted mt-0.5">
                  Every member gets individual escrow receipts, Pay-for-Me links, and real-time rider tracking.
                </p>
              </div>
              <Link to={`/auth?next=${encodeURIComponent(nextPath)}`} className="shrink-0">
                <Button variant="primary" size="lg">
                  Sign in to Continue
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const showMobileRoom = Boolean(routeCode);

  return (
    <div className="mx-auto max-w-7xl px-3 sm:px-6 py-4 sm:py-6">
      {/* Top Compact Bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-ink tracking-tight">
              Buying Rooms
            </h1>
            <span className="rounded-full bg-brand/10 px-2.5 py-0.5 text-[11px] font-semibold text-brand">
              Invite-Only Groups
            </span>
          </div>
          <p className="text-xs text-ink-muted">
            Private shared foodstuff rooms with live group chat, custom product &amp; quantity rules, and flexible delivery.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            to="/group"
            className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink-muted hover:text-ink hover:bg-surface-soft transition-colors"
          >
            Public Chip-In Pools
          </Link>
          <Button variant="primary" size="sm" onClick={() => setShowCreateModal(true)}>
            <Plus className="h-4 w-4" />
            New Group
          </Button>
        </div>
      </div>

      {/* Main 2-Pane Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[72vh]">
        {/* LEFT PANE: Group List & Join by Code */}
        <aside
          className={`lg:col-span-4 flex flex-col rounded-2xl border border-line bg-surface overflow-hidden shadow-sm ${
            showMobileRoom ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* Join by Invite Code Box */}
          <form onSubmit={handleJoinSubmit} className="border-b border-line bg-surface-soft/70 p-3.5 space-y-2">
            <label className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              <KeyRound className="h-3.5 w-3.5 text-brand" />
              Join with Private Code
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={joinCodeInput}
                onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                placeholder="BM-GRP-XXXXXX"
                className="flex-1 min-w-0 rounded-xl border border-line bg-surface px-3 py-2 font-mono-tabular text-xs font-semibold uppercase text-ink placeholder:text-ink-subtle focus:border-brand focus:outline-none"
              />
              <Button
                type="submit"
                variant="secondary"
                size="sm"
                loading={joinGroup.isPending}
                disabled={!joinCodeInput.trim()}
              >
                Join
              </Button>
            </div>
            {joinFeedback && (
              <p
                className={`text-xs font-medium ${
                  joinFeedback.type === 'ok' ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                {joinFeedback.text}
              </p>
            )}
          </form>

          {/* Search My Groups */}
          <div className="border-b border-line p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" />
              <input
                type="text"
                value={groupSearch}
                onChange={(e) => setGroupSearch(e.target.value)}
                placeholder="Search your groups..."
                className="w-full rounded-xl border border-line bg-surface-soft/50 py-2 pl-8 pr-3 text-xs text-ink placeholder:text-ink-subtle focus:border-brand focus:bg-surface focus:outline-none"
              />
            </div>
          </div>

          {/* Group List */}
          <div className="flex-1 overflow-y-auto divide-y divide-line">
            {loadingGroups ? (
              <div className="p-6 text-center text-xs text-ink-muted">Loading your groups…</div>
            ) : filteredGroups.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand/10 text-brand">
                  <Users className="h-6 w-6" />
                </div>
                <div>
                  <p className="text-sm font-bold text-ink">No Buying Groups yet</p>
                  <p className="mt-1 text-xs text-ink-muted">
                    Start a room for your family, estate, or office — or paste an invite code above.
                  </p>
                </div>
                <Button variant="primary" size="sm" onClick={() => setShowCreateModal(true)}>
                  <Plus className="h-3.5 w-3.5" />
                  Create First Group
                </Button>
              </div>
            ) : (
              filteredGroups.map((grp) => {
                const isActive = grp.invite_code === activeInviteCode;
                return (
                  <button
                    key={grp.id}
                    type="button"
                    onClick={() => navigate(`/rooms/${grp.invite_code}`)}
                    className={`w-full flex items-center gap-3 px-4 py-3.5 text-left transition-colors ${
                      isActive
                        ? 'bg-brand/8 border-l-[3px] border-l-brand'
                        : 'hover:bg-surface-soft/80 border-l-[3px] border-l-transparent'
                    }`}
                  >
                    <div
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-sm font-bold text-white shadow-sm"
                      style={{ backgroundColor: grp.accent_hex || '#0F3D3E' }}
                    >
                      {getInitials(grp.name)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-bold text-ink">{grp.name}</span>
                        <span className="shrink-0 font-mono-tabular text-xs font-bold text-brand">
                          {formatNaira(grp.round_total_kobo)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                        <span className="truncate">
                          Round {grp.round_number} · {grp.member_count}{' '}
                          {grp.member_count === 1 ? 'member' : 'members'} · {grp.round_item_count}{' '}
                          {grp.round_item_count === 1 ? 'item' : 'items'}
                        </span>
                        {grp.my_role === 'host' && (
                          <span className="shrink-0 inline-flex items-center gap-0.5 rounded bg-amber-100 dark:bg-amber-950/60 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                            Host
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* RIGHT PANE: Active Buying Room */}
        <section
          className={`lg:col-span-8 flex flex-col rounded-2xl border border-line bg-surface overflow-hidden shadow-sm ${
            !showMobileRoom && myGroups.length === 0 ? 'flex' : showMobileRoom ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!activeInviteCode ? (
            <div className="flex flex-1 flex-col items-center justify-center p-10 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-brand/10 text-brand mb-4">
                <MessageCircle className="h-8 w-8" />
              </div>
              <h2 className="font-display text-xl font-bold text-ink">
                Your Private Foodstuff Buying Room
              </h2>
              <p className="mt-2 max-w-md text-sm text-ink-muted">
                Create a group for your household, office, or estate. Share your private invite code
                so members can chat live, add items, and choose either a shared drop hub or delivery
                to their own address.
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <Button variant="primary" size="lg" onClick={() => setShowCreateModal(true)}>
                  <Plus className="h-4 w-4" />
                  Create a Buying Group
                </Button>
              </div>
            </div>
          ) : loadingDetail ? (
            <div className="flex flex-1 items-center justify-center p-10 text-sm text-ink-muted">
              Loading room…
            </div>
          ) : detailError || !detail ? (
            <div className="flex flex-1 flex-col items-center justify-center p-10 text-center space-y-3">
              <Lock className="h-10 w-10 text-ink-subtle" />
              <h2 className="font-display text-lg font-bold text-ink">Room not found</h2>
              <p className="text-xs text-ink-muted max-w-sm">
                We couldn’t find a Buying Group with code{' '}
                <span className="font-mono-tabular font-semibold">{activeInviteCode}</span>.
                Double-check the code or create a new group.
              </p>
              <Button variant="secondary" size="sm" onClick={() => navigate('/rooms')}>
                Back to Buying Rooms
              </Button>
            </div>
          ) : detail.requires_join ? (
            /* Invite-Code Gate Preview for Non-Members */
            <div className="flex flex-1 flex-col items-center justify-center p-8 sm:p-12 text-center">
              <div
                className="flex h-16 w-16 items-center justify-center rounded-3xl text-xl font-bold text-white shadow-lg mb-4"
                style={{ backgroundColor: detail.accent_hex || '#0F3D3E' }}
              >
                {getInitials(detail.name)}
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-subtle px-3 py-1 text-xs font-semibold text-ink-muted">
                <Lock className="h-3.5 w-3.5 text-brand" />
                Private Buying Group · {detail.member_count}{' '}
                {detail.member_count === 1 ? 'member' : 'members'}
              </span>
              <h2 className="mt-3 font-display text-2xl font-bold text-ink">{detail.name}</h2>
              {detail.description && (
                <p className="mt-2 max-w-md text-sm text-ink-muted">{detail.description}</p>
              )}
              <div className="mt-5 rounded-xl border border-line bg-surface-soft px-4 py-2 font-mono-tabular text-xs font-semibold text-ink">
                Invite Code: {detail.invite_code}
              </div>
              <div className="mt-6 flex items-center gap-3">
                <Button
                  variant="primary"
                  size="lg"
                  loading={joinGroup.isPending}
                  onClick={async () => {
                    await joinGroup.mutateAsync(detail.invite_code);
                  }}
                >
                  Join {detail.name}
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
              <p className="mt-3 text-[11px] text-ink-subtle max-w-sm">
                Joining unlocks the live shared basket, group chat, group-buy pricing, and
                per-member delivery address options.
              </p>
            </div>
          ) : fullDetail ? (
            /* ACTIVE MEMBER ROOM */
            <>
              {/* Room Header */}
              <div className="border-b border-line bg-surface px-4 sm:px-6 py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => navigate('/rooms')}
                      className="lg:hidden flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line text-ink-muted hover:text-ink"
                      aria-label="Back to groups"
                    >
                      <ArrowLeft className="h-4 w-4" />
                    </button>
                    <div
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-sm font-bold text-white shadow-sm"
                      style={{ backgroundColor: fullDetail.accent_hex || '#0F3D3E' }}
                    >
                      {getInitials(fullDetail.name)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate font-display text-lg font-bold text-ink">
                          {fullDetail.name}
                        </h2>
                        <span className="rounded-full bg-emerald-100 dark:bg-emerald-950/60 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                          Round {fullDetail.round_number} · Open
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                        <button
                          type="button"
                          onClick={handleCopyCode}
                          className="inline-flex items-center gap-1 rounded-md bg-surface-subtle px-2 py-0.5 font-mono-tabular text-[11px] font-semibold text-ink hover:bg-brand/10 hover:text-brand transition-colors"
                          title="Copy invite code"
                        >
                          {copiedCode ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                          {fullDetail.invite_code}
                        </button>
                        <span>·</span>
                        <span>
                          {fullDetail.billing_mode === 'host_pays_all'
                            ? 'Host Pays All'
                            : 'Split Pay'}
                        </span>
                        <span>·</span>
                        <span className="font-medium text-ink">
                          {fullDetail.product_scope === 'single_vendor'
                            ? `Store: ${fullDetail.vendor_name || '1 Vendor'}`
                            : fullDetail.product_scope === 'curated_list'
                              ? `${fullDetail.allowed_products?.length ?? fullDetail.allowed_product_ids?.length ?? 1} selected item(s)`
                              : 'Open marketplace'}
                        </span>
                        <span>·</span>
                        <span className="font-medium text-ink">
                          {fullDetail.quantity_rule === 'equal_fixed'
                            ? `Equal ${fullDetail.fixed_qty_per_member ?? 1}× / member`
                            : 'Flexible qty'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setShowShareModal(true)}>
                      <Share2 className="h-3.5 w-3.5" />
                      Invite
                    </Button>
                    {fullDetail.is_host && (
                      <>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={openRulesEditor}
                          title="Configure allowed products and quantity rules"
                        >
                          <Settings2 className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Rules</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          loading={startNewRound.isPending}
                          onClick={async () => {
                            if (
                              !window.confirm(
                                `Start Round ${fullDetail.round_number + 1}? Current items stay archived in Round ${fullDetail.round_number} and members get a fresh shared basket.`
                              )
                            ) {
                              return;
                            }
                            await startNewRound.mutateAsync(fullDetail.id);
                          }}
                          title="Start a fresh shopping round for this group"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">New Round</span>
                        </Button>
                      </>
                    )}
                  </div>
                </div>

                {/* 4 Compact Live KPIs */}
                <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-xl border border-line bg-surface-soft/70 px-3 py-2">
                    <div className="text-[11px] text-ink-muted">Group Basket</div>
                    <div className="font-mono-tabular text-sm sm:text-base font-bold text-ink">
                      {formatNaira(kpis.totalKobo)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-line bg-surface-soft/70 px-3 py-2">
                    <div className="text-[11px] text-ink-muted">Combined Weight</div>
                    <div className="font-mono-tabular text-sm sm:text-base font-bold text-ink">
                      {formatWeightKg(kpis.totalWeightGrams)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-line bg-surface-soft/70 px-3 py-2">
                    <div className="text-[11px] text-ink-muted">Members</div>
                    <div className="font-mono-tabular text-sm sm:text-base font-bold text-ink">
                      {fullDetail.members.length}
                    </div>
                  </div>
                  <div className="rounded-xl border border-line bg-surface-soft/70 px-3 py-2">
                    <div className="text-[11px] text-ink-muted">Delivery Drops</div>
                    <div className="font-mono-tabular text-sm sm:text-base font-bold text-brand">
                      {kpis.distinctDrops} {kpis.distinctDrops === 1 ? 'hub' : 'addresses'}
                    </div>
                  </div>
                </div>

                {/* Segmented Tabs */}
                <div className="mt-4 flex items-center gap-1 rounded-xl bg-surface-subtle p-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('basket')}
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all ${
                      activeTab === 'basket'
                        ? 'bg-surface text-ink shadow-sm'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    <ShoppingBasket className="h-3.5 w-3.5" />
                    Shared Basket
                    <span className="rounded-full bg-brand/10 px-1.5 py-0.2 text-[10px] font-bold text-brand">
                      {fullDetail.items.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('chat')}
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all ${
                      activeTab === 'chat'
                        ? 'bg-surface text-ink shadow-sm'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    Group Chat
                    <span className="rounded-full bg-surface-soft px-1.5 py-0.2 text-[10px] font-bold text-ink-muted">
                      {fullDetail.messages.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('delivery')}
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all ${
                      activeTab === 'delivery'
                        ? 'bg-surface text-ink shadow-sm'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    <Truck className="h-3.5 w-3.5" />
                    Delivery & Members
                  </button>
                </div>
              </div>

              {/* TAB 1: SHARED BASKET */}
              {activeTab === 'basket' && (
                <div className="flex flex-1 flex-col overflow-hidden">
                  <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
                    {roomActionNotice && (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
                        {roomActionNotice}
                      </div>
                    )}

                    {/* CURATED PRODUCT SET (when host tied group to 1 or selected products) */}
                    {fullDetail.product_scope === 'curated_list' &&
                    (fullDetail.allowed_products?.length ?? 0) > 0 ? (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="text-xs font-bold uppercase tracking-wider text-brand">
                              Host’s Selected Products ({fullDetail.allowed_products!.length})
                            </h3>
                            <p className="text-xs text-ink-muted">
                              {fullDetail.quantity_rule === 'equal_fixed'
                                ? `Equal share rule: every member receives ${fullDetail.fixed_qty_per_member ?? 1}× of each product they claim.`
                                : 'Choose your pack size and quantity from the items selected for this group.'}
                            </p>
                          </div>
                          {fullDetail.is_host && (
                            <button
                              type="button"
                              onClick={openRulesEditor}
                              className="text-xs font-semibold text-brand hover:underline"
                            >
                              Edit selected items
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {fullDetail.allowed_products!.map((prod) => {
                            const selectedVarId =
                              curatedVariantByProd[prod.id] || prod.variants[0]?.id || '';
                            const activeVar =
                              prod.variants.find((v) => v.id === selectedVarId) || prod.variants[0];
                            const isEqualFixed = fullDetail.quantity_rule === 'equal_fixed';
                            const chosenQty = isEqualFixed
                              ? fullDetail.fixed_qty_per_member ?? 1
                              : curatedQtyByProd[prod.id] || 1;
                            const alreadyClaimed =
                              isEqualFixed &&
                              fullDetail.items.some(
                                (it) => it.is_mine && it.product_id === prod.id
                              );
                            const unitKobo =
                              (prod.group_price_kobo ?? prod.solo_price_kobo) +
                              (activeVar?.price_delta_kobo ?? 0);

                            return (
                              <div
                                key={prod.id}
                                className="flex flex-col justify-between gap-3 rounded-2xl border border-brand/25 bg-surface p-4 shadow-xs"
                              >
                                <div className="flex items-start gap-3">
                                  {prod.image_urls?.[0] && (
                                    <img
                                      src={prod.image_urls[0]}
                                      alt={prod.title}
                                      className="h-14 w-14 shrink-0 rounded-xl object-cover border border-line bg-surface-soft"
                                    />
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate text-sm font-bold text-ink">
                                      {prod.title}
                                    </div>
                                    <div className="text-[11px] text-ink-muted">
                                      {prod.vendor_name} · {prod.unit_label}
                                    </div>
                                    <div className="mt-1 font-mono-tabular text-sm font-bold text-brand">
                                      {formatNaira(unitKobo)}
                                    </div>
                                  </div>
                                </div>

                                {prod.variants.length > 1 && (
                                  <div className="flex flex-wrap gap-1.5">
                                    {prod.variants.map((v) => (
                                      <button
                                        key={v.id}
                                        type="button"
                                        onClick={() =>
                                          setCuratedVariantByProd((prev) => ({
                                            ...prev,
                                            [prod.id]: v.id,
                                          }))
                                        }
                                        className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${
                                          v.id === activeVar?.id
                                            ? 'border-brand bg-brand/10 text-brand'
                                            : 'border-line text-ink-muted hover:text-ink'
                                        }`}
                                      >
                                        {v.label}
                                      </button>
                                    ))}
                                  </div>
                                )}

                                <div className="flex items-center justify-between gap-2 pt-1 border-t border-line">
                                  {isEqualFixed ? (
                                    <span className="rounded-lg bg-brand/10 px-2.5 py-1 text-[11px] font-semibold text-brand">
                                      Fixed {chosenQty}×
                                    </span>
                                  ) : (
                                    <div className="inline-flex items-center rounded-lg border border-line bg-surface-soft">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setCuratedQtyByProd((prev) => ({
                                            ...prev,
                                            [prod.id]: Math.max(1, (prev[prod.id] || 1) - 1),
                                          }))
                                        }
                                        className="flex h-7 w-7 items-center justify-center text-ink-muted hover:text-ink"
                                        aria-label="Decrease quantity"
                                      >
                                        <Minus className="h-3.5 w-3.5" />
                                      </button>
                                      <span className="w-7 text-center font-mono-tabular text-xs font-bold text-ink">
                                        {chosenQty}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setCuratedQtyByProd((prev) => ({
                                            ...prev,
                                            [prod.id]: Math.min(50, (prev[prod.id] || 1) + 1),
                                          }))
                                        }
                                        className="flex h-7 w-7 items-center justify-center text-ink-muted hover:text-ink"
                                        aria-label="Increase quantity"
                                      >
                                        <Plus className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  )}

                                  <Button
                                    variant={alreadyClaimed ? 'secondary' : 'primary'}
                                    size="sm"
                                    disabled={alreadyClaimed || !activeVar || addGroupItem.isPending}
                                    onClick={async () => {
                                      if (!activeVar) return;
                                      setRoomActionNotice(null);
                                      try {
                                        await addGroupItem.mutateAsync({
                                          groupId: fullDetail.id,
                                          productId: prod.id,
                                          variantId: activeVar.id,
                                          qty: chosenQty,
                                        });
                                        setRoomActionNotice(
                                          `Added ${chosenQty}× ${prod.title} to your share.`
                                        );
                                        setTimeout(() => setRoomActionNotice(null), 3000);
                                      } catch (err) {
                                        setRoomActionNotice(
                                          err instanceof Error
                                            ? err.message
                                            : 'Could not add item.'
                                        );
                                      }
                                    }}
                                  >
                                    {alreadyClaimed ? (
                                      <>
                                        <Check className="h-3.5 w-3.5" /> Claimed
                                      </>
                                    ) : (
                                      <>
                                        <Plus className="h-3.5 w-3.5" /> Add {chosenQty}×
                                      </>
                                    )}
                                  </Button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <>
                        {/* Optional Featured / General Item Banner (Open Catalog mode) */}
                        {fullDetail.featured_product && (
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-brand/25 bg-brand/5 p-4">
                            <div className="flex items-center gap-3 min-w-0">
                              {fullDetail.featured_product.image_urls?.[0] && (
                                <img
                                  src={fullDetail.featured_product.image_urls[0]}
                                  alt={fullDetail.featured_product.title}
                                  className="h-14 w-14 shrink-0 rounded-xl object-cover border border-line bg-surface"
                                />
                              )}
                              <div className="min-w-0">
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-brand">
                                  <Sparkles className="h-3 w-3" />
                                  Group’s General / Featured Deal
                                </span>
                                <div className="truncate text-sm font-bold text-ink">
                                  {fullDetail.featured_product.title}
                                </div>
                                <div className="text-xs text-ink-muted">
                                  <span className="font-mono-tabular font-bold text-brand">
                                    {formatNaira(
                                      fullDetail.featured_product.group_price_kobo ??
                                        fullDetail.featured_product.solo_price_kobo
                                    )}
                                  </span>{' '}
                                  · {fullDetail.featured_product.unit_label}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <Button
                                variant="primary"
                                size="sm"
                                loading={addGroupItem.isPending}
                                disabled={!fullDetail.featured_product.default_variant_id}
                                onClick={handleAddFeaturedItem}
                              >
                                <Plus className="h-3.5 w-3.5" />
                                Add {fullDetail.quantity_rule === 'equal_fixed' ? `${fullDetail.fixed_qty_per_member ?? 1}×` : '1×'} Deal
                              </Button>
                            </div>
                          </div>
                        )}

                        {/* Action Bar: Browse Full Storefront OR Quick Picker */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-dashed border-line-strong bg-surface-soft/60 px-4 py-3.5">
                          <div>
                            <p className="text-sm font-bold text-ink">
                              {fullDetail.product_scope === 'single_vendor' && fullDetail.vendor_name
                                ? `Add items from ${fullDetail.vendor_name} (Round ${fullDetail.round_number})`
                                : `Add any foodstuff to Round ${fullDetail.round_number}`}
                            </p>
                            <p className="text-xs text-ink-muted">
                              {fullDetail.product_scope === 'single_vendor'
                                ? 'Single-store room: 1 pickup hub for shared riders & combined bulk volume.'
                                : fullDetail.quantity_rule === 'equal_fixed'
                                  ? `Equal quantity rule active: ${fullDetail.fixed_qty_per_member ?? 1}× per product per member.`
                                  : 'Browse the full storefront in Group Mode or use the quick picker below.'}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={handleBrowseFullCatalogForRoom}
                            >
                              <Store className="h-4 w-4" />
                              {fullDetail.product_scope === 'single_vendor'
                                ? 'Browse Store'
                                : 'Browse Full Catalog'}
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setShowProductPicker(true)}
                            >
                              <Plus className="h-4 w-4" />
                              Quick Pick
                            </Button>
                          </div>
                        </div>
                      </>
                    )}

                    {/* Grouped Basket by Member */}
                    {basketByMember.length === 0 ? (
                      <div className="rounded-2xl border border-line bg-surface-soft/40 p-10 text-center space-y-2">
                        <Package className="mx-auto h-9 w-9 text-ink-subtle" />
                        <p className="text-sm font-bold text-ink">
                          Round {fullDetail.round_number} basket is empty
                        </p>
                        <p className="text-xs text-ink-muted max-w-sm mx-auto">
                          Be the first to add items! Everything added here is visible in real time
                          to every member of <strong>{fullDetail.name}</strong>.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                            What the Group Has Added ({fullDetail.items.length})
                          </h3>
                          <button
                            type="button"
                            onClick={() => setActiveTab('delivery')}
                            className="text-xs font-semibold text-brand hover:underline"
                          >
                            Change my delivery address →
                          </button>
                        </div>

                        {basketByMember.map(({ member, items, subtotalKobo }) => (
                          <div
                            key={member.user_id}
                            className={`rounded-2xl border overflow-hidden ${
                              member.is_me
                                ? 'border-brand/35 bg-surface shadow-sm'
                                : 'border-line bg-surface'
                            }`}
                          >
                            {/* Member Card Header */}
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-soft/70 px-4 py-2.5">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand/15 text-[11px] font-bold text-brand">
                                  {member.initials}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="truncate text-xs font-bold text-ink">
                                      {member.display_name}
                                    </span>
                                    {member.is_me && (
                                      <span className="rounded bg-brand px-1.5 py-0.5 text-[10px] font-semibold text-brand-ink">
                                        You
                                      </span>
                                    )}
                                    {member.role === 'host' && (
                                      <Crown className="h-3.5 w-3.5 text-amber-500" />
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1 text-[11px] text-ink-muted">
                                    <MapPin className="h-3 w-3 shrink-0 text-brand" />
                                    {member.delivery_mode === 'own_address' ? (
                                      <span>
                                        Own Address · {member.delivery_city || 'Doorstep'},{' '}
                                        {member.delivery_state || 'Nigeria'} (Independent Rider)
                                      </span>
                                    ) : (
                                      <span>
                                        Shared Group Hub ·{' '}
                                        {fullDetail.shared_drop_city || 'Hub'},{' '}
                                        {fullDetail.shared_drop_state || 'Lagos'}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                              <div className="font-mono-tabular text-xs font-bold text-ink">
                                {formatNaira(subtotalKobo)}
                              </div>
                            </div>

                            {/* Member Items */}
                            <div className="divide-y divide-line">
                              {items.map((item) => (
                                <div
                                  key={item.id}
                                  className="flex items-center justify-between gap-3 px-4 py-3"
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    {item.image_urls?.[0] ? (
                                      <img
                                        src={item.image_urls[0]}
                                        alt={item.product_title}
                                        className="h-11 w-11 shrink-0 rounded-xl object-cover border border-line"
                                      />
                                    ) : (
                                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-surface-subtle text-ink-subtle">
                                        <Package className="h-5 w-5" />
                                      </div>
                                    )}
                                    <div className="min-w-0">
                                      <div className="truncate text-sm font-semibold text-ink">
                                        {item.qty}× {item.product_title}
                                      </div>
                                      <div className="text-[11px] text-ink-muted">
                                        {item.variant_label} · {item.vendor_name} ·{' '}
                                        {formatWeightKg(item.weight_grams)}
                                      </div>
                                      {item.note && (
                                        <div className="mt-0.5 text-[11px] italic text-brand">
                                          Note: “{item.note}”
                                        </div>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2.5 shrink-0">
                                    <div className="text-right">
                                      <div className="font-mono-tabular text-xs font-bold text-ink">
                                        {formatNaira(item.line_total_kobo)}
                                      </div>
                                      <span
                                        className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                          item.payment_status === 'paid'
                                            ? 'bg-emerald-100 text-emerald-800'
                                            : 'bg-amber-100 text-amber-800'
                                        }`}
                                      >
                                        {item.payment_status === 'paid' ? 'Paid ✓' : 'Unpaid'}
                                      </span>
                                    </div>
                                    {item.is_mine && item.payment_status === 'unpaid' && (
                                      <button
                                        type="button"
                                        onClick={() => removeGroupItem.mutate(item.id)}
                                        className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-subtle hover:bg-red-50 hover:text-red-600 transition-colors"
                                        title="Remove item"
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Sticky Personal Checkout Footer */}
                  <div className="border-t border-line bg-surface-soft/90 px-4 sm:px-6 py-3.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
                          <ShieldCheck className="h-5 w-5" />
                        </div>
                        <div>
                          <div className="text-xs text-ink-muted">
                            Your Unpaid Share ({kpis.myUnpaidItems.length}{' '}
                            {kpis.myUnpaidItems.length === 1 ? 'item' : 'items'}) ·{' '}
                            <span className="font-semibold text-ink">
                              {myMemberRecord?.delivery_mode === 'own_address'
                                ? `Own Address (${myMemberRecord.delivery_state || selectedState})`
                                : `Shared Hub (${fullDetail.shared_drop_state || 'Lagos'})`}
                            </span>
                          </div>
                          <div className="font-mono-tabular text-base font-bold text-ink">
                            {formatNaira(kpis.myUnpaidKobo)}
                          </div>
                        </div>
                      </div>

                      <Button
                        variant="primary"
                        size="md"
                        disabled={kpis.myUnpaidItems.length === 0}
                        onClick={handlePayMyShare}
                      >
                        Pay My Share / Pay-for-Me
                        <ArrowRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: WHATSAPP-STYLE GROUP CHAT */}
              {activeTab === 'chat' && (
                <div className="flex flex-1 flex-col overflow-hidden bg-surface-soft/40">
                  <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-3 max-h-[52vh]">
                    {fullDetail.messages.map((msg) => {
                      if (msg.message_type === 'system') {
                        return (
                          <div key={msg.id} className="flex justify-center">
                            <span className="rounded-full border border-line bg-surface px-3 py-1 text-[11px] text-ink-muted shadow-xs text-center">
                              {msg.body}
                            </span>
                          </div>
                        );
                      }
                      return (
                        <div
                          key={msg.id}
                          className={`flex ${msg.is_mine ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[82%] sm:max-w-[70%] rounded-2xl px-3.5 py-2.5 shadow-xs ${
                              msg.is_mine
                                ? 'rounded-br-sm bg-brand text-brand-ink'
                                : 'rounded-bl-sm border border-line bg-surface text-ink'
                            }`}
                          >
                            {!msg.is_mine && (
                              <div className="mb-0.5 text-[11px] font-bold text-brand">
                                {msg.sender_name}
                              </div>
                            )}
                            <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                              {msg.body}
                            </p>
                            <div
                              className={`mt-1 text-right text-[10px] ${
                                msg.is_mine ? 'text-white/70' : 'text-ink-subtle'
                              }`}
                            >
                              {formatShortTime(msg.created_at)}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    <div ref={chatBottomRef} />
                  </div>

                  {/* Message Composer */}
                  <form
                    onSubmit={handleSendChat}
                    className="flex items-center gap-2 border-t border-line bg-surface p-3.5"
                  >
                    <input
                      type="text"
                      maxLength={500}
                      value={chatText}
                      onChange={(e) => setChatText(e.target.value)}
                      placeholder="Coordinate items, ask who wants palm oil, confirm drop time..."
                      className="flex-1 rounded-xl border border-line bg-surface-soft/60 px-4 py-2.5 text-sm text-ink placeholder:text-ink-subtle focus:border-brand focus:bg-surface focus:outline-none"
                    />
                    <Button
                      type="submit"
                      variant="primary"
                      size="md"
                      loading={sendMessage.isPending}
                      disabled={!chatText.trim()}
                    >
                      <Send className="h-4 w-4" />
                      <span className="hidden sm:inline">Send</span>
                    </Button>
                  </form>
                </div>
              )}

              {/* TAB 3: MEMBERS & INDEPENDENT DELIVERY ROUTING */}
              {activeTab === 'delivery' && (
                <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
                  {/* My Delivery Preference Form */}
                  <form
                    onSubmit={handleSaveMyDelivery}
                    className="rounded-2xl border border-line bg-surface-soft/50 p-5 space-y-4"
                  >
                    <div>
                      <h3 className="font-display text-base font-bold text-ink">
                        Where should YOUR items be delivered?
                      </h3>
                      <p className="text-xs text-ink-muted mt-0.5">
                        Each member chooses independently — share the group’s drop hub OR dispatch
                        your share to your own doorstep with a separate delivery agent.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setMyDeliveryMode('shared_drop')}
                        className={`rounded-2xl border p-4 text-left transition-all ${
                          myDeliveryMode === 'shared_drop'
                            ? 'border-brand bg-brand/8 ring-1 ring-brand'
                            : 'border-line bg-surface hover:border-line-strong'
                        }`}
                      >
                        <div className="flex items-center gap-2 font-bold text-sm text-ink">
                          <Building2 className="h-4 w-4 text-brand" />
                          Shared Group Drop Hub
                        </div>
                        <p className="mt-1 text-xs text-ink-muted">
                          {fullDetail.shared_drop_address
                            ? `${fullDetail.shared_drop_address}, ${fullDetail.shared_drop_city || ''} ${fullDetail.shared_drop_state || ''}`
                            : `${fullDetail.shared_drop_city || 'Central Hub'}, ${fullDetail.shared_drop_state || 'Lagos'}`}
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setMyDeliveryMode('own_address')}
                        className={`rounded-2xl border p-4 text-left transition-all ${
                          myDeliveryMode === 'own_address'
                            ? 'border-accent bg-accent/8 ring-1 ring-accent'
                            : 'border-line bg-surface hover:border-line-strong'
                        }`}
                      >
                        <div className="flex items-center gap-2 font-bold text-sm text-ink">
                          <Truck className="h-4 w-4 text-accent" />
                          My Own Address (Independent Rider)
                        </div>
                        <p className="mt-1 text-xs text-ink-muted">
                          Dispatched directly to your private address — other members only see your
                          city & state.
                        </p>
                      </button>
                    </div>

                    {myDeliveryMode === 'own_address' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <div>
                          <label className="block text-xs font-semibold text-ink-muted mb-1">
                            State
                          </label>
                          <select
                            value={myDelState}
                            onChange={(e) => setMyDelState(e.target.value)}
                            className="w-full h-10 rounded-xl border border-line bg-surface px-3 text-sm text-ink focus:border-brand focus:outline-none"
                          >
                            {ALL_NIGERIA_STATES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-ink-muted mb-1">
                            City / LGA
                          </label>
                          <input
                            type="text"
                            value={myDelCity}
                            onChange={(e) => setMyDelCity(e.target.value)}
                            placeholder="e.g. Surulere, Lekki Phase 1, Wuse II"
                            className="w-full h-10 rounded-xl border border-line bg-surface px-3 text-sm text-ink focus:border-brand focus:outline-none"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-semibold text-ink-muted mb-1">
                            Street Address & Landmark (Private — only visible to you & rider)
                          </label>
                          <input
                            type="text"
                            value={myDelAddress}
                            onChange={(e) => setMyDelAddress(e.target.value)}
                            placeholder="House number, street name, estate gate or landmark"
                            className="w-full h-10 rounded-xl border border-line bg-surface px-3 text-sm text-ink focus:border-brand focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-ink-muted mb-1">
                            Recipient Name
                          </label>
                          <input
                            type="text"
                            value={myDelName}
                            onChange={(e) => setMyDelName(e.target.value)}
                            placeholder="Who will receive the rider?"
                            className="w-full h-10 rounded-xl border border-line bg-surface px-3 text-sm text-ink focus:border-brand focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-ink-muted mb-1">
                            Phone Number
                          </label>
                          <input
                            type="tel"
                            value={myDelPhone}
                            onChange={(e) => setMyDelPhone(e.target.value)}
                            placeholder="080..."
                            className="w-full h-10 rounded-xl border border-line bg-surface px-3 text-sm text-ink focus:border-brand focus:outline-none"
                          />
                        </div>
                      </div>
                    )}

                    {deliverySavedNotice && (
                      <p className="text-xs font-medium text-brand">{deliverySavedNotice}</p>
                    )}

                    <div className="flex justify-end">
                      <Button
                        type="submit"
                        variant="primary"
                        size="sm"
                        loading={updateMyDelivery.isPending}
                      >
                        Save My Delivery Choice
                      </Button>
                    </div>
                  </form>

                  {/* Group Members Roster */}
                  <div className="space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                      Group Members ({fullDetail.members.length})
                    </h3>
                    <div className="divide-y divide-line rounded-2xl border border-line bg-surface overflow-hidden">
                      {fullDetail.members.map((m) => (
                        <div
                          key={m.user_id}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                        >
                          <div className="flex items-center gap-3">
                            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-brand/12 text-xs font-bold text-brand">
                              {m.initials}
                            </div>
                            <div>
                              <div className="flex items-center gap-1.5 text-sm font-bold text-ink">
                                {m.display_name}
                                {m.is_me && (
                                  <span className="rounded bg-brand/10 px-1.5 py-0.5 text-[10px] font-semibold text-brand">
                                    You
                                  </span>
                                )}
                                {m.role === 'host' && (
                                  <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                    <Crown className="h-3 w-3" /> Host
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-ink-muted">
                                {m.delivery_mode === 'own_address'
                                  ? `Independent Rider → ${m.delivery_city || 'Own Address'}, ${m.delivery_state || 'Nigeria'}`
                                  : `Shared Drop Hub → ${fullDetail.shared_drop_city || 'Hub'}, ${fullDetail.shared_drop_state || 'Lagos'}`}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              m.delivery_mode === 'own_address'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {m.delivery_mode === 'own_address' ? 'Own Rider' : 'Shared Hub'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : null}
        </section>
      </div>

      {/* CREATE GROUP MODAL */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Create a new buying group"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCreateModal(false);
          }}
        >
          <form
            onSubmit={handleCreateSubmit}
            className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-line bg-surface shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <div>
                <h2 className="font-display text-lg font-bold text-ink">Create a Buying Group</h2>
                <p className="text-xs text-ink-muted">
                  Generates a private <span className="font-mono-tabular font-semibold">BM-GRP</span>{' '}
                  invite code with live chat, shared basket &amp; flexible delivery.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-line text-ink-muted hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-ink-muted mb-1">
                  Group Name *
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  placeholder="e.g. Lekki Phase 1 Food Club, Yaba Office Pantry, Family Monthly Market"
                  className="w-full h-10 rounded-xl border border-line bg-surface px-3.5 text-sm text-ink focus:border-brand focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink-muted mb-1">
                  Short Description (optional)
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={createDesc}
                  onChange={(e) => setCreateDesc(e.target.value)}
                  placeholder="e.g. Monthly bulk foodstuff run — add whatever you need before Friday 4 PM"
                  className="w-full h-10 rounded-xl border border-line bg-surface px-3.5 text-sm text-ink focus:border-brand focus:outline-none"
                />
              </div>

              {/* Accent Color */}
              <div>
                <label className="block text-xs font-semibold text-ink-muted mb-1.5">
                  Group Theme Color
                </label>
                <div className="flex items-center gap-2.5">
                  {ACCENT_SWATCHES.map((sw) => (
                    <button
                      key={sw.hex}
                      type="button"
                      onClick={() => setCreateAccent(sw.hex)}
                      className={`h-8 w-8 rounded-full transition-transform ${
                        createAccent === sw.hex ? 'scale-110 ring-2 ring-offset-2 ring-ink' : ''
                      }`}
                      style={{ backgroundColor: sw.hex }}
                      title={sw.label}
                    />
                  ))}
                </div>
              </div>

              {/* Product Scope Rule (3 Scalable Scopes) */}
              <div className="space-y-2.5">
                <label className="block text-xs font-semibold text-ink-muted">
                  Which products can members add?
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setCreateProductScope('single_vendor')}
                    className={`rounded-xl border p-3 text-left transition-all ${
                      createProductScope === 'single_vendor'
                        ? 'border-brand bg-brand/8 ring-1 ring-brand'
                        : 'border-line bg-surface'
                    }`}
                  >
                    <div className="text-xs font-bold text-ink">1 Vendor Store</div>
                    <div className="text-[11px] text-ink-muted mt-0.5">
                      1 pickup hub = 1 shared rider &amp; bulk deals.
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateProductScope('curated_list')}
                    className={`rounded-xl border p-3 text-left transition-all ${
                      createProductScope === 'curated_list'
                        ? 'border-brand bg-brand/8 ring-1 ring-brand'
                        : 'border-line bg-surface'
                    }`}
                  >
                    <div className="text-xs font-bold text-ink">Selected Products</div>
                    <div className="text-[11px] text-ink-muted mt-0.5">
                      Tie group to 1 or more exact items you pick.
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateProductScope('any_catalog')}
                    className={`rounded-xl border p-3 text-left transition-all ${
                      createProductScope === 'any_catalog'
                        ? 'border-brand bg-brand/8 ring-1 ring-brand'
                        : 'border-line bg-surface'
                    }`}
                  >
                    <div className="text-xs font-bold text-ink">Open Marketplace</div>
                    <div className="text-[11px] text-ink-muted mt-0.5">
                      Any vendor (multi-vendor = separate riders).
                    </div>
                  </button>
                </div>

                {createProductScope === 'single_vendor' ? (
                  <div className="rounded-xl border border-line bg-surface-soft/50 p-3 space-y-1.5">
                    <label className="block text-[11px] font-semibold text-ink-muted">
                      Choose Verified Vendor Store *
                    </label>
                    <select
                      value={createVendorId}
                      onChange={(e) => setCreateVendorId(e.target.value)}
                      className="w-full h-10 rounded-xl border border-line bg-surface px-3 text-sm text-ink focus:border-brand focus:outline-none"
                    >
                      <option value="">Select a vendor store…</option>
                      {activeVendors.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.businessName} ({v.pickupCity}, {v.pickupState})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : createProductScope === 'curated_list' ? (
                  <div className="rounded-xl border border-line bg-surface-soft/50 p-3 space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-ink-muted">
                      <span>Search &amp; pick 1 or more products:</span>
                      <span className="text-brand">{createSelectedProductIds.length} selected</span>
                    </div>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" />
                      <input
                        type="text"
                        value={hostProductSearch}
                        onChange={(e) => setHostProductSearch(e.target.value)}
                        placeholder="Search across all catalog products..."
                        className="w-full h-9 rounded-lg border border-line bg-surface pl-8 pr-3 text-xs text-ink focus:border-brand focus:outline-none"
                      />
                    </div>
                    <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                      {liveCatalog.length === 0 ? (
                        <p className="text-xs text-ink-subtle py-2">No products matched your search.</p>
                      ) : (
                        liveCatalog.map((p) => {
                          const checked = createSelectedProductIds.includes(p.id);
                          return (
                            <label
                              key={p.id}
                              className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs cursor-pointer transition-colors ${
                                checked
                                  ? 'border-brand bg-brand/8 text-ink font-semibold'
                                  : 'border-line bg-surface text-ink-muted hover:text-ink'
                              }`}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    toggleProductSelection(
                                      p.id,
                                      createSelectedProductIds,
                                      setCreateSelectedProductIds
                                    )
                                  }
                                  className="h-3.5 w-3.5 accent-brand"
                                />
                                <span className="truncate">
                                  {p.title}{' '}
                                  <span className="text-[10px] opacity-70">· {p.vendor.businessName}</span>
                                </span>
                              </span>
                              <span className="shrink-0 font-mono-tabular text-[11px] font-bold text-brand">
                                {formatNaira(p.groupPriceKobo ?? p.soloPriceKobo)}
                              </span>
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] font-semibold text-ink-muted mb-1">
                      Optional Featured / General Deal
                    </label>
                    <select
                      value={createFeaturedId}
                      onChange={(e) => setCreateFeaturedId(e.target.value)}
                      className="w-full h-10 rounded-xl border border-line bg-surface px-3 text-sm text-ink focus:border-brand focus:outline-none"
                    >
                      <option value="">No fixed item — let everyone pick freely</option>
                      {liveCatalog.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title} ({formatNaira(p.groupPriceKobo ?? p.soloPriceKobo)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Quantity Rule */}
              <div className="space-y-2.5">
                <label className="block text-xs font-semibold text-ink-muted">
                  Quantity rule per product
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setCreateQuantityRule('member_choice')}
                    className={`rounded-xl border p-3 text-left transition-all ${
                      createQuantityRule === 'member_choice'
                        ? 'border-brand bg-brand/8 ring-1 ring-brand'
                        : 'border-line bg-surface'
                    }`}
                  >
                    <div className="text-xs font-bold text-ink">Members Choose Quantity</div>
                    <div className="text-[11px] text-ink-muted mt-0.5">
                      Each member picks how many units/packs they want.
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateQuantityRule('equal_fixed')}
                    className={`rounded-xl border p-3 text-left transition-all ${
                      createQuantityRule === 'equal_fixed'
                        ? 'border-brand bg-brand/8 ring-1 ring-brand'
                        : 'border-line bg-surface'
                    }`}
                  >
                    <div className="text-xs font-bold text-ink">Equal Quantity for Everyone</div>
                    <div className="text-[11px] text-ink-muted mt-0.5">
                      Every member gets the exact same quantity per product.
                    </div>
                  </button>
                </div>

                {createQuantityRule === 'equal_fixed' && (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-brand/25 bg-brand/5 px-3.5 py-2.5">
                    <span className="text-xs font-semibold text-ink">
                      Fixed quantity per member:
                    </span>
                    <div className="inline-flex items-center rounded-lg border border-line bg-surface">
                      <button
                        type="button"
                        onClick={() => setCreateFixedQty((q) => Math.max(1, q - 1))}
                        className="flex h-8 w-8 items-center justify-center text-ink-muted hover:text-ink"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-10 text-center font-mono-tabular text-xs font-bold text-ink">
                        {createFixedQty}×
                      </span>
                      <button
                        type="button"
                        onClick={() => setCreateFixedQty((q) => Math.min(50, q + 1))}
                        className="flex h-8 w-8 items-center justify-center text-ink-muted hover:text-ink"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Billing Mode */}
              <div>
                <label className="block text-xs font-semibold text-ink-muted mb-1.5">
                  How does payment work?
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setCreateBillingMode('split_pay')}
                    className={`rounded-xl border p-3 text-left transition-all ${
                      createBillingMode === 'split_pay'
                        ? 'border-brand bg-brand/8 ring-1 ring-brand'
                        : 'border-line bg-surface'
                    }`}
                  >
                    <div className="text-xs font-bold text-ink">Split Pay (Recommended)</div>
                    <div className="text-[11px] text-ink-muted mt-0.5">
                      Each member pays their own share directly into escrow.
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateBillingMode('host_pays_all')}
                    className={`rounded-xl border p-3 text-left transition-all ${
                      createBillingMode === 'host_pays_all'
                        ? 'border-brand bg-brand/8 ring-1 ring-brand'
                        : 'border-line bg-surface'
                    }`}
                  >
                    <div className="text-xs font-bold text-ink">Host Pays All</div>
                    <div className="text-[11px] text-ink-muted mt-0.5">
                      Great for company stipends or family sponsors.
                    </div>
                  </button>
                </div>
              </div>

              {/* Default Shared Drop Hub */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-ink-muted mb-1">
                    Default Shared Drop State
                  </label>
                  <select
                    value={createDropState}
                    onChange={(e) => setCreateDropState(e.target.value)}
                    className="w-full h-10 rounded-xl border border-line bg-surface px-3 text-sm text-ink focus:border-brand focus:outline-none"
                  >
                    {ALL_NIGERIA_STATES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink-muted mb-1">
                    Shared Drop City / Area
                  </label>
                  <input
                    type="text"
                    value={createDropCity}
                    onChange={(e) => setCreateDropCity(e.target.value)}
                    placeholder="e.g. Yaba, Ikeja, Wuse"
                    className="w-full h-10 rounded-xl border border-line bg-surface px-3 text-sm text-ink focus:border-brand focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-ink-muted mb-1">
                    Shared Drop Hub Address (Optional — members can still choose their own address)
                  </label>
                  <input
                    type="text"
                    value={createDropAddress}
                    onChange={(e) => setCreateDropAddress(e.target.value)}
                    placeholder="e.g. Gate 2 Security Post or Office Reception"
                    className="w-full h-10 rounded-xl border border-line bg-surface px-3 text-sm text-ink focus:border-brand focus:outline-none"
                  />
                </div>
              </div>

              {createError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {createError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3.5">
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowCreateModal(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="md" loading={createGroup.isPending}>
                Create Buying Group
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* SHARE INVITE MODAL (WhatsApp + Code + Printable QR) */}
      {showShareModal && fullDetail && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Invite members to buying group"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowShareModal(false);
          }}
        >
          <div className="w-full max-w-md overflow-hidden rounded-t-3xl sm:rounded-3xl border border-line bg-surface shadow-2xl">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <div className="flex items-center gap-2">
                <QrCode className="h-4 w-4 text-brand" />
                <h2 className="font-display text-base font-bold text-ink">
                  Invite to {fullDetail.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowShareModal(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-line text-ink-muted hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="rounded-2xl border border-line bg-surface-soft p-4 text-center">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  Private Invite Code
                </div>
                <div className="mt-1 font-mono-tabular text-2xl font-bold tracking-wider text-brand">
                  {fullDetail.invite_code}
                </div>
                <div className="mt-3 flex items-center justify-center gap-2">
                  <Button variant="secondary" size="sm" onClick={handleCopyCode}>
                    {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedCode ? 'Copied Code' : 'Copy Code'}
                  </Button>
                  <Button variant="secondary" size="sm" onClick={handleCopyInviteLink}>
                    {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedLink ? 'Copied Link' : 'Copy Link'}
                  </Button>
                </div>
              </div>

              <Button
                variant="primary"
                size="lg"
                className="w-full"
                onClick={handleWhatsAppShare}
              >
                <MessageCircle className="h-4 w-4" />
                Share Invite on WhatsApp
              </Button>

              <div className="flex flex-col items-center pt-1">
                <StoreQrCode
                  url={inviteUrl}
                  storeName={fullDetail.name}
                  accentHex={fullDetail.accent_hex}
                  size={156}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* HOST RULES EDITOR MODAL */}
      {showRulesModal && fullDetail && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit buying group rules"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowRulesModal(false);
          }}
        >
          <form
            onSubmit={handleSaveRules}
            className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-line bg-surface shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <div>
                <h2 className="font-display text-base font-bold text-ink">
                  Group Product &amp; Quantity Rules
                </h2>
                <p className="text-xs text-ink-muted">
                  Control what members can add and whether everyone gets equal quantities.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowRulesModal(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-line text-ink-muted hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-ink-muted">Product Scope</label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setEditScope('single_vendor')}
                    className={`rounded-xl border p-2.5 text-left ${
                      editScope === 'single_vendor'
                        ? 'border-brand bg-brand/8 ring-1 ring-brand'
                        : 'border-line bg-surface'
                    }`}
                  >
                    <div className="text-xs font-bold text-ink">1 Store</div>
                    <div className="text-[10px] text-ink-muted mt-0.5">1 vendor hub</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditScope('curated_list')}
                    className={`rounded-xl border p-2.5 text-left ${
                      editScope === 'curated_list'
                        ? 'border-brand bg-brand/8 ring-1 ring-brand'
                        : 'border-line bg-surface'
                    }`}
                  >
                    <div className="text-xs font-bold text-ink">Selected</div>
                    <div className="text-[10px] text-ink-muted mt-0.5">Exact items</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditScope('any_catalog')}
                    className={`rounded-xl border p-2.5 text-left ${
                      editScope === 'any_catalog'
                        ? 'border-brand bg-brand/8 ring-1 ring-brand'
                        : 'border-line bg-surface'
                    }`}
                  >
                    <div className="text-xs font-bold text-ink">Open</div>
                    <div className="text-[10px] text-ink-muted mt-0.5">All vendors</div>
                  </button>
                </div>

                {editScope === 'single_vendor' && (
                  <select
                    value={editVendorId}
                    onChange={(e) => setEditVendorId(e.target.value)}
                    className="w-full h-10 rounded-xl border border-line bg-surface px-3 text-sm text-ink focus:border-brand focus:outline-none"
                  >
                    <option value="">Select a vendor store…</option>
                    {activeVendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.businessName} ({v.pickupCity}, {v.pickupState})
                      </option>
                    ))}
                  </select>
                )}

                {editScope === 'curated_list' && (
                  <div className="rounded-xl border border-line bg-surface-soft/50 p-3 space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-ink-muted">
                      <span>Search &amp; pick allowed products:</span>
                      <span className="text-brand">{editProductIds.length} selected</span>
                    </div>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" />
                      <input
                        type="text"
                        value={hostProductSearch}
                        onChange={(e) => setHostProductSearch(e.target.value)}
                        placeholder="Search across all catalog products..."
                        className="w-full h-9 rounded-lg border border-line bg-surface pl-8 pr-3 text-xs text-ink focus:border-brand focus:outline-none"
                      />
                    </div>
                    <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                      {liveCatalog.map((p) => {
                        const checked = editProductIds.includes(p.id);
                        return (
                          <label
                            key={p.id}
                            className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs cursor-pointer ${
                              checked
                                ? 'border-brand bg-brand/8 text-ink font-semibold'
                                : 'border-line bg-surface text-ink-muted'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  toggleProductSelection(p.id, editProductIds, setEditProductIds)
                                }
                                className="h-3.5 w-3.5 accent-brand"
                              />
                              <span className="truncate">{p.title}</span>
                            </span>
                            <span className="shrink-0 font-mono-tabular text-[11px] font-bold text-brand">
                              {formatNaira(p.groupPriceKobo ?? p.soloPriceKobo)}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-ink-muted">Quantity Rule</label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setEditQtyRule('member_choice')}
                    className={`rounded-xl border p-3 text-left ${
                      editQtyRule === 'member_choice'
                        ? 'border-brand bg-brand/8 ring-1 ring-brand'
                        : 'border-line bg-surface'
                    }`}
                  >
                    <div className="text-xs font-bold text-ink">Members Choose Qty</div>
                    <div className="text-[11px] text-ink-muted mt-0.5">Flexible per person</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditQtyRule('equal_fixed')}
                    className={`rounded-xl border p-3 text-left ${
                      editQtyRule === 'equal_fixed'
                        ? 'border-brand bg-brand/8 ring-1 ring-brand'
                        : 'border-line bg-surface'
                    }`}
                  >
                    <div className="text-xs font-bold text-ink">Equal Quantity</div>
                    <div className="text-[11px] text-ink-muted mt-0.5">Same qty for everyone</div>
                  </button>
                </div>

                {editQtyRule === 'equal_fixed' && (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-brand/25 bg-brand/5 px-3.5 py-2.5">
                    <span className="text-xs font-semibold text-ink">
                      Fixed quantity per member:
                    </span>
                    <div className="inline-flex items-center rounded-lg border border-line bg-surface">
                      <button
                        type="button"
                        onClick={() => setEditFixedQty((q) => Math.max(1, q - 1))}
                        className="flex h-8 w-8 items-center justify-center text-ink-muted hover:text-ink"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-10 text-center font-mono-tabular text-xs font-bold text-ink">
                        {editFixedQty}×
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditFixedQty((q) => Math.min(50, q + 1))}
                        className="flex h-8 w-8 items-center justify-center text-ink-muted hover:text-ink"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {rulesError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {rulesError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3.5">
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowRulesModal(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="md" loading={updateGroupRules.isPending}>
                Save Rules
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* PICK ANY FOODSTUFF MODAL */}
      {fullDetail && (
        <GroupProductPickerModal
          open={showProductPicker}
          groupName={fullDetail.name}
          vendorSlug={fullDetail.product_scope === 'single_vendor' ? fullDetail.vendor_slug : null}
          vendorName={fullDetail.product_scope === 'single_vendor' ? fullDetail.vendor_name : null}
          quantityRule={fullDetail.quantity_rule}
          fixedQtyPerMember={fullDetail.fixed_qty_per_member}
          onClose={() => setShowProductPicker(false)}
          onAdd={async (payload) => {
            await addGroupItem.mutateAsync({
              groupId: fullDetail.id,
              productId: payload.productId,
              variantId: payload.variantId,
              qty: payload.qty,
              note: payload.note,
            });
          }}
        />
      )}
    </div>
  );
};
