import { z } from 'zod';
import { loadLocalStore, saveLocalStore, type LocalStoreData } from './localStore.js';

const settingsSchema = z.object({
  PRIVACY_MODE: z.enum(['detailed', 'aggregated']).default('detailed'),
  TIMEZONE: z.string().default('America/Sao_Paulo'),
  CACHE_TTL_SECONDS: z.coerce.number().int().min(10).max(3600).default(300),
  HISTORY_DAYS: z.coerce.number().int().min(30).max(365).default(120),
});

export interface AppConfig {
  pluggyClientId: string;
  pluggyClientSecret: string;
  pluggyItemIds: string[];
  privacyMode: 'detailed' | 'aggregated';
  timezone: string;
  cacheTtlMs: number;
  historyDays: number;
}

export interface ResolvedPluggyCredentials {
  clientId: string | null;
  clientSecret: string | null;
  itemIds: string[];
  store: LocalStoreData;
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.map((v) => v.trim()).filter(Boolean)));
}

/**
 * Resolve credenciais efetivas: configuração local (`pluggy-connect`) é a fonte principal;
 * variáveis de ambiente, se presentes (ex.: OpenBot/CI), têm prioridade.
 */
export function resolvePluggyCredentials(
  env: NodeJS.ProcessEnv = process.env,
): ResolvedPluggyCredentials {
  const store = loadLocalStore(env);
  const envItems = (env.PLUGGY_ITEM_IDS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const clientId = env.PLUGGY_CLIENT_ID?.trim() || store.clientId || null;
  const clientSecret = env.PLUGGY_CLIENT_SECRET?.trim() || store.clientSecret || null;
  return {
    clientId,
    clientSecret,
    itemIds: uniqueStrings([...envItems, ...store.itemIds]),
    store,
  };
}

export function persistPluggyCredentials(
  credentials: { clientId: string; clientSecret: string },
  env: NodeJS.ProcessEnv = process.env,
): string {
  const store = loadLocalStore(env);
  store.clientId = credentials.clientId.trim();
  store.clientSecret = credentials.clientSecret.trim();
  return saveLocalStore(store, env);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const credentials = resolvePluggyCredentials(env);
  if (!credentials.clientId || !credentials.clientSecret) {
    throw new Error(
      'Credenciais da Pluggy ausentes. Rode o connect local uma vez no navegador (`pluggy-connect` ou `npm run connect`).',
    );
  }

  const storeSettings = credentials.store.settings ?? {};
  const parsed = settingsSchema.safeParse({
    PRIVACY_MODE: env.PRIVACY_MODE?.trim() || storeSettings.privacyMode,
    TIMEZONE: env.TIMEZONE?.trim() || storeSettings.timezone,
    CACHE_TTL_SECONDS:
      env.CACHE_TTL_SECONDS != null && env.CACHE_TTL_SECONDS !== ''
        ? env.CACHE_TTL_SECONDS
        : storeSettings.cacheTtlSeconds,
    HISTORY_DAYS:
      env.HISTORY_DAYS != null && env.HISTORY_DAYS !== ''
        ? env.HISTORY_DAYS
        : storeSettings.historyDays,
  });
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `- ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Configuração inválida:\n${issues}`);
  }

  const d = parsed.data;
  return {
    pluggyClientId: credentials.clientId,
    pluggyClientSecret: credentials.clientSecret,
    pluggyItemIds: credentials.itemIds,
    privacyMode: d.PRIVACY_MODE,
    timezone: d.TIMEZONE,
    cacheTtlMs: d.CACHE_TTL_SECONDS * 1000,
    historyDays: d.HISTORY_DAYS,
  };
}
