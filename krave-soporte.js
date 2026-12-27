/* Soporte Kravion v197 agente seguro (antes v188): guardián 24/7 dentro de KraveAI.
   El cliente escribe su problema; Kravion analiza con datos reales,
   resuelve solo lo que puede y avisa a Admin. Sin coins gratis. */
(function(){
const ENDPOINT='https://kraveai-smm.karmeang99.workers.dev';
const $=s=>document.querySelector(s);
function authHeaders(){
 const mode=sessionStorage.getItem('krave_identity_mode'),a=sessionStorage.getItem('krave_admin')||'',u=localStorage.getItem('krave_user_session')||'';
 if(a&&mode!=='user')return{'x-krave-admin':a};
 if(u&&mode!=='admin')return{'x-krave-user':u};
 return null;
}
async function api(action,body={}){
 const h=authHeaders();if(!h)throw new Error('Inicia sesión primero');
 const loadToken=window.kraveKravionLoadingStart?window.kraveKravionLoadingStart('user'):null;
 try{
  const r=await fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json',...h},body:JSON.stringify({action,...body})});
  const d=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(d.error||'Kravion no pudo responder, inténtalo de nuevo');
  return d;
 }finally{ if(window.kraveKravionLoadingStop)window.kraveKravionLoadingStop(loadToken); }
}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const style=document.createElement('style');
style.textContent=`
/* v188: Kravion · Ayuda y Creador viven junto a «Elige una red»,
   en el encabezado de Inicio. Nada flota ni tapa la pantalla. */
.krave-network-head{align-items:center!important;gap:.5rem!important}
.krave-network-head>div:first-child{min-width:0;flex:0 1 auto}
.krave-head-actions{margin-left:auto;display:flex;gap:6px;align-items:center;flex:0 0 auto}
#kravionBtn{position:static;border:1px solid rgba(169,200,245,.55);background:linear-gradient(135deg,#07142e,#12305e);color:#f7faff;padding:8px 11px;border-radius:999px;font-weight:800;font-size:.78rem;white-space:nowrap;box-shadow:0 6px 16px rgba(0,0,0,.28);cursor:pointer}
#kraveCreatorBtn{position:static!important;background:#25D366;color:#fff;padding:8px 11px;border-radius:999px;font-weight:800;font-size:.78rem;white-space:nowrap;text-decoration:none;box-shadow:0 6px 16px rgba(0,0,0,.22)}
/* Hasta acomodarlos en el encabezado no se muestran flotando. */
body:not(.krave-head-ready) #kravionBtn,body:not(.krave-head-ready) a[href*="wa.me/525616721166"]{visibility:hidden!important}
body.locked .krave-head-actions{display:none!important}
@media(max-width:430px){#kravionBtn,#kraveCreatorBtn{padding:7px 8px;font-size:.68rem}.krave-head-actions{gap:5px}}
#kravionSheet{position:fixed;inset:0;z-index:400;background:rgba(3,7,18,.72);backdrop-filter:blur(8px);display:none}
#kravionSheet.open{display:block}
.kravion-box{position:absolute;left:0;right:0;bottom:0;top:6%;max-width:560px;margin:0 auto;background:linear-gradient(180deg,#07142e,#030712);color:#f7faff;border:1px solid rgba(169,200,245,.4);border-bottom:0;border-radius:26px 26px 0 0;display:flex;flex-direction:column;overflow:hidden}
.kravion-head{display:flex;gap:12px;align-items:center;padding:14px 16px;border-bottom:1px solid rgba(169,200,245,.25)}
.kravion-head img{width:52px;height:52px;object-fit:contain;filter:drop-shadow(0 0 14px rgba(150,110,255,.75))}
.kravion-head b{font-size:17px}.kravion-head small{display:block;color:#a9c8f5}
.kravion-close{margin-left:auto;background:rgba(255,255,255,.08);color:#fff;border:0;width:38px;height:38px;border-radius:50%;font-size:18px;cursor:pointer}
#kravionMsgs{flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:10px}
.kmsg{max-width:86%;padding:11px 14px;border-radius:18px;line-height:1.45;white-space:pre-wrap;word-break:break-word}
.kmsg.kravion,.kmsg.admin{align-self:flex-start;background:rgba(169,200,245,.14);border:1px solid rgba(169,200,245,.35);border-bottom-left-radius:6px}
.kmsg.client{align-self:flex-end;background:linear-gradient(135deg,#e8eef7,#a9c8f5);color:#07142e;border-bottom-right-radius:6px;font-weight:600}
.kmsg small{display:block;opacity:.75;font-size:11px;margin-bottom:3px}
.kravion-chips{display:flex;gap:8px;flex-wrap:wrap;padding:0 16px 10px}
.kravion-chips button{background:rgba(255,255,255,.07);color:#e8eef7;border:1px solid rgba(169,200,245,.4);border-radius:999px;padding:8px 12px;cursor:pointer;font-weight:700}
.kravion-form{display:flex;gap:10px;padding:12px 14px calc(12px + env(safe-area-inset-bottom,0px));border-top:1px solid rgba(169,200,245,.25)}
.kravion-form textarea{flex:1;resize:none;border-radius:16px;border:1px solid rgba(169,200,245,.45);background:rgba(255,255,255,.06);color:#fff;padding:12px;font:inherit;min-height:48px;max-height:110px}
.kravion-form button{background:linear-gradient(135deg,#f7faff,#a9c8f5);color:#07142e;border:0;border-radius:16px;padding:0 20px;font-weight:900;cursor:pointer}
.kravion-form button:disabled{opacity:.55}
.kravion-note{padding:0 16px 10px;color:#a9c8f5;font-size:12px;text-align:center}
.kravion-thread{border:1px solid rgba(169,200,245,.35);border-radius:16px;padding:12px;margin:0 0 12px;background:rgba(255,255,255,.04)}
.kravion-steps{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px}.kravion-steps span{font-size:11px;line-height:1.25;padding:4px 7px;border-radius:999px;background:rgba(255,255,255,.08);border:1px solid rgba(169,200,245,.35)}.kravion-steps span.blocked{border-color:rgba(255,120,120,.55)}.kravion-audit{white-space:pre-wrap;word-break:break-word;font-size:12px;line-height:1.45}.kravion-live-btn{display:block;width:100%;margin-top:10px;background:linear-gradient(90deg,#7c3aed,#059669);color:#fff;border:0;border-radius:14px;padding:12px;font:inherit;font-weight:950;cursor:pointer}
.kravion-thread textarea{width:100%;box-sizing:border-box;border-radius:12px;border:1px solid rgba(169,200,245,.45);background:rgba(255,255,255,.06);color:#fff;padding:10px;font:inherit;margin-top:8px}
`;
document.head.appendChild(style);
document.body.insertAdjacentHTML('beforeend',`
<button id="kravionBtn" type="button">🛡️ Kravion · Ayuda</button>
<div id="kravionSheet" role="dialog" aria-modal="true" aria-label="Soporte Kravion">
 <div class="kravion-box">
  <div class="kravion-head">
   <img src="/enigma-mascota.webp" alt="Kravion" onerror="this.style.display='none'">
   <div><b>✦ Kravion, el Supremo</b><small>Guardián de KraveAI · resuelvo aunque Karmean duerma</small></div>
   <button class="kravion-close" id="kravionClose" type="button" aria-label="Cerrar">×</button>
  </div>
  <div id="kravionMsgs"></div>
  <div class="kravion-chips">
   <button type="button" data-kchip="Mi pedido no llega, va muy lento">📦 Mi pedido no llega</button>
   <button type="button" data-kchip="Bajaron mis seguidores, necesito reposición">📉 Bajaron mis números</button>
   <button type="button" data-kchip="Ya pagué mi recarga y subí el comprobante">🧾 Mi recarga</button>
   <button type="button" data-kchip="No puedo entrar a mi cuenta">🔑 No puedo entrar</button>
  </div>
  <div class="kravion-note">Kravion ejecuta herramientas internas seguras, verifica el resultado y deja auditoría. No regala coins ni aprueba pagos.</div>
  <form class="kravion-form" id="kravionForm">
   <textarea id="kravionInput" rows="1" maxlength="1000" placeholder="Cuéntame el problema…"></textarea>
   <button id="kravionSend" type="submit">Enviar</button>
  </form>
 </div>
</div>`);
const sheet=$('#kravionSheet'),msgs=$('#kravionMsgs'),input=$('#kravionInput'),sendBtn=$('#kravionSend');
let loaded=false,busy=false;
function paint(list,greeting){
 const items=[];
 if(greeting)items.push({from:'kravion',text:greeting});
 for(const m of (list||[]))items.push(m);
 msgs.innerHTML=items.map(m=>`<div class="kmsg ${esc(m.from)}"><small>${m.from==='client'?'Tú':m.from==='admin'?'Karmean':'✦ Kravion'}</small>${esc(m.text)}${m.agent&&m.agent.steps?`<div class="kravion-steps">${m.agent.steps.map(st=>`<span class="${esc(st.status)}">${st.status==='blocked'?'⛔':st.status==='error'?'⚠️':'✓'} ${esc(st.label)}</span>`).join('')}</div>`:''}</div>`).join('');
 msgs.scrollTop=msgs.scrollHeight;
}
async function openSupport(){
 sheet.classList.add('open');document.body.style.overflow='hidden';
 if(!authHeaders()){paint([],'Inicia sesión en tu cuenta y vuelve a tocarme: reviso tus pedidos, recargas y saldo reales para resolverte al momento.');return;}
 if(loaded)return;
 paint([],'Karmean está ocupado o durmiendo, pero yo puedo resolver: soy Kravion, el Supremo, guardián de KraveAI 🛡️ Cuéntame el problema y lo reviso en vivo.');
 try{const d=await api('support-history');loaded=true;paint(d.messages,d.greeting);}catch(e){paint([],e.message);}
}
function closeSupport(){sheet.classList.remove('open');document.body.style.overflow='';}
$('#kravionBtn').addEventListener('click',openSupport);
$('#kravionClose').addEventListener('click',closeSupport);
sheet.addEventListener('click',e=>{if(e.target===sheet)closeSupport();});
document.querySelectorAll('[data-kchip]').forEach(b=>b.addEventListener('click',()=>{input.value=b.dataset.kchip;$('#kravionForm').requestSubmit();}));
$('#kravionForm').addEventListener('submit',async e=>{
 e.preventDefault();
 const text=input.value.trim();if(!text||busy)return;
 busy=true;sendBtn.disabled=true;sendBtn.textContent='…';
 const cur=[...msgs.querySelectorAll('.kmsg')].map(el=>({from:el.classList.contains('client')?'client':el.classList.contains('admin')?'admin':'kravion',text:el.textContent.replace(/^(Tú|Karmean|✦ Kravion)/,'')}));
 paint([...cur,{from:'client',text},{from:'kravion',text:'Estoy revisando tu caso en vivo… 🛡️'}]);
 input.value='';
 try{const d=await api('support-send',{text});loaded=true;paint(d.messages);
  /* v253: si pregunta por pedido/incidencia o no entiende, Kravion lo manda
     al navegador en vivo de SU perfil para ver la consulta/resolución. */
  if(/pedido|incidencia|no llega|lento|detenido|bajaron|ca[ií]da|reposici|parcial|cancel|reembolso|estado|no entiendo|qu[eé] significa/i.test(text)){
   try{
    const inc=await api('incidents');
    const open=(inc.incidents||[]).find(i=>i.status!=='resolved');
    const orderId=open?.orderId||(inc.orders||[])[0]?.id;
    const div=document.createElement('div');div.className='kmsg kravion';
    div.innerHTML=orderId?'Te lo muestro en vivo desde tu perfil: vas a ver cómo consulto tu pedido, abro Incidencias y sigo el reclamo al instante. Si depende de una respuesta externa, verás el estado honesto mientras tanto.<button type="button" class="kravion-live-btn">🔴 Ver en vivo cómo lo resuelvo</button>':'Te abro Incidencias KraveAI en vivo para que veas dónde está la respuesta.<button type="button" class="kravion-live-btn">🔴 Ver Incidencias en vivo</button>';
    msgs.appendChild(div);msgs.scrollTop=msgs.scrollHeight;
    div.querySelector('.kravion-live-btn').addEventListener('click',()=>{closeSupport();if(orderId&&window.openLiveIncident)window.openLiveIncident(orderId,{incidentId:open?.id});else if(window.openIncidents)window.openIncidents(true);});
   }catch{}
  }}
 catch(err){paint([...cur,{from:'client',text},{from:'kravion',text:err.message}]);}
 busy=false;sendBtn.disabled=false;sendBtn.textContent='Enviar';input.focus();
});
window.kraveOpenSupport=openSupport;
/* Mueve Kravion · Ayuda y Creador junto a «Elige una red» (sin flotar). */
function placeHeadButtons(){
 const head=document.querySelector('.krave-network-head');
 const btn=$('#kravionBtn');
 const creator=document.querySelector('a[href*="wa.me/525616721166"]');
 if(!head||!btn)return false;
 let actions=head.querySelector('.krave-head-actions');
 if(!actions){actions=document.createElement('div');actions.className='krave-head-actions';head.appendChild(actions);}
 actions.appendChild(btn);
 if(creator){creator.id='kraveCreatorBtn';creator.removeAttribute('style');actions.appendChild(creator);}
 document.body.classList.add('krave-head-ready');
 return true;
}
if(!placeHeadButtons()){const t=setInterval(()=>{if(placeHeadButtons())clearInterval(t);},400);setTimeout(()=>clearInterval(t),15000);}
/* Admin: bandeja de soporte dentro del panel fácil */
function injectAdmin(){
 const actions=document.querySelector('.krave-admin-actions');
 if(!actions||document.getElementById('adminSupport'))return;
 const b=document.createElement('button');
 b.className='krave-secondary';b.id='adminSupport';b.type='button';b.textContent='🛡️ Soporte Kravion';
 actions.appendChild(b);
 const ab=document.createElement('button');
 ab.className='krave-secondary';ab.id='adminAgentAudit';ab.type='button';ab.textContent='🤖 Kravion agente · auditoría';
 actions.appendChild(ab);
 ab.addEventListener('click',async()=>{
  document.querySelectorAll('.sheet-backdrop').forEach(s=>s.classList.remove('open'));
  sheet.classList.add('open');document.body.style.overflow='hidden';
  msgs.innerHTML='<div class="kmsg kravion">Cargando auditoría del agente…</div>';
  try{
   const d=await api('support-admin-agent');
   const runs=(d.runs||[]).slice(0,12).map(r=>`• ${new Date(r.createdAt).toLocaleString('es-MX')} · @${r.username} · ${r.intent} → ${r.outcome}\n  ${(r.steps||[]).map(st=>`${st.status==='ok'?'✓':st.status==='blocked'?'⛔':'⚠️'} ${st.tool}`).join(' → ')||'sin pasos'}`).join('\n');
   const rules=(d.rules||[]).slice(0,12).map(r=>`• ${r.key}: ${r.successes} ok / ${r.failures} fallos · ${(r.sequence||[]).join(' → ')}`).join('\n');
   const tools=(d.tools||[]).map(t=>`• ${t.name} (${t.risk}${t.adminOnly?', solo Admin':''})`).join('\n');
   const blocked=(d.blocked||[]).map(t=>`• ${t.name}: ${t.reason}`).join('\n');
   msgs.innerHTML=`<div class="kmsg kravion kravion-audit"><b>🤖 Kravion agente seguro</b>\n\n<b>Corridas recientes</b>\n${esc(runs||'Todavía ninguna.')}\n\n<b>Reglas aprendidas</b>\n${esc(rules||'Se crean tras resolver casos reales.')}\n\n<b>Herramientas permitidas</b>\n${esc(tools)}\n\n<b>Bloqueado / solo Karmean</b>\n${esc(blocked)}</div>`;
  }catch(err){msgs.innerHTML='<div class="kmsg kravion">'+esc(err.message)+'</div>';}
 });
 b.addEventListener('click',async()=>{
  document.querySelectorAll('.sheet-backdrop').forEach(s=>s.classList.remove('open'));
  sheet.classList.add('open');document.body.style.overflow='hidden';
  msgs.innerHTML='<div class="kmsg kravion">Cargando conversaciones de clientes…</div>';
  try{
   const d=await api('support-admin-list');
   if(!d.threads.length){msgs.innerHTML='<div class="kmsg kravion">Ningún cliente ha escrito todavía. Cuando escriban, Kravion los atiende solo y te avisa.</div>';return;}
   msgs.innerHTML=d.threads.map(t=>`<div class="kravion-thread"><b>@${esc(t.username)}</b><div>${t.messages.slice(-6).map(m=>`<div class="kmsg ${esc(m.from)}" style="margin-top:8px"><small>${m.from==='client'?'Cliente':m.from==='admin'?'Karmean':'✦ Kravion'}</small>${esc(m.text)}</div>`).join('')}</div><textarea rows="2" placeholder="Responder como Karmean…" data-kreply="${esc(t.username)}"></textarea><button type="button" class="krave-secondary" data-kreply-send="${esc(t.username)}" style="margin-top:8px">Enviar respuesta</button></div>`).join('');
   msgs.querySelectorAll('[data-kreply-send]').forEach(btn=>btn.addEventListener('click',async()=>{
    const ta=msgs.querySelector(`[data-kreply="${btn.dataset.kreplySend}"]`);
    const text=ta.value.trim();if(!text)return;
    btn.disabled=true;
    try{await api('support-admin-reply',{username:btn.dataset.kreplySend,text});ta.value='';btn.textContent='✅ Enviado';}
    catch(err){btn.disabled=false;btn.textContent=err.message;}
   }));
  }catch(err){msgs.innerHTML='<div class="kmsg kravion">'+esc(err.message)+'</div>';}
 });
}
injectAdmin();setInterval(injectAdmin,3000);
})();
