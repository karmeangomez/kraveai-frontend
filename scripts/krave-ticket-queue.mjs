#!/usr/bin/env node
/* Cola automática de tickets Speed Up de KraveAI.
   Uso:
     node scripts/krave-ticket-queue.mjs peek
     node scripts/krave-ticket-queue.mjs sent <ticketId> <providerOrder,providerOrder,...>
   peek devuelve los pedidos con incidencia de rapidez sin ticket enviado.
   sent marca en KraveAI (Admin) el número de ticket ya enviado en el panel. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const [cmd, a1, a2] = process.argv.slice(2);
let body = null;
if (cmd === 'peek' && !a1) body = { action: 'ticket-queue' };
else if (cmd === 'sent' && /^\d+$/.test(a1 || '') && a2) body = { action: 'ticket-sent', ticketId: a1, providerOrders: a2.split(',').map(x => x.trim()).filter(Boolean) };
if (!body) { console.error('Uso: peek | sent <ticketId> <id,id,...>'); process.exit(2); }
let token = process.env.KRAVE_PROCESSOR_TOKEN || '';
if (!token) {
  const tokenPath = process.env.KRAVE_TOKEN_PATH || path.join(os.homedir(), '.config/kraveai/muse-ig-processor-token.txt');
  try { token = fs.readFileSync(tokenPath, 'utf8').trim(); } catch { console.error('Token procesador no disponible'); process.exit(4); }
}
try {
  const r = await fetch(process.env.KRAVE_WORKER_URL || 'https://kraveai-smm.karmeang99.workers.dev/', {
    method: 'POST', signal: AbortSignal.timeout(30000),
    headers: { 'content-type': 'application/json', origin: process.env.KRAVE_ORIGIN || 'https://kraveai.netlify.app', 'x-krave-processor': token },
    body: JSON.stringify(body)
  });
  const raw = await r.text(); let data = null; try { data = JSON.parse(raw); } catch {}
  console.log(JSON.stringify({ status: r.status, ...(data && typeof data === 'object' ? data : { raw }) }));
  if (!r.ok) process.exit(r.status === 401 || r.status === 403 ? 4 : r.status >= 500 ? 5 : 7);
} catch (e) { console.error('Error red cola tickets', e.name); process.exit(3); }
