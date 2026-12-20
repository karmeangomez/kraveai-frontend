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
 <button class="krave-secondary" id="adminClients" type="button">👥 Clientes en vivo</button>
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
/* Inicio: todas las redes en una pantalla, submenú al tocar.
   Clientes en vivo NO van en inicio: solo en Admin. */
const home=$('#view-home');
if(home&&!$('.krave-approved-hero')){
  /* Imagen aprobada exacta: hero KraveAI + robot, sin campo de idea.
     Debajo solo logos de redes (burbujas cristal) con submenú al tocar. */
  $$('#view-home .section-title').forEach(t=>t.classList.add('krave-hide-home'));
  const ai=$('#aiPrompt'); if(ai&&ai.parentElement)ai.parentElement.classList.add('krave-ai-row');
  const grid=$('#socialGrid');
  if(grid)grid.insertAdjacentHTML('beforebegin',`
   <section class="krave-approved-hero" aria-label="KraveAI">
     <span class="krave-eyebrow2">✦ Tu asistente creativo con IA</span>
     <h1>¿Qué quieres<br><span>crear hoy?</span></h1>
     <p>Imágenes, videos, ideas<br>y más. Todo en segundos.</p>
     <img class="krave-approved-robot" src="/icons/robot-512.png" alt="" aria-hidden="true">
     <i class="krave-spark s1">✦</i><i class="krave-spark s2">+</i><i class="krave-spark s3">✦</i>
   </section>
   <div class="krave-logos-label"><span></span><b>Elige una red</b><span></span></div>`);
}
/* Submenú de red: tipos reales del catálogo, pedido en una sección */
document.body.insertAdjacentHTML('beforeend',`
<div class="sheet-backdrop" id="netSheet" role="dialog" aria-modal="true" aria-labelledby="netSheetTitle">
 <section class="krave-sheet net-sheet"><div class="sheet-head"><div class="net-sheet-id"><span class="net-sheet-logo" id="netSheetLogo"></span><div><h2 id="netSheetTitle">Red</h2><p>Elige una opción</p></div></div><button class="sheet-close" data-close aria-label="Cerrar">×</button></div>
 <div class="net-types" id="netTypes"><p class="muted">Cargando servicios…</p></div>
 </section></div>`);
$$('#netSheet [data-close]').forEach(b=>b.addEventListener('click',closeSheets));
$('#netSheet').addEventListener('click',e=>{if(e.target.id==='netSheet')closeSheets();});
const TYPE_ICON={followers:'👥',likes:'❤️',views:'▶️',live:'🔴',comments:'💬',shares:'↗️',saves:'🔖',other:'✦'};
let netSheetKey='';
async function openNetSheet(card){
  const key=card.dataset.net; if(!key||key==='missu')return;
  netSheetKey=key;
  $$('#socialGrid .card').forEach(c=>c.classList.toggle('net-active',c===card));
  $('#netSheetTitle').textContent=card.querySelector('.title')?.textContent.trim()||key;
  $('#netSheetLogo').innerHTML=card.querySelector('.logo-wrap')?.innerHTML||'';
  const box=$('#netTypes'); box.innerHTML='<p class="muted">Cargando servicios…</p>';
  openSheet('netSheet');
  try{
    const groups=(await window.kraveGroups()).filter(g=>g.network===key);
    if(netSheetKey!==key)return;
    if(!groups.length)throw new Error('sin servicios');
    box.innerHTML=groups.map(g=>`<button type="button" class="net-type" data-group="${g.key}">
      <span class="net-type-ic">${TYPE_ICON[g.type]||'✦'}</span>
      <span class="net-type-main"><b>${g.label.replace(/^\S+\s/,'')}</b><small>${g.count.toLocaleString('es-MX')} opciones</small></span>
      <span class="net-type-arrow">›</span></button>`).join('');
    box.querySelectorAll('[data-group]').forEach(b=>b.addEventListener('click',()=>{
      closeSheets();
      if(window.openSmmCatalog)window.openSmmCatalog(key,'',b.dataset.group);
    }));
  }catch(e){
    box.innerHTML='<p class="muted">No se cargaron los servicios.</p><button type="button" class="krave-primary" id="netRetry">Nuevo pedido</button>';
    $('#netRetry').addEventListener('click',()=>{closeSheets();if(window.openSmmCatalog)window.openSmmCatalog(key,'');});
  }
}
document.addEventListener('krave:open-network',e=>{
  const card=document.querySelector(`#socialGrid [data-net="${e.detail}"]`);
  if(card)openNetSheet(card);
});
document.addEventListener('click',e=>{
  const card=e.target.closest&&e.target.closest('#socialGrid [data-net]');
  if(card&&card.dataset.net!=='missu'){e.preventDefault();e.stopPropagation();openNetSheet(card);}
},true);
/* Sidebar desktop propuesta 3 */
if(!$('.krave-sidebar')){
  document.body.insertAdjacentHTML('beforeend',`<aside class="krave-sidebar" aria-label="Menú KraveAI">
   <button type="button" class="active" data-side="home">⌂ Inicio</button>
   <button type="button" data-side="services">▦ Servicios</button>
   <button type="button" data-side="clients">👥 Clientes</button>
   <button type="button" data-side="admin">👑 Precios Premium</button>
   <button type="button" data-side="aa">Aa&nbsp; Tamaño de letra</button>
   <div class="side-note"><b>✦ IA Activa</b><p>Servicios conectados en vivo.</p><button type="button" data-side="admin">Precios →</button></div></aside>`);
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
const labels=[['⌂','Inicio'],['👥','Clientes'],['▦','Farm'],['👤','Cuentas']];
navItems.forEach((el,i)=>{if(labels[i])el.innerHTML='<span class="nav-ic">'+labels[i][0]+'</span><span>'+labels[i][1]+'</span>';});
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
$('#adminClients')?.addEventListener('click',()=>{closeSheets();if(typeof showView==='function')showView('clients');});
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
