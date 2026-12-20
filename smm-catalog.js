/* KraveAI full SMM catalog. Client sees Karmean premium sale price only. */
(function(){
const ENDPOINT='https://kraveai-smm.karmeang99.workers.dev';
const TYPE={Likes:'likes',Reacciones:'likes',Comentarios:'comments',Respuestas:'comments',Seguidores:'followers','Seguidores/Página':'followers',Suscriptores:'followers',Miembros:'followers','Vistas Reels':'views',Views:'views',Vistas:'views','Shorts Views':'views','Vistas post':'views',Streams:'views',Compartidos:'shares',Shares:'shares',Reposts:'shares','Forwards/Repost':'shares',Guardados:'saves',Saves:'saves','Playlist adds':'saves',Historias:'views','Live Views':'live',Chatters:'live','Oyentes mensuales':'views'};
let state={network:null,services:[],total:0,offset:0,q:'',type:'',admin:sessionStorage.getItem('krave_admin')||''};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(action,body={}){const r=await fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json',...(state.admin?{'x-krave-admin':state.admin}:{})},body:JSON.stringify({action,...body})});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Error '+r.status);return d;}
function money(v){return v==null?'Precio a consultar':'$'+Number(v).toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:2})+' MXN / 1,000';}
async function load(append=false){
 const box=document.getElementById('smmResults'); if(box&&!append)box.innerHTML='<div class="muted">Sincronizando catálogo SMM…</div>';
 try{const d=await api('catalog',{network:state.network,type:state.type||undefined,q:state.q||undefined,offset:append?state.offset:0,limit:100});
 state.total=d.total; state.offset=(append?state.offset:0)+d.services.length; state.services=append?state.services.concat(d.services):d.services;
 document.getElementById('networkSub').textContent=`${d.totalCatalog.toLocaleString()} servicios sincronizados · ${d.total.toLocaleString()} en esta vista`;
 render();
 }catch(e){if(box)box.innerHTML=`<div class="svc"><h4>Catálogo no disponible</h4><p>${esc(e.message)}</p></div>`;}
}
function render(){
 const box=document.getElementById('smmResults'); if(!box)return;
 box.innerHTML=state.services.map(s=>`<article class="svc smm-card" data-id="${s.id}">
  <div class="smm-cat">${esc(s.category)} · #${s.id}</div><h4>${esc(s.name)}</h4>
  <div class="smm-price">${money(s.salePricePer1000)}</div>
  <div class="muted">Mín ${s.min.toLocaleString()} · Máx ${s.max.toLocaleString()}${s.refill?' · Reposición':''}</div>
  ${state.admin&&s.providerCostPer1000USD!=null?`<div class="smm-cost">Costo proveedor oculto: $${s.providerCostPer1000USD} USD / 1,000</div>`:''}
  <input class="input smm-link" placeholder="Enlace o @usuario"><input class="input smm-qty" type="number" min="${s.min}" max="${s.max}" value="${s.min}" placeholder="Cantidad">
  <div class="smm-total"></div>
  ${state.admin?`<div class="smm-admin"><input class="input smm-sale" type="number" step="0.01" min="0" placeholder="Precio venta MXN / 1,000" value="${s.salePricePer1000??''}"><button class="btn smm-save">Guardar precio</button></div>`:''}
  <button class="btn primary smm-order" ${s.enabled?'':'disabled'}>${s.enabled?'Ordenar':'Precio a consultar'}</button></article>`).join('')+
  (state.offset<state.total?'<button class="btn" id="smmMore">Cargar más</button>':'');
 box.querySelectorAll('.smm-card').forEach(card=>{const s=state.services.find(x=>x.id==card.dataset.id),qty=card.querySelector('.smm-qty'),tot=card.querySelector('.smm-total');
  const calc=()=>tot.textContent=s.salePricePer1000==null?'':`Total premium: $${(s.salePricePer1000*Number(qty.value||0)/1000).toFixed(2)} MXN`;qty.oninput=calc;calc();
  card.querySelector('.smm-order').onclick=async e=>{if(!state.admin){if(window.kraveOpenAdmin)window.kraveOpenAdmin();showToast('🔐 Entra como Admin para autorizar');return;}
   e.target.disabled=true;e.target.textContent='Enviando…';try{const d=await api('add',{service:s.id,link:card.querySelector('.smm-link').value,quantity:Number(qty.value)});showToast('✅ Pedido #'+d.order);}catch(err){showToast('❌ '+err.message);}e.target.disabled=false;e.target.textContent='Ordenar';};
  const save=card.querySelector('.smm-save');if(save)save.onclick=async()=>{try{await api('set-price',{service:s.id,price:card.querySelector('.smm-sale').value});showToast('💰 Precio guardado');load();}catch(err){showToast('❌ '+err.message);}};
 });
 const more=document.getElementById('smmMore');if(more)more.onclick=()=>load(true);
}
window.kraveAdminChanged=function(){state.admin=sessionStorage.getItem('krave_admin')||'';if(document.getElementById('smmResults'))load();};
window.openSmmCatalog=function(network,q){
 state={...state,network:network||null,offset:0,q:q||'',type:'',admin:sessionStorage.getItem('krave_admin')||''};
 netTitle.textContent=network?('Servicios · '+network):'Servicios · Todas las redes';netTitle.dataset.network=network||'';
 netServices.innerHTML=`<div class="smm-toolbar"><input class="input" id="smmQ" placeholder="Buscar en todo el catálogo…" value="${esc(state.q)}">
 <select class="input" id="smmType"><option value="">Todos los servicios</option><option value="views">Vistas</option><option value="followers">Seguidores</option><option value="likes">Likes</option><option value="comments">Comentarios</option><option value="live">En vivo</option><option value="shares">Compartidos</option><option value="saves">Guardados</option></select>
 <button class="btn" id="smmAdmin">${state.admin?'Admin activo ✓':'🔐 Admin precios'}</button><button class="btn" id="smmSync">Sincronizar</button></div><div id="smmResults" class="smm-results"></div>`;
 showView('network');
 let t;document.getElementById('smmQ').oninput=e=>{clearTimeout(t);t=setTimeout(()=>{state.q=e.target.value;state.offset=0;load();},350);};
 document.getElementById('smmType').onchange=e=>{state.type=e.target.value;state.offset=0;load();};
 document.getElementById('smmAdmin').onclick=()=>{if(window.kraveOpenAdmin)window.kraveOpenAdmin();};
 document.getElementById('smmSync').onclick=async()=>{try{await api('catalog',{refresh:true,limit:1});showToast('🔄 Catálogo sincronizado');load();}catch(e){showToast('❌ '+e.message);}};
 load();
};
window.openNetwork=function(key){
 const net=networks.find(x=>x.key===key);if(!net)return;state={...state,network:key,offset:0,q:'',type:''};
 netTitle.textContent='Servicios · '+net.name;netTitle.dataset.network=key;
 netServices.innerHTML=`<div class="smm-toolbar"><input class="input" id="smmQ" placeholder="Buscar en todo el catálogo…">
 <select class="input" id="smmType"><option value="">Todos los servicios</option>${(net.services||[]).map(s=>`<option value="${TYPE[s]||'other'}">${esc(s)}</option>`).join('')}</select>
 <button class="btn" id="smmAdmin">${state.admin?'Admin activo':'Admin precios'}</button><button class="btn" id="smmSync">Sincronizar</button></div><div id="smmResults" class="smm-results"></div>`;
 showView('network');
 let t;document.getElementById('smmQ').oninput=e=>{clearTimeout(t);t=setTimeout(()=>{state.q=e.target.value;state.offset=0;load();},350);};
 document.getElementById('smmType').onchange=e=>{state.type=e.target.value;state.offset=0;load();};
 document.getElementById('smmAdmin').onclick=()=>{if(window.kraveOpenAdmin)window.kraveOpenAdmin();};
 document.getElementById('smmSync').onclick=async()=>{try{await api('catalog',{refresh:true,limit:1});showToast('🔄 Catálogo sincronizado');load();}catch(e){showToast('❌ '+e.message);}};
 load();
};
})();
