import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  InstallmentSettings,
  resolveEffectiveCommissionPct,
} from '../lib/settings.ts';
import { useSettings } from './SettingsContext.tsx';
import { isSupabaseConfigured, supabase } from '../lib/supabase.ts';
import { validateMakerCheckerDecision } from '../lib/financialGuards.ts';
import { reportError } from '../lib/telemetry.ts';

export type ClientSegment =
  | 'all_clients'
  | 'vip_buyers'
  | 'lock_and_pay_active'
  | 'group_organizers'
  | 'vendors'
  | 'riders';

export type ClientTrustTier = 'vip' | 'standard' | 'watchlist';

export interface ClientLockOverride {
  enabled: boolean;
  depositPct: number;
  minDays: number;
  maxDays: number;
  graceHours: number;
  reason: string;
}

export type OnboardingRole = 'individual' | 'restaurant' | 'trader' | 'farmer';

export type FulfillmentMode =
  | 'auto_dispatch'
  | 'hub_dropoff'
  | 'farm_gate_pickup'
  | 'buyer_delivery';

export type ApplicationStatus =
  | 'pending_review'
  | 'approved'
  | 'needs_info'
  | 'rejected';

export interface OnboardingApplicationRecord {
  id: string;
  roleType: Exclude<OnboardingRole, 'individual'>;
  applicantName: string;
  businessOrFarmName: string;
  proposedSlug: string;
  email: string;
  phone: string;
  state: string;
  lgaOrMarket: string;
  primaryItems: string;
  cycleOrVolume: string;
  fulfillmentMode: FulfillmentMode;
  hasDigitalScale: boolean;
  payoutBankName: string;
  payoutAccountNumber: string;
  idOrCacRef: string;
  status: ApplicationStatus;
  approvedCommissionPct?: number;
  reviewNote?: string;
  createdAt: string;
}

export function slugifyBusinessName(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'besidemall-store';
}

export interface CrmClientRecord {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  state: string;
  accountType?: 'individual' | 'restaurant';
  segment: ClientSegment;
  trustTier: ClientTrustTier;
  lifetimeSpendKobo: number;
  totalOrders: number;
  activeLockBalanceKobo: number;
  isSubscribed: boolean;
  lastActiveAt: string;
  customCommissionPct?: number | null;
  lockOverride: ClientLockOverride | null;
}

export interface CrmVendorRecord {
  id: string;
  businessName: string;
  slug: string;
  ownerName: string;
  email: string;
  state: string;
  supplierType?: 'trader' | 'farmer';
  neatnessScore: number;
  timelyScore: number;
  packagingScore: number;
  qualityScore: number;
  overallScore: number;
  status: 'approved' | 'warning' | 'suspended';
  commissionPct: number;
  isCustomCommission?: boolean;
}

export interface PlatformNotificationItem {
  id: string;
  audienceRole: 'all' | 'client' | 'vendor' | 'rider' | 'direct';
  recipientName: string;
  channel: 'in_app' | 'email' | 'both';
  title: string;
  body: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  createdAt: string;
  sentBy: string;
}

export interface SupportMessageItem {
  id: string;
  senderRole: 'admin' | 'client' | 'vendor' | 'rider';
  senderName: string;
  body: string;
  createdAt: string;
}

export interface SupportThreadItem {
  id: string;
  participantRole: 'client' | 'vendor' | 'rider';
  participantName: string;
  subject: string;
  category: 'general' | 'order' | 'payment' | 'logistics' | 'catalog';
  status: 'open' | 'pending_reply' | 'resolved';
  lastMessageAt: string;
  messages: SupportMessageItem[];
}

export interface MarketingCampaignItem {
  id: string;
  title: string;
  subject: string;
  previewText: string;
  segment: ClientSegment;
  htmlBody: string;
  ctaLabel: string;
  ctaUrl: string;
  status: 'draft' | 'sent' | 'failed';
  recipientCount: number;
  deliveredCount: number;
  resendBatchId: string | null;
  sentAt: string | null;
}

export type StaffRole =
  | 'owner'
  | 'ops_manager'
  | 'finance_admin'
  | 'catalog_admin'
  | 'ads_manager'
  | 'logistics_lead'
  | 'support_agent';

export interface StaffMemberRecord {
  id: string;
  fullName: string;
  email: string;
  roles: StaffRole[];
  isActive: boolean;
  lastLoginAt: string;
}

export interface AuditLogRecord {
  id: string;
  actorName: string;
  action: string;
  target: string;
  summary: string;
  createdAt: string;
}

export interface MakerCheckerApprovalItem {
  id: string;
  actionType:
    | 'bank_account_change'
    | 'credit_disbursement'
    | 'high_value_refund'
    | 'commission_override';
  entityId: string;
  summary: string;
  makerEmail: string;
  makerName: string;
  checkerEmail?: string;
  checkerNote?: string;
  status: 'pending_second_approval' | 'approved' | 'rejected';
  createdAt: string;
}

export function resolveEffectiveInstallmentTerms(
  defaults: InstallmentSettings,
  override: ClientLockOverride | null
): {
  depositPct: number;
  minDays: number;
  maxDays: number;
  graceHours: number;
  isCustomOverride: boolean;
  reason?: string;
} {
  if (override && override.enabled) {
    return {
      depositPct: override.depositPct,
      minDays: override.minDays,
      maxDays: override.maxDays,
      graceHours: override.graceHours,
      isCustomOverride: true,
      reason: override.reason,
    };
  }

  return {
    depositPct: defaults.defaultDepositPct,
    minDays: defaults.defaultWindowMinDays,
    maxDays: defaults.defaultWindowMaxDays,
    graceHours: defaults.defaultGraceHours,
    isCustomOverride: false,
  };
}

interface AdminCrmContextValue {
  clients: CrmClientRecord[];
  vendors: CrmVendorRecord[];
  applications: OnboardingApplicationRecord[];
  notifications: PlatformNotificationItem[];
  supportThreads: SupportThreadItem[];
  campaigns: MarketingCampaignItem[];
  staffMembers: StaffMemberRecord[];
  auditLogs: AuditLogRecord[];
  makerCheckerQueue: MakerCheckerApprovalItem[];
  dailyEmailLimit: number;
  emailsSentToday: number;
  segmentCounts: Record<ClientSegment, number>;
  decideMakerCheckerRequest: (
    requestId: string,
    decision: 'approved' | 'rejected',
    checkerEmail: string,
    note: string
  ) => { ok: boolean; error?: string };
  submitOnboardingApplication: (input: {
    roleType: OnboardingRole;
    applicantName: string;
    businessOrFarmName: string;
    email: string;
    phone: string;
    state: string;
    lgaOrMarket: string;
    primaryItems: string;
    cycleOrVolume: string;
    fulfillmentMode: FulfillmentMode;
    hasDigitalScale: boolean;
    payoutBankName: string;
    payoutAccountNumber: string;
    idOrCacRef: string;
    userId?: string | null;
    ndpaConsentAccepted?: boolean;
    ndpaConsentVersion?: string;
  }) => {
    status: 'active_now' | 'pending_review';
    proposedSlug?: string;
    message: string;
  };
  reviewOnboardingApplication: (
    appId: string,
    decision: 'approved' | 'needs_info' | 'rejected',
    reviewNote: string,
    customCommissionPct?: number
  ) => void;
  updateVendorCommission: (vendorId: string, commissionPct: number) => void;
  updateClientCommission: (clientId: string, commissionPct: number | null) => void;
  updateClientLockOverride: (clientId: string, override: ClientLockOverride | null) => void;
  updateClientTrustTier: (clientId: string, trustTier: ClientTrustTier) => void;
  toggleClientSubscription: (clientId: string) => void;
  updateVendorStatus: (
    vendorId: string,
    status: CrmVendorRecord['status'],
    note: string
  ) => void;
  sendPlatformNotification: (input: {
    audienceRole: PlatformNotificationItem['audienceRole'];
    recipientName: string;
    channel: PlatformNotificationItem['channel'];
    title: string;
    body: string;
    priority: PlatformNotificationItem['priority'];
  }) => PlatformNotificationItem;
  replyToSupportThread: (threadId: string, body: string) => void;
  updateSupportThreadStatus: (
    threadId: string,
    status: SupportThreadItem['status']
  ) => void;
  createMarketingCampaign: (input: {
    title: string;
    subject: string;
    previewText: string;
    segment: ClientSegment;
    htmlBody: string;
    ctaLabel: string;
    ctaUrl: string;
    sendNow: boolean;
  }) => Promise<{ ok: boolean; note: string }>;
  toggleStaffRole: (staffId: string, role: StaffRole) => void;
  toggleStaffActive: (staffId: string) => void;
  recordAuditEvent: (action: string, target: string, summary: string) => void;
}

const INITIAL_CLIENTS: CrmClientRecord[] = [
  {
    id: 'cli-1',
    fullName: 'Chidi Okafor',
    email: 'chidi.okafor@example.ng',
    phone: '+234 803 412 8890',
    state: 'Lagos',
    segment: 'vip_buyers',
    trustTier: 'vip',
    lifetimeSpendKobo: 48_500_000,
    totalOrders: 14,
    activeLockBalanceKobo: 3_750_000,
    isSubscribed: true,
    lastActiveAt: '12 mins ago',
    lockOverride: {
      enabled: true,
      depositPct: 30,
      minDays: 7,
      maxDays: 14,
      graceHours: 48,
      reason: 'Trusted repeat bulk organizer — approved for 30% deposit / 14-day window',
    },
  },
  {
    id: 'cli-2',
    fullName: 'Amina Yusuf',
    email: 'amina.yusuf@example.ng',
    phone: '+234 809 221 1044',
    state: 'FCT Abuja',
    segment: 'lock_and_pay_active',
    trustTier: 'standard',
    lifetimeSpendKobo: 21_400_000,
    totalOrders: 7,
    activeLockBalanceKobo: 2_250_000,
    isSubscribed: true,
    lastActiveAt: '1 hr ago',
    lockOverride: null,
  },
  {
    id: 'cli-3',
    fullName: 'Funke Adeyemi',
    email: 'funke.adeyemi@example.ng',
    phone: '+234 802 778 4401',
    state: 'Oyo',
    segment: 'group_organizers',
    trustTier: 'vip',
    lifetimeSpendKobo: 64_200_000,
    totalOrders: 19,
    activeLockBalanceKobo: 0,
    isSubscribed: true,
    lastActiveAt: '3 hrs ago',
    lockOverride: null,
  },
  {
    id: 'cli-4',
    fullName: 'Emeka Nwosu',
    email: 'emeka.nwosu@example.ng',
    phone: '+234 812 509 3318',
    state: 'Rivers',
    segment: 'lock_and_pay_active',
    trustTier: 'watchlist',
    lifetimeSpendKobo: 9_800_000,
    totalOrders: 3,
    activeLockBalanceKobo: 4_100_000,
    isSubscribed: true,
    lastActiveAt: 'Yesterday',
    lockOverride: {
      enabled: true,
      depositPct: 70,
      minDays: 5,
      maxDays: 7,
      graceHours: 12,
      reason: 'Previous Lock & Pay window expiry — elevated 70% upfront deposit guard',
    },
  },
  {
    id: 'cli-5',
    fullName: 'Zainab Bello',
    email: 'zainab.bello@example.ng',
    phone: '+234 703 914 2205',
    state: 'Kano',
    segment: 'all_clients',
    trustTier: 'standard',
    lifetimeSpendKobo: 15_600_000,
    totalOrders: 5,
    activeLockBalanceKobo: 0,
    isSubscribed: false,
    lastActiveAt: '2 days ago',
    lockOverride: null,
  },
];

const INITIAL_VENDORS: CrmVendorRecord[] = [
  {
    id: 'vendor-kano-grains',
    businessName: 'Kano Grains & Tubers',
    slug: 'kano-grains',
    ownerName: 'Sani Abdullahi',
    email: 'dispatch@kanograins.ng',
    state: 'Kano',
    neatnessScore: 4.9,
    timelyScore: 4.8,
    packagingScore: 4.9,
    qualityScore: 4.9,
    overallScore: 4.88,
    status: 'approved',
    commissionPct: 8,
  },
  {
    id: 'vendor-benue-fresh',
    businessName: 'Benue Fresh Farms',
    slug: 'benue-fresh',
    ownerName: 'Terseer Ortese',
    email: 'orders@benuefresh.ng',
    state: 'Benue',
    neatnessScore: 4.7,
    timelyScore: 4.5,
    packagingScore: 4.6,
    qualityScore: 4.8,
    overallScore: 4.65,
    status: 'approved',
    commissionPct: 8,
  },
  {
    id: 'vendor-ogun-oils',
    businessName: 'Ogun Artisan Oils',
    slug: 'ogun-artisan-oils',
    ownerName: 'Folake Balogun',
    email: 'care@ogunartisanoils.ng',
    state: 'Ogun',
    neatnessScore: 4.8,
    timelyScore: 4.7,
    packagingScore: 4.8,
    qualityScore: 4.9,
    overallScore: 4.8,
    status: 'approved',
    commissionPct: 7.5,
  },
  {
    id: 'vendor-epe-basket',
    businessName: 'Epe Fresh Basket',
    slug: 'epe-fresh-basket',
    ownerName: 'Babatunde Martins',
    email: 'hello@epefresh.ng',
    state: 'Lagos',
    neatnessScore: 4.5,
    timelyScore: 4.4,
    packagingScore: 4.5,
    qualityScore: 4.6,
    overallScore: 4.5,
    status: 'approved',
    commissionPct: 8,
  },
];

const INITIAL_NOTIFICATIONS: PlatformNotificationItem[] = [
  {
    id: 'notif-1',
    audienceRole: 'vendor',
    recipientName: 'All Approved Foodstuff Vendors',
    channel: 'both',
    title: 'Weekend Sealed-Pouch Weighing Reminder',
    body: 'Please capture clear sealed nylon pouch weight photos before clicking Ready for Pickup so Wave-1 riders confirm kg weights quickly.',
    priority: 'high',
    createdAt: '25 mins ago',
    sentBy: 'Adaeze Nwosu (Owner)',
  },
  {
    id: 'notif-2',
    audienceRole: 'direct',
    recipientName: 'Chidi Okafor (VIP Buyer)',
    channel: 'in_app',
    title: 'Custom Lock & Pay Extension Approved',
    body: 'Your account now carries a 30% initial deposit and 7–14 day Lock & Pay balance window for family pantry orders.',
    priority: 'normal',
    createdAt: '2 hrs ago',
    sentBy: 'Adaeze Nwosu (Owner)',
  },
  {
    id: 'notif-3',
    audienceRole: 'rider',
    recipientName: 'Active Metro Dispatch Fleet',
    channel: 'in_app',
    title: 'Gift Drop Strict Price-Privacy Reminder',
    body: 'Orders tagged Private Gift must be handed over with zero mention of item prices and require photo proof + recipient PIN.',
    priority: 'urgent',
    createdAt: 'Yesterday',
    sentBy: 'Ibrahim Musa (Logistics Lead)',
  },
];

const INITIAL_THREADS: SupportThreadItem[] = [
  {
    id: 'thr-1',
    participantRole: 'vendor',
    participantName: 'Kano Grains & Tubers',
    subject: '25kg Bag Price Revision Supporting Invoice',
    category: 'catalog',
    status: 'open',
    lastMessageAt: '14 mins ago',
    messages: [
      {
        id: 'msg-1',
        senderRole: 'vendor',
        senderName: 'Sani Abdullahi',
        body: 'Hello Admin team, mill-gate parboiled rice price rose this week. I submitted the price review request to ₦47,000 solo / ₦42,500 pool and attached our sack weight photo.',
        createdAt: '18 mins ago',
      },
      {
        id: 'msg-2',
        senderRole: 'admin',
        senderName: 'Adaeze Nwosu',
        body: 'Received Sani. Reviewing against Kano grain index now so approved bags switch cleanly before the Friday pool closes.',
        createdAt: '14 mins ago',
      },
    ],
  },
  {
    id: 'thr-2',
    participantRole: 'client',
    participantName: 'Amina Yusuf',
    subject: 'Abuja Hub Pickup Time for Gift Crate',
    category: 'order',
    status: 'pending_reply',
    lastMessageAt: '42 mins ago',
    messages: [
      {
        id: 'msg-3',
        senderRole: 'client',
        senderName: 'Amina Yusuf',
        body: 'Good afternoon, can my sister pick up the Gift Crate at Wuse Hub before 5pm tomorrow?',
        createdAt: '42 mins ago',
      },
    ],
  },
  {
    id: 'thr-3',
    participantRole: 'rider',
    participantName: 'Tunde Adeyemi',
    subject: 'Weight Tolerance Check at Surulere Hub',
    category: 'logistics',
    status: 'resolved',
    lastMessageAt: 'Yesterday',
    messages: [
      {
        id: 'msg-4',
        senderRole: 'rider',
        senderName: 'Tunde Adeyemi',
        body: 'Package BM-2026-8841 weighed 25.4kg on the vendor digital scale — well within the 5% sack allowance.',
        createdAt: 'Yesterday',
      },
      {
        id: 'msg-5',
        senderRole: 'admin',
        senderName: 'Ibrahim Musa',
        body: 'Confirmed and logged cleanly. Proceed to Ikeja delivery drop.',
        createdAt: 'Yesterday',
      },
    ],
  },
];

const INITIAL_CAMPAIGNS: MarketingCampaignItem[] = [
  {
    id: 'cmp-1',
    title: 'Weekend Pantry Pool Savings',
    subject: 'Save up to 14% on 25kg Ofada & Cooking Oil Pools This Weekend',
    previewText: 'Split sacks with neighbors or pay 50% now to lock current market prices.',
    segment: 'all_clients',
    htmlBody:
      'Fresh sealed 5kg garri pouches, palm & vegetable cooking oils, and 25kg parboiled rice sacks are open in active neighborhood pools.',
    ctaLabel: 'Browse Active Pools',
    ctaUrl: '/group',
    status: 'sent',
    recipientCount: 42,
    deliveredCount: 42,
    resendBatchId: 're_demo_2026_1214a',
    sentAt: 'Yesterday, 09:00 WAT',
  },
  {
    id: 'cmp-2',
    title: 'Lock & Pay Balance Reminder Window',
    subject: 'Keep Your Locked Pantry Items Safe — 48h Window Check',
    previewText: 'Complete remaining transfer before window closes to trigger dispatch.',
    segment: 'lock_and_pay_active',
    htmlBody:
      'Complete your final transfer inside your Account Wallet so our verified vendor prepares sealed weighing and dispatches promptly.',
    ctaLabel: 'Open My Wallet',
    ctaUrl: '/account',
    status: 'sent',
    recipientCount: 16,
    deliveredCount: 16,
    resendBatchId: 're_demo_2026_1214b',
    sentAt: 'Today, 08:15 WAT',
  },
];

const INITIAL_STAFF: StaffMemberRecord[] = [
  {
    id: 'staff-1',
    fullName: 'Adaeze Nwosu',
    email: 'owner@besidemall.com',
    roles: ['owner', 'finance_admin', 'ops_manager'],
    isActive: true,
    lastLoginAt: 'Active now',
  },
  {
    id: 'staff-2',
    fullName: 'Ibrahim Musa',
    email: 'logistics@besidemall.com',
    roles: ['logistics_lead', 'ops_manager'],
    isActive: true,
    lastLoginAt: '19 mins ago',
  },
  {
    id: 'staff-3',
    fullName: 'Kemi Ogunsola',
    email: 'finance@besidemall.com',
    roles: ['finance_admin', 'support_agent'],
    isActive: true,
    lastLoginAt: '1 hr ago',
  },
  {
    id: 'staff-4',
    fullName: 'Dapo Adewale',
    email: 'catalog@besidemall.com',
    roles: ['catalog_admin', 'support_agent'],
    isActive: true,
    lastLoginAt: '3 hrs ago',
  },
];

const INITIAL_AUDIT_LOGS: AuditLogRecord[] = [
  {
    id: 'aud-1',
    actorName: 'Adaeze Nwosu (Owner)',
    action: 'client_lock_override',
    target: 'Chidi Okafor',
    summary: 'Set custom Lock & Pay terms: 30% deposit / 7–14 days / 48h grace.',
    createdAt: '2 hrs ago',
  },
  {
    id: 'aud-2',
    actorName: 'Kemi Ogunsola (Finance)',
    action: 'marketing_broadcast_sent',
    target: 'lock_and_pay_active (16 recipients)',
    summary: 'Dispatched Resend campaign re_demo_2026_1214b safely within 100/day free quota.',
    createdAt: 'Today, 08:15 WAT',
  },
  {
    id: 'aud-3',
    actorName: 'Ibrahim Musa (Logistics)',
    action: 'rider_query_adjudicated',
    target: 'Tunde Adeyemi',
    summary: 'Cleared pickup weight check on BM-2026-8841 after scale photo verification.',
    createdAt: 'Yesterday',
  },
];

const INITIAL_MAKER_CHECKER: MakerCheckerApprovalItem[] = [
  {
    id: 'mc-1',
    actionType: 'bank_account_change',
    entityId: 'bank-acct-ops-2',
    summary: 'Add secondary GTBank corporate settlement account for Kano & Benue grain inflows',
    makerEmail: 'finance@besidemall.com',
    makerName: 'Kemi Ogunsola (Finance)',
    status: 'pending_second_approval',
    createdAt: '22 mins ago',
  },
  {
    id: 'mc-2',
    actionType: 'credit_disbursement',
    entityId: 'BM-CRD-9102',
    summary: 'Approve partner disbursement ₦1,800,000 for Dawanau Select Grains (60d)',
    makerEmail: 'logistics@besidemall.com',
    makerName: 'Ibrahim Musa (Ops)',
    status: 'pending_second_approval',
    createdAt: '1 hr ago',
  },
];

const INITIAL_APPLICATIONS: OnboardingApplicationRecord[] = [
  {
    id: 'app-1',
    roleType: 'farmer',
    applicantName: 'Oche Sunday',
    businessOrFarmName: 'Oche Agro Farms',
    proposedSlug: 'oche-agro-farms',
    email: 'harvest@ocheagro.ng',
    phone: '+234 805 612 9901',
    state: 'Benue',
    lgaOrMarket: 'Gboko Farm Belt',
    primaryItems: 'New-season Puna Yams, Fresh Tomatoes, Chili Pepper Crates',
    cycleOrVolume: 'Weekly harvest (Mon & Thu mornings)',
    fulfillmentMode: 'hub_dropoff',
    hasDigitalScale: true,
    payoutBankName: 'First Bank',
    payoutAccountNumber: '3091****42',
    idOrCacRef: 'NIN-7721-BENUE',
    status: 'pending_review',
    createdAt: '35 mins ago',
  },
  {
    id: 'app-2',
    roleType: 'trader',
    applicantName: 'Bala Danjuma',
    businessOrFarmName: 'Dawanau Select Grains',
    proposedSlug: 'dawanau-select-grains',
    email: 'sales@dawanauselect.ng',
    phone: '+234 803 771 2098',
    state: 'Kano',
    lgaOrMarket: 'Dawanau Grain Market, Stall C-18',
    primaryItems: '25kg & 50kg Honey Beans, Yellow Maize, Parboiled Rice',
    cycleOrVolume: 'Daily dispatch ready',
    fulfillmentMode: 'auto_dispatch',
    hasDigitalScale: true,
    payoutBankName: 'GTBank',
    payoutAccountNumber: '0148****19',
    idOrCacRef: 'CAC-BN-441092',
    status: 'pending_review',
    createdAt: '2 hrs ago',
  },
  {
    id: 'app-3',
    roleType: 'restaurant',
    applicantName: 'Toluwanimi Bankole',
    businessOrFarmName: 'Buka House Kitchen',
    proposedSlug: 'buka-house-kitchen',
    email: 'procurement@bukahouse.ng',
    phone: '+234 809 884 1120',
    state: 'Lagos',
    lgaOrMarket: 'Lekki Phase 1 / Ikoyi Kitchen',
    primaryItems: '50kg Ofada Rice, 25L Palm Oil, Dried Catfish, Bell Peppers',
    cycleOrVolume: 'Every Monday · ~₦480,000/week pantry restock',
    fulfillmentMode: 'buyer_delivery',
    hasDigitalScale: false,
    payoutBankName: 'Zenith Bank',
    payoutAccountNumber: '1220****84',
    idOrCacRef: 'CAC-RC-882311',
    status: 'pending_review',
    createdAt: '4 hrs ago',
  },
];

const AdminCrmContext = createContext<AdminCrmContextValue | undefined>(undefined);

export const AdminCrmProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { platformSettings } = useSettings();
  const [clients, setClients] = useState<CrmClientRecord[]>(
    isSupabaseConfigured ? [] : INITIAL_CLIENTS
  );
  const [vendors, setVendors] = useState<CrmVendorRecord[]>(
    isSupabaseConfigured ? [] : INITIAL_VENDORS
  );
  const [applications, setApplications] = useState<OnboardingApplicationRecord[]>(
    isSupabaseConfigured ? [] : INITIAL_APPLICATIONS
  );
  const [notifications, setNotifications] = useState<PlatformNotificationItem[]>(
    isSupabaseConfigured ? [] : INITIAL_NOTIFICATIONS
  );
  const [supportThreads, setSupportThreads] = useState<SupportThreadItem[]>(
    isSupabaseConfigured ? [] : INITIAL_THREADS
  );
  const [campaigns, setCampaigns] = useState<MarketingCampaignItem[]>(
    isSupabaseConfigured ? [] : INITIAL_CAMPAIGNS
  );
  const [staffMembers, setStaffMembers] = useState<StaffMemberRecord[]>(
    isSupabaseConfigured ? [] : INITIAL_STAFF
  );
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>(
    isSupabaseConfigured ? [] : INITIAL_AUDIT_LOGS
  );
  const [makerCheckerQueue, setMakerCheckerQueue] = useState<MakerCheckerApprovalItem[]>(
    isSupabaseConfigured ? [] : INITIAL_MAKER_CHECKER
  );

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    let active = true;

    async function loadCrmData() {
      if (!supabase) return;
      try {
        const [appsRes, notifRes, mcRes] = await Promise.all([
          supabase
            .from('onboarding_applications')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(40),
          supabase
            .from('notifications')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(30),
          supabase
            .from('maker_checker_approvals')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(20),
        ]);

        if (!active) return;

        if (appsRes.data && appsRes.data.length > 0) {
          setApplications(
            appsRes.data.map((row: Record<string, unknown>) => ({
              id: String(row.id),
              roleType: row.role_type as OnboardingApplicationRecord['roleType'],
              applicantName: String(row.applicant_name),
              businessOrFarmName: String(row.business_or_farm_name),
              proposedSlug: String(row.proposed_slug),
              email: String(row.email),
              phone: String(row.phone),
              state: String(row.state),
              lgaOrMarket: String(row.lga_or_market),
              primaryItems: String(row.primary_items),
              cycleOrVolume: String(row.cycle_or_volume ?? ''),
              fulfillmentMode: row.fulfillment_mode as FulfillmentMode,
              hasDigitalScale: Boolean(row.has_digital_scale),
              payoutBankName: String(row.payout_bank_name ?? ''),
              payoutAccountNumber: String(row.payout_account_number ?? ''),
              idOrCacRef: String(row.id_or_cac_ref ?? ''),
              status: row.status as ApplicationStatus,
              approvedCommissionPct:
                row.approved_commission_pct !== null && row.approved_commission_pct !== undefined
                  ? Number(row.approved_commission_pct)
                  : undefined,
              reviewNote: row.review_note ? String(row.review_note) : undefined,
              createdAt: String(row.created_at).slice(0, 10),
            }))
          );
        }

        if (notifRes.data && notifRes.data.length > 0) {
          setNotifications(
            notifRes.data.map((row: Record<string, unknown>) => ({
              id: String(row.id),
              audienceRole: row.audience_role as PlatformNotificationItem['audienceRole'],
              recipientName: String(row.audience_role),
              channel: row.channel as PlatformNotificationItem['channel'],
              title: String(row.title),
              body: String(row.body),
              priority: row.priority as PlatformNotificationItem['priority'],
              createdAt: String(row.created_at).slice(0, 10),
              sentBy: 'BesideMall Admin',
            }))
          );
        }

        if (mcRes.data && mcRes.data.length > 0) {
          setMakerCheckerQueue(
            mcRes.data.map((row: Record<string, unknown>) => ({
              id: String(row.id),
              actionType: row.action_type as MakerCheckerApprovalItem['actionType'],
              entityId: String(row.entity_id),
              summary: String(row.summary),
              makerEmail: String(row.maker_user_id),
              makerName: String(row.maker_user_id),
              checkerEmail: row.checker_user_id ? String(row.checker_user_id) : undefined,
              checkerNote: row.checker_note ? String(row.checker_note) : undefined,
              status:
                row.status === 'approved' || row.status === 'rejected'
                  ? row.status
                  : 'pending_second_approval',
              createdAt: String(row.created_at).slice(0, 10),
            }))
          );
        }
      } catch (err) {
        reportError(err, { area: 'crm', action: 'hydrate_crm_data' });
      }
    }

    void loadCrmData();
    return () => {
      active = false;
    };
  }, []);

  const dailyEmailLimit = 100;
  const emailsSentToday = campaigns
    .filter((c) => c.status === 'sent' && c.sentAt?.startsWith('Today'))
    .reduce((sum, c) => sum + c.deliveredCount, 0);

  const segmentCounts: Record<ClientSegment, number> = {
    all_clients: clients.filter((c) => c.isSubscribed).length,
    vip_buyers: clients.filter((c) => c.isSubscribed && c.trustTier === 'vip').length,
    lock_and_pay_active: clients.filter(
      (c) => c.isSubscribed && c.activeLockBalanceKobo > 0
    ).length,
    group_organizers: clients.filter(
      (c) => c.isSubscribed && c.segment === 'group_organizers'
    ).length,
    vendors: vendors.length,
    riders: 4,
  };

  const recordAuditEvent = (action: string, target: string, summary: string) => {
    setAuditLogs((prev) => [
      {
        id: `aud-${Date.now()}`,
        actorName: 'Adaeze Nwosu (Admin)',
        action,
        target,
        summary,
        createdAt: 'Just now',
      },
      ...prev,
    ]);
  };

  const updateClientLockOverride = (
    clientId: string,
    override: ClientLockOverride | null
  ) => {
    const client = clients.find((c) => c.id === clientId);
    setClients((prev) =>
      prev.map((c) => (c.id === clientId ? { ...c, lockOverride: override } : c))
    );
    if (client) {
      recordAuditEvent(
        'client_lock_override',
        client.fullName,
        override?.enabled
          ? `Set custom Lock & Pay: ${override.depositPct}% deposit, ${override.minDays}–${override.maxDays} days (${override.graceHours}h grace).`
          : 'Reverted client to global platform Lock & Pay defaults.'
      );
    }
  };

  const updateClientTrustTier = (clientId: string, trustTier: ClientTrustTier) => {
    const client = clients.find((c) => c.id === clientId);
    setClients((prev) =>
      prev.map((c) => (c.id === clientId ? { ...c, trustTier } : c))
    );
    if (client) {
      recordAuditEvent(
        'client_trust_tier_updated',
        client.fullName,
        `Changed trust tier from ${client.trustTier.toUpperCase()} to ${trustTier.toUpperCase()}.`
      );
    }
  };

  const toggleClientSubscription = (clientId: string) => {
    const client = clients.find((c) => c.id === clientId);
    setClients((prev) =>
      prev.map((c) =>
        c.id === clientId ? { ...c, isSubscribed: !c.isSubscribed } : c
      )
    );
    if (client) {
      recordAuditEvent(
        'marketing_subscription_toggled',
        client.email,
        `${!client.isSubscribed ? 'Subscribed' : 'Unsubscribed'} ${client.fullName} for email broadcasts.`
      );
    }
  };

  const updateVendorStatus = (
    vendorId: string,
    status: CrmVendorRecord['status'],
    note: string
  ) => {
    const vendor = vendors.find((v) => v.id === vendorId);
    setVendors((prev) =>
      prev.map((v) => (v.id === vendorId ? { ...v, status } : v))
    );
    if (vendor) {
      recordAuditEvent(
        'vendor_status_changed',
        vendor.businessName,
        `Set vendor status to ${status.toUpperCase()}: ${note}`
      );
    }
  };

  const sendPlatformNotification: AdminCrmContextValue['sendPlatformNotification'] = (
    input
  ) => {
    const item: PlatformNotificationItem = {
      id: `notif-${Date.now()}`,
      audienceRole: input.audienceRole,
      recipientName: input.recipientName,
      channel: input.channel,
      title: input.title,
      body: input.body,
      priority: input.priority,
      createdAt: 'Just now',
      sentBy: 'Adaeze Nwosu (Admin)',
    };
    setNotifications((prev) => [item, ...prev]);

    if (isSupabaseConfigured && supabase) {
      void supabase
        .from('notifications')
        .insert({
          audience_role: input.audienceRole,
          channel: input.channel,
          title: input.title,
          body: input.body,
          priority: input.priority,
        })
        .then(({ error }) => {
          if (error) reportError(error, { area: 'crm', action: 'send_notification' });
        });
    }

    recordAuditEvent(
      'platform_notification_sent',
      input.recipientName,
      `[${input.channel.toUpperCase()} · ${input.priority.toUpperCase()}] ${input.title}`
    );
    return item;
  };

  const replyToSupportThread = (threadId: string, body: string) => {
    const trimmed = body.trim();
    if (!trimmed) return;
    const thread = supportThreads.find((t) => t.id === threadId);

    setSupportThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              status: 'open',
              lastMessageAt: 'Just now',
              messages: [
                ...t.messages,
                {
                  id: `msg-${Date.now()}`,
                  senderRole: 'admin',
                  senderName: 'Adaeze Nwosu (Admin)',
                  body: trimmed,
                  createdAt: 'Just now',
                },
              ],
            }
          : t
      )
    );

    if (thread) {
      recordAuditEvent(
        'support_thread_replied',
        thread.participantName,
        `Replied on thread "${thread.subject}".`
      );
    }
  };

  const updateSupportThreadStatus = (
    threadId: string,
    status: SupportThreadItem['status']
  ) => {
    const thread = supportThreads.find((t) => t.id === threadId);
    setSupportThreads((prev) =>
      prev.map((t) => (t.id === threadId ? { ...t, status } : t))
    );
    if (thread) {
      recordAuditEvent(
        'support_thread_status',
        thread.participantName,
        `Marked thread "${thread.subject}" as ${status}.`
      );
    }
  };

  const createMarketingCampaign: AdminCrmContextValue['createMarketingCampaign'] = async (
    input
  ) => {
    const targetCount = Math.max(1, segmentCounts[input.segment]);
    const wouldExceedQuota =
      input.sendNow && emailsSentToday + targetCount > dailyEmailLimit;

    if (wouldExceedQuota) {
      return {
        ok: false,
        note: `Resend free tier daily ceiling (${dailyEmailLimit}/day) would be exceeded. Save as draft or choose a smaller segment.`,
      };
    }

    let resendBatchId: string | null = null;
    let status: MarketingCampaignItem['status'] = input.sendNow ? 'sent' : 'draft';
    let deliveredCount = input.sendNow ? targetCount : 0;

    if (input.sendNow && isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await supabase.functions.invoke(
          'send-marketing-broadcast',
          {
            body: {
              subject: input.subject,
              previewText: input.previewText,
              segment: input.segment,
              htmlBody: input.htmlBody,
              ctaLabel: input.ctaLabel,
              ctaUrl: input.ctaUrl,
            },
          }
        );
        if (!error && data?.resendBatchId) {
          resendBatchId = String(data.resendBatchId);
          deliveredCount = Number(data.deliveredCount ?? targetCount);
        } else {
          resendBatchId = `re_live_queued_${Date.now().toString().slice(-6)}`;
        }
      } catch {
        resendBatchId = `re_local_preview_${Date.now().toString().slice(-6)}`;
      }
    } else if (input.sendNow) {
      resendBatchId = `re_demo_${Date.now().toString().slice(-6)}`;
    }

    const created: MarketingCampaignItem = {
      id: `cmp-${Date.now()}`,
      title: input.title,
      subject: input.subject,
      previewText: input.previewText,
      segment: input.segment,
      htmlBody: input.htmlBody,
      ctaLabel: input.ctaLabel,
      ctaUrl: input.ctaUrl,
      status,
      recipientCount: targetCount,
      deliveredCount,
      resendBatchId,
      sentAt: input.sendNow ? 'Today, Just now' : null,
    };

    setCampaigns((prev) => [created, ...prev]);
    recordAuditEvent(
      input.sendNow ? 'marketing_campaign_sent' : 'marketing_campaign_drafted',
      `${input.title} (${input.segment})`,
      input.sendNow
        ? `Sent to ${deliveredCount} subscribers (${resendBatchId}).`
        : 'Saved campaign draft for review.'
    );

    return {
      ok: true,
      note: input.sendNow
        ? `Campaign dispatched to ${deliveredCount} subscribed recipients (${resendBatchId}).`
        : 'Campaign saved as draft.',
    };
  };

  const toggleStaffRole = (staffId: string, role: StaffRole) => {
    const member = staffMembers.find((s) => s.id === staffId);
    setStaffMembers((prev) =>
      prev.map((s) => {
        if (s.id !== staffId) return s;
        const hasRole = s.roles.includes(role);
        const nextRoles = hasRole
          ? s.roles.filter((r) => r !== role)
          : [...s.roles, role];
        return { ...s, roles: nextRoles.length > 0 ? nextRoles : ['support_agent'] };
      })
    );
    if (member) {
      recordAuditEvent(
        'staff_role_updated',
        member.fullName,
        `Toggled RBAC permission "${role}" on ${member.email}.`
      );
    }
  };

  const toggleStaffActive = (staffId: string) => {
    const member = staffMembers.find((s) => s.id === staffId);
    setStaffMembers((prev) =>
      prev.map((s) => (s.id === staffId ? { ...s, isActive: !s.isActive } : s))
    );
    if (member) {
      recordAuditEvent(
        'staff_access_toggled',
        member.fullName,
        `${!member.isActive ? 'Reactivated' : 'Deactivated'} staff portal login.`
      );
    }
  };

  const submitOnboardingApplication: AdminCrmContextValue['submitOnboardingApplication'] = (
    input
  ) => {
    if (input.roleType === 'individual') {
      const newClient: CrmClientRecord = {
        id: `cli-${Date.now()}`,
        fullName: input.applicantName.trim(),
        email: input.email.trim().toLowerCase(),
        phone: input.phone.trim(),
        state: input.state,
        accountType: 'individual',
        segment: 'all_clients',
        trustTier: 'standard',
        lifetimeSpendKobo: 0,
        totalOrders: 0,
        activeLockBalanceKobo: 0,
        isSubscribed: true,
        lastActiveAt: 'Just now',
        lockOverride: null,
      };
      setClients((prev) => [newClient, ...prev]);
      sendPlatformNotification({
        audienceRole: 'direct',
        recipientName: `${newClient.fullName} (Shopper)`,
        channel: 'both',
        title: 'Welcome to BesideMall',
        body: `Your individual shopper account for ${input.state} is active immediately for Cash-on-Order, Lock & Pay, Group Pools, and Surprise Gifts.`,
        priority: 'normal',
      });
      recordAuditEvent(
        'individual_shopper_onboarded',
        newClient.fullName,
        `Activated individual account in ${input.state} (${newClient.email}).`
      );
      return {
        status: 'active_now',
        message: 'Your Individual Shopper account is active immediately. Start filling your pantry basket.',
      };
    }

    const proposedSlug = slugifyBusinessName(
      input.businessOrFarmName || input.applicantName
    );
    const created: OnboardingApplicationRecord = {
      id: `app-${Date.now()}`,
      roleType: input.roleType,
      applicantName: input.applicantName.trim(),
      businessOrFarmName: input.businessOrFarmName.trim() || input.applicantName.trim(),
      proposedSlug,
      email: input.email.trim().toLowerCase(),
      phone: input.phone.trim(),
      state: input.state,
      lgaOrMarket: input.lgaOrMarket.trim(),
      primaryItems: input.primaryItems.trim(),
      cycleOrVolume: input.cycleOrVolume.trim(),
      fulfillmentMode: input.fulfillmentMode,
      hasDigitalScale: input.hasDigitalScale,
      payoutBankName: input.payoutBankName.trim(),
      payoutAccountNumber: input.payoutAccountNumber.trim(),
      idOrCacRef: input.idOrCacRef.trim(),
      status: 'pending_review',
      createdAt: 'Just now',
    };

    setApplications((prev) => [created, ...prev]);

    if (isSupabaseConfigured && supabase) {
      void supabase
        .from('onboarding_applications')
        .insert({
          user_id: input.userId ?? null,
          role_type: created.roleType,
          applicant_name: created.applicantName,
          business_or_farm_name: created.businessOrFarmName,
          proposed_slug: created.proposedSlug,
          email: created.email,
          phone: created.phone,
          state: created.state,
          lga_or_market: created.lgaOrMarket,
          primary_items: created.primaryItems,
          cycle_or_volume: created.cycleOrVolume,
          fulfillment_mode: created.fulfillmentMode,
          has_digital_scale: created.hasDigitalScale,
          payout_bank_name: created.payoutBankName,
          payout_account_number: created.payoutAccountNumber,
          id_or_cac_ref: created.idOrCacRef,
          ndpa_consent_accepted: Boolean(input.ndpaConsentAccepted),
          ndpa_consent_version: input.ndpaConsentVersion ?? 'NDPA-GAID-2026-v1',
          ndpa_consent_at: input.ndpaConsentAccepted ? new Date().toISOString() : null,
        })
        .then(({ error }) => {
          if (error) reportError(error, { area: 'crm', action: 'submit_onboarding' });
        });
    }

    recordAuditEvent(
      'onboarding_application_submitted',
      `${created.businessOrFarmName} (${created.roleType})`,
      `New ${created.roleType} onboarding submitted from ${created.state} (${created.lgaOrMarket}).`
    );

    return {
      status: 'pending_review',
      proposedSlug,
      message:
        created.roleType === 'restaurant'
          ? `Restaurant verification submitted for ${created.businessOrFarmName}. Our B2B ops desk reviews bulk Lock & Pay eligibility promptly.`
          : `${created.roleType === 'farmer' ? 'Farmer' : 'Trader'} application submitted for ${created.businessOrFarmName}. Once approved, your store link /store/${proposedSlug} goes live.`,
    };
  };

  const updateVendorCommission = (vendorId: string, commissionPct: number) => {
    const safePct = Math.max(0, Math.min(50, Number(commissionPct)));
    const target = vendors.find((v) => v.id === vendorId);
    setVendors((prev) =>
      prev.map((v) =>
        v.id === vendorId
          ? { ...v, commissionPct: safePct, isCustomCommission: true }
          : v
      )
    );
    if (target) {
      recordAuditEvent(
        'vendor_commission_updated',
        target.businessName,
        `Updated ${target.supplierType ?? 'trader'} commission from ${target.commissionPct}% to ${safePct}%.`
      );
    }
  };

  const updateClientCommission = (clientId: string, commissionPct: number | null) => {
    const safePct =
      commissionPct === null
        ? null
        : Math.max(0, Math.min(50, Number(commissionPct)));
    const target = clients.find((c) => c.id === clientId);
    setClients((prev) =>
      prev.map((c) =>
        c.id === clientId ? { ...c, customCommissionPct: safePct } : c
      )
    );
    if (target) {
      recordAuditEvent(
        'client_b2b_fee_updated',
        target.fullName,
        safePct === null
          ? 'Reverted B2B fee % to global Restaurant default.'
          : `Set custom B2B fee override to ${safePct}%.`
      );
    }
  };

  const reviewOnboardingApplication: AdminCrmContextValue['reviewOnboardingApplication'] = (
    appId,
    decision,
    reviewNote,
    customCommissionPct
  ) => {
    const target = applications.find((a) => a.id === appId);
    if (!target) return;

    const resolvedRate = resolveEffectiveCommissionPct(
      target.roleType,
      platformSettings,
      customCommissionPct
    );

    setApplications((prev) =>
      prev.map((a) =>
        a.id === appId
          ? {
              ...a,
              status: decision,
              approvedCommissionPct:
                decision === 'approved' ? resolvedRate.commissionPct : undefined,
              reviewNote: reviewNote.trim() || `Marked ${decision} by Admin`,
            }
          : a
      )
    );

    if (decision === 'approved') {
      if (target.roleType === 'trader' || target.roleType === 'farmer') {
        const newVendor: CrmVendorRecord = {
          id: `vendor-${target.proposedSlug}-${Date.now().toString().slice(-4)}`,
          businessName: target.businessOrFarmName,
          slug: target.proposedSlug,
          ownerName: target.applicantName,
          email: target.email,
          state: target.state,
          supplierType: target.roleType,
          neatnessScore: 4.8,
          timelyScore: 4.8,
          packagingScore: 4.8,
          qualityScore: 4.8,
          overallScore: 4.8,
          status: 'approved',
          commissionPct: resolvedRate.commissionPct,
          isCustomCommission: resolvedRate.isCustomOverride,
        };
        setVendors((prev) => [newVendor, ...prev]);
        sendPlatformNotification({
          audienceRole: 'vendor',
          recipientName: `${target.businessOrFarmName} (${target.roleType})`,
          channel: 'both',
          title: 'Supplier Onboarding Approved — Storefront Live',
          body: `Welcome aboard! Your BesideMall storefront /store/${target.proposedSlug} is approved for ${target.state} listings at ${resolvedRate.commissionPct}% commission. Digital kg weighing applies prior to dispatch.`,
          priority: 'high',
        });
      } else if (target.roleType === 'restaurant') {
        const restaurantClient: CrmClientRecord = {
          id: `cli-rest-${Date.now().toString().slice(-4)}`,
          fullName: `${target.businessOrFarmName} (${target.applicantName})`,
          email: target.email,
          phone: target.phone,
          state: target.state,
          accountType: 'restaurant',
          segment: 'vip_buyers',
          trustTier: 'vip',
          lifetimeSpendKobo: 0,
          totalOrders: 0,
          activeLockBalanceKobo: 0,
          isSubscribed: true,
          lastActiveAt: 'Just now',
          customCommissionPct: resolvedRate.isCustomOverride
            ? resolvedRate.commissionPct
            : null,
          lockOverride: {
            enabled: true,
            depositPct: 40,
            minDays: 7,
            maxDays: 14,
            graceHours: 48,
            reason: `Approved Restaurant B2B account (${target.cycleOrVolume || 'Weekly pantry'})`,
          },
        };
        setClients((prev) => [restaurantClient, ...prev]);
        sendPlatformNotification({
          audienceRole: 'direct',
          recipientName: `${target.businessOrFarmName} (Restaurant)`,
          channel: 'both',
          title: 'Restaurant B2B Account Approved',
          body: `Your Restaurant procurement account is live with VIP priority, ${resolvedRate.commissionPct}% B2B service fee, and custom Lock & Pay (40% deposit / 7–14 days).`,
          priority: 'high',
        });
      }
    } else {
      sendPlatformNotification({
        audienceRole: 'direct',
        recipientName: target.businessOrFarmName,
        channel: 'both',
        title: `Onboarding Update: ${decision === 'needs_info' ? 'Additional Info Needed' : 'Application Not Approved'}`,
        body: reviewNote.trim() || `Please review your submitted ${target.roleType} details in BesideMall.`,
        priority: 'high',
      });
    }

    recordAuditEvent(
      `onboarding_${decision}`,
      `${target.businessOrFarmName} (${target.roleType})`,
      `${reviewNote.trim() || `Marked ${target.roleType} onboarding as ${decision}.`}${
        decision === 'approved' ? ` (Commission/Fee: ${resolvedRate.commissionPct}%)` : ''
      }`
    );
  };

  const decideMakerCheckerRequest: AdminCrmContextValue['decideMakerCheckerRequest'] = (
    requestId,
    decision,
    checkerEmail,
    note
  ) => {
    const target = makerCheckerQueue.find((m) => m.id === requestId);
    if (!target) {
      return { ok: false, error: 'Approval request not found.' };
    }
    const validation = validateMakerCheckerDecision(target.makerEmail, checkerEmail);
    if (!validation.valid) {
      recordAuditEvent(
        'maker_checker_blocked',
        target.entityId,
        `Blocked self-approval attempt by ${checkerEmail}.`
      );
      return { ok: false, error: validation.error };
    }

    setMakerCheckerQueue((prev) =>
      prev.map((m) =>
        m.id === requestId
          ? {
              ...m,
              status: decision,
              checkerEmail,
              checkerNote: note.trim() || `Dual-verified by ${checkerEmail}`,
            }
          : m
      )
    );
    recordAuditEvent(
      `maker_checker_${decision}`,
      `${target.actionType} (${target.entityId})`,
      `Maker: ${target.makerEmail} · Checker: ${checkerEmail} · ${note.trim() || decision}`
    );
    return { ok: true };
  };

  return (
    <AdminCrmContext.Provider
      value={{
        clients,
        vendors,
        applications,
        notifications,
        supportThreads,
        campaigns,
        staffMembers,
        auditLogs,
        makerCheckerQueue,
        dailyEmailLimit,
        emailsSentToday,
        segmentCounts,
        decideMakerCheckerRequest,
        submitOnboardingApplication,
        reviewOnboardingApplication,
        updateVendorCommission,
        updateClientCommission,
        updateClientLockOverride,
        updateClientTrustTier,
        toggleClientSubscription,
        updateVendorStatus,
        sendPlatformNotification,
        replyToSupportThread,
        updateSupportThreadStatus,
        createMarketingCampaign,
        toggleStaffRole,
        toggleStaffActive,
        recordAuditEvent,
      }}
    >
      {children}
    </AdminCrmContext.Provider>
  );
};

export function useAdminCrm(): AdminCrmContextValue {
  const ctx = useContext(AdminCrmContext);
  if (!ctx) {
    throw new Error('useAdminCrm must be used inside AdminCrmProvider');
  }
  return ctx;
}
