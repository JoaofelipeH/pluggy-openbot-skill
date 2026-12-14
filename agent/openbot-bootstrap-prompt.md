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
- configure o MCP local via stdio (se o OpenBot não permitir app stdio local, me avise em vez de inventar um servidor HTTP);
- rode o fluxo local pluggy-connect para conectar os bancos pelo navegador. Se o OpenBot estiver rodando em VM headless, use `pluggy-connect --no-open --port 3334` e me informe a URL/state para eu abrir via túnel SSH, ou oriente conforme a skill;
- nunca peça clientSecret nem itemId completo no chat;
- valide com a tool `contas_e_saldos`;
- crie as Rotinas de revisão semanal, alerta de fechamento de cartões e fechamento mensal;
- o agente deve apenas consultar dados e gerar análises/tabelas/gráficos, jamais movimentar dinheiro.

Peça minha confirmação antes de qualquer comando/ação que o OpenBot exigir.
```
