# Como Conectar no OpenBot (stdio e HTTP), Claude Desktop e Cron

O servidor **`pluggy-openfinance-mcp`** suporta os dois transportes oficiais do Model Context Protocol:
1. **Streamable HTTP (`--http`)** — ideal quando o OpenBot roda em **container Docker** (como `openbot` na rede `proxy_net`) e chama o host via `http://172.18.0.1:3333/mcp` (ou outro container na mesma rede).
2. **Local (`--stdio`)** — ideal para clientes locais (OpenBot no host, Claude Desktop, Cursor, Orca).

---

## Opção A — Streamable HTTP (Recomendado para OpenBot em Docker)

1. Copie `.env.example` para `.env`, preencha suas chaves da Pluggy e gere um token forte:
   ```bash
   openssl rand -hex 32
   ```
2. Configure no `.env`:
   ```env
   MCP_TRANSPORT=http
   MCP_HTTP_HOST=0.0.0.0
   MCP_HTTP_PORT=3333
   MCP_HTTP_TOKEN=SEU_TOKEN_AQUI
   ```
   *(Em VPS, mantenha a porta `3333` fechada no firewall público — apenas acessível pela rede Docker interna `172.18.0.1:3333`.)*
3. Suba o servidor:
   ```bash
   npm run build
   npm run start:http
   ```
4. No **OpenBot**, cadastre o servidor MCP remoto (Streamable HTTP):
   ```json
   {
     "mcpServers": {
       "open-finance": {
         "url": "http://172.18.0.1:3333/mcp",
         "headers": {
           "Authorization": "Bearer SEU_TOKEN_AQUI"
         }
       }
     }
   }
   ```

---

## Opção B — Stdio (Local / Claude Desktop / Cursor / OpenBot local)

```json
{
  "mcpServers": {
    "open-finance": {
      "command": "node",
      "args": ["/home/ubuntu/projetos/pluggy-mcp/dist/index.js", "--stdio"],
      "env": {
        "PLUGGY_CLIENT_ID": "seu-client-id",
        "PLUGGY_CLIENT_SECRET": "seu-client-secret",
        "PLUGGY_ITEM_IDS": "seu-item-id",
        "PRIVACY_MODE": "detailed"
      }
    }
  }
}
```

---

## Rotinas Agendadas do CFO (Alertas e Resumos Automáticos)

Você pode agendar pelo **cron do Linux** ou pela agenda de tarefas do **OpenBot**:

```cron
# Revisão semanal toda segunda às 08:30 (Telegram)
30 8 * * 1 cd /home/ubuntu/projetos/pluggy-mcp && npm run briefing -- --type weekly --send telegram

# Alerta diário às 09:00 SOMENTE se algum cartão fecha em <= 5 dias ou limite >= 80%
0 9 * * * cd /home/ubuntu/projetos/pluggy-mcp && npm run briefing -- --type closing --only-if-alerts --send telegram

# Fechamento mensal todo dia 1 às 09:00 (mês anterior via script ou atual)
0 9 1 * * cd /home/ubuntu/projetos/pluggy-mcp && npm run briefing -- --type monthly --send telegram
```

Canais suportados em `--send`: `stdout`, `telegram`, `discord` ou `webhook` (envia JSON `{ title, type, alertsCount, markdown }` para `GENERIC_WEBHOOK_URL`, ideal para disparar uma conversa proativa no OpenBot!).
