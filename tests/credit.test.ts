import { describe, expect, it } from 'vitest';
import {
  buildCreditInstallmentSchedule,
  calculateBusinessLoanQuote,
} from '../src/lib/credit.ts';
import { calculateLockAndPay } from '../src/lib/money.ts';

describe('Partner-Driven Credit Math & Schedule Parity (Guide 3.4 & 3.6)', () => {
  it('guarantees quote installment shares and generated repayment schedule match to the exact kobo', () => {
    // Odd principal that causes indivisible kobo remainders across 3 monthly installments
    const quote = calculateBusinessLoanQuote(10_000_100, 90, 4.5, 1.5);
    const schedule = buildCreditInstallmentSchedule(
      quote.totalRepayableKobo,
      quote.installmentCount,
      '2026-12-15T00:00:00Z'
    );

    expect(schedule).toHaveLength(quote.installmentCount);
    expect(schedule.map((s) => s.amountDueKobo)).toEqual(quote.installmentSharesKobo);

    const scheduleSum = schedule.reduce((sum, s) => sum + s.amountDueKobo, 0);
    expect(scheduleSum).toBe(quote.totalRepayableKobo);
    expect(schedule[0].amountDueKobo).toBe(quote.perInstallmentKobo);
  });

  it('computes honest net disbursement and indicative annualized APR', () => {
    const quote = calculateBusinessLoanQuote(10_000_000, 90, 4.5, 1.5);
    expect(quote.originationFeeKobo).toBe(150_000);
    expect(quote.netDisbursementKobo).toBe(9_850_000);
    expect(quote.interestKobo).toBe(1_350_000);
    expect(quote.totalRepayableKobo).toBe(11_350_000);
    expect(quote.totalCostKobo).toBe(1_500_000);
    // (1,500,000 / 9,850,000) * (365 / 90) * 100 = 61.8% simple annualized
    expect(quote.effectiveAnnualizedPct).toBeGreaterThan(60);
    expect(quote.effectiveAnnualizedPct).toBeLessThan(65);
  });

  it('Lock & Pay client deposit matches server ROUND(total * deposit_pct / 100) across edge totals (Guide 2.4)', () => {
    const cases = [
      { total: 1_000_000, pct: 50 },
      { total: 3_333_333, pct: 50 },
      { total: 2_750_101, pct: 30 },
      { total: 5_200_000, pct: 40 },
    ];

    for (const c of cases) {
      const client = calculateLockAndPay(c.total, {
        depositPct: c.pct,
        windowMinDays: 7,
        windowMaxDays: 10,
        graceHours: 24,
      });
      const serverFormulaDeposit = Math.round((c.total * c.pct) / 100);
      expect(client.depositKobo).toBe(serverFormulaDeposit);
      expect(client.depositKobo + client.balanceKobo).toBe(c.total);
    }
  });
});
