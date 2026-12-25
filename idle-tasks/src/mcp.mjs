// MCP server over stdio — the same operations list the CLI is generated from.
// Newline-delimited JSON-RPC. It holds no database open between calls: each tool
// call is one transaction, exactly like one CLI call.

import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OPS, Refused, runOp } from './ops.mjs';
import { context, repository, workdir } from './context.mjs';
import { readFileSync } from 'node:fs';
import { home } from './store.mjs';

const OWN_FOLDER = resolve(join(dirname(fileURLToPath(import.meta.url)), '..'));

const TYPES = {
  string: { type: 'string' },
  bool: { type: 'boolean' },
  list: { type: 'array', items: { type: 'string' } },
  json: { type: 'object' },
};

// The maintainer's approval card (MCP Apps): the chat shows approve's result with it, and only the
// card may call verdict — the host keeps app-only tools from the agent.
const CARD = 'ui://idle/approve';
const MIME = 'text/html;profile=mcp-app';
const card = readFileSync(new URL('./card.html', import.meta.url), 'utf8');

const tools = OPS.filter((op) => !op.cliOnly).map((op) => ({
  name: op.name,
  description: op.summary,
  ...(op.name === 'approve' || op.appOnly ? { _meta: { ui: { resourceUri: CARD, ...(op.appOnly ? { visibility: ['app'] } : {}) } } } : {}),
  inputSchema: {
    type: 'object',
    properties: {
      ...Object.fromEntries((op.args ?? []).map((arg) => [arg, { type: 'string' }])),
      ...Object.fromEntries(Object.entries(op.flags ?? {}).map(([name, f]) => [name, { ...TYPES[f.type], description: f.desc }])),
      by: { type: 'string', description: 'who you are, e.g. harness/model — recorded on claims, feedback and memories' },
      project: { type: 'string', description: 'project label; leave out — it is taken from the repository you are working in' },
    },
    required: op.args ?? [],
  },
}));

// The machine's own setting only: the workspace, and so its settings, are not known yet.
const reviewOn = () => { try { return JSON.parse(readFileSync(join(home(), 'config.json'), 'utf8')).review === true; } catch { return false; } };

// For hosts with no session hook (Codex, Antigravity): the note the session-start hook gives.
const instructions = () => `This project tracks its work in idle-tasks, the record of work. When you lead or do work with the workflow skills (/orchestrate, /build, /review, /design), load the \`idle-tasks:idle\` skill and keep their pieces in the record, as its "With the workflow skills" section says.${reviewOn() ? '' : ' Review is off on this machine, so unrated submitted work becomes done without one: ask the maintainer to set "review": true in ~/.idle/config.json before unrated work is submitted. Rated work is always reviewed.'}`;

export function serve() {
  const session = randomBytes(3).toString('hex');
  let client = 'mcp';
  let roots = false;
  const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  const text = (body, isError = false) => ({ content: [{ type: 'text', text: body }], isError });

  // An agent gets the record only inside a repository: a session started in a scratch folder
  // must not reach every project's tasks. Our own install folder says nothing about where the work is.
  const inRepository = () => !!process.env.IDLE_PROJECT || (resolve(workdir()) !== OWN_FOLDER && repository() !== null);
  let hidden = false;
  // Some harnesses (Antigravity) fix a session's tools at the first list, so that list waits for the
  // workspace root — not for long: a harness may only answer once it has the list.
  let rooted;
  const workspace = new Promise((done) => { rooted = done; });

  async function call({ name, arguments: input = {} } = {}) {
    const op = tools.find((t) => t.name === name) && OPS.find((o) => o.name === name);
    if (!op) return text(`unknown operation "${name}"`, true);
    if (!inRepository()) return text(`refused: not inside a repository (${workdir()}) — the record of work is served only to sessions in a repository`, true);
    try {
      const result = await runOp(op, input, context(input, `${client}/${session}`));
      if (result?.card) return { ...text(JSON.stringify({ ...result, card: undefined }, null, 2)), structuredContent: result };
      return text(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
    } catch (err) {
      if (err instanceof Refused) return text(`refused: ${err.message}`, true);
      if (err.code === '23514') return text(`refused: too long or not allowed (${err.constraint ?? err.message})`, true);
      return text(`failed: ${err.message}`, true);
    }
  }

  const pending = new Set();
  const lines = createInterface({ input: process.stdin });
  // The harness closing stdin is the end of the session; finish what is in flight first.
  lines.on('close', async () => { await Promise.allSettled(pending); process.exit(0); });
  lines.on('line', (line) => {
    const work = handle(line).finally(() => pending.delete(work));
    pending.add(work);
  });

  // One bad message must not end the session: whatever goes wrong becomes a JSON-RPC error.
  async function handle(line) {
    let message;
    try { message = JSON.parse(line); } catch { return; }
    try {
      await answer(message);
    } catch (err) {
      if (message?.id !== undefined) send({ id: message.id, error: { code: -32603, message: String(err?.message ?? err) } });
    }
  }

  async function answer(message) {
    const { id, method, params } = message;
    if (id === 'roots' && !method) {
      // A harness may start us from the plugin's folder; the workspace root it names is where the work is.
      const uri = message.result?.roots?.[0]?.uri;
      if (uri?.startsWith('file://') && !process.env.IDLE_PROJECT_DIR && !process.env.CLAUDE_PROJECT_DIR) process.env.IDLE_PROJECT_DIR = fileURLToPath(uri);
      rooted();
      if (hidden && inRepository()) { hidden = false; send({ method: 'notifications/tools/list_changed' }); }
      return;
    }
    if (method === 'notifications/initialized' && roots) send({ id: 'roots', method: 'roots/list' });
    if (id === undefined) return; // any other notification: nothing to answer
    if (method === 'initialize') {
      client = params?.clientInfo?.name ?? client;
      roots = !!params?.capabilities?.roots;
      send({ id, result: { protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: { listChanged: true }, resources: {} }, serverInfo: { name: 'idle', version: '1.1.2' }, instructions: instructions() } });
    } else if (method === 'ping') send({ id, result: {} });
    else if (method === 'tools/list') {
      if (roots && !inRepository()) await Promise.race([workspace, new Promise((done) => setTimeout(done, 3000).unref())]);
      hidden = !inRepository();
      send({ id, result: { tools: hidden ? [] : tools } });
    }
    else if (method === 'tools/call') send({ id, result: await call(params) });
    else if (method === 'resources/list') send({ id, result: { resources: [{ uri: CARD, name: 'approve', description: "The maintainer's approval card", mimeType: MIME }] } });
    else if (method === 'resources/read' && params?.uri === CARD) send({ id, result: { contents: [{ uri: CARD, mimeType: MIME, text: card }] } });
    else if (method === 'resources/read') send({ id, error: { code: -32002, message: `resource not found: ${params?.uri}` } });
    else send({ id, error: { code: -32601, message: `method not found: ${method}` } });
  }
}
