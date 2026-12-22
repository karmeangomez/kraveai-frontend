// Clientes IG reales: función programada cada 30 min (netlify.toml).
// Guarda el snapshot en Netlify Blobs; GET lo sirve y refresca si está viejo.
// Sin inventar: si Instagram limita, conserva el último dato real.
const USERS = ['cadillacf1','manuelturizo','pesopluma','aaronmercury','televisa.presenta','joscanela','jimenagallegotv','elmalilla_','mariobautista','aldotdenigris','sonymusiclatin','lacasafamososmx','oscar_maydonn','omarcamacho____','diegodeericemx','victor_mendivil_'];
const json = (statusCode, body) => ({ statusCode, headers: { 'Content-Type':'application/json', 'Cache-Control':'no-store' }, body: JSON.stringify(body) });
const igUnescape = v => { try { return JSON.parse('"' + String(v).replace(/"/g,'\\"') + '"'); } catch { return String(v||''); } };
const igNum = (h,k) => { const m=h.match(new RegExp('"'+k+'":(\\d+)')); return m?Number(m[1]):null; };
const igStr = (h,k) => { const m=h.match(new RegExp('"'+k+'":"((?:[^"\\\\]|\\\\.)*)"')); return m?igUnescape(m[1]):''; };
function igCompact(v){ if(!v) return null; const m=String(v).replace(/,/g,'').match(/^([\d.]+)([KM])?$/i); return m?Math.round(parseFloat(m[1])*(m[2]?(m[2].toUpperCase()==='M'?1e6:1e3):1)):null; }
async function igFromHtml(u){
  const r = await fetch('https://www.instagram.com/'+encodeURIComponent(u)+'/', { headers:{ 'User-Agent':'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Accept':'text/html', 'Accept-Language':'en-US,en;q=0.9' } }).catch(()=>null);
  if(!r||!r.ok) return null;
  const html = await r.text().catch(()=>'');
  const followers = igNum(html,'follower_count');
  const meta = html.match(/content="([\d.,]+[KM]?)\s+(?:Followers|seguidores),\s+([\d.,]+[KM]?)\s+(?:Following|seguidos),\s+([\d.,]+[KM]?)\s+(?:Posts|publicaciones)/);
  if(followers==null && !meta) return null;
  const og = html.match(/property="og:image" content="([^"]+)"/);
  return { username:u, full_name:igStr(html,'full_name'),
    follower_count: followers!=null?followers:igCompact(meta[1]),
    following_count: igNum(html,'following_count') ?? (meta?igCompact(meta[2]):null),
    media_count: igNum(html,'media_count') ?? (meta?igCompact(meta[3]):null),
    biography: igStr(html,'biography'), is_verified:/"is_verified":true/.test(html), is_private:/"is_private":true/.test(html),
    profile_pic_url: igStr(html,'profile_pic_url') || (og?og[1].replace(/&amp;/g,'&'):''),
    updatedAt:new Date().toISOString(), source:'instagram-html-netlify' };
}
async function store(){ const { getStore } = await import('@netlify/blobs'); return getStore('krave-clients'); }
async function refresh(prev){
  const usuarios = { ...((prev&&prev.usuarios)||{}) };
  let updated=0, i=0;
  async function worker(){ while(i<USERS.length){ const u=USERS[i++]; const info=await igFromHtml(u); if(info&&info.follower_count!=null){ usuarios[u]=info; updated++; } } }
  await Promise.all(Array.from({length:3},worker));
  return { usuarios, total:USERS.length, updated, updatedAt:new Date().toISOString(), source:'netlify-scheduled' };
}
exports.handler = async (event) => {
  let prev=null;
  try { prev = await (await store()).get('snapshot',{type:'json'}); } catch {}
  const age = prev&&prev.updatedAt ? Date.now()-new Date(prev.updatedAt).getTime() : Infinity;
  const scheduled = !event || !event.httpMethod || event.httpMethod==='POST';
  if (scheduled || age > 25*60*1000) {
    const snap = await refresh(prev);
    if (snap.updated>0) { try { await (await store()).setJSON('snapshot',snap); } catch {} return json(200,snap); }
    if (prev) return json(200,{...prev,note:'Instagram limitó; último dato real'});
    return json(200,snap);
  }
  return json(200,prev);
};
