/* KraveAI propuesta 3: dashboard limpio + Admin visible + Aa 70-150 sin zoom */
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
<button class="admin-btn floating-admin" type="button" data-admin-open>🔐 Admin</button>
<div class="sheet-backdrop" id="aaSheet" role="dialog" aria-modal="true" aria-labelledby="aaTitle">
 <section class="krave-sheet"><div class="sheet-head"><div><h2 id="aaTitle">Aa · Tamaño de letra</h2><p>Como en Zapatería: ajusta la pantalla sin hacer zoom.</p></div><button class="sheet-close" data-close aria-label="Cerrar">×</button></div>
 <div class="aa-value" id="aaValue">100%</div>
 <input id="aaRange" type="range" min="70" max="150" step="5" value="100" aria-label="Tamaño de letra de 70 a 150 por ciento">
 <div class="aa-options" id="aaOptions">${scales.map(p=>`<button type="button" data-scale="${p}">${p}%</button>`).join('')}</div>
 <p>Botones, tarjetas y textos cambian juntos. Se guarda en este teléfono.</p></section></div>
<div class="sheet-backdrop" id="adminSheet" role="dialog" aria-modal="true" aria-labelledby="adminTitle">
 <section class="krave-sheet"><div class="sheet-head"><div><h2 id="adminTitle">🔐 Admin · Precios</h2><p>Entra con tu clave para ver tu saldo y costo, y poner tu precio premium. El cliente nunca ve tu costo.</p></div><button class="sheet-close" data-close aria-label="Cerrar">×</button></div>
 <div id="adminLoggedOut"><input id="adminPass" class="input" type="password" autocomplete="current-password" placeholder="Clave Admin">
 <div class="admin-error" id="adminError"></div><button class="krave-primary" id="adminLogin" type="button">Entrar</button></div>
 <div id="adminLoggedIn" hidden><div class="admin-balance"><span>Saldo SMMProvider</span><br><b id="adminBalance">—</b></div>
 <button class="krave-primary" id="adminPrices" type="button">Poner precios por servicio</button>
 <button class="krave-secondary" id="adminSync" type="button">Sincronizar catálogo</button>
 <button class="krave-secondary" id="adminLogout" type="button">Salir de Admin</button></div>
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
  right.insertAdjacentHTML('afterbegin','<button class="aa-btn" id="aaOpen" type="button" aria-label="Ajustar tamaño de letra">Aa</button><button class="admin-btn" type="button" data-admin-open>🔐 Admin</button>');
}
$('#aaOpen')?.addEventListener('click',()=>openSheet('aaSheet'));
document.addEventListener('click',e=>{if(e.target.closest('[data-admin-open]'))window.kraveOpenAdmin();});
/* Hero dashboard limpio */
const home=$('#view-home');
if(home&&!$('.krave-hero')){
  home.insertAdjacentHTML('afterbegin',`<section class="krave-hero"><div class="krave-eyebrow">Servicios premium</div>
  <h1>Impulsa tu música</h1><p>Dashboard limpio para artistas internacionales. Tú pones el precio premium; tu costo queda oculto.</p>
  <form class="krave-search" id="kraveSearch"><span aria-hidden="true">⌕</span><input id="kraveSearchInput" type="search" placeholder="Buscar servicio…"><button type="submit">Buscar</button></form>
  <div class="krave-metrics"><div class="krave-metric"><b>4,260</b><span>servicios</span></div><div class="krave-metric"><b>10</b><span>redes</span></div><div class="krave-metric"><b id="metricAdmin">Admin</b><span>precios premium</span></div></div></section>`);
  $('#kraveSearch').addEventListener('submit',e=>{e.preventDefault();const q=$('#kraveSearchInput').value.trim();if(window.openSmmCatalog)window.openSmmCatalog(null,q);});
}
/* Nav limpia: Inicio · Servicios · Clientes · Admin */
const navItems=$$('.nav .item');
const labels=['Inicio','Clientes','Servicios','Admin'];
navItems.forEach((el,i)=>{if(labels[i])el.textContent=labels[i];});
navItems[2]?.addEventListener('click',e=>{e.stopImmediatePropagation();if(window.openSmmCatalog)window.openSmmCatalog(null,'');},true);
navItems[3]?.addEventListener('click',e=>{e.stopImmediatePropagation();window.kraveOpenAdmin();},true);
/* Admin login real contra Worker (balance) */
async function adminApi(action,token,body={}){
  const r=await fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json','x-krave-admin':token},body:JSON.stringify({action,...body})});
  const d=await r.json().catch(()=>({})); if(!r.ok)throw new Error(d.error||'Error '+r.status); return d;
}
function refreshAdminUI(){
  const token=sessionStorage.getItem('krave_admin')||'';
  $('#adminLoggedOut').hidden=!!token; $('#adminLoggedIn').hidden=!token;
  $$('[data-admin-open]').forEach(b=>b.textContent=token?'🔐 Admin ✓':'🔐 Admin');
  const m=$('#metricAdmin'); if(m)m.textContent=token?'Activo ✓':'Admin';
  if(token)adminApi('balance',token).then(d=>{$('#adminBalance').textContent='$'+Number(d.balance).toFixed(2)+' '+(d.currency||'USD');})
    .catch(()=>{$('#adminBalance').textContent='Revisar clave';});
}
$('#adminLogin').addEventListener('click',async()=>{
  const token=$('#adminPass').value.trim(),err=$('#adminError'),btn=$('#adminLogin');
  if(!token){err.textContent='Escribe tu clave Admin.';return;}
  btn.disabled=true;btn.textContent='Entrando…';err.textContent='';
  try{const d=await adminApi('balance',token);sessionStorage.setItem('krave_admin',token);$('#adminPass').value='';
    refreshAdminUI();$('#adminBalance').textContent='$'+Number(d.balance).toFixed(2)+' '+(d.currency||'USD');
    if(window.kraveAdminChanged)window.kraveAdminChanged();
    if(typeof showToast==='function')showToast('🔐 Admin activo');
  }catch(e){err.textContent='Clave incorrecta o sin conexión.';}
  btn.disabled=false;btn.textContent='Entrar';
});
$('#adminPass').addEventListener('keydown',e=>{if(e.key==='Enter')$('#adminLogin').click();});
$('#adminLogout').addEventListener('click',()=>{sessionStorage.removeItem('krave_admin');refreshAdminUI();if(window.kraveAdminChanged)window.kraveAdminChanged();});
$('#adminPrices').addEventListener('click',()=>{closeSheets();if(window.openSmmCatalog)window.openSmmCatalog(null,'');});
$('#adminSync').addEventListener('click',async()=>{
  const token=sessionStorage.getItem('krave_admin')||'';
  try{await adminApi('catalog',token,{refresh:true,limit:1});if(typeof showToast==='function')showToast('🔄 Catálogo sincronizado');}
  catch(e){if(typeof showToast==='function')showToast('❌ '+e.message);}
});
refreshAdminUI();
})();
