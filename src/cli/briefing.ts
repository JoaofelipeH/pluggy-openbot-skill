#!/usr/bin/env node
import { generateBriefing } from '../analytics/engine.js';
import { loadConfig, type AppConfig } from '../config.js';
import { PluggyDataClient } from '../pluggy/client.js';

type BriefingType = 'weekly' | 'closing' | 'monthly';
type DeliveryChannel = 'stdout' | 'telegram' | 'discord' | 'webhook';

function parseArg(argv: string[], flag: string): string | undefined {
  const idx = argv.indexOf(flag);
  if (idx === -1) return undefined;
  return argv[idx + 1];
}

async function deliverBriefing(
  channel: DeliveryChannel,
  config: AppConfig,
  briefing: { title: string; type: string; markdown: string; alertsCount: number },
): Promise<void> {
  if (channel === 'stdout') {
    process.stdout.write(`${briefing.markdown}\n`);
    return;
  }

  if (channel === 'telegram') {
    if (!config.telegramBotToken || !config.telegramChatId) {
      throw new Error('TELEGRAM_BOT_TOKEN e TELEGRAM_CHAT_ID são obrigatórios para --send telegram');
    }
    const res = await fetch(
      `https://api.telegram.org/bot${config.telegramBotToken}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: config.telegramChatId,
          text: briefing.markdown,
          parse_mode: 'Markdown',
        }),
      },
    );
    if (!res.ok) {
      throw new Error(`Erro ao enviar Telegram (${res.status}): ${await res.text()}`);
    }
    console.error(`[pluggy-briefing] Enviado no Telegram (${briefing.type}).`);
    return;
  }

  if (channel === 'discord') {
    if (!config.discordWebhookUrl) {
      throw new Error('DISCORD_WEBHOOK_URL é obrigatório para --send discord');
    }
    const content =
      briefing.markdown.length > 1950
        ? `${briefing.markdown.slice(0, 1947)}...`
        : briefing.markdown;
    const res = await fetch(config.discordWebhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    });
    if (!res.ok) {
      throw new Error(`Erro ao enviar Discord (${res.status}): ${await res.text()}`);
    }
    console.error(`[pluggy-briefing] Enviado no Discord (${briefing.type}).`);
    return;
  }

  if (channel === 'webhook') {
    if (!config.genericWebhookUrl) {
      throw new Error('GENERIC_WEBHOOK_URL é obrigatório para --send webhook');
    }
    const res = await fetch(config.genericWebhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(briefing),
    });
    if (!res.ok) {
      throw new Error(`Erro ao enviar Webhook (${res.status}): ${await res.text()}`);
    }
    console.error(`[pluggy-briefing] Enviado para Webhook (${briefing.type}).`);
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const typeArg = (parseArg(argv, '--type') ?? 'weekly') as BriefingType;
  const sendArg = (parseArg(argv, '--send') ?? 'stdout') as DeliveryChannel;
  const bankKey = parseArg(argv, '--bank');
  const month = parseArg(argv, '--month');
  const onlyIfAlerts = argv.includes('--only-if-alerts');

  if (!['weekly', 'closing', 'monthly'].includes(typeArg)) {
    throw new Error('Use --type weekly | closing | monthly');
  }
  if (!['stdout', 'telegram', 'discord', 'webhook'].includes(sendArg)) {
    throw new Error('Use --send stdout | telegram | discord | webhook');
  }

  const config = loadConfig();
  const client = new PluggyDataClient(config);
  const snapshot = await client.getSnapshot(true);

  const briefing = generateBriefing(snapshot, {
    type: typeArg,
    month,
    bankKey,
    timezone: config.timezone,
    privacyMode: config.privacyMode,
  });

  if (onlyIfAlerts && briefing.alertsCount === 0) {
    console.error(`[pluggy-briefing] Nenhum alerta crítico encontrado (${typeArg}); envio pulado.`);
    return;
  }

  await deliverBriefing(sendArg, config, briefing);
}

main().catch((err) => {
  console.error('[pluggy-briefing] Erro:', err instanceof Error ? err.message : err);
  process.exit(1);
});
