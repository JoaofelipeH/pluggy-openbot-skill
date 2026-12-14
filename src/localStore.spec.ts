import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  persistPluggyCredentials,
  resolvePluggyCredentials,
} from './config.js';
import {
  addLocalItemId,
  getLocalStorePath,
  loadLocalStore,
  saveLocalStore,
} from './localStore.js';

const dirs: string[] = [];

function makeDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pluggy-mcp-store-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('armazenamento local e resolução de credenciais', () => {
  it('salva config com permissão 0600, deduplica itens e faz merge com ambiente', () => {
    const dir = makeDir();
    const env = { PLUGGY_MCP_DATA_DIR: dir } as NodeJS.ProcessEnv;

    const storePath = saveLocalStore(
      {
        version: 1,
        clientId: 'local-client',
        clientSecret: 'local-secret',
        itemIds: ['item-a', 'item-a', ' item-b '],
        settings: { privacyMode: 'aggregated', timezone: 'America/Sao_Paulo', historyDays: 90 },
      },
      env,
    );
    expect(storePath).toBe(getLocalStorePath(env));
    expect(statSync(storePath).mode & 0o777).toBe(0o600);
    expect(loadLocalStore(env)).toMatchObject({
      clientId: 'local-client',
      clientSecret: 'local-secret',
      itemIds: ['item-a', 'item-b'],
      settings: { privacyMode: 'aggregated', timezone: 'America/Sao_Paulo', historyDays: 90 },
    });

    const merged = resolvePluggyCredentials({
      PLUGGY_MCP_DATA_DIR: dir,
      PLUGGY_CLIENT_ID: 'env-client',
      PLUGGY_ITEM_IDS: 'item-b,item-c',
    } as NodeJS.ProcessEnv);
    expect(merged.clientId).toBe('env-client');
    expect(merged.clientSecret).toBe('local-secret');
    expect(merged.itemIds).toEqual(['item-b', 'item-c', 'item-a']);
  });

  it('adiciona itemId sem duplicar e persiste novas credenciais', () => {
    const dir = makeDir();
    const env = { PLUGGY_MCP_DATA_DIR: dir } as NodeJS.ProcessEnv;
    addLocalItemId('item-1', env);
    addLocalItemId('item-1', env);
    addLocalItemId('item-2', env);
    const storePath = persistPluggyCredentials(
      { clientId: 'cid', clientSecret: 'csec' },
      env,
    );
    expect(storePath).toBe(getLocalStorePath(env));
    const store = loadLocalStore(env);
    expect(store.itemIds).toEqual(['item-1', 'item-2']);
    expect(store.clientId).toBe('cid');
    expect(store.clientSecret).toBe('csec');
    expect(statSync(storePath).mode & 0o777).toBe(0o600);
  });
});
