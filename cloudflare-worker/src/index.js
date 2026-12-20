// KraveAI SMM backend on Cloudflare Workers.
// Secrets: SMM_PROVIDER_API_KEY, KRAVE_ADMIN_TOKEN
// Vars: SMM_PROVIDER_URL (default https://smmprovider.co/api/v2), ALLOWED_ORIGINS
// KV binding: KRAVE_SMM (sale prices set by Karmean; provider cost stays hidden)
let cache = { at: 0, services: null };
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function cors(env, req) {
  const allowed = String(env.ALLOWED_ORIGINS || 'https://kraveai.netlify.app').split(',').map(x => x.trim());
  const origin = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, x-krave-admin',
    'Vary': 'Origin'
  };
}
const json = (env, req, status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors(env, req) } });
async function timingSafe(a, b) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(String(a || ''))), crypto.subtle.digest('SHA-256', enc.encode(String(b || '')))]);
  const xv = new Uint8Array(x), yv = new Uint8Array(y);
  let diff = String(a || '').length ^ String(b || '').length;
  for (let i = 0; i < xv.length; i++) diff |= xv[i] ^ yv[i];
  return diff === 0 && String(b || '').length > 0;
}
async function prices(env) {
  if (!env.KRAVE_SMM) return {};
  return (await env.KRAVE_SMM.get('sale-prices', 'json')) || {};
}
async function provider(env, action, extra = {}) {
  const base = env.SMM_PROVIDER_URL || 'https://smmprovider.co/api/v2';
  const key = env.SMM_PROVIDER_API_KEY;
  if (!key) throw Object.assign(new Error('Proveedor no configurado en Cloudflare'), { status: 503 });
  const url = new URL(base);
  url.searchParams.set('key', key); // verified placement for this account
  const form = new URLSearchParams({ action, ...extra });
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString() });
  const data = await r.json().catch(() => null);
  if (!data) throw Object.assign(new Error('Respuesta inválida del proveedor'), { status: 502 });
  if (data.error) throw Object.assign(new Error(String(data.error)), { status: 502 });
  return data;
}
const NETWORKS = [['instagram',/\binstagram\b|\big\b/],['tiktok',/\btiktok\b|\btk\b/],['youtube',/\byoutube\b|\byt\b/],['threads',/\bthreads\b/],['x',/\btwitter\b|\(x\)|\bx -/],['facebook',/\bfacebook\b|\bfb\b/],['linkedin',/\blinkedin\b/],['spotify',/\bspotify\b/],['telegram',/\btelegram\b|\btg\b/],['kick',/\bkick\b/]];
const TYPES = [['live',/live|stream|concurrent|espectadores/],['followers',/follower|seguidor|subscriber|suscriptor|member|miembro/],['likes',/like|reaction|reaccion/],['comments',/comment|comentario|reply|respuesta/],['shares',/share|compart|repost|forward/],['saves',/save|guardado|playlist/],['views',/view|vista|impression|play|stream|oyente|listener/]];
function classify(s) {
  const h = norm(`${s.category} ${s.name}`);
  return { network: (NETWORKS.find(([,r]) => r.test(h)) || ['other'])[0], type: (TYPES.find(([,r]) => r.test(h)) || ['other'])[0] };
}
async function catalog(env, force = false) {
  if (!force && cache.services && Date.now() - cache.at < 10 * 60 * 1000) return cache.services;
  const raw = await provider(env, 'services');
  if (!Array.isArray(raw)) throw Object.assign(new Error('Catálogo inválido'), { status: 502 });
  cache = { at: Date.now(), services: raw.map(s => ({ id:Number(s.service), name:String(s.name||''), category:String(s.category||''), min:Number(s.min||1), max:Number(s.max||0), refill:!!s.refill, cancel:!!s.cancel, dripfeed:!!s.dripfeed, _rate:Number(s.rate||0), ...classify(s) })).filter(s => s.id > 0) };
  return cache.services;
}
function publicService(s, p, admin) {
  const sale = p[String(s.id)];
  const out = { id:s.id, name:s.name, category:s.category, network:s.network, type:s.type, min:s.min, max:s.max, refill:s.refill, cancel:s.cancel, dripfeed:s.dripfeed, salePricePer1000:sale?.price ?? null, currency:sale?.currency || 'MXN', enabled:!!sale?.enabled };
  if (admin) out.providerCostPer1000USD = s._rate;
  return out;
}

/* Clientes existentes: perfil público real de Instagram, caché KV 15 min.
   Ruta 1: HTML público del perfil (conteos exactos embebidos + meta og).
   Ruta 2: web_profile_info. Sin inventar: si IG limita, vacío y el frontend
   conserva el último dato real guardado. */
const IG_ALIAS = { televisadigital: 'televisa.presenta' }; // Televisa Digital -> Televisa Presenta (dic 2025)
function igUnescape(v){ try{ return JSON.parse('"'+String(v).replace(/"/g,'\\"')+'"'); }catch{ return String(v||''); } }
function igNum(html, key){ const m = html.match(new RegExp('"'+key+'":(\\d+)')); return m ? Number(m[1]) : null; }
function igStr(html, key){ const m = html.match(new RegExp('"'+key+'":"((?:[^"\\\\]|\\\\.)*)"')); return m ? igUnescape(m[1]) : ''; }
function igCompact(v){ if(!v) return null; const m=String(v).replace(/,/g,'').match(/^([\d.]+)([KM])?$/i); if(!m) return null; return Math.round(parseFloat(m[1])*(m[2]?(m[2].toUpperCase()==='M'?1e6:1e3):1)); }
async function igFromHtml(u){
  const r = await fetch('https://www.instagram.com/'+encodeURIComponent(u)+'/', {
    headers: { 'User-Agent':'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Accept':'text/html', 'Accept-Language':'en-US,en;q=0.9' },
    cf: { cacheTtl: 900, cacheEverything: true }
  }).catch(()=>null);
  if(!r || !r.ok) return null;
  const html = await r.text().catch(()=> '');
  const followers = igNum(html,'follower_count');
  const meta = html.match(/content="([\d.,]+[KM]?)\s+(?:Followers|seguidores),\s+([\d.,]+[KM]?)\s+(?:Following|seguidos),\s+([\d.,]+[KM]?)\s+(?:Posts|publicaciones)/);
  if(followers==null && !meta) return null;
  const ogImg = html.match(/property="og:image" content="([^"]+)"/);
  return {
    username: u,
    full_name: igStr(html,'full_name'),
    follower_count: followers!=null ? followers : igCompact(meta[1]),
    following_count: igNum(html,'following_count') ?? (meta ? igCompact(meta[2]) : null),
    media_count: igNum(html,'media_count') ?? (meta ? igCompact(meta[3]) : null),
    biography: igStr(html,'biography'),
    is_verified: /"is_verified":true/.test(html),
    is_private: /"is_private":true/.test(html),
    profile_pic_url: igStr(html,'profile_pic_url') || (ogImg ? ogImg[1].replace(/&amp;/g,'&') : ''),
    updatedAt: new Date().toISOString(), source: 'instagram-html'
  };
}
async function igFromApi(u){
  const r = await fetch('https://www.instagram.com/api/v1/users/web_profile_info/?username=' + encodeURIComponent(u), {
    headers: { 'x-ig-app-id': '936619743392459', 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15', 'Accept': 'application/json' },
    cf: { cacheTtl: 900, cacheEverything: true }
  }).catch(() => null);
  if (!r || !r.ok) return null;
  const d = await r.json().catch(() => null);
  const user = d && d.data && d.data.user;
  if (!user) return null;
  return {
    username: user.username || u,
    full_name: user.full_name || '',
    follower_count: user.edge_followed_by ? user.edge_followed_by.count : null,
    following_count: user.edge_follow ? user.edge_follow.count : null,
    media_count: user.edge_owner_to_timeline_media ? user.edge_owner_to_timeline_media.count : null,
    biography: user.biography || '',
    is_verified: !!user.is_verified,
    is_private: !!user.is_private,
    profile_pic_url: user.profile_pic_url_hd || user.profile_pic_url || '',
    updatedAt: new Date().toISOString(), source: 'instagram-public'
  };
}
async function igProfile(env, username) {
  const raw = String(username || '').trim().replace(/^@/, '').toLowerCase();
  const u = IG_ALIAS[raw] || raw;
  if (!/^[a-z0-9._]{1,30}$/.test(u)) return null;
  const cacheKey = 'ig-profile:' + u;
  if (env.KRAVE_SMM) { const hit = await env.KRAVE_SMM.get(cacheKey, 'json').catch(() => null); if (hit) return hit; }
  const out = await igFromHtml(u) || await igFromApi(u);
  if (!out) return null;
  if (env.KRAVE_SMM) await env.KRAVE_SMM.put(cacheKey, JSON.stringify(out), { expirationTtl: 900 }).catch(() => {});
  return out;
}
async function clientsRefresh(env, users) {
  const list = [...new Set((Array.isArray(users) ? users : []).map(x => String(x || '').trim().replace(/^@/, '').toLowerCase()).filter(Boolean))].slice(0, 30);
  const usuarios = {}; let i = 0;
  async function worker() { while (i < list.length) { const u = list[i++]; const info = await igProfile(env, u); if (info) usuarios[u] = info; } }
  await Promise.all(Array.from({ length: Math.min(3, list.length) }, worker));
  return { usuarios, total: list.length, updated: Object.keys(usuarios).length, updatedAt: new Date().toISOString() };
}
export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env, req) });
    if (req.method === 'GET') return json(env, req, 200, { ok:true, service:'kraveai-smm', providerConfigured:!!env.SMM_PROVIDER_API_KEY, adminConfigured:!!String(env.KRAVE_ADMIN_TOKEN||'').trim(), pricesStore:!!env.KRAVE_SMM });
    if (req.method !== 'POST') return json(env, req, 405, { error:'Método no permitido' });
    let input; try { input = await req.json(); } catch { return json(env, req, 400, { error:'JSON inválido' }); }
    const action = String(input.action || '');
    const admin = await timingSafe(String(req.headers.get('x-krave-admin')||'').trim(), String(env.KRAVE_ADMIN_TOKEN||'').trim());
    try {
      if (action === 'auth') { if (!admin) return json(env, req, 401, { error:'Contraseña Admin incorrecta' }); return json(env, req, 200, { ok:true, admin:true }); }
      if (action === 'clients-refresh') { return json(env, req, 200, await clientsRefresh(env, input.users)); }
      if (action === 'catalog') {
        const [services, p] = await Promise.all([catalog(env, !!input.refresh && admin), prices(env)]);
        let list = services;
        if (input.network) list = list.filter(s => s.network === input.network);
        if (input.type) list = list.filter(s => s.type === input.type);
        if (input.category) list = list.filter(s => s.category === input.category);
        if (input.q) { const q = norm(input.q); list = list.filter(s => norm(`${s.id} ${s.category} ${s.name}`).includes(q)); }
        const total = list.length, offset = Math.max(0, Number(input.offset || 0)), limit = Math.min(500, Math.max(1, Number(input.limit || 100)));
        return json(env, req, 200, { total, totalCatalog:services.length, categories:[...new Set(services.map(s=>s.category))].sort(), syncedAt:new Date(cache.at).toISOString(), services:list.slice(offset, offset+limit).map(s=>publicService(s,p,admin)) });
      }
      if (action === 'set-price') {
        if (!admin) return json(env, req, 401, { error:'Admin requerido' });
        if (!env.KRAVE_SMM) return json(env, req, 503, { error:'Falta KV KRAVE_SMM en Cloudflare' });
        const id = String(Number(input.service)); if (!(Number(id)>0)) return json(env, req, 400, { error:'Servicio inválido' });
        const p = await prices(env);
        if (input.price === null || input.price === '') delete p[id];
        else { const price = Number(input.price); if (!(price>0)) return json(env, req, 400, { error:'Precio inválido' }); p[id] = { price, currency:'MXN', enabled:input.enabled !== false, updatedAt:new Date().toISOString() }; }
        await env.KRAVE_SMM.put('sale-prices', JSON.stringify(p));
        return json(env, req, 200, { ok:true, service:Number(id), sale:p[id] || null });
      }
      if (action === 'balance') { if (!admin) return json(env, req, 401, { error:'Admin requerido' }); return json(env, req, 200, await provider(env,'balance')); }
      if (action === 'add') {
        if (!admin) return json(env, req, 401, { error:'Pedido protegido: falta autorización' });
        const services = await catalog(env), svc = services.find(s=>s.id===Number(input.service));
        if (!svc) return json(env, req, 400, { error:'Servicio no existe en catálogo sincronizado' });
        const p = await prices(env), sale = p[String(svc.id)];
        if (!sale?.enabled || !(sale.price>0)) return json(env, req, 409, { error:'Karmean aún no puso precio de venta a este servicio' });
        const quantity = Number(input.quantity), link = String(input.link||'').trim();
        if (!Number.isInteger(quantity) || quantity < svc.min || (svc.max && quantity > svc.max)) return json(env, req, 400, { error:`Cantidad debe estar entre ${svc.min} y ${svc.max}` });
        let u; try { u = new URL(link.startsWith('http') ? link : `https://${link}`); } catch { return json(env, req, 400, { error:'Enlace inválido' }); }
        if (!['http:','https:'].includes(u.protocol)) return json(env, req, 400, { error:'Enlace inválido' });
        const extra = { service:String(svc.id), link:u.toString(), quantity:String(quantity) };
        if (input.comments) extra.comments = String(input.comments).slice(0,2000);
        if (input.runs && svc.dripfeed) { extra.runs=String(Math.max(1,Number(input.runs))); extra.interval=String(Math.max(1,Number(input.interval||60))); }
        const order = await provider(env,'add',extra);
        return json(env, req, 200, { ok:true, order:order.order, service:svc.id, quantity, saleTotalMXN:+(sale.price*quantity/1000).toFixed(2) });
      }
      if (action === 'status') { if (!admin) return json(env, req, 401, { error:'Admin requerido' }); return json(env, req, 200, await provider(env,'status',{order:String(input.order||'')})); }
      return json(env, req, 400, { error:'Acción no permitida' });
    } catch (e) { return json(env, req, e.status || 502, { error:e.message || 'Error del proveedor' }); }
  }
};
