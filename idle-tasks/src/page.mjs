// The maintainer's approval page: one decision, one click, on this machine only. Started detached by
// `idle approve --ask`; prints its port, serves the link's token, records the click, and exits — also
// after a day unanswered. GET only shows; POST decides.

import { createServer } from 'node:http';
import { spawnSync } from 'node:child_process';
import { Refused, asked, clicked } from './ops.mjs';
import { withStore } from './store.mjs';

const [id, token] = process.argv.slice(2);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const block = (title, body) => (body && String(body).trim() ? `<h2>${esc(title)}</h2><pre>${esc(String(body).trim())}</pre>` : '');

function changed(since, checked) {
  if (!since || !checked?.commit || !checked.in) return '';
  const r = spawnSync('git', ['diff', '--stat', `${since}..${checked.commit.replace('+dirty', '')}`], { cwd: checked.in, encoding: 'utf8' });
  return r.status === 0 ? r.stdout : '';
}

function html(body) {
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>idle — approve</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#1d1d1f}pre{white-space:pre-wrap;background:#f5f5f7;padding:.75rem;border-radius:6px}
textarea{width:100%;min-height:5rem;font:inherit}button{font:inherit;padding:.6rem 1.4rem;margin:.5rem .5rem 0 0;border-radius:6px;border:1px solid #888;cursor:pointer}
.ok{background:#1f7a3a;color:#fff;border-color:#1f7a3a}.no{background:#fff}.warn{color:#a40}@media(prefers-color-scheme:dark){body{background:#1d1d1f;color:#eee}pre{background:#2c2c2e}.no{background:#2c2c2e;color:#eee}}</style>${body}`;
}

async function show() {
  const a = await withStore((s) => asked(s, id, token));
  const t = a.task;
  const what = a.stage === 'plan' ? 'the plan' : 'the result';
  const reviews = a.reviews.map((r) => `${r.by}${r.note ? `: ${r.note}` : ''}`).join('\n');
  return html(`<h1>Approve ${what}?</h1><p><b>${esc(t.id)}</b> — ${esc(t.title)}</p>
${a.changed ? `<p class="warn">It changed since you were asked; approving is refused — ask again.</p>` : ''}
${block(a.stage === 'plan' ? 'Your words' : 'How it is used', a.stage === 'plan' ? a.interview : t.consumer_scenario)}
${block('Goal', t.goal)}
${a.stage === 'plan' ? block('Plan', t.plan) : block(`What to try — from ${a.asker}`, a.note)}
${a.stage === 'result' ? block('What changed', changed(a.since, a.checked)) + block('Checks', a.checked?.ran?.length ? `${a.checked.ran.join('\n')}\npassed at ${a.checked.commit ?? '—'}` : 'none ran') + block('Agent review', reviews) : block(`Note from ${a.asker}`, a.note)}
<form method="post"><h2>Your verdict</h2><textarea name="note" placeholder="Optional: why, or what is still wrong"></textarea>
<button class="ok" name="verdict" value="approve">Approve</button><button class="no" name="verdict" value="reject">Reject</button></form>`);
}

const server = createServer(async (req, res) => {
  const reply = (code, body) => { res.writeHead(code, { 'content-type': 'text/html; charset=utf-8' }); res.end(body); };
  if (new URL(req.url, 'http://x').pathname !== `/${token}`) return reply(404, html('<p>Not found.</p>'));
  try {
    if (req.method === 'GET') return reply(200, await show());
    if (req.method !== 'POST') return reply(405, html('<p>Not allowed.</p>'));
    let raw = '';
    for await (const chunk of req) { raw += chunk; if (raw.length > 20_000) return reply(413, html('<p>Too long.</p>')); }
    const form = new URLSearchParams(raw);
    const done = await withStore((s) => clicked(s, id, token, form.get('verdict'), form.get('note')?.trim() || undefined));
    reply(200, html(`<h1>${done.verdict === 'approve' ? 'Approved' : 'Sent back'}</h1><p>${esc(done.id)} is now <b>${esc(done.status)}</b>. You can close this tab.</p>`));
    setTimeout(() => process.exit(0), 200);
  } catch (err) {
    reply(err instanceof Refused ? 409 : 500, html(`<p class="warn">${esc(err.message)}</p>`));
  }
});
server.listen(0, '127.0.0.1', () => process.stdout.write(`${server.address().port}\n`));
setTimeout(() => process.exit(0), 24 * 60 * 60_000);
