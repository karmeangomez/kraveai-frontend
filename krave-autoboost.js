/* Kravion AutoBoost — Community Manager 24/7 (MVP realista).
   Detecta, analiza, decide dentro de tus reglas, ejecuta, mide lo
   verificable y reporta/recomienda solo con datos reales. */
(function(){
const ENDPOINT='https://kraveai-smm.karmeang99.workers.dev';
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>n==null?'—':Number(n).toLocaleString('es-MX');
const SIZE_NAMES={5000:'Pequeño',10000:'Mediano',25000:'Grande',50000:'Artista'};
const MODE_NAMES={natural:'Natural · ritmo humano',rapido:'Rápido · en minutos',vip:'VIP · prioridad máxima'};
const TYPE_NAMES={likes:'❤️ Me gusta',views:'▶️ Vistas',comments:'💬 Comentarios',saves:'🔖 Guardados',shares:'↗️ Compartidos'};
let data=null,busy=false,validation=null,validationFor='',validationTimer=null,validationSeq=0;
function tokens(){const mode=sessionStorage.getItem('krave_identity_mode'),admin=sessionStorage.getItem('krave_admin')||'',user=localStorage.getItem('krave_user_session')||'';if(admin&&mode!=='user')return{admin,user:''};if(user&&mode!=='admin')return{admin:'',user};return{admin:'',user:''};}
async function api(action,body={},silent=false){
 const t=tokens();
 const loadToken=!silent&&window.kraveKravionLoadingStart?window.kraveKravionLoadingStart('user'):null;
 try{
  const r=await fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json',
   ...(t.admin?{'x-krave-admin':t.admin}:{}),...(t.user?{'x-krave-user':t.user}:{})},
   body:JSON.stringify({action,...body})});
  const d=await r.json().catch(()=>({}));
  if(!r.ok){const e=new Error(d.error||'Error '+r.status);e.status=r.status;throw e;}
  return d;
 }finally{ if(window.kraveKravionLoadingStop)window.kraveKravionLoadingStop(loadToken); }
}
const css=document.createElement('style');
css.textContent=`
.ab-bar{display:flex;align-items:center;gap:10px;width:100%;box-sizing:border-box;margin:10px 0 14px;padding:12px 14px;border-radius:18px;background:linear-gradient(90deg,#2a1a4a,#1a1030);border:1px solid #8b5cf6;box-shadow:0 10px 30px rgba(124,58,237,.28),inset 0 1px 0 rgba(255,255,255,.16);color:#fff;text-align:left;cursor:pointer;-webkit-tap-highlight-color:transparent}
.ab-bar:active{transform:scale(.99)}.ab-bar-main{flex:1;min-width:0}.ab-bar-title{display:block;font-weight:900;line-height:1.25}.ab-bar-sub{display:block;opacity:.86;font-size:.85rem;line-height:1.35;margin-top:2px}.ab-bar-go{font-size:1.3rem;opacity:.85}
.ab-card{position:relative;z-index:1;clear:both;box-sizing:border-box;margin:14px 0 18px;padding:16px;border-radius:22px;background:linear-gradient(145deg,rgba(124,58,237,.34),rgba(16,16,24,.96));border:1px solid rgba(167,139,250,.5);box-shadow:0 18px 44px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.18);color:#fff;cursor:pointer;overflow:hidden;-webkit-tap-highlight-color:transparent}
.ab-card:active{transform:scale(.99)}
.ab-card-title{display:block;font-size:1.08rem;font-weight:900;line-height:1.2;margin-top:9px}
.ab-card small{display:block;opacity:.86;margin-top:5px;line-height:1.4;font-size:.9rem}
.ab-card-cta{display:inline-flex;align-items:center;gap:6px;margin-top:12px;padding:9px 14px;border-radius:999px;background:linear-gradient(90deg,#7c3aed,#06b6d4);color:#fff;font-weight:900;font-size:.9rem}
.ab-pill{display:inline-block;padding:3px 10px;border-radius:999px;background:rgba(52,211,153,.18);border:1px solid rgba(52,211,153,.55);color:#6ee7b7;font-size:.72rem;font-weight:800;letter-spacing:.04em}
.ab-sheet{position:fixed;inset:0;z-index:9999!important;background:rgba(0,0,0,.86)!important;display:none;align-items:flex-end;justify-content:center}
.ab-sheet.open{display:flex}
.ab-panel{position:relative;z-index:1;box-sizing:border-box;width:min(640px,100%);max-height:92dvh;overflow:auto;background:#07070c!important;opacity:1;color:#fff;border:1px solid rgba(167,139,250,.45);border-bottom:0;border-radius:26px 26px 0 0;padding:20px 18px calc(20px + env(safe-area-inset-bottom));box-shadow:0 -18px 60px rgba(0,0,0,.75)}
.ab-panel h2{margin:0 48px 6px 0;line-height:1.2}.ab-panel .sub{opacity:.86;font-size:.92rem;line-height:1.45}
.ab-field{display:block;margin:12px 0}.ab-field span{display:block;font-size:.82rem;font-weight:700;margin-bottom:6px;opacity:.9}
.ab-field input,.ab-field select{width:100%;box-sizing:border-box;padding:12px;border-radius:14px;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.07);color:#fff;font-size:1rem}
.ab-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.ab-check{display:flex;gap:10px;align-items:flex-start;margin:12px 0;font-size:.92rem;line-height:1.35}
.ab-btn{width:100%;padding:14px;border:0;border-radius:16px;font-weight:900;font-size:1rem;cursor:pointer;margin-top:10px}
.ab-primary{background:linear-gradient(90deg,#7c3aed,#06b6d4);color:#fff;box-shadow:0 10px 28px rgba(124,58,237,.42)}
.ab-primary.ab-waiting{background:rgba(255,255,255,.12);color:rgba(255,255,255,.78);border:1px solid rgba(255,255,255,.2);box-shadow:none}
.ab-primary.ab-ready{background:linear-gradient(90deg,#7c3aed,#22c55e);color:#fff;box-shadow:0 12px 34px rgba(34,197,94,.35),0 10px 28px rgba(124,58,237,.45)}
.ab-ghost{background:rgba(255,255,255,.09);color:#fff;border:1px solid rgba(255,255,255,.25)}
.ab-danger{background:rgba(244,63,94,.16);color:#fda4af;border:1px solid rgba(244,63,94,.5)}
.ab-status{margin:14px 0;padding:14px;border-radius:18px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.16);line-height:1.45}
.ab-report{margin:10px 0;padding:12px;border-radius:16px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.13);font-size:.9rem;line-height:1.45}
.ab-report img{width:54px;height:54px;object-fit:cover;border-radius:12px;float:left;margin-right:10px}
.ab-note{font-size:.8rem;opacity:.75;line-height:1.4;margin-top:12px}
.ab-balance{display:inline-flex;gap:6px;align-items:center;margin:12px 0 2px;padding:8px 13px;border-radius:999px;background:rgba(52,211,153,.14);border:1px solid rgba(52,211,153,.5);color:#a7f3d0;font-weight:900}
.ab-advanced{margin:14px 0;border:1px solid rgba(255,255,255,.16);border-radius:18px;padding:12px 14px;background:rgba(255,255,255,.04)}
.ab-advanced summary{cursor:pointer;font-weight:900;padding:4px 0}
.ab-missing{display:none;margin-top:10px;padding:11px 13px;border-radius:14px;background:rgba(251,191,36,.13);border:1px solid rgba(251,191,36,.45);color:#fde68a;line-height:1.45;font-size:.92rem}
.ab-detected{display:none;margin-top:7px;font-size:.86rem;font-weight:800;color:#6ee7b7}
.ab-detected.saved{color:#c4b5fd}
.ab-detected.warn{color:#fcd34d}.ab-detected.err{color:#fda4af}.ab-detected.pending{color:#fcd34d}.ab-detected.checking{color:rgba(255,255,255,.7)}
.ab-monitor{margin-top:10px;padding:11px 13px;border-radius:14px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.14);font-size:.9rem;line-height:1.55}
.ab-balance-warn{display:none;margin-top:10px;padding:12px 13px;border-radius:16px;background:rgba(244,63,94,.13);border:1px solid rgba(244,63,94,.5);color:#fecdd3;line-height:1.45;font-size:.92rem}
.ab-balance-warn button{margin-top:9px;width:100%;padding:11px;border:0;border-radius:13px;background:linear-gradient(90deg,#f43f5e,#7c3aed);color:#fff;font-weight:900;cursor:pointer}
.ab-cancel{display:block;margin:12px auto 0;padding:6px 10px;border:0;background:transparent;color:rgba(255,255,255,.68);font-weight:700;cursor:pointer}
.ab-contract{margin-top:12px;font-size:.92rem;line-height:1.45}.ab-contract summary{cursor:pointer;color:#67e8f9;font-weight:800}
.ab-field input:disabled{opacity:.45}
.ab-close{position:absolute;top:14px;right:14px;background:rgba(255,255,255,.12);color:#fff;border:1px solid rgba(255,255,255,.2);border-radius:999px;width:38px;height:38px;font-size:1.15rem;cursor:pointer;display:grid;place-items:center}
@media(min-width:700px){.ab-sheet{align-items:center}.ab-panel{border-radius:26px}}`;
document.head.appendChild(css);
document.querySelectorAll('#autoboostSheet,.ab-sheet').forEach(el=>el.remove());
const sheet=document.createElement('div');
sheet.className='ab-sheet';sheet.id='autoboostSheet';
sheet.innerHTML=`<section class="ab-panel" role="dialog" aria-modal="true" aria-label="Kravion AutoBoost">
<button class="ab-close" id="abClose" aria-label="Cerrar">×</button>
<h2>🛡️ Kravion AutoBoost</h2>
<div class="sub"><b>Tu manager automático 24/7.</b> Tú publicas y Kravion trabaja por ti. La detección automática puede tardar si Instagram bloquea la lectura; con <b>Ya publiqué</b> pides verificación en un toque.</div>
<div id="abBody"><div class="ab-status">Cargando…</div></div>
<p class="ab-note">Solo métricas públicas de Instagram. Sin promesas falsas: si Instagram no deja leer tu perfil, Kravion lo dice y no inventa datos.</p>
</section>`;
document.body.appendChild(sheet);
sheet.addEventListener('click',e=>{if(e.target===sheet)closeSheet();});
$('#abClose').onclick=closeSheet;
function closeSheet(){sheet.classList.remove('open');document.body.style.overflow='';}
function planTotal(size,kind){const p=data?.plans?.[size]?.[kind];return p?fmt(p.total):'—';}
function parseIgInput(v){
 const raw=String(v||'').trim();
 if(!raw)return{username:'',url:'',invalid:false};
 const reserved=new Set(['p','reel','reels','tv','stories','story','explore','accounts','account','direct','share','about','developer','legal','privacy','terms','challenge','emails','web','api','graphql','static','favicon.ico','robots.txt']);
 let candidate='';
 const compact=raw.replace(/\s+/g,'');
 if(/instagram\.com|threads\.(?:com|net)/i.test(compact)){
  try{
   const withScheme=/^[a-z][a-z0-9+.-]*:\/\//i.test(compact)?compact:'https://'+compact.replace(/^\/+/, '');
   const u=new URL(withScheme);
   const host=u.hostname.toLowerCase();
   if(!/(^|\.)instagram\.com$/.test(host)&&!/(^|\.)threads\.(com|net)$/.test(host))return{username:'',url:'',invalid:true};
   const seg=u.pathname.split('/').filter(Boolean).map(x=>{try{return decodeURIComponent(x);}catch(e){return x;}});
   candidate=String(seg[0]||'').replace(/^@/,'').toLowerCase();
   if(!candidate||reserved.has(candidate))return{username:'',url:'',invalid:true};
  }catch(e){return{username:'',url:'',invalid:true};}
 }else{
  if(compact.includes('/'))return{username:'',url:'',invalid:true};
  candidate=compact.replace(/^@/,'').toLowerCase();
 }
 if(!/^[a-z0-9._]{1,30}$/.test(candidate)||candidate.startsWith('.')||candidate.endsWith('.')||candidate.includes('..'))
  return{username:'',url:'',invalid:true};
 return{username:candidate,url:'https://www.instagram.com/'+candidate+'/',invalid:false};
}
function cleanIg(v){return parseIgInput(v).username;}
function igProfileUrl(v){return parseIgInput(v).url;}
function ago(iso){if(!iso)return'—';const ms=Date.now()-Date.parse(iso);if(!Number.isFinite(ms))return'—';
 if(ms<60000)return'hace menos de 1 min';const m=Math.round(ms/60000);
 if(m<60)return`hace ${m} min`;const h=Math.round(m/60);if(h<24)return`hace ${h} h`;
 return new Date(iso).toLocaleString('es-MX');}
function monitorLabel(c){
 if(!c)return'';
 if(!c.active)return'⚪ Apagado';
 if(c.paused)return'⏸ Pausado por ti';
 const st=c.monitorStatus||c.checkStatus||c.validationStatus;
 if(st==='private')return'⚠️ Cuenta privada · monitoreo en pausa';
 if(st==='not_found')return'❌ Usuario no encontrado';
 if(st==='pending')return'⏳ Pendiente de verificación';
 return'🟢 Monitoreando ✓';
}
function accountKey(){const t=tokens();if(t.admin)return 'admin';try{return JSON.parse(localStorage.getItem('krave_user_profile')||'{}').username||'cliente';}catch(e){return 'cliente';}}
function savedIg(){try{const v=localStorage.getItem('krave_autoboost_ig_'+accountKey())||'';return igProfileUrl(v)||v;}catch(e){return '';}}
function rememberIg(v){const url=igProfileUrl(v);if(!url)return;try{localStorage.setItem('krave_autoboost_ig_'+accountKey(),url);}catch(e){}}
function reportHtml(r){
 const sent=(r.parts||[]).filter(p=>p.status==='sent');
 const coins=sent.reduce((a,p)=>a+Number(p.coins||0),0);
 const delta=(a,b)=>a==null||b==null?'—':(b-a>=0?'+':'')+fmt(b-a);
 return`<article class="ab-report">
  ${r.thumb?`<img src="${esc(r.thumb)}" alt="">`:''}
  <b>${r.kind==='video'?'▶️ Video/reel':r.kind==='carrusel'?'🖼️ Carrusel':'📷 Foto'}</b> · ${esc(r.status)}<br>
  <small>Detectada ${new Date(r.detectedAt).toLocaleString('es-MX')} · <a href="${esc(r.link)}" target="_blank" rel="noopener" style="color:#67e8f9">ver publicación</a></small>
  ${r.reason?`<div>${esc(r.reason)}</div>`:''}
  ${(r.parts||[]).map(p=>`<div>${TYPE_NAMES[p.type]||esc(p.type)} · ${fmt(p.qty)} · 🪙 ${fmt(p.coins)} · ${esc(p.status)}${p.sentAt?' · '+new Date(p.sentAt).toLocaleTimeString('es-MX'):''}${p.error?`<br><small>${esc(p.error)}</small>`:''}</div>`).join('')}
  ${coins?`<div><b>Coins usados: 🪙 ${fmt(coins)}</b>${r.balanceAfter!=null?` · Saldo después: 🪙 ${fmt(r.balanceAfter)}`:''}</div>`:''}
  <div><small>Antes: ❤️ ${fmt(r.before?.likes)} · 💬 ${fmt(r.before?.comments)}${r.before?.views!=null?' · ▶️ '+fmt(r.before.views):''} · seguidores ${fmt(r.before?.followers)}</small></div>
  ${r.after?`<div><small>Después (24 h): ❤️ ${fmt(r.after.likes)} (${delta(r.before?.likes,r.after.likes)}) · 💬 ${fmt(r.after.comments)} (${delta(r.before?.comments,r.after.comments)})${r.after.views!=null?' · ▶️ '+fmt(r.after.views)+' ('+delta(r.before?.views,r.after.views)+')':''} · seguidores ${fmt(r.after.followers)} (${delta(r.before?.followers,r.after.followers)})${r.after.note?' · '+esc(r.after.note):''}</small></div>`:'<div><small>Medición después: a las 24 h, si la publicación sigue visible.</small></div>'}
 </article>`;
}
function render(){
 const body=$('#abBody');if(!body)return;
 const t=tokens();
 if(t.admin&&data?.admin){
  body.innerHTML=`<div class="ab-status"><b>Admin:</b> ${data.configs.length} cliente(s) con AutoBoost.</div>`+
   data.configs.map(c=>`<div class="ab-report"><b>@${esc(c.username)}</b> → IG <a href="${esc(c.igProfileUrl||('https://www.instagram.com/'+c.igUsername+'/'))}" target="_blank" rel="noopener" style="color:#67e8f9">@${esc(c.igUsername)}</a> · ${c.active?(c.paused?'pausado':'activo'):'apagado'} · combo ${SIZE_NAMES[c.comboSize]} · ${MODE_NAMES[c.mode].split(' ·')[0]}<br><small>${monitorLabel(c)}${c.manualPending?' · 📣 Ya publiqué pendiente':''} · Última revisión: ${ago(c.lastCheckAt)} · Última publicación detectada: ${c.lastDetectedAt?ago(c.lastDetectedAt):'ninguna todavía'}${c.lastError?'<br>'+esc(c.lastError):''}</small></div>`).join('');
  return;
 }
 const c=data?.config;
 const prefillIg=c?.igProfileUrl||c?.igUsername||savedIg();
 const status=c?`<div class="ab-status"><span class="ab-pill">${c.active?(c.paused?'⏸ PAUSADO':'● ACTIVO'):'APAGADO'}</span>
  <div style="margin-top:8px"><b><a href="${esc(c.igProfileUrl||('https://www.instagram.com/'+c.igUsername+'/'))}" target="_blank" rel="noopener" style="color:#67e8f9">@${esc(c.igUsername)}</a></b> · combo ${SIZE_NAMES[c.comboSize]} · modo ${MODE_NAMES[c.mode].split(' ·')[0]}<br>
  Saldo: 🪙 ${fmt(data.walletCoins)} coins · Comprometido hoy 🪙 ${fmt(c.committed?.day)} · este mes 🪙 ${fmt(c.committed?.month)}<br>
  </div>
  <div class="ab-monitor"><b>Estado: ${monitorLabel(c)}</b><br>
  Última revisión: ${ago(c.lastCheckAt)}${c.lastSuccessfulCheckAt?' · última lectura buena: '+ago(c.lastSuccessfulCheckAt):''}<br>
  Última publicación detectada: ${c.lastDetectedAt?ago(c.lastDetectedAt)+(c.lastDetectedKind?' · '+esc(c.lastDetectedKind):''):'ninguna todavía'}<br>
  ${c.lastSeenShortcode?`Última publicación vista: <a href="https://www.instagram.com/p/${esc(c.lastSeenShortcode)}/" target="_blank" rel="noopener" style="color:#67e8f9">${esc(c.lastSeenShortcode)}</a> · ` :''}${c.followers!=null?'seguidores '+fmt(c.followers)+' · ':''}${c.mediaCount!=null?'publicaciones '+fmt(c.mediaCount):''}
  ${c.baselineDone?'':'<br>Esperando primera lectura (línea base, sin cobrar publicaciones viejas).'}
  ${c.manualPending?'<br><b>📣 Ya publiqué:</b> verificación pendiente. Kravion reintenta solo; no se cobra nada hasta verificar tu publicación y que alcance saldo/reglas.':''}
  ${c.active&&!c.paused?'<br><small>Automático: revisión aprox. cada 10 minutos. Instagram a veces bloquea lectores y puede tardar más; para no esperar, toca Ya publiqué.</small>':''}
  ${c.lastError?'<br>'+esc(c.lastError):''}</div>
  ${c.active&&!c.paused?`<button class="ab-btn ab-primary ab-ready" id="abPublished" ${busy?'disabled':''}>📣 Ya publiqué</button>
  <small style="display:block;margin-top:6px;opacity:.82;line-height:1.4">Un toque: Kravion verifica tu publicación más reciente y, si no fue atendida y alcanza tu saldo/reglas, envía el combo. Si Instagram bloquea la lectura, queda pendiente y reintenta solo.</small>`:''}
  <button class="ab-btn ab-ghost" id="abCheck" ${busy?'disabled':''}>↻ Revisar estado</button>
  <button class="ab-btn ab-ghost" id="abPause" ${busy?'disabled':''}>${c.paused?'▶ Reanudar':'⏸ Pausar en un toque'}</button>
  <button class="ab-btn ab-danger" id="abOff" ${busy?'disabled':''}>Apagar AutoBoost</button></div>`:'';
 body.innerHTML=status+`
 <form id="abForm" novalidate>
  <label class="ab-field"><span>¿En qué cuenta?</span>
   <input id="abIg" placeholder="https://instagram.com/tuusuario" value="${esc(prefillIg)}" autocomplete="off" autocapitalize="none" spellcheck="false" inputmode="url">
   <small style="display:block;margin-top:6px;opacity:.78;line-height:1.35">Pega el link de tu perfil de Instagram, o escribe @tuusuario.</small>
   <small class="ab-detected" id="abDetected"></small></label>
  <label class="ab-field"><span>¿Qué plan quieres?</span><select id="abSize">
    ${[5000,10000,25000,50000].map(s=>`<option value="${s}" ${(c?.comboSize||5000)===s?'selected':''}>${SIZE_NAMES[s]} · foto 🪙 ${planTotal(s,'foto')} · video 🪙 ${planTotal(s,'video')}</option>`).join('')}
   </select></label>
  <label class="ab-field"><span>¿Cómo lo entrega?</span><select id="abMode">
    ${Object.entries(MODE_NAMES).map(([v,n])=>`<option value="${v}" ${(c?.mode||'natural')===v?'selected':''}>${n}</option>`).join('')}
   </select></label>
  <div class="ab-balance">💰 Saldo: 🪙 ${fmt(data?.walletCoins)} coins</div>
  <div class="ab-balance-warn" id="abBalanceWarn"></div>
  <details class="ab-advanced">
   <summary>⚙️ Configuración avanzada</summary>
   <p class="ab-note">Opcional. Si lo dejas vacío, no hay límite.</p>
   <label class="ab-field"><span>Límite por publicación (coins)</span><input id="abCapPost" type="number" min="0" inputmode="numeric" placeholder="Sin límite" value="${c?.capPost||''}"></label>
   <label class="ab-field"><span>Límite diario (coins)</span><input id="abCapDay" type="number" min="0" inputmode="numeric" placeholder="Sin límite" value="${c?.capDay||''}"></label>
   <label class="ab-field"><span>Límite mensual (coins)</span><input id="abCapMonth" type="number" min="0" inputmode="numeric" placeholder="Sin límite" value="${c?.capMonth||''}"></label>
   <label class="ab-check"><input type="checkbox" id="abNight" ${c?.nightOn?'checked':''}><span><b>No trabajar de noche</b></span></label>
   <div class="ab-grid">
    <label class="ab-field"><span>Desde</span><input id="abNightStart" type="time" value="${esc(c?.nightStart||'23:00')}" ${c?.nightOn?'':'disabled'}></label>
    <label class="ab-field"><span>Hasta</span><input id="abNightEnd" type="time" value="${esc(c?.nightEnd||'07:00')}" ${c?.nightOn?'':'disabled'}></label>
   </div>
   <label class="ab-check"><input type="checkbox" id="abPartial" ${c?.partial?'checked':''}><span>Si no alcanza el saldo, envía lo que sí se pueda.</span></label>
  </details>
  <div class="ab-contract">Solo gastas cuando publicas. Sin sorpresas.
   <details><summary>Ver detalles</summary><p class="ab-note">Automático: Kravion revisa aprox. cada 10 minutos, pero Instagram a veces bloquea la lectura y la detección puede tardar. Manual: al publicar, toca <b>Ya publiqué</b> y Kravion verifica en ese momento; si Instagram bloquea, queda pendiente y reintenta solo. Solo gasta si alcanza tu saldo y respeta tus límites, nunca endeuda y reembolsa si un envío falla. Nada corre antes de activar. Puedes pausar en un toque.</p></details>
  </div>
  <div class="ab-missing" id="abMissing"></div>
  <button class="ab-btn ab-primary" id="abSave" ${busy?'disabled':''}>${busy?'Activando…':c?'Guardar y seguir':'🚀 ACTIVAR AHORA'}</button>
  <button class="ab-cancel" type="button" id="abCancel">Cancelar</button>
  <div id="abMsg" style="margin-top:10px"></div>
 </form>
 ${data?.recommendation?`<div class="ab-status">💡 <b>Recomendación Kravion:</b> ${esc(data.recommendation)}</div>`:''}
 ${c?.reports?.length?`<h3>Reportes por publicación</h3>${c.reports.map(reportHtml).join('')}`:''}`;
 const msg=t2=>{const m=$('#abMsg');if(m)m.textContent=t2;};
 const syncState=()=>{
  const parsed=parseIgInput($('#abIg').value),ig=parsed.username,list=[];
  if(parsed.invalid)list.push('Pega el link de tu perfil de Instagram (instagram.com/tuusuario) o escribe @tuusuario');
  else if(!ig)list.push('Pega el link de tu perfil de Instagram o escribe @tuusuario');
  const vv=(validation&&validationFor===ig)?validation:null;
  if(vv&&vv.status==='private')list.push('Esta cuenta es privada: hazla pública para monitorearla');
  if(vv&&vv.status==='not_found')list.push('Usuario no encontrado: revisa el link o el @usuario');
  if(!$('#abSize').value)list.push('Elige un plan');
  const box=$('#abMissing');
  if(box){box.style.display='none';box.innerHTML='';}
  const btn=$('#abSave');
  if(btn&&!busy){
   const blocked=vv&&(vv.status==='private'||vv.status==='not_found');
   btn.textContent=parsed.invalid?'Pega el link de tu perfil para activar':!ig?'Pega tu link de Instagram para activar'
    :blocked?(vv.status==='private'?'Cuenta privada: no se puede monitorear':'Usuario no encontrado')
    :(c?'Guardar y seguir':'🚀 ACTIVAR AHORA');
   btn.classList.toggle('ab-waiting',!ig||parsed.invalid||!!blocked);
   btn.classList.toggle('ab-ready',!!ig&&!parsed.invalid&&!blocked);
   btn.setAttribute('aria-disabled',ig&&!parsed.invalid&&!blocked?'false':'true');
  }
  const det=$('#abDetected');
  const v=vv;
  if(det){
   if(parsed.invalid){det.style.display='block';det.className='ab-detected err';det.textContent='⚠️ Ese no parece link de perfil. Pega instagram.com/tuusuario o escribe @tuusuario.';}
   else if(!ig){det.style.display='none';det.textContent='';}
   else if(v){
    det.style.display='block';
    det.className='ab-detected'+((v.status==='public'||v.exists)?'':v.status==='private'?' warn':v.status==='not_found'?' err':' pending');
    det.textContent=v.message+((v.status==='public'||v.exists)&&v.followers!=null?` · ${fmt(v.followers)} seguidores`:'')+((v.status==='public'||v.exists)&&v.mediaCount!=null?` · ${fmt(v.mediaCount)} publicaciones`:'');
   }else if(c&&cleanIg(c.igUsername)===ig&&c.validationStatus){
    det.style.display='block';
    det.className='ab-detected'+(c.validationStatus==='public'?'':c.validationStatus==='private'?' warn':c.validationStatus==='not_found'?' err':' pending');
    det.textContent=c.validationStatus==='public'?`✓ @${ig} detectado · cuenta pública`
     :c.validationStatus==='private'?'⚠️ Esta cuenta es privada, no se puede monitorear'
     :c.validationStatus==='not_found'?'❌ Usuario no encontrado'
     :'⏳ Pendiente: Instagram bloqueó la lectura ahora. Puedes activar; al publicar toca Ya publiqué y Kravion reintenta.';
   }else{
    det.style.display='block';det.className='ab-detected checking';
    det.textContent=`Verificando @${ig} en Instagram… · ${parsed.url}`;
   }
  }
  const warn=$('#abBalanceWarn'),wallet=Number(data?.walletCoins);
  if(warn){
   const size=$('#abSize').value,foto=Number(data?.plans?.[size]?.foto?.total),video=Number(data?.plans?.[size]?.video?.total);
   const needed=Math.max(foto||0,video||0),missingCoins=Math.max(0,needed-wallet);
   if(Number.isFinite(wallet)&&needed>0&&missingCoins>0){
    const partial=$('#abPartial')?.checked;
    const reaches=foto&&wallet>=foto?'foto':video&&wallet>=video?'video':'';
    warn.style.display='block';
    warn.innerHTML=`⚠️ <b>Te faltan 🪙 ${fmt(missingCoins)} coins</b> para este plan completo.${partial?' Con saldo parcial activo, Kravion enviará solo lo que sí alcance.':reaches?` Con tu saldo sí alcanza para ${reaches}, pero no para el otro formato.`:' Activa saldo parcial en Avanzado o recarga para cubrirlo completo.'}<button type="button" id="abRecharge">Recargar coins</button>`;
    $('#abRecharge').onclick=()=>{closeSheet();if(window.openWallet)window.openWallet(Math.ceil(missingCoins));};
   }else{warn.style.display='none';warn.innerHTML='';}
  }
  return list;
 };
 const missing=()=>{
  const list=syncState(),box=$('#abMissing');
  if(box&&list.length){box.style.display='block';box.innerHTML='⚠️ <b>Falta:</b><br>• '+list.join('<br>• ');}
  return list;
 };
 const runValidate=async()=>{
  const parsed=parseIgInput($('#abIg').value),ig=parsed.username;
  if(!ig){validation=null;validationFor='';syncState();return;}
  const seq=++validationSeq;
  try{
   const d=await api('autoboost-validate',{igUsername:ig,igProfileUrl:parsed.url},true).catch(()=>null);
   const needLive=!d?.validation||(d.validation.status==='pending'&&!d.validation.exists);
   const live=needLive?await fetch('/.netlify/functions/ig-live-validate?u='+encodeURIComponent(ig)).then(r=>r.json()).catch(()=>null):null;
   if(seq!==validationSeq)return;
   const lv=live&&live.validation;
   if(lv&&(lv.status==='public'||lv.status==='private'||lv.exists===true)){
    validation={...lv,message:lv.status==='public'?`✓ @${ig} detectado · cuenta pública`
     :lv.status==='private'?'⚠️ Esta cuenta es privada, no se puede monitorear'
     :`✓ @${ig} detectado en vivo · ⏳ Instagram aún no deja leer sus publicaciones; al publicar toca Ya publiqué`};
   }else validation=(d&&d.validation)||{status:'pending',message:'⏳ Pendiente: Instagram bloqueó la lectura ahora. Puedes activar; al publicar toca Ya publiqué y Kravion reintenta.'};
   validationFor=ig;
  }catch(e){if(seq!==validationSeq)return;validation={status:'pending',message:'⏳ Pendiente: Instagram bloqueó la lectura ahora. Puedes activar; al publicar toca Ya publiqué y Kravion reintenta.'};validationFor=ig;}
  syncState();
 };
 $('#abIg').addEventListener('input',()=>{rememberIg($('#abIg').value);
  validation=null;validationFor='';syncState();
  clearTimeout(validationTimer);validationTimer=setTimeout(runValidate,900);});
 $('#abIg').addEventListener('blur',()=>{const url=igProfileUrl($('#abIg').value);if(url)$('#abIg').value=url;syncState();});
 if(cleanIg(prefillIg))runValidate();
 $('#abSize').addEventListener('change',syncState);
 $('#abPartial').addEventListener('change',syncState);
 syncState();
 $('#abNight').addEventListener('change',e=>{$('#abNightStart').disabled=!e.target.checked;$('#abNightEnd').disabled=!e.target.checked;});
 $('#abCancel').onclick=closeSheet;
 $('#abForm').onsubmit=async e=>{
  e.preventDefault();if(busy)return;if(missing().length){$('#abIg').focus();return;}
  const parsed=parseIgInput($('#abIg').value);
  const payload={igUsername:parsed.username,igProfileUrl:parsed.url,comboSize:Number($('#abSize').value),
    mode:$('#abMode').value,capPost:Number($('#abCapPost').value),capDay:Number($('#abCapDay').value),
    capMonth:Number($('#abCapMonth').value),nightOn:$('#abNight').checked,
    nightStart:$('#abNightStart').value,nightEnd:$('#abNightEnd').value,partial:$('#abPartial').checked};
  rememberIg(payload.igProfileUrl);busy=true;render();
  try{
   const d=await api('autoboost-save',payload);
   data={...data,config:d.config};busy=false;render();
   msg(d.read===false?'Activado. Instagram bloqueó la primera lectura; no cobrará publicaciones viejas. Cuando publiques, toca Ya publiqué para verificar en un toque.'
    :'✅ AutoBoost activo. Línea base tomada: solo actuará con publicaciones nuevas.');
  }catch(err){busy=false;render();msg(err.message&&/^[⚠️❌⏳]/.test(err.message)?err.message:'⚠️ '+err.message);}
 };
 const bind=(id,fn)=>{const el=$(id);if(el)el.onclick=fn;};
 bind('#abPause',async()=>{busy=true;render();try{const d=await api('autoboost-pause',{});data.config=d.config;}catch(e){}busy=false;render();});
 bind('#abOff',async()=>{busy=true;render();try{const d=await api('autoboost-pause',{off:true});data.config=d.config;}catch(e){}busy=false;render();});
 bind('#abPublished',async()=>{
  if(busy)return;
  if(!confirm('¿Ya publicaste? Kravion verificará tu publicación más reciente y, si no fue atendida y alcanza tu saldo/reglas, enviará el combo.'))return;
  busy=true;render();
  try{
   const d=await api('autoboost-manual',{});
   data.config=d.config;data.recommendation=d.recommendation;busy=false;render();
   msg(d.message||'📣 Verificación registrada. Kravion sigue revisando.');
  }catch(e){busy=false;render();msg('⚠️ '+(e.message||'No se pudo verificar ahora. Intenta en un minuto.'));}
 });
 bind('#abCheck',async()=>{busy=true;render();try{const d=await api('autoboost-check',{});data.config=d.config;data.recommendation=d.recommendation;busy=false;render();if(d.message)msg(d.message);}catch(e){busy=false;render();msg('⚠️ '+(e.message||'No se pudo revisar ahora.'));}});
 paintBar();
}
async function openSheet(){
 sheet.classList.add('open');document.body.style.overflow='hidden';
 $('#abBody').innerHTML='<div class="ab-status">Cargando tu Community Manager…</div>';
 try{data=await api('autoboost-get',{});render();}
 catch(e){const login=e.status===401||/inicia sesión|sesión vencida/i.test(e.message||'');
  $('#abBody').innerHTML=`<div class="ab-status">⚠️ ${esc(e.message)}<br><small>${login?'Inicia sesión con tu cuenta para activar AutoBoost.':'No se pudo cargar AutoBoost. Cierra y vuelve a tocar la barra para reintentar.'}</small></div>`;}
}
window.kraveOpenAutoBoost=openSheet;
function paintBar(){
 const bar=$('#autoboostBar');if(!bar)return;
 const c=data?.config;
 let title='🛡️ Activar Community Manager 24/7';
 let sub='Kravion comenta y mide por ti · Solo cuando publicas';
 if(data?.admin){title='🛡️ Community Manager 24/7';sub=`${data.configs?.length||0} cliente(s) con AutoBoost · Toca para ver`;}
 else if(c?.active&&!c.paused){title='🛡️ Community Manager 24/7 activo';
  sub=c.manualPending?`📣 Ya publiqué pendiente · @${c.igUsername} · Instagram bloqueó la lectura, Kravion reintenta`
   :`${monitorLabel(c)} · @${c.igUsername} · última revisión ${ago(c.lastCheckAt)} · ¿Publicaste? Toca Ya publiqué`;}
 else if(c?.active&&c.paused){title='⏸ Community Manager 24/7 pausado';sub=`@${c.igUsername} · Toca para reanudar`;}
 else if(c){title='🛡️ Activar Community Manager 24/7';sub=`@${c.igUsername} está apagado · Toca para activar`;}
 bar.innerHTML=`<span class="ab-bar-main"><span class="ab-bar-title">${esc(title)}</span><span class="ab-bar-sub">${esc(sub)}</span></span><span class="ab-bar-go">›</span>`;
 bar.setAttribute('aria-label',title);
}
let barStatusTried=false;
async function loadBarStatus(){
 if(barStatusTried)return;barStatusTried=true;
 const t=tokens();if(!t.admin&&!t.user)return;
 try{data=await api('autoboost-get',{},true);paintBar();}catch(e){}
}
function mountCard(){
 const home=$('#view-home');if(!home)return;
 document.querySelectorAll('#autoboostCard,.ab-card').forEach(el=>el.remove());
 const bars=[...document.querySelectorAll('#autoboostBar,.ab-bar')];
 bars.slice(1).forEach(el=>el.remove());
 let bar=bars[0];
 if(!bar){
  bar=document.createElement('button');
  bar.type='button';bar.className='ab-bar';bar.id='autoboostBar';
  bar.onclick=openSheet;
  paintBarSoon(bar);
 }
 const updates=$('#kraveUpdatesBar');
 const head=document.querySelector('.krave-network-head');
 if(updates&&updates.parentNode){
  if(bar.previousElementSibling!==updates)updates.insertAdjacentElement('afterend',bar);
 }else if(head&&head.parentNode){
  if(bar.nextElementSibling!==head)head.insertAdjacentElement('beforebegin',bar);
 }else if(bar.parentNode!==home){
  home.appendChild(bar);
 }
 paintBar();loadBarStatus();
}
function paintBarSoon(bar){
 bar.innerHTML=`<span class="ab-bar-main"><span class="ab-bar-title">🛡️ Activar Community Manager 24/7</span><span class="ab-bar-sub">Kravion comenta y mide por ti · Solo cuando publicas</span></span><span class="ab-bar-go">›</span>`;
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mountCard);
else mountCard();
setInterval(mountCard,3000);
})();
