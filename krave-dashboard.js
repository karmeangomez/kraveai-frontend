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
/* Modo día/noche como Zapatería: automático 6 p.m.–7 a.m. o manual. */
const THEME_KEY='krave_theme_mode';
function themeMode(){const m=localStorage.getItem(THEME_KEY);return ['auto','day','night'].includes(m)?m:'auto';}
function resolvedTheme(mode){if(mode==='day'||mode==='night')return mode;const h=new Date().getHours();return h>=18||h<7?'night':'day';}
function applyTheme(mode,save=true){
  mode=['auto','day','night'].includes(mode)?mode:'auto';
  const resolved=resolvedTheme(mode);
  document.documentElement.dataset.kraveThemeMode=mode;
  document.documentElement.dataset.kraveTheme=resolved;
  document.body.classList.toggle('krave-night',resolved==='night');
  document.body.classList.remove('light','neon-theme');
  if(save)try{localStorage.setItem(THEME_KEY,mode);}catch(e){}
  const meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.content=document.body.classList.contains('krave-vip')?'#000000':(resolved==='night'?'#071426':'#eaf4ff');
  document.querySelectorAll('[data-theme-mode]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.themeMode===mode?'true':'false'));
  const label=document.getElementById('profileThemeState');
  if(label)label.textContent=mode==='auto'?`Automático · ahora ${resolved==='night'?'noche':'día'}`:resolved==='night'?'Noche':'Día';
  return resolved;
}
window.kraveApplyTheme=applyTheme;
applyTheme(themeMode(),false);
setInterval(()=>{if(themeMode()==='auto')applyTheme('auto',false);},60000);
/* Hojas Aa / Admin */
document.body.insertAdjacentHTML('beforeend',`
<div class="sheet-backdrop" id="aaSheet" role="dialog" aria-modal="true" aria-labelledby="aaTitle">
 <section class="krave-sheet"><div class="sheet-head"><div><h2 id="aaTitle">Aa · Tamaño de letra</h2><p>Como en Zapatería: ajusta la pantalla sin hacer zoom.</p></div><button class="sheet-close" data-close aria-label="Cerrar">×</button></div>
 <div class="aa-value" id="aaValue">100%</div>
 <input id="aaRange" type="range" min="70" max="150" step="5" value="100" aria-label="Tamaño de letra de 70 a 150 por ciento">
 <div class="aa-options" id="aaOptions">${scales.map(p=>`<button type="button" data-scale="${p}">${p}%</button>`).join('')}</div>
 <p>Botones, tarjetas y textos cambian juntos. Se guarda en este teléfono.</p></section></div>
<div class="sheet-backdrop" id="adminSheet" role="dialog" aria-modal="true" aria-labelledby="adminTitle">
 <section class="krave-sheet krave-admin-simple"><div class="sheet-head"><div><h2 id="adminTitle">👑 Panel Admin</h2><p>¿Qué quieres hacer?</p></div><button class="sheet-close" data-close aria-label="Cerrar">×</button></div>
 <div class="admin-balance"><span>Saldo KraveAI</span><br><b id="adminBalance">—</b></div>
 <div class="krave-admin-actions">
  <button class="krave-primary" id="adminAccountsOpen" type="button">🧾 Pagos y clientes</button>
  <button class="krave-secondary" id="adminOrders" type="button">📦 Pedidos</button>
  <button class="krave-secondary" id="adminIncidents" type="button">⚠️ Incidencias</button>
  <button class="krave-secondary" id="adminClients" type="button">👥 Artistas</button>
 </div>
 <details class="krave-admin-more"><summary>⚙️ Ajustes de precios</summary>
  <div class="pricing-config"><b>Precios automáticos</b><small>Ya están puestos para ganar. Tócalos solo si quieres cambiarlos.</small>
  <label>Ancla de margen interna (no es precio seguidores)<input class="input" id="priceAnchor" type="number" min="1" step="1" value="300"></label>
  <label>Tipo interno seguro<input class="input" id="priceFx" type="number" min="10" max="40" step="0.1" value="19"></label>
  <label>Multiplicador ganancia ×<input class="input" id="priceMargin" type="number" min="3.738" max="10" step="0.001" value="3.738"></label>
  <button class="krave-secondary" id="priceCfgSave" type="button">Guardar precios</button></div>
  <button class="krave-secondary" id="adminPrices" type="button">Precios por servicio</button>
  <button class="krave-secondary" id="adminSync" type="button">Sincronizar catálogo</button>
 </details>
 </section></div>
<div class="sheet-backdrop" id="decisionSheet" role="dialog" aria-modal="true" aria-labelledby="decisionTitle">
 <section class="krave-sheet krave-decision-sheet"><div class="sheet-head"><div><h2 id="decisionTitle">Confirmar</h2><p id="decisionBody"></p></div><button class="sheet-close" id="decisionClose" aria-label="Cerrar">×</button></div>
 <div class="krave-decision-actions"><button type="button" class="krave-decision-no" id="decisionNo">No, volver</button><button type="button" class="krave-decision-yes" id="decisionYes">Sí, confirmar</button></div></section></div>
<div class="sheet-backdrop" id="profileSheet" role="dialog" aria-modal="true" aria-labelledby="profileTitle">
 <section class="krave-sheet krave-profile-sheet">
  <div class="sheet-head"><div><h2 id="profileTitle">Admin</h2><p id="profileSubtitle">Tu perfil y ajustes de KraveAI.</p></div><button class="sheet-close" data-close aria-label="Cerrar">×</button></div>
  <div class="krave-profile-hero">
    <div class="krave-profile-mascot" id="profileMascot" aria-hidden="true"></div>
    <div><b id="profileName">Admin</b><small id="profileMascotName">Tu mascota</small></div>
    <button type="button" class="krave-profile-change" data-profile="mascot">Cambiar</button>
  </div>
  <div class="krave-level-card" id="kraveLevelCard" hidden>
    <div class="krave-level-top"><span class="krave-level-badge" id="kraveLevelBadge">◆ Nuevo</span><b id="kraveLevelSpent">0 coins gastados</b></div>
    <div class="krave-level-track" aria-hidden="true"><i id="kraveLevelFill"></i></div>
    <small id="kraveLevelNext"></small>
    <small id="kraveLevelBenefits"></small>
  </div>
  <div class="krave-setting-block">
    <div class="krave-setting-title"><span>🌙 Modo</span><small id="profileThemeState">Automático</small></div>
    <div class="krave-segmented" role="group" aria-label="Modo día o noche">
      <button type="button" data-theme-mode="auto">Automático</button>
      <button type="button" data-theme-mode="day">☀️ Día</button>
      <button type="button" data-theme-mode="night">🌙 Noche</button>
    </div>
    <small class="krave-setting-note">Automático: noche de 6:00 p.m. a 7:00 a.m.</small>
  </div>
  <div class="krave-settings-list">
    <button type="button" data-profile="mascot"><span>🐾</span><b>Tu mascota</b><small>Especie, ropa y accesorio</small><i>›</i></button>
    <button type="button" data-profile="orders"><span>📦</span><b>Pedidos</b><small>Seguimiento KraveAI</small><i>›</i></button>
    <button type="button" data-profile="incidents"><span>⚠️</span><b>Incidencias automáticas</b><small>Retrasos · caídas · reposición</small><i>›</i></button>
    <button type="button" data-profile="wallet"><span>🪙</span><b>Mis coins</b><small>Saldo y recarga en coins</small><i>›</i></button>
    <button type="button" data-profile="aa"><span>Aa</span><b>Tamaño de letra</b><small id="profileAaState">100%</small><i>›</i></button>
    <button type="button" data-profile="admin" data-admin-only><span>👑</span><b>Panel Admin</b><small>Pagos · pedidos · incidencias</small><i>›</i></button>
    <button type="button" data-profile="accounts" data-admin-only><span>👥</span><b>Pagos y clientes</b><small>Aprobar pagos · coins</small><i>›</i></button>
    <button type="button" data-profile="payments" data-admin-only><span>🧾</span><b>Pagos / Métodos de recarga</b><small>Banco · tarjeta · Binance · USDT</small><i>›</i></button>
    <button type="button" data-profile="clients" data-vip-clients hidden><span>👥</span><b>Artistas VIP</b><small>Clientes artistas</small><i>›</i></button>
    <button type="button" data-profile="sync" data-admin-only><span>🔄</span><b>Sincronizar catálogo</b><small>Servicios KraveAI en vivo</small><i>›</i></button>
  </div>
  <button type="button" class="krave-secondary" data-profile="switch" style="width:100%;margin-top:.9rem">Cambiar de cuenta</button>
  <button type="button" class="krave-logout" data-profile="logout">Cerrar sesión</button>
 </section></div>`);
function openSheet(id){$('#'+id).classList.add('open');document.body.style.overflow='hidden';}
function closeSheets(){$$('.sheet-backdrop').forEach(s=>s.classList.remove('open'));document.body.style.overflow='';}
window.kraveOpenAdmin=()=>{if(!sessionStorage.getItem('krave_admin')){if(typeof showToast==='function')showToast('Solo Admin');return;}refreshAdminUI();openSheet('adminSheet');};
function currentIdentity(){
  const mode=sessionStorage.getItem('krave_identity_mode');
  const adminToken=sessionStorage.getItem('krave_admin')||'';
  const userToken=localStorage.getItem('krave_user_session')||'';
  const admin=!!adminToken&&mode!=='user';
  if(admin&&userToken){try{localStorage.removeItem('krave_user_session');localStorage.removeItem('krave_user_profile');localStorage.removeItem('krave_level');sessionStorage.setItem('krave_identity_mode','admin');}catch(e){}}
  if(!admin&&mode==='user'&&adminToken){try{sessionStorage.removeItem('krave_admin');}catch(e){}}
  let user=null;
  if(!admin&&userToken){try{user=JSON.parse(localStorage.getItem('krave_user_profile')||'null');}catch(e){}}
  return{admin,user,name:admin?'Admin':(user?.name||user?.username||'Mi cuenta'),username:admin?'':(user?.username||''),mode:admin?'admin':(userToken?'user':'')};
}
window.kraveCurrentIdentity=currentIdentity;
/* Permisos por cuenta (los prende/apaga Admin en Cuentas). Si el perfil
   guardado es viejo y no trae permisos, se conservan los valores de
   arranque: Jerry sin Clientes, Pasu/Alejandro sin transferencia. */
function kravePermsOf(user){
  const username=String(user?.username||'').trim().toLowerCase().replace(/^@/,'');
  const p=(user&&user.permissions&&typeof user.permissions==='object')?user.permissions:{};
  const pay=(p.pay&&typeof p.pay==='object')?p.pay:{};
  return{
    clients:p.clients!=null?!!p.clients:(user&&user.canViewClients!=null?!!user.canViewClients:username!=='jerry'),
    vip:p.vip!=null?!!p.vip:true,
    pay:{
      bank:pay.bank!=null?!!pay.bank:!(username==='pasu'||username==='alejandro'),
      card:pay.card!=null?!!pay.card:true,
      binance:pay.binance!=null?!!pay.binance:true,
      usdt:pay.usdt!=null?!!pay.usdt:true
    }
  };
}
window.kravePermsOf=kravePermsOf;
function refreshAccessUI(){
  const id=currentIdentity();
  const perms=id.admin?{clients:true,vip:true}:kravePermsOf(id.user);
  if(!id.admin&&!perms.vip){try{sessionStorage.removeItem('krave_vip');sessionStorage.removeItem('krave_vip_pending');}catch(e){}}
  const vip=perms.vip&&sessionStorage.getItem('krave_vip')==='1';
  document.body.classList.toggle('krave-admin',id.admin);
  document.body.classList.toggle('krave-client',!id.admin);
  document.body.classList.toggle('krave-vip',vip);
  const meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.content=vip?'#000000':(document.documentElement.dataset.kraveTheme==='night'?'#071426':'#eaf4ff');
  $$('[data-admin-only]').forEach(el=>{el.hidden=!id.admin;});
  $$('[data-client-only]').forEach(el=>{el.hidden=id.admin;});
  const canClients=id.admin||(vip&&!!id.username&&perms.clients);
  document.body.classList.toggle('krave-no-clients',!id.admin&&!canClients);
  $$('[data-vip-clients]').forEach(el=>{el.hidden=!canClients;});
  const label=document.querySelector('.krave-masc-perfil-txt');if(label)label.textContent=id.admin?'Admin':id.name;
  const title=$('#profileTitle'),pname=$('#profileName'),sub=$('#profileSubtitle');
  if(title)title.textContent=id.name;
  if(pname)pname.textContent=id.name;
  if(sub)sub.textContent=id.admin?'Tu perfil y ajustes de KraveAI.':('Cuenta @'+id.username+' creada por Admin.');
  if(id.admin){
    const meter=$('#kraveCoinMeter');if(meter)meter.hidden=true;
    const amount=$('#kraveCoinAmount');if(amount)amount.textContent='—';
    document.body.classList.remove('krave-level-nuevo','krave-level-bronce','krave-level-plata','krave-level-oro','krave-level-diamante','krave-level-transforming','krave-level-transformed');
    document.body.classList.add('krave-level-supremo');
    const badge=$('#kraveLevelBadgeTop');
    if(badge){badge.hidden=false;badge.innerHTML='<svg class="krave-supremo-mark" viewBox="0 0 34 20" aria-hidden="true"><path d="M10 2 L18 17 L2 17 Z" fill="none" stroke="#8B5CF6" stroke-width="2.4" stroke-linejoin="round"/><path class="krave-supremo-inf" d="M19 10c2.2-3.2 5.8-3.2 7.2 0 1.4 3.2-1 5-3.6 3.2-2.6-1.8-2.6-4.6 0-6.4 2.6-1.8 5 0 3.6 3.2" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg><span class="krave-supremo-txt">SUPREMO</span>';badge.className='krave-level-badge-top lvl-supremo';badge.title='Admin Supremo · Kravion, el Supremo';}
    const card=$('#kraveLevelCard');
    if(card){card.hidden=false;card.className='krave-level-card lvl-supremo';}
    const lb=$('#kraveLevelBadge');if(lb)lb.innerHTML='<svg class="krave-supremo-mark" viewBox="0 0 34 20" aria-hidden="true"><path d="M10 2 L18 17 L2 17 Z" fill="none" stroke="#8B5CF6" stroke-width="2.4" stroke-linejoin="round"/><path class="krave-supremo-inf" d="M19 10c2.2-3.2 5.8-3.2 7.2 0 1.4 3.2-1 5-3.6 3.2-2.6-1.8-2.6-4.6 0-6.4 2.6-1.8 5 0 3.6 3.2" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg><span class="krave-supremo-txt">SUPREMO ULTRA</span>';
    const spent=$('#kraveLevelSpent');if(spent)spent.textContent='Kravion, el Supremo';
    const fill=$('#kraveLevelFill');if(fill)fill.style.width='100%';
    const next=$('#kraveLevelNext');if(next)next.textContent='Nivel máximo absoluto · por encima de Bronce, Plata, Oro y Diamante.';
    const ben=$('#kraveLevelBenefits');if(ben)ben.textContent='Control total de KraveAI · guardia, clientes, coins y pedidos.';
    const mascotName=$('#profileMascotName');if(mascotName)mascotName.textContent='Kravion, el Supremo';
  }else{
    document.body.classList.remove('krave-level-supremo');
  }
  if(window.kraveRefreshCoinMeter)window.kraveRefreshCoinMeter();
  if(!id.admin&&typeof showView==='function'){
    const forbidden=document.getElementById('view-accounts')?.classList.contains('active')||(!canClients&&document.getElementById('view-clients')?.classList.contains('active'));
    if(forbidden)showView('home');
  }
  return id;
}
window.kraveRefreshAccessUI=refreshAccessUI;
function refreshProfile(){
  const id=refreshAccessUI();
  $('#profileTitle').textContent=id.name;
  $('#profileName').textContent=id.name;
  $('#profileSubtitle').textContent=id.admin?'Tu perfil y ajustes de KraveAI.':('Cuenta @'+id.username+' creada por Admin.');
  $$('[data-admin-only]').forEach(b=>b.hidden=!id.admin);
  const src=$('#kraveMascotaPerfil'),dst=$('#profileMascot');
  if(dst&&window.kraveMascota)dst.innerHTML=(window.kraveMascota.enVIP&&window.kraveMascota.enVIP())?window.kraveMascota.enigmaHTML():window.kraveMascota.figura(window.kraveMascota.cfg(),'saludando');
  else if(src&&dst)dst.innerHTML=src.innerHTML;
  const name=$('#kraveMascotaNombre')?.textContent?.replace(/^✦\s*/,'');
  if(name)$('#profileMascotName').textContent=name;
  $('#profileAaState').textContent=(document.documentElement.dataset.fontScale||100)+'%';
  if(id.admin)refreshAccessUI();else if(kraveLevel)kraveApplyLevel(kraveLevel,kraveLevel.username);
  applyTheme(themeMode(),false);
}
function openProfile(){if(window.kraveSetNav)window.kraveSetNav('profile');refreshProfile();openSheet('profileSheet');}
window.kraveOpenProfile=openProfile;
window.kraveProfileChanged=function(){refreshProfile();refreshAdminUI();const id=currentIdentity();const label=document.querySelector('.krave-masc-perfil-txt');if(label)label.textContent=id.admin?'Admin':id.name;if(window.kraveRefreshCoinMeter)window.kraveRefreshCoinMeter(true);};
async function kraveLogout(nextMode){
  const id=currentIdentity();
  /* v232: al salir/cambiar cuenta, este teléfono deja de recibir avisos
     de la cuenta anterior (web push + Android nativo + campana). */
  if(window.kraveClearPushIdentity)await window.kraveClearPushIdentity().catch(()=>{});
  const userSession=localStorage.getItem('krave_user_session')||'';
  if(userSession)fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json','x-krave-user':userSession},body:JSON.stringify({action:'user-logout'})}).catch(()=>{});
  localStorage.removeItem('krave_user_session');localStorage.removeItem('krave_user_profile');
  sessionStorage.removeItem('krave_admin');sessionStorage.removeItem('krave_identity_mode');localStorage.removeItem('krave_level');sessionStorage.removeItem('krave_vip');sessionStorage.removeItem('krave_vip_pending');document.body.classList.remove('krave-vip');
  sessionStorage.setItem('krave_logged_out','1');
  if(window.kraveClearDirectSession)window.kraveClearDirectSession();
  closeSheets();
  if(window.kraveAdminChanged)window.kraveAdminChanged();
  const input=$('#passwordInput'),error=$('#errorMessage');
  if(input)input.value='';
  if(error)error.style.display='none';
  const mode=nextMode||(id.admin?'admin':'user');
  sessionStorage.setItem('krave_login_mode',mode);
  if(window.kraveOpenLogin)window.kraveOpenLogin(mode);
  else{document.body.classList.add('locked');$('#passwordModal')?.classList.add('show');}
  refreshAdminUI();refreshProfile();refreshAccessUI();
  if(typeof showToast==='function')showToast(nextMode?'Elige la cuenta':'Sesión cerrada');
}
window.kraveLogout=kraveLogout;
$$('[data-theme-mode]').forEach(b=>b.addEventListener('click',()=>applyTheme(b.dataset.themeMode)));
$$('[data-profile]').forEach(b=>b.addEventListener('click',async()=>{
  const k=b.dataset.profile;
  if(k==='logout'){
    const ok=window.kraveConfirmDecision?await window.kraveConfirmDecision({title:'¿Cerrar sesión?',body:'Se cerrará tu sesión de KraveAI en este teléfono.',yes:'Sí, cerrar sesión',no:'No, volver',danger:true}):true;
    if(ok){kraveLogout();}else{openProfile();}
    return;
  }
  if(k==='switch'){const id=currentIdentity();kraveLogout(id.admin?'user':'admin');return;}
  closeSheets();
  if(k==='mascot'&&window.kraveMascota)window.kraveMascota.abrirSelector();
  if(k==='aa')openSheet('aaSheet');
  if(k==='admin')window.kraveOpenAdmin();
  if(k==='accounts'&&window.kraveOpenAccountsPanel)window.kraveOpenAccountsPanel(true);
  if(k==='payments'&&window.openPayments)window.openPayments();
  if(k==='orders'&&window.openOrders)window.openOrders(true);
  if(k==='incidents'&&window.openIncidents)window.openIncidents(true);
  if(k==='wallet'&&window.openWallet)window.openWallet();
  if(k==='clients'&&typeof showView==='function')showView('clients');
  if(k==='sync')$('#adminSync')?.click();
}));
/* El avatar Admin abre perfil/ajustes; la mascota se cambia desde ahí. */
document.addEventListener('click',e=>{
  const btn=e.target.closest&&e.target.closest('#kraveMascotaPerfilBtn');
  if(!btn)return;
  e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();openProfile();
},true);
const profileLabelTimer=setInterval(()=>{
  const btn=$('#kraveMascotaPerfilBtn');
  if(btn){btn.setAttribute('aria-label','Perfil Admin y ajustes');btn.title='Perfil y ajustes';clearInterval(profileLabelTimer);}
},300);
setTimeout(()=>clearInterval(profileLabelTimer),10000);
$('#aaRange').addEventListener('input',e=>applyFontScale(e.target.value));
$$('#aaOptions button').forEach(b=>b.addEventListener('click',()=>applyFontScale(b.dataset.scale)));
applyFontScale(document.documentElement.dataset.fontScale||100);
$$('[data-close]').forEach(b=>b.addEventListener('click',closeSheets));
$$('.sheet-backdrop').forEach(s=>s.addEventListener('click',e=>{if(e.target!==s)return;if(s.id==='decisionSheet'&&decisionResolver)settleDecision(false);else closeSheets();}));
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeSheets();});
/* Header cliente: medidor de coins en vivo (sin campana ni Aa).
   Admin conserva campana/Aa. El saldo se consulta seguido para que
   recargas aprobadas y ajustes Admin se reflejen sin recargar. */
const right=$('.right-head');
if(right&&!$('#kraveCoinMeter')){
  right.insertAdjacentHTML('afterbegin',`<span class="krave-level-badge-top" id="kraveLevelBadgeTop" hidden>◆ Nuevo</span><button class="krave-coin-meter" id="kraveCoinMeter" type="button" hidden aria-label="Mis coins, ver saldo y recargar" title="Mis coins">
    <span class="krave-coin-orb" aria-hidden="true">🪙</span>
    <span class="krave-coin-main"><span class="krave-coin-line"><b id="kraveCoinAmount">—</b><small>coins</small></span><span class="krave-coin-track" aria-hidden="true"><i id="kraveCoinFill"></i></span></span>
    <span class="krave-coin-plus" aria-hidden="true">+</span>
  </button><span class="krave-bell" aria-hidden="true">🔔<i></i></span><button class="aa-btn" id="aaOpen" type="button" aria-label="Ajustar tamaño de letra">Aa</button>`);
}
$('#aaOpen')?.addEventListener('click',()=>openSheet('aaSheet'));
let kraveCoinBalance=null,kraveCoinFetching=false,kraveCoinLastFetch=0,kraveLevel=null;
/* Kravion celebración v208: imagen aprobada exacta en cápsula cristal.
   Aparece breve al enviar pedido y al subir de nivel, sin tapar pantalla. */
const kraveCelebrationQueue=[];let kraveCelebrationShowing=false;
function kraveShowNextCelebration(){
  if(kraveCelebrationShowing||!kraveCelebrationQueue.length)return;
  kraveCelebrationShowing=true;
  const item=kraveCelebrationQueue.shift();
  document.querySelector('.krave-kravion-celebration')?.remove();
  const el=document.createElement('div');
  el.className='krave-kravion-celebration is-'+item.kind;
  el.setAttribute('role','status');el.setAttribute('aria-live','polite');
  el.innerHTML='<span class="krave-kravion-capsule"><img src="/mascotas-animadas/kravion-celebracion.webp?v=208" alt="Kravion"></span><span class="krave-kravion-msg"><b></b><small></small></span>';
  el.querySelector('b').textContent=item.title;
  el.querySelector('small').textContent=item.text||'';
  document.body.appendChild(el);
  try{navigator.vibrate&&navigator.vibrate(item.kind==='level'?[18,50,24]:[12,35,16]);}catch(e){}
  requestAnimationFrame(()=>el.classList.add('show'));
  setTimeout(()=>{el.classList.remove('show');setTimeout(()=>{el.remove();kraveCelebrationShowing=false;kraveShowNextCelebration();},420);},item.kind==='level'?3600:3000);
}
window.kraveCelebrarKravion=function(kind,title,text){
  kraveCelebrationQueue.push({kind:kind||'order',title:title||'Pedido enviado',text:text||''});
  kraveShowNextCelebration();
};
function kraveApplyLevel(level,username){
  if(!level||typeof level!=='object')return;
  const id=currentIdentity();
  if(id.admin||!id.username)return;
  if(username&&String(username).toLowerCase()!==String(id.username).toLowerCase())return;
  if(level.username&&String(level.username).toLowerCase()!==String(id.username).toLowerCase())return;
  kraveLevel={...level,username:id.username};
  try{localStorage.setItem('krave_level',JSON.stringify(kraveLevel));}catch(e){}
  if(!id.admin&&id.username){
    const seenKey='krave_level_seen_rank_'+id.username;
    const seenRaw=localStorage.getItem(seenKey);
    const seenRank=seenRaw==null?null:Number(seenRaw);
    if(seenRank!=null&&Number(level.rank)>seenRank){
      window.kraveCelebrarKravion('level','¡Nuevo nivel: '+level.name+(level.rank>0?' VIP':'')+'!','Kravion se transformó contigo ✦');
    }
    try{localStorage.setItem(seenKey,String(level.rank));}catch(e){}
  }
  document.body.classList.remove('krave-level-nuevo','krave-level-bronce','krave-level-plata','krave-level-oro','krave-level-diamante','krave-level-supremo');
  document.body.classList.add('krave-level-'+level.id);
  const badge=$('#kraveLevelBadgeTop');
  if(badge){badge.hidden=id.admin;badge.textContent='◆ '+level.name+(level.rank>0?' VIP':'');badge.className='krave-level-badge-top lvl-'+level.id;}
  const card=$('#kraveLevelCard');
  if(card){
    card.hidden=id.admin;card.className='krave-level-card lvl-'+level.id;
    $('#kraveLevelBadge').textContent='◆ '+level.name+(level.rank>0?' VIP':'');
    $('#kraveLevelSpent').textContent=kraveCoinFmt(level.spentCoins)+' coins gastados';
    $('#kraveLevelFill').style.width=(level.progress||0)+'%';
    $('#kraveLevelNext').textContent=level.next?('Te faltan '+kraveCoinFmt(level.next.missingCoins)+' coins gastados para '+level.next.name+' ('+kraveCoinFmt(level.next.minSpent)+' en total)'):'Nivel máximo alcanzado ✦';
    $('#kraveLevelBenefits').textContent='Prioridad '+level.priority+' en soporte/rescate · recarga desde '+kraveCoinFmt(level.minRecharge)+' coins'+(level.rank>0?' · etiqueta anticipada en Actualizaciones':'');
  }
  /* Kravion entra normal y luego se transforma según nivel:
     brillo del color del nivel, sin tapar pantalla. Una vez por sesión/cuenta/nivel. */
  if(!id.admin&&level.rank>0){
    const key='krave_level_transformed_'+(id.username||'')+'_'+level.id;
    if(!sessionStorage.getItem(key)){
      sessionStorage.setItem(key,'1');
      setTimeout(()=>{
        document.body.classList.add('krave-level-transforming');
        try{navigator.vibrate&&navigator.vibrate([12,40,18]);}catch(e){}
        setTimeout(()=>{document.body.classList.remove('krave-level-transforming');document.body.classList.add('krave-level-transformed');},1600);
      },850);
    }else document.body.classList.add('krave-level-transformed');
  }
}
window.kraveApplyLevel=kraveApplyLevel;
try{const savedLevel=JSON.parse(localStorage.getItem('krave_level')||'null');if(savedLevel?.username)setTimeout(()=>kraveApplyLevel(savedLevel,savedLevel.username),50);else if(savedLevel)localStorage.removeItem('krave_level');}catch(e){}
function kraveCoinFmt(v){return Number(v||0).toLocaleString('es-MX',{minimumFractionDigits:0,maximumFractionDigits:2});}
function kraveUpdateCoinMeter(walletOrCoins){
  const meter=$('#kraveCoinMeter'),amount=$('#kraveCoinAmount'),fill=$('#kraveCoinFill');
  if(!meter||!amount)return;
  if(currentIdentity().admin)return;
  if(walletOrCoins&&typeof walletOrCoins==='object'&&walletOrCoins.level)kraveApplyLevel(walletOrCoins.level,walletOrCoins.username);
  const raw=(walletOrCoins&&typeof walletOrCoins==='object')?walletOrCoins.coins:walletOrCoins;
  if(raw==null||!isFinite(Number(raw)))return;
  const coins=Math.max(0,Number(raw)),previous=kraveCoinBalance;
  kraveCoinBalance=coins;
  amount.textContent=kraveCoinFmt(coins);
  meter.setAttribute('aria-label','Mis coins: '+kraveCoinFmt(coins)+' coins. Tocar para recargar');
  if(fill){
    const pct=coins<=0?3:Math.min(100,Math.max(7,Math.sqrt(coins/50000)*100));
    fill.style.width=pct.toFixed(1)+'%';
  }
  if(previous!=null&&coins!==previous){
    meter.classList.remove('coin-up','coin-down');
    void meter.offsetWidth;
    meter.classList.add(coins>previous?'coin-up':'coin-down');
    setTimeout(()=>meter.classList.remove('coin-up','coin-down'),1100);
  }
}
window.kraveUpdateCoinMeter=kraveUpdateCoinMeter;
async function kraveRefreshCoinMeter(force=false){
  const meter=$('#kraveCoinMeter');if(!meter)return;
  const id=currentIdentity(),userSession=localStorage.getItem('krave_user_session')||'';
  const client=!id.admin&&!!userSession;
  meter.hidden=!client;
  if(!client){kraveCoinBalance=null;return;}
  const now=Date.now();
  if(kraveCoinFetching||(!force&&now-kraveCoinLastFetch<6000))return;
  /* Egress: en Mis coins el refresco de wallet ya actualiza este medidor;
     el polling lite no se duplica. Al volver a la pestaña (force) sí. */
  if(!force&&document.getElementById('walletBalanceCoins'))return;
  kraveCoinFetching=true;kraveCoinLastFetch=now;
  const expectedUsername=id.username;
  try{
    const r=await fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json','x-krave-user':userSession},body:JSON.stringify({action:'wallet',lite:true})});
    const d=await r.json().catch(()=>({}));
    const still=currentIdentity();
    if(r.ok&&d.wallet&&!still.admin&&still.username===expectedUsername&&localStorage.getItem('krave_user_session')===userSession){kraveUpdateCoinMeter(d.wallet);if(d.level)kraveApplyLevel(d.level,d.wallet.username);}
  }catch(e){/* conserva el último saldo visible */}
  finally{kraveCoinFetching=false;}
}
window.kraveRefreshCoinMeter=kraveRefreshCoinMeter;
$('#kraveCoinMeter')?.addEventListener('click',()=>{if(window.openWallet)window.openWallet();});
kraveRefreshCoinMeter(true);
setInterval(()=>{if(!document.hidden)kraveRefreshCoinMeter();},30000);
addEventListener('focus',()=>kraveRefreshCoinMeter(true));
document.addEventListener('visibilitychange',()=>{if(!document.hidden)kraveRefreshCoinMeter(true);});
/* Inicio: todas las redes en una pantalla; al tocar entra directo a su pedido.
   Clientes en vivo NO van en inicio: solo en Admin. */
const home=$('#view-home');
if(home&&!$('.krave-approved-hero')){
  /* Imagen aprobada exacta: hero KraveAI + robot, sin campo de idea.
     Debajo solo logos de redes (burbujas cristal); cada logo entra directo a su menú/pedido. */
  $$('#view-home .section-title').forEach(t=>t.classList.add('krave-hide-home'));
  const ai=$('#aiPrompt'); if(ai&&ai.parentElement)ai.parentElement.classList.add('krave-ai-row');
  const grid=$('#socialGrid');
  if(grid){
    grid.insertAdjacentHTML('beforebegin',`
   <section class="krave-approved-hero" aria-label="KraveAI">
     <span class="krave-eyebrow2">✦ TU ASISTENTE IA</span>
     <h1>Hola de nuevo<br>¿Listo para<br><span>crecer hoy?</span></h1>
     <p>Conecta tus redes y deja que<br>KraveAI haga el resto.</p>
     <button class="krave-connect-now" type="button">Conectar ahora <span>→</span></button>
     <img class="krave-approved-robot" src="/icons/robot-512.png" alt="" aria-hidden="true">
     <span class="krave-robot-tag">✦ KraveAI</span>
     <i class="krave-spark s1">✦</i><i class="krave-spark s2">+</i><i class="krave-spark s3">✦</i>
   </section>
   <div class="krave-network-head"><div><h2>Elige una red</h2><p>Toca una burbuja para conectar</p></div></div>`);
    grid.insertAdjacentHTML('afterend',`<div class="krave-secure"><span class="krave-secure-ic">🛡</span><div><b>Conexión segura</b><p>Tus cuentas siempre protegidas</p></div><span class="krave-secure-arrows">››</span></div>`);
    const order=['freefire','instagram','tiktok','youtube','facebook','x','whatsapp'];
    const cards=$$('#socialGrid .card');
    cards.sort((a,b)=>{
      const ai=order.indexOf(a.dataset.net),bi=order.indexOf(b.dataset.net);
      return (ai<0?99:ai)-(bi<0?99:bi);
    }).forEach((card,i)=>{
      grid.appendChild(card);
      if(!card.querySelector('.krave-plus'))card.insertAdjacentHTML('beforeend','<span class="krave-plus">+</span><span class="krave-connect">'+(card.dataset.net==='freefire'?'Likes ♥':'Conectar')+'</span>');
    });
    grid.classList.add('krave-main-nets');
    $('.krave-connect-now')?.addEventListener('click',()=>grid.scrollIntoView({behavior:'smooth',block:'center'}));
  }
}
/* Red directa: sin submenú intermedio. Al tocar un logo se entra
   al menú/pedido de esa red, con sus servicios dentro y el mejor preseleccionado. */
function openNetworkDirect(key){
  if(!key||key==='missu')return;
  const vip=document.body.classList.contains('krave-vip');
  const card=document.querySelector('#socialGrid [data-net="'+key+'"]');
  $$('#socialGrid .card').forEach(c=>c.classList.toggle('net-active',c.dataset.net===key));
  if(card){card.classList.remove('net-error');const lbl=card.querySelector('.krave-connect');if(lbl)lbl.textContent='Conectar';}
  if(vip&&card)card.classList.add('net-connecting');
  closeSheets();
  try{
    if(!window.openSmmCatalog)throw new Error('catalogo_no_disponible');
    window.openSmmCatalog(key,'');
    if(vip){try{navigator.vibrate&&navigator.vibrate([10,40,15]);}catch(_){}}
  }catch(e){
    if(card){card.classList.add('net-error');const lbl=card.querySelector('.krave-connect');if(lbl)lbl.textContent='No se pudo abrir · Reintentar';}
  }finally{
    if(card)setTimeout(()=>card.classList.remove('net-connecting'),650);
  }
}
/* VIP v201: brillo especular sigue al dedo + skeleton si el grid tardara */
(function(){
  const grid=$('#socialGrid');if(!grid)return;
  if(!grid.children.length)grid.innerHTML='<div class="krave-skeleton"></div>'.repeat(6);
  let tick=false;
  grid.addEventListener('pointermove',e=>{
    if(!document.body.classList.contains('krave-vip')||tick)return;
    const card=e.target.closest&&e.target.closest('#socialGrid .card');if(!card)return;
    tick=true;requestAnimationFrame(()=>{tick=false;const r=card.getBoundingClientRect();
      card.style.setProperty('--x',(((e.clientX-r.left)/r.width)*100)+'%');
      card.style.setProperty('--y',(((e.clientY-r.top)/r.height)*100)+'%');});
  },{passive:true});
})();
document.addEventListener('krave:open-network',e=>openNetworkDirect(e.detail));
document.addEventListener('click',e=>{
  const card=e.target.closest&&e.target.closest('#socialGrid [data-net]');
  if(card&&card.dataset.net!=='missu'){e.preventDefault();e.stopPropagation();if(document.body.classList.contains('krave-vip')){try{navigator.vibrate&&navigator.vibrate(10);}catch(_){}}openNetworkDirect(card.dataset.net);}
},true);
/* Sidebar desktop propuesta 3 */
if(!$('.krave-sidebar')){
  document.body.insertAdjacentHTML('beforeend',`<aside class="krave-sidebar" aria-label="Menú KraveAI">
   <button type="button" class="active" data-side="home">⌂ Inicio</button>
   <button type="button" data-side="orders" data-client-only hidden>📦 Pedidos</button>
   <button type="button" data-side="coins" data-client-only hidden>🪙 Mis coins</button>
   <button type="button" data-side="services" data-admin-only hidden>▦ Servicios</button>
   <button type="button" data-side="clients" data-vip-clients hidden>👥 Clientes</button>
   <button type="button" data-side="accounts" data-admin-only hidden>🪙 Cuentas</button>
   <button type="button" data-side="admin" data-admin-only hidden>👑 Precios Premium</button>
   <button type="button" data-side="aa">Aa&nbsp; Tamaño de letra</button>
   <button type="button" data-side="profile">⚙️ Perfil y ajustes</button>
   <div class="side-note" data-admin-only hidden><b>✦ IA Activa</b><p>Servicios conectados en vivo.</p><button type="button" data-side="admin">Precios →</button></div></aside>`);
  $$('.krave-sidebar [data-side]').forEach(b=>b.addEventListener('click',()=>{
    $$('.krave-sidebar [data-side]').forEach(x=>x.classList.toggle('active',x===b));
    const k=b.dataset.side;
    if(k==='home'&&typeof showView==='function')showView('home');
    if(k==='orders'&&window.openOrders)window.openOrders(true);
    if(k==='coins'&&window.openWallet)window.openWallet();
    if(k==='clients'&&typeof showView==='function')showView('clients');
    if(k==='accounts'&&window.kraveOpenAccountsPanel)window.kraveOpenAccountsPanel(true);
    if(k==='services'&&window.openSmmCatalog)window.openSmmCatalog(null,'');
    if(k==='admin')window.kraveOpenAdmin();
    if(k==='aa')openSheet('aaSheet');
    if(k==='profile')openProfile();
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
fetch('/krave-catalog/meta.json').then(r=>r.json()).then(d=>{const el=$('#metricServices');if(el&&(d.totalCatalog||d.total))el.textContent=Number(d.totalCatalog||d.total).toLocaleString('es-MX');})
 .catch(()=>{const el=$('#metricServices');if(el)el.textContent='—';});
/* Menú según cuenta:
   Cliente: Inicio · Pedidos · Mis coins · Perfil.
   Admin: Inicio · Pedidos · Clientes · Cuentas. */
const navLabels={home:['⌂','Inicio'],orders:['📦','Pedidos'],coins:['🪙','Mis coins'],profile:['👤','Perfil'],clients:['👥','Clientes'],accounts:['👑','Admin']};
$$('.nav .item').forEach(el=>{const label=navLabels[el.dataset.go];if(label)el.innerHTML='<span class="nav-ic">'+label[0]+'</span><span>'+label[1]+'</span>';});
refreshAccessUI();
/* Precios: usa la misma sesión Admin de la entrada, sin pedir otra clave */
async function adminApi(action,token,body={}){
  /* v213: cargando solo si Admin hizo una acción o acaba de cambiar
     de página; el refresco silencioso de Cuentas no lo dispara. */
  const silent=['pricing-config','balance'].includes(action);
  const userLoad=/^(admin-(create|update|adjust|set)-|admin-ig-own-(muse-enable|update|test|run-queue|task-)|approve-recharge|reject-recharge|order-status|set-pricing-config)$/.test(action)||(action==='catalog'&&body&&body.refresh);
  const loadReason=silent?null:userLoad?'user':(window.kraveKravionLoadingArmed&&window.kraveKravionLoadingArmed()?'navigation':null);
  const loadToken=loadReason&&window.kraveKravionLoadingStart?window.kraveKravionLoadingStart(loadReason):null;
  try{
    const r=await fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json','x-krave-admin':token},body:JSON.stringify({action,...body})});
    const d=await r.json().catch(()=>({})); if(!r.ok){const e=new Error(kraveBrandText(d.error||'KraveAI no pudo completar la acción'));e.checkpointUrl=d.checkpointUrl||'';e.needSession=!!d.needSession;e.retryAfterMinutes=d.retryAfterMinutes||0;e.data=d;throw e;} return d;
  }finally{ if(window.kraveKravionLoadingStop)window.kraveKravionLoadingStop(loadToken); }
}
const escHtml=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtCoins=v=>Number(v||0).toLocaleString('es-MX',{minimumFractionDigits:0,maximumFractionDigits:2});
const KRAVE_INTERNAL_ERROR_RE=/too many subrequests|subrequests? by single worker|worker invocation|KV (?:put|get|delete)\(\)|put\(\) limit exceeded|supabase (?:get|put|delete) \d+|storage[_ -]?limit|failed to fetch|networkerror|fetch failed|internal server error|service unavailable|bad gateway|gateway timeout|error 1\d{3}\b/i;const kraveIsInternalError=s=>KRAVE_INTERNAL_ERROR_RE.test(String(s??''));const kraveBrandText=s=>{const raw=String(s??'');if(kraveIsInternalError(raw))return 'KraveAI está actualizando el seguimiento';if(/not enough funds|insufficient funds|insufficient balance|balance is too low/i.test(raw))return 'Saldo operativo insuficiente; coins regresados';return raw.replace(/respuesta\s+del\s+proveedor/gi,'Respuesta de soporte KraveAI').replace(/respuesta\s+de\s+soporte(?!\s+KraveAI)/gi,'Respuesta de soporte KraveAI').replace(/smm\s*provider/gi,'KraveAI').replace(/\bSMM\w*\b/gi,'KraveAI').replace(/\bprovider\b/gi,'KraveAI').replace(/\bproveedor\b/gi,'KraveAI');};const kravePublicOrderError=s=>{const raw=String(s??'').trim();return !raw||kraveIsInternalError(raw)?'':kraveBrandText(raw);};
const fmtDateTime=v=>{if(!v)return'—';const d=new Date(v);return isNaN(d)?String(v):d.toLocaleString('es-MX',{day:'2-digit',month:'short',hour:'numeric',minute:'2-digit'});};
let decisionResolver=null;
function kraveConfirmDecision({title,body,yes='Sí, confirmar',no='No, volver',danger=false}={}){
 return new Promise(resolve=>{
  decisionResolver=resolve;
  $('#decisionTitle').textContent=title||'Confirmar';
  $('#decisionBody').innerHTML=body||'';
  const y=$('#decisionYes'),n=$('#decisionNo');
  y.textContent=yes;n.textContent=no;y.classList.toggle('danger',!!danger);
  openSheet('decisionSheet');
 });
}
function settleDecision(value){closeSheets();const r=decisionResolver;decisionResolver=null;if(r)r(!!value);}
$('#decisionYes')?.addEventListener('click',()=>settleDecision(true));
$('#decisionNo')?.addEventListener('click',()=>settleDecision(false));
$('#decisionClose')?.addEventListener('click',()=>settleDecision(false));
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&decisionResolver)settleDecision(false);});
window.kraveConfirmDecision=kraveConfirmDecision;

/* Visor de comprobante dentro de la app: iOS deja en blanco los enlaces data: en pestaña nueva. */
let receiptObjectUrl='';
function receiptBlobUrl(dataUrl){
 const m=String(dataUrl||'').match(/^data:(image\/(?:png|jpeg|webp)|application\/pdf);base64,([A-Za-z0-9+/=\s]+)$/);
 if(!m)return'';
 try{const bin=atob(m[2].replace(/\s/g,'')),bytes=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);return URL.createObjectURL(new Blob([bytes],{type:m[1]}));}catch{return'';}
}
function kraveOpenReceipt(receipt,code=''){
 const dataUrl=receipt?.dataUrl||'';if(!dataUrl){showToast('Comprobante no disponible');return;}
 document.getElementById('receiptSheet')?.remove();
 if(receiptObjectUrl)URL.revokeObjectURL(receiptObjectUrl);
 receiptObjectUrl=receiptBlobUrl(dataUrl);
 const isPdf=dataUrl.startsWith('data:application/pdf');
 const src=receiptObjectUrl||dataUrl;
 const wrap=document.createElement('div');wrap.className='sheet-backdrop open krave-receipt-backdrop';wrap.id='receiptSheet';wrap.setAttribute('role','dialog');wrap.setAttribute('aria-modal','true');
 wrap.innerHTML=`<section class="krave-sheet krave-receipt-sheet"><div class="sheet-head"><div><h2>🧾 Comprobante</h2><p>${escHtml(code||receipt.name||'Pago recibido')}</p></div><button class="sheet-close" id="receiptClose" aria-label="Cerrar">×</button></div><div class="krave-receipt-view">${isPdf?`<iframe title="Comprobante PDF" src="${src}"></iframe>`:`<img alt="Comprobante de pago" src="${src}">`}</div><div class="krave-receipt-actions"><a class="krave-decision-yes" href="${src}" target="_blank" rel="noopener">Abrir completo</a><a class="krave-decision-no" href="${src}" download="${escHtml(receipt.name||(isPdf?'comprobante.pdf':'comprobante.jpg'))}">Descargar</a></div></section>`;
 document.body.appendChild(wrap);
 const close=()=>{wrap.remove();if(receiptObjectUrl){URL.revokeObjectURL(receiptObjectUrl);receiptObjectUrl='';}};
 wrap.querySelector('#receiptClose').onclick=close;
 wrap.addEventListener('click',e=>{if(e.target===wrap)close();});
}
window.kraveOpenReceipt=kraveOpenReceipt;

let accountsLoading=false,accountsSignature='',accountsCycle=0,accountsOrdersCache=null;const kraveReceiptCache=new Map();
const accountsExpanded=new Set();
function orderStatusLabel(o){
 const raw=String(o.providerStatus||o.status||'').toLowerCase();
 if(/completed/.test(raw))return['✅ Completado','done'];
 if(/partial/.test(raw))return['🟡 Parcial','warn'];
 if(/cancel|refund|reject/.test(raw))return['❌ Cancelado / regresado','bad'];
 if(/progress|processing|in progress/.test(raw))return['🔵 En proceso','live'];
 if(/pending|sent/.test(raw)||o.providerOrder)return['🟠 Pendiente','warn'];
 if(/receipt/.test(raw)||o.paymentStatus==='receipt_uploaded')return['🧾 Comprobante recibido','warn'];
 if(/await|pending_payment|esperando/.test(raw)||o.paymentStatus==='pending')return['⏳ Esperando pago','warn'];
 return['📦 '+(o.status||'Registrado'),'live'];
}
function accountOrderCard(o){
 const[st,cls]=orderStatusLabel(o),qty=Number(o.quantity||0),delivered=o.remains!=null?Math.max(0,qty-Number(o.remains)):(o.delivered==null?null:Number(o.delivered)),pct=qty&&delivered!=null?Math.min(100,Math.round(delivered/qty*100)):o.percent;
 return `<article class="krave-account-order">
  <div class="krave-account-order-top"><span class="krave-order-status ${cls}">${escHtml(st)}</span><small>${escHtml(fmtDateTime(o.createdAt))}</small></div>
  <b>${escHtml(kraveBrandText(o.serviceName||'Servicio KraveAI'))}</b>
  <div class="krave-account-order-grid"><span><small>Cantidad</small><b>${Number(o.quantity||0).toLocaleString('es-MX')}</b></span><span><small>Entregado</small><b>${delivered==null?'—':delivered.toLocaleString('es-MX')}</b></span><span><small>Faltan</small><b>${o.remains==null?'—':Number(o.remains).toLocaleString('es-MX')}</b></span><span><small>Coins</small><b>🪙 ${fmtCoins(o.coinsCharged||o.amountCoins||Number(o.amountMXN||0)*10)}</b></span></div>
  ${pct!=null?`<div class="krave-order-progress"><i style="width:${Math.max(0,Math.min(100,pct))}%"></i></div><small>${pct}% entregado</small>`:''}
  <p>${o.link?`<a href="${escHtml(o.link)}" target="_blank" rel="noopener">🔗 Abrir enlace</a><br>`:''}${o.providerOrder?`Pedido KraveAI #${escHtml(o.providerOrder)} · `:''}Actualizado ${escHtml(fmtDateTime(o.lastCheckedAt||o.updatedAt))}${o.coinsRefunded?`<br>Regresados: 🪙 ${fmtCoins(o.coinsRefunded)} coins`:''}${kravePublicOrderError(o.lastError)?`<br><span class="krave-order-error">⚠️ ${escHtml(kravePublicOrderError(o.lastError))}</span>`:''}</p>
  ${o.providerOrder?`<button type="button" class="krave-mini-btn" data-account-order-refresh="${escHtml(o.id)}">↻ Consultar</button>`:''}
 </article>`;
}
let kraveAiTeamObserver=null;
function kraveSyncAiTeamMascot(box){
 const panel=box?.querySelector('.krave-ai-team');
 if(kraveAiTeamObserver){kraveAiTeamObserver.disconnect();kraveAiTeamObserver=null;}
 if(!panel||!sessionStorage.getItem('krave_admin')){document.body.classList.remove('krave-ai-team-visible');return;}
 const sync=visible=>document.body.classList.toggle('krave-ai-team-visible',!!(visible&&panel.open&&sessionStorage.getItem('krave_admin')));
 if(!('IntersectionObserver' in window)){sync(true);panel.addEventListener('toggle',()=>sync(true));return;}
 kraveAiTeamObserver=new IntersectionObserver(entries=>sync(entries.some(e=>e.isIntersecting)),{threshold:0.01});
 kraveAiTeamObserver.observe(panel);
 panel.addEventListener('toggle',()=>{
  const r=panel.getBoundingClientRect();
  sync(r.bottom>0&&r.top<window.innerHeight);
 });
}
async function refreshAccountsPanel(opts={}){
 const token=sessionStorage.getItem('krave_admin')||'',box=$('#adminAccountsPanel');
 if(!box)return;
 if(!token){box.innerHTML='<div class="svc">Entra como Admin para ver Cuentas.</div>';return;}
 if(accountsLoading)return;
 accountsLoading=true;
 const refreshBtn=$('#accountsRefresh');if(refreshBtn)refreshBtn.disabled=true;
 const scrollY=window.scrollY;
 const coinInputs={},balanceInputs={},passwordInputs={};const aiTestState={text:box.querySelector('#aiTeamTestText')?.value||'',html:box.querySelector('#aiTeamTestOut')?.innerHTML||''};const ownIgInputs={museUsername:box.querySelector('#ownIgMuseUsername')?.value||'',link:box.querySelector('#ownIgLink')?.value||'',comment:box.querySelector('#ownIgComment')?.value||'',account:box.querySelector('#ownIgAccount')?.value||''};box.querySelectorAll('[data-coin-input]').forEach(i=>{if(i.value)coinInputs[i.dataset.coinInput]=i.value;});box.querySelectorAll('[data-balance-input]').forEach(i=>{if(i.value)balanceInputs[i.dataset.balanceInput]=i.value;});box.querySelectorAll('[data-password-input]').forEach(i=>{if(i.value)passwordInputs[i.dataset.passwordInput]=i.value;});
 try{
  const refreshOrders=opts.refreshOrders!=null?!!opts.refreshOrders:(accountsCycle%3===0);accountsCycle++;
  let ordersError='';
  const[usersData,rechargeData,ordersData,ownIgData,reserveData,aiTeamData]=await Promise.all([
   adminApi('admin-list-users',token),
   adminApi('recharges',token).catch(()=>({recharges:[]})),
   adminApi('orders',token,{refresh:refreshOrders}).then(d=>{accountsOrdersCache=Array.isArray(d.orders)?d.orders:[];try{localStorage.setItem('krave_admin_orders_cache',JSON.stringify(accountsOrdersCache.slice(0,100)));}catch(_){}return d;}).catch(e=>{ordersError=kraveBrandText(e.message||'No se pudieron actualizar los pedidos');if(!accountsOrdersCache){try{accountsOrdersCache=JSON.parse(localStorage.getItem('krave_admin_orders_cache')||'[]');}catch(_){accountsOrdersCache=[];}}return{orders:accountsOrdersCache||[]};}),
   adminApi('admin-ig-own-list',token).catch(e=>({accounts:[],tasks:[],ownIgError:e.message||'No se pudo leer el estado'})),
   adminApi('admin-reserve',token).catch(()=>null),
   adminApi('admin-ai-team',token).catch(()=>null)
  ]);
  const users=usersData.users||[],recharges=rechargeData.recharges||[],orders=ordersData.orders||[],ownIgAccounts=ownIgData.accounts||[],ownIgTasks=ownIgData.tasks||[],ownIgQueue=ownIgData.queue||{},ownIgError=ownIgData.ownIgError||'';
  const ownIgReady=a=>!!(a.mode==='muse'&&a.ready);
  const ownIgReadyAccounts=ownIgAccounts.filter(ownIgReady),ownIgConnected=ownIgAccounts.filter(a=>a.mode==='muse');
  const ownIgBanner=ownIgError?['bad','🔴 No se pudo leer el estado de Instagram',ownIgError+' · Toca Actualizar arriba.']:ownIgReadyAccounts.length?['ok','🟢 '+ownIgReadyAccounts.map(a=>'@'+a.username).join(', ')+' · ACTIVA · esperando orden','Sesión confirmada en el navegador de Muse · Al entrar un pedido comentará sola en el enlace exacto, con ritmo humano.']:ownIgConnected.length?['warn','🟠 '+ownIgConnected.map(a=>'@'+a.username).join(', ')+' · NO activa todavía',ownIgConnected.map(a=>'@'+a.username+': '+(!a.active?'está pausada':a.sessionStatus==='vencida'?'sesión vencida, vuelve a iniciar sesión en Instagram':'esperando que el navegador confirme la sesión')).join(' · ')]:['bad','🔴 Ninguna cuenta de Instagram activa','Añade una cuenta abajo e inicia sesión en Instagram desde el navegador. Solo se marcará activa cuando la sesión se confirme de verdad.'];
  const ownIgMiniState=(()=>{try{return JSON.parse(localStorage.getItem('krave_own_ig_mini')||'{}')||{};}catch(_){return{};}})();
  const ownIgMiniHtml=`<aside class="krave-ig-mini ${ownIgMiniState.min?'min':''}" id="ownIgMini" style="${Number.isFinite(ownIgMiniState.x)&&Number.isFinite(ownIgMiniState.y)?`left:${Math.max(6,ownIgMiniState.x)}px;top:${Math.max(6,ownIgMiniState.y)}px;right:auto;bottom:auto;`:''}" aria-label="Perfiles de Instagram">
    <div class="krave-ig-mini-head" id="ownIgMiniHead"><span>📸 <b>Perfiles IG</b><small>${ownIgReadyAccounts.length} activa(s) · ${ownIgQueue.waiting||0} en cola</small></span><button type="button" id="ownIgMiniToggle" aria-label="${ownIgMiniState.min?'Expandir':'Minimizar'} ventana">${ownIgMiniState.min?'＋':'−'}</button></div>
    <div class="krave-ig-mini-body">${ownIgAccounts.length?ownIgAccounts.map(a=>{const ready=ownIgReady(a);const st=ready?'🟢 Activa · esperando orden':a.sessionStatus==='vencida'?'❌ Sesión vencida':a.mode==='muse'?'🟠 Esperando inicio de sesión':'⚠️ No activa · añádela en el navegador';return `<div class="krave-ig-mini-profile"><span class="krave-ig-mini-avatar">${escHtml((a.username||'?').slice(0,1).toUpperCase())}</span><span class="krave-ig-mini-meta"><b>@${escHtml(a.username)}</b><small>${st}</small></span><a href="https://www.instagram.com/${ready?escHtml(a.username)+'/':'accounts/login/'}" target="_blank" rel="noopener">Abrir</a></div>`;}).join(''):'<p>Sin perfiles todavía. Añade una cuenta abajo.</p>'}<small class="krave-ig-mini-note">Sesiones guardadas en el navegador de Muse · cola automática</small></div>
  </aside>`;
  const signature=JSON.stringify({ownIgAccounts,ownIgTasks,ownIgError,ordersError,reserveData,aiTeamData,users,recharges:recharges.map(({receipt,...r})=>r),orders:orders.map(o=>({id:o.id,username:o.username,status:o.status,providerStatus:o.providerStatus,delivered:o.delivered,remains:o.remains,percent:o.percent,coinsCharged:o.coinsCharged,coinsRefunded:o.coinsRefunded,lastError:o.lastError,createdAt:o.createdAt}))});
  const liveLabel=$('#accountsLiveAt');
  if(opts.silent&&signature===accountsSignature&&liveLabel){liveLabel.textContent='En vivo · actualizado '+fmtDateTime(new Date().toISOString());return;}
  accountsSignature=signature;
  const byUser=new Map(users.map(u=>[u.username,u]));
  const pending=recharges.filter(r=>['pending','receipt_uploaded'].includes(r.status)).sort((a,b)=>((b.status==='receipt_uploaded')-(a.status==='receipt_uploaded'))||String(b.createdAt||'').localeCompare(String(a.createdAt||'')));
  const decided=recharges.filter(r=>['approved','rejected'].includes(r.status)).sort((a,b)=>String(b.approvedAt||b.rejectedAt||b.createdAt||'').localeCompare(String(a.approvedAt||a.rejectedAt||a.createdAt||'')));
  const ordersByUser=new Map();orders.forEach(o=>{const k=o.username||'Admin';if(!ordersByUser.has(k))ordersByUser.set(k,[]);ordersByUser.get(k).push(o);});
  const pendingCoins=pending.reduce((a,r)=>a+Number(r.coinsToCredit||r.coins||0),0);
  const dueText=r=>r.amountDue!=null?Number(r.amountDue).toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:4})+' '+(r.currencyDue||'MXN'):'$'+Number(r.amountMXN||0).toFixed(2)+' MXN';
  const pendingHtml=pending.length?pending.map(r=>{
   const u=byUser.get(r.username),current=Number(r.accountCoins??u?.coins??0),coins=Number(r.coinsToCredit||r.coins||0),after=Number(r.balanceAfterCoins??(current+coins));
   return `<article class="krave-pending-payment ${r.status==='receipt_uploaded'?'has-receipt':''}">
    <div class="krave-pending-top"><span>${r.status==='receipt_uploaded'?'🧾 Comprobante recibido':'⏳ Código generado · esperando pago'}</span><small>${escHtml(fmtDateTime(r.createdAt))}</small></div>
    <h3>${escHtml(r.accountName||u?.name||r.username)} <small>@${escHtml(r.username)}</small></h3>
    <div class="krave-payment-code">${escHtml(r.code)}</div>
    <p><b>Método:</b> ${escHtml(r.methodLabel||r.method||'Pago')}<br><b>Debe haber pagado:</b> ${escHtml(dueText(r))}${r.currencyDue==='USDT'?' (= $'+Number(r.amountMXN||0).toFixed(2)+' MXN)':''}<br><b>Le corresponden:</b> <span class="krave-coins-big">🪙 ${fmtCoins(coins)} coins</span><br><b>Saldo:</b> ${fmtCoins(current)} → <b>${fmtCoins(after)} coins</b></p>
    ${(r.receipt||r.hasReceipt)?`<button type="button" class="krave-receipt-preview" data-receipt-code="${escHtml(r.code)}" aria-label="Ver comprobante completo">${r.receipt?.dataUrl?(r.receipt.dataUrl.startsWith('data:application/pdf')?'<span>📄 Comprobante PDF<br><b>Toca para verlo</b></span>':`<img alt="Comprobante de pago" src="${escHtml(r.receipt.dataUrl)}"><span>🔎 Toca para ampliar</span>`):'<span>🧾 Comprobante recibido<br><b>Cargando vista…</b></span>'}</button>`:'<p class="krave-payment-warning">Sin comprobante en la app. Confirma primero que el pago llegó a tu Binance/banco con este código.</p>'}
    <div class="krave-yesno"><button type="button" class="krave-no-btn" data-recharge-no="${escHtml(r.code)}">No</button><button type="button" class="krave-yes-btn" data-recharge-yes="${escHtml(r.code)}">Sí, acreditar</button></div>
   </article>`;}).join(''):'<div class="krave-empty">No hay pagos por código esperando tu decisión.</div>';
  const userCard=(u,isAdmin=false)=>{
   const list=ordersByUser.get(u.username)||[],expanded=accountsExpanded.has(u.username),visible=expanded?list:list.slice(0,3);
   const active=list.filter(o=>o.providerOrder&&!/completed|cancel|refund/i.test(o.providerStatus||o.status||'')).length;
   const spent=list.reduce((a,o)=>a+Number(o.coinsCharged||o.amountCoins||0)-Number(o.coinsRefunded||0),0);
   return `<details class="krave-client-account krave-client-fold">
    <summary class="krave-client-head"><span><b>${escHtml(u.name||u.username)}</b><small>@${escHtml(u.username)} · ${isAdmin?'Admin':(u.active?'Activa':'Desactivada')}${u.level?' · ◆ '+escHtml(u.level.name)+(u.level.rank>0?' VIP':'')+' · '+fmtCoins(u.level.spentCoins)+' gastados':''}</small></span>${isAdmin?'':`<span class="krave-client-balance"><small>Saldo</small><b>🪙 ${fmtCoins(u.coins)} coins</b></span>`}</summary>
    ${isAdmin?'':`<div class="krave-manual-coins"><input class="input" type="number" step="1" inputmode="numeric" placeholder="Coins a sumar o restar" data-coin-input="${escHtml(u.username)}" value="${escHtml(coinInputs[u.username]||'')}"><button type="button" class="krave-yes-btn" data-user-apply-coins="${escHtml(u.username)}">Aplicar</button></div>
    <div class="krave-exact-coins"><label>Saldo exacto</label><div class="krave-manual-coins"><input class="input" type="number" min="0" max="1000000" step="any" inputmode="decimal" placeholder="Escribe el saldo final" data-balance-input="${escHtml(u.username)}" value="${escHtml(balanceInputs[u.username]||'')}"><button type="button" class="krave-yes-btn" data-user-set-balance="${escHtml(u.username)}">Guardar saldo</button></div><button type="button" class="krave-cancel-coins" data-user-cancel-coins="${escHtml(u.username)}" ${Number(u.coins||0)>0?'':'disabled'}>Cancelar coins (dejar en 0)</button></div>
    <div class="krave-client-password"><label>Nueva clave del cliente</label><div class="krave-manual-coins"><input class="input" type="text" placeholder="Escribe la nueva contraseña (mín. 6)" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" data-password-input="${escHtml(u.username)}" value="${escHtml(passwordInputs[u.username]||'')}"><button type="button" class="krave-yes-btn" data-user-reset="${escHtml(u.username)}">Guardar clave</button></div><small>Se ve lo que escribes. Al guardarla, la cuenta queda activa y entra con esa clave.</small></div>
    ${(()=>{const pm=kravePermsOf(u);const sw=(key,label,on)=>`<label class="krave-perm-row"><span>${label}</span><span class="krave-switch"><input type="checkbox" data-user-perm="${escHtml(u.username)}" data-perm="${key}" ${on?'checked':''} aria-label="${label} para @${escHtml(u.username)}"><i></i></span><b>${on?'Prendido':'Apagado'}</b></label>`;return `<div class="krave-client-perms"><label>🔐 Permisos de esta cuenta</label><small>Prende o apaga y se guarda al instante. Clientes vive dentro de VIP: si VIP está apagado, tampoco ve Clientes.</small>${sw('clients','👥 Clientes',pm.clients)}${sw('vip','✦ VIP',pm.vip)}${sw('pay.bank','🏦 Transferencia',pm.pay.bank)}${sw('pay.card','💳 Tarjeta',pm.pay.card)}${sw('pay.binance','🟡 Binance',pm.pay.binance)}${sw('pay.usdt','💵 USDT',pm.pay.usdt)}</div>`;})()}
    <div class="krave-client-actions"><button type="button" data-user-toggle="${escHtml(u.username)}" data-active="${u.active?'0':'1'}">${u.active?'Desactivar':'Activar'}</button><button type="button" data-user-delete="${escHtml(u.username)}">Borrar</button></div>`}
    <div class="krave-client-orders-head"><span><b>📦 Pedidos de ${escHtml(u.name||u.username)}</b><small>${list.length} en historial · ${active} activo(s) · 🪙 ${fmtCoins(spent)} coins usados</small></span></div>
    ${list.length?visible.map(accountOrderCard).join(''):'<div class="krave-empty">Todavía no tiene pedidos.</div>'}
    ${list.length>3?`<button type="button" class="krave-history-toggle" data-history-toggle="${escHtml(u.username)}" aria-expanded="${expanded}">${expanded?'Ocultar historial':'Ver más historial ('+(list.length-3)+' más)'}</button>`:''}
   </details>`;
  };
  const adminOrders=ordersByUser.get('Admin')||[];
  box.innerHTML=`
   <div class="krave-live-bar"><span class="krave-live-dot"></span><b>En vivo</b><small id="accountsLiveAt">Actualizado ${escHtml(fmtDateTime(new Date().toISOString()))}</small></div>
   <div class="krave-accounts-summary krave-admin-tiles"><span class="${pending.length?'krave-attention':''}"><small>🧾 Pagos por decidir</small><b>${pending.length}</b></span><span><small>👥 Clientes</small><b>${users.length}</b></span><span><small>📦 Pedidos</small><b>${orders.length}</b></span></div>
   ${reserveData?(()=>{const r=reserveData,dot=r.level==='verde'?'🟢':r.level==='amarillo'?'🟡':'🔴',money=v=>v==null?'—':'$'+Number(v).toFixed(2)+' USD';
     return `<div class="krave-reserve krave-reserve-${escHtml(r.level||'rojo')}" role="status" aria-label="Semáforo de reserva">
      <div class="krave-reserve-head"><b>${dot} Reserva ${escHtml(r.level||'')}</b><small>Guardia activa: ningún pedido se cobra si su costo real no cabe en el saldo</small></div>
      <div class="krave-reserve-grid">
       <span><small>Saldo operativo</small><b>${money(r.balanceUSD)}</b></span>
       <span><small>Coins en circulación</small><b>🪙 ${fmtCoins(r.coinsInCirculation)}</b></span>
       <span><small>Cubre Pequeño video</small><b>${r.combosCoveredVideo==null?'—':r.combosCoveredVideo}</b></span>
       <span><small>Cubre Pequeño foto</small><b>${r.combosCoveredPhoto==null?'—':r.combosCoveredPhoto}</b></span>
      </div>
      <small class="krave-reserve-rule">Costo real hoy: Pequeño video ${money(r.comboSmallVideoCostUSD)} · Pequeño foto ${money(r.comboSmallPhotoCostUSD)} (usan servicios distintos). Disponible con colchón: video ${money(r.availableVideoUSD)} · foto ${money(r.availablePhotoUSD)}${r.heldUSD>0?' · apartado en combos en curso: '+money(r.heldUSD):''}. Rojo: saldo &lt; $10 o &lt; 2 Pequeños de la variante cara · Amarillo: &lt; $25 o &lt; 5 · Verde: lo demás.</small>
     </div>`;})():''}
   ${aiTeamData?`<details class="krave-accounts-section krave-admin-fold krave-ai-team" open><summary><span>🧠 Equipo de IAs KraveAI</span><small>${escHtml(aiTeamData.version||'')} · ${aiTeamData.roles?.length||0} roles · auditoría activa</small></summary>
    <p class="krave-section-note">Las IAs proponen y preparan; el cerebro verifica margen, reserva y permisos. <b>Ninguna cobra, acredita ni reembolsa sola.</b></p>
    <div class="krave-ai-grid">${(aiTeamData.roles||[]).map(r=>`<article class="krave-ai-card"><div><span>${escHtml(r.icon||'🤖')}</span><b>${escHtml(r.name)}</b><em>${escHtml(r.status||'sin datos')}</em></div><p>${escHtml(r.scope||'')}</p><strong>${escHtml(r.metric||'Sin datos')}</strong><small>${escHtml(r.detail||'')}</small>${r.lastAction?`<small>Última acción: ${escHtml(fmtDateTime(r.lastAction.at))} · ${escHtml(r.lastAction.summary||'')}</small>`:'<small>Sin acciones auditadas todavía</small>'}</article>`).join('')}</div>
    <div class="krave-ai-router"><label>Probar enrutamiento del cerebro</label><div><input class="input" id="aiTeamTestText" placeholder="Ej. recomienda Instagram seguidores con 10000 coins" autocomplete="off" value="${escHtml(aiTestState.text||'')}"><button type="button" class="krave-yes-btn" id="aiTeamTestBtn">Enrutar</button></div><div id="aiTeamTestOut" class="krave-ai-out">${aiTestState.html||''}</div></div>
    ${(aiTeamData.audit||[]).length?`<details class="krave-decided"><summary>Últimas decisiones auditadas (${aiTeamData.audit.length})</summary>${aiTeamData.audit.slice(0,10).map(a=>`<div class="krave-decided-row"><span><b>${escHtml(a.role)}</b><small>${escHtml(fmtDateTime(a.at))} · @${escHtml(a.username||'')}</small></span><span>${escHtml(a.summary||'')}</span></div>`).join('')}</details>`:'<p class="krave-section-note">Auditoría: sin decisiones todavía.</p>'}
   </details>`:''}
   ${ordersError?`<div class="krave-admin-alert">⚠️ Pedidos: mostrando el último dato real (${orders.length}). ${escHtml(ordersError)}</div>`:''}
   ${pending.length?`<div class="krave-admin-alert">🔔 Tienes ${pending.length} pago(s) esperando tu Sí o No.</div>`:'<div class="krave-admin-ok">✅ Todo tranquilo. Nada esperando tu decisión.</div>'}

   <details class="krave-accounts-section krave-admin-fold" ${pending.length?'open':''}><summary><span>🧾 Pagos</span><small>${pending.length?pending.length+' esperando tu Sí/No':'Nada pendiente'}</small></summary><p class="krave-section-note">Revisa el comprobante y toca Sí o No. Nada se acredita solo.</p>${pendingHtml}
   ${decided.length?`<details class="krave-decided"><summary>Ver pagos ya decididos (${decided.length})</summary>${decided.slice(0,10).map(r=>`<div class="krave-decided-row"><span><b>${escHtml(r.code)}</b><small>${escHtml(r.accountName||r.username)} · @${escHtml(r.username)}</small></span><b>${r.status==='approved'?'✅ 🪙 '+fmtCoins(r.coinsCredited||r.coins)+' coins':'❌ Rechazado'}</b></div>`).join('')}</details>`:''}</details>
   <details class="krave-accounts-section krave-admin-fold" open><summary><span>👥 Clientes</span><small>Toca un cliente para ver coins y pedidos</small></summary>
    <details class="krave-create-client krave-create-fold"><summary>➕ Crear cliente</summary><div><input class="input" id="newUserName" placeholder="Nombre" autocomplete="off"><input class="input" id="newUsername" placeholder="usuario" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off"><input class="input" id="newUserPassword" type="text" placeholder="Contraseña visible (mín. 6)" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false"><button class="krave-yes-btn" id="createUserBtn" type="button">Crear cuenta activa</button></div><small class="krave-create-note">La cuenta nueva se crea <b>activa</b>: entra de inmediato con su usuario y esa clave.</small></details>
    ${users.length?users.map(u=>userCard(u)).join(''):'<div class="krave-empty">Aún no hay clientes creados.</div>'}
    ${adminOrders.length?userCard({username:'Admin',name:'Admin',active:true,coins:0},true):''}
   </details>
   <details class="krave-accounts-section krave-admin-fold" id="ownIgSection"><summary><span>📸 Cuentas propias</span><small>${ownIgReadyAccounts.length?'🟢 '+ownIgReadyAccounts.length+' activa(s)':'🔴 Sin activar'}</small></summary><div class="krave-ig-status-banner ${ownIgBanner[0]}" id="ownIgStatusBanner" role="status"><b>${escHtml(ownIgBanner[1])}</b><small>${escHtml(ownIgBanner[2])}</small></div>
    <p class="krave-section-note">Añade una cuenta <b>tuya</b> desde el navegador y queda <b>esperando orden</b>: cuando un cliente pida un servicio sobre una foto o reel, tu cuenta <b>va y comenta sola exactamente en ese enlace</b> con un comentario natural según la foto. <b>Ritmo humano:</b> máximo 8 comentarios al día por cuenta, espera aleatoria de 12 a 25 min entre comentarios y pausa de noche (23:00–07:00).</p>
    <div class="krave-create-client"><b>➕ Añadir cuenta · navegador de Muse</b><div>
      <input class="input" id="ownIgMuseUsername" placeholder="@usuario de tu cuenta" value="${escHtml(ownIgInputs.museUsername||'')}" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off">
      <button class="krave-yes-btn" id="ownIgMuseEnable" type="button">➕ Añadir cuenta y abrir Instagram</button>
      <div id="ownIgMuseMsg"></div>
    </div><small class="krave-create-note"><b>Como en Muse:</b> toca <b>Añadir cuenta</b> y se abre la página principal de Instagram. Inicia sesión normal ahí y resuelve código o verificación si lo pide. La <b>sesión queda guardada en el perfil del navegador de Muse</b>; KraveAI guarda la cuenta y su <b>cola de comentarios</b>. Para que la sesión quede en ese navegador, abre KraveAI <b>dentro de Muse</b>. Al confirmarse verás 🟢 <b>ACTIVA · esperando orden</b> y comentará sola cada pedido en el enlace exacto.</small></div>
    ${ownIgAccounts.length?ownIgAccounts.map(a=>{
      const st=ownIgReady(a)?['🟢 Activa · esperando orden','Sesión confirmada en el navegador de Muse'+(a.museLastSeenAt?' · confirmado '+fmtDateTime(a.museLastSeenAt):'')]:a.mode!=='muse'?['⚠️ No activa','Añádela con el botón de arriba e inicia sesión en Instagram desde el navegador.']:a.sessionStatus==='vencida'?['❌ Sesión vencida','Vuelve a iniciar sesión en Instagram desde el navegador.']:['🟠 Esperando inicio de sesión','Todavía no está activa: falta confirmar la sesión en el navegador.'];
      return `<article class="krave-client-account"><div class="krave-client-head"><span><b>@${escHtml(a.username)}</b><small>${escHtml(a.label||'Cuenta propia')} · ${a.active?'Habilitada':'Pausada'} · ${Number(a.tasksDone||0)} comentario(s) publicados</small></span><span class="krave-client-balance"><small class="krave-ig-pill ${ownIgReady(a)?'ok':a.mode==='muse'?'warn':'bad'}">${st[0]}</small><b>${a.autoComment?'🤖 Comenta pedidos sola':'Comentarios automáticos apagados'}</b></span></div>
      <p class="krave-section-note">${escHtml(st[1])}${a.lastError?'<br>⚠️ '+escHtml(a.lastError):''}</p>
      <div class="krave-client-actions">${a.mode==='muse'?`<a class="krave-history-toggle" href="https://www.instagram.com/accounts/login/" target="_blank" rel="noopener">📸 Abrir Instagram</a>`:`<button type="button" data-own-ig-muse-register="${escHtml(a.username)}">➕ Añadir en navegador</button>`}<button type="button" data-own-ig-toggle="${escHtml(a.id)}" data-active="${a.active?'0':'1'}">${a.active?'Pausar':'Activar'}</button><button type="button" data-own-ig-delete="${escHtml(a.id)}">Quitar</button></div></article>`;}).join(''):'<div class="krave-empty">🔴 Sin cuentas todavía. Añade una arriba; solo se verá 🟢 ACTIVA cuando su sesión se confirme en el navegador.</div>'}
    <div class="krave-create-client"><b>Prueba real: comentar ahora</b><div>
      <select class="input" id="ownIgAccount">${ownIgAccounts.filter(a=>ownIgReady(a)).map(a=>`<option value="${escHtml(a.id)}" ${ownIgInputs.account===a.id?'selected':''}>@${escHtml(a.username)} 🟢 activa</option>`).join('')||'<option value="">Primero añade una cuenta activa</option>'}</select>
      <input class="input" id="ownIgLink" placeholder="Enlace de la foto o reel" value="${escHtml(ownIgInputs.link||'')}" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off">
      <input class="input" id="ownIgComment" placeholder="Comentario (vacío = natural según la foto)" value="${escHtml(ownIgInputs.comment||'')}" maxlength="220" autocomplete="off">
      <button class="krave-yes-btn" id="ownIgTest" type="button">Comentar ahora con mi cuenta</button>
    </div><small class="krave-create-note">Entra a la cola y comenta sola en el enlace exacto, con ritmo humano.</small></div>
    ${ownIgTasks.some(t=>t.status==='queued')?`<p class="krave-section-note">⏳ <b>${ownIgQueue.waiting||ownIgTasks.filter(t=>t.status==='queued').length} comentario(s) en cola exacta</b>${ownIgQueue.museWaiting?' · 🆓 '+ownIgQueue.museWaiting+' para el navegador de Muse':''}${ownIgQueue.nextAttemptAt?' · siguiente intento '+escHtml(fmtDateTime(ownIgQueue.nextAttemptAt)):''}. Sale solo con ritmo humano; no tienes que abrir la app.</p><button type="button" class="krave-history-toggle" id="ownIgRunQueue">Procesar cola ahora</button>`:ownIgAccounts.some(a=>ownIgReady(a))?'<p class="krave-section-note">✅ Cuenta activa esperando orden. Al entrar un pedido de foto/reel comentará sola en el enlace exacto.</p>':''}
    ${ownIgTasks.length?ownIgTasks.slice(0,10).map(t=>{
      const label=t.status==='done'?'✅ Comentó sola':t.status==='queued'?(t.processor==='muse'?'⏳ En cola · navegador Muse':'⏳ En cola'):t.status==='posting'?'✍️ Comentando…':t.status==='failed'?'❌ No se pudo':t.status==='ready'?'🟠 Lista para pegar':'⏭️ Saltada';
      const origin=t.source==='pedido'?('Pedido '+(t.orderId||'')+(t.client?' · cliente @'+t.client:'')):t.source==='prueba'?'Prueba':'Manual';
      return `<article class="krave-client-account"><div class="krave-client-head"><span><b>${label} · @${escHtml(t.username)}</b><small>${escHtml(origin)} · ${escHtml(fmtDateTime(t.completedAt||t.createdAt))}</small></span></div><p><b>Comentario:</b> ${escHtml(t.comment)}<br><a href="${escHtml(t.link)}" target="_blank" rel="noopener">Abrir publicación exacta${t.shortcode?' ('+escHtml(t.shortcode)+')':''}</a>${t.error?'<br><small>⚠️ '+escHtml(t.error)+'</small>':''}</p><div class="krave-client-actions">${t.status==='ready'?`<button type="button" data-own-ig-copy="${escHtml(t.id)}">Copiar comentario</button><button type="button" data-own-ig-done="${escHtml(t.id)}">Ya comenté</button><button type="button" data-own-ig-skip="${escHtml(t.id)}">Saltar</button>`:''}${['failed','queued'].includes(t.status)?`<button type="button" data-own-ig-retry="${escHtml(t.id)}">Reintentar ahora</button>`:''}</div></article>`;}).join(''):'<div class="krave-empty">Sin comentarios todavía. Haz la primera prueba arriba.</div>'}
   </details>`;
  if(opts.focusOwnIg){const sec=$('#ownIgSection');if(sec)sec.open=true;const bnr=$('#ownIgStatusBanner');if(bnr)setTimeout(()=>bnr.scrollIntoView({behavior:'smooth',block:'center'}),60);}
  const ownIgMini=$('#ownIgMini'),ownIgMiniToggle=$('#ownIgMiniToggle'),ownIgMiniHead=$('#ownIgMiniHead');
  const ownIgMiniSave=patch=>{try{const cur=JSON.parse(localStorage.getItem('krave_own_ig_mini')||'{}')||{};localStorage.setItem('krave_own_ig_mini',JSON.stringify({...cur,...patch}));}catch(_){}};
  if(ownIgMini&&ownIgMiniToggle)ownIgMiniToggle.onclick=e=>{e.stopPropagation();const min=!ownIgMini.classList.contains('min');ownIgMini.classList.toggle('min',min);ownIgMiniToggle.textContent=min?'＋':'−';ownIgMiniToggle.setAttribute('aria-label',(min?'Expandir':'Minimizar')+' ventana');ownIgMiniSave({min});};
  if(ownIgMini&&ownIgMiniHead){let drag=null;ownIgMiniHead.addEventListener('pointerdown',e=>{if(e.target.closest('button'))return;const r=ownIgMini.getBoundingClientRect();drag={dx:e.clientX-r.left,dy:e.clientY-r.top};ownIgMiniHead.setPointerCapture(e.pointerId);});ownIgMiniHead.addEventListener('pointermove',e=>{if(!drag)return;const x=Math.min(Math.max(6,e.clientX-drag.dx),innerWidth-ownIgMini.offsetWidth-6),y=Math.min(Math.max(6,e.clientY-drag.dy),innerHeight-ownIgMini.offsetHeight-6);ownIgMini.style.left=x+'px';ownIgMini.style.top=y+'px';ownIgMini.style.right='auto';ownIgMini.style.bottom='auto';});ownIgMiniHead.addEventListener('pointerup',()=>{if(!drag)return;drag=null;const r=ownIgMini.getBoundingClientRect();ownIgMiniSave({x:Math.round(r.left),y:Math.round(r.top)});});}
  const ownIgById=new Map(ownIgTasks.map(t=>[t.id,t]));
  const ownIgBusy=(btn,on,text)=>{if(!btn)return;btn.disabled=on;if(text)btn.textContent=text;};
  const ownIgMuseEnable=$('#ownIgMuseEnable');if(ownIgMuseEnable)ownIgMuseEnable.onclick=async()=>{
   const username=$('#ownIgMuseUsername').value.trim().replace(/^@/,'');
   const museMsg=(html)=>{const m=$('#ownIgMuseMsg');if(m)m.innerHTML=html?('<p class="krave-section-note">'+html+'</p>'):'';};
   if(!username){museMsg('❌ Escribe el <b>@usuario</b> de la cuenta que quieres añadir.');showToast('Escribe el @usuario');$('#ownIgMuseUsername').focus();return;}
   /* Abrir Instagram en el mismo gesto del toque: si KraveAI está
      dentro de Muse, la sesión queda en el perfil de ese navegador. */
   const igWin=window.open('https://www.instagram.com/accounts/login/','_blank');
   ownIgBusy(ownIgMuseEnable,true,'Añadiendo cuenta…');
   museMsg('📸 Se abrió Instagram: inicia sesión normal con <b>@'+escHtml(username)+'</b> y resuelve código o verificación si lo pide. La sesión queda guardada en el navegador de Muse y la cuenta entra a la cola de KraveAI.');
   try{const d=await adminApi('admin-ig-own-muse-enable',token,{username,loginRequested:true});
    if(!igWin)museMsg('📸 Cuenta añadida a la cola. <a href="https://www.instagram.com/accounts/login/" target="_blank" rel="noopener"><b>Toca aquí para abrir Instagram</b></a>, inicia sesión normal y resuelve la verificación. Después vuelve a KraveAI: al confirmarse la sesión verás 🟢 ACTIVA.');
    showToast(d.message||'📸 Cuenta añadida: inicia sesión en Instagram');accountsSignature='';await refreshAccountsPanel({refreshOrders:false,focusOwnIg:true});}
   catch(e){museMsg('❌ '+escHtml(e.message));showToast('❌ '+e.message);ownIgBusy(ownIgMuseEnable,false,'➕ Añadir cuenta y abrir Instagram');}
  };
  box.querySelectorAll('[data-own-ig-muse-register]').forEach(b=>b.onclick=()=>{const input=$('#ownIgMuseUsername');if(input)input.value=b.dataset.ownIgMuseRegister||'';if(ownIgMuseEnable)ownIgMuseEnable.click();});
  box.querySelectorAll('[data-own-ig-toggle]').forEach(b=>b.onclick=async()=>{try{await adminApi('admin-ig-own-update',token,{id:b.dataset.ownIgToggle,active:b.dataset.active==='1'});accountsSignature='';refreshAccountsPanel({refreshOrders:false});}catch(e){showToast('❌ '+e.message);}});
  box.querySelectorAll('[data-own-ig-delete]').forEach(b=>b.onclick=async()=>{const ok=await kraveConfirmDecision({title:'¿Quitar esta cuenta?',body:'Se quitará de KraveAI y se borran sus tareas. Tu Instagram no se toca.',yes:'Sí, quitar',no:'No, volver',danger:true});if(!ok)return;try{await adminApi('admin-ig-own-update',token,{id:b.dataset.ownIgDelete,delete:true});accountsSignature='';refreshAccountsPanel({refreshOrders:false});}catch(e){showToast('❌ '+e.message);}});
  const ownIgTest=$('#ownIgTest');if(ownIgTest)ownIgTest.onclick=async()=>{
   const accountId=$('#ownIgAccount').value,link=$('#ownIgLink').value.trim(),comment=$('#ownIgComment').value.trim();
   if(!accountId){showToast('Primero añade una cuenta activa en el navegador');return;}
   if(!link){showToast('Pega el enlace de la foto o reel');return;}
   ownIgBusy(ownIgTest,true,'Verificando sesión y comentando…');
   try{const d=await adminApi('admin-ig-own-test',token,{accountId,link,comment});showToast(d.message||'✅ Comentario publicado');accountsSignature='';await refreshAccountsPanel({refreshOrders:false,focusOwnIg:true});}
   catch(e){showToast('❌ '+e.message);ownIgBusy(ownIgTest,false,'Comentar ahora con mi cuenta');accountsSignature='';refreshAccountsPanel({refreshOrders:false});}
  };
  const ownIgRunQueue=$('#ownIgRunQueue');if(ownIgRunQueue)ownIgRunQueue.onclick=async()=>{ownIgBusy(ownIgRunQueue,true,'Procesando cola…');try{const d=await adminApi('admin-ig-own-run-queue',token);showToast(d.processed?'✅ Cola procesada':'⏳ Aún en espera por límite seguro');}catch(e){showToast('❌ '+e.message);}accountsSignature='';refreshAccountsPanel({refreshOrders:false});};
  box.querySelectorAll('[data-own-ig-retry]').forEach(b=>b.onclick=async()=>{b.disabled=true;b.textContent='Comentando…';try{const d=await adminApi('admin-ig-own-task-retry',token,{id:b.dataset.ownIgRetry});showToast(d.message||'✅ Comentario publicado');}catch(e){showToast('❌ '+e.message);}accountsSignature='';refreshAccountsPanel({refreshOrders:false});});
  box.querySelectorAll('[data-own-ig-copy]').forEach(b=>b.onclick=async()=>{const t=ownIgById.get(b.dataset.ownIgCopy);if(!t)return;try{await navigator.clipboard.writeText(t.comment);showToast('📋 Comentario copiado. Abre Instagram y pégalo.');}catch{showToast('Copia este comentario: '+t.comment);}});
  box.querySelectorAll('[data-own-ig-done]').forEach(b=>b.onclick=async()=>{try{await adminApi('admin-ig-own-task-complete',token,{id:b.dataset.ownIgDone,result:'done'});showToast('✅ Comentario registrado');accountsSignature='';refreshAccountsPanel({refreshOrders:false});}catch(e){showToast('❌ '+e.message);}});
  box.querySelectorAll('[data-own-ig-skip]').forEach(b=>b.onclick=async()=>{try{await adminApi('admin-ig-own-task-complete',token,{id:b.dataset.ownIgSkip,result:'skipped'});accountsSignature='';refreshAccountsPanel({refreshOrders:false});}catch(e){showToast('❌ '+e.message);}});
  const rechargeByCode=new Map(pending.map(r=>[r.code,r]));
  box.querySelectorAll('[data-receipt-code]').forEach(b=>{
   const code=b.dataset.receiptCode;
   const hydrate=async()=>{
    const r=rechargeByCode.get(code);if(!r)return null;
    if(r.receipt?.dataUrl)return r.receipt;
    if(kraveReceiptCache.has(code)){r.receipt=kraveReceiptCache.get(code);return r.receipt;}
    try{const d=await adminApi('admin-receipt',token,{kind:'recharge',code});if(d.receipt?.dataUrl){kraveReceiptCache.set(code,d.receipt);r.receipt=d.receipt;return d.receipt;}}catch(e){}
    return null;
   };
   /* La vista previa se hidrata una vez por comprobante (caché local),
      no en cada refresco de Cuentas. */
   hydrate().then(receipt=>{if(receipt?.dataUrl&&document.body.contains(b))b.innerHTML=receipt.dataUrl.startsWith('data:application/pdf')?'<span>📄 Comprobante PDF<br><b>Toca para verlo</b></span>':'<img alt="Comprobante de pago" src="'+escHtml(receipt.dataUrl)+'"><span>🔎 Toca para ampliar</span>';});
   b.onclick=async()=>{const receipt=await hydrate();const r=rechargeByCode.get(code);if(receipt)kraveOpenReceipt(receipt,code);else showToast('Comprobante no disponible');};
  });
  box.querySelectorAll('[data-recharge-yes]').forEach(b=>b.onclick=async()=>{
   const r=rechargeByCode.get(b.dataset.rechargeYes);if(!r)return;
   const u=byUser.get(r.username),current=Number(r.accountCoins??u?.coins??0),coins=Number(r.coinsToCredit||r.coins||0),after=Number(r.balanceAfterCoins??(current+coins));
   const ok=await kraveConfirmDecision({title:'¿Sí llegó este pago?',body:`Cliente: <b>${escHtml(r.accountName||u?.name||r.username)} (@${escHtml(r.username)})</b><br>Código: <b>${escHtml(r.code)}</b><br>Pago: <b>${escHtml(dueText(r))}</b> por ${escHtml(r.methodLabel||r.method||'pago')}<br><br>Le corresponden <b>🪙 ${fmtCoins(coins)} coins</b>.<br>Su saldo pasará de <b>${fmtCoins(current)}</b> a <b>${fmtCoins(after)} coins</b>.`,yes:'Sí, acreditar coins',no:'No, volver'});
   if(!ok)return;
   b.disabled=true;try{let d;try{d=await adminApi('approve-recharge',token,{code:r.code,confirm:true});}catch(e){if(!e.data?.needsFraudOverride)throw e;const ok2=await kraveConfirmDecision({title:'⚠️ Comprobante repetido',body:escHtml(e.message)+'<br><br>¿Seguro que llegó OTRO pago y acreditas igual?',yes:'Sí, acreditar igual',no:'No, volver',danger:true});if(!ok2){b.disabled=false;return;}d=await adminApi('approve-recharge',token,{code:r.code,confirm:true,fraudOverride:true});}showToast('✅ 🪙 '+fmtCoins(coins)+' coins acreditados a @'+r.username+' · Saldo '+fmtCoins(d.wallet.coins));accountsSignature='';await refreshAccountsPanel({refreshOrders:false});}catch(e){showToast('❌ '+e.message);b.disabled=false;}
  });
  box.querySelectorAll('[data-recharge-no]').forEach(b=>b.onclick=async()=>{
   const r=rechargeByCode.get(b.dataset.rechargeNo);if(!r)return;
   const ok=await kraveConfirmDecision({title:'¿No llegó este pago?',body:`Se rechazará el código <b>${escHtml(r.code)}</b> de <b>${escHtml(r.accountName||r.username)} (@${escHtml(r.username)})</b> y <b>no</b> se acreditarán los 🪙 ${fmtCoins(r.coinsToCredit||r.coins)} coins.`,yes:'Sí, rechazar',no:'No, volver',danger:true});
   if(!ok)return;
   b.disabled=true;try{await adminApi('reject-recharge',token,{code:r.code,confirm:true});showToast('❌ Pago rechazado · no se acreditaron coins');accountsSignature='';await refreshAccountsPanel({refreshOrders:false});}catch(e){showToast('❌ '+e.message);b.disabled=false;}
  });
  box.querySelectorAll('[data-user-apply-coins]').forEach(b=>b.onclick=async()=>{
   const username=b.dataset.userApplyCoins,u=byUser.get(username),input=box.querySelector(`[data-coin-input="${CSS.escape(username)}"]`),coins=Math.round(Number(input?.value||0));
   if(!coins){showToast('Escribe cuántos coins sumar o restar');input?.focus();return;}
   const current=Number(u?.coins||0),after=current+coins;
   if(after<0){showToast('❌ El saldo no puede quedar negativo');return;}
   const ok=await kraveConfirmDecision({title:coins>0?'¿Sumar coins?':'¿Restar coins?',body:`Cliente: <b>${escHtml(u?.name||username)} (@${escHtml(username)})</b><br>${coins>0?'Sumar':'Restar'}: <b>🪙 ${fmtCoins(Math.abs(coins))} coins</b><br>Saldo: <b>${fmtCoins(current)} → ${fmtCoins(after)} coins</b>`,yes:coins>0?'Sí, sumar':'Sí, restar',no:'No, volver',danger:coins<0});
   if(!ok)return;
   b.disabled=true;try{const d=await adminApi('admin-adjust-coins',token,{username,coins,confirm:true,note:'Ajuste Admin desde Cuentas'});showToast('🪙 Saldo @'+username+': '+fmtCoins(d.wallet.coins)+' coins');accountsSignature='';await refreshAccountsPanel({refreshOrders:false});}catch(e){showToast('❌ '+e.message);b.disabled=false;}
  });
  box.querySelectorAll('[data-user-set-balance]').forEach(b=>b.onclick=async()=>{
   const username=b.dataset.userSetBalance,u=byUser.get(username),input=box.querySelector(`[data-balance-input="${CSS.escape(username)}"]`);
   const balanceCoins=Math.round(Number(input?.value)*100)/100;
   if(input?.value===''||!Number.isFinite(balanceCoins)||balanceCoins<0||balanceCoins>1000000){showToast('Escribe el saldo exacto final (0 a 1,000,000 coins)');input?.focus();return;}
   const current=Number(u?.coins||0),delta=Math.round((balanceCoins-current)*100)/100;
   if(!delta){showToast('Ese ya es su saldo exacto');return;}
   const ok=await kraveConfirmDecision({title:'¿Guardar saldo exacto?',body:`Cliente: <b>${escHtml(u?.name||username)} (@${escHtml(username)})</b><br>Saldo: <b>🪙 ${fmtCoins(current)} → ${fmtCoins(balanceCoins)} coins</b><br>Cambio: <b>${delta>0?'+':'−'}${fmtCoins(Math.abs(delta))} coins</b>`,yes:'Sí, guardar saldo',no:'No, volver',danger:delta<0});
   if(!ok)return;
   b.disabled=true;try{const d=await adminApi('admin-set-coins',token,{username,balanceCoins,mode:'set',confirm:true,note:'Saldo exacto fijado por Admin desde Cuentas'});showToast('🪙 Saldo exacto @'+username+': '+fmtCoins(d.wallet.coins)+' coins');accountsSignature='';await refreshAccountsPanel({refreshOrders:false});}catch(e){showToast('❌ '+e.message);b.disabled=false;}
  });
  box.querySelectorAll('[data-user-cancel-coins]').forEach(b=>b.onclick=async()=>{
   const username=b.dataset.userCancelCoins,u=byUser.get(username),current=Number(u?.coins||0);
   if(!(current>0)){showToast('Ya tiene 0 coins');return;}
   const ok=await kraveConfirmDecision({title:'¿Cancelar sus coins?',body:`Cliente: <b>${escHtml(u?.name||username)} (@${escHtml(username)})</b><br>Se cancelarán <b>🪙 ${fmtCoins(current)} coins</b>.<br>Saldo: <b>${fmtCoins(current)} → 0 coins</b>`,yes:'Sí, cancelar coins',no:'No, volver',danger:true});
   if(!ok)return;
   b.disabled=true;try{const d=await adminApi('admin-set-coins',token,{username,mode:'cancel',confirm:true,note:'Coins cancelados por Admin desde Cuentas'});showToast('🪙 Coins cancelados @'+username+' · Saldo '+fmtCoins(d.wallet.coins));accountsSignature='';await refreshAccountsPanel({refreshOrders:false});}catch(e){showToast('❌ '+e.message);b.disabled=false;}
  });
  box.querySelectorAll('[data-history-toggle]').forEach(b=>b.onclick=()=>{const u=b.dataset.historyToggle;accountsExpanded.has(u)?accountsExpanded.delete(u):accountsExpanded.add(u);accountsSignature='';refreshAccountsPanel({refreshOrders:false,silent:true});});
  box.querySelectorAll('[data-account-order-refresh]').forEach(b=>b.onclick=async()=>{b.disabled=true;b.textContent='Consultando…';try{await adminApi('order-status',token,{id:b.dataset.accountOrderRefresh});accountsSignature='';await refreshAccountsPanel({refreshOrders:false});}catch(e){showToast('❌ '+e.message);b.disabled=false;b.textContent='↻ Consultar';}});
  box.querySelectorAll('[data-user-toggle]').forEach(b=>b.onclick=async()=>{await adminApi('admin-update-user',token,{username:b.dataset.userToggle,active:b.dataset.active==='1'});accountsSignature='';refreshAccountsPanel({refreshOrders:false});});
  box.querySelectorAll('[data-user-perm]').forEach(sw=>sw.onchange=async()=>{
   const username=sw.dataset.userPerm,key=sw.dataset.perm,on=sw.checked,u=byUser.get(username);
   const labels={'clients':'👥 Clientes','vip':'✦ VIP','pay.bank':'🏦 Transferencia','pay.card':'💳 Tarjeta','pay.binance':'🟡 Binance','pay.usdt':'💵 USDT'};
   sw.disabled=true;
   try{
    const permissions=kravePermsOf(u);
    if(key.startsWith('pay.'))permissions.pay[key.slice(4)]=on;else permissions[key]=on;
    const d=await adminApi('admin-update-user',token,{username,permissions});
    if(u)u.permissions=d.user?.permissions||permissions;
    const state=sw.closest('.krave-perm-row')?.querySelector('b');if(state)state.textContent=on?'Prendido':'Apagado';
    showToast((labels[key]||key)+' '+(on?'prendido':'apagado')+' para @'+username);
    accountsSignature='';
   }catch(e){sw.checked=!on;showToast('❌ '+e.message);}
   sw.disabled=false;
  });
  box.querySelectorAll('[data-user-reset]').forEach(b=>b.onclick=async()=>{
   const username=b.dataset.userReset,u=byUser.get(username),input=box.querySelector(`[data-password-input="${CSS.escape(username)}"]`),clave=input?.value||'';
   if(clave.length<6){showToast('Escribe la nueva clave en el campo (mínimo 6 caracteres)');input?.focus();return;}
   const ok=await kraveConfirmDecision({title:'¿Guardar esta clave?',body:`Cliente: <b>${escHtml(u?.name||username)} (@${escHtml(username)})</b><br>Clave nueva: <b>${escHtml(clave)}</b><br>La cuenta quedará <b>activa</b> y entrará con esa clave.`,yes:'Sí, guardar clave',no:'No, volver'});
   if(!ok)return;
   b.disabled=true;try{await adminApi('admin-update-user',token,{username,password:clave,active:true});showToast('🔐 Clave guardada · @'+username+' activa');accountsSignature='';await refreshAccountsPanel({refreshOrders:false});}catch(e){showToast('❌ '+e.message);b.disabled=false;}
  });
  box.querySelectorAll('[data-user-delete]').forEach(b=>b.onclick=async()=>{const ok=await kraveConfirmDecision({title:'¿Borrar esta cuenta?',body:'Se borrará <b>@'+escHtml(b.dataset.userDelete)+'</b>.',yes:'Sí, borrar',no:'No, volver',danger:true});if(!ok)return;await adminApi('admin-update-user',token,{username:b.dataset.userDelete,delete:true});accountsSignature='';refreshAccountsPanel({refreshOrders:false});});
  kraveSyncAiTeamMascot(box);
  const aiBtn=$('#aiTeamTestBtn');
  if(aiBtn)aiBtn.onclick=async()=>{const input=$('#aiTeamTestText'),out=$('#aiTeamTestOut'),text=input?.value.trim();if(!text){showToast('Escribe una prueba para el cerebro');input?.focus();return;}aiBtn.disabled=true;if(out)out.textContent='Enrutando…';try{const d=await adminApi('ai-team-route',token,{text});if(out)out.innerHTML=`<b>${escHtml(d.role?.icon||'🧠')} ${escHtml(d.role?.name||d.intent)}</b><p>${escHtml(d.reply||'').replace(/\n/g,'<br>')}</p><small>Auditoría ${escHtml(d.auditId||'')} ${d.auditPersisted?'guardada ✓':'sin confirmar'} · sin cobro automático</small>`;accountsSignature='';await refreshAccountsPanel({refreshOrders:false,silent:true});}catch(e){if(out)out.textContent='❌ '+e.message;}const nb=$('#aiTeamTestBtn');if(nb)nb.disabled=false;};
  const createBtn=$('#createUserBtn');
  if(createBtn)createBtn.onclick=async()=>{
   const name=$('#newUserName').value.trim(),username=$('#newUsername').value.trim().toLowerCase().replace(/^@/,''),clave=$('#newUserPassword').value;
   if(!username){showToast('Escribe el usuario del cliente');$('#newUsername').focus();return;}
   if(clave.length<6){showToast('Escribe su contraseña en el campo visible (mínimo 6)');$('#newUserPassword').focus();return;}
   createBtn.disabled=true;try{const d=await adminApi('admin-create-user',token,{name:name||username,username,password:clave,active:true});showToast('✅ Cuenta activa creada: @'+d.user.username);accountsSignature='';await refreshAccountsPanel({refreshOrders:false});}catch(e){showToast('❌ '+e.message);createBtn.disabled=false;}
  };
  if(opts.silent)window.scrollTo(0,scrollY);
 }catch(e){
  kraveSyncAiTeamMascot(null);
  if(!opts.silent)box.innerHTML='<div class="svc">No se pudo cargar Cuentas. <button class="btn" type="button" onclick="window.kraveOpenAccountsPanel()">Reintentar</button><br><small>'+escHtml(e.message)+'</small></div>';
 }finally{accountsLoading=false;if(refreshBtn)refreshBtn.disabled=false;}
}
function openAccountsPanel(navigate=false){
 if(!sessionStorage.getItem('krave_admin')){if(typeof showToast==='function')showToast('Solo Admin');return;}
 const view=$('#view-accounts');
 if(navigate&&view&&!view.classList.contains('active')&&typeof showView==='function'){showView('accounts');return;}
 refreshAccountsPanel({refreshOrders:true});
}
window.kraveOpenAccountsPanel=openAccountsPanel;
window.kraveRefreshAccountsPanel=refreshAccountsPanel;
$('#accountsRefresh')?.addEventListener('click',()=>refreshAccountsPanel({refreshOrders:true}));
setInterval(()=>{
 const view=$('#view-accounts');
 if(document.hidden||!view?.classList.contains('active')||!sessionStorage.getItem('krave_admin'))return;
 if($('#decisionSheet')?.classList.contains('open'))return;
 const active=document.activeElement;
 if(active&&view.contains(active)&&['INPUT','TEXTAREA','SELECT'].includes(active.tagName))return;
 if([...view.querySelectorAll('input')].some(i=>i.value))return;
 refreshAccountsPanel({silent:true});
},12000);
async function refreshUsers(){return refreshAccountsPanel({silent:true,refreshOrders:false});}
function refreshAdminUI(){
  const token=sessionStorage.getItem('krave_admin')||'';
  const m=$('#metricAdmin'); if(m)m.textContent=token?'Activo ✓':'—';
  if(token){adminApi('pricing-config',token).then(c=>{if($('#priceAnchor'))$('#priceAnchor').value=c.anchorMXN;if($('#priceFx'))$('#priceFx').value=c.fxMXN;if($('#priceMargin'))$('#priceMargin').value=c.minMargin;}).catch(()=>{});adminApi('balance',token).then(d=>{$('#adminBalance').textContent='$'+Number(d.balance).toFixed(2)+' '+(d.currency||'USD');})
    .catch(()=>{$('#adminBalance').textContent='Revisar conexión';});}
}
$('#adminPrices').addEventListener('click',()=>{closeSheets();if(window.openSmmCatalog)window.openSmmCatalog(null,'');});
$('#adminClients')?.addEventListener('click',()=>{closeSheets();if(typeof showView==='function')showView('clients');});
$('#adminOrders')?.addEventListener('click',()=>{closeSheets();if(window.openOrders)window.openOrders(true);});
$('#adminIncidents')?.addEventListener('click',()=>{closeSheets();if(window.openIncidents)window.openIncidents(true);});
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
$('#adminAccountsOpen')?.addEventListener('click',()=>{closeSheets();openAccountsPanel(true);});

/* ===== Acceso exclusivo Artistas VIP =====
   Aviso simple al iniciar sesión. Al tocar Entrar VIP, la app se
   transforma a negro premium y Clientes artistas queda visible para todos. */
document.body.insertAdjacentHTML('beforeend',`
<div class="krave-vip-backdrop" id="kraveVipBackdrop" role="dialog" aria-modal="true" aria-labelledby="kraveVipTitle" hidden>
 <section class="krave-vip-card">
  <div class="krave-vip-enigma" aria-hidden="true"><img class="enigma-cerrado" src="/enigma-cerrado.webp" alt=""><img class="enigma-abierto" src="/enigma-vip.webp" alt=""><i class="krave-vip-aura"></i><i class="krave-vip-rayo"></i><span class="krave-vip-sello">✦ INVITACIÓN</span><span class="krave-vip-destellos"><i></i><i></i><i></i><i></i><i></i></span></div>
  <small>ACCESO EXCLUSIVO · SOLO ARTISTAS</small>
  <h2 id="kraveVipTitle">Artistas VIP</h2>
  <p>Premium</p>
  <span>Solo para artistas. Entra y descubre quiénes ya están dentro.</span>
  <button type="button" class="krave-vip-enter" id="kraveVipEnter">Entrar VIP</button>
  <button type="button" class="krave-vip-later" id="kraveVipLater">Ahora no</button>
 </section>
</div>`);
function kraveVipAnnounce(){
  const loggedIn=!!sessionStorage.getItem('krave_admin')||!!localStorage.getItem('krave_user_session');
  if(!loggedIn||document.body.classList.contains('locked'))return;
  const id=currentIdentity();
  if(!id.admin&&!kravePermsOf(id.user).vip){try{sessionStorage.removeItem('krave_vip');sessionStorage.removeItem('krave_vip_pending');}catch(e){}const box=$('#kraveVipBackdrop');if(box)box.hidden=true;refreshAccessUI();return;}
  if(sessionStorage.getItem('krave_vip')==='1')return;
  if(sessionStorage.getItem('krave_vip_pending')!=='1')return;
  const box=$('#kraveVipBackdrop');if(box){box.classList.remove('despierta','portal','despide');box.hidden=false;}
}
window.kraveVipAnnounce=kraveVipAnnounce;
/* Enigma v241: sonido corto SOLO WebAudio, sin archivo MP3 ni
   elemento <audio>. Un MP3 en iOS crea sesión multimedia y aparece
   el reproductor Now Playing en pantalla bloqueada; WebAudio no.
   Todo se crea y programa SÍNCRONO dentro del toque (pointerdown/
   touchstart/click), sin esperar la promesa de resume(): en iPhone
   programar después de esa promesa puede perder el desbloqueo del
   gesto y quedar mudo. El click posterior solo vuelve a pedir resume
   sobre lo ya programado, sin duplicar el sonido. Se suspende al
   terminar para no dejar sesión de audio viva. Sin MediaSession. */
let kraveVipSonidoArmado=false;
function kraveVipSonido(){
  try{
    const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
    let ctx=kraveVipSonido.ctx;
    if(ctx&&(ctx.state==='closed'||ctx.state==='interrupted')){kraveVipSonido.ctx=null;ctx=null;kraveVipSonidoArmado=false;}
    if(!ctx)ctx=kraveVipSonido.ctx=new AC();
    if(kraveVipSonidoArmado){
      /* Ya programado en pointerdown: el click solo reanuda. */
      if(ctx.state!=='running'){const r=ctx.resume();if(r&&r.catch)r.catch(()=>{});}
      return;
    }
    kraveVipSonidoArmado=true;
    setTimeout(()=>{kraveVipSonidoArmado=false;},2600);
    /* Desbloqueo iOS: buffer silencioso arrancado en el mismo gesto. */
    try{
      const buf=ctx.createBuffer(1,1,22050),src=ctx.createBufferSource();
      src.buffer=buf;src.connect(ctx.destination);src.start(0);
    }catch(e){}
    const t=ctx.currentTime+.01;
    const comp=ctx.createDynamicsCompressor();
    comp.threshold.value=-14;comp.knee.value=20;comp.ratio.value=6;
    comp.attack.value=.003;comp.release.value=.25;comp.connect(ctx.destination);
    const master=ctx.createGain();master.gain.value=.95;master.connect(comp);
    const tono=(tipo,f0,f1,inicio,dur,vol)=>{
      const o=ctx.createOscillator(),g=ctx.createGain();
      o.type=tipo;o.frequency.setValueAtTime(f0,inicio);
      if(f1&&f1!==f0)o.frequency.exponentialRampToValueAtTime(f1,inicio+dur);
      g.gain.setValueAtTime(.0001,inicio);
      g.gain.exponentialRampToValueAtTime(vol,inicio+Math.min(.06,dur*.3));
      g.gain.exponentialRampToValueAtTime(.0001,inicio+dur);
      o.connect(g);g.connect(master);o.start(inicio);o.stop(inicio+dur+.05);
    };
    tono('sawtooth',220,1180,t,.7,.16);
    tono('triangle',440,1760,t,.7,.12);
    tono('sine',150,55,t+.72,1.05,.9);
    tono('triangle',300,110,t+.72,.85,.34);
    tono('sine',600,220,t+.72,.5,.16);
    [1319,1760,2217,2637].forEach((f,i)=>tono('sine',f,f,t+.79+i*.1,.9,.22));
    /* Resume también síncrono en el gesto, después de programar:
       currentTime no avanza suspendido, así que suena al desbloquear. */
    if(ctx.state!=='running'){const r=ctx.resume();if(r&&r.catch)r.catch(()=>{});}
    setTimeout(()=>{try{if(ctx.state==='running')ctx.suspend();}catch(e){}},2350);
  }catch(e){kraveVipSonidoArmado=false;}
}
let kraveVipDespertando=false;
/* El sonido arranca en el toque (pointerdown), no espera al click:
   así el gesto desbloquea el audio en iPhone/Android. El click de
   abajo lo vuelve a pedir como respaldo y la guarda evita doble. */
$('#kraveVipEnter')?.addEventListener('pointerdown',()=>{kraveVipSonido();},{passive:true});
$('#kraveVipEnter')?.addEventListener('touchstart',()=>{kraveVipSonido();},{passive:true});
$('#kraveVipEnter')?.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' ')kraveVipSonido();});
$('#kraveVipEnter')?.addEventListener('click',()=>{
  if(kraveVipDespertando)return;kraveVipDespertando=true;
  const box=$('#kraveVipBackdrop');
  const enter=$('#kraveVipEnter'),later=$('#kraveVipLater');
  if(enter)enter.disabled=true;if(later)later.disabled=true;
  kraveVipSonido();
  try{if(navigator.vibrate)navigator.vibrate([15,30,25]);}catch(e){}
  if(box)box.classList.add('despierta'); /* ojos cerrados → resplandecientes */
  const reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(!reduce)setTimeout(()=>{if(box)box.classList.add('portal');},1350);
  setTimeout(()=>{
    sessionStorage.setItem('krave_vip','1');
    sessionStorage.removeItem('krave_vip_pending');
    if(box){box.hidden=true;box.classList.remove('despierta','portal');}
    if(enter)enter.disabled=false;if(later)later.disabled=false;
    kraveVipDespertando=false;
    refreshAccessUI();
    if(window.kraveMascota&&window.kraveMascota.pintar)window.kraveMascota.pintar();
    const id=currentIdentity();
    const canClients=id.admin||(!!id.username&&kravePermsOf(id.user).clients&&kravePermsOf(id.user).vip);
    if(canClients&&typeof hydrateAllBatchRobust==='function')hydrateAllBatchRobust();
    if(typeof showView==='function')showView(canClients?'clients':'home');
    if(typeof showToast==='function')showToast('Artistas VIP');
  },reduce?350:1950);
});
$('#kraveVipLater')?.addEventListener('click',()=>{
  sessionStorage.removeItem('krave_vip_pending');
  const box=$('#kraveVipBackdrop');if(!box)return;
  const reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(reduce){box.hidden=true;return;}
  box.classList.add('despide');setTimeout(()=>{box.hidden=true;box.classList.remove('despide');},340);
});
setTimeout(kraveVipAnnounce,600);

refreshAdminUI();refreshAccessUI();
})();

/* ===== Notificaciones KraveAI v263-notif-admin =====
   Campana con contador: ahí queda TODO lo que llega o se hace.
   Toast + Notification local SOLO en eventos importantes (ver
   isImportantNotif); la rutina solo suma a la campana, sin
   interrumpir. En Android registra la sesión en el puente nativo
   para que el servicio avise fuera de la app con sonido Enigma. */
(function(){
 const ENDPOINT='https://kraveai-smm.karmeang99.workers.dev';
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let items=[],seen=new Set(JSON.parse(localStorage.getItem('krave_notif_seen')||'[]')),bigSeen=new Set(JSON.parse(localStorage.getItem('krave_big_seen')||'[]')),first=true,busy=false;
 function showBig(n){if(document.getElementById('kraveBigGift'))return;const lines=String(n.body||'').split('\n');const main=lines[0]||'',extra=lines.slice(1).join(' ');
  const box=document.createElement('div');box.id='kraveBigGift';box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');
  box.style.cssText='position:fixed;inset:0;z-index:10001;display:grid;place-items:center;padding:1.2rem;background:radial-gradient(circle at 50% 30%,rgba(124,58,237,.55),rgba(3,7,18,.96) 65%);backdrop-filter:blur(8px)';
  box.innerHTML=`<style>@keyframes kraveGiftPop{0%{transform:scale(.7);opacity:0}60%{transform:scale(1.06)}100%{transform:scale(1);opacity:1}}@keyframes kraveGiftFloat{0%,100%{transform:translateY(0) rotate(-4deg)}50%{transform:translateY(-14px) rotate(4deg)}}</style><section style="max-width:26rem;width:100%;text-align:center;color:#f7faff;background:rgba(7,20,46,.82);border:1px solid rgba(232,238,247,.45);border-radius:2rem;padding:2.2rem 1.4rem;box-shadow:0 24px 80px rgba(0,0,0,.55),0 0 60px rgba(167,139,250,.35);animation:kraveGiftPop .55s ease both">
   <div style="font-size:4.6rem;line-height:1;animation:kraveGiftFloat 2.4s ease-in-out infinite">🎁🪙</div>
   <h2 style="font-size:1.7rem;margin:1rem 0 .4rem">${esc(n.title)}</h2>
   <p style="font-size:1.55rem;font-weight:800;line-height:1.25;margin:.6rem 0">${esc(main)}</p>
   ${extra?`<p style="font-size:1.35rem;font-weight:900;color:#fbbf24;margin:.4rem 0 1.2rem">${esc(extra)}</p>`:''}
   <button type="button" style="font-size:1.15rem;font-weight:900;border:0;border-radius:999px;padding:.95rem 2.2rem;background:linear-gradient(135deg,#f7faff,#a9c8f5);color:#07142e;cursor:pointer">¡Gracias! 🎉</button></section>`;
  box.querySelector('button').onclick=()=>{bigSeen.add(n.id);localStorage.setItem('krave_big_seen',JSON.stringify([...bigSeen].slice(-100)));seen.add(n.id);localStorage.setItem('krave_notif_seen',JSON.stringify([...seen].slice(-300)));box.remove();paint();};
  document.body.appendChild(box);}
 document.body.insertAdjacentHTML('beforeend',`<div class="sheet-backdrop" id="kraveNotifSheet" role="dialog" aria-modal="true"><section class="krave-sheet"><div class="sheet-head"><div><h2>🔔 Notificaciones</h2><p>Solo suena: recarga por aprobar, decisión tuya o saldo crítico. Pedidos y clientes quedan aquí en silencio; los críticos se resuelven solos.</p></div><button class="sheet-close" data-notif-close aria-label="Cerrar">×</button></div><div id="kravePushCard" style="padding:.85rem;border-radius:1rem;background:rgba(124,58,237,.16);border:1px solid rgba(167,139,250,.45);margin-bottom:.7rem"></div><div id="kraveNotifList" style="display:grid;gap:.6rem;max-height:60vh;overflow:auto"></div></section></div>`);
 const sheet=document.getElementById('kraveNotifSheet'),list=document.getElementById('kraveNotifList');
 sheet.querySelector('[data-notif-close]').onclick=()=>{sheet.classList.remove('open');document.body.style.overflow='';};
 function auth(){const mode=sessionStorage.getItem('krave_identity_mode'),a=sessionStorage.getItem('krave_admin')||'',u=localStorage.getItem('krave_user_session')||'';if(a&&mode!=='user')return{h:{'x-krave-admin':a},admin:true,token:a};if(u&&mode!=='admin')return{h:{'x-krave-user':u},admin:false,token:u};return null;}
 function registerNative(){const a=auth();try{if(window.KraveAIApp&&KraveAIApp.registrarNotificaciones){if(a)KraveAIApp.registrarNotificaciones(a.token,a.admin);else if(KraveAIApp.borrarNotificaciones)KraveAIApp.borrarNotificaciones();}else if(!a&&window.KraveAIApp&&KraveAIApp.borrarNotificaciones)KraveAIApp.borrarNotificaciones();}catch(e){}}
 /* v232 regla Karmean: solo avisos propios. Al cerrar sesión o cambiar
    de cuenta se desliga este teléfono de la cuenta anterior en el
    servidor y en Android, y se vacía la campana local. */
 window.kraveClearPushIdentity=async function(){
  const a=auth();
  try{if(window.KraveAIApp&&KraveAIApp.borrarNotificaciones)KraveAIApp.borrarNotificaciones();}catch(e){}
  items=[];paint();
  localStorage.removeItem('krave_push_on');
  if(a&&pushSupported()){
   try{const reg=await navigator.serviceWorker.ready;const sub=await reg.pushManager.getSubscription();
    if(sub)await pushApi('push-unsubscribe',{endpoint:sub.endpoint});}catch(e){}
  }
 };
 function bell(){let b=document.querySelector('.krave-bell');if(!b)return null;if(b.tagName!=='BUTTON'){const n=document.createElement('button');n.className=b.className;n.type='button';n.innerHTML='🔔<i></i><b class="krave-notif-count" hidden></b>';b.replaceWith(n);b=n;b.onclick=openNotifs;}b.style.display='grid';return b;}
 function paint(){const b=bell();const unread=items.filter(n=>!seen.has(n.id)).length;if(b){const c=b.querySelector('.krave-notif-count');if(c){c.hidden=!unread;c.textContent=unread>99?'99+':unread;c.style.cssText='position:absolute;top:-.35rem;right:-.35rem;min-width:1.15rem;height:1.15rem;padding:0 .25rem;border-radius:999px;background:#e11d48;color:#fff;font-size:.68rem;display:grid;place-items:center';}const dot=b.querySelector('i');if(dot)dot.style.display=unread?'block':'none';}
  list.innerHTML=items.length?items.map(n=>`<article style="padding:.8rem;border-radius:1rem;background:rgba(127,160,220,.12);opacity:${seen.has(n.id)?.72:1}"><b>${esc(n.title)}</b><div>${esc(n.body)}</div><small>${esc(new Date(n.createdAt).toLocaleString('es-MX'))}</small></article>`).join(''):'<p>Sin avisos importantes. La rutina no suena aquí.</p>';}
 /* ===== Web Push fuera de la app (iPhone pantalla bloqueada) =====
    iOS solo lo permite desde la PWA instalada en pantalla de inicio
    (iOS 16.4+) y con permiso tocado por la persona. Aquí: estado claro,
    activar, sincronizar si ya dio permiso y botón de prueba real. */
 const isIOS=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 const isStandalone=()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
 const pushSupported=()=>('serviceWorker' in navigator)&&('PushManager' in window)&&('Notification' in window);
 const b64ToBytes=s=>{const pad='='.repeat((4-s.length%4)%4);const raw=atob((s+pad).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(raw,c=>c.charCodeAt(0));};
 async function pushApi(action,extra={}){const a=auth();if(!a)throw new Error('Inicia sesión primero');const r=await fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json',...a.h},body:JSON.stringify({action,...extra})});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(kraveBrandText(d.error||'No se pudo activar'));return d;}
 async function syncPushSubscription(force=false){
  const start=auth();
  if(!pushSupported()||Notification.permission!=='granted'||!start)return null;
  const reg=await navigator.serviceWorker.ready;
  let sub=await reg.pushManager.getSubscription();
  if(!sub){const cfg=await pushApi('push-config');sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64ToBytes(cfg.publicKey)});force=true;}
  const now=auth();if(!now||now.token!==start.token||now.admin!==start.admin)return null; /* cambió la cuenta: el próximo poll liga a la nueva */
  /* Egress: ligar el teléfono una vez por cuenta/endpoint y revalidar
     cada hora, no en cada polling de 20 s. El botón de activar fuerza. */
  let fp=0;for(const ch of start.token)fp=((fp<<5)-fp+ch.charCodeAt(0))|0;
  const syncKey=sub.endpoint+'|'+(start.admin?'admin':'user')+'|'+fp;
  try{const saved=JSON.parse(localStorage.getItem('krave_push_synced')||'null');if(!force&&saved&&saved.key===syncKey&&Date.now()-saved.at<3600000)return sub;}catch(e){}
  await pushApi('push-subscribe',{subscription:sub.toJSON(),ua:navigator.userAgent});
  try{localStorage.setItem('krave_push_synced',JSON.stringify({key:syncKey,at:Date.now()}));}catch(e){}
  localStorage.setItem('krave_push_on','1');
  return sub;
 }
 function pushState(){
  if(isIOS&&!isStandalone())return{kind:'install',text:'En iPhone los avisos fuera de la app solo funcionan desde KraveAI instalada: toca Compartir → Añadir a pantalla de inicio, abre KraveAI desde ese icono y activa aquí.',btn:null};
  if(!pushSupported())return{kind:'unsupported',text:'Este navegador no permite avisos fuera de la app. En iPhone usa KraveAI desde pantalla de inicio (iOS 16.4 o más nuevo).',btn:null};
  if(Notification.permission==='granted')return{kind:'on',text:'✅ Avisos fuera de KraveAI activados en este teléfono, solo los de tu cuenta: pedido enviado, avance importante, completado, incidencia/reposición, recargas y soporte. General solo si hay actualización importante del servicio. Sin saturar: agrupados y sin repetidas.',btn:'Probar aviso ahora'};
  if(Notification.permission==='denied')return{kind:'denied',text:'Los avisos están bloqueados en este teléfono. Actívalos en Ajustes → Notificaciones → KraveAI → Permitir notificaciones, y vuelve aquí.',btn:null};
  return{kind:'off',text:'Activa los avisos para enterarte con la app cerrada o pantalla bloqueada: pedido enviado, avance importante, completado, incidencia/reposición, recargas y soporte.',btn:'Activar avisos fuera de la app'};
 }
 function paintPushCard(){
  const card=document.getElementById('kravePushCard');if(!card)return;
  const st=pushState();
  card.innerHTML=`<b>📲 Avisos fuera de KraveAI</b><div style="margin:.35rem 0 .6rem">${esc(st.text)}</div>${st.btn?`<button type="button" id="kravePushBtn" style="border:0;border-radius:999px;padding:.7rem 1.1rem;font-weight:900;background:linear-gradient(135deg,#a78bfa,#38bdf8);color:#07142e;cursor:pointer">${esc(st.btn)}</button>`:''}<div id="kravePushMsg" style="margin-top:.45rem"></div>`;
  const btn=document.getElementById('kravePushBtn');
  if(btn)btn.onclick=async()=>{
   const msg=document.getElementById('kravePushMsg');btn.disabled=true;
   try{
    if(Notification.permission!=='granted'){const p=await Notification.requestPermission();if(p!=='granted'){paintPushCard();return;}}
    await syncPushSubscription(true);
    if(st.kind==='on'){const d=await pushApi('push-test');msg.textContent=d.push?.sent?`Prueba enviada a ${d.push.sent} teléfono(s). Bloquea la pantalla y revisa.`:'No llegó a ningún teléfono todavía. Revisa el permiso y reintenta.';}
    else{const d=await pushApi('push-test');msg.textContent=d.push?.sent?'Activado ✅ Te mandé una prueba: bloquea la pantalla y revisa.':'Activado, pero la prueba no salió. Toca Probar aviso ahora.';setTimeout(paintPushCard,1200);}
   }catch(e){msg.textContent='❌ '+(e.message||'No se pudo activar');}
   btn.disabled=false;
  };
 }
 function maybePushPrompt(){
  if(!auth()||document.body.classList.contains('locked'))return;
  const vip=document.getElementById('kraveVipBackdrop');if(vip&&!vip.hidden){setTimeout(maybePushPrompt,3000);return;}
  if(pushSupported()&&Notification.permission==='granted'){syncPushSubscription().catch(()=>{});return;}
  const dismissed=Number(localStorage.getItem('krave_push_prompt_at')||0);
  if(Date.now()-dismissed<7*86400000)return;
  if(document.getElementById('kravePushPrompt'))return;
  const st=pushState();if(st.kind==='unsupported'||st.kind==='denied')return;
  const box=document.createElement('div');box.id='kravePushPrompt';box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');
  box.style.cssText='position:fixed;inset:0;z-index:10002;display:grid;place-items:end center;padding:1rem;background:rgba(2,6,18,.55);backdrop-filter:blur(6px)';
  box.innerHTML=`<section style="max-width:26rem;width:100%;color:#f7faff;background:rgba(10,16,38,.94);border:1px solid rgba(167,139,250,.55);border-radius:1.6rem;padding:1.3rem;box-shadow:0 24px 80px rgba(0,0,0,.55)"><h2 style="margin:.1rem 0 .5rem;font-size:1.25rem">📲 Avisos fuera de KraveAI</h2><p style="margin:0 0 1rem;line-height:1.45">${esc(st.text)}</p><div style="display:flex;gap:.6rem;flex-wrap:wrap">${st.btn?`<button type="button" id="kravePushPromptYes" style="flex:1;border:0;border-radius:999px;padding:.85rem 1rem;font-weight:900;background:linear-gradient(135deg,#a78bfa,#38bdf8);color:#07142e;cursor:pointer">${esc(st.btn)}</button>`:''}<button type="button" id="kravePushPromptNo" style="flex:1;border:1px solid rgba(255,255,255,.35);border-radius:999px;padding:.85rem 1rem;font-weight:800;background:transparent;color:#f7faff;cursor:pointer">${st.btn?'Ahora no':'Entendido'}</button></div><div id="kravePushPromptMsg" style="margin-top:.6rem"></div></section>`;
  document.body.appendChild(box);
  const close=()=>{localStorage.setItem('krave_push_prompt_at',String(Date.now()));box.remove();};
  box.querySelector('#kravePushPromptNo').onclick=close;
  const yes=box.querySelector('#kravePushPromptYes');
  if(yes)yes.onclick=async()=>{
   yes.disabled=true;const msg=box.querySelector('#kravePushPromptMsg');
   try{
    const p=await Notification.requestPermission();
    if(p!=='granted'){msg.textContent='Sin permiso no pueden llegar avisos fuera de la app.';setTimeout(close,1400);return;}
    await syncPushSubscription(true);
    const d=await pushApi('push-test');
    msg.textContent=d.push?.sent?'Activado ✅ Prueba enviada: bloquea la pantalla y revisa.':'Activado ✅';
    localStorage.setItem('krave_push_prompt_at',String(Date.now()));
    setTimeout(()=>box.remove(),1800);
   }catch(e){msg.textContent='❌ '+(e.message||'No se pudo activar');yes.disabled=false;}
  };
 }
 window.kravePushPrompt=maybePushPrompt;
 /* Deep link desde la notificación: /?abrir=pedidos|coins|soporte */
 function openFromPush(){
  try{
   const abrir=new URLSearchParams(location.search).get('abrir');if(!abrir||!auth())return;
   if(abrir==='pedidos'&&window.openOrders)window.openOrders(!!auth()?.admin);
   else if(abrir==='coins'&&window.openWallet)window.openWallet();
   else if(abrir==='soporte'){const b=document.getElementById('kravionBtn');if(b)b.click();}
   history.replaceState(null,'',location.pathname);
  }catch(e){}
 }
 function openNotifs(){paintPushCard();paint();sheet.classList.add('open');document.body.style.overflow='hidden';items.forEach(n=>seen.add(n.id));localStorage.setItem('krave_notif_seen',JSON.stringify([...seen].slice(-300)));setTimeout(paint,50);
  try{if(window.KraveAIApp&&KraveAIApp.pedirPermisoNotificaciones)KraveAIApp.pedirPermisoNotificaciones();}catch(e){}registerNative();}
 let notifLatest=null,notifAuthKey='';
 /* v263: qué interrumpe (toast + Notification local) y qué no.
    Admin, SOLO: pedido nuevo, comprobante de recarga, soporte de
    cliente/escalación, saldo crítico, rescate fallido e incidencia
    escalada. Todo lo demás (avances, estados, tickets en cola,
    rescate enviado/bloqueado, recarga creada, saldo solo bajo,
    errores de monitoreo, etc.) es rutina: campana sin toast ni
    Notification. Clientes igual, con sus equivalentes propios:
    pedido nuevo, comprobante, respuesta de soporte/incidencia,
    incidencia escalada, rescate fallido, coins, recarga rechazada,
    actualización importante y pedido completado/parcial/cancelado;
    su rutina (avances, incidencia genérica, etc.) solo campana. */
 const ADMIN_IMPORTANT_NOTIFS=new Set(['recharge_receipt','support_escalation']);const ADMIN_BELL_NOTIFS=new Set(['order_created','recharge_receipt','support_client','support_escalation']);
 const CLIENT_IMPORTANT_NOTIFS=new Set(['order_created','recharge_receipt','support_reply','rescue_failed','incident_escalation','coins','recharge_rejected','ticket_reply','service_update']);
 function isImportantNotif(n,admin){
  const t=String(n?.type||''),title=String(n?.title||'');
  /* balance_low cubre "bajo" (rutina) y "crítico"/pedido en pausa
     por reserva (importante): solo interrumpe lo segundo. */
  if(t==='balance_low')return !!admin&&/cr[ií]tico|en pausa/i.test(title+' '+String(n?.body||''));
  if(admin)return ADMIN_IMPORTANT_NOTIFS.has(t);
  if(t==='order_status')return /completado|parcial|cancelado/i.test(title);
  return CLIENT_IMPORTANT_NOTIFS.has(t);
 }
 const IMPORTANT_NOTIF_LABELS={order_created:'pedido nuevo',recharge_receipt:'comprobante de recarga',support_client:'soporte de cliente',support_escalation:'soporte escalado',support_reply:'respuesta de soporte',balance_low:'saldo crítico',rescue_failed:'rescate fallido',incident_escalation:'incidencia escalada',coins:'coins',recharge_rejected:'recarga rechazada',ticket_reply:'respuesta de incidencia',service_update:'actualización importante'};
 function importantNotifLabel(n){
  if(n?.type==='order_status'){const m=String(n.title||'').match(/completado|parcial|cancelado/i);return m?'pedido '+m[0].toLowerCase():'pedido actualizado';}
  return IMPORTANT_NOTIF_LABELS[String(n?.type||'')]||String(n?.title||'aviso importante');
 }
 /* Un solo aviso por poll: si llegan varios importantes juntos se
    agrupan en un resumen (Admin y clientes), nunca una ráfaga de
    toasts/Notifications. Sin importantes, no interrumpe nada. */
 function notifyImportantLocal(fresh,admin){
  const seenIds=new Set(),important=[];
  for(const n of fresh||[]){
   const key=String(n?.id||(String(n?.type||'')+'|'+String(n?.title||'')+'|'+String(n?.createdAt||'')));
   if(seenIds.has(key)||!isImportantNotif(n,admin))continue;
   seenIds.add(key);important.push(n);
  }
  if(!important.length)return;
  let title,body,tag;
  if(important.length===1){title=String(important[0].title||'KraveAI');body=String(important[0].body||'');tag='krave-importante-'+String(important[0].type||'aviso');}
  else{
   const counts=new Map();
   for(const n of important){const label=importantNotifLabel(n);counts.set(label,(counts.get(label)||0)+1);}
   title='🔔 '+important.length+' avisos importantes en KraveAI';
   body=[...counts].map(([label,count])=>(count>1?count+'× ':'')+label).join(' · ')+' · Revisa la campana 🔔';
   tag='krave-avisos-importantes';
  }
  if(typeof showToast==='function')showToast(body?title+' · '+body:title);
  try{if(window.Notification&&Notification.permission==='granted')new Notification(title,{body,icon:'/icons/robot-192.png',tag});}catch(e){}
 }
 async function fetchNotifs(h,since){try{const r=await fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json',...h},body:JSON.stringify({action:'notifications',...(since?{since}:{})})});const d=await r.json().catch(()=>({}));return r.ok&&Array.isArray(d.notifications)?d.notifications:null;}catch(e){return null;}}
 async function poll(){if(busy||document.hidden)return;const a=auth();if(!a){registerNative();if(items.length){items=[];paint();}notifLatest=null;notifAuthKey='';return;}busy=true;registerNative();setTimeout(()=>{openFromPush();maybePushPrompt();},600);if(pushSupported()&&Notification.permission==='granted')syncPushSubscription().catch(()=>{});
  try{
   const authKey=(a.admin?'admin':'user')+':'+a.token;
   if(authKey!==notifAuthKey){notifAuthKey=authKey;items=[];notifLatest=null;first=true;}
   /* Solo cambios: desde el último aviso visto (con 1 s de traslape y
      dedupe por id). La campana muestra lo mismo sin bajar todo. */
   const since=notifLatest?new Date(Date.parse(notifLatest)-1000).toISOString():'';
   const mine=await fetchNotifs(a.h,since);
   const still=auth();
   if(!mine||!still||still.token!==a.token||still.admin!==a.admin)return;
   const visible=a.admin?mine.filter(n=>ADMIN_BELL_NOTIFS.has(String(n.type||''))||isImportantNotif(n,true)):mine;const fresh=visible.filter(n=>!items.some(x=>x.id===n.id));
   items=[...fresh,...items].sort((x,y)=>String(y.createdAt).localeCompare(String(x.createdAt))).slice(0,100);
   notifLatest=items[0]?.createdAt||notifLatest;
   if(!a.admin){const big=items.find(n=>n.type==='gift_big'&&!bigSeen.has(n.id));if(big)showBig(big);}
   /* v263: la rutina ya quedó en la campana (items+paint); solo lo
      importante interrumpe, agrupado en un resumen por poll. El
      primer poll tras entrar/cambiar de cuenta no avisa el rezago. */
   if(!first&&fresh.length)notifyImportantLocal(fresh,!!a.admin);
   first=false;paint();
  }catch(e){}finally{busy=false;}}
 window.kraveRefreshNotifications=poll;
 bell();paint();paintPushCard();setTimeout(poll,400);setInterval(poll,20000);setTimeout(()=>{openFromPush();maybePushPrompt();},1800);setTimeout(openFromPush,3500);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll();});
 window.addEventListener('focus',poll);window.addEventListener('pageshow',poll);
 /* VIP Liquid Glass OS: header colapsable al hacer scroll */
 let kraveScrollTick=false;
 window.addEventListener('scroll',()=>{if(kraveScrollTick)return;kraveScrollTick=true;requestAnimationFrame(()=>{kraveScrollTick=false;const y=window.scrollY||0;document.body.classList.toggle('krave-scrolled',y>40);if(document.body.classList.contains('krave-vip')&&!matchMedia('(prefers-reduced-motion: reduce)').matches)document.body.style.setProperty('--krave-ambient-y',Math.max(-20,Math.min(20,y*.06))+'px');});},{passive:true});
})();
