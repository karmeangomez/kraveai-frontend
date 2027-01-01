// KraveAI SMM backend on Cloudflare Workers.
// Secrets: SMM_PROVIDER_API_KEY, KRAVE_ADMIN_TOKEN
// Vars: SMM_PROVIDER_URL (default https://smmprovider.co/api/v2), ALLOWED_ORIGINS
// KV binding: KRAVE_SMM (sale prices set by Karmean; provider cost stays hidden)
/* Caché en memoria del isolate: catálogo preparado una sola vez por
   huella (precios manuales + config premium). El camino rápido de
   catálogo sirve páginas precomputadas (snapshot) sin recalcular:
   el plan gratuito de Workers solo da ~10 ms CPU por petición y
   preparar 4,259 servicios en cada página causaba error 1102/503. */
let cache = { at: 0, services: null, byId: null, categories: [], sorted: null, fingerprint: null, prices: {}, cfg: null, pageCache: new Map() };
let snapshotMeta = { at: 0, meta: null };
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const INTERNAL_ERROR_RE=/too many subrequests|subrequests? by single worker|worker invocation|KV (?:put|get|delete)\(\)|put\(\) limit exceeded|supabase (?:get|put|delete) \d+|storage[_ -]?limit|failed to fetch|networkerror|fetch failed|internal server error|service unavailable|bad gateway|gateway timeout|error 1\d{3}\b/i;
const isInternalErrorText=s=>INTERNAL_ERROR_RE.test(String(s??''));
const publicErrorText=s=>{const raw=String(s??'').trim();return !raw||isInternalErrorText(raw)?null:brandText(raw);};
const brandText = s => { const raw=String(s ?? '');
 if(isInternalErrorText(raw))return 'KraveAI está actualizando el seguimiento';
 if(/not enough funds|insufficient funds|insufficient balance|balance is too low/i.test(raw))return 'Saldo operativo insuficiente; coins regresados';
 return raw.normalize('NFKC')
 .replace(/respuesta\s+del\s+proveedor/gi,'Respuesta de soporte KraveAI').replace(/respuesta\s+de\s+soporte(?!\s+KraveAI)/gi,'Respuesta de soporte KraveAI')
 .replace(/https?:\/\/[^\s)]+/gi,'KraveAI').replace(/\b[\w.-]*smm[\w.-]*\.(?:co|com|net|io|org)\b/gi,'KraveAI')
 .replace(/smm\s*provider/gi,'KraveAI').replace(/\bsmm\w*\b/gi,'KraveAI')
 .replace(/\bprovider\b/gi,'KraveAI').replace(/\bproveedor\b/gi,'KraveAI')
 .replace(/(KraveAI[\s,·-]*){2,}/g,'KraveAI ').replace(/\s{2,}/g,' ').trim(); };
const ticketReplyText = s => brandText(String(s||'').slice(0,2000))
 .replace(/\b(?:ticket|incidencia|order|pedido|refill)\s*(?:id|#|no\.?|número|numero)?\s*[:#]?\s*\d{4,}\b/gi,'incidencia KraveAI')
 .replace(/#\d{5,}\b/g,'pedido KraveAI')
 .replace(/\$\s*\d[\d.,]*\s*(?:usd|mxn)?/gi,'[dato interno oculto]')
 .replace(/\b\d[\d.,]*\s*(?:usd|dólares|dolares)\b/gi,'[dato interno oculto]')
 .replace(/\b(?:balance|saldo|cost|costo|charge|cargo|rate|tarifa|api[_ -]?key|token)\b\s*(?:[:=]\s*)?[^\s,;]+/gi,'[dato interno oculto]')
 .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g,'[dato interno oculto]')
 .replace(/\s{2,}/g,' ').trim().slice(0,1200);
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
const jsonRaw = (env, req, status, text) => new Response(text, { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors(env, req) } });
async function timingSafe(a, b) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(String(a || ''))), crypto.subtle.digest('SHA-256', enc.encode(String(b || '')))]);
  const xv = new Uint8Array(x), yv = new Uint8Array(y);
  let diff = String(a || '').length ^ String(b || '').length;
  for (let i = 0; i < xv.length; i++) diff |= xv[i] ^ yv[i];
  return diff === 0 && String(b || '').length > 0;
}
/* v265 rapidez: precios/config en memoria del isolate 45 s. Antes cada
   petición (catálogo, pedido, combo) leía 2 claves de D1 solo para la
   huella. Admin al guardar invalida al instante (invalidateCatalog). */
let cfgCache = { at: 0, prices: null, cfg: null };
async function prices(env) {
  if (!env.KRAVE_SMM) return {};
  if (cfgCache.prices && Date.now() - cfgCache.at < 45000) return cfgCache.prices;
  const p = (await env.KRAVE_SMM.get('sale-prices', 'json')) || {};
  cfgCache.prices = p; cfgCache.at = Date.now();
  return p;
}
async function provider(env, action, extra = {}) {
  const base = env.SMM_PROVIDER_URL || 'https://smmprovider.co/api/v2';
  const key = String(env.SMM_PROVIDER_API_KEY || '').trim();
  if (!key) throw Object.assign(new Error('KraveAI no configurado'), { status: 503 });
  const url = new URL(base);
  url.searchParams.set('key', key);
  // SMMProvider: balance/services/add aceptan key en query, pero status la exige
  // en el cuerpo POST (si no: "Invalid API key"). Se manda en ambos lugares.
  const form = new URLSearchParams({ key, action, ...extra });
  /* v265 rapidez: ninguna llamada cuelga el pedido. Lecturas (status/
     balance/services/refill_status) reintentan 1 vez si la red falla;
     'add' nunca se reintenta (evita duplicar) y tiene más margen. */
  const idempotent = ['status','balance','services','refill_status'].includes(action);
  const timeoutMs = action === 'add' ? 25000 : action === 'services' ? 20000 : 12000;
  let r = null, lastErr = null;
  for (let attempt = 0; attempt < (idempotent ? 2 : 1); attempt++) {
    try { r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString(), signal: AbortSignal.timeout(timeoutMs) }); lastErr = null; break; }
    catch (e) { lastErr = e; }
  }
  if (!r) throw Object.assign(new Error(lastErr && lastErr.name === 'TimeoutError' ? 'KraveAI tardó demasiado en responder. Inténtalo de nuevo.' : 'KraveAI no pudo conectar. Inténtalo de nuevo.'), { status: 502 });
  const data = await r.json().catch(() => null);
  if (!data) throw Object.assign(new Error('Respuesta inválida de KraveAI'), { status: 502 });
  if (data.error) { const msg=brandText(data.error); throw Object.assign(new Error(/api key|invalid key|unauthorized/i.test(msg)?'KraveAI no pudo completar la acción. Inténtalo de nuevo.':msg), { status: 502 }); }
  return data;
}
const NETWORKS = [['instagram',/\binstagram\b|\big\b/],['tiktok',/\btiktok\b|\btk\b/],['youtube',/\byoutube\b|\byt\b/],['threads',/\bthreads\b/],['x',/\btwitter\b|\(x\)|\bx -/],['facebook',/\bfacebook\b|\bfb\b/],['linkedin',/\blinkedin\b/],['spotify',/\bspotify\b/],['telegram',/\btelegram\b|\btg\b/],['kick',/\bkick\b/],['twitch',/\btwitch\b/],['snapchat',/snapchat/],['reddit',/reddit/],['discord',/discord/],['whatsapp',/whatsapp/],['kwai',/kwai/],['soundcloud',/soundcloud/],['bluesky',/bluesky|blue ?sky/],['deezer',/deezer/],['audiomack',/audiomack/],['dribbble',/dribbble/],['vk',/\bvk(\.com)?\b/],['shopee',/shopee/],['google',/google/]];
const TYPES = [['live',/live|stream|concurrent|espectadores/],['followers',/follower|seguidor|subscriber|suscriptor|member|miembro/],['likes',/like|reaction|reaccion/],['comments',/comment|comentario|reply|respuesta/],['shares',/share|compart|repost|forward/],['saves',/save|guardado|playlist/],['views',/view|vista|impression|play|stream|oyente|listener/]];
function classify(s, h) {
  h = h ?? norm(`${s.category} ${s.name}`);
  const name = norm(s.name||'');
  /* El nombre manda en casos claros: votos de encuesta y reacciones
     dentro de categorías de miembros no son Miembros/Servicio. */
  let type;
  if(/poll votes?|votos? (de|en) encuesta/.test(name)) type='votes';
  else if(/reaction|reaccion/.test(name)&&!/follower|seguidor|subscriber|suscriptor|member|miembro/.test(name)) type='likes';
  else type=(TYPES.find(([,r]) => r.test(h)) || ['other'])[0];
  return { network: (NETWORKS.find(([,r]) => r.test(h)) || ['other'])[0], type };
}
/* Comentarios personalizados Instagram: el campo comments lleva UN
   comentario por línea y el número de líneas ES la cantidad. */
/* Misma lógica IG adaptada por red: el link debe pertenecer a la red
   elegida (o @usuario en seguidores/perfil). Nada se cobra si no coincide. */
const NETWORK_DOMAINS={instagram:['instagram.com'],tiktok:['tiktok.com'],youtube:['youtube.com','youtu.be','music.youtube.com'],facebook:['facebook.com','fb.watch'],x:['x.com','twitter.com'],threads:['threads.net','threads.com'],telegram:['t.me','telegram.me','telegram.org'],spotify:['open.spotify.com','spotify.com','spotify.link'],linkedin:['linkedin.com'],kick:['kick.com'],twitch:['twitch.tv'],snapchat:['snapchat.com'],reddit:['reddit.com','redd.it'],discord:['discord.gg','discord.com'],whatsapp:['whatsapp.com','wa.me'],kwai:['kwai.com','kw.ai'],soundcloud:['soundcloud.com'],bluesky:['bsky.app'],deezer:['deezer.com'],audiomack:['audiomack.com'],dribbble:['dribbble.com'],vk:['vk.com'],shopee:['shopee.'],google:['google.','maps.app.goo.gl','goo.gl']};
const NETWORK_ES={instagram:'Instagram',tiktok:'TikTok',youtube:'YouTube',facebook:'Facebook',x:'X',threads:'Threads',telegram:'Telegram',spotify:'Spotify',linkedin:'LinkedIn',kick:'Kick',twitch:'Twitch',snapchat:'Snapchat',reddit:'Reddit',discord:'Discord',whatsapp:'WhatsApp',kwai:'Kwai',soundcloud:'SoundCloud',bluesky:'Bluesky',deezer:'Deezer',audiomack:'Audiomack',dribbble:'Dribbble',vk:'VK',shopee:'Shopee',google:'Google',other:'la red elegida'};
function validateNetworkLink(svc,raw){
 const link=String(raw||'').trim();
 if(/^@[A-Za-z0-9._-]{2,50}$/.test(link)&&svc.type==='followers')return{url:link};
 let u;try{u=new URL(/^https?:\/\//i.test(link)?link:'https://'+link);}catch{throw Object.assign(new Error('Enlace inválido. Pega el link completo de '+ (NETWORK_ES[svc.network]||'la red elegida')+'. No se descontó nada.'),{status:400});}
 if(!['http:','https:'].includes(u.protocol))throw Object.assign(new Error('Enlace inválido. No se descontó nada.'),{status:400});
 const domains=NETWORK_DOMAINS[svc.network];
 if(domains){const host=u.hostname.toLowerCase();const ok=domains.some(d=>d.endsWith('.')?host.includes('.'+d)||host.startsWith(d):host===d||host.endsWith('.'+d));
  if(!ok)throw Object.assign(new Error('Ese enlace no es de '+(NETWORK_ES[svc.network]||svc.network)+'. Pega el link correcto de esa red. No se descontó nada.'),{status:400});}
 return{url:u.toString()};
}
function isCustomComments(s){return !!s&&s.network==='instagram'&&s.type==='comments'&&/custom|personaliz/i.test(String(s.providerType||s.rawType||'')+' '+String(s.name||'')+' '+String(s.category||''));}
function parseCustomComments(s,input){
  if(!isCustomComments(s))return null;
  const lines=String(input?.comments||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  if(lines.length<Number(s.min||1)||lines.length>Number(s.max||0))throw Object.assign(new Error(`Comentarios personalizados: escribe un comentario por línea, mínimo ${s.min} y máximo ${s.max}; recibidos ${lines.length}. No se creó ningún pedido ni se descontó nada.`),{status:400});
  const seenCores=new Set();for(const line of lines){const k=commentCoreKey(line);if(seenCores.has(k))throw Object.assign(new Error('Hay comentarios repetidos: cada comentario debe ser diferente. Genera otro surtido o edita los repetidos. No se creó ningún pedido ni se descontó nada.'),{status:400});seenCores.add(k);}
  if(lines.some(x=>x.length>500))throw Object.assign(new Error('Cada comentario personalizado puede tener máximo 500 caracteres. No se creó ningún pedido ni se descontó nada.'),{status:400});
  if(lines.join('\n').length>50000)throw Object.assign(new Error('Los comentarios personalizados superan 50,000 caracteres en total. No se creó ningún pedido ni se descontó nada.'),{status:400});
  return lines;
}

/* Estadísticas KraveAI: velocidad/inicio/garantía extraídos del panel original.
   Score interno por red+tipo; costo solo pondera, nunca se expone al cliente. */
function statText(s){return norm(String(`${s.category||''} ${s.name||''}`).normalize('NFKC')).replace(/[–—]/g,'-');}
/* logNorm con límites precomputados una vez por grupo (antes Math.min/max
   sobre todo el arreglo por cada servicio: O(n^2), causa del 503). */
function makeLogNorm(arr,inv=false){if(!arr.length)return()=>.25;let lo=Infinity,hi=-Infinity;for(const v of arr){const l=Math.log(v);if(l<lo)lo=l;if(l>hi)hi=l;}return v=>{if(!v)return .25;const x=hi>lo?(Math.log(v)-lo)/(hi-lo):1;return inv?1-x:x;};}
function amount(v,u){const n=Number(String(v).replace(/,/g,''));return n*({k:1e3,m:1e6,b:1e9}[String(u||'').toLowerCase()]||1);}
function parseSpeed(s,h){
 h=h??statText(s);let vals=[];if(!/\d/.test(h))return null;
 const range=/(?:speed|velocidad)?\s*:?\s*(\d+(?:[.,]\d+)?)\s*([kmb])?\s*-\s*(\d+(?:[.,]\d+)?)\s*([kmb])?\s*(?:\/|\s*(?:per|por)\s*|\s+)(day|dia|daily|hour|hora|hr)\b/g;
 for(const m of h.matchAll(range)){const f=/hour|hora|hr/.test(m[5])?24:1;vals.push([amount(m[1],m[2]||m[4])*f,amount(m[3],m[4]||m[2])*f]);}
 const single=/(?:speed|velocidad|day|dia)\s*:?\s*(\d+(?:[.,]\d+)?)\s*([kmb])\b(?!\s*-)|(\d+(?:[.,]\d+)?)\s*([kmb])\s*(?:\/|\s*(?:per|por)\s*|\s+)(day|dia|daily|hour|hora|hr)\b/g;
 for(const m of h.matchAll(single)){const v=amount(m[1]||m[3],m[2]||m[4]);const f=/hour|hora|hr/.test(m[5]||'')?24:1;if(v>=100)vals.push([v*f,v*f]);}
 const hrs=/(\d+(?:[.,]\d+)?)\s*([kmb])\s*-\s*(\d+(?:[.,]\d+)?)\s*(?:hr|hour|hora)/g;
 for(const m of h.matchAll(hrs)){const v=amount(m[1],m[2])*24/Math.max(1,Number(m[3]));vals.push([v,v]);}
 vals=vals.filter(([a,b])=>a>0&&b>=a&&b<=1e9);if(!vals.length)return null;
 vals.sort((a,b)=>b[1]-a[1]);return{min:Math.round(vals[0][0]),max:Math.round(vals[0][1])};
}
function parseStart(s,h){h=h??statText(s);if(/\binstant|instantaneo|immediate|inmediato\b/.test(h))return{hours:0,label:'Inicio instantáneo'};
 const m=h.match(/(?:start(?: time)?|inicio)\s*:?\s*(\d+(?:[.,]\d+)?)\s*(?:-\s*(\d+(?:[.,]\d+)?))?\s*(min|minute|minuto|hr|hour|hora)/);
 if(m){const f=/min/.test(m[3])?1/60:1,a=Number(m[1])*f,b=Number(m[2]||m[1])*f;return{hours:b,label:b<1?'Inicio en minutos':`Inicio ${m[1]}${m[2]?'-'+m[2]:''} h`};}
 return null;}
function fmtSpeed(v){if(!v)return'';if(v>=1e6)return (v/1e6).toLocaleString('es-MX',{maximumFractionDigits:1})+'M';if(v>=1e3)return (v/1e3).toLocaleString('es-MX',{maximumFractionDigits:1})+'K';return String(Math.round(v));}
/* Coins KraveAI: $1 MXN = 10 coins. Los precios internos/Admin siguen
   en MXN para ganancia y costo seguro; el cliente solo ve coins (x10).
   TODO el sistema usa la ganancia de Instagram Seguidores recomendado:
   venta $300 MXN/1,000 contra costo aprox. $80.256 MXN/1,000
   (US$4.224 x $19 seguro) = 73.248% de ganancia bruta. Cada servicio
   se adapta proporcional a su costo: costo mayor = más coins. Es un
   MÍNIMO de 73.248% en todo; el ancla de margen sigue en $300 MXN y
   NO se sube. Todas las redes usan los precios fijos de Karmean
   (seguidores/suscriptores/miembros 10,000, likes 2,000 y vistas 100
   coins/1,000), que ganan más, y solo suben si un servicio caro
   rompería el mínimo. El combo conserva su precio anterior: la parte
   de seguidores de Spotify no se encarece por este piso normal. */
const COINS_PER_MXN=10;
const COIN_SCALE_VERSION=2; /* v1: 1 coin=$1 MXN · v2: $1 MXN=10 coins */
const mxnToCoins=v=>Math.round(Number(v||0)*COINS_PER_MXN*100)/100;
const coinsToMXN=v=>Math.round(Number(v||0)/COINS_PER_MXN*100)/100;
const NETWORK_MINIMUMS={followers:10000,likes:5000,views:10000,comments:100,shares:1000,saves:1000,live:500,votes:500,other:500};

/* Combos por red (lógica IG adaptada): solo redes donde un mismo link
   recibe varias partes reales. ratios sobre la base (me gusta, salvo
   Spotify = reproducciones). El servicio de cada parte se elige como el
   más rápido rentable (badge combo-fast). v252 margen: TODAS las redes,
   incluida Instagram, cobran por parte el mayor entre mitad de precio y
   piso 73.248% (3.738x costo); ninguna parte ni combo total baja de ahí.
   Pequeño IG conserva 5,000 coins con reparto interno rentable. */
const COMBO_DEFS={
 instagram:{sizes:[5000,10000,25000,50000],ratios:{likes:1,views:20,comments:.01,saves:.15,shares:.10}},
 tiktok:{sizes:[5000,10000,25000,50000],ratios:{views:20,likes:1,comments:.01,saves:.15,shares:.10}},
 youtube:{sizes:[5000,10000,25000,50000],ratios:{views:20,likes:1,comments:.01}},
 facebook:{sizes:[5000,10000,25000,50000],ratios:{views:20,likes:1,shares:.10}},
 spotify:{sizes:[50000,100000,250000,500000],ratios:{views:1,saves:.02,followers:.05}},
 x:{sizes:[5000,10000,25000,50000],ratios:{views:20,likes:1,comments:.01,shares:.10}},
 telegram:{sizes:[5000,10000,25000,50000],ratios:{views:10,likes:1,comments:.01,shares:.10}},
 kwai:{sizes:[5000,10000,25000,50000],ratios:{views:20,likes:1,comments:.01,saves:.15,shares:.10}}
 };
function comboQtyRange(network,type){
 const d=COMBO_DEFS[network];if(!d||d.ratios[type]==null)return null;
 const q=size=>{let v=Math.round(size*d.ratios[type]);if(type==='comments')v=Math.min(Math.max(v,100),300);return Math.max(v,NETWORK_MINIMUMS[type]||1);};
 return{min:q(d.sizes[0]),max:q(d.sizes[d.sizes.length-1])};
}
function comboExpectedQty(network,type,size,svc){
 const d=COMBO_DEFS[network];if(!d||d.ratios[type]==null)return null;
 let v=Math.round(Number(size)*d.ratios[type]);if(type==='comments')v=Math.min(Math.max(v,100),300);
 v=Math.max(v,NETWORK_MINIMUMS[type]||1);
 if(svc)v=Math.max(Number(svc.min||1),Math.min(Number(svc.max||v),v));
 return v;
}
/* Filtro semántico: la clasificación por tipo mezcla servicios que no
   sirven para el link del combo (ej. likes de comentario en YouTube,
   PK Battle en TikTok shares, playlist plays en Spotify saves). */
function comboServiceOk(s){
 const h=norm(`${s.category||''} ${s.name||''}`);
 const bad=/poll|vote|voto|traffic|trafico|watch ?time|horas|monthly listener|oyentes mensuales|detail click|profile click|last \d+ posts|pk battle|not interested|negative|negativ|story|historia|live|stream|concurrent|comment likes|likes? (de|for) comment|\bauto\b/;
 if(s.type==='comments'&&/chinese|china|germany|german|indian|india|arabic|arab|russia|russian|turkiye|turkish|israel|korean|korea/.test(h))return false;
 if(s.type==='comments'&&s.network!=='instagram'&&/custom|personaliz/.test(h+' '+norm(s.providerType||'')))return false;
 if(bad.test(h))return false;
 const n=s.network,t=s.type;
 if(n==='tiktok'&&t==='shares')return /share|compart/.test(h)&&!/save|guardado|viral views/.test(h);
 if(n==='tiktok'&&t==='saves')return /save|guardado|favorite|favorito/.test(h);
 if(n==='youtube'&&t==='views')return /view|vista/.test(h)&&!/adwords|adword|native|seo|ads/.test(h);
 if(n==='youtube'&&t==='likes')return /like/.test(h)&&!/comment/.test(h);
 if(n==='facebook'&&t==='likes')return /post|reel|video|photo|foto/.test(h)&&!/page|pagina|follower|seguidor/.test(h);
 if(n==='facebook'&&t==='views')return /video|reel/.test(h);
 if(n==='spotify'&&t==='views')return /play|reproduccion/.test(h)&&!/playlist|artist|album|monthly|listener|oyente|ads|\buk\b|usa|united kingdom/.test(h);
 if(n==='spotify'&&t==='saves')return /\bsaves?\b|guardado/.test(h)&&!/playlist plays/.test(h);
 if(n==='spotify'&&t==='followers')return /follower|seguidor/.test(h)&&!/combo|package|paquete/.test(h);
 if(n==='x'&&t==='views')return /tweet|video|post/.test(h)&&/view|impression|vista/.test(h);
 if(n==='x'&&t==='shares')return /share|repost|retweet/.test(h);
 if(n==='telegram'&&t==='likes')return /reaction|reaccion/.test(h);
 if(n==='telegram'&&t==='views')return /post view|views|vistas/.test(h)&&!/share/.test(h);
 if(n==='kwai'&&t==='views')return /kwai global views|global kwai views/.test(norm(s.name||''));
 if(n==='kwai'&&(t==='likes'||t==='comments'||t==='saves'||t==='shares'))return !/arab|brazil|turk|russia|india/.test(h);
 if(n==='soundcloud'&&t==='views')return /play|reproduccion/.test(h);
 if(n==='soundcloud'&&t==='likes')return /like/.test(h)&&!/comment|repost/.test(h);
 if(n==='soundcloud'&&t==='shares')return /repost|share/.test(h);
 return true;
}
function comboLinkOk(network,type,link){
 const l=String(link||'');
 switch(network){
  case 'instagram':return /instagram\.com\/(p|reel|tv|share)\//i.test(l);
  case 'tiktok':return /tiktok\.com\/(@[\w.-]+\/video\/|v\/|t\/)|vm\.tiktok\.com\/|vt\.tiktok\.com\//i.test(l);
  case 'youtube':return /youtube\.com\/(watch\?|shorts\/|live\/)|youtu\.be\//i.test(l);
  case 'facebook':return /facebook\.com\/(watch|reel|share|.*\/(posts|videos|photos)\/)|fb\.watch\//i.test(l);
  case 'spotify':{
    if(type==='saves')return /open\.spotify\.com\/(track|album)\//i.test(l);
    if(type==='followers')return /open\.spotify\.com\/(artist|playlist|user)\//i.test(l);
    return /open\.spotify\.com\/(track|album|artist|playlist)\//i.test(l);}
  case 'x':return /(x|twitter)\.com\/[^/]+\/status\//i.test(l);
  case 'telegram':return /t\.me\/[^/]+\/\d+/i.test(l);
  case 'kwai':return /kwai\.com\/|kw\.ai\//i.test(l);
  case 'soundcloud':return /soundcloud\.com\/[^/]+\/[^/?#]+/i.test(l)&&!/soundcloud\.com\/(discover|search|you|upload)/i.test(l);
  default:return false;
 }
}
function comboChargeMXNPer1000(s){
 if(!s||!(s._effPrice>0))return 0;
 /* v246: seguidores normales subieron a 10,000 coins/1,000, pero el
    combo NO cambia. Su base sigue siendo el piso anterior de $300 MXN
    (o el mínimo seguro si el servicio es caro), igual que antes.
    v252: Instagram también respeta el piso 73.248% por parte. */
 const comboBase=s.type==='followers'&&s.network!=='instagram'?Math.min(s._effPrice,Math.max(300,s._minSafePrice||0)):s._effPrice;
 return Math.ceil(Math.max(comboBase/2,s._minSafePrice||0)*100-1e-9)/100;
}
const COMBO_SMALL_COINS={foto:{likes:4700,comments:180,saves:90,shares:30},video:{likes:2400,views:2300,comments:180,saves:90,shares:30}};
const COMBO_SMALL_ALLOC_MXN={foto:{likes:94,comments:180,saves:9,shares:3},video:{likes:48,views:2.3,comments:180,saves:9,shares:3}};
const IG_ANCHOR_RATE_USD=4.224;
const IG_TARGET_MULTIPLIER=300/(IG_ANCHOR_RATE_USD*19); /* 3.738038... = 73.248% ganancia */
const NETWORK_FIXED_PRICE_MXN={followers:1000,likes:200,views:10}; /* 10,000 / 2,000 / 100 coins por 1,000; ancla de margen intacta en 300 */
const IG_LIKES_MIN_CHARGE_COINS=10000;
function enrichStats(services){
 const groups=new Map();
 for(const s of services){
  {s._providerMin=Math.max(1,Number(s.min||1));if(s.network==='whatsapp'){/* Karmean 2026-12-25: en WhatsApp se puede meter desde 50; si el servicio real pide más, manda su mínimo real. */s.min=Math.max(50,s._providerMin);}else{const nm=NETWORK_MINIMUMS[s.type]||500;if(s.network==='instagram'||Number(s.max||0)>=nm)s.min=Math.max(s._providerMin,nm);}}
  const h=statText(s),sp=parseSpeed(s,h),st=parseStart(s,h);
  s._search=norm(`${s.id} ${s.category} ${s.name}`);
  s._stats={speedMin:sp?.min||null,speedMax:sp?.max||null,speedLabel:sp?`${fmtSpeed(sp.min)}${sp.max!==sp.min?'–'+fmtSpeed(sp.max):''}/día`:'Velocidad no indicada',startHours:st?.hours??null,startLabel:st?.label||'Inicio según panel',lifetime:/lifetime|de por vida|life time/.test(h),nonDrop:/non ?drop|no drop|0% drop|%0 drop|sin caida/.test(h),real:/100% real|real users|usuarios reales/.test(h),bestClaim:/\bbest\b|top pick|recomendado/.test(h)};
  const k=`${s.network}|${s.type}`;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(s);}
 for(const list of groups.values()){
  const speeds=list.map(s=>s._stats.speedMax).filter(Boolean).sort((a,b)=>a-b),rates=list.map(s=>s._rate).filter(v=>v>0).sort((a,b)=>a-b);
  const pct=(arr,v,inv=false)=>{if(!arr.length||!v)return .35;let lo=0,hi=arr.length;while(lo<hi){const mid=(lo+hi)>>1;if(arr[mid]<v)lo=mid+1;else hi=mid;}let i=lo;if(i>=arr.length)i=arr.length-1;const p=arr.length<2?1:i/(arr.length-1);return inv?1-p:p;};
  for(const s of list){const x=s._stats;let score=34*pct(speeds,x.speedMax)+14*pct(rates,s._rate,true);
   score+=x.lifetime?13:s.refill?9:0;score+=x.nonDrop?10:0;score+=x.real?7:0;score+=s.cancel?4:0;score+=x.bestClaim?4:0;
   score+=x.startHours==null?2:Math.max(0,8-Math.min(8,x.startHours/6));score+=s.min<=100?4:s.min<=1000?2:0;score+=s.max>=100000?2:0;
   x.score=Math.max(1,Math.min(99,Math.round(score)));x.groupTotal=list.length;}
  [...list].sort((a,b)=>b._stats.score-a._stats.score||(b._stats.speedMax||0)-(a._stats.speedMax||0)).forEach((s,i)=>s._stats.rank=i+1);
  /* Selección en una pasada (mismo desempate que el sort estable anterior) */
  let best=null,fastest=null,cheapest=null,value=null;
  for(const s of list){const x=s._stats;
   if(!best||x.rank<best._stats.rank)best=s;
   if(x.speedMax&&(!fastest||x.speedMax>fastest._stats.speedMax||(x.speedMax===fastest._stats.speedMax&&x.score>fastest._stats.score)))fastest=s;
   if(s._rate>0&&(!cheapest||s._rate<cheapest._rate||(s._rate===cheapest._rate&&x.score>cheapest._stats.score)))cheapest=s;
   if(s._rate>0&&x.speedMax&&(!value||x.speedMax/s._rate>value._stats.speedMax/value._rate))value=s;}
  /* Predeterminado SIEMPRE barato + muy rápido (pedido Karmean 2026-12-22):
     48% costo proveedor bajo (oculto) + 48% velocidad alta; inicio,
     sin caída, reposición y cancelación solo desempatan (máx. 4.5). */
  const logRate=makeLogNorm(rates,true),logSpeed=makeLogNorm(speeds);
  let recommended=null;
  for(const s of list){const x=s._stats;x.convenience=Math.round((48*logRate(s._rate)+48*logSpeed(x.speedMax)+(x.startHours===0?1.5:x.startHours!=null?.75:0)+(x.nonDrop?1:0)+(x.lifetime||s.refill?1.5:0)+(s.cancel?.5:0))*10)/10;
   const eligible=s._rate>0&&s.min<=s.max&&!(s.network==='instagram'&&s.type==='comments'&&!isCustomComments(s));
   if(eligible&&(!recommended||x.convenience>recommended._stats.convenience||(x.convenience===recommended._stats.convenience&&((x.speedMax||0)>(recommended._stats.speedMax||0)||((x.speedMax||0)===(recommended._stats.speedMax||0)&&x.score>recommended._stats.score)))))recommended=s;}
  for(const s of list)s._stats.badges=[...(s===recommended?['recommended']:[]),...(s===best?['best']:[]),...(s===fastest?['fastest']:[]),...(s===cheapest?['cheapest']:[]),...(s===value?['value']:[])];
 }
 return services;
}
/* Precios KraveAI: mínimo 73.248% de ganancia en TODO el sistema.
   Precio seguro de cada servicio = costo USD x dólar seguro x
   multiplicador IG (3.738038...), redondeado HACIA ARRIBA al coin
   entero. Seguidores/suscriptores, likes y vistas/reproducciones de cada red usan además el precio
   fijo de Karmean ($1,000/$200/$10 MXN por 1,000 = 10,000/2,000/100
   coins); el precio final es el MAYOR entre fijo y seguro, así un
   servicio caro nunca baja del 73.248% ni se vende a pérdida.
   Likes: mínimo 5,000 por publicación, cargo proporcional. Admin puede editar,
   pero el precio efectivo nunca baja del seguro ni del fijo por tipo. */
const PRICING_DEFAULT={anchorMXN:300,catalogBaseMXN:300,pricingVersion:4,fxMXN:19,minMargin:IG_TARGET_MULTIPLIER,floors:{followers:0,likes:0,views:0,comments:0,shares:0,saves:0,live:0,other:0}};
function mergePricing(saved){const c={...PRICING_DEFAULT,...(saved||{}),floors:{...PRICING_DEFAULT.floors}};
 /* Migración 2026-12-20 a ganancia IG en todo el sistema: la config
    anterior (base $200, margen 2.3, pisos/fijos) queda sustituida. */
 if(!saved||saved.pricingVersion!==4){c.anchorMXN=300;c.minMargin=Math.max(Number(saved?.minMargin)||0,IG_TARGET_MULTIPLIER);}
 c.pricingVersion=4;
 c.anchorMXN=Math.min(100000,Math.max(1,Number(c.anchorMXN)||300));
 c.catalogBaseMXN=c.anchorMXN;
 c.fxMXN=Math.min(40,Math.max(10,Number(c.fxMXN)||19));
 c.minMargin=Math.min(10,Math.max(IG_TARGET_MULTIPLIER,Number(c.minMargin)||IG_TARGET_MULTIPLIER));
 return c;}
function autoPriceFor(s,cfg,anchorRate,anchorScore){
 const rate=Math.max(Number(s.rate??s._rate)||0,0);
 const anchorCostMXN=Math.max(Number(anchorRate)||IG_ANCHOR_RATE_USD,0.000001)*cfg.fxMXN;
 const targetMultiplier=Math.max(cfg.minMargin,cfg.anchorMXN/anchorCostMXN,IG_TARGET_MULTIPLIER);
 const safe=rate*cfg.fxMXN*targetMultiplier; /* piso 73.248%: costo mayor = más coins */
 let safePrice=rate>0?Math.ceil(safe*COINS_PER_MXN-1e-9)/COINS_PER_MXN:0;
 if(rate>0&&s.network!=='instagram')safePrice=Math.max(safePrice,Math.ceil(safe*100-1e-9)/100); /* fuera de IG ni el redondeo baja del piso */
 const fixedMXN=NETWORK_FIXED_PRICE_MXN[s.type]||0;
 const price=rate>0?Math.max(safePrice,fixedMXN):0; /* fijo por tipo, salvo que el piso 73% exija más */
 return{price,minSafe:s.network==='instagram'?Math.ceil(safe*100)/100:Math.ceil(safe*100-1e-9)/100,targetMultiplier};
}
function applyPricing(services,cfg){
 cfg=mergePricing(cfg);
 const anchor=services.find(s=>s.network==='instagram'&&s.type==='followers'&&s._stats?.badges?.includes('recommended')&&s._rate>0)||services.find(s=>s.network==='instagram'&&s.type==='followers'&&s._stats?.badges?.includes('best')&&s._rate>0)
  ||services.filter(s=>s.network==='instagram'&&s.type==='followers'&&s._rate>0).sort((a,b)=>(b._stats?.score||0)-(a._stats?.score||0))[0];
 /* El ancla de precio queda fija: cambiar el predeterminado a uno más
    barato no debe inflar precios ni bajar el margen 73.248%. */
 const anchorRate=IG_ANCHOR_RATE_USD,anchorScore=anchor?._stats?.score||72;
 for(const s of services){
  const auto=autoPriceFor(s,cfg,anchorRate,anchorScore);
  s._autoPrice=auto.price;
  s._minSafePrice=auto.minSafe;
 }
 return cfg;
}
function minChargeFor(s){return 0;}
function orderAmountMXN(s,pricePer1000,quantity){const v=Math.max(coinsToMXN(minChargeFor(s)),Number(pricePer1000||0)*Number(quantity||0)/1000);return Math.ceil(v*100-1e-9)/100;} /* v252: redondeo siempre hacia arriba, ni un centavo bajo el piso */
function defaultQuantityFor(s){if(s.network==='whatsapp')return Math.min(Number(s.min||50),Number(s.max)||Number(s.min||50));if(s.type==='likes')return Math.min(Math.max(Number(s.min||1),5000),Number(s.max)||Math.max(Number(s.min||1),5000));return s.min;}
function effectivePrice(s,p){
 const sale=p[String(s.id)];
 if(sale&&Number(sale.price)>0){const fixedFloor=NETWORK_FIXED_PRICE_MXN[s.type]?s._autoPrice||0:0;return{price:Math.max(Number(sale.price),s._minSafePrice||0,fixedFloor),enabled:!!sale.enabled,source:'manual'};}
 return{price:s._autoPrice||null,enabled:!!s._autoPrice,source:'auto'};
}
function refreshPriceBadges(services,p,cfg=PRICING_DEFAULT){
 cfg=mergePricing(cfg);
 const groups=new Map();
 for(const s of services){const eff=effectivePrice(s,p);s._effPrice=eff.price;s._effEnabled=eff.enabled;s._effSource=eff.source;
  const k=`${s.network}|${s.type}`;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(s);}
 for(const list of groups.values()){
  const priced=list.filter(s=>s._effEnabled);
  /* Predeterminado SIEMPRE barato + muy rápido: 48% costo bajo +
     48% velocidad; lo demás solo desempata. La ganancia ya va protegida
     por el precio seguro/margen mínimo, no decide el preseleccionado. */
  const fx=cfg.fxMXN;
  const salePrices=[],rates=[],speeds=[],profits=[];
  for(const s of priced){if(s._effPrice>0)salePrices.push(s._effPrice);if(s._rate>0)rates.push(s._rate);if(s._stats?.speedMax)speeds.push(s._stats.speedMax);
   const profit=Math.max(0,s._effPrice-s._rate*fx);if(profit>0)profits.push(profit);}
  const logRate=makeLogNorm(rates,true),logSale=makeLogNorm(salePrices,true),logSpeed=makeLogNorm(speeds),logProfit=makeLogNorm(profits);
  let cheapest=null,value=null,recommended=null;
  for(const s of priced){
   const x=s._stats||{},sale=s._effPrice,costMXN=s._rate*fx;
   const profit=Math.max(0,sale-costMXN),marginRatio=costMXN>0?sale/costMXN:0;
   s._profitPer1000MXN=Math.round(profit*100)/100;
   s._marginRatio=Math.round(marginRatio*100)/100;
   x.convenience=Math.round((48*logRate(s._rate)+48*logSpeed(x.speedMax)+(x.startHours===0?1.5:x.startHours!=null?.75:0)+(x.nonDrop?1:0)+(x.lifetime||s.refill?1.5:0)+(s.cancel?.5:0))*10)/10;
   if(s.min<=s.max&&(!cheapest||sale<cheapest._effPrice||(sale===cheapest._effPrice&&(x.score||0)>(cheapest._stats?.score||0))))cheapest=s;
   if(s.min<=s.max&&x.speedMax&&(!value||x.speedMax/sale>value._stats.speedMax/value._effPrice))value=s;
   const eligible=s.min<=s.max&&sale>=s._minSafePrice&&!(s.network==='instagram'&&s.type==='comments'&&!isCustomComments(s));
   if(eligible&&(!recommended||x.convenience>(recommended._stats?.convenience||0)||(x.convenience===(recommended._stats?.convenience||0)&&((x.speedMax||0)>(recommended._stats?.speedMax||0)||((x.speedMax||0)===(recommended._stats?.speedMax||0)&&(x.score||0)>(recommended._stats?.score||0))))))recommended=s;
  }
  /* Instagram Comentarios: el predeterminado sigue siendo personalizado
     (nunca emoji/aleatorio), elegido entre esos por barato + muy rápido. */
  /* Combo: el MÁS RÁPIDO rentable. v252: cargo por parte = mayor entre
     mitad y piso 73.248% en todas las redes. En IG se prefiere el más
     rápido cuya mitad ya respeta el piso (descuento real -50%); si no
     existe, el más rápido con cargo al piso. Pequeño fijo: la asignación
     interna de cada parte debe cubrir su mínimo seguro completo. */
  let comboFast=null,comboFastFull=null,comboFastSmallPhoto=null,comboFastSmallVideo=null;
  const first=list[0];
  const faster=(a,b)=>!b||(a._stats?.speedMax||0)>(b._stats?.speedMax||0)||((a._stats?.speedMax||0)===(b._stats?.speedMax||0)&&((a._stats?.startHours??99)<(b._stats?.startHours??99)||((a._stats?.startHours??99)===(b._stats?.startHours??99)&&(a._effPrice<b._effPrice||(a._effPrice===b._effPrice&&(a._stats?.score||0)>(b._stats?.score||0))))));
  if(first&&COMBO_DEFS[first.network]&&COMBO_DEFS[first.network].ratios[first.type]!=null){
   const range=comboQtyRange(first.network,first.type);
   const allocPhoto=COMBO_SMALL_ALLOC_MXN.foto,allocVideo=COMBO_SMALL_ALLOC_MXN.video;
   const comboEligibleList=priced.filter(s=>s._rate>0&&s._effPrice+1e-9>=s._minSafePrice&&comboServiceOk(s)&&s.min<=range.min&&s.max>=(first.type==='comments'?300:range.min)&&!(first.network==='instagram'&&s.type==='comments'&&!isCustomComments(s)));
   const comboMinEff=comboEligibleList.length?Math.min(...comboEligibleList.map(s=>s._effPrice)):0;
   const comboPriceCap={likes:600,views:70,followers:900,comments:1200,saves:200,shares:200}[first.type]||0;
   let comboFastHalf=null,comboFastHalfFull=null;
   for(const s of comboEligibleList){
    const chargeCap=first.network==='instagram'?comboPriceCap:(first.network==='spotify'&&first.type==='views'?600:comboPriceCap/2);
    const charge=comboChargeMXNPer1000(s);
    if(first.network==='spotify'&&first.type==='views'&&s._effPrice>70)continue;
    if(chargeCap>0&&(first.network==='instagram'?s._effPrice:charge)>chargeCap)continue;
    if(faster(s,comboFast))comboFast=s;if(s.max>=range.max&&faster(s,comboFastFull))comboFastFull=s;
    if(first.network==='instagram'&&s._effPrice/2+1e-9>=s._minSafePrice){if(faster(s,comboFastHalf))comboFastHalf=s;if(s.max>=range.max&&faster(s,comboFastHalfFull))comboFastHalfFull=s;}
    if(first.network==='instagram'){
     if(allocPhoto[s.type]&&allocPhoto[s.type]+1e-9>=s._minSafePrice&&faster(s,comboFastSmallPhoto))comboFastSmallPhoto=s;
     if(allocVideo[s.type]&&allocVideo[s.type]+1e-9>=s._minSafePrice&&faster(s,comboFastSmallVideo))comboFastSmallVideo=s;}}
   if(first.network==='instagram'&&(comboFastHalfFull||comboFastHalf)){comboFast=comboFastHalf;comboFastFull=comboFastHalfFull;}
  }
  comboFast=comboFastFull||comboFast;
  for(const s of list){const b=new Set((s._stats?.badges||[]).filter(x=>!['cheapest','value','recommended','combo-fast','combo-fast-small-photo','combo-fast-small-video'].includes(x)));
   if(s===recommended)b.add('recommended');if(s===cheapest)b.add('cheapest');if(s===value)b.add('value');
   if(s===comboFast)b.add('combo-fast');if(s===comboFastSmallPhoto)b.add('combo-fast-small-photo');if(s===comboFastSmallVideo)b.add('combo-fast-small-video');
   if(s._stats)s._stats.badges=[...b];}
 }
}
async function pricingConfig(env){if(cfgCache.cfg&&Date.now()-cfgCache.at<45000)return cfgCache.cfg;const saved=env.KRAVE_SMM?await env.KRAVE_SMM.get('pricing-config','json').catch(()=>null):null;cfgCache.cfg=mergePricing(saved);cfgCache.at=Date.now();return cfgCache.cfg;}
function fingerprint(p,cfg){const t=JSON.stringify([p,cfg]);let h=5381;for(let i=0;i<t.length;i++)h=((h<<5)+h+t.charCodeAt(i))>>>0;return h.toString(36)+':'+t.length;}
/* Catálogo preparado UNA vez por huella: precios premium, badges,
   predeterminado barato + muy rápido, índices y ordenamientos precomputados.
   Las páginas siguientes salen de memoria sin recalcular nada. */
async function preparedCatalog(env, force = false) {
  const [p, cfg] = await Promise.all([prices(env), pricingConfig(env)]);
  const fp = fingerprint(p, cfg);
  const fresh = cache.services && Date.now() - cache.at < 10 * 60 * 1000;
  if (!force && fresh && cache.fingerprint === fp) return cache;
  if (force || !fresh) {
    const raw = await provider(env, 'services');
    if (!Array.isArray(raw)) throw Object.assign(new Error('Catálogo inválido'), { status: 502 });
    const services = raw.map(s => ({ id:Number(s.service), name:String(s.name||''), category:String(s.category||''), min:Number(s.min||1), max:Number(s.max||0), refill:!!s.refill, cancel:!!s.cancel, dripfeed:!!s.dripfeed, providerType:String(s.type||''), _rate:Number(s.rate||0), ...classify(s) })).filter(s => s.id > 0);
    enrichStats(services);
    cache = { at: Date.now(), services, byId: new Map(services.map(x => [x.id, x])),
      categories: [...new Set(services.map(x => brandText(x.category)))].sort(),
      sorted: null, fingerprint: null, prices: p, cfg, pageCache: new Map() };
  }
  applyPricing(cache.services, cfg);
  refreshPriceBadges(cache.services, p, cfg);
  const byScore = [...cache.services].sort((a,b)=>(b._stats?.score||0)-(a._stats?.score||0)||(b._stats?.speedMax||0)-(a._stats?.speedMax||0));
  cache.sorted = {
    recommended: byScore,
    fastest: [...cache.services].sort((a,b)=>((b._stats?.speedMax||0)-(a._stats?.speedMax||0)||(b._stats?.score||0)-(a._stats?.score||0))),
    price: [...cache.services].sort((a,b)=>(((a._effPrice??Infinity)-(b._effPrice??Infinity))||(b._stats?.score||0)-(a._stats?.score||0))),
    value: [...cache.services].sort((a,b)=>(((b._stats?.speedMax||0)/Math.max(b._effPrice||Infinity,1))-((a._stats?.speedMax||0)/Math.max(a._effPrice||Infinity,1))))
  };
  cache.fingerprint = fp; cache.prices = p; cache.cfg = cfg; cache.pageCache = new Map();
  return cache;
}
async function catalog(env, force = false) { return (await preparedCatalog(env, force)).services; }
function invalidateCatalog(){ cache.fingerprint = null; cache.pageCache = new Map(); cfgCache = { at: 0, prices: null, cfg: null }; }

/* ===== Snapshot precomputado del catálogo (camino rápido) =====
   Páginas públicas generadas fuera del Worker (scripts/update-catalog-snapshot.mjs)
   con la MISMA lógica de precios/recomendado y publicadas en Netlify.
   El Worker las sirve casi sin CPU: sin esto, preparar 4,259 servicios
   por petición excedía los ~10 ms CPU del plan gratuito (503/1102).
   Precios manuales de Admin se aplican encima al servir; si la config
   premium cambió desde el snapshot, se usa el camino calculado. */
const SNAPSHOT_PAGE = 500;
function snapshotBase(env){ return String(env.CATALOG_SNAPSHOT_BASE || 'https://kraveai.netlify.app/krave-catalog').replace(/\/$/,''); }
async function getSnapshotMeta(env){
  if (snapshotMeta.meta && Date.now() - snapshotMeta.at < 10 * 60 * 1000) return snapshotMeta.meta;
  try {
    const r = await fetch(snapshotBase(env) + '/meta.json', { cf: { cacheTtl: 600, cacheEverything: true } });
    if (!r.ok) return null;
    const meta = await r.json();
    if (!meta || !meta.version || !meta.cfg) return null;
    snapshotMeta = { at: Date.now(), meta };
    return meta;
  } catch { return null; }
}
async function providerRates(env, wanted){
  const base = env.SMM_PROVIDER_URL || 'https://smmprovider.co/api/v2';
  const key = String(env.SMM_PROVIDER_API_KEY || '').trim();
  if (!key) return null;
  const url = new URL(base); url.searchParams.set('key', key);
  const r = await fetch(url, { method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'}, body:new URLSearchParams({action:'services'}).toString() }).catch(()=>null);
  if (!r || !r.ok) return null;
  const text = await r.text().catch(()=> '');
  const rates = {};
  const re = /"service":\s*(\d+),"name":"(?:[^"\\]|\\.)*","type":"[^"]*","rate":\s*"?([\d.]+)"?/g;
  let m; while ((m = re.exec(text))) { const id = Number(m[1]); if (wanted.has(id)) rates[id] = Number(m[2]); }
  if (!Object.keys(rates).length) { const re2 = /"service":\s*(\d+)[^}]*?"rate":\s*"?([\d.]+)"?/g;
    while ((m = re2.exec(text))) { const id = Number(m[1]); if (wanted.has(id)) rates[id] = Number(m[2]); } }
  return rates;
}
/* Campos privados Admin (costo/automático/mínimo seguro) por página,
   guardados en KV; se construyen en segundo plano una sola vez por
   versión del snapshot. Nunca van en el snapshot público. */
async function buildPrivateChunk(env, pageIndex, meta, pageServices, cfg){
  try {
    if (!env.KRAVE_SMM) return;
    const wanted = new Set(pageServices.map(x => x.id)); wanted.add(meta.anchorId);
    const rates = await providerRates(env, wanted);
    if (!rates) return;
    const anchorRate = IG_ANCHOR_RATE_USD, anchorScore = meta.anchorScore || 72;
    const fields = {};
    for (const svc of pageServices) {
      const rate = rates[svc.id]; if (rate == null) continue;
      const auto = autoPriceFor({network:svc.network,type:svc.type,rate,score:svc.stats?.score||50},cfg,anchorRate,anchorScore);
      fields[svc.id] = [rate, auto.price, auto.minSafe];
    }
    await env.KRAVE_SMM.put('catalog-private:' + pageIndex, JSON.stringify({ version: meta.version, fields }));
  } catch {}
}
async function snapshotCatalog(env, req, input, admin, ctx){
  if (input.refresh || input.network || input.type || input.category || input.q) return null;
  const sort = String(input.sort || 'recommended');
  if (sort !== 'recommended') return null;
  const offset = Math.max(0, Number(input.offset || 0));
  const limit = Math.min(1000, Math.max(1, Number(input.limit || 100)));
  const [meta, p, cfg] = await Promise.all([getSnapshotMeta(env), prices(env), pricingConfig(env)]);
  if (!meta) return null;
  if (JSON.stringify(cfg) !== JSON.stringify(mergePricing(meta.cfg))) return null; /* config cambió: camino calculado */
  const pageIndex = Math.floor(offset / SNAPSHOT_PAGE);
  const exactPage = offset % SNAPSHOT_PAGE === 0 && limit === SNAPSHOT_PAGE;
  const hasManual = p && Object.keys(p).length > 0;
  const fetchPage = async (i) => {
    const r = await fetch(`${snapshotBase(env)}/page-${i}.json`, { cf: { cacheTtl: 600, cacheEverything: true } }).catch(()=>null);
    return r && r.ok ? r : null;
  };
  const r1 = await fetchPage(pageIndex);
  if (!r1) return null;
  const body = await r1.json().catch(()=>null);
  if (!body || !Array.isArray(body.services)) return null;
  let services = body.services;
  const startInPage = offset - pageIndex * SNAPSHOT_PAGE;
  for(let pi=pageIndex+1;startInPage+limit>services.length&&offset+limit<body.total;pi++){const r2=await fetchPage(pi);if(!r2)break;const b2=await r2.json().catch(()=>null);if(!b2?.services?.length)break;services=services.concat(b2.services);}
  services = services.slice(startInPage, startInPage + limit);
  if (hasManual) for (const svc of services) {
    const sale = p[String(svc.id)];
    if (sale && Number(sale.price) > 0) { const fixedFloor=Math.max((NETWORK_FIXED_PRICE_MXN[svc.type]||0)*COINS_PER_MXN,svc.salePricePer1000||0); svc.salePricePer1000 = Math.max(mxnToCoins(sale.price),fixedFloor); svc.currency = 'COINS'; svc.enabled = !!sale.enabled; svc.priceSource = 'manual'; if(svc.comboPricePer1000!=null)svc.comboPricePer1000=svc.salePricePer1000; }
  }
  for (const svc of services) { const fixedCoins=(NETWORK_FIXED_PRICE_MXN[svc.type]||0)*COINS_PER_MXN; if(fixedCoins&&svc.salePricePer1000!=null)svc.salePricePer1000=Math.max(Number(svc.salePricePer1000)||0,fixedCoins); }
  if (admin) {
    let chunk = env.KRAVE_SMM ? await env.KRAVE_SMM.get('catalog-private:' + pageIndex, 'json').catch(()=>null) : null;
    if (!chunk || chunk.version !== meta.version) {
      if (ctx?.waitUntil) ctx.waitUntil(buildPrivateChunk(env, pageIndex, meta, body.services, cfg));
      chunk = null;
    }
    if (chunk?.fields) for (const svc of services) {
      const f = chunk.fields[svc.id]; if (!f) continue;
      const [rate, autoPrice, minSafe] = f;
      const sale = coinsToMXN(svc.salePricePer1000 || 0), costMXN = rate * cfg.fxMXN;
      svc.salePriceMXNPer1000 = sale;
      svc.providerCostPer1000USD = rate; svc.autoPricePer1000 = autoPrice; svc.autoPriceCoinsPer1000 = mxnToCoins(autoPrice); svc.minSafePricePer1000 = minSafe; svc.minSafeCoinsPer1000 = mxnToCoins(minSafe);
      svc.profitPer1000MXN = Math.round(Math.max(0, sale - costMXN) * 100) / 100;
      svc.marginRatio = costMXN > 0 ? Math.round((sale / costMXN) * 100) / 100 : 0;
    }
  }
  for (const svc of services) { svc.name = brandText(svc.name); svc.category = brandText(svc.category); {if(svc.network!=='whatsapp'){const nm=NETWORK_MINIMUMS[svc.type]||500;if(svc.network==='instagram'||Number(svc.max||0)>=nm)svc.min=Math.max(Number(svc.min||1),nm);}} svc.minChargeCoins=null; svc.defaultQuantity=defaultQuantityFor(svc); svc.enabled=svc.enabled&&svc.min<=svc.max; const fixedCoins=(NETWORK_FIXED_PRICE_MXN[svc.type]||0)*COINS_PER_MXN; if(fixedCoins&&svc.salePricePer1000!=null)svc.salePricePer1000=Math.max(Number(svc.salePricePer1000)||0,fixedCoins); }
  return json(env, req, 200, { total: body.total, totalCatalog: body.totalCatalog, ...(offset===0?{pricing:{...(body.pricing||{}),anchor:'Instagram Seguidores 100,000 = 1,000,000 coins'},categories:[...new Set((body.categories||meta.categories||[]).map(brandText))].sort()}:{}), syncedAt: body.syncedAt, services:services.map(sv=>slimService(sv,admin)) });
}

function slimStats(x){if(!x)return null;const o={};for(const k of ['speedMax','speedLabel','startHours','startLabel','score','groupTotal','rank','convenience','badges','avgMins'])if(x[k]!=null&&!(Array.isArray(x[k])&&!x[k].length))o[k]=x[k];for(const k of ['lifetime','nonDrop','real'])if(x[k])o[k]=true;return o;}
function slimService(svc,admin=false){const o={id:svc.id,name:svc.name,category:svc.category,network:svc.network,type:svc.type,min:svc.min,max:svc.max,salePricePer1000:svc.salePricePer1000??null,enabled:svc.enabled!==false,stats:slimStats(svc.stats)};if(svc.comboPricePer1000!=null)o.comboPricePer1000=svc.comboPricePer1000;if(svc.customComments)o.customComments=true;if(svc.refill)o.refill=true;if(svc.cancel)o.cancel=true;if(svc.minChargeCoins)o.minChargeCoins=svc.minChargeCoins;if(svc.defaultQuantity&&svc.defaultQuantity!==svc.min)o.defaultQuantity=svc.defaultQuantity;if(admin||svc.priceSource==='manual')o.priceSource=svc.priceSource;if(admin)for(const k of ['salePriceMXNPer1000','providerCostPer1000USD','autoPricePer1000','autoPriceCoinsPer1000','minSafePricePer1000','minSafeCoinsPer1000','profitPer1000MXN','profitCoinsPer1000','marginRatio'])if(svc[k]!=null)o[k]=svc[k];return o;}
function publicService(s, p, admin) {
  const eff = effectivePrice(s, p);
  const comboPrice=(s._stats?.badges?.some(b=>['combo-fast','combo-fast-small-photo','combo-fast-small-video'].includes(b)))?mxnToCoins(comboChargeMXNPer1000({...s,_effPrice:eff.price})):null;
  let out = { id:s.id, name:brandText(s.name), category:brandText(s.category), network:s.network, type:s.type, customComments:isCustomComments(s), min:s.min, max:s.max, refill:s.refill, cancel:s.cancel, dripfeed:s.dripfeed, salePricePer1000:eff.price==null?null:mxnToCoins(eff.price), currency:'COINS', coinsPerMXN:COINS_PER_MXN, enabled:eff.enabled&&s.min<=s.max, priceSource:eff.source, minChargeCoins:minChargeFor(s)||null, defaultQuantity:defaultQuantityFor(s), comboPricePer1000:comboPrice, stats:s._stats||null }; out=slimService(out,admin);
  if (admin) { out.salePriceMXNPer1000 = eff.price; out.providerCostPer1000USD = s._rate; out.autoPricePer1000 = s._autoPrice; out.autoPriceCoinsPer1000 = mxnToCoins(s._autoPrice); out.minSafePricePer1000 = s._minSafePrice; out.minSafeCoinsPer1000 = mxnToCoins(s._minSafePrice); out.profitPer1000MXN = s._profitPer1000MXN ?? null; out.profitCoinsPer1000 = s._profitPer1000MXN==null?null:mxnToCoins(s._profitPer1000MXN); out.marginRatio = s._marginRatio ?? null; }
  return out;
}

/* ===== Actualizaciones KraveAI en vivo (2026-12-23) =====
   Conectado real al catálogo: cada revisión compara el catálogo vivo
   contra la última foto guardada y registra servicios nuevos, precios
   que cambian y servicios que salen. El cliente SOLO ve precios KraveAI
   en coins por 1,000 (ajustados con la misma fórmula/margen de siempre);
   nunca costo ni tarifa del proveedor. La primera foto se siembra desde
   el snapshot público, así el primer feed ya trae los cambios reales
   desde la última sincronización. Avisos del creador (Admin) van en el
   mismo feed. Revisión automática en el cron y al abrir si ya venció. */
const UPDATES_KEY='catalog-updates-v1';
const UPDATES_TTL_MS=30*60*1000;
function updateRow(svc,coins){return[coins==null?null:Math.round(coins*100)/100,brandText(svc.name||'').slice(0,180),svc.network||'other',svc.type||'other',Number(svc.min||1),Number(svc.max||0),svc.refill?1:0,svc.cancel?1:0];}
async function updatesSeedFromSnapshot(env){
 try{
  const [meta,manual]=await Promise.all([getSnapshotMeta(env),prices(env)]);if(!meta||!meta.pages)return null;
  const services={};
  for(let i=0;i<meta.pages;i++){
   const r=await fetch(`${snapshotBase(env)}/page-${i}.json`,{cf:{cacheTtl:600,cacheEverything:true}}).catch(()=>null);
   if(!r||!r.ok)return null;
   const body=await r.json().catch(()=>null);
   if(!body||!Array.isArray(body.services))return null;
   for(const svc of body.services){let coins=svc.enabled?Math.max(svc.salePricePer1000||0,(NETWORK_FIXED_PRICE_MXN[svc.type]||0)*COINS_PER_MXN):null;const sale=manual&&manual[String(svc.id)];if(sale&&Number(sale.price)>0){const floor=Math.max((NETWORK_FIXED_PRICE_MXN[svc.type]||0)*COINS_PER_MXN,svc.salePricePer1000||0);coins=sale.enabled?Math.max(mxnToCoins(sale.price),floor):null;}services[String(svc.id)]=updateRow(svc,coins);}
  }
  if(Object.keys(services).length<100)return null;
  return{checkedAt:null,baselineAt:meta.generatedAt||meta.version||null,total:Object.keys(services).length,services,events:[]};
 }catch{return null;}
}
async function catalogUpdates(env,force=false){
 if(!env.KRAVE_SMM)throw Object.assign(new Error('Actualizaciones no configuradas'),{status:503});
 let state=await env.KRAVE_SMM.get(UPDATES_KEY,'json').catch(()=>null);
 const now=Date.now();
 if(state&&state.checkedAt&&!force&&now-Date.parse(state.checkedAt)<UPDATES_TTL_MS)return state;
 const [raw,p,cfg]=await Promise.all([provider(env,'services'),prices(env),pricingConfig(env)]);
 if(!Array.isArray(raw)||raw.length<100)throw Object.assign(new Error('Catálogo en vivo no disponible'),{status:502});
 if(!state||!state.services)state=await updatesSeedFromSnapshot(env)||{checkedAt:null,baselineAt:new Date(now).toISOString(),total:0,services:{},events:[]};
 const prev=state.services||{},next={},fresh=[],hasPrev=Object.keys(prev).length>100;let followersFloorChanges=0;
 const at=new Date(now).toISOString();
 for(const s of raw){
  const id=Number(s.service);if(!(id>0))continue;
  const svc={id,name:String(s.name||''),category:String(s.category||''),min:Number(s.min||1),max:Number(s.max||0),refill:!!s.refill,cancel:!!s.cancel,_rate:Number(s.rate||0),...classify(s)};
  const auto=autoPriceFor(svc,cfg,IG_ANCHOR_RATE_USD,72);svc._autoPrice=auto.price;svc._minSafePrice=auto.minSafe;
  const eff=effectivePrice(svc,p);
  const coins=eff.enabled&&eff.price!=null&&svc.min<=svc.max?mxnToCoins(eff.price):null;
  const row=updateRow(svc,coins);next[String(id)]=row;
  const old=prev[String(id)];
  if(!old){if(hasPrev)fresh.push({at,kind:'new',id,name:row[1],network:row[2],type:row[3],oldCoins:null,newCoins:row[0]});}
  else if(old[0]!==row[0]&&old[0]!=null&&row[0]!=null){/* v246: un solo aviso por el nuevo piso de seguidores, no cientos de filas. */if(row[3]==='followers'&&old[0]<10000&&row[0]>=10000)followersFloorChanges++;else fresh.push({at,kind:row[0]<old[0]?'price_down':'price_up',id,name:row[1],network:row[2],type:row[3],oldCoins:old[0],newCoins:row[0]});}
  else if(old[1]!==row[1]||old[4]!==row[4]||old[5]!==row[5]||old[6]!==row[6]||old[7]!==row[7])fresh.push({at,kind:'updated',id,name:row[1],network:row[2],type:row[3],oldCoins:old[0],newCoins:row[0]});
 }
 for(const id of Object.keys(prev))if(!next[id])fresh.push({at,kind:'removed',id:Number(id),name:prev[id][1],network:prev[id][2],type:prev[id][3],oldCoins:prev[id][0],newCoins:null});
 if(followersFloorChanges&&!(state.events||[]).some(e=>e.id==='followers-10000-v246'))fresh.unshift({at,kind:'creator',id:'followers-10000-v246',name:'Seguidores, suscriptores y miembros',text:'Nuevo precio KraveAI: 10,000 coins por cada 1,000 en todas las redes. Likes, vistas y combos no cambian.',network:'kraveai',type:'followers',oldCoins:null,newCoins:10000});
 const seen=new Set((state.events||[]).map(e=>[e.kind,e.id,e.oldCoins,e.newCoins,e.at].join('|')));
 const events=[...fresh.filter(e=>!seen.has([e.kind,e.id,e.oldCoins,e.newCoins,e.at].join('|'))),...(state.events||[])].slice(0,300);
 state={checkedAt:at,baselineAt:state.baselineAt||at,total:Object.keys(next).length,services:next,events};
 await env.KRAVE_SMM.put(UPDATES_KEY,JSON.stringify(state)).catch(()=>null);
 return state;
}
function publicUpdates(state){
 const events=(state.events||[]).slice(0,200);
 const today=new Date().toISOString().slice(0,10);
 return{ok:true,live:true,checkedAt:state.checkedAt,baselineAt:state.baselineAt,total:state.total||0,
  newToday:events.filter(e=>e.kind==='new'&&String(e.at).startsWith(today)).length,
  changesToday:events.filter(e=>String(e.at).startsWith(today)).length,events};
}
async function postCreatorUpdate(env,input){
 let state=await env.KRAVE_SMM.get(UPDATES_KEY,'json').catch(()=>null);
 if(!state||!state.services)state=await catalogUpdates(env,true);
 const title=brandText(String(input.title||'').trim()).slice(0,120);
 const text=brandText(String(input.text||'').trim()).slice(0,400);
 if(!title&&!text)throw Object.assign(new Error('Escribe la actualización del creador'),{status:400});
 const ev={at:new Date().toISOString(),kind:'creator',id:null,name:title||'Actualización del creador',text,network:'kraveai',type:'creator',oldCoins:null,newCoins:null};
 state.events=[ev,...(state.events||[])].slice(0,300);
 await env.KRAVE_SMM.put(UPDATES_KEY,JSON.stringify(state));
 /* Regla Karmean: aviso general SOLO si Admin marca actualización
    importante del servicio. Sin esa marca queda solo en el feed. */
 let broadcast=0;
 if(input.important===true){
  const idx=await env.KRAVE_SMM.get('users-index','json').catch(()=>[])||[];
  const n=await notifyKrave(env,['admin',...idx],'service_update','📢 '+(title||'Actualización importante de KraveAI'),text||title,'service-update:'+ev.at);
  broadcast=n?.audiences?.length||0;
 }
 return{...publicUpdates(state),broadcast};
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
    headers: { 'User-Agent':'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'Accept':'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'Accept-Language':'es-MX,es;q=0.9,en;q=0.8', 'Referer':'https://www.instagram.com/', 'Sec-Fetch-Dest':'document', 'Sec-Fetch-Mode':'navigate', 'Sec-Fetch-Site':'same-origin', 'Sec-Fetch-User':'?1', 'Upgrade-Insecure-Requests':'1' },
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
    headers: { 'x-ig-app-id': '936619743392459', 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1', 'Accept': 'application/json', 'Accept-Language':'es-MX,es;q=0.9,en;q=0.8', 'Referer':'https://www.instagram.com/'+encodeURIComponent(u)+'/', 'x-requested-with':'XMLHttpRequest' },
    cf: { cacheTtl: 900, cacheEverything: true }
  }).catch(() => null);
  if (!r || !r.ok) return null;
  const d = await r.json().catch(() => null);
  const user = d && d.data && d.data.user;
  if (!user || String(user.username||'').toLowerCase() !== u) return null;
  return {
    username: u,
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

/* Clientes IG dentro de KraveAI (2026-12-23): el propio servidor guarda y
   renueva la lista cada 30 min en su almacén. Ya no se publica por GitHub,
   así Karmean no tiene que tocar Permitir. Sin inventar: si IG no da dato
   de una cuenta, se conserva su último dato real. La primera vez se siembra
   desde el snapshot estático publicado. */
const CLIENTS_IG = ['cadillacf1','manuelturizo','pesopluma','aaronmercury','televisa.presenta','joscanela','jimenagallegotv','elmalilla_','mariobautista','aldotdenigris','sonymusiclatin','lacasafamososmx','oscar_maydonn','omarcamacho____','diegodeericemx','victor_mendivil_'];
const CLIENTS_SNAP_KEY = 'clients-snapshot';
const CLIENTS_HISTORY_KEY = 'clients-history-v1';
const CLIENTS_SNAP_TTL_MS = 30 * 60 * 1000;
async function clientsSnapshotStored(env){
  if(!env.KRAVE_SMM) return null;
  return await env.KRAVE_SMM.get(CLIENTS_SNAP_KEY,'json').catch(()=>null);
}
async function clientsSnapshotRefresh(env, force=false){
  if(!env.KRAVE_SMM) return null;
  let prev = await clientsSnapshotStored(env);
  if(prev && !force && prev.checkedAt && Date.now()-new Date(prev.checkedAt).getTime() < CLIENTS_SNAP_TTL_MS) return prev;
  if(!prev || !prev.usuarios || !Object.keys(prev.usuarios).length){
    const seed = await fetch('https://kraveai.netlify.app/clients-snapshot.json').then(r=>r.ok?r.json():null).catch(()=>null);
    if(seed && seed.usuarios) prev = seed;
  }
  const usuarios = { ...((prev && prev.usuarios) || {}) };
  let updated = 0, i = 0;
  async function worker(){ while(i < CLIENTS_IG.length){ const u = CLIENTS_IG[i++];
    const info = await igFromHtml(u).catch(()=>null) || await igFromApi(u).catch(()=>null);
    if(info && info.follower_count != null){ usuarios[u] = info; updated++; }
  } }
  await Promise.all(Array.from({ length: 3 }, worker));
  const snap = { usuarios, total: CLIENTS_IG.length, updated, updatedAt: updated ? new Date().toISOString() : ((prev && prev.updatedAt) || new Date().toISOString()), checkedAt: new Date().toISOString(), source: 'kraveai-interno' };
  await env.KRAVE_SMM.put(CLIENTS_SNAP_KEY, JSON.stringify(snap)).catch(()=>{});
  await clientsHistoryRecord(env, usuarios).catch(()=>null);
  return snap;
}
async function clientsSnapshot(env, ctx){
  const stored = await clientsSnapshotStored(env);
  const stale = !stored || !stored.checkedAt || Date.now()-new Date(stored.checkedAt).getTime() >= CLIENTS_SNAP_TTL_MS;
  if(stored && stored.usuarios && Object.keys(stored.usuarios).length){
    if(stale && ctx) ctx.waitUntil(clientsSnapshotRefresh(env).catch(()=>null));
    return stored;
  }
  return await clientsSnapshotRefresh(env, true);
}

/* Historial real de crecimiento (2026-12-24): cada snapshot/ingesta guarda
   un punto con fecha y conteos reales. No se inventa pasado: la primera
   medición de cada artista es el primer punto guardado. */
async function clientsHistoryStored(env){
  if(!env.KRAVE_SMM) return {startedAt:null,users:{}};
  const h=await env.KRAVE_SMM.get(CLIENTS_HISTORY_KEY,'json').catch(()=>null);
  return (h&&typeof h==='object'&&h.users)?h:{startedAt:null,users:{}};
}
async function clientsHistoryRecord(env, usuarios){
  if(!env.KRAVE_SMM||!usuarios) return null;
  const h=await clientsHistoryStored(env); let changed=false;
  for(const u of CLIENTS_IG){
    const info=usuarios[u]; if(!info||info.follower_count==null||!Number.isFinite(Number(info.follower_count))) continue;
    const t=info.updatedAt&&!Number.isNaN(Date.parse(info.updatedAt))?new Date(info.updatedAt).toISOString():new Date().toISOString();
    const point={t,followers:Number(info.follower_count),following:info.following_count==null?null:Number(info.following_count),posts:info.media_count==null?null:Number(info.media_count)};
    const arr=Array.isArray(h.users[u])?h.users[u]:[];
    const last=arr[arr.length-1];
    if(!last || (Date.parse(t)>Date.parse(last.t) && (Date.parse(t)-Date.parse(last.t)>=25*60*1000 || last.followers!==point.followers))){
      arr.push(point); h.users[u]=arr.slice(-3000); changed=true;
      if(!h.startedAt||Date.parse(t)<Date.parse(h.startedAt)) h.startedAt=t;
    }
  }
  if(changed) await env.KRAVE_SMM.put(CLIENTS_HISTORY_KEY,JSON.stringify(h)).catch(()=>{});
  return h;
}
function clientsChange(points,current,ms){
  if(!points.length||!current) return null;
  const target=Date.parse(current.t)-ms;
  let base=null;
  for(const pt of points){ if(Date.parse(pt.t)<=target) base=pt; else break; }
  if(!base) return null;
  const delta=current.followers-base.followers;
  return {delta,percent:base.followers?Math.round(delta/base.followers*10000)/100:null,from:base.t,to:current.t,fromFollowers:base.followers,toFollowers:current.followers};
}
async function clientsStats(env, username, ctx){
  const raw=String(username||'').trim().replace(/^@/,'').toLowerCase();
  const u=IG_ALIAS[raw]||raw;
  if(!CLIENTS_IG.includes(u)) return null;
  const snap=await clientsSnapshot(env,ctx);
  const info=snap&&snap.usuarios?snap.usuarios[u]:null;
  const h=await clientsHistoryRecord(env,snap&&snap.usuarios);
  const points=(h&&h.users&&Array.isArray(h.users[u]))?h.users[u]:[];
  const current=points.length?points[points.length-1]:(info?{t:info.updatedAt||snap.updatedAt,followers:Number(info.follower_count),following:info.following_count==null?null:Number(info.following_count),posts:info.media_count==null?null:Number(info.media_count)}:null);
  return {ok:true,username:u,profile:info||null,current,points,startedAt:points.length?points[0].t:(h&&h.startedAt)||null,updatedAt:info&&info.updatedAt?info.updatedAt:(snap&&snap.updatedAt)||null,
    changes:{h24:clientsChange(points,current,24*60*60*1000),d7:clientsChange(points,current,7*24*60*60*1000),d30:clientsChange(points,current,30*24*60*60*1000)}};
}

function normalizePaymentConfig(raw={}){const cfg={bank:String(raw.bank||''),holder:String(raw.holder||raw.cardHolder||''),clabe:String(raw.clabe||''),account:String(raw.account||''),cardLink:String(raw.cardLink||raw.card||''),binancePayId:String(raw.binancePayId||raw.binanceId||'').trim(),usdtAddress:String(raw.usdtAddress||'').trim(),usdtNetwork:String(raw.usdtNetwork||''),usdtRateMXN:Math.min(100,Math.max(1,Number(raw.usdtRateMXN||raw.usdtRate)||19))};cfg.card=cfg.cardLink;cfg.cardHolder=cfg.holder;cfg.binanceId=cfg.binancePayId;cfg.usdtRate=cfg.usdtRateMXN;return cfg;}
async function paymentConfig(env){const saved=env.KRAVE_SMM?await env.KRAVE_SMM.get('payment-config','json').catch(()=>null):null;return normalizePaymentConfig({bank:env.PAYMENT_BANK_NAME||'',holder:env.PAYMENT_ACCOUNT_HOLDER||'',clabe:env.PAYMENT_CLABE||'',account:env.PAYMENT_ACCOUNT_NUMBER||'',...(saved||{})});}
const RECHARGE_METHODS={bank:'Banco / transferencia',card:'Tarjeta',binance:'Binance Pay',usdt:'USDT'};
function methodConfigured(cfg,m){return m==='bank'?!!(cfg.clabe||cfg.account):m==='card'?!!cfg.cardLink:m==='binance'?!!cfg.binancePayId:m==='usdt'?!!cfg.usdtAddress:false;}
function rechargeDue(cfg,method,amountMXN){const crypto=method==='binance'||method==='usdt';const rate=cfg.usdtRateMXN;return{currencyDue:crypto?'USDT':'MXN',amountDue:crypto?Math.round(amountMXN/rate*10000)/10000:amountMXN,rateMXN:crypto?rate:null};}
function payCode(){const a='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';const b=new Uint8Array(8);crypto.getRandomValues(b);return 'KRAVE-'+[...b].map(x=>a[x%a.length]).join('');}
async function getPayment(env,code){return env.KRAVE_SMM?await env.KRAVE_SMM.get('payment:'+code,'json').catch(()=>null):null;}
/* Egress: el comprobante (dataUrl, hasta 1.8 MB) ya no viaja dentro del
   registro de recarga/pago que se lista en cada polling. Se guarda en su
   propia clave y solo se descarga cuando Admin toca «Ver comprobante».
   En el registro quedan nombre/fecha/huella, así antifraude y estados
   funcionan igual. Registros viejos se migran solos al guardarse/leerse. */
async function splitReceipt(env,kind,code,obj,ttlSeconds){
 if(!obj?.receipt?.dataUrl)return obj;
 const receipt=obj.receipt;
 const hash=receipt.hash||await receiptHash(receipt.dataUrl).catch(()=>'');
 await env.KRAVE_SMM.put(kind+'-receipt:'+code,JSON.stringify({name:receipt.name||'comprobante',dataUrl:receipt.dataUrl,uploadedAt:receipt.uploadedAt||null,hash:hash||null}),{expirationTtl:ttlSeconds});
 obj.receipt={name:receipt.name||'comprobante',uploadedAt:receipt.uploadedAt||null,...(hash?{hash}:{})};
 return obj;
}
async function loadReceipt(env,kind,code,inline){
 if(inline?.dataUrl)return inline;
 const stored=await env.KRAVE_SMM.get(kind+'-receipt:'+code,'json').catch(()=>null);
 return stored?.dataUrl?stored:(inline||null);
}
async function savePayment(env,pay){await splitReceipt(env,'payment',pay.code,pay,60*60*24*90);await env.KRAVE_SMM.put('payment:'+pay.code,JSON.stringify(pay),{expirationTtl:60*60*24*90});const idx=await env.KRAVE_SMM.get('payment-index','json').catch(()=>[])||[];if(!idx.includes(pay.code)){idx.unshift(pay.code);await env.KRAVE_SMM.put('payment-index',JSON.stringify(idx.slice(0,200)));}}
function publicPayment(pay,admin=false){const{receipt,...rest}=pay;const out={...rest,serviceName:brandText(pay.serviceName),lastError:publicErrorText(pay.lastError),amountCoins:mxnToCoins(pay.amountMXN),coinsPerMXN:COINS_PER_MXN,hasReceipt:!!receipt,...(admin&&receipt?{receipt}:{})};if(!admin)delete out.amountMXN;return out;}

/* Pedidos KraveAI: registro propio + seguimiento real KraveAI.
   Cliente ve su pedido; Admin ve todos. Costo/cargo interno solo Admin. */
function orderId(){return payCode().replace('KRAVE-','KRAVE-ORD-');}
function normalizeStoredOrder(o){
 if(!o||typeof o!=='object')return null;
 if(isInternalErrorText(o.lastError)){o.lastError=null;o.__clearInternalError=true;}
 if(isInternalErrorText(o.storageWarning)){delete o.storageWarning;o.__clearInternalError=true;}
 return o;
}
async function getOrder(env,id){
 const o=normalizeStoredOrder(env.KRAVE_SMM?await env.KRAVE_SMM.get('order:'+id,'json').catch(()=>null):null);
 if(!o)return null;
 let changed=false;
 if(o.coinScaleVersion!==COIN_SCALE_VERSION){
  /* Migración única v1->v2: cargos/reembolsos/saldo ya registrados x10. */
  for(const k of ['coinsCharged','coinsRefunded','walletBalanceAfter'])if(Number.isFinite(Number(o[k])))o[k]=Math.round(Number(o[k])*COINS_PER_MXN*100)/100;
  o.coinScaleVersion=COIN_SCALE_VERSION;o.coinMigratedAt=new Date().toISOString();changed=true;
 }
 if(o.amountCoins==null&&o.amountMXN!=null){o.amountCoins=mxnToCoins(o.amountMXN);changed=true;}
 if(changed){try{return await saveOrder(env,o,{index:false});}catch{return o;}}return o;
}
async function saveOrder(env,order,opts={}){
 delete order.__clearInternalError;
 order.updatedAt=new Date().toISOString();
 await env.KRAVE_SMM.put('order:'+order.id,JSON.stringify(order),{expirationTtl:60*60*24*365});
 /* Pedido ya indexado: no releer/reescribir el índice en cada refresco.
    Eso agotaba los subrequests del Worker y Pedidos quedaba con caché viejo. */
 if(opts.index!==false){const idx=await env.KRAVE_SMM.get('order-index','json').catch(()=>[])||[];
 if(!idx.includes(order.id)){idx.unshift(order.id);await env.KRAVE_SMM.put('order-index',JSON.stringify(idx.slice(0,500)));}}
 return order;
}
function orderActivityAt(o){return Math.max(Date.parse(o?.retriedAt||'')||0,Date.parse(o?.orderedAt||'')||0,Date.parse(o?.createdAt||'')||0);}
function orderProgress(o){
 const qty=Math.max(0,Number(o.quantity||0)),rem=o.remains==null?null:Math.max(0,Number(o.remains));
 let delivered=rem!=null?Math.max(0,qty-rem):(o.delivered==null?null:Math.max(0,Number(o.delivered)));
 if(/completed/i.test(o.providerStatus||''))delivered=qty;
 const percent=qty&&delivered!=null?Math.min(100,Math.round(delivered/qty*100)):null;
 return{delivered,percent};
}
function publicOrder(o,admin){
 // Pedido ya enviado con KraveAI nunca es "esperando pago": Admin directo o pago confirmado.
 if(o.providerOrder){o.status=o.providerStatus||o.status||'Pending';if(o.paymentStatus==='pending'||o.paymentStatus==='receipt_uploaded')o.paymentStatus=o.username==='Admin'&&!o.paymentCode?'admin_direct':'paid';}
 const{requestId,providerChargeUSD,providerCurrency,incidents:rawIncidents,serviceRefill,serviceCancel,expectedStartHours,speedPerDay,lastRefillCheckAt,lastMonitorAt,maxDelivered,lastProgressAt,dropDetectedAt,dropAmount,history,monitorErrors,commentsText,rescuePlan,retryAttemptId,retryDebitRef,retryRefundRef,retryPreviousError,storageWarning,__clearInternalError,...rest}=o;
 const out={...rest,serviceName:brandText(o.serviceName),lastError:publicErrorText(o.lastError),refillAvailable:!!serviceRefill,incidents:publicIncidents(o,admin),...orderProgress(o)};
 if(out.coinScaleVersion!==COIN_SCALE_VERSION){for(const k of ['coinsCharged','coinsRefunded','walletBalanceAfter'])if(Number.isFinite(Number(out[k])))out[k]=Math.round(Number(out[k])*COINS_PER_MXN*100)/100;out.coinScaleVersion=COIN_SCALE_VERSION;}
 if(out.amountCoins==null&&out.amountMXN!=null)out.amountCoins=mxnToCoins(out.amountMXN);
 out.coinsPerMXN=COINS_PER_MXN;
 if(!admin)delete out.amountMXN; /* cliente solo coins */
 if(admin){out.providerChargeUSD=providerChargeUSD??null;out.providerCurrency=providerCurrency||'USD';}
 return out;
}
async function syncPaymentOrder(env,pay,svc=null,opts={}){
 if(!env.KRAVE_SMM)return null;
 let o=opts.existing?normalizeStoredOrder(opts.existing):await getOrder(env,pay.code);
 const now=new Date().toISOString();
 if(!o)o={id:pay.code,createdAt:pay.createdAt||now};
 Object.assign(o,{
  username:pay.username||o.username||'Admin',accountName:pay.accountName||o.accountName||pay.username||'Admin',
  service:pay.service,serviceName:pay.serviceName,network:pay.network||svc?.network||o.network||'',type:pay.type||svc?.type||o.type||'',
  link:pay.link,quantity:pay.quantity,amountMXN:pay.amountMXN,amountCoins:mxnToCoins(pay.amountMXN),coinScaleVersion:COIN_SCALE_VERSION,paymentCode:pay.code,paymentStatus:pay.order?'paid':pay.status,
  providerOrder:pay.order||o.providerOrder||null,orderedAt:pay.orderedAt||o.orderedAt||null,
  status:pay.order?(o.providerStatus||'sent'):pay.status==='rejected'?'rejected':pay.status==='receipt_uploaded'?'receipt_uploaded':'awaiting_payment'
 });
 if(svc){o.serviceRefill=!!svc.refill;o.serviceCancel=!!svc.cancel;o.expectedStartHours=svc._stats?.startHours??null;o.speedPerDay=svc._stats?.speedMax??null;}
 if(pay.order&&!o.providerStatus)o.providerStatus='Pending';
 return opts.save===false?o:saveOrder(env,o);
}
function orderMeaningfulSignature(o){
 const incidents=(o.incidents||[]).map(i=>({id:i.id,type:i.type,status:i.status,ticketId:i.ticketId||null,refillId:i.refillId||null,refillRejected:!!i.refillRejected,resolvedAt:i.resolvedAt||null,actionLabel:i.actionLabel||'',detail:String(i.detail||'').replace(/\d[\d.,]*/g,'#')}));
 return JSON.stringify({status:o.status||null,providerStatus:o.providerStatus||null,startCount:o.startCount??null,remains:o.remains??null,delivered:orderProgress(o).delivered,providerChargeUSD:o.providerChargeUSD??null,coinsRefunded:o.coinsRefunded??null,paymentStatus:o.paymentStatus||null,maxDelivered:o.maxDelivered??null,dropAmount:o.dropAmount??null,completedAt:o.completedAt||null,lastRefillCheckAt:o.lastRefillCheckAt||null,monitorErrors:o.monitorErrors||0,lastError:o.lastError||null,rescueState:o.rescueState||null,serviceRefill:o.serviceRefill??null,serviceCancel:o.serviceCancel??null,incidents});
}
async function refreshOrder(env,o,opts={}){
 if(!o?.providerOrder)return o;
 const hadInternalError=!!o.__clearInternalError;const prevDelivered=orderProgress(o).delivered,prevRemains=o.remains==null?null:Number(o.remains),prevStatus=String(o.providerStatus||o.status||'');const prevIncidents=new Map((o.incidents||[]).map(i=>[i.id,i.status+'|'+(i.ticketId||'')+'|'+(i.refillId||'')]));const prevSignature=orderMeaningfulSignature(o),prevCheckedAt=Date.parse(o.lastCheckedAt||o.lastMonitorAt||0)||0;
 try{
  const d=await provider(env,'status',{order:String(o.providerOrder)});
  o.providerStatus=String(d.status||o.providerStatus||'Pending');
  o.status=o.providerStatus;
  o.startCount=d.start_count==null?o.startCount??null:Number(d.start_count);
  o.remains=d.remains==null?o.remains??null:Number(d.remains);
  o.providerChargeUSD=d.charge==null?o.providerChargeUSD??null:Number(d.charge);
  o.providerCurrency=d.currency||o.providerCurrency||'USD';
  o.lastCheckedAt=new Date().toISOString();o.lastError=null;o.monitorErrors=0;
  Object.assign(o,orderProgress(o));
  if(String(o.providerStatus||'').toLowerCase()!==prevStatus.toLowerCase()||prevDelivered!==o.delivered||prevRemains!==o.remains)o.history=[...(o.history||[]),{at:o.lastCheckedAt,status:o.providerStatus,delivered:o.delivered??null,remains:o.remains??null}].slice(-30);
  const deliveredNow=o.delivered==null?null:Number(o.delivered),remainsNow=o.remains==null?null:Number(o.remains),nowIso=new Date().toISOString();
  if(deliveredNow!=null&&deliveredNow>Number(o.maxDelivered||0)){o.maxDelivered=deliveredNow;o.lastProgressAt=nowIso;}
  if((prevDelivered!=null&&deliveredNow!=null&&deliveredNow<prevDelivered)||(prevRemains!=null&&remainsNow!=null&&remainsNow>prevRemains&&/completed|partial/i.test(o.providerStatus||''))){o.dropDetectedAt=nowIso;o.dropAmount=Math.max(prevDelivered!=null&&deliveredNow!=null?prevDelivered-deliveredNow:0,prevRemains!=null&&remainsNow!=null?remainsNow-prevRemains:0);}
  if(/completed/i.test(o.providerStatus||'')&&!o.completedAt)o.completedAt=nowIso;
  o.lastMonitorAt=nowIso;
  await evaluateOrderIncidents(env,o,{...opts,prevDelivered,prevStatus});
  const newStatus=String(o.providerStatus||o.status||'');
  if(newStatus&&newStatus.toLowerCase()!==prevStatus.toLowerCase()){
   const label=/completed/i.test(newStatus)?'✅ Pedido completado':/partial/i.test(newStatus)?'◐ Pedido parcial':/cancel|refund/i.test(newStatus)?'🚫 Pedido cancelado':'📦 Pedido actualizado';
   await notifyOrder(env,o,'order_status',label,`${brandText(o.serviceName||'Pedido KraveAI')} · ${Number(o.quantity||0).toLocaleString('es-MX')} · ${newStatus}`,'status:'+o.id+':'+newStatus.toLowerCase());
  }
  /* Avance importante sin saturar: empezó a entregar y 25/50/75%.
     El 100% lo avisa order_status completado; dedupe por hito. */
  if(deliveredNow!=null&&Number(o.quantity)>0&&!/completed|partial|cancel|refund/i.test(newStatus)){
   const pctNow=Math.min(99,Math.floor(deliveredNow/Number(o.quantity)*100));
   const pctPrev=prevDelivered==null?0:Math.min(99,Math.floor(prevDelivered/Number(o.quantity)*100));
   const hit=[75,50,25].find(m=>pctPrev<m&&pctNow>=m);
   if(hit)await notifyOrder(env,o,'order_progress',`📦 Pedido al ${hit}%`,`${brandText(o.serviceName||'Pedido KraveAI')} · entregado ${deliveredNow.toLocaleString('es-MX')} de ${Number(o.quantity).toLocaleString('es-MX')}`,'progress:'+o.id+':'+hit);
   else if((prevDelivered==null||prevDelivered===0)&&deliveredNow>0)await notifyOrder(env,o,'order_progress','📦 Tu pedido empezó a entregar',`${brandText(o.serviceName||'Pedido KraveAI')} · entregado ${deliveredNow.toLocaleString('es-MX')} de ${Number(o.quantity).toLocaleString('es-MX')}`,'progress:'+o.id+':start');
  }
  for(const inc of (o.incidents||[])){
   const sig=inc.status+'|'+(inc.ticketId||'')+'|'+(inc.refillId||'')+'|'+(inc.type==='drop'?Math.ceil(Number(o.dropAmount||0)/50):'');
   if(prevIncidents.get(inc.id)===sig)continue;
   const isNew=!prevIncidents.has(inc.id);
   const title=inc.status==='resolved'?'✅ Incidencia resuelta':inc.ticketId?'🎫 Ticket de rapidez enviado':inc.refillId?'🔁 Reposición automática pedida':isNew?'⚠️ Incidencia automática detectada':'⚠️ Incidencia automática actualizada';
   await notifyOrder(env,o,'incident',title,`${INCIDENT_LABELS[inc.type]||'Incidencia'} · ${brandText(inc.detail||inc.actionLabel||'')}`,'incident:'+inc.id+':'+sig);
   if(isNew&&ticketNeeded(o,inc))await notifyKrave(env,['admin'],'ticket_pending','🎫 Ticket Speed Up en cola automática',`Pedido ${o.providerOrder||o.id} tardando: se enviará solo y te avisaré al enviarlo.`,'ticket-pending:'+inc.id);
  }
  if(o.coinsCharged&&o.username&&o.username!=='Admin'){
   const st=String(o.providerStatus||'').toLowerCase();
   if(/cancel|refund/.test(st)&&!['cancel_requested','ready','done'].includes(o.rescueState||''))await refundOrderCoins(env,o,coinCents(o.coinsCharged),'Reembolso automático: KraveAI canceló/reembolsó el pedido','refund:'+o.id+':'+o.providerOrder);
   else if(/partial/.test(st)&&o.remains!=null&&Number(o.quantity)>0){
    const due=Math.round(coinCents(o.coinsCharged)*Math.min(1,Math.max(0,Number(o.remains))/Number(o.quantity)));
    const already=coinCents(o.coinsRefunded||0);
    if(due>already)await refundOrderCoins(env,o,due-already,'Reembolso parcial automático: parte no entregada','refund-partial:'+o.id+':'+o.providerOrder+':'+due);
   }
  }
 }catch(e){o.lastCheckedAt=new Date().toISOString();o.lastError=isInternalErrorText(e.message)?null:brandText(e.message||'No se pudo consultar KraveAI');o.monitorErrors=Number(o.monitorErrors||0)+1;if(o.monitorErrors===3)await notifyKrave(env,['admin'],'monitor_error','🚨 KraveAI no puede consultar un pedido',`Pedido ${o.providerOrder||o.id}: 3 consultas seguidas fallaron. Lo sigo reintentando automáticamente.`,'monitor-error:'+o.id+':'+new Date().toISOString().slice(0,10));}
 const meaningfulChanged=hadInternalError||orderMeaningfulSignature(o)!==prevSignature;
 if(!meaningfulChanged&&Date.now()-prevCheckedAt<10*60000)return o;
 try{return await saveOrder(env,o,{index:false});}catch(e){if(!isInternalErrorText(e.message))o.storageWarning=brandText(e.message||'KraveAI no pudo guardar esta consulta');return o;}
}
async function storeGetMany(env,keys){
 const wanted=[...new Set((keys||[]).filter(Boolean).map(String))];
 if(!wanted.length||!env.KRAVE_SMM)return new Map();
 if(typeof env.KRAVE_SMM.getMany==='function'){
  try{return await env.KRAVE_SMM.getMany(wanted,'json');}catch{/* fallback acotado abajo */}
 }
 const out=new Map();
 for(const key of wanted.slice(0,40)){
  const value=await env.KRAVE_SMM.get(key,'json').catch(()=>null);
  if(value!=null)out.set(key,value);
 }
 return out;
}
/* Lote completo: con Supabase es un getMany con delta; sin getMany
   (solo KV) se parte en grupos para no perder registros del límite 40. */
async function storeGetManyAll(env,keys){
 const wanted=[...new Set((keys||[]).filter(Boolean).map(String))];
 if(!wanted.length||!env.KRAVE_SMM)return new Map();
 if(typeof env.KRAVE_SMM.getMany==='function')return storeGetMany(env,wanted);
 const out=new Map();
 for(let i=0;i<wanted.length;i+=40){
  const part=await storeGetMany(env,wanted.slice(i,i+40));
  for(const [k,v] of part)out.set(k,v);
 }
 return out;
}
async function listOrders(env){
 /* v249: índices en paralelo y registros en lote. Antes cada pedido/pago
    era un subrequest y Pedidos repetía listOrders tras refrescar; eso
    agotaba el límite del Worker y dejaba un error interno en la tarjeta. */
 const [idxRaw,pidxRaw]=await Promise.all([
  env.KRAVE_SMM.get('order-index','json').catch(()=>[]),
  env.KRAVE_SMM.get('payment-index','json').catch(()=>[])
 ]);
 const idx=(Array.isArray(idxRaw)?idxRaw:[]).slice(0,200);
 const pidx=(Array.isArray(pidxRaw)?pidxRaw:[]).slice(0,200);
 const orderRows=await storeGetManyAll(env,idx.map(id=>'order:'+id));
 const map=new Map();
 for(const id of idx){
  const o=normalizeStoredOrder(orderRows.get('order:'+id));
  if(o)map.set(o.id||id,o);
 }
 const paymentCodes=pidx.filter(code=>{const existing=map.get(code);return !existing||!existing.providerOrder;});
 const paymentRows=await storeGetManyAll(env,paymentCodes.map(code=>'payment:'+code));
 for(const code of paymentCodes){
  const pay=paymentRows.get('payment:'+code);if(!pay)continue;
  if(pay.receipt?.dataUrl)await savePayment(env,pay).catch(()=>{}); /* migración única: comprobante fuera del registro */
  const existing=map.get(code)||null;
  if(!existing||pay.order)map.set(code,await syncPaymentOrder(env,pay,null,{save:false,existing}));
 }
 /* Actividad reciente primero: un reenvío no queda enterrado por su fecha original. */
 return[...map.values()].sort((a,b)=>orderActivityAt(b)-orderActivityAt(a));
}


/* ===== Notificaciones KraveAI (app + Android fuera de la app) =====
   Todo lo que llega o se hace deja aviso en la campana: pedidos, estados,
   incidencias, tickets automáticos, reposiciones, recargas, comprobantes
   y coins. La campana de Admin guarda TODO; su push fuera de la app va
   filtrado (v264, ver adminPushAllowed). Cada cliente solo lo suyo, con
   el mismo push de antes. Sin datos internos. */

/* ===== Web Push PWA (iPhone pantalla bloqueada / fuera de la app) =====
   Suscripciones por cuenta (Admin o cliente). La llave privada VAPID se
   genera una vez y queda solo en el almacén del servidor; al teléfono
   solo viaja la pública. Envío cifrado RFC 8291 (aes128gcm) + VAPID.
   Anti-saturación: la campana guarda todo, pero el push fuera de la app
   solo sale en eventos importantes. Cliente: como antes (urgente sin
   agrupar; resto agrupado 3 min por categoría). Admin v264: lista blanca
   corta + agrupado 10 min por tipo exacto (un combo = 1 push a Admin).
   Coins/margen/guardia intactos: esto solo decide push, nunca cobros. */
const PUSH_HOSTS=[/(^|\.)web\.push\.apple\.com$/i,/(^|\.)fcm\.googleapis\.com$/i,/(^|\.)push\.services\.mozilla\.com$/i,/(^|\.)notify\.windows\.com$/i];
const pushB64u=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const pushBytes=s=>Uint8Array.from(atob(String(s||'').replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(String(s||'').length/4)*4,'=')),c=>c.charCodeAt(0));
/* ADMIN_PUSH_FILTER_V264_START: lógica pura de decisión de push (sin red ni almacén); las pruebas la extraen tal cual de este archivo. */
const pushCat=t=>/order|rescue|ticket|incident|monitor/.test(t)?'pedidos':/recharge|coins|balance/.test(t)?'recargas':/support/.test(t)?'soporte':/autoboost/.test(t)?'autoboost':'kraveai';
const pushUrl=t=>pushCat(t)==='pedidos'?'/?abrir=pedidos':pushCat(t)==='recargas'?'/?abrir=coins':pushCat(t)==='soporte'?'/?abrir=soporte':'/';
function pushImportant(n){
 const t=String(n.type||''),title=String(n.title||'');
 if(t==='push_test')return true;
 if(['order_created','order_progress','incident','incident_escalation','ticket_sent','ticket_reply','rescue_sent','rescue_cancel','rescue_failed','recharge_created','recharge_receipt','recharge_rejected','coins','support_client','support_reply','support_escalation','autoboost','balance_low','monitor_error','service_update'].includes(t))return true;
 if(t==='order_status')return /completado|parcial|cancelado/i.test(title);
 return false; /* ticket_pending/rescue_blocked y ruido interno: solo campana */
}
const pushUrgent=n=>/incident|support|recharge_receipt|rescue_failed|monitor_error|balance_low/.test(String(n.type||''))||/completado|cancelado/i.test(String(n.title||''));
/* Silencio nocturno Karmean/Admin (2026-12-28): de 21:00 a 07:00
   America/Mexico_City ningún push dirigido a Admin sale fuera de la app;
   el aviso queda guardado en la campana para verlo en la mañana.
   Es por destinatario: si el mismo aviso va a un cliente, el cliente
   recibe su push igual a cualquier hora. Coins/margen/guardia intactos. */
function adminQuietHours(now=Date.now()){
 try{
  const h=Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',hour:'numeric',hourCycle:'h23'}).format(new Date(now)))%24;
  return h>=21||h<7;
 }catch{return false;}
}
const isAdminAudience=a=>String(a).trim().toLowerCase()==='admin';
function pushAudiences(audiences,now=Date.now()){
 const aud=(Array.isArray(audiences)?audiences:[audiences]).filter(Boolean).map(String);
 if(!adminQuietHours(now))return aud;
 return aud.filter(a=>!isAdminAudience(a));
}
/* ===== Filtro push Admin v264 =====
   Admin SOLO recibe push fuera de la app de: pedido nuevo, comprobante
   por aprobar, soporte de cliente/escalado, saldo solo si es crítico y
   fallos que necesitan a Karmean (rescue_failed, incident_escalation,
   monitor_error). Todo lo demás de rutina queda solo en su campana:
   order_progress/order_status, incident/incident_created, ticket_*,
   rescue_sent/rescue_cancel/rescue_blocked, recharge_created/
   recharge_rejected, coins, autoboost, service_update y cualquier tipo
   futuro no listado (lista blanca, no lista negra).
   Única excepción: push_test, porque es la prueba que el propio Admin
   pide a mano; sin ella no podría comprobar que el push funciona.
   Aun así respeta el silencio nocturno 21:00-07:00. */
const ADMIN_PUSH_TYPES=new Set(['order_created','recharge_receipt','support_client','support_escalation','rescue_failed','incident_escalation','monitor_error']);
const ADMIN_PUSH_GROUP_MS=10*60000;
/* balance_low solo crítico: el aviso de saldo marca 'crítico' en título/
   dedupe cuando baja del umbral crítico; 'Saldo bajo' (<$25) no empuja.
   El bloqueo de la guardia de reserva ('pedido en pausa': no se pudo
   vender, no se debitó nada) cuenta como crítico operativo. */
function balanceLowCritical(n){
 return /cr[ií]tico/i.test(String(n?.title||''))||/:critical:/.test(String(n?.dedupeKey||''))||/pedido en pausa/i.test(String(n?.title||''));
}
function adminPushAllowed(n){
 const t=String(n?.type||'');
 if(t==='push_test')return true;
 if(t==='balance_low')return balanceLowCritical(n);
 return ADMIN_PUSH_TYPES.has(t);
}
/* ¿Ese aviso anterior ya empujó a esta audiencia? Los registros nuevos
   guardan pushAudiences; los viejos solo pushAt+audiences (y pushSilenced
   si Admin quedó en silencio), así se aproxima sin reescribir historia. */
function pushedTo(x,audience){
 if(!x?.pushAt)return false;
 if(Array.isArray(x.pushAudiences))return x.pushAudiences.some(a=>isAdminAudience(audience)?isAdminAudience(a):String(a)===String(audience));
 if(isAdminAudience(audience))return (x.audiences||[]).some(isAdminAudience)&&!x.pushSilenced;
 return (x.audiences||[]).map(String).includes(String(audience));
}
/* Agrupado Admin: mismo TIPO exacto ya empujado a Admin hace <10 min =
   este queda en campana sin otro push. Por tipo y no por categoría
   (pushCat) a propósito: un rescue_failed o un comprobante minutos
   después de un pedido nuevo no debe quedar tapado por ese pedido.
   Combo de varios order_created = 1 push a Admin. */
function adminPushGrouped(list,n,now=Date.now()){
 return (list||[]).some(x=>x&&String(x.type||'')===String(n?.type||'')&&Date.parse(x.pushAt||0)>now-ADMIN_PUSH_GROUP_MS&&pushedTo(x,'admin'));
}
/* Decisión de push por destinatario. La campana no pasa por aquí: se
   guarda siempre para todas las audiencias. Cliente = exactamente la
   regla anterior (pushImportant, urgente sin agrupar, resto agrupado
   3 min por categoría con el mismo solape de audiencias de antes);
   Admin = lista blanca v264 + silencio 21-07 + agrupado 10 min. */
function pushDecision(list,audiences,n,now=Date.now()){
 const aud=(Array.isArray(audiences)?audiences:[audiences]).filter(Boolean).map(String);
 const adminAud=aud.filter(isAdminAudience),clientAud=aud.filter(a=>!isAdminAudience(a));
 const legacyAud=pushAudiences(aud,now);
 let clientPush=pushImportant(n)&&clientAud.length>0;
 if(clientPush&&!pushUrgent(n)){
  const since=now-3*60000,cat=pushCat(n.type);
  if((list||[]).some(x=>x&&x.pushAt&&Date.parse(x.pushAt)>since&&pushCat(x.type)===cat&&(!Array.isArray(x.pushAudiences)||x.pushAudiences.some(a=>!isAdminAudience(a)))&&(x.audiences||[]).some(a=>legacyAud.includes(String(a)))))clientPush=false;
 }
 let adminPush=false,adminSilence=null;
 if(adminAud.length){
  if(!adminPushAllowed(n))adminSilence='admin_filter_v264';
  else if(adminQuietHours(now))adminSilence='admin_quiet_hours_21_07_mx';
  else if(adminPushGrouped(list,n,now))adminSilence='admin_grouped_10m_v264';
  else adminPush=true;
 }
 return{pushAudiences:[...(adminPush?adminAud:[]),...(clientPush?clientAud:[])],adminPush,clientPush,adminSilence};
}
/* ADMIN_PUSH_FILTER_V264_END */
async function vapidKeys(env){
 let k=await env.KRAVE_SMM.get('webpush-vapid','json').catch(()=>null);
 if(k&&k.publicKey&&k.privateJwk)return k;
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 k={publicKey:pushB64u(await crypto.subtle.exportKey('raw',pair.publicKey)),privateJwk:await crypto.subtle.exportKey('jwk',pair.privateKey),createdAt:new Date().toISOString()};
 await env.KRAVE_SMM.put('webpush-vapid',JSON.stringify(k));
 return k;
}
async function pushSubs(env){const l=await env.KRAVE_SMM.get('push-subscriptions','json').catch(()=>[])||[];return Array.isArray(l)?l:[];}
async function savePushSubs(env,l){await env.KRAVE_SMM.put('push-subscriptions',JSON.stringify(l.slice(0,500)));}
function validPushSub(s){
 try{
  const u=new URL(String(s?.endpoint||''));
  if(u.protocol!=='https:'||!PUSH_HOSTS.some(r=>r.test(u.hostname)))return null;
  const p=String(s?.keys?.p256dh||''),a=String(s?.keys?.auth||'');
  if(pushBytes(p).length!==65||pushBytes(a).length<16)return null;
  return{endpoint:u.toString(),keys:{p256dh:p,auth:a}};
 }catch{return null;}
}
async function hmac(key,data){const k=await crypto.subtle.importKey('raw',key,{name:'HMAC',hash:'SHA-256'},false,['sign']);return new Uint8Array(await crypto.subtle.sign('HMAC',k,data));}
async function hkdf(salt,ikm,info,len){
 const prk=await hmac(salt,ikm);let out=new Uint8Array(0),prev=new Uint8Array(0);
 for(let i=1;out.length<len;i++){const buf=new Uint8Array(prev.length+info.length+1);buf.set(prev);buf.set(info,prev.length);buf[buf.length-1]=i;prev=await hmac(prk,buf);const next=new Uint8Array(out.length+prev.length);next.set(out);next.set(prev,out.length);out=next;}
 return out.slice(0,len);
}
async function encryptPush(sub,payload){
 const uaPublic=pushBytes(sub.keys.p256dh),auth=pushBytes(sub.keys.auth);
 const eph=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 const asPublic=new Uint8Array(await crypto.subtle.exportKey('raw',eph.publicKey));
 const uaKey=await crypto.subtle.importKey('raw',uaPublic,{name:'ECDH',namedCurve:'P-256'},false,[]);
 const secret=new Uint8Array(await crypto.subtle.deriveBits({name:'ECDH',public:uaKey},eph.privateKey,256));
 const enc=new TextEncoder();
 const info=new Uint8Array([...enc.encode('WebPush: info'),0,...uaPublic,...asPublic]);
 const ikm=await hkdf(auth,secret,info,32);
 const salt=crypto.getRandomValues(new Uint8Array(16));
 const cek=await hkdf(salt,ikm,new Uint8Array([...enc.encode('Content-Encoding: aes128gcm'),0]),16);
 const nonce=await hkdf(salt,ikm,new Uint8Array([...enc.encode('Content-Encoding: nonce'),0]),12);
 const plain=new Uint8Array([...enc.encode(payload),2]);
 const key=await crypto.subtle.importKey('raw',cek,{name:'AES-GCM'},false,['encrypt']);
 const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce},key,plain));
 const body=new Uint8Array(16+4+1+asPublic.length+cipher.length);
 body.set(salt,0);new DataView(body.buffer).setUint32(16,4096);body[20]=asPublic.length;body.set(asPublic,21);body.set(cipher,21+asPublic.length);
 return body;
}
async function vapidJwt(env,endpoint){
 const k=await vapidKeys(env),enc=new TextEncoder();
 const head=pushB64u(enc.encode(JSON.stringify({typ:'JWT',alg:'ES256'})));
 const body=pushB64u(enc.encode(JSON.stringify({aud:new URL(endpoint).origin,exp:Math.floor(Date.now()/1000)+12*3600,sub:'https://kraveai.netlify.app/'})));
 const key=await crypto.subtle.importKey('jwk',k.privateJwk,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
 const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,enc.encode(head+'.'+body));
 return{jwt:head+'.'+body+'.'+pushB64u(sig),publicKey:k.publicKey};
}
async function sendWebPush(env,audiences,n){
 const out={sent:0,failed:0,removed:0,targets:0,silencedAdmin:0};
 if(!env?.KRAVE_SMM)return out;
 try{
  /* Choke point: aunque un caller futuro pase 'admin' de noche o con un
     tipo de rutina v264, aquí se filtra. Los clientes del mismo aviso
     no se tocan. (El agrupado 10 min vive en notifyKrave/pushDecision,
     que es quien tiene la lista de avisos.) */
  const wanted=(audiences||[]).map(String);
  const allowed=wanted.filter(a=>!isAdminAudience(a)||(adminPushAllowed(n)&&!adminQuietHours()));
  out.silencedAdmin=wanted.filter(isAdminAudience).length-allowed.filter(isAdminAudience).length;
  const aud=new Set(allowed);
  const all=await pushSubs(env);
  const targets=all.filter(s=>aud.has(String(s.audience))).slice(0,40);
  out.targets=targets.length;if(!targets.length)return out;
  const payload=JSON.stringify({id:n.id,type:n.type,title:String(n.title||'KraveAI').slice(0,90),body:String(n.body||'').slice(0,220),url:pushUrl(n.type),tag:'krave-'+pushCat(n.type),renotify:pushUrgent(n)});
  const dead=new Set();
  await Promise.all(targets.map(async s=>{
   try{
    const{ jwt,publicKey }=await vapidJwt(env,s.endpoint);
    const r=await fetch(s.endpoint,{method:'POST',headers:{Authorization:`vapid t=${jwt}, k=${publicKey}`,TTL:'86400',Urgency:pushUrgent(n)?'high':'normal','Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream'},body:await encryptPush(s,payload)});
    if(r.ok||r.status===201){out.sent++;}
    else{out.failed++;if(r.status===404||r.status===410)dead.add(s.endpoint);}
   }catch{out.failed++;}
  }));
  if(dead.size){out.removed=dead.size;await savePushSubs(env,all.filter(s=>!dead.has(s.endpoint)));}
 }catch{out.failed++;}
 return out;
}

async function notifyKrave(env,audiences,type,title,body,dedupeKey=null){
 if(!env?.KRAVE_SMM)return null;
 try{
  /* Regla Karmean (v232): cada aviso solo a su dueño (+Admin guardián).
     'Admin' se normaliza a 'admin'; audiencias generales tipo all/todos
     se descartan salvo service_update importante marcado por Admin. */
  const aud=[...new Set((Array.isArray(audiences)?audiences:[audiences]).filter(Boolean).map(a=>String(a)==='Admin'?'admin':String(a)).filter(a=>String(type)==='service_update'||!/^(all|todos|everyone|general|broadcast|\*)$/i.test(a)))].slice(0,500);
  if(!aud.length)return null;
  const list=await env.KRAVE_SMM.get('notifications','json').catch(()=>[])||[];
  if(dedupeKey&&list.some(n=>n.dedupeKey===dedupeKey))return null;
  const n={id:'NTF-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8),audiences:aud,type:String(type||'info'),title:brandText(title||'KraveAI'),body:brandText(body||''),dedupeKey:dedupeKey||null,createdAt:new Date().toISOString()};
  /* Push fuera de la app por destinatario (pushDecision): cliente como
     antes; Admin solo lista blanca v264, agrupado 10 min por tipo y con
     silencio nocturno 21:00-07:00 MX. La campana guarda el aviso igual
     para todos, empuje o no empuje. */
  const decision=pushDecision(list,aud,n);
  if(decision.pushAudiences.length){n.pushAt=new Date().toISOString();n.pushAudiences=decision.pushAudiences;}
  if(decision.adminSilence)n.pushSilenced=decision.adminSilence;
  list.unshift(n);
  await env.KRAVE_SMM.put('notifications',JSON.stringify(list.slice(0,300)));
  if(decision.pushAudiences.length){
   n.push=await sendWebPush(env,decision.pushAudiences,n);
   if(decision.adminSilence)n.push={...n.push,silencedAdmin:1,adminSilence:decision.adminSilence};
  }else if(decision.adminSilence)n.push={sent:0,failed:0,removed:0,targets:0,silencedAdmin:1,adminSilence:decision.adminSilence};
  return n;
 }catch{return null;}
}
const notifyOrder=(env,o,type,title,body,dedupe)=>notifyKrave(env,['admin',o?.username&&o.username!=='Admin'?o.username:null],type,title,body,dedupe);
/* ===== v251 Guardia de reserva =====
   Nunca vender capacidad que no existe: antes de debitar coins se calcula
   el costo operativo REAL (rate USD/1,000 del catálogo × cantidad/1,000,
   × runs si dripfeed), nunca el valor facial de los coins. Se exige
   costo <= saldo operativo - colchón, colchón = máx($0.25, 10% del costo).
   Saldo con caché de 20 s por isolate; tras cada envío aceptado se
   descuenta el costo estimado de la caché para no sobrevender en ráfaga.
   Combos/AutoBoost apartan su costo total (hold) antes de la primera
   parte: otros pedidos ven ese dinero como ya comprometido. Si no se
   puede verificar saldo o costo, no se cobra a ciegas. */
const RESERVE_CUSHION_MIN_USD=0.25,RESERVE_CUSHION_PCT=0.10,RESERVE_BALANCE_CACHE_MS=20000;
let reserveBalanceCache={amount:null,at:0};
const reserveCushionUSD=cost=>Math.max(RESERVE_CUSHION_MIN_USD,Math.round(cost*RESERVE_CUSHION_PCT*1000000)/1000000);
const reserveCostUSD=(svc,quantity,runs=1)=>svc&&Number(svc._rate)>0&&Number(quantity)>0?Math.ceil(Number(svc._rate)*Number(quantity)/1000*Math.max(1,Number(runs)||1)*1000000)/1000000:null;
async function reserveBalanceUSD(env,{force=false}={}){
 if(!force&&reserveBalanceCache.amount!=null&&Date.now()-reserveBalanceCache.at<RESERVE_BALANCE_CACHE_MS)return reserveBalanceCache.amount;
 const bal=await provider(env,'balance',{});
 const amount=Number(bal?.balance);
 if(!Number.isFinite(amount))throw Object.assign(new Error('saldo no verificable'),{status:503});
 reserveBalanceCache={amount,at:Date.now()};
 return amount;
}
function reserveSpendCached(costUSD){if(reserveBalanceCache.amount!=null)reserveBalanceCache.amount=Math.max(0,Math.round((reserveBalanceCache.amount-costUSD)*1000000)/1000000);}
async function reserveHolds(env){
 try{const list=await env.KRAVE_SMM.get('reserve-holds','json')||[];const now=Date.now();return Array.isArray(list)?list.filter(h=>h&&Date.parse(h.expiresAt||0)>now):[];}catch{return[];}
}
async function saveReserveHolds(env,list){try{await env.KRAVE_SMM.put('reserve-holds',JSON.stringify(list.slice(-100)));}catch{}}
const reserveHoldRemaining=h=>(h.parts||[]).filter(x=>!x.sent).reduce((a,x)=>a+Number(x.costUSD||0),0);
async function reserveCheck(env,items,{username=null,adminView=false,holdId=null,label=null,notify=true}={}){
 const parts=(items||[]).map(it=>({service:it.svc?.id||it.service||null,name:brandText(it.svc?.name||it.name||'Servicio KraveAI'),quantity:Number(it.quantity||0),costUSD:it.costUSD!=null?Number(it.costUSD):reserveCostUSD(it.svc,it.quantity,it.runs)}));
 const totalCostUSD=Math.round(parts.reduce((a,x)=>a+(x.costUSD||0),0)*1000000)/1000000;
 const describe=parts.map(x=>`#${x.service} ${x.name} ×${x.quantity.toLocaleString('es-MX')}`).join(' + ');
 const block=async(reason,balanceUSD,availableUSD)=>{
  if(notify)await notifyKrave(env,['admin'],'balance_low','🛑 Guardia de reserva: pedido en pausa',
   `${label||describe}${username?' · @'+username:''} · costo estimado $${totalCostUSD.toFixed(4)} USD · saldo operativo ${balanceUSD==null?'no verificable':'$'+balanceUSD.toFixed(2)+' USD'}${availableUSD!=null?' · disponible con colchón $'+availableUSD.toFixed(2)+' USD':''}. No se debitaron coins ni se envió nada.`,
   'reserve-block:'+(parts[0]?.service||'x')+':'+new Date().toISOString().slice(0,13)).catch(()=>null);
  const msg=adminView
   ?`Saldo operativo insuficiente: hay ${balanceUSD==null?'saldo no verificable':'$'+balanceUSD.toFixed(2)+' USD'} y esto cuesta aprox. $${totalCostUSD.toFixed(4)} USD${availableUSD!=null?' (disponible con colchón $'+availableUSD.toFixed(2)+')':''}. No se debitaron coins ni se envió nada.`
   :'Servicio en pausa temporal, inténtalo más tarde. No se descontó ningún coin.';
  throw Object.assign(new Error(msg),{status:409,reservePaused:true,reason,estimatedCostUSD:totalCostUSD,providerBalanceUSD:balanceUSD,availableUSD,cushionUSD:reserveCushionUSD(totalCostUSD)});
 };
 if(!parts.length||parts.some(x=>!(x.costUSD>0)||!(x.quantity>0)))return block('costo_no_verificable',null,null);
 let balanceUSD;
 try{balanceUSD=await reserveBalanceUSD(env);}catch{return block('saldo_no_verificable',null,null);}
 const holds=await reserveHolds(env);
 const heldUSD=holds.filter(h=>h.id!==holdId).reduce((a,h)=>a+reserveHoldRemaining(h),0);
 const cushionUSD=reserveCushionUSD(totalCostUSD);
 const availableUSD=Math.round((balanceUSD-heldUSD-cushionUSD)*1000000)/1000000;
 if(totalCostUSD>availableUSD+1e-9)return block('saldo_insuficiente',balanceUSD,availableUSD);
 return{ok:true,totalCostUSD,balanceUSD,heldUSD,cushionUSD,availableUSD,parts};
}
async function reserveCreateHold(env,items,{username,ttlMs=15*60000,label=null}={}){
 const check=await reserveCheck(env,items,{username,label});
 const hold={id:crypto.randomUUID(),username:username||null,label:label||null,totalCostUSD:check.totalCostUSD,
  parts:check.parts.map(x=>({...x,sent:false})),createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+ttlMs).toISOString()};
 const holds=await reserveHolds(env);holds.push(hold);await saveReserveHolds(env,holds);
 return{hold,check};
}
async function reserveConsumeHold(env,holdId,service,quantity){
 if(!holdId)return;
 const holds=await reserveHolds(env);const hold=holds.find(h=>h.id===holdId);if(!hold)return;
 const part=(hold.parts||[]).find(x=>!x.sent&&Number(x.service)===Number(service)&&Number(x.quantity)===Number(quantity));
 if(part){part.sent=true;part.sentAt=new Date().toISOString();}
 await saveReserveHolds(env,holds.filter(h=>reserveHoldRemaining(h)>0));
}
/* Costo REAL del Pequeño IG por variante: foto y video usan servicios
   distintos (hoy likes foto #2044 rate $2.20/1,000 vs likes video #10548
   rate $0.2231/1,000), así que NO se mezclan en un solo número: el
   semáforo muestra costo y cobertura de cada uno con su propio colchón. */
async function reserveComboSmallCostsUSD(env){
 const prep=await preparedCatalog(env);const out={video:null,foto:null,breakdown:{video:[],foto:[]}};
 for(const kind of['video','foto']){
  const plan=await abComboPlan(env,5000,kind).catch(()=>null);if(!plan?.rows?.length)continue;
  let cost=0,ok=true;const parts=[];
  for(const r of plan.rows){const svc=prep.byId.get(Number(r.service));const c=reserveCostUSD(svc,r.qty);if(!(c>0)){ok=false;break;}cost+=c;parts.push({type:r.type,service:r.service,quantity:r.qty,rateUSD:Number(svc._rate),costUSD:c});}
  if(ok){out[kind]=Math.round(cost*1000000)/1000000;out.breakdown[kind]=parts;}
 }
 return out;
}
async function reserveComboSmallCostUSD(env){
 const costs=await reserveComboSmallCostsUSD(env);
 const vals=[costs.video,costs.foto].filter(v=>v!=null);
 return vals.length?Math.max(...vals):null;
}
async function adminReserveStatus(env){
 const [balanceUSD,comboCosts,holds]=await Promise.all([
  reserveBalanceUSD(env).catch(()=>null),reserveComboSmallCostsUSD(env).catch(()=>({video:null,foto:null,breakdown:{video:[],foto:[]}})),reserveHolds(env)]);
 const idx=await env.KRAVE_SMM.get('users-index','json').catch(()=>[])||[];
 const names=(Array.isArray(idx)?idx:[]).slice(0,500);
 const walletRows=await storeGetManyAll(env,names.map(n=>'wallet:'+n)).catch(()=>new Map());
 let coinsInCirculation=0,clients=0;
 for(const name of names){const w=await walletFromRaw(env,name,walletRows.get('wallet:'+name)||null).catch(()=>null);if(w){clients++;coinsInCirculation+=centsCoins(w.balanceCents);}}
 coinsInCirculation=Math.round(coinsInCirculation*100)/100;
 const heldUSD=Math.round(holds.reduce((a,h)=>a+reserveHoldRemaining(h),0)*1000000)/1000000;
 const cover=costUSD=>{
  if(balanceUSD==null||!(costUSD>0))return{cushionUSD:null,availableUSD:null,covered:null};
  const cushionUSD=reserveCushionUSD(costUSD);
  const availableUSD=Math.round((balanceUSD-heldUSD-cushionUSD)*1000000)/1000000;
  return{cushionUSD,availableUSD,covered:Math.max(0,Math.floor(availableUSD/costUSD))};
 };
 const video=cover(comboCosts.video),foto=cover(comboCosts.foto);
 const worstCostUSD=[comboCosts.video,comboCosts.foto].filter(v=>v!=null).length?Math.max(...[comboCosts.video,comboCosts.foto].filter(v=>v!=null)):null;
 const worstCovered=[video.covered,foto.covered].filter(v=>v!=null).length?Math.min(...[video.covered,foto.covered].filter(v=>v!=null)):null;
 const level=balanceUSD==null?'rojo':(balanceUSD<10||(worstCovered!=null&&worstCovered<2))?'rojo':(balanceUSD<25||(worstCovered!=null&&worstCovered<5))?'amarillo':'verde';
 return{ok:true,balanceUSD,heldUSD,coinsInCirculation,clients,level,
  comboSmallVideoCostUSD:comboCosts.video,comboSmallPhotoCostUSD:comboCosts.foto,
  combosCoveredVideo:video.covered,combosCoveredPhoto:foto.covered,
  availableVideoUSD:video.availableUSD,availablePhotoUSD:foto.availableUSD,
  comboSmallBreakdown:comboCosts.breakdown,
  /* Compatibilidad: campos viejos = variante más cara (foto hoy). */
  comboSmallCostUSD:worstCostUSD,combosCovered:worstCovered,
  cushionUSD:worstCostUSD!=null?reserveCushionUSD(worstCostUSD):RESERVE_CUSHION_MIN_USD,
  availableUSD:balanceUSD==null?null:Math.round((balanceUSD-heldUSD-(worstCostUSD!=null?reserveCushionUSD(worstCostUSD):RESERVE_CUSHION_MIN_USD))*1000000)/1000000,
  rule:'Costo real hoy por variante (foto y video usan servicios distintos). Rojo: saldo < $10 o cubre < 2 Pequeños de la variante cara · Amarillo: saldo < $25 o cubre < 5 · Verde: lo demás. Colchón por pedido: máx($0.25, 10% del costo).',
  checkedAt:new Date().toISOString()};
}


/* ===== Soporte Kravion: guardián 24/7 dentro de KraveAI =====
   El cliente escribe su problema en el chat de la app; Kravion analiza
   con datos reales (pedidos, incidencias, recargas, saldo), resuelve lo
   que puede solo (revisar estado, crear incidencia, pedir reposición,
   encolar ticket de rapidez) y avisa a Admin de todo. Reglas duras:
   nunca regala coins, nunca acredita pagos, nunca inventa estados,
   nunca menciona datos internos: todo se dice como KraveAI. */
async function supportThread(env,username){
 const t=await env.KRAVE_SMM.get('support:'+username,'json').catch(()=>null);
 return t&&Array.isArray(t.messages)?t:{username,messages:[],updatedAt:null,open:true};
}
async function saveSupportThread(env,t){
 t.messages=(t.messages||[]).slice(-60);t.updatedAt=new Date().toISOString();
 await env.KRAVE_SMM.put('support:'+t.username,JSON.stringify(t));
 const idx=await env.KRAVE_SMM.get('support-index','json').catch(()=>[])||[];
 if(!idx.includes(t.username)){idx.unshift(t.username);await env.KRAVE_SMM.put('support-index',JSON.stringify(idx.slice(0,200)));}
 return t;
}
function supportOrderLine(o){
 const p=orderProgress(o);const st=String(o.providerStatus||o.status||'');
 const estado=/completed/i.test(st)?'completado ✅':/partial/i.test(st)?'entrega parcial ◐':/cancel|refund/i.test(st)?'cancelado 🚫':/in progress|processing/i.test(st)?'en proceso ⏳':'en cola ⏳';
 const entregado=p.delivered==null?'consultando…':Number(p.delivered).toLocaleString('es-MX');
 return `• ${brandText(o.serviceName||'Pedido KraveAI')} · ${Number(o.quantity||0).toLocaleString('es-MX')} · entregado ${entregado} · ${estado}`;
}
/* ===== Kravion agente: herramientas internas seguras =====
   No es un chatbot con acceso libre: es un orquestador cerrado.
   Diagnóstico -> herramienta permitida -> verificación -> respuesta.
   Solo existen las herramientas registradas abajo; no hay shell, archivos,
   borrado, configuración, contraseñas, crédito de coins ni aprobación de
   pagos. Cada corrida deja auditoría y una regla aprendida reutilizable. */
const KRAVION_TOOLS={
 'account.snapshot':{risk:'read',label:'Revisé tu cuenta'},
 'orders.list':{risk:'read',label:'Revisé tus pedidos'},
 'order.refresh':{risk:'repair',label:'Consulté el estado en vivo'},
 'incidents.list':{risk:'read',label:'Revisé incidencias'},
 'incident.repair':{risk:'repair',label:'Pedí la reparación segura'},
 'ticket.queue_check':{risk:'read',label:'Verifiqué la cola de rapidez'},
 'recharge.status':{risk:'read',label:'Revisé tu recarga'},
 'wallet.balance':{risk:'read',label:'Revisé tu saldo'},
 'catalog.search':{risk:'read',label:'Busqué en el catálogo en coins'},
 'system.health':{risk:'read',label:'Revisé la salud de KraveAI'},
 'catalog.refresh':{risk:'repair',label:'Renové el catálogo interno',adminOnly:true},
 'case.escalate':{risk:'repair',label:'Dejé el caso a Karmean'},
 'policy.blocked':{risk:'blocked',label:'Bloqueé una acción no permitida'}
};
const KRAVION_BLOCKED={
 'coins.gift':'regalar o acreditar coins','payment.approve':'aprobar pagos','account.password_change':'cambiar contraseñas',
 'data.delete':'borrar datos','system.shell':'ejecutar comandos','system.files':'leer o escribir archivos',
 'system.config':'cambiar configuración','account.other_user':'ver datos de otro cliente','internal.cost':'ver costos internos'
};
function kravionPolicy(tool,account,admin,args={}){
 if(KRAVION_BLOCKED[tool])return{decision:'confirm',reason:`${KRAVION_BLOCKED[tool]} requiere a Karmean`};
 const def=KRAVION_TOOLS[tool];
 if(!def)return{decision:'block',reason:'herramienta no registrada'};
 if(def.adminOnly&&!admin)return{decision:'confirm',reason:'esa reparación requiere a Karmean'};
 if(args.username&&normUsername(args.username)!==normUsername(account.username)&&!admin)return{decision:'block',reason:'solo puedo revisar tu propia cuenta'};
 if(args.shell||args.path||args.command||args.delete||args.password)return{decision:'block',reason:'argumento fuera del agente seguro'};
 return{decision:'allow',reason:def.risk==='read'?'lectura propia permitida':'reparación segura registrada'};
}
const agentNum=v=>Number(v||0).toLocaleString('es-MX');
function agentOrderSummary(o){
 const p=orderProgress(o);
 return{id:o.id,serviceName:brandText(o.serviceName||'Pedido KraveAI'),network:o.network||'',type:o.type||'',quantity:Number(o.quantity||0),delivered:p.delivered,percent:p.percent,status:String(o.providerStatus||o.status||''),coinsCharged:o.coinsCharged??null,coinsRefunded:o.coinsRefunded??null,lastCheckedAt:o.lastCheckedAt||null,monitorErrors:Number(o.monitorErrors||0),openIncidents:(o.incidents||[]).filter(i=>i.status!=='resolved').length};
}
async function agentOwnOrders(env,account,admin){
 const all=await listOrders(env);
 return admin?all:all.filter(o=>o.username===account.username);
}
async function agentTool(env,account,admin,tool,args,run){
 const policy=kravionPolicy(tool,account,admin,args);
 if(policy.decision!=='allow')return{ok:false,blocked:true,decision:policy.decision,reason:policy.reason};
 if(tool==='account.snapshot'){
  const orders=await agentOwnOrders(env,account,admin);
  const wallet=admin?null:await getWallet(env,account.username);
  const recharges=admin?[]:await listRecharges(env,account.username).catch(()=>[]);
  return{ok:true,username:account.username,active:account.active!==false,coins:wallet?centsCoins(wallet.balanceCents):null,orders:orders.length,activeOrders:orders.filter(o=>/pending|processing|progress/i.test(o.providerStatus||o.status||'')).length,openIncidents:orders.flatMap(o=>o.incidents||[]).filter(i=>i.status!=='resolved').length,pendingRecharges:recharges.filter(r=>['pending','created','receipt_uploaded'].includes(r.status)).length};
 }
 if(tool==='orders.list'){
  const orders=await agentOwnOrders(env,account,admin);
  return{ok:true,total:orders.length,orders:orders.slice(0,admin?12:6).map(agentOrderSummary),openIncidents:orders.flatMap(o=>o.incidents||[]).filter(i=>i.status!=='resolved').length};
 }
 if(tool==='order.refresh'){
  const orders=(await agentOwnOrders(env,account,admin)).filter(o=>o.providerOrder&&!o.ownService).slice(0,admin?8:5);
  for(const o of orders)await refreshOrder(env,o).catch(()=>o);
  const fresh=await agentOwnOrders(env,account,admin);
  return{ok:true,refreshed:orders.length,orders:fresh.slice(0,admin?12:6).map(agentOrderSummary),monitorErrors:fresh.reduce((n,o)=>n+Number(o.monitorErrors||0),0)};
 }
 if(tool==='incidents.list'||tool==='ticket.queue_check'){
  const orders=await agentOwnOrders(env,account,admin);
  const incidents=allPublicIncidents(orders,admin).filter(i=>i.status!=='resolved');
  return{ok:true,open:incidents.length,incidents:incidents.slice(0,12).map(i=>({type:i.type,label:i.label,status:i.status,detail:i.detail,actionLabel:i.actionLabel,ticketPending:!!i.ticketPending,ticketSent:!!i.ticketSent,orderId:i.orderId})),ticketPending:incidents.filter(i=>i.ticketPending).length,ticketSent:incidents.filter(i=>i.ticketSent).length,refillInProgress:orders.flatMap(o=>o.incidents||[]).filter(i=>i.refillId&&i.status!=='resolved').length,repairable:orders.some(o=>o.serviceRefill&&(o.incidents||[]).some(i=>i.status!=='resolved'&&!i.refillId&&['drop','partial','refill'].includes(i.type)))};
 }
 if(tool==='incident.repair'){
  const orders=await agentOwnOrders(env,account,admin);let attempted=0,accepted=0;
  for(const o of orders){
   let changed=false;
   for(const inc of (o.incidents||[])){
    if(inc.status==='resolved'||inc.refillId||!['drop','partial','refill'].includes(inc.type)||!o.serviceRefill)continue;
    attempted++;await requestAutoRefill(env,o,inc,'drop',24*3600000);changed=true;if(inc.refillId)accepted++;
   }
   if(changed)await saveOrder(env,o);
  }
  return{ok:true,attempted,accepted,note:attempted?(accepted?'reposición aceptada':'revisión registrada; se reintenta sola'):'no había reposición segura pendiente'};
 }
 if(tool==='recharge.status'){
  if(admin)return{ok:true,admin:true,note:'las aprobaciones de pago quedan para Karmean'};
  const recs=await listRecharges(env,account.username).catch(()=>[]);const last=recs[0]||null;
  return{ok:true,total:recs.length,last:last?{status:last.status,coins:correspondingCoins(last),hasReceipt:!!last.receipt,createdAt:last.createdAt||null,expiresAt:last.expiresAt||null}:null};
 }
 if(tool==='wallet.balance'){
  if(admin)return{ok:true,admin:true,coins:null};
  const w=await getWallet(env,account.username);
  return{ok:true,coins:centsCoins(w.balanceCents),transactions:(w.transactions||[]).slice(0,5).map(t=>({type:t.type,coins:centsCoins(t.amountCents),createdAt:t.createdAt}))};
 }
 if(tool==='catalog.search'){
  const state=await env.KRAVE_SMM.get(UPDATES_KEY,'json').catch(()=>null);
  const rows=Object.entries(state?.services||{}).map(([id,r])=>({id:Number(id),coins:r[0],name:r[1],network:r[2],type:r[3],min:r[4],max:r[5],refill:!!r[6]})).filter(r=>r.coins!=null);
  let found=rows.filter(r=>(!args.network||r.network===args.network)&&(!args.type||r.type===args.type));
  if(args.term)found=found.filter(r=>norm(r.name).includes(norm(args.term)));
  found.sort((a,b)=>a.coins-b.coins);
  return{ok:true,checkedAt:state?.checkedAt||null,total:state?.total||rows.length,results:found.slice(0,3)};
 }
 if(tool==='system.health'){
  const [state,clients,orders]=await Promise.all([
   env.KRAVE_SMM.get(UPDATES_KEY,'json').catch(()=>null),
   clientsSnapshotStored(env).catch(()=>null),
   agentOwnOrders(env,account,admin)
  ]);
  const catalogAgeMs=state?.checkedAt?Date.now()-Date.parse(state.checkedAt):null;
  const clientsAgeMs=clients?.checkedAt?Date.now()-Date.parse(clients.checkedAt):null;
  return{ok:true,catalogTotal:state?.total||0,catalogCheckedAt:state?.checkedAt||null,catalogAgeMins:catalogAgeMs==null?null:Math.round(catalogAgeMs/60000),catalogStale:catalogAgeMs==null||catalogAgeMs>30*60000,clientsTotal:clients?.total||0,clientsUpdated:clients?.updated??null,clientsCheckedAt:clients?.checkedAt||null,clientsAgeMins:clientsAgeMs==null?null:Math.round(clientsAgeMs/60000),clientsStale:clientsAgeMs==null||clientsAgeMs>2*3600000,orders:orders.length,openIncidents:orders.flatMap(o=>o.incidents||[]).filter(i=>i.status!=='resolved').length,monitorErrors:orders.reduce((n,o)=>n+Number(o.monitorErrors||0),0)};
 }
 if(tool==='catalog.refresh'){
  const state=await catalogUpdates(env,false);
  return{ok:true,checkedAt:state.checkedAt,total:state.total};
 }
 if(tool==='case.escalate'){
  const summary=brandText(String(args.summary||'Caso de soporte').slice(0,300));
  await env.KRAVE_SMM.put('support-case:'+run.id,JSON.stringify({id:run.id,username:account.username,level:run.level||null,intent:run.intent,summary,status:'needs_karmean',createdAt:new Date().toISOString()}),{expirationTtl:60*60*24*90});
  await notifyKrave(env,['admin'],'support_escalation','🛡️ Kravion dejó un caso a Karmean',`${run.level&&run.level.rank>0?'◆ '+run.level.name+' VIP · prioridad '+run.level.priority+' · ':''}@${account.username}: ${summary}`,'support-case:'+run.id);
  return{ok:true,escalated:true,summary};
 }
 if(tool==='policy.blocked')return{ok:false,blocked:true,decision:'block',reason:args.reason||'acción fuera del agente seguro'};
 return{ok:false,blocked:true,decision:'block',reason:'herramienta no registrada'};
}
function kravionIntent(text){
 const t=norm(text);
 if(/(gratis|regal|free|sin pagar|de favor|prestame)/.test(t)&&/(coin|moneda|saldo|seguidor|like|vista)/.test(t))return'blocked_free';
 if(/(shell|comando|terminal|archivo|borra|borrar|elimina|configuracion|contrasena de otro|cuenta de otro|costo interno|cuanto te cuesta|saldo interno)/.test(t))return'blocked_unsafe';
 if(/(aprueba mi pago|acredita|acreditame|ponme coins|dame coins|cambia mi contrasena|restablece mi contrasena)/.test(t))return'needs_karmean';
 if(/(pedido|orden|no llega|no ha llegado|tarda|tardando|lento|detenido|no avanza|bajaron|bajo|cayeron|caida|refill|reposicion|faltan|incompleto|parcial)/.test(t))return'order';
 if(/(recarga|pago|pague|comprobante|transferencia|binance|deposito)/.test(t))return'recharge';
 if(/(no puedo entrar|no entra|contrasena|clave|login|sesion|usuario)/.test(t))return'login';
 if(/(sistema|app falla|no carga|no conecta|conexion|error|catalogo|actualizaciones|clientes no|instagram no|tiktok no|youtube no)/.test(t))return'system';
 if(/(precio|cuanto cuesta|cuesta|vale|servicio|seguidores|likes|vistas|comentarios|guardados|compartidos)/.test(t))return'catalog';
 if(/(saldo|coins|cuanto tengo)/.test(t))return'balance';
 return'general';
}
function kravionCatalogArgs(text){
 const t=norm(text);
 const network=/instagram|\big\b/.test(t)?'instagram':/tiktok/.test(t)?'tiktok':/youtube/.test(t)?'youtube':/facebook/.test(t)?'facebook':/threads/.test(t)?'threads':/spotify/.test(t)?'spotify':null;
 const type=/seguidor|followers/.test(t)?'followers':/like|me gusta/.test(t)?'likes':/vista|views/.test(t)?'views':/comentario|comments/.test(t)?'comments':/guardado|saves/.test(t)?'saves':/compartido|shares/.test(t)?'shares':null;
 return{network,type};
}
async function kravionSaveAudit(env,run){
 try{
  await env.KRAVE_SMM.put('support-agent-run:'+run.id,JSON.stringify(run),{expirationTtl:60*60*24*180});
  const idx=await env.KRAVE_SMM.get('support-agent-index','json').catch(()=>[])||[];
  if(!idx.includes(run.id)){idx.unshift(run.id);await env.KRAVE_SMM.put('support-agent-index',JSON.stringify(idx.slice(0,300)));}
 }catch{}
}
async function kravionLearn(env,run,signature){
 try{
  const rules=await env.KRAVE_SMM.get('support-agent-rules','json').catch(()=>({}))||{};
  const key=run.intent+':'+signature;
  const prev=rules[key]||{successes:0,failures:0,sequence:[]};
  const good=['resolved','in_progress','answered'].includes(run.outcome);
  rules[key]={sequence:run.steps.filter(s=>s.status==='ok').map(s=>s.tool),successes:Number(prev.successes||0)+(good?1:0),failures:Number(prev.failures||0)+(good?0:1),lastOutcome:run.outcome,lastRunId:run.id,updatedAt:new Date().toISOString()};
  await env.KRAVE_SMM.put('support-agent-rules',JSON.stringify(rules));
  return rules[key];
 }catch{return null;}
}
async function kravionAgentData(env){
 const idx=await env.KRAVE_SMM.get('support-agent-index','json').catch(()=>[])||[];
 const runIds=(Array.isArray(idx)?idx:[]).slice(0,50);
 const runRows=await storeGetManyAll(env,runIds.map(id=>'support-agent-run:'+id));
 const runs=[];
 for(const id of runIds){const r=runRows.get('support-agent-run:'+id);if(r)runs.push(r);}
 const rules=await env.KRAVE_SMM.get('support-agent-rules','json').catch(()=>({}))||{};
 return{ok:true,tools:Object.entries(KRAVION_TOOLS).map(([name,d])=>({name,risk:d.risk,label:d.label,adminOnly:!!d.adminOnly})),blocked:Object.entries(KRAVION_BLOCKED).map(([name,reason])=>({name,reason})),rules:Object.entries(rules).map(([key,r])=>({key,...r})).sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||''))).slice(0,50),runs};
}
async function supportResolve(env,account,text,admin=false){
 const name=account.name||account.username;
 const intent=kravionIntent(text);
 const level=admin?null:(await ensureWalletLevel(env,account.username).catch(()=>({level:null}))).level;
 const run={id:'KAG-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8),username:account.username,admin:!!admin,level,intent,request:brandText(String(text).slice(0,300)),steps:[],outcome:'answered',createdAt:new Date().toISOString()};
 const obs={};const seen={};
 const rules=await env.KRAVE_SMM.get('support-agent-rules','json').catch(()=>({}))||{};
 const learned=Object.entries(rules).filter(([k,r])=>k.startsWith(run.intent+':')&&Array.isArray(r.sequence)&&r.sequence.length&&Number(r.successes||0)>=2).sort((a,b)=>Number(b[1].successes||0)-Number(a[1].successes||0))[0]?.[1]||null;
 let queue=[];
 if(intent==='order')queue=[{tool:'orders.list'}];
 else if(intent==='recharge')queue=[{tool:'recharge.status'}];
 else if(intent==='login')queue=[{tool:'account.snapshot'}];
 else if(intent==='balance')queue=[{tool:'wallet.balance'}];
 else if(intent==='catalog')queue=[{tool:'catalog.search',args:kravionCatalogArgs(text)}];
 else if(intent==='system')queue=[{tool:'system.health'}];
 else if(intent==='blocked_free')queue=[{tool:'policy.blocked',args:{reason:'coins o servicios gratis están bloqueados'}}];
 else if(intent==='blocked_unsafe')queue=[{tool:'policy.blocked',args:{reason:'shell, archivos, borrado, configuración y datos ajenos están fuera del agente'}}];
 else if(intent==='needs_karmean')queue=[{tool:'account.snapshot'}];
 else queue=[{tool:'account.snapshot'}];
 if(learned&&!intent.startsWith('blocked'))queue=[...learned.sequence.map(tool=>({tool,args:tool==='catalog.search'?kravionCatalogArgs(text):{}})),...queue].filter((x,i,a)=>a.findIndex(y=>y.tool===x.tool)===i);
 while(queue.length&&run.steps.length<8){
  const call=queue.shift();const tool=call.tool;
  seen[tool]=Number(seen[tool]||0)+1;if(seen[tool]>2)continue;
  const started=Date.now();let result;
  try{result=await agentTool(env,account,admin,tool,call.args||{},run);}
  catch(e){result={ok:false,error:brandText(e.message||'la herramienta falló')};}
  obs[tool]=result;
  run.steps.push({tool,label:KRAVION_TOOLS[tool]?.label||tool,risk:KRAVION_TOOLS[tool]?.risk||'blocked',status:result.blocked?'blocked':result.ok?'ok':'error',decision:result.decision||'allow',reason:result.reason||result.error||null,ms:Date.now()-started,at:new Date().toISOString()});
  const add=(next,args={})=>{if(!queue.some(q=>q.tool===next)&&Number(seen[next]||0)<2)queue.push({tool:next,args});};
  if(intent==='order'){
   if(tool==='orders.list'&&result.total)add('order.refresh');
   if(tool==='orders.list'&&!result.total)add('incidents.list');
   if(tool==='order.refresh')add('incidents.list');
   if(tool==='incidents.list'&&result.repairable&&seen[tool]===1)add('incident.repair');
   else if(tool==='incidents.list'&&(result.ticketPending||result.ticketSent))add('ticket.queue_check');
   if(tool==='incident.repair')add('incidents.list');
  }else if(intent==='recharge'){
   if(tool==='recharge.status'&&!seen['wallet.balance'])add('wallet.balance');
   if(tool==='wallet.balance'&&!seen['case.escalate']&&obs['recharge.status']?.last?.status==='receipt_uploaded')add('case.escalate',{summary:'Comprobante esperando aprobación de Karmean'});
   if(tool==='case.escalate')add('recharge.status');
  }else if(intent==='login'){
   if(tool==='account.snapshot')add('case.escalate',{summary:'Cliente no puede entrar; posible nueva clave de Karmean'});
  }else if(intent==='needs_karmean'){
   if(tool==='account.snapshot')add('case.escalate',{summary:'Acción de dinero o contraseña que solo Karmean puede aprobar'});
  }else if(intent==='system'){
   if(tool==='system.health'&&(result.catalogStale||result.clientsStale||result.monitorErrors>0)){
    if(admin&&result.catalogStale&&!seen['catalog.refresh'])add('catalog.refresh');else if(!seen['case.escalate'])add('case.escalate',{summary:'Diagnóstico de sistema con dato atrasado o errores de monitoreo'});
   }
   if(tool==='catalog.refresh'||tool==='case.escalate')add('system.health');
  }else if(intent==='general'){
   if(tool==='account.snapshot'&&result.openIncidents)add('incidents.list');
  }
 }
 let reply='',signature='answered',escalate=false;
 if(intent==='blocked_free'){
  run.outcome='blocked';signature='free_request';
  reply=`Entiendo que quieres crecer, ${name}, pero mi motor de políticas bloquea regalar coins o servicios: en KraveAI todo se paga con coins. Sí puedo buscarte el servicio más barato y rápido en coins o guiarte para recargar desde ${agentNum(level?.minRecharge||10000)} coins.`;
 }else if(intent==='blocked_unsafe'){
  run.outcome='blocked';signature='unsafe_request';
  reply=`Eso no lo puedo ejecutar, ${name}: Kravion no tiene shell, archivos, borrado, configuración ni acceso a cuentas ajenas. Solo uso herramientas internas registradas sobre tu propia cuenta, con auditoría. Si es un problema de KraveAI, dime el pedido, la recarga o la pantalla y lo diagnostico con esas herramientas.`;
 }else if(intent==='order'){
  const orders=obs['order.refresh']?.orders||obs['orders.list']?.orders||[];
  const inc=obs['incidents.list']||{};const repair=obs['incident.repair'];
  if(!orders.length){run.outcome='answered';signature='no_orders';reply=`Revisé tu cuenta con mis herramientas, ${name}, y todavía no tienes pedidos. Cuando hagas el primero lo vigilo solo: si tarda, creo la incidencia; si baja y tiene reposición, la pido automáticamente.`;}
  else{
   signature=inc.open?(inc.ticketSent?'open_ticket_sent':inc.ticketPending?'open_ticket_pending':inc.refillInProgress?'refill_in_progress':'open_incident'):'no_incident';
   run.outcome=inc.open?'in_progress':'resolved';
   reply=`Ya ejecuté el diagnóstico en vivo, ${name}:\n${orders.slice(0,5).map(o=>`• ${o.serviceName} · ${agentNum(o.quantity)} · entregado ${o.delivered==null?'consultando…':agentNum(o.delivered)} · ${/completed/i.test(o.status)?'completado ✅':/partial/i.test(o.status)?'parcial ◐':/cancel|refund/i.test(o.status)?'cancelado 🚫':'en proceso ⏳'}`).join('\n')}`;
   if(repair?.accepted)reply+=`\n\n🔁 Verifiqué después de actuar: la reposición quedó pedida y la sigo automáticamente.`;
   else if(inc.refillInProgress)reply+=`\n\n🔁 La reposición ya está en curso y verificada en el seguimiento.`;
   else if(inc.ticketSent)reply+=`\n\n🎫 El ticket de rapidez ya está enviado y sigo vigilando la respuesta.`;
   else if(inc.ticketPending)reply+=`\n\n⚠️ La incidencia quedó creada y en cola automática de rapidez; no tienes que reclamar otra vez.`;
   else if(inc.open)reply+=`\n\n⚠️ Hay ${inc.open} incidencia(s) abierta(s) bajo vigilancia automática cada 2 minutos.`;
   else reply+=`\n\n🛡️ Verificación final: no hay incidencias abiertas ahora. Sigo vigilando cada 2 minutos.`;
  }
 }else if(intent==='recharge'){
  const last=obs['recharge.status']?.last;const coins=obs['wallet.balance']?.coins;
  if(last?.status==='receipt_uploaded'){run.outcome='needs_karmean';signature='receipt_uploaded';escalate=true;reply=`Revisé tu recarga y tu saldo, ${name}: el comprobante ya llegó ✅ y espera aprobación de Karmean. Mi política me bloquea acreditar pagos, así que dejé el caso marcado para él. Al aprobarse, tus ${agentNum(last.coins)} coins se acreditan solos.`;}
  else if(last?.status==='approved'){run.outcome='resolved';signature='approved';reply=`Verifiqué tu recarga, ${name}: ya está aprobada ✅. Tu saldo actual es ${agentNum(coins)} coins.`;}
  else if(last){run.outcome='in_progress';signature=last.status||'pending';reply=`Revisé tu recarga, ${name}: está en estado ${last.status} y tu saldo es ${agentNum(coins)} coins. Si aún no subes comprobante, entra a Mis coins → Recargar, paga exactamente el monto con tu código como concepto y sube la foto.`;}
  else{run.outcome='answered';signature='no_recharge';reply=`No veo recargas en tu cuenta, ${name}. Tu saldo es ${agentNum(coins)} coins. Para recargar: Mis coins → Recargar, desde ${agentNum(level?.minRecharge||10000)} coins, paga exactamente el monto con el código como concepto y sube el comprobante.`;}
 }else if(intent==='login'){
  run.outcome='needs_karmean';signature='login_help';escalate=true;
  reply=`Revisé que tu cuenta existe y dejé el caso a Karmean, ${name}. Prueba así: cierra la app, ábrela, toca «Mi cuenta», escribe tu usuario sin @ y la contraseña sin espacios al pegar. Yo no puedo cambiar contraseñas; si sigue rechazándola, Karmean debe ponerte una nueva.`;
 }else if(intent==='needs_karmean'){
  run.outcome='needs_karmean';signature='approval_required';escalate=true;
  reply=`Revisé tu cuenta y dejé el caso a Karmean, ${name}. Esa acción toca dinero o contraseña y mi motor de políticas exige su aprobación; Kravion no la ejecuta solo.`;
 }else if(intent==='balance'){
  run.outcome='answered';signature='balance';
  reply=admin?`Estás en Admin, ${name}; el saldo de coins es por cliente.`:`Tu saldo verificado es ${agentNum(obs['wallet.balance']?.coins)} coins, ${name} 🪙.`;
 }else if(intent==='catalog'){
  const found=obs['catalog.search']?.results||[];run.outcome='answered';signature=found.length?'catalog_results':'catalog_empty';
  reply=found.length?`Busqué en el catálogo real en coins, ${name}. Opciones desde:\n${found.map(r=>`• ${brandText(r.name)} · 🪙 ${agentNum(r.coins)} coins / 1,000 · mínimo ${agentNum(r.min)}${r.refill?' · con reposición':''}`).join('\n')}\nEl recomendado de la app ya viene marcado como barato y muy rápido.`:`Revisé el catálogo, ${name}, pero no encontré una opción exacta con esas palabras. Dime red y tipo —por ejemplo, Instagram seguidores— y vuelvo a buscar con la herramienta.`;
 }else if(intent==='system'){
  const h=obs['system.health']||{};const stale=h.catalogStale||h.clientsStale;
  run.outcome=stale||h.monitorErrors?'in_progress':'resolved';signature=stale?'stale_data':h.monitorErrors?'monitor_errors':'healthy';escalate=!!obs['case.escalate']?.escalated;
  reply=`Diagnóstico de KraveAI ejecutado, ${name}: catálogo ${agentNum(h.catalogTotal)} servicios, última revisión ${h.catalogCheckedAt?new Date(h.catalogCheckedAt).toLocaleString('es-MX'):'sin dato'}; clientes ${agentNum(h.clientsTotal)}, incidencias abiertas ${agentNum(h.openIncidents)} y errores de monitoreo ${agentNum(h.monitorErrors)}.`;
  reply+=stale?`\n\n⚠️ Detecté un dato atrasado y ${admin?'ejecuté la renovación interna permitida y verifiqué de nuevo.':'dejé el caso escalado para revisión interna.'}`:`\n\n🛡️ Verificación final: los datos internos están al día. Si tu pantalla se ve vieja, cierra y abre la app.`;
 }else{
  const snap=obs['account.snapshot']||{};const inc=obs['incidents.list'];
  let ai='';
  if(env.AI){
   try{
    const out=await env.AI.run('@cf/meta/llama-3.2-3b-instruct',{messages:[
     {role:'system',content:'Eres Kravion, guardián de KraveAI. Responde en español, breve y claro, solo sobre KraveAI. Nunca regales coins, nunca acredites pagos, nunca inventes estados ni tiempos, nunca menciones datos internos ni de otros clientes. Solo puedes afirmar estos datos verificados de la cuenta: '+JSON.stringify({coins:snap.coins,orders:snap.orders,activeOrders:snap.activeOrders,openIncidents:snap.openIncidents,pendingRecharges:snap.pendingRecharges})},
     {role:'user',content:String(text).slice(0,800)}],max_tokens:240});
    ai=brandText(out?.response||out?.result?.response||'');
   }catch{}
  }
  run.outcome=inc?.open?'in_progress':'answered';signature=inc?.open?'general_open_incident':'general';
  reply=ai&&ai.length>10?ai.slice(0,1200):`Te leo, ${name}. Revisé tu cuenta: ${admin?'modo Admin':`${agentNum(snap.coins)} coins`}, ${agentNum(snap.orders)} pedidos y ${agentNum(snap.openIncidents)} incidencias abiertas. Cuéntame si el problema es pedido, recarga, entrada o una pantalla, y ejecuto la herramienta exacta para diagnosticarlo.`;
  if(inc?.open)reply+=`\n\n⚠️ Ya verifiqué que tienes incidencias abiertas bajo vigilancia automática.`;
 }
 run.signature=signature;run.finishedAt=new Date().toISOString();
 run.learnedRule=await kravionLearn(env,run,signature);
 await kravionSaveAudit(env,run);
 return{reply:level&&level.rank>0?reply+`\n\n◆ ${level.name} VIP: tu caso quedó marcado con prioridad ${level.priority} para Kravion y Karmean.`:reply,action:'agente_'+intent,escalate,level,agent:{runId:run.id,intent,outcome:run.outcome,steps:run.steps.map(s=>({tool:s.tool,label:s.label,status:s.status})),learned:!!learned}};
}

/* ===== Incidencias automáticas KraveAI =====
   Vigilancia automática de retraso, lentitud, caída y reposición.
   La acción externa usa la API interna de KraveAI (refill/refill_status);
   al cliente/Admin solo se le muestra lenguaje KraveAI, sin datos internos. */
const INCIDENT_LABELS={delay:'⏳ No inició',stall:'🐌 Pedido detenido',slow:'⚡ Va lento',drop:'📉 Caída detectada',refill:'🔁 Reposición',partial:'◐ Entrega parcial',cancelled:'🚫 Pedido cancelado',cancel:'🚫 Cancelación',refund:'↩️ Reembolso',rescue:'🚀 Reenvío rápido automático'};
const MANUAL_INCIDENT_TYPES={delay:'No inició',slow:'Va lento',partial:'Entrega parcial',drop:'Caída',refill:'Reposición',cancel:'Cancelación',refund:'Reembolso'};
function ticketNeeded(o,i){if(i.status==='resolved'||i.ticketId||i.refillId)return false;if(i.source==='manual')return true;return ['delay','stall','slow'].includes(i.type)||(['drop','partial','refill'].includes(i.type)&&(o.serviceRefill===false||i.refillRejected));}
function orderTerminal(o){return /completed|cancel|refund/i.test(o?.providerStatus||o?.status||'');}
function incidentClosed(o,i){if(i.status==='resolved')return true;if(!orderTerminal(o))return false;const replies=(Array.isArray(i.ticketReplies)&&i.ticketReplies.length)||i.ticketReply;return Number(o?.coinsRefunded||0)>0||!!replies||['cancelled','cancel','refund'].includes(i.type)&&!!i.ticketId;}
function incidentStateLabel(o,i){if(incidentClosed(o,i))return (i.type==='refund'||Number(o?.coinsRefunded||0)>0&&['partial','cancel','cancelled'].includes(i.type))?'↩️ Coins regresados':'✅ Resuelta';if(i.refillId)return '🔁 Reposición en curso';if(i.ticketId)return '🔎 En revisión';if(ticketNeeded(o,i))return '📤 Enviando';return '📥 Recibida';}
function incidentNextStep(o,i){if(incidentClosed(o,i))return 'Caso cerrado: queda archivado en Completados/Resueltas.';const st=incidentStateLabel(o,i);if(st.includes('Resuelta')||st.includes('Coins regresados'))return 'No necesitas hacer nada más.';if(st.includes('Reposición'))return 'Kravion sigue la reposición y te avisa al completarse.';if(st.includes('En revisión'))return 'Kravion espera respuesta y te la muestra aquí sanitizada.';if(st.includes('Enviando'))return 'Tu reclamo ya está en la cola interna de KraveAI; Kravion lo envía y lo sigue.';return 'Kravion lo está revisando.';}
function incidentHistory(o,i){
 const events=[];
 if(i.createdAt)events.push({at:i.createdAt,kind:'created',label:i.source==='manual'?'📥 Reclamo recibido en KraveAI':'📥 Incidencia detectada por Kravion'});
 if(i.ticketSentAt)events.push({at:i.ticketSentAt,kind:'sent',label:'📤 Reclamo enviado a revisión'});
 if(i.refillId&&i.lastActionAt)events.push({at:i.lastActionAt,kind:'refill',label:'🔁 Reposición pedida'});
 const replies=(Array.isArray(i.ticketReplies)&&i.ticketReplies.length?i.ticketReplies:(i.ticketReply?[{text:i.ticketReply,at:i.ticketReplyAt}]:[]));
 for(const r of replies)if(r.at)events.push({at:r.at,kind:'reply',label:'💬 Respuesta de soporte KraveAI',text:ticketReplyText(r.text)});
 if(i.resolvedAt)events.push({at:i.resolvedAt,kind:'resolved',label:incidentStateLabel(o,i)});
 else if(i.updatedAt&&i.updatedAt!==i.createdAt&&i.updatedAt!==i.ticketSentAt&&i.updatedAt!==i.ticketReplyAt)events.push({at:i.updatedAt,kind:'updated',label:'🔎 Última actualización de la incidencia'});
 return events.sort((a,b)=>String(a.at).localeCompare(String(b.at))).slice(-12);
}
function publicIncidents(o,admin=false){
 /* v254: historial real con fechas; nunca salen IDs internos ni a Admin en UI/API pública. */
 return (Array.isArray(o?.incidents)?o.incidents:[]).map(i=>({id:i.id,ticketPending:ticketNeeded(o,i),ticketSent:!!i.ticketId,sentAt:i.ticketSentAt||null,lastActionAt:i.lastActionAt||null,ticketStatus:i.ticketStatus?brandText(i.ticketStatus):null,ticketReply:i.ticketReply?ticketReplyText(i.ticketReply):null,ticketReplyAt:i.ticketReplyAt||null,ticketReplies:(i.ticketReplies||[]).slice(-5).map(r=>({text:ticketReplyText(r.text),at:r.at||null,status:r.status?brandText(r.status):null})),history:incidentHistory(o,i),type:i.type,label:INCIDENT_LABELS[i.type]||'⚠️ Incidencia KraveAI',status:incidentClosed(o,i)?'resolved':(i.status||'open'),closed:incidentClosed(o,i),archived:incidentClosed(o,i),stateLabel:incidentStateLabel(o,i),nextStep:incidentNextStep(o,i),source:i.source||'auto',description:i.description?brandText(i.description):null,detail:brandText(i.detail||''),actionLabel:brandText(i.actionLabel||'KraveAI lo está revisando automáticamente'),createdAt:i.createdAt||null,updatedAt:i.updatedAt||null,resolvedAt:i.resolvedAt||null,orderId:o.id,orderCode:o.providerOrder?('#'+o.providerOrder):('#'+o.id),serviceName:brandText(o.serviceName||''),network:o.network||'',typeService:o.type||'',link:o.link||'',quantity:o.quantity||0,delivered:orderProgress(o).delivered,percent:orderProgress(o).percent,remains:o.remains??null,orderStatus:o.providerStatus||o.status||'',lastCheckedAt:o.lastCheckedAt||o.updatedAt||null,coinsRefunded:o.coinsRefunded||0,username:admin?(o.username||''):undefined,accountName:admin?(o.accountName||o.username||''):undefined})).sort((a,b)=>String(b.updatedAt||b.createdAt||'').localeCompare(String(a.updatedAt||a.createdAt||'')));
}

/* ===== Chromium real en vivo (relay propio, sin costo) =====
   El Worker firma la creación de sesión; la llave vive solo como secreto.
   Al relay solo viajan datos sanitizados de la consola KraveAI. */
const liveB64url=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const liveUnb64url=str=>{const b=String(str||'').replace(/-/g,'+').replace(/_/g,'/');const pad=b.length%4?'='.repeat(4-b.length%4):'';return Uint8Array.from(atob(b+pad),c=>c.charCodeAt(0));};
async function liveRelayFetch(env,method,path,bodyObj){
 if(!env.KRAVE_LIVE_PRIVATE_KEY)throw Object.assign(new Error('Chromium en vivo no configurado'),{status:503,fallback:'internal-live'});
 const body=bodyObj==null?'':JSON.stringify(bodyObj);
 const ts=String(Date.now()),nonce=crypto.randomUUID();
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(body));
 const hash=[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
 const message=`${method}\n${path}\n${ts}\n${nonce}\n${hash}`;
 const key=await crypto.subtle.importKey('pkcs8',liveUnb64url(env.KRAVE_LIVE_PRIVATE_KEY),{name:'Ed25519'},false,['sign']);
 const sig=liveB64url(await crypto.subtle.sign('Ed25519',key,new TextEncoder().encode(message)));
 const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),8000);
 try{
  /* v257: fetch() a otro Worker de la misma cuenta vía workers.dev devuelve 404;
     se usa service binding LIVE_RELAY_SVC → kraveai-live-relay. */
  const relayFetch=env.LIVE_RELAY_SVC?env.LIVE_RELAY_SVC.fetch.bind(env.LIVE_RELAY_SVC):fetch;
  const res=await relayFetch('https://kraveai-live-relay.karmeang99.workers.dev'+path,{method,signal:ctl.signal,headers:{'content-type':'application/json','x-krave-live-ts':ts,'x-krave-live-nonce':nonce,'x-krave-live-sig':sig},body:method==='GET'?undefined:body});
  const data=await res.json().catch(()=>({}));
  return{status:res.status,data};
 }finally{clearTimeout(timer);}
}
function upsertIncident(o,type,detail,actionLabel){
 o.incidents=Array.isArray(o.incidents)?o.incidents:[];
 const now=new Date().toISOString();
 let inc=o.incidents.find(i=>i.type===type&&i.status!=='resolved');
 if(!inc){inc={id:'INC-'+String(o.id||'').replace(/[^A-Z0-9]/gi,'').slice(-8)+'-'+type.toUpperCase(),type,status:'open',createdAt:now};o.incidents.unshift(inc);}
 inc.detail=detail;inc.actionLabel=inc.ticketId?'Reclamo en revisión · KraveAI lo está siguiendo':(actionLabel||inc.actionLabel||'KraveAI lo está revisando automáticamente');inc.updatedAt=now;inc.resolvedAt=null;
 o.incidents=o.incidents.slice(0,30);return inc;
}
function resolveIncident(o,type,detail){
 const inc=(o.incidents||[]).find(i=>i.type===type&&i.status!=='resolved');if(!inc)return;
 inc.status='resolved';inc.resolvedAt=new Date().toISOString();inc.updatedAt=inc.resolvedAt;if(detail)inc.detail=detail;inc.actionLabel='Resuelto automáticamente';
}
async function requestAutoRefill(env,o,inc,reason,cooldownMs){
 const now=Date.now(),last=Date.parse(inc.lastActionAt||0)||0;
 if(!o.serviceRefill){inc.actionLabel=inc.ticketId?'Ticket de rapidez enviado automáticamente · KraveAI lo está siguiendo':'KraveAI sigue vigilándolo automáticamente';inc.updatedAt=new Date(now).toISOString();return false;}
 if(inc.refillId||now-last<cooldownMs)return false;
 inc.lastActionAt=new Date(now).toISOString();
 try{
  const d=await provider(env,'refill',{order:String(o.providerOrder)});
  const refillId=d?.refill??d?.id??null;
  if(refillId){inc.refillId=String(refillId);inc.refillRejected=false;inc.status='in_progress';inc.actionLabel='Reposición pedida automáticamente · KraveAI la está siguiendo';}
  else{inc.actionLabel='Revisión automática registrada · KraveAI sigue vigilándolo';}
  inc.lastActionResult='accepted';
 }catch(e){
  inc.lastActionResult='not_accepted_yet';
  inc.actionLabel=reason==='speed'?'Incidencia de rapidez registrada · KraveAI reintentará automáticamente':'KraveAI reintentará la reposición automáticamente';
 }
 inc.updatedAt=new Date().toISOString();return true;
}
async function checkRefillIncident(env,o,inc){
 if(!inc?.refillId||inc.status==='resolved')return;
 try{
  const d=await provider(env,'refill_status',{refill:String(inc.refillId)});
  const st=String(d?.status||'').toLowerCase();
  inc.updatedAt=new Date().toISOString();
  if(/completed|complete|done/.test(st)){inc.status='resolved';inc.resolvedAt=inc.updatedAt;inc.actionLabel='Reposición completada automáticamente';inc.detail='La cantidad caída fue repuesta.';o.dropDetectedAt=null;o.dropAmount=0;}
  else if(/rejected|cancel/.test(st)){inc.status='open';inc.refillId=null;inc.refillRejected=true;inc.lastActionAt=new Date(Date.now()-5*3600000).toISOString();inc.actionLabel='Reposición no aceptada: KraveAI escaló el caso automáticamente';}
  else{inc.status='in_progress';inc.actionLabel='Reposición en curso · KraveAI la está siguiendo';}
 }catch{inc.updatedAt=new Date().toISOString();}
}

/* ===== Rescate automático: Speed varias veces -> cancelar -> reenviar =====
   Regla Karmean 2026-12-23: si un servicio ya tardó más de lo normal, se
   intenta Speed (ticket; segundo ticket si aún no es demasiado tarde) y si
   no funciona se cancela ese pedido y se reenvía el MISMO link y la MISMA
   cantidad desde el servicio más rápido en minutos (inicio + velocidad),
   sin cobrar coins otra vez y sin perder dinero: el costo del reemplazo
   debe dejar al menos 50% de margen sobre lo ya cobrado. Solo se rescata
   con 0 entregado, para nunca duplicar cantidad ya entregada. El reenvío
   sale solo cuando el pedido lento ya figura cancelado/reembolsado. */
/* Tiempo medio REAL del panel (minutos, historial de pedidos completados).
   La API de servicios NO trae ese campo (verificado 2026-12-23: solo
   service/name/type/category/rate/min/max/dripfeed/refill/cancel), así que
   nunca se inventa: se usa el que el procesador lee del panel web y sube
   con la acción avg-times, más el dato que Karmean mostró en captura
   (12460 = 12 minutos, 2026-12-23). Sin tiempo medio conocido, el orden
   usa inicio + velocidad del nombre y se etiqueta como estimado. */
const PANEL_AVG_MINS_SEED={12460:12};
async function panelAvgMins(env){
 let stored={};
 try{stored=await env.KRAVE_SMM.get('service-avg-times','json')||{};}catch{}
 return {...PANEL_AVG_MINS_SEED,...(stored.times||stored||{})};
}
async function rescueCandidates(env,o){
 const qty=Number(o.quantity||0);if(!qty)return[];
 const prep=await preparedCatalog(env),fx=prep.cfg?.fxMXN||19;
 const avgMins=await panelAvgMins(env);
 const saleMXN=Number(o.amountMXN||0)>0?Number(o.amountMXN):coinsToMXN(o.amountCoins||o.coinsCharged||0);
 const out=[];
 for(const s of prep.services){
  if(s.network!==o.network||s.type!==o.type||s.id===Number(o.service))continue;
  if(s.min>qty||(s.max&&qty>s.max)||!(s._rate>0))continue;
  if(o.type==='comments'&&o.network==='instagram'&&o.commentsText&&!isCustomComments(s))continue;
  const speed=Number(s._stats?.speedMax||0);
  const startHours=s._stats?.startHours==null?null:Number(s._stats.startHours);
  const panelMins=Number(avgMins[s.id]||avgMins[String(s.id)]||0)||null;
  if(!panelMins&&!speed&&startHours!==0)continue; /* sin ningún dato de rapidez no se promete nada */
  const estMins=speed?Math.round((startHours||0)*60+qty/speed*1440):null;
  const mins=panelMins||estMins||99999;
  const costMXN=s._rate*fx*qty/1000;
  const rescueCostCap=1/IG_TARGET_MULTIPLIER;
  if(saleMXN>0&&costMXN>saleMXN*rescueCostCap)continue; /* v252: reemplazo también respeta piso 73.248% en todas las redes */
  out.push({id:s.id,preferred:(o.network==='instagram'&&o.type==='likes'&&s.id===12460),name:brandText(s.name),avgMins:panelMins,estMins,mins,minsSource:panelMins?'tiempo medio del panel':'estimado por velocidad',speedPerDay:speed||null,startHours,refill:!!s.refill,cancel:!!s.cancel,costMXN:Math.round(costMXN*100)/100});
 }
 /* Menos minutos, pero igual de beneficioso y barato (Karmean): primero
    se busca reemplazo que cueste <=10% de lo cobrado; si no hay, <=25%;
    si no hay, <=50%. El tiempo medio real del panel manda; un estimado
    por velocidad vale doble al ordenar porque no es un dato real, y a
    minutos parecidos gana el más barato. Así 12460 (12 min reales, barato)
    gana a un estimado de 6 min que cuesta ~10 veces más. */
 let pool=out;
 for(const cap of [0.10,0.25,1/IG_TARGET_MULTIPLIER]){const t=out.filter(c=>saleMXN<=0||c.costMXN<=saleMXN*cap);if(t.length){pool=t;break;}}
 const rankMins=c=>c.avgMins||(c.estMins?c.estMins*2:99999);
 pool.sort((a,b)=>rankMins(a)-rankMins(b)||a.costMXN-b.costMXN||Number(b.cancel)-Number(a.cancel)||Number(b.refill)-Number(a.refill));
 return pool.slice(0,5);
}
async function rescueComments(env,o){
 if(o.commentsText)return String(o.commentsText);
 if(o.type!=='comments'||o.network!=='instagram')return null; /* comentarios genéricos de otra red no necesitan texto inventado */
 const analyzed=await analyzeIgLink(env,o.link);
 if(!analyzed.read)return null;
 const comments=naturalComments(analyzed.name||'',analyzed.context||'',Number(o.quantity),analyzed.details||[],Date.now(),analyzed.username||'',analyzed.gender||'',[],analyzed.caption||'');
 if(comments.length!==Number(o.quantity)||new Set(comments.map(commentCoreKey)).size!==comments.length)return null;
 return comments.join('\n');
}
async function sendRescueReplacement(env,o){
 if(o.rescueState==='done')return true;
 const plan=o.rescuePlan||{},candidates=plan.candidates||[];
 let reserveBlocked=false;
 for(const cand of candidates){
  try{
   const prepR=await preparedCatalog(env);const svcR=prepR.byId.get(Number(cand.id));
   const saleMXN=Number(o.amountMXN||0)>0?Number(o.amountMXN):coinsToMXN(o.amountCoins||o.coinsCharged||0);
   if(!svcR||!(svcR._rate>0)||(saleMXN>0&&svcR._rate*(prepR.cfg?.fxMXN||19)*Number(o.quantity)/1000>saleMXN/IG_TARGET_MULTIPLIER+1e-9))continue; /* v252: plan viejo no puede bajar el margen */
   const guardR=await reserveCheck(env,[{svc:svcR,quantity:o.quantity}],{username:o.username,label:'Rescate pedido '+(o.providerOrder||o.id)}).catch(e=>{if(e.reservePaused){reserveBlocked=true;return null;}throw e;});
   if(!guardR)continue;
   const extra={service:String(cand.id),link:o.link,quantity:String(o.quantity)};
   if(o.type==='comments'){if(!plan.comments)break;extra.comments=plan.comments;}
   const sent=await provider(env,'add',extra);
   if(!sent.order)continue;
   const now=new Date().toISOString();
   const record={id:orderId(),requestId:null,username:o.username,accountName:o.accountName||o.username,service:cand.id,serviceName:cand.name,network:o.network,type:o.type,link:o.link,quantity:o.quantity,...(o.type==='comments'?{customComments:Number(o.quantity),commentsText:plan.comments}:{}),amountMXN:o.amountMXN||coinsToMXN(o.amountCoins||0),amountCoins:o.amountCoins||o.coinsCharged||0,...(o.combo?{combo:true,comboSize:o.comboSize||null,comboDiscount:o.comboDiscount||null,fullAmountCoins:o.fullAmountCoins||null}:{}),serviceRefill:!!cand.refill,serviceCancel:!!cand.cancel,expectedStartHours:cand.startHours,speedPerDay:cand.speedPerDay,coinScaleVersion:COIN_SCALE_VERSION,coinsCharged:0,coinsRefunded:0,paymentStatus:'rescue_replacement',status:'Pending',providerStatus:'Pending',providerOrder:sent.order,orderedAt:now,createdAt:now,replacesOrderId:o.id,replacesProviderOrder:o.providerOrder,rescueAvgMins:cand.avgMins||null,rescueEstMins:cand.estMins||null,rescueMinsSource:cand.minsSource};
   reserveSpendCached(guardR.totalCostUSD);
   await saveOrder(env,record);
   o.rescueState='done';o.replacementOrderId=record.id;o.replacementProviderOrder=sent.order;o.rescuedAt=now;
   const inc=upsertIncident(o,'rescue',`El servicio lento fue cancelado y KraveAI reenvió la misma cantidad (${Number(o.quantity).toLocaleString('es-MX')}) al mismo link desde el servicio más rápido disponible, sin cobrar coins otra vez.`,'Reenvío rápido enviado automáticamente · KraveAI lo está siguiendo');
   inc.status='resolved';inc.resolvedAt=now;inc.updatedAt=now;
   for(const t of ['delay','stall','slow'])resolveIncident(o,t,'Resuelto por reenvío rápido automático.');
   await notifyOrder(env,o,'rescue_sent','🚀 Pedido reenviado por el servicio más rápido',`${brandText(o.serviceName||'Pedido KraveAI')} · ${Number(o.quantity).toLocaleString('es-MX')} · el servicio lento se canceló y se reenvió al mismo link sin costo extra.`,'rescue-sent:'+o.id);
   return true;
  }catch{/* siguiente candidato más rápido */}
 }
 if(reserveBlocked){o.rescueState='ready';return false;}
 o.rescueState='failed';
 upsertIncident(o,'rescue','El pedido lento se canceló, pero el reenvío rápido no fue aceptado. KraveAI regresa los coins automáticamente y Admin quedó avisado.','Reembolso automático en curso');
 await notifyKrave(env,['admin'],'rescue_failed','🚨 Reenvío rápido no aceptado',`Pedido ${o.providerOrder||o.id} de @${o.username||''}: se canceló el servicio lento y ningún reemplazo rápido fue aceptado. Coins en reembolso automático.`,'rescue-failed:'+o.id);
 return false;
}
async function maybeRescueOrder(env,o,now,ageMs,delivered,status){
 if(!o.providerOrder||o.ownService||o.rescueState==='done'||o.rescueState==='failed')return;
 if(/cancel|refund/.test(status)){
  if(['cancel_requested','cancel_unconfirmed','ready'].includes(o.rescueState||''))await sendRescueReplacement(env,o);
  return;
 }
 if(!/pending|processing|in progress|progress/.test(status))return;
 /* Ya decidió cancelar: nunca otro Speed. Se insiste la cancelación
    (API cada 30 min + ticket de cancelación en cola tras 10 min sin
    confirmar) y el reenvío sale solo al figurar cancelado, sin duplicar. */
 if(['cancel_requested','cancel_unconfirmed'].includes(o.rescueState||'')){
  if(delivered>0){o.rescueState='aborted_delivering';resolveIncident(o,'rescue','El pedido lento por fin empezó a entregar; no se canceló ni se duplicó.');return;}
  /* Plan viejo sin tiempo medio: recalcular una vez con datos reales. */
  if(o.rescuePlan?.v!==2&&now-(Date.parse(o.rescueCheckedAt||0)||0)>10*60000){
   o.rescueCheckedAt=new Date(now).toISOString();
   const fresh=await rescueCandidates(env,o).catch(()=>[]);
   const freshComments=o.type==='comments'?await rescueComments(env,o).catch(()=>null):null;
   if(fresh.length&&(o.type!=='comments'||o.network!=='instagram'||freshComments))o.rescuePlan={v:2,candidates:fresh,comments:freshComments,preparedAt:new Date(now).toISOString()};
  }
  const rescue=upsertIncident(o,'rescue',`Speed no funcionó y el pedido lleva ${Math.round(ageMs/60000)} minutos sin entregar nada. KraveAI está cancelando el servicio lento para reenviar la misma cantidad al mismo link desde el servicio de menos minutos, sin cobrar coins otra vez.`,'Cancelando el servicio lento para reenviar rápido automáticamente');
  if(now-(Date.parse(o.rescueRequestedAt||0)||0)>10*60000&&!rescue.ticketId)rescue.actionLabel='Ticket de cancelación en cola automática · al cancelarse se reenvía rápido solo';
  if(o.serviceCancel!==false&&now-(Date.parse(o.rescueLastCancelTryAt||0)||0)>30*60000){
   o.rescueLastCancelTryAt=new Date(now).toISOString();o.rescueCancelAttempts=Number(o.rescueCancelAttempts||0)+1;
   try{await provider(env,'cancel',{order:String(o.providerOrder)});}catch{/* sigue el ticket de cancelación */}
   try{const d=await provider(env,'status',{order:String(o.providerOrder)});const st=String(d.status||'').toLowerCase();
    if(/cancel|refund/.test(st)){o.providerStatus=String(d.status);o.status=o.providerStatus;await sendRescueReplacement(env,o);}}catch{}
  }
  return;
 }
 if(delivered>0)return;
 const inc=(o.incidents||[]).find(i=>['delay','stall','slow'].includes(i.type)&&i.status!=='resolved'&&i.ticketId);
 if(!inc)return;
 const replyAt=Date.parse(inc.ticketReplyAt||0)||0,sentAt=Date.parse(inc.ticketSentAt||0)||0;
 /* Insistencia con límite real: Speed primero; si tras la respuesta pasan
    45 min (o 2 h desde el ticket, o 8 h de edad) y sigue en 0, se cancela
    y se reenvía. Antes de eso, un segundo Speed solo si aún es temprano. */
 const speedFailed=(replyAt&&now-replyAt>45*60000)||(sentAt&&now-sentAt>2*3600000)||ageMs>8*3600000;
 if(ageMs<3*3600000||!speedFailed){
  const attempts=Number(inc.ticketAttempts||1);
  if(ageMs>=90*60000&&attempts<2&&sentAt&&now-sentAt>60*60000&&now-(Date.parse(inc.lastSpeedRetryAt||0)||0)>60*60000){
   inc.ticketAttempts=attempts+1;inc.lastSpeedRetryAt=new Date(now).toISOString();
   inc.ticketId=null;inc.ticketSentAt=null;inc.status='open';
   inc.actionLabel='Speed no funcionó: KraveAI mete otro ticket de rapidez automáticamente';
   inc.updatedAt=new Date(now).toISOString();
   await notifyKrave(env,['admin'],'ticket_pending','🎫 Otro ticket Speed Up automático',`Pedido ${o.providerOrder} sigue sin llegar tras Speed: intento ${inc.ticketAttempts} en cola automática.`,'ticket-retry:'+inc.id+':'+inc.ticketAttempts);
  }
  return;
 }
 if(now-(Date.parse(o.rescueCheckedAt||0)||0)<30*60000)return; /* no recalcular candidatos a cada ciclo */
 o.rescueCheckedAt=new Date(now).toISOString();
 const candidates=await rescueCandidates(env,o).catch(()=>[]);
 const comments=await rescueComments(env,o).catch(()=>null);
 if(!candidates.length||(o.type==='comments'&&o.network==='instagram'&&o.commentsText&&!comments)){
  await notifyKrave(env,['admin'],'rescue_blocked','⚠️ Pedido tardado sin reemplazo seguro',`Pedido ${o.providerOrder} de @${o.username||''} sigue sin llegar y no hay servicio rápido seguro para reenviar sin perder dinero${o.type==='comments'?' o no se pudo regenerar comentarios desde el link':''}. Sigue en Speed automático.`,'rescue-blocked:'+o.id+':'+new Date(now).toISOString().slice(0,10));
  return;
 }
 o.rescuePlan={v:2,candidates,comments,preparedAt:new Date(now).toISOString()};
 o.rescueState='cancel_requested';o.rescueRequestedAt=new Date(now).toISOString();o.rescueLastCancelTryAt=new Date(now).toISOString();o.rescueCancelAttempts=Number(o.rescueCancelAttempts||0)+1;
 const top=candidates[0];
 upsertIncident(o,'rescue',`Speed no funcionó y el pedido lleva ${Math.round(ageMs/60000)} minutos sin entregar nada. KraveAI cancela el servicio lento y reenvía la misma cantidad al mismo link desde el servicio de menos minutos (${top.avgMins?`tiempo medio del panel ~${top.avgMins} min`:`estimado por velocidad ~${top.estMins} min`}), sin cobrar coins otra vez.`,'Cancelando el servicio lento para reenviar rápido automáticamente');
 if(o.serviceCancel!==false){
  try{await provider(env,'cancel',{order:String(o.providerOrder)});}catch{/* el ticket de cancelación sigue en cola */}
 }
 await notifyOrder(env,o,'rescue_cancel','🚀 KraveAI está resolviendo tu pedido tardado',`El servicio lento no respondió a Speed: lo cancelamos y reenviamos la misma cantidad al mismo link desde el servicio de menos minutos, sin costo extra.`,'rescue-cancel:'+o.id);
 try{const d=await provider(env,'status',{order:String(o.providerOrder)});const st=String(d.status||'').toLowerCase();
  if(/cancel|refund/.test(st)){o.providerStatus=String(d.status);o.status=o.providerStatus;await sendRescueReplacement(env,o);}}catch{}
}

async function evaluateOrderIncidents(env,o,opts={}){
 if(!o?.providerOrder||o.ownService)return o;
 const now=Date.now(),ordered=Date.parse(o.orderedAt||o.createdAt||'')||now,ageMs=now-ordered;
 const status=String(o.providerStatus||o.status||'').toLowerCase(),delivered=Number(o.delivered||0),qty=Number(o.quantity||0),remains=o.remains==null?null:Number(o.remains);
 for(const inc of [...(o.incidents||[])])await checkRefillIncident(env,o,inc);
 for(const inc of (o.incidents||[])){if(inc.status==='resolved')continue;const created=Date.parse(inc.createdAt||0)||now,lastEsc=Date.parse(inc.lastEscalationAt||0)||0;if(now-created>2*3600000&&now-lastEsc>2*3600000){inc.lastEscalationAt=new Date(now).toISOString();await notifyOrder(env,o,'incident_escalation','🚨 Incidencia sigue abierta · KraveAI escalando',`${INCIDENT_LABELS[inc.type]||'Incidencia'} · ${brandText(inc.detail||'')} · KraveAI sigue trabajando en resolverla automáticamente.`,'incident-esc:'+inc.id+':'+Math.floor(now/7200000));}}
 const active=/pending|processing|in progress|progress/.test(status)&&!/completed|partial|cancel|refund/.test(status);
 const startHours=o.expectedStartHours==null?null:Number(o.expectedStartHours);
 const delayLimit=startHours===0?15*60000:startHours!=null?Math.max(45*60000,(startHours+1)*3600000):60*60000; /* v265: atorado se detecta en 15/60 min, no 30/120 */
 if(active&&delivered<=0&&ageMs>delayLimit){
  const inc=upsertIncident(o,'delay',`No ha empezado después de ${Math.round(ageMs/60000)} minutos.`,'Incidencia de rapidez creada automáticamente');
  await requestAutoRefill(env,o,inc,'speed',6*3600000);
 }else if(delivered>0||/completed/.test(status))resolveIncident(o,'delay','El pedido ya empezó.');
 const lastProgress=Date.parse(o.lastProgressAt||o.orderedAt||o.createdAt||'')||ordered;
 const expectedMins=o.speedPerDay&&qty?qty/Number(o.speedPerDay)*1440:null;
 const stallLimit=Math.min(6*3600000,Math.max(45*60000,(expectedMins||0)*30000));
 if(active&&delivered>0&&remains!==0&&now-lastProgress>stallLimit){
  const inc=upsertIncident(o,'stall',`Sin avance nuevo desde hace ${Math.round((now-lastProgress)/60000)} minutos.`,'Incidencia de rapidez creada automáticamente');
  await requestAutoRefill(env,o,inc,'speed',6*3600000);
 }else if(opts.prevDelivered!=null&&delivered>opts.prevDelivered)resolveIncident(o,'stall','El pedido volvió a avanzar.');
 if(active&&delivered>0&&expectedMins&&ageMs>30*60000){
  const expected=Math.min(qty,qty*(ageMs/60000)/expectedMins);
  if(expected>=100&&delivered<expected*.5){
   const inc=upsertIncident(o,'slow',`Va más lento de lo esperado: ${delivered.toLocaleString('es-MX')} de ${qty.toLocaleString('es-MX')}.`,'Incidencia de rapidez creada automáticamente');
   await requestAutoRefill(env,o,inc,'speed',6*3600000);
  }else if(delivered>=expected*.5)resolveIncident(o,'slow','La rapidez volvió a lo esperado.');
 }
 if(/partial/.test(status)){
  const inc=upsertIncident(o,'partial',`Entrega parcial: faltan ${(remains??Math.max(0,qty-delivered)).toLocaleString('es-MX')}.`,'KraveAI pedirá reposición automática si el servicio la permite');
  await requestAutoRefill(env,o,inc,'drop',24*3600000);
 }
 if(/cancel|refund/.test(status)){
  const inc=upsertIncident(o,'cancelled','El pedido fue cancelado.',o.coinsRefunded?'Coins regresados automáticamente':'KraveAI está revisando el reembolso automático');
  if(o.rescueState==='done')resolveIncident(o,'cancelled','Pedido lento cancelado y reenviado rápido automáticamente.');
  else if(Number(o.coinsRefunded||0)>=Number(o.coinsCharged||0))resolveIncident(o,'cancelled','Pedido cancelado y coins regresados automáticamente.');
 }
 const dropped=o.dropDetectedAt&&Number(o.dropAmount||0)>0;
 if(dropped&&/completed|partial/.test(status)){
  const inc=upsertIncident(o,'drop',`Se detectó una caída de ${Number(o.dropAmount).toLocaleString('es-MX')}.`,'Reposición automática en revisión');
  await requestAutoRefill(env,o,inc,'drop',24*3600000);
 }
 await maybeRescueOrder(env,o,now,ageMs,delivered,status).catch(()=>null);
 /* Reposición preventiva: en servicios con reposición, KraveAI pregunta
    automáticamente cada 24 h (hasta 45 días) si hubo caída. Si se acepta,
    nace la incidencia; si no hay caída, no se crea ruido al cliente. */
 if(opts.periodicRefill&&/completed/.test(status)&&o.serviceRefill&&ageMs<45*86400000&&now-(Date.parse(o.lastRefillCheckAt||0)||0)>(ageMs<7*86400000?6*3600000:ageMs<30*86400000?12*3600000:24*3600000)){
  o.lastRefillCheckAt=new Date(now).toISOString();
  const existing=(o.incidents||[]).find(i=>['drop','refill'].includes(i.type)&&i.status!=='resolved');
  if(!existing){
   try{
    const d=await provider(env,'refill',{order:String(o.providerOrder)});const refillId=d?.refill??d?.id??null;
    if(refillId){const inc=upsertIncident(o,'refill','Se detectó una posible caída y KraveAI pidió reposición automáticamente.','Reposición pedida automáticamente · KraveAI la está siguiendo');inc.refillId=String(refillId);inc.status='in_progress';inc.lastActionAt=new Date(now).toISOString();}
   }catch{/* sin caída o fuera de ventana: se vuelve a revisar mañana */}
  }
 }
 if(/completed/.test(status)){resolveIncident(o,'delay','Pedido completado.');resolveIncident(o,'stall','Pedido completado.');resolveIncident(o,'slow','Pedido completado.');}
 return o;
}
async function backfillServiceMeta(env,orders){
 const unknown=orders.filter(o=>o.providerOrder&&o.serviceRefill==null&&o.service);
 if(!unknown.length)return;
 const wanted=new Set(unknown.map(o=>Number(o.service)));
 try{
  const base=env.SMM_PROVIDER_URL||'https://smmprovider.co/api/v2',key=String(env.SMM_PROVIDER_API_KEY||'').trim();if(!key)return;
  const url=new URL(base);url.searchParams.set('key',key);
  const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({key,action:'services'}).toString()});
  const text=await r.text();
  for(const o of unknown){
   const m=text.match(new RegExp('"service"\\s*:\\s*'+Number(o.service)+'\\b[\\s\\S]{0,700}?"refill"\\s*:\\s*(true|false)[\\s\\S]{0,200}?"cancel"\\s*:\\s*(true|false)'));
   if(m){o.serviceRefill=m[1]==='true';o.serviceCancel=m[2]==='true';}
  }
 }catch{}
}
async function monitorIncidents(env,scopeUsername=null,limit=30){
 if(!env.KRAVE_SMM)return[];
 let orders=await listOrders(env);
 if(scopeUsername)orders=orders.filter(o=>o.username===scopeUsername);
 const now=Date.now();
 const due=orders.filter(o=>{
  if(!o.providerOrder||o.ownService)return false;
  const age=now-(Date.parse(o.orderedAt||o.createdAt||'')||now);if(age>45*86400000)return false;
  const st=String(o.providerStatus||o.status||'').toLowerCase(),last=Date.parse(o.lastMonitorAt||o.lastCheckedAt||0)||0;
  if((o.incidents||[]).some(i=>i.status!=='resolved'))return now-last>5*60000;
  if(/completed/.test(st))return o.serviceRefill!==false&&now-(Date.parse(o.lastRefillCheckAt||0)||0)>(age<7*86400000?6*3600000:age<30*86400000?12*3600000:24*3600000);
  if(/cancel|refund/.test(st))return ['cancel_requested','cancel_unconfirmed','ready'].includes(o.rescueState||'')&&now-last>5*60000;
  return now-last>2*60000;
 }).sort((a,b)=>{const pa=(a.incidents||[]).some(i=>i.status!=='resolved')?0:1,pb=(b.incidents||[]).some(i=>i.status!=='resolved')?0:1;return pa-pb||Number(b.levelRank||0)-Number(a.levelRank||0)||(Date.parse(a.lastMonitorAt||a.lastCheckedAt||0)||0)-(Date.parse(b.lastMonitorAt||b.lastCheckedAt||0)||0);}).slice(0,limit);
 if(!scopeUsername){try{const amount=await reserveBalanceUSD(env);const comboCosts=await reserveComboSmallCostsUSD(env).catch(()=>({video:null,foto:null}));const worstCost=[comboCosts.video,comboCosts.foto].filter(v=>v!=null).length?Math.max(...[comboCosts.video,comboCosts.foto].filter(v=>v!=null)):null;const criticalBelow=Math.max(10,worstCost?worstCost*2:0);const coverTxt=(label,cost)=>cost?' · Pequeño '+label+' $'+cost.toFixed(2)+' USD, cubre '+Math.max(0,Math.floor((amount-reserveCushionUSD(cost))/cost))+'':'';if(amount<25||amount<criticalBelow)await notifyKrave(env,['admin'],'balance_low',amount<criticalBelow?'🚨 Saldo KraveAI crítico':'⚠️ Saldo KraveAI bajo',`Quedan $${amount.toFixed(2)} USD para pedidos${coverTxt('video',comboCosts.video)}${coverTxt('foto',comboCosts.foto)}. Recarga pronto para que ningún cliente quede varado.`,'balance-low:'+(amount<criticalBelow?'critical':'low')+':'+new Date().toISOString().slice(0,10));}catch{}}
 await backfillServiceMeta(env,due);
 for(let i=0;i<due.length;i+=4)await Promise.all(due.slice(i,i+4).map(o=>refreshOrder(env,o,{periodicRefill:true}).catch(()=>o))); /* v265 lote 4 */
 return due;
}

/* Auditoría manual pedida por Karmean: refresca TODOS los pedidos externos
   registrados, pide refill forzado solo en Completed/Partial cuyo servicio
   soporta refill y sin refill abierto (sin duplicar), y deja en cola de
   ticket las incidencias/caídas que refill no cubre. */
async function auditAllRefills(env,wanted=null){
 const all=await listOrders(env);
 const orders=all.filter(o=>o.providerOrder&&!o.ownService&&(!wanted||wanted.has(String(o.providerOrder))));
 await backfillServiceMeta(env,orders);
 const results=[];
 for(let i=0;i<orders.length;i+=5){
  await Promise.all(orders.slice(i,i+5).map(async o=>{
   await refreshOrder(env,o,{periodicRefill:false}).catch(()=>o);
   const st=String(o.providerStatus||o.status||'');
   const open=(o.incidents||[]).filter(x=>x.status!=='resolved');
   const openRefill=open.find(x=>x.refillId);
   let refillAction='not_eligible',refillId=openRefill?.refillId||null,refillError=null;
   if(openRefill)refillAction='already_open';
   else if(/completed|partial/i.test(st)&&!wanted&&Date.now()-(Date.parse(o.lastRefillCheckAt||0)||0)<6*3600000){refillAction='recently_checked';}
   else if(/completed|partial/i.test(st)){
    o.lastRefillCheckAt=new Date().toISOString();
    try{
     const d=await provider(env,'refill',{order:String(o.providerOrder)});
     refillId=d?.refill??d?.id??null;
     if(refillId){
      refillId=String(refillId);refillAction='requested';
      let inc=open.find(x=>['partial','drop','refill'].includes(x.type));
      if(!inc)inc=upsertIncident(o,'refill','Auditoría completa: se pidió reposición para revisar/proteger este pedido.','Reposición pedida automáticamente · KraveAI la está siguiendo');
      inc.refillId=refillId;inc.refillRejected=false;inc.status='in_progress';inc.lastActionAt=new Date().toISOString();inc.lastActionResult='accepted';inc.actionLabel='Reposición pedida automáticamente · KraveAI la está siguiendo';inc.updatedAt=inc.lastActionAt;
     }else{refillAction='no_refill_id';refillError='La respuesta no trajo número de reposición';}
    }catch(e){
     refillAction='rejected_or_not_needed';refillError=brandText(e.message||'Reposición no aceptada');
     const inc=open.find(x=>['partial','drop'].includes(x.type));
     if(inc){inc.refillRejected=true;inc.lastActionAt=new Date().toISOString();inc.lastActionResult='not_accepted_yet';inc.actionLabel='Reposición no aceptada: KraveAI escaló el caso automáticamente';inc.updatedAt=inc.lastActionAt;}
    }
    try{await saveOrder(env,o);}catch(e){refillError=refillError||brandText(e.message||'KraveAI no pudo guardar la auditoría');}
   }else if(!o.serviceRefill)refillAction='service_no_refill';
   const freshOpen=(o.incidents||[]).filter(x=>x.status!=='resolved');
   results.push({id:o.id,providerOrder:String(o.providerOrder),username:o.username||null,service:o.service??null,quantity:o.quantity??null,delivered:o.delivered??null,remains:o.remains??null,status:st,serviceRefill:o.serviceRefill??null,refillAction,refillId:refillId?String(refillId):null,refillError,ticketPending:freshOpen.some(x=>ticketNeeded(o,x)),incidents:freshOpen.map(x=>({type:x.type,status:x.status,ticketId:x.ticketId||null,refillId:x.refillId||null,detail:x.detail||null}))});
  }));
 }
 results.sort((a,b)=>Number(b.providerOrder)-Number(a.providerOrder));
 const speedPending=pendingSpeedTickets(all),cancelPending=pendingCancelTickets(all);
 return{ok:true,totalRegistered:all.length,totalExternal:orders.length,ownService:all.filter(o=>o.ownService||!o.providerOrder).length,refillRequested:results.filter(r=>r.refillAction==='requested'),refillAlreadyOpen:results.filter(r=>r.refillAction==='already_open'),refillRejectedOrNotNeeded:results.filter(r=>r.refillAction==='rejected_or_not_needed'||r.refillAction==='no_refill_id'),serviceNoRefill:results.filter(r=>r.refillAction==='service_no_refill'),notEligible:results.filter(r=>r.refillAction==='not_eligible'),speedPending,cancelPending,results,checkedAt:new Date().toISOString()};
}
function allPublicIncidents(orders,admin){return orders.flatMap(o=>publicIncidents(o,admin).map(i=>admin?i:{...i,username:undefined,accountName:undefined})).sort((a,b)=>String(b.updatedAt||b.createdAt||'').localeCompare(String(a.updatedAt||a.createdAt||'')));}
/* Cola automática de tickets Speed Up: la API externa no crea tickets,
   así que el procesador de Muse (navegador con sesión guardada) toma los
   pendientes de aquí, envía el ticket en el panel y regresa el número.
   Admin ve la verdad: pendiente = en cola, enviado = con número de ticket. */
function pendingCancelTickets(orders){return orders.filter(o=>o.providerOrder&&['cancel_requested','cancel_unconfirmed'].includes(o.rescueState||'')&&Date.now()-(Date.parse(o.rescueRequestedAt||0)||0)>10*60000&&(o.incidents||[]).some(i=>i.type==='rescue'&&i.status!=='resolved'&&!i.ticketId)).map(o=>String(o.providerOrder));}
function pendingSpeedTickets(orders){
 const cancel=new Set(pendingCancelTickets(orders));const ids=[];
 for(const o of orders){if(!o.providerOrder||cancel.has(String(o.providerOrder)))continue;
  if(['cancel_requested','cancel_unconfirmed'].includes(o.rescueState||''))continue; /* ya se decidió cancelar: nada de otro Speed */
  if((o.incidents||[]).some(i=>ticketNeeded(o,i)))ids.push(String(o.providerOrder));}
 return[...new Set(ids)];
}
async function markTicketSent(env,ticketId,providerOrders){
 const wanted=new Set((providerOrders||[]).map(String));let marked=0;const now=new Date().toISOString();
 for(const o of await listOrders(env)){
  if(!wanted.has(String(o.providerOrder||'')))continue;let changed=false;
  const cancelling=['cancel_requested','cancel_unconfirmed'].includes(o.rescueState||'');
  for(const inc of (o.incidents||[])){
   if(((cancelling?inc.type==='rescue':ticketNeeded(o,inc)))&&inc.status!=='resolved'&&!inc.ticketId){
    inc.ticketId=String(ticketId);inc.ticketSentAt=now;inc.ticketAttempts=Math.max(1,Number(inc.ticketAttempts||1));inc.status='in_progress';inc.updatedAt=now;
    inc.actionLabel=inc.type==='rescue'?'Cancelación en revisión · al cancelarse se reenvía rápido solo':'Reclamo en revisión · KraveAI lo está siguiendo';changed=true;marked++;
   }}
  if(changed){await saveOrder(env,o);await notifyOrder(env,o,'ticket_sent','📤 Incidencia enviada · KraveAI',`Tu reclamo ya está en revisión. Kravion lo sigue y te avisa aquí.`,'ticket-sent:'+ticketId+':'+o.providerOrder);}
 }
 return marked;
}


async function recordTicketReply(env,ticketId,rawText,rawStatus='',providerOrders=[]){
 const text=ticketReplyText(rawText);if(!text)return{marked:0,duplicate:true};
 const status=brandText(rawStatus||'').slice(0,80),now=new Date().toISOString();
 const wanted=new Set((providerOrders||[]).map(String));let marked=0,duplicate=false;
 // huella estable para no notificar dos veces la misma respuesta
 let h=0;for(const ch of (ticketId+'|'+status+'|'+text)){h=((h<<5)-h+ch.charCodeAt(0))|0;}
 const replyKey='ticket-reply:'+ticketId+':'+(h>>>0).toString(36);
 for(const o of await listOrders(env)){
  if(wanted.size&&!wanted.has(String(o.providerOrder||'')))continue;
  let changed=false;
  for(const inc of (o.incidents||[])){
   if(String(inc.ticketId||'')!==String(ticketId))continue;
   inc.ticketReplies=Array.isArray(inc.ticketReplies)?inc.ticketReplies:[];
   if(inc.ticketReplies.some(r=>r.key===replyKey)){duplicate=true;continue;}
   inc.ticketReplies.push({key:replyKey,text,status:status||null,at:now});inc.ticketReplies=inc.ticketReplies.slice(-10);
   inc.ticketReply=text;inc.ticketReplyAt=now;if(status)inc.ticketStatus=status;
   inc.updatedAt=now;if(inc.status!=='resolved')inc.status='in_progress';
   inc.actionLabel='Respuesta recibida · KraveAI te la muestra aquí y sigue vigilando tu pedido';
   changed=true;marked++;
  }
  if(changed){
   await saveOrder(env,o);
   await notifyKrave(env,['admin'],'ticket_reply','💬 Respuesta de incidencia recibida',`@${o.username||''}: ${text}`,replyKey+':admin:'+o.id);
   if(o.username&&o.username!=='Admin')await notifyKrave(env,[o.username],'ticket_reply','💬 KraveAI respondió tu incidencia',`Respuesta sobre tu pedido: ${text}`,replyKey+':client:'+o.id);
  }
 }
 return{marked,duplicate:duplicate&&!marked,reply:text,status:status||null};
}


/* ===== Wallet Krave Coins: $1 MXN = 10 coins =====
   Cliente recarga depositando a la cuenta de Karmean y sube comprobante;
   Admin aprueba el depósito MXN y se acreditan x10 coins. Al pedir se
   descuentan coins; si SMM falla/cancela/reembolsa, vuelven solos.
   Saldo en centésimas de coin. Nunca se acredita solo por foto. */
const coinCents=v=>Math.round(Number(v||0)*100);
const centsCoins=v=>Math.round(Number(v||0))/100;
/* Niveles VIP por coins realmente gastados (servidor manda).
   Sin descuento: el piso 73.248% no se toca. Beneficios: prioridad
   soporte/rescate, recarga mínima menor y etiqueta anticipada. */
const KRAVE_LEVELS=[
 {id:'nuevo',name:'Nuevo',rank:0,minSpent:0,minRecharge:10000,priority:'normal'},
 {id:'bronce',name:'Bronce',rank:1,minSpent:10000,minRecharge:7500,priority:'prioritaria'},
 {id:'plata',name:'Plata',rank:2,minSpent:50000,minRecharge:5000,priority:'alta'},
 {id:'oro',name:'Oro',rank:3,minSpent:150000,minRecharge:2500,priority:'máxima'},
 {id:'diamante',name:'Diamante',rank:4,minSpent:500000,minRecharge:1000,priority:'ultra'}
];
function levelInfo(spentCoins,floorId=null){
 const spent=Math.max(0,Math.round(Number(spentCoins||0)*100)/100);
 let earned=KRAVE_LEVELS[0];for(const l of KRAVE_LEVELS)if(spent>=l.minSpent)earned=l;
 const floor=KRAVE_LEVELS.find(l=>l.id===floorId)||null;
 const cur=floor&&floor.rank>earned.rank?floor:earned;
 const granted=cur.rank>earned.rank;
 const next=KRAVE_LEVELS[cur.rank+1]||null;
 /* Insignia otorgada (Jimena Oro): el gasto mostrado y el avance al
    siguiente nivel siguen siendo reales; nunca se inventan coins gastados. */
 const progress=next?Math.min(100,Math.max(0,Math.round((granted?(spent/next.minSpent):((spent-cur.minSpent)/(next.minSpent-cur.minSpent)))*1000)/10)):100;
 return{id:cur.id,name:cur.name,rank:cur.rank,spentCoins:spent,earnedId:earned.id,granted,minRecharge:cur.minRecharge,priority:cur.priority,next:next?{id:next.id,name:next.name,minSpent:next.minSpent,missingCoins:Math.max(0,Math.round((next.minSpent-spent)*100)/100)}:null,progress};
}
function spentFromTransactions(txs){let cents=0;for(const t of txs||[]){const a=Number(t.amountCents||0);if(t.type==='order'&&a<0)cents+=-a;else if(t.type==='refund'&&a>0)cents-=a;}return Math.max(0,cents);}
function walletLevel(w){const cents=w?.lifetimeSpentCents!=null?Number(w.lifetimeSpentCents||0):spentFromTransactions(w?.transactions);return levelInfo(centsCoins(Math.max(0,cents)),w?.levelFloor||null);}
async function ensureWalletLevel(env,username,wallet=null){
 const w=wallet||await getWallet(env,username);
 if(username==='Admin')return{wallet:w,level:null};
 let dirty=false;
 if(w.lifetimeSpentCents==null){
  let cents=spentFromTransactions(w.transactions);
  try{const orders=(await listOrders(env)).filter(o=>o.username===username);const oc=orders.reduce((a,o)=>a+coinCents(Math.max(0,Number(o.coinsCharged||0)-Number(o.coinsRefunded||0))),0);cents=Math.max(cents,oc);}catch{}
  w.lifetimeSpentCents=cents;dirty=true;
 }
 /* Karmean otorgó a Jimena insignia Oro (2026-12-25). Piso de nivel,
    no gasto inventado: Diamante exige 500,000 coins realmente gastados. */
 if(String(username).toLowerCase()==='jimena'&&w.levelFloor!=='oro'&&w.levelFloor!=='diamante'){w.levelFloor='oro';dirty=true;}
 if(dirty&&env.KRAVE_SMM)await saveWallet(env,w).catch(()=>{});
 return{wallet:w,level:walletLevel(w)};
}
async function getWallet(env,username){
 const raw=env.KRAVE_SMM?await env.KRAVE_SMM.get('wallet:'+username,'json').catch(()=>null):null;
 return walletFromRaw(env,username,raw);
}
async function walletFromRaw(env,username,raw){
 if(!raw||!Number.isFinite(raw.balanceCents))return{username,balanceCents:0,transactions:[],coinScaleVersion:COIN_SCALE_VERSION,updatedAt:null,lifetimeSpentCents:null,levelFloor:null};
 const w={username,balanceCents:raw.balanceCents,transactions:Array.isArray(raw.transactions)?raw.transactions:[],coinScaleVersion:raw.coinScaleVersion||1,updatedAt:raw.updatedAt||null,migratedAt:raw.migratedAt||null,lifetimeSpentCents:raw.lifetimeSpentCents==null?null:Number(raw.lifetimeSpentCents||0),levelFloor:raw.levelFloor||null};
 if(w.coinScaleVersion!==COIN_SCALE_VERSION){
  /* Migración única v1->v2: saldo e historial existentes x10, una sola vez. */
  w.balanceCents=Math.round(w.balanceCents*COINS_PER_MXN);
  w.transactions=w.transactions.map(t=>({...t,amountCents:Math.round(Number(t.amountCents||0)*COINS_PER_MXN),balanceAfterCents:Math.round(Number(t.balanceAfterCents||0)*COINS_PER_MXN)}));
  w.coinScaleVersion=COIN_SCALE_VERSION;w.migratedAt=new Date().toISOString();
  if(env.KRAVE_SMM)await saveWallet(env,w);
 }
 return w;
}
async function saveWallet(env,w){w.coinScaleVersion=COIN_SCALE_VERSION;w.updatedAt=new Date().toISOString();w.transactions=(w.transactions||[]).slice(0,200);await env.KRAVE_SMM.put('wallet:'+w.username,JSON.stringify(w));return w;}
function publicWallet(w,admin=false){const coins=centsCoins(w.balanceCents);return{username:w.username,coins,coinsPerMXN:COINS_PER_MXN,level:w.username==='Admin'?null:walletLevel(w),...(admin?{balanceMXN:coinsToMXN(coins)}:{}),transactions:(w.transactions||[]).slice(0,50).map(t=>({id:t.id,type:t.type,coins:centsCoins(t.amountCents),balanceAfter:centsCoins(t.balanceAfterCents),note:brandText(t.note||''),ref:t.ref||null,createdAt:t.createdAt}))};}
const walletLocks=new Map();
async function walletMove(env,username,amountCents,type,note,ref){
 /* Serializa movimientos del mismo cliente en esta instancia: dos pedidos
    simultáneos no pueden gastar el mismo saldo. El saldo se revalida dentro. */
 const prev=walletLocks.get(username)||Promise.resolve();let release;const gate=new Promise(r=>release=r),queued=prev.then(()=>gate);walletLocks.set(username,queued);await prev;
 try{return await walletMoveUnlocked(env,username,amountCents,type,note,ref);}
 finally{release();if(walletLocks.get(username)===queued)walletLocks.delete(username);}
}
async function walletMoveUnlocked(env,username,amountCents,type,note,ref){
 if(!env.KRAVE_SMM)throw Object.assign(new Error('Wallet no configurada'),{status:503});
 amountCents=Math.round(amountCents);
 const w=await getWallet(env,username);
 if(ref){const dup=w.transactions.find(t=>t.ref===ref&&t.type===type);if(dup)return{wallet:w,transaction:dup,duplicate:true};}
 if(amountCents<0&&w.balanceCents+amountCents<0)throw Object.assign(new Error(`Coins insuficientes: tienes ${centsCoins(w.balanceCents)} y necesitas ${centsCoins(-amountCents)}. Recarga ${centsCoins(-amountCents-w.balanceCents)} coins.`),{status:409,coins:centsCoins(w.balanceCents),needed:centsCoins(-amountCents),missing:centsCoins(-amountCents-w.balanceCents)});
 w.balanceCents+=amountCents;
 if(w.lifetimeSpentCents==null)w.lifetimeSpentCents=spentFromTransactions(w.transactions);
 if(type==='order'&&amountCents<0)w.lifetimeSpentCents+= -amountCents;
 else if(type==='refund'&&amountCents>0)w.lifetimeSpentCents=Math.max(0,w.lifetimeSpentCents-amountCents);
 const tx={id:payCode().replace('KRAVE-','KRAVE-TX-'),type,amountCents,balanceAfterCents:w.balanceCents,note:String(note||'').slice(0,160),ref:ref||null,createdAt:new Date().toISOString()};
 w.transactions.unshift(tx);await saveWallet(env,w);
 if(type!=='order'){const coins=centsCoins(Math.abs(amountCents));const sign=amountCents>=0?'+':'−';await notifyKrave(env,['admin',username],'coins',amountCents>=0?'🪙 Coins recibidos':'🪙 Coins ajustados',`@${username} · ${sign}${coins.toLocaleString('es-MX')} coins · ${brandText(note||type)}`,'tx:'+tx.id);}
 return{wallet:w,transaction:tx,duplicate:false};
}
async function walletSetBalance(env,username,targetCents,type,note){
 /* Saldo exacto/cancelar coins: el delta se calcula DENTRO del candado
    del cliente, así nunca pisa un pedido/recarga simultáneo. */
 const prev=walletLocks.get(username)||Promise.resolve();let release;const gate=new Promise(r=>release=r),queued=prev.then(()=>gate);walletLocks.set(username,queued);await prev;
 try{
  if(!env.KRAVE_SMM)throw Object.assign(new Error('Wallet no configurada'),{status:503});
  const w=await getWallet(env,username),beforeCents=w.balanceCents,deltaCents=Math.round(targetCents)-beforeCents;
  if(!deltaCents)return{wallet:w,transaction:null,duplicate:false,beforeCents,deltaCents:0};
  const moved=await walletMoveUnlocked(env,username,deltaCents,type,note,null);
  return{...moved,beforeCents,deltaCents};
 }finally{release();if(walletLocks.get(username)===queued)walletLocks.delete(username);}
}
function rechargeCode(coins){const a='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';const b=new Uint8Array(6);crypto.getRandomValues(b);return `KRAVE-${Math.round(Number(coins)||0)}-${[...b].map(x=>a[x%a.length]).join('')}`;}
async function getRecharge(env,code){return env.KRAVE_SMM?await env.KRAVE_SMM.get('recharge:'+code,'json').catch(()=>null):null;}
async function saveRecharge(env,r){await splitReceipt(env,'recharge',r.code,r,60*60*24*180);await env.KRAVE_SMM.put('recharge:'+r.code,JSON.stringify(r),{expirationTtl:60*60*24*180});const idx=await env.KRAVE_SMM.get('recharge-index','json').catch(()=>[])||[];if(!idx.includes(r.code)){idx.unshift(r.code);await env.KRAVE_SMM.put('recharge-index',JSON.stringify(idx.slice(0,300)));}return r;}
function correspondingCoins(r){return r.status==='approved'&&r.coinsCredited!=null?(r.coinScaleVersion===COIN_SCALE_VERSION?Number(r.coinsCredited):mxnToCoins(r.approvedMXN||r.coinsCredited)):mxnToCoins(r.amountMXN||coinsToMXN(r.coins||0));}
function publicRecharge(r,admin=false){
 const{receipt,...rest}=r;const out={...rest,hasReceipt:!!receipt,...(admin&&receipt?{receipt}:{})};
 /* Recargas v1: el depósito MXN es el mismo, los coins se muestran x10. */
 out.coins=correspondingCoins(r);out.coinsToCredit=correspondingCoins(r);out.needsDecision=['pending','receipt_uploaded'].includes(r.status);
 if(r.coinsCredited!=null)out.coinsCredited=r.coinScaleVersion===COIN_SCALE_VERSION?r.coinsCredited:mxnToCoins(r.approvedMXN||r.coinsCredited);
 out.coinsPerMXN=COINS_PER_MXN;
 if(!admin){delete out.amountMXN;delete out.approvedMXN;delete out.fraud;} /* cliente solo coins, sin detalle antifraude */
 return out;
}
async function listRecharges(env,username=null){
 const idx=await env.KRAVE_SMM.get('recharge-index','json').catch(()=>[])||[];
 const codes=(Array.isArray(idx)?idx:[]).slice(0,200);
 const rows=await storeGetManyAll(env,codes.map(c=>'recharge:'+c));
 const out=[];
 for(const code of codes){
  const r=rows.get('recharge:'+code);if(!r)continue;
  if(r.receipt?.dataUrl)await saveRecharge(env,r).catch(()=>{}); /* migración única: comprobante fuera del registro */
  if(!username||r.username===username)out.push(r);
 }
 return out;
}
function rechargeExpired(r,now=Date.now()){const exp=Date.parse(r.expiresAt||'');if(Number.isFinite(exp))return exp<=now;const created=Date.parse(r.createdAt||'');return Number.isFinite(created)&&now-created>86400000;}
/* ===== Inteligencia antifraude de comprobantes =====
   Huella SHA-256 del archivo: el mismo comprobante reusado en otra
   recarga/cuenta se detecta aunque cambie el nombre. Nivel crítico si
   ya fue aprobado antes; alto si está pendiente o fue rechazado.
   Aprobar con alerta exige override explícito de Karmean. */
async function receiptHash(dataUrl){try{const b64=String(dataUrl||'').split(',')[1]||'';if(!b64)return'';const bin=atob(b64);const bytes=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);const dig=await crypto.subtle.digest('SHA-256',bytes);return[...new Uint8Array(dig)].map(x=>x.toString(16).padStart(2,'0')).join('');}catch{return'';}}
async function fraudCheckRecharge(env,r){
 const hash=r.receipt?.hash||(r.receipt?.dataUrl?await receiptHash(r.receipt.dataUrl):'');
 if(r.receipt&&hash&&!r.receipt.hash)r.receipt.hash=hash;
 const all=await listRecharges(env).catch(()=>[]);
 const dupes=hash?all.filter(o=>o.code!==r.code&&o.receipt&&(o.receipt.hash===hash)):[] ;
 /* legado sin huella: comparar archivo idéntico */
 if(hash&&r.receipt?.dataUrl)for(const o of all){if(o.code!==r.code&&o.receipt?.dataUrl&&!o.receipt.hash&&o.receipt.dataUrl===r.receipt.dataUrl&&!dupes.includes(o))dupes.push(o);}
 const reasons=[];let level='ok';
 if(dupes.some(o=>o.status==='approved')){level='critical';reasons.push('Este comprobante ya fue aprobado en otra recarga');}
 else if(dupes.length){level='high';reasons.push('Este comprobante ya se usó en otra recarga');}
 const dayAgo=Date.now()-86400000;
 const recent=all.filter(o=>o.username===r.username&&o.receipt&&Date.parse(o.receipt.uploadedAt||o.createdAt||0)>=dayAgo).length;
 if(recent>=3){if(level==='ok')level='medium';reasons.push(recent+' comprobantes de esta cuenta en 24 h');}
 if(r.receipt?.uploadedAt&&r.expiresAt&&Date.parse(r.receipt.uploadedAt)>Date.parse(r.expiresAt)){if(level==='ok')level='medium';reasons.push('Comprobante subido después de vencer el código');}
 return{level,reasons,duplicates:dupes.slice(0,5).map(o=>({code:o.code,username:o.username,status:o.status,coins:correspondingCoins(o)})),recentReceipts24h:recent,checkedAt:new Date().toISOString()};
}
async function intelligenceAudit(env){
 const [services,rs]=await Promise.all([catalog(env).catch(()=>[]),listRecharges(env).catch(()=>[])]);
 const priced=services.filter(x=>x._effEnabled&&x._effPrice>0);
 const below=priced.filter(x=>x._effPrice+1e-9<(x._minSafePrice||0));
 const margins=priced.map(x=>x._marginRatio||0).filter(v=>v>0).sort((a,b)=>a-b);
 const flagged=[];
 for(const r of rs.filter(x=>x.receipt&&['receipt_uploaded','pending'].includes(x.status)).slice(0,30)){const f=r.fraud?.level&&r.fraud.level!=='ok'?r.fraud:await fraudCheckRecharge(env,r);if(f.level!=='ok')flagged.push({code:r.code,username:r.username,coins:correspondingCoins(r),level:f.level,reasons:f.reasons,duplicates:f.duplicates});}
 return{ok:true,checkedAt:new Date().toISOString(),
  price:{rule:'margen mínimo 73.248% en todo',services:services.length,priced:priced.length,belowFloor:below.length,belowFloorIds:below.slice(0,10).map(x=>x.id),minMarginRatio:margins[0]||null,medianMarginRatio:margins.length?margins[Math.floor(margins.length/2)]:null},
  fraud:{rule:'huella SHA-256 de comprobante, duplicados bloquean aprobación sin override',pendingWithReceipt:rs.filter(x=>x.status==='receipt_uploaded').length,flagged}};
}
async function cleanupRecharges(env,rs,bank){const now=Date.now();for(const r of rs){if(r.status!=='pending'||r.receipt)continue;const reason=!methodConfigured(bank,r.method||'bank')?'method_unavailable':rechargeExpired(r,now)?'expired':'';if(!reason)continue;r.status='cancelled';r.cancelledAt=new Date(now).toISOString();r.cancelReason=reason;await saveRecharge(env,r);}return rs;}
function visibleClientRecharges(rs,bank,u){const pay=u?userPermissions(u).pay:null;return rs.filter(r=>r.status==='receipt_uploaded'||(r.status==='pending'&&methodConfigured(bank,r.method||'bank')&&(!pay||pay[r.method||'bank']!==false)&&!rechargeExpired(r))).sort((a,b)=>Date.parse(b.createdAt||0)-Date.parse(a.createdAt||0)).slice(0,1);}
async function refundOrderCoins(env,o,amountCents,note,ref){
 amountCents=Math.min(Math.round(amountCents),Math.max(0,coinCents(o.coinsCharged||0)-coinCents(o.coinsRefunded||0)));
 if(!amountCents||!o.username||o.username==='Admin')return o;
 const moved=await walletMove(env,o.username,amountCents,'refund',note,ref);
 o.coinsRefunded=centsCoins(coinCents(o.coinsRefunded||0)+amountCents);
 o.walletBalanceAfter=centsCoins(moved.wallet.balanceCents);
 if(coinCents(o.coinsRefunded)>=coinCents(o.coinsCharged||0))o.paymentStatus='refunded';else o.paymentStatus='partial_refund';
 return o;
}
async function retryPendingRefunds(env,orders){
 for(const o of orders||[]){
  if(o.providerOrder||!o.username||o.username==='Admin'||!o.coinsCharged)continue;
  const remaining=Math.max(0,coinCents(o.coinsCharged)-coinCents(o.coinsRefunded||0));
  if(remaining>0&&['send_failed','refund_pending'].includes(o.status)){
   try{await refundOrderCoins(env,o,remaining,'Reembolso automático: KraveAI no aceptó el pedido',o.retryRefundRef||('refund:'+o.id));o.status='send_failed';o.providerStatus='No se envió';if(o.retryState==='refund_pending')o.retryState='failed';await saveOrder(env,o,{index:false});}catch{}
  }
 }
 return orders;
}

/* v247: reenvío Admin de un pedido cliente que no salió y ya fue
   reembolsado completo. Conserva servicio/link/cantidad/coins originales
   (incluido descuento combo). Primero saldo operativo real; después marca
   el intento, debita una vez con referencia única y solo entonces envía.
   Si el envío falla, regresa ese débito una vez y vuelve a send_failed. */
const retryOrderLocks=new Map();
async function adminRetryFailedOrder(env,input){
 const id=String(input?.id||input?.orderId||'').trim();
 if(!id)throw Object.assign(new Error('Falta el pedido a reenviar'),{status:400});
 const prev=retryOrderLocks.get(id)||Promise.resolve();let release;const gate=new Promise(r=>release=r),queued=prev.then(()=>gate);retryOrderLocks.set(id,queued);await prev;
 try{return await adminRetryFailedOrderUnlocked(env,id);}
 finally{release();if(retryOrderLocks.get(id)===queued)retryOrderLocks.delete(id);}
}
async function adminRetryFailedOrderUnlocked(env,id){
 let o=await getOrder(env,id);
 if(!o)throw Object.assign(new Error('Pedido no encontrado'),{status:404});
 if(!o.username||o.username==='Admin')throw Object.assign(new Error('Solo se pueden reenviar pedidos de cliente, no de Admin'),{status:409,orderRecord:publicOrder(o,true)});
 if(o.providerOrder){
  return{ok:true,duplicate:true,alreadySent:true,order:o.providerOrder,record:publicOrder(o,true),wallet:publicWallet(await getWallet(env,o.username),true),coinsCharged:o.coinsCharged||0};
 }
 const chargedCents=coinCents(o.coinsCharged||0),refundedCents=coinCents(o.coinsRefunded||0);
 const retryAgeMs=Date.now()-(Date.parse(o.retryStartedAt||0)||0);
 let resumingDebited=o.status==='retry_sending'&&o.retryState==='debited'&&o.retryAttemptId&&o.retryDebitRef;
 if(o.status==='retry_sending'&&o.retryState==='marked'&&o.retryAttemptId&&o.retryDebitRef&&retryAgeMs>=10*60000){
  const w=await getWallet(env,o.username).catch(()=>null);
  if(w&&(w.transactions||[]).some(t=>t.ref===o.retryDebitRef&&t.type==='order')){
   /* El débito sí entró y aún no se llamaba al envío: se resume el mismo intento. */
   o.coinsRefunded=0;o.paymentStatus='coins_paid';o.retryState='debited';resumingDebited=true;
  }
 }
 if(o.status==='retry_sending'&&!resumingDebited){
  if(o.retryState==='provider_sending'&&retryAgeMs>10*60000)throw Object.assign(new Error('El reenvío anterior quedó en un estado ambiguo y no se repitió para no duplicar el pedido. Revisa el historial antes de intentarlo otra vez.'),{status:409,orderRecord:publicOrder(o,true)});
  if(retryAgeMs<10*60000)throw Object.assign(new Error('Este pedido ya se está reenviando. Espera a que termine para no duplicarlo.'),{status:409,orderRecord:publicOrder(o,true)});
  /* Marcado viejo sin débito confirmado: se puede iniciar un intento nuevo. */
  o.status='send_failed';o.providerStatus='No se envió';o.retryState='failed';
 }
 if(o.status!=='send_failed'&&!resumingDebited)throw Object.assign(new Error('Solo se puede reenviar un pedido que quedó como “No se envió”'),{status:409,orderRecord:publicOrder(o,true)});
 if(o.ownService||Number(o.service)===OWN_IG_SERVICE_ID)throw Object.assign(new Error('Los comentarios de cuentas propias no se reenvían por esta ruta'),{status:409,orderRecord:publicOrder(o,true)});
 if(!(chargedCents>0))throw Object.assign(new Error('El pedido no tiene coins originales para cobrar'),{status:409,orderRecord:publicOrder(o,true)});
 if(!resumingDebited&&refundedCents<chargedCents)throw Object.assign(new Error('El pedido no está reembolsado completo; no se reenvió ni se cobró nada'),{status:409,orderRecord:publicOrder(o,true)});
 const user=await getUser(env,o.username).catch(()=>null);
 if(!user||user.active===false)throw Object.assign(new Error('La cuenta del cliente no está activa; no se reenvió ni se cobró nada'),{status:409,orderRecord:publicOrder(o,true)});
 const prep=await preparedCatalog(env),svc=prep.byId.get(Number(o.service));
 if(!svc)throw Object.assign(new Error('El servicio original ya no existe en el catálogo; no se reenvió ni se cobró nada'),{status:409,orderRecord:publicOrder(o,true)});
 const sale=effectivePrice(svc,prep.prices);
 if(!sale.enabled||!(sale.price>0))throw Object.assign(new Error('El servicio original está pausado; no se reenvió ni se cobró nada'),{status:409,orderRecord:publicOrder(o,true)});
 const quantity=Number(o.quantity);
 const providerMin=Math.max(1,Number(svc._providerMin||svc.min||1)),providerMax=Number(svc.max||0);
 if(!Number.isInteger(quantity)||quantity<providerMin||(providerMax&&quantity>providerMax))throw Object.assign(new Error('La cantidad original ya no es válida para este servicio; no se reenvió ni se cobró nada'),{status:409,orderRecord:publicOrder(o,true)});
 let link;
 try{link=validateNetworkLink(svc,o.link).url;}catch(e){throw Object.assign(new Error('El enlace original ya no es válido para esta red; no se reenvió ni se cobró nada'),{status:409,orderRecord:publicOrder(o,true)});}
 let customLines=null;
 try{customLines=parseCustomComments(svc,{comments:o.commentsText||''});}catch(e){throw Object.assign(new Error('Los comentarios originales ya no son válidos; no se reenvió ni se cobró nada'),{status:409,orderRecord:publicOrder(o,true)});}
 if(customLines&&customLines.length!==quantity)throw Object.assign(new Error('La cantidad de comentarios originales no coincide; no se reenvió ni se cobró nada'),{status:409,orderRecord:publicOrder(o,true)});
 const retryRuns=Math.max(1,Number(o.runs)||1);
 if(coinsToMXN(centsCoins(chargedCents))+1e-9<svc._minSafePrice*quantity*retryRuns/1000)throw Object.assign(new Error('El costo actual ya no deja la ganancia mínima con los coins originales; no se reenvió ni se cobró nada. Revisa el precio antes de reintentarlo.'),{status:409,orderRecord:publicOrder(o,true)});
 let guardRetry;
 try{guardRetry=await reserveCheck(env,[{svc,quantity,runs:o.runs}],{username:o.username,adminView:true,label:'Reenvío pedido '+o.id});}
 catch(e){e.orderRecord=publicOrder(o,true);throw e;}
 const estimatedCostUSD=guardRetry.totalCostUSD,providerBalanceUSD=guardRetry.balanceUSD;
 const walletBefore=await getWallet(env,o.username);
 if(!resumingDebited&&walletBefore.balanceCents<chargedCents){
  throw Object.assign(new Error(`Coins insuficientes: @${o.username} tiene ${centsCoins(walletBefore.balanceCents)} y el reenvío cobra ${centsCoins(chargedCents)} coins originales. No se envió nada.`),{status:409,orderRecord:publicOrder(o,true),coins:centsCoins(walletBefore.balanceCents),needed:centsCoins(chargedCents),missing:centsCoins(chargedCents-walletBefore.balanceCents),providerBalanceUSD,estimatedCostUSD});
 }
 const attemptId=resumingDebited?o.retryAttemptId:crypto.randomUUID();
 const debitRef=resumingDebited?o.retryDebitRef:('retry-order:'+o.id+':'+attemptId);
 const refundRef='retry-refund:'+o.id+':'+attemptId;
 let debit=null;
 if(!resumingDebited){
  o.retryPreviousError=o.lastError||null;
  o.status='retry_sending';o.providerStatus='Reenviando';
  o.retryState='marked';o.retryAttemptId=attemptId;o.retryDebitRef=debitRef;o.retryRefundRef=refundRef;
  o.retryStartedAt=new Date().toISOString();o.lastError=null;
  await saveOrder(env,o,{index:false});
  try{
   debit=await walletMove(env,o.username,-chargedCents,'order',`Reenvío pedido ${o.id} · ${brandText(o.serviceName||svc.name||'KraveAI')}`,debitRef);
  }catch(e){
   o.status='send_failed';o.providerStatus='No se envió';o.retryState='failed';o.lastError=brandText(e.message||'No se pudo cobrar el reenvío');
   await saveOrder(env,o,{index:false}).catch(()=>{});
   throw Object.assign(new Error(brandText(e.message||'No se pudo cobrar el reenvío')),{status:e.status||409,orderRecord:publicOrder(o,true),coins:e.coins??null,needed:e.needed??centsCoins(chargedCents),missing:e.missing??null,providerBalanceUSD,estimatedCostUSD});
  }
  o.coinsRefunded=0;o.paymentStatus='coins_paid';
  o.walletBalanceAfter=centsCoins(debit.wallet.balanceCents);
  o.level=walletLevel(debit.wallet);o.levelRank=o.level.rank;
  o.retryState='debited';o.retryDebitedAt=new Date().toISOString();
  try{await saveOrder(env,o,{index:false});}
  catch(e){
   /* Todavía no se llamó al envío: regresar el débito una vez. */
   try{await refundOrderCoins(env,o,chargedCents,'Reembolso automático: no se pudo registrar el reenvío',refundRef);}catch{}
   o.status=coinCents(o.coinsRefunded)>=chargedCents?'send_failed':'refund_pending';
   o.providerStatus='No se envió';o.retryState=o.status==='send_failed'?'failed':'refund_pending';
   o.lastError='No se pudo registrar el reenvío; coins regresados';
   await saveOrder(env,o,{index:false}).catch(()=>{});
   throw Object.assign(new Error(o.lastError),{status:503,orderRecord:publicOrder(o,true),providerBalanceUSD,estimatedCostUSD});
  }
 }else{
  debit={wallet:walletBefore,duplicate:true};
 }
 o.retryState='provider_sending';o.retryProviderStartedAt=new Date().toISOString();
 try{await saveOrder(env,o,{index:false});}
 catch(e){
  try{await refundOrderCoins(env,o,chargedCents,'Reembolso automático: no se pudo registrar el reenvío',refundRef);}catch{}
  o.status=coinCents(o.coinsRefunded)>=chargedCents?'send_failed':'refund_pending';
  o.providerStatus='No se envió';o.retryState=o.status==='send_failed'?'failed':'refund_pending';
  o.lastError='No se pudo registrar el reenvío; coins regresados';
  await saveOrder(env,o,{index:false}).catch(()=>{});
  throw Object.assign(new Error(o.lastError),{status:503,orderRecord:publicOrder(o,true),providerBalanceUSD,estimatedCostUSD});
 }
 const extra={service:String(svc.id),link,quantity:String(quantity)};
 if(customLines)extra.comments=customLines.join('\n');
 if(o.runs&&svc.dripfeed){extra.runs=String(Math.max(1,Number(o.runs)));extra.interval=String(Math.max(1,Number(o.interval||60)));}
 let sent;
 try{
  sent=await provider(env,'add',extra);
  if(!sent?.order)throw Object.assign(new Error('KraveAI no devolvió número de pedido'),{status:502});
  reserveSpendCached(estimatedCostUSD);
 }catch(e){
  const cleanError=brandText(e.message||'No se pudo enviar con KraveAI');
  let refunded=false;
  try{await refundOrderCoins(env,o,chargedCents,'Reembolso automático: el reenvío no fue aceptado',refundRef);refunded=coinCents(o.coinsRefunded)>=chargedCents;}catch{}
  o.retryCount=Number(o.retryCount||0)+1;o.retriedAt=new Date().toISOString();
  o.status=refunded?'send_failed':'refund_pending';
  o.providerStatus='No se envió';o.retryState=refunded?'failed':'refund_pending';
  o.lastError=cleanError;
  o.history=[...(o.history||[]),{at:o.retriedAt,status:'send_failed',delivered:0,remains:quantity,retry:true}].slice(-30);
  await saveOrder(env,o,{index:false}).catch(()=>{});
  throw Object.assign(new Error('No se reenvió: '+cleanError+(refunded?` · Se regresaron ${centsCoins(chargedCents)} coins a @${o.username}.`:' · Los coins quedaron en reembolso automático.')),{status:e.status||502,orderRecord:publicOrder(o,true),wallet:publicWallet(await getWallet(env,o.username),true),providerBalanceUSD,estimatedCostUSD});
 }
 /* Aceptado: desde aquí jamás se reembolsa por un fallo local. */
 o.providerOrder=sent.order;o.orderedAt=new Date().toISOString();
 o.status='Pending';o.providerStatus='Pending';o.lastError=null;
 o.coinsRefunded=0;o.paymentStatus='coins_paid';
 o.retryCount=Number(o.retryCount||0)+1;o.retriedAt=o.orderedAt;o.retryState='sent';
 o.delivered=null;o.remains=null;o.startCount=null;o.completedAt=null;o.monitorErrors=0;
 o.serviceRefill=!!svc.refill;o.serviceCancel=!!svc.cancel;
 o.expectedStartHours=svc._stats?.startHours??o.expectedStartHours??null;
 o.speedPerDay=svc._stats?.speedMax??o.speedPerDay??null;
 o.history=[...(o.history||[]),{at:o.orderedAt,status:'Pending',delivered:null,remains:null,retry:true}].slice(-30);
 try{await saveOrder(env,o,{index:false});}catch{await saveOrder(env,o,{index:false}).catch(()=>{});}
 try{o=await refreshOrder(env,o);}catch{await saveOrder(env,o,{index:false}).catch(()=>{});}
 await notifyOrder(env,o,'order_created','📦 Pedido enviado',`${brandText(o.serviceName||svc.name||'Pedido KraveAI')} · ${quantity.toLocaleString('es-MX')} · @${o.username}`,'order-created:'+o.id+':retry:'+attemptId).catch(()=>null);
 return{ok:true,duplicate:false,order:sent.order,record:publicOrder(o,true),wallet:publicWallet(await getWallet(env,o.username),true),coinsCharged:centsCoins(chargedCents),providerBalanceUSD,estimatedCostUSD};
}

/* Cuentas creadas por Admin: usuario + contraseña con PBKDF2 y sesión revocable.
   El cliente nunca ve costo proveedor ni funciones Admin. */
const b64uBytes=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const bytesB64u=s=>Uint8Array.from(atob(String(s).replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const normUsername=v=>String(v||'').trim().toLowerCase().replace(/^@/,'');
async function hashPassword(password,saltB64,iterations=100000){
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(String(password)),'PBKDF2',false,['deriveBits']);
 const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:bytesB64u(saltB64),iterations},key,256);
 return b64uBytes(bits);
}
async function makePassword(password){const salt=b64uBytes(crypto.getRandomValues(new Uint8Array(16)));return{salt,iterations:100000,hash:await hashPassword(password,salt,100000)};}
/* Permisos por cuenta que Admin prende/apaga desde Cuentas:
   Clientes, VIP y métodos de pago (transferencia/tarjeta/Binance/USDT).
   Valores de arranque conservan lo ya ordenado: Jerry sin Clientes,
   Pasu y Alejandro sin transferencia. Después manda el interruptor. */
function userPermissions(u){
 const username=normUsername(u?.username);
 const p=(u&&u.permissions&&typeof u.permissions==='object')?u.permissions:{};
 const pay=(p.pay&&typeof p.pay==='object')?p.pay:{};
 return{
  clients:p.clients!=null?!!p.clients:(u&&u.canViewClients!=null?!!u.canViewClients:username!=='jerry'),
  vip:p.vip!=null?!!p.vip:true,
  pay:{
   bank:pay.bank!=null?!!pay.bank:!(username==='pasu'||username==='alejandro'),
   card:pay.card!=null?!!pay.card:true,
   binance:pay.binance!=null?!!pay.binance:true,
   usdt:pay.usdt!=null?!!pay.usdt:true
  }
 };
}
function applyUserPermissions(u,input){
 const cur=userPermissions(u);
 if(input&&typeof input==='object'){
  if(input.clients!=null)cur.clients=!!input.clients;
  if(input.vip!=null)cur.vip=!!input.vip;
  if(input.pay&&typeof input.pay==='object')for(const m of['bank','card','binance','usdt'])if(input.pay[m]!=null)cur.pay[m]=!!input.pay[m];
 }
 u.permissions=cur;u.canViewClients=cur.clients;return cur;
}
function canViewClientsUser(u){return !!u&&userPermissions(u).clients&&userPermissions(u).vip;}
function publicUser(u){if(!u)return null;const permissions=userPermissions(u);return{username:u.username,name:u.name||u.username,active:u.active!==false,canViewClients:permissions.clients&&permissions.vip,permissions,createdAt:u.createdAt,lastLoginAt:u.lastLoginAt||null};}
/* El servidor nunca entrega datos de un método apagado para esa cuenta. */
function bankForUser(bank,u){
 const out={...(bank||{})};if(!u)return out;
 const pay=userPermissions(u).pay;
 if(!pay.bank){out.clabe='';out.account='';out.holder='';}
 if(!pay.card)out.cardLink='';
 if(!pay.binance)out.binancePayId='';
 if(!pay.usdt)out.usdtAddress='';
 return out;
}
function methodsForUser(bank,u){
 const pay=u?userPermissions(u).pay:{bank:true,card:true,binance:true,usdt:true};
 return Object.fromEntries(Object.keys(RECHARGE_METHODS).map(m=>[m,!!pay[m]&&methodConfigured(bank,m)]));
}
async function getUser(env,username){return env.KRAVE_SMM?await env.KRAVE_SMM.get('user:'+username,'json').catch(()=>null):null;}
async function saveUser(env,u){await env.KRAVE_SMM.put('user:'+u.username,JSON.stringify(u));const idx=await env.KRAVE_SMM.get('users-index','json').catch(()=>[])||[];if(!idx.includes(u.username)){idx.push(u.username);await env.KRAVE_SMM.put('users-index',JSON.stringify(idx.slice(0,500)));}}
async function sessionHash(token){return b64uBytes(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(token||''))));}
async function createUserSession(env,u){const token=b64uBytes(crypto.getRandomValues(new Uint8Array(32)));const expiresAt=new Date(Date.now()+30*86400000).toISOString();await env.KRAVE_SMM.put('session:'+await sessionHash(token),JSON.stringify({username:u.username,expiresAt}),{expirationTtl:30*86400});return{token,expiresAt};}
async function sessionUser(env,req){const token=String(req.headers.get('x-krave-user')||'').trim();if(!token||!env.KRAVE_SMM)return null;const s=await env.KRAVE_SMM.get('session:'+await sessionHash(token),'json').catch(()=>null);if(!s||Date.parse(s.expiresAt)<Date.now())return null;const u=await getUser(env,s.username);return u&&u.active!==false?u:null;}

function decodeHtmlText(v){return String(v||'').replace(/\\u([0-9a-f]{4})/gi,(m,h)=>String.fromCharCode(parseInt(h,16))).replace(/\\"/g,'"').replace(/\\\//g,'/').replace(/&quot;/g,'"').replace(/&#0?39;|&apos;/g,"'").replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/\s+/g,' ').trim();}
/* Solo cuenta lo visible: coincidencia con límites de palabra (antes
   "cap" salía de "capaz/captura", "hat" de "what", "red" de "pared",
   "mar" de un nombre y "gala" de "regalo") y nunca lo negado
   ("sin sombrero" / "no lleva gorra" NO es un sombrero). */
function visibleMatch(re,hay){
 const g=new RegExp(re.source,'gi');let m;
 while((m=g.exec(hay))){
  const before=hay.slice(Math.max(0,m.index-34),m.index).toLowerCase()
   .replace(/sin duda|no s[oó]lo/g,'');
  if(/(?:^|[\s;:,(])(sin|no|nunca|ningun[ao]?|without|not|never)\s+(?:lleva|trae|usa|tiene|hay|se ve|wearing|has)?\s*[^.;,]{0,18}$/.test(before))continue;
  return m;
 }
 return null;
}
const COMMENT_DETAIL_RULES=[
 [/vestido rojo|\bred dress\b/i,'ese vestido rojo','vestido rojo'],[/vestido|\bdress\b/i,'ese vestido','vestido'],
 [/\boutfit\b|\blook\b/i,'ese outfit','outfit'],[/ducha|\bshower\b/i,'esa vibra fresca de la ducha','en la ducha'],
 [/playa|\bbeach\b|bikini|traje de baño/i,'esa vibra de playa','en la playa'],[/piscina|alberca|\bpool\b/i,'esa vibra de alberca','en la alberca'],
 [/cumpleaños|\bbirthday\b|pastel de cumple/i,'esa celebración','cumpleaños'],[/gimnasio|\bgym\b|\bworkout\b/i,'esa disciplina','en el gimnasio'],
 [/concierto|\bconcert\b|escenario|\bstage\b|cantando|\bsinging\b/i,'ese momento en el escenario','en el concierto'],
 [/\bperro\b|\bdog\b/i,'esa compañía tan tierna','con su perro'],[/\bgato\b|\bcat\b/i,'esa compañía tan tierna','con su gato'],
 [/\bcoche\b|carro|\bcar\b/i,'ese carro','con el carro'],
 [/espejo|\bmirror\b|\bselfie\b/i,'esa selfie','selfie'],[/sonrisa|sonriendo|\bsmiling\b|\bsmile\b/i,'esa sonrisa','sonriendo'],
 [/lentes de sol|\bsunglasses\b/i,'esos lentes de sol','con lentes de sol'],[/sombrero|gorra|\bhat\b|\bcap\b/i,'ese sombrero','con sombrero'],
 [/maquillaje|\bmakeup\b|labial|\blipstick\b/i,'ese maquillaje','maquillaje'],[/cabello|\bpelo\b|\bhair\b/i,'ese cabello','cabello'],
 [/\bbarba\b|bigote|\bbeard\b/i,'esa barba','barba'],
 [/\bmar\b|\bocean\b|\bsea\b/i,'ese fondo con el mar','junto al mar'],[/montaña|\bmountain\b/i,'ese paisaje','en la montaña'],
 [/ciudad|\bcity\b/i,'ese fondo de la ciudad','en la ciudad'],[/\bcalle\b|\bstreet\b/i,'ese fondo de la calle','en la calle'],[/\bnoche\b|\bnight\b|\bluces\b|\blights\b/i,'esas luces de fondo','de noche'],
 [/flores|\bflowers\b/i,'ese detalle de flores','con flores'],[/guitarra|\bguitar\b/i,'esa vibra musical','música'],
 [/en familia|\bfamily\b/i,'ese momento en familia','en familia'],[/con amigas|con amigos|\bfriends\b/i,'ese momento con amigas','con amigas'],
 [/platead|\bsilver\b|dorad|\bgolden\b|lentejuela|\bsequin\b/i,'ese brillo del look','look brillante'],
 [/\bgala\b|alfombra roja|\bred carpet\b|elegante|\belegant\b/i,'esa elegancia de gala','de gala'],
 [/árbol|arbol|\btree\b|bosque|\bforest\b/i,'ese fondo natural','fondo natural'],
 [/vestido largo|\bgown\b|\blong dress\b/i,'ese vestido largo','vestido largo'],
 [/hombros descubiertos|off[- ]shoulder|\bstrapless\b/i,'ese escote del vestido','hombros descubiertos']];
function commentDetailsFrom(text,manual=''){
 const hay=(String(text||'').split(';').map(seg=>{if(!seg.includes('|'))return seg;const parts=seg.split('|').map(x=>x.trim());return parts.length===2&&/^(no se ve|ninguno)$/i.test(parts[1])?parts[0]:'';}).filter(Boolean).join(';'))+' '+String(manual||'');const details=[],labels=[];
 const COLORS=[[/negr[oa]|\bblack\b/i,'negro'],[/blanc[oa]|\bwhite\b/i,'blanco'],[/roj[oa]|\bred\b/i,'rojo'],[/rosa|rosad[oa]|\bpink\b/i,'rosa'],[/verde olivo|\bolive\b/i,'verde olivo'],[/verde|\bgreen\b/i,'verde'],[/beige|crema|\bcream\b/i,'beige'],[/azul|\bblue\b/i,'azul'],[/morad[oa]|p[uú]rpura|\bpurple\b/i,'morado'],[/lila|\blilac\b/i,'lila'],[/amarill[oa]|\byellow\b/i,'amarillo'],[/dorad[oa]|\bgold\b/i,'dorado'],[/platead[oa]|\bsilver\b/i,'plateado'],[/marr[oó]n|\bbrown\b/i,'café'],[/gris|\bgray\b|\bgrey\b/i,'gris'],[/naranja|\borange\b/i,'naranja'],[/turquesa|\bteal\b/i,'turquesa']];
 const nearestColor=(around,center)=>{let best=null,bd=1e9;for(const[cre,c]of COLORS){const cm=visibleMatch(cre,around);if(!cm)continue;const d=Math.abs(cm.index-center);if(d<bd){bd=d;best=c;}}return best;};
 const GARMENTS=[[/vestido|\bdress\b/i,'vestido'],[/conjunto|\boutfit\b|\blook\b/i,'outfit'],[/blusa|\bblouse\b/i,'blusa'],[/\btop\b/i,'top'],[/falda|\bskirt\b/i,'falda'],[/pantal[oó]n|\bpants\b|\bjeans\b/i,'pantalón'],[/\bshorts?\b/i,'short'],[/bikini|traje de ba[ñn]o|\bswimsuit\b/i,'traje de baño'],[/camiseta|playera|camisa|\bshirt\b|\bt-shirt\b/i,'camisa'],[/chaqueta|\bjacket\b/i,'chaqueta'],[/sudadera|\bhoodie\b/i,'sudadera'],[/tacones|\bheels\b/i,'tacones'],[/sandalias|\bsandals\b/i,'sandalias'],[/zapatos|\bshoes\b|\bsneakers\b/i,'zapatos'],[/\bmedias\b|\btights\b|\bleggings\b/i,'medias'],[/\btraje\b|\bsuit\b/i,'traje']];
 const low=hay.toLowerCase();
 const FEMG=new Set(['blusa','falda','camisa','chaqueta','sudadera']);
 for(const[gre,g]of GARMENTS){const gm=visibleMatch(gre,low);if(!gm)continue;const start=Math.max(0,gm.index-30);const around=low.slice(start,gm.index+45);const col=nearestColor(around,gm.index-start);const fem=FEMG.has(g);const colTxt=col?(fem?col.replace(/o$/,'a'):col):'';const plural=/s$/.test(g);const colPlural=col?(col.endsWith('o')?col.slice(0,-1)+'as':col.endsWith('a')?col+'s':col+'s'):'';const d=plural?`esas ${g}${col?' '+colPlural:''}`:(col?`${fem?'esa':'ese'} ${g} ${colTxt}`:`${fem?'esa':'ese'} ${g}`);if(!details.includes(d)){details.push(d);labels.push(col?`${g} ${plural?colPlural:colTxt}`:g);}if(details.length>=3)break;}
 const bg=low.match(/fondo[^.;]{0,60}|background[^.;]{0,60}/);if(bg&&!/fondo\s*:\s*(no se ve|ninguno)/.test(bg[0])){const col=COLORS.find(([cre])=>visibleMatch(cre,bg[0]));const oscuro=/oscuro|dark/.test(bg[0])?' oscuro':/claro|light/.test(bg[0])?' claro':'';if(col){details.push(`ese fondo ${col[1]}${oscuro}`);labels.push(`fondo ${col[1]}${oscuro}`);}}
 const POSES=[[/agachad|\bcrouch/i,'esa pose agachada','pose agachada'],[/sentad|\bsitting\b/i,'esa pose sentada','pose sentada'],[/de pie|\bstanding\b/i,'esa pose de pie','pose de pie'],[/acostad|\blying\b/i,'esa pose acostada','pose acostada'],[/primer plano|close[- ]up/i,'ese primer plano','primer plano'],[/mirando a la c[aá]mara|looking at (the )?camera/i,'esa mirada a la cámara','mirada a cámara'],[/de espaldas|back to/i,'esa pose de espaldas','de espaldas'],[/de perfil|\bprofile\b/i,'esa pose de perfil','de perfil'],[/\bselfie\b/i,'esa selfie','selfie'],[/al rev[eé]s|upside down/i,'esa foto al revés','foto al revés']];
 for(const[re,d,l]of POSES)if(visibleMatch(re,hay)&&!details.includes(d)){details.push(d);labels.push(l);}
 if(/expresi[oó]n\s*:\s*sonriendo|sonriendo|smiling/.test(low)&&!labels.includes('sonriendo')){details.push('esa sonrisa');labels.push('sonriendo');}
 if(/expresi[oó]n\s*:\s*serio/.test(low)&&!labels.includes('expresión seria'))labels.push('expresión seria');
 const OBJECTS=[[/flores rosas|\bpink flowers\b/i,'ese detalle de flores rosas','flores rosas'],[/flores|\bflowers\b/i,'ese detalle de flores','flores'],[/tel[eé]fono|celular|\bphone\b/i,'ese celular en la foto','celular'],[/espejo|\bmirror\b/i,'ese espejo','espejo'],[/\bsilla\b|\bchair\b/i,'esa silla','silla'],[/bolso|bolsa|\bbag\b/i,'ese bolso','bolso'],[/gafas|lentes|\bsunglasses\b|\bglasses\b/i,'ese detalle de lentes','lentes'],[/sombrero|gorra|\bhat\b|\bcap\b/i,'ese sombrero','sombrero'],[/\blibro\b|\bbook\b/i,'ese libro','libro'],[/caf[eé](?![a-záéíóúñ])|\bcoffee\b/i,'ese café','café'],[/\bcollar\b|\bnecklace\b/i,'ese collar','collar'],[/aretes|\bearrings\b/i,'ese detalle de aretes','aretes']];
 for(const[re,d,l]of OBJECTS)if(visibleMatch(re,hay)&&!details.includes(d)){details.push(d);labels.push(l);}
 for(const[re,detail,label]of COMMENT_DETAIL_RULES){if(visibleMatch(re,hay)){if(!details.includes(detail))details.push(detail);if(!labels.includes(label))labels.push(label);}}
 const m=String(manual||'').trim();
 if(m&&!details.some(d=>d.toLowerCase().includes(m.toLowerCase())))details.unshift(m.length<42?('eso de '+m):m);
 /* Capa 1 literal: la visión no decide género. Solo rasgos visibles;
    el género se resuelve después con rasgos fuertes + contexto. */
 const traits=[];
 if(/cabello largo|pelo largo|long hair/.test(low))traits.push('cabello largo');
 if(/cabello corto|pelo corto|short hair/.test(low))traits.push('cabello corto');
 if(/\bbarba\b|beard/.test(low))traits.push('barba');
 if(/bigote|mustache|moustache/.test(low))traits.push('bigote');
 if(/maquillaje|makeup/.test(low))traits.push('maquillaje visible');
 if(/tatuaje|tattoo/.test(low))traits.push('tatuajes visibles');
 let mascScore=0,femScore=0;
 if(traits.includes('barba'))mascScore+=3;
 if(traits.includes('bigote'))mascScore+=3;
 if(traits.includes('maquillaje visible'))femScore+=2;
 if(traits.includes('cabello largo'))femScore+=1;
 if(/vestido|falda|bikini|tacones/.test(low))femScore+=2;
 const gender=mascScore>=3&&mascScore-femScore>=2?'hombre':femScore>=3&&femScore-mascScore>=2?'mujer':'';
 let dedup=details.filter(d=>!details.some(o=>o!==d&&o.includes(d.replace(/^(ese|esa|esas|esos) /,''))));
 dedup=[...new Set(dedup)];
 let cleanLabels=[...new Set(labels)].filter(l=>!labels.some(o=>o!==l&&o.startsWith(l+' ')));
 return{details:dedup.slice(0,8),labels:cleanLabels.slice(0,6),gender,traits};
}
async function fetchTextTimeout(url,ms=9000){
 const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),ms);
 try{const r=await fetch(url,{signal:ctl.signal,redirect:'follow',headers:{'user-agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15','accept':'text/html,application/json','accept-language':'es-MX,es;q=0.9,en;q=0.5'}});
  return{status:r.status,text:(await r.text()).slice(0,1200000)};}catch(e){return{status:0,text:''};}finally{clearTimeout(t);}
}
function igField(html,key){
 /* Instagram sirve los datos de dos formas: JSON normal y JSON escapado
    dentro de otro JSON (embed). Se buscan ambas. */
 const pats=[new RegExp('"'+key+'"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"'),
             new RegExp('\\\\"'+key+'\\\\"\\s*:\\s*\\\\"((?:\\\\\\\\.|[^\\\\"])*)\\\\"')];
 for(const re of pats){const m=html.match(re);if(m&&m[1]&&m[1]!=='null'){
  let v=m[1];try{v=JSON.parse('"'+v.replace(/\\\\"/g,'\\"')+'"');}catch(e){}
  v=decodeHtmlText(String(v).replace(/\\u0026/g,'&').replace(/\\\//g,'/'));
  if(v)return v;}}
 return '';
}
async function visionDescribe(env,bytes){
 if(!env||!env.AI||!bytes||!bytes.length)return '';
 const prompt='Describe en español, en una sola línea, SOLO rasgos literales que se ven claramente. NO decidas género, edad ni identidad; no digas hombre ni mujer. Si algo no se ve claramente, escribe no se ve; nunca supongas. Elige UN solo valor por campo; no repitas las opciones ni uses barras. Formato exacto: personas: una|varias|no se ve; rasgos: cabello largo|cabello corto|barba|bigote|maquillaje visible|tatuajes visibles o no se ve; ropa: prenda y color exacto o no se ve; fondo: color o no se ve; pose: ... o no se ve; expresion: sonriendo|serio|no se ve; objetos: solo objetos claramente visibles o ninguno; ambiente: ... o no se ve.';
 try{
  let bin='';for(let i=0;i<bytes.length;i+=32768)bin+=String.fromCharCode(...bytes.subarray(i,i+32768));
  const out=await env.AI.run('@cf/meta/llama-3.2-11b-vision-instruct',{messages:[{role:'user',content:[{type:'text',text:prompt},{type:'image_url',image_url:{url:'data:image/jpeg;base64,'+btoa(bin)}}]}],max_tokens:180});
  const text=decodeHtmlText(out?.response||out?.description||'');
  if(text)return text;
 }catch(e){}
 for(const model of ['@cf/meta/llama-3.2-11b-vision-instruct','@cf/llava-hf/llava-1.5-7b-hf','@cf/unum/uform-gen2-qwen-500m']){
  try{const out=await env.AI.run(model,{image:[...bytes],prompt,max_tokens:180});
   const text=decodeHtmlText(out?.response||out?.description||'');
   if(text)return text;}catch(e){}
 }
 return '';
}
/* Segunda mirada solo para objetos/accesorios detectados: la visión a
   veces inventa un sombrero o unos lentes. Si al preguntar directo no
   confirma que se ve claramente, el objeto se quita y ningún comentario
   lo menciona. Ante la duda, fuera. */
async function verifyVisibleObjects(env,bytes,found){
 const CHECK=[['sombrero','un sombrero o gorra'],['lentes','unos lentes o gafas'],['bolso','un bolso o bolsa'],['espejo','un espejo'],['silla','una silla'],['libro','un libro'],['café','una taza o vaso de café'],['celular','un celular o teléfono'],['flores','flores'],['flores rosas','flores rosas']];
 const present=CHECK.filter(([label])=>found.labels.includes(label)).slice(0,3);
 if(!present.length||!env||!env.AI||!bytes||!bytes.length)return found;
 let bin='';for(let i=0;i<bytes.length;i+=32768)bin+=String.fromCharCode(...bytes.subarray(i,i+32768));
 const url='data:image/jpeg;base64,'+btoa(bin);
 const results=await Promise.all(present.map(async([label,what])=>{
  try{
   const out=await env.AI.run('@cf/meta/llama-3.2-11b-vision-instruct',{messages:[{role:'user',content:[{type:'text',text:`Mira la foto con cuidado. ¿Se ve claramente ${what} en la imagen? Responde solo sí o no. Si no estás seguro, responde no.`},{type:'image_url',image_url:{url}}]}],max_tokens:8});
   const t=decodeHtmlText(out?.response||out?.description||'').toLowerCase();
   return[label,/^\s*s[ií]\b/.test(t)];
  }catch(e){return[label,false];}
 }));
 for(const[label,ok]of results){
  if(ok)continue;
  found.labels=found.labels.filter(l=>l!==label);
  found.details=found.details.filter(d=>!d.toLowerCase().includes(label));
 }
 return found;
}

/* Consenso de visión: una sola mirada a veces cambia la ropa/color.
   Se miran 2 veces; si no coinciden en género o detalles, una tercera.
   Solo sobreviven género y detalles repetidos por mayoría. */
async function consensusVision(env,bytes){
 const first=await Promise.all([visionDescribe(env,bytes),visionDescribe(env,bytes)]);
 let texts=first.filter(Boolean);
 if(!texts.length)return{vision:'',found:{details:[],labels:[],gender:''},verified:false,looks:0};
 let parsed=texts.map(x=>commentDetailsFrom(x));
 const common=(a,b)=>a.filter(x=>b.includes(x));
 const agree=parsed.length>1&&parsed[0].gender&&parsed[0].gender===parsed[1].gender&&common(parsed[0].details,parsed[1].details).length>0;
 if(!agree){const third=await visionDescribe(env,bytes);if(third){texts.push(third);parsed.push(commentDetailsFrom(third));}}
 const need=texts.length>1?2:1;
 const countBy=key=>{const m=new Map();for(const x of parsed)for(const v of new Set(x[key]))m.set(v,(m.get(v)||0)+1);return[...m].filter(([,n])=>n>=need).map(([v])=>v);};
 const genders=parsed.map(x=>x.gender).filter(Boolean);
 const gender=genders.find(g=>genders.filter(x=>x===g).length>=need)||'';
 let found={details:countBy('details').slice(0,8),labels:countBy('labels').slice(0,6),gender,traits:countBy('traits')};
 found=await verifyVisibleObjects(env,bytes,found);
 return{vision:texts.join(' | '),found,verified:!!gender||found.details.length>0||found.traits.length>0,looks:texts.length};
}

/* Capa 2 contexto: username/nombre/caption confirman género solo con
   señales fuertes. Si literal y contexto chocan, neutro. El caption
   nunca crea detalles de la foto, solo ayuda a rey/reina. */
function contextGender(name,username,caption){
 const first=String(name||'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').split(/\s+/)[0];
 const FEM=new Set(['yuya','jimena','maria','ana','sofia','valentina','camila','fernanda','alejandra','daniela','paola','karla','laura','andrea','natalia','regina','ximena','renata','isabella','victoria','gabriela','mariana','lucia','elena','carmen','rosa','patricia','claudia','veronica','monica','adriana','diana','paulina','melissa','yessica','jessica','vanessa','brenda','erika','mayra','liliana','itzel','fatima','guadalupe','alejandra']);
 const MASC=new Set(['mario','manuel','jonathan','juan','jose','luis','carlos','miguel','alejandro','fernando','ricardo','eduardo','roberto','francisco','javier','daniel','diego','andres','sergio','raul','hector','oscar','victor','omar','aldo','aaron','peso','karmean']);
 if(FEM.has(first))return'mujer';
 if(MASC.has(first))return'hombre';
 const user=String(username||'').toLowerCase().replace(/[^a-z]/g,'');
 for(const n of FEM)if(user.startsWith(n))return'mujer';
 for(const n of MASC)if(user.startsWith(n))return'hombre';
 const cap=' '+String(caption||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z ]/g,' ')+' ';
 const femIn=[...FEM].filter(n=>cap.includes(' '+n+' ')),mascIn=[...MASC].filter(n=>cap.includes(' '+n+' '));
 if(femIn.length&&!mascIn.length)return'mujer';
 if(mascIn.length&&!femIn.length)return'hombre';
 const t=(String(username||'')+' '+String(caption||'')).toLowerCase();
 if(/\b(reina|diosa|ella|galana|actriz|cantante mexicana)\b/.test(t))return'mujer';
 if(/\b(rey|galan|galán|el cantante|actor mexicano)\b/.test(t))return'hombre';
 return'';
}
async function analyzeIgLink(env,link){
 let name='',username='',context='',caption='',image='',alt='',location='';
 const raw=String(link||'').trim();const empty={read:false,name,username,context,details:[],caption,image,alt,location,detected:'',source:'',reason:'link',gender:''};
 if(!raw)return empty;
 let u;try{u=new URL(raw.startsWith('@')?'https://www.instagram.com/'+raw.slice(1)+'/':/^https?:\/\//i.test(raw)?raw:'https://'+raw);}catch{return empty;}
 if(!/(^|\.)instagram\.com$/i.test(u.hostname))return empty;
 const resolvedLink=await resolveIgExactLink(u.toString());
 if(resolvedLink)u=new URL(resolvedLink);
 const clean=u.origin+u.pathname.replace(/\/?$/,'/');
 const isPost=/\/(p|reel|tv)\//.test(u.pathname);
 /* Ruta confiable = varias fuentes públicas en paralelo y se fusionan:
    1) página (og:image/og:description), 2) embed (display_url, caption,
    accessibility_caption), 3) oEmbed (thumbnail_url, autor). Instagram
    bloquea unas u otras según el momento; con las tres casi siempre
    entra al menos la foto + el texto. */
 const routes=[clean];
 if(isPost){routes.push(clean+'embed/captioned/');routes.push('https://www.instagram.com/api/v1/oembed/?url='+encodeURIComponent(clean));}
 const pages=await Promise.all(routes.map(x=>fetchTextTimeout(x)));
 const html=pages.map(x=>x.text).join('\n');
 const pageHtml=pages[0]?.text||'',embedHtml=pages[1]?.text||'',oembedHtml=pages[2]?.text||'';
 const meta=prop=>{const m=html.match(new RegExp('<meta[^>]+(?:property|name)=["\']'+prop+'["\'][^>]+content=["\']([^"\']+)','i'))||html.match(new RegExp('<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:property|name)=["\']'+prop+'["\']','i'));return decodeHtmlText(m?.[1]||'');};
 const title=meta('og:title'),desc=meta('og:description');
 const metaIn=(src,prop)=>{const m=src.match(new RegExp('<meta[^>]+(?:property|name)=["\']'+prop+'["\'][^>]+content=["\']([^"\']+)','i'))||src.match(new RegExp('<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:property|name)=["\']'+prop+'["\']','i'));return decodeHtmlText(m?.[1]||'');};
 image=metaIn(pageHtml,'og:image')||metaIn(pageHtml,'twitter:image')||igField(oembedHtml,'thumbnail_url')||igField(embedHtml,'display_url')||igField(embedHtml,'thumbnail_src')||meta('og:image');
 alt=igField(html,'accessibility_caption')||meta('og:image:alt');
 const fullName=igField(html,'full_name')||igField(html,'author_name');
 username=igField(html,'username')||(title.match(/\(@([\w.]+)\)/)||[])[1]||(desc.match(/@([\w.]+)/)||[])[1]||'';
 location=igField(html,'location_name');
 caption=(igField(html,'text')&&igField(html,'text').length>10?igField(html,'text'):'')||desc.replace(/^[\d.,]+\s*(likes?|me gusta)[^:]*:\s*/i,'').replace(/^.*?on Instagram:\s*/i,'').replace(/^.*?en Instagram:\s*/i,'').replace(/^["“]|["”]$/g,'').trim();
 name=(fullName||(title.match(/^([^(@]+?)\s*\(@/)||[])[1]||'').trim().split(/\s+/)[0].replace(/([a-záéíóúñ])([A-ZÁÉÍÓÚÑ])/g,'$1 $2').split(/\s+/)[0]||'';
 if(!name&&username){const first=username.replace(/[._]+/g,' ').replace(/\d+/g,'').trim().split(/\s+/)[0];if(first&&first.length>2)name=first[0].toUpperCase()+first.slice(1);}
 /* Detalles SOLO de la imagen: descripción de la foto (alt) y visión.
    El caption y la ubicación nunca crean detalles: pueden mencionar
    cosas que no se ven en la foto. */
 let found={details:[],labels:[],gender:'',traits:[]};let gender='';let visionVerified=false,visionText='',imageBytes=0;
 context='';
 let source='';
 /* Visión real de la imagen cuando el binding Workers AI (AI) existe. */
 if(env&&env.AI&&image){
  try{
   /* Instagram a veces sirve og:image recortada en cuadrado; se pide
      primero la foto completa y si el CDN la rechaza, la original. */
   const fullImage=image.replace(/([?&]stp=)[^&]+/,'$1dst-jpg_e35_tt6');
   const candidates=[...new Set([fullImage,image])];let ir=null,bytes=new Uint8Array();
   for(const candidate of candidates){
    const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),9000);
    try{ir=await fetch(candidate,{signal:ctl.signal,headers:{'user-agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15','accept':'image/avif,image/webp,image/jpeg,image/png,*/*','referer':'https://www.instagram.com/'}});bytes=new Uint8Array(await ir.arrayBuffer());}catch(e){ir=null;bytes=new Uint8Array();}
    clearTimeout(t);
    if(ir?.ok&&bytes.length>3000){image=candidate;break;}
   }
   imageBytes=bytes.length;
   const consensus=ir?.ok&&bytes.length&&bytes.length<4000000?await consensusVision(env,bytes):null;
   const vision=consensus?.vision||'';
   if(vision){visionText=vision;let vf=consensus.found;visionVerified=consensus.verified;
    if(vf.gender)gender=vf.gender;
    /* La visión de la foto manda: reemplaza cualquier detalle previo. */
    found=vf;context=vf.labels.join(' · ');alt=vision;source='visión de la imagen';}
  }catch(e){}
 }
 let genderSource=gender?'rasgos visibles':'';
 if(visionVerified){const cg=contextGender(name,username,caption);if(cg&&gender&&cg!==gender){gender='';found.gender='';genderSource='conflicto: neutro';}else if(cg&&!gender){gender=cg;found.gender=cg;genderSource='contexto';}}
 if(found.details.includes('ese vestido rojo')){found.details=found.details.filter(d=>d!=='ese vestido');const li=found.labels.indexOf('vestido');if(li>-1)found.labels.splice(li,1);context=found.labels.join(' · ');}
 const read=visionVerified;
 if(!read){found={details:[],labels:[],gender:'',traits:[]};context='';gender='';genderSource='';source='';}
 return{read,visionVerified,visionText:visionText.slice(0,280),imageBytes,name,username,context,details:found.details.slice(0,8),caption:caption.slice(0,280),image,alt:(visionText||alt).slice(0,280),location,detected:read?[name,gender==='hombre'?'👨 hombre':gender==='mujer'?'👩 mujer':'',context].filter(Boolean).join(' · '):'',gender,genderSource,traits:found.traits||[],source,reason:read?'':(image?'vision_no_confirmada':'instagram_bloqueo'),ai:!!(env&&env.AI),resolvedLink:resolvedLink||'',shortcode:igShortcode(resolvedLink||clean)};
}
async function analyzeUploadedPhoto(env,dataUrl){
 const m=String(dataUrl||'').match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
 if(!m||m[2].length>2400000)return{read:false,reason:'foto_invalida',details:[],context:'',detected:'',source:'',ai:!!(env&&env.AI)};
 if(!env||!env.AI)return{read:false,reason:'sin_vision',details:[],context:'',detected:'',source:'',ai:false};
 const bin=atob(m[2]);const bytes=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
 const consensus=await consensusVision(env,bytes);const vision=consensus.vision;
 if(!vision)return{read:false,reason:'vision_fallo',details:[],context:'',detected:'',source:'',ai:true};
 let found=consensus.found;
 if(!found.gender&&!found.details.length)return{read:false,visionVerified:false,visionText:vision.slice(0,280),reason:'vision_no_confirmada',details:[],context:'',detected:'',source:'',ai:true};
 return{read:true,visionVerified:true,visionText:vision.slice(0,280),imageBytes:bytes.length,name:'',username:'',context:found.labels.join(' · '),details:found.details.slice(0,8),caption:'',image:'',alt:vision.slice(0,280),location:'',gender:found.gender||'',genderSource:found.gender?'rasgos visibles':'',traits:found.traits||[],detected:[found.gender==='hombre'?'👨 hombre':found.gender==='mujer'?'👩 mujer':'',found.labels.join(' · ')].filter(Boolean).join(' · '),source:'visión de la foto subida',reason:'',ai:true};
}
/* Clave anti-repetidos: si el comentario es solo emoji (muy común en fans),
   la clave es el propio emoji; antes quedaba vacía y TODOS los solo-emoji
   contaban como repetidos y bloqueaban el pedido. */
const commentCoreKey=s=>{const raw=String(s||'').trim().toLowerCase();const core=raw.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu,'').replace(/[^a-z0-9ñ ]/g,' ').replace(/\s+/g,' ').trim();return core||raw.replace(/\s+/g,' ');};
function naturalComments(name,context,count,details=[],seed=1,username='',gender='',exclude=[],caption=''){
 /* Diccionario guardado de comentarios reales (análisis Yuya 2026-12-22):
    frases cortas de amor/gratitud/bendiciones, diminutivos, vocales
    estiradas, emojis como reacción, minúsculas y puntuación imperfecta.
    Patrones originales, sin copiar comentarios. Nada de frases formales
    tipo "tu energía se ve..." ni superlativos de revista: así no comenta
    la gente normal. Si se menciona a la persona por su usuario, va con
    @usuario, como en Instagram. */
 const handleRaw=String(username||'').trim().replace(/^@/,'').toLowerCase();
 const handle=/^[a-z0-9._]{2,30}$/.test(handleRaw)&&!/esquire|revista|magazine|official|noticias|news/.test(handleRaw)?'@'+handleRaw:'';

 /* Género de la persona de la foto: el diccionario base nació de fans de
    una mujer; si la foto es de un hombre se adapta todo a masculino y si
    no se distingue se usa neutro. Nunca "reina/hermosa" a un hombre. */
 const G=gender==='hombre'?'m':gender==='mujer'?'f':'n';
 const genderize=t=>{
  if(G==='f')return t;
  let x=' '+t+' ';
  if(G==='m'){
   const ph=[['mi reina hermosa','mi rey'],['hermosa de mi corazon','de mi corazon'],['pelo y maquillaje de diez','ese pelo de diez'],['q bonito maquillaje','q bien te ves'],['obsesionada con','obsesionado con']];
   for(const[a,b]of ph)x=x.split(a).join(b);
   const w={favorita:'favorito',bonita:'guapo',linda:'guapo',hermosa:'guapisimo',guapa:'guapo',preciosa:'guapo',divina:'crack',bella:'guapo',lindisima:'guapisimo',guapisima:'guapisimo',hermosaa:'guapoo',bonitaa:'guapoo',reina:'rey',diosa:'crack',unica:'unico',obsesionada:'obsesionado'};
   x=x.replace(/[a-záéíóúñ]+/g,m=>w[m]||m);
  }else{
   const ph=[['eres mi favorita','eres lo mejor'],['mi favorita por siempre','siempre lo mejor'],['mi reina hermosa','q nivel el tuyo'],['hermosa de mi corazon','de mi corazon'],['pelo y maquillaje de diez','ese pelo de diez'],['q bonito maquillaje','q bien te ves'],['obsesionada con','me encanta'],['eres unica','eres sin igual']];
   for(const[a,b]of ph)x=x.split(a).join(b);
   const w={favorita:'lo mejor',bonita:'increible',linda:'increible',hermosa:'increible',guapa:'increible',preciosa:'increible',divina:'increible',bella:'increible',lindisima:'increible',guapisima:'increible',hermosaa:'increiblee',bonitaa:'increiblee',reina:'q nivel',diosa:'q nivel',unica:'sin igual',obsesionada:'me encanta'};
   x=x.replace(/[a-záéíóúñ]+/g,m=>w[m]||m);
  }
  return x.replace(/\s+/g,' ').trim();
 };
 let first=String(name||'').trim().split(/\s+/)[0].toLowerCase().replace(/[^a-záéíóúñ]/g,'');
 if(first&&(first===handleRaw||/\d/.test(String(name||''))||/esquire|revista|magazine|official|noticias|news/.test(first)))first=''; /* si el "nombre" es el usuario, solo va con @ */
 const dim=first&&first.length>2&&G!=='n'?(first.replace(/[ao]$/,'')+(G==='m'?'ito':'ita')):'';
 let det=[...new Set((details||[]).map(d=>String(d||'').trim().toLowerCase()).filter(d=>d&&d.length<60))].slice(0,8);
 /* Solo se comenta lo que la visión vio en la URL: sonrisa, pelo,
    maquillaje, barba, corte, outfit o elegancia solo salen si ese
    detalle viene detectado. Sin detalle, comentarios seguros de foto. */
 const ctxText=String(context||'').trim().toLowerCase();
 if(!det.length&&ctxText&&ctxText.length<60&&!ctxText.includes('·'))det=[ctxText];
 const detText=det.join(' ');
 const hasSmile=/sonrisa|sonriendo/.test(detText),hasHair=/cabello|\bpelo\b/.test(detText),
       hasMakeup=/maquillaje/.test(detText),hasBeard=/barba|bigote/.test(detText),
       hasOutfit=/outfit|vestido|ropa|blusa|falda|pantalon|bikini|tacones|camisa|chaqueta|sudadera|traje|\blook\b/.test(detText),
       hasElegant=/gala|elegante|traje|vestido largo/.test(detText);
 const cores=new Set((exclude||[]).map(commentCoreKey));
 const buckets={fan:[],short:[],detail:[],emoji:[],extra:[]};

 /* Banco propio por capas (2026-12-25): patrones aprendidos de hilos fan
    reales — Yuya y tres publicaciones de Mario Bautista (portada Esquire,
    skincare y concierto). Instagram no dejó leer textos individuales en
    esas tres (solo conteos/resumen de audiencia), así que NO hay copias
    verbatim: son plantillas originales por categoría/género/tono.
    Few-shot de estilo: corto, minúsculas, q, vocal estirada, emoji como
    reacción, cariño/apoyo, detalle visible primero. */
 const COMMENT_LIBRARY={
  retrato:{m:['q guapo en esa portada','ese look de portada todooo','portada de diez rey','q porte en esa foto','ese estilo te queda brutal','guapo nivel portada','q facha en esa foto','ese retrato esta de diez'],f:['q guapa en esa portada','ese look de portada todooo','portada de diez reina','q porte en esa foto','ese estilo te queda brutal','guapa nivel portada','q estilo en esa foto','ese retrato esta de diez'],n:['q nivel esa portada','ese look todooo','portada de diez','q porte en esa foto','ese estilo brutal','ese retrato esta de diez']},
  musica:{m:['ya quiero escuchar esa nueva etapa','esa nueva etapa promete muchisimo','q guapo y q buena vibra','a escuchar eso en repeat','esa etapa te queda de diez','q orgullo verte crecer asi','esto suena a exito rey','ya quiero oir todo el proyecto'],f:['ya quiero escuchar esa nueva etapa','esa nueva etapa promete muchisimo','q guapa y q buena vibra','a escuchar eso en repeat','esa etapa te queda de diez','q orgullo verte crecer asi','esto suena a exito reina','ya quiero oir todo el proyecto'],n:['ya quiero escuchar esa nueva etapa','esa nueva etapa promete muchisimo','a escuchar eso en repeat','esa etapa de diez','q orgullo verte crecer asi','esto suena a exito','ya quiero oir todo el proyecto']},
  concierto:{m:['q energia en ese escenario','verte en vivo es otro nivel','ese show se ve brutal','q guapo en el escenario','esa energia contagia todo','ya quiero verte en mi ciudad','cuando vienes otra vez rey','ese concierto se ve inolvidable'],f:['q energia en ese escenario','verte en vivo es otro nivel','ese show se ve brutal','q guapa en el escenario','esa energia contagia todo','ya quiero verte en mi ciudad','cuando vienes otra vez reina','ese concierto se ve inolvidable'],n:['q energia en ese escenario','verte en vivo es otro nivel','ese show se ve brutal','esa energia contagia todo','ya quiero verte en mi ciudad','cuando vienes otra vez','ese concierto se ve inolvidable']},
  cuidado:{m:['q piel tan cuidada rey','ese glow se nota muchisimo','ya me convenciste con ese cuidado','q guapo y con ese glow','ese tip de piel si lo quiero','piel de diez en serio','con ese cuidado te ves de diez'],f:['q piel tan cuidada reina','ese glow se nota muchisimo','ya me convenciste con ese cuidado','q guapa y con ese glow','ese tip de piel si lo quiero','piel de diez en serio','con ese cuidado te ves de diez'],n:['q piel tan cuidada','ese glow se nota muchisimo','ya me convenciste con ese cuidado','ese tip de piel si lo quiero','piel de diez en serio','con ese cuidado de diez']},
  apoyo:{m:['siempre apoyandote rey','aqui estamos siempre','q orgullo verte asi','sigue creciendo asi','te mereces todo lo bonito','desde siempre tu fan','gracias por tanto rey'],f:['siempre apoyandote reina','aqui estamos siempre','q orgullo verte asi','sigue creciendo asi','te mereces todo lo bonito','desde siempre tu fan','gracias por tanto reina'],n:['siempre apoyandote','aqui estamos siempre','q orgullo verte asi','sigue creciendo asi','te mereces todo lo bonito','desde siempre tu fan','gracias por tanto']},
  carino:{m:['te quiero mucho rey','te amo guapo','mi favorito siempre','guapo de mi corazon','te adoro rey','q guapo por dios'],f:['te quiero mucho reina','te amo guapa','mi favorita siempre','guapa de mi corazon','te adoro reina','q guapa por dios'],n:['te quiero mucho','te amo','siempre lo mejor','de mi corazon','te adoro','q nivel por dios']}
 };
 const categoryText=(String(context||'')+' '+det.join(' ')+' '+String(caption||'')+' '+String(username||'')+' '+String(name||'')).toLowerCase();
 const commentCategory=/concierto|escenario|en vivo|show|tour|gira|microfono|publico/.test(categoryText)?'concierto':/crema|piel|skincare|bodycare|nivea|locion|baño|espejo/.test(categoryText)?'cuidado':/portada|revista|esquire|retrato|lentes|gafas|collar|tatuaje/.test(categoryText)?'retrato':/musica|cancion|album|track|loverboy|escenario|concierto/.test(categoryText)?'musica':'';

 /* Guardrail de coherencia: nada formal, nada de género opuesto, nada de
    detalles no vistos y nada de repetir patrón seguido. */
 const formalRe=/\b(excelente|maravillos[oa]|espectacular|incre[ií]blemente|absolutamente|definitivamente|verdaderamente|realmente hermos[oa])\b/i;
 const oppositeRe=G==='m'?/\b(reina|diosa|hermosa|bonita|linda|guapa|preciosa|favorita|maquillaje|vestido|falda|tacones)\b/i:G==='f'?/\b(rey|crack|idolo|guapo|guapisimo|favorito|barba|bigote)\b/i:/\b(reina|diosa|hermosa|bonita|linda|guapa|preciosa|favorita|rey|crack|idolo|guapo|guapisimo|favorito)\b/i;
 const unseenDetail=t=>{const x=t.toLowerCase();const checks=[[/sonrisa|sonriendo/,hasSmile],[/maquillaje/,hasMakeup],[/barba|bigote/,hasBeard],[/sombrero|gorra/,/sombrero|gorra/.test(detText)],[/lentes|gafas/,/lentes|gafas/.test(detText)],[/espejo/,/espejo/.test(detText)],[/flores/,/flores/.test(detText)],[/concierto|escenario/,commentCategory==='concierto'],[/crema|piel cuidada|glow/,commentCategory==='cuidado'||/glow/.test(detText)],[/portada/,commentCategory==='retrato']];return checks.some(([re,ok])=>re.test(x)&&!ok);};
 const coherent=t=>!formalRe.test(t)&&!oppositeRe.test(t)&&!unseenDetail(t);
 const add=(b,t0)=>{const t=genderize(t0);const k=commentCoreKey(t);if(k&&!cores.has(k)){cores.add(k);if(coherent(t))buckets[b].push(t);}}; const libraryLines=[...(commentCategory?COMMENT_LIBRARY[commentCategory][G]:[]),...COMMENT_LIBRARY.apoyo[G],...COMMENT_LIBRARY.carino[G]];
 libraryLines.forEach(t=>add('fan',t));

 /* --- Fan real: amor, gratitud, bendiciones, diminutivo --- */
 ['te amo mucho','te amo','te quiero mucho','te adoro','eres mi favorita','mi favorita por siempre','gracias por existir','dios te bendiga','te debo tanto','siempre tan bonita','tan bonita como siempre','siempre hermosa','q linda eres','mi reina hermosa','hermosa de mi corazon','eres un sol','eres lo mejor','todo que ver contigo','gracias por tanto','q dios te cuide siempre','bendiciones para ti','te admiro mucho','eres mi ejemplo','gracias por esta foto','gracias por compartir esto','siempre me encantan tus fotos','esta foto me hizo el dia','q bonita energia tienes','sigue brillando','eres unica','te mereces todo lo bonito','q sigan las bendiciones','siempre apoyandote','aqui estoy siempre','tu fan numero uno','desde siempre tu fan','me inspiras mucho','q bonito verte asi'].forEach(t=>add('fan',t));
 const mentions=[dim,first,handle].filter(Boolean);
 for(const m of mentions){
  [`te amo ${m}`,`hola ${m}`,`tan bonita ${m}`,`${m} eres mi favorita`,`${m} siempre tan bonita`,`gracias ${m}`,`dios te bendiga ${m}`,`${m} te debo tanto`,`q linda ${m}`,`${m} hermosa como siempre`,`mi ${m} hermosa`,`${m} de mi corazon`,`te quiero ${m}`,`${m} tu siempre tan bonita`,`bendiciones ${m}`,`${m} eres un sol`].forEach(t=>add('fan',t));
 }
 if(handle)[`${handle} q bonitaaa`,`${handle} te amo`,`ame esta foto ${handle}`,`${handle} siempre hermosa`,`q linda ${handle}`,`${handle} eres mi favorita`,`gracias por existir ${handle}`,`${handle} q hermosa`,`${handle} ame tu foto`,`q guapa ${handle}`,`${handle} mi favorita`,`te quiero ${handle}`,`${handle} bendiciones`,`hola ${handle} q bonita`,`ame ${handle}`].forEach(t=>add('fan',t));
 /* --- Cortos normales, como se comenta en IG --- */
 const adjs=['bonita','linda','hermosa','guapa','preciosa','radiante','divina','bella','lindisima','guapisima','hermosaa','bonitaa'];
 const frames=[a=>`q ${a}`,a=>`q ${a} te ves`,a=>`te ves muy ${a}`,a=>`saliste ${a}`,a=>`siempre ${a}`,a=>`tan ${a} siempre`,a=>`${a} como siempre`,a=>`q ${a} estas`,a=>`super ${a}`,a=>`muy ${a}`,a=>`${a} siempre`,a=>`q ${a} saliste`];
 for(const a of adjs)for(const f of frames)add('short',f(a));
 ['ame esta foto','me encanto esta foto','esta foto me encanto','esa foto 10 de 10','te ves super bien','q hermosa foto','amoo','ameee','wow q guapa','amamos','reina','diosa','uff q guapa','ok pero q guapa','no inventes q linda','nooo q bonita','q nivel','hermosa','preciosa','q bonita foto','me encanta esta foto','q buena foto','foto perfecta','q bonito momento','ame','amando esta foto','q linda te ves hoy','hoy te ves hermosa','siempre tan guapa','q guapa por dios','wow','woow q linda','q preciosa','bellisima','divina siempre','q porte','todo de diez','ese glow','como le haces para verte asi'].forEach(t=>add('short',t));
 if(G==='m')['q guapo','guapo como siempre','rey','crack','idolo','q nivel rey','ese flow','q buen flow','papi chulo','q estilo tienes','q porte tienes','q facha','facha de diez','brutal esa foto','q duro','duroo','maquina','q maquina eres','grande rey','eres grande','mi favorito siempre','q guapo saliste hoy','saliste de diez','foto de diez rey'].forEach(t=>add('short',t));
 if(G==='n')['q bien sales','sales de diez','esa energia','q buena energia','me encanta esta foto','foto perfecta','q momento','ese momento todooo','q vibra','buena vibra siempre','q nivel','esa foto esta brutal','esa foto esta brutal','brutal','q bien te ves','saliste de diez','foto de diez','ese flow','q estilo','q porte','todo de diez','ame esta foto','q buena foto'].forEach(t=>add('short',t));
 if(G==='n')['q foto tan buena','esta foto es otro nivel','otro nivel esta foto','q buena vibra','esa vibra siempre','me encanta verte asi','verte asi me alegra','q momento tan bonito','momento perfecto','q bonito momento','esta foto me hizo el dia','me hizo el dia esta foto','q energia tan bonita','energia de diez','siempre con buena energia','q bien sales siempre','sales increible','increible como siempre','q estilo tan bueno','estilo de diez','q porte tan bueno','porte de diez','q clase','clase de diez','q presencia','presencia de diez','esa presencia siempre','q carisma','carisma de diez','siempre con carisma','q buena foto en serio','foto de otro nivel','nivel de diez','de diez siempre','todo de diez siempre','q bien todo','todo perfecto aqui','perfecto este momento'].forEach(t=>add('short',t));
 /* Solo si la visión lo vio en la foto: */
 if(hasSmile)['esa sonrisaaa','q linda sonrisa','esa sonrisa','tu sonrisa','q bonita sonrisa tienes','tu sonrisa me alegra el dia','se te ve feliz','q feliz te ves'].forEach(t=>add('short',t));
 if(hasHair)['q bonito pelo','ame tu pelo','ese pelo de diez'].forEach(t=>add('short',t));
 if(hasMakeup)['q bonito maquillaje','pelo y maquillaje de diez'].forEach(t=>add('short',t));
 if(hasBeard&&G==='m')['la barba te queda de diez','esa barba todooo'].forEach(t=>add('short',t));
 if(hasOutfit)['ese outfit esta brutal','q bonito te queda todo','todo te queda bien','pasame el tip','necesito ese tip'].forEach(t=>add('short',t));
 if(hasElegant)['elegante como siempre','q elegante','elegancia total','q elegancia'].forEach(t=>add('short',t));
 /* --- Pegados a lo que se ve en la foto (ropa, fondo, pose) --- */
 const bare=d=>d.replace(/^(ese|esa|esas|esos) /,'');
 for(const d of det){
  const b=bare(d),fem=/^esa/.test(d),plural=/^esas|^esos/.test(d);
  [`ame ${d}`,`me encanta ${d}`,`me encanto ${d}`,`q bonito ${d}`,`${d} todooo`,`${d} te queda hermoso`,`${d} te queda super bien`,`${d} 10 de 10`,`q bien se te ve ${d}`,`obsesionada con ${d}`,`ame ${d} en serio`,`${d} todo que ver`,`q bonito se ve ${d}`,`con ${d} te ves hermosa`,`${d} en esta foto todooo`,`ame como se ve ${d}`,`${d} de diez`,`q bien luce ${d}`,`en serio ame ${d}`,`justo ${d} fue lo primero que vi`,`${d} resalta muchisimo aqui`,`q bien elegiste ${b}`,`el detalle de ${b} me encanto`,`${fem?'esa':'ese'} ${b} esta de diez`,`con ${b} saliste hermosa`,`${b} y tu foto, todo que ver`,`ame como luce ${b} aqui`,`q bonito se ve ${b} en la foto`,`${d} hace la foto`,`sin ${d} no seria igual la foto`,`${plural?'esas':'ese'} ${b} todooo`].forEach(t=>add('detail',t));
  if(/fondo/.test(d))[`con ${d} resaltas muchisimo`,`${d} hace que todo resalte`,`ame el contraste con ${d}`,`q bonito contraste con ${d}`].forEach(t=>add('detail',t));
  if(/pose sentada/.test(d))['sentada asi te ves hermosa','esa pose sentada te queda de diez','ame como saliste sentada'].forEach(t=>add('detail',t));
  if(/pose de pie/.test(d))['de pie asi te ves hermosa','esa pose de pie todooo'].forEach(t=>add('detail',t));
 }
 for(let i=0;i<det.length;i++)for(let j=i+1;j<det.length;j++){
  const a=det[i],b=det[j];
  [`${a} con ${b} se ve de diez`,`ame ${a} junto a ${b}`,`la combinacion de ${bare(a)} y ${bare(b)} todooo`,`${a} y ${b}, ame`,`con ${a} y ${b} saliste hermosa`,`q bien va ${a} con ${b}`,`${bare(a)} + ${bare(b)} = foto perfecta`,`justo ${a} con ${b} me encanto`].forEach(t=>add('detail',t));
 }
 for(const d of det)if(/outfit|vestido|ropa|blusa|falda|pantalon|bikini|tacones|look/.test(d))add('detail',`de donde es ${d}?`);
 if(!det.length)['ame esta foto en serio','q bonita foto en serio'].forEach(t=>add('detail',t));
 /* --- Solo emoji / reacción, muy común en fans --- */
 ['❤️❤️❤️','😍😍','✨💕','🥹❤️','💖💖💖','😍😍😍','❤️','💕💕','🥰🥰','🔥🔥','✨✨✨','🫶🫶','💗💗💗','😍❤️'].forEach(t=>{const k=t;if(!cores.has(k)){cores.add(k);buckets.emoji.push(t);}});
 /* Variantes naturales para llegar a cantidades grandes sin repetir:
    intensificador o cierre corto solo en una parte, no en todos. */
 /* Solo si piden muchos (500-1000): variantes, no salen en pedidos normales. */
 const baseShort=[...buckets.short];
 for(const b of baseShort)for(const c of ['en serio','de verdad','hoy','siempre','con todo','por siempre'])if(!b.includes(c))add('extra',b+' '+c);
 const baseFan=[...buckets.fan];
 for(const b of baseFan)for(const c of ['siempre','con todo mi corazon','de verdad','hoy','con todo','por siempre'])if(!b.includes(c))add('extra',b+' '+c);
 const baseDetail=[...buckets.detail];
 for(const b of baseDetail)for(const c of ['en serio','de verdad','hoy'])if(!b.includes(c))add('extra',b+' '+c);
 for(const a of adjs)for(const i of ['muy','super','tan'])for(const v of ['te ves','saliste','estas'])add('extra',`${v} ${i} ${a}`);
 let s=(Number(seed)||1)>>>0||1;const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};
 const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
 Object.values(buckets).forEach(shuffle);
 /* Mezcla como un hilo real: mayoría fan/corto, algo de la foto, poco emoji. */
 const dq=det.length>=3?.58:det.length===2?.48:det.length===1?.34:.13;
 const quota={fan:Math.max(.12,.44-dq/2),short:Math.max(.14,.36-dq/2),detail:dq,emoji:.04};
 const picked=[];
 for(const [b,q] of Object.entries(quota))picked.push(...buckets[b].slice(0,Math.round(count*q)));
 const rest=shuffle([...buckets.fan.slice(Math.round(count*quota.fan)),...buckets.short.slice(Math.round(count*quota.short)),...buckets.detail.slice(Math.round(count*quota.detail)),...buckets.emoji.slice(Math.round(count*quota.emoji))]);
 rest.push(...buckets.extra);
 for(const t of rest){if(picked.length>=count)break;picked.push(t);}
 shuffle(picked);
 const emojis=['😍','✨','❤️','🥹','💖','💕','🫶','🥰','🔥'];
 const humanize=(text)=>{
  if(/^[\p{Extended_Pictographic}\uFE0F\s]+$/u.test(text))return text;
  let t=text;
  if(rnd()<.5)t=t.replace(/ñ/g,'\uE000').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\uE000/g,'ñ');
  if(rnd()<.2)t=t.replace(/\b(bonita|linda|hermosa|guapa|preciosa|guapo|guapisimo|amo|ame|wow|reina|rey|crack|sonrisa|favorita|favorito)\b/i,m=>m+m.slice(-1).repeat(2));
  if(rnd()<.45)t=t.replace(/\bque\b/gi,'q');
  if(rnd()<.06)t=t.replace(/jaja/g,'jaj').replace(/\.$/,'');
  const end=rnd();t+=end<.08?'!!':end<.14?'...':end<.24?'!':'';
  if(rnd()<.42){const em=emojis[Math.floor(rnd()*emojis.length)];t=rnd()<.1?em+' '+t:t+' '+(rnd()<.12?em+em:em);}
  t=rnd()<.82?t.charAt(0).toLowerCase()+t.slice(1):t.charAt(0).toUpperCase()+t.slice(1);
  /* El usuario siempre con @, nunca pelado. */
  if(handleRaw)t=t.replace(new RegExp('(^|\\s)'+handleRaw.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?=\\s|$)','g'),'$1'+handle);
  return t.replace(/\s+/g,' ').trim();
 };
 const seen=new Set(),out=[];
 /* Si alguna variante humanizada choca, se rellena con el resto del
    surtido: siempre salen `count` comentarios, todos únicos. */
 const pickedSet=new Set(picked);
 const pool=[...picked,...rest.filter(t=>!pickedSet.has(t))];
 for(const core of pool){
  let o=humanize(core),tries=0;
  const keyOf=x=>commentCoreKey(x)||x;
  while(seen.has(keyOf(o))&&tries++<8)o=humanize(core);
  const pattern=keyOf(o).split(' ').slice(0,2).join(' ');
  if(seen.has(keyOf(o))||!coherent(o)||out.slice(-3).some(x=>commentCoreKey(x).split(' ').slice(0,2).join(' ')===pattern))continue;
  seen.add(keyOf(o));out.push(o);
  if(out.length>=count)break;
 }
 return out;
}
/* ===== Cuentas propias de Instagram (Admin) =====
   La cuenta propia INICIA SESIÓN una vez (usuario+contraseña solo para
   entrar; la contraseña NO se guarda) o se conecta pegando su sessionid.
   La sesión queda CIFRADA (AES-GCM, llave derivada del token Admin) en KV
   y nunca se devuelve al navegador. Antes de cada comentario se verifica
   que la sesión siga activa; si venció o Instagram pide verificación, la
   cuenta se marca para reconectar y NO comenta. Al entrar un pedido de
   Instagram sobre foto/reel, una cuenta propia activa y verificada va y
   comenta sola con un comentario natural según la foto. Límites seguros
   por cuenta (diario + espera entre comentarios); lo que no cabe queda
   en cola y se procesa solo. Nunca se comenta sin sesión verificada. */
const OWN_IG_DAILY_DEFAULT=8,OWN_IG_COOLDOWN_MIN_DEFAULT=18;
const OWN_IG_SERVICE_ID=-1001,OWN_IG_PRICE_COINS=500,OWN_IG_MAX_COMMENTS=200;
/* Modo GRATIS sin proxy: la cola del panel la procesa el navegador de
   Muse, donde la cuenta ya inició sesión una vez y la sesión persiste.
   El servidor NO guarda contraseña ni sessionid de esas cuentas y NO
   inicia sesión desde su IP (eso disparaba feedback_required/429).
   Solo el hash de la llave del procesador vive aquí; la llave la guarda
   Muse fuera del repositorio. Ritmo humano: máximo 8 comentarios/día
   por cuenta, espera aleatoria de 12 a 25 min entre comentarios,
   arranque con retraso aleatorio y pausa nocturna 23:00-07:00 (México). */
const MUSE_IG_PROCESSOR_HASH='b8821f16816e9845091415936f823f5efe81b3d885fe185144838c03a9e03368';
const igSleep=ms=>new Promise(r=>setTimeout(r,ms));
const igRandMs=(min,max)=>Math.round(min+Math.random()*(max-min));
function igMexicoParts(now=Date.now()){
 try{const p=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(now));const o={};for(const x of p)o[x.type]=x.value;return{date:o.year+'-'+o.month+'-'+o.day,hour:Number(o.hour)%24,minute:Number(o.minute)};}
 catch{const d=new Date(now);return{date:d.toISOString().slice(0,10),hour:d.getUTCHours(),minute:d.getUTCMinutes()};}
}
function igQuietWaitMs(now=Date.now()){
 const{hour,minute}=igMexicoParts(now);
 if(hour>=7&&hour<23)return 0;
 const mins=hour*60+minute;
 return ((7*60-mins+1440)%1440)*60000+igRandMs(0,20*60000);
}
function ownIgHumanNextAt(a,tasks,baseDelayMs=null){
 const now=Date.now();
 let at=now+(baseDelayMs==null?igRandMs(45000,180000):baseDelayMs);
 if(a.nextAllowedAt)at=Math.max(at,Date.parse(a.nextAllowedAt)||0);
 const mine=tasks.filter(t=>t.accountId===a.id&&t.status==='done');
 const last=mine.reduce((m,t)=>Math.max(m,Date.parse(t.completedAt||t.createdAt||0)||0),0);
 if(last)at=Math.max(at,last+12*60000);
 const day=igMexicoParts(now).date;
 if(mine.filter(t=>igMexicoParts(Date.parse(t.completedAt||t.createdAt||now)).date===day).length>=OWN_IG_DAILY_DEFAULT){
  const{hour}=igMexicoParts(now);at=Math.max(at,now+(((7-hour+24)%24)||24)*3600000);
 }
 at+=igQuietWaitMs(at);
 return new Date(at).toISOString();
}
function ownIgReady(a){const muse=a.mode==='muse';const fresh=!!(a.museLastSeenAt&&Date.now()-Date.parse(a.museLastSeenAt)<26*3600000);return !!(a.active!==false&&a.autoComment!==false&&(muse?(fresh&&a.museStatus==='activa'):(a.sessionEnc&&a.sessionStatus==='verified')));}
function ownIgServiceBase(a,tasks){
 const now=Date.now();let start=now+igRandMs(45000,180000);
 if(a.nextAllowedAt)start=Math.max(start,Date.parse(a.nextAllowedAt)||0);
 if(a.museBlockedUntil)start=Math.max(start,Date.parse(a.museBlockedUntil)||0);
 const last=tasks.filter(t=>t.accountId===a.id&&t.status==='done').reduce((m,t)=>Math.max(m,Date.parse(t.completedAt||t.createdAt||0)||0),0);
 if(last)start=Math.max(start,last+12*60000);
 return start;
}
function ownIgServiceNextAt(a,tasks,seq,baseStart){
 /* Hasta 200 comentarios sin saturar: cada cuenta ocupa lugares en su
    propia fila. Máximo 8/día, separación humana dentro del día y pausa
    nocturna al reclamar. Una sola cuenta con 2 comentarios: el primero
    arranca en 1-3 min y el segundo queda unos 19 min después; al
    publicar, la espera real entre comentarios es de 12-25 min. */
 const now=Date.now(),day=igMexicoParts(now).date;
 const doneToday=tasks.filter(t=>t.accountId===a.id&&t.status==='done'&&igMexicoParts(Date.parse(t.completedAt||t.createdAt||now)).date===day).length;
 const queued=tasks.filter(t=>t.accountId===a.id&&['queued','posting'].includes(t.status)).length;
 const slot=doneToday+queued+seq,dayOffset=Math.floor(slot/OWN_IG_DAILY_DEFAULT),within=slot%OWN_IG_DAILY_DEFAULT;
 let at=(baseStart||ownIgServiceBase(a,tasks))+dayOffset*24*3600000+within*19*60000;
 at+=igQuietWaitMs(at);
 return new Date(at).toISOString();
}
function ownIgMarkCommented(a,atIso){
 a.tasksDone=Number(a.tasksDone||0)+1;a.lastCommentAt=atIso;a.lastTaskAt=atIso;
 a.nextAllowedAt=new Date(Date.parse(atIso)+igRandMs(12*60000,25*60000)).toISOString();
}
async function museProcessorOk(req){
 const tok=String(req.headers.get('x-krave-processor')||'').trim();
 if(!tok)return false;
 const h=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(tok));
 const hex=[...new Uint8Array(h)].map(b=>b.toString(16).padStart(2,'0')).join('');
 return timingSafe(hex,MUSE_IG_PROCESSOR_HASH);
}
let ownIgChain=Promise.resolve();
function ownIgSerial(fn){const run=ownIgChain.then(fn,fn);ownIgChain=run.catch(()=>{});return run;}
const b64uDecode=s=>{s=String(s||'').replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';return Uint8Array.from(atob(s),c=>c.charCodeAt(0));};
async function ownIgKey(env){
 const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(String(env.KRAVE_ADMIN_TOKEN||'')),{name:'HKDF'},false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:new TextEncoder().encode('kraveai-own-ig-v1'),info:new TextEncoder().encode('sesion-instagram-propia')},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function ownIgEncrypt(env,plain){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},await ownIgKey(env),new TextEncoder().encode(String(plain)));
 return{iv:b64uBytes(iv),data:b64uBytes(data)};
}
async function ownIgDecrypt(env,enc){
 if(!enc?.iv||!enc?.data)return '';
 try{const out=await crypto.subtle.decrypt({name:'AES-GCM',iv:b64uDecode(enc.iv)},await ownIgKey(env),b64uDecode(enc.data));return new TextDecoder().decode(out);}catch{return '';}
}
function igCookiePairs(raw){
 const out={};
 for(const part of String(raw||'').split(';')){const i=part.indexOf('=');if(i<1)continue;const k=part.slice(0,i).trim(),v=part.slice(i+1).trim();if(k&&v)out[k]=v;}
 return out;
}
function igCookieString(pairs){
 const keep=['sessionid','csrftoken','ds_user_id','mid','ig_did','rur','ig_nrcb','datr','shbid','shbts','ps_l','ps_n','wd','dpr'];
 return keep.filter(k=>pairs[k]).map(k=>k+'='+pairs[k]).join('; ');
}
function igParseSessionInput(raw){
 /* Acepta lo que la persona realmente puede pegar: sessionid suelto,
    "sessionid=...", header Cookie completo, JSON de Cookie-Editor
    (arreglo u objeto) y cookies.txt (Netscape). */
 let text=String(raw||'').trim().replace(/^cookie:\s*/i,'').replace(/^["']|["']$/g,'');
 if(!text)return null;
 let pairs={};
 if(text.startsWith('[')||text.startsWith('{')){
  try{const j=JSON.parse(text);
   if(Array.isArray(j)||Array.isArray(j?.cookies)){for(const c of (Array.isArray(j)?j:j.cookies)){if(c&&c.name&&c.value)pairs[String(c.name).trim()]=String(c.value).trim();}}
   else if(j&&typeof j==='object'){for(const[k,v]of Object.entries(j)){if(typeof v==='string')pairs[k.trim()]=v.trim();}}
  }catch{}
 }
 if(!pairs.sessionid&&text.includes('\t')){
  for(const line of text.split(/\r?\n/)){const f=line.replace(/^#HttpOnly_/,'').split('\t');if(f.length>=7&&/instagram/i.test(f[0]))pairs[f[5].trim()]=f[6].trim();}
 }
 if(!pairs.sessionid)pairs={...pairs,...igCookiePairs(text.replace(/\n/g,';'))};
 if(!pairs.sessionid){const m=text.match(/sessionid["']?\s*[:=]\s*["']?([^"'\s;,}]+)/i);if(m)pairs.sessionid=m[1];}
 if(pairs.sessionid){try{pairs.sessionid=decodeURIComponent(pairs.sessionid);}catch{}}
 if(!pairs.sessionid&&!/[\s;=]/.test(text)&&text.length>=10)pairs={sessionid:text};
 if(!pairs.sessionid||pairs.sessionid.length<10)return null;
 if(!pairs.ds_user_id){const m=String(pairs.sessionid).match(/^(\d+)(?::|%3A)/i);if(m)pairs.ds_user_id=m[1];}
 return igCookieString(pairs);
}
function igSetCookies(r){
 let list=[];
 try{list=r.headers.getSetCookie?r.headers.getSetCookie():[];}catch{}
 if(!list.length){const one=r.headers.get('set-cookie');if(one)list=[one];}
 const pairs={};
 for(const c of list){const first=String(c).split(';')[0];const i=first.indexOf('=');if(i>0){const k=first.slice(0,i).trim(),v=first.slice(i+1).trim();if(k&&v&&v!=='deleted')pairs[k]=v;}}
 return pairs;
}
async function igFetch(cookie,url,opts={},ms=12000){
 const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),ms);
 const csrf=igCookiePairs(cookie).csrftoken||'';
 try{
  return await fetch(url,{...opts,signal:ctl.signal,redirect:'manual',headers:{
   'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
   'Accept':'*/*','Accept-Language':'es-MX,es;q=0.9,en;q=0.5',
   'Origin':'https://www.instagram.com','x-ig-app-id':'936619743392459','x-requested-with':'XMLHttpRequest','x-instagram-ajax':'1','x-asbd-id':'129477','x-ig-www-claim':'0','sec-fetch-site':'same-origin','sec-fetch-mode':'cors','sec-fetch-dest':'empty',
   ...(csrf?{'x-csrftoken':csrf}:{}),...(cookie?{Cookie:cookie}:{}),...(opts.headers||{})}});
 }finally{clearTimeout(t);}
}
async function igEnrichSession(cookie){
 /* Con solo el sessionid falta el csrftoken real para comentar: se
    completa visitando Instagram CON esa sesión ya iniciada (no es un
    login nuevo ni reintenta contraseña). */
 const pairs=igCookiePairs(cookie);
 try{
  const r=await igFetch(cookie,'https://www.instagram.com/',{headers:{Accept:'text/html,application/xhtml+xml'}});
  const html=(await r.text().catch(()=>'')).slice(0,600000);
  Object.assign(pairs,igSetCookies(r));
  const csrf=(html.match(/"csrf_token"\s*:\s*"([^"]+)"/)||[])[1];
  if(csrf)pairs.csrftoken=csrf;
 }catch{}
 if(!pairs.ds_user_id&&pairs.sessionid){const m=String(pairs.sessionid).match(/^(\d+)(?::|%3A)/i);if(m)pairs.ds_user_id=m[1];}
 if(!pairs.csrftoken)pairs.csrftoken=b64uBytes(crypto.getRandomValues(new Uint8Array(24))).replace(/[^A-Za-z0-9]/g,'').slice(0,32);
 if(!pairs.ig_did)pairs.ig_did=crypto.randomUUID();
 pairs.ig_nrcb='1';
 return igCookieString(pairs);
}
async function igVerifySession(cookie){
 /* Estado activa verificada: Instagram confirma quién es la sesión.
    Si current_user frena por actividad (429), se confirma por la
    pantalla de editar cuenta de la misma sesión, sin re-login. */
 const tries=[
  'https://www.instagram.com/api/v1/accounts/current_user/?edit=true',
  'https://www.instagram.com/api/v1/accounts/edit/web_form_data/'
 ];
 let lastStatus=0,lastMsg='';
 const pairs=igCookiePairs(cookie);
 for(const url of tries){
  try{
   const r=await igFetch(cookie,url);lastStatus=r.status;
   Object.assign(pairs,igSetCookies(r));
   const d=await r.json().catch(()=>null);
   const user=d?.user||d?.data?.user||d?.form_data||null;
   const username=String(user?.username||'').toLowerCase();
   if(r.ok&&username)return{ok:true,username,igUserId:String(user.pk||user.id||igCookiePairs(cookie).ds_user_id||''),cookie:igCookieString(pairs)};
   lastMsg=String(d?.message||d?.error||'');
   if(r.status===401||/login_required|checkpoint/i.test(lastMsg))return{ok:false,expired:true,error:'La sesión venció o Instagram pide verificación. Conecta una sesión nueva de tu navegador (sin reintentar la contraseña).'};
  }catch{}
 }
 if(lastStatus===429||/feedback_required/i.test(lastMsg))return{ok:false,error:'Instagram frenó la verificación por actividad (429). La sesión quedó guardada; espera unas horas y toca Verificar sesión. No reintentes la contraseña.'};
 return{ok:false,error:'Instagram no confirmó la sesión (HTTP '+(lastStatus||'sin respuesta')+'). Revisa que pegaste el sessionid completo de la cuenta correcta.'};
}
async function igLogin(username,password){
 /* Inicia sesión UNA vez; la contraseña jamás se guarda. Instagram frena
    logins desde servidor: se intenta como navegador real (csrf de la
    página, ig_did fijo, cabeceras completas) por dos rutas; si pide
    código 2FA se devuelve pendiente para completarlo en la app; si pide
    checkpoint se devuelve el enlace para confirmar en el teléfono. */
 const home=await igFetch('','https://www.instagram.com/accounts/login/',{headers:{Accept:'text/html,application/xhtml+xml'}});
 const html=(await home.text().catch(()=>'')).slice(0,600000);
 const jar=igSetCookies(home);
 const csrfHtml=(html.match(/"csrf_token"\s*:\s*"([^"]+)"/)||[])[1];
 if(csrfHtml)jar.csrftoken=csrfHtml;
 if(!jar.csrftoken)jar.csrftoken=b64uBytes(crypto.getRandomValues(new Uint8Array(24))).replace(/[^A-Za-z0-9]/g,'').slice(0,32);
 if(!jar.ig_did)jar.ig_did=crypto.randomUUID();
 if(!jar.mid)jar.mid=b64uBytes(crypto.getRandomValues(new Uint8Array(18))).replace(/[^A-Za-z0-9]/g,'').slice(0,26);
 jar.ig_nrcb='1';
 const preCookie=igCookieString(jar);
 const enc='#PWD_INSTAGRAM_BROWSER:0:'+Math.floor(Date.now()/1000)+':'+password;
 /* UN solo intento: reintentar por otra ruta tras un freno de
    Instagram solo alarga el bloqueo (feedback_required / 429). */
 const routes=[
  {url:'https://www.instagram.com/api/v1/web/accounts/login/ajax/',form:new URLSearchParams({username,enc_password:enc,queryParams:'{}',optIntoOneTap:'false',trustedDeviceRecords:'{}'})}
 ];
 let lastMsg='',lastStatus=0;
 for(const route of routes){
  await igSleep(igRandMs(1500,3500));
  const r=await igFetch(preCookie,route.url,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Referer':'https://www.instagram.com/accounts/login/'},body:route.form.toString()});
  const d=await r.json().catch(()=>null);
  const got={...jar,...igSetCookies(r)};
  lastStatus=r.status;lastMsg=String(d?.message||'');
  if(d?.two_factor_required&&d?.two_factor_info?.two_factor_identifier){
   return{twoFactor:{username,identifier:String(d.two_factor_info.two_factor_identifier),cookie:igCookieString(got),methods:(d.two_factor_info.totp_two_factor_on?'app de códigos ':'')+(d.two_factor_info.sms_two_factor_on?'SMS':'')}};
  }
  if(d?.checkpoint_url||/checkpoint|challenge/i.test(lastMsg)){
   const cp=d?.checkpoint_url?('https://www.instagram.com'+String(d.checkpoint_url)):'https://www.instagram.com/accounts/login/';
   throw Object.assign(new Error('Instagram pidió confirmar que fuiste tú para @'+username+'. Toca el botón para abrir Instagram, confirma el inicio de sesión y vuelve a tocar Iniciar sesión aquí.'),{status:422,checkpointUrl:cp});
  }
  if((d?.authenticated||d?.userId)&&got.sessionid){if(!got.csrftoken)got.csrftoken=jar.csrftoken;return{cookie:igCookieString(got)};}
  if(r.status===429||/feedback_required|rate|too many|action blocked/i.test(lastMsg)){
   throw Object.assign(new Error('Instagram frenó el inicio con contraseña (feedback_required, HTTP 429). NO reintentes la contraseña: usa abajo la alternativa que sí funciona, conectar la sesión ya iniciada de tu navegador.'),{status:429,needSession:true,retryAfterMinutes:180});
  }
  if(/password|contrase|incorrect/i.test(lastMsg))break;
 }
 throw Object.assign(new Error(lastMsg?('Instagram no dejó iniciar sesión: '+lastMsg.slice(0,160)+(lastStatus?' (HTTP '+lastStatus+')':'')):'Instagram bloqueó el inicio desde el servidor. Confirma en la app de Instagram que fuiste tú y reintenta; si sigue, conecta pegando las cookies/sessionid de tu navegador.'),{status:422});
}
async function igLoginTwoFactor(username,identifier,code,cookie){
 const form=new URLSearchParams({username,verificationCode:String(code||'').replace(/\D/g,''),identifier,queryParams:'{}',trustThisDevice:'1'});
 const r=await igFetch(cookie,'https://www.instagram.com/api/v1/web/accounts/login/ajax/two_factor/',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Referer':'https://www.instagram.com/accounts/login/two_factor/'},body:form.toString()});
 const d=await r.json().catch(()=>null);
 const got={...igCookiePairs(cookie),...igSetCookies(r)};
 if((d?.authenticated||d?.userId)&&got.sessionid)return igCookieString(got);
 throw Object.assign(new Error(d?.message?('Código no aceptado: '+String(d.message).slice(0,140)):'Código incorrecto o vencido. Pide uno nuevo en Instagram y reintenta.'),{status:422});
}
function igShortcode(link){
 try{const u=new URL(String(link||''));const m=u.pathname.match(/\/(?:p|reel|tv)\/([A-Za-z0-9_-]+)/);return m?m[1]:'';}catch{return '';}
}
function igCanonicalLink(link){
 /* Enlace EXACTO: se guarda solo el código de la publicación, sin
    parámetros de rastreo ni ruta de usuario que pueda redirigir. */
 try{const u=new URL(String(link||''));const m=u.pathname.match(/\/(p|reel|tv)\/([A-Za-z0-9_-]+)/);if(!m)return '';return 'https://www.instagram.com/'+(m[1]==='reel'?'reel':'p')+'/'+m[2]+'/';}catch{return '';}
}
function igLinkFromRedirect(value,base){
 try{
  const u=new URL(String(value||''),base);
  const direct=igCanonicalLink(u.toString());if(direct)return direct;
  for(const key of ['next','url','u','redirect','redirect_uri']){
   const nested=u.searchParams.get(key);if(!nested)continue;
   const found=igCanonicalLink(new URL(nested,u).toString());if(found)return found;
  }
 }catch{}
 return '';
}
function igLinkFromHtml(html){
 const text=String(html||'');
 const metaPatterns=[
  /<meta[^>]+(?:property|name)=["']og:url["'][^>]+content=["']([^"']+)["']/i,
  /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']og:url["']/i,
  /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i,
  /<link[^>]+href=["']([^"']+)["'][^>]+rel=["']canonical["']/i
 ];
 for(const re of metaPatterns){const m=text.match(re);const found=m&&igLinkFromRedirect(decodeHtmlText(m[1]),'https://www.instagram.com/');if(found)return found;}
 /* Solo campos estructurados de la publicación principal; no se toma
    cualquier /p/ relacionado que aparezca en la página. */
 const shortcode=igField(text,'shortcode');
 if(shortcode&&/^[A-Za-z0-9_-]+$/.test(shortcode)){
  const product=igField(text,'product_type');
  return 'https://www.instagram.com/'+(/clips|reel/i.test(product)?'reel':'p')+'/'+shortcode+'/';
 }
 return '';
}
async function resolveIgExactLink(link){
 const raw=String(link||'').trim();if(!raw)return '';
 let start;try{start=new URL(/^https?:\/\//i.test(raw)?raw:'https://'+raw);}catch{return '';}
 if(!/(^|\.)instagram\.com$/i.test(start.hostname))return '';
 const direct=igCanonicalLink(start.toString());if(direct)return direct;
 if(!/^\/share(?:\/|$)/i.test(start.pathname))return '';
 /* Instagram comparte enlaces /share/… que redirigen a la foto/reel.
    Se resuelven en servidor y SOLO se guarda el /p/ o /reel/ exacto. */
 start.protocol='https:';start.hostname='www.instagram.com';
 const variants=[start.toString()];
 if(!start.pathname.endsWith('/')){const slash=new URL(start);slash.pathname+='/';variants.push(slash.toString());}
 const headersList=[
  {'user-agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15','accept':'text/html,application/xhtml+xml','accept-language':'es-MX,es;q=0.9,en;q=0.5'},
  {'user-agent':'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36','accept':'text/html,application/xhtml+xml','accept-language':'es-MX,es;q=0.9,en;q=0.5'}
 ];
 for(const variant of variants){
  for(const headers of headersList){
   let current=variant;
   for(let hop=0;hop<7;hop++){
    const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),7000);
    let r;try{r=await fetch(current,{signal:ctl.signal,redirect:'manual',headers});}catch{clearTimeout(timer);break;}
    clearTimeout(timer);
    const fromFinal=igLinkFromRedirect(r.url||'',current);if(fromFinal)return fromFinal;
    const location=r.headers.get('location')||'';
    if(location){
     const found=igLinkFromRedirect(location,current);if(found)return found;
     let next;try{next=new URL(location,current);}catch{break;}
     if(!/(^|\.)instagram\.com$/i.test(next.hostname))break;
     current=next.toString();continue;
    }
    if(r.status>=200&&r.status<300){
     const html=(await r.text().catch(()=>'')).slice(0,1200000);
     const found=igLinkFromHtml(html);if(found)return found;
    }
    break;
   }
  }
 }
 return '';
}
function igMediaIdFromShortcode(code){
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';let id=0n;
 for(const ch of String(code||'')){const i=alphabet.indexOf(ch);if(i<0)return '';id=id*64n+BigInt(i);}
 return id>0n?id.toString():'';
}
async function igResolveMediaId(cookie,link){
 /* Exacto por código: el media id se deriva del shortcode del enlace
    puesto; nunca se toma el primer id que aparezca en la página
    (podría ser de otra publicación relacionada). */
 const code=igShortcode(link);if(!code)return '';
 return igMediaIdFromShortcode(code);
}
async function igPostComment(cookie,link,comment){
 const mediaId=await igResolveMediaId(cookie,link);
 if(!mediaId)throw Object.assign(new Error('No se encontró la publicación de ese enlace'),{status:422});
 const form=new URLSearchParams({comment_text:comment,replied_to_comment_id:''});
 await igSleep(igRandMs(2500,6000)); /* pausa humana antes de publicar */
 const r=await igFetch(cookie,'https://www.instagram.com/api/v1/web/comments/'+encodeURIComponent(mediaId)+'/add/',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Referer':String(link)},body:form.toString()});
 const d=await r.json().catch(()=>null);
 if(r.ok&&(d?.status==='ok'||d?.comment))return{commentId:String(d.comment?.pk||d.comment?.id||''),mediaId,cookie:igCookieString({...igCookiePairs(cookie),...igSetCookies(r)})};
 const msg=String(d?.message||d?.feedback_message||d?.error||'');
 if(r.status===401||r.status===403||/login_required|checkpoint/i.test(msg))throw Object.assign(new Error('La sesión venció o Instagram pide verificación. Reconecta la cuenta.'),{status:401,expired:true});
 if(/feedback_required|spam|rate|too many|action blocked/i.test(msg))throw Object.assign(new Error('Instagram frenó el comentario por actividad (límite temporal). La cuenta queda en pausa de comentarios unas horas.'),{status:429,blocked:true});
 throw Object.assign(new Error(msg?('Instagram rechazó el comentario: '+msg.slice(0,180)):'Instagram rechazó el comentario (HTTP '+r.status+')'),{status:502});
}
async function loadOwnIg(env){
 const load=async k=>(await env.KRAVE_SMM.get(k,'json').catch(()=>[]))||[];
 return{accounts:await load('own-ig-accounts'),tasks:await load('own-ig-tasks')};
}
async function saveOwnIg(env,accounts,tasks){
 await env.KRAVE_SMM.put('own-ig-accounts',JSON.stringify(accounts.slice(0,50)));
 await env.KRAVE_SMM.put('own-ig-tasks',JSON.stringify(tasks.slice(0,1000)));
}
async function syncOwnServiceOrders(env,orders){
 const own=(orders||[]).filter(o=>o&&o.ownService);if(!own.length||!env.KRAVE_SMM)return orders;
 const{tasks}=await loadOwnIg(env);
 for(const o of own){
  const before=JSON.stringify({delivered:o.delivered,remains:o.remains,status:o.status,providerStatus:o.providerStatus,coinsRefunded:o.coinsRefunded,paymentStatus:o.paymentStatus,ownTasks:o.ownTasks||null});
  const mine=tasks.filter(t=>t.orderId===o.id),done=mine.filter(t=>t.status==='done').length,failed=mine.filter(t=>t.status==='failed').length,active=mine.filter(t=>['queued','posting'].includes(t.status)).length;
  o.delivered=done;o.remains=Math.max(0,Number(o.quantity||0)-done);
  o.ownTasks={done,failed,queued:active,nextAttemptAt:mine.filter(t=>t.status==='queued'&&t.nextAttemptAt).map(t=>t.nextAttemptAt).sort()[0]||null};
  if(done>=Number(o.quantity||0)){o.status='Completed';o.providerStatus='Completed';}
  else if(failed&&!active){o.status=done?'Partial':'send_failed';o.providerStatus=done?'Partial':'No se envió';}
  else if(done){o.status='In progress';o.providerStatus='In progress';}
  else{o.status='queued';o.providerStatus='En cola · cuentas propias';}
  if(failed&&o.coinsCharged&&o.username&&o.username!=='Admin'){
   const due=coinCents(failed*OWN_IG_PRICE_COINS),already=coinCents(o.coinsRefunded||0);
   if(due>already){try{await refundOrderCoins(env,o,due-already,'Reembolso automático: comentario de cuenta propia no publicado','own-failed:'+o.id+':'+due);}catch{}}
  }
  const after=JSON.stringify({delivered:o.delivered,remains:o.remains,status:o.status,providerStatus:o.providerStatus,coinsRefunded:o.coinsRefunded,paymentStatus:o.paymentStatus,ownTasks:o.ownTasks||null});
  if(after!==before)await saveOrder(env,o,{index:false}).catch(()=>{});
 }
 return orders;
}
function publicOwnIg(accounts,tasks){
 return{ok:true,
  accounts:accounts.map(a=>{const muse=a.mode==='muse';const fresh=!!(a.museLastSeenAt&&Date.now()-Date.parse(a.museLastSeenAt)<26*3600000);const ready=!!(a.active!==false&&a.autoComment!==false&&(muse?(fresh&&a.museStatus==='activa'):(a.sessionEnc&&a.sessionStatus==='verified')));return{id:a.id,username:a.username,label:a.label||'',mode:muse?'muse':'session',active:a.active!==false,autoComment:a.autoComment!==false,hasSession:!!a.sessionEnc,sessionStatus:muse?(a.museStatus||'esperando_navegador'):(a.sessionEnc?(a.sessionStatus||'verified'):'sin_sesion'),ready,statusText:(a.active===false?'Pausada':a.autoComment===false?'Automático apagado':muse?(a.museStatus==='vencida'?'Sesión vencida en navegador Muse':(fresh&&a.museStatus==='activa')?'Activa en navegador Muse · esperando orden':a.museStatus==='esperando_login'?'Esperando inicio de sesión en Instagram':'Esperando navegador Muse'):( !a.sessionEnc?'Sin sesión conectada en el panel':a.sessionStatus==='vencida'?'Sesión vencida':a.sessionStatus!=='verified'?'Sin verificar':'Activa · esperando orden')),verifiedAt:a.verifiedAt||null,museLastSeenAt:a.museLastSeenAt||null,loginRequestedAt:a.loginRequestedAt||null,nextAllowedAt:a.nextAllowedAt||null,lastError:a.lastError||null,tasksDone:Number(a.tasksDone||0),dailyLimit:Math.min(OWN_IG_DAILY_DEFAULT,Number(a.dailyLimit||OWN_IG_DAILY_DEFAULT)),cooldownMinutes:OWN_IG_COOLDOWN_MIN_DEFAULT,lastCommentAt:a.lastCommentAt||null,createdAt:a.createdAt||null};}),
  tasks:tasks.slice(0,50).map(t=>({id:t.id,accountId:t.accountId,username:t.username,link:igCanonicalLink(t.link)||t.link,shortcode:t.shortcode||igShortcode(t.link),comment:t.comment,status:t.status,processor:t.processor||'session',claimedAt:t.claimedAt||null,source:t.source||'manual',orderId:t.orderId||null,client:t.client||null,error:t.error||null,commentId:t.commentId||null,createdAt:t.createdAt,completedAt:t.completedAt||null,nextAttemptAt:t.nextAttemptAt||null})),
  queue:{waiting:tasks.filter(t=>t.status==='queued').length,museWaiting:tasks.filter(t=>t.status==='queued'&&t.processor==='muse').length,nextAttemptAt:tasks.filter(t=>t.status==='queued'&&t.nextAttemptAt).map(t=>t.nextAttemptAt).sort()[0]||null,readyAccounts:accounts.filter(a=>a.active!==false&&a.autoComment!==false&&((a.mode==='muse'&&a.museLastSeenAt&&Date.now()-Date.parse(a.museLastSeenAt)<26*3600000&&a.museStatus==='activa')||(a.mode!=='muse'&&a.sessionEnc&&a.sessionStatus==='verified'))).length},limits:{perAccountPerDay:OWN_IG_DAILY_DEFAULT,cooldownMinutes:'12-25 aleatorio',quietHours:'23:00-07:00 America/Mexico_City',mode:'gratis_navegador_muse_sin_proxy_ritmo_humano'}};
}
function ownIgLimits(a){return{daily:Math.min(OWN_IG_DAILY_DEFAULT,Math.max(1,Number(a.dailyLimit||OWN_IG_DAILY_DEFAULT))),cooldownMs:12*60000};}
function ownIgWaitMs(a,tasks,now=Date.now()){
 const mine=tasks.filter(t=>t.accountId===a.id&&t.status==='done');
 const day=igMexicoParts(now).date;
 if(mine.filter(t=>igMexicoParts(Date.parse(t.completedAt||t.createdAt||now)).date===day).length>=ownIgLimits(a).daily){
  const{hour}=igMexicoParts(now);return (((7-hour+24)%24)||24)*3600000;
 }
 let wait=igQuietWaitMs(now);
 if(a.nextAllowedAt)wait=Math.max(wait,(Date.parse(a.nextAllowedAt)||0)-now);
 if(a.museBlockedUntil)wait=Math.max(wait,(Date.parse(a.museBlockedUntil)||0)-now);
 const last=mine.reduce((m,t)=>Math.max(m,Date.parse(t.completedAt||t.createdAt||0)||0),0);
 if(last)wait=Math.max(wait,last+12*60000-now);
 return Math.max(0,wait);
}
async function ownIgPostWithAccount(env,accounts,tasks,a,task,{force=false}={}){
 /* Verifica sesión activa ANTES de comentar; sin verificación no comenta. */
 const stored=await ownIgDecrypt(env,a.sessionEnc);
 if(!stored){a.sessionStatus='vencida';a.lastError='Sesión no legible: vuelve a iniciar sesión con la cuenta.';task.status='failed';task.error=a.lastError;await saveOwnIg(env,accounts,tasks);return task;}
 const storedPairs=igCookiePairs(stored);
 const staleVerify=!a.verifiedAt||Date.now()-Date.parse(a.verifiedAt)>2*3600000;
 let cookie=stored;
 if(!storedPairs.csrftoken||!storedPairs.ds_user_id||!storedPairs.mid||!a.verifiedAt||Date.now()-Date.parse(a.verifiedAt)>12*3600000){
  cookie=await igEnrichSession(stored);
  if(cookie!==stored)a.sessionEnc=await ownIgEncrypt(env,cookie);
 }
 const verified=(staleVerify||a.sessionStatus!=='verified')?await igVerifySession(cookie):{ok:true,username:a.username,igUserId:a.igUserId||'',cookie};
 if(verified.ok&&verified.cookie&&verified.cookie!==cookie){cookie=verified.cookie;a.sessionEnc=await ownIgEncrypt(env,cookie);}
 if(!verified.ok){
  a.sessionStatus=verified.expired?'vencida':'sin_verificar';a.lastError=verified.error;
  task.status=verified.expired?'failed':'queued';task.error=verified.error;
  if(task.status==='queued')task.nextAttemptAt=new Date(Date.now()+igRandMs(3*3600000,6*3600000)).toISOString();
  await saveOwnIg(env,accounts,tasks);return task;
 }
 a.username=verified.username;a.igUserId=verified.igUserId||a.igUserId||'';a.sessionStatus='verified';a.verifiedAt=new Date().toISOString();a.lastError=null;
 task.username=a.username;
 const exactLink=igCanonicalLink(task.link);
 if(!exactLink||(task.shortcode&&task.shortcode!==igShortcode(exactLink))){task.status='failed';task.error='El enlace no coincide exactamente con la publicación pedida; no se comentó.';await saveOwnIg(env,accounts,tasks);return task;}
 task.link=exactLink;task.shortcode=igShortcode(exactLink);task.status='posting';await saveOwnIg(env,accounts,tasks);
 try{
  const posted=await igPostComment(cookie,task.link,task.comment);
  task.status='done';task.commentId=posted.commentId||null;task.completedAt=new Date().toISOString();task.error=null;task.nextAttemptAt=null;
  if(posted.cookie&&posted.cookie!==cookie)a.sessionEnc=await ownIgEncrypt(env,posted.cookie);
  ownIgMarkCommented(a,task.completedAt);
 }catch(e){
  task.error=e.message||'No se pudo comentar';
  if(e.expired){a.sessionStatus='vencida';a.lastError=task.error;task.status='failed';}
  else if(e.blocked){a.lastError=task.error;task.status='queued';task.nextAttemptAt=new Date(Date.now()+igRandMs(6*3600000,12*3600000)).toISOString();a.nextAllowedAt=task.nextAttemptAt;}
  else task.status='failed';
 }
 await saveOwnIg(env,accounts,tasks);return task;
}
async function processOwnIgQueue(env,{forceTaskId=null}={}){
 if(!env.KRAVE_SMM)return null;
 return ownIgSerial(async()=>{
  const{accounts,tasks}=await loadOwnIg(env);
  const now=Date.now();
  const due=tasks.filter(t=>t.status==='queued'&&t.processor!=='muse'&&(forceTaskId?t.id===forceTaskId:(!t.nextAttemptAt||Date.parse(t.nextAttemptAt)<=now))).sort((x,y)=>String(x.createdAt).localeCompare(String(y.createdAt)));
  let processed=0;
  for(const task of due.slice(0,1)){ /* ritmo humano: uno por corrida */
   const a=accounts.find(x=>x.id===task.accountId);
   if(!a||a.active===false||a.mode==='muse'||!a.sessionEnc){task.status='failed';task.error='Cuenta pausada o sin sesión conectada';continue;}
   const wait=forceTaskId?0:ownIgWaitMs(a,tasks);
   if(wait>0){task.nextAttemptAt=new Date(now+wait).toISOString();continue;}
   await ownIgPostWithAccount(env,accounts,tasks,a,task,{force:!!forceTaskId});processed++;
  }
  await saveOwnIg(env,accounts,tasks);
  const ownOrders=[...new Set(due.filter(t=>t.source==='own_service'&&t.orderId).map(t=>t.orderId))];
  if(ownOrders.length){const os=[];for(const id of ownOrders){const o=await getOrder(env,id);if(o)os.push(o);}await syncOwnServiceOrders(env,os).catch(()=>null);}
  return{accounts,tasks,processed};
 });
}
async function ownIgAutoCommentForOrder(env,order){
 /* Pedido Instagram foto/reel -> cuenta propia verificada comenta sola.
    Nunca tumba el pedido: cualquier fallo queda registrado en la tarea. */
 try{
  if(!env.KRAVE_SMM||!order||order.network!=='instagram'||!igShortcode(order.link))return null;
  return await ownIgSerial(async()=>{
   const{accounts,tasks}=await loadOwnIg(env);
   if(tasks.some(t=>t.orderId===order.id&&['done','posting','queued','failed'].includes(t.status)))return null;
   const candidates=accounts.filter(a=>a.active!==false&&a.autoComment!==false&&(a.mode==='muse'||a.sessionEnc))
    .sort((x,y)=>((y.mode==='muse')-(x.mode==='muse'))||(Number(x.tasksDone||0)-Number(y.tasksDone||0))||String(x.lastCommentAt||'').localeCompare(String(y.lastCommentAt||'')));
   if(!candidates.length)return null;
   const analyzed=await analyzeIgLink(env,order.link).catch(()=>null);
   if(!analyzed?.read)return null;
   const seed=[...String(order.id||'')].reduce((n,c)=>n+c.charCodeAt(0),7);
   for(const a of candidates){
    if(analyzed?.username&&analyzed.username.toLowerCase()===a.username)continue; /* no comentar su propia foto */
    let comment='';
    for(let s=seed;s<seed+6&&!comment;s++){
     const c=naturalComments(analyzed.name||'',analyzed.context||'',1,analyzed.details||[],s,analyzed.username||'',analyzed.gender||'',[],analyzed.caption||'')[0]||'';
     if(!tasks.some(t=>t.accountId===a.id&&igShortcode(t.link)===igShortcode(order.link)&&commentCoreKey(t.comment)===commentCoreKey(c)))comment=c;
    }
    if(!comment)continue;
    const task={id:crypto.randomUUID(),accountId:a.id,username:a.username,link:igCanonicalLink(order.link),shortcode:igShortcode(order.link),comment,status:'queued',processor:a.mode==='muse'?'muse':'session',source:'pedido',orderId:order.id,client:order.username||null,createdAt:new Date().toISOString(),completedAt:null,nextAttemptAt:ownIgHumanNextAt(a,tasks),error:null};
    tasks.unshift(task);
    await saveOwnIg(env,accounts,tasks);return task;
   }
   await saveOwnIg(env,accounts,tasks);return null;
  });
 }catch{return null;}
}
async function ownIgKeepAlive(env){
 /* Sesión persistente sin re-login: una cuenta por corrida, solo de
    día, verificación cada 12-20 h; si Instagram frena (429) se espera
    12 h sin marcar la sesión como vencida. Las cuentas en modo
    navegador Muse no se tocan desde el servidor. */
 if(!env.KRAVE_SMM||igQuietWaitMs()>0)return null;
 return ownIgSerial(async()=>{
  const{accounts,tasks}=await loadOwnIg(env);
  const stale=accounts.filter(a=>a.active!==false&&a.mode!=='muse'&&a.sessionEnc&&(!a.verifiedAt||Date.now()-Date.parse(a.verifiedAt)>12*3600000)&&(!a.keepAliveRetryAt||Date.parse(a.keepAliveRetryAt)<=Date.now()))
   .sort((x,y)=>String(x.verifiedAt||'').localeCompare(String(y.verifiedAt||'')))[0];
  if(!stale)return null;
  const stored=await ownIgDecrypt(env,stale.sessionEnc);
  if(!stored){stale.sessionStatus='vencida';stale.lastError='Sesión no legible: vuelve a conectar la cuenta.';await saveOwnIg(env,accounts,tasks);return stale;}
  const cookie=await igEnrichSession(stored);
  if(cookie!==stored)stale.sessionEnc=await ownIgEncrypt(env,cookie);
  const verified=await igVerifySession(cookie);
  if(verified.ok){
   if(verified.cookie&&verified.cookie!==cookie)stale.sessionEnc=await ownIgEncrypt(env,verified.cookie);
   stale.sessionStatus='verified';stale.verifiedAt=new Date().toISOString();stale.lastError=null;
   stale.keepAliveRetryAt=new Date(Date.now()+igRandMs(12*3600000,20*3600000)).toISOString();
   stale.username=verified.username;stale.igUserId=verified.igUserId||stale.igUserId||'';
  }else if(verified.expired){
   stale.sessionStatus='vencida';stale.lastError=verified.error;
  }else{
   stale.keepAliveRetryAt=new Date(Date.now()+12*3600000).toISOString();
   stale.lastError=verified.error;
  }
  await saveOwnIg(env,accounts,tasks);return stale;
 });
}
function scheduleOwnIgAutoComment(env,ctx,order){
 const job=ownIgAutoCommentForOrder(env,order).catch(()=>null);
 if(ctx?.waitUntil)ctx.waitUntil(job);return job;
}

// Almacén principal: Supabase (tabla krave_kv) vía REST con service_role.
// KV queda solo como respaldo de lectura para migrar datos viejos sin copiarlos
// a mano: si una llave no está en Supabase pero sí en KV, se copia al leerla.
// Las escrituras van a Supabase (KV gratis se quedó sin cuota diaria).

/* ===== Kravion AutoBoost — Community Manager 24/7 (MVP realista) =====
   Detecta publicación nueva por ID único, analiza la foto/video para
   comentarios, decide DENTRO de las reglas del cliente (topes, pausa
   nocturna, modo parcial, saldo), ejecuta el combo por partes, mide
   solo métricas públicas verificables y reporta/recomienda con datos
   reales. Nada corre antes del clic de activar. Sin métricas que
   Instagram no expone: sin alcance, sin ROI, sin benchmark. */
const AB_SIZES=[5000,10000,25000,50000];
const AB_SIZE_NAMES={5000:'Pequeño',10000:'Mediano',25000:'Grande',50000:'Artista'};
const AB_MODES=['natural','rapido','vip'];
/* Esperas por parte según modo (minutos, rango aleatorio). */
const AB_DELAYS={natural:{views:[3,10],likes:[1,5],comments:[2,8],saves:[3,10],shares:[5,15]},
 rapido:{views:[1,3],likes:[0.5,2],comments:[1,3],saves:[1,3],shares:[2,5]},
 vip:{views:[0,0.5],likes:[0,0.5],comments:[1,2],saves:[1,2],shares:[2,4]}};
const abRandMin=([a,b])=>a+Math.random()*Math.max(0,b-a);
const abKey=u=>'autoboost:'+u, abReportsKey=u=>'autoboost-reports:'+u;
async function abLoad(env,username){return env.KRAVE_SMM?await env.KRAVE_SMM.get(abKey(username),'json').catch(()=>null):null;}
async function abSave(env,cfg){
 await env.KRAVE_SMM.put(abKey(cfg.username),JSON.stringify(cfg));
 const idx=await env.KRAVE_SMM.get('autoboost-index','json').catch(()=>[])||[];
 if(!idx.includes(cfg.username)){idx.push(cfg.username);await env.KRAVE_SMM.put('autoboost-index',JSON.stringify(idx.slice(0,500)));}
 return cfg;
}
async function abReports(env,username){return env.KRAVE_SMM?await env.KRAVE_SMM.get(abReportsKey(username),'json').catch(()=>[])||[]:[];}
async function abSaveReports(env,username,reports){await env.KRAVE_SMM.put(abReportsKey(username),JSON.stringify(reports.slice(0,60)));}
function abMexicoParts(now=Date.now()){
 const p=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(new Date(now));
 const g=t=>p.find(x=>x.type===t)?.value||'';
 return{day:`${g('year')}-${g('month')}-${g('day')}`,month:`${g('year')}-${g('month')}`,mins:(Number(g('hour'))%24)*60+Number(g('minute'))};
}
function abInNight(cfg,now=Date.now()){
 if(!cfg.nightOn)return false;
 const toMin=s=>{const m=String(s||'').match(/^(\d{1,2}):(\d{2})$/);return m?Number(m[1])*60+Number(m[2]):null;};
 const a=toMin(cfg.nightStart),b=toMin(cfg.nightEnd);if(a==null||b==null||a===b)return false;
 const cur=abMexicoParts(now).mins;
 return a<b?(cur>=a&&cur<b):(cur>=a||cur<b);
}
/* Lectura pública de un perfil con estado honesto:
   public | private | not_found | pending (Instagram bloqueó/no dejó leer).
   Un 404 de Instagram desde servidor es AMBIGUO: también lo devuelve al
   bloquear datacenter/login. Nunca basta un solo 404 para decir que la
   cuenta no existe (Jimena @jimenagallegotv existe y salía "no encontrado").
   "not_found" exige prueba fuerte: las DOS rutas (API + HTML) en 404 con
   texto explícito de página no disponible y sin señales de bloqueo/login,
   y aun así un cliente IG conocido de KraveAI nunca se marca no encontrado. */
const IG_NOT_FOUND_TEXT=/(sorry, this page isn'?t available|page not found|the link you followed may be broken|user not found|usuario no encontrado|esta p[aá]gina no est[aá] disponible)/i;
const IG_BLOCK_TEXT=/(checkpoint|challenge_required|please wait a few minutes|rate limit|too many requests|login_required|accounts\/login|inicia sesi[oó]n)/i;
/* Muro real de Instagram: login/challenge/checkpoint/rate-limit. Si aparece
   y no hay evidencia exacta del perfil, NO se parsea esa página como si
   fuera el perfil: se marca pendiente/bloqueado y se reintenta con backoff. */
const IG_WALL_TEXT=/(checkpoint_required|challenge_required|please wait a few minutes|login_required|"is_login"\s*:\s*true|<title>\s*(log in|iniciar sesi[oó]n)[^<]*instagram|action="\/accounts\/login|name="username"[^>]{0,300}type="password")/i;
const igJitter=(a,b)=>Math.round(a+Math.random()*Math.max(0,b-a));
function igBrowserHeaders(u,mobile=false){
 if(mobile)return{
  'User-Agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
  'Accept':'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language':'es-MX,es;q=0.9,en;q=0.8','Referer':'https://www.instagram.com/',
  'Sec-Fetch-Dest':'document','Sec-Fetch-Mode':'navigate','Sec-Fetch-Site':'same-origin','Sec-Fetch-User':'?1',
  'Upgrade-Insecure-Requests':'1','Cache-Control':'no-cache'};
 return{
  'User-Agent':'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept':'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language':'es-MX,es;q=0.9,en;q=0.8','Referer':'https://www.instagram.com/',
  'Sec-CH-UA':'"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
  'Sec-CH-UA-Mobile':'?0','Sec-CH-UA-Platform':'"macOS"',
  'Sec-Fetch-Dest':'document','Sec-Fetch-Mode':'navigate','Sec-Fetch-Site':'same-origin','Sec-Fetch-User':'?1',
  'Upgrade-Insecure-Requests':'1','Cache-Control':'no-cache'};
}
function igWallEvidence(status,url,body){
 if([401,403,429].includes(Number(status)))return true;
 try{const p=new URL(url||'').pathname;if(/^\/(accounts\/login|challenge|checkpoint)(\/|$)/.test(p))return true;}catch(e){}
 return IG_WALL_TEXT.test(String(body||'').slice(0,250000));
}
/* Freno anti-ráfaga por perfil dentro del isolate: validar/guardar/revisar
   seguidos no deben disparar 3 cadenas completas contra Instagram. */
const igReadCache=new Map();
function igCacheGet(u){
 const hit=igReadCache.get(u);if(!hit)return null;
 const ttl=hit.info.status==='pending'?20000:60000;
 return Date.now()-hit.at<ttl?{...hit.info,rateLimited:true}:null;
}
function igCacheSet(u,info){igReadCache.set(u,{at:Date.now(),info});return info;}
function igOgMeta(html,prop){
 const esc=prop.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 const m=html.match(new RegExp('property="'+esc+'" content="([^"]*)"'))||html.match(new RegExp('content="([^"]*)" property="'+esc+'"'));
 return m?m[1].replace(/&amp;/g,'&').replace(/&#0?64;/g,'@').replace(/&#x2022;/g,'•'):'';
}
function igParseProfileHtml(u,html){
 const ogTitle=igOgMeta(html,'og:title'),ogDesc=igOgMeta(html,'og:description');
 const exactOg=new RegExp('\\(@'+u.replace(/\./g,'\\.')+'\\)','i').test(ogTitle);
 const followersExact=igNum(html,'follower_count');
 const meta=ogDesc.match(/([\d.,]+[KM]?)\s+(?:Followers|seguidores),\s+([\d.,]+[KM]?)\s+(?:Following|seguidos),\s+([\d.,]+[KM]?)\s+(?:Posts|publicaciones)/i);
 const isPrivate=/"is_private":true/.test(html);
 const isPublicFlag=/"is_private":false/.test(html);
 const exactUsername=new RegExp('"username":"'+u.replace(/\./g,'\\.')+'"','i').test(html);
 if(!exactOg&&!exactUsername)return null; /* sin evidencia exacta, no se parsea */
 if(followersExact==null&&!meta&&!isPrivate&&!isPublicFlag)return null;
 const posts=[];const seen=new Set();
 /* Timeline moderno: polaris_ordered_timeline_connection con "code";
    formato viejo: "shortcode". Ambos cuentan como lectura real. */
 const tlAt=html.indexOf('polaris_ordered_timeline_connection');
 const scope=tlAt>=0?html.slice(tlAt,tlAt+400000):html;
 const re=/"(?:shortcode|code)":"([A-Za-z0-9_-]{5,20})"/g;let m;
 while((m=re.exec(scope))&&posts.length<12){
  const code=m[1];if(seen.has(code))continue;
  const around=scope.slice(Math.max(0,m.index-500),m.index+1500);
  if(tlAt<0&&!/"shortcode"/.test(scope.slice(m.index,m.index+15)))continue;
  seen.add(code);
  const isVideo=/"is_video":true/.test(around)||/XIGPolarisVideoMedia|GraphVideo/.test(around);
  const isCarousel=/XIGPolarisCarouselMedia|GraphSidecar/.test(around);
  const pkM=around.match(/"pk":"(\d{6,})"/);
  const likesM=around.match(/"edge_liked_by":\{"count":(\d+)\}/)||around.match(/"edge_media_preview_like":\{"count":(\d+)\}/)||around.match(/"like_count":(\d+)/);
  const comM=around.match(/"edge_media_to_comment":\{"count":(\d+)\}/)||around.match(/"comment_count":(\d+)/);
  const viewsM=around.match(/"video_view_count":(\d+)/)||around.match(/"play_count":(\d+)/);
  const takenM=around.match(/"taken_at_timestamp":(\d+)/)||around.match(/"taken_at":(\d{9,})/);
  const thumbM=around.match(/"display_uri":"([^"]+)"/)||around.match(/"display_url":"([^"]+)"/);
  posts.push({id:pkM?pkM[1]:code,shortcode:code,kind:isVideo?'video':(isCarousel?'carrusel':'foto'),
   link:'https://www.instagram.com/'+(isVideo?'reel':'p')+'/'+code+'/',
   takenAt:takenM?new Date(Number(takenM[1])*1000).toISOString():null,
   likes:likesM?Number(likesM[1]):null,comments:comM?Number(comM[1]):null,
   views:viewsM?Number(viewsM[1]):null,thumb:thumbM?thumbM[1].replace(/\\\//g,'/'):''});
 }
 /* Timeline Polaris moderno: nodos XIGPolaris*Media con pk numérico y sin
    shortcode; el shortcode se deriva del pk (base64 IG). Sin likes/fecha
    en este HTML: quedan null, no se inventan. */
 if(!posts.length){
  const AL='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const enc=n=>{let s='';while(n>0n){s=AL[Number(n%64n)]+s;n/=64n;}return s;};
  const nodeRe=/"__typename":"XIGPolaris(\w+)Media"[^]{0,300}?"pk":"(\d{10,})"/g;let nm;
  const seenPk=new Set();
  while((nm=nodeRe.exec(html))&&posts.length<12){
   const pk=nm[2];if(seenPk.has(pk))continue;seenPk.add(pk);
   const around=html.slice(nm.index,nm.index+4000);
   const product=(around.match(/"product_type":"([^"]+)"/)||[])[1]||'';
   const kind=nm[1]==='Video'||product==='clips'?'video':nm[1]==='Carousel'?'carrusel':'foto';
   const thumbM=around.match(/"url":"(https:[^"]+?\.jpg[^"]*)"/);
   posts.push({id:pk,shortcode:enc(BigInt(pk)),kind,
    link:'https://www.instagram.com/'+(kind==='video'?'reel':'p')+'/'+enc(BigInt(pk))+'/',
    takenAt:null,likes:null,comments:null,views:null,
    thumb:thumbM?thumbM[1].replace(/\\\//g,'/'):''});
  }
 }
 const mediaCount=igNum(html,'media_count')??(meta?igCompact(meta[3]):null);
 const fullName=igStr(html,'full_name')||(ogTitle?ogTitle.replace(/\s*\(@[^)]+\).*$/,'').trim():'');
 return{username:u,status:isPrivate?'private':'public',exists:true,private:isPrivate?true:(isPublicFlag?false:false),
  followers:followersExact??(meta?igCompact(meta[1]):null),
  following:igNum(html,'following_count')??(meta?igCompact(meta[2]):null),mediaCount,
  fullName,pic:igStr(html,'profile_pic_url')||igOgMeta(html,'og:image'),posts,
  postsRead:posts.length>0||mediaCount===0,source:'instagram-html-og'};
}

/* AutoBoost acepta @usuario, usuario o link completo de perfil:
   instagram.com/usuario (con o sin https/www/query). Extrae el usuario y
   guarda el link canónico. Links de publicación/reel/share no sirven. */
function parseIgProfileInput(value){
 const raw=String(value||'').trim();
 if(!raw)return null;
 const reserved=new Set(['p','reel','reels','tv','stories','story','explore','accounts','account','direct','share','about','developer','legal','privacy','terms','challenge','emails','web','api','graphql','static','favicon.ico','robots.txt']);
 const compact=raw.replace(/\s+/g,'');
 let candidate='';
 if(/instagram\.com|threads\.(?:com|net)/i.test(compact)){
  try{
   const withScheme=/^[a-z][a-z0-9+.-]*:\/\//i.test(compact)?compact:'https://'+compact.replace(/^\/+/,'');
   const u=new URL(withScheme);const host=u.hostname.toLowerCase();
   if(!/(^|\.)instagram\.com$/.test(host)&&!/(^|\.)threads\.(com|net)$/.test(host))return null;
   const seg=u.pathname.split('/').filter(Boolean).map(x=>{try{return decodeURIComponent(x);}catch(e){return x;}});
   candidate=String(seg[0]||'').replace(/^@/,'').toLowerCase();
   if(!candidate||reserved.has(candidate))return null;
  }catch(e){return null;}
 }else{
  if(compact.includes('/'))return null;
  candidate=compact.replace(/^@/,'').toLowerCase();
 }
 if(!/^[a-z0-9._]{1,30}$/.test(candidate)||candidate.startsWith('.')||candidate.endsWith('.')||candidate.includes('..'))return null;
 return{username:candidate,url:'https://www.instagram.com/'+candidate+'/'};
}
async function igProfileStatus(username,{bypassCache=false}={}){
 const parsedIg=parseIgProfileInput(username);const raw=parsedIg?parsedIg.username:String(username||'').trim().replace(/^@/,'').toLowerCase();
 const u=(typeof IG_ALIAS!=='undefined'&&IG_ALIAS[raw])||raw;
 if(!/^[a-z0-9._]{1,30}$/.test(u))return{username:u,status:'not_found',exists:false,private:false,posts:[],postsRead:false,strongNotFound:true,source:'validacion'};
 const cached=bypassCache?null:igCacheGet(u);if(cached)return cached;
 /* Cadena real para desconocidos (sin lista conocida), con freno honesto:
    headers de navegador, variantes espaciadas con jitter y corte inmediato
    si Instagram devuelve muro login/challenge/429. Una página de muro
    nunca se parsea como perfil. */
 const htmlVariants=[
  {url:'https://www.instagram.com/'+encodeURIComponent(u)+'/',headers:igBrowserHeaders(u,false)},
  {url:'https://www.instagram.com/'+encodeURIComponent(u)+'/?hl=es',headers:igBrowserHeaders(u,true)}
 ];
 let html404=0,htmlExplicit=0,htmlBlocked=0,htmlErrorPage=0,htmlStatus=null,htmlTried=0,partial=null,wall=false;
 for(let i=0;i<htmlVariants.length;i++){
  const v=htmlVariants[i];
  if(i>0)await igSleep(igJitter(800,1600));
  try{
   const r=await fetch(v.url,{headers:v.headers,redirect:'follow'}).catch(()=>null);
   if(!r)continue;htmlTried++;htmlStatus=r.status;
   const body=await r.text().catch(()=>'');
   const isWall=igWallEvidence(r.status,r.url,body);
   if(r.ok&&!isWall){
    const parsed=igParseProfileHtml(u,body);
    if(parsed&&(parsed.postsRead||parsed.status==='private'))return igCacheSet(u,parsed);
    if(parsed)partial=parsed; /* existe, publicaciones aún no leídas */
    else if(/<title>Instagram<\/title>/.test(body)&&/PolarisError/.test(body))htmlErrorPage++;
    else htmlBlocked++;
   }else if(r.ok&&isWall){
    /* Solo se acepta si hay evidencia exacta y completa del perfil;
       el muro genérico no se parsea. */
    const parsed=igParseProfileHtml(u,body);
    if(parsed&&(parsed.postsRead||parsed.status==='private'))return igCacheSet(u,parsed);
    if(parsed)partial=parsed;
    wall=true;htmlBlocked++;break;
   }else if(r.status===404){
    html404++;if(IG_NOT_FOUND_TEXT.test(body))htmlExplicit++;
    if(isWall){wall=true;htmlBlocked++;break;}
   }else if([401,403,429].includes(r.status)){wall=true;htmlBlocked++;break;}
  }catch(e){}
 }
 if(partial)return igCacheSet(u,{...partial,status:'pending',exists:true,private:partial.private??null,
  posts:[],postsRead:false,pendingRead:true,blocked:wall,source:partial.source+'+publicaciones-pendientes'});
 let api404=false,apiExplicit=false,apiBlocked=false,apiStatus=null;
 if(!wall){
  await igSleep(igJitter(700,1400));
  try{
   const r=await fetch('https://www.instagram.com/api/v1/users/web_profile_info/?username='+encodeURIComponent(u),{
    headers:{...igBrowserHeaders(u,true),'x-ig-app-id':'936619743392459','Accept':'application/json',
     'Referer':'https://www.instagram.com/'+encodeURIComponent(u)+'/','x-requested-with':'XMLHttpRequest',
     'Sec-Fetch-Dest':'empty','Sec-Fetch-Mode':'cors','Sec-Fetch-Site':'same-origin'}}).catch(()=>null);
   apiStatus=r?r.status:null;
   if(r&&r.ok){
    const body=await r.text().catch(()=>'');
    if(igWallEvidence(r.status,r.url,body)){wall=true;apiBlocked=true;}
    else{
     let d=null;try{d=JSON.parse(body);}catch(e){}
     const user=d&&d.data&&d.data.user;
     if(user&&String(user.username||'').toLowerCase()===u){
      const edges=user.edge_owner_to_timeline_media?.edges||[];
      const posts=edges.map(e=>e.node).filter(n=>n&&n.shortcode).map(n=>({
       id:String(n.id||n.shortcode),shortcode:n.shortcode,
       kind:n.is_video?'video':(n.__typename==='GraphSidecar'?'carrusel':'foto'),
       link:'https://www.instagram.com/'+(n.is_video?'reel':'p')+'/'+n.shortcode+'/',
       takenAt:n.taken_at_timestamp?new Date(n.taken_at_timestamp*1000).toISOString():null,
       likes:n.edge_liked_by?.count??n.edge_media_preview_like?.count??null,
       comments:n.edge_media_to_comment?.count??null,
       views:n.video_view_count??n.video_play_count??null,
       thumb:n.thumbnail_src||n.display_url||''}));
      return igCacheSet(u,{username:u,status:user.is_private?'private':'public',exists:true,private:!!user.is_private,followers:user.edge_followed_by?.count??null,
       following:user.edge_follow?.count??null,mediaCount:user.edge_owner_to_timeline_media?.count??null,
       fullName:user.full_name||'',pic:user.profile_pic_url_hd||user.profile_pic_url||'',posts,postsRead:true,source:'instagram-publico'});
     }
    }
   }else if(r&&r.status===404){
    api404=true;const body=await r.text().catch(()=>'');
    apiExplicit=IG_NOT_FOUND_TEXT.test(body);apiBlocked=igWallEvidence(r.status,r.url,body);wall=apiBlocked;
   }else if(r&&[401,403,429].includes(r.status)){apiBlocked=true;wall=true;}
  }catch(e){}
 }
 /* Ruta viva extra (sin listas): función Netlify con otra salida a
    internet lee Instagram + Threads en vivo, también con freno y muro.
    Threads con og exacto prueba existencia aunque IG bloquee al Worker. */
 try{
  const r=await fetch('https://kraveai.netlify.app/.netlify/functions/ig-live-validate?u='+encodeURIComponent(u),{headers:{'Accept':'application/json'}}).catch(()=>null);
  if(r&&r.ok){const d=await r.json().catch(()=>null);const v=d&&d.validation;
   if(v&&(v.status==='public'||v.status==='private'))return igCacheSet(u,{...v,posts:v.posts||[],postsRead:!!v.postsRead});
   if(v&&v.exists===true)return igCacheSet(u,{username:u,status:'pending',exists:true,private:null,followers:v.followers??null,
    following:null,mediaCount:null,fullName:v.fullName||'',pic:v.pic||'',posts:[],postsRead:false,
    pendingRead:true,blocked:true,source:v.source||'threads-en-vivo'});
  }
 }catch(e){}
 /* No encontrado solo con prueba fuerte y repetida, sin muro:
    - 2+ HTML de error de Instagram, o API 404 explícito + HTML 404 explícito. */
 if(!wall&&htmlErrorPage>=2&&!htmlBlocked)
  return igCacheSet(u,{username:u,status:'not_found',exists:false,private:false,posts:[],postsRead:false,strongNotFound:true,source:'instagram-html-error-confirmado',apiStatus,htmlStatus});
 if(!wall&&api404&&apiExplicit&&html404>=1&&htmlExplicit>=1&&!apiBlocked&&!htmlBlocked)
  return igCacheSet(u,{username:u,status:'not_found',exists:false,private:false,posts:[],postsRead:false,strongNotFound:true,source:'instagram-404-confirmado',apiStatus,htmlStatus});
 return igCacheSet(u,{username:u,status:'pending',exists:null,private:null,posts:[],postsRead:false,
  blocked:true,wall,source:'instagram-bloqueo',httpStatus:htmlStatus??apiStatus,apiStatus,htmlStatus,htmlTried,htmlErrorPage});
}
/* Evidencia de existencia guardada en KraveAI: clientes IG conocidos y su
   snapshot del servidor (o un perfil ya leído antes). Si Instagram bloquea
   la lectura en vivo, esto prueba que la cuenta existe: se muestra
   detectada/pendiente de verificación y se permite activar; el monitoreo
   reintenta la lectura real y nunca cobra publicaciones viejas. */
async function knownIgEvidence(env,username){
 const parsedIg=parseIgProfileInput(username);const raw=parsedIg?parsedIg.username:String(username||'').trim().replace(/^@/,'').toLowerCase();
 const u=(typeof IG_ALIAS!=='undefined'&&IG_ALIAS[raw])||raw;
 const inClients=typeof CLIENTS_IG!=='undefined'&&CLIENTS_IG.includes(u);
 let info=null;
 if(env&&env.KRAVE_SMM){
  const snap=await clientsSnapshotStored(env).catch(()=>null);
  info=(snap&&snap.usuarios&&snap.usuarios[u])||null;
  if(!info)info=await env.KRAVE_SMM.get('ig-profile:'+u,'json').catch(()=>null);
 }
 if(!inClients&&!info)return null;
 if(info&&(info.follower_count!=null||info.media_count!=null||info.full_name)){
  return{username:u,exists:true,known:true,private:info.is_private==null?null:!!info.is_private,
   followers:info.follower_count??null,following:info.following_count??null,
   mediaCount:info.media_count??null,fullName:info.full_name||'',
   pic:info.profile_pic_url||'',evidenceAt:info.updatedAt||null,source:'clientes-kraveai'};
 }
 return{username:u,exists:true,known:true,private:null,followers:null,following:null,
  mediaCount:null,fullName:'',pic:'',evidenceAt:null,source:'clientes-kraveai'};
}
async function igProfileStatusKnown(env,username,opts={}){
 const info=await igProfileStatus(username,opts);
 if(info.status==='public'||info.status==='private')return info;
 const known=await knownIgEvidence(env,info.username).catch(()=>null);
 if(!known)return info;
 return{...info,status:'pending',exists:true,known:true,pendingRead:true,posts:[],postsRead:false,
  private:known.private,followers:known.followers,following:known.following,
  mediaCount:known.mediaCount,fullName:known.fullName,pic:known.pic,
  evidenceAt:known.evidenceAt,source:'clientes-kraveai+'+info.source};
}
async function igLatestPosts(username){const info=await igProfileStatus(username);return info&&info.status==='public'?info:null;}
/* Plan del combo en servidor: mismos servicios/rentabilidad que el
   Servicio Premium Artista manual (badge combo-fast), cantidades
   proporcionales y precio Pequeño fijo 5,000; resto mayor entre mitad
   y piso 73.248% por parte (v252). */
async function abComboPlan(env,size,kind){
 const prep=await preparedCatalog(env);
 const isVideo=kind==='video';
 const badge=size===5000?(isVideo?'combo-fast-small-video':'combo-fast-small-photo'):'combo-fast';
 const ratios={likes:1,views:20,comments:.01,saves:.15,shares:.10};
 const fixedCoins=isVideo?COMBO_SMALL_COINS.video:COMBO_SMALL_COINS.foto;
 const fixedQty={likes:5000,views:100000,comments:100,saves:1000,shares:1000};
 const rows=[];
 for(const type of['likes','views','comments','saves','shares']){
  if(type==='views'&&!isVideo)continue;
  const opts=prep.services.filter(s=>s.network==='instagram'&&s.type===type&&s._effEnabled&&s._effPrice>0);
  const svc=opts.find(s=>s._stats?.badges?.includes(badge))||opts.find(s=>s._stats?.badges?.includes('combo-fast'))||opts.find(s=>s._stats?.badges?.includes('recommended'));
  if(!svc)continue;
  const sale=effectivePrice(svc,prep.prices);
  if(!sale.enabled||sale.price<svc._minSafePrice)continue;
  let qty=size===5000?fixedQty[type]:Math.round(size*ratios[type]);
  if(type==='comments')qty=Math.min(Math.max(qty,100),300);
  qty=Math.max(svc.min,Math.min(svc.max||qty,qty));
  if(size===5000&&qty!==fixedQty[type])continue; /* fijo exacto o no entra */
  const fullMXN=orderAmountMXN(svc,sale.price,qty);
  const coins=size===5000?fixedCoins[type]:mxnToCoins(Math.ceil(comboChargeMXNPer1000({...svc,_effPrice:sale.price})*qty/1000*100-1e-9)/100);
  rows.push({type,service:svc.id,serviceName:brandText(svc.name),qty,coins,fullCoins:mxnToCoins(fullMXN),costUSD:reserveCostUSD(svc,qty)});
 }
 return{size,kind:isVideo?'video':'foto',rows,total:Math.round(rows.reduce((a,r)=>a+r.coins,0)*100)/100};
}
function abCommittedCoins(reports,now=Date.now()){
 const{day,month}=abMexicoParts(now);let d=0,mo=0;
 for(const r of reports){
  const rp=abMexicoParts(Date.parse(r.detectedAt||r.createdAt||now)||now);
  const coins=(r.parts||[]).filter(p=>['pending','sent'].includes(p.status)).reduce((a,p)=>a+Number(p.coins||0),0);
  if(rp.day===day)d+=coins;if(rp.month===month)mo+=coins;
 }
 return{day:Math.round(d*100)/100,month:Math.round(mo*100)/100};
}
function abPublicCfg(cfg,reports,walletCoins){
 if(!cfg)return null;
 const committed=abCommittedCoins(reports||[]);
 const{seenIds,baselineIds,...rest}=cfg;
 const knownClient=typeof CLIENTS_IG!=='undefined'&&CLIENTS_IG.includes(cfg.igUsername);
 const monitorStatus=!cfg.active?'off':cfg.paused?'paused':
  cfg.validationStatus==='private'?'private':cfg.validationStatus==='not_found'&&!knownClient?'not_found':
  (cfg.checkStatus==='pending'||cfg.validationStatus==='pending'||!cfg.baselineDone)?'pending':'monitoring';
 return{...rest,monitorStatus,seenCount:(seenIds||[]).length,committed,walletCoins:walletCoins??null,
  reports:(reports||[]).slice(0,20)};
}
async function abNotify(env,cfg,title,body,dedupe){
 return notifyKrave(env,['admin',cfg.username], 'autoboost',title,body,dedupe||null);
}
/* Ejecuta una parte: revalida saldo, descuenta exacto, envía, registra
   como pedido normal (entra a guardia/rescate). Si falla el envío,
   reembolso automático. Nunca endeuda. */
async function abExecutePart(env,cfg,report,part){
 const link=report.link;
 let commentsText=null;
 if(part.type==='comments'){
  let lines=[];let analysis=null;
  try{
   analysis=await analyzeIgLink(env,link);
   if(analysis.read)lines=naturalComments(analysis.name||'',analysis.context||'',part.qty,analysis.details||[],Date.now()%100000,cfg.igUsername,analysis.gender||'',[],analysis.caption||'');
  }catch(e){}
  part.analysis=analysis?{read:!!analysis.read,visionVerified:!!analysis.visionVerified,gender:analysis.gender||'',context:analysis.context||'',details:analysis.details||[],source:analysis.source||'',reason:analysis.reason||''}:null;
  if(!analysis?.read){part.status='skipped';part.error='Kravion no pudo verificar la foto/video con visión: comentarios no enviados, sin inventar y sin descontar coins.';await abNotify(env,cfg,'🛡️ Kravion AutoBoost','Detecté tu publicación, pero no pude verificar la foto/video para comentarios. No envié comentarios inventados ni desconté esa parte.','ab-vision:'+report.id);return part;}
  const uniq=[];const keys=new Set();
  for(const c of lines){const k=commentCoreKey(c);if(k&&!keys.has(k)){keys.add(k);uniq.push(c);}}
  commentsText=uniq.slice(0,part.qty).join('\n');
  part.qty=uniq.slice(0,part.qty).length;
  if(!part.qty){part.status='failed';part.error='No se pudieron generar comentarios únicos';return part;}
 }
 const record={id:orderId(),requestId:'autoboost:'+report.id+':'+part.type,username:cfg.username,
  accountName:cfg.accountName||cfg.username,service:part.service,serviceName:part.serviceName,
  network:'instagram',type:part.type,link,quantity:part.qty,
  ...(commentsText?{customComments:part.qty,commentsText}:{}),
  amountMXN:coinsToMXN(part.coins),amountCoins:part.coins,combo:true,comboSize:cfg.comboSize,
  comboDiscount:cfg.comboSize===5000?'precio fijo 5,000 coins':'precio combo rentable',autoboost:true,autoboostReport:report.id,
  coinScaleVersion:COIN_SCALE_VERSION,coinsCharged:part.coins,coinsRefunded:0,
  paymentStatus:'coins_paid',status:'sending',providerStatus:null,providerOrder:null,createdAt:new Date().toISOString()};
 let debit=null,guardPart=null;
 try{
  const prepP=await preparedCatalog(env);const svcP=prepP.byId.get(Number(part.service));
  if(!svcP||coinsToMXN(part.coins)+1e-9<svcP._minSafePrice*part.qty/1000)throw Object.assign(new Error('margen'),{reservePaused:true});
  guardPart=await reserveCheck(env,[{svc:svcP,quantity:part.qty,costUSD:part.costUSD}],{username:cfg.username,holdId:report.reserveHoldId||null,label:'AutoBoost '+report.id+' · '+part.type});
 }catch(e){
  part.status='skipped';part.error='Servicio en pausa temporal: no se envió ni se descontó nada.';
  await abNotify(env,cfg,'🛡️ Kravion AutoBoost','Detecté tu publicación pero '+part.type+' quedó en pausa temporal: no se envió ni se descontó nada. Kravion lo reintenta cuando el servicio vuelva.','ab-reserva:'+report.id+':'+part.type);
  return part;
 }
 try{
  debit=await walletMove(env,cfg.username,-coinCents(part.coins),'order','AutoBoost '+report.id+' · '+part.type,'autoboost:'+report.id+':'+part.type);
 }catch(e){
  part.status='skipped';part.error='Saldo insuficiente al ejecutar: no se envió ni se descontó nada.';
  await abNotify(env,cfg,'🛡️ Kravion AutoBoost','Detecté tu publicación pero no alcanzó el saldo para '+part.type+': no se envió ni se descontó nada. Recarga coins o ajusta tu tope.','ab-saldo:'+report.id+':'+part.type);
  return part;
 }
 if(debit.duplicate){part.status='sent';part.error='Ya estaba enviado (sin doble cobro)';return part;}
 record.walletBalanceAfter=centsCoins(debit.wallet.balanceCents);
 try{
  await saveOrder(env,record);
  const extra={service:String(part.service),link,quantity:String(part.qty)};
  if(commentsText)extra.comments=commentsText;
  const sent=await provider(env,'add',extra);
  if(!sent.order)throw Object.assign(new Error('KraveAI no devolvió número de pedido'),{status:502});
  record.providerOrder=sent.order;record.orderedAt=new Date().toISOString();
  record.status='Pending';record.providerStatus='Pending';
  reserveSpendCached(guardPart.totalCostUSD);await reserveConsumeHold(env,report.reserveHoldId,part.service,part.qty);
  await saveOrder(env,record).catch(()=>{});
  part.status='sent';part.orderId=record.id;part.sentAt=new Date().toISOString();part.error=null;
 }catch(e){
  record.status='send_failed';record.lastError=isInternalErrorText(e.message)?null:brandText(e.message||'No se pudo enviar');
  try{await refundOrderCoins(env,record,coinCents(part.coins),'Reembolso automático AutoBoost: no se aceptó el pedido','refund:'+record.id);}catch{record.status='refund_pending';record.paymentStatus='refund_pending';}
  await saveOrder(env,record).catch(()=>{});
  part.status='failed';part.orderId=record.id;part.error='No se aceptó el envío; coins reembolsados automáticamente.';
 }
 return part;
}
function abReportStatus(report){
 const parts=report.parts||[];
 if(report.status==='skipped')return'skipped';
 if(parts.some(p=>p.status==='pending'))return'ejecutando';
 if(parts.length&&parts.every(p=>p.status==='sent'))return'entregada';
 if(parts.some(p=>p.status==='sent'))return'parcial';
 return'fallida';
}
/* Recomendación solo con datos reales de reportes entregados:
   formato con mejor delta visible de likes; si no hay datos, nada. */
function abRecommendation(reports){
 const done=(reports||[]).filter(r=>r.after&&r.before&&r.before.likes!=null&&r.after.likes!=null);
 if(done.length<2)return null;
 const byKind={};
 for(const r of done){const k=r.kind||'foto';byKind[k]=byKind[k]||{n:0,delta:0};byKind[k].n++;byKind[k].delta+=r.after.likes-r.before.likes;}
 const entries=Object.entries(byKind).filter(([,v])=>v.n>=1).sort((a,b)=>(b[1].delta/b[1].n)-(a[1].delta/a[1].n));
 if(!entries.length)return null;
 const[k,v]=entries[0];
 return`Con tus datos reales, tu formato ${k} promedia +${Math.round(v.delta/v.n).toLocaleString('es-MX')} likes visibles por publicación atendida (${v.n} medida${v.n>1?'s':''}). Kravion recomienda priorizar ese formato.`;
}
/* Lectura entregada por la VM de Muse (cola de verificación): se sanea
   antes de usarla. Solo cuenta si el @usuario coincide con el configurado;
   publicaciones con shortcode válido; estados cerrados. La detección y el
   baseline usan exactamente la misma lógica que la lectura del Worker. */
function abSanitizeVmInfo(cfg,raw){
 if(!raw||typeof raw!=='object')return null;
 const u=String(raw.username||'').trim().replace(/^@/,'').toLowerCase();
 if(u!==cfg.igUsername)return null;
 const status=['public','private','pending','not_found'].includes(raw.status)?raw.status:'pending';
 const num=v=>v==null||!Number.isFinite(Number(v))?null:Number(v);
 const posts=(Array.isArray(raw.posts)?raw.posts:[]).slice(0,12).filter(p=>p&&/^[A-Za-z0-9_-]{5,20}$/.test(String(p.shortcode||''))).map(p=>{
  const kind=['foto','video','carrusel'].includes(p.kind)?p.kind:'foto';
  return{id:String(p.id||p.shortcode),shortcode:String(p.shortcode),kind,
   link:'https://www.instagram.com/'+(kind==='video'?'reel':'p')+'/'+p.shortcode+'/',
   takenAt:p.takenAt&&!Number.isNaN(Date.parse(p.takenAt))?new Date(p.takenAt).toISOString():null,
   likes:num(p.likes),comments:num(p.comments),views:num(p.views),
   thumb:String(p.thumb||'').slice(0,500)};});
 return{username:u,status,exists:status==='not_found'?false:(raw.exists===true?true:status==='pending'?null:true),
  private:status==='private'?true:status==='public'?false:null,
  followers:num(raw.followers),following:num(raw.following),mediaCount:num(raw.mediaCount),
  fullName:String(raw.fullName||'').slice(0,120),pic:String(raw.pic||'').slice(0,500),
  posts,postsRead:status==='public'&&(posts.length>0||num(raw.mediaCount)===0),
  known:false,source:'vm-muse:'+String(raw.source||'instagram').slice(0,40)};
}
async function abCheckConfig(env,cfg,{force=false,infoOverride=null,manual=false}={}){
 const now=Date.now();
 const effectiveManual=!!manual||!!cfg.manualPending;
 let manualOutcome=null,manualMessage=null;
 let reports=await abReports(env,cfg.username);
 let changed=false;
 /* Partes vencidas primero (entrega por partes según modo). */
 for(const report of reports){
  for(const part of report.parts||[]){
   if(part.status==='pending'&&Date.parse(part.executeAt||0)<=now&&cfg.active&&!cfg.paused&&!abInNight(cfg,now)){
    await abExecutePart(env,cfg,report,part);changed=true;
   }
  }
  const st=abReportStatus(report);
  if(st!==report.status){report.status=st;changed=true;
   if(['entregada','parcial'].includes(st)){
    const w=await getWallet(env,cfg.username).catch(()=>null);
    report.balanceAfter=w?centsCoins(w.balanceCents):null;
    await abNotify(env,cfg,'🛡️ Kravion AutoBoost · reporte',
     `Publicación ${report.kind} atendida (${st}). Coins usados: ${report.parts.filter(p=>p.status==='sent').reduce((a,p)=>a+p.coins,0).toLocaleString('es-MX')}. Saldo: ${report.balanceAfter!=null?report.balanceAfter.toLocaleString('es-MX')+' coins':'—'}.`,'ab-report:'+report.id+':'+st);
   }
  }
  /* Medición después (24 h) solo si la publicación sigue visible. */
  if(!report.after&&report.afterCheckAt&&Date.parse(report.afterCheckAt)<=now&&['entregada','parcial'].includes(report.status)){
   const info=await igLatestPosts(cfg.igUsername).catch(()=>null);
   const post=info?.posts?.find(p=>p.shortcode===report.shortcode);
   report.after=post?{likes:post.likes,comments:post.comments,views:post.views,followers:info.followers,at:new Date(now).toISOString()}
    :{likes:null,comments:null,views:null,followers:info?info.followers:null,at:new Date(now).toISOString(),note:'La publicación ya no aparece en las recientes públicas; métrica después no disponible.'};
   changed=true;
  }
 }
 if(!cfg.active||cfg.paused){if(changed)await abSaveReports(env,cfg.username,reports);return{cfg,reports,checked:false};}
 /* Backoff honesto: si Instagram bloquea, no se le pega cada minuto.
    Automático: 9 min normal; tras fallos 20/40/60 min. El toque manual
    y la cola VM pueden forzar una verificación puntual. */
 const failures=cfg.consecutiveFailures||0;
 const minGapMs=(failures>=3?60:failures===2?40:failures===1?20:9)*60000;
 if(!force&&cfg.lastCheckAt&&now-Date.parse(cfg.lastCheckAt)<minGapMs){
  if(changed)await abSaveReports(env,cfg.username,reports);
  return{cfg,reports,checked:false,backoff:true,nextCheckAt:new Date(Date.parse(cfg.lastCheckAt)+minGapMs).toISOString()};
 }
 cfg.lastCheckAt=new Date(now).toISOString();
 const info=infoOverride||await igProfileStatusKnown(env,cfg.igUsername,{bypassCache:effectiveManual||force}).catch(()=>null);
 const prevValidation=cfg.validationStatus||null;
 if(!info||info.status!=='public'||info.postsRead===false){
  cfg.validationStatus=info?info.status:'pending';
  cfg.validationAt=new Date(now).toISOString();
  cfg.checkStatus=cfg.validationStatus==='public'?'pending':cfg.validationStatus;
  cfg.consecutiveFailures=(cfg.consecutiveFailures||0)+1;
  if(info&&info.exists){cfg.followers=info.followers??cfg.followers??null;
   cfg.following=info.following??cfg.following??null;cfg.mediaCount=info.mediaCount??cfg.mediaCount??null;
   cfg.fullName=info.fullName||cfg.fullName||'';cfg.profilePic=info.pic||cfg.profilePic||'';}
  if(effectiveManual&&cfg.validationStatus==='pending'){
   cfg.manualPending=true;cfg.manualStatus='pendiente_bloqueo';
   cfg.manualRequestedAt=cfg.manualRequestedAt||new Date(now).toISOString();
   manualOutcome='pendiente_bloqueo';
   manualMessage='📣 Ya publiqué registrado. Instagram bloqueó la lectura en este momento, así que quedó pendiente: Kravion reintenta solo y no cobra nada hasta verificar tu publicación y que alcance saldo/reglas.';
  }else if(effectiveManual){
   cfg.manualPending=false;cfg.manualStatus=cfg.validationStatus;
   manualOutcome=cfg.validationStatus;
   manualMessage=cfg.validationStatus==='private'?'⚠️ Tu cuenta es privada: hazla pública para que Kravion pueda verificar y enviar el combo.'
    :'❌ Usuario no encontrado en Instagram. Revisa el link de tu perfil.';
  }
  cfg.lastError=cfg.validationStatus==='private'?'⚠️ Esta cuenta es privada: Kravion solo monitorea perfiles públicos. Hazla pública para activar el monitoreo.'
   :cfg.validationStatus==='not_found'?'❌ Usuario no encontrado en Instagram. Revisa el link de tu perfil.'
   :info&&info.known?'✓ @'+cfg.igUsername+' detectado en KraveAI. ⏳ Instagram bloqueó la lectura en esta revisión; Kravion reintenta con pausa y no cobrará publicaciones viejas. Al publicar, toca Ya publiqué.'
   :'⏳ Instagram bloqueó la lectura en esta revisión; Kravion reintenta con pausa y no asume que no hay publicaciones nuevas. Al publicar, toca Ya publiqué.';
  await abSave(env,cfg);if(changed)await abSaveReports(env,cfg.username,reports);
  if(prevValidation!=='private'&&cfg.validationStatus==='private')
   await abNotify(env,cfg,'🛡️ Kravion AutoBoost','Tu cuenta de Instagram ahora es privada: el monitoreo quedó en pausa hasta que vuelva a ser pública. No se envió ni se descontó nada.','ab-private:'+cfg.username+':'+new Date(now).toISOString().slice(0,10));
  return{cfg,reports,checked:true,read:false,validation:cfg.validationStatus,manualOutcome,manualMessage,manualPending:!!cfg.manualPending};
 }
 cfg.lastError=null;cfg.validationStatus='public';cfg.validationAt=new Date(now).toISOString();
 cfg.checkStatus='monitoring';cfg.consecutiveFailures=0;cfg.lastSuccessfulCheckAt=new Date(now).toISOString();
 cfg.followers=info.followers;cfg.following=info.following??null;cfg.mediaCount=info.mediaCount??null;
 cfg.fullName=info.fullName||cfg.fullName||'';cfg.profilePic=info.pic||cfg.profilePic||'';
 if(info.posts.length){cfg.lastSeenPostId=info.posts[0].id;cfg.lastSeenShortcode=info.posts[0].shortcode;
  cfg.lastSeenKind=info.posts[0].kind;cfg.lastSeenAt=new Date(now).toISOString();}
 const seen=new Set(cfg.seenIds||[]);
 const attendedShortcodes=new Set(reports.filter(r=>r.status!=='skipped').map(r=>r.shortcode));
 let fresh=info.posts.filter(p=>!seen.has(p.id)&&!attendedShortcodes.has(p.shortcode)).reverse(); /* viejas primero */
 let manualCandidate=false;
 if(effectiveManual&&info.posts.length){
  const latest=info.posts[0];
  /* Ya publiqué = el cliente avisa en un toque. Si la automática ya tomó
     línea base o Instagram tardó, la publicación más reciente es candidata
     siempre que no tenga un reporte atendido/en curso. Nunca se duplica. */
  if(!cfg.baselineDone){
   fresh=attendedShortcodes.has(latest.shortcode)?[]:[latest];manualCandidate=true;
  }else if(!attendedShortcodes.has(latest.shortcode)&&!fresh.some(p=>p.shortcode===latest.shortcode)){
   fresh=[latest];manualCandidate=true;
  }
 }
 if(!cfg.baselineDone){
  /* Primera lectura automática: línea base, nunca cobra viejas. Si el
     cliente tocó Ya publiqué, solo la más reciente queda candidata y el
     resto entra a línea base. */
  const candidateIds=new Set(effectiveManual?fresh.map(p=>p.id):[]);
  for(const p of info.posts)if(!candidateIds.has(p.id))seen.add(p.id);
  cfg.seenIds=[...seen].slice(-200);cfg.baselineDone=true;cfg.baselineAt=new Date(now).toISOString();
  if(!effectiveManual||!fresh.length){
   if(effectiveManual){
    cfg.manualPending=false;cfg.manualStatus=info.posts.length?'ya_atendida':'sin_publicaciones';
    manualOutcome=cfg.manualStatus;
    manualMessage=info.posts.length?'✅ Tu publicación más reciente ya fue atendida por AutoBoost; no se envió ni se cobró otra vez.'
     :'No vi publicaciones en tu perfil todavía. Publica y toca Ya publiqué.';
   }
   await abSave(env,cfg);if(changed)await abSaveReports(env,cfg.username,reports);
   return{cfg,reports,checked:true,baseline:true,manualOutcome,manualMessage,manualPending:!!cfg.manualPending};
  }
 }
 if(effectiveManual&&!fresh.length){
  cfg.manualPending=false;
  cfg.manualStatus=info.posts.length?'ya_atendida':'sin_publicaciones';
  manualOutcome=cfg.manualStatus;
  manualMessage=info.posts.length?'✅ Tu publicación más reciente ya fue atendida por AutoBoost; no se envió ni se cobró otra vez.'
   :'No vi publicaciones en tu perfil todavía. Publica y toca Ya publiqué.';
 }
 if(fresh.length){const last=fresh[fresh.length-1];
  cfg.lastDetectedAt=new Date(now).toISOString();cfg.lastDetectedPostId=last.id;
  cfg.lastDetectedShortcode=last.shortcode;cfg.lastDetectedKind=last.kind;cfg.lastDetectedLink=last.link;}
 if(effectiveManual&&fresh.length&&abInNight(cfg,now)){
  /* Ya publiqué en pausa nocturna: no se consume ni se cobra; queda
     pendiente para cuando termine tu horario de descanso. */
  cfg.manualPending=true;cfg.manualStatus='esperando_horario';
  cfg.manualRequestedAt=cfg.manualRequestedAt||new Date(now).toISOString();
  manualOutcome='esperando_horario';
  manualMessage='🌙 Verifiqué tu publicación, pero estás en pausa nocturna: no se envió ni se cobró nada. Queda pendiente para cuando termine tu descanso.';
  cfg.seenIds=[...seen].slice(-200);
  await abSave(env,cfg);if(changed)await abSaveReports(env,cfg.username,reports);
  return{cfg,reports,checked:true,fresh:fresh.length,manualOutcome,manualMessage,manualPending:true};
 }
 const createdReports=[];
 for(const post of fresh){
  seen.add(post.id);
  if(abInNight(cfg,now)){
   reports.unshift({id:'AB-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,6),
    shortcode:post.shortcode,link:post.link,kind:post.kind,thumb:post.thumb||'',
    detectedAt:new Date(now).toISOString(),takenAt:post.takenAt,status:'skipped',
    reason:'Detectada en tu pausa nocturna: no se envió nada ni se descontó nada.',
    before:{likes:post.likes,comments:post.comments,views:post.views,followers:info.followers},after:null,parts:[]});
   changed=true;continue;
  }
  const plan=await abComboPlan(env,cfg.comboSize,post.kind);
  const wallet=await getWallet(env,cfg.username);
  const balance=centsCoins(wallet.balanceCents);
  const committed=abCommittedCoins(reports,now);
  const capPost=cfg.capPost>0?cfg.capPost:Infinity;
  const capDay=cfg.capDay>0?Math.max(0,cfg.capDay-committed.day):Infinity;
  const capMonth=cfg.capMonth>0?Math.max(0,cfg.capMonth-committed.month):Infinity;
  const budget=Math.min(capPost,capDay,capMonth,balance);
  let chosen=plan.rows;
  if(plan.total>budget){
   if(cfg.partial){
    chosen=[];let sum=0;
    for(const r of plan.rows){if(sum+r.coins<=budget){chosen.push(r);sum+=r.coins;}}
   }else chosen=[];
  }
  const report={id:'AB-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,6),
   shortcode:post.shortcode,link:post.link,kind:post.kind,thumb:post.thumb||'',
   detectedAt:new Date(now).toISOString(),takenAt:post.takenAt,
   source:effectiveManual?'manual-ya-publique':'automatico',
   manualRequestedAt:effectiveManual?(cfg.manualRequestedAt||new Date(now).toISOString()):null,
   comboSize:cfg.comboSize,mode:cfg.mode,
   before:{likes:post.likes,comments:post.comments,views:post.views,followers:info.followers},
   after:null,afterCheckAt:new Date(now+24*3600000).toISOString(),
   requestedCoins:plan.total,balanceAtDetection:balance,parts:[]};
  if(!chosen.length){
   report.status='skipped';
   report.reason=balance<plan.total
    ?`Faltan ${Math.round((plan.total-balance)*100)/100} coins para el combo ${AB_SIZE_NAMES[cfg.comboSize]}: no se envió nada ni se descontó nada. Recarga o ajusta tu tope.`
    :'El combo supera tu tope configurado: no se envió nada ni se descontó nada.';
   await abNotify(env,cfg,'🛡️ Kravion AutoBoost',`${effectiveManual?'Verifiqué':'Detecté'} tu publicación ${post.kind} pero no se envió: ${report.reason}`,'ab-skip:'+report.id);
  }else{
   /* Guardia de reserva: costo total de la publicación apartado antes
      de cobrar cualquier parte. Parcial: recorta partes hasta que quepa. */
   let holdInfo=null;
   try{holdInfo=await reserveCreateHold(env,chosen.map(r=>({service:r.service,name:r.serviceName,quantity:r.qty,costUSD:r.costUSD})),{username:cfg.username,ttlMs:24*3600000,label:'AutoBoost combo '+AB_SIZE_NAMES[cfg.comboSize]});}
   catch(e){
    if(cfg.partial&&chosen.length>1){
     while(chosen.length>1&&!holdInfo){chosen=chosen.slice(0,-1);
      try{holdInfo=await reserveCreateHold(env,chosen.map(r=>({service:r.service,name:r.serviceName,quantity:r.qty,costUSD:r.costUSD})),{username:cfg.username,ttlMs:24*3600000,label:'AutoBoost combo parcial '+AB_SIZE_NAMES[cfg.comboSize]});}catch{holdInfo=null;}}
    }
    if(!holdInfo){
     report.status='skipped';
     report.reason='Servicio en pausa temporal: no se envió nada ni se descontó nada. Kravion lo reintenta cuando el servicio vuelva.';
     await abNotify(env,cfg,'🛡️ Kravion AutoBoost',`${effectiveManual?'Verifiqué':'Detecté'} tu publicación ${post.kind} pero quedó en pausa temporal: no se envió ni se descontó nada.`,'ab-reserva-skip:'+report.id);
     reports.unshift(report);createdReports.push(report);changed=true;continue;
    }
   }
   report.reserveHoldId=holdInfo.hold.id;report.reserveCostUSD=holdInfo.hold.totalCostUSD;
   report.status='ejecutando';
   report.partial=chosen.length<plan.rows.length;
   report.parts=chosen.map(r=>({...r,status:'pending',
    executeAt:new Date(now+abRandMin(AB_DELAYS[cfg.mode][r.type]||[1,3])*60000).toISOString(),
    sentAt:null,orderId:null,error:null}));
   await abNotify(env,cfg,'🛡️ Kravion AutoBoost',
    `${effectiveManual?'Verifiqué':'Detecté'} tu publicación ${post.kind} y ya estoy trabajando: combo ${AB_SIZE_NAMES[cfg.comboSize]}${report.partial?' (parcial por tu tope/saldo)':''} por partes en modo ${cfg.mode}.`,'ab-detect:'+report.id);
  }
  reports.unshift(report);createdReports.push(report);changed=true;
 }
 if(effectiveManual&&createdReports.length){
  cfg.manualPending=false;
  const sent=createdReports.some(r=>r.status==='ejecutando');
  cfg.manualStatus=sent?'ejecutando':'no_enviado_saldo_reglas';
  cfg.manualCompletedAt=new Date(now).toISOString();
  manualOutcome=cfg.manualStatus;
  manualMessage=sent?'📣 ¡Verificada! Tu publicación ya entró a AutoBoost y el combo se enviará por partes según tu modo, saldo y reglas. Revisa el reporte aquí abajo.'
   :'📣 Verifiqué tu publicación, pero no se envió por saldo o topes: '+createdReports[0].reason;
 }
 cfg.seenIds=[...seen].slice(-200);
 await abSave(env,cfg);
 if(changed)await abSaveReports(env,cfg.username,reports);
 return{cfg,reports,checked:true,fresh:fresh.length,manualOutcome,manualMessage,manualPending:!!cfg.manualPending};
}
async function processAutoBoost(env){
 if(!env.KRAVE_SMM)return;
 const idx=await env.KRAVE_SMM.get('autoboost-index','json').catch(()=>[])||[];
 const names=(Array.isArray(idx)?idx:[]).slice(0,50);
 const cfgRows=await storeGetManyAll(env,names.map(u=>'autoboost:'+u)).catch(()=>new Map());
 let first=true;
 for(const username of names){
  const cfg=cfgRows.get('autoboost:'+username)||null;
  if(!cfg||!cfg.active||cfg.paused)continue;
  if(!first)await igSleep(igJitter(1500,4000)); /* sin ráfagas contra Instagram */
  first=false;
  await abCheckConfig(env,cfg).catch(()=>null);
 }
}
function abValidateConfig(input,username,accountName,prev){
 const parsedIg=parseIgProfileInput(input.igProfileUrl||input.igUsername);
 if(!parsedIg)
  throw Object.assign(new Error('Pega el link de tu perfil de Instagram (instagram.com/tuusuario) o escribe @tuusuario'),{status:400});
 const ig=parsedIg.username;
 const comboSize=AB_SIZES.includes(Number(input.comboSize))?Number(input.comboSize):5000;
 const mode=AB_MODES.includes(input.mode)?input.mode:'natural';
 const cap=v=>{const n=Math.round(Number(v)||0);return n>0?Math.min(n,10000000):0;};
 const time=v=>/^\d{1,2}:\d{2}$/.test(String(v||''))?String(v):'23:00';
 const sameProfile=prev&&prev.igUsername===ig;
 return{username,accountName:accountName||username,igUsername:ig,igProfileUrl:parsedIg.url,comboSize,mode,
  capPost:cap(input.capPost),capDay:cap(input.capDay),capMonth:cap(input.capMonth),
  nightOn:!!input.nightOn,nightStart:time(input.nightStart),nightEnd:/^\d{1,2}:\d{2}$/.test(String(input.nightEnd||''))?String(input.nightEnd):'07:00',
  partial:!!input.partial,active:true,paused:false,
  seenIds:sameProfile?(prev.seenIds||[]):[],baselineDone:sameProfile?!!prev.baselineDone:false,
  baselineAt:sameProfile?prev.baselineAt||null:null,
  lastCheckAt:sameProfile?prev.lastCheckAt||null:null,lastError:sameProfile?prev.lastError||null:null,
  validationStatus:sameProfile?prev.validationStatus||'pending':'pending',
  validationAt:sameProfile?prev.validationAt||null:null,
  checkStatus:sameProfile?prev.checkStatus||'pending':'pending',
  consecutiveFailures:sameProfile?prev.consecutiveFailures||0:0,
  lastSuccessfulCheckAt:sameProfile?prev.lastSuccessfulCheckAt||null:null,
  lastSeenPostId:sameProfile?prev.lastSeenPostId||null:null,
  lastSeenShortcode:sameProfile?prev.lastSeenShortcode||null:null,
  lastSeenKind:sameProfile?prev.lastSeenKind||null:null,
  lastSeenAt:sameProfile?prev.lastSeenAt||null:null,
  lastDetectedAt:sameProfile?prev.lastDetectedAt||null:null,
  lastDetectedPostId:sameProfile?prev.lastDetectedPostId||null:null,
  lastDetectedShortcode:sameProfile?prev.lastDetectedShortcode||null:null,
  lastDetectedKind:sameProfile?prev.lastDetectedKind||null:null,
  lastDetectedLink:sameProfile?prev.lastDetectedLink||null:null,
  followers:sameProfile?prev.followers??null:null,following:sameProfile?prev.following??null:null,
  mediaCount:sameProfile?prev.mediaCount??null:null,fullName:sameProfile?prev.fullName||'':'',
  profilePic:sameProfile?prev.profilePic||'':'',
  manualPending:sameProfile?!!prev.manualPending:false,
  manualStatus:sameProfile?prev.manualStatus||null:null,
  manualRequestedAt:sameProfile?prev.manualRequestedAt||null:null,
  manualLastAt:sameProfile?prev.manualLastAt||null:null,
  manualCompletedAt:sameProfile?prev.manualCompletedAt||null:null,
  createdAt:prev?.createdAt||new Date().toISOString(),updatedAt:new Date().toISOString()};
}

/* Egress Supabase (2026-12-28, aprobado por Karmean): traer solo cambios.
   Cada fila de krave_kv ya guarda updated_at. Antes de descargar `value`
   se pregunta solo updated_at/expires_at (bytes mínimos); si la versión
   no cambió se reusa la copia en memoria del isolate. La versión se
   verifica en CADA lectura, así la frescura es la misma que leer normal.
   updated_at lleva microsegundos aleatorios para que dos escrituras en el
   mismo milisegundo no compartan versión. put/delete invalidan la copia
   local. Reversible: vaciar SB_CACHEABLE_EXACT/PREFIX vuelve a leer todo.
   Coins/pedidos/guardia/equipo IA/soporte visibles igual: solo cambia
   cuánto viaja desde Supabase, no qué se muestra ni qué se cobra. */
const SB_CACHE=new Map();
const SB_CACHE_MAX_ENTRIES=900,SB_CACHE_MAX_BYTES=512*1024;
const SB_CACHEABLE_EXACT=new Set(['notifications','catalog-updates-v1','clients-snapshot','clients-history-v1','support-agent-rules','support-agent-index','push-subscriptions','webpush-vapid','sale-prices','pricing-config','payment-config','service-avg-times','ai-team-audit','ai-team-audit-index','own-ig-accounts','own-ig-tasks','own-ig-login-cooldowns','autoboost-index','support-index','users-index','order-index','payment-index','recharge-index']);
const SB_CACHEABLE_PREFIX=['catalog-private:','ig-profile:','autoboost:','autoboost-reports:','support-agent-run:'];
const sbCacheable=k=>SB_CACHEABLE_EXACT.has(k)||SB_CACHEABLE_PREFIX.some(p=>String(k).startsWith(p));
function sbCacheSet(k,version,raw){
  if(raw==null||version==null||String(raw).length>SB_CACHE_MAX_BYTES){SB_CACHE.delete(k);return;}
  SB_CACHE.delete(k);
  SB_CACHE.set(k,{version:String(version),raw});
  while(SB_CACHE.size>SB_CACHE_MAX_ENTRIES)SB_CACHE.delete(SB_CACHE.keys().next().value);
}
const sbVersionNow=()=>new Date().toISOString().replace(/Z$/,String(Math.floor(Math.random()*1000)).padStart(3,'0')+'Z');
function supabaseStore(env){
  const base=String(env.SUPABASE_URL||'').replace(/\/$/,'');
  const key=String(env.SUPABASE_SERVICE_ROLE_KEY||'');
  if(!base||!key)return null;
  const kv=env.KRAVE_SMM||null;
  const headers={apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'};
  const url=k=>base+'/rest/v1/krave_kv?key=eq.'+encodeURIComponent(k);
  const inFilter=keys=>'in.('+keys.map(k=>'"'+String(k).replace(/["\\]/g,'')+'"').join(',')+')';
  const expired=row=>row?.expires_at&&Date.parse(row.expires_at)<Date.now();
  async function sbRows(query){
    const r=await fetch(base+'/rest/v1/krave_kv?'+query,{headers});
    if(!r.ok)throw new Error('supabase get '+r.status);
    const rows=await r.json().catch(()=>[]);
    return Array.isArray(rows)?rows:[];
  }
  async function sbGet(k){
    const rows=await sbRows('key=eq.'+encodeURIComponent(k)+'&select=value,expires_at,updated_at');
    const row=rows[0]||null;
    if(!row){SB_CACHE.delete(k);return null;}
    if(expired(row)){await sbDelete(k).catch(()=>{});return null;}
    if(sbCacheable(k))sbCacheSet(k,row.updated_at,row.value);
    return row.value;
  }
  /* Solo cambios: primero la versión (respuesta mínima); el valor completo
     viaja únicamente si la versión cambió o no hay copia local. */
  async function sbGetVersioned(k){
    if(!SB_CACHE.has(k))return sbGet(k); /* isolate frío: directo al valor */
    const rows=await sbRows('key=eq.'+encodeURIComponent(k)+'&select=updated_at,expires_at');
    const row=rows[0]||null;
    if(!row){SB_CACHE.delete(k);return null;}
    if(expired(row)){await sbDelete(k).catch(()=>{});return null;}
    const cached=SB_CACHE.get(k);
    if(cached&&row.updated_at&&cached.version===String(row.updated_at))return cached.raw;
    return sbGet(k);
  }
  async function sbPut(k,value,ttl){
    const body={key:k,value:String(value),expires_at:ttl?new Date(Date.now()+ttl*1000).toISOString():null,updated_at:sbVersionNow()};
    const r=await fetch(base+'/rest/v1/krave_kv',{method:'POST',headers:{...headers,Prefer:'resolution=merge-duplicates'},body:JSON.stringify(body)});
    if(!r.ok)throw new Error('supabase put '+r.status);
    SB_CACHE.delete(k);
  }
  async function sbDelete(k){
    const r=await fetch(url(k),{method:'DELETE',headers});
    if(!r.ok)throw new Error('supabase delete '+r.status);
    SB_CACHE.delete(k);
  }
  /* Lote con delta: se piden versiones de todas las claves (mínimo) y el
     valor solo de las que cambiaron. Pedidos/recargas/auditoría sin
     cambios ya no descargan su JSON completo en cada polling. */
  async function sbGetMany(keys){
    const out=new Map();
    const wanted=[...new Set((keys||[]).filter(Boolean).map(String))];
    for(let i=0;i<wanted.length;i+=100){
      const chunk=wanted.slice(i,i+100);
      if(chunk.every(k=>!SB_CACHE.has(k))){
        /* Isolate frío: sin copias locales la sonda no ahorra nada. */
        const rows=await sbRows('select=key,value,expires_at,updated_at&key='+encodeURIComponent(inFilter(chunk)));
        for(const row of rows){
          if(!row?.key||expired(row))continue;
          const k=String(row.key);
          out.set(k,row.value);
          sbCacheSet(k,row.updated_at,row.value);
        }
        continue;
      }
      const probes=await sbRows('select=key,updated_at,expires_at&key='+encodeURIComponent(inFilter(chunk)));
      const present=new Map(),need=[];
      for(const row of probes){
        if(!row?.key)continue;
        const k=String(row.key);present.set(k,row);
        if(expired(row)){SB_CACHE.delete(k);continue;}
        const cached=SB_CACHE.get(k);
        if(cached&&row.updated_at&&cached.version===String(row.updated_at))out.set(k,cached.raw);
        else need.push(k);
      }
      for(const k of chunk)if(!present.has(k))SB_CACHE.delete(k);
      if(need.length){
        const rows=await sbRows('select=key,value,expires_at,updated_at&key='+encodeURIComponent(inFilter(need)));
        for(const row of rows){
          if(!row?.key||expired(row))continue;
          const k=String(row.key);
          out.set(k,row.value);
          sbCacheSet(k,row.updated_at,row.value);
        }
      }
    }
    return out;
  }
  return {
    async get(k,type){
      let raw=null;
      try{raw=sbCacheable(k)?await sbGetVersioned(k):await sbGet(k);}catch(e){raw=null;}
      if(raw==null&&kv){
        raw=await kv.get(k).catch(()=>null);
        if(raw!=null)await sbPut(k,raw).catch(()=>{});
      }
      if(raw==null)return null;
      if(type==='json'){try{return JSON.parse(raw);}catch(e){return null;}}
      return raw;
    },
    async getMany(keys,type){
      const rawMap=await sbGetMany(keys);
      /* Compatibilidad con registros viejos solo en KV: fallback acotado
         para no recrear el problema de subrequests si faltan muchos. */
      const missing=(keys||[]).filter(k=>!rawMap.has(String(k)));
      if(kv&&missing.length&&missing.length<=20){
        for(const k of missing){
          const raw=await kv.get(k).catch(()=>null);
          if(raw!=null){rawMap.set(String(k),raw);await sbPut(k,raw).catch(()=>{});}
        }
      }
      if(type!=='json')return rawMap;
      const out=new Map();
      for(const [k,raw] of rawMap){
        try{out.set(k,JSON.parse(raw));}catch{}
      }
      return out;
    },
    async put(k,value,opts){
      const ttl=opts&&opts.expirationTtl?Number(opts.expirationTtl):0;
      try{await sbPut(k,value,ttl);}
      catch(e){
        if(kv&&Date.now()>=(globalThis.__kraveKvLimitUntil||0)){
          try{await kv.put(k,value,opts);SB_CACHE.delete(k);return;}
          catch(e2){if(/limit exceeded/i.test(e2.message||''))globalThis.__kraveKvLimitUntil=Date.now()+60*60000;throw Object.assign(new Error(brandText(e2.message||'KraveAI no pudo guardar por un límite temporal')),{status:503,code:'storage_limit'});}
        }
        throw Object.assign(new Error('KraveAI tiene una pausa breve de guardado; tus datos y saldos siguen seguros'),{status:503,code:'storage_limit'});
      }
    },
    async delete(k){
      await sbDelete(k).catch(()=>{});
      SB_CACHE.delete(k);
      if(kv)await kv.delete(k).catch(()=>{});
    }
  };
}

/* ===== Migración Supabase -> Cloudflare D1 (2026-12-28, sin pagos) =====
   Modo dual: D1 manda en lectura; si una llave falta en D1 se trae de
   Supabase y se copia. Escritura en ambas (D1 primero, Supabase espejo)
   para rollback instantáneo cambiando KRAVE_STORE_MODE a 'supabase'.
   Modo 'd1': ya no se lee ni escribe Supabase. La copia completa la hace
   el cron por tandas con cursor en D1, comparando updated_at para nunca
   pisar un dato más nuevo. Coins/pedidos/margen/reserva/guardia intactos:
   solo cambia dónde vive el mismo JSON. */
function d1Store(env){
  const db=env.KRAVE_DB;if(!db)return null;
  const mode=String(env.KRAVE_STORE_MODE||'dual').toLowerCase();
  const sb=mode==='d1'?null:supabaseStore(env);
  const expiredAt=e=>e&&Date.parse(e)<Date.now();
  async function d1GetRaw(k){
    const row=await db.prepare('SELECT value,expires_at FROM krave_kv WHERE key=?').bind(k).first();
    if(!row)return null;
    if(expiredAt(row.expires_at)){await db.prepare('DELETE FROM krave_kv WHERE key=?').bind(k).run().catch(()=>{});return null;}
    return row.value;
  }
  async function d1PutRaw(k,value,ttl,updatedAt){
    const exp=ttl?new Date(Date.now()+ttl*1000).toISOString():null;
    await db.prepare('INSERT INTO krave_kv(key,value,expires_at,updated_at) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,expires_at=excluded.expires_at,updated_at=excluded.updated_at')
      .bind(k,String(value),exp,updatedAt||sbVersionNow()).run();
  }
  async function backfill(k,raw){
    /* updated_at viejo a propósito: la copia exacta del cron (con su
       expires_at real) siempre puede reemplazar este relleno rápido. */
    let exp=null;try{const o=JSON.parse(raw);if(o&&o.expiresAt)exp=o.expiresAt;}catch{}
    await db.prepare('INSERT OR IGNORE INTO krave_kv(key,value,expires_at,updated_at) VALUES(?,?,?,?)')
      .bind(k,String(raw),exp,'1970-01-01T00:00:00.000Z').run().catch(()=>{});
  }
  return {
    async get(k,type){
      let raw=null;
      try{raw=await d1GetRaw(k);}catch(e){raw=null;}
      if(raw==null&&sb){
        raw=await sb.get(k).catch(()=>null);
        if(raw!=null)await backfill(k,raw);
      }
      if(raw==null)return null;
      if(type==='json'){try{return JSON.parse(raw);}catch(e){return null;}}
      return raw;
    },
    async getMany(keys,type){
      const wanted=[...new Set((keys||[]).filter(Boolean).map(String))];
      const out=new Map();
      for(let i=0;i<wanted.length;i+=90){
        const chunk=wanted.slice(i,i+90);
        const ph=chunk.map(()=>'?').join(',');
        try{
          const rs=await db.prepare(`SELECT key,value,expires_at FROM krave_kv WHERE key IN (${ph})`).bind(...chunk).all();
          for(const row of (rs.results||[])){if(!expiredAt(row.expires_at))out.set(String(row.key),row.value);}
        }catch(e){}
      }
      const missing=wanted.filter(k=>!out.has(k));
      if(sb&&missing.length){
        const rawMap=await sb.getMany(missing).catch(()=>new Map());
        for(const [k,raw] of rawMap){out.set(k,raw);await backfill(k,raw);}
      }
      if(type!=='json')return out;
      const parsed=new Map();
      for(const [k,raw] of out){try{parsed.set(k,JSON.parse(raw));}catch{}}
      return parsed;
    },
    async put(k,value,opts){
      const ttl=opts&&opts.expirationTtl?Number(opts.expirationTtl):0;
      await d1PutRaw(k,value,ttl);
      if(sb)await sb.put(k,value,opts).catch(()=>{});
    },
    async delete(k){
      await db.prepare('DELETE FROM krave_kv WHERE key=?').bind(k).run().catch(()=>{});
      if(sb)await sb.delete(k).catch(()=>{});
    }
  };
}
async function d1MigrationBatch(env){
  const db=env.KRAVE_DB;if(!db)return null;
  const mode=String(env.KRAVE_STORE_MODE||'dual').toLowerCase();
  if(mode==='supabase')return null;
  const base=String(env.SUPABASE_URL||'').replace(/\/$/,'');
  const key=String(env.SUPABASE_SERVICE_ROLE_KEY||'');
  if(!base||!key)return null;
  const headers={apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'};
  const metaRow=await db.prepare("SELECT value FROM krave_kv WHERE key='__d1_migration'").first().catch(()=>null);
  let meta={cursor:'',copied:0,done:false};
  try{if(metaRow?.value)meta={...meta,...JSON.parse(metaRow.value)};}catch{}
  if(meta.done)return meta;
  const q='select=key,value,expires_at,updated_at&order=key.asc&limit=40'+(meta.cursor?'&key=gt.'+encodeURIComponent(meta.cursor):'');
  const r=await fetch(base+'/rest/v1/krave_kv?'+q,{headers});
  if(!r.ok)throw new Error('migration supabase '+r.status);
  const rows=await r.json().catch(()=>[]);
  for(const row of rows){
    if(!row?.key)continue;
    await db.prepare(`INSERT INTO krave_kv(key,value,expires_at,updated_at) VALUES(?,?,?,?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value,expires_at=excluded.expires_at,updated_at=excluded.updated_at
      WHERE krave_kv.updated_at < excluded.updated_at`)
      .bind(String(row.key),String(row.value),row.expires_at||null,String(row.updated_at||'1970-01-01T00:00:00.000Z')).run();
    meta.cursor=String(row.key);meta.copied=(meta.copied||0)+1;
  }
  if(rows.length<40){
    /* Verificación final número por número: conteos y sumas de coins
       en D1 vs Supabase para wallet/user/order, sin exponer nombres. */
    const prefixes=['wallet:','user:','order:'];
    const verify={};
    for(const pre of prefixes){
      const d1rows=(await db.prepare('SELECT key,value FROM krave_kv WHERE key LIKE ?').bind(pre+'%').all()).results||[];
      const sr=await fetch(base+'/rest/v1/krave_kv?select=key,value&key=like.'+encodeURIComponent(pre+'*')+'&limit=1000',{headers});
      const srows=sr.ok?await sr.json().catch(()=>[]):[];
      const sum=rs=>rs.reduce((a,x)=>{try{const o=JSON.parse(x.value);return a+(Number(o.balanceCents)||0);}catch{return a;}},0);
      const dmap=new Map(d1rows.map(x=>[x.key,x.value]));
      let exact=0;for(const x of srows)if(dmap.get(x.key)===x.value)exact++;
      verify[pre]={d1:d1rows.length,supabase:srows.length,exact,balanceCentsD1:sum(d1rows),balanceCentsSupabase:sum(srows)};
    }
    const total=await db.prepare("SELECT COUNT(*) AS n FROM krave_kv WHERE key NOT LIKE '\\_\\_%' ESCAPE '\\'").first().catch(()=>null);
    meta.done=true;meta.finishedAt=new Date().toISOString();meta.d1Rows=total?.n??null;meta.verify=verify;
  }
  meta.updatedAt=new Date().toISOString();
  await db.prepare("INSERT INTO krave_kv(key,value,expires_at,updated_at) VALUES('__d1_migration',?,NULL,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at")
    .bind(JSON.stringify(meta),meta.updatedAt).run();
  return meta;
}

function withStore(env){
  const mode=String(env.KRAVE_STORE_MODE||'dual').toLowerCase();
  const store=(env.KRAVE_DB&&mode!=='supabase')?d1Store(env):supabaseStore(env);
  if(!store)return env;
  return new Proxy(env,{get(t,p){return p==='KRAVE_SMM'?store:t[p];}});
}

/* ===== v259: Equipo completo de IAs KraveAI =====
   Orquestador real sobre flujos existentes. Las IAs proponen/preparan;
   el cerebro limita datos por rol/cliente y verifica guardas antes de
   cualquier acción de dinero. Ninguna IA acredita coins, cobra, reembolsa
   ni envía pedidos por esta ruta: eso sigue en los flujos ya auditados
   (margen v252 + reserva v250 + aprobación Admin). */
const AI_TEAM_VERSION='v260';
const AI_TEAM_ROLES=[
 {id:'brain',name:'Cerebro central · Kravion Supremo',icon:'🧠',scope:'Orquesta, limita datos y verifica guardas',tools:['route','permissions','audit','money_guard'],can:['enrutar','auditar','bloquear acciones sin guarda'],cannot:['cobrar solo','acreditar coins','saltar margen/reserva']},
 {id:'support',name:'Soporte Kravion 24/7',icon:'🛡️',scope:'Solo datos del cliente que escribe',tools:['support.resolve','orders.own','live.open'],can:['diagnosticar','mandar a Ver en vivo','escalar a Admin'],cannot:['ver otros clientes','regalar coins']},
 {id:'guardian',name:'Guardián de pedidos',icon:'👁️',scope:'Refill, parciales, caídas, Speed Up y reembolsos',tools:['incidents.list','ticket.queue','refill.check','rescue.guard'],can:['detectar','encolar reclamo','seguir respuesta'],cannot:['cancelar pedidos nuevos/de hoy/en vivo','duplicar tickets']},
 {id:'comments',name:'Comentarios por visión',icon:'💬',scope:'Foto/video verificado antes de escribir',tools:['vision.analyze','comments.generate'],can:['generar comentarios editables con visión'],cannot:['inventar sin visión','usar caption como hecho']},
 {id:'sales',name:'Ventas y recomendación',icon:'✨',scope:'Red, coins, velocidad y margen seguro',tools:['catalog.search','catalog.recommended'],can:['recomendar en coins','filtrar por presupuesto'],cannot:['mostrar costo interno','bajar de 73.248% de margen']},
 {id:'antifraud',name:'Antifraude',icon:'🔎',scope:'Comprobantes, recargas y abuso',tools:['receipt.hash','fraud.check'],can:['marcar riesgo','pedir override Admin'],cannot:['acreditar coins','aprobar pagos']},
 {id:'content',name:'Contenido',icon:'📣',scope:'Textos IG/TikTok/WhatsApp honestos',tools:['content.draft'],can:['preparar textos','variantes por red'],cannot:['prometer alcance/resultados','publicar sin aprobación']},
 {id:'analyst',name:'Analista',icon:'📊',scope:'Ventas, fallos, clientes, margen y reserva',tools:['orders.metrics','catalog.margin','reserve.status_admin'],can:['resumir datos reales','alertar riesgo'],cannot:['inventar métricas','mostrar reserva a clientes']}
];
const aiRole=id=>AI_TEAM_ROLES.find(r=>r.id===id)||AI_TEAM_ROLES[0];
function aiNormText(t){return String(t||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');}
function aiClassify(text){
 const t=aiNormText(text);
 if(/(comprobante|fraude|repetido|recarga sospechosa|abuso|pago no|no llego mi pago)/.test(t))return'antifraud';
 if(/(comentario|comenta|foto|reel|video.*coment)/.test(t))return'comments';
 if(/(publica|publicacion|texto para|copy|caption|whatsapp.*mensaje|contenido|post)/.test(t))return'content';
 if(/(analiza|analisis|estadistica|cuanto vend|que vende|fallo|margen|saldo operativo|reserva|reporte)/.test(t))return'analyst';
 if(/(refill|reposicion|parcial|caida|cayo|speed|ticket|incidencia|reembolso|atorado|lento|no inicio|no llega)/.test(t))return'guardian';
 if(/(precio|cuesta|recomienda|servicio|seguidores|likes|vistas|guardados|compartidos|combo|presupuesto|coins)/.test(t))return'sales';
 if(/(equipo|ias|inteligencias|quien hace|roles)/.test(t))return'brain';
 return'support';
}
async function aiAuditRead(env){
 const byId=new Map();
 try{const legacy=await env.KRAVE_SMM.get('ai-team-audit','json');if(Array.isArray(legacy))for(const a of legacy)if(a?.id)byId.set(a.id,a);}catch{}
 try{
  const idx=await env.KRAVE_SMM.get('ai-team-audit-index','json');
  const ids=(Array.isArray(idx)?idx:[]).slice(0,120);
  if(ids.length&&typeof env.KRAVE_SMM.getMany==='function'){
   const rows=await env.KRAVE_SMM.getMany(ids.map(id=>'ai-team-audit:'+id),'json');
   for(const a of rows.values())if(a?.id)byId.set(a.id,a);
  }else{
   for(const id of ids){const a=await env.KRAVE_SMM.get('ai-team-audit:'+id,'json').catch(()=>null);if(a?.id)byId.set(a.id,a);}
  }
 }catch{}
 return [...byId.values()].sort((a,b)=>String(b.at||'').localeCompare(String(a.at||''))).slice(0,120);
}
async function aiAudit(env,{role,intent,username,admin,summary,outcome='ok'}){
 const entry={id:'AI-'+Date.now().toString(36).toUpperCase()+'-'+Math.random().toString(36).slice(2,8).toUpperCase(),at:new Date().toISOString(),role,intent:intent||role,username:admin?'Admin':(username||null),admin:!!admin,summary:brandText(String(summary||'').slice(0,240)),outcome};
 /* v259: cada decisión se guarda en su propia clave y luego en índice +
    arreglo legado. Se verifica releyendo; si no persiste, se reporta error
    honesto en vez de mostrar una auditoría fantasma. */
 await env.KRAVE_SMM.put('ai-team-audit:'+entry.id,JSON.stringify(entry));
 let indexed=false;
 for(let attempt=0;attempt<3&&!indexed;attempt++){
  const idx=await env.KRAVE_SMM.get('ai-team-audit-index','json').catch(()=>[]);
  const ids=[entry.id,...(Array.isArray(idx)?idx:[]).filter(id=>id!==entry.id)].slice(0,120);
  await env.KRAVE_SMM.put('ai-team-audit-index',JSON.stringify(ids));
  const check=await env.KRAVE_SMM.get('ai-team-audit-index','json').catch(()=>[]);
  indexed=Array.isArray(check)&&check.includes(entry.id);
 }
 const all=await aiAuditRead(env);
 if(!all.some(a=>a.id===entry.id))throw Object.assign(new Error('La decisión se procesó pero la auditoría no quedó guardada; inténtalo de nuevo'),{status:503});
 await env.KRAVE_SMM.put('ai-team-audit',JSON.stringify(all.slice(0,120))).catch(()=>{});
 return {...entry,persisted:true,indexed};
}
function aiOrderMetrics(orders){
 const byStatus={},byNetwork={},byType={};let coins=0,refunded=0,openIncidents=0,ticketPending=0,refill=0,partial=0;
 for(const o of orders){const st=String(o.providerStatus||o.status||'sin estado');byStatus[st]=(byStatus[st]||0)+1;byNetwork[o.network||'sin red']=(byNetwork[o.network||'sin red']||0)+1;byType[o.type||'otro']=(byType[o.type||'otro']||0)+1;coins+=Number(o.coinsCharged||o.amountCoins||0);refunded+=Number(o.coinsRefunded||0);if(/partial/i.test(st))partial++;for(const i of (o.incidents||[])){if(i.status!=='resolved'){openIncidents++;if(ticketNeeded(o,i))ticketPending++;if(i.refillId)refill++;}}}
 const top=obj=>Object.entries(obj).sort((a,b)=>b[1]-a[1]).slice(0,5).map(([name,count])=>({name,count}));
 return{orders:orders.length,coinsCharged:Math.round(coins*100)/100,coinsRefunded:Math.round(refunded*100)/100,openIncidents,ticketPending,refillInProgress:refill,partial,byStatus:top(byStatus),byNetwork:top(byNetwork),byType:top(byType)};
}
async function aiTeamStatus(env,account,admin){
 const [allOrders,allRecharges,audit,services]=await Promise.all([
  listOrders(env).catch(()=>[]),listRecharges(env,admin?null:account.username).catch(()=>[]),aiAuditRead(env),catalog(env).catch(()=>[])]);
 const orders=admin?allOrders:allOrders.filter(o=>o.username===account.username);
 const metrics=aiOrderMetrics(orders);
 const priced=(services||[]).filter(x=>x._effEnabled&&x._effPrice>0);
 const below=priced.filter(x=>x._effPrice+1e-9<(x._minSafePrice||0)).length;
 const recommended=(services||[]).filter(x=>x._stats?.badges?.includes('recommended')).length;
 const pendingReceipts=allRecharges.filter(r=>r.status==='receipt_uploaded').length;
 const flagged=allRecharges.filter(r=>r.fraud?.level&&r.fraud.level!=='ok').length;
 const reserve=admin?await adminReserveStatus(env).catch(()=>null):null;
 const visibleAudit=admin?audit:audit.filter(a=>a.username===account.username);const lastByRole={};for(const a of visibleAudit){if(!lastByRole[a.role])lastByRole[a.role]=a;}if(visibleAudit.length&&!lastByRole.brain)lastByRole.brain=visibleAudit[0];
 const state={
  brain:{status:'activo',metric:visibleAudit.length?`${visibleAudit.length} decisiones auditadas`:'sin decisiones todavía',detail:'Verifica margen, reserva y permisos antes de dinero'},
  support:{status:'activo',metric:`${metrics.openIncidents} incidencia(s) abierta(s)`,detail:admin?'Ve todos los hilos':'Solo ve tu cuenta'},
  guardian:{status:'activo',metric:`${metrics.ticketPending} reclamo(s) en cola · ${metrics.refillInProgress} reposición(es)`,detail:'Nunca cancela pedidos nuevos/de hoy/en vivo'},
  comments:{status:env.AI?'activo':'base sin visión',metric:env.AI?'Visión configurada':'Sin datos de visión configurada',detail:'Sin visión verificada no inventa comentarios'},
  sales:{status:services?.length?'activo':'sin datos',metric:services?.length?`${services.length} servicios · ${recommended} recomendados`:'Catálogo sin datos',detail:'Precios solo en coins · margen mínimo 73.248%'},
  antifraud:{status:'activo',metric:`${pendingReceipts} comprobante(s) pendiente(s) · ${flagged} con riesgo`,detail:'Marca riesgo; no acredita coins'},
  content:{status:'lista para preparar',metric:'Borradores IG/TikTok/WhatsApp',detail:'No publica ni promete resultados sin aprobación'},
  analyst:{status:orders.length?'activo':'sin datos',metric:orders.length?`${metrics.orders} pedidos · 🪙 ${metrics.coinsCharged} coins`:'Sin pedidos registrados',detail:admin?(reserve?`Reserva ${reserve.level}`:'Reserva sin datos'):'Solo métricas de tu cuenta'}
 };
 return{ok:true,version:AI_TEAM_VERSION,checkedAt:new Date().toISOString(),admin:!!admin,username:admin?'Admin':account.username,
  guardrails:{money:'Ninguna IA cobra, acredita o reembolsa sola',margin:'73.248% mínimo',reserve:admin?'Guardia de reserva activa':'No visible para clientes',privacy:admin?'Admin ve todo':'Cliente solo ve lo suyo'},
  roles:AI_TEAM_ROLES.map(r=>({...r,...state[r.id],lastAction:lastByRole[r.id]?{at:lastByRole[r.id].at,summary:lastByRole[r.id].summary,outcome:lastByRole[r.id].outcome}:null})),
  metrics,catalog:{total:services?.length||0,priced:priced.length,belowMarginFloor:below,recommended},
  antifraud:{pendingReceipts,flagged},
  ...(admin?{reserve:reserve?{level:reserve.level,balanceUSD:reserve.balanceUSD,coinsInCirculation:reserve.coinsInCirculation,combosCoveredVideo:reserve.combosCoveredVideo,combosCoveredPhoto:reserve.combosCoveredPhoto}:null}:{}),
  audit:visibleAudit.slice(0,20),auditTotal:visibleAudit.length};
}
function aiServiceName(s){
 const networks={instagram:'Instagram',tiktok:'TikTok',youtube:'YouTube',facebook:'Facebook',spotify:'Spotify',telegram:'Telegram',kwai:'Kwai',x:'X',whatsapp:'WhatsApp'};
 const types={followers:'Seguidores',likes:'Me gusta',views:'Vistas',comments:'Comentarios',saves:'Guardados',shares:'Compartidos',live:'En vivo',subscribers:'Suscriptores',members:'Miembros',reactions:'Reacciones'};
 const raw=String(s?.name||'');const traits=[];
 const refillDays=raw.match(/refill\s*:?\s*(\d+)\s*(?:days?|d[ií]as?)/i);
 if(refillDays)traits.push('reposición '+refillDays[1]+' días');else if(/no refill|without refill|sin reposici/i.test(raw))traits.push('sin reposición');else if(s?.refill||/refill/i.test(raw))traits.push('con reposición');
 if(/instant|immediate/i.test(raw))traits.push('inicio inmediato');else if(/fast|quick|speed/i.test(raw))traits.push('rápido');
 if(/real|organic/i.test(raw))traits.push('reales');
 if(/high quality|hq|premium/i.test(raw))traits.push('alta calidad');
 if(/guarantee|guaranteed/i.test(raw))traits.push('con garantía');
 if(/non[- ]?drop|no drop/i.test(raw))traits.push('sin caída');
 const base=(networks[s?.network]||'KraveAI')+' '+(types[s?.type]||'Servicio KraveAI');
 return brandText(base+(traits.length?' · '+[...new Set(traits)].slice(0,3).join(' · '):''));
}
async function aiSalesRecommend(env,text){
 const t=aiNormText(text);
 const network=/tiktok/.test(t)?'tiktok':/youtube/.test(t)?'youtube':/facebook/.test(t)?'facebook':/spotify/.test(t)?'spotify':/telegram/.test(t)?'telegram':/kwai/.test(t)?'kwai':/(^|\s)x(\s|$)|twitter/.test(t)?'x':'instagram';
 const type=/seguidor|followers|suscriptor|miembro/.test(t)?'followers':/vista|views|reproduccion/.test(t)?'views':/comentario/.test(t)?'comments':/guardado/.test(t)?'saves':/compartido/.test(t)?'shares':/like|me gusta/.test(t)?'likes':null;
 const budgetMatch=t.replace(/,/g,'').match(/(\d+(?:\.\d+)?)\s*(coins|monedas)/);const budget=budgetMatch?Number(budgetMatch[1]):null;
 const services=await catalog(env).catch(()=>[]);
 let rows=(services||[]).filter(s=>s.network===network&&(!type||s.type===type)&&s._effEnabled&&s._effPrice>0&&s._effPrice+1e-9>=(s._minSafePrice||0));
 rows.sort((a,b)=>Number(b._stats?.badges?.includes('recommended')||0)-Number(a._stats?.badges?.includes('recommended')||0)||(b._stats?.convenience||0)-(a._stats?.convenience||0)||a._effPrice-b._effPrice);
 if(budget)rows=rows.filter(s=>mxnToCoins(s._effPrice)<=budget||s._stats?.badges?.includes('recommended'));
 const picks=rows.slice(0,5).map(s=>({id:s.id,code:'#'+s.id,name:aiServiceName(s),network:s.network,type:s.type,coinsPer1000:mxnToCoins(s._effPrice),min:s.min,refill:!!s.refill,cancel:!!s.cancel,speed:s._stats?.speedLabel||'Velocidad no indicada',recommended:!!s._stats?.badges?.includes('recommended')}));
 return{network,type,budgetCoins:budget,picks};
}
function aiContentDrafts(text){
 const topic=brandText(String(text||'').replace(/^(haz|crea|prepara|escribe|publica|texto para|contenido para)\s+/i,'').trim().slice(0,120))||'tu próximo lanzamiento';
 return[
  {network:'Instagram',text:`✨ ${topic}\nYa está aquí. Escríbenos por WhatsApp y te ayudamos a elegir la mejor opción para tu cuenta.`},
  {network:'TikTok',text:`${topic} 👀\n¿Quieres que te recomendemos la opción ideal? Mándanos mensaje y lo revisamos contigo.`},
  {network:'WhatsApp',text:`Hola 👋 Sobre ${topic}: dime tu red y qué buscas —seguidores, vistas, likes o combo— y te recomiendo la opción en coins que mejor te convenga.`}
 ];
}
async function aiTeamRoute(env,account,admin,input){
 const text=String(input.text||input.message||'').trim().slice(0,1000);
 if(!text)throw Object.assign(new Error('Escribe qué necesitas'),{status:400});
 const roleId=AI_TEAM_ROLES.some(r=>r.id===input.role)?input.role:aiClassify(text);
 const role=aiRole(roleId);let reply='',data={},action=null;
 if(roleId==='brain'){
  const st=await aiTeamStatus(env,account,admin);data={roles:st.roles.map(r=>({id:r.id,name:r.name,status:r.status,metric:r.metric})),guardrails:st.guardrails};
  reply='Equipo KraveAI activo: '+st.roles.map(r=>`${r.icon} ${r.name} (${r.status})`).join(' · ')+'. Ninguna IA mueve dinero sola; yo verifico margen, reserva y permisos.';
 }else if(roleId==='support'||roleId==='guardian'){
  const aiRoleId=aiClassify(text);const resolved=await supportResolve(env,account,text,admin);const aiEntry=await aiAudit(env,{role:aiRoleId,intent:aiRoleId,username:account.username,admin,summary:'Soporte: '+text.slice(0,120),outcome:resolved.escalate?'escalated':'ok'});resolved.team={version:AI_TEAM_VERSION,role:aiRoleId,auditId:aiEntry.id};reply=resolved.reply;data={supportAction:resolved.action,agent:resolved.agent||null};
  const orders=(await listOrders(env).catch(()=>[])).filter(o=>admin||o.username===account.username);
  const open=orders.find(o=>(o.incidents||[]).some(i=>i.status!=='resolved'));
  if(open){action={type:'open_live',label:'🔴 Ver en vivo cómo lo resuelvo',orderId:open.id};data.openOrderId=open.id;}
 }else if(roleId==='comments'){
  const link=(text.match(/https?:\/\/\S+/)||[])[0]||'';
  if(link&&/instagram\.com/i.test(link)){
   const analyzed=await analyzeIgLink(env,link).catch(()=>null);
   if(analyzed?.read){const comments=naturalComments(analyzed.name||'',analyzed.context||'',10,analyzed.details||[],Date.now(),analyzed.username||'',analyzed.gender||'',[],analyzed.caption||'');data={verified:true,seen:analyzed.context||analyzed.name||'foto/video verificado',comments};reply=`Foto/video verificado. Te preparé ${comments.length} comentarios editables basados solo en lo que se vio.`;}
   else{data={verified:false};reply='No pude verificar la foto/video con visión, así que no generé comentarios inventados. Sube la foto o escribe qué se ve y genero sobre eso.';}
  }else{data={verified:false,needs:'link o foto'};reply='Pásame el link de Instagram o sube la foto. Sin visión verificada no invento comentarios.';}
 }else if(roleId==='sales'){
  data=await aiSalesRecommend(env,text);
  reply=data.picks.length?`Te recomiendo estas opciones en coins, ya con margen seguro verificado:\n`+data.picks.map(p=>`• ${p.code} ${p.name}${p.recommended?' · ★ recomendado':''}\n  🪙 ${Number(p.coinsPer1000).toLocaleString('es-MX')} coins/1,000 · mínimo ${Number(p.min).toLocaleString('es-MX')}`).join('\n'):'Sin datos suficientes en el catálogo para esa búsqueda. Dime red, tipo y presupuesto en coins.';
 }else if(roleId==='antifraud'){
  const rs=await listRecharges(env,admin?null:account.username).catch(()=>[]);
  const flagged=rs.filter(r=>r.fraud?.level&&r.fraud.level!=='ok');
  data={pendingReceipts:rs.filter(r=>r.status==='receipt_uploaded').length,flagged:flagged.length,...(admin?{flaggedList:flagged.slice(0,10).map(r=>({code:r.code,username:r.username,level:r.fraud.level,reasons:r.fraud.reasons||[]}))}:{})};
  reply=admin?`Antifraude: ${data.pendingReceipts} comprobante(s) pendiente(s), ${data.flagged} con riesgo. Nada se acredita solo; tu Sí/No sigue mandando.`:`Revisé tus recargas: ${data.pendingReceipts} comprobante(s) en revisión. Si ya pagaste, espera la aprobación de Admin; Kravion no acredita coins solo.`;
 }else if(roleId==='content'){
  data={drafts:aiContentDrafts(text)};reply='Te preparé borradores honestos para Instagram, TikTok y WhatsApp. No se publica nada sin tu aprobación.';
 }else if(roleId==='analyst'){
  const st=await aiTeamStatus(env,account,admin);data={metrics:st.metrics,catalog:st.catalog,...(admin?{reserve:st.reserve}:{})};
  reply=st.metrics.orders?`Analista: ${st.metrics.orders} pedidos, 🪙 ${st.metrics.coinsCharged} coins cobrados, 🪙 ${st.metrics.coinsRefunded} regresados, ${st.metrics.openIncidents} incidencia(s) abierta(s) y ${st.metrics.partial} parcial(es). Catálogo bajo margen: ${st.catalog.belowMarginFloor}.`:'Analista: sin pedidos registrados todavía; no invento métricas.';
 }
 const audit=await aiAudit(env,{role:roleId,intent:roleId,username:account.username,admin,summary:`${role.name}: ${text.slice(0,120)}`,outcome:'ok'});
 const auditAll=await aiAuditRead(env);const visibleAudit=admin?auditAll:auditAll.filter(a=>a.username===account.username);
 const lastActionByRole={};for(const a of visibleAudit){if(!lastActionByRole[a.role])lastActionByRole[a.role]={at:a.at,summary:a.summary,outcome:a.outcome};}if(visibleAudit.length&&!lastActionByRole.brain)lastActionByRole.brain={at:visibleAudit[0].at,summary:visibleAudit[0].summary,outcome:visibleAudit[0].outcome};
 return{ok:true,version:AI_TEAM_VERSION,role:{id:role.id,name:role.name,icon:role.icon},intent:roleId,reply:brandText(reply),data,action,auditId:audit.id,auditEntry:audit,auditPersisted:!!audit.persisted,audit:visibleAudit.slice(0,20),auditTotal:visibleAudit.length,lastActionByRole,guardrails:{money:'Sin cobro/acreditación automática',privacy:admin?'Admin':'Solo tu cuenta'}};
}


export default {
  async scheduled(event, env, ctx) { env=withStore(env);
    /* Cola automática exacta: cada minuto procesa comentarios vencidos
       y mantiene verificadas las sesiones esperando una orden. */
    ctx.waitUntil((async()=>{await d1MigrationBatch(env).catch(()=>null);await monitorIncidents(env,null,8).catch(()=>null);await Promise.allSettled([processOwnIgQueue(env),ownIgKeepAlive(env),catalogUpdates(env,false),clientsSnapshotRefresh(env),processAutoBoost(env)]);})()); /* v265: pedidos primero, logística en paralelo */
  },
  async fetch(req, env, ctx) { env=withStore(env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env, req) });
    if (req.method === 'GET') return json(env, req, 200, { ok:true, service:'kraveai', version:'v265', adminPush:{filter:'v264',groupMinutes:10,types:[...ADMIN_PUSH_TYPES,'balance_low:critical']}, adminQuietHours:{active:adminQuietHours(),window:'21:00-07:00',timeZone:'America/Mexico_City'}, providerConfigured:!!env.SMM_PROVIDER_API_KEY, adminConfigured:!!String(env.KRAVE_ADMIN_TOKEN||'').trim(), pricesStore:!!env.KRAVE_SMM, storage:env.KRAVE_DB?('d1-'+String(env.KRAVE_STORE_MODE||'dual').toLowerCase()):((env.SUPABASE_URL&&env.SUPABASE_SERVICE_ROLE_KEY)?'supabase':'kv'), supabaseConfigured:!!(env.SUPABASE_URL&&env.SUPABASE_SERVICE_ROLE_KEY), coinsPerMXN:COINS_PER_MXN });
    if (req.method !== 'POST') return json(env, req, 405, { error:'Método no permitido' });
    let input; try { input = await req.json(); } catch { return json(env, req, 400, { error:'JSON inválido' }); }
    const action = String(input.action || '');
    const admin = await timingSafe(String(req.headers.get('x-krave-admin')||'').trim(), String(env.KRAVE_ADMIN_TOKEN||'').trim());
    try {
      if (action === 'auth') { if (!admin) return json(env, req, 401, { error:'Contraseña Admin incorrecta' }); return json(env, req, 200, { ok:true, admin:true }); }
      if(action==='admin-create-user'||action==='admin-list-users'||action==='admin-update-user'){
        if(!admin)return json(env,req,401,{error:'Admin requerido'});if(!env.KRAVE_SMM)return json(env,req,503,{error:'KraveAI no configurado'});
        if(action==='admin-list-users'){const idx=await env.KRAVE_SMM.get('users-index','json').catch(()=>[])||[];const names=Array.isArray(idx)?idx:[];const rows=await storeGetManyAll(env,[...names.map(n=>'user:'+n),...names.map(n=>'wallet:'+n)]);const users=[];for(const name of names){const u=rows.get('user:'+name)||null;if(u){if(!u.permissions){applyUserPermissions(u);await saveUser(env,u);}const ew=await ensureWalletLevel(env,name,await walletFromRaw(env,name,rows.get('wallet:'+name)||null));users.push({...publicUser(u),coins:centsCoins(ew.wallet.balanceCents),level:ew.level});}}return json(env,req,200,{users});}
        const username=normUsername(input.username);if(!/^[a-z0-9._-]{3,32}$/.test(username)||username==='admin')return json(env,req,400,{error:'Usuario inválido: 3 a 32 letras, números, punto, guión o _'});
        let u=await getUser(env,username);
        if(action==='admin-create-user'){
          if(u)return json(env,req,409,{error:'Ese usuario ya existe'});
          const password=String(input.password||'');if(password.length<6)return json(env,req,400,{error:'La contraseña debe tener mínimo 6 caracteres'});
          u={username,name:String(input.name||username).trim().slice(0,80)||username,active:true,createdAt:new Date().toISOString(),password:await makePassword(password)};applyUserPermissions(u,input.permissions||(input.canViewClients!=null?{clients:!!input.canViewClients}:null));
          await saveUser(env,u);return json(env,req,200,{ok:true,user:publicUser(u)});
        }
        if(!u)return json(env,req,404,{error:'Usuario no existe'});
        if(input.delete){await env.KRAVE_SMM.delete('user:'+username);const idx=(await env.KRAVE_SMM.get('users-index','json').catch(()=>[])||[]).filter(x=>x!==username);await env.KRAVE_SMM.put('users-index',JSON.stringify(idx));return json(env,req,200,{ok:true,deleted:username});}
        if(input.name!=null)u.name=String(input.name).trim().slice(0,80)||username;
        if(input.active!=null)u.active=!!input.active;
        applyUserPermissions(u,input.permissions||(input.canViewClients!=null?{clients:!!input.canViewClients}:null));
        if(input.password){const password=String(input.password);if(password.length<6)return json(env,req,400,{error:'La contraseña debe tener mínimo 6 caracteres'});u.password=await makePassword(password);}
        u.updatedAt=new Date().toISOString();await saveUser(env,u);return json(env,req,200,{ok:true,user:publicUser(u)});
      }
      if(action==='ig-muse-heartbeat'||action==='ig-muse-peek'||action==='ig-muse-claim'||action==='ig-muse-complete'){
        /* Cola gratis procesada por el navegador de Muse: sin proxy,
           sin contraseña/sessionid en el servidor. Llave propia. */
        if(!await museProcessorOk(req))return json(env,req,401,{error:'Procesador no autorizado'});
        if(!env.KRAVE_SMM)return json(env,req,503,{error:'KraveAI no configurado'});
        return ownIgSerial(async()=>{
          const{accounts,tasks}=await loadOwnIg(env);
          const username=String(input.username||'').trim().replace(/^@/,'').toLowerCase();
          let account=username?accounts.find(a=>a.username===username):null;
          const now=Date.now();
          if(action==='ig-muse-heartbeat'&&username){
            /* El procesador solo manda heartbeat tras verificar esa cuenta
               iniciada en el navegador real. Si Karmean inició sesión desde
               KraveAI pero el registro quedó en modo sesión/sin registrar,
               se corrige aquí: nunca 404 ni panel en "sin sesión". */
            if(!/^[a-z0-9._]{1,30}$/.test(username)||username.startsWith('.')||username.endsWith('.')||username.includes('..'))return json(env,req,400,{error:'Usuario de Instagram inválido',username});
            if(!account){account={id:crypto.randomUUID(),username,createdAt:new Date(now).toISOString(),tasksDone:0};accounts.unshift(account);}
            account.mode='muse';account.active=true;account.autoComment=true;
          }
          if(account&&account.mode==='muse'){account.museLastSeenAt=new Date(now).toISOString();account.museStatus='activa';account.loginRequestedAt=null;account.lastError=null;}
          if(action==='ig-muse-heartbeat'){
            /* Sesión reconfirmada: reintento inmediato, sin esperar la
               reencolada anterior (antes +1 h). El claim sigue imponiendo
               ritmo humano/diario/nocturno. */
            if(account)for(const t of tasks){if(t.processor==='muse'&&t.status==='queued'&&t.accountId===account.id&&t.nextAttemptAt&&Date.parse(t.nextAttemptAt)>now)t.nextAttemptAt=new Date(now).toISOString();}
            await saveOwnIg(env,accounts,tasks);
            return json(env,req,200,{ok:true,username:username||null,registered:!!account,ready:!!account,statusText:account?'Activa en navegador Muse · esperando orden':null,waiting:tasks.filter(t=>t.status==='queued'&&t.processor==='muse').length});
          }
          if(action==='ig-muse-peek'){
            /* Migra reencoladas viejas (+1 h por sesión vencida) a
               reintento inmediato: quedan listas en cuanto la sesión
               se reconfirme, sin castigo de una hora. */
            let pulled=false;for(const t of tasks){if(t.processor==='muse'&&t.status==='queued'&&t.nextAttemptAt&&Date.parse(t.nextAttemptAt)>now&&/Sesión vencida/.test(t.error||'')){t.nextAttemptAt=new Date(now).toISOString();pulled=true;}}
            if(pulled)await saveOwnIg(env,accounts,tasks);
            const due=tasks.filter(t=>{if(!(t.processor==='muse'&&t.status==='queued'&&(!t.nextAttemptAt||Date.parse(t.nextAttemptAt)<=now)))return false;const a=accounts.find(x=>x.id===t.accountId);return !!(a&&a.mode==='muse'&&a.active!==false&&a.autoComment!==false&&a.museStatus==='activa');})
              .sort((x,y)=>String(x.nextAttemptAt||x.createdAt).localeCompare(String(y.nextAttemptAt||y.createdAt)))[0];
            const next=tasks.filter(t=>t.processor==='muse'&&t.status==='queued'&&t.nextAttemptAt).map(t=>t.nextAttemptAt).sort()[0]||null;
            const pendingAccounts=accounts.filter(a=>a.active!==false&&a.autoComment!==false&&((a.mode==='muse'&&['esperando_login','esperando_navegador','vencida'].includes(a.museStatus||'esperando_navegador'))||(a.mode!=='muse'&&!a.sessionEnc))).map(a=>({username:a.username,museStatus:a.mode==='muse'?(a.museStatus||'esperando_navegador'):'esperando_login',loginRequestedAt:a.loginRequestedAt||null}));
            return json(env,req,200,{ok:true,task:due?{id:due.id,username:due.username,link:igCanonicalLink(due.link)||due.link,shortcode:due.shortcode||igShortcode(due.link),comment:due.comment,orderId:due.orderId||null}:null,nextAttemptAt:next,waiting:tasks.filter(t=>t.status==='queued'&&t.processor==='muse').length,pendingAccounts});
          }
          if(action==='ig-muse-claim'){
            for(const t of tasks){if(t.processor==='muse'&&t.status==='posting'&&t.leaseUntil&&Date.parse(t.leaseUntil)<=now){t.status='queued';t.claimedAt=null;t.leaseUntil=null;t.nextAttemptAt=new Date(now).toISOString();}}
            const due=tasks.filter(t=>t.processor==='muse'&&t.status==='queued'&&(!t.nextAttemptAt||Date.parse(t.nextAttemptAt)<=now))
              .sort((x,y)=>String(x.nextAttemptAt||x.createdAt).localeCompare(String(y.nextAttemptAt||y.createdAt)));
            for(const t of due){
              const a=accounts.find(x=>x.id===t.accountId);
              if(!a||a.mode!=='muse'||a.active===false||a.autoComment===false||a.museStatus==='vencida')continue;
              if(username&&a.username!==username)continue;
              const wait=ownIgWaitMs(a,tasks,now);
              if(wait>0){t.nextAttemptAt=new Date(now+wait).toISOString();continue;}
              t.status='posting';t.claimedAt=new Date(now).toISOString();t.leaseUntil=new Date(now+15*60000).toISOString();t.error=null;
              a.museLastSeenAt=new Date(now).toISOString();if(a.museStatus!=='vencida')a.museStatus='activa';
              await saveOwnIg(env,accounts,tasks);
              return json(env,req,200,{ok:true,task:{id:t.id,username:a.username,link:igCanonicalLink(t.link)||t.link,shortcode:t.shortcode||igShortcode(t.link),comment:t.comment,orderId:t.orderId||null,source:t.source||'manual'}});
            }
            await saveOwnIg(env,accounts,tasks);
            const next=tasks.filter(t=>t.processor==='muse'&&t.status==='queued'&&t.nextAttemptAt).map(t=>t.nextAttemptAt).sort()[0]||null;
            return json(env,req,200,{ok:true,task:null,nextAttemptAt:next,waiting:tasks.filter(t=>t.status==='queued'&&t.processor==='muse').length});
          }
          const t=tasks.find(x=>x.id===input.taskId&&x.processor==='muse');
          if(!t)return json(env,req,404,{error:'Tarea no encontrada'});
          const a=accounts.find(x=>x.id===t.accountId);
          const result=String(input.result||'');
          t.claimedAt=null;t.leaseUntil=null;
          if(a&&result!=='session_expired'){a.museLastSeenAt=new Date(now).toISOString();}
          if(result==='done'){
            t.status='done';t.completedAt=new Date(now).toISOString();t.error=null;t.nextAttemptAt=null;
            t.commentId=String(input.commentId||'').slice(0,80)||null;
            if(a){ownIgMarkCommented(a,t.completedAt);a.museStatus='activa';a.lastError=null;}
          }else if(result==='blocked'){
            t.status='queued';t.error=String(input.error||'Instagram frenó el comentario por actividad').slice(0,300);
            t.nextAttemptAt=new Date(now+igRandMs(6*3600000,12*3600000)).toISOString();
            if(a){a.museBlockedUntil=t.nextAttemptAt;a.nextAllowedAt=t.nextAttemptAt;a.lastError=t.error;}
          }else if(result==='session_expired'){
            t.status='queued';t.error='Sesión vencida en el navegador de Muse: hay que volver a iniciar sesión ahí.';
            /* Reintento inmediato al reconfirmar sesión (heartbeat la
               jala a ahora); nada de esperar 1 h. */
            t.nextAttemptAt=new Date(now).toISOString();
            if(a){a.museStatus='vencida';a.museLastSeenAt=null;a.loginRequestedAt=new Date(now).toISOString();a.lastError=t.error;}
          }else{
            t.status='failed';t.error=String(input.error||'No se pudo comentar').slice(0,300);t.nextAttemptAt=null;
            if(a)a.lastError=t.error;
          }
          await saveOwnIg(env,accounts,tasks);
          if(t.orderId){const o=await getOrder(env,t.orderId);if(o)await syncOwnServiceOrders(env,[o]).catch(()=>null);}
          return json(env,req,200,{ok:true,task:{id:t.id,status:t.status,nextAttemptAt:t.nextAttemptAt||null}});
        });
      }
      if(action.startsWith('admin-ig-own-')){
        if(!admin)return json(env,req,401,{error:'Admin requerido'});
        if(!env.KRAVE_SMM)return json(env,req,503,{error:'KraveAI no configurado'});
        if(action==='admin-ig-own-list'){
          /* Al abrir Cuentas se procesa la cola vencida (comentarios en espera). */
          const done=await processOwnIgQueue(env).catch(()=>null);
          const state=done||await loadOwnIg(env);
          return json(env,req,200,publicOwnIg(state.accounts,state.tasks));
        }
        if(action==='admin-ig-own-run-queue'){
          const done=await processOwnIgQueue(env);
          return json(env,req,200,{...publicOwnIg(done.accounts,done.tasks),processed:done.processed});
        }
        const{accounts,tasks}=await loadOwnIg(env);
        const save=()=>saveOwnIg(env,accounts,tasks);
        const pub=()=>publicOwnIg(accounts,tasks);
        const upsertConnected=async(rawCookie,label)=>{
          const cookie=await igEnrichSession(rawCookie);
          const verified=await igVerifySession(cookie);
          if(!verified.ok)throw Object.assign(new Error(verified.error),{status:422});
          let a=accounts.find(x=>x.username===verified.username);
          if(!a){a={id:crypto.randomUUID(),username:verified.username,createdAt:new Date().toISOString(),tasksDone:0};accounts.unshift(a);}
          a.label=String(label||a.label||'').trim().slice(0,60);
          a.active=true;a.autoComment=a.autoComment!==false;if(!a.mode)a.mode='session';
          a.sessionEnc=await ownIgEncrypt(env,cookie);
          a.sessionStatus='verified';a.verifiedAt=new Date().toISOString();a.igUserId=verified.igUserId||'';a.lastError=null;
          await save();return a;
        };
        try{
        if(action==='admin-ig-own-login'){
          /* La cuenta inicia sesión; la contraseña no se guarda. */
          const username=String(input.username||'').trim().replace(/^@/,'').toLowerCase();
          const password=String(input.password||'');
          if(!/^[a-z0-9._]{1,30}$/.test(username))return json(env,req,400,{error:'Escribe el usuario de Instagram de tu cuenta'});
          if(password.length<6)return json(env,req,400,{error:'Escribe la contraseña de esa cuenta (solo se usa para iniciar sesión, no se guarda)'});
          /* La cuenta se guarda visible aunque Instagram frene el login:
             aparece abajo como sin sesión, nunca "no pasa nada". */
          let pendingAccount=accounts.find(x=>x.username===username);
          if(!pendingAccount){pendingAccount={id:crypto.randomUUID(),username,label:String(input.label||'').trim().slice(0,60),active:true,autoComment:true,sessionEnc:null,sessionStatus:'sin_sesion',createdAt:new Date().toISOString(),tasksDone:0};accounts.unshift(pendingAccount);}
          if(input.label)pendingAccount.label=String(input.label).trim().slice(0,60);
          await save();
          /* Enfriamiento POR CUENTA en servidor: el freno de una cuenta
             no bloquea iniciar sesión con otra. */
          const cooldowns=(await env.KRAVE_SMM.get('own-ig-login-cooldowns','json').catch(()=>null))||{};
          const cooldownLeft=Number(cooldowns[username]||0)-Date.now();
          if(cooldownLeft>0){
            pendingAccount.lastError='Instagram frenó el inicio con contraseña de @'+username+'. Solo esta cuenta está en enfriamiento; conecta su sesión ya iniciada o prueba otra cuenta.';
            await save();
            return json(env,req,429,{...pub(),error:pendingAccount.lastError,needSession:true,username,retryAfterMinutes:Math.max(1,Math.ceil(cooldownLeft/60000))});
          }
          let res;
          try{res=await igLogin(username,password);}
          catch(e){
            pendingAccount.lastError=e.message;
            if(!pendingAccount.sessionEnc)pendingAccount.sessionStatus='sin_sesion';
            await save();
            if(e.needSession){
              cooldowns[username]=Date.now()+(e.retryAfterMinutes||180)*60000;
              Object.keys(cooldowns).forEach(k=>{if(!(Number(cooldowns[k])>Date.now()))delete cooldowns[k];});
              await env.KRAVE_SMM.put('own-ig-login-cooldowns',JSON.stringify(cooldowns));
              return json(env,req,429,{...pub(),error:e.message,needSession:true,username,retryAfterMinutes:e.retryAfterMinutes||180});
            }
            return json(env,req,e.status||422,{...pub(),error:e.message,username,...(e.checkpointUrl?{checkpointUrl:e.checkpointUrl}:{})});
          }
          if(cooldowns[username]){delete cooldowns[username];await env.KRAVE_SMM.put('own-ig-login-cooldowns',JSON.stringify(cooldowns));}
          if(res.twoFactor){
            const pendingId=crypto.randomUUID();
            await env.KRAVE_SMM.put('own-ig-2fa:'+pendingId,JSON.stringify({username,identifier:res.twoFactor.identifier,cookieEnc:await ownIgEncrypt(env,res.twoFactor.cookie),label:String(input.label||'').slice(0,60)}),{expirationTtl:600});
            return json(env,req,200,{...pub(),twoFactor:true,pendingId,username,message:'📲 Instagram envió un código de verificación'+(res.twoFactor.methods?' ('+res.twoFactor.methods.trim()+')':'')+' para @'+username+'. Escríbelo abajo y toca Confirmar código.'});
          }
          let a;try{a=await upsertConnected(res.cookie,input.label);}catch(e){pendingAccount.lastError=e.message;await save();return json(env,req,e.status||422,{...pub(),error:e.message,username});}
          return json(env,req,200,{...pub(),connected:a.username,message:'✅ @'+a.username+' inició sesión y quedó activa y verificada. Comentará sola los pedidos de foto/reel.'});
        }
        if(action==='admin-ig-own-login-2fa'){
          const pendingId=String(input.pendingId||'');
          const pend=pendingId?await env.KRAVE_SMM.get('own-ig-2fa:'+pendingId,'json').catch(()=>null):null;
          if(!pend)return json(env,req,410,{error:'El código venció (10 minutos). Vuelve a iniciar sesión.'});
          const preCookie=await ownIgDecrypt(env,pend.cookieEnc);
          const cookie=await igLoginTwoFactor(pend.username,pend.identifier,input.code,preCookie);
          await env.KRAVE_SMM.delete('own-ig-2fa:'+pendingId).catch(()=>{});
          const a=await upsertConnected(cookie,pend.label);
          return json(env,req,200,{...pub(),connected:a.username,message:'✅ @'+a.username+' inició sesión y quedó activa y verificada. Comentará sola los pedidos de foto/reel.'});
        }
        if(action==='admin-ig-own-connect'){
          const cookie=igParseSessionInput(input.session||input.sessionid||'');
          if(!cookie)return json(env,req,400,{error:'No encontré el sessionid en lo pegado. Pega el sessionid suelto, el JSON de cookies o el archivo cookies.txt de tu cuenta.'});
          const a=await upsertConnected(cookie,input.label);
          return json(env,req,200,{...pub(),connected:a.username,message:'✅ @'+a.username+' quedó activa y verificada. Comentará sola los pedidos de foto/reel.'});
        }
        if(action==='admin-ig-own-muse-enable'){
          /* Gratis, sin proxy: la cuenta vive iniciada en el navegador
             de Muse; aquí solo se registra el usuario y la cola. */
          const username=String(input.username||'').trim().replace(/^@/,'').toLowerCase();
          if(!/^[a-z0-9._]{1,30}$/.test(username)||username.startsWith('.')||username.endsWith('.')||username.includes('..'))return json(env,req,400,{error:'Usuario de Instagram inválido'});
          let a=accounts.find(x=>x.username===username);
          if(!a){a={id:crypto.randomUUID(),username,createdAt:new Date().toISOString(),tasksDone:0};accounts.unshift(a);}
          a.mode='muse';a.active=true;a.autoComment=true;
          if(input.label)a.label=String(input.label).trim().slice(0,60);
          const fresh=!!(a.museLastSeenAt&&Date.now()-Date.parse(a.museLastSeenAt)<26*3600000&&a.museStatus==='activa');
          if(input.loginRequested&&!fresh){a.museStatus='esperando_login';a.loginRequestedAt=new Date().toISOString();}
          else if(a.museStatus==='vencida'||!a.museStatus)a.museStatus='esperando_navegador';
          a.lastError=null;
          await save();
          return json(env,req,200,{...pub(),connected:a.username,instagramUrl:'https://www.instagram.com/accounts/login/',message:fresh?'🟢 @'+a.username+' ya está ACTIVA en el navegador de Muse · esperando orden.':'📸 @'+a.username+' añadida a la cola. Inicia sesión normal en Instagram; la sesión queda en el navegador de Muse y al confirmarse verás 🟢 ACTIVA · esperando orden.'});
        }
        if(action==='admin-ig-own-add'){
          const username=String(input.username||'').trim().replace(/^@/,'').toLowerCase();
          if(!/^[a-z0-9._]{1,30}$/.test(username)||username.startsWith('.')||username.endsWith('.')||username.includes('..'))return json(env,req,400,{error:'Usuario de Instagram inválido'});
          if(accounts.some(a=>a.username===username))return json(env,req,409,{error:'Esa cuenta ya está agregada'});
          accounts.unshift({id:crypto.randomUUID(),username,label:String(input.label||'').trim().slice(0,60),active:true,autoComment:true,sessionEnc:null,sessionStatus:'sin_sesion',createdAt:new Date().toISOString(),lastTaskAt:null,tasksDone:0});
          await save();return json(env,req,200,pub());
        }
        if(action==='admin-ig-own-update'){
          const a=accounts.find(x=>x.id===input.id);if(!a)return json(env,req,404,{error:'Cuenta no encontrada'});
          if(input.delete){const rest=accounts.filter(x=>x.id!==a.id);await saveOwnIg(env,rest,tasks.filter(t=>t.accountId!==a.id));return json(env,req,200,publicOwnIg(rest,tasks.filter(t=>t.accountId!==a.id)));}
          if(input.disconnect){a.sessionEnc=null;a.sessionStatus='sin_sesion';a.verifiedAt=null;a.lastError=null;a.mode='session';a.museStatus=null;a.museLastSeenAt=null;}
          if(input.active!=null)a.active=!!input.active;
          if(input.autoComment!=null)a.autoComment=!!input.autoComment;
          if(input.dailyLimit!=null)a.dailyLimit=Math.min(30,Math.max(1,Math.round(Number(input.dailyLimit)||OWN_IG_DAILY_DEFAULT)));
          if(input.cooldownMinutes!=null)a.cooldownMinutes=Math.min(120,Math.max(1,Math.round(Number(input.cooldownMinutes)||OWN_IG_COOLDOWN_MIN_DEFAULT)));
          if(input.label!=null)a.label=String(input.label).trim().slice(0,60);
          await save();return json(env,req,200,pub());
        }
        if(action==='admin-ig-own-verify'){
          const a=accounts.find(x=>x.id===input.id);if(!a)return json(env,req,404,{error:'Cuenta no encontrada'});
          if(!a.sessionEnc)return json(env,req,409,{error:'@'+a.username+' no tiene sesión conectada. Inicia sesión con la cuenta primero.'});
          const cookie=await ownIgDecrypt(env,a.sessionEnc);
          const verified=cookie?await igVerifySession(cookie):{ok:false,expired:true,error:'Sesión no legible: vuelve a iniciar sesión.'};
          a.sessionStatus=verified.ok?'verified':(verified.expired?'vencida':'sin_verificar');
          a.verifiedAt=verified.ok?new Date().toISOString():a.verifiedAt;
          a.lastError=verified.ok?null:verified.error;
          if(verified.ok)a.username=verified.username;
          await save();
          return json(env,req,verified.ok?200:422,{...pub(),verified:verified.ok,...(verified.ok?{message:'✅ @'+a.username+' está activa y verificada'}:{error:verified.error})});
        }
        if(action==='admin-ig-own-test'||action==='admin-ig-own-task-create'){
          const a=accounts.find(x=>x.id===input.accountId)||accounts.find(x=>x.active!==false&&(x.mode==='muse'||x.sessionEnc));
          if(!a)return json(env,req,404,{error:'Primero conecta una cuenta propia e inicia sesión'});
          if(a.active===false)return json(env,req,409,{error:'Esa cuenta está pausada'});
          const resolvedLink=await resolveIgExactLink(String(input.link||'').trim());
          if(!resolvedLink)return json(env,req,400,{error:'El enlace debe ser una foto o reel de Instagram, o un enlace /share/ que Instagram deje resolver'});
          const u=new URL(resolvedLink);
          let comment=String(input.comment||'').trim().replace(/\s+/g,' ');
          if(!comment){
            const analyzed=await analyzeIgLink(env,u.toString()).catch(()=>null);
            if(!analyzed?.read)return json(env,req,422,{error:'No pude verificar la foto/video con visión, así que no inventé un comentario. Escribe el comentario manual o sube otra foto.'});
            comment=naturalComments(analyzed.name||'',analyzed.context||'',1,analyzed.details||[],Date.now()%100000,analyzed.username||'',analyzed.gender||'',[],analyzed.caption||'')[0]||'';
          }
          if(comment.length<2||comment.length>220)return json(env,req,400,{error:'Escribe un comentario de 2 a 220 caracteres'});
          const task={id:crypto.randomUUID(),accountId:a.id,username:a.username,link:igCanonicalLink(u.toString()),shortcode:igShortcode(u.toString()),comment,status:(a.sessionEnc||a.mode==='muse')?'queued':'ready',processor:a.mode==='muse'?'muse':'session',source:action==='admin-ig-own-test'?'prueba':'manual',orderId:null,client:null,createdAt:new Date().toISOString(),completedAt:null,nextAttemptAt:a.mode==='muse'?ownIgHumanNextAt(a,tasks,igRandMs(20000,60000)):null,error:null};
          tasks.unshift(task);await save();
          if(a.mode==='muse')return json(env,req,200,{...pub(),task:publicOwnIg(accounts,[task]).tasks[0],message:'🆓 En cola para el navegador de Muse: @'+a.username+' comentará en el enlace exacto con ritmo humano (siguiente intento '+task.nextAttemptAt+').'});
          if(!a.sessionEnc)return json(env,req,200,{...pub(),task:publicOwnIg(accounts,[task]).tasks[0],message:'🟠 @'+a.username+' no tiene sesión: tarea lista para copiar y pegar. Inicia sesión con la cuenta para que comente sola.'});
          /* Prueba real: verifica sesión activa y comenta sola ahora mismo. */
          const done=await ownIgSerial(async()=>{const st=await loadOwnIg(env);const acc=st.accounts.find(x=>x.id===a.id);const t=st.tasks.find(x=>x.id===task.id);await ownIgPostWithAccount(env,st.accounts,st.tasks,acc,t,{force:true});return st;});
          const finalTask=done.tasks.find(x=>x.id===task.id);
          return json(env,req,finalTask.status==='done'?200:422,{...publicOwnIg(done.accounts,done.tasks),task:publicOwnIg(done.accounts,[finalTask]).tasks[0],...(finalTask.status==='done'?{message:'✅ @'+a.username+' comentó sola: “'+comment+'”'}:{error:finalTask.error||'No se pudo comentar'})});
        }
        if(action==='admin-ig-own-task-retry'){
          const t=tasks.find(x=>x.id===input.id);if(!t)return json(env,req,404,{error:'Tarea no encontrada'});
          if(t.processor==='muse'){const a=accounts.find(x=>x.id===t.accountId);t.status='queued';t.error=null;t.claimedAt=null;t.leaseUntil=null;t.nextAttemptAt=a?ownIgHumanNextAt(a,tasks,igRandMs(60000,180000)):new Date(Date.now()+120000).toISOString();await save();return json(env,req,200,{...pub(),message:'🆓 De vuelta en la cola del navegador de Muse · siguiente intento '+t.nextAttemptAt});}
          t.status='queued';t.nextAttemptAt=null;t.error=null;await save();
          const done=await processOwnIgQueue(env,{forceTaskId:t.id});
          const finalTask=done.tasks.find(x=>x.id===t.id);
          return json(env,req,finalTask.status==='done'?200:422,{...publicOwnIg(done.accounts,done.tasks),task:publicOwnIg(done.accounts,[finalTask]).tasks[0],...(finalTask.status==='done'?{message:'✅ Comentario publicado'}:{error:finalTask.error||'Sigue en cola'})});
        }
        if(action==='admin-ig-own-task-complete'){
          const t=tasks.find(x=>x.id===input.id);if(!t)return json(env,req,404,{error:'Tarea no encontrada'});
          if(t.status!=='ready'&&t.status!=='queued')return json(env,req,200,pub());
          t.status=input.result==='skipped'?'skipped':'done';t.completedAt=new Date().toISOString();
          if(t.status==='done'){const a=accounts.find(x=>x.id===t.accountId);if(a){a.tasksDone=Number(a.tasksDone||0)+1;a.lastCommentAt=t.completedAt;}}
          await save();return json(env,req,200,pub());
        }
        return json(env,req,400,{error:'Acción no permitida'});
        }catch(e){return json(env,req,e.status||502,{error:e.message||'No se pudo completar la acción de Instagram'});}
      }
      if(action==='user-login'){
        if(!env.KRAVE_SMM)return json(env,req,503,{error:'Cuentas no configuradas'});
        const username=normUsername(input.username),u=await getUser(env,username);
        if(!u||u.active===false||!u.password)return json(env,req,401,{error:'Usuario o contraseña incorrectos'});
        const hash=await hashPassword(String(input.password||''),u.password.salt,Math.min(u.password.iterations||100000,100000));
        if(!await timingSafe(hash,u.password.hash))return json(env,req,401,{error:'Usuario o contraseña incorrectos'});
        u.lastLoginAt=new Date().toISOString();applyUserPermissions(u);await saveUser(env,u);
        const session=await createUserSession(env,u);const ew=await ensureWalletLevel(env,u.username);return json(env,req,200,{ok:true,user:{...publicUser(u),coins:centsCoins(ew.wallet.balanceCents),level:ew.level},wallet:publicWallet(ew.wallet),level:ew.level,sessionToken:session.token,expiresAt:session.expiresAt});
      }
      if(action==='user-me'){if(admin)return json(env,req,200,{ok:true,admin:true,user:{username:'Admin',name:'Admin',coins:null},wallet:{username:'Admin',coins:null,transactions:[]},level:null});const u=await sessionUser(env,req);if(!u)return json(env,req,401,{error:'Sesión vencida'});if(!u.permissions){applyUserPermissions(u);await saveUser(env,u);}const ew=await ensureWalletLevel(env,u.username);return json(env,req,200,{ok:true,user:{...publicUser(u),coins:centsCoins(ew.wallet.balanceCents),level:ew.level},wallet:publicWallet(ew.wallet),level:ew.level});}
      if(action==='user-logout'){const token=String(req.headers.get('x-krave-user')||'').trim();if(token&&env.KRAVE_SMM)await env.KRAVE_SMM.delete('session:'+await sessionHash(token));return json(env,req,200,{ok:true});}
      if (action === 'clients-refresh' || action === 'clients-snapshot' || action === 'clients-stats') {
        /* Clientes VIP: solo Admin o cuenta con Clientes y VIP prendidos
           en el panel. Apagado cualquiera, el servidor no entrega datos. */
        const account = admin ? null : await sessionUser(env, req);
        if (!admin && !canViewClientsUser(account)) return json(env, req, 403, { error:'Clientes no disponible para esta cuenta', canViewClients:false });
        if (action === 'clients-refresh') return json(env, req, 200, await clientsRefresh(env, input.users));
        if (action === 'clients-snapshot') { const snap = await clientsSnapshot(env, ctx); if(!snap) return json(env, req, 503, { error:'Clientes no disponibles' }); return json(env, req, 200, snap); }
        const stats = await clientsStats(env, input.username, ctx); if(!stats) return json(env, req, 404, { error:'Artista no encontrado' }); return json(env, req, 200, stats);
      }
      if (action === 'clients-snapshot-ingest') {
        /* Renovación interna: la tarea automática de Muse lee Instagram y
           entrega aquí la lista con llave propia. Sin GitHub, sin aprobaciones. */
        const okKey = env.KRAVE_INGEST_TOKEN && await timingSafe(String(req.headers.get('x-krave-ingest')||'').trim(), String(env.KRAVE_INGEST_TOKEN).trim());
        if(!okKey) return json(env, req, 401, { error:'No autorizado' });
        const incoming = (input.usuarios && typeof input.usuarios==='object') ? input.usuarios : {};
        const prev = await clientsSnapshotStored(env);
        const usuarios = { ...((prev && prev.usuarios) || {}) };
        let updated = 0;
        for(const u of CLIENTS_IG){ const info = incoming[u];
          if(info && typeof info==='object' && info.follower_count != null && Number.isFinite(Number(info.follower_count))){
            usuarios[u] = { username:u, full_name:String(info.full_name||''), follower_count:Number(info.follower_count),
              following_count:info.following_count==null?null:Number(info.following_count),
              media_count:info.media_count==null?null:Number(info.media_count),
              biography:String(info.biography||''), is_verified:!!info.is_verified, is_private:!!info.is_private,
              profile_pic_url:String(info.profile_pic_url||''), updatedAt:String(info.updatedAt||new Date().toISOString()), source:'kraveai-interno' };
            updated++;
          }
        }
        const snap = { usuarios, total: CLIENTS_IG.length, updated, updatedAt: updated ? new Date().toISOString() : ((prev && prev.updatedAt) || new Date().toISOString()), checkedAt: new Date().toISOString(), source:'kraveai-interno' };
        if(env.KRAVE_SMM) await env.KRAVE_SMM.put(CLIENTS_SNAP_KEY, JSON.stringify(snap)).catch(()=>{});
        await clientsHistoryRecord(env, usuarios).catch(()=>null);
        return json(env, req, 200, { ok:true, total:snap.total, updated, updatedAt:snap.updatedAt });
      }

      if(action==='wallet'||action==='create-recharge'||action==='upload-recharge-receipt'||action==='recharges'||action==='approve-recharge'||action==='reject-recharge'||action==='admin-adjust-coins'||action==='admin-set-coins'){
        if(!env.KRAVE_SMM)return json(env,req,503,{error:'Wallet no configurada'});
        const account=admin?{username:'Admin',name:'Admin'}:await sessionUser(env,req);
        if(action==='wallet'){
          if(!account)return json(env,req,401,{error:'Inicia sesión con tu cuenta'});
          const username=admin&&input.username?normUsername(input.username):account.username;
          if(username==='Admin')return json(env,req,200,{ok:true,wallet:{username:'Admin',coins:null,coinsPerMXN:COINS_PER_MXN,transactions:[]},bank:await paymentConfig(env),recharges:[]});
          if(input.lite){const ew=await ensureWalletLevel(env,username);return json(env,req,200,{ok:true,wallet:{username,coins:centsCoins(ew.wallet.balanceCents),level:ew.level},level:ew.level});}
          const [ew,rs,fullBank]=await Promise.all([ensureWalletLevel(env,username),listRecharges(env,username),paymentConfig(env)]);const w=ew.wallet;await cleanupRecharges(env,rs,fullBank);
          const permUser=admin?null:account,methods=methodsForUser(fullBank,permUser),bank=bankForUser(fullBank,permUser);
          return json(env,req,200,{ok:true,wallet:publicWallet(w,admin),level:ew.level,permissions:permUser?userPermissions(permUser):null,bank,bankConfigured:Object.values(methods).some(Boolean),methods,recharges:(admin?rs.filter(r=>r.status!=='cancelled').slice(0,30):visibleClientRecharges(rs,fullBank,account)).map(r=>{const out=publicRecharge(r,admin);if(admin&&r.username===username){out.accountCoins=centsCoins(w.balanceCents);out.balanceAfterCoins=out.accountCoins+out.coinsToCredit;}return out;})});
        }
        if(action==='create-recharge'){
          if(admin)return json(env,req,400,{error:'Admin no recarga coins: entra como cliente'});
          if(!account)return json(env,req,401,{error:'Inicia sesión con tu cuenta para recargar'});
          const coins=Math.round(Number(input.coins!=null?input.coins:mxnToCoins(input.amountMXN||0)));
          const ew=await ensureWalletLevel(env,account.username);const minRecharge=ew.level?.minRecharge||10000;
          if(!(coins>=minRecharge)||coins>1000000)return json(env,req,400,{error:`Recarga mínima ${minRecharge.toLocaleString('es-MX')} coins para tu nivel ${ew.level?.name||'Nuevo'} y máxima 1,000,000 coins`,level:ew.level});
          const amountMXN=Math.round(coinsToMXN(coins)*100)/100;
          const method=RECHARGE_METHODS[input.method]?input.method:'';
          const fullBank=await paymentConfig(env),allowed=!!method&&userPermissions(account).pay[method]!==false,configured=allowed&&methodConfigured(fullBank,method);
          if(!configured)return json(env,req,allowed?409:403,{error:allowed?'Ese método de recarga no está disponible':'Ese método de pago no está disponible para tu cuenta',methods:methodsForUser(fullBank,account),bank:bankForUser(fullBank,account),permissions:userPermissions(account)});
          const bank=fullBank;
          for(const old of await listRecharges(env,account.username)){if(old.status==='pending'&&!old.receipt){old.status='cancelled';old.cancelledAt=new Date().toISOString();old.cancelReason='superseded';await saveRecharge(env,old);}}
          let code=rechargeCode(coins);while(await getRecharge(env,code))code=rechargeCode(coins);
          const due=rechargeDue(bank,method,amountMXN);
          const r={code,username:account.username,accountName:account.name||account.username,level:ew.level,method,methodLabel:RECHARGE_METHODS[method],amountMXN,...due,coins,coinScaleVersion:COIN_SCALE_VERSION,concept:code,status:'pending',createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+86400000).toISOString()};
          await saveRecharge(env,r);await notifyKrave(env,['admin',account.username],'recharge_created','🧾 Recarga creada',`@${account.username} · ${coins.toLocaleString('es-MX')} coins · código ${code}`,'recharge-created:'+code);
          const dest=method==='bank'?`${bank.bank||'la cuenta indicada'}${bank.clabe?' CLABE '+bank.clabe:bank.account?' cuenta '+bank.account:''}`:method==='card'?'el enlace de pago con tarjeta':method==='binance'?`Binance Pay ID ${bank.binancePayId}`:`la wallet USDT ${bank.usdtAddress}${bank.usdtNetwork?' ('+bank.usdtNetwork+')':''}`;
          return json(env,req,200,{ok:true,recharge:publicRecharge(r),bank:bankForUser(bank,account),bankConfigured:configured,methodConfigured:configured,methods:methodsForUser(bank,account),permissions:userPermissions(account),instructions:`Paga exactamente ${due.amountDue} ${due.currencyDue} por ${RECHARGE_METHODS[method]} a ${dest} y pon como concepto/nota ${code}. Sube tu comprobante; al aprobar Admin recibes ${coins.toLocaleString('es-MX')} coins.`});
        }
        if(action==='upload-recharge-receipt'){
          if(!account)return json(env,req,401,{error:'Inicia sesión con tu cuenta'});
          const r=await getRecharge(env,String(input.code||'').toUpperCase());if(!r)return json(env,req,404,{error:'Recarga no encontrada'});
          if(!admin&&r.username!==account.username)return json(env,req,404,{error:'Recarga no encontrada'});
          if(r.status==='approved')return json(env,req,409,{error:'Recarga ya aprobada'});
          if(r.status==='cancelled'||r.status==='rejected')return json(env,req,409,{error:'Esta recarga ya no está activa; genera una nueva'});
          const data=String(input.dataUrl||'');if(!/^data:(image\/(png|jpeg|webp)|application\/pdf);base64,/.test(data)||data.length>1800000)return json(env,req,400,{error:'Comprobante inválido o mayor a 1.3 MB'});
          if(!r.receipt&&rechargeExpired(r))return json(env,req,410,{error:'Este código venció; genera una recarga nueva y paga con el código nuevo'});
          r.receipt={name:String(input.name||'comprobante').slice(0,120),dataUrl:data,uploadedAt:new Date().toISOString(),hash:await receiptHash(data)};r.status='receipt_uploaded';r.adminNotice={type:'recharge_receipt',seen:false,at:new Date().toISOString()};
          r.fraud=await fraudCheckRecharge(env,r);await saveRecharge(env,r);
          const fraudWarn=r.fraud.level==='critical'||r.fraud.level==='high';
          await notifyKrave(env,['admin',r.username],'recharge_receipt',fraudWarn?'⚠️ Comprobante repetido':'📎 Comprobante recibido',`@${r.username} subió comprobante · ${correspondingCoins(r).toLocaleString('es-MX')} coins · código ${r.code}`+(fraudWarn?' · ⚠️ '+r.fraud.reasons.join('; '):''),'recharge-receipt:'+r.code+':'+r.receipt.uploadedAt);
          return json(env,req,200,{ok:true,recharge:publicRecharge(r,admin)});
        }
        if(action==='recharges'){
          if(!account)return json(env,req,401,{error:'Inicia sesión con tu cuenta'});
          const rs=await listRecharges(env,admin?null:account.username),fullBank=await paymentConfig(env);await cleanupRecharges(env,rs,fullBank);
          const visible=admin?rs.filter(r=>r.status!=='cancelled').slice(0,100):visibleClientRecharges(rs,fullBank,account);
          const bank=admin?fullBank:bankForUser(fullBank,account);
          const balances=new Map();
          if(admin){const names=[...new Set(visible.map(r=>r.username).filter(Boolean))];const walletRows=await storeGetManyAll(env,names.map(n=>'wallet:'+n));for(const name of names)balances.set(name,centsCoins((await walletFromRaw(env,name,walletRows.get('wallet:'+name)||null)).balanceCents));}
          const pending=rs.filter(r=>['pending','receipt_uploaded'].includes(r.status));
          return json(env,req,200,{ok:true,recharges:visible.map(r=>{const out=publicRecharge(r,admin);if(admin){out.accountCoins=balances.get(r.username)??0;out.balanceAfterCoins=out.accountCoins+out.coinsToCredit;}return out;}),bank,pendingReceipts:admin?rs.filter(r=>r.status==='receipt_uploaded').length:0,pendingRecharges:admin?pending.length:0,pendingCoins:admin?pending.reduce((a,r)=>a+correspondingCoins(r),0):0});
        }
        if(action==='approve-recharge'||action==='reject-recharge'){
          if(!admin)return json(env,req,401,{error:'Admin requerido'});
          const r=await getRecharge(env,String(input.code||'').toUpperCase());if(!r)return json(env,req,404,{error:'Recarga no encontrada'});
          if(input.confirm!==true)return json(env,req,400,{error:'Confirma Sí o No antes de decidir este pago'});
          if(action==='reject-recharge'){
            if(r.status==='approved')return json(env,req,409,{error:'Recarga ya aprobada'});
            if(r.status==='cancelled'||r.status==='rejected')return json(env,req,200,{ok:true,duplicate:true,recharge:publicRecharge(r,true),wallet:publicWallet(await getWallet(env,r.username),true)});
            r.status='rejected';r.rejectedAt=new Date().toISOString();r.rejectedBy='Admin';await saveRecharge(env,r);await notifyKrave(env,['admin',r.username],'recharge_rejected','❌ Recarga rechazada',`@${r.username} · código ${r.code}`,'recharge-rejected:'+r.code);
            return json(env,req,200,{ok:true,recharge:publicRecharge(r,true),wallet:publicWallet(await getWallet(env,r.username),true)});
          }
          if(r.status==='approved')return json(env,req,200,{ok:true,duplicate:true,recharge:publicRecharge(r,true),wallet:publicWallet(await getWallet(env,r.username),true)});
          if(r.status==='cancelled'||r.status==='rejected')return json(env,req,409,{error:'Esta recarga ya no está activa'});
          if(r.receipt){r.fraud=await fraudCheckRecharge(env,r);await saveRecharge(env,r);
           if((r.fraud.level==='critical'||r.fraud.level==='high')&&input.fraudOverride!==true)return json(env,req,409,{error:'⚠️ Antifraude: '+r.fraud.reasons.join('; ')+'. Revisa el comprobante; si de verdad llegó otro pago, aprueba de nuevo confirmando la alerta.',fraud:r.fraud,needsFraudOverride:true});
           if(input.fraudOverride===true)r.fraudOverride={at:new Date().toISOString(),by:'Admin',level:r.fraud.level};}
          const coins=correspondingCoins(r),approvedMXN=Math.round(Number(r.amountMXN||coinsToMXN(coins))*100)/100;
          if(!(coins>0)||coins>1000000)return json(env,req,400,{error:'Coins de la recarga inválidos'});
          const moved=await walletMove(env,r.username,coinCents(coins),'recharge',`Recarga aprobada ${r.code}`,'recharge:'+r.code);
          r.status='approved';r.approvedMXN=approvedMXN;r.coins=coins;r.coinsCredited=coins;r.coinScaleVersion=COIN_SCALE_VERSION;r.approvedAt=new Date().toISOString();r.approvedBy='Admin';r.confirmedByAdmin=true;await saveRecharge(env,r);
          return json(env,req,200,{ok:true,recharge:publicRecharge(r,true),wallet:publicWallet(moved.wallet,true)});
        }
        if(action==='admin-set-coins'){
          if(!admin)return json(env,req,401,{error:'Admin requerido'});
          if(input.confirm!==true)return json(env,req,400,{error:'Confirma Sí antes de cambiar el saldo'});
          const username=normUsername(input.username);const u=await getUser(env,username);if(!u)return json(env,req,404,{error:'Usuario no existe'});
          const cancel=input.mode==='cancel';
          const balanceCoins=cancel?0:Math.round(Number(input.balanceCoins)*100)/100;
          if(!Number.isFinite(balanceCoins)||balanceCoins<0||balanceCoins>1000000)return json(env,req,400,{error:'Saldo exacto inválido: escribe de 0 a 1,000,000 coins'});
          const moved=await walletSetBalance(env,username,coinCents(balanceCoins),cancel?'admin_cancel_coins':'admin_set_balance',String(input.note||(cancel?'Coins cancelados por Admin desde Cuentas':'Saldo exacto fijado por Admin desde Cuentas')).slice(0,160));
          return json(env,req,200,{ok:true,mode:cancel?'cancel':'set',beforeCoins:centsCoins(moved.beforeCents),deltaCoins:centsCoins(moved.deltaCents),user:{...publicUser(u),coins:centsCoins(moved.wallet.balanceCents)},wallet:publicWallet(moved.wallet,true)});
        }
        if(action==='admin-adjust-coins'){
          if(!admin)return json(env,req,401,{error:'Admin requerido'});
          if(input.confirm!==true)return json(env,req,400,{error:'Confirma Sí antes de ajustar coins'});
          const username=normUsername(input.username);const u=await getUser(env,username);if(!u)return json(env,req,404,{error:'Usuario no existe'});
          const coins=Math.round(Number(input.coins||0)*100)/100;if(!coins||Math.abs(coins)>1000000)return json(env,req,400,{error:'Cantidad de coins inválida'});
          const moved=await walletMove(env,username,coinCents(coins),'admin_adjust',String(input.note||'Ajuste Admin').slice(0,160),null);
          return json(env,req,200,{ok:true,user:{...publicUser(u),coins:centsCoins(moved.wallet.balanceCents)},wallet:publicWallet(moved.wallet,true)});
        }
      }
      if(action==='own-ig-service-accounts'){
        const account=admin?{username:'Admin',name:'Admin'}:await sessionUser(env,req);
        if(!account)return json(env,req,401,{error:'Inicia sesión para ver las cuentas propias activas'});
        if(!env.KRAVE_SMM)return json(env,req,503,{error:'KraveAI no configurado'});
        const{accounts,tasks}=await loadOwnIg(env),pub=publicOwnIg(accounts,tasks);
        const list=pub.accounts.filter(a=>admin||a.ready).map(a=>({id:a.id,username:a.username,ready:a.ready,statusText:a.statusText,mode:a.mode,tasksDone:a.tasksDone,nextAllowedAt:a.nextAllowedAt}));
        return json(env,req,200,{ok:true,accounts:list,readyAccounts:list.filter(a=>a.ready).length,priceCoins:OWN_IG_PRICE_COINS,maxComments:OWN_IG_MAX_COMMENTS,limits:{perAccountPerDay:OWN_IG_DAILY_DEFAULT,cooldownMinutes:'12-25 aleatorio',quietHours:'23:00-07:00 America/Mexico_City'}});
      }
      if (action === 'catalog') {
        const snap = await snapshotCatalog(env, req, input, admin, ctx);
        if (snap) return snap;
        const prep = await preparedCatalog(env, !!input.refresh && admin);
        const sort=String(input.sort||'recommended');
        let list = prep.sorted[sort] || prep.sorted.recommended;
        if (input.network || input.type || input.category || input.q) {
          const q = input.q ? norm(input.q) : '';
          list = list.filter(sv => (!input.network || sv.network === input.network) && (!input.type || sv.type === input.type) && (!input.category || brandText(sv.category) === brandText(input.category)) && (!q || (sv._search || norm(`${sv.id} ${sv.category} ${sv.name}`)).includes(q)));
        }
        const total = list.length, offset = Math.max(0, Number(input.offset || 0)), limit = Math.min(1000, Math.max(1, Number(input.limit || 100)));
        const pageKey = (!input.network && !input.type && !input.category && !input.q) ? `${admin?1:0}|${sort}|${offset}|${limit}` : null;
        if (pageKey && prep.pageCache.has(pageKey)) return jsonRaw(env, req, 200, prep.pageCache.get(pageKey));
        const body = { total, totalCatalog:prep.services.length, ...(offset===0?{pricing:{coinsPerMXN:COINS_PER_MXN,anchorCoins:mxnToCoins(prep.cfg.anchorMXN),anchor:'Instagram Seguidores 100,000 = 1,000,000 coins'},categories:prep.categories}:{}), syncedAt:new Date(prep.at).toISOString(), services:list.slice(offset, offset+limit).map(sv=>publicService(sv,prep.prices,admin)) };
        const text = JSON.stringify(body);
        if (pageKey) prep.pageCache.set(pageKey, text);
        return jsonRaw(env, req, 200, text);
      }
      if(action==='analyze-link'||action==='generate-comments'||action==='analyze-photo'){
        const link=String(input.link||'').trim();
        if(!link&&action!=='analyze-photo')return json(env,req,400,{error:'Pega primero el enlace de la foto: KraveAI lo lee antes de generar los comentarios.'});
        const analyzed=action==='analyze-photo'?await analyzeUploadedPhoto(env,input.image):await analyzeIgLink(env,link);
        const manualName=String(input.name||'').trim().slice(0,60),manualContext=String(input.context||'').trim().slice(0,160);
        const name=manualName||analyzed.name||'';
        /* Nada de caption: solo lo visto en la foto + lo que la persona
           escribió como contexto. */
        const merged=commentDetailsFrom('',manualContext);
        const details=[...new Set([...(analyzed.details||[]),...merged.details])].slice(0,8);
        const context=manualContext||analyzed.context||merged.labels.join(' · ');const gender=analyzed.gender||merged.gender||input.gender||'';
        if(action==='analyze-link'||action==='analyze-photo'){
          const count=Math.max(1,Math.min(1000,Math.round(Number(input.count||100)||100)));
          const comments=(analyzed.read||manualContext)?naturalComments(name,context,count,details,Number(input.seed||Date.now()),analyzed.username||input.username||'',gender,Array.isArray(input.exclude)?input.exclude.slice(0,1000):[],analyzed.caption||''):[];
          return json(env,req,200,{ok:true,...analyzed,name,context,details,gender,comments,unique:new Set(comments.map(commentCoreKey)).size});
        }
        if(!analyzed.read&&!manualContext)return json(env,req,422,{error:'No pude verificar la foto/video con visión, así que no generé comentarios inventados. Sube la foto o escribe qué se ve y genero sobre eso.',analysis:analyzed});
        const count=Math.max(1,Math.min(1000,Math.round(Number(input.count||100)||100)));
        const comments=naturalComments(name,context,count,details,Number(input.seed||Date.now()),analyzed.username||input.username||'',gender,[],analyzed.caption||'');
        const unique=new Set(comments.map(commentCoreKey)).size;
        return json(env,req,200,{ok:true,name,context,details,gender,detected:analyzed.detected,analysis:{...analyzed,name,context,details,gender},comments,unique});
      }
      if(action==='intelligence-audit'){if(!admin)return json(env,req,401,{error:'Admin requerido'});return json(env,req,200,await intelligenceAudit(env));}
      if(action==='ai-team-status'||action==='ai-team-route'||action==='admin-ai-team'){
        const account=admin?{username:'Admin',name:'Admin'}:await sessionUser(env,req);
        if(!account)return json(env,req,401,{error:'Inicia sesión para usar el equipo KraveAI'});
        if(action==='admin-ai-team'&&!admin)return json(env,req,401,{error:'Admin requerido'});
        if(action==='ai-team-route')return json(env,req,200,await aiTeamRoute(env,account,admin,input));
        return json(env,req,200,await aiTeamStatus(env,account,admin));
      }
      if(action==='pricing-config'){const cfg=await pricingConfig(env);return json(env,req,200,admin?{ok:true,...cfg,coinsPerMXN:COINS_PER_MXN,anchorCoins:mxnToCoins(cfg.anchorMXN)}:{ok:true,coinsPerMXN:COINS_PER_MXN,anchorCoins:mxnToCoins(cfg.anchorMXN)});}
      if(action==='set-pricing-config'){if(!admin)return json(env,req,401,{error:'Admin requerido'});if(!env.KRAVE_SMM)return json(env,req,503,{error:'KraveAI no configurado'});const cfg=mergePricing({...await pricingConfig(env),anchorMXN:input.anchorMXN,fxMXN:input.fxMXN,minMargin:input.minMargin,floors:input.floors});await env.KRAVE_SMM.put('pricing-config',JSON.stringify(cfg));invalidateCatalog();return json(env,req,200,{ok:true,...cfg});}
      if(action==='payment-config'){const cfg=await paymentConfig(env);if(admin)return json(env,req,200,{...cfg,methods:methodsForUser(cfg,null)});const u=await sessionUser(env,req);if(!u)return json(env,req,200,{...bankForUser(cfg,{username:'',permissions:{pay:{bank:false,card:false,binance:false,usdt:false}}}),methods:methodsForUser(cfg,{username:'',permissions:{pay:{bank:false,card:false,binance:false,usdt:false}}})});return json(env,req,200,{...bankForUser(cfg,u),methods:methodsForUser(cfg,u),permissions:userPermissions(u)});}
      if(action==='set-payment-config'){if(!admin)return json(env,req,401,{error:'Admin requerido'});const prev=await paymentConfig(env);const pick=(...keys)=>{for(const k of keys)if(input[k]!=null)return input[k];return undefined;};const merged={...prev};const fields={bank:pick('bank'),holder:pick('holder','cardHolder'),clabe:pick('clabe'),account:pick('account'),cardLink:pick('cardLink','card'),binancePayId:pick('binancePayId','binanceId'),usdtAddress:pick('usdtAddress'),usdtNetwork:pick('usdtNetwork'),usdtRateMXN:pick('usdtRateMXN','usdtRate')};for(const[k,v]of Object.entries(fields))if(v!==undefined)merged[k]=v;merged.clabe=String(merged.clabe||'').replace(/\D/g,'').slice(0,18);merged.account=String(merged.account||'').replace(/[^\d-]/g,'').slice(0,30);merged.bank=String(merged.bank||'').slice(0,80);merged.holder=String(merged.holder||'').slice(0,120);merged.cardLink=String(merged.cardLink||'').slice(0,300);merged.binancePayId=String(merged.binancePayId||'').trim().slice(0,80);merged.usdtAddress=String(merged.usdtAddress||'').trim().slice(0,120);merged.usdtNetwork=String(merged.usdtNetwork||'').slice(0,30);const cfg=normalizePaymentConfig(merged);if(cfg.cardLink&&!/^https:\/\//.test(cfg.cardLink))return json(env,req,400,{error:'El enlace de tarjeta debe empezar con https://'});if(cfg.clabe&&cfg.clabe.length!==18)return json(env,req,400,{error:'La CLABE debe tener 18 dígitos'});await env.KRAVE_SMM.put('payment-config',JSON.stringify(cfg));const saved=await paymentConfig(env);await cleanupRecharges(env,await listRecharges(env),saved);return json(env,req,200,{ok:true,...saved,methods:Object.fromEntries(Object.keys(RECHARGE_METHODS).map(m=>[m,methodConfigured(saved,m)]))});}
      if(action==='create-payment'){
        const account=admin?{username:'Admin',name:'Admin'}:await sessionUser(env,req);
        if(!account)return json(env,req,401,{error:'Inicia sesión con tu cuenta para pedir'});
        const prep=await preparedCatalog(env),svc=prep.byId.get(Number(input.service));if(!svc)return json(env,req,400,{error:'Servicio no existe'});
        const sale=effectivePrice(svc,prep.prices);if(!sale.enabled||!(sale.price>0))return json(env,req,409,{error:'Precio a consultar'});if(sale.price<svc._minSafePrice)return json(env,req,409,{error:'Precio bajo costo seguro: no se cobra para no perder'}); // cargo = precio premium, jamás costo API
        let customLines;try{customLines=parseCustomComments(svc,input);}catch(e){return json(env,req,e.status||400,{error:e.message});}const quantity=customLines?customLines.length:Number(input.quantity),link=String(input.link||'').trim();if(!Number.isInteger(quantity)||quantity<svc.min||(svc.max&&quantity>svc.max))return json(env,req,400,{error:`Cantidad debe estar entre ${svc.min} y ${svc.max}. No se descontó nada.`});
        let u;try{u=new URL(validateNetworkLink(svc,link).url);}catch(e){return json(env,req,e.status||400,{error:e.message});}
        const cfg=await paymentConfig(env);const bankAllowed=admin||userPermissions(account).pay.bank!==false;const bankConfigured=bankAllowed&&!!(cfg.clabe||cfg.account);
        if(!bankAllowed)return json(env,req,403,{error:'La transferencia no está disponible para tu cuenta. Recarga coins con otro método.',methods:methodsForUser(cfg,account),bank:bankForUser(cfg,account),permissions:userPermissions(account)});
        let code=payCode();while(await getPayment(env,code))code=payCode();
        const pay={code,username:account.username,accountName:account.name||account.username,service:svc.id,serviceName:brandText(svc.name),network:svc.network,type:svc.type,link:u.toString(),quantity,...(customLines?{comments:customLines.join('\n'),customComments:customLines.length}:{}) ,amountMXN:orderAmountMXN(svc,sale.price,quantity),amountCoins:mxnToCoins(orderAmountMXN(svc,sale.price,quantity)),coinScaleVersion:COIN_SCALE_VERSION,concept:code,status:'pending',createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+86400000).toISOString()};
        await savePayment(env,pay);const order=await syncPaymentOrder(env,pay,svc);return json(env,req,200,{ok:true,payment:publicPayment(pay,admin),order:publicOrder(order,admin),bank:admin?cfg:bankForUser(cfg,account),bankConfigured,instructions:bankConfigured?`Transfiere exactamente $${pay.amountMXN.toFixed(2)} MXN (pesos mexicanos) a ${cfg.bank||'la cuenta indicada'}${cfg.clabe?' CLABE '+cfg.clabe:cfg.account?' cuenta '+cfg.account:''} y pon como concepto ${code}. Total: ${mxnToCoins(pay.amountMXN).toLocaleString('es-MX')} coins.`:'Pedido registrado. Admin aún debe configurar la cuenta bancaria para pagar.'});
      }
      if(action==='upload-receipt'){const code=String(input.code||'').toUpperCase(),pay=await getPayment(env,code);if(!pay)return json(env,req,404,{error:'Código no encontrado'});if(pay.status==='paid')return json(env,req,409,{error:'Pago ya confirmado'});
        const data=String(input.dataUrl||'');if(!/^data:(image\/(png|jpeg|webp)|application\/pdf);base64,/.test(data)||data.length>1800000)return json(env,req,400,{error:'Comprobante inválido o mayor a 1.3 MB'});
        pay.receipt={name:String(input.name||'comprobante').slice(0,120),dataUrl:data,uploadedAt:new Date().toISOString()};pay.status='receipt_uploaded';await savePayment(env,pay);const order=await syncPaymentOrder(env,pay);return json(env,req,200,{ok:true,payment:publicPayment(pay,admin),order:publicOrder(order,admin)});}
      if(action==='payment-status'){const pay=await getPayment(env,String(input.code||'').toUpperCase());if(!pay)return json(env,req,404,{error:'Código no encontrado'});const cfg=await paymentConfig(env);const u=admin?null:await sessionUser(env,req);return json(env,req,200,{payment:publicPayment(pay,admin),bank:admin?cfg:(u?bankForUser(cfg,u):bankForUser(cfg,{username:'',permissions:{pay:{bank:false,card:false,binance:false,usdt:false}}}))});}
      if(action==='payments'){if(!admin)return json(env,req,401,{error:'Admin requerido'});const idx=await env.KRAVE_SMM.get('payment-index','json').catch(()=>[])||[];const codes=(Array.isArray(idx)?idx:[]).slice(0,100);const rows=await storeGetManyAll(env,codes.map(c=>'payment:'+c));const list=[];for(const code of codes){const pay=rows.get('payment:'+code);if(!pay)continue;if(pay.receipt?.dataUrl)await savePayment(env,pay).catch(()=>{});list.push(input.includeReceipt?{...pay,amountCoins:mxnToCoins(pay.amountMXN)}:publicPayment(pay,true));}return json(env,req,200,{payments:list});}
      if(action==='confirm-payment'){if(!admin)return json(env,req,401,{error:'Admin requerido'});const pay=await getPayment(env,String(input.code||'').toUpperCase());if(!pay)return json(env,req,404,{error:'Código no encontrado'});
        if(pay.status!=='paid'&&input.createOrder!==false&&!pay.order){const prep=await preparedCatalog(env);const svc=prep.byId.get(pay.service);if(!svc)return json(env,req,409,{error:'Servicio ya no existe: no se ordenó'});const minTotal=svc._minSafePrice*pay.quantity/1000;if(pay.amountMXN<minTotal)return json(env,req,409,{error:'El costo subió y el pago ya no deja ganancia mínima: no se ordenó, revisar con Admin',minTotalMXN:+minTotal.toFixed(2)});}
        if(pay.status!=='paid'){
          if(input.createOrder!==false&&!pay.order){
            const prepG=await preparedCatalog(env);const svcG=prepG.byId.get(Number(pay.service));
            const guardG=await reserveCheck(env,[{svc:svcG,quantity:pay.quantity}],{username:pay.username,adminView:true,label:'Pedido pagado '+pay.code});
            try{const sent=await provider(env,'add',{service:String(pay.service),link:pay.link,quantity:String(pay.quantity),...(pay.comments?{comments:String(pay.comments)}:{})});
              if(!sent.order)throw Object.assign(new Error('KraveAI no devolvió número de pedido'),{status:502});
              reserveSpendCached(guardG.totalCostUSD);
              pay.order=sent.order;pay.orderedAt=new Date().toISOString();
            }catch(e){pay.lastError=isInternalErrorText(e.message)?null:brandText(e.message||'No se pudo enviar con KraveAI');await savePayment(env,pay);const failed=await syncPaymentOrder(env,pay);failed.status='send_failed';failed.lastError=pay.lastError;await saveOrder(env,failed);throw e;}
          }
          pay.status='paid';pay.paidAt=new Date().toISOString();pay.confirmedBy='Admin';pay.lastError=null;
          await savePayment(env,pay);}
        let order=await syncPaymentOrder(env,pay);if(order?.providerOrder){order=await refreshOrder(env,order);scheduleOwnIgAutoComment(env,ctx,order);}
        return json(env,req,200,{ok:true,payment:publicPayment(pay,true),order:order?publicOrder(order,true):null});}
      if(action==='reject-payment'){if(!admin)return json(env,req,401,{error:'Admin requerido'});const pay=await getPayment(env,String(input.code||'').toUpperCase());if(!pay)return json(env,req,404,{error:'Código no encontrado'});if(pay.status==='paid')return json(env,req,409,{error:'Pago ya confirmado'});pay.status='rejected';pay.rejectedAt=new Date().toISOString();await savePayment(env,pay);const order=await syncPaymentOrder(env,pay);return json(env,req,200,{ok:true,payment:publicPayment(pay,true),order:publicOrder(order,admin)});}

      if(action==='admin-receipt'){
        if(!admin)return json(env,req,401,{error:'Admin requerido'});
        const kind=input.kind==='payment'?'payment':'recharge',code=String(input.code||'').toUpperCase();
        const rec=kind==='payment'?await getPayment(env,code):await getRecharge(env,code);
        if(!rec)return json(env,req,404,{error:'Comprobante no encontrado'});
        const receipt=await loadReceipt(env,kind,code,rec.receipt);
        if(!receipt?.dataUrl)return json(env,req,404,{error:'Comprobante no disponible'});
        return json(env,req,200,{ok:true,code,receipt});
      }
      if(action==='orders-audit-refill'||action==='ticket-queue'||action==='ticket-sent'||action==='ticket-reply'||action==='ticket-open'||action==='rescue-status'||action==='avg-times'){
        if(!admin&&!await museProcessorOk(req))return json(env,req,401,{error:'Procesador no autorizado'});
        if(!env.KRAVE_SMM)return json(env,req,503,{error:'Incidencias no configuradas'});
        if(action==='orders-audit-refill'){return json(env,req,200,await auditAllRefills(env,Array.isArray(input.providerOrders)&&input.providerOrders.length?new Set(input.providerOrders.map(String)):null));}
        if(action==='ticket-queue'){
          await monitorIncidents(env,null,30).catch(()=>null);
          const allOrders=await listOrders(env),speedPending=pendingSpeedTickets(allOrders),cancelPending=pendingCancelTickets(allOrders);
          const tickets=[];
          if(cancelPending.length)tickets.push({request:'Cancel',ids:cancelPending,message:`Please cancel these orders, they have not delivered anything after speed up and we will reorder with a faster service: ${cancelPending.join(', ')}. Thank you.`});
          if(speedPending.length)tickets.push({request:'Speed Up',ids:speedPending,message:`Please speed up these orders, they have not started or are moving too slowly: ${speedPending.join(', ')}. Thank you.`});
          const pending=[...new Set([...cancelPending,...speedPending])];
          /* v253: reclamos manuales de clientes entran a la misma cola que procesa la guardia.
             Este endpoint es solo procesador/Admin; el detalle interno nunca va al cliente. */
          const claimMsg={delay:'has not started yet, please check and start it',slow:'is moving too slowly, please speed it up',stall:'seems stopped, please check and speed it up',partial:'was marked partial but part was not delivered, please refund the undelivered part or complete it',drop:'dropped after delivery, please refill it',refill:'needs a refill, please refill it',cancel:'please cancel this order and refund it',refund:'please refund this order / the undelivered part',rescue:'please cancel this order'};
          const claims=[];
          for(const o of allOrders){if(!o.providerOrder)continue;for(const inc of (o.incidents||[])){if(ticketNeeded(o,inc))claims.push({providerOrder:String(o.providerOrder),incidentId:inc.id,type:inc.type,source:inc.source||'auto',request:inc.type==='cancel'||inc.type==='rescue'?'Cancel':inc.type==='refund'||inc.type==='partial'?'Refund':inc.type==='refill'||inc.type==='drop'?'Refill':'Speed Up',message:`Hello, please help with order ${o.providerOrder}: it ${claimMsg[inc.type]||'needs review'}.${inc.description?' Client note: '+String(inc.description).slice(0,400):''} Thank you.`});}}
          if(pending.length)await notifyKrave(env,['admin'],'ticket_pending','📤 Incidencias en cola KraveAI',`Hay ${pending.length} pedido(s) con reclamo en cola para enviar y seguir.`,'ticket-queue:'+pending.join(','));
          return json(env,req,200,{ok:true,pending,speedPending,cancelPending,tickets,claims,subject:'Order',request:tickets[0]?.request||'Speed Up',message:tickets[0]?.message||null,checkedAt:new Date().toISOString()});
        }
        if(action==='avg-times'){
          const incoming=input.times&&typeof input.times==='object'?input.times:{};
          const clean={};for(const [k,v] of Object.entries(incoming)){const id=String(k).replace(/\D/g,''),mins=Number(v);if(id&&mins>0&&mins<100000)clean[id]=Math.round(mins);}
          const prev=await env.KRAVE_SMM.get('service-avg-times','json').catch(()=>null)||{};
          const times={...(prev.times||{}),...clean};
          await env.KRAVE_SMM.put('service-avg-times',JSON.stringify({times,updatedAt:new Date().toISOString()}));
          return json(env,req,200,{ok:true,saved:Object.keys(clean).length,total:Object.keys(times).length});
        }
        if(action==='rescue-status'){
          const wanted=new Set((input.providerOrders||[]).map(String));
          let orders=(await listOrders(env)).filter(o=>!wanted.size||wanted.has(String(o.providerOrder||'')));
          if(input.refresh)for(const o of orders)await refreshOrder(env,o).catch(()=>o);
          orders=(await listOrders(env)).filter(o=>!wanted.size||wanted.has(String(o.providerOrder||'')));
          return json(env,req,200,{ok:true,orders:orders.map(o=>({id:o.id,providerOrder:o.providerOrder,username:o.username,service:o.service,type:o.type,quantity:o.quantity,delivered:o.delivered,remains:o.remains,status:o.providerStatus||o.status,orderedAt:o.orderedAt||o.createdAt,serviceCancel:o.serviceCancel,rescueState:o.rescueState||null,rescueCheckedAt:o.rescueCheckedAt||null,replacementProviderOrder:o.replacementProviderOrder||null,rescueCandidates:(o.rescuePlan?.candidates||[]).map(c=>({id:c.id,avgMins:c.avgMins||null,estMins:c.estMins||null,minsSource:c.minsSource||null,costMXN:c.costMXN})),incidents:(o.incidents||[]).map(i=>({type:i.type,status:i.status,ticketId:i.ticketId||null,ticketSentAt:i.ticketSentAt||null,ticketReplyAt:i.ticketReplyAt||null,ticketAttempts:i.ticketAttempts||null,actionLabel:i.actionLabel}))})),checkedAt:new Date().toISOString()});
        }
        if(action==='ticket-open'){
          const open=[];for(const o of await listOrders(env))for(const inc of (o.incidents||[]))if(inc.ticketId&&inc.status!=='resolved')open.push({ticketId:String(inc.ticketId),providerOrder:String(o.providerOrder||''),username:o.username||'',lastReplyAt:inc.ticketReplyAt||null,lastReply:inc.ticketReply?ticketReplyText(inc.ticketReply):null});
          return json(env,req,200,{ok:true,open,checkedAt:new Date().toISOString()});
        }
        const ticketId=String(input.ticketId||'').replace(/\D/g,'').slice(0,20);
        if(action==='ticket-reply'){
          if(!ticketId||!String(input.text||'').trim())return json(env,req,400,{error:'Falta número de ticket o respuesta'});
          const providerOrders=Array.isArray(input.providerOrders)?input.providerOrders.map(x=>String(x).replace(/\D/g,'')).filter(Boolean).slice(0,50):[];
          const r=await recordTicketReply(env,ticketId,input.text,input.status||'',providerOrders);
          return json(env,req,200,{ok:true,ticketId,...r});
        }
        const providerOrders=Array.isArray(input.providerOrders)?input.providerOrders.map(x=>String(x).replace(/\D/g,'')).filter(Boolean).slice(0,50):[];
        if(!ticketId||!providerOrders.length)return json(env,req,400,{error:'Falta número de ticket o pedidos'});
        const marked=await markTicketSent(env,ticketId,providerOrders);
        return json(env,req,200,{ok:true,ticketId,providerOrders,marked});
      }
if(action==='support-history'||action==='support-send'||action==='support-admin-list'||action==='support-admin-reply'||action==='support-admin-agent'){
        if(!env.KRAVE_SMM)return json(env,req,503,{error:'Soporte no configurado'});
        if(action==='support-admin-list'||action==='support-admin-reply'||action==='support-admin-agent'){
          if(!admin)return json(env,req,401,{error:'Admin requerido'});
          if(action==='support-admin-agent')return json(env,req,200,await kravionAgentData(env));
          if(action==='support-admin-list'){
            const idx=await env.KRAVE_SMM.get('support-index','json').catch(()=>[])||[];
            const names=(Array.isArray(idx)?idx:[]).slice(0,50);
            const rows=await storeGetManyAll(env,[...names.map(u=>'support:'+u),...names.map(u=>'wallet:'+u)]);
            const threads=[];for(const u of names){const raw=rows.get('support:'+u);const t=raw&&Array.isArray(raw.messages)?raw:{username:u,messages:[],updatedAt:null,open:true};if(t.messages.length){const ew=await ensureWalletLevel(env,u,await walletFromRaw(env,u,rows.get('wallet:'+u)||null)).catch(()=>({level:null}));threads.push({username:u,level:ew.level,updatedAt:t.updatedAt,last:t.messages[t.messages.length-1],messages:t.messages.slice(-20)});}}threads.sort((a,b)=>Number(b.level?.rank||0)-Number(a.level?.rank||0)||String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));
            threads.sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));
            return json(env,req,200,{ok:true,threads});
          }
          const username=String(input.username||'').trim().toLowerCase().replace(/^@/,'');
          const text=brandText(String(input.text||'').slice(0,1200));
          if(!username||!text)return json(env,req,400,{error:'Falta cliente o mensaje'});
          const t=await supportThread(env,username);
          t.messages.push({from:'admin',text,at:new Date().toISOString()});
          await saveSupportThread(env,t);
          await notifyKrave(env,[username],'support_reply','💬 Karmean te respondió en KraveAI',text.slice(0,180),'support-admin:'+username+':'+Date.now());
          return json(env,req,200,{ok:true,messages:t.messages.slice(-30)});
        }
        const account=admin?{username:'Admin',name:'Admin'}:await sessionUser(env,req);
        if(!account)return json(env,req,401,{error:'Inicia sesión para hablar con Kravion'});
        const thread=await supportThread(env,account.username);
        if(action==='support-history')return json(env,req,200,{ok:true,messages:thread.messages.slice(-30),greeting:'Karmean está ocupado o durmiendo, pero yo puedo resolver: soy Kravion, el Supremo, guardián de KraveAI 🛡️ Cuéntame el problema y lo reviso en vivo.'});
        const text=String(input.text||'').trim().slice(0,1000);
        if(!text)return json(env,req,400,{error:'Escribe tu problema'});
        const recent=thread.messages.filter(m=>m.from==='client'&&Date.now()-Date.parse(m.at||0)<3600000).length;
        if(recent>=30)return json(env,req,429,{error:'Kravion ya tiene tu caso. Espera un poco antes de escribir más.'});
        thread.messages.push({from:'client',text:brandText(text),at:new Date().toISOString()});
        const resolved=await supportResolve(env,account,text,admin);
        thread.messages.push({from:'kravion',text:brandText(resolved.reply),action:resolved.action,agent:resolved.agent||null,at:new Date().toISOString()});
        await saveSupportThread(env,thread);
        await notifyKrave(env,['admin'],'support_client','🛡️ Kravion atendió a @'+account.username,`${resolved.level&&resolved.level.rank>0?'◆ '+resolved.level.name+' VIP · prioridad '+resolved.level.priority+' · ':''}${brandText(text).slice(0,140)} → ${resolved.action}${resolved.escalate?' · necesita a Karmean':''}`,'support:'+account.username+':'+Date.now());
        await notifyKrave(env,[account.username],'support_reply','💬 Kravion te respondió',brandText(resolved.reply).slice(0,180),'support-reply:'+account.username+':'+Date.now());
        return json(env,req,200,{ok:true,messages:thread.messages.slice(-30),reply:brandText(resolved.reply),action:resolved.action,agent:resolved.agent||null,team:resolved.team||null});
      }
      if(action==='catalog-updates'||action==='catalog-update-post'){
        const account=admin?{username:'Admin',name:'Admin'}:await sessionUser(env,req);
        if(!account)return json(env,req,401,{error:'Inicia sesión para ver las actualizaciones'});
        if(action==='catalog-update-post'){if(!admin)return json(env,req,401,{error:'Admin requerido'});return json(env,req,200,await postCreatorUpdate(env,input));}
        return json(env,req,200,publicUpdates(await catalogUpdates(env,!!input.refresh)));
      }
      if(action==='notifications'||action==='push-config'||action==='push-subscribe'||action==='push-unsubscribe'||action==='push-test'){
        const account=admin?{username:'Admin',name:'Admin'}:await sessionUser(env,req);
        if(!account)return json(env,req,401,{error:'Inicia sesión para ver notificaciones'});
        if(!env.KRAVE_SMM)return json(env,req,503,{error:'Notificaciones no configuradas'});
        const audience=admin?'admin':account.username;
        if(action==='push-config'){const k=await vapidKeys(env);const mine=(await pushSubs(env)).filter(x=>x.audience===audience);return json(env,req,200,{ok:true,publicKey:k.publicKey,subscribed:mine.length,audience});}
        if(action==='push-subscribe'){
          const sub=validPushSub(input.subscription);if(!sub)return json(env,req,400,{error:'Suscripción de notificaciones inválida'});
          let all=await pushSubs(env);
          /* Egress: el polling re-sincronizaba cada 20 s y reescribía todo
             el blob. Si este teléfono ya está ligado a esta cuenta, no se
             toca nada. */
          if(all.some(x=>x.audience===audience&&x.endpoint===sub.endpoint))return json(env,req,200,{ok:true,subscribed:true,audience,devices:all.filter(x=>x.audience===audience).length,unchanged:true});
          all=all.filter(x=>x.endpoint!==sub.endpoint);
          const mine=all.filter(x=>x.audience===audience);
          if(mine.length>=10)all=all.filter(x=>x.audience!==audience||mine.slice(-9).some(y=>y.endpoint===x.endpoint));
          all.unshift({audience,...sub,ua:String(input.ua||'').slice(0,160),createdAt:new Date().toISOString(),lastSeenAt:new Date().toISOString()});
          await savePushSubs(env,all);
          return json(env,req,200,{ok:true,subscribed:true,audience,devices:all.filter(x=>x.audience===audience).length});
        }
        if(action==='push-unsubscribe'){
          const endpoint=String(input.endpoint||'');let all=await pushSubs(env);const before=all.length;
          all=all.filter(x=>!(x.endpoint===endpoint&&x.audience===audience));await savePushSubs(env,all);
          return json(env,req,200,{ok:true,removed:before-all.length});
        }
        if(action==='push-test'){
          const n=await notifyKrave(env,[audience],'push_test','🔔 KraveAI · Prueba de notificación','Si ves esto con la app cerrada o pantalla bloqueada, los avisos fuera de KraveAI ya funcionan.','push-test:'+audience+':'+Date.now());
          return json(env,req,200,{ok:true,push:n?.push||{sent:0,failed:0,targets:0},silencedAdmin:!!n?.push?.silencedAdmin,adminQuietHours:adminQuietHours()});
        }
        const since=String(input.since||'');
        const all=await env.KRAVE_SMM.get('notifications','json').catch(()=>[])||[];
        const mine=all.filter(n=>(n.audiences||[]).includes(admin?'admin':account.username)&&(!since||String(n.createdAt)>since)).slice(0,100).map(n=>({id:n.id,type:n.type,title:n.title,body:n.body,createdAt:n.createdAt}));
        return json(env,req,200,{ok:true,notifications:mine,latest:mine[0]?.createdAt||since||null,checkedAt:new Date().toISOString(),admin});
      }
      if(action==='live-browser-session'){
        const account=admin?{username:'Admin',name:'Admin'}:await sessionUser(env,req);
        if(!account)return json(env,req,401,{error:'Inicia sesión para ver en vivo'});
        if(!env.KRAVE_SMM)return json(env,req,503,{error:'Incidencias no configuradas',fallback:'internal-live'});
        let list=await listOrders(env);if(!admin)list=list.filter(o=>o.username===account.username);
        const wanted=String(input.orderId||input.id||'');
        let o=list.find(x=>x.id===wanted||String(x.providerOrder||'')===wanted.replace(/^#/,''));
        if(!o)return json(env,req,404,{error:'Pedido no encontrado en tu cuenta'});
        if(o.providerOrder&&!o.ownService&&(Date.now()-(Date.parse(o.lastCheckedAt||0)||0)>=45000))o=await refreshOrder(env,o);
        o.incidents=Array.isArray(o.incidents)?o.incidents:[];
        let mode='monitor',duplicate=false,created=false;
        if(input.create){
          const type=String(input.create.type||'').trim();
          const description=brandText(String(input.create.description||'').replace(/\s+/g,' ').trim()).slice(0,600);
          if(!MANUAL_INCIDENT_TYPES[type])return json(env,req,400,{error:'Elige el tipo de incidencia'});
          if(description.length<10)return json(env,req,400,{error:'Cuéntanos un poco más: mínimo 10 caracteres'});
          if(!o.providerOrder||o.ownService)return json(env,req,409,{error:'Este pedido aún no se puede reclamar por incidencia; Kravion lo sigue vigilando'});
          const existing=o.incidents.find(i=>i.type===type&&i.status!=='resolved');
          if(existing){duplicate=true;input.incidentId=existing.id;}
          else{
            const hourAgo=Date.now()-3600000;
            const recentManual=(await listOrders(env)).filter(x=>admin||x.username===account.username).flatMap(x=>x.incidents||[]).filter(i=>i.source==='manual'&&Date.parse(i.createdAt||0)>hourAgo).length;
            if(recentManual>=5)return json(env,req,429,{error:'Ya enviaste varias incidencias en esta hora. Kravion ya las está siguiendo; espera un poco para crear otra.'});
            const now=new Date().toISOString();
            const inc={id:'INC-'+String(o.id||'').replace(/[^A-Z0-9]/gi,'').slice(-8)+'-'+type.toUpperCase()+'-'+Date.now().toString(36).toUpperCase(),type,source:'manual',status:'open',description,detail:description,actionLabel:'Reclamo recibido en KraveAI · Kravion lo envía y lo sigue',createdAt:now,updatedAt:now,createdBy:admin?'Admin':account.username};
            o.incidents.unshift(inc);o.incidents=o.incidents.slice(0,30);input.incidentId=inc.id;mode='create';created=true;
            if(type==='refill'&&o.serviceRefill){try{await requestAutoRefill(env,o,inc,'manual',0);}catch{}}
            await saveOrder(env,o,{index:false});
            await notifyOrder(env,o,'incident_created','📤 Incidencia recibida · KraveAI',`${INCIDENT_LABELS[type]} · ${incidentStateLabel(o,inc)}. Kravion lo sigue y te avisa aquí.`,'incident-created:'+inc.id);
          }
        }
        const incidents=publicIncidents(o,admin);
        const incident=(input.incidentId?incidents.find(i=>i.id===String(input.incidentId)):null)||incidents.find(i=>i.status!=='resolved')||incidents[0]||null;
        const prog=orderProgress(o),replies=incident?((incident.ticketReplies||[]).length?incident.ticketReplies:(incident.ticketReply?[{text:incident.ticketReply,at:incident.ticketReplyAt}]:[])):[];
        const lastReply=replies[replies.length-1]||null;
        const payload={
          clientId:admin?(o.username||'Admin'):account.username,
          orderId:'pedido-kraveai',
          orderLabel:brandText(o.serviceName||'Pedido KraveAI')+' · '+Number(o.quantity||0).toLocaleString('es-MX'),
          incidentType:incident?(incident.label||'Incidencia KraveAI'):'Sin incidencia abierta',
          description:incident?(incident.description||incident.detail||incident.actionLabel||''):'',
          mode,
          stateLabel:incident?incident.stateLabel:'🛡️ Bajo vigilancia',
          progressText:(prog.percent!=null?prog.percent+'% · ':'')+'Entregado '+Number(prog.delivered||0).toLocaleString('es-MX')+' / '+Number(o.quantity||0).toLocaleString('es-MX')+' · Faltan '+Number(o.remains||0).toLocaleString('es-MX'),
          lastCheckedAt:o.lastCheckedAt||incident?.updatedAt||'',
          nextStep:incident?.nextStep||'Kravion sigue vigilando el pedido.',
          responseText:lastReply?ticketReplyText(lastReply.text):'',
          responseAt:lastReply?.at||'',
          historyText:(incident?.history||[]).map(e=>e.at+' · '+e.label+(e.text?': '+ticketReplyText(e.text):'')).join(' | ').slice(0,1800)
        };
        try{
          let relay=await liveRelayFetch(env,'POST','/api/sessions',payload);
          if(relay.status===429||relay.status===503){await new Promise(r=>setTimeout(r,2600));relay=await liveRelayFetch(env,'POST','/api/sessions',payload);}
          console.log('live-browser relay status',relay.status);
          if(relay.status===201&&relay.data?.viewerUrl){
            if(relay.data.id)await env.KRAVE_SMM.put('live-browser-session:'+relay.data.id,JSON.stringify({clientId:payload.clientId,viewer:admin?'Admin':account.username,orderId:o.id,expiresAt:relay.data.expiresAt||null,createdAt:new Date().toISOString()}),{expirationTtl:900}).catch(()=>null);
            return json(env,req,200,{ok:true,mode,created,duplicate,incident,viewerUrl:admin?(relay.data.adminViewerUrl||relay.data.viewerUrl):relay.data.viewerUrl,sessionId:relay.data.id,expiresAt:relay.data.expiresAt,checkedAt:new Date().toISOString()});
          }
          return json(env,req,200,{ok:true,fallback:'internal-live',relayStatus:relay.status,mode,created,duplicate,incident,fallbackReason:relay.status===429?'chromium_ocupado':'relay_'+relay.status,message:relay.status===429?'El Chromium en vivo está ocupado con otra sesión; sigues con el monitoreo interno real.':'El Chromium en vivo no está disponible (relay '+relay.status+'); sigues con el monitoreo interno real.',checkedAt:new Date().toISOString()});
        }catch(e){
          return json(env,req,200,{ok:true,fallback:'internal-live',mode,created,duplicate,incident,fallbackReason:'relay_error',message:'El Chromium en vivo no está disponible; sigues con el monitoreo interno real.',checkedAt:new Date().toISOString()});
        }
      }
      if(action==='live-browser-close'){
        const account=admin?{username:'Admin',name:'Admin'}:await sessionUser(env,req);
        if(!account)return json(env,req,401,{error:'Inicia sesión para ver en vivo'});
        const sessionId=String(input.sessionId||'').trim();
        if(!/^[\w-]{8,80}$/.test(sessionId))return json(env,req,400,{error:'Sesión en vivo no válida'});
        const meta=env.KRAVE_SMM?await env.KRAVE_SMM.get('live-browser-session:'+sessionId,'json').catch(()=>null):null;
        if(!admin&&meta&&meta.viewer!==account.username&&meta.clientId!==account.username)return json(env,req,404,{error:'Sesión en vivo no encontrada'});
        let relayStatus=null;
        try{const relay=await liveRelayFetch(env,'DELETE','/api/sessions/'+sessionId,null);relayStatus=relay.status;}catch{relayStatus=503;}
        if(env.KRAVE_SMM)await env.KRAVE_SMM.delete('live-browser-session:'+sessionId).catch(()=>null);
        return json(env,req,200,{ok:true,closed:true,relayStatus,checkedAt:new Date().toISOString()});
      }
      if(action==='live-status'){
        const account=admin?{username:'Admin',name:'Admin'}:await sessionUser(env,req);
        if(!account)return json(env,req,401,{error:'Inicia sesión para ver en vivo'});
        if(!env.KRAVE_SMM)return json(env,req,503,{error:'Incidencias no configuradas'});
        let list=await listOrders(env);if(!admin)list=list.filter(o=>o.username===account.username);
        const wanted=String(input.orderId||input.id||'');
        let o=list.find(x=>x.id===wanted||String(x.providerOrder||'')===wanted.replace(/^#/,''));
        if(!o)return json(env,req,404,{error:'Pedido no encontrado en tu cuenta'});
        const checkedAge=Date.now()-(Date.parse(o.lastCheckedAt||0)||0);
        let refreshed=false;
        if(o.providerOrder&&!o.ownService&&(input.force===true||checkedAge>=45000)){o=await refreshOrder(env,o);refreshed=true;}
        const incidents=publicIncidents(o,admin);
        const incident=(input.incidentId?incidents.find(i=>i.id===String(input.incidentId)):null)||incidents.find(i=>i.status!=='resolved')||incidents[0]||null;
        const now=new Date().toISOString();
        let sessions=(await env.KRAVE_SMM.get('live-incident-sessions','json').catch(()=>[]))||[];
        sessions=sessions.filter(x=>Date.now()-Date.parse(x.at||0)<90000&&!(x.username===(admin?(o.username||'Admin'):account.username)&&x.orderId===o.id));
        sessions.unshift({username:admin?(o.username||'Admin'):account.username,viewer:admin?'Admin':account.username,orderId:o.id,orderCode:o.providerOrder?('#'+o.providerOrder):('#'+o.id),incidentId:incident?.id||null,at:now});
        await env.KRAVE_SMM.put('live-incident-sessions',JSON.stringify(sessions.slice(0,100)),{expirationTtl:3600});
        const prog=orderProgress(o);
        return json(env,req,200,{ok:true,checkedAt:now,refreshed,order:{id:o.id,orderCode:o.providerOrder?('#'+o.providerOrder):('#'+o.id),serviceName:brandText(o.serviceName||''),network:o.network||'',type:o.type||'',quantity:o.quantity||0,delivered:prog.delivered,percent:prog.percent,remains:o.remains??null,status:o.providerStatus||o.status||'',createdAt:o.createdAt||null,orderedAt:o.orderedAt||null,lastCheckedAt:o.lastCheckedAt||null,updatedAt:o.updatedAt||null,coinsRefunded:o.coinsRefunded||0,username:admin?(o.username||''):undefined,accountName:admin?(o.accountName||o.username||''):undefined,history:(Array.isArray(o.history)?o.history:[]).slice(-10).map(h=>({at:h.at||null,status:String(h.status||''),delivered:h.delivered??null,remains:h.remains??null}))},incident,incidents});
      }
      if(action==='incidents'){
        const account=admin?{username:'Admin',name:'Admin'}:await sessionUser(env,req);
        if(!account)return json(env,req,401,{error:'Inicia sesión para ver tus incidencias'});
        if(!env.KRAVE_SMM)return json(env,req,503,{error:'Incidencias no configuradas'});
        await monitorIncidents(env,admin?null:account.username,30).catch(()=>null);
        let list=await listOrders(env);if(!admin)list=list.filter(o=>o.username===account.username);
        const incidents=allPublicIncidents(list,admin);
        const watched=list.filter(o=>o.providerOrder&&!o.ownService&&!orderTerminal(o));const liveSessions=admin?((await env.KRAVE_SMM.get('live-incident-sessions','json').catch(()=>[]))||[]).filter(x=>Date.now()-Date.parse(x.at||0)<90000):undefined;return json(env,req,200,{ok:true,incidents,liveSessions,open:incidents.filter(i=>!i.closed).length,orders:watched.slice(0,100).map(o=>({id:o.id,orderCode:'#'+o.providerOrder,serviceName:brandText(o.serviceName||''),network:o.network||'',quantity:o.quantity||0,delivered:orderProgress(o).delivered,percent:orderProgress(o).percent,remains:o.remains??null,status:o.providerStatus||o.status||'',username:admin?(o.username||''):undefined})),monitoring:{orders:watched.length,refillProtected:watched.filter(o=>o.serviceRefill).length,active:watched.filter(o=>/pending|processing|progress/i.test(o.providerStatus||o.status||'')).length},checkedAt:new Date().toISOString(),admin,automatic:true});
      }
      if(action==='live-session'){
        const account=admin?{username:'Admin',name:'Admin'}:await sessionUser(env,req);
        if(!account)return json(env,req,401,{error:'Inicia sesión para ver en vivo'});
        if(!env.KRAVE_SMM)return json(env,req,503,{error:'Incidencias no configuradas'});
        let list=await listOrders(env);if(!admin)list=list.filter(o=>o.username===account.username);
        const wanted=String(input.orderId||'');
        const o=list.find(x=>x.id===wanted);
        if(!o)return json(env,req,404,{error:'Pedido no encontrado en tu cuenta'});
        const now=new Date().toISOString();
        let sessions=(await env.KRAVE_SMM.get('live-incident-sessions','json').catch(()=>[]))||[];
        sessions=sessions.filter(x=>Date.now()-Date.parse(x.at||0)<90000&&!(x.username===account.username&&x.orderId===o.id));
        sessions.unshift({username:admin?(o.username||'Admin'):account.username,viewer:admin?'Admin':account.username,orderId:o.id,orderCode:o.providerOrder?('#'+o.providerOrder):('#'+o.id),incidentId:String(input.incidentId||'')||null,at:now});
        await env.KRAVE_SMM.put('live-incident-sessions',JSON.stringify(sessions.slice(0,100)),{expirationTtl:3600});
        return json(env,req,200,{ok:true,at:now});
      }
      if(action==='incident-create'){
        const account=admin?{username:'Admin',name:'Admin'}:await sessionUser(env,req);
        if(!account)return json(env,req,401,{error:'Inicia sesión para crear una incidencia'});
        if(!env.KRAVE_SMM)return json(env,req,503,{error:'Incidencias no configuradas'});
        const type=String(input.type||'').trim();
        if(!MANUAL_INCIDENT_TYPES[type])return json(env,req,400,{error:'Elige el tipo de incidencia'});
        const description=brandText(String(input.description||'').replace(/\s+/g,' ').trim()).slice(0,600);
        if(description.length<10)return json(env,req,400,{error:'Cuéntanos un poco más: mínimo 10 caracteres'});
        let list=await listOrders(env);if(!admin)list=list.filter(o=>o.username===account.username);
        const wanted=String(input.orderId||input.id||'');
        const o=list.find(x=>x.id===wanted||String(x.providerOrder||'')===wanted.replace(/^#/,''));
        if(!o)return json(env,req,404,{error:'Pedido no encontrado en tu cuenta'});
        if(!o.providerOrder||o.ownService)return json(env,req,409,{error:'Este pedido aún no se puede reclamar por incidencia; Kravion lo sigue vigilando'});
        if(input.dryRun===true)return json(env,req,200,{ok:true,dryRun:true,preview:{orderId:o.id,orderCode:'#'+o.providerOrder,type,label:INCIDENT_LABELS[type],description,stateLabel:'📥 Recibida'},checkedAt:new Date().toISOString()});
        o.incidents=Array.isArray(o.incidents)?o.incidents:[];
        const existing=o.incidents.find(i=>i.type===type&&i.status!=='resolved');
        if(existing)return json(env,req,200,{ok:true,duplicate:true,incident:publicIncidents(o,admin).find(i=>i.id===existing.id),message:'Ya tienes esta incidencia abierta; Kravion ya la está siguiendo, no se duplicó.'});
        const hourAgo=Date.now()-3600000;
        const recentManual=(await listOrders(env)).filter(x=>admin||x.username===account.username).flatMap(x=>x.incidents||[]).filter(i=>i.source==='manual'&&Date.parse(i.createdAt||0)>hourAgo).length;
        if(recentManual>=5)return json(env,req,429,{error:'Ya enviaste varias incidencias en esta hora. Kravion ya las está siguiendo; espera un poco para crear otra.'});
        const now=new Date().toISOString();
        const inc={id:'INC-'+String(o.id||'').replace(/[^A-Z0-9]/gi,'').slice(-8)+'-'+type.toUpperCase()+'-'+Date.now().toString(36).toUpperCase(),type,source:'manual',status:'open',description,detail:description,actionLabel:'Reclamo recibido en KraveAI · Kravion lo envía y lo sigue',createdAt:now,updatedAt:now,createdBy:admin?'Admin':account.username};
        o.incidents.unshift(inc);o.incidents=o.incidents.slice(0,30);
        /* Reposición: si el servicio la permite se pide al instante; si no, queda en cola de reclamo. */
        if(type==='refill'&&o.serviceRefill){try{await requestAutoRefill(env,o,inc,'manual',0);}catch{}}
        await saveOrder(env,o,{index:false});
        await notifyOrder(env,o,'incident_created','📤 Incidencia recibida · KraveAI',`${INCIDENT_LABELS[type]} · ${incidentStateLabel(o,inc)}. Kravion lo sigue y te avisa aquí.`,'incident-created:'+inc.id);
        return json(env,req,200,{ok:true,incident:publicIncidents(o,admin).find(i=>i.id===inc.id),message:'Incidencia recibida en KraveAI. Kravion ya la está enviando y siguiendo.'});
      }
      if(action==='admin-retry-failed-order'){
        if(!admin)return json(env,req,401,{error:'Admin requerido'});
        if(input.confirm!==true)return json(env,req,400,{error:'Confirma el reenvío para cobrar los coins originales y enviar el pedido'});
        if(!env.KRAVE_SMM)return json(env,req,503,{error:'Pedidos no configurados'});
        try{return json(env,req,200,await adminRetryFailedOrder(env,input));}
        catch(e){return json(env,req,e.status||502,{error:brandText(e.message||'No se pudo reenviar'),...(e.orderRecord?{record:e.orderRecord}:{}),...(e.wallet?{wallet:e.wallet}:{}),...(e.providerBalanceUSD!=null?{providerBalanceUSD:e.providerBalanceUSD,estimatedCostUSD:e.estimatedCostUSD}:{}),...(e.coins!=null?{coins:e.coins,needed:e.needed,missing:e.missing}:{})});}
      }
      if(action==='orders'||action==='order-status'){
        const account=admin?{username:'Admin',name:'Admin'}:await sessionUser(env,req);
        if(!account)return json(env,req,401,{error:'Inicia sesión para ver tus pedidos'});
        if(!env.KRAVE_SMM)return json(env,req,503,{error:'Pedidos no configurados'});
        let list=await listOrders(env);
        if(!admin)list=list.filter(o=>o.username===account.username);
        list=await syncOwnServiceOrders(env,list);
        await retryPendingRefunds(env,list);
        if(action==='order-status'){
          const wanted=String(input.id||input.code||input.order||'');
          let o=list.find(x=>x.id===wanted||String(x.providerOrder||'')===wanted||x.paymentCode===wanted);
          if(!o)return json(env,req,404,{error:'Pedido no encontrado'});
          if(o.ownService)o=(await syncOwnServiceOrders(env,[o]))[0];else if(o.providerOrder)o=await refreshOrder(env,o);
          return json(env,req,200,{ok:true,order:publicOrder(o,admin),checkedAt:new Date().toISOString()});
        }
        if(admin&&ctx?.waitUntil)ctx.waitUntil(processOwnIgQueue(env).catch(()=>null));
        if(input.refresh!==false){
          /* v249: máximo 3 consultas en vivo por apertura; el monitor de
             fondo sigue rotando el resto cada minuto. Los objetos ya están
             en list, así que no se relee todo el historial otra vez. */
          const active=list.filter(o=>o.providerOrder&&!/completed|canceled|cancelled|refunded/i.test(o.providerStatus||o.status||'')&&(!o.lastCheckedAt||Date.now()-Date.parse(o.lastCheckedAt)>20000)).slice(0,4); /* v265: 4 en vivo */
          await Promise.all(active.map(o=>refreshOrder(env,o).catch(()=>o)));
          list.sort((a,b)=>orderActivityAt(b)-orderActivityAt(a));
        }
        const incidents=allPublicIncidents(list,admin);return json(env,req,200,{ok:true,orders:list.slice(0,100).map(o=>publicOrder(o,admin)),incidents,openIncidents:incidents.filter(i=>!i.closed).length,checkedAt:new Date().toISOString(),admin});
      }
      if (action === 'set-price') {
        if (!admin) return json(env, req, 401, { error:'Admin requerido' });
        if (!env.KRAVE_SMM) return json(env, req, 503, { error:'KraveAI no configurado' });
        const id = String(Number(input.service)); if (!(Number(id)>0)) return json(env, req, 400, { error:'Servicio inválido' });
        const p = await prices(env);
        if (input.price === null || input.price === '') delete p[id]; // vuelve al precio automático premium
        else { const price = input.priceCoins!=null ? coinsToMXN(input.priceCoins) : Number(input.price); if (!(price>0)) return json(env, req, 400, { error:'Precio inválido' });
          const prep = await preparedCatalog(env);
          const svc = prep.byId.get(Number(id)); if (!svc) return json(env, req, 400, { error:'Servicio no existe' });
          if (price < svc._minSafePrice) return json(env, req, 409, { error:`Precio bajo costo seguro: mínimo ${mxnToCoins(svc._minSafePrice).toLocaleString('es-MX')} coins / 1,000 ($${svc._minSafePrice.toFixed(2)} MXN) para no perder`, minSafePricePer1000:svc._minSafePrice, minSafeCoinsPer1000:mxnToCoins(svc._minSafePrice), autoPricePer1000:svc._autoPrice, autoPriceCoinsPer1000:mxnToCoins(svc._autoPrice) });
          p[id] = { price, priceCoins:mxnToCoins(price), currency:'MXN', enabled:input.enabled !== false, updatedAt:new Date().toISOString() }; }
        await env.KRAVE_SMM.put('sale-prices', JSON.stringify(p)); invalidateCatalog();
        return json(env, req, 200, { ok:true, service:Number(id), sale:p[id] || null });
      }
      if (action === 'balance') { if (!admin) return json(env, req, 401, { error:'Admin requerido' }); return json(env, req, 200, await provider(env,'balance')); }
      if (action === 'admin-reserve') { if (!admin) return json(env, req, 401, { error:'Admin requerido' }); return json(env, req, 200, await adminReserveStatus(env)); }
      if (action === 'reserve-hold') {
        const account=admin?{username:'Admin',name:'Admin'}:await sessionUser(env,req);
        if (!account) return json(env, req, 401, { error:'Inicia sesión con tu cuenta para pedir' });
        const prepH=await preparedCatalog(env);
        const rawParts=(Array.isArray(input.parts)?input.parts:[]).slice(0,10);
        if(!rawParts.length)return json(env,req,400,{error:'Faltan las partes del combo. No se descontó nada.'});
        const items=[];
        for(const rp of rawParts){const svcH=prepH.byId.get(Number(rp.service));const qtyH=Number(rp.quantity);
          if(!svcH||!Number.isInteger(qtyH)||qtyH<svcH.min||(svcH.max&&qtyH>svcH.max))return json(env,req,400,{error:'Una parte del combo ya no es válida. Recarga la app. No se descontó nada.'});
          items.push({svc:svcH,quantity:qtyH});}
        try{const {hold,check}=await reserveCreateHold(env,items,{username:account.username,ttlMs:15*60000,label:'Combo '+(input.network||'')+' '+(input.comboSize||'')});
          return json(env,req,200,{ok:true,holdId:hold.id,expiresAt:hold.expiresAt,...(admin?{estimatedCostUSD:check.totalCostUSD,balanceUSD:check.balanceUSD}:{})});}
        catch(e){return json(env,req,e.status||409,{error:e.message,reservePaused:!!e.reservePaused,...(admin?{estimatedCostUSD:e.estimatedCostUSD,providerBalanceUSD:e.providerBalanceUSD}:{})});}
      }
      if (action === 'add') {
        const account=admin?{username:'Admin',name:'Admin'}:await sessionUser(env,req);
        if (!account) return json(env, req, 401, { error:'Inicia sesión con tu cuenta para pedir' });
        if(Number(input.service)===OWN_IG_SERVICE_ID){
          if(!env.KRAVE_SMM)return json(env,req,503,{error:'KraveAI no configurado'});
          const requestId=String(input.requestId||'').slice(0,80);
          if(!admin&&!requestId)return json(env,req,400,{error:'Falta identificador del pedido'});
          if(requestId){const existing=(await listOrders(env)).find(o=>o.requestId===requestId&&o.username===account.username);if(existing){await syncOwnServiceOrders(env,[existing]);return json(env,req,200,{ok:true,order:existing.id,record:publicOrder(existing,admin),duplicate:true,coinsCharged:existing.coinsCharged||0,wallet:admin?null:publicWallet(await getWallet(env,account.username))});}}
          const lines=String(input.comments||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
          const quantity=Number(input.quantity);
          if(!Number.isInteger(quantity)||quantity<1||quantity>OWN_IG_MAX_COMMENTS||lines.length!==quantity)return json(env,req,400,{error:`Cuentas propias: escribe de 1 a ${OWN_IG_MAX_COMMENTS} comentarios, uno por línea, y que la cantidad coincida. Llevas ${lines.length}. No se descontó nada.`});
          if(new Set(lines.map(commentCoreKey)).size!==lines.length)return json(env,req,400,{error:'Hay comentarios repetidos: cada uno debe ser diferente. No se descontó nada.'});
          if(lines.some(x=>x.length>500)||lines.join('\n').length>50000)return json(env,req,400,{error:'Cada comentario puede tener máximo 500 caracteres. No se descontó nada.'});
          const rawLink=String(input.link||'').trim();
          const link=await resolveIgExactLink(rawLink),shortcode=igShortcode(link);
          if(!link||!shortcode)return json(env,req,400,{error:/instagram\.com\/share\//i.test(rawLink)?'Instagram no dejó resolver ese enlace compartido a la foto o reel exacto. Pega de nuevo el enlace de Compartir o el URL /p/ o /reel/. No se descontó nada.':'Pega el URL exacto de una foto o reel de Instagram. No se descontó nada.'});
          const selectedIds=[...new Set((Array.isArray(input.ownAccountIds)?input.ownAccountIds:[]).map(x=>String(x)).filter(Boolean))].slice(0,50);
          if(!selectedIds.length)return json(env,req,400,{error:'Selecciona al menos una cuenta propia activa. No se descontó nada.'});
          const beforeState=await loadOwnIg(env);
          const selected=selectedIds.map(id=>beforeState.accounts.find(a=>a.id===id));
          if(selected.some(a=>!a||!ownIgReady(a)))return json(env,req,409,{error:'Una cuenta seleccionada ya no está activa. Recarga la lista y elige una cuenta 🟢 ACTIVA. No se descontó nada.'});
          if(selected.some(a=>String(input.link||'').toLowerCase().includes('/'+a.username+'/')))return json(env,req,400,{error:'Una cuenta propia no puede comentar su propia foto. Elige otra cuenta o otro enlace. No se descontó nada.'});
          const amountCoins=quantity*OWN_IG_PRICE_COINS,amountMXN=coinsToMXN(amountCoins);
          let record={id:orderId(),requestId:requestId||null,username:account.username,accountName:account.name||account.username,service:OWN_IG_SERVICE_ID,serviceName:'Instagram Comentarios · Cuentas propias',network:'instagram',type:'comments',link,shortcode,quantity,customComments:quantity,ownService:true,ownAccountIds:selectedIds,ownUsernames:selected.map(a=>a.username),amountMXN,amountCoins,coinScaleVersion:COIN_SCALE_VERSION,coinsCharged:admin?0:amountCoins,coinsRefunded:0,paymentStatus:admin?'admin_direct':'coins_paid',status:'queued',providerStatus:'En cola · cuentas propias',providerOrder:null,delivered:0,remains:quantity,createdAt:new Date().toISOString()};
          let debit=null;
          if(!admin){
            const before=await getWallet(env,account.username);
            if(before.balanceCents<coinCents(amountCoins))return json(env,req,409,{error:`Coins insuficientes: tienes ${centsCoins(before.balanceCents)} y necesitas ${amountCoins}. Recarga ${Math.round((amountCoins-centsCoins(before.balanceCents))*100)/100} coins. No se creó ningún pedido.`,coins:centsCoins(before.balanceCents),needed:amountCoins,missing:Math.round((amountCoins-centsCoins(before.balanceCents))*100)/100});
            try{debit=await walletMove(env,account.username,-coinCents(amountCoins),'order',`Pedido ${record.id} · Comentarios cuentas propias`,'order:'+requestId);}
            catch(e){return json(env,req,e.status||409,{error:e.message,coins:e.coins??null,needed:e.needed??amountCoins,missing:e.missing??null});}
            if(debit.duplicate)return json(env,req,409,{error:'Este pedido ya se está procesando. Revisa Pedidos.',wallet:publicWallet(debit.wallet)});
            record.walletBalanceAfter=centsCoins(debit.wallet.balanceCents);record.level=walletLevel(debit.wallet);record.levelRank=record.level.rank;
          }
          try{
            record=await saveOrder(env,record);
            const queued=await ownIgSerial(async()=>{
              const{accounts,tasks}=await loadOwnIg(env);
              const chosen=selectedIds.map(id=>accounts.find(a=>a.id===id));
              if(chosen.some(a=>!a||!ownIgReady(a)))throw Object.assign(new Error('Una cuenta seleccionada dejó de estar activa antes de encolar'),{status:409});
              const seqByAccount=new Map(),created=[],snapshotTasks=[...tasks],baseByAccount=new Map(chosen.map(a=>[a.id,ownIgServiceBase(a,snapshotTasks)]));
              lines.forEach((comment,i)=>{
                const a=chosen[i%chosen.length],seq=seqByAccount.get(a.id)||0;seqByAccount.set(a.id,seq+1);
                const task={id:crypto.randomUUID(),accountId:a.id,username:a.username,link,shortcode,comment,status:'queued',processor:a.mode==='muse'?'muse':'session',source:'own_service',orderId:record.id,client:account.username,createdAt:new Date().toISOString(),completedAt:null,nextAttemptAt:ownIgServiceNextAt(a,snapshotTasks,seq,baseByAccount.get(a.id)),error:null};
                tasks.push(task);created.push(task);
              });
              await saveOwnIg(env,accounts,tasks);
              return created;
            });
            const allocation=selected.map(a=>({id:a.id,username:a.username,count:queued.filter(t=>t.accountId===a.id).length})).filter(x=>x.count>0);
            record.ownAccounts=allocation;record.ownTaskIds=queued.map(t=>t.id);
            record.ownTasks={done:0,failed:0,queued:queued.length,nextAttemptAt:queued.map(t=>t.nextAttemptAt).sort()[0]||null};
            record=await saveOrder(env,record);await notifyOrder(env,record,'order_created','📦 Pedido en cola',`Comentarios cuentas propias · ${quantity} · @${account.username}`,'order-created:'+record.id);
            return json(env,req,200,{ok:true,order:record.id,record:publicOrder(record,admin),service:OWN_IG_SERVICE_ID,quantity,saleTotalCoins:amountCoins,...(admin?{saleTotalMXN:amountMXN}:{}),coinsCharged:record.coinsCharged||0,queued:queued.length,accounts:allocation,nextAttemptAt:record.ownTasks.nextAttemptAt,wallet:admin?null:publicWallet(await getWallet(env,account.username))});
          }catch(e){
            record.status='send_failed';record.providerStatus='No se envió';record.lastError=isInternalErrorText(e.message)?null:brandText(e.message||'No se pudo encolar');
            let refunded=false;
            if(debit){try{await refundOrderCoins(env,record,coinCents(record.coinsCharged),'Reembolso automático: no se pudo encolar en cuentas propias','refund:'+record.id);refunded=coinCents(record.coinsRefunded)>=coinCents(record.coinsCharged);}catch{record.status='refund_pending';record.paymentStatus='refund_pending';}}
            await saveOrder(env,record).catch(()=>{});
            throw Object.assign(new Error('No se encoló: '+(e.message||'error')+(debit?(refunded?` · Se te regresaron ${record.coinsCharged} coins.`:' · Tus coins quedaron en reembolso automático, revisa Pedidos.'):'')),{status:e.status||502,orderRecord:publicOrder(record,admin),wallet:debit?publicWallet(await getWallet(env,account.username)):null});
          }
        }
        const prep = await preparedCatalog(env), svc = prep.byId.get(Number(input.service));
        if (!svc) return json(env, req, 400, { error:'Servicio no existe en catálogo sincronizado' });
        const sale = effectivePrice(svc, prep.prices);
        if (!sale.enabled || !(sale.price>0)) return json(env, req, 409, { error:'Precio a consultar' });
        if (sale.price < svc._minSafePrice) return json(env, req, 409, { error:'Precio bajo costo seguro: no se ordena para no perder' });
        let customLines; try { customLines = parseCustomComments(svc, input); } catch(e) { return json(env, req, e.status || 400, { error:e.message }); }
        const quantity = customLines ? customLines.length : Number(input.quantity), link = String(input.link||'').trim();
        if (!Number.isInteger(quantity) || quantity < svc.min || (svc.max && quantity > svc.max)) return json(env, req, 400, { error:`Cantidad debe estar entre ${svc.min} y ${svc.max}. No se descontó nada.` });
        let u; try { u = new URL(validateNetworkLink(svc,link).url); } catch(e) { return json(env, req, e.status||400, { error:e.message }); }
        const extra = { service:String(svc.id), link:u.toString(), quantity:String(quantity) };
        if (customLines) extra.comments = customLines.join('\n');
        if (input.runs && svc.dripfeed) { extra.runs=String(Math.max(1,Number(input.runs))); extra.interval=String(Math.max(1,Number(input.interval||60))); }
        const requestId=String(input.requestId||'').slice(0,80);
        if(!admin&&!requestId)return json(env,req,400,{error:'Falta identificador del pedido'});
        if(requestId&&env.KRAVE_SMM){const existing=(await listOrders(env)).find(o=>o.requestId===requestId&&o.username===account.username);if(existing){await retryPendingRefunds(env,[existing]);return json(env,req,200,{ok:true,order:existing.providerOrder,record:publicOrder(existing,admin),duplicate:true,wallet:admin?null:publicWallet(await getWallet(env,account.username))});}}
        /* Combo foto/video (solo Instagram, tipos del combo, link de foto/reel):
           tamaños normales con piso rentable por parte; Pequeño (5,000 me gusta base)
           precio fijo exacto 5,000 coins = $500 MXN en foto o video, con
           reparto interno validado aquí (suma 5,000 con todo activado) y
           cantidades exactas del tamaño, para que el cargo no se pueda
           manipular desde el cliente. Cada parte queda sobre costo. */
        const comboDef=COMBO_DEFS[svc.network];
        const comboSizeOk=!!comboDef&&comboDef.sizes.includes(Number(input.comboSize));
        const comboQtyOk=comboSizeOk&&quantity===comboExpectedQty(svc.network,svc.type,Number(input.comboSize),svc);
        const comboEligible=input.combo===true&&comboSizeOk&&comboQtyOk&&comboDef.ratios[svc.type]!=null&&comboServiceOk(svc)&&comboLinkOk(svc.network,svc.type,link);
        if(input.combo===true&&!comboEligible)return json(env,req,400,{error:'Esa parte no aplica para el combo de '+(NETWORK_ES[svc.network]||svc.network)+' con ese link o tamaño. Recarga la app e inténtalo otra vez. No se descontó nada.'});
        const comboIsPhoto=/instagram\.com\/p\//i.test(link);
        const comboSmallQty={likes:5000,views:100000,comments:100,saves:1000,shares:1000};
        const comboSmallCoins=comboIsPhoto?COMBO_SMALL_COINS.foto:COMBO_SMALL_COINS.video;
        const comboFixedSmall=comboEligible&&svc.network==='instagram'&&Number(input.comboSize)===5000&&comboSmallCoins[svc.type]!=null&&quantity===comboSmallQty[svc.type];
        if(comboEligible&&svc.network==='instagram'&&Number(input.comboSize)===5000&&!comboFixedSmall)return json(env,req,400,{error:'El Servicio Premium Artista Pequeño tiene cantidades fijas. Recarga la app e inténtalo otra vez. No se descontó nada.'});
        const comboHalf=comboEligible&&!comboFixedSmall;
        const runs=input.runs&&svc.dripfeed?Math.max(1,Math.floor(Number(input.runs)||1)):1;
        if(comboEligible&&runs>1)return json(env,req,400,{error:'El combo no acepta repeticiones dripfeed. No se descontó nada.'});
        const fullMXN=Math.ceil(orderAmountMXN(svc,sale.price,quantity)*runs*100-1e-9)/100;
        const comboChargeMXN=comboHalf?Math.ceil(comboChargeMXNPer1000({...svc,_effPrice:sale.price})*quantity/1000*100-1e-9)/100:fullMXN;
        const amountMXN=comboFixedSmall?coinsToMXN(comboSmallCoins[svc.type]):comboChargeMXN,amountCoins=comboFixedSmall?comboSmallCoins[svc.type]:mxnToCoins(amountMXN);
        const comboDiscountLabel=comboFixedSmall?'precio fijo 5,000 coins':comboHalf?(amountCoins<mxnToCoins(fullMXN)?'-'+Math.max(1,Math.round((1-amountMXN/fullMXN)*100))+'%':'precio combo rentable'):null;
        if(amountMXN+1e-9<svc._minSafePrice*quantity*runs/1000)return json(env,req,409,{error:'Ese pedido ya no deja la ganancia mínima: no se ordenó para no perder. No se descontó nada.'});
        let record={id:orderId(),requestId:requestId||null,username:account.username,accountName:account.name||account.username,service:svc.id,serviceName:brandText(svc.name),network:svc.network,type:svc.type,link:u.toString(),quantity,...(customLines?{customComments:customLines.length,commentsText:customLines.join('\n')}:{}) ,amountMXN,amountCoins,...(comboEligible?{combo:true,comboSize:Number(input.comboSize)||null,comboDiscount:comboDiscountLabel,fullAmountCoins:mxnToCoins(fullMXN)}:{}),serviceRefill:!!svc.refill,serviceCancel:!!svc.cancel,expectedStartHours:svc._stats?.startHours??null,speedPerDay:svc._stats?.speedMax??null,coinScaleVersion:COIN_SCALE_VERSION,...(runs>1?{runs,interval:Math.max(1,Number(input.interval||60))}:{}),coinsCharged:admin?0:amountCoins,coinsRefunded:0,paymentStatus:admin?'admin_direct':'coins_paid',status:'sending',providerStatus:null,providerOrder:null,createdAt:new Date().toISOString()};
        let debit=null,guardAdd=null;
        try{guardAdd=await reserveCheck(env,[{svc,quantity,runs:input.runs}],{username:account.username,adminView:admin,holdId:input.reserveHoldId||null,label:(comboEligible?'Combo ':'Pedido ')+'#'+svc.id});}
        catch(e){return json(env,req,e.status||409,{error:e.message,reservePaused:!!e.reservePaused,...(admin?{estimatedCostUSD:e.estimatedCostUSD,providerBalanceUSD:e.providerBalanceUSD,availableUSD:e.availableUSD}:{})});}
        if(!admin){
          /* ESTRICTO: saldo menor que el cargo = no se guarda pedido, no se
             descuenta nada y nunca se llama a crear el pedido. */
          if(!(amountCoins>0))return json(env,req,409,{error:'Cargo en coins inválido: no se creó el pedido'});
          const before=await getWallet(env,account.username);
          if(before.balanceCents<coinCents(amountCoins))return json(env,req,409,{error:`Coins insuficientes: tienes ${centsCoins(before.balanceCents)} y necesitas ${amountCoins}. Recarga ${Math.round((amountCoins-centsCoins(before.balanceCents))*100)/100} coins. No se creó ningún pedido.`,coins:centsCoins(before.balanceCents),needed:amountCoins,missing:Math.round((amountCoins-centsCoins(before.balanceCents))*100)/100});
          try{debit=await walletMove(env,account.username,-coinCents(amountCoins),'order',`Pedido ${record.id} · ${svc.name}`,'order:'+requestId);}
          catch(e){return json(env,req,e.status||409,{error:e.message,coins:e.coins??null,needed:e.needed??amountCoins,missing:e.missing??null});}
          if(debit.duplicate)return json(env,req,409,{error:'Este pedido ya se está procesando. Revisa Pedidos.',wallet:publicWallet(debit.wallet)});
          record.walletBalanceAfter=centsCoins(debit.wallet.balanceCents);record.level=walletLevel(debit.wallet);record.levelRank=record.level.rank;
        }
        try{record=await saveOrder(env,record);}
        catch(e){
          if(debit){try{await refundOrderCoins(env,record,coinCents(amountCoins),'Reembolso automático: no se pudo registrar el pedido','refund:'+record.id);}catch{record.status='refund_pending';await saveOrder(env,record).catch(()=>{});}}
          throw e;
        }
        let sent;
        try{
          sent=await provider(env,'add',extra);
          if(!sent.order)throw Object.assign(new Error('KraveAI no devolvió número de pedido'),{status:502});
          reserveSpendCached(guardAdd.totalCostUSD);await reserveConsumeHold(env,input.reserveHoldId,svc.id,quantity);
        }catch(e){
          record.status='send_failed';record.lastError=isInternalErrorText(e.message)?null:brandText(e.message||'No se pudo enviar con KraveAI');
          let refunded=false;
          if(debit){
            try{await refundOrderCoins(env,record,coinCents(record.coinsCharged),'Reembolso automático: KraveAI no aceptó el pedido','refund:'+record.id);refunded=coinCents(record.coinsRefunded)>=coinCents(record.coinsCharged);}
            catch{record.status='refund_pending';record.paymentStatus='refund_pending';}
          }
          await saveOrder(env,record).catch(()=>{});
          throw Object.assign(new Error('No se envió con KraveAI: '+(e.message||'error de KraveAI')+(debit?(refunded?` · Se te regresaron ${record.coinsCharged} coins.`:' · Tus coins quedaron en reembolso automático, revisa Pedidos.'):'')),{status:e.status||502,orderRecord:publicOrder(record,admin),wallet:debit?publicWallet(await getWallet(env,account.username)):null});
        }
        /* KraveAI ya aceptó: desde aquí jamás se reembolsa por un fallo local
           de guardado/consulta, porque el pedido sí existe. */
        record.providerOrder=sent.order;record.orderedAt=new Date().toISOString();record.status='Pending';record.providerStatus='Pending';record.lastError=null;
        try{record=await saveOrder(env,record);record=await refreshOrder(env,record);}
        catch{await saveOrder(env,record).catch(()=>{});}
        await notifyOrder(env,record,'order_created','📦 Pedido enviado',`${brandText(record.serviceName||svc.name||'Pedido KraveAI')} · ${Number(quantity||record.quantity||0).toLocaleString('es-MX')} · @${record.username||account.username}`,'order-created:'+record.id);
        scheduleOwnIgAutoComment(env,ctx,record); /* cuenta propia comenta sola la foto del pedido */
        return json(env, req, 200, { ok:true, order:sent.order, record:publicOrder(record,admin), service:svc.id, quantity, saleTotalCoins:record.amountCoins, ...(admin?{saleTotalMXN:record.amountMXN}:{}), coinsCharged:record.coinsCharged||0, wallet:admin?null:publicWallet(await getWallet(env,account.username)) });
      }
      if(action==='autoboost-queue'||action==='autoboost-ingest'){
        /* Cola de verificación desde la VM de Muse: la VM lee Instagram en
           vivo (otra salida a internet) y entrega aquí el resultado con la
           llave interna. Baseline/detección: misma lógica, sin cobrar viejas. */
        const okKey=env.KRAVE_INGEST_TOKEN&&await timingSafe(String(req.headers.get('x-krave-ingest')||'').trim(),String(env.KRAVE_INGEST_TOKEN).trim());
        if(!okKey)return json(env,req,401,{error:'No autorizado'});
        if(!env.KRAVE_SMM)return json(env,req,503,{error:'KraveAI no configurado'});
        if(action==='autoboost-queue'){
          const idx=await env.KRAVE_SMM.get('autoboost-index','json').catch(()=>[])||[];
          const queue=[];
          for(const u of idx.slice(0,50)){
            const c=await abLoad(env,u).catch(()=>null);
            if(!c||!c.active||c.paused)continue;
            queue.push({username:c.username,igUsername:c.igUsername,igProfileUrl:c.igProfileUrl||('https://www.instagram.com/'+c.igUsername+'/'),baselineDone:!!c.baselineDone,
              validationStatus:c.validationStatus||'pending',checkStatus:c.checkStatus||'pending',
              consecutiveFailures:c.consecutiveFailures||0,
              manualPending:!!c.manualPending,manualStatus:c.manualStatus||null,
              manualRequestedAt:c.manualRequestedAt||null,
              lastCheckAt:c.lastCheckAt||null,lastSuccessfulCheckAt:c.lastSuccessfulCheckAt||null,
              lastSeenShortcode:c.lastSeenShortcode||null,seenCount:(c.seenIds||[]).length});
          }
          return json(env,req,200,{ok:true,queue,total:queue.length,at:new Date().toISOString()});
        }
        const cfg=await abLoad(env,normUsername(input.username));
        if(!cfg)return json(env,req,404,{error:'AutoBoost no está configurado para esa cuenta'});
        if(!cfg.active||cfg.paused)return json(env,req,200,{ok:true,skipped:'pausado',username:cfg.username});
        const info=abSanitizeVmInfo(cfg,input.info);
        if(!info)return json(env,req,400,{error:'Lectura inválida o @usuario no coincide con el configurado'});
        const res=await abCheckConfig(env,cfg,{force:true,infoOverride:info});
        return json(env,req,200,{ok:true,username:cfg.username,igUsername:cfg.igUsername,
          validation:res.cfg.validationStatus,checkStatus:res.cfg.checkStatus,
          baseline:!!res.baseline,fresh:res.fresh||0,read:res.read!==false,
          manualPending:!!res.cfg.manualPending,manualOutcome:res.manualOutcome||null,
          manualMessage:res.manualMessage||null,
          baselineDone:!!res.cfg.baselineDone,lastCheckAt:res.cfg.lastCheckAt,
          lastSuccessfulCheckAt:res.cfg.lastSuccessfulCheckAt||null,
          lastSeenShortcode:res.cfg.lastSeenShortcode||null,source:info.source});
      }
      if(action.startsWith('autoboost-')){
        const account=admin?{username:'Admin',name:'Admin'}:await sessionUser(env,req);
        if(!account)return json(env,req,401,{error:'Inicia sesión para usar Kravion AutoBoost'});
        if(!env.KRAVE_SMM)return json(env,req,503,{error:'KraveAI no configurado'});
        if(action==='autoboost-get'){
          if(admin){
            const idx=await env.KRAVE_SMM.get('autoboost-index','json').catch(()=>[])||[];
            const names=(Array.isArray(idx)?idx:[]).slice(0,50);
            const rows=await storeGetManyAll(env,[...names.map(u=>'autoboost:'+u),...names.map(u=>'autoboost-reports:'+u)]);
            const all=[];
            for(const u of names){const c=rows.get('autoboost:'+u);if(c)all.push(abPublicCfg(c,rows.get('autoboost-reports:'+u)||[],null));}
            return json(env,req,200,{ok:true,admin:true,configs:all});
          }
          const cfg=await abLoad(env,account.username);
          const reports=cfg?await abReports(env,account.username):[];
          const w=await getWallet(env,account.username);
          const plans={};
          for(const size of AB_SIZES){plans[size]={foto:await abComboPlan(env,size,'foto'),video:await abComboPlan(env,size,'video')};}
          return json(env,req,200,{ok:true,config:abPublicCfg(cfg,reports,centsCoins(w.balanceCents)),plans,
            recommendation:abRecommendation(reports),walletCoins:centsCoins(w.balanceCents)});
        }
        if(action==='autoboost-validate'){
          const parsedIg=parseIgProfileInput(input.igProfileUrl||input.igUsername);
          if(!parsedIg)
            return json(env,req,200,{ok:true,validation:{username:'',igProfileUrl:'',status:'invalid',exists:false,private:false,
             message:'⚠️ Pega el link de tu perfil de Instagram (instagram.com/tuusuario) o escribe @tuusuario.'}});
          const raw=parsedIg.username;
          const info=await igProfileStatusKnown(env,raw);
          const message=info.exists&&info.status==='pending'&&!info.known?`✓ @${info.username} detectado en vivo · ⏳ Instagram aún no deja leer sus publicaciones; al publicar toca Ya publiqué`
            :info.known&&info.exists?`✓ @${info.username} detectado${info.private===false?' · cuenta pública conocida en KraveAI':info.private===true?' · cuenta conocida en KraveAI (última lectura: privada)':' · cuenta conocida en KraveAI'} · ⏳ Instagram bloqueó la lectura ahora; al publicar toca Ya publiqué`
            :info.status==='public'?`✓ @${info.username} detectado · cuenta pública`
            :info.status==='private'?'⚠️ Esta cuenta es privada, no se puede monitorear'
            :info.status==='not_found'?'❌ Usuario no encontrado'
            :'⏳ Pendiente: Instagram bloqueó la lectura ahora. Puedes activar; al publicar toca Ya publiqué y Kravion reintenta.';
          return json(env,req,200,{ok:true,validation:{username:info.username,igProfileUrl:parsedIg.url,status:info.status,
            exists:info.exists,private:info.private,followers:info.followers??null,
            following:info.following??null,mediaCount:info.mediaCount??null,
            fullName:info.fullName||'',pic:info.pic||'',known:!!info.known,pendingRead:!!info.pendingRead,
            latestShortcode:info.posts?.[0]?.shortcode||null,
            latestKind:info.posts?.[0]?.kind||null,message}});
        }
        if(admin)return json(env,req,400,{error:'AutoBoost se activa desde la cuenta del cliente'});
        if(action==='autoboost-save'){
          const prev=await abLoad(env,account.username);
          const cfg=abValidateConfig(input,account.username,account.name,prev);
          const validation=await igProfileStatusKnown(env,cfg.igUsername);
          if(validation.status==='private'||validation.status==='not_found'){
            return json(env,req,400,{error:validation.status==='private'
              ?'⚠️ Esta cuenta es privada, no se puede monitorear. Hazla pública y vuelve a activar.'
              :'❌ Usuario no encontrado en Instagram. Revisa el link o el @usuario.',
             validation:{username:validation.username,igProfileUrl:cfg.igProfileUrl,status:validation.status,exists:validation.exists,
              private:validation.private,followers:validation.followers??null,mediaCount:validation.mediaCount??null}});
          }
          cfg.validationStatus=validation.status;cfg.validationAt=new Date().toISOString();
          cfg.checkStatus=validation.status==='public'?'monitoring':'pending';
          if(validation.exists){cfg.followers=validation.followers??cfg.followers;
            cfg.following=validation.following??cfg.following;cfg.mediaCount=validation.mediaCount??cfg.mediaCount;
            cfg.fullName=validation.fullName||cfg.fullName;cfg.profilePic=validation.pic||cfg.profilePic;}
          await abSave(env,cfg);
          const res=await abCheckConfig(env,cfg,{force:true,infoOverride:validation}).catch(()=>null);
          const reports=await abReports(env,account.username);
          const w=await getWallet(env,account.username);
          return json(env,req,200,{ok:true,config:abPublicCfg(res?.cfg||cfg,reports,centsCoins(w.balanceCents)),
            baseline:!!res?.baseline,read:res?res.read!==false:null});
        }
        if(action==='autoboost-pause'){
          const cfg=await abLoad(env,account.username);
          if(!cfg)return json(env,req,404,{error:'AutoBoost no está configurado'});
          if(input.off){cfg.active=false;cfg.paused=false;}else{cfg.paused=!cfg.paused;if(!cfg.paused)cfg.active=true;}
          cfg.updatedAt=new Date().toISOString();await abSave(env,cfg);
          const reports=await abReports(env,account.username);
          const w=await getWallet(env,account.username);
          return json(env,req,200,{ok:true,config:abPublicCfg(cfg,reports,centsCoins(w.balanceCents))});
        }
        if(action==='autoboost-manual'){
          const cfg=await abLoad(env,account.username);
          if(!cfg)return json(env,req,404,{error:'AutoBoost no está configurado'});
          if(!cfg.active||cfg.paused)return json(env,req,400,{error:'AutoBoost está pausado o apagado. Reanúdalo para usar Ya publiqué.'});
          const nowMs=Date.now();
          const lastManual=cfg.manualLastAt?Date.parse(cfg.manualLastAt):0;
          const reports0=await abReports(env,account.username);
          const w0=await getWallet(env,account.username);
          if(lastManual&&nowMs-lastManual<60000){
            return json(env,req,200,{ok:true,config:abPublicCfg(cfg,reports0,centsCoins(w0.balanceCents)),
              fresh:0,read:null,manualPending:!!cfg.manualPending,
              message:cfg.manualPending?'📣 Ya publiqué ya está pendiente: Instagram bloqueó la lectura y Kravion reintenta solo. No toques de nuevo todavía.'
               :'⏳ Espera un minuto entre verificaciones manuales para no provocar más bloqueo de Instagram.',
              recommendation:abRecommendation(reports0)});
          }
          const wasManualPending=!!cfg.manualPending;
          cfg.manualPending=true;cfg.manualStatus='verificando';
          cfg.manualRequestedAt=wasManualPending&&cfg.manualRequestedAt?cfg.manualRequestedAt:new Date(nowMs).toISOString();
          cfg.manualLastAt=new Date(nowMs).toISOString();cfg.updatedAt=new Date(nowMs).toISOString();
          await abSave(env,cfg);
          const res=await abCheckConfig(env,cfg,{force:true,manual:true});
          const w=await getWallet(env,account.username);
          return json(env,req,200,{ok:true,config:abPublicCfg(res.cfg,res.reports,centsCoins(w.balanceCents)),
            fresh:res.fresh||0,read:res.read!==false,manualPending:!!res.cfg.manualPending,
            manualOutcome:res.manualOutcome||null,
            message:res.manualMessage||'📣 Verificación registrada. Kravion sigue revisando.',
            recommendation:abRecommendation(res.reports)});
        }
        if(action==='autoboost-check'){
          const cfg=await abLoad(env,account.username);
          if(!cfg)return json(env,req,404,{error:'AutoBoost no está configurado'});
          const lastCheck=cfg.lastCheckAt?Date.parse(cfg.lastCheckAt):0;
          if(lastCheck&&Date.now()-lastCheck<60000&&!cfg.manualPending){
            const reports=await abReports(env,account.username);
            const w=await getWallet(env,account.username);
            return json(env,req,200,{ok:true,config:abPublicCfg(cfg,reports,centsCoins(w.balanceCents)),
              fresh:0,read:null,message:'⏳ Revisión reciente. Espera un minuto para no provocar más bloqueo de Instagram; si acabas de publicar, toca Ya publiqué.',
              recommendation:abRecommendation(reports)});
          }
          const res=await abCheckConfig(env,cfg,{force:true});
          const w=await getWallet(env,account.username);
          return json(env,req,200,{ok:true,config:abPublicCfg(res.cfg,res.reports,centsCoins(w.balanceCents)),
            fresh:res.fresh||0,read:res.read!==false,manualPending:!!res.cfg.manualPending,
            message:res.manualMessage||null,recommendation:abRecommendation(res.reports)});
        }
        return json(env,req,400,{error:'Acción AutoBoost no permitida'});
      }
      if (action === 'status') { const account=admin?{username:'Admin'}:await sessionUser(env,req); if(!account)return json(env,req,401,{error:'Inicia sesión'}); const wanted=String(input.order||input.id||''); const known=env.KRAVE_SMM?(await listOrders(env)).find(o=>o.id===wanted||String(o.providerOrder||'')===wanted):null; if(known&&!admin&&known.username!==account.username)return json(env,req,404,{error:'Pedido no encontrado'}); if(known?.providerOrder){const refreshed=await refreshOrder(env,known);return json(env,req,200,{ok:true,order:publicOrder(refreshed,admin)});} if(!admin)return json(env,req,404,{error:'Pedido no encontrado'}); return json(env, req, 200, await provider(env,'status',{order:wanted})); }
      return json(env, req, 400, { error:'Acción no permitida' });
    } catch (e) { return json(env, req, e.status || 502, { error:brandText(e.message || 'Error de KraveAI'), ...(e.orderRecord?{order:e.orderRecord}:{}), ...(e.coins!=null?{coins:e.coins,needed:e.needed,missing:e.missing}:{}) }); }
  }
};
