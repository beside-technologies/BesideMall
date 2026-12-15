import { describe, expect, it } from 'vitest';
import {
  INITIAL_PLATFORM_SETTINGS,
  getEnabledPaymentMethods,
} from '../src/lib/settings.ts';
import { detectDuplicateBankSessionId } from '../src/lib/financialGuards.ts';

describe('Phase 2 Owner Payment Rails & Transfer Guards', () => {
  it('defaults to bank_transfer ONLY with Paystack and Flutterwave disabled', () => {
    const res = getEnabledPaymentMethods(INITIAL_PLATFORM_SETTINGS);
    expect(res.methods).toEqual(['bank_transfer']);
    expect(res.defaultMethod).toBe('bank_transfer');
  });

  it('exposes Paystack and Flutterwave when Owner enables them and respects default selection', () => {
    const res = getEnabledPaymentMethods({
      ...INITIAL_PLATFORM_SETTINGS,
      enableBankTransfer: true,
      enablePaystack: true,
      enableFlutterwave: true,
      defaultPaymentMethod: 'paystack',
    });
    expect(res.methods).toEqual(['bank_transfer', 'paystack', 'flutterwave']);
    expect(res.defaultMethod).toBe('paystack');
  });

  it('falls back cleanly if Owner disables the previously selected default payment method', () => {
    const res = getEnabledPaymentMethods({
      ...INITIAL_PLATFORM_SETTINGS,
      enableBankTransfer: false,
      enablePaystack: false,
      enableFlutterwave: true,
      defaultPaymentMethod: 'bank_transfer',
    });
    expect(res.methods).toEqual(['flutterwave']);
    expect(res.defaultMethod).toBe('flutterwave');
  });

  it('returns empty list and null default if all payment methods are killed', () => {
    const res = getEnabledPaymentMethods({
      ...INITIAL_PLATFORM_SETTINGS,
      enableBankTransfer: false,
      enablePaystack: false,
      enableFlutterwave: false,
    });
    expect(res.methods).toEqual([]);
    expect(res.defaultMethod).toBeNull();
  });

  it('flags duplicate NIP session IDs case-insensitively across transfer proofs', () => {
    const existing = ['NIP-0001-9988', 'nip-0001-9988', 'NIP-0002-7766'];
    expect(detectDuplicateBankSessionId(existing, 'NIP-0001-9988').isDuplicate).toBe(true);
    expect(detectDuplicateBankSessionId(existing, 'NIP-0002-7766').isDuplicate).toBe(false);
  });
});
