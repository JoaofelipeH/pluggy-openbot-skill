# Rodando local (sem servidor, sem daemon, sem cron)

O jeito recomendado é **local e sob demanda**:

- **MCP via `stdio`**: o OpenBot (ou Claude Desktop/Cursor) inicia o processo do MCP só quando
  chama uma tool e encerra depois. Não há porta aberta, Bearer token, Docker extra, systemd, VPS
  nem `.env`.
- **Conexão pelo navegador (`pluggy-connect`)**: um processo temporário em `127.0.0.1` serve o
  Pluggy Connect, recebe o `itemId` e salva tudo localmente. Ele encerra assim que a conexão
  termina.
- **Skill fina do CFO**: persona e playbooks em [`skills/pluggy-cfo/SKILL.md`](./skills/pluggy-cfo/SKILL.md).
  Skill é instrução; quem acessa dados e calcula é o MCP.
- **Rotinas**: no OpenBot use **Routines** nativas para briefings/alertas — sem `crontab`.

> **Importante:** cada usuário self-hosted precisa de um aplicativo próprio na
> [Pluggy Dashboard](https://dashboard.pluggy.ai) (`PLUGGY_CLIENT_ID` e `PLUGGY_CLIENT_SECRET`).
> O navegador resolve o login do banco no Pluggy Connect; o `clientSecret` fica sempre local
> (nunca no chat, no Git ou no frontend).

---

## 0. Prompt pronto para o agente orquestrador do OpenBot

O prompt completo, pronto para copiar e colar no agente orquestrador, está em
[`agent/openbot-bootstrap-prompt.md`](./openbot-bootstrap-prompt.md).

Ele inclui as perguntas obrigatórias de onboarding (conta na Pluggy e se já conectou alguma
conta), o fluxo local de conexão pelo navegador, a criação do bot/skill/Routines e a regra de
somente leitura.

---

## 1. Instalar e conectar contas pelo navegador

```bash
npm install
npm run build

# abre o Pluggy Connect no navegador da máquina
npm run connect
# ou, diretamente:
node dist/cli/connect.js
```

> O pacote **ainda não está publicado no npm**. Enquanto isso, use o clone local (`npm run connect`
> ou `node <caminho-do-clone>/dist/cli/connect.js`). O comando via `npx -y -p pluggy-openfinance-mcp
> pluggy-connect` só funciona depois de publicar o pacote no npm.

O comando:

1. sobe um servidor temporário em `127.0.0.1` (porta aleatória; ele fecha após conectar);
2. se ainda não houver credenciais, mostra uma página local para colar `Client ID`/`Client Secret`;
3. gera um **Connect Token** de curta duração no backend local e abre o Pluggy Connect;
4. ao concluir o login do banco, salva o `itemId` em
   `~/.config/pluggy-openfinance-mcp/config.json` (diretório `0700`, arquivo `0600`);
5. encerra o processo. **Rode o comando novamente para cada banco** (Nubank, Itaú, Mercado Pago etc.).
   Cada execução gera um `clientUserId` único e usa `avoidDuplicates: false` por padrão, evitando
   `ITEM_USER_ALREADY_EXISTS` no fluxo MeuPluggy ao conectar o segundo banco.

Opções úteis:

```bash
node dist/cli/connect.js --no-open              # não tenta abrir o navegador; imprime a URL local
node dist/cli/connect.js --port 3334            # porta fixa (útil para allowlist/túnel)
node dist/cli/connect.js --sandbox              # mostra conectores sandbox (testes)
node dist/cli/connect.js --timeout 900          # tempo máximo de espera em segundos
node dist/cli/connect.js --client-user-id ID    # opcional: fixa clientUserId (avançado)
node dist/cli/connect.js --avoid-duplicates     # opcional: bloqueia duplicidades no mesmo clientUserId
```

> **Demo/MeuPluggy não é dado de teste.** Se a aplicação configurada na Pluggy for a demo e o
> widget mostrar “Aplicação demo. Proibido o uso comercial.”, os dados bancários conectados ainda
> são **reais** via Open Finance (passando pelo Pluggy Passport/MeuPluggy). Para uso comercial ou
> para conectar Itaú/Mercado Pago diretamente no widget, use uma aplicação de produção própria no
> Dashboard da Pluggy.

Se o aplicativo Pluggy tiver **Allowed Connect domains** restrito, adicione
`http://127.0.0.1:3334` (ou a porta escolhida) à lista, ou remova a restrição.

Para guardar o estado local em outro diretório (ex.: volume persistente do OpenBot/workspace),
defina `PLUGGY_MCP_DATA_DIR=/caminho/seguro` tanto no `pluggy-connect` quanto no MCP.

### Abrindo pelo computador/navegador do OpenBot (inclusive servidor/VM headless)

O OpenBot pode rodar o conector em background e abrir a URL no browser dele. Use o clone local:

```bash
nohup node dist/cli/connect.js --no-open --port 3334 > /tmp/pluggy-connect.log 2>&1 &
sleep 2
cat /tmp/pluggy-connect.log
# abra no navegador a URL http://127.0.0.1:3334/?state=...
```

Se o OpenBot/Orca roda em servidor/VM Oracle sem interface gráfica acessível, o `127.0.0.1:3334` é
da VM/container. Para o usuário abrir do próprio aparelho:

- crie um **túnel SSH temporário** (`ssh -L 3334:127.0.0.1:3334 ubuntu@IP_DA_VM`) ou um link
  temporário de port-forward para a porta `3334`, abra a URL local no navegador do usuário e
  conclua o Pluggy Connect;
- **encerre o túnel/link após a conexão**; o MCP depois lê os `itemId`s direto do config local e
  não depende mais do túnel;
- em servidor com `Allowed Connect domains` restrito, libere a origem pública usada no túnel
  (ex.: `https://SEU-TUNEL` ou `http://127.0.0.1:3334`).

Se o navegador e o MCP estiverem em containers diferentes, rode o `connect` na mesma máquina do
navegador e aponte ambos para o mesmo `PLUGGY_MCP_DATA_DIR`.

---

## 2. Conectar o MCP local via `stdio` (recomendado)

Com as contas conectadas, o MCP lê credenciais e `itemId`s do armazenamento local. Não precisa
colocar segredo no JSON do cliente.

### OpenBot

Adicione o MCP como app local (`stdio`) ou use o manifesto do plugin com a skill. Exemplo de
configuração:

Enquanto o pacote não estiver no npm, use o clone local já compilado (`npm install && npm run build`):

```json
{
  "mcpServers": {
    "open-finance": {
      "command": "node",
      "args": ["/caminho/para/pluggy-openbot-skill/dist/index.js"]
    }
  }
}
```

Depois de publicar no npm, a alternativa é:

```json
{
  "mcpServers": {
    "open-finance": {
      "command": "npx",
      "args": ["-y", "pluggy-openfinance-mcp"]
    }
  }
}
```

Se o OpenBot rodar o MCP num container diferente do CLI de conexão, passe
`PLUGGY_MCP_DATA_DIR` apontando para o mesmo diretório persistente nos dois lados.

Preferências opcionais (privacidade, fuso, cache, histórico) podem ser editadas em `settings` no
`config.json` local ou sobrescritas por variáveis de ambiente do processo (`PRIVACY_MODE`,
`TIMEZONE`, `CACHE_TTL_SECONDS`, `HISTORY_DAYS`). Nada disso exige `.env`.

### Claude Desktop / Cursor

Use o mesmo bloco `mcpServers` acima no arquivo de configuração do cliente. O processo é iniciado
pelo próprio cliente e não fica rodando como serviço.

### Instalar a skill do CFO no OpenBot

Copie a pasta [`agent/skills/pluggy-cfo/`](./skills/pluggy-cfo/) para as skills do OpenBot/agente:

```bash
mkdir -p ~/.agents/skills
cp -r agent/skills/pluggy-cfo ~/.agents/skills/
```

No OpenBot também é possível colar/importar o conteúdo de `SKILL.md` na página **Skills** e anexar
a skill ao bot **CFO Pessoal**. O prompt de sistema completo continua disponível em
[`agent/cfo-system-prompt.md`](./cfo-system-prompt.md) e no resource `cfo://system-prompt`.

---

## 3. Rotinas no OpenBot (substitui cron)

Crie rotinas no próprio OpenBot chamando o bot CFO, por exemplo:

- **Toda segunda 08:30** — "Faça minha revisão semanal do mês até agora usando `gerar_briefing`
  (`weekly`) + `resumo_do_mes` e destaque 3 prioridades."
- **Todo dia 09:00** — "Rode `gerar_briefing` (`closing`) e só me avise se algum cartão fechar em
  ≤ 5 dias ou estiver com uso ≥ 80%."
- **Todo dia 1 09:00** — "Rode `gerar_briefing` (`monthly`) para o mês anterior e me entregue o
  fechamento executivo com 3 metas para o novo ciclo."

Nada disso exige cron no host nem processo rodando fora do OpenBot.
