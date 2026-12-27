#!/usr/bin/env node
// The scripted ACP agent behind the tutorial screenshots. It speaks the same
// protocol as `chatcli acp` and answers a fixed storyline, in English or in
// Portuguese (DEMO_LOCALE), so that the screenshots can be regenerated the
// same way every time. It is not used by the plugin itself.

import {createInterface} from 'node:readline';

const pt = process.env.DEMO_LOCALE === 'pt';
const L = (en, ptText) => (pt ? ptText : en);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let nextRequest = 1000;
const waiting = new Map();
let sessions = 0;

const write = (message) => process.stdout.write(JSON.stringify({jsonrpc: '2.0', ...message}) + '\n');
const update = (sessionId, body) => write({method: 'session/update', params: {sessionId, update: body}});
const say = async (sessionId, text) => {
  // In pieces, the way a model streams.
  for (const piece of text.match(/[\s\S]{1,48}/g) ?? []) {
    update(sessionId, {sessionUpdate: 'agent_message_chunk', content: {type: 'text', text: piece}});
    await sleep(15);
  }
};
const ask = (method, params) =>
  new Promise((resolve) => {
    const id = nextRequest++;
    waiting.set(id, resolve);
    write({id, method, params});
  });

const modes = {
  currentModeId: 'coder',
  availableModes: [
    {id: 'coder', name: 'Coder', description: L('Autonomous engineering loop', 'Ciclo autônomo de engenharia')},
    {id: 'chat', name: 'Chat', description: L('Conversation without tools', 'Conversa sem ferramentas')},
    {id: 'agent', name: 'Agent', description: L('Step-by-step agent', 'Agente passo a passo')}
  ]
};

const commands = [
  ['switch', L('Switch provider or model', 'Trocar de provedor ou modelo')],
  ['model', L('Show or change the model', 'Ver ou trocar o modelo')],
  ['session', L('Save, load and list sessions', 'Salvar, carregar e listar sessões')],
  ['cost', L('Cost of this session', 'Custo desta sessão')],
  ['compact', L('Summarize the conversation to free context', 'Resumir a conversa para liberar contexto')],
  ['memory', L('What ChatCLI remembers about you', 'O que o ChatCLI lembra sobre você')],
  ['context', L('Attach files and folders', 'Anexar arquivos e pastas')],
  ['mcp', L('MCP servers and their tools', 'Servidores MCP e suas ferramentas')],
  ['skill', L('Install and run skills', 'Instalar e usar skills')],
  ['help', L('Every command', 'Todos os comandos')]
].map(([name, description]) => ({name, description}));

const fix = L(
  '`deploy.sh` stops before deploying because **`DATABASE_URL` is not set** in this shell. The script needs it to run the migrations.\n\nExport it and run again:\n\n```sh\nexport DATABASE_URL=postgres://localhost/staging\n./deploy.sh staging\n```\n\nTo stop repeating this, keep the variable in `.env.staging` and load it from the script.',
  'O `deploy.sh` para antes de publicar porque **`DATABASE_URL` não está definida** neste shell. O script precisa dela para rodar as migrações.\n\nExporte a variável e rode de novo:\n\n```sh\nexport DATABASE_URL=postgres://localhost/staging\n./deploy.sh staging\n```\n\nPara não repetir isso, guarde a variável em `.env.staging` e carregue pelo script.'
);

const result = L(
  'Added `GET /health` to `src/server.js`; it answers `{"status":"ok"}`. The **4 tests pass**.\n\nTry it:\n\n```sh\ncurl -s localhost:3000/health\n```',
  'Adicionei `GET /health` em `src/server.js`; ele responde `{"status":"ok"}`. Os **4 testes passam**.\n\nExperimente:\n\n```sh\ncurl -s localhost:3000/health\n```'
);

async function prompt(id, params) {
  const sessionId = params.sessionId;
  const text = params.prompt
    .map((p) => (p.type === 'text' ? p.text : p.type === 'resource' ? p.resource.text : ''))
    .join('\n');
  const done = () => write({id, result: {stopReason: 'end_turn'}});

  if (text.includes('Request: ')) {
    await sleep(1800);
    await say(sessionId, '```sh\nfind . -type f -size +10M\n```');
    return done();
  }
  if (text.includes('/health')) {
    const plan = (third) =>
      update(sessionId, {
        sessionUpdate: 'plan',
        entries: [
          {content: L('Read src/server.js', 'Ler src/server.js'), priority: 'high', status: 'completed'},
          {content: L('Add the /health route', 'Adicionar a rota /health'), priority: 'high', status: 'completed'},
          {content: L('Run the tests', 'Rodar os testes'), priority: 'medium', status: third}
        ]
      });
    update(sessionId, {
      sessionUpdate: 'agent_thought_chunk',
      content: {type: 'text', text: L('The server is a plain http handler; one more branch is enough.', 'O servidor é um handler http simples; basta mais um ramo.')}
    });
    const tool = (toolCallId, title, kind) => {
      update(sessionId, {sessionUpdate: 'tool_call', toolCallId, title, kind, status: 'in_progress'});
      update(sessionId, {sessionUpdate: 'tool_call_update', toolCallId, status: 'completed'});
    };
    tool('t1', L('Read src/server.js', 'Ler src/server.js'), 'read');
    await sleep(200);
    tool('t2', L('Edit src/server.js', 'Editar src/server.js'), 'edit');
    plan('in_progress');
    await sleep(200);
    await ask('session/request_permission', {
      sessionId,
      toolCall: {toolCallId: 't3', title: L('Run npm test', 'Executar npm test'), status: 'pending', kind: 'execute', rawInput: {args: 'npm test'}},
      options: [
        {optionId: 'allow-once', name: L('Allow once', 'Permitir uma vez'), kind: 'allow_once'},
        {optionId: 'allow-always', name: L('Always allow', 'Permitir sempre'), kind: 'allow_always'},
        {optionId: 'reject-once', name: L('Reject', 'Recusar'), kind: 'reject_once'}
      ]
    });
    tool('t3', L('Run npm test', 'Executar npm test'), 'execute');
    plan('completed');
    await say(sessionId, result);
    return done();
  }
  if (text.includes('deploy.sh')) {
    await say(sessionId, fix);
    return done();
  }
  await say(sessionId, L('Ready when you are.', 'Pronto quando você quiser.'));
  done();
}

createInterface({input: process.stdin}).on('line', (line) => {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  const {id, method, params} = message;
  if (method === undefined) {
    waiting.get(id)?.(message.result ?? {});
    waiting.delete(id);
    return;
  }
  switch (method) {
    case 'initialize':
      write({id, result: {protocolVersion: 1, agentInfo: {name: 'chatcli', version: 'v1.247.0'}, agentCapabilities: {}, authMethods: []}});
      break;
    case 'session/new': {
      const sessionId = `s${++sessions}`;
      write({id, result: {sessionId, modes}});
      update(sessionId, {sessionUpdate: 'available_commands_update', availableCommands: commands});
      break;
    }
    case 'session/set_mode':
      write({id, result: {}});
      update(params.sessionId, {sessionUpdate: 'current_mode_update', currentModeId: params.modeId});
      break;
    case 'session/prompt':
      void prompt(id, params);
      break;
    default:
      if (id !== undefined) {
        write({id, error: {code: -32601, message: `unknown method ${method}`}});
      }
  }
});
process.stdin.on('end', () => process.exit(0));
