# pluggy-openfinance-mcp

**Skill "CFO Pessoal" + servidor MCP local-first, open-source e 100% somente leitura** para conectar contas bancárias e cartões brasileiros via **Pluggy (Open Finance Brasil)** ao **OpenBot**, Claude Desktop, Cursor ou qualquer cliente MCP — com conexão pelo navegador (**Pluggy Connect**), motor financeiro determinístico em centavos e persona de CFO.

> **Modelo self-hosted e local:** cada usuário roda na própria máquina com suas próprias credenciais da Pluggy. Nenhum dado bancário passa por servidores além da própria Pluggy e do cliente de IA que o usuário já usa.
>
> **Sem servidor para administrar:** o MCP roda via `stdio`, iniciado sob demanda pelo cliente e encerrado depois. Não há daemon, porta aberta, Bearer token, Docker, `.env` obrigatório, systemd nem cron.

---

## Arquitetura

```text
Máquina do usuário / OpenBot Desktop
├─ Skill pluggy-cfo (agent/skills/pluggy-cfo/SKILL.md)
│   └─ persona, regras, perguntas de onboarding, roteiro de uso
├─ MCP pluggy-openfinance-mcp via stdio (sob demanda)
│   └─ motor determinístico em centavos → API Pluggy
├─ pluggy-connect (temporário, só durante a conexão)
│   └─ navegador → Pluggy Connect → itemId salvo localmente
└─ Routines do OpenBot
    └─ briefings e alertas agendados (sem cron do host)
```

Configuração local única (fora do repositório, permissão `0600`):

```text
~/.config/pluggy-openfinance-mcp/config.json
```

Contém `clientId`, `clientSecret`, `itemIds` e, opcionalmente, `settings`
(`privacyMode`, `timezone`, `cacheTtlSeconds`, `historyDays`). Os padrões são
`PRIVACY_MODE=detailed`, `TIMEZONE=America/Sao_Paulo`, cache de 300s e histórico de 120 dias.
Use `PLUGGY_MCP_DATA_DIR` para apontar para outro diretório persistente (ex.: workspace do OpenBot).

---

## O que este MCP entrega

### 9 Tools (somente leitura)
| Tool | O que faz |
| :--- | :--- |
| `contas_e_saldos` | Lista bancos conectados (conta + cartão agrupados), saldos, limites e % de uso |
| `resumo_do_mes` | Receitas, despesas novas (sem dupla contagem), **balanço de competência vs. caixa real**, projeção e top categorias |
| `movimentacao_diaria` | Ganhos, despesas e saldo líquido dia a dia com ordenação (`date_desc`, `expense_desc`, `income_desc`, `net_desc`, `net_asc`) |
| `gastos_por_categoria` | Ranking de categorias com variação vs. mesmo período do mês anterior e principais lançamentos |
| `cartoes_e_parcelas` | Limites, dias até fechamento/vencimento, decomposição da fatura, projeção de 6 meses e parcelamentos ativos |
| `assinaturas_recorrentes` | Detecta recorrências ativas (2+ meses e vistas nos últimos 60 dias), separa origem Cartão/Conta, calcula custo anualizado (`×12`) e sinaliza duplicidades |
| `detectar_vazamentos` | Diagnóstico determinístico: picos >25% vs. média de 3 meses, limite ≥80%, duplicidades, ritmo acima da receita de referência |
| `buscar_lancamentos` | Busca por texto, mês, banco, categoria, tipo contábil ou faixa de valor |
| `gerar_briefing` | Gera relatório pronto (`weekly` = mês até agora, `closing` = fechamento de cartões, `monthly` = fechamento do mês) |

### 4 Prompts Prontos de CFO + Resource
* `cfo_resumo_mes` — Raio-X completo do mês (competência vs. caixa real + 3 ações práticas)
* `cfo_revisao_cartoes` — Auditoria de limites, fechamentos, faturas futuras e parcelas
* `cfo_cortar_gastos` — Plano prático de corte com economia estimada em `R$/mês`
* `cfo_fechamento_mensal` — Relatório executivo de fechamento do mês
* Resource `cfo://system-prompt` — Prompt de sistema completo do agente **CFO Pessoal** (também em [`agent/cfo-system-prompt.md`](./agent/cfo-system-prompt.md))

### Skill + conexão pelo navegador
* Skill do CFO para OpenBot/agentes: [`agent/skills/pluggy-cfo/SKILL.md`](./agent/skills/pluggy-cfo/SKILL.md)
* CLI de conexão local: `pluggy-connect` / `npm run connect` — abre o **Pluggy Connect** no navegador, recebe o `itemId` e salva no config local; o processo encerra ao final.

---

## Regras Financeiras e de Segurança

* **Centavos exatos (inteiros):** toda aritmética monetária usa inteiros em centavos (zero `float`/`double`).
* **Fuso local:** datas de lançamento/compra e vencimento são convertidas para `TIMEZONE`, sem corte em UTC.
* **Competência:** o mês de competência de um lançamento é o mês da compra/lançamento no fuso local; o vencimento da fatura fica separado em `billMonth`.
* **Anti-dupla contagem:** transferências entre contas próprias, pagamentos de fatura do cartão e blocos de parcelas aceleradas / descontos contábeis de refinanciamento são isolados automaticamente.
* **Competência vs. Caixa Real:** o resumo mensal sempre informa ambos para nunca confundir o pagamento da fatura anterior com economia real.
* **Proteção contra Prompt Injection e PII:** descrições bancárias (como campos de Pix) são sanitizadas (remoção de CPF/CNPJ, caracteres de controle e delimitadores de prompt) e acompanhadas de aviso de dados não confiáveis.
* **Dois modos de privacidade:**
  * `detailed` *(padrão pessoal)*: retorna descrições sanitizadas.
  * `aggregated`: oculta descrições individuais e retorna apenas totais e categorias.
* **100% somente leitura:** nenhuma tool altera ou movimenta dinheiro. Credenciais e `itemId`s ficam somente na máquina do usuário.

---

## Instalação Rápida (local, sem servidor)

```bash
git clone https://github.com/JoaofelipeH/pluggy-openbot-skill.git pluggy-openbot-skill
cd pluggy-openbot-skill
npm install
npm run build

# Conecte seus bancos pelo navegador (Pluggy Connect)
npm run connect
```

No primeiro uso, o `connect` abre uma página local em `127.0.0.1` para informar seu `Client ID` e
`Client Secret` da [Pluggy Dashboard](https://dashboard.pluggy.ai). Rode `npm run connect` novamente
para cada banco (cada execução usa um `clientUserId` único para suportar múltiplas conexões/MeuPluggy).
Nada é salvo no repositório.

> O pacote ainda não está publicado no npm; use o clone local (`node dist/index.js` e
> `node dist/cli/connect.js`). O `npx -y -p pluggy-openfinance-mcp ...` só funciona após publicar.
> Se usar a aplicação demo/MeuPluggy da Pluggy, o aviso “Aplicação demo” é da Pluggy, mas os dados
> conectados são reais; para uso comercial/produção, use uma aplicação de produção.

### Rodando o MCP via `stdio` (padrão)

```bash
npm run start:stdio
```

O OpenBot, Claude Desktop, Cursor ou qualquer cliente MCP inicia esse processo sob demanda. Exemplos
de configuração para OpenBot local, instalação da skill e **Routines** em
[`agent/openbot-configs.md`](./agent/openbot-configs.md).

Detalhe: o `pluggy-connect` e o MCP leem o mesmo `config.json`; o MCP detecta novos `itemId`s sem
precisar reiniciar o processo. Se o MCP rodar em um container/workspace diferente, compartilhe o
diretório via `PLUGGY_MCP_DATA_DIR`.

---

## Skill do CFO no OpenBot

Copie [`agent/skills/pluggy-cfo`](./agent/skills/pluggy-cfo) para `~/.agents/skills/` (ou importe o
`SKILL.md` na página Skills do OpenBot) e conceda o app MCP `open-finance` ao bot **CFO Pessoal**.

A skill contém:
- perguntas de onboarding antes de conectar (se o usuário já tem conta na Pluggy e se já conectou alguma conta);
- fluxo de conexão pelo navegador;
- regras de privacidade e de somente leitura;
- roteiro de uso das tools;
- uso das **Routines nativas do OpenBot** para revisões/alertas.

Prompt pronto para enviar ao agente orquestrador do OpenBot (instalação + conexão + bot + rotinas):
[`agent/openbot-bootstrap-prompt.md`](./agent/openbot-bootstrap-prompt.md).

---

## Testes

```bash
npm run typecheck
npm test
```

---

## Licença

MIT — veja [LICENSE](./LICENSE).
