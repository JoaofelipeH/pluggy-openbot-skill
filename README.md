# pluggy-openfinance-mcp

Servidor **MCP (Model Context Protocol)** open-source e **100% somente leitura** para conectar suas contas bancárias e cartões de crédito brasileiros via **Pluggy (Open Finance Brasil)** ao **OpenBot**, **Claude Desktop**, **Cursor** ou qualquer cliente MCP — com motor financeiro determinístico em centavos e persona de **CFO Pessoal**.

> **Modelo Open-Source (Self-Hosted):** cada usuário roda sua própria instância usando suas próprias credenciais da Pluggy. Nenhum dado bancário passa por servidores de terceiros além da própria Pluggy e do seu cliente de IA.

---

## O que este MCP entrega

### 9 Tools (somente leitura)
| Tool | O que faz |
| :--- | :--- |
| `contas_e_saldos` | Lista bancos conectados (conta + cartão agrupados), saldos, limites e % de uso |
| `resumo_do_mes` | Receitas, despesas novas (sem dupla contagem), **balanço de competência vs. caixa real**, projeção e top categorias |
| `movimentacao_diaria` | Ganhos, despesas e saldo líquido dia a dia com ordenação (`date_desc`, `expense_desc`, `income_desc`, `net_desc`, `net_asc`) |
| `gastos_por_categoria` | Ranking de categorias com variação vs. mês anterior e principais lançamentos |
| `cartoes_e_parcelas` | Limites, dias até fechamento/vencimento, decomposição da fatura, projeção de 6 meses e parcelamentos ativos |
| `assinaturas_recorrentes` | Detecta cobranças recorrentes, calcula custo anualizado (`×12`) e sinaliza possíveis duplicidades |
| `detectar_vazamentos` | Diagnóstico determinístico: picos >25% vs. média de 3 meses, limite ≥80%, duplicidades, ritmo acima da receita |
| `buscar_lancamentos` | Busca por texto, mês, banco, categoria, tipo contábil ou faixa de valor |
| `gerar_briefing` | Gera relatório pronto (`weekly`, `closing`, `monthly`) para envio proativo |

### 4 Prompts Prontos de CFO + Resource
* `cfo_resumo_mes` — Raio-X completo do mês (competência vs. caixa real + 3 ações práticas)
* `cfo_revisao_cartoes` — Auditoria de limites, fechamentos, faturas futuras e parcelas
* `cfo_cortar_gastos` — Plano prático de corte com economia estimada em `R$/mês`
* `cfo_fechamento_mensal` — Relatório executivo de fechamento do mês
* Resource `cfo://system-prompt` — Prompt de sistema completo do agente **CFO Pessoal** (também disponível em [`agent/cfo-system-prompt.md`](./agent/cfo-system-prompt.md))

---

## Regras Financeiras e de Segurança

* **Centavos exatos (inteiros):** toda aritmética monetária usa inteiros em centavos (zero `float`/`double`).
* **Anti-dupla contagem:** transferências entre contas próprias, pagamentos de fatura do cartão e blocos de parcelas aceleradas / descontos contábeis de refinanciamento são isolados automaticamente.
* **Competência vs. Caixa Real:** o resumo mensal sempre informa ambos para nunca confundir o pagamento da fatura anterior com economia real.
* **Proteção contra Prompt Injection e PII:** descrições bancárias (como campos de Pix) são sanitizadas (remoção de CPF/CNPJ, caracteres de controle e delimitadores de prompt) e acompanhadas de aviso de dados não confiáveis.
* **Dois modos de privacidade:**
  * `PRIVACY_MODE=detailed` *(padrão pessoal)*: retorna descrições sanitizadas.
  * `PRIVACY_MODE=aggregated`: oculta descrições individuais e retorna apenas totais e categorias.
* **100% somente leitura:** nenhuma tool altera ou movimenta dinheiro.

---

## Instalação Rápida

```bash
git clone <url-do-repo> pluggy-mcp
cd pluggy-mcp
npm install
cp .env.example .env
# Preencha PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET e PLUGGY_ITEM_IDS no .env
npm run build
```

### Rodando via `stdio` (Local / OpenBot local / Claude Desktop / Cursor)
```bash
npm run start:stdio
```

### Rodando via `Streamable HTTP` (OpenBot em Docker / Rede Interna)
Defina `MCP_HTTP_TOKEN` no `.env` (`openssl rand -hex 32`) e suba:
```bash
npm run start:http
```
* Endpoint MCP: `POST /mcp` (com header `Authorization: Bearer <MCP_HTTP_TOKEN>`)
* Healthcheck: `GET /health`

Veja exemplos prontos de configuração para **OpenBot**, **Claude Desktop** e **cron** em [`agent/openbot-configs.md`](./agent/openbot-configs.md).

---

## Briefings Agendados (Alertas Automáticos)

```bash
# Revisão semanal no terminal
npm run briefing -- --type weekly

# Alerta de fechamento de cartões no Telegram (só envia se houver alerta!)
npm run briefing -- --type closing --only-if-alerts --send telegram

# Fechamento mensal no Discord ou Webhook do OpenBot
npm run briefing -- --type monthly --send discord
npm run briefing -- --type monthly --send webhook
```

---

## Testes

```bash
npm run typecheck
npm test
```

---

## Licença

MIT — veja [LICENSE](./LICENSE).
