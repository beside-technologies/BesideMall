import React, { createContext, useContext, useState } from 'react';
import type { PoolBillingMode, PoolDeliveryMode, PoolSelectionMode } from '../lib/money.ts';

export type CartItemMode = 'solo' | 'group_buy' | 'lock_pay' | 'gift_direct' | 'gift_claim' | 'chip_in_gift';

export interface CartItem {
  key: string;
  productId: string;
  variantId: string;
  title: string;
  variantLabel: string;
  mode: CartItemMode;
  qty: number;
  unitPriceKobo: number;
  weightGrams: number;
  poolBillingMode?: PoolBillingMode;
  poolSelectionMode?: PoolSelectionMode;
  poolDeliveryMode?: PoolDeliveryMode;
  giftNote?: string;
}

interface CartContextValue {
  items: CartItem[];
  totalUnits: number;
  subtotalKobo: number;
  totalWeightGrams: number;
  isDrawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  addItem: (item: CartItem) => void;
  updateQty: (key: string, delta: number) => void;
  removeItem: (key: string) => void;
  clearCart: () => void;
}

const CartContext = createContext<CartContextValue | undefined>(undefined);

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<CartItem[]>([]);
  const [isDrawerOpen, setDrawerOpen] = useState(false);

  const addItem = (incoming: CartItem) => {
    setItems((prev) => {
      const idx = prev.findIndex((i) => i.key === incoming.key);
      if (idx >= 0) {
        return prev.map((i, pos) =>
          pos === idx ? { ...i, qty: i.qty + incoming.qty } : i
        );
      }
      return [...prev, incoming];
    });
  };

  const updateQty = (key: string, delta: number) => {
    setItems((prev) =>
      prev
        .map((i) => (i.key === key ? { ...i, qty: i.qty + delta } : i))
        .filter((i) => i.qty > 0)
    );
  };

  const removeItem = (key: string) => {
    setItems((prev) => prev.filter((i) => i.key !== key));
  };

  const clearCart = () => setItems([]);

  const totalUnits = items.reduce((sum, i) => sum + i.qty, 0);
  const subtotalKobo = items.reduce((sum, i) => sum + i.unitPriceKobo * i.qty, 0);
  const totalWeightGrams = items.reduce((sum, i) => sum + i.weightGrams * i.qty, 0);

  return (
    <CartContext.Provider
      value={{
        items,
        totalUnits,
        subtotalKobo,
        totalWeightGrams,
        isDrawerOpen,
        setDrawerOpen,
        addItem,
        updateQty,
        removeItem,
        clearCart,
      }}
    >
      {children}
    </CartContext.Provider>
  );
};

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
