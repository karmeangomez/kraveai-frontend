/* KraveAI full SMM catalog. Client sees Karmean premium sale price only. */
(function(){
const ENDPOINT='https://kraveai-smm.karmeang99.workers.dev';
const TYPE={Likes:'likes',Reacciones:'likes',Comentarios:'comments',Respuestas:'comments',Seguidores:'followers','Seguidores/Página':'followers',Suscriptores:'followers',Miembros:'followers','Vistas Reels':'views',Views:'views',Vistas:'views','Shorts Views':'views','Vistas post':'views',Streams:'views',Compartidos:'shares',Shares:'shares',Reposts:'shares','Forwards/Repost':'shares',Guardados:'saves',Saves:'saves','Playlist adds':'saves',Historias:'views','Live Views':'live',Chatters:'live','Oyentes mensuales':'views'};
let state={network:null,services:[],total:0,offset:0,q:'',type:'',sort:'recommended',selected:null,admin:sessionStorage.getItem('krave_admin')||''};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(action,body={}){const r=await fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json',...(state.admin?{'x-krave-admin':state.admin}:{})},body:JSON.stringify({action,...body})});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Error '+r.status);return d;}
function money(v){return v==null?'Precio a consultar':'$'+Number(v).toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:2})+' MXN / 1,000';}

function fallbackStats(list){
 const parse=s=>{const h=String(s.category+' '+s.name).normalize('NFKC').toLowerCase().replace(/[–—]/g,'-');
  const m=h.match(/(\d+(?:[.,]\d+)?)\s*([kmb])?\s*-\s*(\d+(?:[.,]\d+)?)\s*([kmb])?\s*(?:\/|\s+)(day|dia|hour|hora)/)||h.match(/(\d+(?:[.,]\d+)?)\s*([kmb])\s*(?:\/|\s+)(day|dia|hour|hora)/);
  let max=null,label='Velocidad según panel';const mult=u=>({k:1e3,m:1e6,b:1e9}[u]||1);
  if(m&&m.length>5){max=Number(m[3])*mult(m[4]||m[2]);label=`${m[1]}–${m[3]}${(m[4]||m[2]||'').toUpperCase()}/día`;}
  else if(m){max=Number(m[1])*mult(m[2]);label=`${m[1]}${m[2].toUpperCase()}/día`;}
  const lifetime=/lifetime|de por vida/.test(h),nonDrop=/non ?drop|no drop|0% drop/.test(h),real=/100% real/.test(h);
  return{speedMax:max,speedLabel:label,startLabel:/instant/.test(h)?'Inicio instantáneo':'Inicio según panel',lifetime,nonDrop,real,score:Math.min(99,35+(max?Math.min(30,Math.log10(max)*6):0)+(lifetime?13:s.refill?9:0)+(nonDrop?10:0)+(real?7:0)),badges:[]};};
 list.forEach(s=>{if(!s.stats)s.stats=parse(s);});
 const groups={};list.forEach(s=>{(groups[s.network+'|'+s.type]??=[]).push(s);});
 Object.values(groups).forEach(g=>{const best=[...g].sort((a,b)=>b.stats.score-a.stats.score)[0],fast=[...g].filter(s=>s.stats.speedMax).sort((a,b)=>b.stats.speedMax-a.stats.speedMax)[0];
  g.forEach(s=>{if(!s.stats.badges?.length)s.stats.badges=[...(s===best?['best']:[]),...(s===fast?['fastest']:[])];});});
 return list;
}
async function load(append=false){
 const box=document.getElementById('smmResults'); if(box&&!append)box.innerHTML='<div class="muted">Sincronizando catálogo SMM…</div>';
 try{const d=await api('catalog',{network:state.network,type:state.type||undefined,q:state.q||undefined,sort:state.sort,offset:append?state.offset:0,limit:100});
 state.total=d.total; state.offset=(append?state.offset:0)+d.services.length; state.services=fallbackStats(append?state.services.concat(d.services):d.services); if(!append)state.selected=state.services[0]?.id??null;
 document.getElementById('networkSub').textContent=`${d.totalCatalog.toLocaleString()} servicios sincronizados · ${d.total.toLocaleString()} en esta vista`;
 render();
 }catch(e){if(box)box.innerHTML=`<div class="svc"><h4>Catálogo no disponible</h4><p>${esc(e.message)}</p></div>`;}
}
function badgeHtml(s){const b=s.stats?.badges||[];return `${b.includes('best')?'<span class="smm-badge best">★ Mejor opción</span>':''}${b.includes('fastest')?'<span class="smm-badge fast">⚡ Más rápido</span>':''}`;}
function statsHtml(s){const x=s.stats||{};return `<div class="smm-stats"><span>⚡ ${esc(x.speedLabel||'Velocidad según panel')}</span><span>◷ ${esc(x.startLabel||'Inicio según panel')}</span>${x.lifetime?'<span>♻ Reposición de por vida</span>':s.refill?'<span>♻ Con reposición</span>':''}${x.nonDrop?'<span>✓ Sin caída</span>':''}${x.score?`<span class="smm-score">Índice Krave ${x.score}/100${x.rank?` · #${x.rank} de ${x.groupTotal}`:''}</span>`:''}</div>`;}
function render(){
 const box=document.getElementById('smmResults'); if(!box)return;
 const best=state.services.find(s=>s.stats?.badges?.includes('best')),fast=state.services.find(s=>s.stats?.badges?.includes('fastest'));
 const guide=(best||fast)?`<section class="smm-guide"><div><b>Guía rápida</b><small>Ordenado con estadísticas del panel: velocidad, inicio, garantía y estabilidad.</small></div>${best?`<button data-pick="${best.id}">★ Mejor<br><span>#${best.id} · ${esc(best.stats.speedLabel)}</span></button>`:''}${fast&&fast!==best?`<button data-pick="${fast.id}">⚡ Más rápido<br><span>#${fast.id} · ${esc(fast.stats.speedLabel)}</span></button>`:''}</section>`:'';
 box.innerHTML=guide+state.services.map(s=>{const open=state.selected===s.id;return `<article class="svc smm-card${open?' selected':''}" data-id="${s.id}">
  <button class="smm-pick" type="button" aria-expanded="${open}"><span class="smm-main"><span class="smm-badges">${badgeHtml(s)}<span class="smm-id">#${s.id}</span></span><strong>${esc(s.name)}</strong><small>${esc(s.category)}</small>${statsHtml(s)}</span><span class="smm-side"><b>${money(s.salePricePer1000)}</b><small>Mín ${s.min.toLocaleString()} · Máx ${s.max.toLocaleString()}</small><em>${open?'Seleccionado ✓':'Seleccionar'}</em></span></button>
  ${open?`<div class="smm-orderbox">${state.admin&&s.providerCostPer1000USD!=null?`<div class="smm-cost">Costo proveedor oculto: $${s.providerCostPer1000USD} USD / 1,000</div>`:''}
  <label>Enlace o @usuario<input class="input smm-link" placeholder="Pega el enlace"></label>
  <label>Cantidad<input class="input smm-qty" type="number" min="${s.min}" max="${s.max}" value="${s.min}"></label>
  <div class="smm-total"></div>
  ${state.admin?`<div class="smm-admin"><input class="input smm-sale" type="number" step="0.01" min="0" placeholder="Tu precio MXN / 1,000" value="${s.salePricePer1000??''}"><button class="btn smm-save">Guardar precio</button></div>`:''}
  <button class="btn primary smm-order" ${s.enabled?'':'disabled'}>${s.enabled?'Ordenar este servicio':'Precio a consultar'}</button></div>`:''}</article>`;}).join('')+
  (state.offset<state.total?'<button class="btn smm-more" id="smmMore">Cargar más servicios</button>':'');
 box.querySelectorAll('[data-pick]').forEach(b=>b.onclick=()=>{state.selected=Number(b.dataset.pick);render();box.querySelector(`[data-id="${state.selected}"]`)?.scrollIntoView({behavior:'smooth',block:'center'});});
 box.querySelectorAll('.smm-card').forEach(card=>{const s=state.services.find(x=>x.id==card.dataset.id);
  card.querySelector('.smm-pick').onclick=()=>{state.selected=state.selected===s.id?null:s.id;render();};
  const qty=card.querySelector('.smm-qty'),tot=card.querySelector('.smm-total');if(!qty)return;
  const calc=()=>tot.textContent=s.salePricePer1000==null?'':`Total premium: $${(s.salePricePer1000*Number(qty.value||0)/1000).toFixed(2)} MXN`;qty.oninput=calc;calc();
  card.querySelector('.smm-order').onclick=async e=>{if(!state.admin){if(window.kraveOpenAdmin)window.kraveOpenAdmin();showToast('🔐 Vuelve a entrar a KraveAI para autorizar');return;}
   e.target.disabled=true;e.target.textContent='Enviando…';try{const d=await api('add',{service:s.id,link:card.querySelector('.smm-link').value,quantity:Number(qty.value)});showToast('✅ Pedido #'+d.order);}catch(err){showToast('❌ '+err.message);}e.target.disabled=false;e.target.textContent='Ordenar este servicio';};
  const save=card.querySelector('.smm-save');if(save)save.onclick=async()=>{try{await api('set-price',{service:s.id,price:card.querySelector('.smm-sale').value});showToast('💰 Precio guardado');load();}catch(err){showToast('❌ '+err.message);}};
 });
 const more=document.getElementById('smmMore');if(more)more.onclick=()=>load(true);
}
window.kraveAdminChanged=function(){state.admin=sessionStorage.getItem('krave_admin')||'';if(document.getElementById('smmResults'))load();};
window.openSmmCatalog=function(network,q){
 state={...state,network:network||null,offset:0,q:q||'',type:'',sort:'recommended',selected:null,admin:sessionStorage.getItem('krave_admin')||''};
 netTitle.textContent=network?('Servicios · '+network):'Servicios · Todas las redes';netTitle.dataset.network=network||'';
 netServices.innerHTML=`<div class="smm-toolbar"><input class="input" id="smmQ" placeholder="Buscar en todo el catálogo…" value="${esc(state.q)}">
 <select class="input" id="smmType"><option value="">Todos los servicios</option><option value="views">Vistas</option><option value="followers">Seguidores</option><option value="likes">Likes</option><option value="comments">Comentarios</option><option value="live">En vivo</option><option value="shares">Compartidos</option><option value="saves">Guardados</option></select>
 <select class="input" id="smmSort" aria-label="Ordenar servicios"><option value="recommended">★ Recomendados</option><option value="fastest">⚡ Más rápidos</option><option value="price">Precio premium</option></select><button class="btn" id="smmAdmin">👑 Precios Premium</button><button class="btn" id="smmSync">Sincronizar</button></div><div id="smmResults" class="smm-results"></div>`;
 showView('network');
 let t;document.getElementById('smmQ').oninput=e=>{clearTimeout(t);t=setTimeout(()=>{state.q=e.target.value;state.offset=0;load();},350);};
 document.getElementById('smmType').onchange=e=>{state.type=e.target.value;state.offset=0;load();};document.getElementById('smmSort').onchange=e=>{state.sort=e.target.value;state.offset=0;load();};
 document.getElementById('smmAdmin').onclick=()=>{if(window.kraveOpenAdmin)window.kraveOpenAdmin();};
 document.getElementById('smmSync').onclick=async()=>{try{await api('catalog',{refresh:true,limit:1});showToast('🔄 Catálogo sincronizado');load();}catch(e){showToast('❌ '+e.message);}};
 load();
};
window.openNetwork=function(key){
 const net=networks.find(x=>x.key===key);if(!net)return;state={...state,network:key,offset:0,q:'',type:'',sort:'recommended',selected:null};
 netTitle.textContent='Servicios · '+net.name;netTitle.dataset.network=key;
 netServices.innerHTML=`<div class="smm-toolbar"><input class="input" id="smmQ" placeholder="Buscar en todo el catálogo…">
 <select class="input" id="smmType"><option value="">Todos los servicios</option>${(net.services||[]).map(s=>`<option value="${TYPE[s]||'other'}">${esc(s)}</option>`).join('')}</select>
 <select class="input" id="smmSort" aria-label="Ordenar servicios"><option value="recommended">★ Recomendados</option><option value="fastest">⚡ Más rápidos</option><option value="price">Precio premium</option></select><button class="btn" id="smmAdmin">👑 Precios Premium</button><button class="btn" id="smmSync">Sincronizar</button></div><div id="smmResults" class="smm-results"></div>`;
 showView('network');
 let t;document.getElementById('smmQ').oninput=e=>{clearTimeout(t);t=setTimeout(()=>{state.q=e.target.value;state.offset=0;load();},350);};
 document.getElementById('smmType').onchange=e=>{state.type=e.target.value;state.offset=0;load();};document.getElementById('smmSort').onchange=e=>{state.sort=e.target.value;state.offset=0;load();};
 document.getElementById('smmAdmin').onclick=()=>{if(window.kraveOpenAdmin)window.kraveOpenAdmin();};
 document.getElementById('smmSync').onclick=async()=>{try{await api('catalog',{refresh:true,limit:1});showToast('🔄 Catálogo sincronizado');load();}catch(e){showToast('❌ '+e.message);}};
 load();
};
})();
