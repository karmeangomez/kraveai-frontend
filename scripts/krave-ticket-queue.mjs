#!/usr/bin/env node
/* Cola automática de tickets Speed Up de KraveAI.
   Uso:
     node scripts/krave-ticket-queue.mjs peek
     node scripts/krave-ticket-queue.mjs sent <ticketId> <providerOrder,providerOrder,...>
     node scripts/krave-ticket-queue.mjs open   (tickets enviados sin resolver, para revisar respuestas)
     echo 'texto respuesta' | node scripts/krave-ticket-queue.mjs reply <ticketId> [estado]
   peek devuelve tickets[] separados: Cancel (rescate: cancelar y reenviar
   rápido) y Speed Up; enviar un ticket por cada entrada de tickets[].
   rescue devuelve el estado del rescate automático (candidatos/minutos).
   sent marca en KraveAI (Admin) el número de ticket ya enviado en el panel. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const [cmd, a1, a2] = process.argv.slice(2);
let replyText='';if(cmd==='reply'||cmd==='avg-times'){replyText=fs.readFileSync(0,'utf8').trim();}
let body = null;
if (cmd === 'peek' && !a1) body = { action: 'ticket-queue' };
else if (cmd === 'rescue' && !a1) body = { action: 'rescue-status', refresh: true };
else if (cmd === 'avg-times' && replyText) { try { body = { action: 'avg-times', times: JSON.parse(replyText) }; } catch { console.error('avg-times: JSON inválido, ej. {"12460":12}'); process.exit(2); } }
else if (cmd === 'open' && !a1) body = { action: 'ticket-open' };
else if (cmd === 'reply' && /^\d+$/.test(a1 || '') && replyText) body = { action: 'ticket-reply', ticketId: a1, text: replyText, status: a2 || '' };
else if (cmd === 'sent' && /^\d+$/.test(a1 || '') && a2) body = { action: 'ticket-sent', ticketId: a1, providerOrders: a2.split(',').map(x => x.trim()).filter(Boolean) };
if (!body) { console.error('Uso: peek | rescue | avg-times (JSON por stdin) | open | sent <ticketId> <id,id,...> | reply <ticketId> [estado] < texto'); process.exit(2); }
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
