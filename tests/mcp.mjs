// A harness talking to idle's MCP server over stdio. Notifications the server sends land in `notices`.

import { spawn } from 'node:child_process';

export function mcp(bin, env, cwd) {
  const server = spawn(process.execPath, [bin, 'mcp'], { env, cwd, stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  const notices = [];
  let buffer = '';
  server.stdout.on('data', (chunk) => {
    buffer += chunk;
    for (let at; (at = buffer.indexOf('\n')) >= 0; buffer = buffer.slice(at + 1)) {
      const message = JSON.parse(buffer.slice(0, at));
      if (message.id === undefined || !replies.has(message.id)) notices.push(message);
      replies.get(message.id)?.(message);
    }
  });
  let next = 0;
  const write = (message) => server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  const ask = (method, params) => new Promise((done) => {
    const id = ++next;
    replies.set(id, done);
    write({ id, method, params });
  });
  const close = () => { server.stdin.end(); return new Promise((done) => server.on('exit', done)); };
  return { ask, write, notices, close };
}
