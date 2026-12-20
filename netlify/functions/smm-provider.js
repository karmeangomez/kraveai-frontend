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

/* Estadísticas KraveAI: velocidad/inicio/garantía extraídos del panel original.
   Score interno por red+tipo; costo solo pondera, nunca se expone al cliente. */
function statText(s){return norm(String(`${s.category||''} ${s.name||''}`).normalize('NFKC')).replace(/[–—]/g,'-');}
function amount(v,u){const n=Number(String(v).replace(/,/g,''));return n*({k:1e3,m:1e6,b:1e9}[String(u||'').toLowerCase()]||1);}
function parseSpeed(s){
 const h=statText(s);let vals=[];
 const range=/(?:speed|velocidad)?\s*:?\s*(\d+(?:[.,]\d+)?)\s*([kmb])?\s*-\s*(\d+(?:[.,]\d+)?)\s*([kmb])?\s*(?:\/|\s*(?:per|por)\s*|\s+)(day|dia|daily|hour|hora|hr)\b/g;
 for(const m of h.matchAll(range)){const f=/hour|hora|hr/.test(m[5])?24:1;vals.push([amount(m[1],m[2]||m[4])*f,amount(m[3],m[4]||m[2])*f]);}
 const single=/(?:speed|velocidad|day|dia)\s*:?\s*(\d+(?:[.,]\d+)?)\s*([kmb])\b(?!\s*-)|(\d+(?:[.,]\d+)?)\s*([kmb])\s*(?:\/|\s*(?:per|por)\s*|\s+)(day|dia|daily|hour|hora|hr)\b/g;
 for(const m of h.matchAll(single)){const v=amount(m[1]||m[3],m[2]||m[4]);const f=/hour|hora|hr/.test(m[5]||'')?24:1;if(v>=100)vals.push([v*f,v*f]);}
 const hrs=/(\d+(?:[.,]\d+)?)\s*([kmb])\s*-\s*(\d+(?:[.,]\d+)?)\s*(?:hr|hour|hora)/g;
 for(const m of h.matchAll(hrs)){const v=amount(m[1],m[2])*24/Math.max(1,Number(m[3]));vals.push([v,v]);}
 vals=vals.filter(([a,b])=>a>0&&b>=a&&b<=1e9);if(!vals.length)return null;
 vals.sort((a,b)=>b[1]-a[1]);return{min:Math.round(vals[0][0]),max:Math.round(vals[0][1])};
}
function parseStart(s){const h=statText(s);if(/\binstant|instantaneo|immediate|inmediato\b/.test(h))return{hours:0,label:'Inicio instantáneo'};
 const m=h.match(/(?:start(?: time)?|inicio)\s*:?\s*(\d+(?:[.,]\d+)?)\s*(?:-\s*(\d+(?:[.,]\d+)?))?\s*(min|minute|minuto|hr|hour|hora)/);
 if(m){const f=/min/.test(m[3])?1/60:1,a=Number(m[1])*f,b=Number(m[2]||m[1])*f;return{hours:b,label:b<1?'Inicio en minutos':`Inicio ${m[1]}${m[2]?'-'+m[2]:''} h`};}
 return null;}
function fmtSpeed(v){if(!v)return'';if(v>=1e6)return (v/1e6).toLocaleString('es-MX',{maximumFractionDigits:1})+'M';if(v>=1e3)return (v/1e3).toLocaleString('es-MX',{maximumFractionDigits:1})+'K';return String(Math.round(v));}
function enrichStats(services){
 const groups=new Map();
 for(const s of services){const h=statText(s),sp=parseSpeed(s),st=parseStart(s);
  s._stats={speedMin:sp?.min||null,speedMax:sp?.max||null,speedLabel:sp?`${fmtSpeed(sp.min)}${sp.max!==sp.min?'–'+fmtSpeed(sp.max):''}/día`:'Velocidad no indicada',startHours:st?.hours??null,startLabel:st?.label||'Inicio según panel',lifetime:/lifetime|de por vida|life time/.test(h),nonDrop:/non ?drop|no drop|0% drop|%0 drop|sin caida/.test(h),real:/100% real|real users|usuarios reales/.test(h),bestClaim:/\bbest\b|top pick|recomendado/.test(h)};
  const k=`${s.network}|${s.type}`;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(s);}
 for(const list of groups.values()){
  const speeds=list.map(s=>s._stats.speedMax).filter(Boolean).sort((a,b)=>a-b),rates=list.map(s=>s._rate).filter(v=>v>0).sort((a,b)=>a-b);
  const pct=(arr,v,inv=false)=>{if(!arr.length||!v)return .35;let i=arr.findIndex(x=>x>=v);if(i<0)i=arr.length-1;const p=arr.length<2?1:i/(arr.length-1);return inv?1-p:p;};
  for(const s of list){const x=s._stats;let score=34*pct(speeds,x.speedMax)+14*pct(rates,s._rate,true);
   score+=x.lifetime?13:s.refill?9:0;score+=x.nonDrop?10:0;score+=x.real?7:0;score+=s.cancel?4:0;score+=x.bestClaim?4:0;
   score+=x.startHours==null?2:Math.max(0,8-Math.min(8,x.startHours/6));score+=s.min<=100?4:s.min<=1000?2:0;score+=s.max>=100000?2:0;
   x.score=Math.max(1,Math.min(99,Math.round(score)));x.groupTotal=list.length;}
  [...list].sort((a,b)=>b._stats.score-a._stats.score||(b._stats.speedMax||0)-(a._stats.speedMax||0)).forEach((s,i)=>s._stats.rank=i+1);
  const best=[...list].sort((a,b)=>a._stats.rank-b._stats.rank)[0];
  const fastest=[...list].filter(s=>s._stats.speedMax).sort((a,b)=>b._stats.speedMax-a._stats.speedMax||b._stats.score-a._stats.score)[0];
  for(const s of list)s._stats.badges=[...(s===best?['best']:[]),...(s===fastest?['fastest']:[])];
 }
 return services;
}

/* Precios premium KraveAI (ancla Karmean): mejor Instagram Seguidores =
   $200 MXN/1,000 (100,000 = $20,000). El resto se adapta proporcional a
   costo + calidad (Índice Krave), con piso por tipo y piso anti-pérdida
   costo USD x tipo de cambio seguro x margen mínimo. Admin puede editar
   cualquier servicio (override) o volver al automático; nunca bajo el
   costo seguro. El cliente solo ve el precio premium, nunca el costo. */
const PRICING_DEFAULT={anchorMXN:200,fxMXN:19,minMargin:2.3,floors:{followers:35,likes:12,views:8,comments:80,shares:15,saves:15,live:60,other:25}};
function mergePricing(saved){const c={...PRICING_DEFAULT,...(saved||{}),floors:{...PRICING_DEFAULT.floors,...((saved||{}).floors||{})}};
 c.anchorMXN=Math.min(100000,Math.max(1,Number(c.anchorMXN)||200));
 c.fxMXN=Math.min(40,Math.max(10,Number(c.fxMXN)||19));
 c.minMargin=Math.min(10,Math.max(1.1,Number(c.minMargin)||2.3));
 for(const k of Object.keys(c.floors))c.floors[k]=Math.min(100000,Math.max(0,Number(c.floors[k])||0));
 return c;}
function roundPremium(v){if(!(v>0))return 0;const step=v<100?1:v<500?5:v<2000?10:50;return Math.ceil(v/step)*step;}
function applyPricing(services,cfg){
 cfg=mergePricing(cfg);
 const anchor=services.find(s=>s.network==='instagram'&&s.type==='followers'&&s._stats?.badges?.includes('best')&&s._rate>0)
  ||services.filter(s=>s.network==='instagram'&&s.type==='followers'&&s._rate>0).sort((a,b)=>(b._stats?.score||0)-(a._stats?.score||0))[0];
 const anchorRate=anchor?._rate||4.224,anchorScore=anchor?._stats?.score||72;
 const qBase=.82+.36*(anchorScore/100);
 for(const s of services){
  const score=s._stats?.score||50;
  const quality=(.82+.36*(score/100))/qBase;
  const raw=cfg.anchorMXN*(Math.max(s._rate,0)/anchorRate)*quality;
  const floor=(cfg.floors[s.type]??cfg.floors.other)*(.7+.6*(score/100));
  const safe=Math.max(s._rate,0)*cfg.fxMXN*cfg.minMargin;
  s._autoPrice=roundPremium(Math.max(raw,floor,safe));
  s._minSafePrice=Math.ceil(safe*100)/100;
 }
 return cfg;
}
function effectivePrice(s,p){
 const sale=p[String(s.id)];
 if(sale&&Number(sale.price)>0)return{price:Number(sale.price),enabled:!!sale.enabled,source:'manual'};
 return{price:s._autoPrice||null,enabled:!!s._autoPrice,source:'auto'};
}
function refreshPriceBadges(services,p){
 const groups=new Map();
 for(const s of services){const k=`${s.network}|${s.type}`;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(s);}
 for(const list of groups.values()){
  const priced=list.filter(s=>effectivePrice(s,p).enabled);
  const cheapest=[...priced].sort((a,b)=>effectivePrice(a,p).price-effectivePrice(b,p).price||(b._stats?.score||0)-(a._stats?.score||0))[0];
  const value=[...priced].filter(s=>s._stats?.speedMax).sort((a,b)=>(b._stats.speedMax/effectivePrice(b,p).price)-(a._stats.speedMax/effectivePrice(a,p).price))[0];
  for(const s of list){const b=new Set((s._stats?.badges||[]).filter(x=>x!=='cheapest'&&x!=='value'));
   if(s===cheapest)b.add('cheapest');if(s===value)b.add('value');if(s._stats)s._stats.badges=[...b];}
 }
}

async function pricingConfig(){try{return mergePricing(await (await store()).get('pricing-config',{type:'json'}));}catch{return mergePricing(null);}}
async function catalog(force = false) {
  if (!force && cache.services && Date.now() - cache.at < 10 * 60 * 1000) return cache.services;
  const raw = await provider('services');
  if (!Array.isArray(raw)) throw Object.assign(new Error('Catálogo inválido'), { status: 502 });
  cache = { at: Date.now(), services: raw.map(s => ({ id: Number(s.service), name: String(s.name || ''), category: String(s.category || ''), type: String(s.type || ''), min: Number(s.min || 1), max: Number(s.max || 0), refill: !!s.refill, cancel: !!s.cancel, dripfeed: !!s.dripfeed, _rate: Number(s.rate || 0), ...classify(s) })).filter(s => s.id > 0) }; enrichStats(cache.services);applyPricing(cache.services,PRICING_DEFAULT);
  return cache.services;
}
function publicService(s, p, admin) {
  const eff = effectivePrice(s, p);
  const out = { id: s.id, name: s.name, category: s.category, network: s.network, type: s.type, min: s.min, max: s.max, refill: s.refill, cancel: s.cancel, dripfeed: s.dripfeed, salePricePer1000: eff.price, currency: 'MXN', enabled: eff.enabled, priceSource: eff.source, stats: s._stats || null };
  if (admin) { out.providerCostPer1000USD = s._rate; out.autoPricePer1000 = s._autoPrice; out.minSafePricePer1000 = s._minSafePrice; }
  return out;
}
exports.handler = async event => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Método no permitido' });
  let input; try { input = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'JSON inválido' }); }
  const action = String(input.action || ''), admin = isAdmin(event);
  try {
    if (action === 'catalog') {
      const [services, p, pcfg] = await Promise.all([catalog(!!input.refresh && admin), prices(), pricingConfig()]); applyPricing(services, pcfg); refreshPriceBadges(services, p);
      let list = services;
      if (input.network) list = list.filter(s => s.network === input.network);
      if (input.type) list = list.filter(s => s.type === input.type);
      if (input.category) list = list.filter(s => s.category === input.category);
      if (input.q) { const q = norm(input.q); list = list.filter(s => norm(`${s.id} ${s.category} ${s.name}`).includes(q)); }
      const sort=String(input.sort||'recommended'); list=[...list].sort((a,b)=>sort==='fastest'?((b._stats?.speedMax||0)-(a._stats?.speedMax||0)||(b._stats?.score||0)-(a._stats?.score||0)):sort==='price'?(((effectivePrice(a,p).price??Infinity)-(effectivePrice(b,p).price??Infinity))||(b._stats?.score||0)-(a._stats?.score||0)):sort==='value'?(((b._stats?.speedMax||0)/Math.max(effectivePrice(b,p).price||Infinity,1))-((a._stats?.speedMax||0)/Math.max(effectivePrice(a,p).price||Infinity,1))):((b._stats?.score||0)-(a._stats?.score||0)||(b._stats?.speedMax||0)-(a._stats?.speedMax||0)));
        const total = list.length, offset = Math.max(0, Number(input.offset || 0)), limit = Math.min(500, Math.max(1, Number(input.limit || 100)));
      const categories = [...new Set(services.map(s => s.category))].sort();
      return json(200, { total, totalCatalog: services.length, pricing:{anchorMXN:pcfg.anchorMXN}, categories, syncedAt: new Date(cache.at).toISOString(), services: list.slice(offset, offset + limit).map(s => publicService(s, p, admin)) });
    }
    if (action === 'pricing-config') { const cfg = await pricingConfig(); return json(200, admin ? { ok:true, ...cfg } : { ok:true, anchorMXN:cfg.anchorMXN }); }
    if (action === 'set-pricing-config') { if (!admin) return json(401, { error:'Admin requerido' }); const cfg = mergePricing({ ...await pricingConfig(), anchorMXN:input.anchorMXN, fxMXN:input.fxMXN, minMargin:input.minMargin, floors:input.floors }); await (await store()).setJSON('pricing-config', cfg); return json(200, { ok:true, ...cfg }); }
    if (action === 'set-price') {
      if (!admin) return json(401, { error: 'Admin requerido' });
      const id = String(Number(input.service)); if (!(Number(id) > 0)) return json(400, { error: 'Servicio inválido' });
      const p = await prices();
      if (input.price === null || input.price === '') delete p[id];
      else { const price = Number(input.price); if (!(price > 0)) return json(400, { error: 'Precio inválido' });
        const services = await catalog(); applyPricing(services, await pricingConfig());
        const svc = services.find(s => s.id === Number(id)); if (!svc) return json(400, { error: 'Servicio no existe' });
        if (price < svc._minSafePrice) return json(409, { error: `Precio bajo costo seguro: mínimo $${svc._minSafePrice.toFixed(2)} MXN / 1,000 para no perder`, minSafePricePer1000: svc._minSafePrice, autoPricePer1000: svc._autoPrice });
        p[id] = { price, currency: 'MXN', enabled: input.enabled !== false, updatedAt: new Date().toISOString() }; }
      await savePrices(p); return json(200, { ok: true, service: Number(id), sale: p[id] || null });
    }
    if (action === 'balance') { if (!admin) return json(401, { error: 'Admin requerido' }); return json(200, await provider('balance')); }
    if (action === 'add') {
      // Protected: only Admin (or a future verified-payment webhook reusing this token server-side) can spend balance.
      if (!admin) return json(401, { error: 'Pedido protegido: falta autorización' });
      const services = await catalog(), svc = services.find(s => s.id === Number(input.service));
      if (!svc) return json(400, { error: 'Servicio no existe en catálogo sincronizado' });
      const p = await prices(); applyPricing(services, await pricingConfig()); const sale = effectivePrice(svc, p);
      if (!sale.enabled || !(sale.price > 0)) return json(409, { error: 'Precio a consultar' });
      if (sale.price < svc._minSafePrice) return json(409, { error: 'Precio bajo costo seguro: no se ordena para no perder' });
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
