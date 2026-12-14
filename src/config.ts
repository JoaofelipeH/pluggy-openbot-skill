import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  PLUGGY_CLIENT_ID: z.string().min(1, 'PLUGGY_CLIENT_ID é obrigatório'),
  PLUGGY_CLIENT_SECRET: z.string().min(1, 'PLUGGY_CLIENT_SECRET é obrigatório'),
  PLUGGY_ITEM_IDS: z
    .string()
    .min(1, 'PLUGGY_ITEM_IDS é obrigatório (um ou mais UUIDs separados por vírgula)'),
  PRIVACY_MODE: z.enum(['detailed', 'aggregated']).default('detailed'),
  TIMEZONE: z.string().default('America/Sao_Paulo'),
  CACHE_TTL_SECONDS: z.coerce.number().int().min(10).max(3600).default(300),
  HISTORY_DAYS: z.coerce.number().int().min(30).max(365).default(120),
  MCP_TRANSPORT: z.enum(['stdio', 'http']).default('stdio'),
  MCP_HTTP_HOST: z.string().default('127.0.0.1'),
  MCP_HTTP_PORT: z.coerce.number().int().min(1).max(65535).default(3333),
  MCP_HTTP_TOKEN: z.string().optional(),
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_CHAT_ID: z.string().optional(),
  DISCORD_WEBHOOK_URL: z.string().optional(),
  GENERIC_WEBHOOK_URL: z.string().optional(),
});

export interface AppConfig {
  pluggyClientId: string;
  pluggyClientSecret: string;
  pluggyItemIds: string[];
  privacyMode: 'detailed' | 'aggregated';
  timezone: string;
  cacheTtlMs: number;
  historyDays: number;
  transport: 'stdio' | 'http';
  httpHost: string;
  httpPort: number;
  httpToken: string | null;
  telegramBotToken: string | null;
  telegramChatId: string | null;
  discordWebhookUrl: string | null;
  genericWebhookUrl: string | null;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `- ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Configuração inválida no ambiente (.env):\n${issues}`);
  }

  const d = parsed.data;
  const itemIds = d.PLUGGY_ITEM_IDS.split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (itemIds.length === 0) {
    throw new Error('PLUGGY_ITEM_IDS precisa conter ao menos 1 Item ID válido.');
  }

  return {
    pluggyClientId: d.PLUGGY_CLIENT_ID.trim(),
    pluggyClientSecret: d.PLUGGY_CLIENT_SECRET.trim(),
    pluggyItemIds: itemIds,
    privacyMode: d.PRIVACY_MODE,
    timezone: d.TIMEZONE,
    cacheTtlMs: d.CACHE_TTL_SECONDS * 1000,
    historyDays: d.HISTORY_DAYS,
    transport: d.MCP_TRANSPORT,
    httpHost: d.MCP_HTTP_HOST,
    httpPort: d.MCP_HTTP_PORT,
    httpToken: d.MCP_HTTP_TOKEN?.trim() || null,
    telegramBotToken: d.TELEGRAM_BOT_TOKEN?.trim() || null,
    telegramChatId: d.TELEGRAM_CHAT_ID?.trim() || null,
    discordWebhookUrl: d.DISCORD_WEBHOOK_URL?.trim() || null,
    genericWebhookUrl: d.GENERIC_WEBHOOK_URL?.trim() || null,
  };
}
