// Actualiza clients-snapshot.json con datos públicos reales de Instagram.
// Lo ejecuta la tarea automática de Muse cada 30 min y entrega la lista
// directo al servidor de KraveAI (sin GitHub, sin aprobaciones).
// Sin inventar: si una cuenta falla, conserva su último dato real del snapshot.
import { readFile } from 'node:fs/promises';

const USERS = ['cadillacf1','manuelturizo','pesopluma','aaronmercury','televisa.presenta','joscanela','jimenagallegotv','elmalilla_','mariobautista','aldotdenigris','sonymusiclatin','lacasafamososmx','oscar_maydonn','omarcamacho____','diegodeericemx','victor_mendivil_'];
const OUT = new URL('../clients-snapshot.json', import.meta.url);

const igUnescape = v => { try { return JSON.parse('"' + String(v).replace(/"/g, '\\"') + '"'); } catch { return String(v || ''); } };
const igNum = (html, key) => { const m = html.match(new RegExp('"' + key + '":(\\d+)')); return m ? Number(m[1]) : null; };
const igStr = (html, key) => { const m = html.match(new RegExp('"' + key + '":"((?:[^"\\\\]|\\\\.)*)"')); return m ? igUnescape(m[1]) : ''; };
function igCompact(v){ if(!v) return null; const m=String(v).replace(/,/g,'').match(/^([\d.]+)([KM])?$/i); if(!m) return null; return Math.round(parseFloat(m[1])*(m[2]?(m[2].toUpperCase()==='M'?1e6:1e3):1)); }

async function igFromHtml(u){
  const r = await fetch('https://www.instagram.com/' + encodeURIComponent(u) + '/', {
    headers: { 'User-Agent':'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Accept':'text/html', 'Accept-Language':'en-US,en;q=0.9' }
  }).catch(() => null);
  if (!r || !r.ok) return null;
  const html = await r.text().catch(() => '');
  const followers = igNum(html, 'follower_count');
  const meta = html.match(/content="([\d.,]+[KM]?)\s+(?:Followers|seguidores),\s+([\d.,]+[KM]?)\s+(?:Following|seguidos),\s+([\d.,]+[KM]?)\s+(?:Posts|publicaciones)/);
  if (followers == null && !meta) return null;
  const ogImg = html.match(/property="og:image" content="([^"]+)"/);
  return {
    username: u,
    full_name: igStr(html, 'full_name'),
    follower_count: followers != null ? followers : igCompact(meta[1]),
    following_count: igNum(html, 'following_count') ?? (meta ? igCompact(meta[2]) : null),
    media_count: igNum(html, 'media_count') ?? (meta ? igCompact(meta[3]) : null),
    biography: igStr(html, 'biography'),
    is_verified: /"is_verified":true/.test(html),
    is_private: /"is_private":true/.test(html),
    profile_pic_url: igStr(html, 'profile_pic_url') || (ogImg ? ogImg[1].replace(/&amp;/g, '&') : ''),
    updatedAt: new Date().toISOString(), source: 'instagram-html'
  };
}
async function igFromApi(u){
  const r = await fetch('https://www.instagram.com/api/v1/users/web_profile_info/?username=' + encodeURIComponent(u), {
    headers: { 'x-ig-app-id':'936619743392459', 'User-Agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15', 'Accept':'application/json' }
  }).catch(() => null);
  if (!r || !r.ok) return null;
  const d = await r.json().catch(() => null);
  const user = d && d.data && d.data.user;
  if (!user) return null;
  return {
    username: user.username || u, full_name: user.full_name || '',
    follower_count: user.edge_followed_by ? user.edge_followed_by.count : null,
    following_count: user.edge_follow ? user.edge_follow.count : null,
    media_count: user.edge_owner_to_timeline_media ? user.edge_owner_to_timeline_media.count : null,
    biography: user.biography || '', is_verified: !!user.is_verified, is_private: !!user.is_private,
    profile_pic_url: user.profile_pic_url_hd || user.profile_pic_url || '',
    updatedAt: new Date().toISOString(), source: 'instagram-public'
  };
}

const token = (await readFile(process.env.HOME + '/.config/kraveai/clients-ingest-token.txt', 'utf8')).trim();
const usuarios = {}; let updated = 0, i = 0;
async function worker(){
  while (i < USERS.length) {
    const u = USERS[i++];
    const info = await igFromHtml(u) || await igFromApi(u);
    if (info && info.follower_count != null) { usuarios[u] = info; updated++; console.log('OK', u, info.follower_count); }
    else console.log('SIN DATO (KraveAI conserva el anterior)', u);
  }
}
await Promise.all(Array.from({ length: 3 }, worker));
if (!updated) { console.log('Snapshot interno: 0/' + USERS.length + ' — no se entrega nada, KraveAI conserva el último real'); process.exit(1); }
const r = await fetch('https://kraveai-smm.karmeang99.workers.dev', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'Origin': 'https://kraveai.netlify.app', 'x-krave-ingest': token },
  body: JSON.stringify({ action: 'clients-snapshot-ingest', usuarios })
});
const d = await r.json().catch(() => null);
console.log('Entrega interna KraveAI:', r.status, JSON.stringify(d));
if (!r.ok || !d || !d.ok) process.exit(1);
