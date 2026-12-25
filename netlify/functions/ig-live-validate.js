// Validación EN VIVO de cualquier usuario de Instagram (sin listas ni
// snapshot): lee el perfil público real desde Netlify, una salida a
// internet distinta a Cloudflare, donde Instagram bloquea al Worker.
// Devuelve public | private | not_found | pending con evidencia.
const json = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': 'https://kraveai.netlify.app' }, body: JSON.stringify(body) });
const cache = new Map();
const lastAttempt = new Map();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const jitter = (a,b) => Math.round(a + Math.random() * Math.max(0,b-a));
const WALL_TEXT = /(checkpoint_required|challenge_required|please wait a few minutes|login_required|"is_login"\s*:\s*true|<title>\s*(log in|iniciar sesi[oó]n)[^<]*instagram|action="\/accounts\/login|name="username"[^>]{0,300}type="password")/i;
function wallEvidence(status,url,body){
  if([401,403,429].includes(Number(status))) return true;
  try{const p=new URL(url||'').pathname;if(/^\/(accounts\/login|challenge|checkpoint)(\/|$)/.test(p))return true;}catch{}
  return WALL_TEXT.test(String(body||'').slice(0,250000));
}
function browserHeaders(mobile=false){
  return mobile ? {
    'User-Agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
    'Accept':'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language':'es-MX,es;q=0.9,en;q=0.8','Referer':'https://www.instagram.com/',
    'Sec-Fetch-Dest':'document','Sec-Fetch-Mode':'navigate','Sec-Fetch-Site':'same-origin','Sec-Fetch-User':'?1',
    'Upgrade-Insecure-Requests':'1','Cache-Control':'no-cache'
  } : {
    'User-Agent':'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Accept':'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'Accept-Language':'es-MX,es;q=0.9,en;q=0.8','Referer':'https://www.instagram.com/',
    'Sec-CH-UA':'"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
    'Sec-CH-UA-Mobile':'?0','Sec-CH-UA-Platform':'"macOS"',
    'Sec-Fetch-Dest':'document','Sec-Fetch-Mode':'navigate','Sec-Fetch-Site':'same-origin','Sec-Fetch-User':'?1',
    'Upgrade-Insecure-Requests':'1','Cache-Control':'no-cache'
  };
}
function ogMeta(html, prop) {
  const esc = prop.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = html.match(new RegExp('property="' + esc + '" content="([^"]*)"')) || html.match(new RegExp('content="([^"]*)" property="' + esc + '"'));
  return m ? m[1].replace(/&amp;/g, '&').replace(/&#0?64;/g, '@').replace(/&#x2022;/g, '•').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))) : '';
}
const num = (h, k) => { const m = h.match(new RegExp('"' + k + '":(\\d+)')); return m ? Number(m[1]) : null; };
function compact(v) { if (!v) return null; const m = String(v).replace(/,/g, '').match(/^([\d.]+)([KM])?$/i); return m ? Math.round(parseFloat(m[1]) * (m[2] ? (m[2].toUpperCase() === 'M' ? 1e6 : 1e3) : 1)) : null; }
function parseProfile(u, html) {
  const ogTitle = ogMeta(html, 'og:title'), ogDesc = ogMeta(html, 'og:description');
  const exact = new RegExp('\\(@' + u.replace(/\./g, '\\.') + '\\)', 'i').test(ogTitle);
  const meta = ogDesc.match(/([\d.,]+[KM]?)\s+(?:Followers|seguidores),\s+([\d.,]+[KM]?)\s+(?:Following|seguidos),\s+([\d.,]+[KM]?)\s+(?:Posts|publicaciones)/i);
  const isPrivate = /"is_private":true/.test(html);
  const exactUsername = new RegExp('"username":"' + u.replace(/\./g,'\\.') + '"','i').test(html);
  if (!exact && !exactUsername) return null;
  if (!meta && num(html,'follower_count') == null && !isPrivate) return null;
  const posts = []; const seen = new Set();
  const tlAt = html.indexOf('polaris_ordered_timeline_connection');
  const scope = tlAt >= 0 ? html.slice(tlAt, tlAt + 400000) : html;
  const re = /"(?:shortcode|code)":"([A-Za-z0-9_-]{5,20})"/g; let m;
  while ((m = re.exec(scope)) && posts.length < 12) {
    const code = m[1]; if (seen.has(code)) continue;
    if (tlAt < 0 && !/"shortcode"/.test(scope.slice(m.index, m.index + 15))) continue;
    seen.add(code);
    const around = scope.slice(Math.max(0, m.index - 500), m.index + 1500);
    const isVideo = /"is_video":true/.test(around) || /XIGPolarisVideoMedia|GraphVideo/.test(around);
    const isCarousel = /XIGPolarisCarouselMedia|GraphSidecar/.test(around);
    const pk = around.match(/"pk":"(\d{6,})"/);
    const likes = around.match(/"like_count":(\d+)/);
    const com = around.match(/"comment_count":(\d+)/);
    const views = around.match(/"video_view_count":(\d+)/) || around.match(/"play_count":(\d+)/);
    const taken = around.match(/"taken_at":(\d{9,})/) || around.match(/"taken_at_timestamp":(\d+)/);
    const thumb = around.match(/"display_uri":"([^"]+)"/) || around.match(/"display_url":"([^"]+)"/);
    posts.push({ id: pk ? pk[1] : code, shortcode: code, kind: isVideo ? 'video' : (isCarousel ? 'carrusel' : 'foto'),
      link: 'https://www.instagram.com/' + (isVideo ? 'reel' : 'p') + '/' + code + '/',
      takenAt: taken ? new Date(Number(taken[1]) * 1000).toISOString() : null,
      likes: likes ? Number(likes[1]) : null, comments: com ? Number(com[1]) : null,
      views: views ? Number(views[1]) : null, thumb: thumb ? thumb[1].replace(/\\\//g, '/') : '' });
  }
  const mediaCount = num(html, 'media_count') ?? (meta ? compact(meta[3]) : null);
  return { username: u, status: isPrivate ? 'private' : 'public', exists: true, private: isPrivate,
    followers: num(html, 'follower_count') ?? (meta ? compact(meta[1]) : null),
    following: num(html, 'following_count') ?? (meta ? compact(meta[2]) : null), mediaCount,
    fullName: ogTitle.replace(/\s*\(@[^)]+\).*$/, '').trim(),
    pic: ogMeta(html, 'og:image'), posts, postsRead: posts.length > 0 || mediaCount === 0,
    source: 'instagram-en-vivo-netlify' };
}
exports.handler = async (event) => {
  const rawInput = String((event.queryStringParameters || {}).u || '').trim();
  const reserved = new Set(['p','reel','reels','tv','stories','story','explore','accounts','account','direct','share','about','developer','legal','privacy','terms','challenge','emails','web','api','graphql','static','favicon.ico','robots.txt']);
  let u = rawInput.replace(/\s+/g, '');
  if (/instagram\.com|threads\.(?:com|net)/i.test(u)) {
    try {
      const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(u) ? u : 'https://' + u.replace(/^\/+/, ''));
      const host = url.hostname.toLowerCase();
      const seg = url.pathname.split('/').filter(Boolean).map(x => { try { return decodeURIComponent(x); } catch { return x; } });
      u = /(^|\.)instagram\.com$/.test(host) || /(^|\.)threads\.(com|net)$/.test(host) ? String(seg[0] || '').replace(/^@/, '').toLowerCase() : '';
      if (reserved.has(u)) u = '';
    } catch { u = ''; }
  } else u = u.includes('/') ? '' : u.replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9._]{1,30}$/.test(u) || u.startsWith('.') || u.endsWith('.') || u.includes('..'))
    return json(200, { ok: true, validation: { username: u, igProfileUrl: u ? 'https://www.instagram.com/' + u + '/' : '', status: 'invalid', exists: false, private: false, source: 'validacion' } });
  const hit = cache.get(u);
  const hitTtl = hit && hit.v && hit.v.status === 'pending' ? 30000 : 60000;
  if (hit && Date.now() - hit.at < hitTtl) return json(200, { ok: true, validation: hit.v, cached: true });
  const last = lastAttempt.get(u) || 0;
  if (Date.now() - last < 15000) {
    return json(200, { ok: true, validation: { username:u, igProfileUrl:'https://www.instagram.com/'+u+'/', status:'pending', exists:null, private:null, posts:[], postsRead:false, blocked:true, rateLimited:true, source:'instagram-freno-netlify' } });
  }
  lastAttempt.set(u, Date.now());
  const variants = [browserHeaders(false), browserHeaders(true)];
  let errorPages = 0, blocked = 0, lastStatus = null, wall = false;
  for (let i=0;i<variants.length;i++) {
    if (i>0) await sleep(jitter(800,1600));
    try {
      const r = await fetch('https://www.instagram.com/' + encodeURIComponent(u) + '/', { headers: variants[i], redirect: 'follow' });
      lastStatus = r.status;
      const body = await r.text().catch(() => '');
      const isWall = wallEvidence(r.status, r.url, body);
      if (r.ok) {
        const parsed = parseProfile(u, body);
        if (parsed && (parsed.postsRead || parsed.status === 'private')) { cache.set(u, { at: Date.now(), v: parsed }); return json(200, { ok: true, validation: parsed }); }
        if (parsed) {
          const v = { ...parsed, status:'pending', exists:true, private:parsed.private ?? null, posts:[], postsRead:false, pendingRead:true, blocked:isWall, source:parsed.source+'+publicaciones-pendientes' };
          cache.set(u, { at: Date.now(), v }); return json(200, { ok: true, validation: v });
        }
        if (isWall) { wall = true; blocked++; break; }
        if (/<title>Instagram<\/title>/.test(body) && /PolarisError/.test(body)) errorPages++; else blocked++;
      } else if (r.status === 404) {
        if (isWall) { wall = true; blocked++; break; }
        if (/sorry, this page isn'?t available|page not found/i.test(body)) errorPages++; else blocked++;
      } else { blocked++; if (isWall) { wall = true; break; } }
    } catch { blocked++; }
  }
  // Ruta Threads en vivo: mismo @usuario, og:title exacto prueba que la
  // cuenta existe aunque Instagram bloquee el perfil. No prueba si es
  // privada ni trae publicaciones: queda detectada/pendiente de lectura.
  try {
    await sleep(jitter(500,1100));
    const r = await fetch('https://www.threads.com/@' + encodeURIComponent(u), { headers: { ...browserHeaders(false), 'Referer':'https://www.threads.com/' }, redirect: 'follow' });
    const body = await r.text().catch(() => '');
    const ogTitle = ogMeta(body, 'og:title'), ogDesc = ogMeta(body, 'og:description');
    if (r.ok && !wallEvidence(r.status,r.url,body) && new RegExp('\\(@' + u.replace(/\./g, '\\.') + '\\)|@' + u.replace(/\./g, '\\.') + '\\s', 'i').test(ogTitle + ' ')) {
      const fol = ogDesc.match(/([\d.,]+[KM]?)\s+Followers/i);
      const v = { username: u, status: 'pending', exists: true, private: null, followers: fol ? compact(fol[1]) : null,
        following: null, mediaCount: null, fullName: ogTitle.replace(/\s*\(@[^)]+\).*$/, '').replace(/^@\S+\s*•.*$/, '').trim(),
        pic: ogMeta(body, 'og:image'), posts: [], postsRead: false, pendingRead: true, source: 'threads-en-vivo-netlify' };
      cache.set(u, { at: Date.now(), v }); return json(200, { ok: true, validation: v });
    }
  } catch {}
  const v = (!wall && errorPages >= 2 && !blocked)
    ? { username: u, status: 'not_found', exists: false, private: false, posts: [], postsRead: false, source: 'instagram-en-vivo-netlify', httpStatus: lastStatus }
    : { username: u, status: 'pending', exists: null, private: null, posts: [], postsRead: false, blocked:true, wall, source: 'instagram-bloqueo-netlify', httpStatus: lastStatus };
  cache.set(u, { at: Date.now(), v });
  return json(200, { ok: true, validation: v });
};
