export interface LedgerEntryRecord {
  id: string;
  userId: string;
  idempotencyKey: string;
  entryType:
    | 'lock_pay_conversion'
    | 'pool_expiry_refund'
    | 'gift_expiry_refund'
    | 'captain_reward'
    | 'dispute_refund'
    | 'order_debit'
    | 'admin_adjustment';
  deltaKobo: number;
  balanceBeforeKobo: number;
  balanceAfterKobo: number;
  referenceId?: string;
  note?: string;
  createdAt: string;
}

export function applyAppendOnlyLedgerEntry(
  existingEntries: readonly LedgerEntryRecord[],
  input: {
    userId: string;
    idempotencyKey: string;
    entryType: LedgerEntryRecord['entryType'];
    deltaKobo: number;
    referenceId?: string;
    note?: string;
  }
): {
  entries: LedgerEntryRecord[];
  balanceAfterKobo: number;
  deduplicated: boolean;
} {
  const key = input.idempotencyKey.trim();
  if (!key) {
    throw new Error('Idempotency key is required for ledger mutations.');
  }
  if (!Number.isSafeInteger(input.deltaKobo) || input.deltaKobo === 0) {
    throw new Error('Ledger deltaKobo must be a non-zero integer in kobo.');
  }

  const duplicate = existingEntries.find((e) => e.idempotencyKey === key);
  if (duplicate) {
    return {
      entries: [...existingEntries],
      balanceAfterKobo: duplicate.balanceAfterKobo,
      deduplicated: true,
    };
  }

  const currentBalanceKobo = existingEntries
    .filter((e) => e.userId === input.userId)
    .reduce((sum, e) => sum + e.deltaKobo, 0);

  const nextBalanceKobo = currentBalanceKobo + input.deltaKobo;
  if (nextBalanceKobo < 0) {
    throw new Error('Insufficient balance: financial ledger cannot go negative.');
  }

  const entry: LedgerEntryRecord = {
    id: `led-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    userId: input.userId,
    idempotencyKey: key,
    entryType: input.entryType,
    deltaKobo: input.deltaKobo,
    balanceBeforeKobo: currentBalanceKobo,
    balanceAfterKobo: nextBalanceKobo,
    referenceId: input.referenceId,
    note: input.note,
    createdAt: new Date().toISOString(),
  };

  return {
    entries: [...existingEntries, entry],
    balanceAfterKobo: nextBalanceKobo,
    deduplicated: false,
  };
}

export function validateMakerCheckerDecision(
  makerIdentity: string,
  checkerIdentity: string
): { valid: boolean; error?: string } {
  const maker = makerIdentity.trim().toLowerCase();
  const checker = checkerIdentity.trim().toLowerCase();

  if (!maker || !checker) {
    return { valid: false, error: 'Both Maker and Checker identities are required.' };
  }
  if (maker === checker) {
    return {
      valid: false,
      error: 'Maker-Checker violation: a different staff reviewer must approve this request.',
    };
  }
  return { valid: true };
}

export function detectDuplicateBankSessionId(
  activeSessionIds: readonly string[],
  candidateSessionId: string
): { isDuplicate: boolean; normalizedId: string } {
  const normalized = candidateSessionId.trim().toUpperCase();
  if (!normalized) {
    return { isDuplicate: false, normalizedId: '' };
  }
  const seenCount = activeSessionIds.filter(
    (s) => s.trim().toUpperCase() === normalized
  ).length;
  return {
    isDuplicate: seenCount > 1,
    normalizedId: normalized,
  };
}

export function buildCsvDownload(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): string {
  const escapeCell = (val: string | number | boolean | null | undefined): string => {
    const raw = val === null || val === undefined ? '' : String(val);
    if (/[",\n\r]/.test(raw)) {
      return `"${raw.replace(/"/g, '""')}"`;
    }
    return raw;
  };

  const csvContent = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ].join('\r\n');

  if (typeof document !== 'undefined' && typeof URL !== 'undefined') {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  return csvContent;
}
