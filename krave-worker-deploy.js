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
    'Access-Control-Allow-Headers': 'Content-Type, x-krave-admin, x-krave-user',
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
  const cheapest=[...list].filter(s=>s._rate>0).sort((a,b)=>a._rate-b._rate||b._stats.score-a._stats.score)[0];
  const value=[...list].filter(s=>s._rate>0&&s._stats.speedMax).sort((a,b)=>(b._stats.speedMax/b._rate)-(a._stats.speedMax/a._rate))[0];
  /* Recomendado automático para Karmean: costo bajo + velocidad + refill.
     Se calcula con costo proveedor (oculto) para que el ancla IG sea el preseleccionado. */
  const logNorm=(v,arr,inv=false)=>{if(!v||!arr.length)return .25;const lo=Math.log(Math.min(...arr)),hi=Math.log(Math.max(...arr));const x=hi>lo?(Math.log(v)-lo)/(hi-lo):1;return inv?1-x:x;};
  for(const s of list){const x=s._stats;x.convenience=Math.round((35*logNorm(s._rate,rates,true)+30*logNorm(x.speedMax,speeds)+(x.lifetime?20:s.refill?16:0)+(x.nonDrop?7:0)+(x.startHours===0?5:x.startHours!=null?2:1)+(s.cancel?3:0))*10)/10;}
  const recommended=[...list].filter(s=>s._rate>0).sort((a,b)=>(b._stats.convenience||0)-(a._stats.convenience||0)||b._stats.score-a._stats.score)[0];
  for(const s of list)s._stats.badges=[...(s===recommended?['recommended']:[]),...(s===best?['best']:[]),...(s===fastest?['fastest']:[]),...(s===cheapest?['cheapest']:[]),...(s===value?['value']:[])];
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
 const anchor=services.find(s=>s.network==='instagram'&&s.type==='followers'&&s._stats?.badges?.includes('recommended')&&s._rate>0)||services.find(s=>s.network==='instagram'&&s.type==='followers'&&s._stats?.badges?.includes('best')&&s._rate>0)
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
 if(anchor&&anchor._minSafePrice<=cfg.anchorMXN)anchor._autoPrice=cfg.anchorMXN; /* IG Seguidores recomendado: $200/1,000 exacto */
 return cfg;
}
function effectivePrice(s,p){
 const sale=p[String(s.id)];
 if(sale&&Number(sale.price)>0)return{price:Number(sale.price),enabled:!!sale.enabled,source:'manual'};
 return{price:s._autoPrice||null,enabled:!!s._autoPrice,source:'auto'};
}
function refreshPriceBadges(services,p,cfg=PRICING_DEFAULT){
 const groups=new Map();
 for(const s of services){const k=`${s.network}|${s.type}`;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(s);}
 for(const list of groups.values()){
  const priced=list.filter(s=>effectivePrice(s,p).enabled);
  const cheapest=[...priced].sort((a,b)=>effectivePrice(a,p).price-effectivePrice(b,p).price||(b._stats?.score||0)-(a._stats?.score||0))[0];
  const value=[...priced].filter(s=>s._stats?.speedMax).sort((a,b)=>(b._stats.speedMax/effectivePrice(b,p).price)-(a._stats.speedMax/effectivePrice(a,p).price))[0];
  /* Defecto ultra inteligente para Karmean: mayor ganancia esperada sin perder.
     Costo bajo + precio premium atractivo + margen + velocidad + refill + estabilidad. */
  const fx=mergePricing(cfg).fxMXN;
  const salePrices=priced.map(s=>effectivePrice(s,p).price).filter(v=>v>0);
  const rates=priced.map(s=>s._rate).filter(v=>v>0);
  const speeds=priced.map(s=>s._stats?.speedMax).filter(Boolean);
  const profits=priced.map(s=>Math.max(0,effectivePrice(s,p).price-s._rate*fx)).filter(v=>v>0);
  const logNorm=(v,arr,inv=false)=>{if(!v||!arr.length)return .25;const lo=Math.log(Math.min(...arr)),hi=Math.log(Math.max(...arr));const x=hi>lo?(Math.log(v)-lo)/(hi-lo):1;return inv?1-x:x;};
  for(const s of priced){
   const x=s._stats||{},sale=effectivePrice(s,p).price,costMXN=s._rate*fx;
   const profit=Math.max(0,sale-costMXN),marginRatio=costMXN>0?sale/costMXN:0;
   s._profitPer1000MXN=Math.round(profit*100)/100;
   s._marginRatio=Math.round(marginRatio*100)/100;
   x.convenience=Math.round((20*logNorm(s._rate,rates,true)+10*logNorm(sale,salePrices,true)+22*logNorm(x.speedMax,speeds)+(x.lifetime?15:s.refill?12:0)+(x.nonDrop?10:0)+(x.startHours===0?4:x.startHours!=null?2:1)+(s.cancel?2:0)+10*Math.min(1,Math.log(Math.max(marginRatio,1))/Math.log(6))+8*logNorm(profit,profits))*10)/10;
  }
  const recommended=[...priced].filter(s=>effectivePrice(s,p).price>=s._minSafePrice).sort((a,b)=>(b._stats?.convenience||0)-(a._stats?.convenience||0)||(b._stats?.score||0)-(a._stats?.score||0))[0];
  if(recommended&&recommended.network==='instagram'&&recommended.type==='followers'&&effectivePrice(recommended,p).source==='auto'&&recommended._minSafePrice<=mergePricing(cfg).anchorMXN)recommended._autoPrice=mergePricing(cfg).anchorMXN;
  for(const s of list){const b=new Set((s._stats?.badges||[]).filter(x=>!['cheapest','value','recommended'].includes(x)));
   if(s===recommended)b.add('recommended');if(s===cheapest)b.add('cheapest');if(s===value)b.add('value');if(s._stats)s._stats.badges=[...b];}
 }
}

async function pricingConfig(env){const saved=env.KRAVE_SMM?await env.KRAVE_SMM.get('pricing-config','json').catch(()=>null):null;return mergePricing(saved);}
async function catalog(env, force = false) {
  if (!force && cache.services && Date.now() - cache.at < 10 * 60 * 1000) return cache.services;
  const raw = await provider(env, 'services');
  if (!Array.isArray(raw)) throw Object.assign(new Error('Catálogo inválido'), { status: 502 });
  cache = { at: Date.now(), services: raw.map(s => ({ id:Number(s.service), name:String(s.name||''), category:String(s.category||''), min:Number(s.min||1), max:Number(s.max||0), refill:!!s.refill, cancel:!!s.cancel, dripfeed:!!s.dripfeed, _rate:Number(s.rate||0), ...classify(s) })).filter(s => s.id > 0) }; enrichStats(cache.services);applyPricing(cache.services,PRICING_DEFAULT);
  return cache.services;
}
function publicService(s, p, admin) {
  const eff = effectivePrice(s, p);
  const out = { id:s.id, name:s.name, category:s.category, network:s.network, type:s.type, min:s.min, max:s.max, refill:s.refill, cancel:s.cancel, dripfeed:s.dripfeed, salePricePer1000:eff.price, currency:'MXN', enabled:eff.enabled, priceSource:eff.source, stats:s._stats||null };
  if (admin) { out.providerCostPer1000USD = s._rate; out.autoPricePer1000 = s._autoPrice; out.minSafePricePer1000 = s._minSafePrice; out.profitPer1000MXN = s._profitPer1000MXN ?? null; out.marginRatio = s._marginRatio ?? null; }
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

async function paymentConfig(env){const saved=env.KRAVE_SMM?await env.KRAVE_SMM.get('payment-config','json').catch(()=>null):null;return saved||{bank:env.PAYMENT_BANK_NAME||'',holder:env.PAYMENT_ACCOUNT_HOLDER||'',clabe:env.PAYMENT_CLABE||'',account:env.PAYMENT_ACCOUNT_NUMBER||''};}
function payCode(){const a='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';const b=new Uint8Array(8);crypto.getRandomValues(b);return 'KRAVE-'+[...b].map(x=>a[x%a.length]).join('');}
async function getPayment(env,code){return env.KRAVE_SMM?await env.KRAVE_SMM.get('payment:'+code,'json').catch(()=>null):null;}
async function savePayment(env,pay){await env.KRAVE_SMM.put('payment:'+pay.code,JSON.stringify(pay),{expirationTtl:60*60*24*90});const idx=await env.KRAVE_SMM.get('payment-index','json').catch(()=>[])||[];if(!idx.includes(pay.code)){idx.unshift(pay.code);await env.KRAVE_SMM.put('payment-index',JSON.stringify(idx.slice(0,200)));}}
function publicPayment(pay){const{receipt,...rest}=pay;return{...rest,hasReceipt:!!receipt};}

/* Pedidos KraveAI: registro propio + seguimiento real del proveedor.
   Cliente ve su pedido; Admin ve todos. Costo/cargo proveedor solo Admin. */
function orderId(){return payCode().replace('KRAVE-','KRAVE-ORD-');}
async function getOrder(env,id){return env.KRAVE_SMM?await env.KRAVE_SMM.get('order:'+id,'json').catch(()=>null):null;}
async function saveOrder(env,order){
 order.updatedAt=new Date().toISOString();
 await env.KRAVE_SMM.put('order:'+order.id,JSON.stringify(order),{expirationTtl:60*60*24*365});
 const idx=await env.KRAVE_SMM.get('order-index','json').catch(()=>[])||[];
 if(!idx.includes(order.id)){idx.unshift(order.id);await env.KRAVE_SMM.put('order-index',JSON.stringify(idx.slice(0,500)));}
 return order;
}
function orderProgress(o){
 const qty=Math.max(0,Number(o.quantity||0)),rem=o.remains==null?null:Math.max(0,Number(o.remains));
 let delivered=o.delivered==null?(rem==null?null:Math.max(0,qty-rem)):Math.max(0,Number(o.delivered));
 if(/completed/i.test(o.providerStatus||''))delivered=qty;
 const percent=qty&&delivered!=null?Math.min(100,Math.round(delivered/qty*100)):null;
 return{delivered,percent};
}
function publicOrder(o,admin){
 const{requestId,providerChargeUSD,providerCurrency,...rest}=o;
 const out={...rest,...orderProgress(o)};
 if(admin){out.providerChargeUSD=providerChargeUSD??null;out.providerCurrency=providerCurrency||'USD';}
 return out;
}
async function syncPaymentOrder(env,pay,svc=null){
 if(!env.KRAVE_SMM)return null;
 let o=await getOrder(env,pay.code);
 const now=new Date().toISOString();
 if(!o)o={id:pay.code,createdAt:pay.createdAt||now};
 Object.assign(o,{
  username:pay.username||o.username||'Admin',accountName:pay.accountName||o.accountName||pay.username||'Admin',
  service:pay.service,serviceName:pay.serviceName,network:pay.network||svc?.network||o.network||'',type:pay.type||svc?.type||o.type||'',
  link:pay.link,quantity:pay.quantity,amountMXN:pay.amountMXN,paymentCode:pay.code,paymentStatus:pay.status,
  providerOrder:pay.order||o.providerOrder||null,orderedAt:pay.orderedAt||o.orderedAt||null,
  status:pay.order?(o.providerStatus||'sent'):pay.status==='rejected'?'rejected':pay.status==='receipt_uploaded'?'receipt_uploaded':'awaiting_payment'
 });
 if(pay.order&&!o.providerStatus)o.providerStatus='Pending';
 return saveOrder(env,o);
}
async function refreshOrder(env,o){
 if(!o?.providerOrder)return o;
 try{
  const d=await provider(env,'status',{order:String(o.providerOrder)});
  o.providerStatus=String(d.status||o.providerStatus||'Pending');
  o.status=o.providerStatus;
  o.startCount=d.start_count==null?o.startCount??null:Number(d.start_count);
  o.remains=d.remains==null?o.remains??null:Number(d.remains);
  o.providerChargeUSD=d.charge==null?o.providerChargeUSD??null:Number(d.charge);
  o.providerCurrency=d.currency||o.providerCurrency||'USD';
  o.lastCheckedAt=new Date().toISOString();o.lastError=null;
  Object.assign(o,orderProgress(o));
 }catch(e){o.lastCheckedAt=new Date().toISOString();o.lastError=e.message||'No se pudo consultar el proveedor';}
 return saveOrder(env,o);
}
async function listOrders(env){
 const idx=await env.KRAVE_SMM.get('order-index','json').catch(()=>[])||[];
 const map=new Map();
 for(const id of idx.slice(0,200)){const o=await getOrder(env,id);if(o)map.set(o.id,o);}
 const pidx=await env.KRAVE_SMM.get('payment-index','json').catch(()=>[])||[];
 for(const code of pidx.slice(0,200)){
  const pay=await getPayment(env,code);if(!pay)continue;
  if(!map.has(code))map.set(code,await syncPaymentOrder(env,pay));
  else if(pay.order&&!map.get(code).providerOrder)map.set(code,await syncPaymentOrder(env,pay));
 }
 return[...map.values()].sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')));
}

/* Cuentas creadas por Admin: usuario + contraseña con PBKDF2 y sesión revocable.
   El cliente nunca ve costo proveedor ni funciones Admin. */
const b64uBytes=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const bytesB64u=s=>Uint8Array.from(atob(String(s).replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const normUsername=v=>String(v||'').trim().toLowerCase().replace(/^@/,'');
async function hashPassword(password,saltB64,iterations=120000){
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(String(password)),'PBKDF2',false,['deriveBits']);
 const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:bytesB64u(saltB64),iterations},key,256);
 return b64uBytes(bits);
}
async function makePassword(password){const salt=b64uBytes(crypto.getRandomValues(new Uint8Array(16)));return{salt,iterations:120000,hash:await hashPassword(password,salt,120000)};}
function publicUser(u){return u?{username:u.username,name:u.name||u.username,active:u.active!==false,createdAt:u.createdAt,lastLoginAt:u.lastLoginAt||null}:null;}
async function getUser(env,username){return env.KRAVE_SMM?await env.KRAVE_SMM.get('user:'+username,'json').catch(()=>null):null;}
async function saveUser(env,u){await env.KRAVE_SMM.put('user:'+u.username,JSON.stringify(u));const idx=await env.KRAVE_SMM.get('users-index','json').catch(()=>[])||[];if(!idx.includes(u.username)){idx.push(u.username);await env.KRAVE_SMM.put('users-index',JSON.stringify(idx.slice(0,500)));}}
async function sessionHash(token){return b64uBytes(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(token||''))));}
async function createUserSession(env,u){const token=b64uBytes(crypto.getRandomValues(new Uint8Array(32)));const expiresAt=new Date(Date.now()+30*86400000).toISOString();await env.KRAVE_SMM.put('session:'+await sessionHash(token),JSON.stringify({username:u.username,expiresAt}),{expirationTtl:30*86400});return{token,expiresAt};}
async function sessionUser(env,req){const token=String(req.headers.get('x-krave-user')||'').trim();if(!token||!env.KRAVE_SMM)return null;const s=await env.KRAVE_SMM.get('session:'+await sessionHash(token),'json').catch(()=>null);if(!s||Date.parse(s.expiresAt)<Date.now())return null;const u=await getUser(env,s.username);return u&&u.active!==false?u:null;}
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
      if(action==='admin-create-user'||action==='admin-list-users'||action==='admin-update-user'){
        if(!admin)return json(env,req,401,{error:'Admin requerido'});if(!env.KRAVE_SMM)return json(env,req,503,{error:'Falta KV KRAVE_SMM'});
        if(action==='admin-list-users'){const idx=await env.KRAVE_SMM.get('users-index','json').catch(()=>[])||[];const users=[];for(const name of idx){const u=await getUser(env,name);if(u)users.push(publicUser(u));}return json(env,req,200,{users});}
        const username=normUsername(input.username);if(!/^[a-z0-9._-]{3,32}$/.test(username)||username==='admin')return json(env,req,400,{error:'Usuario inválido: 3 a 32 letras, números, punto, guión o _'});
        let u=await getUser(env,username);
        if(action==='admin-create-user'){
          if(u)return json(env,req,409,{error:'Ese usuario ya existe'});
          const password=String(input.password||'');if(password.length<6)return json(env,req,400,{error:'La contraseña debe tener mínimo 6 caracteres'});
          u={username,name:String(input.name||username).trim().slice(0,80)||username,active:true,createdAt:new Date().toISOString(),password:await makePassword(password)};
          await saveUser(env,u);return json(env,req,200,{ok:true,user:publicUser(u)});
        }
        if(!u)return json(env,req,404,{error:'Usuario no existe'});
        if(input.delete){await env.KRAVE_SMM.delete('user:'+username);const idx=(await env.KRAVE_SMM.get('users-index','json').catch(()=>[])||[]).filter(x=>x!==username);await env.KRAVE_SMM.put('users-index',JSON.stringify(idx));return json(env,req,200,{ok:true,deleted:username});}
        if(input.name!=null)u.name=String(input.name).trim().slice(0,80)||username;
        if(input.active!=null)u.active=!!input.active;
        if(input.password){const password=String(input.password);if(password.length<6)return json(env,req,400,{error:'La contraseña debe tener mínimo 6 caracteres'});u.password=await makePassword(password);}
        u.updatedAt=new Date().toISOString();await saveUser(env,u);return json(env,req,200,{ok:true,user:publicUser(u)});
      }
      if(action==='user-login'){
        if(!env.KRAVE_SMM)return json(env,req,503,{error:'Cuentas no configuradas'});
        const username=normUsername(input.username),u=await getUser(env,username);
        if(!u||u.active===false||!u.password)return json(env,req,401,{error:'Usuario o contraseña incorrectos'});
        const hash=await hashPassword(String(input.password||''),u.password.salt,u.password.iterations||120000);
        if(!await timingSafe(hash,u.password.hash))return json(env,req,401,{error:'Usuario o contraseña incorrectos'});
        u.lastLoginAt=new Date().toISOString();await saveUser(env,u);
        const session=await createUserSession(env,u);return json(env,req,200,{ok:true,user:publicUser(u),sessionToken:session.token,expiresAt:session.expiresAt});
      }
      if(action==='user-me'){const u=await sessionUser(env,req);if(!u)return json(env,req,401,{error:'Sesión vencida'});return json(env,req,200,{ok:true,user:publicUser(u)});}
      if(action==='user-logout'){const token=String(req.headers.get('x-krave-user')||'').trim();if(token&&env.KRAVE_SMM)await env.KRAVE_SMM.delete('session:'+await sessionHash(token));return json(env,req,200,{ok:true});}
      if (action === 'clients-refresh') { return json(env, req, 200, await clientsRefresh(env, input.users)); }
      if (action === 'catalog') {
        const [services, p, pcfg] = await Promise.all([catalog(env, !!input.refresh && admin), prices(env), pricingConfig(env)]); applyPricing(services, pcfg); refreshPriceBadges(services, p, pcfg);
        let list = services;
        if (input.network) list = list.filter(s => s.network === input.network);
        if (input.type) list = list.filter(s => s.type === input.type);
        if (input.category) list = list.filter(s => s.category === input.category);
        if (input.q) { const q = norm(input.q); list = list.filter(s => norm(`${s.id} ${s.category} ${s.name}`).includes(q)); }
        const sort=String(input.sort||'recommended'); list=[...list].sort((a,b)=>sort==='fastest'?((b._stats?.speedMax||0)-(a._stats?.speedMax||0)||(b._stats?.score||0)-(a._stats?.score||0)):sort==='price'?(((effectivePrice(a,p).price??Infinity)-(effectivePrice(b,p).price??Infinity))||(b._stats?.score||0)-(a._stats?.score||0)):sort==='value'?(((b._stats?.speedMax||0)/Math.max(effectivePrice(b,p).price||Infinity,1))-((a._stats?.speedMax||0)/Math.max(effectivePrice(a,p).price||Infinity,1))):((b._stats?.score||0)-(a._stats?.score||0)||(b._stats?.speedMax||0)-(a._stats?.speedMax||0)));
        const total = list.length, offset = Math.max(0, Number(input.offset || 0)), limit = Math.min(500, Math.max(1, Number(input.limit || 100)));
        return json(env, req, 200, { total, totalCatalog:services.length, pricing:{anchorMXN:pcfg.anchorMXN,anchor:'Instagram Seguidores 100,000 = $'+(pcfg.anchorMXN*100).toLocaleString('es-MX')+' MXN'}, categories:[...new Set(services.map(s=>s.category))].sort(), syncedAt:new Date(cache.at).toISOString(), services:list.slice(offset, offset+limit).map(s=>publicService(s,p,admin)) });
      }

      if(action==='pricing-config'){const cfg=await pricingConfig(env);return json(env,req,200,admin?{ok:true,...cfg}:{ok:true,anchorMXN:cfg.anchorMXN});}
      if(action==='set-pricing-config'){if(!admin)return json(env,req,401,{error:'Admin requerido'});if(!env.KRAVE_SMM)return json(env,req,503,{error:'Falta KV KRAVE_SMM'});const cfg=mergePricing({...await pricingConfig(env),anchorMXN:input.anchorMXN,fxMXN:input.fxMXN,minMargin:input.minMargin,floors:input.floors});await env.KRAVE_SMM.put('pricing-config',JSON.stringify(cfg));return json(env,req,200,{ok:true,...cfg});}
      if(action==='payment-config'){return json(env,req,200,await paymentConfig(env));}
      if(action==='set-payment-config'){if(!admin)return json(env,req,401,{error:'Admin requerido'});const cfg={bank:String(input.bank||'').slice(0,80),holder:String(input.holder||'').slice(0,120),clabe:String(input.clabe||'').replace(/\D/g,'').slice(0,18),account:String(input.account||'').replace(/[^\d-]/g,'').slice(0,30)};if(cfg.clabe&&cfg.clabe.length!==18)return json(env,req,400,{error:'La CLABE debe tener 18 dígitos'});await env.KRAVE_SMM.put('payment-config',JSON.stringify(cfg));return json(env,req,200,{ok:true,...cfg});}
      if(action==='create-payment'){
        const account=admin?{username:'Admin',name:'Admin'}:await sessionUser(env,req);
        if(!account)return json(env,req,401,{error:'Inicia sesión con tu cuenta para pedir'});
        const services=await catalog(env),svc=services.find(s=>s.id===Number(input.service));if(!svc)return json(env,req,400,{error:'Servicio no existe'});
        const p=await prices(env);applyPricing(services,await pricingConfig(env));const sale=effectivePrice(svc,p);if(!sale.enabled||!(sale.price>0))return json(env,req,409,{error:'Precio a consultar'});if(sale.price<svc._minSafePrice)return json(env,req,409,{error:'Precio bajo costo seguro: no se cobra para no perder'}); // cargo = precio premium, jamás costo API
        const quantity=Number(input.quantity),link=String(input.link||'').trim();if(!Number.isInteger(quantity)||quantity<svc.min||(svc.max&&quantity>svc.max))return json(env,req,400,{error:`Cantidad debe estar entre ${svc.min} y ${svc.max}`});
        let u;try{u=new URL(link.startsWith('http')?link:`https://${link}`);}catch{return json(env,req,400,{error:'Enlace inválido'});}
        const cfg=await paymentConfig(env);const bankConfigured=!!(cfg.clabe||cfg.account);
        let code=payCode();while(await getPayment(env,code))code=payCode();
        const pay={code,username:account.username,accountName:account.name||account.username,service:svc.id,serviceName:svc.name,network:svc.network,type:svc.type,link:u.toString(),quantity,amountMXN:+(sale.price*quantity/1000).toFixed(2),concept:code,status:'pending',createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+86400000).toISOString()};
        await savePayment(env,pay);const order=await syncPaymentOrder(env,pay,svc);return json(env,req,200,{ok:true,payment:publicPayment(pay),order:publicOrder(order,admin),bank:cfg,bankConfigured,instructions:bankConfigured?`Transfiere exactamente $${pay.amountMXN.toFixed(2)} MXN y pon como concepto ${code}`:'Pedido registrado. Admin aún debe configurar la cuenta bancaria para pagar.'});
      }
      if(action==='upload-receipt'){const code=String(input.code||'').toUpperCase(),pay=await getPayment(env,code);if(!pay)return json(env,req,404,{error:'Código no encontrado'});if(pay.status==='paid')return json(env,req,409,{error:'Pago ya confirmado'});
        const data=String(input.dataUrl||'');if(!/^data:(image\/(png|jpeg|webp)|application\/pdf);base64,/.test(data)||data.length>1800000)return json(env,req,400,{error:'Comprobante inválido o mayor a 1.3 MB'});
        pay.receipt={name:String(input.name||'comprobante').slice(0,120),dataUrl:data,uploadedAt:new Date().toISOString()};pay.status='receipt_uploaded';await savePayment(env,pay);const order=await syncPaymentOrder(env,pay);return json(env,req,200,{ok:true,payment:publicPayment(pay),order:publicOrder(order,admin)});}
      if(action==='payment-status'){const pay=await getPayment(env,String(input.code||'').toUpperCase());if(!pay)return json(env,req,404,{error:'Código no encontrado'});return json(env,req,200,{payment:publicPayment(pay),bank:await paymentConfig(env)});}
      if(action==='payments'){if(!admin)return json(env,req,401,{error:'Admin requerido'});const idx=await env.KRAVE_SMM.get('payment-index','json').catch(()=>[])||[];const list=[];for(const code of idx.slice(0,100)){const pay=await getPayment(env,code);if(pay)list.push(admin&&input.includeReceipt?pay:publicPayment(pay));}return json(env,req,200,{payments:list});}
      if(action==='confirm-payment'){if(!admin)return json(env,req,401,{error:'Admin requerido'});const pay=await getPayment(env,String(input.code||'').toUpperCase());if(!pay)return json(env,req,404,{error:'Código no encontrado'});
        if(pay.status!=='paid'&&input.createOrder!==false&&!pay.order){const services=await catalog(env);applyPricing(services,await pricingConfig(env));const svc=services.find(s=>s.id===pay.service);if(!svc)return json(env,req,409,{error:'Servicio ya no existe: no se ordenó'});const minTotal=svc._minSafePrice*pay.quantity/1000;if(pay.amountMXN<minTotal)return json(env,req,409,{error:'El costo subió y el pago ya no deja ganancia mínima: no se ordenó, revisar con Admin',minTotalMXN:+minTotal.toFixed(2)});}
        if(pay.status!=='paid'){
          if(input.createOrder!==false&&!pay.order){
            try{const sent=await provider(env,'add',{service:String(pay.service),link:pay.link,quantity:String(pay.quantity)});
              if(!sent.order)throw Object.assign(new Error('El proveedor no devolvió número de pedido'),{status:502});
              pay.order=sent.order;pay.orderedAt=new Date().toISOString();
            }catch(e){pay.lastError=e.message||'No se pudo enviar al proveedor';await savePayment(env,pay);const failed=await syncPaymentOrder(env,pay);failed.status='send_failed';failed.lastError=pay.lastError;await saveOrder(env,failed);throw e;}
          }
          pay.status='paid';pay.paidAt=new Date().toISOString();pay.confirmedBy='Admin';pay.lastError=null;
          await savePayment(env,pay);}
        let order=await syncPaymentOrder(env,pay);if(order?.providerOrder)order=await refreshOrder(env,order);
        return json(env,req,200,{ok:true,payment:publicPayment(pay),order:order?publicOrder(order,true):null});}
      if(action==='reject-payment'){if(!admin)return json(env,req,401,{error:'Admin requerido'});const pay=await getPayment(env,String(input.code||'').toUpperCase());if(!pay)return json(env,req,404,{error:'Código no encontrado'});if(pay.status==='paid')return json(env,req,409,{error:'Pago ya confirmado'});pay.status='rejected';pay.rejectedAt=new Date().toISOString();await savePayment(env,pay);const order=await syncPaymentOrder(env,pay);return json(env,req,200,{ok:true,payment:publicPayment(pay),order:publicOrder(order,admin)});}

      if(action==='orders'||action==='order-status'){
        const account=admin?{username:'Admin',name:'Admin'}:await sessionUser(env,req);
        if(!account)return json(env,req,401,{error:'Inicia sesión para ver tus pedidos'});
        if(!env.KRAVE_SMM)return json(env,req,503,{error:'Pedidos no configurados'});
        let list=await listOrders(env);
        if(!admin)list=list.filter(o=>o.username===account.username);
        if(action==='order-status'){
          const wanted=String(input.id||input.code||input.order||'');
          let o=list.find(x=>x.id===wanted||String(x.providerOrder||'')===wanted||x.paymentCode===wanted);
          if(!o)return json(env,req,404,{error:'Pedido no encontrado'});
          if(o.providerOrder)o=await refreshOrder(env,o);
          return json(env,req,200,{ok:true,order:publicOrder(o,admin),checkedAt:new Date().toISOString()});
        }
        if(input.refresh!==false){
          const active=list.filter(o=>o.providerOrder&&!/completed|canceled|cancelled|refunded/i.test(o.providerStatus||o.status||'')).slice(0,30);
          for(let i=0;i<active.length;i+=5)await Promise.all(active.slice(i,i+5).map(o=>refreshOrder(env,o)));
          list=await listOrders(env);if(!admin)list=list.filter(o=>o.username===account.username);
        }
        return json(env,req,200,{ok:true,orders:list.slice(0,100).map(o=>publicOrder(o,admin)),checkedAt:new Date().toISOString(),admin});
      }
      if (action === 'set-price') {
        if (!admin) return json(env, req, 401, { error:'Admin requerido' });
        if (!env.KRAVE_SMM) return json(env, req, 503, { error:'Falta KV KRAVE_SMM en Cloudflare' });
        const id = String(Number(input.service)); if (!(Number(id)>0)) return json(env, req, 400, { error:'Servicio inválido' });
        const p = await prices(env);
        if (input.price === null || input.price === '') delete p[id]; // vuelve al precio automático premium
        else { const price = Number(input.price); if (!(price>0)) return json(env, req, 400, { error:'Precio inválido' });
          const services = await catalog(env); applyPricing(services, await pricingConfig(env));
          const svc = services.find(s=>s.id===Number(id)); if (!svc) return json(env, req, 400, { error:'Servicio no existe' });
          if (price < svc._minSafePrice) return json(env, req, 409, { error:`Precio bajo costo seguro: mínimo $${svc._minSafePrice.toFixed(2)} MXN / 1,000 para no perder`, minSafePricePer1000:svc._minSafePrice, autoPricePer1000:svc._autoPrice });
          p[id] = { price, currency:'MXN', enabled:input.enabled !== false, updatedAt:new Date().toISOString() }; }
        await env.KRAVE_SMM.put('sale-prices', JSON.stringify(p));
        return json(env, req, 200, { ok:true, service:Number(id), sale:p[id] || null });
      }
      if (action === 'balance') { if (!admin) return json(env, req, 401, { error:'Admin requerido' }); return json(env, req, 200, await provider(env,'balance')); }
      if (action === 'add') {
        if (!admin) return json(env, req, 401, { error:'Pedido protegido: falta autorización' });
        const services = await catalog(env), svc = services.find(s=>s.id===Number(input.service));
        if (!svc) return json(env, req, 400, { error:'Servicio no existe en catálogo sincronizado' });
        const p = await prices(env); applyPricing(services, await pricingConfig(env)); const sale = effectivePrice(svc, p);
        if (!sale.enabled || !(sale.price>0)) return json(env, req, 409, { error:'Precio a consultar' });
        if (sale.price < svc._minSafePrice) return json(env, req, 409, { error:'Precio bajo costo seguro: no se ordena para no perder' });
        const quantity = Number(input.quantity), link = String(input.link||'').trim();
        if (!Number.isInteger(quantity) || quantity < svc.min || (svc.max && quantity > svc.max)) return json(env, req, 400, { error:`Cantidad debe estar entre ${svc.min} y ${svc.max}` });
        let u; try { u = new URL(link.startsWith('http') ? link : `https://${link}`); } catch { return json(env, req, 400, { error:'Enlace inválido' }); }
        if (!['http:','https:'].includes(u.protocol)) return json(env, req, 400, { error:'Enlace inválido' });
        const extra = { service:String(svc.id), link:u.toString(), quantity:String(quantity) };
        if (input.comments) extra.comments = String(input.comments).slice(0,2000);
        if (input.runs && svc.dripfeed) { extra.runs=String(Math.max(1,Number(input.runs))); extra.interval=String(Math.max(1,Number(input.interval||60))); }
        const requestId=String(input.requestId||'').slice(0,80);
        if(requestId&&env.KRAVE_SMM){const existing=(await listOrders(env)).find(o=>o.requestId===requestId);if(existing)return json(env,req,200,{ok:true,order:existing.providerOrder,record:publicOrder(existing,true),duplicate:true});}
        let record={id:orderId(),requestId:requestId||null,username:'Admin',accountName:'Admin',service:svc.id,serviceName:svc.name,network:svc.network,type:svc.type,link:u.toString(),quantity,amountMXN:+(sale.price*quantity/1000).toFixed(2),paymentStatus:'admin_direct',status:'sending',providerStatus:null,providerOrder:null,createdAt:new Date().toISOString()};
        if(env.KRAVE_SMM)record=await saveOrder(env,record);
        try{
          const sent = await provider(env,'add',extra);
          if(!sent.order)throw Object.assign(new Error('El proveedor no devolvió número de pedido'),{status:502});
          record.providerOrder=sent.order;record.orderedAt=new Date().toISOString();record.status='Pending';record.providerStatus='Pending';record.lastError=null;
          if(env.KRAVE_SMM){record=await saveOrder(env,record);record=await refreshOrder(env,record);}
          return json(env, req, 200, { ok:true, order:sent.order, record:publicOrder(record,true), service:svc.id, quantity, saleTotalMXN:record.amountMXN });
        }catch(e){
          record.status='send_failed';record.lastError=e.message||'No se pudo enviar al proveedor';
          if(env.KRAVE_SMM)await saveOrder(env,record).catch(()=>{});
          throw Object.assign(new Error('No se envió a SMM: '+(e.message||'error del proveedor')),{status:e.status||502,orderRecord:publicOrder(record,true)});
        }
      }
      if (action === 'status') { const account=admin?{username:'Admin'}:await sessionUser(env,req); if(!account)return json(env,req,401,{error:'Inicia sesión'}); const wanted=String(input.order||input.id||''); const known=env.KRAVE_SMM?(await listOrders(env)).find(o=>o.id===wanted||String(o.providerOrder||'')===wanted):null; if(known&&!admin&&known.username!==account.username)return json(env,req,404,{error:'Pedido no encontrado'}); if(known?.providerOrder){const refreshed=await refreshOrder(env,known);return json(env,req,200,{ok:true,order:publicOrder(refreshed,admin)});} if(!admin)return json(env,req,404,{error:'Pedido no encontrado'}); return json(env, req, 200, await provider(env,'status',{order:wanted})); }
      return json(env, req, 400, { error:'Acción no permitida' });
    } catch (e) { return json(env, req, e.status || 502, { error:e.message || 'Error del proveedor' }); }
  }
};
