#!/usr/bin/env node
// A scripted ACP agent for tests: speaks the same newline-delimited JSON-RPC
// as `chatcli acp`, with replies chosen by keywords in the prompt.
//
//   "permission" → asks for permission, then reports the chosen option
//   "tool"       → announces a tool call, completes it, then answers
//   "slow"       → waits until cancelled
//   "crash"      → exits abruptly
//   "Request: …" → answers with a shell command (a described request)
//   anything else → echoes the prompt back in two chunks
//
// FAKE_AGENT_LOG, when set, receives every incoming message as a JSON line.

import {appendFileSync} from 'node:fs';
import {createInterface} from 'node:readline';

const log = process.env.FAKE_AGENT_LOG;
let nextRequest = 1000;
const waiting = new Map();
const cancels = new Map();
let sessions = 0;

const write = (message) => process.stdout.write(JSON.stringify({jsonrpc: '2.0', ...message}) + '\n');
const update = (sessionId, body) => write({method: 'session/update', params: {sessionId, update: body}});
const chunk = (sessionId, text) => update(sessionId, {sessionUpdate: 'agent_message_chunk', content: {type: 'text', text}});
const ask = (method, params) =>
  new Promise((resolve) => {
    const id = nextRequest++;
    waiting.set(id, resolve);
    write({id, method, params});
  });

const modes = {
  currentModeId: 'coder',
  availableModes: [
    {id: 'coder', name: 'Coder', description: 'Full agent loop'},
    {id: 'chat', name: 'Chat', description: 'No tools'},
    {id: 'agent', name: 'Agent', description: 'Step by step'}
  ]
};

async function prompt(id, params) {
  const sessionId = params.sessionId;
  const text = params.prompt
    .map((p) => (p.type === 'text' ? p.text : p.type === 'resource' ? `[${p.resource.uri}]\n${p.resource.text}` : ''))
    .join('\n');
  const done = (stopReason) => write({id, result: {stopReason}});

  if (text.includes('crash')) {
    process.exit(3);
  }
  if (text.includes('noprovider')) {
    chunk(sessionId, 'error: no LLM provider is configured in this ChatCLI instance, so chat/agent/coder tools are unavailable.');
    return done('refusal');
  }
  if (text.includes('slow')) {
    chunk(sessionId, 'working');
    await new Promise((resolve) => cancels.set(sessionId, resolve));
    return done('cancelled');
  }
  if (text.includes('Request: ')) {
    const request = text.slice(text.lastIndexOf('Request: ') + 9).trim();
    chunk(sessionId, '```sh\n');
    chunk(sessionId, `echo generated-for ${request.replace(/[^a-z0-9 -]/gi, '')}\n`);
    chunk(sessionId, '```');
    return done('end_turn');
  }
  if (text.includes('permission')) {
    const reply = await ask('session/request_permission', {
      sessionId,
      toolCall: {toolCallId: 't-perm', title: 'Run rm -rf build', status: 'pending', kind: 'execute', rawInput: {args: 'rm -rf build'}},
      options: [
        {optionId: 'allow-once', name: 'Allow once', kind: 'allow_once'},
        {optionId: 'reject-once', name: 'Reject', kind: 'reject_once'}
      ]
    });
    chunk(sessionId, `permission: ${reply.outcome?.outcome}${reply.outcome?.optionId ? ' ' + reply.outcome.optionId : ''}`);
    return done('end_turn');
  }
  if (text.includes('tool')) {
    update(sessionId, {sessionUpdate: 'agent_thought_chunk', content: {type: 'text', text: 'I should list the files.'}});
    update(sessionId, {
      sessionUpdate: 'tool_call',
      toolCallId: 't1',
      title: 'List files',
      kind: 'execute',
      status: 'in_progress',
      rawInput: {args: 'ls'}
    });
    update(sessionId, {
      sessionUpdate: 'tool_call_update',
      toolCallId: 't1',
      status: 'completed',
      content: [{type: 'content', content: {type: 'text', text: 'a.txt\nb.txt'}}]
    });
    update(sessionId, {
      sessionUpdate: 'plan',
      entries: [
        {content: 'List files', priority: 'high', status: 'completed'},
        {content: 'Report', priority: 'medium', status: 'in_progress'}
      ]
    });
    chunk(sessionId, 'Found **2 files**.\n\n```sh\nls\n```\n');
    return done('end_turn');
  }
  chunk(sessionId, 'echo: ');
  chunk(sessionId, text);
  done('end_turn');
}

createInterface({input: process.stdin}).on('line', (line) => {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  if (log) {
    appendFileSync(log, JSON.stringify(message) + '\n');
  }
  const {id, method, params} = message;
  if (method === undefined) {
    waiting.get(id)?.(message.result ?? {});
    waiting.delete(id);
    return;
  }
  switch (method) {
    case 'initialize':
      // A line that is not protocol must be tolerated by the client.
      process.stdout.write('warming up\n');
      write({
        id,
        result: {
          protocolVersion: 1,
          agentInfo: {name: 'fake-agent', version: '9.9.9'},
          // A ChatCLI that completes and lists models says so; an older one says nothing.
          agentCapabilities: process.env.FAKE_AGENT_EXTENSIONS
            ? {_meta: {chatcli: {complete: true, models: true, dotenv: {path: process.env.FAKE_AGENT_DOTENV ?? '', origin: process.env.FAKE_AGENT_DOTENV_ORIGIN ?? 'none', exists: true}}}}
            : {},
          authMethods: []
        }
      });
      break;
    case 'session/new': {
      const sessionId = `s${++sessions}`;
      write({id, result: {sessionId, modes}});
      update(sessionId, {
        sessionUpdate: 'available_commands_update',
        availableCommands: [
          {name: 'switch', description: 'Switch provider or model', input: {hint: 'provider'}},
          {name: 'session', description: 'Manage sessions'}
        ]
      });
      break;
    }
    case 'session/set_mode':
      write({id, result: {}});
      update(params.sessionId, {sessionUpdate: 'current_mode_update', currentModeId: params.modeId});
      break;
    case 'session/prompt':
      void prompt(id, params);
      break;
    case 'session/cancel':
      cancels.get(params.sessionId)?.();
      cancels.delete(params.sessionId);
      break;
    case '_chatcli/complete': {
      const line = String(params.line ?? '');
      if (line.startsWith('/session ')) {
        const word = line.slice('/session '.length);
        const items = [
          {text: 'new', description: 'Start a session'},
          {text: 'list', description: 'List sessions'},
          {text: 'load', description: 'Load a session'}
        ].filter((item) => item.text.startsWith(word));
        write({id, result: {word, items}});
      } else {
        write({id, result: {word: '', items: []}});
      }
      break;
    }
    case '_chatcli/models':
      write({
        id,
        result: {
          active_provider: 'OPENAI',
          active_model: 'gpt-test',
          providers: [
            {name: 'OPENAI', active: true, models: ['gpt-test', 'gpt-other'], models_source: 'catalog'},
            {name: 'XAI', active: false, models: ['grok-test'], models_source: 'catalog'}
          ]
        }
      });
      break;
    default:
      if (id !== undefined) {
        write({id, error: {code: -32601, message: `unknown method ${method}`}});
      }
  }
});
process.stdin.on('end', () => process.exit(0));
