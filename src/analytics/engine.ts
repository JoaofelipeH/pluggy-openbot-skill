import {
  addMonthsToCompetence,
  calculateRateBps,
  daysInCompetenceMonth,
  formatBps,
  formatCentsToBrl,
  getTodayIsoInTimezone,
  providerAmountToCents,
} from '../money.js';
import type { PluggySnapshot } from '../pluggy/client.js';
import {
  normalizeText,
  type NormalizedAccount,
  type NormalizedTransaction,
} from '../pluggy/normalizer.js';
import {
  formatDescriptionForPrivacy,
  sanitizeUntrustedText,
  UNTRUSTED_DATA_SECURITY_NOTE,
} from '../sanitize.js';

export type PrivacyMode = 'detailed' | 'aggregated';

interface PeriodBounds {
  competenceMonth: string;
  periodStart: string;
  periodEnd: string;
  isCurrentMonth: boolean;
  daysElapsed: number;
  daysInMonth: number;
  daysRemaining: number;
}

function resolvePeriodBounds(month: string | undefined, timezone: string): PeriodBounds {
  const todayIso = getTodayIsoInTimezone(timezone);
  const currentMonth = todayIso.slice(0, 7);
  const todayDay = Number(todayIso.slice(8, 10));

  const competenceMonth = month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : currentMonth;
  const daysInMonth = daysInCompetenceMonth(competenceMonth);
  const isCurrentMonth = competenceMonth === currentMonth;
  const isFutureMonth = competenceMonth > currentMonth;

  const endDay = isFutureMonth
    ? 0
    : isCurrentMonth
      ? Math.min(todayDay, daysInMonth)
      : daysInMonth;

  return {
    competenceMonth,
    periodStart: `${competenceMonth}-01`,
    periodEnd: `${competenceMonth}-${String(Math.max(1, endDay)).padStart(2, '0')}`,
    isCurrentMonth,
    daysElapsed: endDay,
    daysInMonth,
    daysRemaining: isCurrentMonth ? Math.max(0, daysInMonth - endDay) : 0,
  };
}

function filterAccountsByBank(
  accounts: NormalizedAccount[],
  bankKey?: string,
): NormalizedAccount[] {
  if (!bankKey) return accounts;
  const key = bankKey.trim().toLowerCase();
  return accounts.filter(
    (a) => a.bankKey === key || a.bankName.toLowerCase().includes(key),
  );
}

function filterTxsByBank(
  txs: NormalizedTransaction[],
  bankKey?: string,
): NormalizedTransaction[] {
  if (!bankKey) return txs;
  const key = bankKey.trim().toLowerCase();
  return txs.filter(
    (t) => t.bankKey === key || t.bankName.toLowerCase().includes(key),
  );
}

function daysUntilDayOfMonth(targetDay: number, timezone: string): number {
  const todayIso = getTodayIsoInTimezone(timezone);
  const year = Number(todayIso.slice(0, 4));
  const month = Number(todayIso.slice(5, 7));
  const day = Number(todayIso.slice(8, 10));

  const clampedThisMonth = Math.min(targetDay, daysInCompetenceMonth(`${year}-${String(month).padStart(2, '0')}`));
  if (clampedThisMonth >= day) {
    return clampedThisMonth - day;
  }
  const nextMonth = addMonthsToCompetence(`${year}-${String(month).padStart(2, '0')}`, 1);
  const clampedNext = Math.min(targetDay, daysInCompetenceMonth(nextMonth));
  const todayMs = Date.UTC(year, month - 1, day);
  const nextMs = Date.UTC(Number(nextMonth.slice(0, 4)), Number(nextMonth.slice(5, 7)) - 1, clampedNext);
  return Math.max(0, Math.round((nextMs - todayMs) / 86_400_000));
}

export function getAccountsOverview(snapshot: PluggySnapshot, bankKey?: string) {
  const scoped = filterAccountsByBank(snapshot.accounts, bankKey);

  const byBank = new Map<
    string,
    {
      bankKey: string;
      bankName: string;
      checkingBalanceCents: number;
      cardBalanceCents: number;
      cardLimitCents: number;
      cardAvailableCents: number;
      cardUsedCents: number;
      accounts: Array<{
        id: string;
        name: string;
        type: string;
        mask: string | null;
        balanceBrl: string;
        balanceCents: number;
        creditCard: NormalizedAccount['creditCard'];
      }>;
    }
  >();

  for (const acc of scoped) {
    const entry = byBank.get(acc.bankKey) ?? {
      bankKey: acc.bankKey,
      bankName: acc.bankName,
      checkingBalanceCents: 0,
      cardBalanceCents: 0,
      cardLimitCents: 0,
      cardAvailableCents: 0,
      cardUsedCents: 0,
      accounts: [],
    };
    if (acc.type === 'CREDIT_CARD') {
      entry.cardBalanceCents += acc.currentBalanceCents;
      entry.cardLimitCents += acc.creditCard?.creditLimitCents ?? 0;
      entry.cardAvailableCents += acc.creditCard?.availableLimitCents ?? 0;
      entry.cardUsedCents += acc.creditCard?.usedLimitCents ?? 0;
    } else {
      entry.checkingBalanceCents += acc.currentBalanceCents;
    }
    entry.accounts.push({
      id: acc.id,
      name: acc.name,
      type: acc.type,
      mask: acc.mask,
      balanceBrl: formatCentsToBrl(acc.currentBalanceCents),
      balanceCents: acc.currentBalanceCents,
      creditCard: acc.creditCard,
    });
    byBank.set(acc.bankKey, entry);
  }

  const banks = Array.from(byBank.values()).map((b) => ({
    bankKey: b.bankKey,
    bankName: b.bankName,
    checkingBalanceCents: b.checkingBalanceCents,
    checkingBalanceBrl: formatCentsToBrl(b.checkingBalanceCents),
    cardBalanceCents: b.cardBalanceCents,
    cardBalanceBrl: formatCentsToBrl(b.cardBalanceCents),
    cardLimitCents: b.cardLimitCents,
    cardLimitBrl: formatCentsToBrl(b.cardLimitCents),
    cardAvailableCents: b.cardAvailableCents,
    cardAvailableBrl: formatCentsToBrl(b.cardAvailableCents),
    cardUtilizationPct: formatBps(calculateRateBps(b.cardUsedCents, b.cardLimitCents)),
    accounts: b.accounts,
  }));

  const totalCheckingCents = banks.reduce((s, b) => s + b.checkingBalanceCents, 0);
  const totalCardBalanceCents = banks.reduce((s, b) => s + b.cardBalanceCents, 0);
  const totalCardLimitCents = banks.reduce((s, b) => s + b.cardLimitCents, 0);
  const totalCardAvailableCents = banks.reduce((s, b) => s + b.cardAvailableCents, 0);
  const totalCardUsedCents = Math.max(0, totalCardLimitCents - totalCardAvailableCents);

  return {
    fetchedAt: snapshot.fetchedAt,
    connections: snapshot.items,
    totals: {
      checkingBalanceCents: totalCheckingCents,
      checkingBalanceBrl: formatCentsToBrl(totalCheckingCents),
      cardBalanceCents: totalCardBalanceCents,
      cardBalanceBrl: formatCentsToBrl(totalCardBalanceCents),
      cardLimitCents: totalCardLimitCents,
      cardLimitBrl: formatCentsToBrl(totalCardLimitCents),
      cardAvailableCents: totalCardAvailableCents,
      cardAvailableBrl: formatCentsToBrl(totalCardAvailableCents),
      cardUtilizationPct: formatBps(calculateRateBps(totalCardUsedCents, totalCardLimitCents)),
    },
    banks,
  };
}

export function getMonthSummary(
  snapshot: PluggySnapshot,
  opts: { month?: string; bankKey?: string; timezone: string; privacyMode: PrivacyMode },
) {
  const bounds = resolvePeriodBounds(opts.month, opts.timezone);
  const scopedTxs = filterTxsByBank(snapshot.transactions, opts.bankKey).filter(
    (t) =>
      bounds.daysElapsed > 0 &&
      t.effectiveDate >= bounds.periodStart &&
      t.effectiveDate <= bounds.periodEnd,
  );

  let totalIncomeCents = 0;
  let incomeCount = 0;
  let expenseCount = 0;
  let internalTransfersCount = 0;
  let billPaymentsExcludedCents = 0;
  let ignoredRefinancingCount = 0;

  let cashInflowCents = 0;
  let cashOutflowCents = 0;
  let cashDirectExpensesCents = 0;
  let cashBillPaymentsCents = 0;
  let cashTransfersOutCents = 0;

  const catRaw = new Map<string, { expense: number; refund: number; count: number }>();
  const incomeEntries: Array<{
    date: string;
    bankName: string;
    description: string;
    amountCents: number;
    amountBrl: string;
  }> = [];

  for (const tx of scopedTxs) {
    // 1) Fluxo de caixa real das contas bancárias (independente de ignore)
    if (tx.accountType !== 'CREDIT_CARD') {
      if (tx.direction === 'CREDIT') {
        cashInflowCents += tx.amountCents;
      } else {
        cashOutflowCents += tx.amountCents;
        if (tx.ledgerKind === 'CREDIT_CARD_PAYMENT') cashBillPaymentsCents += tx.amountCents;
        else if (tx.ledgerKind === 'INTERNAL_TRANSFER') cashTransfersOutCents += tx.amountCents;
        else cashDirectExpensesCents += tx.amountCents;
      }
    }

    if (tx.isIgnored) {
      ignoredRefinancingCount += 1;
      continue;
    }

    if (tx.ledgerKind === 'INCOME') {
      totalIncomeCents += tx.amountCents;
      incomeCount += 1;
      incomeEntries.push({
        date: tx.effectiveDate,
        bankName: tx.bankName,
        description: formatDescriptionForPrivacy(
          tx.merchantName || tx.descriptionRaw,
          tx.category,
          opts.privacyMode,
        ),
        amountCents: tx.amountCents,
        amountBrl: formatCentsToBrl(tx.amountCents),
      });
    } else if (tx.ledgerKind === 'INTERNAL_TRANSFER') {
      internalTransfersCount += 1;
    } else if (tx.ledgerKind === 'CREDIT_CARD_PAYMENT' && tx.direction === 'DEBIT') {
      billPaymentsExcludedCents += tx.amountCents;
    } else if (tx.ledgerKind === 'EXPENSE' || tx.ledgerKind === 'REFUND') {
      const entry = catRaw.get(tx.category) ?? { expense: 0, refund: 0, count: 0 };
      if (tx.ledgerKind === 'EXPENSE') {
        entry.expense += tx.amountCents;
        entry.count += 1;
        expenseCount += 1;
      } else {
        entry.refund += tx.amountCents;
      }
      catRaw.set(tx.category, entry);
    }
  }

  const categoriesRanked = Array.from(catRaw.entries())
    .map(([category, v]) => ({
      category,
      totalCents: Math.max(0, v.expense - v.refund),
      transactionCount: v.count,
    }))
    .filter((c) => c.totalCents > 0)
    .sort((a, b) => b.totalCents - a.totalCents);

  const totalExpenseCents = categoriesRanked.reduce((s, c) => s + c.totalCents, 0);
  const netBalanceCents = totalIncomeCents - totalExpenseCents;
  const savingsRateBps = calculateRateBps(netBalanceCents, totalIncomeCents);
  const dailyAverageExpenseCents =
    bounds.daysElapsed > 0 ? Math.round(totalExpenseCents / bounds.daysElapsed) : 0;
  const projectedMonthExpenseCents = bounds.isCurrentMonth
    ? dailyAverageExpenseCents * bounds.daysInMonth
    : totalExpenseCents;

  incomeEntries.sort((a, b) => b.amountCents - a.amountCents);

  return {
    securityNote: UNTRUSTED_DATA_SECURITY_NOTE,
    privacyMode: opts.privacyMode,
    bankFilter: opts.bankKey ?? 'all',
    period: bounds,
    competence: {
      totalIncomeCents,
      totalIncomeBrl: formatCentsToBrl(totalIncomeCents),
      incomeCount,
      totalExpenseCents,
      totalExpenseBrl: formatCentsToBrl(totalExpenseCents),
      expenseCount,
      netBalanceCents,
      netBalanceBrl: formatCentsToBrl(netBalanceCents),
      savingsRateBps,
      savingsRatePct: formatBps(savingsRateBps),
      dailyAverageExpenseCents,
      dailyAverageExpenseBrl: formatCentsToBrl(dailyAverageExpenseCents),
      projectedMonthExpenseCents,
      projectedMonthExpenseBrl: formatCentsToBrl(projectedMonthExpenseCents),
    },
    realCheckingCashFlow: {
      explanation:
        'Movimentação física nas contas bancárias (inclui pagamento de fatura passada e transferências).',
      inflowCents: cashInflowCents,
      inflowBrl: formatCentsToBrl(cashInflowCents),
      outflowCents: cashOutflowCents,
      outflowBrl: formatCentsToBrl(cashOutflowCents),
      billPaymentsCents: cashBillPaymentsCents,
      billPaymentsBrl: formatCentsToBrl(cashBillPaymentsCents),
      directExpensesCents: cashDirectExpensesCents,
      directExpensesBrl: formatCentsToBrl(cashDirectExpensesCents),
      transfersOutCents: cashTransfersOutCents,
      transfersOutBrl: formatCentsToBrl(cashTransfersOutCents),
      netCashFlowCents: cashInflowCents - cashOutflowCents,
      netCashFlowBrl: formatCentsToBrl(cashInflowCents - cashOutflowCents),
    },
    antiDoubleCount: {
      internalTransfersCount,
      billPaymentsExcludedCents,
      billPaymentsExcludedBrl: formatCentsToBrl(billPaymentsExcludedCents),
      ignoredRefinancingCount,
    },
    topCategories: categoriesRanked.slice(0, 6).map((c) => ({
      category: c.category,
      totalCents: c.totalCents,
      totalBrl: formatCentsToBrl(c.totalCents),
      sharePct: formatBps(calculateRateBps(c.totalCents, totalExpenseCents)),
      transactionCount: c.transactionCount,
    })),
    incomeEntries,
  };
}

export function getDailyFlow(
  snapshot: PluggySnapshot,
  opts: {
    month?: string;
    bankKey?: string;
    timezone: string;
    sortBy?: 'date_desc' | 'date_asc' | 'expense_desc' | 'income_desc' | 'net_desc' | 'net_asc';
    privacyMode: PrivacyMode;
  },
) {
  const bounds = resolvePeriodBounds(opts.month, opts.timezone);
  const scopedTxs = filterTxsByBank(snapshot.transactions, opts.bankKey).filter(
    (t) =>
      !t.isIgnored &&
      bounds.daysElapsed > 0 &&
      t.effectiveDate >= bounds.periodStart &&
      t.effectiveDate <= bounds.periodEnd &&
      (t.ledgerKind === 'INCOME' || t.ledgerKind === 'EXPENSE' || t.ledgerKind === 'REFUND'),
  );

  const byDay = new Map<
    string,
    {
      date: string;
      incomeCents: number;
      rawExpenseCents: number;
      refundCents: number;
      incomeCount: number;
      expenseCount: number;
      transactions: Array<{
        id: string;
        kind: string;
        bankName: string;
        accountType: string;
        category: string;
        description: string;
        installment: string | null;
        amountCents: number;
        amountBrl: string;
      }>;
    }
  >();

  for (const tx of scopedTxs) {
    const bucket = byDay.get(tx.effectiveDate) ?? {
      date: tx.effectiveDate,
      incomeCents: 0,
      rawExpenseCents: 0,
      refundCents: 0,
      incomeCount: 0,
      expenseCount: 0,
      transactions: [],
    };

    if (tx.ledgerKind === 'INCOME') {
      bucket.incomeCents += tx.amountCents;
      bucket.incomeCount += 1;
    } else if (tx.ledgerKind === 'EXPENSE') {
      bucket.rawExpenseCents += tx.amountCents;
      bucket.expenseCount += 1;
    } else if (tx.ledgerKind === 'REFUND') {
      bucket.refundCents += tx.amountCents;
    }

    bucket.transactions.push({
      id: tx.id,
      kind: tx.ledgerKind,
      bankName: tx.bankName,
      accountType: tx.accountType === 'CREDIT_CARD' ? 'Cartão' : 'Conta',
      category: tx.category,
      description: formatDescriptionForPrivacy(
        tx.merchantName || tx.descriptionRaw,
        tx.category,
        opts.privacyMode,
      ),
      installment:
        tx.installmentNumber && tx.totalInstallments
          ? `${tx.installmentNumber}/${tx.totalInstallments}`
          : null,
      amountCents: tx.amountCents,
      amountBrl: formatCentsToBrl(tx.amountCents),
    });

    byDay.set(tx.effectiveDate, bucket);
  }

  const sortBy = opts.sortBy ?? 'date_desc';
  const days = Array.from(byDay.values())
    .map((b) => {
      const expenseCents = Math.max(0, b.rawExpenseCents - b.refundCents);
      const netCents = b.incomeCents - expenseCents;
      b.transactions.sort((x, y) => y.amountCents - x.amountCents);
      return {
        date: b.date,
        incomeCents: b.incomeCents,
        incomeBrl: formatCentsToBrl(b.incomeCents),
        expenseCents,
        expenseBrl: formatCentsToBrl(expenseCents),
        netCents,
        netBrl: formatCentsToBrl(netCents),
        incomeCount: b.incomeCount,
        expenseCount: b.expenseCount,
        transactions: opts.privacyMode === 'aggregated' ? [] : b.transactions,
      };
    })
    .sort((a, b) => {
      switch (sortBy) {
        case 'date_asc':
          return a.date.localeCompare(b.date);
        case 'expense_desc':
          return b.expenseCents - a.expenseCents || b.date.localeCompare(a.date);
        case 'income_desc':
          return b.incomeCents - a.incomeCents || b.date.localeCompare(a.date);
        case 'net_desc':
          return b.netCents - a.netCents || b.date.localeCompare(a.date);
        case 'net_asc':
          return a.netCents - b.netCents || b.date.localeCompare(a.date);
        case 'date_desc':
        default:
          return b.date.localeCompare(a.date);
      }
    });

  return {
    securityNote: UNTRUSTED_DATA_SECURITY_NOTE,
    privacyMode: opts.privacyMode,
    period: bounds,
    sortBy,
    daysCount: days.length,
    days,
  };
}

export function getCategoryBreakdown(
  snapshot: PluggySnapshot,
  opts: { month?: string; bankKey?: string; timezone: string; privacyMode: PrivacyMode },
) {
  const bounds = resolvePeriodBounds(opts.month, opts.timezone);
  const prevMonth = addMonthsToCompetence(bounds.competenceMonth, -1);
  const prevStart = `${prevMonth}-01`;
  const prevDaysInMonth = daysInCompetenceMonth(prevMonth);
  // Em mês corrente, compara com o mesmo número de dias do mês anterior (comparação justa).
  const prevComparisonDay = bounds.isCurrentMonth
    ? Math.min(Math.max(1, bounds.daysElapsed), prevDaysInMonth)
    : prevDaysInMonth;
  const prevEnd = `${prevMonth}-${String(prevComparisonDay).padStart(2, '0')}`;
  const hasCurrentData = bounds.daysElapsed > 0;

  const bankTxs = filterTxsByBank(snapshot.transactions, opts.bankKey).filter(
    (t) => !t.isIgnored && (t.ledgerKind === 'EXPENSE' || t.ledgerKind === 'REFUND'),
  );

  const currMap = new Map<
    string,
    {
      expense: number;
      refund: number;
      count: number;
      items: Array<{
        date: string;
        bankName: string;
        description: string;
        installment: string | null;
        amountCents: number;
        amountBrl: string;
      }>;
    }
  >();

  const prevMap = new Map<string, { expense: number; refund: number }>();

  for (const tx of bankTxs) {
    if (
      hasCurrentData &&
      tx.effectiveDate >= bounds.periodStart &&
      tx.effectiveDate <= bounds.periodEnd
    ) {
      const entry = currMap.get(tx.category) ?? { expense: 0, refund: 0, count: 0, items: [] };
      if (tx.ledgerKind === 'EXPENSE') {
        entry.expense += tx.amountCents;
        entry.count += 1;
        entry.items.push({
          date: tx.effectiveDate,
          bankName: tx.bankName,
          description: formatDescriptionForPrivacy(
            tx.merchantName || tx.descriptionRaw,
            tx.category,
            opts.privacyMode,
          ),
          installment:
            tx.installmentNumber && tx.totalInstallments
              ? `${tx.installmentNumber}/${tx.totalInstallments}`
              : null,
          amountCents: tx.amountCents,
          amountBrl: formatCentsToBrl(tx.amountCents),
        });
      } else {
        entry.refund += tx.amountCents;
      }
      currMap.set(tx.category, entry);
    } else if (tx.effectiveDate >= prevStart && tx.effectiveDate <= prevEnd) {
      const entry = prevMap.get(tx.category) ?? { expense: 0, refund: 0 };
      if (tx.ledgerKind === 'EXPENSE') entry.expense += tx.amountCents;
      else entry.refund += tx.amountCents;
      prevMap.set(tx.category, entry);
    }
  }

  const rawList = Array.from(currMap.entries())
    .map(([category, v]) => {
      const totalCents = Math.max(0, v.expense - v.refund);
      const prev = prevMap.get(category);
      const prevCents = prev ? Math.max(0, prev.expense - prev.refund) : 0;
      const deltaBps =
        prevCents > 0 ? calculateRateBps(totalCents - prevCents, prevCents) : null;
      v.items.sort((a, b) => b.amountCents - a.amountCents);
      return {
        category,
        totalCents,
        previousMonthCents: prevCents,
        deltaVsPreviousBps: deltaBps,
        transactionCount: v.count,
        topTransactions: opts.privacyMode === 'aggregated' ? [] : v.items.slice(0, 8),
      };
    })
    .filter((c) => c.totalCents > 0)
    .sort((a, b) => b.totalCents - a.totalCents);

  const totalExpenseCents = rawList.reduce((s, c) => s + c.totalCents, 0);

  return {
    securityNote: UNTRUSTED_DATA_SECURITY_NOTE,
    privacyMode: opts.privacyMode,
    period: bounds,
    previousComparisonPeriod: { start: prevStart, end: prevEnd },
    totalExpenseCents,
    totalExpenseBrl: formatCentsToBrl(totalExpenseCents),
    categories: rawList.map((c) => ({
      category: c.category,
      totalCents: c.totalCents,
      totalBrl: formatCentsToBrl(c.totalCents),
      sharePct: formatBps(calculateRateBps(c.totalCents, totalExpenseCents)),
      previousMonthBrl: formatCentsToBrl(c.previousMonthCents),
      deltaVsPreviousPct: c.deltaVsPreviousBps !== null ? formatBps(c.deltaVsPreviousBps) : null,
      transactionCount: c.transactionCount,
      topTransactions: c.topTransactions,
    })),
  };
}

interface DetectedInstallmentPlan {
  fingerprint: string;
  accountId: string;
  bankName: string;
  merchant: string;
  category: string;
  totalInstallments: number;
  installmentAmountCents: number;
  paidCount: number;
  remainingCount: number;
  remainingAmountCents: number;
  firstMonth: string;
  lastMonth: string;
  futureMonths: Map<string, number>;
}

function buildInstallmentPlans(
  snapshot: PluggySnapshot,
  competenceMonth: string,
  bankKey?: string,
): DetectedInstallmentPlan[] {
  const ccTxs = filterTxsByBank(snapshot.transactions, bankKey).filter(
    (t) =>
      t.accountType === 'CREDIT_CARD' &&
      t.ledgerKind === 'EXPENSE' &&
      !t.isIgnored &&
      t.totalInstallments != null &&
      t.totalInstallments >= 2 &&
      t.installmentNumber != null,
  );

  // Agrupa por conta + compra + total de parcelas e depois separa clusters por valor
  // (tolerância de 1% / mínimo 2 centavos para não quebrar parcelas com centavos arredondados).
  const baseGroups = new Map<string, NormalizedTransaction[]>();
  for (const tx of ccTxs) {
    const cleanMerchant = (tx.merchantName || tx.descriptionNormalized)
      .toUpperCase()
      .replace(/\s*\d+\s*\/\s*\d+\s*/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const baseKey = `${tx.accountId}|${cleanMerchant}|${tx.purchaseDate}|${tx.totalInstallments}`;
    const list = baseGroups.get(baseKey) ?? [];
    list.push(tx);
    baseGroups.set(baseKey, list);
  }

  const groups = new Map<string, NormalizedTransaction[]>();
  for (const [baseKey, list] of baseGroups.entries()) {
    const clusters: Array<{ refCents: number; items: NormalizedTransaction[] }> = [];
    for (const tx of list) {
      const tolerance = Math.max(2, Math.round(tx.amountCents * 0.01));
      const cluster = clusters.find((c) => Math.abs(c.refCents - tx.amountCents) <= tolerance);
      if (cluster) cluster.items.push(tx);
      else clusters.push({ refCents: tx.amountCents, items: [tx] });
    }
    clusters.forEach((cluster, idx) => groups.set(`${baseKey}|${idx}`, cluster.items));
  }

  const plans: DetectedInstallmentPlan[] = [];
  for (const [fingerprint, txs] of groups.entries()) {
    txs.sort((a, b) => (a.installmentNumber ?? 0) - (b.installmentNumber ?? 0));
    const sample = txs[0];
    const total = sample.totalInstallments!;

    // Mapeia cada parcela (confirmada pela Pluggy ou projetada para frente)
    const byNumber = new Map<number, { month: string; cents: number }>();
    for (const t of txs) {
      if (t.installmentNumber) {
        byNumber.set(t.installmentNumber, {
          month: t.postedDate.slice(0, 7),
          cents: t.amountCents,
        });
      }
    }

    // Descobre mês âncora da parcela 1
    const anchorNum = sample.installmentNumber!;
    const anchorMonth = sample.postedDate.slice(0, 7);
    const firstMonth = addMonthsToCompetence(anchorMonth, -(anchorNum - 1));
    const lastMonth = addMonthsToCompetence(firstMonth, total - 1);

    // Se todas as parcelas já passaram antes do mês atual, não está mais ativo
    if (lastMonth < competenceMonth) {
      continue;
    }

    const futureMonths = new Map<string, number>();
    let paidCount = 0;
    let remainingCount = 0;
    let remainingAmountCents = 0;

    for (let n = 1; n <= total; n++) {
      const known = byNumber.get(n);
      const m = known ? known.month : addMonthsToCompetence(firstMonth, n - 1);
      const cents = known ? known.cents : sample.amountCents;

      if (m <= competenceMonth) {
        paidCount += 1;
      } else {
        remainingCount += 1;
        remainingAmountCents += cents;
        futureMonths.set(m, (futureMonths.get(m) ?? 0) + cents);
      }
    }

    plans.push({
      fingerprint,
      accountId: sample.accountId,
      bankName: sample.bankName,
      merchant: sample.merchantName || sample.descriptionRaw,
      category: sample.category,
      totalInstallments: total,
      installmentAmountCents: sample.amountCents,
      paidCount,
      remainingCount,
      remainingAmountCents,
      firstMonth,
      lastMonth,
      futureMonths,
    });
  }

  return plans.sort((a, b) => b.installmentAmountCents - a.installmentAmountCents);
}

export function getCreditCardsReport(
  snapshot: PluggySnapshot,
  opts: {
    month?: string;
    bankKey?: string;
    timezone: string;
    privacyMode: PrivacyMode;
    referenceDate?: string;
  },
) {
  const bounds = resolvePeriodBounds(opts.month, opts.timezone);
  const ccAccounts = filterAccountsByBank(snapshot.accounts, opts.bankKey).filter(
    (a) => a.type === 'CREDIT_CARD',
  );

  const cards = ccAccounts.map((acc) => {
    const cc = acc.creditCard;
    const limitCents = cc?.creditLimitCents ?? 0;
    const availCents = cc?.availableLimitCents ?? 0;
    const usedCents = cc?.usedLimitCents ?? 0;
    const closingDay = cc?.closingDay ?? 25;
    const dueDay = cc?.dueDay ?? 5;
    return {
      accountId: acc.id,
      bankKey: acc.bankKey,
      bankName: acc.bankName,
      name: acc.name,
      mask: acc.mask,
      brand: cc?.brand ?? null,
      currentBalanceCents: acc.currentBalanceCents,
      currentBalanceBrl: formatCentsToBrl(acc.currentBalanceCents),
      creditLimitCents: limitCents,
      creditLimitBrl: formatCentsToBrl(limitCents),
      availableLimitCents: availCents,
      availableLimitBrl: formatCentsToBrl(availCents),
      usedLimitCents: usedCents,
      usedLimitBrl: formatCentsToBrl(usedCents),
      utilizationBps: calculateRateBps(usedCents, limitCents),
      utilizationPct: formatBps(calculateRateBps(usedCents, limitCents)),
      closingDay,
      dueDay,
      daysUntilClosing: daysUntilDayOfMonth(closingDay, opts.timezone),
      daysUntilDue: daysUntilDayOfMonth(dueDay, opts.timezone),
    };
  });

  // Decomposição dos gastos no cartão no mês
  const monthCcTxs = filterTxsByBank(snapshot.transactions, opts.bankKey).filter(
    (t) =>
      t.accountType === 'CREDIT_CARD' &&
      t.ledgerKind === 'EXPENSE' &&
      !t.isIgnored &&
      t.effectiveDate >= bounds.periodStart &&
      t.effectiveDate <= bounds.periodEnd,
  );

  let recurringCents = 0;
  let installmentsCents = 0;
  let variableCents = 0;

  for (const tx of monthCcTxs) {
    if (tx.totalInstallments && tx.totalInstallments >= 2) {
      installmentsCents += tx.amountCents;
    } else if (tx.category === 'Assinaturas & Streaming') {
      recurringCents += tx.amountCents;
    } else {
      variableCents += tx.amountCents;
    }
  }

  const plans = buildInstallmentPlans(snapshot, bounds.competenceMonth, opts.bankKey);

  // Projeção próximos 6 meses
  const next6Months = Array.from({ length: 6 }, (_, i) =>
    addMonthsToCompetence(bounds.competenceMonth, i + 1),
  );
  const subs = getSubscriptions(snapshot, {
    bankKey: opts.bankKey,
    privacyMode: opts.privacyMode,
    timezone: opts.timezone,
    referenceDate: opts.referenceDate,
  });
  // A projeção de fatura futura do cartão só inclui recorrências cobradas no cartão.
  const cardSubsMonthlyCents = subs.subscriptions
    .filter((s) => s.source === 'Cartão')
    .reduce((sum, s) => sum + s.monthlyCents, 0);

  const futureProjections = next6Months.map((fm) => {
    let installmentsCommittedCents = 0;
    let plansEndingCount = 0;
    for (const p of plans) {
      installmentsCommittedCents += p.futureMonths.get(fm) ?? 0;
      if (p.lastMonth === fm) plansEndingCount += 1;
    }
    const totalCommittedCents = installmentsCommittedCents + cardSubsMonthlyCents;
    return {
      month: fm,
      installmentsCents: installmentsCommittedCents,
      installmentsBrl: formatCentsToBrl(installmentsCommittedCents),
      expectedSubscriptionsCents: cardSubsMonthlyCents,
      expectedSubscriptionsBrl: formatCentsToBrl(cardSubsMonthlyCents),
      totalCommittedCents,
      totalCommittedBrl: formatCentsToBrl(totalCommittedCents),
      plansEndingCount,
    };
  });

  const totalCardsBalanceCents = cards.reduce((s, c) => s + c.currentBalanceCents, 0);
  const totalLimitCents = cards.reduce((s, c) => s + c.creditLimitCents, 0);
  const totalAvailableCents = cards.reduce((s, c) => s + c.availableLimitCents, 0);

  return {
    securityNote: UNTRUSTED_DATA_SECURITY_NOTE,
    privacyMode: opts.privacyMode,
    period: bounds,
    totals: {
      cardsCount: cards.length,
      currentBalanceCents: totalCardsBalanceCents,
      currentBalanceBrl: formatCentsToBrl(totalCardsBalanceCents),
      creditLimitCents: totalLimitCents,
      creditLimitBrl: formatCentsToBrl(totalLimitCents),
      availableLimitCents: totalAvailableCents,
      availableLimitBrl: formatCentsToBrl(totalAvailableCents),
      utilizationPct: formatBps(
        calculateRateBps(Math.max(0, totalLimitCents - totalAvailableCents), totalLimitCents),
      ),
    },
    cards,
    monthBreakdown: {
      totalCents: recurringCents + installmentsCents + variableCents,
      totalBrl: formatCentsToBrl(recurringCents + installmentsCents + variableCents),
      recurringCents,
      recurringBrl: formatCentsToBrl(recurringCents),
      installmentsCents,
      installmentsBrl: formatCentsToBrl(installmentsCents),
      variableCents,
      variableBrl: formatCentsToBrl(variableCents),
    },
    future6MonthsProjection: futureProjections,
    activeInstallmentsCount: plans.length,
    activeInstallmentsMonthlyTotalBrl: formatCentsToBrl(
      plans.reduce((s, p) => s + p.installmentAmountCents, 0),
    ),
    activeInstallmentsRemainingTotalBrl: formatCentsToBrl(
      plans.reduce((s, p) => s + p.remainingAmountCents, 0),
    ),
    activeInstallments: plans.slice(0, 30).map((p) => ({
      bankName: p.bankName,
      merchant: formatDescriptionForPrivacy(p.merchant, p.category, opts.privacyMode),
      category: p.category,
      progress: `${p.paidCount}/${p.totalInstallments}`,
      remainingCount: p.remainingCount,
      installmentAmountCents: p.installmentAmountCents,
      installmentAmountBrl: formatCentsToBrl(p.installmentAmountCents),
      remainingAmountCents: p.remainingAmountCents,
      remainingAmountBrl: formatCentsToBrl(p.remainingAmountCents),
      lastMonth: p.lastMonth,
    })),
  };
}

function subtractDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

function normalizeMerchantKey(tx: NormalizedTransaction): string {
  return normalizeText(tx.merchantName || tx.descriptionNormalized)
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\b\d{4,}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getSubscriptions(
  snapshot: PluggySnapshot,
  opts: {
    bankKey?: string;
    privacyMode: PrivacyMode;
    timezone?: string;
    referenceDate?: string;
  },
) {
  const referenceDate = opts.referenceDate ?? getTodayIsoInTimezone(opts.timezone ?? 'America/Sao_Paulo');
  const staleCutoffDate = subtractDaysIso(referenceDate, 60);

  const expenses = filterTxsByBank(snapshot.transactions, opts.bankKey).filter(
    (t) =>
      t.ledgerKind === 'EXPENSE' &&
      !t.isIgnored &&
      (!t.totalInstallments || t.totalInstallments < 2),
  );

  const byMerchant = new Map<string, NormalizedTransaction[]>();
  for (const tx of expenses) {
    const key = normalizeMerchantKey(tx);
    if (key.length < 3) continue;
    const originKey = tx.accountType === 'CREDIT_CARD' ? 'CC' : 'BANK';
    const groupKey = `${originKey}|${key}`;
    const list = byMerchant.get(groupKey) ?? [];
    list.push(tx);
    byMerchant.set(groupKey, list);
  }

  const detected: Array<{
    merchant: string;
    bankName: string;
    category: string;
    source: 'Cartão' | 'Conta';
    monthlyCents: number;
    monthlyBrl: string;
    annualizedCents: number;
    annualizedBrl: string;
    occurrences: number;
    distinctMonths: number;
    lastSeenDate: string;
    suspectedDuplicate: boolean;
  }> = [];
  let staleIgnoredCount = 0;

  for (const [, txs] of byMerchant.entries()) {
    const months = new Map<string, NormalizedTransaction[]>();
    for (const t of txs) {
      const m = t.effectiveDate.slice(0, 7);
      const list = months.get(m) ?? [];
      list.push(t);
      months.set(m, list);
    }

    // Recorrência exige pelo menos 2 meses distintos (mesmo para categoria de assinaturas).
    if (months.size < 2) continue;

    const sortedByDate = [...txs].sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate));
    const latest = sortedByDate[0];

    // Assinaturas/cobranças sem ocorrência há mais de 60 dias não entram como ativas.
    if (latest.effectiveDate < staleCutoffDate) {
      staleIgnoredCount += 1;
      continue;
    }

    const isKnownSubCat = txs[0].category === 'Assinaturas & Streaming';
    const amounts = txs.map((t) => t.amountCents).sort((a, b) => a - b);
    const median = amounts[Math.floor(amounts.length / 2)];
    if (median < 500) continue; // ignora micro-cobranças < R$ 5
    const min = amounts[0];
    const max = amounts[amounts.length - 1];
    const tolerance = isKnownSubCat ? 1.35 : 1.25;
    if (max > min * tolerance) continue;

    // Suspeita de duplicidade: 2+ cobranças de valor igual no mesmo mês.
    let suspectedDuplicate = false;
    for (const monthTxs of months.values()) {
      if (monthTxs.length >= 2) {
        const sameAmt = monthTxs.some(
          (a, i) => monthTxs.some((b, j) => i !== j && a.amountCents === b.amountCents),
        );
        if (sameAmt) suspectedDuplicate = true;
      }
    }

    detected.push({
      merchant: formatDescriptionForPrivacy(
        latest.merchantName || latest.descriptionRaw,
        latest.category,
        opts.privacyMode,
      ),
      bankName: latest.bankName,
      category: latest.category,
      source: latest.accountType === 'CREDIT_CARD' ? 'Cartão' : 'Conta',
      monthlyCents: median,
      monthlyBrl: formatCentsToBrl(median),
      annualizedCents: median * 12,
      annualizedBrl: formatCentsToBrl(median * 12),
      occurrences: txs.length,
      distinctMonths: months.size,
      lastSeenDate: latest.effectiveDate,
      suspectedDuplicate,
    });
  }

  detected.sort((a, b) => b.monthlyCents - a.monthlyCents);
  const totalMonthlyCents = detected.reduce((s, d) => s + d.monthlyCents, 0);

  return {
    securityNote: UNTRUSTED_DATA_SECURITY_NOTE,
    privacyMode: opts.privacyMode,
    referenceDate,
    count: detected.length,
    totalMonthlyCents,
    totalMonthlyBrl: formatCentsToBrl(totalMonthlyCents),
    totalAnnualizedCents: totalMonthlyCents * 12,
    totalAnnualizedBrl: formatCentsToBrl(totalMonthlyCents * 12),
    suspectedDuplicatesCount: detected.filter((d) => d.suspectedDuplicate).length,
    staleIgnoredCount,
    subscriptions: detected,
  };
}

function getReferenceMonthlyIncomeCents(
  snapshot: PluggySnapshot,
  opts: { bankKey?: string },
  competenceMonth: string,
  fallbackIncomeCents: number,
): number {
  const prev3Months = [1, 2, 3].map((d) => addMonthsToCompetence(competenceMonth, -d));
  const byMonth = new Map<string, number>();
  for (const tx of filterTxsByBank(snapshot.transactions, opts.bankKey)) {
    if (tx.isIgnored || tx.ledgerKind !== 'INCOME') continue;
    const m = tx.effectiveDate.slice(0, 7);
    if (!prev3Months.includes(m)) continue;
    byMonth.set(m, (byMonth.get(m) ?? 0) + tx.amountCents);
  }
  if (byMonth.size === 0) return fallbackIncomeCents;
  const total = Array.from(byMonth.values()).reduce((sum, v) => sum + v, 0);
  return Math.round(total / byMonth.size);
}

export function detectFinancialLeaks(
  snapshot: PluggySnapshot,
  opts: {
    month?: string;
    bankKey?: string;
    timezone: string;
    privacyMode: PrivacyMode;
    referenceDate?: string;
  },
) {
  const bounds = resolvePeriodBounds(opts.month, opts.timezone);
  const summary = getMonthSummary(snapshot, opts);
  const cards = getCreditCardsReport(snapshot, opts);
  const subs = getSubscriptions(snapshot, opts);

  const alerts: Array<{
    severity: 'HIGH' | 'MEDIUM' | 'LOW';
    type: string;
    title: string;
    detail: string;
    potentialMonthlySavingsCents: number;
    potentialMonthlySavingsBrl: string;
  }> = [];

  // 1) Cartões com limite >= 80% usado
  for (const card of cards.cards) {
    if (card.utilizationBps >= 8000) {
      alerts.push({
        severity: 'HIGH',
        type: 'HIGH_CARD_UTILIZATION',
        title: `Limite crítico no cartão ${card.bankName} (${card.utilizationPct})`,
        detail: `Usado ${card.usedLimitBrl} de ${card.creditLimitBrl}. Restam apenas ${card.availableLimitBrl} livres; fecha em ${card.daysUntilClosing} dia(s).`,
        potentialMonthlySavingsCents: 0,
        potentialMonthlySavingsBrl: formatCentsToBrl(0),
      });
    }
  }

  // 2) Picos de categoria vs média líquida dos últimos 3 meses
  const prev3Months = [1, 2, 3].map((d) => addMonthsToCompetence(bounds.competenceMonth, -d));
  const histByCat = new Map<string, number>();
  const currByCat = new Map<string, number>();
  const availableHistMonths = new Set<string>();

  for (const tx of filterTxsByBank(snapshot.transactions, opts.bankKey)) {
    if (tx.isIgnored) continue;
    const m = tx.effectiveDate.slice(0, 7);
    if (tx.effectiveDate >= bounds.periodStart && tx.effectiveDate <= bounds.periodEnd) {
      const delta = tx.ledgerKind === 'EXPENSE' ? tx.amountCents : tx.ledgerKind === 'REFUND' ? -tx.amountCents : 0;
      if (delta !== 0) currByCat.set(tx.category, (currByCat.get(tx.category) ?? 0) + delta);
    } else if (prev3Months.includes(m)) {
      availableHistMonths.add(m);
      const delta = tx.ledgerKind === 'EXPENSE' ? tx.amountCents : tx.ledgerKind === 'REFUND' ? -tx.amountCents : 0;
      if (delta !== 0) histByCat.set(tx.category, (histByCat.get(tx.category) ?? 0) + delta);
    }
  }

  const histMonthsDivisor = Math.max(1, availableHistMonths.size);
  for (const [cat, rawCurrCents] of currByCat.entries()) {
    const currCents = Math.max(0, rawCurrCents);
    const histTotal = Math.max(0, histByCat.get(cat) ?? 0);
    if (histTotal === 0 || currCents === 0) continue;
    const avg3mCents = Math.round(histTotal / histMonthsDivisor);
    if (avg3mCents === 0) continue;
    const isPartialCurrentMonth =
      bounds.isCurrentMonth && bounds.daysElapsed > 0 && bounds.daysElapsed < bounds.daysInMonth;
    const projectedCurrCents = isPartialCurrentMonth
      ? Math.round((currCents * bounds.daysInMonth) / bounds.daysElapsed)
      : currCents;
    const excessCents = projectedCurrCents - avg3mCents;
    const spikeBps = calculateRateBps(excessCents, avg3mCents);
    if (spikeBps >= 2500 && excessCents >= 8000) {
      alerts.push({
        severity: spikeBps >= 6000 ? 'HIGH' : 'MEDIUM',
        type: 'CATEGORY_SPIKE',
        title: `Pico em ${cat}: +${formatBps(spikeBps)} acima da média de 3 meses`,
        detail: isPartialCurrentMonth
          ? `No ritmo atual, ${cat} deve fechar em ${formatCentsToBrl(projectedCurrCents)} contra média de ${formatCentsToBrl(avg3mCents)}/mês (parcial atual: ${formatCentsToBrl(currCents)}). Voltar à média liberaria ${formatCentsToBrl(excessCents)}/mês.`
          : `Você gastou ${formatCentsToBrl(currCents)} neste período contra uma média de ${formatCentsToBrl(avg3mCents)}/mês. Voltar à média liberaria ${formatCentsToBrl(excessCents)}/mês.`,
        potentialMonthlySavingsCents: excessCents,
        potentialMonthlySavingsBrl: formatCentsToBrl(excessCents),
      });
    }
  }

  // 3) Assinaturas suspeitas de duplicidade
  for (const sub of subs.subscriptions) {
    if (sub.suspectedDuplicate) {
      alerts.push({
        severity: 'MEDIUM',
        type: 'DUPLICATE_SUBSCRIPTION',
        title: `Possível assinatura duplicada: ${sub.merchant}`,
        detail: `Cobranças repetidas de ${sub.monthlyBrl} detectadas no mesmo mês (${sub.annualizedBrl}/ano).`,
        potentialMonthlySavingsCents: sub.monthlyCents,
        potentialMonthlySavingsBrl: sub.monthlyBrl,
      });
    }
  }

  const referenceIncomeCents = getReferenceMonthlyIncomeCents(
    snapshot,
    opts,
    bounds.competenceMonth,
    summary.competence.totalIncomeCents,
  );

  // 4) Ritmo projetado acima da receita de referência
  if (
    bounds.isCurrentMonth &&
    referenceIncomeCents > 0 &&
    summary.competence.projectedMonthExpenseCents > referenceIncomeCents
  ) {
    const deficitCents = summary.competence.projectedMonthExpenseCents - referenceIncomeCents;
    alerts.push({
      severity: 'HIGH',
      type: 'PACE_OVER_INCOME',
      title: 'Ritmo diário de gastos acima da receita do mês',
      detail: `No ritmo atual (${summary.competence.dailyAverageExpenseBrl}/dia), o mês fecha em ${summary.competence.projectedMonthExpenseBrl} contra receita de referência de ${formatCentsToBrl(referenceIncomeCents)} (déficit projetado de ${formatCentsToBrl(deficitCents)}).`,
      potentialMonthlySavingsCents: deficitCents,
      potentialMonthlySavingsBrl: formatCentsToBrl(deficitCents),
    });
  }

  // 5) Comprometimento alto de parcelas/assinaturas de cartão no próximo mês
  const nextMonth = cards.future6MonthsProjection[0];
  if (
    nextMonth &&
    referenceIncomeCents > 0 &&
    calculateRateBps(nextMonth.totalCommittedCents, referenceIncomeCents) >= 3500
  ) {
    const pct = formatBps(
      calculateRateBps(nextMonth.totalCommittedCents, referenceIncomeCents),
    );
    alerts.push({
      severity: 'HIGH',
      type: 'HIGH_INSTALLMENT_COMMITMENT',
      title: `Próxima fatura (${nextMonth.month}) já compromete ${pct} da sua receita`,
      detail: `Você já tem ${nextMonth.totalCommittedBrl} travados em parcelas e assinaturas do cartão para ${nextMonth.month} antes mesmo de fazer compras novas (receita de referência: ${formatCentsToBrl(referenceIncomeCents)}).`,
      potentialMonthlySavingsCents: 0,
      potentialMonthlySavingsBrl: formatCentsToBrl(0),
    });
  }

  const totalPotentialSavingsCents = alerts.reduce((s, a) => s + a.potentialMonthlySavingsCents, 0);

  return {
    securityNote: UNTRUSTED_DATA_SECURITY_NOTE,
    period: bounds,
    referenceMonthlyIncomeCents: referenceIncomeCents,
    referenceMonthlyIncomeBrl: formatCentsToBrl(referenceIncomeCents),
    alertsCount: alerts.length,
    totalPotentialMonthlySavingsCents: totalPotentialSavingsCents,
    totalPotentialMonthlySavingsBrl: formatCentsToBrl(totalPotentialSavingsCents),
    alerts,
  };
}

export function searchTransactions(
  snapshot: PluggySnapshot,
  opts: {
    query?: string;
    month?: string;
    bankKey?: string;
    category?: string;
    ledgerKind?: string;
    minAmountBrl?: number;
    maxAmountBrl?: number;
    includeIgnored?: boolean;
    limit?: number;
    privacyMode: PrivacyMode;
  },
) {
  const q = opts.query?.trim().toLowerCase() ?? '';
  const catFilter = opts.category?.trim().toLowerCase() ?? '';
  const minCents = opts.minAmountBrl != null ? providerAmountToCents(opts.minAmountBrl) : null;
  const maxCents = opts.maxAmountBrl != null ? providerAmountToCents(opts.maxAmountBrl) : null;
  const limit = Math.min(100, Math.max(1, opts.limit ?? 30));

  const filtered = filterTxsByBank(snapshot.transactions, opts.bankKey)
    .filter((t) => {
      if (!opts.includeIgnored && t.isIgnored) return false;
      if (opts.month && !t.effectiveDate.startsWith(opts.month)) return false;
      if (opts.ledgerKind && t.ledgerKind !== opts.ledgerKind) return false;
      if (catFilter && !t.category.toLowerCase().includes(catFilter)) return false;
      if (minCents != null && t.amountCents < minCents) return false;
      if (maxCents != null && t.amountCents > maxCents) return false;
      if (q) {
        const hay = `${t.descriptionRaw} ${t.merchantName ?? ''} ${t.category} ${t.bankName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate) || b.amountCents - a.amountCents);

  const totalAmountCents = filtered.reduce((s, t) => s + t.amountCents, 0);

  return {
    securityNote: UNTRUSTED_DATA_SECURITY_NOTE,
    privacyMode: opts.privacyMode,
    totalMatched: filtered.length,
    returnedCount: Math.min(limit, filtered.length),
    totalAmountCents,
    totalAmountBrl: formatCentsToBrl(totalAmountCents),
    transactions: filtered.slice(0, limit).map((t) => ({
      id: t.id,
      date: t.effectiveDate,
      bankName: t.bankName,
      accountType: t.accountType === 'CREDIT_CARD' ? 'Cartão' : 'Conta',
      kind: t.ledgerKind,
      category: t.category,
      description: formatDescriptionForPrivacy(
        t.merchantName || t.descriptionRaw,
        t.category,
        opts.privacyMode,
      ),
      installment:
        t.installmentNumber && t.totalInstallments
          ? `${t.installmentNumber}/${t.totalInstallments}`
          : null,
      amountCents: t.amountCents,
      amountBrl: formatCentsToBrl(t.amountCents),
      isIgnored: t.isIgnored,
      ignoreReason: t.ignoreReason,
    })),
  };
}

export function generateBriefing(
  snapshot: PluggySnapshot,
  opts: {
    type: 'weekly' | 'closing' | 'monthly';
    month?: string;
    bankKey?: string;
    timezone: string;
    privacyMode: PrivacyMode;
  },
): { title: string; type: string; markdown: string; alertsCount: number } {
  const summary = getMonthSummary(snapshot, opts);
  const cards = getCreditCardsReport(snapshot, opts);
  const leaks = detectFinancialLeaks(snapshot, opts);
  const accounts = getAccountsOverview(snapshot, opts.bankKey);

  const lines: string[] = [];

  if (opts.type === 'closing') {
    const soonCards = [...cards.cards].sort((a, b) => a.daysUntilClosing - b.daysUntilClosing);
    lines.push(`# Alerta de Fechamento de Cartões (${summary.period.competenceMonth})`);
    lines.push('');
    for (const c of soonCards) {
      const urgency = c.daysUntilClosing <= 5 ? '⚠️ FECHA EM BREVE' : '•';
      lines.push(
        `- ${urgency} **${c.bankName}** (${sanitizeUntrustedText(c.name, 40)}): **${c.currentBalanceBrl}** (${c.utilizationPct} do limite) — fecha em **${c.daysUntilClosing} dia(s)** (dia ${c.closingDay}), vence dia ${c.dueDay}.`,
      );
    }
    const next = cards.future6MonthsProjection[0];
    if (next) {
      lines.push('');
      lines.push(
        `📅 **Comprometido para ${next.month}:** ${next.totalCommittedBrl} (${next.installmentsBrl} em parcelas + ${next.expectedSubscriptionsBrl} em assinaturas).`,
      );
    }
    return {
      title: `Alerta de Fechamento de Cartões — ${summary.period.competenceMonth}`,
      type: opts.type,
      markdown: lines.join('\n'),
      alertsCount: soonCards.filter((c) => c.daysUntilClosing <= 5 || c.utilizationBps >= 8000).length,
    };
  }

  const heading =
    opts.type === 'monthly'
      ? `# Fechamento Financeiro — ${summary.period.competenceMonth}`
      : `# Revisão CFO (mês até agora) — ${summary.period.periodStart} a ${summary.period.periodEnd}`;

  lines.push(heading);
  lines.push('');
  lines.push('## Resumo do Período');
  lines.push(`- **Receitas:** ${summary.competence.totalIncomeBrl} (${summary.competence.incomeCount} entradas)`);
  lines.push(`- **Despesas novas:** ${summary.competence.totalExpenseBrl} (${summary.competence.expenseCount} saídas • média ${summary.competence.dailyAverageExpenseBrl}/dia)`);
  lines.push(`- **Balanço (competência):** ${summary.competence.netBalanceBrl} (${summary.competence.savingsRatePct})`);
  lines.push(`- **Caixa real nas contas:** ${summary.realCheckingCashFlow.netCashFlowBrl} (faturas pagas: ${summary.realCheckingCashFlow.billPaymentsBrl})`);
  lines.push(`- **Saldo atual em contas:** ${accounts.totals.checkingBalanceBrl} | **Total nos cartões:** ${accounts.totals.cardBalanceBrl} (${accounts.totals.cardUtilizationPct} do limite)`);

  if (summary.topCategories.length > 0) {
    lines.push('');
    lines.push('## Onde Foi Mais Dinheiro');
    for (const c of summary.topCategories.slice(0, 5)) {
      lines.push(`- **${c.category}:** ${c.totalBrl} (${c.sharePct})`);
    }
  }

  if (leaks.alerts.length > 0) {
    lines.push('');
    lines.push(`## Pontos de Atenção (${leaks.alerts.length})`);
    for (const a of leaks.alerts.slice(0, 5)) {
      lines.push(`- **[${a.severity}] ${a.title}** — ${a.detail}`);
    }
  }

  return {
    title: heading.replace(/^#\s+/, ''),
    type: opts.type,
    markdown: lines.join('\n'),
    alertsCount: leaks.alerts.length,
  };
}
