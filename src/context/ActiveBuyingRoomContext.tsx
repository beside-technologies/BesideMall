import React, { createContext, useContext, useState } from 'react';
import type {
  BuyingGroupProductScope,
  BuyingGroupQuantityRule,
} from '../hooks/useBuyingGroups.ts';

export interface ActiveBuyingRoomSession {
  id: string;
  inviteCode: string;
  name: string;
  accentHex: string;
  roundNumber: number;
  productScope: BuyingGroupProductScope;
  vendorId: string | null;
  vendorSlug: string | null;
  vendorName: string | null;
  quantityRule: BuyingGroupQuantityRule;
  fixedQtyPerMember: number;
}

interface ActiveBuyingRoomContextValue {
  activeRoom: ActiveBuyingRoomSession | null;
  enterGroupShoppingMode: (room: ActiveBuyingRoomSession) => void;
  exitGroupShoppingMode: () => void;
}

const STORAGE_KEY = 'besidemall_active_buying_room_v1';

const ActiveBuyingRoomContext = createContext<ActiveBuyingRoomContextValue | undefined>(undefined);

function loadInitialRoom(): ActiveBuyingRoomSession | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActiveBuyingRoomSession;
    return parsed && parsed.id && parsed.inviteCode ? parsed : null;
  } catch {
    return null;
  }
}

export const ActiveBuyingRoomProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeRoom, setActiveRoom] = useState<ActiveBuyingRoomSession | null>(loadInitialRoom);

  const enterGroupShoppingMode = (room: ActiveBuyingRoomSession) => {
    setActiveRoom(room);
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(room));
    } catch {
      // Ignore storage quota issues
    }
  };

  const exitGroupShoppingMode = () => {
    setActiveRoom(null);
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage issues
    }
  };

  return (
    <ActiveBuyingRoomContext.Provider
      value={{ activeRoom, enterGroupShoppingMode, exitGroupShoppingMode }}
    >
      {children}
    </ActiveBuyingRoomContext.Provider>
  );
};

export function useActiveBuyingRoom(): ActiveBuyingRoomContextValue {
  const ctx = useContext(ActiveBuyingRoomContext);
  if (!ctx) {
    return {
      activeRoom: null,
      enterGroupShoppingMode: () => {},
      exitGroupShoppingMode: () => {},
    };
  }
  return ctx;
}
