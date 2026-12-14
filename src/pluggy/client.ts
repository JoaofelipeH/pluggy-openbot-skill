import { PluggyClient } from 'pluggy-sdk';
import { resolvePluggyCredentials, type AppConfig } from '../config.js';
import { formatDateInTimezone, providerAmountToCents } from '../money.js';
import {
  applyAntiDoubleCount,
  normalizeAccounts,
  normalizeTransactionsForAccount,
  type NormalizedAccount,
  type NormalizedBill,
  type NormalizedTransaction,
  type RawPluggyTransaction,
} from './normalizer.js';

export interface PluggySnapshot {
  fetchedAt: string;
  items: Array<{
    itemId: string;
    institutionName: string;
    status: string;
    lastUpdatedAt: string | null;
  }>;
  accounts: NormalizedAccount[];
  bills: NormalizedBill[];
  transactions: NormalizedTransaction[];
}

export class PluggyDataClient {
  private readonly sdk: PluggyClient;
  private cache: { expiresAt: number; signature: string; snapshot: PluggySnapshot } | null = null;
  private inflight: Promise<PluggySnapshot> | null = null;

  constructor(private readonly config: AppConfig) {
    this.sdk = new PluggyClient({
      clientId: config.pluggyClientId,
      clientSecret: config.pluggyClientSecret,
    });
  }

  clearCache(): void {
    this.cache = null;
  }

  private resolveItemIds(): string[] {
    const fromStore = resolvePluggyCredentials().itemIds;
    return Array.from(new Set([...this.config.pluggyItemIds, ...fromStore]));
  }

  async getSnapshot(forceRefresh = false): Promise<PluggySnapshot> {
    const itemIds = this.resolveItemIds();
    const signature = itemIds.join(',');
    if (
      !forceRefresh &&
      this.cache &&
      this.cache.signature === signature &&
      Date.now() < this.cache.expiresAt
    ) {
      return this.cache.snapshot;
    }
    if (this.inflight) {
      return this.inflight;
    }

    this.inflight = this.fetchFreshSnapshot(itemIds)
      .then((snapshot) => {
        this.cache = {
          expiresAt: Date.now() + this.config.cacheTtlMs,
          signature,
          snapshot,
        };
        return snapshot;
      })
      .finally(() => {
        this.inflight = null;
      });

    return this.inflight;
  }

  private async fetchFreshSnapshot(itemIds: string[]): Promise<PluggySnapshot> {
    const fromDate = formatDateInTimezone(
      new Date(Date.now() - this.config.historyDays * 86_400_000),
      this.config.timezone,
    );

    const itemsSummary: PluggySnapshot['items'] = [];
    const rawAccountsAll: Parameters<typeof normalizeAccounts>[0] = [];

    for (const itemId of itemIds) {
      const [item, accountsRes] = await Promise.all([
        this.sdk.fetchItem(itemId),
        this.sdk.fetchAccounts(itemId),
      ]);

      const institutionName = item.connector?.name ?? 'Instituição Open Finance';
      itemsSummary.push({
        itemId: item.id,
        institutionName,
        status: item.status,
        lastUpdatedAt: item.lastUpdatedAt ? new Date(item.lastUpdatedAt).toISOString() : null,
      });

      for (const acc of accountsRes.results) {
        rawAccountsAll.push({
          id: acc.id,
          itemId: item.id,
          institutionName,
          type: acc.type,
          subtype: acc.subtype,
          name: acc.name,
          marketingName: acc.marketingName,
          number: acc.number,
          currencyCode: acc.currencyCode,
          balance: acc.balance,
          creditData: acc.creditData ?? null,
        });
      }
    }

    const accounts = normalizeAccounts(rawAccountsAll);
    const bills: NormalizedBill[] = [];
    const allTransactions: NormalizedTransaction[] = [];

    // Busca faturas (cartões) e transações (v2 cursor) em paralelo por conta
    await Promise.all(
      accounts.map(async (account) => {
        const billMonthById = new Map<string, string>();

        if (account.type === 'CREDIT_CARD') {
          try {
            const billsRes = await this.sdk.fetchCreditCardBills(account.id);
            for (const b of billsRes.results) {
              const dueDate = formatDateInTimezone(b.dueDate, this.config.timezone);
              const competenceMonth = dueDate.slice(0, 7);
              billMonthById.set(b.id, competenceMonth);
              bills.push({
                id: b.id,
                accountId: account.id,
                dueDate,
                competenceMonth,
                totalAmountCents: providerAmountToCents(b.totalAmount ?? 0),
                minimumPaymentCents:
                  b.minimumPaymentAmount != null
                    ? providerAmountToCents(b.minimumPaymentAmount)
                    : null,
              });
            }
          } catch {
            // Alguns conectores não expõem endpoint de faturas; segue normalmente
          }
        }

        const rawTxs = (await this.sdk.fetchAllTransactions(account.id, {
          dateFrom: fromDate,
        })) as unknown as RawPluggyTransaction[];

        const normalized = normalizeTransactionsForAccount({
          account,
          rawTransactions: rawTxs,
          billMonthById,
          timezone: this.config.timezone,
        });
        allTransactions.push(...normalized);
      }),
    );

    applyAntiDoubleCount(allTransactions);

    return {
      fetchedAt: new Date().toISOString(),
      items: itemsSummary,
      accounts,
      bills,
      transactions: allTransactions,
    };
  }
}
