import React, { createContext, useContext, useState } from 'react';
import { selectRequiredVehicleType } from '../lib/money.ts';
import { isSupabaseConfigured } from '../lib/supabase.ts';
import { useSettings } from './SettingsContext.tsx';

export type OpsOrderStatus =
  | 'ready_for_prep'
  | 'ready_for_pickup'
  | 'rider_assigned'
  | 'in_transit'
  | 'delivered';

export interface OpsOrder {
  id: string;
  orderNumber: string;
  title: string;
  vendorId: string;
  vendorName: string;
  pickupAddress: string;
  destinationState: string;
  destinationSummary: string;
  isGiftDrop: boolean;
  hidePrices: boolean;
  orderedWeightGrams: number;
  measuredWeightGrams: number | null;
  weightVarianceFlagged: boolean;
  preDispatchPhotoUrl: string | null;
  shippingFeeKobo: number;
  status: OpsOrderStatus;
  dispatchWave: 'auto_wave_1' | 'auto_wave_2' | 'ops_escalated';
  assignedRiderId: string | null;
  assignedRiderName: string | null;
  assignedRiderPlate: string | null;
  pickupHandoverCode: string;
  deliveryPin: string;
  pickupCondition: 'intact' | 'minor_issue' | null;
  podPhotoName: string | null;
  vendorPrepMins: number;
  riderTransitMins: number;
}

export interface HandoffMessage {
  id: string;
  orderId: string;
  senderRole: 'vendor' | 'rider' | 'ops';
  senderName: string;
  body: string;
  createdAt: string;
}

export interface RiderProfileSummary {
  id: string;
  fullName: string;
  vehicleType: 'bike' | 'car' | 'van';
  plateNumber: string;
  zoneName: string;
  timelinessScore: number;
  handlingScore: number;
  etiquetteScore: number;
  podComplianceScore: number;
  firstAttemptScore: number;
  overallScore: number;
  isGiftEligible: boolean;
  activeStrikes: number;
  status: 'active' | 'paused_strikes' | 'suspended';
}

export type RiderQueryCategory =
  | 'late_delivery'
  | 'damaged_in_transit'
  | 'unprofessional_conduct'
  | 'gift_privacy_breach'
  | 'missing_pod'
  | 'unauthorized_fee_demand'
  | 'pickup_no_show';

export interface RiderQueryItem {
  id: string;
  agentId: string;
  agentName: string;
  orderNumber: string;
  category: RiderQueryCategory;
  source: 'ops_manual' | 'auto_system';
  summary: string;
  status: 'issued' | 'agent_responded' | 'resolved';
  agentResponse?: string;
  verdict?: 'cleared' | 'warning_strike' | 'fine_deducted' | 'suspended' | 'blacklisted';
  fineKobo: number;
  createdAt: string;
}

export type ReturnShippingPayer = 'vendor' | 'customer' | 'rider' | 'platform' | 'split';

export interface OrderDisputeItem {
  id: string;
  orderNumber: string;
  buyerName: string;
  reason: string;
  returnShippingKobo: number;
  refundKobo: number;
  faultParty: ReturnShippingPayer;
  returnShippingPayer: ReturnShippingPayer;
  status: 'open' | 'resolved';
  resolutionNote?: string;
}

interface OperationsContextValue {
  opsOrders: OpsOrder[];
  handoffMessages: HandoffMessage[];
  riders: RiderProfileSummary[];
  activeRider: RiderProfileSummary;
  riderQueries: RiderQueryItem[];
  disputes: OrderDisputeItem[];
  markOrderReadyForPickup: (
    orderId: string,
    photoUrl: string,
    measuredWeightGrams: number
  ) => void;
  acceptDispatchJob: (orderId: string) => { ok: boolean; error?: string };
  confirmVendorPickup: (
    orderId: string,
    pickupCode: string,
    condition: 'intact' | 'minor_issue'
  ) => { ok: boolean; error?: string };
  completeOrderDelivery: (
    orderId: string,
    deliveryPin: string,
    podPhotoName: string
  ) => { ok: boolean; error?: string };
  sendHandoffMessage: (
    orderId: string,
    senderRole: 'vendor' | 'rider' | 'ops',
    senderName: string,
    body: string
  ) => void;
  issueRiderQuery: (input: {
    agentId: string;
    orderNumber: string;
    category: RiderQueryCategory;
    summary: string;
  }) => void;
  submitRiderQueryResponse: (queryId: string, response: string) => void;
  adjudicateRiderQuery: (
    queryId: string,
    verdict: NonNullable<RiderQueryItem['verdict']>,
    fineKobo: number
  ) => void;
  resolveDispute: (
    disputeId: string,
    faultParty: ReturnShippingPayer,
    returnShippingPayer: ReturnShippingPayer,
    refundKobo: number,
    note: string
  ) => void;
}

const OperationsContext = createContext<OperationsContextValue | undefined>(undefined);

const INITIAL_RIDERS: RiderProfileSummary[] = [
  {
    id: 'rider-1',
    fullName: 'Tunde Adeyemi',
    vehicleType: 'van',
    plateNumber: 'LND-482XA',
    zoneName: 'Metro Hubs',
    timelinessScore: 4.8,
    handlingScore: 4.9,
    etiquetteScore: 4.9,
    podComplianceScore: 5.0,
    firstAttemptScore: 4.7,
    overallScore: 4.86,
    isGiftEligible: true,
    activeStrikes: 0,
    status: 'active',
  },
  {
    id: 'rider-2',
    fullName: 'Musa Ibrahim',
    vehicleType: 'bike',
    plateNumber: 'ABJ-119KD',
    zoneName: 'Metro Hubs',
    timelinessScore: 4.5,
    handlingScore: 4.6,
    etiquetteScore: 4.4,
    podComplianceScore: 4.7,
    firstAttemptScore: 4.5,
    overallScore: 4.54,
    isGiftEligible: true,
    activeStrikes: 1,
    status: 'active',
  },
];

const INITIAL_OPS_ORDERS: OpsOrder[] = [
  {
    id: 'ops-ord-1',
    orderNumber: 'BM-884210',
    title: 'Stone-Free Parboiled Local Rice (25 kg) - Buy Together Pool',
    vendorId: 'v-agrobridge',
    vendorName: 'AgroBridge Mills Abuja',
    pickupAddress: 'Plot 14 Milling Yard, Wuse II, Abuja',
    destinationState: 'Abuja (FCT)',
    destinationSummary: 'Gwarinpa Estate Gate 3 (Single Drop Pool)',
    isGiftDrop: false,
    hidePrices: false,
    orderedWeightGrams: 25_000,
    measuredWeightGrams: null,
    weightVarianceFlagged: false,
    preDispatchPhotoUrl: null,
    shippingFeeKobo: 250_000,
    status: 'ready_for_prep',
    dispatchWave: 'auto_wave_1',
    assignedRiderId: null,
    assignedRiderName: null,
    assignedRiderPlate: null,
    pickupHandoverCode: '4821',
    deliveryPin: '7390',
    pickupCondition: null,
    podPhotoName: null,
    vendorPrepMins: 28,
    riderTransitMins: 42,
  },
  {
    id: 'ops-ord-2',
    orderNumber: 'BM-884195',
    title: 'BesideMall Family Foodstuff Gift Box (12 kg)',
    vendorId: 'v-velvetbox',
    vendorName: 'Beside Pantry Curations',
    pickupAddress: '18 Admiralty Road, Lekki Phase 1, Lagos',
    destinationState: 'Lagos',
    destinationSummary: 'Victoria Island - Gift Recipient (Prices Hidden)',
    isGiftDrop: true,
    hidePrices: true,
    orderedWeightGrams: 12_000,
    measuredWeightGrams: 12_050,
    weightVarianceFlagged: false,
    preDispatchPhotoUrl: '/images/products/food-gift-box.svg',
    shippingFeeKobo: 550_000,
    status: 'ready_for_pickup',
    dispatchWave: 'auto_wave_1',
    assignedRiderId: null,
    assignedRiderName: null,
    assignedRiderPlate: null,
    pickupHandoverCode: '6104',
    deliveryPin: '2955',
    pickupCondition: null,
    podPhotoName: null,
    vendorPrepMins: 22,
    riderTransitMins: 35,
  },
];

const INITIAL_MESSAGES: HandoffMessage[] = [
  {
    id: 'msg-1',
    orderId: 'ops-ord-2',
    senderRole: 'vendor',
    senderName: 'Beside Pantry Curations',
    body: 'Gift box sealed with terracotta ribbon. Zero price slip inside. Ready at reception.',
    createdAt: '09:12',
  },
];

const INITIAL_QUERIES: RiderQueryItem[] = [
  {
    id: 'qry-1',
    agentId: 'rider-2',
    agentName: 'Musa Ibrahim',
    orderNumber: 'BM-883710',
    category: 'late_delivery',
    source: 'auto_system',
    summary: 'Delivered 55 minutes past Metro Zone SLA window without prior delay note.',
    status: 'issued',
    fineKobo: 0,
    createdAt: '2026-12-13',
  },
];

const INITIAL_DISPUTES: OrderDisputeItem[] = [
  {
    id: 'disp-1',
    orderNumber: 'BM-883504',
    buyerName: 'Seyi Ogunleye',
    reason: 'Wrong pack variant delivered (5 kg Garri instead of 10 kg Garri & Beans).',
    returnShippingKobo: 250_000,
    refundKobo: 2_800_000,
    faultParty: 'vendor',
    returnShippingPayer: 'vendor',
    status: 'open',
  },
];

export const OperationsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { platformSettings } = useSettings();
  const [opsOrders, setOpsOrders] = useState<OpsOrder[]>(
    isSupabaseConfigured ? [] : INITIAL_OPS_ORDERS
  );
  const [handoffMessages, setHandoffMessages] = useState<HandoffMessage[]>(
    isSupabaseConfigured ? [] : INITIAL_MESSAGES
  );
  const [riders, setRiders] = useState<RiderProfileSummary[]>(
    isSupabaseConfigured ? [] : INITIAL_RIDERS
  );
  const [riderQueries, setRiderQueries] = useState<RiderQueryItem[]>(
    isSupabaseConfigured ? [] : INITIAL_QUERIES
  );
  const [disputes, setDisputes] = useState<OrderDisputeItem[]>(
    isSupabaseConfigured ? [] : INITIAL_DISPUTES
  );

  const activeRider = riders[0];

  const markOrderReadyForPickup = (
    orderId: string,
    photoUrl: string,
    measuredWeightGrams: number
  ) => {
    setOpsOrders((prev) =>
      prev.map((o) => {
        if (o.id !== orderId) return o;
        const shortfallPct =
          ((o.orderedWeightGrams - measuredWeightGrams) / Math.max(1, o.orderedWeightGrams)) * 100;
        const flagged = shortfallPct > platformSettings.weightTolerancePct;
        return {
          ...o,
          preDispatchPhotoUrl: photoUrl,
          measuredWeightGrams,
          weightVarianceFlagged: flagged,
          status: 'ready_for_pickup',
          dispatchWave: 'auto_wave_1',
        };
      })
    );
  };

  const acceptDispatchJob = (orderId: string): { ok: boolean; error?: string } => {
    const order = opsOrders.find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'Order not found.' };
    if (order.status !== 'ready_for_pickup') {
      return { ok: false, error: 'Job already claimed or not broadcasting.' };
    }
    if (activeRider.status !== 'active') {
      return { ok: false, error: 'Your rider account is paused pending Ops review.' };
    }

    const requiredVehicle = selectRequiredVehicleType(
      order.orderedWeightGrams,
      platformSettings.maxBikeWeightKg
    );
    if (requiredVehicle === 'car_or_van' && activeRider.vehicleType === 'bike') {
      return {
        ok: false,
        error: `Exceeds ${platformSettings.maxBikeWeightKg} kg bike cap. Car or Van required.`,
      };
    }

    if (order.isGiftDrop && !activeRider.isGiftEligible) {
      return { ok: false, error: 'Gift-Ready rider qualification required.' };
    }

    setOpsOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? {
              ...o,
              status: 'rider_assigned',
              assignedRiderId: activeRider.id,
              assignedRiderName: activeRider.fullName,
              assignedRiderPlate: activeRider.plateNumber,
            }
          : o
      )
    );

    setHandoffMessages((prev) => [
      ...prev,
      {
        id: `msg-${Date.now()}`,
        orderId,
        senderRole: 'rider',
        senderName: activeRider.fullName,
        body: `Job accepted (${activeRider.plateNumber}). Heading to pickup location now.`,
        createdAt: new Date().toTimeString().slice(0, 5),
      },
    ]);

    return { ok: true };
  };

  const confirmVendorPickup = (
    orderId: string,
    pickupCode: string,
    condition: 'intact' | 'minor_issue'
  ): { ok: boolean; error?: string } => {
    const order = opsOrders.find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'Order not found.' };
    if (pickupCode.trim() !== order.pickupHandoverCode) {
      return { ok: false, error: 'Invalid 4-digit Vendor pickup handover code.' };
    }
    setOpsOrders((prev) =>
      prev.map((o) =>
        o.id === orderId ? { ...o, status: 'in_transit', pickupCondition: condition } : o
      )
    );
    return { ok: true };
  };

  const completeOrderDelivery = (
    orderId: string,
    deliveryPin: string,
    podPhotoName: string
  ): { ok: boolean; error?: string } => {
    const order = opsOrders.find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'Order not found.' };
    if (deliveryPin.trim() !== order.deliveryPin) {
      return { ok: false, error: 'Invalid 4-digit recipient delivery PIN.' };
    }
    setOpsOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? { ...o, status: 'delivered', podPhotoName: podPhotoName || 'pod-photo.jpg' }
          : o
      )
    );
    return { ok: true };
  };

  const sendHandoffMessage = (
    orderId: string,
    senderRole: 'vendor' | 'rider' | 'ops',
    senderName: string,
    body: string
  ) => {
    if (!body.trim()) return;
    setHandoffMessages((prev) => [
      ...prev,
      {
        id: `msg-${Date.now()}`,
        orderId,
        senderRole,
        senderName,
        body: body.trim(),
        createdAt: new Date().toTimeString().slice(0, 5),
      },
    ]);
  };

  const issueRiderQuery = (input: {
    agentId: string;
    orderNumber: string;
    category: RiderQueryCategory;
    summary: string;
  }) => {
    const targetRider = riders.find((r) => r.id === input.agentId) ?? riders[0];
    setRiderQueries((prev) => [
      {
        id: `qry-${Date.now()}`,
        agentId: targetRider.id,
        agentName: targetRider.fullName,
        orderNumber: input.orderNumber,
        category: input.category,
        source: 'ops_manual',
        summary: input.summary,
        status: 'issued',
        fineKobo: 0,
        createdAt: new Date().toISOString().slice(0, 10),
      },
      ...prev,
    ]);
  };

  const submitRiderQueryResponse = (queryId: string, response: string) => {
    if (!response.trim()) return;
    setRiderQueries((prev) =>
      prev.map((q) =>
        q.id === queryId ? { ...q, status: 'agent_responded', agentResponse: response.trim() } : q
      )
    );
  };

  const adjudicateRiderQuery = (
    queryId: string,
    verdict: NonNullable<RiderQueryItem['verdict']>,
    fineKobo: number
  ) => {
    const targetQuery = riderQueries.find((q) => q.id === queryId);
    if (!targetQuery) return;

    setRiderQueries((prev) =>
      prev.map((q) =>
        q.id === queryId ? { ...q, status: 'resolved', verdict, fineKobo } : q
      )
    );

    if (verdict !== 'cleared') {
      setRiders((prev) =>
        prev.map((r) => {
          if (r.id !== targetQuery.agentId) return r;
          const nextStrikes = r.activeStrikes + 1;
          const nextStatus =
            verdict === 'suspended' || verdict === 'blacklisted'
              ? 'suspended'
              : nextStrikes >= platformSettings.riderStrikeLimit
                ? 'paused_strikes'
                : r.status;
          return { ...r, activeStrikes: nextStrikes, status: nextStatus };
        })
      );
    }
  };

  const resolveDispute = (
    disputeId: string,
    faultParty: ReturnShippingPayer,
    returnShippingPayer: ReturnShippingPayer,
    refundKobo: number,
    note: string
  ) => {
    setDisputes((prev) =>
      prev.map((d) =>
        d.id === disputeId
          ? {
              ...d,
              faultParty,
              returnShippingPayer,
              refundKobo,
              status: 'resolved',
              resolutionNote: note,
            }
          : d
      )
    );
  };

  return (
    <OperationsContext.Provider
      value={{
        opsOrders,
        handoffMessages,
        riders,
        activeRider,
        riderQueries,
        disputes,
        markOrderReadyForPickup,
        acceptDispatchJob,
        confirmVendorPickup,
        completeOrderDelivery,
        sendHandoffMessage,
        issueRiderQuery,
        submitRiderQueryResponse,
        adjudicateRiderQuery,
        resolveDispute,
      }}
    >
      {children}
    </OperationsContext.Provider>
  );
};

export function useOperations(): OperationsContextValue {
  const ctx = useContext(OperationsContext);
  if (!ctx) throw new Error('useOperations must be used inside OperationsProvider');
  return ctx;
}
