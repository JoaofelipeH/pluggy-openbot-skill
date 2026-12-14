import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export interface LocalStoreSettings {
  privacyMode?: 'detailed' | 'aggregated';
  timezone?: string;
  cacheTtlSeconds?: number;
  historyDays?: number;
}

export interface LocalStoreData {
  version: 1;
  clientId?: string;
  clientSecret?: string;
  itemIds: string[];
  settings?: LocalStoreSettings;
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.map((v) => v.trim()).filter(Boolean)));
}

export function resolveDataDir(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env.PLUGGY_MCP_DATA_DIR?.trim();
  if (explicit) return resolve(explicit);
  return join(homedir(), '.config', 'pluggy-openfinance-mcp');
}

export function getLocalStorePath(env: NodeJS.ProcessEnv = process.env): string {
  return join(resolveDataDir(env), 'config.json');
}

export function loadLocalStore(env: NodeJS.ProcessEnv = process.env): LocalStoreData {
  const storePath = getLocalStorePath(env);
  if (!existsSync(storePath)) {
    return { version: 1, itemIds: [] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(storePath, 'utf8'));
  } catch {
    throw new Error(
      `Arquivo de configuração local inválido em ${storePath}. Corrija ou remova o arquivo e rode o connect novamente.`,
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Arquivo de configuração local inválido em ${storePath}.`);
  }
  const record = parsed as Record<string, unknown>;
  const itemIds = Array.isArray(record.itemIds)
    ? record.itemIds.filter((v): v is string => typeof v === 'string')
    : [];

  let settings: LocalStoreSettings | undefined;
  if (record.settings && typeof record.settings === 'object' && !Array.isArray(record.settings)) {
    const raw = record.settings as Record<string, unknown>;
    settings = {};
    if (raw.privacyMode === 'detailed' || raw.privacyMode === 'aggregated') {
      settings.privacyMode = raw.privacyMode;
    }
    if (typeof raw.timezone === 'string' && raw.timezone.trim()) settings.timezone = raw.timezone.trim();
    if (typeof raw.cacheTtlSeconds === 'number' && Number.isInteger(raw.cacheTtlSeconds)) {
      settings.cacheTtlSeconds = raw.cacheTtlSeconds;
    }
    if (typeof raw.historyDays === 'number' && Number.isInteger(raw.historyDays)) {
      settings.historyDays = raw.historyDays;
    }
    if (Object.keys(settings).length === 0) settings = undefined;
  }

  return {
    version: 1,
    clientId: typeof record.clientId === 'string' && record.clientId.trim() ? record.clientId.trim() : undefined,
    clientSecret:
      typeof record.clientSecret === 'string' && record.clientSecret.trim()
        ? record.clientSecret.trim()
        : undefined,
    itemIds: uniqueStrings(itemIds),
    ...(settings ? { settings } : {}),
  };
}

export function saveLocalStore(store: LocalStoreData, env: NodeJS.ProcessEnv = process.env): string {
  const storePath = getLocalStorePath(env);
  const dir = dirname(storePath);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    chmodSync(dir, 0o700);
  } catch {
    // melhor esforço em sistemas de arquivos sem suporte a chmod
  }

  const normalized: LocalStoreData = {
    version: 1,
    ...(store.clientId?.trim() ? { clientId: store.clientId.trim() } : {}),
    ...(store.clientSecret?.trim() ? { clientSecret: store.clientSecret.trim() } : {}),
    itemIds: uniqueStrings(store.itemIds),
    ...(store.settings && Object.keys(store.settings).length > 0
      ? { settings: store.settings }
      : {}),
  };

  const tmpPath = `${storePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmpPath, `${JSON.stringify(normalized, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmpPath, storePath);
  try {
    chmodSync(storePath, 0o600);
  } catch {
    // melhor esforço
  }
  return storePath;
}

export function addLocalItemId(itemId: string, env: NodeJS.ProcessEnv = process.env): {
  store: LocalStoreData;
  storePath: string;
} {
  const clean = itemId.trim();
  if (!clean) throw new Error('itemId vazio.');
  const store = loadLocalStore(env);
  if (!store.itemIds.includes(clean)) {
    store.itemIds.push(clean);
  }
  const storePath = saveLocalStore(store, env);
  return { store, storePath };
}
