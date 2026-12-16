# Prompt pronto para o agente orquestrador do OpenBot

Copie o bloco abaixo e envie ao agente/orquestrador do OpenBot. Ele contém as regras de
onboarding, segurança e o fluxo local (sem servidor) para configurar o bot **CFO Pessoal**.

```text
Instale e configure o bot "CFO Pessoal" neste OpenBot usando este repositório público:
https://github.com/JoaofelipeH/pluggy-openbot-skill

Leia README.md, agent/openbot-configs.md e agent/skills/pluggy-cfo/SKILL.md.

Antes de instalar ou conectar qualquer coisa, pergunte ao usuário:
1) se ele já tem conta/aplicação na Pluggy (dashboard.pluggy.ai);
2) se ele já conectou alguma conta ou cartão na Pluggy ou se esta seria a primeira conexão.

Depois:
- crie/instale a skill pluggy-cfo;
- configure o MCP local via stdio. O pacote pode ainda NÃO estar publicado no npm: use o clone local (`npm install && npm run build` e `node <clone>/dist/index.js`); se o OpenBot não permitir app stdio local, me avise em vez de inventar um servidor HTTP;
- rode o fluxo local de conexão pelo navegador usando o clone (`node <clone>/dist/cli/connect.js` ou `npm run connect`). Rode o comando UMA VEZ POR BANCO: cada execução gera `clientUserId` único e não bloqueia duplicidades, então não precisa copiar conector da Pluggy nem deve usar o `npx` enquanto o pacote não estiver publicado no npm;
- se o OpenBot/Orca estiver rodando em servidor/VM headless, use `--no-open --port 3334` e me informe a URL/state para eu abrir via túnel SSH temporário (ou link temporário), encerrando o túnel depois. Nunca peça clientSecret nem itemId completo no chat;
- se a aplicação Pluggy for demo/MeuPluggy e aparecer aviso de “Aplicação demo”, deixe explícito que os dados conectados são REAIS (não são dados de teste); para produção/uso comercial, oriente usar uma aplicação de produção no Dashboard da Pluggy;
- valide com a tool `contas_e_saldos`;
- crie as Rotinas de revisão semanal, alerta de fechamento de cartões e fechamento mensal, e me diga em qual chat elas chegam;
- confirme comigo se quero incluir investimentos no resumo antes de tentar usar dados que o MCP ainda não expõe;
- o agente deve apenas consultar dados e gerar análises/tabelas/gráficos, jamais movimentar dinheiro.

Peça minha confirmação antes de qualquer comando/ação que o OpenBot exigir.
```
