#!/usr/bin/env node
/* Cola gratis KraveAI procesada por el navegador de Muse (sin proxy).
   Uso:
     node scripts/muse-ig-queue.mjs peek
     node scripts/muse-ig-queue.mjs heartbeat <username>
     node scripts/muse-ig-queue.mjs claim <username>
     node scripts/muse-ig-queue.mjs complete <taskId> <done|blocked|session_expired|failed> [error]
   La llave del procesador vive fuera del repositorio, en hidden_files
   del goal KraveAI; nunca se imprime. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tokenPath = path.join(os.homedir(), 'workspace/goals/kraveai-panel-de-servicios-smm-con-precios-premium/hidden_files/muse-ig-processor-token.txt');
const token = fs.readFileSync(tokenPath, 'utf8').trim();
const [cmd, a1, a2, ...rest] = process.argv.slice(2);
const body =
  cmd === 'peek' ? { action: 'ig-muse-peek' } :
  cmd === 'heartbeat' ? { action: 'ig-muse-heartbeat', username: a1 } :
  cmd === 'claim' ? { action: 'ig-muse-claim', username: a1 } :
  cmd === 'complete' ? { action: 'ig-muse-complete', taskId: a1, result: a2, error: rest.join(' ') || undefined } :
  null;
if (!body) { console.error('Uso: peek | heartbeat <username> | claim <username> | complete <taskId> <done|blocked|session_expired|failed> [error]'); process.exit(2); }
const r = await fetch('https://kraveai-smm.karmeang99.workers.dev/', {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: 'https://kraveai.netlify.app', 'x-krave-processor': token },
  body: JSON.stringify(body),
});
const data = await r.json().catch(() => null);
console.log(JSON.stringify({ status: r.status, ...data }));
if (!r.ok) process.exit(1);
