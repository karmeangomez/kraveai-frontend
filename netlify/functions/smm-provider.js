// KraveAI SMM catalog + protected orders.
// Netlify env: SMM_PROVIDER_URL, SMM_PROVIDER_API_KEY, KRAVE_ADMIN_TOKEN
// Provider cost (rate) is never returned to clients. Sale prices are set by
// Karmean in Admin mode and persisted in Netlify Blobs (store: krave-smm).
const crypto = require('crypto');
let cache = { at: 0, services: null };
const json = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(body) });
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function timingSafe(a, b) { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || '')); return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y); }
function isAdmin(event) { return timingSafe(event.headers['x-krave-admin'] || event.headers['X-Krave-Admin'], process.env.KRAVE_ADMIN_TOKEN); }
async function store() { const { getStore } = await import('@netlify/blobs'); return getStore('krave-smm'); }
async function prices() { try { return (await (await store()).get('sale-prices', { type: 'json' })) || {}; } catch { return {}; } }
async function savePrices(p) { await (await store()).setJSON('sale-prices', p); }
async function provider(action, extra = {}) {
  const url = process.env.SMM_PROVIDER_URL, key = process.env.SMM_PROVIDER_API_KEY;
  if (!url || !key) throw Object.assign(new Error('Proveedor no configurado en Netlify'), { status: 503 });
  const form = new URLSearchParams({ key, action, ...extra });
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString() });
  const data = await r.json().catch(() => null);
  if (!data) throw Object.assign(new Error('Respuesta inválida del proveedor'), { status: 502 });
  if (data.error) throw Object.assign(new Error(String(data.error)), { status: 502 });
  return data;
}
const NETWORKS = [
  ['instagram', /\binstagram\b|\big\b/], ['tiktok', /\btiktok\b|\btk\b/], ['youtube', /\byoutube\b|\byt\b/],
  ['threads', /\bthreads\b/], ['x', /\btwitter\b|\(x\)|\bx -/], ['facebook', /\bfacebook\b|\bfb\b/],
  ['linkedin', /\blinkedin\b/], ['spotify', /\bspotify\b/], ['telegram', /\btelegram\b|\btg\b/], ['kick', /\bkick\b/]
];
const TYPES = [
  ['live', /live|stream|concurrent|espectadores/], ['followers', /follower|seguidor|subscriber|suscriptor|member|miembro/],
  ['likes', /like|reaction|reaccion/], ['comments', /comment|comentario|reply|respuesta/],
  ['shares', /share|compart|repost|forward/], ['saves', /save|guardado|playlist/],
  ['views', /view|vista|impression|play|stream|oyente|listener/]
];
function classify(s) {
  const h = norm(`${s.category} ${s.name}`);
  const network = (NETWORKS.find(([, r]) => r.test(h)) || ['other'])[0];
  const type = (TYPES.find(([, r]) => r.test(h)) || ['other'])[0];
  return { network, type };
}
async function catalog(force = false) {
  if (!force && cache.services && Date.now() - cache.at < 10 * 60 * 1000) return cache.services;
  const raw = await provider('services');
  if (!Array.isArray(raw)) throw Object.assign(new Error('Catálogo inválido'), { status: 502 });
  cache = { at: Date.now(), services: raw.map(s => ({ id: Number(s.service), name: String(s.name || ''), category: String(s.category || ''), type: String(s.type || ''), min: Number(s.min || 1), max: Number(s.max || 0), refill: !!s.refill, cancel: !!s.cancel, dripfeed: !!s.dripfeed, _rate: Number(s.rate || 0), ...classify(s) })).filter(s => s.id > 0) };
  return cache.services;
}
function publicService(s, p, admin) {
  const sale = p[String(s.id)];
  const out = { id: s.id, name: s.name, category: s.category, network: s.network, type: s.type, min: s.min, max: s.max, refill: s.refill, cancel: s.cancel, dripfeed: s.dripfeed, salePricePer1000: sale?.price ?? null, currency: sale?.currency || 'MXN', enabled: !!sale?.enabled };
  if (admin) out.providerCostPer1000USD = s._rate;
  return out;
}
exports.handler = async event => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Método no permitido' });
  let input; try { input = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'JSON inválido' }); }
  const action = String(input.action || ''), admin = isAdmin(event);
  try {
    if (action === 'catalog') {
      const [services, p] = await Promise.all([catalog(!!input.refresh && admin), prices()]);
      let list = services;
      if (input.network) list = list.filter(s => s.network === input.network);
      if (input.type) list = list.filter(s => s.type === input.type);
      if (input.category) list = list.filter(s => s.category === input.category);
      if (input.q) { const q = norm(input.q); list = list.filter(s => norm(`${s.id} ${s.category} ${s.name}`).includes(q)); }
      const total = list.length, offset = Math.max(0, Number(input.offset || 0)), limit = Math.min(500, Math.max(1, Number(input.limit || 100)));
      const categories = [...new Set(services.map(s => s.category))].sort();
      return json(200, { total, totalCatalog: services.length, categories, syncedAt: new Date(cache.at).toISOString(), services: list.slice(offset, offset + limit).map(s => publicService(s, p, admin)) });
    }
    if (action === 'set-price') {
      if (!admin) return json(401, { error: 'Admin requerido' });
      const id = String(Number(input.service)); if (!(Number(id) > 0)) return json(400, { error: 'Servicio inválido' });
      const p = await prices();
      if (input.price === null || input.price === '') delete p[id];
      else { const price = Number(input.price); if (!(price > 0)) return json(400, { error: 'Precio inválido' }); p[id] = { price, currency: 'MXN', enabled: input.enabled !== false, updatedAt: new Date().toISOString() }; }
      await savePrices(p); return json(200, { ok: true, service: Number(id), sale: p[id] || null });
    }
    if (action === 'balance') { if (!admin) return json(401, { error: 'Admin requerido' }); return json(200, await provider('balance')); }
    if (action === 'add') {
      // Protected: only Admin (or a future verified-payment webhook reusing this token server-side) can spend balance.
      if (!admin) return json(401, { error: 'Pedido protegido: falta autorización' });
      const services = await catalog(), svc = services.find(s => s.id === Number(input.service));
      if (!svc) return json(400, { error: 'Servicio no existe en catálogo sincronizado' });
      const p = await prices(), sale = p[String(svc.id)];
      if (!sale?.enabled || !(sale.price > 0)) return json(409, { error: 'Karmean aún no puso precio de venta a este servicio' });
      const quantity = Number(input.quantity), link = String(input.link || '').trim();
      if (!Number.isInteger(quantity) || quantity < svc.min || (svc.max && quantity > svc.max)) return json(400, { error: `Cantidad debe estar entre ${svc.min} y ${svc.max}` });
      let u; try { u = new URL(link.startsWith('http') ? link : `https://${link}`); } catch { return json(400, { error: 'Enlace inválido' }); }
      if (!['http:', 'https:'].includes(u.protocol)) return json(400, { error: 'Enlace inválido' });
      const extra = { service: String(svc.id), link: u.toString(), quantity: String(quantity) };
      if (input.comments) extra.comments = String(input.comments).slice(0, 2000);
      if (input.runs && svc.dripfeed) { extra.runs = String(Math.max(1, Number(input.runs))); extra.interval = String(Math.max(1, Number(input.interval || 60))); }
      const order = await provider('add', extra);
      return json(200, { ok: true, order: order.order, service: svc.id, quantity, saleTotalMXN: +(sale.price * quantity / 1000).toFixed(2) });
    }
    if (action === 'status') { if (!admin) return json(401, { error: 'Admin requerido' }); return json(200, await provider('status', { order: String(input.order || '') })); }
    return json(400, { error: 'Acción no permitida' });
  } catch (e) { return json(e.status || 502, { error: e.message || 'Error del proveedor' }); }
};
