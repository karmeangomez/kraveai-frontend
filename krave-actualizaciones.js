/* Actualizaciones KraveAI en vivo v191 (2026-12-23).
   Barra discreta en Inicio; al tocar se abre todo: servicios nuevos,
   precios que cambian (solo coins KraveAI por 1,000), servicios que
   salen y avisos del creador. Conectado real al catálogo: el servidor
   revisa en vivo y guarda cada cambio. Nada de costos del proveedor. */
(function(){
const ENDPOINT='https://kraveai-smm.karmeang99.workers.dev';
const $=s=>document.querySelector(s);
function authHeaders(){
 const mode=sessionStorage.getItem('krave_identity_mode'),a=sessionStorage.getItem('krave_admin')||'',u=localStorage.getItem('krave_user_session')||'';
 if(a&&mode!=='user')return{'x-krave-admin':a};
 if(u&&mode!=='admin')return{'x-krave-user':u};
 return null;
}
async function api(action,body={},userLoad=false){
 const h=authHeaders();if(!h)throw new Error('Inicia sesión primero');
 const loadToken=userLoad&&window.kraveKravionLoadingStart?window.kraveKravionLoadingStart('user'):null;
 try{
  const r=await fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json',...h},body:JSON.stringify({action,...body})});
  const d=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(d.error||'No se pudo revisar en vivo, inténtalo de nuevo');
  return d;
 }finally{ if(window.kraveKravionLoadingStop)window.kraveKravionLoadingStop(loadToken); }
}
const esc=s=>String(s??'').replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const coins=v=>v==null?'—':Number(v).toLocaleString('es-MX',{maximumFractionDigits:2});
const NET={instagram:'Instagram',tiktok:'TikTok',youtube:'YouTube',threads:'Threads',x:'X',facebook:'Facebook',linkedin:'LinkedIn',spotify:'Spotify',telegram:'Telegram',kick:'Kick',kraveai:'KraveAI',other:'Otros'};
const TYPE={followers:'Seguidores',likes:'Me gusta',views:'Vistas',comments:'Comentarios',shares:'Compartidos',saves:'Guardados',live:'En vivo',creator:'Creador',other:'Servicio'};
function when(iso){
 const d=new Date(iso);if(isNaN(d))return'';
 const hoy=new Date();const mismo=d.toDateString()===hoy.toDateString();
 const hora=d.toLocaleTimeString('es-MX',{hour:'numeric',minute:'2-digit'});
 return mismo?'Hoy '+hora:d.toLocaleDateString('es-MX',{day:'numeric',month:'short'})+' · '+hora;
}
const style=document.createElement('style');
style.textContent=`
#kraveUpdatesBar{display:flex;align-items:center;gap:8px;width:100%;box-sizing:border-box;margin:10px 0 2px;padding:9px 12px;border-radius:999px;border:1px solid rgba(169,200,245,.4);background:linear-gradient(135deg,rgba(7,20,46,.92),rgba(18,48,94,.85));color:#f7faff;font:inherit;font-size:.78rem;font-weight:800;cursor:pointer;text-align:left}
#kraveUpdatesBar .ku-dot{width:8px;height:8px;border-radius:50%;background:#4ade80;box-shadow:0 0 8px #4ade80;flex:0 0 auto}
#kraveUpdatesBar .ku-sub{font-weight:600;color:#a9c8f5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#kraveUpdatesBar .ku-count{margin-left:auto;background:#e8eef7;color:#07142e;border-radius:999px;padding:2px 8px;font-size:.7rem;white-space:nowrap}
#kraveUpdatesBar .ku-go{color:#a9c8f5;flex:0 0 auto}
body.locked #kraveUpdatesBar{display:none!important}
#kraveUpdatesSheet{position:fixed;inset:0;z-index:400;background:rgba(3,7,18,.72);backdrop-filter:blur(8px);display:none}
#kraveUpdatesSheet.open{display:block}
.ku-box{position:absolute;left:0;right:0;bottom:0;top:5%;max-width:560px;margin:0 auto;background:linear-gradient(180deg,#07142e,#030712);color:#f7faff;border:1px solid rgba(169,200,245,.4);border-bottom:0;border-radius:26px 26px 0 0;display:flex;flex-direction:column;overflow:hidden}
.ku-head{display:flex;gap:10px;align-items:center;padding:14px 16px;border-bottom:1px solid rgba(169,200,245,.25)}
.ku-head b{font-size:17px}.ku-head small{display:block;color:#a9c8f5}
.ku-close{margin-left:auto;background:rgba(255,255,255,.08);color:#fff;border:0;width:38px;height:38px;border-radius:50%;font-size:18px;cursor:pointer;flex:0 0 auto}
.ku-tools{padding:10px 16px 4px;display:flex;flex-direction:column;gap:8px}
.ku-tools input{width:100%;box-sizing:border-box;border-radius:14px;border:1px solid rgba(169,200,245,.45);background:rgba(255,255,255,.06);color:#fff;padding:11px 12px;font:inherit}
.ku-filters{display:flex;gap:6px;flex-wrap:wrap}
.ku-filters button{background:rgba(255,255,255,.07);color:#e8eef7;border:1px solid rgba(169,200,245,.4);border-radius:999px;padding:7px 11px;cursor:pointer;font-weight:700;font-size:.78rem}
.ku-filters button.on{background:linear-gradient(135deg,#f7faff,#a9c8f5);color:#07142e}
.ku-list{flex:1;overflow-y:auto;padding:10px 16px 18px;display:flex;flex-direction:column;gap:8px}
.ku-item{border:1px solid rgba(169,200,245,.28);border-radius:16px;padding:11px 12px;background:rgba(255,255,255,.04)}
.ku-item .ku-top{display:flex;gap:8px;align-items:center;font-size:.72rem;color:#a9c8f5}
.ku-tag{border-radius:999px;padding:2px 8px;font-weight:900;color:#07142e;background:#a9c8f5}
.ku-tag.new{background:#4ade80}.ku-tag.down{background:#4ade80}.ku-tag.up{background:#fbbf24}.ku-tag.creator{background:#c4b5fd}.ku-tag.removed{background:#f87171}
.ku-item b{display:block;margin:6px 0 2px;font-size:.92rem;line-height:1.35;word-break:break-word}
.ku-name{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:6px 0 2px}
.ku-name b{margin:0}
.ku-karmean{flex:0 0 auto;border-radius:999px;padding:2px 9px;font-size:.68rem;font-weight:900;letter-spacing:.02em;color:#fff;background:linear-gradient(135deg,rgba(124,58,237,.55),rgba(56,189,248,.45));border:1px solid rgba(167,139,250,.75);box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 0 12px rgba(124,58,237,.35);white-space:nowrap}
.ku-item .ku-price{color:#e8eef7;font-weight:800;font-size:.85rem}
.ku-item .ku-price s{color:#8fb0dd;font-weight:600}
.ku-empty{text-align:center;color:#a9c8f5;padding:28px 12px;line-height:1.5}
.ku-admin{padding:10px 16px calc(12px + env(safe-area-inset-bottom,0px));border-top:1px solid rgba(169,200,245,.25);display:none;flex-direction:column;gap:8px}
.ku-admin.show{display:flex}
.ku-admin input,.ku-admin textarea{width:100%;box-sizing:border-box;border-radius:14px;border:1px solid rgba(169,200,245,.45);background:rgba(255,255,255,.06);color:#fff;padding:11px 12px;font:inherit;resize:none}
.ku-admin button{background:linear-gradient(135deg,#f7faff,#a9c8f5);color:#07142e;border:0;border-radius:14px;padding:12px;font-weight:900;cursor:pointer}
`;
document.head.appendChild(style);
document.body.insertAdjacentHTML('beforeend',`
<div id="kraveUpdatesSheet" role="dialog" aria-modal="true" aria-label="Actualizaciones KraveAI">
 <div class="ku-box">
  <div class="ku-head">
   <div><b>🆕 Actualizaciones en vivo</b><small id="kuMeta">Conectado al catálogo KraveAI · precios en coins</small></div>
   <button class="ku-close" id="kuClose" type="button" aria-label="Cerrar">×</button>
  </div>
  <div class="ku-tools">
   <input id="kuSearch" type="search" placeholder="Buscar servicio, red o código…">
   <div class="ku-filters" id="kuFilters">
    <button type="button" data-f="all" class="on">Todo</button>
    <button type="button" data-f="new">🆕 Nuevos</button>
    <button type="button" data-f="price">🪙 Precios</button>
    <button type="button" data-f="creator">✦ Creador</button>
    <button type="button" id="kuRefresh">↻ Revisar en vivo</button>
   </div>
  </div>
  <div class="ku-list" id="kuList"><div class="ku-empty">Revisando el catálogo en vivo…</div></div>
  <div class="ku-admin" id="kuAdmin">
   <b>✦ Publicar como creador</b>
   <input id="kuTitle" maxlength="120" placeholder="Título (ej. Nuevo servicio agregado)">
   <textarea id="kuText" rows="2" maxlength="400" placeholder="Qué cambió, en corto…"></textarea>
   <label style="display:flex;gap:8px;align-items:center;font-size:.82rem;font-weight:700"><input type="checkbox" id="kuImportant" style="width:auto"> 📢 Actualización importante: avisar a todos los clientes</label>
   <button type="button" id="kuPost">Publicar actualización</button>
  </div>
 </div>
</div>`);
const sheet=$('#kraveUpdatesSheet'),list=$('#kuList'),meta=$('#kuMeta');
let data=null,filter='all',busy=false;
function tag(e){
 if(e.kind==='new')return['new','🆕 Nuevo'];
 if(e.kind==='price_down')return['down','🪙 Bajó'];
 if(e.kind==='price_up')return['up','🪙 Subió'];
 if(e.kind==='creator')return['creator','✦ Creador'];
 if(e.kind==='removed')return['removed','Ya no está'];
 return['','Actualizado'];
}
function priceLine(e){
 if(e.kind==='creator')return esc(e.text||'');
 if(e.kind==='new')return '🪙 '+coins(e.newCoins)+' coins / 1,000';
 if(e.kind==='removed')return 'Antes 🪙 '+coins(e.oldCoins)+' coins / 1,000';
 if(e.oldCoins!=null&&e.newCoins!=null&&e.oldCoins!==e.newCoins)return '<s>🪙 '+coins(e.oldCoins)+'</s> → 🪙 '+coins(e.newCoins)+' coins / 1,000';
 return '🪙 '+coins(e.newCoins)+' coins / 1,000';
}
function paint(){
 if(!data)return;
 meta.textContent='🟢 En vivo · '+(data.total||0).toLocaleString('es-MX')+' servicios · revisado '+when(data.checkedAt)+' · precios en coins';
 const q=($('#kuSearch').value||'').toLowerCase();
 const rows=(data.events||[]).filter(e=>{
  if(filter==='new'&&e.kind!=='new')return false;
  if(filter==='price'&&!['price_down','price_up'].includes(e.kind))return false;
  if(filter==='creator'&&e.kind!=='creator')return false;
  if(q&&!((e.name||'')+' '+(e.id||'')+' '+(NET[e.network]||'')+' '+(TYPE[e.type]||'')).toLowerCase().includes(q))return false;
  return true;
 });
 list.innerHTML=rows.length?rows.map(e=>{
  const[cls,label]=tag(e);
  return `<div class="ku-item"><div class="ku-top"><span class="ku-tag ${cls}">${label}</span><span>${esc(when(e.at))}</span><span>${esc(NET[e.network]||'Otros')} · ${esc(TYPE[e.type]||'Servicio')}${e.id?' · #'+e.id:''}</span></div><div class="ku-name"><b>${esc(e.name||'Servicio KraveAI')}</b>${e.kind!=='creator'?'<span class="ku-karmean">Nuevos servicios Karmean</span>'+(()=>{try{const l=JSON.parse(localStorage.getItem('krave_level')||'null'),u=JSON.parse(localStorage.getItem('krave_user_profile')||'{}');return !sessionStorage.getItem('krave_admin')&&l&&l.username&&l.username===u.username&&l.rank>0?'<span class="ku-karmean ku-level">◆ '+l.name+' VIP · anticipado</span>':''}catch(_){return ''}})():''}</div><span class="ku-price">${priceLine(e)}</span></div>`;
 }).join(''):'<div class="ku-empty">Sin cambios en esta vista todavía.<br>KraveAI sigue conectado en vivo y aquí aparecerá cada servicio nuevo y cada precio que cambie, en coins.</div>';
}
function paintBar(){
 const bar=$('#kraveUpdatesBar');if(!bar||!data)return;
 const n=data.changesToday||0,nw=data.newToday||0;
 bar.querySelector('.ku-sub').textContent=nw?nw+' servicio'+(nw===1?'':'s')+' nuevo'+(nw===1?'':'s')+' hoy · precios en coins':n?n+' cambio'+(n===1?'':'s')+' hoy · precios en coins':'precios en coins · ver todo';
 const c=bar.querySelector('.ku-count');c.textContent=n?String(n):'';c.style.display=n?'':'none';
}
async function load(refresh=false,userLoad=false){
 if(busy||!authHeaders())return;busy=true;
 try{data=await api('catalog-updates',{refresh},userLoad);paint();paintBar();}
 catch(e){if(sheet.classList.contains('open'))list.innerHTML='<div class="ku-empty">'+esc(e.message||'No se pudo revisar en vivo')+'</div>';}
 finally{busy=false;}
}
function openSheet(){
 sheet.classList.add('open');
 $('#kuAdmin').classList.toggle('show',!!sessionStorage.getItem('krave_admin'));
 if(data)paint();
 load(false,true);
}
$('#kuClose').addEventListener('click',()=>sheet.classList.remove('open'));
sheet.addEventListener('click',e=>{if(e.target===sheet)sheet.classList.remove('open');});
$('#kuSearch').addEventListener('input',paint);
$('#kuFilters').addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.id==='kuRefresh'){list.innerHTML='<div class="ku-empty">Revisando el catálogo en vivo…</div>';load(true,true);return;}
 filter=b.dataset.f||'all';
 document.querySelectorAll('#kuFilters button[data-f]').forEach(x=>x.classList.toggle('on',x===b));
 paint();
});
$('#kuPost').addEventListener('click',async()=>{
 const title=$('#kuTitle').value.trim(),text=$('#kuText').value.trim();
 if(!title&&!text)return;
 try{const important=$('#kuImportant')?.checked===true;data=await api('catalog-update-post',{title,text,important},true);$('#kuTitle').value='';$('#kuText').value='';if($('#kuImportant'))$('#kuImportant').checked=false;paint();paintBar();if(important)alert('📢 Aviso general enviado a '+(data.broadcast||0)+' cuentas.');}
 catch(e){alert(e.message||'No se pudo publicar');}
});
/* Barra discreta: entre el hero y «Elige una red», sin flotar ni tapar. */
function placeBar(){
 if($('#kraveUpdatesBar'))return true;
 const head=document.querySelector('.krave-network-head');
 if(!head)return false;
 head.insertAdjacentHTML('beforebegin','<button id="kraveUpdatesBar" type="button"><span class="ku-dot"></span><span class="ku-new">NEW</span><span class="ku-title">Actualizaciones en vivo</span><span class="ku-sub">precios en coins · ver todo</span><span class="ku-count" style="display:none"></span><span class="ku-go">›</span></button>');
 $('#kraveUpdatesBar').addEventListener('click',openSheet);
 paintBar();
 return true;
}
if(!placeBar()){
 const iv=setInterval(()=>{if(placeBar())clearInterval(iv);},600);
 setTimeout(()=>clearInterval(iv),15000);
}
/* Revisión en segundo plano al entrar (el servidor limita a cada 10 min). */
setTimeout(()=>load(false),2500);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)load(false);});
window.kraveOpenUpdates=openSheet;
})();
