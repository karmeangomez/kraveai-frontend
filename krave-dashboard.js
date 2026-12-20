/* KraveAI propuesta 3 foto: dashboard claro cristal + clientes reales en vivo + Aa 70-150 */
(function(){
const ENDPOINT='https://kraveai-smm.karmeang99.workers.dev';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
/* Aa como ZLE */
const scales=[70,80,90,100,110,120,130,140,150];
function applyFontScale(pct){
  pct=Math.min(150,Math.max(70,Math.round((Number(pct)||100)/5)*5));
  document.documentElement.style.setProperty('--font-scale',pct/100);
  document.documentElement.dataset.fontScale=pct;
  try{localStorage.setItem('krave_font_scale',String(pct));}catch(e){}
  const r=$('#aaRange'),v=$('#aaValue');
  if(r)r.value=pct; if(v)v.textContent=pct+'%';
  $$('#aaOptions button').forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.scale)===pct?'true':'false'));
  return pct;
}
window.kraveApplyFontScale=applyFontScale;
/* Hojas Aa / Admin */
document.body.insertAdjacentHTML('beforeend',`
<div class="sheet-backdrop" id="aaSheet" role="dialog" aria-modal="true" aria-labelledby="aaTitle">
 <section class="krave-sheet"><div class="sheet-head"><div><h2 id="aaTitle">Aa · Tamaño de letra</h2><p>Como en Zapatería: ajusta la pantalla sin hacer zoom.</p></div><button class="sheet-close" data-close aria-label="Cerrar">×</button></div>
 <div class="aa-value" id="aaValue">100%</div>
 <input id="aaRange" type="range" min="70" max="150" step="5" value="100" aria-label="Tamaño de letra de 70 a 150 por ciento">
 <div class="aa-options" id="aaOptions">${scales.map(p=>`<button type="button" data-scale="${p}">${p}%</button>`).join('')}</div>
 <p>Botones, tarjetas y textos cambian juntos. Se guarda en este teléfono.</p></section></div>
<div class="sheet-backdrop" id="adminSheet" role="dialog" aria-modal="true" aria-labelledby="adminTitle">
 <section class="krave-sheet"><div class="sheet-head"><div><h2 id="adminTitle">👑 Precios Premium</h2><p>Ya entraste como Admin. Aquí ves tu saldo y pones tu precio premium; el cliente nunca ve tu costo.</p></div><button class="sheet-close" data-close aria-label="Cerrar">×</button></div>
 <div class="admin-balance"><span>Saldo SMMProvider</span><br><b id="adminBalance">—</b></div>
 <div class="pricing-config"><b>Precios automáticos premium</b><small>Ancla: Instagram Seguidores 100,000 = $20,000 MXN. Todo lo demás se adapta por costo y calidad, sin bajar del costo seguro. Puedes editar cualquier servicio.</small>
 <label>Ancla MXN / 1,000<input class="input" id="priceAnchor" type="number" min="1" step="1" value="200"></label>
 <label>Dólar seguro MXN<input class="input" id="priceFx" type="number" min="10" max="40" step="0.1" value="19"></label>
 <label>Margen mínimo ×<input class="input" id="priceMargin" type="number" min="1.1" max="10" step="0.1" value="2.3"></label>
 <button class="krave-secondary" id="priceCfgSave" type="button">Guardar precios automáticos</button>
 <small>Ejemplos / 1,000: IG Seguidores $200 · TikTok Seguidores $73 · YouTube Vistas $41 · IG Me gusta $14</small></div>
 <button class="krave-primary" id="adminPrices" type="button">Poner precios por servicio</button>
 <button class="krave-secondary" id="adminSync" type="button">Sincronizar catálogo</button>
 </section></div>`);
function openSheet(id){$('#'+id).classList.add('open');document.body.style.overflow='hidden';}
function closeSheets(){$$('.sheet-backdrop').forEach(s=>s.classList.remove('open'));document.body.style.overflow='';}
window.kraveOpenAdmin=()=>{refreshAdminUI();openSheet('adminSheet');};
$('#aaRange').addEventListener('input',e=>applyFontScale(e.target.value));
$$('#aaOptions button').forEach(b=>b.addEventListener('click',()=>applyFontScale(b.dataset.scale)));
applyFontScale(document.documentElement.dataset.fontScale||100);
$$('[data-close]').forEach(b=>b.addEventListener('click',closeSheets));
$$('.sheet-backdrop').forEach(s=>s.addEventListener('click',e=>{if(e.target===s)closeSheets();}));
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeSheets();});
/* Header: Aa + Admin visibles */
const right=$('.right-head');
if(right&&!$('#aaOpen')){
  right.insertAdjacentHTML('afterbegin','<button class="aa-btn" id="aaOpen" type="button" aria-label="Ajustar tamaño de letra">Aa</button>');
}
$('#aaOpen')?.addEventListener('click',()=>openSheet('aaSheet'));
/* Hero propuesta 3 (foto) + métricas reales, sin inventar */
const robotSvg=`<svg class="krave-robot" viewBox="0 0 220 220" aria-hidden="true"><defs><linearGradient id="krBody" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#cfe9ff"/></linearGradient><linearGradient id="krBlue" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#35b6ff"/><stop offset="1" stop-color="#0066ff"/></linearGradient></defs><circle cx="110" cy="108" r="92" fill="rgba(170,220,255,.28)"/><circle cx="110" cy="108" r="74" fill="none" stroke="rgba(140,205,255,.65)" stroke-width="2"/><path d="M62 132 Q38 150 34 174" stroke="#d9efff" stroke-width="22" stroke-linecap="round" fill="none"/><path d="M158 126 Q188 108 196 82" stroke="#d9efff" stroke-width="22" stroke-linecap="round" fill="none"/><circle cx="34" cy="178" r="13" fill="#123a73"/><circle cx="198" cy="78" r="14" fill="#123a73"/><ellipse cx="110" cy="150" rx="52" ry="46" fill="url(#krBody)" stroke="#b9dcff" stroke-width="3"/><rect x="88" y="132" width="44" height="42" rx="13" fill="url(#krBlue)"/><text x="110" y="164" text-anchor="middle" font-size="30" font-weight="900" fill="#fff" font-family="Arial">K</text><rect x="52" y="38" width="116" height="88" rx="42" fill="url(#krBody)" stroke="#b9dcff" stroke-width="3"/><rect x="66" y="52" width="88" height="60" rx="30" fill="#071a38"/><path d="M86 82 q7-12 14 0" stroke="#54d8ff" stroke-width="6" stroke-linecap="round" fill="none"/><path d="M120 82 q7-12 14 0" stroke="#54d8ff" stroke-width="6" stroke-linecap="round" fill="none"/><path d="M98 98 q12 10 24 0" stroke="#54d8ff" stroke-width="5" stroke-linecap="round" fill="none"/><circle cx="52" cy="84" r="13" fill="url(#krBlue)"/><circle cx="168" cy="84" r="13" fill="url(#krBlue)"/><path d="M150 42 L176 18" stroke="#8fc9ff" stroke-width="6" stroke-linecap="round"/><circle cx="180" cy="15" r="9" fill="url(#krBlue)"/></svg>`;
const home=$('#view-home');
if(home&&!$('.krave-hero')){
  const today=new Date().toLocaleDateString('es-MX',{weekday:'long',day:'numeric',month:'long'});
  home.insertAdjacentHTML('afterbegin',`<section class="krave-hero"><div class="krave-eyebrow">☀️ <b>Panel de control</b> · ${today}</div>
  <h1>Hola, Admin<br>¿Qué quieres crear hoy con <span>KraveAI</span>?</h1>
  <p>Gestiona tus servicios, pedidos y clientes desde un solo lugar, de forma simple y profesional.</p>
  <div class="krave-hero-actions"><button class="krave-cta" id="heroServices" type="button">＋ Nuevo pedido</button><button class="krave-ghost" id="heroClients" type="button">Ver clientes en vivo</button></div>
  <form class="krave-search" id="kraveSearch"><span aria-hidden="true">⌕</span><input id="kraveSearchInput" type="search" placeholder="Buscar servicios, pedidos, clientes…"><button type="submit">Buscar</button></form>
  <div class="krave-live-chip">✦ Clientes en vivo<small id="liveChip">Conectando información real…</small></div>${robotSvg}</section>
  <section class="krave-metrics" aria-label="Datos reales">
   <div class="krave-metric"><span class="ic">👥</span><span>Clientes</span><b id="metricClients">—</b><small id="metricClientsSub">tus clientes guardados</small></div>
   <div class="krave-metric"><span class="ic">📈</span><span>Seguidores totales</span><b id="metricFollowers">—</b><small>suma real de tus clientes</small></div>
   <div class="krave-metric"><span class="ic">⚡</span><span>Servicios activos</span><b id="metricServices">—</b><small>catálogo SMM sincronizado</small></div>
   <div class="krave-metric"><span class="ic">👑</span><span>Precios Premium</span><b id="metricAdmin">Activo ✓</b><small>tú pones el precio</small></div>
  </section>`);
  $('#kraveSearch').addEventListener('submit',e=>{e.preventDefault();const q=$('#kraveSearchInput').value.trim();if(window.openSmmCatalog)window.openSmmCatalog(null,q);});
  $('#heroServices').addEventListener('click',()=>{if(window.openSmmCatalog)window.openSmmCatalog(null,'');});
  $('#heroClients').addEventListener('click',()=>{if(typeof showView==='function')showView('clients');});
  const titles=$$('#view-home .section-title');
  if(titles[0])titles[0].firstElementChild.textContent='Servicios';
  if(titles[1]){titles[1].firstElementChild.textContent='Clientes en vivo';
    titles[1].insertAdjacentHTML('beforeend','<button class="mini btn ghost" id="refreshClients" type="button" title="Actualizar clientes ahora">↻ Actualizar</button>');
    $('#refreshClients').addEventListener('click',()=>{if(typeof hydrateAllBatchRobust==='function')hydrateAllBatchRobust();});
  }
  const ai=$('#aiPrompt'); if(ai&&ai.parentElement)ai.parentElement.classList.add('krave-ai-row');
}
/* Sidebar desktop propuesta 3 */
if(!$('.krave-sidebar')){
  document.body.insertAdjacentHTML('beforeend',`<aside class="krave-sidebar" aria-label="Menú KraveAI">
   <button type="button" class="active" data-side="home">⌂ Inicio</button>
   <button type="button" data-side="services">▦ Servicios</button>
   <button type="button" data-side="clients">👥 Clientes</button>
   <button type="button" data-side="admin">👑 Precios Premium</button>
   <button type="button" data-side="aa">Aa&nbsp; Tamaño de letra</button>
   <div class="side-note"><b>✦ IA Activa</b><p>Clientes y servicios conectados en vivo.</p><button type="button" data-side="admin">Precios →</button></div></aside>`);
  $$('.krave-sidebar [data-side]').forEach(b=>b.addEventListener('click',()=>{
    $$('.krave-sidebar [data-side]').forEach(x=>x.classList.toggle('active',x===b));
    const k=b.dataset.side;
    if(k==='home'&&typeof showView==='function')showView('home');
    if(k==='clients'&&typeof showView==='function')showView('clients');
    if(k==='services'&&window.openSmmCatalog)window.openSmmCatalog(null,'');
    if(k==='admin')window.kraveOpenAdmin();
    if(k==='aa')openSheet('aaSheet');
  }));
}
/* Métricas desde clientes existentes + catálogo real */
function realClients(){
  try{ if(typeof clients!=='undefined'&&Array.isArray(clients))return clients; }catch(e){}
  try{return JSON.parse(localStorage.getItem('krave_clients_v1')||'[]');}catch(e){return[];}
}
function parseFollowers(v){const s=String(v||'').trim().toUpperCase();const n=parseFloat(s.replace(/,/g,''));if(!isFinite(n))return 0;return s.includes('M')?n*1e6:s.includes('K')?n*1e3:n;}
function compact(n){return n>=1e6?(n/1e6).toFixed(1).replace(/\.0$/,'')+'M':n>=1e3?(n/1e3).toFixed(1).replace(/\.0$/,'')+'K':String(Math.round(n));}
function updateLiveMetrics(){
  const list=realClients(),total=list.reduce((a,c)=>a+parseFollowers(c.followers),0);
  const mc=$('#metricClients'),mf=$('#metricFollowers'),chip=$('#liveChip'),prog=$('#loadProgress'),conn=$('#conn');
  if(mc)mc.textContent=list.length.toLocaleString('es-MX');
  if(mf)mf.textContent=total>0?compact(total):'—';
  const status=(prog&&prog.textContent.trim())||(conn&&conn.textContent.trim())||'';
  if(chip)chip.textContent=status?status:'Información real de tus clientes';
}
updateLiveMetrics(); setInterval(updateLiveMetrics,2000);
document.addEventListener('krave:clients-updated',updateLiveMetrics);
addEventListener('storage',updateLiveMetrics);
fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'catalog',limit:1})})
 .then(r=>r.json()).then(d=>{const el=$('#metricServices');if(el&&d.totalCatalog)el.textContent=Number(d.totalCatalog).toLocaleString('es-MX');})
 .catch(()=>{const el=$('#metricServices');if(el)el.textContent='—';});
/* Nav original: Inicio · Clientes · Farm · Cuentas (sin Admin abajo) */
const navItems=$$('.nav .item');
const labels=['Inicio','Clientes','Farm','Cuentas'];
navItems.forEach((el,i)=>{if(labels[i])el.textContent=labels[i];});
/* Precios: usa la misma sesión Admin de la entrada, sin pedir otra clave */
async function adminApi(action,token,body={}){
  const r=await fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json','x-krave-admin':token},body:JSON.stringify({action,...body})});
  const d=await r.json().catch(()=>({})); if(!r.ok)throw new Error(d.error||'Error '+r.status); return d;
}
function refreshAdminUI(){
  const token=sessionStorage.getItem('krave_admin')||'';
  const m=$('#metricAdmin'); if(m)m.textContent=token?'Activo ✓':'—';
  if(token){adminApi('pricing-config',token).then(c=>{if($('#priceAnchor'))$('#priceAnchor').value=c.anchorMXN;if($('#priceFx'))$('#priceFx').value=c.fxMXN;if($('#priceMargin'))$('#priceMargin').value=c.minMargin;}).catch(()=>{});adminApi('balance',token).then(d=>{$('#adminBalance').textContent='$'+Number(d.balance).toFixed(2)+' '+(d.currency||'USD');})
    .catch(()=>{$('#adminBalance').textContent='Revisar conexión';});}
}
$('#adminPrices').addEventListener('click',()=>{closeSheets();if(window.openSmmCatalog)window.openSmmCatalog(null,'');});
$('#adminSync').addEventListener('click',async()=>{
  const token=sessionStorage.getItem('krave_admin')||'';
  try{await adminApi('catalog',token,{refresh:true,limit:1});if(typeof showToast==='function')showToast('🔄 Catálogo sincronizado');}
  catch(e){if(typeof showToast==='function')showToast('❌ '+e.message);}
});
$('#priceCfgSave')?.addEventListener('click',async()=>{
  const token=sessionStorage.getItem('krave_admin')||'';
  try{await adminApi('set-pricing-config',token,{anchorMXN:Number($('#priceAnchor').value),fxMXN:Number($('#priceFx').value),minMargin:Number($('#priceMargin').value)});
   if(typeof showToast==='function')showToast('💰 Precios automáticos guardados');}
  catch(e){if(typeof showToast==='function')showToast('❌ '+e.message);}
});
refreshAdminUI();
})();
