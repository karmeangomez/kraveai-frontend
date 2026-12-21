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
  const meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.content=resolved==='night'?'#071426':'#eaf4ff';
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
 <section class="krave-sheet"><div class="sheet-head"><div><h2 id="adminTitle">👑 Precios Premium</h2><p>Ya entraste como Admin. Aquí ves tu saldo y pones tu precio premium; el cliente nunca ve tu costo.</p></div><button class="sheet-close" data-close aria-label="Cerrar">×</button></div>
 <div class="admin-balance"><span>Saldo KraveAI</span><br><b id="adminBalance">—</b></div>
 <div class="pricing-config"><b>Precios automáticos premium</b><small>Instagram: Seguidores 3,000 coins/1,000 · mínimo 10,000; Me gusta 2,000 coins/1,000 · permite menos de 5,000 con cargo mínimo 10,000 coins/post; Vistas 100 coins/1,000 · mínimo 10,000. Demás tipos IG con piso premium y precio proporcional por costo/calidad, sin bajar del costo seguro. Puedes editar cualquier servicio.</small>
 <label>Ancla interna MXN / 1,000 (cliente x10 coins)<input class="input" id="priceAnchor" type="number" min="1" step="1" value="300"></label>
 <label>Dólar seguro MXN<input class="input" id="priceFx" type="number" min="10" max="40" step="0.1" value="19"></label>
 <label>Margen mínimo ×<input class="input" id="priceMargin" type="number" min="1.1" max="10" step="0.1" value="2.3"></label>
 <button class="krave-secondary" id="priceCfgSave" type="button">Guardar precios automáticos</button>
 <small>Coins: $1 MXN = 10 coins · IG Seguidores 3,000 coins/1,000 (10k=30,000) · Me gusta 2,000 coins/1,000 (cargo mín. 10,000/post · 5k=10,000) · Vistas 100 coins/1,000 (10k=1,000) · Comentarios desde 10,000 coins/1,000 · Compartidos desde 2,500 · Guardados desde 2,000 · En vivo desde 5,000</small></div>
 <button class="krave-primary" id="adminPrices" type="button">Poner precios por servicio</button>
 <button class="krave-secondary" id="adminOrders" type="button">📦 Pedidos y seguimiento</button>
 <button class="krave-secondary" id="adminClients" type="button">👥 Clientes en vivo</button>
 <button class="krave-secondary" id="adminSync" type="button">Sincronizar catálogo</button>
 <div class="pricing-config krave-accounts"><b>👤 Cuentas de usuario</b><small>Crea la cuenta y dale usuario y contraseña. Entra en “Mi cuenta”; no ve costos ni ajustes Admin.</small>
 <label>Nombre<input class="input" id="newUserName" placeholder="Nombre del cliente" autocomplete="off"></label>
 <label>Usuario<input class="input" id="newUsername" placeholder="usuario" autocapitalize="none" autocomplete="off"></label>
 <label>Contraseña<input class="input" id="newUserPassword" type="text" placeholder="Mínimo 6 caracteres" autocomplete="off"></label>
 <button class="krave-primary" id="createUserBtn" type="button">Crear cuenta</button>
 <div id="adminUsersList" class="krave-users-list"><small>Cargando cuentas…</small></div></div>
 </section></div>
<div class="sheet-backdrop" id="profileSheet" role="dialog" aria-modal="true" aria-labelledby="profileTitle">
 <section class="krave-sheet krave-profile-sheet">
  <div class="sheet-head"><div><h2 id="profileTitle">Admin</h2><p id="profileSubtitle">Tu perfil y ajustes de KraveAI.</p></div><button class="sheet-close" data-close aria-label="Cerrar">×</button></div>
  <div class="krave-profile-hero">
    <div class="krave-profile-mascot" id="profileMascot" aria-hidden="true"></div>
    <div><b id="profileName">Admin</b><small id="profileMascotName">Tu mascota</small></div>
    <button type="button" class="krave-profile-change" data-profile="mascot">Cambiar</button>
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
    <button type="button" data-profile="wallet"><span>🪙</span><b>Mis coins</b><small>Saldo y recarga en coins</small><i>›</i></button>
    <button type="button" data-profile="aa"><span>Aa</span><b>Tamaño de letra</b><small id="profileAaState">100%</small><i>›</i></button>
    <button type="button" data-profile="admin" data-admin-only><span>👑</span><b>Precios Premium</b><small>Saldo y precios automáticos</small><i>›</i></button>
    <button type="button" data-profile="payments" data-admin-only><span>🧾</span><b>Pagos / Métodos de recarga</b><small>Banco · tarjeta · Binance · USDT</small><i>›</i></button>
    <button type="button" data-profile="clients" data-admin-only><span>👥</span><b>Clientes en vivo</b><small>Solo Admin</small><i>›</i></button>
    <button type="button" data-profile="sync" data-admin-only><span>🔄</span><b>Sincronizar catálogo</b><small>Servicios KraveAI en vivo</small><i>›</i></button>
  </div>
  <button type="button" class="krave-secondary" data-profile="switch" style="width:100%;margin-top:.9rem">Cambiar de cuenta</button>
  <button type="button" class="krave-logout" data-profile="logout">Cerrar sesión</button>
 </section></div>`);
function openSheet(id){$('#'+id).classList.add('open');document.body.style.overflow='hidden';}
function closeSheets(){$$('.sheet-backdrop').forEach(s=>s.classList.remove('open'));document.body.style.overflow='';}
window.kraveOpenAdmin=()=>{if(!sessionStorage.getItem('krave_admin')){if(typeof showToast==='function')showToast('Solo Admin');return;}refreshAdminUI();openSheet('adminSheet');};
function currentIdentity(){
  const admin=!!sessionStorage.getItem('krave_admin');
  let user=null;try{user=JSON.parse(localStorage.getItem('krave_user_profile')||'null');}catch(e){}
  return{admin,user,name:admin?'Admin':(user?.name||user?.username||'Mi cuenta'),username:user?.username||''};
}
function refreshAccessUI(){
  const id=currentIdentity();
  document.body.classList.toggle('krave-admin',id.admin);
  document.body.classList.toggle('krave-client',!id.admin);
  $$('[data-admin-only]').forEach(el=>{el.hidden=!id.admin;});
  $$('[data-client-only]').forEach(el=>{el.hidden=id.admin;});
  if(window.kraveRefreshCoinMeter)window.kraveRefreshCoinMeter();
  if(!id.admin&&typeof showView==='function'){
    const forbidden=['view-clients','view-farm','view-accounts'].some(viewId=>document.getElementById(viewId)?.classList.contains('active'));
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
  if(dst&&window.kraveMascota)dst.innerHTML=window.kraveMascota.figura(window.kraveMascota.cfg(),'saludando');
  else if(src&&dst)dst.innerHTML=src.innerHTML;
  const name=$('#kraveMascotaNombre')?.textContent?.replace(/^✦\s*/,'');
  if(name)$('#profileMascotName').textContent=name;
  $('#profileAaState').textContent=(document.documentElement.dataset.fontScale||100)+'%';
  applyTheme(themeMode(),false);
}
function openProfile(){refreshProfile();openSheet('profileSheet');}
window.kraveOpenProfile=openProfile;
window.kraveProfileChanged=function(){refreshProfile();refreshAdminUI();const id=currentIdentity();const label=document.querySelector('.krave-masc-perfil-txt');if(label)label.textContent=id.admin?'Admin':id.name;if(window.kraveRefreshCoinMeter)window.kraveRefreshCoinMeter(true);};
async function kraveLogout(nextMode){
  const id=currentIdentity();
  const userSession=localStorage.getItem('krave_user_session')||'';
  if(userSession)fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json','x-krave-user':userSession},body:JSON.stringify({action:'user-logout'})}).catch(()=>{});
  localStorage.removeItem('krave_user_session');localStorage.removeItem('krave_user_profile');
  sessionStorage.removeItem('krave_admin');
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
$$('[data-profile]').forEach(b=>b.addEventListener('click',()=>{
  const k=b.dataset.profile;
  if(k==='logout'){kraveLogout();return;}
  if(k==='switch'){const id=currentIdentity();kraveLogout(id.admin?'user':'admin');return;}
  closeSheets();
  if(k==='mascot'&&window.kraveMascota)window.kraveMascota.abrirSelector();
  if(k==='aa')openSheet('aaSheet');
  if(k==='admin')window.kraveOpenAdmin();
  if(k==='payments'&&window.openPayments)window.openPayments();
  if(k==='orders'&&window.openOrders)window.openOrders(true);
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
$$('.sheet-backdrop').forEach(s=>s.addEventListener('click',e=>{if(e.target===s)closeSheets();}));
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeSheets();});
/* Header cliente: medidor de coins en vivo (sin campana ni Aa).
   Admin conserva campana/Aa. El saldo se consulta seguido para que
   recargas aprobadas y ajustes Admin se reflejen sin recargar. */
const right=$('.right-head');
if(right&&!$('#kraveCoinMeter')){
  right.insertAdjacentHTML('afterbegin',`<button class="krave-coin-meter" id="kraveCoinMeter" type="button" hidden aria-label="Mis coins, ver saldo y recargar" title="Mis coins">
    <span class="krave-coin-orb" aria-hidden="true">🪙</span>
    <span class="krave-coin-main"><span class="krave-coin-line"><b id="kraveCoinAmount">—</b><small>coins</small></span><span class="krave-coin-track" aria-hidden="true"><i id="kraveCoinFill"></i></span></span>
    <span class="krave-coin-plus" aria-hidden="true">+</span>
  </button><span class="krave-bell" aria-hidden="true">🔔<i></i></span><button class="aa-btn" id="aaOpen" type="button" aria-label="Ajustar tamaño de letra">Aa</button>`);
}
$('#aaOpen')?.addEventListener('click',()=>openSheet('aaSheet'));
let kraveCoinBalance=null,kraveCoinFetching=false,kraveCoinLastFetch=0;
function kraveCoinFmt(v){return Number(v||0).toLocaleString('es-MX',{minimumFractionDigits:0,maximumFractionDigits:2});}
function kraveUpdateCoinMeter(walletOrCoins){
  const meter=$('#kraveCoinMeter'),amount=$('#kraveCoinAmount'),fill=$('#kraveCoinFill');
  if(!meter||!amount)return;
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
  if(kraveCoinFetching||(!force&&now-kraveCoinLastFetch<9000))return;
  kraveCoinFetching=true;kraveCoinLastFetch=now;
  try{
    const r=await fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json','x-krave-user':userSession},body:JSON.stringify({action:'wallet'})});
    const d=await r.json().catch(()=>({}));
    if(r.ok&&d.wallet)kraveUpdateCoinMeter(d.wallet);
  }catch(e){/* conserva el último saldo visible */}
  finally{kraveCoinFetching=false;}
}
window.kraveRefreshCoinMeter=kraveRefreshCoinMeter;
$('#kraveCoinMeter')?.addEventListener('click',()=>{if(window.openWallet)window.openWallet();});
kraveRefreshCoinMeter(true);
setInterval(()=>{if(!document.hidden)kraveRefreshCoinMeter();},12000);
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
    const order=['instagram','tiktok','youtube','facebook','x','whatsapp'];
    const cards=$$('#socialGrid .card');
    cards.sort((a,b)=>{
      const ai=order.indexOf(a.dataset.net),bi=order.indexOf(b.dataset.net);
      return (ai<0?99:ai)-(bi<0?99:bi);
    }).forEach((card,i)=>{
      grid.appendChild(card);
      if(!card.querySelector('.krave-plus'))card.insertAdjacentHTML('beforeend','<span class="krave-plus">+</span><span class="krave-connect">Conectar</span>');
    });
    grid.classList.add('krave-main-nets');
    $('.krave-connect-now')?.addEventListener('click',()=>grid.scrollIntoView({behavior:'smooth',block:'center'}));
  }
}
/* Red directa: sin submenú intermedio. Al tocar un logo se entra
   al menú/pedido de esa red, con sus servicios dentro y el mejor preseleccionado. */
function openNetworkDirect(key){
  if(!key||key==='missu')return;
  $$('#socialGrid .card').forEach(c=>c.classList.toggle('net-active',c.dataset.net===key));
  closeSheets();
  if(window.openSmmCatalog)window.openSmmCatalog(key,'');
}
document.addEventListener('krave:open-network',e=>openNetworkDirect(e.detail));
document.addEventListener('click',e=>{
  const card=e.target.closest&&e.target.closest('#socialGrid [data-net]');
  if(card&&card.dataset.net!=='missu'){e.preventDefault();e.stopPropagation();openNetworkDirect(card.dataset.net);}
},true);
/* Sidebar desktop propuesta 3 */
if(!$('.krave-sidebar')){
  document.body.insertAdjacentHTML('beforeend',`<aside class="krave-sidebar" aria-label="Menú KraveAI">
   <button type="button" class="active" data-side="home">⌂ Inicio</button>
   <button type="button" data-side="orders" data-client-only hidden>📦 Pedidos</button>
   <button type="button" data-side="coins" data-client-only hidden>🪙 Mis coins</button>
   <button type="button" data-side="services" data-admin-only hidden>▦ Servicios</button>
   <button type="button" data-side="clients" data-admin-only hidden>👥 Clientes</button>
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
    if(k==='clients'&&currentIdentity().admin&&typeof showView==='function')showView('clients');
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
fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'catalog',limit:1})})
 .then(r=>r.json()).then(d=>{const el=$('#metricServices');if(el&&d.totalCatalog)el.textContent=Number(d.totalCatalog).toLocaleString('es-MX');})
 .catch(()=>{const el=$('#metricServices');if(el)el.textContent='—';});
/* Menú según cuenta:
   Cliente: Inicio · Pedidos · Mis coins · Perfil.
   Admin: Inicio · Pedidos · Clientes · Farm · Cuentas. */
const navLabels={home:['⌂','Inicio'],orders:['📦','Pedidos'],coins:['🪙','Mis coins'],profile:['👤','Perfil'],clients:['👥','Clientes'],farm:['▦','Farm'],accounts:['👥','Cuentas']};
$$('.nav .item').forEach(el=>{const label=navLabels[el.dataset.go];if(label)el.innerHTML='<span class="nav-ic">'+label[0]+'</span><span>'+label[1]+'</span>';});
refreshAccessUI();
/* Precios: usa la misma sesión Admin de la entrada, sin pedir otra clave */
async function adminApi(action,token,body={}){
  const r=await fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json','x-krave-admin':token},body:JSON.stringify({action,...body})});
  const d=await r.json().catch(()=>({})); if(!r.ok)throw new Error(d.error||'Error '+r.status); return d;
}
async function refreshUsers(){
  const token=sessionStorage.getItem('krave_admin')||'',box=$('#adminUsersList');if(!token||!box)return;
  try{const d=await adminApi('admin-list-users',token);
   const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));box.innerHTML=d.users.length?d.users.map(u=>`<div class="krave-user-row"><span><b>${esc(u.name)}</b><small>@${esc(u.username)} · ${u.active?'Activa':'Desactivada'} · 🪙 ${Number(u.coins||0).toLocaleString('es-MX')} coins</small></span><button type="button" data-user-coins="${u.username}">Coins</button><button type="button" data-user-toggle="${u.username}" data-active="${u.active?'0':'1'}">${u.active?'Desactivar':'Activar'}</button><button type="button" data-user-reset="${u.username}">Clave</button><button type="button" data-user-delete="${u.username}">Borrar</button></div>`).join(''):'<small>Aún no hay cuentas creadas.</small>';
   box.querySelectorAll('[data-user-coins]').forEach(b=>b.onclick=async()=>{const coins=prompt('Coins a sumar a @'+b.dataset.userCoins+' (usa negativo para restar). $1 MXN = 10 coins','1000');if(coins==null)return;try{const r=await adminApi('admin-adjust-coins',token,{username:b.dataset.userCoins,coins:Number(coins),note:'Ajuste Admin'});showToast('🪙 Saldo @'+b.dataset.userCoins+': '+Number(r.wallet.coins).toLocaleString('es-MX')+' coins');refreshUsers();}catch(e){showToast('❌ '+e.message);}});
   box.querySelectorAll('[data-user-toggle]').forEach(b=>b.onclick=async()=>{await adminApi('admin-update-user',token,{username:b.dataset.userToggle,active:b.dataset.active==='1'});refreshUsers();});
   box.querySelectorAll('[data-user-reset]').forEach(b=>b.onclick=async()=>{const password=prompt('Nueva contraseña para @'+b.dataset.userReset+' (mínimo 6)');if(!password)return;try{await adminApi('admin-update-user',token,{username:b.dataset.userReset,password});showToast('🔐 Contraseña actualizada');}catch(e){showToast('❌ '+e.message);}});
   box.querySelectorAll('[data-user-delete]').forEach(b=>b.onclick=async()=>{if(!confirm('¿Borrar la cuenta @'+b.dataset.userDelete+'?'))return;await adminApi('admin-update-user',token,{username:b.dataset.userDelete,delete:true});refreshUsers();});
  }catch(e){box.innerHTML='<small>No se pudieron cargar las cuentas.</small>';}
}
function refreshAdminUI(){
  const token=sessionStorage.getItem('krave_admin')||'';
  const m=$('#metricAdmin'); if(m)m.textContent=token?'Activo ✓':'—';
  if(token){adminApi('pricing-config',token).then(c=>{if($('#priceAnchor'))$('#priceAnchor').value=c.anchorMXN;if($('#priceFx'))$('#priceFx').value=c.fxMXN;if($('#priceMargin'))$('#priceMargin').value=c.minMargin;}).catch(()=>{});adminApi('balance',token).then(d=>{$('#adminBalance').textContent='$'+Number(d.balance).toFixed(2)+' '+(d.currency||'USD');})
    .catch(()=>{$('#adminBalance').textContent='Revisar conexión';});refreshUsers();}
}
$('#adminPrices').addEventListener('click',()=>{closeSheets();if(window.openSmmCatalog)window.openSmmCatalog(null,'');});
$('#adminClients')?.addEventListener('click',()=>{closeSheets();if(typeof showView==='function')showView('clients');});
$('#adminOrders')?.addEventListener('click',()=>{closeSheets();if(window.openOrders)window.openOrders(true);});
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
$('#createUserBtn')?.addEventListener('click',async()=>{
  const token=sessionStorage.getItem('krave_admin')||'';
  try{const d=await adminApi('admin-create-user',token,{name:$('#newUserName').value,username:$('#newUsername').value,password:$('#newUserPassword').value});
   showToast('✅ Cuenta creada: @'+d.user.username);$('#newUserName').value='';$('#newUsername').value='';$('#newUserPassword').value='';refreshUsers();}
  catch(e){showToast('❌ '+e.message);}
});
refreshAdminUI();refreshAccessUI();
})();
