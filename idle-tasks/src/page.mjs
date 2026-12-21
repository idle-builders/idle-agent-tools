// The maintainer's approval page: one decision, one click, on this machine only. Started detached by
// `idle approve --ask`; prints its port, records one click, and exits — or after a day unanswered.

import { createServer } from 'node:http';
import { Refused, asked, clicked } from './ops.mjs';
import { withStore } from './store.mjs';

const [id, token] = process.argv.slice(2);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const block = (title, body) => (String(body ?? '').trim() ? `<h2>${title}</h2><pre>${esc(String(body).trim())}</pre>` : '');
const html = (body) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>idle — approve</title>
<style>body{font:15px/1.5 system-ui;max-width:46rem;margin:2rem auto;padding:0 1rem}pre{white-space:pre-wrap;background:#8881;padding:.75rem}textarea{width:100%;min-height:4rem}button{font:inherit;padding:.5rem 1.2rem;margin:.5rem .5rem 0 0}</style>${body}`;

async function show() {
  const { task: t, stage, by, note, interview } = await withStore((s) => asked(s, id, token));
  return html(`<h1>Approve the ${stage}?</h1><p><b>${esc(t.id)}</b> — ${esc(t.title)}</p>
${block(stage === 'plan' ? 'Your words' : 'How it is used', stage === 'plan' ? interview : t.consumer_scenario)}${block('Goal', t.goal)}
${stage === 'plan' ? block('Plan', t.plan) : ''}${block(`${stage === 'plan' ? 'Note' : 'What to try'} — from ${esc(by)}`, note)}
<form method="post"><textarea name="note" placeholder="Optional: why, or what is still wrong"></textarea>
<button name="verdict" value="approve">Approve</button><button name="verdict" value="reject">Reject</button></form>`);
}

const server = createServer(async (req, res) => {
  const reply = (code, body) => { res.writeHead(code, { 'content-type': 'text/html; charset=utf-8' }); res.end(html(body)); };
  if (new URL(req.url, 'http://x').pathname !== `/${token}`) return reply(404, '<p>Not found.</p>');
  try {
    if (req.method !== 'POST') return reply(200, await show());
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const form = new URLSearchParams(raw.slice(0, 20_000));
    const done = await withStore((s) => clicked(s, id, token, form.get('verdict'), form.get('note')?.trim() || undefined));
    reply(200, `<h1>${done.verdict === 'approve' ? 'Approved' : 'Sent back'}</h1><p>${esc(done.id)} is now <b>${esc(done.status)}</b>. You can close this tab.</p>`);
    setTimeout(() => process.exit(0), 200);
  } catch (err) {
    reply(err instanceof Refused ? 409 : 500, `<p>${esc(err.message)}</p>`);
    if (err instanceof Refused) setTimeout(() => process.exit(0), 200); // a dead link stays dead
  }
});
server.listen(0, '127.0.0.1', () => process.stdout.write(`${server.address().port}\n`));
setTimeout(() => process.exit(0), 24 * 60 * 60_000);
