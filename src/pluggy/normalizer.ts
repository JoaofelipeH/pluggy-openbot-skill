import { inferBankBrand, type BankBrandInfo } from '../bank.js';
import { formatDateInTimezone, providerAmountToCents } from '../money.js';

export type AccountType = 'CHECKING' | 'SAVINGS' | 'CREDIT_CARD';
export type LedgerKind =
  | 'INCOME'
  | 'EXPENSE'
  | 'INTERNAL_TRANSFER'
  | 'CREDIT_CARD_PAYMENT'
  | 'REFUND';

export interface NormalizedAccount {
  id: string;
  itemId: string;
  institutionName: string;
  bankKey: string;
  bankName: string;
  bankColor: string;
  type: AccountType;
  name: string;
  mask: string | null;
  currencyCode: string;
  currentBalanceCents: number;
  creditCard: {
    brand: string | null;
    creditLimitCents: number;
    availableLimitCents: number;
    usedLimitCents: number;
    closingDay: number;
    dueDay: number;
  } | null;
}

export interface NormalizedBill {
  id: string;
  accountId: string;
  dueDate: string;
  competenceMonth: string;
  totalAmountCents: number;
  minimumPaymentCents: number | null;
}

export interface NormalizedTransaction {
  id: string;
  accountId: string;
  accountName: string;
  accountType: AccountType;
  bankKey: string;
  bankName: string;
  direction: 'CREDIT' | 'DEBIT';
  ledgerKind: LedgerKind;
  amountCents: number;
  purchaseDate: string;
  postedDate: string;
  effectiveDate: string;
  /** Mês de competência do lançamento (data efetiva no fuso local: compra/gasto do mês). */
  competenceMonth: string;
  /** Mês de vencimento da fatura vinculada (quando existir); não é usado como competência. */
  billMonth: string | null;
  descriptionRaw: string;
  descriptionNormalized: string;
  merchantName: string | null;
  category: string;
  installmentNumber: number | null;
  totalInstallments: number | null;
  billId: string | null;
  isPending: boolean;
  isIgnored: boolean;
  ignoreReason: string | null;
}

export interface RawPluggyTransaction {
  id: string;
  description: string;
  descriptionRaw?: string | null;
  amount: number;
  type?: string;
  date: Date | string;
  status?: string | null;
  category?: string | null;
  merchant?: { name?: string | null; businessName?: string | null } | null;
  creditCardMetadata?: {
    billId?: string | null;
    installmentNumber?: number | null;
    totalInstallments?: number | null;
    totalAmount?: number | null;
    purchaseDate?: Date | string | null;
  } | null;
}

const BILL_PAYMENT_PATTERNS = [
  /PAGAMENTO.*FATURA/,
  /PGTO.*FATURA/,
  /PAGTO.*CARTAO/,
  /FATURA.*CARTAO/,
  /CREDITO.*PAGAMENTO/,
  /PAGAMENTO\s+RECEBIDO/,
  /PAGAMENTO\s+COM\s+SALDO/,
  /CREDITO\s+DE\s+PARCELAMENTO/,
];

const REFUND_PATTERNS = [
  /\bESTORNO\b/,
  /\bREEMBOLSO\b/,
  /\bDEVOLUCAO\b/,
  /\bCHARGEBACK\b/,
  /\bCASHBACK\b/,
];

const INTERNAL_TRANSFER_PATTERNS = [
  /VALOR\s+ADICIONADO\s+NA\s+CONTA\s+POR\s+CARTAO/,
  /PIX\s+NO\s+CREDITO/,
  /RESGATE\s+RDB/,
  /APLICACAO\s+RDB/,
];

const REFINANCING_NOISE_PATTERNS = [
  /DESCONTO\s+DE\s+ANTECIPACAO/,
  /DESCONTO\s*\(NUFINANCEIRA\)/,
  /ENCERRAMENTO\s+DE\s+DIVIDA/,
];

const PLUGGY_CATEGORY_PT: Record<string, string> = {
  'eating out': 'Restaurantes & Cafés',
  'food delivery': 'Delivery',
  groceries: 'Supermercado',
  supermarkets: 'Supermercado',
  transportation: 'Transporte & Mobilidade',
  'taxi and ride-hailing': 'Transporte & Mobilidade',
  'public transportation': 'Transporte & Mobilidade',
  'gas stations': 'Transporte & Mobilidade',
  'vehicle maintenance': 'Transporte & Mobilidade',
  automotive: 'Transporte & Mobilidade',
  shopping: 'Compras & Vestuário',
  clothing: 'Compras & Vestuário',
  electronics: 'Compras & Vestuário',
  'online shopping': 'Compras & Vestuário',
  houseware: 'Compras & Vestuário',
  'office supplies': 'Compras & Vestuário',
  bookstore: 'Educação',
  books: 'Educação',
  'digital services': 'Assinaturas & Streaming',
  subscriptions: 'Assinaturas & Streaming',
  streaming: 'Assinaturas & Streaming',
  telecom: 'Contas & Utilidades',
  telecommunications: 'Contas & Utilidades',
  utilities: 'Contas & Utilidades',
  electricity: 'Contas & Utilidades',
  internet: 'Contas & Utilidades',
  insurance: 'Contas & Utilidades',
  healthcare: 'Saúde & Farmácia',
  pharmacy: 'Saúde & Farmácia',
  wellness: 'Saúde & Farmácia',
  'pet supplies and vet': 'Saúde & Farmácia',
  education: 'Educação',
  school: 'Educação',
  housing: 'Moradia',
  rent: 'Moradia',
  home: 'Moradia',
  entertainment: 'Lazer & Viagens',
  leisure: 'Lazer & Viagens',
  travel: 'Lazer & Viagens',
  'loans and financing': 'Empréstimos & Financiamentos',
  'interest charged': 'Impostos & Tarifas',
  'bank fees': 'Impostos & Tarifas',
  taxes: 'Impostos & Tarifas',
  services: 'Serviços & Pix',
  transfers: 'Serviços & Pix',
  'transfer - pix': 'Serviços & Pix',
  salary: 'Salário & Renda',
  income: 'Salário & Renda',
};

const HEURISTIC_CATEGORIES: Array<{ pattern: RegExp; category: string }> = [
  { pattern: /\b(IFOOD|RAPPI|AIQFOME|UBER\s*EATS|ZE\s*DELIVERY)\b/, category: 'Delivery' },
  { pattern: /\b(UBER|99APP|99POP|CABIFY|ESTACIONA|POSTO|COMBUSTIVEL|IPIRANGA|SHELL|PETROBRAS|OFICINA|MECANICA|PNEU)\b/, category: 'Transporte & Mobilidade' },
  { pattern: /\b(AMAZON|MERCADOLIVRE|MERCADO\s*LIVRE|SHOPEE|SHEIN|MAGALU|MAGAZINE|RENNER|RIACHUELO|ZARA|NIKE|ADIDAS|CENTAURO|KABUM)\b/, category: 'Compras & Vestuário' },
  { pattern: /\b(SUPERMERC|ATACAD|CARREFOUR|ASSAI|ZAFFARI|STOK\s*CENTER|VIEZZER|BOURBON|PAO\s*DE\s*ACUCAR|MERCADO(?!\s*(LIVRE|PAGO))\b)/, category: 'Supermercado' },
  { pattern: /\b(NETFLIX|SPOTIFY|DISNEY|MAX|HBO|PRIME\s*VIDEO|YOUTUBE|APPLE\.COM|GOOGLE\s*ONE|ICLOUD|CHATGPT|OPENAI|CLAUDE|GITHUB|CANVA|ADOBE)\b/, category: 'Assinaturas & Streaming' },
  { pattern: /\b(FARMACIA|DROGARIA|PANVEL|SAO\s*JOAO|RAIA|DROGASIL|PACHECO|CLINICA|HOSPITAL|ODONTO|LAB\b|PET\b|VETERIN)\b/, category: 'Saúde & Farmácia' },
  { pattern: /\b(RESTAURANTE|PADARIA|CAFE|CAFETERIA|LANCH|BURGER|PIZZA|SUSHI|BAR\b|CHURRASC|MCDONALD|BK\b|STARBUCKS)\b/, category: 'Restaurantes & Cafés' },
  { pattern: /\b(RENEGOCIACAO|EMPRESTIMO|FINANCIAMENTO|PARCELAMENTO\s+DE\s+FATURA)\b/, category: 'Empréstimos & Financiamentos' },
  { pattern: /\b(IOF|JUROS|TARIFA|MINISTERIO\s+DA\s+FAZENDA|IMPOSTO|MULTA)\b/, category: 'Impostos & Tarifas' },
  { pattern: /\b(VIVO|CLARO|TIM|OI\b|VERO|ENERGIA|AGUA|LUZ|GAS|CONDOMINIO|ALUGUEL|SEGURO)\b/, category: 'Contas & Utilidades' },
  { pattern: /\b(FACULDADE|UNIVERSIDADE|ESCOLA|CURSO|UDEMY|ALURA|SOCIEDADE\s+PORVIR|LIVRARIA|PAPELARIA)\b/, category: 'Educação' },
  { pattern: /\b(CINEMA|TEATRO|SHOW\b|PARQUE|HOTEL|VIAGEM|LATAM|GOL\b|AZUL\b|BOOKING|AIRBNB|INGRESSO)\b/, category: 'Lazer & Viagens' },
];

export function normalizeText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function categorizeTransaction(
  descriptionNormalized: string,
  merchantName: string | null,
  providerCategory: string | null | undefined,
  ledgerKind: LedgerKind,
): string {
  if (ledgerKind === 'INCOME') return 'Salário & Renda';
  if (ledgerKind === 'CREDIT_CARD_PAYMENT') return 'Pagamento de Fatura';
  if (ledgerKind === 'INTERNAL_TRANSFER') return 'Transferência Interna';

  const haystack = `${descriptionNormalized} ${normalizeText(merchantName ?? '')}`;
  for (const rule of HEURISTIC_CATEGORIES) {
    if (rule.pattern.test(haystack)) {
      return rule.category;
    }
  }

  if (providerCategory) {
    const mapped = PLUGGY_CATEGORY_PT[providerCategory.trim().toLowerCase()];
    if (mapped) return mapped;
  }

  return 'Outros Gastos';
}

export function normalizeAccounts(
  rawAccounts: Array<{
    id: string;
    itemId: string;
    institutionName: string;
    type: string;
    subtype?: string | null;
    name: string;
    marketingName?: string | null;
    number?: string | null;
    currencyCode?: string | null;
    balance?: number | null;
    creditData?: {
      brand?: string | null;
      creditLimit?: number | null;
      availableCreditLimit?: number | null;
      balanceCloseDate?: Date | string | null;
      balanceDueDate?: Date | string | null;
    } | null;
  }>,
): NormalizedAccount[] {
  const fallbackByItem = new Map<string, BankBrandInfo>();
  for (const acc of rawAccounts) {
    if (fallbackByItem.has(acc.itemId)) continue;
    const probe = inferBankBrand(acc.marketingName || acc.name, acc.institutionName, null);
    if (probe.bankColor !== '#145935') {
      fallbackByItem.set(acc.itemId, probe);
    }
  }

  return rawAccounts.map((acc) => {
    const displayName = (acc.marketingName || acc.name || 'Conta').trim();
    const brand = inferBankBrand(
      displayName,
      acc.institutionName,
      fallbackByItem.get(acc.itemId) ?? null,
    );

    let mappedType: AccountType = 'CHECKING';
    if (acc.type === 'CREDIT') mappedType = 'CREDIT_CARD';
    else if (acc.subtype === 'SAVINGS_ACCOUNT') mappedType = 'SAVINGS';

    let creditCard: NormalizedAccount['creditCard'] = null;
    if (mappedType === 'CREDIT_CARD') {
      const limitCents = providerAmountToCents(acc.creditData?.creditLimit ?? 0);
      const availCents = providerAmountToCents(acc.creditData?.availableCreditLimit ?? 0);
      const usedCents = Math.max(0, limitCents - availCents);
      const closingDay = acc.creditData?.balanceCloseDate
        ? new Date(acc.creditData.balanceCloseDate).getUTCDate()
        : 25;
      const dueDay = acc.creditData?.balanceDueDate
        ? new Date(acc.creditData.balanceDueDate).getUTCDate()
        : 5;

      creditCard = {
        brand: acc.creditData?.brand ?? null,
        creditLimitCents: limitCents,
        availableLimitCents: availCents,
        usedLimitCents: usedCents,
        closingDay,
        dueDay,
      };
    }

    return {
      id: acc.id,
      itemId: acc.itemId,
      institutionName: acc.institutionName,
      bankKey: brand.bankKey,
      bankName: brand.bankName,
      bankColor: brand.bankColor,
      type: mappedType,
      name: displayName,
      mask: acc.number ? String(acc.number).slice(-4) : null,
      currencyCode: acc.currencyCode || 'BRL',
      currentBalanceCents: providerAmountToCents(acc.balance ?? 0),
      creditCard,
    };
  });
}

export function normalizeTransactionsForAccount(params: {
  account: NormalizedAccount;
  rawTransactions: RawPluggyTransaction[];
  billMonthById: Map<string, string>;
  timezone?: string;
}): NormalizedTransaction[] {
  const { account, rawTransactions, billMonthById, timezone = 'UTC' } = params;

  return rawTransactions.map((tx) => {
    const amountCents = Math.abs(providerAmountToCents(tx.amount));
    const direction: 'CREDIT' | 'DEBIT' = tx.type === 'CREDIT' ? 'CREDIT' : 'DEBIT';

    const descriptionRaw = (tx.descriptionRaw || tx.description || 'Transação sem descrição').trim();
    const descriptionNormalized = normalizeText(tx.description || descriptionRaw);
    const merchantName = (tx.merchant?.businessName || tx.merchant?.name)?.trim() || null;

    const postedDate = formatDateInTimezone(tx.date, timezone);
    const purchaseDate = tx.creditCardMetadata?.purchaseDate
      ? formatDateInTimezone(tx.creditCardMetadata.purchaseDate, timezone)
      : postedDate;

    const billId = tx.creditCardMetadata?.billId ?? null;
    const billMonth = billId ? (billMonthById.get(billId) ?? null) : null;
    // Competência = mês do lançamento/compra no fuso local; vencimento da fatura fica em billMonth.
    const competenceMonth = postedDate.slice(0, 7);

    const looksLikeBillPayment =
      tx.category?.toLowerCase() === 'credit card payment' ||
      BILL_PAYMENT_PATTERNS.some((re) => re.test(descriptionNormalized));

    const looksLikeRefund = REFUND_PATTERNS.some((re) => re.test(descriptionNormalized));

    const looksLikeInternalTransfer =
      tx.category?.toLowerCase().includes('same person transfer') ||
      tx.category?.toLowerCase() === 'transfer - internal' ||
      INTERNAL_TRANSFER_PATTERNS.some((re) => re.test(descriptionNormalized));

    let ledgerKind: LedgerKind;
    if (account.type === 'CREDIT_CARD') {
      if (direction === 'DEBIT') {
        ledgerKind = 'EXPENSE';
      } else {
        ledgerKind = looksLikeBillPayment ? 'CREDIT_CARD_PAYMENT' : 'REFUND';
      }
    } else {
      if (looksLikeInternalTransfer) {
        ledgerKind = 'INTERNAL_TRANSFER';
      } else if (direction === 'CREDIT') {
        ledgerKind = looksLikeRefund ? 'REFUND' : 'INCOME';
      } else {
        ledgerKind = looksLikeBillPayment ? 'CREDIT_CARD_PAYMENT' : 'EXPENSE';
      }
    }

    let isIgnored = false;
    let ignoreReason: string | null = null;
    if (
      account.type === 'CREDIT_CARD' &&
      REFINANCING_NOISE_PATTERNS.some((re) => re.test(descriptionNormalized))
    ) {
      isIgnored = true;
      ignoreReason = 'Ajuste contábil de refinanciamento/antecipação';
    }

    const category = categorizeTransaction(
      descriptionNormalized,
      merchantName,
      tx.category,
      ledgerKind,
    );

    return {
      id: tx.id,
      accountId: account.id,
      accountName: account.name,
      accountType: account.type,
      bankKey: account.bankKey,
      bankName: account.bankName,
      direction,
      ledgerKind,
      amountCents,
      purchaseDate,
      postedDate,
      effectiveDate: postedDate,
      competenceMonth,
      billMonth,
      descriptionRaw,
      descriptionNormalized,
      merchantName,
      category,
      installmentNumber: tx.creditCardMetadata?.installmentNumber ?? null,
      totalInstallments: tx.creditCardMetadata?.totalInstallments ?? null,
      billId,
      isPending: tx.status === 'PENDING',
      isIgnored,
      ignoreReason,
    };
  });
}

/**
 * Aplica proteções anti-dupla contagem sobre todo o conjunto de transações:
 * 1) Pareia transferências internas entre contas próprias (mesmo valor, ±1 dia).
 * 2) Isola blocos de parcelas aceleradas de renegociação lançadas na mesma data (ex: Nubank 2/5..5/5).
 */
export function applyAntiDoubleCount(transactions: NormalizedTransaction[]): NormalizedTransaction[] {
  // 1) Pareamento de transferências entre contas bancárias próprias
  const bankDebits = transactions.filter(
    (t) => t.accountType !== 'CREDIT_CARD' && t.direction === 'DEBIT' && t.ledgerKind === 'EXPENSE',
  );
  const bankCredits = transactions.filter(
    (t) => t.accountType !== 'CREDIT_CARD' && t.direction === 'CREDIT' && t.ledgerKind === 'INCOME',
  );
  const matchedCreditIds = new Set<string>();

  for (const debit of bankDebits) {
    const debitMs = new Date(`${debit.effectiveDate}T12:00:00Z`).getTime();
    const match = bankCredits.find((credit) => {
      if (matchedCreditIds.has(credit.id)) return false;
      if (credit.accountId === debit.accountId) return false;
      if (credit.amountCents !== debit.amountCents) return false;
      const creditMs = new Date(`${credit.effectiveDate}T12:00:00Z`).getTime();
      return Math.abs(debitMs - creditMs) <= 86_400_000;
    });

    if (match) {
      matchedCreditIds.add(match.id);
      debit.ledgerKind = 'INTERNAL_TRANSFER';
      debit.category = 'Transferência Interna';
      match.ledgerKind = 'INTERNAL_TRANSFER';
      match.category = 'Transferência Interna';
    }
  }

  // 2) Isolamento de blocos de parcelas aceleradas de renegociação na mesma postedDate
  const groups = new Map<string, NormalizedTransaction[]>();
  for (const tx of transactions) {
    if (
      tx.accountType !== 'CREDIT_CARD' ||
      tx.ledgerKind !== 'EXPENSE' ||
      tx.isIgnored ||
      !tx.totalInstallments ||
      tx.totalInstallments < 2
    ) {
      continue;
    }
    if (!/(RENEGOCIACAO|PARCELAMENTO\s+DE\s+FATURA)/.test(tx.descriptionNormalized)) {
      continue;
    }
    const key = `${tx.accountId}|${tx.postedDate}|${tx.descriptionNormalized}|${tx.amountCents}`;
    const list = groups.get(key) ?? [];
    list.push(tx);
    groups.set(key, list);
  }

  for (const group of groups.values()) {
    if (group.length >= 2) {
      for (const tx of group) {
        tx.isIgnored = true;
        tx.ignoreReason = 'Parcela acelerada por refinanciamento no cartão';
      }
    }
  }

  return transactions;
}
