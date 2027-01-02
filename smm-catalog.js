/* KraveAI full catalog. Client sees Karmean premium sale price only. */
(function(){
const ENDPOINT='https://kraveai-smm.karmeang99.workers.dev';
const TYPE={'Me gusta':'likes',Likes:'likes',Reacciones:'likes',Comentarios:'comments',Respuestas:'comments',Seguidores:'followers','Seguidores/Página':'followers',Suscriptores:'followers',Miembros:'followers','Vistas Reels':'views',Views:'views',Vistas:'views','Vistas Shorts':'views','Shorts Views':'views','Vistas post':'views',Streams:'views',Compartidos:'shares',Shares:'shares',Reposts:'shares',Republicaciones:'shares','Forwards/Repost':'shares',Guardados:'saves',Saves:'saves','Playlist adds':'saves',Historias:'views','Vistas en vivo':'live','Live Views':'live','Chat en vivo':'live',Chatters:'live','Oyentes mensuales':'views'};
function kraveSyncIdentityState(){
 const mode=sessionStorage.getItem('krave_identity_mode');
 const admin=sessionStorage.getItem('krave_admin')||'';
 const user=localStorage.getItem('krave_user_session')||'';
 if(admin&&mode!=='user')return{admin,user:''};
 if(user&&mode!=='admin')return{admin:'',user};
 return{admin:'',user:''};
}
let state={network:null,services:[],categories:[],category:'',total:0,offset:0,q:'',type:'',sort:'recommended',selected:null,link:'',quantity:null,customComments:'',customName:'',customContext:'',customCount:100,ownCustomCount:2,ownAccounts:null,ownSelected:[],ownAccountsError:'',customAnalysis:null,customAnalysisLink:'',group:'',expanded:false,comboBudget:10000,comboLink:'',comboLinks:{},comboSizes:{},comboIncludes:{},comboInclude:{likes:true,views:true,comments:true,saves:true,shares:true,followers:true},comboComments:'',comboAnalysis:null,comboSending:false,wallet:null,ffPackage:'ff-220',ffUid:'',ffRegion:'NA',ffConfirm:false,ffInfo:null,ffInfoKey:'',ffInfoAt:0,ffInfoLoading:false,ffRequestId:'',...kraveSyncIdentityState()};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const INTERNAL_ERROR_RE=/too many subrequests|subrequests? by single worker|worker invocation|KV (?:put|get|delete)\(\)|put\(\) limit exceeded|supabase (?:get|put|delete) \d+|storage[_ -]?limit|failed to fetch|networkerror|fetch failed|internal server error|service unavailable|bad gateway|gateway timeout|error 1\d{3}\b/i;const isInternalErrorText=s=>INTERNAL_ERROR_RE.test(String(s??''));const brandText=s=>{const raw=String(s??'');if(isInternalErrorText(raw))return 'KraveAI está actualizando el seguimiento';if(/not enough funds|insufficient funds|insufficient balance|balance is too low/i.test(raw))return 'Saldo operativo insuficiente; coins regresados';return raw.normalize('NFKC').replace(/respuesta\s+del\s+proveedor/gi,'Respuesta de soporte KraveAI').replace(/respuesta\s+de\s+soporte(?!\s+KraveAI)/gi,'Respuesta de soporte KraveAI').replace(/smm\s*provider/gi,'KraveAI').replace(/\bsmm\w*\b/gi,'KraveAI').replace(/\bprovider\b/gi,'KraveAI').replace(/\bproveedor\b/gi,'KraveAI');};const publicOrderError=s=>{const raw=String(s??'').trim();return !raw||isInternalErrorText(raw)?'':brandText(raw);};
const KRAVE_USER_LOAD_ACTIONS=new Set(['freefire-add','add','analyze-link','analyze-photo','create-recharge','upload-recharge-receipt','approve-recharge','reject-recharge','confirm-payment','reject-payment','set-price','set-payment-config','order-status','admin-retry-failed-order']);
async function api(action,body={},timeoutMs=25000){const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),timeoutMs);/* v213: Kravion cargando solo en acción larga del usuario o carga de página recién abierta (navegación armada). Polling wallet/pedidos/incidencias/recargas/actualizaciones = silencioso. */const loadReason=(KRAVE_USER_LOAD_ACTIONS.has(action)||(action==='catalog'&&body&&body.refresh))?'user':(window.kraveKravionLoadingArmed&&window.kraveKravionLoadingArmed()?'navigation':null);const loadToken=loadReason&&window.kraveKravionLoadingStart?window.kraveKravionLoadingStart(loadReason):null;try{const r=await fetch(ENDPOINT,{method:'POST',signal:ctl.signal,headers:{'Content-Type':'application/json',...(()=>{const id=kraveSyncIdentityState();state.admin=id.admin;state.user=id.user;return id.admin?{'x-krave-admin':id.admin}:id.user?{'x-krave-user':id.user}:{};})()},body:JSON.stringify({action,...body})});const d=await r.json().catch(()=>({}));if(!r.ok){let msg=d.error||'Error '+r.status;msg=brandText(msg);if(/api key|invalid key|unauthorized/i.test(msg))msg='KraveAI no pudo completar la acción. Inténtalo de nuevo.';const e=new Error(msg);e.data=d;throw e;}return d;}catch(e){if(e.name==='AbortError')throw new Error('Tardó demasiado y se detuvo. Revisa Pedidos antes de reintentar para no duplicar.');throw e;}finally{clearTimeout(timer);if(window.kraveKravionLoadingStop)window.kraveKravionLoadingStop(loadToken);}}
function money(v){return v==null?'Precio a consultar':'🪙 '+Number(v).toLocaleString('es-MX',{maximumFractionDigits:2})+' coins / 1,000';}
const coinsFmt=v=>Number(v||0).toLocaleString('es-MX',{minimumFractionDigits:0,maximumFractionDigits:2});
const mxnFmt=v=>'$'+Number(v||0).toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:2})+' MXN';
const defaultQty=s=>s?.defaultQuantity??s?.min??null;
const COINS_PER_MXN=10;
const MIN_RECHARGE_COINS=10000;
const effectiveMin=s=>Math.max(Number(s?.min||1),s?.minChargeCoins&&s?.salePricePer1000?Math.ceil(Number(s.minChargeCoins)/Number(s.salePricePer1000)*1000):1);
const orderTotal=(s,qty)=>{const v=Number(s?.salePricePer1000||0)*Number(qty||0)/1000;return Math.ceil(v*10-1e-9)/10;}; /* v252: mismo redondeo hacia arriba que el servidor */
const OWN_IG_SERVICE_ID=-1001,OWN_IG_PRICE_COINS=500,OWN_IG_MAX_COMMENTS=200;
const isOwnIgService=s=>!!s&&(s.ownAccounts===true||Number(s.id)===OWN_IG_SERVICE_ID);
const ownIgService=()=>({id:OWN_IG_SERVICE_ID,name:'Instagram Custom Comments Cuentas propias',category:'Instagram Comentarios personalizados cuentas propias',network:'instagram',type:'comments',customComments:true,ownAccounts:true,min:1,max:OWN_IG_MAX_COMMENTS,defaultQuantity:2,refill:false,cancel:false,dripfeed:false,salePricePer1000:OWN_IG_PRICE_COINS*1000,currency:'COINS',coinsPerMXN:COINS_PER_MXN,enabled:true,priceSource:'own',minChargeCoins:null,stats:{speedLabel:'Ritmo humano · cola segura',startLabel:'Inicio en minutos',score:99,badges:['own'],nonDrop:true,real:true}});
/* Free Fire v267: paquetes fijos, cliente solo coins. El costo real
   NO vive en el frontend: lo manda el Worker solo a sesión Admin. */
const FF_PACKAGES_FALLBACK=[
 {id:'ff-220',serviceId:-2001,likes:220,days:1,coins:250,label:'220 likes · hoy'},
 {id:'ff-3300',serviceId:-2002,likes:3300,days:15,coins:1650,label:'3,300 likes · 220/día por 15 días'},
 {id:'ff-6600',serviceId:-2003,likes:6600,days:30,coins:2990,label:'6,600 likes · 220/día por 30 días'}];
const FF_REGIONS=[['NA','NA · Latam Norte'],['SAC','SAC · Región Sur'],['BR','BR · Brasil'],['US','US · Estados Unidos'],['IND','IND · India'],['BD','BD · Bangladesh'],['PK','PK · Pakistán'],['SG','SG · Singapur'],['ME','ME · Medio Oriente'],['EU','EU · Europa']];
const isFreeFireService=x=>!!x&&x.network==='freefire';
const ffServices=()=>FF_PACKAGES_FALLBACK.map(pkg=>({id:pkg.serviceId,name:'Free Fire Likes '+pkg.label,category:'Free Fire Likes',network:'freefire',type:'likes',freeFire:true,ffPackageId:pkg.id,min:pkg.likes,max:pkg.likes,defaultQuantity:pkg.likes,refill:false,cancel:false,dripfeed:false,salePricePer1000:Math.round(pkg.coins/pkg.likes*1000*100)/100,currency:'COINS',coinsPerMXN:COINS_PER_MXN,enabled:true,priceSource:'own',minChargeCoins:null,stats:{speedLabel:'220 likes por día',startLabel:'Solo UID, sin contraseña',score:100,badges:['recommended'],nonDrop:true,real:true}}));
function ensureFreeFireServices(){for(const svc of ffServices())if(!state.services.some(x=>x.id===svc.id))state.services.unshift(svc);}
const isCustomIgComments=s=>!!s&&(s.customComments===true||(s.network==='instagram'&&s.type==='comments'&&/custom|personaliz/i.test(String(s.name||'')+' '+String(s.category||''))));
const customQualityScore=s=>{const h=String(s?.name||'')+' '+String(s?.category||'');return (/high quality|alta calidad|\bhq\b/i.test(h)?40:0)+(/\breal\b|cuentas reales/i.test(h)?25:0)+(/refill|reposici/i.test(h)?20:0)+(s?.stats?.nonDrop||/non ?drop|no drop|sin ca[ií]da/i.test(h)?30:0)+(s?.stats?.score||0)-Math.min(20,Number(s?.salePricePer1000||0)/500);};
const customCommentLines=v=>String(v||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
const pick=(a,i)=>a[Math.abs(i)%a.length];
function commentTheme(ctx){const c=String(ctx||'').toLowerCase();
 if(/vestido|outfit|ropa|look|falda|traje/.test(c))return{detail:ctx||'ese look',emojis:['❤️','✨','🔥','😍','👗'],lines:['ese look te queda increíble','el outfit está preciosísimo','te ves elegantísima con eso','ese estilo te favorece muchísimo','la combinación quedó perfecta','se te ve súper bien ese look']};
 if(/ducha|baño|regadera|piscina|alberca|playa|mar|bikini|verano/.test(c))return{detail:ctx||'esa vibra fresca',emojis:['💦','✨','😍','☀️','🌊'],lines:['qué frescura se ve en esta foto','te ves lindísima y súper natural','esa vibra de verano te queda increíble','qué bonita energía transmites aquí','se nota que la estás pasando increíble','esta foto tiene una vibra preciosísima']};
 if(/gimnasio|gym|entren|deporte|correr|fitness/.test(c))return{detail:ctx||'esa disciplina',emojis:['💪','🔥','✨','👏'],lines:['esa disciplina se nota muchísimo','qué buena constancia, inspiras','se ve el esfuerzo y vale la pena','vas increíble, sigue así','qué fuerte te ves en esta foto','esa energía motiva un montón']};
 if(/cumple|pastel|fiesta|celebr/.test(c))return{detail:ctx||'esa celebración',emojis:['🎉','🎂','✨','🥳','❤️'],lines:['felicidades, te ves felicísima','qué bonita celebración','se nota que la pasaste increíble','ese momento se ve preciosísimo','que sigan llegando cosas bonitas','tu sonrisa lo dice todo aquí']};
 if(/comida|restaurante|café|cafe|cena|desayuno/.test(c))return{detail:ctx||'ese momento',emojis:['😋','✨','❤️','☕'],lines:['eso se ve deliciosísimo','qué buen plan, se antoja muchísimo','se nota que la estás pasando increíble','qué bonito momento','esa sonrisa combina perfecto con el plan','ahora sí me dio hambre viendo esto']};
 if(/viaje|avión|ciudad|montaña|paisaje|vacaciones/.test(c))return{detail:ctx||'ese lugar',emojis:['✈️','🌎','✨','😍','📸'],lines:['qué lugar tan bonito','ese viaje se ve increíble','la foto quedó preciosísima','qué buena vibra tiene este momento','se nota que lo estás disfrutando muchísimo','ese paisaje y tu sonrisa, combinación perfecta']};
 if(/concierto|música|cantar|escenario|show/.test(c))return{detail:ctx||'ese momento',emojis:['🎤','🔥','✨','🎶','❤️'],lines:['qué energía tan increíble','se nota que la pasaste increíble','ese momento se ve épico','tu vibra en esta foto es otra cosa','qué bonita foto, transmite muchísimo','esto se ve que estuvo increíble']};
 if(/perro|gato|mascota/.test(c))return{detail:ctx||'esa compañía',emojis:['🐾','❤️','🥹','✨'],lines:['qué ternura de foto','se ven preciosísimos juntos','esa compañía es lo mejor','qué bonito momento capturaste','la ternura de esta foto no tiene precio','se nota el cariño en esta foto']};
 return{detail:ctx||'esta foto',emojis:['✨','❤️','😍','🔥','🥹'],lines:['te ves preciosísima en esta foto','qué bonita te ves aquí','tu sonrisa ilumina toda la foto','esta foto quedó increíble','qué vibra tan bonita transmites','se te ve felicísima y eso se contagia','qué linda foto, de verdad','tienes una energía preciosísima']};
}
/* Clave anti-repetidos: si el comentario es solo emoji (muy común en fans),
   la clave es el propio emoji; antes quedaba vacía y TODOS los solo-emoji
   contaban como repetidos y bloqueaban el pedido. */
const commentCoreKey=s=>{const raw=String(s||'').trim().toLowerCase();const core=raw.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu,'').replace(/[^a-z0-9ñ ]/g,' ').replace(/\s+/g,' ').trim();return core||raw.replace(/\s+/g,' ');};
function generateNaturalComments({name='',username='',context='',count=100,details=[],seed=Date.now(),exclude=[],gender='',caption=''}={}){
 /* Diccionario guardado de comentarios reales (análisis Yuya 2026-12-22):
    frases cortas de amor/gratitud/bendiciones, diminutivos, vocales
    estiradas, emojis como reacción, minúsculas y puntuación imperfecta.
    Patrones originales, sin copiar comentarios. Nada de frases formales
    tipo "tu energía se ve..." ni superlativos de revista: así no comenta
    la gente normal. Si se menciona a la persona por su usuario, va con
    @usuario, como en Instagram. */
 const handleRaw=String(username||'').trim().replace(/^@/,'').toLowerCase();
 const handle=/^[a-z0-9._]{2,30}$/.test(handleRaw)&&!/esquire|revista|magazine|official|noticias|news/.test(handleRaw)?'@'+handleRaw:'';

 /* Género de la persona de la foto: el diccionario base nació de fans de
    una mujer; si la foto es de un hombre se adapta todo a masculino y si
    no se distingue se usa neutro. Nunca "reina/hermosa" a un hombre. */
 const G=gender==='hombre'?'m':gender==='mujer'?'f':'n';
 const genderize=t=>{
  if(G==='f')return t;
  let x=' '+t+' ';
  if(G==='m'){
   const ph=[['mi reina hermosa','mi rey'],['hermosa de mi corazon','de mi corazon'],['pelo y maquillaje de diez','ese pelo de diez'],['q bonito maquillaje','q bien te ves'],['obsesionada con','obsesionado con']];
   for(const[a,b]of ph)x=x.split(a).join(b);
   const w={favorita:'favorito',bonita:'guapo',linda:'guapo',hermosa:'guapisimo',guapa:'guapo',preciosa:'guapo',divina:'crack',bella:'guapo',lindisima:'guapisimo',guapisima:'guapisimo',hermosaa:'guapoo',bonitaa:'guapoo',reina:'rey',diosa:'crack',unica:'unico',obsesionada:'obsesionado'};
   x=x.replace(/[a-záéíóúñ]+/g,m=>w[m]||m);
  }else{
   const ph=[['eres mi favorita','eres lo mejor'],['mi favorita por siempre','siempre lo mejor'],['mi reina hermosa','q nivel el tuyo'],['hermosa de mi corazon','de mi corazon'],['pelo y maquillaje de diez','ese pelo de diez'],['q bonito maquillaje','q bien te ves'],['obsesionada con','me encanta'],['eres unica','eres sin igual']];
   for(const[a,b]of ph)x=x.split(a).join(b);
   const w={favorita:'lo mejor',bonita:'increible',linda:'increible',hermosa:'increible',guapa:'increible',preciosa:'increible',divina:'increible',bella:'increible',lindisima:'increible',guapisima:'increible',hermosaa:'increiblee',bonitaa:'increiblee',reina:'q nivel',diosa:'q nivel',unica:'sin igual',obsesionada:'me encanta'};
   x=x.replace(/[a-záéíóúñ]+/g,m=>w[m]||m);
  }
  return x.replace(/\s+/g,' ').trim();
 };
 let first=String(name||'').trim().split(/\s+/)[0].toLowerCase().replace(/[^a-záéíóúñ]/g,'');
 if(first&&(first===handleRaw||/\d/.test(String(name||''))||/esquire|revista|magazine|official|noticias|news/.test(first)))first=''; /* si el "nombre" es el usuario, solo va con @ */
 const dim=first&&first.length>2&&G!=='n'?(first.replace(/[ao]$/,'')+(G==='m'?'ito':'ita')):'';
 let det=[...new Set((details||[]).map(d=>String(d||'').trim().toLowerCase()).filter(d=>d&&d.length<60))].slice(0,8);
 /* Solo se comenta lo que la visión vio en la URL: sonrisa, pelo,
    maquillaje, barba, corte, outfit o elegancia solo salen si ese
    detalle viene detectado. Sin detalle, comentarios seguros de foto. */
 const ctxText=String(context||'').trim().toLowerCase();
 if(!det.length&&ctxText&&ctxText.length<60&&!ctxText.includes('·'))det=[ctxText];
 const detText=det.join(' ');
 const hasSmile=/sonrisa|sonriendo/.test(detText),hasHair=/cabello|\bpelo\b/.test(detText),
       hasMakeup=/maquillaje/.test(detText),hasBeard=/barba|bigote/.test(detText),
       hasOutfit=/outfit|vestido|ropa|blusa|falda|pantalon|bikini|tacones|camisa|chaqueta|sudadera|traje|\blook\b/.test(detText),
       hasElegant=/gala|elegante|traje|vestido largo/.test(detText);
 const cores=new Set((exclude||[]).map(commentCoreKey));
 const buckets={fan:[],short:[],detail:[],emoji:[],extra:[]};

 /* Banco propio por capas (2026-12-25): patrones aprendidos de hilos fan
    reales — Yuya y tres publicaciones de Mario Bautista (portada Esquire,
    skincare y concierto). Instagram no dejó leer textos individuales en
    esas tres (solo conteos/resumen de audiencia), así que NO hay copias
    verbatim: son plantillas originales por categoría/género/tono.
    Few-shot de estilo: corto, minúsculas, q, vocal estirada, emoji como
    reacción, cariño/apoyo, detalle visible primero. */
 const COMMENT_LIBRARY={
  retrato:{m:['q guapo en esa portada','ese look de portada todooo','portada de diez rey','q porte en esa foto','ese estilo te queda brutal','guapo nivel portada','q facha en esa foto','ese retrato esta de diez'],f:['q guapa en esa portada','ese look de portada todooo','portada de diez reina','q porte en esa foto','ese estilo te queda brutal','guapa nivel portada','q estilo en esa foto','ese retrato esta de diez'],n:['q nivel esa portada','ese look todooo','portada de diez','q porte en esa foto','ese estilo brutal','ese retrato esta de diez']},
  musica:{m:['ya quiero escuchar esa nueva etapa','esa nueva etapa promete muchisimo','q guapo y q buena vibra','a escuchar eso en repeat','esa etapa te queda de diez','q orgullo verte crecer asi','esto suena a exito rey','ya quiero oir todo el proyecto'],f:['ya quiero escuchar esa nueva etapa','esa nueva etapa promete muchisimo','q guapa y q buena vibra','a escuchar eso en repeat','esa etapa te queda de diez','q orgullo verte crecer asi','esto suena a exito reina','ya quiero oir todo el proyecto'],n:['ya quiero escuchar esa nueva etapa','esa nueva etapa promete muchisimo','a escuchar eso en repeat','esa etapa de diez','q orgullo verte crecer asi','esto suena a exito','ya quiero oir todo el proyecto']},
  concierto:{m:['q energia en ese escenario','verte en vivo es otro nivel','ese show se ve brutal','q guapo en el escenario','esa energia contagia todo','ya quiero verte en mi ciudad','cuando vienes otra vez rey','ese concierto se ve inolvidable'],f:['q energia en ese escenario','verte en vivo es otro nivel','ese show se ve brutal','q guapa en el escenario','esa energia contagia todo','ya quiero verte en mi ciudad','cuando vienes otra vez reina','ese concierto se ve inolvidable'],n:['q energia en ese escenario','verte en vivo es otro nivel','ese show se ve brutal','esa energia contagia todo','ya quiero verte en mi ciudad','cuando vienes otra vez','ese concierto se ve inolvidable']},
  cuidado:{m:['q piel tan cuidada rey','ese glow se nota muchisimo','ya me convenciste con ese cuidado','q guapo y con ese glow','ese tip de piel si lo quiero','piel de diez en serio','con ese cuidado te ves de diez'],f:['q piel tan cuidada reina','ese glow se nota muchisimo','ya me convenciste con ese cuidado','q guapa y con ese glow','ese tip de piel si lo quiero','piel de diez en serio','con ese cuidado te ves de diez'],n:['q piel tan cuidada','ese glow se nota muchisimo','ya me convenciste con ese cuidado','ese tip de piel si lo quiero','piel de diez en serio','con ese cuidado de diez']},
  apoyo:{m:['siempre apoyandote rey','aqui estamos siempre','q orgullo verte asi','sigue creciendo asi','te mereces todo lo bonito','desde siempre tu fan','gracias por tanto rey'],f:['siempre apoyandote reina','aqui estamos siempre','q orgullo verte asi','sigue creciendo asi','te mereces todo lo bonito','desde siempre tu fan','gracias por tanto reina'],n:['siempre apoyandote','aqui estamos siempre','q orgullo verte asi','sigue creciendo asi','te mereces todo lo bonito','desde siempre tu fan','gracias por tanto']},
  carino:{m:['te quiero mucho rey','te amo guapo','mi favorito siempre','guapo de mi corazon','te adoro rey','q guapo por dios'],f:['te quiero mucho reina','te amo guapa','mi favorita siempre','guapa de mi corazon','te adoro reina','q guapa por dios'],n:['te quiero mucho','te amo','siempre lo mejor','de mi corazon','te adoro','q nivel por dios']}
 };
 const categoryText=(String(context||'')+' '+det.join(' ')+' '+String(caption||'')+' '+String(username||'')+' '+String(name||'')).toLowerCase();
 const commentCategory=/concierto|escenario|en vivo|show|tour|gira|microfono|publico/.test(categoryText)?'concierto':/crema|piel|skincare|bodycare|nivea|locion|baño|espejo/.test(categoryText)?'cuidado':/portada|revista|esquire|retrato|lentes|gafas|collar|tatuaje/.test(categoryText)?'retrato':/musica|cancion|album|track|loverboy|escenario|concierto/.test(categoryText)?'musica':'';

 /* Guardrail de coherencia: nada formal, nada de género opuesto, nada de
    detalles no vistos y nada de repetir patrón seguido. */
 const formalRe=/\b(excelente|maravillos[oa]|espectacular|incre[ií]blemente|absolutamente|definitivamente|verdaderamente|realmente hermos[oa])\b/i;
 const oppositeRe=G==='m'?/\b(reina|diosa|hermosa|bonita|linda|guapa|preciosa|favorita|maquillaje|vestido|falda|tacones)\b/i:G==='f'?/\b(rey|crack|idolo|guapo|guapisimo|favorito|barba|bigote)\b/i:/\b(reina|diosa|hermosa|bonita|linda|guapa|preciosa|favorita|rey|crack|idolo|guapo|guapisimo|favorito)\b/i;
 const unseenDetail=t=>{const x=t.toLowerCase();const checks=[[/sonrisa|sonriendo/,hasSmile],[/maquillaje/,hasMakeup],[/barba|bigote/,hasBeard],[/sombrero|gorra/,/sombrero|gorra/.test(detText)],[/lentes|gafas/,/lentes|gafas/.test(detText)],[/espejo/,/espejo/.test(detText)],[/flores/,/flores/.test(detText)],[/concierto|escenario/,commentCategory==='concierto'],[/crema|piel cuidada|glow/,commentCategory==='cuidado'||/glow/.test(detText)],[/portada/,commentCategory==='retrato']];return checks.some(([re,ok])=>re.test(x)&&!ok);};
 const coherent=t=>!formalRe.test(t)&&!oppositeRe.test(t)&&!unseenDetail(t);
 const add=(b,t0)=>{const t=genderize(t0);const k=commentCoreKey(t);if(k&&!cores.has(k)){cores.add(k);if(coherent(t))buckets[b].push(t);}}; const libraryLines=[...(commentCategory?COMMENT_LIBRARY[commentCategory][G]:[]),...COMMENT_LIBRARY.apoyo[G],...COMMENT_LIBRARY.carino[G]];
 libraryLines.forEach(t=>add('fan',t));

 /* --- Fan real: amor, gratitud, bendiciones, diminutivo --- */
 ['te amo mucho','te amo','te quiero mucho','te adoro','eres mi favorita','mi favorita por siempre','gracias por existir','dios te bendiga','te debo tanto','siempre tan bonita','tan bonita como siempre','siempre hermosa','q linda eres','mi reina hermosa','hermosa de mi corazon','eres un sol','eres lo mejor','todo que ver contigo','gracias por tanto','q dios te cuide siempre','bendiciones para ti','te admiro mucho','eres mi ejemplo','gracias por esta foto','gracias por compartir esto','siempre me encantan tus fotos','esta foto me hizo el dia','q bonita energia tienes','sigue brillando','eres unica','te mereces todo lo bonito','q sigan las bendiciones','siempre apoyandote','aqui estoy siempre','tu fan numero uno','desde siempre tu fan','me inspiras mucho','q bonito verte asi'].forEach(t=>add('fan',t));
 const mentions=[dim,first,handle].filter(Boolean);
 for(const m of mentions){
  [`te amo ${m}`,`hola ${m}`,`tan bonita ${m}`,`${m} eres mi favorita`,`${m} siempre tan bonita`,`gracias ${m}`,`dios te bendiga ${m}`,`${m} te debo tanto`,`q linda ${m}`,`${m} hermosa como siempre`,`mi ${m} hermosa`,`${m} de mi corazon`,`te quiero ${m}`,`${m} tu siempre tan bonita`,`bendiciones ${m}`,`${m} eres un sol`].forEach(t=>add('fan',t));
 }
 if(handle)[`${handle} q bonitaaa`,`${handle} te amo`,`ame esta foto ${handle}`,`${handle} siempre hermosa`,`q linda ${handle}`,`${handle} eres mi favorita`,`gracias por existir ${handle}`,`${handle} q hermosa`,`${handle} ame tu foto`,`q guapa ${handle}`,`${handle} mi favorita`,`te quiero ${handle}`,`${handle} bendiciones`,`hola ${handle} q bonita`,`ame ${handle}`].forEach(t=>add('fan',t));
 /* --- Cortos normales, como se comenta en IG --- */
 const adjs=['bonita','linda','hermosa','guapa','preciosa','radiante','divina','bella','lindisima','guapisima','hermosaa','bonitaa'];
 const frames=[a=>`q ${a}`,a=>`q ${a} te ves`,a=>`te ves muy ${a}`,a=>`saliste ${a}`,a=>`siempre ${a}`,a=>`tan ${a} siempre`,a=>`${a} como siempre`,a=>`q ${a} estas`,a=>`super ${a}`,a=>`muy ${a}`,a=>`${a} siempre`,a=>`q ${a} saliste`];
 for(const a of adjs)for(const f of frames)add('short',f(a));
 ['ame esta foto','me encanto esta foto','esta foto me encanto','esa foto 10 de 10','te ves super bien','q hermosa foto','amoo','ameee','wow q guapa','amamos','reina','diosa','uff q guapa','ok pero q guapa','no inventes q linda','nooo q bonita','q nivel','hermosa','preciosa','q bonita foto','me encanta esta foto','q buena foto','foto perfecta','q bonito momento','ame','amando esta foto','q linda te ves hoy','hoy te ves hermosa','siempre tan guapa','q guapa por dios','wow','woow q linda','q preciosa','bellisima','divina siempre','q porte','todo de diez','ese glow','como le haces para verte asi'].forEach(t=>add('short',t));
 if(G==='m')['q guapo','guapo como siempre','rey','crack','idolo','q nivel rey','ese flow','q buen flow','papi chulo','q estilo tienes','q porte tienes','q facha','facha de diez','brutal esa foto','q duro','duroo','maquina','q maquina eres','grande rey','eres grande','mi favorito siempre','q guapo saliste hoy','saliste de diez','foto de diez rey'].forEach(t=>add('short',t));
 if(G==='n')['q bien sales','sales de diez','esa energia','q buena energia','me encanta esta foto','foto perfecta','q momento','ese momento todooo','q vibra','buena vibra siempre','q nivel','esa foto esta brutal','esa foto esta brutal','brutal','q bien te ves','saliste de diez','foto de diez','ese flow','q estilo','q porte','todo de diez','ame esta foto','q buena foto'].forEach(t=>add('short',t));
 if(G==='n')['q foto tan buena','esta foto es otro nivel','otro nivel esta foto','q buena vibra','esa vibra siempre','me encanta verte asi','verte asi me alegra','q momento tan bonito','momento perfecto','q bonito momento','esta foto me hizo el dia','me hizo el dia esta foto','q energia tan bonita','energia de diez','siempre con buena energia','q bien sales siempre','sales increible','increible como siempre','q estilo tan bueno','estilo de diez','q porte tan bueno','porte de diez','q clase','clase de diez','q presencia','presencia de diez','esa presencia siempre','q carisma','carisma de diez','siempre con carisma','q buena foto en serio','foto de otro nivel','nivel de diez','de diez siempre','todo de diez siempre','q bien todo','todo perfecto aqui','perfecto este momento'].forEach(t=>add('short',t));
 /* Solo si la visión lo vio en la foto: */
 if(hasSmile)['esa sonrisaaa','q linda sonrisa','esa sonrisa','tu sonrisa','q bonita sonrisa tienes','tu sonrisa me alegra el dia','se te ve feliz','q feliz te ves'].forEach(t=>add('short',t));
 if(hasHair)['q bonito pelo','ame tu pelo','ese pelo de diez'].forEach(t=>add('short',t));
 if(hasMakeup)['q bonito maquillaje','pelo y maquillaje de diez'].forEach(t=>add('short',t));
 if(hasBeard&&G==='m')['la barba te queda de diez','esa barba todooo'].forEach(t=>add('short',t));
 if(hasOutfit)['ese outfit esta brutal','q bonito te queda todo','todo te queda bien','pasame el tip','necesito ese tip'].forEach(t=>add('short',t));
 if(hasElegant)['elegante como siempre','q elegante','elegancia total','q elegancia'].forEach(t=>add('short',t));
 /* --- Pegados a lo que se ve en la foto (ropa, fondo, pose) --- */
 const bare=d=>d.replace(/^(ese|esa|esas|esos) /,'');
 for(const d of det){
  const b=bare(d),fem=/^esa/.test(d),plural=/^esas|^esos/.test(d);
  [`ame ${d}`,`me encanta ${d}`,`me encanto ${d}`,`q bonito ${d}`,`${d} todooo`,`${d} te queda hermoso`,`${d} te queda super bien`,`${d} 10 de 10`,`q bien se te ve ${d}`,`obsesionada con ${d}`,`ame ${d} en serio`,`${d} todo que ver`,`q bonito se ve ${d}`,`con ${d} te ves hermosa`,`${d} en esta foto todooo`,`ame como se ve ${d}`,`${d} de diez`,`q bien luce ${d}`,`en serio ame ${d}`,`justo ${d} fue lo primero que vi`,`${d} resalta muchisimo aqui`,`q bien elegiste ${b}`,`el detalle de ${b} me encanto`,`${fem?'esa':'ese'} ${b} esta de diez`,`con ${b} saliste hermosa`,`${b} y tu foto, todo que ver`,`ame como luce ${b} aqui`,`q bonito se ve ${b} en la foto`,`${d} hace la foto`,`sin ${d} no seria igual la foto`,`${plural?'esas':'ese'} ${b} todooo`].forEach(t=>add('detail',t));
  if(/fondo/.test(d))[`con ${d} resaltas muchisimo`,`${d} hace que todo resalte`,`ame el contraste con ${d}`,`q bonito contraste con ${d}`].forEach(t=>add('detail',t));
  if(/pose sentada/.test(d))['sentada asi te ves hermosa','esa pose sentada te queda de diez','ame como saliste sentada'].forEach(t=>add('detail',t));
  if(/pose de pie/.test(d))['de pie asi te ves hermosa','esa pose de pie todooo'].forEach(t=>add('detail',t));
 }
 for(let i=0;i<det.length;i++)for(let j=i+1;j<det.length;j++){
  const a=det[i],b=det[j];
  [`${a} con ${b} se ve de diez`,`ame ${a} junto a ${b}`,`la combinacion de ${bare(a)} y ${bare(b)} todooo`,`${a} y ${b}, ame`,`con ${a} y ${b} saliste hermosa`,`q bien va ${a} con ${b}`,`${bare(a)} + ${bare(b)} = foto perfecta`,`justo ${a} con ${b} me encanto`].forEach(t=>add('detail',t));
 }
 for(const d of det)if(/outfit|vestido|ropa|blusa|falda|pantalon|bikini|tacones|look/.test(d))add('detail',`de donde es ${d}?`);
 if(!det.length)['ame esta foto en serio','q bonita foto en serio'].forEach(t=>add('detail',t));
 /* --- Solo emoji / reacción, muy común en fans --- */
 ['❤️❤️❤️','😍😍','✨💕','🥹❤️','💖💖💖','😍😍😍','❤️','💕💕','🥰🥰','🔥🔥','✨✨✨','🫶🫶','💗💗💗','😍❤️'].forEach(t=>{const k=t;if(!cores.has(k)){cores.add(k);buckets.emoji.push(t);}});
 /* Variantes naturales para llegar a cantidades grandes sin repetir:
    intensificador o cierre corto solo en una parte, no en todos. */
 /* Solo si piden muchos (500-1000): variantes, no salen en pedidos normales. */
 const baseShort=[...buckets.short];
 for(const b of baseShort)for(const c of ['en serio','de verdad','hoy','siempre','con todo','por siempre'])if(!b.includes(c))add('extra',b+' '+c);
 const baseFan=[...buckets.fan];
 for(const b of baseFan)for(const c of ['siempre','con todo mi corazon','de verdad','hoy','con todo','por siempre'])if(!b.includes(c))add('extra',b+' '+c);
 const baseDetail=[...buckets.detail];
 for(const b of baseDetail)for(const c of ['en serio','de verdad','hoy'])if(!b.includes(c))add('extra',b+' '+c);
 for(const a of adjs)for(const i of ['muy','super','tan'])for(const v of ['te ves','saliste','estas'])add('extra',`${v} ${i} ${a}`);
 let s=(Number(seed)||1)>>>0||1;const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};
 const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
 Object.values(buckets).forEach(shuffle);
 /* Mezcla como un hilo real: mayoría fan/corto, algo de la foto, poco emoji. */
 const dq=det.length>=3?.58:det.length===2?.48:det.length===1?.34:.13;
 const quota={fan:Math.max(.12,.44-dq/2),short:Math.max(.14,.36-dq/2),detail:dq,emoji:.04};
 const picked=[];
 for(const [b,q] of Object.entries(quota))picked.push(...buckets[b].slice(0,Math.round(count*q)));
 const rest=shuffle([...buckets.fan.slice(Math.round(count*quota.fan)),...buckets.short.slice(Math.round(count*quota.short)),...buckets.detail.slice(Math.round(count*quota.detail)),...buckets.emoji.slice(Math.round(count*quota.emoji))]);
 rest.push(...buckets.extra);
 for(const t of rest){if(picked.length>=count)break;picked.push(t);}
 shuffle(picked);
 const emojis=['😍','✨','❤️','🥹','💖','💕','🫶','🥰','🔥'];
 const humanize=(text)=>{
  if(/^[\p{Extended_Pictographic}\uFE0F\s]+$/u.test(text))return text;
  let t=text;
  if(rnd()<.5)t=t.replace(/ñ/g,'\uE000').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\uE000/g,'ñ');
  if(rnd()<.2)t=t.replace(/\b(bonita|linda|hermosa|guapa|preciosa|guapo|guapisimo|amo|ame|wow|reina|rey|crack|sonrisa|favorita|favorito)\b/i,m=>m+m.slice(-1).repeat(2));
  if(rnd()<.45)t=t.replace(/\bque\b/gi,'q');
  if(rnd()<.06)t=t.replace(/jaja/g,'jaj').replace(/\.$/,'');
  const end=rnd();t+=end<.08?'!!':end<.14?'...':end<.24?'!':'';
  if(rnd()<.42){const em=emojis[Math.floor(rnd()*emojis.length)];t=rnd()<.1?em+' '+t:t+' '+(rnd()<.12?em+em:em);}
  t=rnd()<.82?t.charAt(0).toLowerCase()+t.slice(1):t.charAt(0).toUpperCase()+t.slice(1);
  /* El usuario siempre con @, nunca pelado. */
  if(handleRaw)t=t.replace(new RegExp('(^|\\s)'+handleRaw.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?=\\s|$)','g'),'$1'+handle);
  return t.replace(/\s+/g,' ').trim();
 };
 const seen=new Set(),out=[];
 /* Si alguna variante humanizada choca, se rellena con el resto del
    surtido: siempre salen `count` comentarios, todos únicos. */
 const pickedSet=new Set(picked);
 const pool=[...picked,...rest.filter(t=>!pickedSet.has(t))];
 for(const core of pool){
  let o=humanize(core),tries=0;
  const keyOf=x=>commentCoreKey(x)||x;
  while(seen.has(keyOf(o))&&tries++<8)o=humanize(core);
  const pattern=keyOf(o).split(' ').slice(0,2).join(' ');
  if(seen.has(keyOf(o))||!coherent(o)||out.slice(-3).some(x=>commentCoreKey(x).split(' ').slice(0,2).join(' ')===pattern))continue;
  seen.add(keyOf(o));out.push(o);
  if(out.length>=count)break;
 }
 return out;
}
/* Auto-únicos: quita repetidos y rellena con comentarios nuevos del
   diccionario hasta la cantidad exacta. Nunca bloquea el pedido por
   repetidos generados; conserva lo que la persona editó. */
function ensureUniqueComments(lines,count,analysis={},exclude=[]){
 const canFill=!!(analysis.read||analysis.visionVerified||String(analysis.context||'').trim()||(analysis.details||[]).length);
 const seen=new Set((exclude||[]).map(commentCoreKey)),out=[];
 for(const line of lines||[]){const k=commentCoreKey(line);if(!k||seen.has(k))continue;seen.add(k);out.push(line);if(out.length>=count)break;}
 let guard=0;
 while(canFill&&out.length<count&&guard++<6){
  const fresh=generateNaturalComments({name:analysis.name||'',username:analysis.username||'',context:analysis.context||'',details:analysis.details||[],gender:analysis.gender||'',caption:analysis.caption||'',count:count-out.length,seed:Date.now()+guard*7919,exclude:[...out,...(exclude||[])]});
  let added=0;
  for(const line of fresh){const k=commentCoreKey(line);if(!k||seen.has(k))continue;seen.add(k);out.push(line);added++;if(out.length>=count)break;}
  if(!added)break;
 }
 return out;
}
const chargeText=(s,qty)=>s.salePricePer1000==null?'Precio a consultar':'🪙 '+coinsFmt(orderTotal(s,qty))+' coins';
const kraveRecentLinks=()=>{try{return JSON.parse(localStorage.getItem('krave_recent_links')||'[]').filter(Boolean).slice(0,5)}catch(e){return[]}};
const kraveSaveLink=l=>{l=String(l||'').trim();if(!l)return;try{localStorage.setItem('krave_recent_links',JSON.stringify([l,...kraveRecentLinks().filter(x=>x!==l)].slice(0,5)))}catch(e){}};
const kraveRecentLinksHtml=id=>{const ls=kraveRecentLinks();return ls.length?`<div class="smm-recent-links"><small>Links guardados:</small>${ls.map(l=>`<button type="button" class="btn" data-recent-link="${esc(l)}" data-recent-target="${id}">${esc(l.replace(/^https?:\/\/(www\.)?/,'').slice(0,42))}</button>`).join('')}</div>`:''};
document.addEventListener('click',e=>{const b=e.target.closest?.('[data-recent-link]');if(!b)return;const el=document.getElementById(b.dataset.recentTarget);if(el){el.value=b.dataset.recentLink;el.dispatchEvent(new Event('input',{bubbles:true}));el.focus();}});
async function loadWallet(){Object.assign(state,kraveSyncIdentityState());if(state.admin||!state.user){state.wallet=null;if(window.kraveRefreshCoinMeter)window.kraveRefreshCoinMeter(true);return null;}const expectedUser=state.user;try{const d=await api('wallet',{lite:true},15000);Object.assign(state,kraveSyncIdentityState());if(state.admin||state.user!==expectedUser)return null;state.wallet=d.wallet;if(window.kraveUpdateCoinMeter)window.kraveUpdateCoinMeter(d.wallet);return d;}catch(e){return null;}}

/* Todo se muestra en español y resumido como KraveAI: nunca el nombre largo original. */
const NET_ES={freefire:'Free Fire',instagram:'Instagram',tiktok:'TikTok',youtube:'YouTube',facebook:'Facebook',x:'X',threads:'Threads',telegram:'Telegram',spotify:'Spotify',linkedin:'LinkedIn',kick:'Kick',twitch:'Twitch',snapchat:'Snapchat',reddit:'Reddit',discord:'Discord',whatsapp:'WhatsApp',kwai:'Kwai',soundcloud:'SoundCloud',bluesky:'Bluesky',deezer:'Deezer',audiomack:'Audiomack',dribbble:'Dribbble',vk:'VK',shopee:'Shopee',google:'Google',other:'Otros'};
const NET_ICON={freefire:'#freefire',instagram:'#ig',tiktok:'#tiktok',youtube:'#yt',facebook:'#fb',x:'#x',threads:'#threads',telegram:'#tg',spotify:'#sp',linkedin:'#li',kick:'#kick',twitch:'#twitch',snapchat:'#snap',reddit:'#reddit',discord:'#discord',whatsapp:'#wa',kwai:'#kwai',soundcloud:'#sc',bluesky:'#bsky',deezer:'#deezer',audiomack:'#am',dribbble:'#drib',vk:'#vk',shopee:'#shopee',google:'#google',other:'#otros'};
const NET_DOMAINS={instagram:['instagram.com'],tiktok:['tiktok.com'],youtube:['youtube.com','youtu.be','music.youtube.com'],facebook:['facebook.com','fb.watch'],x:['x.com','twitter.com'],threads:['threads.net','threads.com'],telegram:['t.me','telegram.me','telegram.org'],spotify:['open.spotify.com','spotify.com','spotify.link'],linkedin:['linkedin.com'],kick:['kick.com'],twitch:['twitch.tv'],snapchat:['snapchat.com'],reddit:['reddit.com','redd.it'],discord:['discord.gg','discord.com'],whatsapp:['whatsapp.com','wa.me'],kwai:['kwai.com','kw.ai'],soundcloud:['soundcloud.com'],bluesky:['bsky.app'],deezer:['deezer.com'],audiomack:['audiomack.com'],dribbble:['dribbble.com'],vk:['vk.com'],shopee:['shopee.'],google:['google.','maps.app.goo.gl','goo.gl']};
function linkHint(s){const n=NET_ES[s.network]||'la red elegida';if(s.type==='followers')return `Link del perfil/canal de ${n} o @usuario`;if(s.network==='spotify')return 'Link de la canción, álbum, artista o playlist de Spotify';if(s.network==='youtube')return 'Link del video, Short o canal de YouTube';if(s.network==='telegram')return 'Link del canal, grupo o publicación de Telegram';if(['tiktok','instagram','facebook','x','threads'].includes(s.network))return `Link de la publicación/video de ${n}`;return `Link correcto de ${n}`;}
function validNetworkLink(s,raw){const link=String(raw||'').trim();if(/^@[A-Za-z0-9._-]{2,50}$/.test(link)&&s.type==='followers')return true;let u;try{u=new URL(/^https?:\/\//i.test(link)?link:'https://'+link);}catch{return false;}const ds=NET_DOMAINS[s.network];if(!ds)return true;const h=u.hostname.toLowerCase();return ds.some(d=>d.endsWith('.')?h.includes('.'+d)||h.startsWith(d):h===d||h.endsWith('.'+d));}
const TYPE_ES={followers:'Seguidores',likes:'Me gusta',views:'Vistas',comments:'Comentarios',shares:'Compartidos',saves:'Guardados',live:'En vivo',votes:'Votos en encuesta',other:'Otros servicios'};
const REGION_ES=[[/\bindia(n)?\b|🇮🇳/,'India'],[/turkish|türkiye|turkey|🇹🇷/,'Turquía'],[/brazil|brasil|🇧🇷/,'Brasil'],[/\busa\b|united states|🇺🇸/,'EE. UU.'],[/\buk\b|united kingdom|🇬🇧/,'Reino Unido'],[/arab|🇦🇪/,'Árabe'],[/russian|russia|🇷🇺/,'Rusia'],[/ukrain|🇺🇦/,'Ucrania'],[/european|europe|🇪🇺/,'Europa'],[/french|france|🇫🇷/,'Francia'],[/german|germany|🇩🇪/,'Alemania'],[/indonesian|indonesia|🇮🇩/,'Indonesia'],[/italian|italy|🇮🇹/,'Italia'],[/chinese|china|🇨🇳/,'China'],[/egyptian|egypt|🇪🇬/,'Egipto'],[/azeri|azerbaijan|🇦🇿/,'Azerbaiyán'],[/mexic|🇲🇽/,'México'],[/spanish|spain|🇪🇸/,'España'],[/global|worldwide|🌎|🌍/,'Global']];
const normTxt=s=>String(s||'').normalize('NFKC').toLowerCase();
function regionOf(s){const h=normTxt(s.category+' '+s.name);const r=REGION_ES.find(([re])=>re.test(h));return r?r[1]:'';}
function guaranteeOf(s){const h=normTxt(s.category+' '+s.name);const x=s.stats||{};
 if(/no refill|sin reposici/.test(h)&&!x.lifetime)return 'Sin reposición';
 if(x.lifetime||/lifetime|life time|de por vida/.test(h))return 'Reposición de por vida';
 const m=h.match(/(\d{1,3})\s*(?:days?|días?|d)\s*(?:auto\s*)?(?:refill|reposici|guarantee|garant|♻)/)||h.match(/\br(\d{1,3})\s*♻/)||h.match(/(?:refill|reposici\w*)\s*(?:de\s*)?(\d{1,3})\s*(?:days?|días?|d)\b/);
 if(m)return `Reposición ${m[1]} días`;
 return s.refill?'Con reposición':'Sin reposición';}
function qualityOf(s){const h=normTxt(s.category+' '+s.name);const q=[];
 if(/100% real|real accounts|real profiles|real users|cuentas reales/.test(h)||s.stats?.real)q.push('Cuentas reales');
 else if(/\bhq\b|high[- ]quality|alta calidad/.test(h))q.push('Alta calidad');
 if(/premium/.test(h))q.push('Premium');
 if(/monetiz/.test(h))q.push('Monetizable');
 if(/old accounts|cuentas (viejas|antiguas)/.test(h))q.push('Cuentas antiguas');
 if(/bot/.test(h))q.push('Bots');
 return q;}
function stabilityOf(s){const h=normTxt(s.category+' '+s.name);
 if(s.stats?.nonDrop||/non ?drop|no drop|0% drop|%0 drop|sin caída/.test(h))return 'Sin caída';
 if(/low drop|less drop|caída baja/.test(h))return 'Caída baja';
 const m=h.match(/drop(?: rate)?\s*%?\s*(\d+)\s*[-–]\s*(\d+)/);if(m)return `Caída ${m[1]}–${m[2]}%`;
 return '';}
function shortName(s){if(isFreeFireService(s))return 'Likes Free Fire · '+(FF_PACKAGES_FALLBACK.find(x=>x.serviceId===Number(s.id))?.label||'220 por día');if(isOwnIgService(s))return 'Comentarios Instagram · Cuentas propias';let tipo=typeLabel(s.network,s.type);const hn=normTxt(s.name);if(s.network==='telegram'&&s.type==='followers')tipo='Miembros';if(s.network==='youtube'&&s.type==='followers')tipo='Suscriptores';if(s.network==='spotify'&&/plays?|reproduccion/.test(hn))tipo='Reproducciones';if(s.network==='spotify'&&s.type==='views')tipo='Reproducciones';const parts=[`${tipo} ${NET_ES[s.network]||''}`.trim()];
 const emoji=(String(s.name||'').match(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u)||[])[0];if(emoji&&s.type==='likes')parts.push(emoji);
 const opt=String(s.name||'').match(/option\s*:?\s*([A-E])\b/i);if(opt&&s.type==='votes')parts.push('Opción '+opt[1].toUpperCase());
 const r=regionOf(s);if(r)parts.push(r);
 const q=qualityOf(s);if(q.length)parts.push(q[0]);
 if(/live|stream|concurrent|espectadores/.test(normTxt(s.name))&&s.type!=='live')parts.push('En vivo');
 if(/reels?/.test(normTxt(s.name))&&s.type==='views')parts.push('Reels');
 if(/shorts/.test(normTxt(s.name)))parts.push('Shorts');
 if(/playlist/.test(normTxt(s.name)))parts.push('Playlist');
 if(/page|página/.test(normTxt(s.name))&&s.type==='followers')parts.push('Página');
 return parts.join(' · ');}
const CAT_WORDS=[[/followers?/g,'Seguidores'],[/subscribers?/g,'Suscriptores'],[/members?/g,'Miembros'],[/likes?/g,'Me gusta'],[/reactions?/g,'Reacciones'],[/comments?/g,'Comentarios'],[/views?/g,'Vistas'],[/shares?/g,'Compartidos'],[/reposts?/g,'Republicaciones'],[/saves?/g,'Guardados'],[/plays?/g,'Reproducciones'],[/listeners?/g,'Oyentes'],[/live stream/g,'En vivo'],[/live/g,'En vivo'],[/stream/g,'En vivo'],[/video/g,'Video'],[/reels?/g,'Reels'],[/shorts/g,'Shorts'],[/stories|story/g,'Historias'],[/page/g,'Página'],[/profile/g,'Perfil'],[/group/g,'Grupo'],[/channel/g,'Canal'],[/post/g,'Publicación'],[/photo/g,'Foto'],[/auto/g,'Automático'],[/real/g,'Real'],[/cheap(est)?/g,'Económico'],[/fast(est)?/g,'Rápido'],[/best/g,'Mejores'],[/services?/g,'Servicios'],[/new/g,'Nuevo'],[/old/g,'Antiguos'],[/guaranteed|guarantee/g,'con garantía'],[/refill/g,'Reposición'],[/%0\s*drop|0%\s*drop|no drops?|non ?drops?/g,'Sin caída'],[/drop rate/g,'Caída'],[/drop/g,'Caída'],[/\brate\b/g,'Tasa'],[/botmarket/g,'Bots'],[/bot mix/g,'Bots mixtos'],[/\bprice\b/g,'Precio'],[/app data/g,'Datos de app'],[/activation/g,'Activación'],[/activity/g,'Actividad'],[/optimization/g,'Optimización'],[/button/g,'Botón'],[/up-to-date/g,'Actualizado'],[/\bdata\b/g,'Datos'],[/\bapp\b/g,'App'],[/\bbot\b/g,'Bots'],[/smm\w*/g,'KraveAI'],[/stable/g,'Estable'],[/working/g,'Activo'],[/package/g,'Paquete'],[/big/g,'Grandes'],[/small/g,'Pequeños'],[/turkish/g,'Turquía'],[/indian/g,'India'],[/arab/g,'Árabe'],[/russian/g,'Rusia'],[/ukrain\w*/g,'Ucrania'],[/brazil\w*/g,'Brasil'],[/european/g,'Europa'],[/french/g,'Francia'],[/german/g,'Alemania'],[/italian/g,'Italia'],[/chinese/g,'China'],[/egyptian/g,'Egipto'],[/indonesian/g,'Indonesia'],[/azeri/g,'Azerbaiyán'],[/global/g,'Global'],[/native/g,'Nativo'],[/impressions?/g,'Impresiones'],[/mentions?/g,'Menciones'],[/votes?/g,'Votos'],[/reviews?/g,'Reseñas'],[/traffic/g,'Tráfico'],[/watch ?time/g,'Horas de reproducción'],[/hours?/g,'Horas'],[/minutes?/g,'Minutos'],[/days?/g,'Días'],[/monthly/g,'Mensual'],[/online/g,'En línea'],[/premium/g,'Premium'],[/private/g,'Privado'],[/special/g,'Especial'],[/standard|standart/g,'Estándar'],[/just own/g,'Propios'],[/own(ed)?/g,'Propios'],[/main/g,'Principal'],[/blue tick/g,'Verificación'],[/verified/g,'Verificado'],[/discover/g,'Descubrimiento'],[/effectively/g,''],[/single/g,'Individual'],[/accounts?/g,'Cuentas'],[/profiles?/g,'Perfiles'],[/users?/g,'Usuarios'],[/market/g,''],[/world/g,''],[/\ball\b/g,'Todo'],[/\bthe\b/g,''],[/\bin\b/g,''],[/\bwith\b/g,'con'],[/\band\b/g,'y'],[/\bfor\b/g,'para'],[/\bfrom\b/g,'de'],[/\buk\b/g,'Reino Unido'],[/\busa\b/g,'EE. UU.'],[/high[- ]quality/g,'Alta calidad'],[/%0\s*drop|0%\s*drop/g,'Sin caída'],[/api\w*/g,''],[/provider/g,'KraveAI'],[/proveedor/g,'KraveAI'],[/botmarket/g,'Bots'],[/server\w*/g,''],[/control/g,''],[/hot/g,''],[/very/g,'Muy'],[/ultrafast/g,'Ultrarrápido'],[/ultra/g,'Ultra'],[/super/g,'Súper'],[/slow/g,'Lento'],[/increase/g,'Crecimiento'],[/less/g,'Menos'],[/low/g,'Baja'],[/high/g,'Alta'],[/quality/g,'Calidad'],[/hq/g,'Alta calidad'],[/top/g,'Top'],[/main/g,'Principal'],[/only/g,'Solo'],[/unlimited/g,'Ilimitado'],[/max/g,'Máx.'],[/min/g,'Mín.'],[/speed/g,'Velocidad'],[/instant/g,'Instantáneo'],[/start/g,'Inicio'],[/time/g,'Tiempo'],[/lifetime|life time/g,'De por vida'],[/cancel/g,'Cancelación'],[/enable/g,''],[/drip[- ]?feed/g,'Entrega gradual'],[/concurrent/g,'Espectadores'],[/viewers?/g,'Espectadores'],[/chatters?/g,'Chat'],[/artist/g,'Artista'],[/song/g,'Canción'],[/album/g,'Álbum'],[/playlist/g,'Playlist'],[/adds?/g,'Agregados'],[/forward/g,'Reenvíos'],[/reply|replies/g,'Respuestas'],[/quote/g,'Citas'],[/retweets?/g,'Republicaciones'],[/bookmarks?/g,'Guardados'],[/spaces?/g,'Espacios'],[/poll/g,'Encuesta'],[/task method/g,'Por tareas'],[/boost/g,'Impulso'],[/coins?/g,'Monedas'],[/gifts?/g,'Regalos'],[/hearts?/g,'Corazones'],[/emoji/g,'Emoji'],[/custom/g,'Personalizado'],[/random/g,'Aleatorio'],[/female|male/g,''],[/gender/g,''],[/country/g,'País'],[/target\w*/g,'Segmentado'],[/geo/g,''],[/language/g,'Idioma'],[/keyword/g,'Palabra clave'],[/search/g,'Búsqueda'],[/google/g,'Google'],[/maps/g,'Maps'],[/discord/g,'Discord'],[/twitch/g,'Twitch'],[/soundcloud/g,'SoundCloud'],[/audiomack/g,'Audiomack'],[/deezer/g,'Deezer'],[/bluesky/g,'Bluesky'],[/crypto/g,'Cripto'],[/coinmarketcap/g,'CoinMarketCap'],[/fansly/g,'Fansly'],[/onlyfans/g,'OnlyFans'],[/tiktok|tik tok/g,'TikTok'],[/instagram/g,'Instagram'],[/youtube/g,'YouTube'],[/telegram/g,'Telegram'],[/facebook/g,'Facebook'],[/twitter/g,'X'],[/threads/g,'Threads'],[/spotify/g,'Spotify'],[/linkedin/g,'LinkedIn'],[/kick/g,'Kick'],[/\big\b/g,'Instagram'],[/\bfb\b/g,'Facebook'],[/\byt\b/g,'YouTube'],[/\btk\b/g,'TikTok'],[/\btg\b/g,'Telegram']];
function categoryLabel(c){let t=normTxt(c).replace(/&amp;/g,'y').replace(/\u0307/g,'');
 t=t.replace(/[\p{Extended_Pictographic}\uFE0F\u200D\u{1F1E6}-\u{1F1FF}\u2600-\u27BF]/gu,' ').replace(/[❖▣★⭐🚀🔥💎👑⚡♻️❗!¡|[\](){}<>]/g,' ');
 for(const[re,es]of CAT_WORDS)t=t.replace(re,es);
 t=t.replace(/\s+/g,' ').replace(/\s*-\s*/g,' · ').replace(/^[·\s-]+|[·\s-]+$/g,'').trim();
 t=t.replace(/^\w/,ch=>ch.toUpperCase());
 if(t.length>52)t=t.slice(0,52).replace(/\s+\S*$/,'').trim()+'…';
 return brandText(t)||'Servicios';}
function summaryHtml(s){const x=s.stats||{};const rows=[
 ['Servicio',shortName(s)],
 ['Velocidad',x.speedLabel&&!/no indicada|según panel/.test(x.speedLabel)?x.speedLabel:'No indicada'],
 ['Inicio',x.startLabel&&!/según panel/.test(x.startLabel)?x.startLabel:'No indicado'],
 ['Garantía',guaranteeOf(s)]];
 const st=stabilityOf(s);if(st)rows.push(['Estabilidad',st]);
 const q=qualityOf(s);if(q.length)rows.push(['Calidad',q.join(' · ')]);
 if(s.cancel)rows.push(['Cancelación','Disponible']);
 if(x.score)rows.push(['Índice Krave',`${x.score}/100${x.rank?` · #${x.rank} de ${x.groupTotal}`:''}`]);
 return `<ul class="smm-summary">${rows.map(([k,v])=>`<li><b>${k}:</b> ${esc(v)}</li>`).join('')}</ul>`;}

function fallbackStats(list){
 const parse=s=>{const h=String(s.category+' '+s.name).normalize('NFKC').toLowerCase().replace(/[–—]/g,'-');
  const m=h.match(/(\d+(?:[.,]\d+)?)\s*([kmb])?\s*-\s*(\d+(?:[.,]\d+)?)\s*([kmb])?\s*(?:\/|\s+)(day|dia|hour|hora)/)||h.match(/(\d+(?:[.,]\d+)?)\s*([kmb])\s*(?:\/|\s+)(day|dia|hour|hora)/);
  let max=null,label='Velocidad no indicada';const mult=u=>({k:1e3,m:1e6,b:1e9}[u]||1);
  if(m&&m.length>5){max=Number(m[3])*mult(m[4]||m[2]);label=`${m[1]}–${m[3]}${(m[4]||m[2]||'').toUpperCase()}/día`;}
  else if(m){max=Number(m[1])*mult(m[2]);label=`${m[1]}${m[2].toUpperCase()}/día`;}
  const lifetime=/lifetime|de por vida/.test(h),nonDrop=/non ?drop|no drop|0% drop/.test(h),real=/100% real/.test(h);
  return{speedMax:max,speedLabel:label,startLabel:/instant/.test(h)?'Inicio instantáneo':'Inicio no indicado',lifetime,nonDrop,real,score:Math.min(99,35+(max?Math.min(30,Math.log10(max)*6):0)+(lifetime?13:s.refill?9:0)+(nonDrop?10:0)+(real?7:0)),badges:[]};};
 list.forEach(s=>{if(!s.stats)s.stats=parse(s);});
 const groups={};list.forEach(s=>{(groups[s.network+'|'+s.type]??=[]).push(s);});
 Object.values(groups).forEach(g=>{const best=[...g].sort((a,b)=>b.stats.score-a.stats.score)[0],fast=[...g].filter(s=>s.stats.speedMax).sort((a,b)=>b.stats.speedMax-a.stats.speedMax)[0],cheap=[...g].filter(s=>s.salePricePer1000!=null).sort((a,b)=>a.salePricePer1000-b.salePricePer1000)[0],value=[...g].filter(s=>s.salePricePer1000&&s.stats.speedMax).sort((a,b)=>(b.stats.speedMax/b.salePricePer1000)-(a.stats.speedMax/a.salePricePer1000))[0];
  const priced=g.filter(s=>s.salePricePer1000>0),prices=priced.map(s=>s.salePricePer1000),speeds=priced.map(s=>s.stats.speedMax).filter(Boolean);
  const logNorm=(v,arr,inv=false)=>{if(!v||!arr.length)return .25;const lo=Math.log(Math.min(...arr)),hi=Math.log(Math.max(...arr));const x=hi>lo?(Math.log(v)-lo)/(hi-lo):1;return inv?1-x:x;};
  /* Predeterminado SIEMPRE barato + muy rápido (2026-12-22): 48% coins
     bajos + 48% velocidad; inicio/sin caída/reposición solo desempatan.
     Se recalcula aquí para que un snapshot viejo no deje otro defecto. */
  priced.forEach(s=>{const x=s.stats;x.convenience=Math.round((48*logNorm(s.salePricePer1000,prices,true)+48*logNorm(x.speedMax,speeds)+(x.startHours===0?1.5:x.startHours!=null?.75:0)+(x.nonDrop?1:0)+(x.lifetime||s.refill?1.5:0)+(s.cancel?.5:0))*10)/10;});
  const eligible=priced.filter(s=>s.enabled!==false&&s.min<=s.max&&!(s.network==='instagram'&&s.type==='comments'&&!isCustomIgComments(s)));
  /* El servidor ya elige por costo real bajo + velocidad; aquí solo se
     respeta ese predeterminado y la fórmula visible es respaldo. */
  const recommended=eligible.find(s=>s.stats.badges?.includes('recommended'))||[...(eligible.length?eligible:priced)].sort((a,b)=>(b.stats.convenience||0)-(a.stats.convenience||0)||(b.stats.speedMax||0)-(a.stats.speedMax||0)||b.stats.score-a.stats.score)[0];
  g.forEach(s=>{const b=new Set((s.stats.badges||[]).filter(x=>x!=='recommended'));if(s===best)b.add('best');if(s===fast)b.add('fastest');if(s===cheap)b.add('cheapest');if(s===value)b.add('value');if(s===recommended)b.add('recommended');s.stats.badges=[...b];});});
 return list;
}
async function load(){
 const box=document.getElementById('smmResults'); if(box&&!state.services.length)box.innerHTML='<div class="smm-easy"><div class="muted">Cargando servicios…</div></div>';
 try{
  if(state.services.length&&state.cachedAdmin===state.admin&&state.cachedUser===state.user){
   ensureFreeFireServices();
   const groups=serviceGroups();
   if(!groups.some(g=>g.key===state.group)){
    const preferred=groups.find(g=>g.network===(state.network||'instagram')&&g.type==='combo')||groups.find(g=>g.network===state.network&&g.type==='followers')||groups.find(g=>g.network===state.network);
    state.group=(preferred||groups[0])?.key||'';
   }
   const opts=groupServices(state.group);
   const best=opts.find(x=>x.stats?.badges?.includes('recommended'))||opts.find(x=>x.stats?.badges?.includes('best'))||opts[0];
   if(!opts.some(x=>x.id===state.selected)){state.selected=best?.id??null;state.quantity=defaultQty(best);}
   render();return;
  }
  // Una sola sección para absolutamente todas las redes y servicios:
  // se carga el catálogo completo una vez y todo se filtra localmente.
  /* Rapidez v155: primera página y el resto EN PARALELO (antes 9
     peticiones seguidas al Worker). Mismos datos/precios del servidor. */
  const first=await api('catalog',{sort:'recommended',offset:0,limit:1000});
  const total=first.total,categories=first.categories||[];
  let all=first.services||[];
  if(all.length&&all.length<total){
   const offsets=[];for(let o=all.length;o<total;o+=1000)offsets.push(o);
   const pages=await Promise.all(offsets.map(o=>api('catalog',{sort:'recommended',offset:o,limit:1000})));
   for(const d of pages)all=all.concat(d.services||[]);
  }
  state.total=total;state.categories=categories;state.offset=all.length;state.services=fallbackStats(all).map(remapNetwork);if(!state.services.some(isOwnIgService))state.services.push(ownIgService());ensureFreeFireServices();state.cachedAdmin=state.admin;state.cachedUser=state.user;
  const groups=serviceGroups();
  if(state.q){
   const q=fold(state.q);
   const match=groups.find(g=>fold(g.label).includes(q))||groups.find(g=>groupServices(g.key).length);
   if(match)state.group=match.key;
  }
  if(!groups.some(g=>g.key===state.group)){
   const preferred=groups.find(g=>g.network===(state.network||'instagram')&&g.type==='combo')||groups.find(g=>g.network===state.network&&g.type==='followers')||groups.find(g=>g.network===state.network);
   state.group=(preferred||groups[0])?.key||'';
  }
  const opts=groupServices(state.group);
  const best=opts.find(x=>x.stats?.badges?.includes('recommended'))||opts.find(x=>x.stats?.badges?.includes('best'))||opts[0];
  if(!opts.some(x=>x.id===state.selected)){state.selected=best?.id??null;state.quantity=defaultQty(best);}
  const sub=document.getElementById('networkSub');if(sub)sub.textContent='Una sola sección · elige y envía';
  render();
 }catch(e){if(box)box.innerHTML=`<div class="smm-easy"><h4>Catálogo no disponible</h4><p>${esc(e.message)}</p></div>`;}
}
const NET_ORDER=['freefire','instagram','tiktok','youtube','facebook','x','threads','telegram','spotify','linkedin','kick','twitch','snapchat','reddit','discord','whatsapp','kwai','soundcloud','bluesky','deezer','audiomack','dribbble','vk','shopee','google','other'];
const EXTRA_NET=[['twitch',/\btwitch\b/],['snapchat',/snapchat/],['reddit',/reddit/],['discord',/discord/],['whatsapp',/whatsapp/],['kwai',/kwai/],['soundcloud',/soundcloud/],['bluesky',/bluesky|blue ?sky/],['deezer',/deezer/],['audiomack',/audiomack/],['dribbble',/dribbble/],['vk',/\bvk(\.com)?\b/],['shopee',/shopee/],['google',/google/]];
function remapNetwork(s){const n=normTxt(s.name);if(/poll votes?|votos? (de|en) encuesta/.test(n))s.type='votes';else if(/reaction|reaccion/.test(n)&&!/follower|seguidor|subscriber|suscriptor|member|miembro/.test(n))s.type='likes';if(s.network&&s.network!=='other')return s;const h=normTxt(s.category+' '+s.name);const f=EXTRA_NET.find(([,r])=>r.test(h));if(f)s.network=f[0];return s;}
const TYPE_ORDER=['followers','likes','views','live','comments','shares','saves','votes','other'];
const COMBO_NETWORKS=['instagram','tiktok','youtube','facebook','spotify','x','telegram','kwai'];
const COMBO_PART_TYPES={instagram:['likes','views','comments','saves','shares'],tiktok:['views','likes','comments','saves','shares'],youtube:['views','likes','comments'],facebook:['views','likes','shares'],spotify:['views','saves','followers'],x:['views','likes','comments','shares'],telegram:['views','likes','comments','shares'],kwai:['views','likes','comments','saves','shares']};
function typeLabel(network,type){
 if(network==='whatsapp'&&type==='followers')return 'Miembros del canal';
 if(network==='whatsapp'&&type==='likes')return 'Reacciones';
 if((network==='telegram'||network==='facebook')&&type==='likes')return 'Reacciones';
 if(network==='telegram'&&type==='followers')return 'Miembros';
 if(network==='youtube'&&type==='followers')return 'Suscriptores';
 if(network==='spotify'&&type==='views')return 'Reproducciones';
 return TYPE_ES[type]||'Servicio';
}
function groupLabel(network,type){return `${NET_ES[network]||network} ${typeLabel(network,type)}`;}
/* Mini instrucción bajo el selector, en todo el sistema (2026-12-23):
   que se entienda que ahí se elige otro tipo de servicio. */
function serviceHintHtml(networkGroups,network){
 const labels=networkGroups.filter(g=>g.type!=='combo').slice(0,3).map(g=>typeLabel(g.network,g.type));
 const more=networkGroups.filter(g=>g.type!=='combo').length>3?' y más':'';
 if(networkGroups.some(g=>g.type==='combo'))return `<small class="smm-service-hint">👆 Aquí eliges el servicio: empieza el ✨ Combo Premium con precio rentable. Toca el menú para cambiar a ${esc(labels.join(', '))}${more}.</small>`;
 return `<small class="smm-service-hint">👆 Aquí eliges el servicio de ${esc(NET_ES[network]||network)}: recomendado barato y muy rápido preseleccionado. Toca el menú para cambiar a ${esc(labels.join(', '))}${more}.</small>`;
}
function typeChipsHtml(networkGroups){
 const chips=networkGroups.filter(g=>g.type!=='combo');
 if(chips.length<2)return '';
 return `<div class="smm-type-chips" role="tablist" aria-label="Tipos de servicio">${chips.map(g=>`<button type="button" role="tab" aria-selected="${g.key===state.group}" class="smm-type-chip ${g.key===state.group?'active':''}" data-group="${esc(g.key)}">${esc(typeLabel(g.network,g.type))} <small>${g.count.toLocaleString('es-MX')}</small></button>`).join('')}</div>`;
}
function bindTypeChips(box){
 box.querySelectorAll('[data-group]').forEach(b=>b.onclick=()=>{state.group=b.dataset.group;state.q='';state.expanded=true;const opts=groupServices(state.group);const best=opts.find(x=>x.stats?.badges?.includes('recommended'))||opts.find(x=>x.stats?.badges?.includes('best'))||opts[0];state.selected=best?.id??null;state.quantity=defaultQty(best);render();});
}
function serviceGroups(){
 const map=new Map();
 for(const s of state.services){
  const key=`${s.network}|${s.type}`;
  if(!map.has(key))map.set(key,{key,network:s.network,type:s.type,label:groupLabel(s.network,s.type),count:0});
  map.get(key).count++;
 }
 const groups=[...map.values()].sort((a,b)=>(NET_ORDER.indexOf(a.network)-NET_ORDER.indexOf(b.network))||(TYPE_ORDER.indexOf(a.type)-TYPE_ORDER.indexOf(b.type)));
 for(const net of COMBO_NETWORKS){const parts=groups.filter(g=>g.network===net&&COMBO_PART_TYPES[net].includes(g.type));
  if(parts.length>=2){const at=groups.findIndex(g=>g.network===net);
   groups.splice(at<0?groups.length:at,0,{key:net+'|combo',network:net,type:'combo',label:(NET_ES[net]||net)+' ✨ Combo Premium',count:parts.length});}}
 return groups;
}
const fold=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function matchesQ(s){
 const q=fold(state.q).trim();if(!q)return true;
 return fold(`${s.id} ${groupLabel(s.network,s.type)} ${shortName(s)} ${categoryLabel(s.category)}`).includes(q);
}
const PINNED_ORDER=['recommended','cheapest','fastest','value','best'];
function pinnedRank(s){if(isOwnIgService(s))return 0.5;const b=s.stats?.badges||[];const ranks=PINNED_ORDER.map((x,i)=>b.includes(x)?i:99);return Math.min(...ranks);}
function groupServices(key){
 return state.services.filter(s=>`${s.network}|${s.type}`===key&&matchesQ(s))
  .sort((a,b)=>(pinnedRank(a)-pinnedRank(b))||((b.stats?.score||0)-(a.stats?.score||0))||((b.stats?.speedMax||0)-(a.stats?.speedMax||0)));
}
function badgeHtml(s){const b=s.stats?.badges||[];return `${b.includes('recommended')?'<span class="smm-badge best">★ Recomendado</span>':''}${b.includes('best')?'<span class="smm-badge best">★ Mejor opción</span>':''}${b.includes('cheapest')?'<span class="smm-badge cheap">🪙 Más barato</span>':''}${b.includes('fastest')?'<span class="smm-badge fast">⚡ Más rápido</span>':''}${b.includes('value')?'<span class="smm-badge value">⚖ Barato y veloz</span>':''}`;}
function statsHtml(s){const x=s.stats||{};const st=stabilityOf(s);return `<div class="smm-stats"><span>⚡ ${esc(x.speedLabel&&!/según panel/.test(x.speedLabel)?x.speedLabel:'Velocidad no indicada')}</span><span>◷ ${esc(x.startLabel&&!/según panel/.test(x.startLabel)?x.startLabel:'Inicio no indicado')}</span><span>♻ ${esc(guaranteeOf(s))}</span>${st?`<span>✓ ${esc(st)}</span>`:''}${x.score?`<span class="smm-score">Índice Krave ${x.score}/100${x.rank?` · #${x.rank} de ${x.groupTotal}`:''}</span>`:''}</div>`;}
function serviceLabel(s){const b=s.stats?.badges||[];const icons=(b.includes('recommended')||b.includes('best')?'★ ':'')+(b.includes('cheapest')?'🪙 ':'')+(b.includes('fastest')?'⚡ ':'')+(b.includes('value')?'⚖ ':'');const sp=s.stats?.speedLabel&&!/no indicada|según panel/.test(s.stats.speedLabel)?' · '+s.stats.speedLabel:'';return `${icons}${s.id} · ${shortName(s)}${sp} · ${guaranteeOf(s)} · ${s.salePricePer1000==null?'Precio a consultar':'🪙 '+coinsFmt(s.salePricePer1000)+' coins'}`;}
/* Tiempo medio REAL del panel cuando se conoce (la API no lo trae;
   12460 = 12 min según captura de Karmean 2026-12-23). Sin ese dato,
   el tiempo es un estimado por velocidad y se etiqueta como estimado. */
const PANEL_AVG_MINS={12460:12};
function panelAvgMins(s){return Number(s?.stats?.avgMins||PANEL_AVG_MINS[s?.id]||0)||null;}
function fmtMins(m){if(m<60)return Math.max(1,Math.round(m))+' min';if(m<2880)return (Math.round(m/6)/10).toLocaleString('es-MX')+' h';return (Math.round(m/144)/10).toLocaleString('es-MX')+' días';}
function serviceTimeLabel(s,qty){const avg=panelAvgMins(s);if(avg)return '◷ tiempo medio ~'+fmtMins(avg);const x=s?.stats||{};if(x.speedMax)return '◷ estimado ~'+fmtMins((x.startHours||0)*60+Number(qty||0)/x.speedMax*1440);return x.startLabel&&!/según panel/.test(x.startLabel)?'◷ '+x.startLabel:'◷ tiempo no indicado';}
function avgTime(s,qty){if(isOwnIgService(s)){const n=Math.max(1,state.ownSelected?.length||1),days=Math.ceil(Math.max(1,Number(qty||1))/(n*8));return days<=1?'Ritmo humano · hoy, sin saturar':'Ritmo humano · aprox. '+days+' días';}const avg=panelAvgMins(s);if(avg)return 'tiempo medio ~'+fmtMins(avg);const x=s.stats||{};if(!x.speedMax)return x.startLabel&&!/según panel/.test(x.startLabel)?x.startLabel:'No indicado';const hours=(Number(qty||0)/x.speedMax)*24+(x.startHours||0);if(hours<1)return 'estimado ~'+Math.max(1,Math.round(hours*60))+' minutos';if(hours<48)return 'estimado ~'+(Math.round(hours*10)/10).toLocaleString('es-MX')+' horas';return 'estimado ~'+(Math.round(hours/24*10)/10).toLocaleString('es-MX')+' días';}
function categoryOptions(){const net=(state.network||'').toLowerCase();const syn={instagram:['instagram','ig'],tiktok:['tiktok','tk'],youtube:['youtube','yt'],facebook:['facebook','fb'],x:['twitter','x -','(x)'],threads:['threads'],telegram:['telegram','tg'],spotify:['spotify'],linkedin:['linkedin'],kick:['kick']}[net];
 let cats=state.categories||[];if(syn)cats=cats.filter(c=>syn.some(k=>c.toLowerCase().includes(k)));if(state.category&&!cats.includes(state.category))cats=[state.category,...cats];
 return `<option value="">Todas las categorías</option>`+cats.map(c=>`<option value="${esc(c)}" ${c===state.category?'selected':''} title="${esc(categoryLabel(c))}">${esc(categoryLabel(c))}</option>`).join('');}
function optionTitle(s){
 if(isOwnIgService(s))return 'Comentarios · 📸 Cuentas propias · comentarios reales';
 const b=s.stats?.badges||[],desc=shortName(s);
 if(b.includes('recommended'))return '★ Recomendado · '+desc;
 if(b.includes('best'))return '★ Mejor opción · '+desc;
 if(b.includes('cheapest'))return '🪙 Más barato · '+desc;
 if(b.includes('fastest'))return '⚡ Más rápido · '+desc;
 if(b.includes('value'))return '⚖ Barato y veloz · '+desc;
 return desc;
}
/* Toda opción elegible dice código, tiempo, precio, mínimo, velocidad,
   inicio, reposición y cancelación. Sin dato real se dice "no indicado",
   nunca se inventa un tiempo. El recomendado solo viene preseleccionado:
   la persona puede tocar cualquier otra opción. */
function optionMetaLines(s){
 if(isOwnIgService(s))return ['código #'+s.id+' · ◷ ritmo humano · 🪙 '+coinsFmt(OWN_IG_PRICE_COINS)+' coins/comentario · mín. 1','⚡ ritmo humano · inicio en minutos · sin reposición · sin cancelación'];
 const x=s.stats||{},qty=defaultQty(s)||effectiveMin(s);
 const speed=x.speedLabel&&!/no indicada|según panel/.test(x.speedLabel)?x.speedLabel:'velocidad no indicada';
 const start=x.startLabel&&!/según panel/.test(x.startLabel)?x.startLabel:'inicio no indicado';
 return [
  typeLabel(s.network,s.type)+' · código #'+s.id+' · llegada '+serviceTimeLabel(s,qty).replace(/^◷ /,'')+' · '+(s.salePricePer1000==null?'precio a consultar':'🪙 '+coinsFmt(s.salePricePer1000)+' coins / 1,000')+' · mín. '+effectiveMin(s).toLocaleString('es-MX'),
  '⚡ '+speed+' · '+start+' · ♻ '+guaranteeOf(s)+' · '+(s.cancel?'cancelación disponible':'sin cancelación')
 ];
}
function optionMeta(s){return optionMetaLines(s).join(' · ');}
function optionMetaHtml(s){return optionMetaLines(s).map(l=>`<small>${esc(l)}</small>`).join('');}
function analysisHtml(a){
 if(!a)return '';
 if(!a.read)return '<small>🙈 No pude verificar la foto/video con visión, así que no generé comentarios inventados. Sube la foto 📷 o escribe abajo qué se ve 👇</small>';
 return `${a.image?`<img class="smm-analysis-img" src="${esc(a.image)}" alt="Foto del enlace" loading="lazy" onerror="this.remove()">`:''}<span><b>✅ Foto/video verificado con visión${a.seconds!=null?' en '+a.seconds+'s':''}</b>${a.detected?`<br><small>Vio: ${esc(a.detected)}</small>`:''}</span>`;
}
function ownAllocation(qty){
 const selected=(state.ownAccounts||[]).filter(a=>a.ready&&state.ownSelected.includes(a.id));
 const counts=new Map(selected.map(a=>[a.id,0]));
 for(let i=0;i<Math.max(0,Number(qty||0));i++){const a=selected[i%selected.length];if(a)counts.set(a.id,counts.get(a.id)+1);}
 return selected.map(a=>({id:a.id,username:a.username,count:counts.get(a.id)||0})).filter(x=>x.count>0);
}
function ownAllocationText(qty){
 const alloc=ownAllocation(qty);if(!alloc.length)return 'Selecciona al menos una cuenta activa.';
 const days=Math.ceil(Math.max(1,Number(qty||1))/(alloc.length*8));
 return alloc.map(x=>'@'+x.username+': '+x.count+' comentario'+(x.count===1?'':'s')).join(' · ')+' · ritmo humano, máx. 8/día por cuenta y 12-25 min entre comentarios'+(days>1?' · aprox. '+days+' días para no saturar':'');
}
async function loadOwnAccounts(){
 if(state.ownAccounts)return state.ownAccounts;
 try{const d=await api('own-ig-service-accounts',{},20000);state.ownAccounts=d.accounts||[];state.ownAccountsError='';
  const ready=state.ownAccounts.filter(a=>a.ready).map(a=>a.id);
  state.ownSelected=state.ownSelected.filter(id=>ready.includes(id));
  if(!state.ownSelected.length)state.ownSelected=ready;
 }catch(e){state.ownAccounts=[];state.ownAccountsError=e.message||'No se pudieron cargar las cuentas propias';}
 return state.ownAccounts;
}

/* ===== ✨ Combos Premium por red (lógica IG adaptada) =====
   Solo redes donde un mismo link recibe varias partes reales. Cada parte
   usa el servicio combo-fast del servidor. v252: cada parte cobra el
   mayor entre mitad y el piso rentable del servidor en todas las redes;
   Pequeño IG fijo de 5,000 coins y comentarios con visión. */
const COMBO_TYPES=[['likes','❤️ Me gusta'],['views','▶️ Vistas'],['comments','💬 Comentarios'],['saves','🔖 Guardados'],['shares','↗️ Compartidos'],['followers','👥 Seguidores']];
const COMBO_DEFS_FRONT={
 instagram:{sizes:[5000,10000,25000,50000],base:'me gusta base',ratios:{likes:1,views:20,comments:.01,saves:.15,shares:.10},linkLabel:'Link de la foto o video',placeholder:'https://www.instagram.com/p/… o /reel/…',ratioText:'vistas ×20 · guardados 15% · compartidos 10% · comentarios 1% (mín. 100) de los me gusta'},
 tiktok:{sizes:[5000,10000,25000,50000],base:'me gusta base',ratios:{views:20,likes:1,comments:.01,saves:.15,shares:.10},linkLabel:'Link del video de TikTok',placeholder:'https://www.tiktok.com/@usuario/video/…',ratioText:'vistas ×20 · guardados 15% · compartidos 10% · comentarios 1% (mín. 100) de los me gusta'},
 youtube:{sizes:[5000,10000,25000,50000],base:'me gusta base',ratios:{views:20,likes:1,comments:.01},linkLabel:'Link del video o Short de YouTube',placeholder:'https://www.youtube.com/watch?v=… o /shorts/…',ratioText:'vistas ×20 · comentarios 1% (mín. 100) de los me gusta. Suscriptores van aparte con link del canal'},
 facebook:{sizes:[5000,10000,25000,50000],base:'reacciones base',ratios:{views:20,likes:1,shares:.10},linkLabel:'Link del video, reel o publicación de Facebook',placeholder:'https://www.facebook.com/…/videos/… o /reel/…',ratioText:'vistas ×20 · compartidos 10% de las reacciones'},
 spotify:{sizes:[50000,100000,250000,500000],base:'reproducciones base',ratios:{views:1,saves:.02,followers:.05},linkLabel:'Link de Spotify (canción, álbum, artista o playlist)',placeholder:'https://open.spotify.com/track/…',ratioText:'guardados 2% en canción/álbum · seguidores 5% en artista/playlist (mín. 10,000)'},
 x:{sizes:[5000,10000,25000,50000],base:'me gusta base',ratios:{views:20,likes:1,comments:.01,shares:.10},linkLabel:'Link de la publicación de X',placeholder:'https://x.com/usuario/status/…',ratioText:'vistas ×20 · republicaciones 10% · comentarios 1% (mín. 100) de los me gusta'},
 telegram:{sizes:[5000,10000,25000,50000],base:'reacciones base',ratios:{views:10,likes:1,comments:.01,shares:.10},linkLabel:'Link de la publicación de Telegram',placeholder:'https://t.me/canal/123',ratioText:'vistas ×10 · reenvíos 10% · comentarios 1% (mín. 100) de las reacciones. Miembros van aparte con link del canal'},
 kwai:{sizes:[5000,10000,25000,50000],base:'me gusta base',ratios:{views:20,likes:1,comments:.01,saves:.15,shares:.10},linkLabel:'Link del video de Kwai',placeholder:'https://www.kwai.com/…',ratioText:'vistas ×20 · guardados 15% · compartidos 10% · comentarios 1% (mín. 100) de los me gusta'}
};
function comboNetwork(){const n=String(state.group||'').split('|')[0];return COMBO_DEFS_FRONT[n]?n:(state.network&&COMBO_DEFS_FRONT[state.network]?state.network:'instagram');}
function comboLinkValue(net){return (state.comboLinks&&state.comboLinks[net])||(net==='instagram'?state.comboLink:'')||'';}
function setComboLink(net,v){state.comboLinks={...(state.comboLinks||{}),[net]:v};if(net==='instagram')state.comboLink=v;}
function comboSizeValue(net){const d=COMBO_DEFS_FRONT[net];const v=Number((state.comboSizes||{})[net]||(net==='instagram'?state.comboBudget:0)||d.sizes[1]);return d.sizes.includes(v)?v:d.sizes[1];}
function setComboSize(net,v){state.comboSizes={...(state.comboSizes||{}),[net]:Number(v)};if(net==='instagram')state.comboBudget=Number(v);}
function comboIncludeValue(net){const d=COMBO_DEFS_FRONT[net];const saved=(state.comboIncludes||{})[net]||(net==='instagram'?state.comboInclude:null)||{};const out={};for(const t of Object.keys(d.ratios))out[t]=saved[t]!==false;return out;}
function setComboInclude(net,type,on){const cur=comboIncludeValue(net);cur[type]=!!on;state.comboIncludes={...(state.comboIncludes||{}),[net]:cur};if(net==='instagram')state.comboInclude={...state.comboInclude,...cur};}
function comboTypeLabel(net,type){
 if(net==='spotify'&&type==='views')return '🎧 Reproducciones';
 if(net==='spotify'&&type==='followers')return '👥 Seguidores';
 if(net==='telegram'&&type==='likes')return '❤️ Reacciones';
 if(net==='telegram'&&type==='shares')return '↗️ Reenvíos';
 if(net==='facebook'&&type==='likes')return '❤️ Reacciones';
 if(net==='x'&&type==='shares')return '🔁 Republicaciones';
 return (COMBO_TYPES.find(([t])=>t===type)||[type,type])[1];
}
function comboKind(link){const l=String(link||'');if(/instagram\.com\/(reel|tv)\//i.test(l))return'video';if(/instagram\.com\/p\//i.test(l))return'foto';if(/instagram\.com\/share\//i.test(l))return'foto/video';return'';}
function comboLinkOkFront(net,type,link){
 const l=String(link||'').trim();if(!l)return false;
 switch(net){
  case 'instagram':return !!comboKind(l);
  case 'tiktok':return /tiktok\.com\/(@[\w.-]+\/video\/|v\/|t\/)|vm\.tiktok\.com\/|vt\.tiktok\.com\//i.test(l);
  case 'youtube':return /youtube\.com\/(watch\?|shorts\/|live\/)|youtu\.be\//i.test(l);
  case 'facebook':return /facebook\.com\/(watch|reel|share|.*\/(posts|videos|photos)\/)|fb\.watch\//i.test(l);
  case 'spotify':{
    if(type==='saves')return /open\.spotify\.com\/(track|album)\//i.test(l);
    if(type==='followers')return /open\.spotify\.com\/(artist|playlist|user)\//i.test(l);
    return /open\.spotify\.com\/(track|album|artist|playlist)\//i.test(l);}
  case 'x':return /(x|twitter)\.com\/[^/]+\/status\//i.test(l);
  case 'telegram':return /t\.me\/[^/]+\/\d+/i.test(l);
  case 'kwai':return /kwai\.com\/|kw\.ai\//i.test(l);
  default:return false;
 }
}
function comboRecommended(net,type,kind,base){
 const opts=groupServices(net+'|'+type).filter(x=>x.enabled&&x.salePricePer1000>0&&!isOwnIgService(x));
 if(net==='instagram'){
  const badge=Number(base)===5000?(kind==='foto'?'combo-fast-small-photo':'combo-fast-small-video'):'combo-fast';
  return opts.find(x=>x.stats?.badges?.includes(badge))||opts.find(x=>x.stats?.badges?.includes('combo-fast'))||null;
 }
 return opts.find(x=>x.stats?.badges?.includes('combo-fast'))||null;
}
function comboPlan(){
 const net=comboNetwork(),def=COMBO_DEFS_FRONT[net],link=comboLinkValue(net);
 const kind=net==='instagram'?(comboKind(link)||'foto/video'):'video';
 const base=comboSizeValue(net);
 const include=comboIncludeValue(net);
 const fixedSmall=net==='instagram'&&base===5000;
 const fixedCoins=kind==='foto'?{likes:4700,comments:180,saves:90,shares:30}:{likes:2400,views:2300,comments:180,saves:90,shares:30};
 const rows=[],off=[];
 for(const type of Object.keys(def.ratios)){
  const label=comboTypeLabel(net,type);
  if(!include[type]){off.push({type,label,reason:'Apagado'});continue;}
  if(net==='instagram'&&type==='views'&&kind==='foto'){off.push({type,label,reason:'No aplica en foto',locked:true});continue;}
  if(link&&!comboLinkOkFront(net,type,link)){
   if(net==='spotify'&&(type==='saves'||type==='followers')){off.push({type,label,reason:type==='saves'?'Solo en canción/álbum':'Solo en artista/playlist',locked:true});continue;}
  }
  const svc=comboRecommended(net,type,kind,base);
  if(!svc){off.push({type,label,reason:'Sin opción rentable para el combo',locked:true});continue;}
  let qty=Math.round(base*def.ratios[type]);
  if(type==='comments')qty=Math.min(Math.max(qty,100),300);
  qty=Math.max(qty,NETWORK_MINIMUMS_FRONT[type]||1);
  qty=Math.max(effectiveMin(svc),Math.min(svc.max,qty));
  const full=orderTotal(svc,qty);
  const comboCoins=fixedSmall?fixedCoins[type]:Math.ceil(Number(svc.comboPricePer1000||svc.salePricePer1000||0)*qty/1000*10-1e-9)/10;
  rows.push({type,label,svc,qty,fullCoins:full,coins:comboCoins});
 }
 const fullTotal=Math.round(rows.reduce((a,r)=>a+r.fullCoins,0)*100)/100;
 const total=Math.round(rows.reduce((a,r)=>a+r.coins,0)*100)/100;
 return {net,def,kind,base,baseLikes:base,fixedSmall,rows,off,include,link,fullTotal,total,
  discountPct:fullTotal>total?Math.round((1-total/fullTotal)*100):0};
}
const NETWORK_MINIMUMS_FRONT={followers:10000,likes:5000,views:10000,comments:100,shares:1000,saves:1000};
function renderCombo(box,groups){
 const plan=comboPlan(),net=plan.net,def=plan.def,isIg=net==='instagram';
 const bal=state.wallet?Number(state.wallet.coins||0):null;
 const missing=(!state.admin&&bal!=null)?Math.max(0,Math.round((plan.total-bal)*100)/100):0;
 const networkGroups=groups.filter(g=>g.network===net);
 const title=isIg?'Servicio Premium Artista':'Combo Premium '+NET_ES[net];
 const linkOk=plan.link&&Object.keys(def.ratios).some(t=>comboLinkOkFront(net,t,plan.link));
 const sizeNames=['Pequeño','Mediano','Grande','Artista'];
 box.innerHTML=`<section class="smm-easy smm-one smm-clean" aria-label="${esc(title)}">
  <div class="smm-context"><span class="smm-context-logo"><svg aria-hidden="true"><use href="${NET_ICON[net]||''}"></use></svg></span>
  <span class="smm-context-main"><b>${esc(NET_ES[net]||net)}</b><small>${esc(title)} · todo junto con precio rentable</small></span>
  <button type="button" class="smm-change" id="smmChange">Redes</button></div>
  <label class="smm-field"><span>Servicio</span><select class="input" id="smmGroup" aria-label="Servicio de ${esc(NET_ES[net]||net)}">
   ${networkGroups.map(g=>`<option value="${esc(g.key)}" ${g.key===state.group?'selected':''}>${g.type==='combo'?'✨ '+esc(title)+' · todo junto':esc(typeLabel(g.network,g.type))+' · '+g.count.toLocaleString('es-MX')+' opciones'}</option>`).join('')}
  </select>${serviceHintHtml(networkGroups,net)}</label>${typeChipsHtml(networkGroups)}
  <div class="smm-combo-head"><b>✨ ${esc(title)}</b><small>Pega un solo link y KraveAI reparte proporcional con el servicio más rápido que deja buena ganancia en cada parte. ${plan.fixedSmall?'<b>Pequeño: precio fijo de 5,000 coins en foto o video.</b>':'<b>Precio combo rentable en coins'+(plan.discountPct?' (-'+plan.discountPct+'% en este tamaño)':'')+'.</b>'} Puedes apagar lo que no quieras. Cada parte queda como pedido en Pedidos, bajo guardia y rescate.</small></div>
  <label class="smm-field"><span>🔗 ${esc(def.linkLabel)}</span><input class="input" id="comboLink" type="url" inputmode="url" placeholder="${esc(def.placeholder)}" value="${esc(plan.link)}" autocomplete="off" autocapitalize="none" spellcheck="false">${kraveRecentLinksHtml('comboLink')}
  <small class="smm-custom-hint" id="comboKind">${plan.link?(linkOk?(isIg?`Detectado: <b>${plan.kind==='video'?'▶️ Video / reel':plan.kind==='foto'?'📷 Foto':'📷▶️ Foto/video (link de Compartir)'}</b>`:'✅ Link correcto de '+esc(NET_ES[net]||net)):'⚠️ Pega un link correcto de '+esc(NET_ES[net]||net)+' como el ejemplo'):'Pega el link y el combo se adapta solo.'}</small></label>
  ${isIg?`<div class="smm-analysis" id="comboAnalysis">${state.comboAnalysis?analysisHtml(state.comboAnalysis):'<small>👀 Los comentarios se generan de la foto al pegar el link.</small>'}</div>`:''}
  <label class="smm-field"><span>Tamaño del combo</span><select class="input" id="comboBudget">
   ${def.sizes.map((sz,i)=>`<option value="${sz}" ${plan.base===sz?'selected':''}>${sizeNames[i]} · ${sz.toLocaleString('es-MX')} ${esc(def.base)}${isIg&&sz===5000?' · 5,000 coins fijos':''}</option>`).join('')}</select>
  <small class="smm-custom-hint">Reparto proporcional natural: ${esc(def.ratioText)} (con mínimos de cada servicio). Total combo ${plan.fixedSmall?'<b>precio fijo</b>':plan.discountPct?'<b>-'+plan.discountPct+'%</b>':'<b>precio rentable</b>'}: ${plan.fullTotal>plan.total?'<s>🪙 '+coinsFmt(plan.fullTotal)+' coins</s> → ':''}<b>🪙 ${coinsFmt(plan.total)} coins</b></small></label>
  <div class="smm-combo-rows">${plan.rows.map(r=>`<label class="smm-combo-row"><input type="checkbox" data-combo-type="${r.type}" checked><span><b>${r.label}</b><small>⚡ El más rápido rentable · código #${r.svc.id} · ${esc(serviceTimeLabel(r.svc,r.qty))}${r.svc.stats?.speedLabel&&!/no indicada|según panel/.test(r.svc.stats.speedLabel)?' · ⚡ '+esc(r.svc.stats.speedLabel):' · ⚡ velocidad no indicada'} · mín. ${effectiveMin(r.svc).toLocaleString('es-MX')} · ♻ ${esc(guaranteeOf(r.svc))} · ${r.svc.cancel?'cancelación disponible':'sin cancelación'}</small></span><span class="smm-combo-num"><b>${r.qty.toLocaleString('es-MX')}</b><small>${r.fullCoins>r.coins?'<s>🪙 '+coinsFmt(r.fullCoins)+'</s> → ':''}🪙 ${coinsFmt(r.coins)} coins</small></span></label>`).join('')||'<p class="muted">Activa al menos un servicio.</p>'}
  ${plan.off.map(r=>`<label class="smm-combo-row is-off"><input type="checkbox" data-combo-type="${r.type}" ${r.locked?'disabled':''}><span><b>${r.label}</b><small>${esc(r.reason)}</small></span></label>`).join('')}</div>
  ${isIg&&plan.include.comments?`<label class="smm-field smm-custom-comments"><span>Comentarios del Servicio Premium Artista (puedes editarlos)</span><textarea class="input" id="comboComments" rows="6" maxlength="50000" placeholder="Se generan al pegar el link, uno por línea">${esc(state.comboComments)}</textarea><small class="smm-custom-hint" id="comboCommentsHint"></small></label>
  <button type="button" class="btn smm-generate-comments" id="comboOtherComments">✨ Otros comentarios</button>`:''}
  ${!state.admin?`<div class="smm-wallet-strip"><span>🪙 <b>${state.wallet?coinsFmt(state.wallet.coins)+' coins':'Mis coins'}</b><small>${bal==null?'Verificando saldo…':missing>0?'Te faltan '+coinsFmt(missing)+' coins para el combo':'Saldo después: '+coinsFmt(bal-plan.total)+' coins'}</small></span><button type="button" id="smmWalletBtn">Recargar</button></div>`:''}
  <button type="button" class="btn primary smm-send${missing>0?' is-blocked':''}" id="comboOrder" ${state.comboSending?'disabled':''}>${missing>0?'Coins insuficientes · faltan '+coinsFmt(missing):state.admin?'Enviar combo ahora · 🪙 '+coinsFmt(plan.total)+' coins':(plan.fixedSmall?'Pagar combo precio fijo · 🪙 ':'Pagar combo rentable · 🪙 ')+coinsFmt(plan.total)+' coins y enviar todo'}</button>
  <div class="smm-pay"></div></section>`;
 const groupEl=document.getElementById('smmGroup');bindTypeChips(box);
 groupEl.onchange=e=>{state.group=e.target.value;state.expanded=false;const opts=groupServices(state.group);const best=opts.find(x=>x.stats?.badges?.includes('recommended'))||opts[0];state.selected=best?.id??null;state.quantity=defaultQty(best);render();};
 document.getElementById('smmChange').onclick=()=>{if(typeof showView==='function')showView('home');};
 const wb=document.getElementById('smmWalletBtn');if(wb)wb.onclick=()=>openWallet();
 if(!state.admin&&state.user&&!state.wallet)loadWallet().then(d=>{if(d&&state.group===net+'|combo')render();});
 let analyzeTimer=null;
 const linkEl=document.getElementById('comboLink');
 linkEl.oninput=e=>{setComboLink(net,e.target.value.trim());if(isIg)state.comboAnalysis=null;clearTimeout(analyzeTimer);
   const k=document.getElementById('comboKind');
   if(isIg){const kind=comboKind(comboLinkValue(net));
     if(k)k.innerHTML=kind?`Detectado: <b>${kind==='video'?'▶️ Video / reel':kind==='foto'?'📷 Foto':'📷▶️ Foto/video (link de Compartir)'}</b> · analizando…`:'⚠️ Pega un link de Instagram /p/, /reel/ o /share/';
     analyzeTimer=setTimeout(async()=>{
       if(!comboKind(comboLinkValue(net))){render();return;}
       const commentsRow=comboPlan().rows.find(r=>r.type==='comments');
       const count=commentsRow?commentsRow.qty:100;
       try{const d=await api('analyze-link',{link:comboLinkValue(net),name:'',context:'',count,seed:Date.now()},25000);
         state.comboAnalysis=d;if(d.comments?.length)state.comboComments=d.comments.slice(0,count).join('\n');
       }catch(err){state.comboAnalysis={read:false};}
       if(state.group==='instagram|combo')render();
     },700);
   }else{
     analyzeTimer=setTimeout(()=>{if(state.group===net+'|combo')render();},500);
   }};
 const budgetEl=document.getElementById('comboBudget');
 budgetEl.onchange=e=>{setComboSize(net,Number(e.target.value||def.sizes[1]));if(isIg)state.comboComments='';render();};
 box.querySelectorAll('[data-combo-type]').forEach(cb=>cb.onchange=()=>{setComboInclude(net,cb.dataset.comboType,cb.checked);render();});
 const commentsEl=document.getElementById('comboComments');
 const comboHint=()=>{const hint=document.getElementById('comboCommentsHint');if(!hint)return;const lines=customCommentLines(state.comboComments),dup=lines.length-new Set(lines.map(commentCoreKey)).size;hint.textContent=lines.length?`${lines.length.toLocaleString('es-MX')} comentarios${dup?' · ⚠️ '+dup+' repetido'+(dup===1?'':'s')+' (se arreglan solos al pagar)':' · ninguno repetido ✅'}`:'Pega el link y se generan solos.';};
 if(commentsEl)commentsEl.oninput=e=>{state.comboComments=e.target.value;comboHint();};
 comboHint();
 const otherBtn=document.getElementById('comboOtherComments');
 if(otherBtn)otherBtn.onclick=async()=>{
  const row=comboPlan().rows.find(r=>r.type==='comments');
  const count=row?row.qty:(customCommentLines(state.comboComments).length||100);
  const previous=customCommentLines(state.comboComments);
  otherBtn.disabled=true;otherBtn.textContent='⏳ Generando otros comentarios…';
  try{
   let fresh=[];
   if(comboKind(comboLinkValue('instagram'))){
     try{const d=await api('analyze-link',{link:comboLinkValue('instagram'),name:'',context:'',count,seed:Date.now(),exclude:previous},25000);state.comboAnalysis=d;if(d.read)fresh=ensureUniqueComments(d.comments||[],count,d,previous);}catch(e){}
   }
   if(fresh.length){state.comboComments=fresh.join('\n');if(commentsEl)commentsEl.value=state.comboComments;comboHint();showToast('✨ Otros comentarios listos, ninguno repetido');}
   else showToast('❌ No pude verificar la foto/video; no generé comentarios inventados');
  }finally{otherBtn.disabled=false;otherBtn.textContent='✨ Otros comentarios';}
 };
 const payBox=box.querySelector('.smm-pay');
 const showPay=html=>{payBox.innerHTML=html;requestAnimationFrame(()=>payBox.scrollIntoView({behavior:'smooth',block:'center'}));};
 const orderBtn=document.getElementById('comboOrder');
 orderBtn.onclick=async()=>{
  if(state.comboSending)return;
  const plan2=comboPlan();const link2=comboLinkValue(net);
  if(!plan2.rows.length||!plan2.rows.every(r=>comboLinkOkFront(net,r.type,link2))){showPay(`<div class="smm-payment smm-error"><b>❌ Falta el link correcto</b><p>Pega ${esc(def.linkLabel.toLowerCase())}. No se descontó nada.</p></div>`);linkEl.focus();return;}
  const commentsRow=isIg?plan2.rows.find(r=>r.type==='comments'):null;
  let commentLines=customCommentLines(state.comboComments);
  if(commentsRow){
    if((!commentLines.length||!state.comboAnalysis?.read)&&comboKind(link2)){
      showPay('<div class="smm-payment"><b>⏳ Verificando foto/video antes de comentar…</b></div>');
      try{const d=await api('analyze-link',{link:link2,name:'',context:'',count:commentsRow.qty,seed:Date.now(),exclude:commentLines},25000);
        state.comboAnalysis=d;if(d.read&&!commentLines.length)commentLines=d.comments||[];
      }catch(e){}
    }
    if(!state.comboAnalysis?.read){showPay('<div class="smm-payment smm-error"><b>❌ No pude verificar la foto/video</b><p>No envié comentarios inventados ni desconté nada. Apaga Comentarios, sube la foto en Comentarios personalizados o prueba otro link.</p></div>');return;}
    commentLines=ensureUniqueComments(commentLines,commentsRow.qty,state.comboAnalysis||{});
    state.comboComments=commentLines.join('\n');
    if(commentsEl)commentsEl.value=state.comboComments;
    comboHint();
    if(commentLines.length!==commentsRow.qty){showPay(`<div class="smm-payment smm-error"><b>❌ Faltan comentarios</b><p>El combo pide ${commentsRow.qty} comentarios únicos y hay ${commentLines.length}. Toca ✨ Otros comentarios o apaga Comentarios. No se descontó nada.</p></div>`);return;}
  }
  if(!state.admin&&!state.user){showPay('<div class="smm-payment smm-error"><b>❌ Inicia sesión</b><p>No se descontó nada.</p></div>');return;}
  const originalOrderLabel=orderBtn.textContent;
  state.comboSending=true;orderBtn.disabled=true;orderBtn.textContent=state.admin?'⏳ Preparando combo…':'⏳ Verificando saldo…';
  showPay(`<div class="smm-payment"><b>${state.admin?'⏳ Preparando combo…':'⏳ Verificando tu saldo…'}</b><p class="muted">Un momento, no cierres la app.</p></div>`);
  try{
   if(!state.admin){
     const fresh=await loadWallet();const bal2=fresh?Number(state.wallet?.coins||0):null;
     if(bal2==null){showPay('<div class="smm-payment smm-error"><b>❌ No se pudo verificar tu saldo</b><p>No se creó ningún pedido.</p></div>');return;}
     if(plan2.total>bal2){const miss=Math.round((plan2.total-bal2)*100)/100;
       showPay(`<div class="smm-payment smm-error"><b>🪙 Coins insuficientes</b><p>El combo cuesta <b>${coinsFmt(plan2.total)} coins</b>, tienes <b>${coinsFmt(bal2)}</b> y te faltan <b>${coinsFmt(miss)}</b>. No se envió nada.</p><button class="btn primary" type="button" id="comboRecharge">Recargar coins</button></div>`);
       document.getElementById('comboRecharge').onclick=()=>openWallet(Math.ceil(miss));return;}
   }
   const ok=await new Promise(resolve=>{
     showPay(`<div class="smm-payment" role="alertdialog"><b>${state.admin?'¿Enviar el combo ahora?':'¿Pagar '+coinsFmt(plan2.total)+' coins y enviar todo?'}</b>
     <p>${plan2.fixedSmall?'Pequeño precio fijo (foto o video):':'Combo precio rentable'+(plan2.discountPct?' (-'+plan2.discountPct+'%)':'')+':'} ${plan2.fullTotal>plan2.total?'<s>🪙 '+coinsFmt(plan2.fullTotal)+' coins</s> → ':''} <b>🪙 ${coinsFmt(plan2.total)} coins</b><br>${plan2.rows.map(r=>`${r.label} · código #${r.svc.id} · ${esc(serviceTimeLabel(r.svc,r.qty))}: <b>${r.qty.toLocaleString('es-MX')}</b> · 🪙 ${coinsFmt(r.coins)}`).join('<br>')}<br>Link: ${esc(link2)}${state.admin?'':`<br>Saldo: <b>${coinsFmt(state.wallet?.coins)} coins</b> → después: <b>${coinsFmt(Number(state.wallet?.coins||0)-plan2.total)} coins</b>`}</p>
     <div class="smm-confirm-row"><button class="btn" type="button" id="comboNo">No, cancelar</button><button class="btn primary" type="button" id="comboYes">${state.admin?'Sí, enviar todo':'Sí, pagar y enviar todo'}</button></div></div>`);
     document.getElementById('comboYes').onclick=()=>resolve(true);
     document.getElementById('comboNo').onclick=()=>resolve(false);
   });
   if(!ok){showPay('<div class="smm-payment"><b>Cancelado</b><p>No se envió nada ni se descontó ningún coin.</p></div>');return;}
   /* Guardia de reserva: aparta el costo total del combo antes de la
      primera parte; si no alcanza, no se envía ni se descuenta nada. */
   let reserveHoldId=null;
   try{const hold=await api('reserve-hold',{parts:plan2.rows.map(r=>({service:r.svc.id,quantity:r.qty})),network:net,comboSize:plan2.base},20000);reserveHoldId=hold.holdId;}
   catch(err){showPay(`<div class="smm-payment smm-error"><b>⏸️ Servicio en pausa temporal</b><p>${esc(err?.message||'Inténtalo más tarde.')} No se envió ninguna parte del combo.</p></div>`);return;}
   const sent=[],failed=[];
   for(const r of plan2.rows){
     showPay(`<div class="smm-payment"><b>⏳ Enviando ${esc(r.label)}… (${sent.length+failed.length+1}/${plan2.rows.length})</b><p class="muted">No cierres la app…</p></div>`);
     try{
       const requestId=(crypto.randomUUID?crypto.randomUUID():'combo-'+Date.now()+'-'+r.type);
       kraveSaveLink(link2);const d=await api('add',{service:r.svc.id,link:link2,quantity:r.qty,combo:true,comboSize:plan2.base,reserveHoldId,...(isIg&&r.type==='comments'?{comments:commentLines.join('\n')}:{}),requestId},35000);
       if(d.record?.status==='send_failed')throw new Error('No se envió'+(d.record.coinsRefunded?' · coins regresados':''));
       if(d.wallet){state.wallet=d.wallet;if(window.kraveUpdateCoinMeter)window.kraveUpdateCoinMeter(d.wallet);}
       sent.push({...r,order:d.order});
     }catch(err){failed.push({...r,error:err.message});}
   }
   await loadWallet();
   showPay(`<div class="smm-payment ${failed.length?'smm-error':'smm-sent'}"><b>${failed.length?'⚠️ Combo enviado en parte':'✅ Combo enviado completo'}</b>
   <p>${sent.map(r=>`${r.label}: <b>${r.qty.toLocaleString('es-MX')}</b> · Pedido #${esc(r.order)}`).join('<br>')}${failed.length?'<br>'+failed.map(r=>`❌ ${r.label}: ${esc(r.error)}`).join('<br>'):''}${state.admin?'':`<br>Saldo: <b>${coinsFmt(state.wallet?.coins)} coins</b>.`}<br><small>Seguimiento real en Pedidos: número, inicio, entregado, faltan, hora de envío y última consulta. Avisos solo a tu cuenta.</small></p>
   <button class="btn primary" type="button" id="comboOrders">Ver en Pedidos</button></div>`);
   document.getElementById('comboOrders').onclick=()=>openOrders();
   if(sent.length&&window.kraveCelebrarKravion)window.kraveCelebrarKravion('order',failed.length?'Pedido enviado en parte':'Pedido enviado','Kravion ya lo está cuidando ✦');
   showToast(failed.length?'⚠️ Combo parcial: revisa Pedidos':'✅ Combo enviado completo');
  }catch(err){showPay(`<div class="smm-payment smm-error"><b>❌ No se pudo completar el combo</b><p>${esc(err?.message||'Inténtalo otra vez.')} Revisa Pedidos antes de reintentar para no duplicar.</p></div>`);}
  finally{state.comboSending=false;if(orderBtn.isConnected){orderBtn.disabled=false;orderBtn.textContent=originalOrderLabel;}}
 };
}

/* v270: estado Free Fire EN VIVO. Antes se pedía una sola vez por
   sesión: si Karmean abría la tarjeta antes de conectar la llave,
   quedaba "Activándose" para siempre aunque el pool ya estuviera
   activo. Ahora se refresca al abrir la tarjeta (máx. cada 8 s),
   al volver a la pestaña y al tocar pedir si dice activándose. */
async function loadFreeFireInfo(force){
 const key=(state.admin?'admin':'user')+':'+(state.admin||state.user||'');
 if(state.ffInfoLoading)return state.ffInfo;
 if(!force&&state.ffInfoKey===key&&state.ffInfo&&Date.now()-(state.ffInfoAt||0)<8000)return state.ffInfo;
 state.ffInfoKey=key;state.ffInfoLoading=true;
 try{const d=await api('freefire-info',{},15000);state.ffInfo=d;state.ffInfoAt=Date.now();if(state.group==='freefire|likes')render();return d;}
 catch(e){state.ffInfoAt=Date.now();return state.ffInfo;}
 finally{state.ffInfoLoading=false;}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state.group==='freefire|likes')loadFreeFireInfo(true);});
function renderFreeFire(box){
 const groups=serviceGroups().filter(g=>g.type==='combo'||!state.q||groupServices(g.key).length);
 const networkGroups=state.network?groups.filter(g=>g.network===state.network):groups;
 const inNetwork=state.network==='freefire';
 const info=state.ffInfo;
 const packages=(info?.packages?.length?info.packages:FF_PACKAGES_FALLBACK);
 if(!packages.some(x=>x.id===state.ffPackage))state.ffPackage=packages[0].id;
 const pkg=packages.find(x=>x.id===state.ffPackage)||packages[0];
 const balanceCoins=state.wallet?Number(state.wallet.coins||0):null;
 const missingCoins=(!state.admin&&balanceCoins!=null)?Math.max(0,pkg.coins-balanceCoins):0;
 const uidOk=/^\d{5,24}$/.test(String(state.ffUid||'').trim());
 const regionLabel=(FF_REGIONS.find(x=>x[0]===state.ffRegion)||[])[1]||state.ffRegion;
 const activating=info?!info.active:null;
 box.innerHTML=`<section class="smm-easy smm-one smm-clean" aria-label="Likes de Free Fire">
  ${inNetwork?`<div class="smm-context">
    <span class="smm-context-logo"><svg aria-hidden="true"><use href="#freefire"></use></svg></span>
    <span class="smm-context-main"><b>Free Fire</b><small>Likes para tu perfil · solo UID</small></span>
    <button type="button" class="smm-change" id="smmChange">Redes</button>
  </div>`:`<label class="smm-search"><span>⌕</span><input id="smmQ" placeholder="Buscar servicio" value="${esc(state.q)}" autocomplete="off"></label>`}
  <label class="smm-field"><span>Servicio</span>
   <select class="input" id="smmGroup" aria-label="Servicio">
    ${(inNetwork?networkGroups:groups).map(g=>`<option value="${esc(g.key)}" ${g.key===state.group?'selected':''}>${g.type==='combo'?'✨ Combo Premium · todo junto':esc(inNetwork?typeLabel(g.network,g.type):g.label)}</option>`).join('')}
   </select><small class="smm-service-hint">👆 Toca el menú para elegir otro servicio.</small>
  </label>
  <div class="ff-hero">
    <span class="ff-hero-logo"><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQUAAAAmCAYAAADN2Y69AAAJ/ElEQVR4nO2dcYgdxR3HP+uVJwcHJ1ciF65ErhiutKS0JCiRlJPIKxGhpcUQSSmktFQsFaXQ0mBQGgoVpZKSIrREKpaKUlEqhB4uhoihAakgDQaDoaFHjgQOQw8OD44e2z9+M+6+fbM7s+/tzO5d3gce93Z33szvduZ9d34zv5kXJUnCiBE3GY8QRzN0k2NNG9JGopEojLiJeIw4OqHer9NNbm3SmLbyuaYNGDEiCHH0b2A2c6bTlClt55amDRgxomZm+87EUWI8D+OWvGzXtyQjURix1bjScxRH10rSrpVcmwS21WHQZmPkPozYusTRR8D0gJ9eUa+bjlFPYcRW5TAw17QRm5E2i8JN6c+NMDLlkGZfz1Ec/aU0dTf5whD2bGlcRCFp6HUqZ8fJAGUW+Z9N3YP8fPG1lthRxlUPZX/ikObdjA1fc7BzKXc8ZkgT4r6aHn7Tgco2vQ7YROEuy3VfrAPfyxwfAn4aoNxp4OcBynElyh0P6h8PS96OMma8WVHOns/exZGtDpcN5zZyx1WEcBg+NZx7K1DZeY4DCzZRKO+C+SMfVPJKwLKfyR1/K2DZWbY3VG6eKoLQFA8B73921E0u0E3uKUzdTY5a8vukHrOc+WHueFfg8gEWgKfA7j7c6d+WPvKNMJRiFxFSkDTbgeu5c030YI5XTP9XL1aUsx14NXfuacpdiBdLrp3CbQyjTrI9cpMb45sbwP36oCzM+U7g4xAWZWiLIGTtCG3Ds8AvDOdD23EJ+FLFz4S28SnMwvUkcfSrwk91k6Lezz56xyZCsRO4rN6/DewPXH7P/SiLU/itZ0Py5Bvg3wKXr/lRQ+UCvIZZEJqgqiCE5jxmQThLHA0yrjFJM4IAqSBAw4IA5e5DSF/6OeTJpPk4cPlZXsi8/03gsg8WnG+8oTgQur5MYwa7iaMzlLm95rGGSeC/9Zi1qTA+AMvcB9eu4O+BRUsaPe2yjozy6r/69cdc+n+pfKfV9SnEx+4AE0ikWUfle8PBxmngZw7pYDDX4Ri9/w+Ib6hf65bPryH/bxGf4ha3cQ54U5Wn/eLVzPWxgr+LiA++ghpsGoBXkFkiG68hg1rbkLpcUrZmR/+z97ED7EXGDY6oc9+0lLGfOHrbeMXsOuwDTgCnkXtwF/Ay8CDSvm7Q22aht37H1PlV9dqBDB669Fhupbd9uLS5JeDPyq5tpLMpRfW7QhrSPYbU9XH6p2WBYlEYA/5nMSzGXjltw+WGVxWFEKPzbbGjjPbYKAugTGzQTUKG9le9Jy8B36+Q3gtF7kM+cMjEZhOEJxzSZH3UrkP6cwPaMsIP08TR64VXu8njJZ/dUbs11bEJQhCKegquXZifIF2XNaQrOKmurSDdKN0tWkW6UlPIKrYdSFz6ecQt2KXOXzSUs1+VpfOaVPlMqON19couYNG26DXz87iJQlaF/4NbQ/mGKndclavLXCXtts0A7yH/5zwiJoeBRx3yd50Fegipi2VVtr4HU8q2S6TBTwuIO/U7pMv/skP+Zbj0LAG+jdyfNVJ38AKyrHkN6YKPK5snVb4dpIu8pI6XkHq5rmzX9/AQcXSKtF30I6HNxi5zNpXKP0bq65KySbuu2o1bQ+7zGnLPtb1fRur7pKUckAHGnZljl+/d3YjbsKHsHEfav253F5SdM4hbOIXU+2PIGMIVWwHDiIIPInp9pNB2hJyKXATucEiX3xykbtbpDxarSlPt5VVEDFGCkA8C6qWb3I2IcxEfEXYR1XeBN9T77wDFvZx6+ArmB28PJlF4BHjeh0UWvkivirkOXNVFPj7AZ0NfBm53TOv7C1eHj9qEKBSJ6nThHgrF8QkAPwb+UINdVQj5EHKuZ9OYQhOCcJxeQXidsIIAvYLwgOeyXAXBN3UIQhMhuWAWhAdLBOFpS36hBSEke+xJUtqwycpFeqfB9iNdqSbxueajyhfxSW9W1DeK7dPGIvptL55x0JR1m5vo6WRjUnyGNj9Ldl2IAyb3oUk/vonyQXoqWWHyZUPVL6IvO+7AHlviiu8xjzyDCEKZ69CGUPrD+HsQVRb/vPtQPlBTL8u0UxB8cb89SRAOUp8gQFhBSKfB4+gt4AknQZD0HxJHR+h1d67WaVwF8u3ehyAsGspxIu8+hBxP2Jk7bkIQTE9MH93he4F3Kn7GxxbkC0hE4WbkYWSaUDNOHP26wueX6CZ/Am5Txy8Rfu+HdLbEPy4zW0by7oPLF/NeZC60g8wVzyLz8bPqnI4buI7Mp+qw5EPITdmLzP3mw5OfQQb7plSa80i46XvIXOySymtDXTeHsfZzO+n88hr2eVqXe7CCPPnPZ86NI3PV46Qhry4h2EU8j8wE2TiKxBmskc5fg/ipOkZhL+JXXjZlMAQnkPnvMn6ACFGH3rn+MWWzbi/6vU4zQeprr9Jfb7OkMS+6bUzSL/K7kPb6AHJvFtT5OSS8+QUk7FfHRGyQxtmsquMOMvg9b/lfIY3F0KHcGGzP49LmjiJLwidJv1P6vQ73n0Hq2LSJjDNZUZgHzlrSh+pquzCHzCvb8OHHj0KbhTbZqEXfJy7/76OUr2PJ47Ku5evABxXyHIqsKFzF3p1quhHmcamkDdxnWWaw+5muQUfD0qYvXBE2Gy8AX/VY/m7lQhwouL5MN9lDfWMoh3DbdKdKvbSunrOi0DrjHHGx+yBuvvRJ3PaCvIK4DhtId20i89Kqr8Oudbiz7t5uQ7qqOkS2o44fzuS/C1kpamOdtGuuy9GrInV5E+qcDjG/rN5PqXKztncQF85lCusA8HdLGtf7Pji2gcbygKVBcJltqfIgch1LexM4QxruP4fU4UX1fg6p20Xk4baKuBFzpOHjS0jI8wriyp8xFVRFFHyr/qC8S357bzMujaPJrd/uIR2juEZzm7RmdwEq4x/IWEUZ/h8i5aLwvuop1I3r2JttcHk38M+hrRmMc8i6nT6q/O7DffXYUjvGf8zAEZ9G1EB20LIpQQD3wUibIISgeMs1oEQQhv05uPyekCbOOqT55ZB2DMOxogu6p+CyEKSNroOmDl9vB7IysgnO0Cu6TfZYXOvZZuMN4PND2lJOeNchi0sdvYP0GIbJwxeF90b3FDb7z2u5KDeUV8LZGuwYlKxqh/h9iyJOO6ZzWVLuVxDsbbbu6dc8tzmkmcdtX45WoXsKNsUaZGffJnBR3qI19W1R7SbHE+rqJVTJa1B2EUfFg7HdpM5Q7iJc24zpXoxj/iGYELyBLNs2cgvwoUMmthVmbcG2FyI0F9rqSpPjCZuHsi3cBd+CAO7CZ9pItilBgBJBABEFl1DPF2sxxT+um4Xkw7lddsnxxQcNlp3lkj0J4LZU+vEh7HDlNMUrH/MbAfvE5QdzQv9+ylBESZLMYN+iasSINjJLGpeh4z1C9BDqQIfyt47/A/tOC/6IWPyhAAAAAElFTkSuQmCC" alt="Free Fire"></span>
    <div><b>Likes Free Fire<span class="ff-new">NUEVO</span></b>
    <p>Solo tu <b>UID</b>, sin contraseña. Llegan <b>220 por día</b> y la <b>cola inteligente</b> programa sola la siguiente tanda. Si pides otro paquete al mismo UID, espera su turno y empieza solo.</p></div>
  </div>
  ${activating===true?`<div class="ff-status is-activating">⏳ Servicio nuevo activándose: todavía no se cobra nada. En cuanto esté activo podrás pedir aquí mismo.</div>`
    :activating===false?`<div class="ff-status is-active">✅ Activo: elige paquete, escribe tu UID y confirma. Llegan 220 por día.</div>`
    :`<div class="ff-status is-activating">⏳ Verificando activación…</div>`}
  ${state.admin&&info?.admin?`<div class="ff-admin"><b>Admin · costo real para probar</b><br>${esc(info.admin.note)}${info.admin.providerBalance!=null?`<br>Saldo operativo: ${esc(info.admin.providerBalance)} ${esc(info.admin.providerCurrency||'')}`:''}${info.admin.queue?`<br><b>Cola inteligente:</b> ${info.admin.queue.lanes.length} UID(s) en fila · pools: ${info.admin.queue.pools.map(p=>esc(p.id)+(p.configured?' ✅':' ⏳ sin llave')+(p.exhaustedUntil&&Object.keys(p.exhaustedUntil).length?' · agotado '+esc(Object.entries(p.exhaustedUntil).map(([r,t])=>r+' hasta '+fmtDate(t)).join(', ')):'')).join(' · ')}${info.admin.queue.nextSends.length?`<br>Próximos envíos: ${info.admin.queue.nextSends.slice(0,5).map(x=>'UID '+esc(x.uid)+' ('+esc(x.region)+') '+esc(fmtDate(x.nextAt))).join(' · ')}`:'<br>Sin envíos programados.'}`:''}</div>`:''}
  <div class="smm-choice-head"><span>Elige tu paquete</span><small>220 likes por día</small></div>
  <div class="ff-packs" role="radiogroup" aria-label="Paquetes de likes Free Fire">
   ${packages.map(x=>`<button type="button" role="radio" aria-checked="${x.id===pkg.id}" class="ff-pack ${x.id===pkg.id?'active':''}" data-ff-pack="${esc(x.id)}">
     <span><b>${esc(x.label)}</b><small>${x.days===1?'Una entrega de hoy · 220 likes':'220 cada día por '+x.days+' días'}</small></span>
     <span><span class="ff-coins">🪙 ${coinsFmt(x.coins)} coins</span>${state.admin&&x.costUSD!=null?`<span class="ff-cost">costo $${Number(x.costUSD).toFixed(2)} USD ≈ $${Number(x.costMXN).toFixed(2)} MXN</span>`:''}</span>
   </button>`).join('')}
  </div>
  <label class="smm-field"><span>Tu UID de Free Fire</span>
   <input class="input" id="ffUid" inputmode="numeric" autocomplete="off" placeholder="Ej. 944116788" value="${esc(state.ffUid)}">
   <small class="smm-custom-hint">Solo números. Es el UID de tu perfil; nunca te pedimos contraseña.</small>
  </label>
  <label class="smm-field"><span>Región de tu cuenta</span>
   <select class="input" id="ffRegion" aria-label="Región de Free Fire">
    ${FF_REGIONS.map(([v,l])=>`<option value="${v}" ${v===state.ffRegion?'selected':''}>${esc(l)}</option>`).join('')}
   </select><small class="smm-custom-hint">Elige la región donde está creada tu cuenta. Si no coincide, no se entrega.</small>
  </label>
  <div class="smm-row2">
   <label class="smm-field"><span>Total</span><input class="input smm-charge" readonly value="🪙 ${coinsFmt(pkg.coins)} coins"></label>
   <label class="smm-field"><span>Entrega</span><input class="input" readonly value="${pkg.days===1?'220 hoy':'220/día · '+pkg.days+' días'}"></label>
  </div>
  ${!state.admin?`<div class="smm-wallet-strip"><span>🪙 <b>${state.wallet?coinsFmt(state.wallet.coins)+' coins':'Mis coins'}</b><small>${balanceCoins==null?'Verificando saldo…':missingCoins>0?'Te faltan '+coinsFmt(missingCoins)+' coins para este paquete':'Saldo después: '+coinsFmt(balanceCoins-pkg.coins)+' coins'}</small></span><button type="button" id="smmWalletBtn">Recargar</button></div>`:''}
  <div class="ff-summary" id="ffSummary">${uidOk?`Vas a pedir <b>${esc(pkg.label)}</b> para el UID <b>${esc(state.ffUid)}</b> (${esc(regionLabel)}) por <b>🪙 ${coinsFmt(pkg.coins)} coins</b>.`:`Escribe tu UID y revisa: <b>${esc(pkg.label)}</b> por <b>🪙 ${coinsFmt(pkg.coins)} coins</b>.`}</div>
  <label class="ff-confirm"><input type="checkbox" id="ffConfirm" ${state.ffConfirm?'checked':''}><span>Confirmo que el UID y la región son correctos. Entiendo que llegan 220 likes por día.</span></label>
  <button type="button" class="btn primary smm-send${(activating!==false||missingCoins>0||!uidOk||!state.ffConfirm)?' is-blocked':''}" id="ffOrder">${activating===true?'Activándose · aún no se cobra':activating===null?'Verificando…':missingCoins>0?'Coins insuficientes · faltan '+coinsFmt(missingCoins):state.admin?'Enviar pedido ahora':'Pagar con coins y enviar'}</button>
  <div class="smm-pay"></div>
 </section>`;
 const payBox=box.querySelector('.smm-pay');
 const showPay=html=>{payBox.innerHTML=html;requestAnimationFrame(()=>payBox.scrollIntoView({behavior:'smooth',block:'center'}));};
 loadFreeFireInfo();
 if(!state.admin&&!state.wallet)loadWallet().then(()=>{if(state.group==='freefire|likes')render();});
 const change=document.getElementById('smmChange');
 if(change)change.onclick=()=>{if(typeof showView==='function')showView('home');};
 const groupEl=document.getElementById('smmGroup');
 if(groupEl)groupEl.onchange=e=>{state.group=e.target.value;state.q='';state.expanded=false;const opts=groupServices(state.group);const best=opts.find(x=>x.stats?.badges?.includes('recommended'))||opts[0];state.selected=best?.id??null;state.quantity=defaultQty(best);render();};
 let t;const q=document.getElementById('smmQ');
 if(q)q.oninput=e=>{state.q=e.target.value;clearTimeout(t);t=setTimeout(()=>{
   const groups2=serviceGroups().filter(g=>groupServices(g.key).length);
   const exact=groups2.find(g=>fold(g.label).includes(fold(state.q)));
   if(exact)state.group=exact.key;else if(groups2.length&&!groups2.some(g=>g.key===state.group))state.group=groups2[0].key;
   render();const nq=document.getElementById('smmQ');if(nq){nq.focus();nq.setSelectionRange(nq.value.length,nq.value.length);}
 },300);};
 box.querySelectorAll('[data-ff-pack]').forEach(b=>b.onclick=()=>{state.ffPackage=b.dataset.ffPack;state.ffRequestId='';render();});
 const uidEl=document.getElementById('ffUid');
 uidEl.oninput=e=>{state.ffUid=e.target.value.replace(/[^\d]/g,'').slice(0,24);if(e.target.value!==state.ffUid)e.target.value=state.ffUid;state.ffRequestId='';
   const ok=/^\d{5,24}$/.test(state.ffUid);
   document.getElementById('ffSummary').innerHTML=ok?`Vas a pedir <b>${esc(pkg.label)}</b> para el UID <b>${esc(state.ffUid)}</b> (${esc(regionLabel)}) por <b>🪙 ${coinsFmt(pkg.coins)} coins</b>.`:`Escribe tu UID completo (solo números): <b>${esc(pkg.label)}</b> por <b>🪙 ${coinsFmt(pkg.coins)} coins</b>.`;
   const btn=document.getElementById('ffOrder');btn.classList.toggle('is-blocked',activating!==false||missingCoins>0||!ok||!state.ffConfirm);};
 document.getElementById('ffRegion').onchange=e=>{state.ffRegion=e.target.value;state.ffRequestId='';render();};
 document.getElementById('ffConfirm').onchange=e=>{state.ffConfirm=e.target.checked;
   const btn=document.getElementById('ffOrder');btn.classList.toggle('is-blocked',activating!==false||missingCoins>0||!/^\d{5,24}$/.test(state.ffUid)||!state.ffConfirm);};
 const walletBtn=document.getElementById('smmWalletBtn');
 if(walletBtn)walletBtn.onclick=()=>{if(window.openWallet)window.openWallet();};
 document.getElementById('ffOrder').onclick=async()=>{
   if(activating!==false){showPay('<div class="smm-payment"><b>⏳ Verificando activación en vivo…</b></div>');const fresh=await loadFreeFireInfo(true);if(fresh?.active){render();setTimeout(()=>document.getElementById('ffOrder')?.click(),60);}else showPay('<div class="smm-payment smm-error"><b>⏳ Free Fire se está activando</b><p>Todavía no se cobra nada. Inténtalo en un rato.</p></div>');return;}
   if(!/^\d{5,24}$/.test(state.ffUid)){showPay('<div class="smm-payment smm-error"><b>❌ Revisa tu UID</b><p>Solo números, de 5 a 24 dígitos. No se descontó nada.</p></div>');uidEl.focus();return;}
   if(!state.ffConfirm){showPay('<div class="smm-payment smm-error"><b>❌ Confirma UID y región</b><p>Marca la confirmación para enviar. No se descontó nada.</p></div>');return;}
   if(missingCoins>0){showPay(`<div class="smm-payment smm-error"><b>🪙 Coins insuficientes</b><p>Este paquete cuesta <b>${coinsFmt(pkg.coins)} coins</b> y te faltan <b>${coinsFmt(missingCoins)}</b>. No se envió nada.</p></div>`);return;}
   if(!state.admin&&!state.user){showPay('<div class="smm-payment smm-error"><b>❌ Inicia sesión</b><p>No se descontó nada.</p></div>');return;}
   if(!state.ffRequestId)state.ffRequestId='ff-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
   const btn=document.getElementById('ffOrder');btn.disabled=true;btn.textContent='Enviando…';
   try{
     const d=await api('freefire-add',{packageId:pkg.id,uid:state.ffUid,region:state.ffRegion,requestId:state.ffRequestId},45000);
     state.ffRequestId='';state.ffConfirm=false;
     if(d.wallet){state.wallet=d.wallet;if(window.kraveUpdateCoinMeter)window.kraveUpdateCoinMeter(d.wallet);}
     showPay(`<div class="smm-payment"><b>✅ Pedido Free Fire en cola inteligente</b><p>${esc(pkg.label)} · UID ${esc(state.ffUid)} (${esc(regionLabel)})${d.coinsCharged?' · 🪙 '+coinsFmt(d.coinsCharged)+' coins':''}.<br>${esc(d.message||'Quedó en cola y sale solo en su turno.')}${d.queue?.nextAt?'<br>Próxima tanda: <b>'+esc(fmtDate(d.queue.nextAt))+'</b>':''} Revisa el avance en Pedidos.</p></div>`);
     showToast('✅ Free Fire · pedido enviado');
     btn.disabled=false;btn.textContent=state.admin?'Enviar pedido ahora':'Pagar con coins y enviar';
     const chk=document.getElementById('ffConfirm');if(chk)chk.checked=false;
   }catch(e){
     /* Timeout = resultado desconocido: se conserva requestId para no duplicar. */
     if(!/Tardó demasiado/.test(e.message))state.ffRequestId='';
     if(e.data?.activating){state.ffInfoKey='';loadFreeFireInfo();}
     showPay(`<div class="smm-payment smm-error"><b>❌ No se envió</b><p>${esc(brandText(e.message))}</p></div>`);
     btn.disabled=false;btn.textContent=state.admin?'Enviar pedido ahora':'Pagar con coins y enviar';
   }
 };
}

function render(){
 const box=document.getElementById('smmResults');if(!box)return;
 if(state.group==='freefire|likes'){renderFreeFire(box);return;}
 const groups=serviceGroups().filter(g=>g.type==='combo'||!state.q||groupServices(g.key).length);
 if(state.group.endsWith('|combo')){const cnet=state.group.split('|')[0];if(!state.network||state.network===cnet){renderCombo(box,groups);return;}state.group=(groups.find(g=>g.network===state.network&&g.type==='combo')||groups.find(g=>g.network===state.network)||groups[0])?.key||'';}
 if(groups.length&&!groups.some(g=>g.key===state.group))state.group=groups[0].key;
 const options=groupServices(state.group);
 let s=options.find(x=>x.id===state.selected)||options.find(x=>x.stats?.badges?.includes('recommended'))||options.find(x=>x.stats?.badges?.includes('best'))||options[0];
 if(s)state.selected=s.id;
 const customComments=isCustomIgComments(s),ownService=isOwnIgService(s),commentLines=customComments?customCommentLines(state.customComments):[];
 const qty=customComments?(commentLines.length||Number(state.customCount||s.min)):(state.quantity??defaultQty(s)??'');
 const group=groups.find(g=>g.key===state.group);
 const totalCoins=s?orderTotal(s,qty):0,balanceCoins=state.wallet?Number(state.wallet.coins||0):null,missingCoins=(!state.admin&&balanceCoins!=null)?Math.max(0,Math.round((totalCoins-balanceCoins)*100)/100):0;
 const networkGroups=state.network?groups.filter(g=>g.network===state.network):groups;
 const inNetwork=!!(state.network&&group&&group.network===state.network);
 box.innerHTML=`<section class="smm-easy smm-one smm-clean" aria-label="Nuevo pedido">
  ${inNetwork?`<div class="smm-context">
    <span class="smm-context-logo"><svg aria-hidden="true"><use href="${NET_ICON[group.network]||''}"></use></svg></span>
    <span class="smm-context-main"><b>${esc(NET_ES[group.network]||group.network)}</b><small>${options.length.toLocaleString('es-MX')} opciones · recomendado preseleccionado</small></span>
    <button type="button" class="smm-change" id="smmChange">Redes</button>
  </div>
  <label class="smm-field"><span>Servicio</span>
   <select class="input" id="smmGroup" aria-label="Servicio de ${esc(NET_ES[group.network]||group.network)}">
    ${networkGroups.map(g=>`<option value="${esc(g.key)}" ${g.key===state.group?'selected':''}>${g.type==='combo'?(g.network==='instagram'?'✨ Servicio Premium Artista · todo junto':'✨ Combo Premium · todo junto'):esc(typeLabel(g.network,g.type))+' · '+g.count.toLocaleString('es-MX')+' opciones'}</option>`).join('')}
   </select>${serviceHintHtml(networkGroups,group.network)}
  </label>${typeChipsHtml(networkGroups)}`:`<label class="smm-search"><span>⌕</span><input id="smmQ" placeholder="Buscar servicio" value="${esc(state.q)}" autocomplete="off"></label>
  <label class="smm-field"><span>Servicio</span>
   <select class="input" id="smmGroup" aria-label="Servicio">
    ${groups.map(g=>`<option value="${esc(g.key)}" ${g.key===state.group?'selected':''}>${g.type==='combo'?(g.network==='instagram'?'✨ Servicio Premium Artista · todo junto':'✨ Combo Premium · todo junto'):esc(g.label)}</option>`).join('')||'<option value="">Sin resultados</option>'}
   </select><small class="smm-service-hint">👆 Toca el menú para elegir otro servicio de cualquier red.</small>
  </label>`}
  ${s?`<div class="smm-choice-head"><span>Opción elegida</span><small>${state.expanded?'Toca una opción':'Toca para ver todas'}</small></div>
  <button type="button" class="smm-selected" id="smmToggle" aria-expanded="${state.expanded}">
    <span class="smm-option-main"><b>${esc(optionTitle(s))}</b>${optionMetaHtml(s)}</span>
    <span class="smm-chevron">${state.expanded?'⌃':'⌄'}</span>
   </button>
   ${state.expanded?`<div class="smm-options" role="listbox" aria-label="Opciones de ${esc(group?.label||'servicio')}">
    <div class="smm-options-head">Arriba: recomendado · 📸 cuentas propias · barato · rápido</div>
    ${options.map(x=>`<button type="button" role="option" aria-selected="${x.id===s.id}" class="smm-option ${x.id===s.id?'active':''}" data-service="${x.id}">
      <span class="smm-option-main"><b>${esc(optionTitle(x))}</b>${optionMetaHtml(x)}</span>
      <span class="smm-check">${x.id===s.id?'✓':''}</span>
    </button>`).join('')}
   </div>`:''}
   <label class="smm-field"><span>Enlace · ${esc(NET_ES[s.network]||s.network)}</span><input class="input" id="smmLink" placeholder="${ownService?'Pega el enlace de Compartir, foto o reel':esc(linkHint(s))}" value="${esc(state.link)}"><small class="smm-custom-hint">${esc(linkHint(s))}. Si el link es de otra red, no se cobra.</small>${kraveRecentLinksHtml('smmLink')}</label>
   <div class="smm-row2">
   <label class="smm-field"><span>Cantidad${s.network==='whatsapp'?' · desde '+effectiveMin(s).toLocaleString('es-MX'):''}</span><input class="input" id="smmQty" type="number" inputmode="numeric" step="1" min="${effectiveMin(s)}" max="${s.max}" value="${qty}"></label>
   <label class="smm-field"><span>Cargo en coins</span><input class="input smm-charge" id="smmCharge" readonly value="${chargeText(s,qty)}"></label>
   </div>
   <div class="smm-meta"><span>◷ <b id="smmTime">${esc(avgTime(s,qty))}</b></span><span>${ownService?'🪙 '+coinsFmt(OWN_IG_PRICE_COINS)+' coins/comentario · 1 a '+OWN_IG_MAX_COMMENTS:'Mín. '+effectiveMin(s).toLocaleString('es-MX')+' · Máx. '+s.max.toLocaleString('es-MX')}</span></div>
   ${customComments?`<div class="smm-custom-generator">
     <div class="smm-analysis" id="smmAnalysis">${state.customAnalysis?analysisHtml(state.customAnalysis):'<small>👀 Pega el URL de la foto aquí abajo y la analizo sola…</small>'}</div>
     ${ownService?`<div class="smm-own-accounts" id="smmOwnAccounts">
       <b>📸 Cuentas propias activas</b>
       ${state.ownAccounts==null?'<small>Cargando cuentas activas…</small>':state.ownAccounts.length?state.ownAccounts.map(a=>`<label class="smm-own-account ${a.ready?'':'is-off'}"><input type="checkbox" data-own-account="${esc(a.id)}" ${a.ready&&state.ownSelected.includes(a.id)?'checked':''} ${a.ready?'':'disabled'}><span><b>@${esc(a.username)}</b><small>${a.ready?'🟢 ACTIVA · esperando orden':'⚪ '+esc(a.statusText||'No activa')}</small></span></label>`).join(''):'<small>🔴 No hay cuentas propias activas. Admin debe conectar una en Cuentas → Mis cuentas de Instagram.</small>'}
       ${state.ownAccountsError?`<small class="smm-own-error">❌ ${esc(state.ownAccountsError)}</small>`:''}
       <small id="smmOwnAllocation">${esc(ownAllocationText(qty))}</small>
      </div>`:''}
     <div class="smm-row2">
      <label class="smm-field"><span>¿Cuántos comentarios?</span><input class="input" id="smmCustomCount" type="number" inputmode="numeric" min="${s.min}" max="${Math.min(s.max,1000)}" step="1" value="${Number(state.customCount||s.min)}"></label>
      <button type="button" class="btn smm-generate-comments" id="smmGenerateComments">✨ Otros comentarios</button>
     </div>
     <div class="smm-photo-row"><label class="btn smm-photo-btn" for="smmPhotoUpload">📷 Subir foto</label><small>o pega el URL aquí abajo: leo la foto y genero los comentarios</small><input type="file" id="smmPhotoUpload" accept="image/*" hidden></div>
     <label class="smm-field"><span>🔗 Enlace de la foto o reel</span><input class="input" id="smmCustomLink" type="url" inputmode="url" placeholder="https://www.instagram.com/share/… o /p/…" value="${esc(state.link)}" autocomplete="off" autocapitalize="none" spellcheck="false"><small class="smm-custom-hint">Acepta el enlace de Compartir (/share/): KraveAI lo convierte solo al URL exacto /p/ o /reel/ y lo guarda junto a los comentarios.</small></label>
     <label class="smm-field smm-context-fallback" id="smmContextWrap" ${state.customAnalysis&&!state.customAnalysis.read?'':'hidden'}><span>¿Qué se ve en la foto?</span><input class="input" id="smmCustomContext" placeholder="Ej. vestido rojo · en la playa · cumpleaños" value="${esc(state.customContext)}" autocomplete="off"></label>
     <small class="smm-custom-hint" id="smmGenerateHint"></small>
    </div>
    <label class="smm-field smm-custom-comments"><span>Comentarios (puedes editarlos)</span><textarea class="input" id="smmCustomComments" rows="8" maxlength="50000" placeholder="Aquí aparecen los comentarios, uno por línea" autocomplete="off">${esc(state.customComments)}</textarea><small class="smm-custom-hint" id="smmCustomHint"></small></label>`:''}
    ${!state.admin?`<div class="smm-wallet-strip"><span>🪙 <b id="smmWalletBalance">${state.wallet?coinsFmt(state.wallet.coins)+' coins':'Mis coins'}</b><small id="smmWalletNote">${balanceCoins==null?'Verificando saldo…':missingCoins>0?'Te faltan '+coinsFmt(missingCoins)+' coins para este pedido':'Saldo después: '+coinsFmt(balanceCoins-totalCoins)+' coins'}</small></span><button type="button" id="smmWalletBtn">Recargar</button></div>`:''}
   ${state.admin&&ownService?`<div class="smm-own-admin-note">Admin · servicio propio: 🪙 ${coinsFmt(OWN_IG_PRICE_COINS)} coins por comentario · máximo ${OWN_IG_MAX_COMMENTS} por pedido · cola exacta con ritmo humano.</div>`:state.admin?`<details class="smm-admin-details"><summary>Admin · precio y pagos</summary><div class="smm-adminline">
     ${s.providerCostPer1000USD!=null?`<small>Automático: 🪙 ${coinsFmt(s.autoPriceCoinsPer1000??Number(s.autoPricePer1000||0)*COINS_PER_MXN)} coins · Mínimo seguro: 🪙 ${coinsFmt(s.minSafeCoinsPer1000??Number(s.minSafePricePer1000||0)*COINS_PER_MXN)} coins</small>`:''}
     <div class="smm-admin"><input class="input" id="smmSale" type="number" step="0.01" min="0" placeholder="Tu precio premium en coins / 1,000" value="${s.salePricePer1000??''}"><button class="btn" id="smmSave">Guardar</button><button class="btn" id="smmAuto" type="button">Automático</button></div>
     <small class="smm-price-note">${s.priceSource==='manual'?'Precio manual tuyo':'Precio automático premium en todas las redes · Seguidores/Suscriptores/Miembros 10,000 coins/1,000 · Me gusta 2,000 coins/1,000 · Vistas/Reproducciones 100 coins/1,000 · demás proporcional premium · margen mínimo 73.248%'}</small>
     <div class="smm-adminlinks"><button type="button" id="smmOrders">📦 Pedidos</button><button type="button" id="smmPayments">🧾 Pagos</button><button type="button" id="smmSync">Sincronizar</button></div>
   </div></details>`:''}
   <button type="button" class="btn primary smm-send${(!s.enabled||missingCoins>0)?' is-blocked':''}" id="smmOrder">${!s.enabled?'Precio a consultar':missingCoins>0?'Coins insuficientes · faltan '+coinsFmt(missingCoins):state.admin?'Enviar pedido ahora':'Pagar con coins y enviar'}</button>
   <div class="smm-pay"></div>`
  :'<p class="muted">Prueba otra búsqueda.</p>'}
 </section>`;

 let t;const q=document.getElementById('smmQ');
 if(q)q.oninput=e=>{state.q=e.target.value;clearTimeout(t);t=setTimeout(()=>{
   const groups2=serviceGroups().filter(g=>groupServices(g.key).length);
   const exact=groups2.find(g=>fold(g.label).includes(fold(state.q)));
   if(exact&&exact.key!==state.group){state.group=exact.key;state.selected=null;}
   else if(groups2.length&&!groups2.some(g=>g.key===state.group)){state.group=groups2[0].key;state.selected=null;}
   const opts=groupServices(state.group);
   if(!opts.some(x=>x.id===state.selected)){const best=opts.find(x=>x.stats?.badges?.includes('recommended'))||opts.find(x=>x.stats?.badges?.includes('best'))||opts[0];state.selected=best?.id??null;state.quantity=defaultQty(best);}
   state.expanded=false;render();
   const nq=document.getElementById('smmQ');if(nq){nq.focus();nq.setSelectionRange(nq.value.length,nq.value.length);}
 },300);};

 const groupEl=document.getElementById('smmGroup');bindTypeChips(box);
 if(groupEl)groupEl.onchange=e=>{
   state.group=e.target.value;state.q='';state.expanded=false;
   const opts=groupServices(state.group);
   const best=opts.find(x=>x.stats?.badges?.includes('recommended'))||opts.find(x=>x.stats?.badges?.includes('best'))||opts[0];
   state.selected=best?.id??null;state.quantity=defaultQty(best);render();
 };
 const change=document.getElementById('smmChange');
 if(change)change.onclick=()=>{if(typeof showView==='function')showView('home');};
 const toggle=document.getElementById('smmToggle');
 if(toggle)toggle.onclick=()=>{state.expanded=!state.expanded;render();};
 box.querySelectorAll('[data-service]').forEach(b=>b.onclick=()=>{
   const prev=options.find(x=>x.id===state.selected);
   if(prev&&isOwnIgService(prev))state.ownCustomCount=Math.max(1,Math.min(OWN_IG_MAX_COMMENTS,Number(state.customCount||2)));
   state.selected=Number(b.dataset.service);
   const ns=options.find(x=>x.id===state.selected);
   if(ns&&isOwnIgService(ns)){
     state.customCount=Math.max(1,Math.min(OWN_IG_MAX_COMMENTS,Number(state.ownCustomCount||2)));
     state.quantity=state.customCount;
     const lines=customCommentLines(state.customComments);
     if(lines.length>state.customCount)state.customComments=lines.slice(0,state.customCount).join('\n');
     loadOwnAccounts().then(()=>{if(isOwnIgService(options.find(x=>x.id===state.selected)))render();});
   }else if(ns&&isCustomIgComments(ns)){
     if(!state.customCount||state.customCount<ns.min)state.customCount=ns.min;
     state.quantity=state.customCount;
   }else if(ns&&(!state.quantity||state.quantity<neffectiveMin(s)||state.quantity>ns.max))state.quantity=defaultQty(ns);
   state.expanded=false;render();
 });
 const autoBtn=document.getElementById('smmAuto');if(autoBtn)autoBtn.onclick=async()=>{try{await api('set-price',{service:s.id,price:''});showToast('💰 Precio automático premium');state.services=[];load();}catch(err){showToast('❌ '+err.message);}};
 const payments=document.getElementById('smmPayments');if(payments)payments.onclick=openPayments;const walletBtn=document.getElementById('smmWalletBtn');if(walletBtn)walletBtn.onclick=()=>openWallet();if(!state.admin&&state.user&&!state.wallet)loadWallet().then(d=>{if(d)render();});const ordersBtn=document.getElementById('smmOrders');if(ordersBtn)ordersBtn.onclick=()=>openOrders();
 const sync=document.getElementById('smmSync');if(sync)sync.onclick=async()=>{try{await api('catalog',{refresh:true,limit:1});showToast('🔄 Catálogo sincronizado');state.services=[];load();}catch(e){showToast('❌ '+e.message);}};
 if(!s)return;
 const link=document.getElementById('smmLink'),qtyEl=document.getElementById('smmQty'),customEl=document.getElementById('smmCustomComments'),customLinkEl=document.getElementById('smmCustomLink');
 const syncLinkFields=(value,except)=>{state.link=value;if(link&&except!==link&&link.value!==value)link.value=value;if(customLinkEl&&except!==customLinkEl&&customLinkEl.value!==value)customLinkEl.value=value;};
 if(ownService&&state.ownAccounts==null)loadOwnAccounts().then(()=>render());
 box.querySelectorAll('[data-own-account]').forEach(cb=>cb.onchange=()=>{
   const id=cb.dataset.ownAccount;
   state.ownSelected=cb.checked?[...new Set([...state.ownSelected,id])]:state.ownSelected.filter(x=>x!==id);
   state.orderRequestId=null;
   const alloc=document.getElementById('smmOwnAllocation');if(alloc)alloc.textContent=ownAllocationText(customCommentLines(state.customComments).length||state.customCount||qtyEl.value);
   const time=document.getElementById('smmTime');if(time)time.textContent=avgTime(s,qtyEl.value);
 });
 const updateCoinGate=()=>{const total=orderTotal(s,qtyEl.value),bal=state.wallet?Number(state.wallet.coins||0):null,missing=bal==null?0:Math.max(0,Math.round((total-bal)*100)/100),btn=document.getElementById('smmOrder'),balEl=document.getElementById('smmWalletBalance'),note=document.getElementById('smmWalletNote');if(balEl)balEl.textContent=bal==null?'Mis coins':coinsFmt(bal)+' coins';if(note)note.textContent=bal==null?'Verificando saldo…':missing>0?'Te faltan '+coinsFmt(missing)+' coins para este pedido':'Saldo después: '+coinsFmt(bal-total)+' coins';if(btn&&s.enabled&&!state.admin&&!state.orderSending){btn.disabled=false;btn.classList.toggle('is-blocked',missing>0);btn.textContent=missing>0?'Coins insuficientes · faltan '+coinsFmt(missing):'Pagar con coins y enviar';}return{total,bal,missing};};
 const syncCharge=n=>{document.getElementById('smmTime').textContent=avgTime(s,n);document.getElementById('smmCharge').value=chargeText(s,n);const alloc=document.getElementById('smmOwnAllocation');if(alloc)alloc.textContent=ownAllocationText(n);updateCoinGate();};
 const renderPreview=()=>{
  const hint=document.getElementById('smmCustomHint');if(!customEl)return;
  const lines=customCommentLines(customEl.value),unique=new Set(lines.map(commentCoreKey)).size,dup=lines.length-unique;
  if(hint)hint.textContent=lines.length?`${lines.length.toLocaleString('es-MX')} comentarios${dup?' · ⚠️ '+dup+' repetido'+(dup===1?'':'s')+', edítalos':' · ninguno repetido ✅'}`:'';
 };
 const wantedCount=()=>Math.round(Number(document.getElementById('smmCustomCount')?.value||qtyEl.value||state.customCount||s.min));
 const showComments=(comments,scroll=true)=>{
  const seen=new Set();comments=(comments||[]).filter(x=>{const k=commentCoreKey(x);if(!k||seen.has(k))return false;seen.add(k);return true;});
  state.customComments=comments.join('\n');state.quantity=comments.length;state.customCount=comments.length||state.customCount;state.orderRequestId=null;
  if(customEl){customEl.value=state.customComments;renderPreview();}
  qtyEl.value=comments.length||state.customCount;
  const ce=document.getElementById('smmCustomCount');if(ce&&document.activeElement!==ce)ce.value=comments.length||state.customCount;
  syncCharge(comments.length||state.customCount);
  if(scroll&&comments.length){syncLinkFields(state.link);(customLinkEl||customEl)?.scrollIntoView({behavior:'smooth',block:'center'});}
 };
 const localComments=(count,exclude=[])=>generateNaturalComments({name:state.customName||state.customAnalysis?.name||'',username:state.customAnalysis?.username||state.comboAnalysis?.username||'',context:state.customContext||state.customAnalysis?.context||'',details:state.customAnalysis?.details||[],gender:state.customAnalysis?.gender||state.comboAnalysis?.gender||'',caption:state.customAnalysis?.caption||state.comboAnalysis?.caption||'',count,seed:Date.now(),exclude});
 let regenTimer=null;
 const scheduleRegen=()=>{ /* al cambiar la cantidad se ajustan solos, sin volver a analizar */
  clearTimeout(regenTimer);
  regenTimer=setTimeout(()=>{
   const count=wantedCount();
   if(!customComments||count<s.min||count>Math.min(s.max,1000))return;
   if(!(state.customAnalysis?.read||state.customContext.trim()))return;
   if(customCommentLines(state.customComments).length===count)return;
   showComments(localComments(count),false);
  },700);
 };
 const setCount=(n,fromQty=false)=>{
  n=Math.round(Number(n)||0);state.customCount=n;if(ownService)state.ownCustomCount=Math.max(1,Math.min(OWN_IG_MAX_COMMENTS,n||2));state.quantity=n;state.orderRequestId=null;
  const countEl=document.getElementById('smmCustomCount');if(countEl&&document.activeElement!==countEl)countEl.value=n||'';
  if(!fromQty)qtyEl.value=n||'';
  const hint=document.getElementById('smmGenerateHint');
  if(hint&&customComments)hint.textContent=n&&n<s.min?`⚠️ Mínimo ${s.min.toLocaleString('es-MX')} comentarios en este servicio.`:'';
  syncCharge(Math.max(n,0));scheduleRegen();
 };
 /* Simple: pegas el link → "Analizando foto… Xs" → comentarios abajo. */
 let analyzeTimer=null,analyzeSeq=0;
 const analyzingHtml=t0=>`<span class="smm-analyzing" role="status" aria-live="polite"><span class="smm-spinner" aria-hidden="true"></span><span><b>Analizando foto<span class="smm-dots"></span></b> <small>${Math.floor((Date.now()-t0)/1000)}s</small><span class="smm-analyze-bar"><i></i></span></span></span>`;
 const analyzeLink=async(force=false)=>{
  if(!customComments)return null;
  const value=link.value.trim();if(!value||!/instagram\.com|@/i.test(value))return null;
  if(!force&&state.customAnalysis&&state.customAnalysisLink===value&&state.customComments)return state.customAnalysis;
  const count=Math.max(s.min,Math.min(Math.min(s.max,1000),wantedCount()||s.min));
  const seq=++analyzeSeq,boxEl=document.getElementById('smmAnalysis'),t0=Date.now();
  const tick=()=>{if(boxEl&&seq===analyzeSeq)boxEl.innerHTML=analyzingHtml(t0);};
  tick();const timer=setInterval(tick,250);
  try{
   const d=await api('analyze-link',{link:value,name:state.customName,context:state.customContext,count,seed:Date.now()},25000);
   const wait=1200-(Date.now()-t0);if(wait>0)await new Promise(r=>setTimeout(r,wait)); /* que se vea el aviso */
   if(seq!==analyzeSeq)return null;
   d.seconds=Math.max(1,Math.round((Date.now()-t0)/1000));
   state.customAnalysis=d;const resolvedLink=d.resolvedLink||value;state.customAnalysisLink=resolvedLink;syncLinkFields(resolvedLink);
   if(d.name)state.customName=d.name;
   if(d.context&&!state.customContext)state.customContext=d.context;
   const wrap=document.getElementById('smmContextWrap');if(wrap)wrap.hidden=!!d.read;
   if(boxEl)boxEl.innerHTML=analysisHtml(d);
   let comments=d.comments||[];
   if(comments.length<count&&(d.read||state.customContext.trim()))comments=comments.concat(localComments(count-comments.length,comments));
   if(comments.length)showComments(comments.slice(0,count));
   return d;
  }catch(e){
   if(seq===analyzeSeq){const wrap=document.getElementById('smmContextWrap');if(wrap)wrap.hidden=false;
    if(boxEl)boxEl.innerHTML='<small>🙈 Instagram no dejó ver esa foto desde el enlace. Sube la foto 📷 o escribe abajo qué se ve 👇</small>';}
   return null;
  }finally{clearInterval(timer);}
 };
 const onLinkInput=e=>{
  const value=e.target.value;state.orderRequestId=null;syncLinkFields(value,e.target);
  if(!customComments)return;
  if(value.trim()===state.customAnalysisLink)return;
  /* Si los comentarios salieron de una foto subida, pegar el URL exacto
     después NO los borra: el URL queda guardado para el pedido. */
  if(state.customAnalysisLink==='foto-subida'&&customCommentLines(state.customComments).length){state.customAnalysisLink=value.trim();return;}
  state.customAnalysis=null;state.customName='';state.customContext='';state.customComments='';
  const c=document.getElementById('smmCustomContext'),boxEl=document.getElementById('smmAnalysis'),wrap=document.getElementById('smmContextWrap');
  if(c)c.value='';if(wrap)wrap.hidden=true;
  if(customEl){customEl.value='';renderPreview();}
  if(boxEl)boxEl.innerHTML=value.trim()?analyzingHtml(Date.now()):'<small>👀 Pega el URL de la foto aquí abajo y la analizo sola…</small>';
  clearTimeout(analyzeTimer);if(value.trim())analyzeTimer=setTimeout(()=>analyzeLink(),600);
 };
 link.oninput=onLinkInput;
 if(customLinkEl)customLinkEl.oninput=onLinkInput;
 const onLinkPaste=()=>{if(customComments){clearTimeout(analyzeTimer);analyzeTimer=setTimeout(()=>{syncLinkFields((customLinkEl?.value||link.value||''));analyzeLink();},400);}};
 link.onpaste=onLinkPaste;
 if(customLinkEl)customLinkEl.onpaste=onLinkPaste;
 if(customComments&&state.link&&!state.customAnalysis&&!state.customComments)analyzeTimer=setTimeout(()=>analyzeLink(),400);
 qtyEl.oninput=e=>{
  state.orderRequestId=null;
  if(customComments){setCount(e.target.value,true);return;}
  state.quantity=Number(e.target.value);syncCharge(state.quantity);
 };
 const countEl=document.getElementById('smmCustomCount');
 if(countEl)countEl.oninput=e=>setCount(e.target.value);
 if(customEl){customEl.oninput=e=>{state.customComments=e.target.value;state.orderRequestId=null;const lines=customCommentLines(state.customComments);state.quantity=lines.length;if(lines.length)state.customCount=lines.length;qtyEl.value=lines.length||state.customCount;const ce=document.getElementById('smmCustomCount');if(ce&&document.activeElement!==ce)ce.value=lines.length||state.customCount;syncCharge(lines.length||state.customCount);renderPreview();};renderPreview();}
 const genBtn=document.getElementById('smmGenerateComments');
 if(genBtn)genBtn.onclick=async()=>{
  const ctxEl=document.getElementById('smmCustomContext'),hint=document.getElementById('smmGenerateHint');
  const value=(customLinkEl?.value||link.value||'').trim(),count=wantedCount();syncLinkFields(value);
  if(!value){if(hint)hint.textContent='⚠️ Pega primero el URL exacto de la foto 👇';(customLinkEl||link).scrollIntoView({behavior:'smooth',block:'center'});(customLinkEl||link).focus();return;}
  if(!Number.isInteger(count)||count<s.min||count>Math.min(s.max,1000)){if(hint)hint.textContent=`⚠️ Escribe entre ${s.min.toLocaleString('es-MX')} y ${Math.min(s.max,1000).toLocaleString('es-MX')} comentarios.`;document.getElementById('smmCustomCount')?.focus();return;}
  if(ctxEl?.value.trim())state.customContext=ctxEl.value.trim();
  if(state.customAnalysis?.read||state.customContext.trim()){showComments(localComments(count));return;}
  genBtn.disabled=true;
  const d=await analyzeLink(true);
  genBtn.disabled=false;
  if(d&&!d.read&&!state.customContext.trim())ctxEl?.focus();
 };
 const photoInput=document.getElementById('smmPhotoUpload');
 if(photoInput)photoInput.onchange=async()=>{
  const file=photoInput.files&&photoInput.files[0];if(!file)return;
  const boxEl=document.getElementById('smmAnalysis'),t0=Date.now(),seq=++analyzeSeq;
  const tick=()=>{if(boxEl&&seq===analyzeSeq)boxEl.innerHTML=analyzingHtml(t0);};tick();const timer=setInterval(tick,250);
  try{
   const dataUrl=await new Promise((resolve,reject)=>{const img=new Image(),url=URL.createObjectURL(file);
    img.onload=()=>{const max=900,sc=Math.min(1,max/Math.max(img.width,img.height)),cv=document.createElement('canvas');
     cv.width=Math.max(1,Math.round(img.width*sc));cv.height=Math.max(1,Math.round(img.height*sc));
     cv.getContext('2d').drawImage(img,0,0,cv.width,cv.height);URL.revokeObjectURL(url);resolve(cv.toDataURL('image/jpeg',0.82));};
    img.onerror=reject;img.src=url;});
   const count=Math.max(s.min,Math.min(Math.min(s.max,1000),wantedCount()||s.min));
   const d=await api('analyze-photo',{image:dataUrl,name:state.customName,context:state.customContext,count,seed:Date.now()},30000);
   if(seq!==analyzeSeq)return;
   d.seconds=Math.max(1,Math.round((Date.now()-t0)/1000));d.image=dataUrl;
   state.customAnalysis=d;state.customAnalysisLink='foto-subida';
   if(d.context&&!state.customContext)state.customContext=d.context;
   const wrap=document.getElementById('smmContextWrap');if(wrap)wrap.hidden=!!d.read;
   if(boxEl)boxEl.innerHTML=d.read?analysisHtml(d):'<small>📷 Foto recibida, pero aún falta activar la visión. Escribe abajo qué se ve y genero sobre eso 👇</small>';
   let comments=d.comments||[];
   if(comments.length<count&&(d.read||state.customContext.trim()))comments=comments.concat(localComments(count-comments.length,comments));
   if(comments.length)showComments(comments.slice(0,count));
  }catch(e){if(seq===analyzeSeq&&boxEl)boxEl.innerHTML='<small>🙈 No pude analizar esa foto. Escribe abajo qué se ve 👇</small>';
   const wrap=document.getElementById('smmContextWrap');if(wrap)wrap.hidden=false;}
  finally{clearInterval(timer);photoInput.value='';}
 };
const save=document.getElementById('smmSave');if(save)save.onclick=async()=>{try{await api('set-price',{service:s.id,priceCoins:document.getElementById('smmSale').value});showToast('💰 Precio guardado');state.services=[];load();}catch(err){showToast('❌ '+err.message);}};
 const payBox=box.querySelector('.smm-pay');
 const showPay=(html,scroll=true)=>{payBox.innerHTML=html;if(scroll)payBox.scrollIntoView({behavior:'smooth',block:'nearest'});};
 const payError=(title,msg,btnHtml='')=>{showPay(`<div class="smm-payment smm-error" role="alert"><b>❌ ${esc(title)}</b><p>${esc(msg)}</p>${btnHtml}</div>`);showToast('❌ '+msg);};
 const payProgress=msg=>showPay(`<div class="smm-payment" role="status" aria-live="polite"><b>⏳ ${esc(msg)}</b><p class="muted">No cierres la app…</p></div>`);
 document.getElementById('smmOrder').onclick=async e=>{
  const btn=e.currentTarget;
  if(state.orderSending){showToast('⏳ Ya se está enviando tu pedido…');return;}
  const restore=()=>{btn.disabled=false;if(state.admin){btn.textContent='Enviar pedido ahora';}else updateCoinGate();};
  if(!s.enabled){payError('Precio a consultar','Este servicio todavía no tiene precio, por eso no se puede pagar. Elige la opción recomendada.');return;}
  const effectiveLink=(customLinkEl?.value||link.value||state.link||'').trim();syncLinkFields(effectiveLink);
  const focusLink=()=>{const el=customLinkEl||link;el?.scrollIntoView({behavior:'smooth',block:'center'});setTimeout(()=>el?.focus(),350);};
  if(!effectiveLink){payError('Falta el enlace',linkHint(s)+'. No se descontó nada.');focusLink();return;}
  if(!validNetworkLink(s,effectiveLink)){payError('Enlace de otra red',`Ese enlace no es de ${NET_ES[s.network]||s.network}. ${linkHint(s)}. No se descontó nada.`);focusLink();return;}
  let commentLines=customComments?customCommentLines(customEl?.value??state.customComments):[];
  if(customComments&&(!commentLines.length||commentLines.length<s.min||commentLines.length>s.max)){payError('Comentarios personalizados',`Escribe un comentario por línea. Este servicio pide mínimo ${s.min.toLocaleString('es-MX')} y máximo ${s.max.toLocaleString('es-MX')} comentarios; llevas ${commentLines.length.toLocaleString('es-MX')}. No se descontó nada.`);customEl?.focus();return;}
  if(customComments){ /* auto-únicos también aquí: nunca bloquea por repetidos */
    commentLines=ensureUniqueComments(commentLines,commentLines.length,{read:!!state.customAnalysis?.read,visionVerified:!!state.customAnalysis?.visionVerified,name:state.customName||state.customAnalysis?.name||'',username:state.customAnalysis?.username||'',context:state.customContext||state.customAnalysis?.context||'',details:state.customAnalysis?.details||[],gender:state.customAnalysis?.gender||''});
    state.customComments=commentLines.join('\n');if(customEl)customEl.value=state.customComments;renderPreview();
  }
  if(customComments&&commentLines.some(x=>x.length>500)){payError('Comentario demasiado largo','Cada comentario puede tener máximo 500 caracteres. Revisa las líneas y vuelve a intentar. No se descontó nada.');customEl?.focus();return;}
  if(ownService&&!/instagram\.com\/(?:p|reel|tv|share)\/[A-Za-z0-9_-]+/i.test(effectiveLink)){payError('Enlace de Instagram requerido','Pega el enlace de Compartir (/share/) o el URL /p/ o /reel/ en el campo 🔗 junto a los comentarios. No se descontó nada.');focusLink();return;}
  if(ownService&&!ownAllocation(commentLines.length).length){payError('Selecciona una cuenta propia','Elige al menos una cuenta 🟢 ACTIVA, por ejemplo @cheetah.8052065. No se descontó nada.');document.getElementById('smmOwnAccounts')?.scrollIntoView({behavior:'smooth',block:'center'});return;}
  if(!Number.isInteger(Number(qtyEl.value))||Number(qtyEl.value)<effectiveMin(s)||Number(qtyEl.value)>s.max){payError('Cantidad no válida',`La cantidad debe estar entre ${effectiveMin(s).toLocaleString('es-MX')} y ${s.max.toLocaleString('es-MX')}.`);qtyEl.focus();return;}
  let total=orderTotal(s,qtyEl.value);
  if(!state.admin&&!state.user){payError('Inicia sesión','Inicia sesión con tu cuenta para pedir. No se descontó nada.');return;}
  state.orderSending=true;btn.disabled=true;
  try{
   if(!state.admin){
    btn.textContent='Verificando saldo…';payProgress('Verificando tu saldo de coins…');
    const fresh=await loadWallet(),gate=updateCoinGate();total=gate.total;
    if(!fresh||gate.bal==null){payError('No se pudo verificar tu saldo','Revisa tu internet y toca Pagar otra vez. No se creó ningún pedido ni se descontó nada.');return;}
    if(gate.missing>0){
     showPay(`<div class="smm-payment smm-error" role="alert"><b>🪙 Coins insuficientes</b><p>Tienes <b>${coinsFmt(gate.bal)} coins</b>, este pedido cuesta <b>${coinsFmt(total)} coins</b> y te faltan <b>${coinsFmt(gate.missing)} coins</b>. No se creó ningún pedido.</p><button class="btn primary" type="button" id="smmRechargeMissing">Recargar coins</button></div>`);
     document.getElementById('smmRechargeMissing').onclick=()=>openWallet(Math.ceil(gate.missing));
     showToast('Coins insuficientes: te faltan '+coinsFmt(gate.missing));return;
    }
   }
   /* Confirmación DENTRO de la app: el confirm() nativo puede no aparecer
      en iPhone/PWA y el botón quedaba bloqueado sin decir nada. */
   const ok=await new Promise(resolve=>{
    btn.disabled=true;btn.textContent='Confirma tu pedido abajo 👇';
    showPay(`<div class="smm-payment" role="alertdialog" aria-label="Confirmar pedido"><b>${state.admin?'¿Enviar ahora con KraveAI?':`¿Pagar ${coinsFmt(total)} coins y enviar?`}</b>
     <p>${esc(shortName(s))} · código #${s.id} · ${esc(serviceTimeLabel(s,qtyEl.value))} · mín. ${effectiveMin(s).toLocaleString('es-MX')} · ♻ ${esc(guaranteeOf(s))} · ${s.cancel?'cancelación disponible':'sin cancelación'}<br>Cantidad: <b>${Number(qtyEl.value).toLocaleString('es-MX')}</b>${customComments?`<br>Comentarios personalizados: <b>${commentLines.length.toLocaleString('es-MX')}</b> (uno por línea)<br>${commentLines.slice(0,3).map(x=>'• '+esc(x)).join('<br>')}${commentLines.length>3?'<br>…':''}`:''}${ownService?`<br>📸 Cuentas propias: <b>${esc(ownAllocationText(commentLines.length))}</b><br>Se encolan en ese URL exacto, sin saturar.`:''}<br>Enlace: ${esc(effectiveLink)}<br>${state.admin?`Cargo premium: ${coinsFmt(total)} coins · Sin código de pago.`:`Saldo: <b>${coinsFmt(state.wallet?.coins)} coins</b> → después: <b>${coinsFmt(Number(state.wallet?.coins||0)-total)} coins</b>`}</p>
     <div class="smm-confirm-row"><button class="btn" type="button" id="smmConfirmNo">No, cancelar</button><button class="btn primary" type="button" id="smmConfirmYes">${state.admin?'Sí, enviar':'Sí, pagar y enviar'}</button></div></div>`);
    document.getElementById('smmConfirmYes').onclick=()=>resolve(true);
    document.getElementById('smmConfirmNo').onclick=()=>resolve(false);
   });
   if(!ok){showPay('<div class="smm-payment"><b>Cancelado</b><p>No se envió el pedido ni se descontó ningún coin.</p></div>');return;}
   btn.disabled=true;
   const t0=Date.now();
   const tick=()=>{const seg=Math.floor((Date.now()-t0)/1000);btn.textContent=(state.admin?'Enviando con KraveAI… ':'Descontando coins y enviando… ')+seg+'s';};
   tick();const timer=setInterval(tick,1000);
   payProgress(state.admin?'Enviando tu pedido con KraveAI…':'Descontando tus coins y enviando tu pedido…');
   try{
    state.orderRequestId=state.orderRequestId||((crypto.randomUUID?crypto.randomUUID():'req-'+Date.now()+'-'+Math.random().toString(16).slice(2)));
    const d=await api('add',{service:s.id,link:effectiveLink,quantity:Number(qtyEl.value),...(customComments?{comments:commentLines.join('\n')}:{}) ,...(ownService?{ownAccountIds:ownAllocation(commentLines.length).map(x=>x.id)}:{}),requestId:state.orderRequestId},35000);kraveSaveLink(effectiveLink);
    if(d.record?.status==='send_failed'){state.orderRequestId=null;await loadWallet();throw new Error('No se envió. '+(d.record.coinsRefunded?`Se te regresaron ${coinsFmt(d.record.coinsRefunded)} coins.`:'Revisa Pedidos.'));}
    state.orderRequestId=null;
    if(d.wallet){state.wallet=d.wallet;if(window.kraveUpdateCoinMeter)window.kraveUpdateCoinMeter(d.wallet);}
    showPay(`<div class="smm-payment smm-sent"><b>${ownService?'✅ Comentarios en cola exacta · cuentas propias':'✅ Pedido enviado · KraveAI'}</b><p>Pedido KraveAI <b>#${esc(d.order)}</b> · ${esc(shortName(s))} · ${Number(qtyEl.value).toLocaleString('es-MX')}${ownService?`<br>📸 ${esc((d.accounts||ownAllocation(commentLines.length)).map(x=>'@'+x.username+': '+x.count).join(' · '))}<br>URL exacto guardado · ritmo humano, sin saturar.`:''}<br>${state.admin?'Ya quedó en seguimiento real.':`Se descontaron <b>${coinsFmt(d.coinsCharged??total)} coins</b>. Saldo: <b>${coinsFmt(state.wallet?.coins)} coins</b>.`}</p><button class="btn primary" type="button" id="smmViewOrders">Ver en Pedidos</button></div>`);
    document.getElementById('smmViewOrders').onclick=()=>openOrders();
    if(window.kraveCelebrarKravion)window.kraveCelebrarKravion('order',ownService?'Comentarios en cola':'Pedido enviado','Kravion ya lo está cuidando ✦');
    showToast('✅ Pedido #'+d.order+' enviado');
   }catch(err){
    const missing=err.data?.missing;if(err.data?.coins!=null&&state.wallet)state.wallet={...state.wallet,coins:Number(err.data.coins)};
    showPay(`<div class="smm-payment smm-error" role="alert"><b>❌ No se envió</b><p>${esc(err.message)}</p><button class="btn" type="button" id="smmViewOrders">${missing?'🪙 Recargar coins':'Revisar Pedidos'}</button></div>`);
    document.getElementById('smmViewOrders').onclick=()=>missing?openWallet(Math.ceil(missing)):openOrders();
    if(err.data?.order?.status==='send_failed')state.orderRequestId=null;
    showToast('❌ '+err.message);
   }finally{clearInterval(timer);}
  }catch(err){
   payError('No se envió',err.message||'Algo falló. Toca Pagar otra vez.');
  }finally{state.orderSending=false;restore();}
 };
}

const ORDER_STATUS={awaiting_payment:['⏳ Esperando pago','wait'],receipt_uploaded:['🧾 Comprobante recibido','wait'],sending:['📤 Enviando','live'],sent:['📦 Enviado','live'],send_failed:['❌ No se envió','bad'],rejected:['❌ Pago rechazado','bad'],paid:['✅ Pagado','ok'],coins_paid:['🪙 Pagado con coins','ok'],refunded:['↩️ Coins regresados','bad'],partial_refund:['◐ Reembolso parcial','wait']};
function orderStatus(o){
 if(o.freeFire){const raw=String(o.providerStatus||o.status||'');if(o.ffQueueState==='completed'||/complet/i.test(raw))return['✅ Completado · Free Fire','ok'];if(o.ffQueueState==='failed_refunded'||/send_failed|no se envió/i.test(raw)||o.status==='send_failed')return['❌ No se envió · coins regresados','bad'];if(/refund/i.test(o.status||''))return['↩️ Reembolso en curso','bad'];if(o.ffQueueState==='queued')return['⏳ En cola'+(o.ffQueuePosition>1?' · posición '+o.ffQueuePosition:''),'wait'];if(o.ffQueueState==='waiting_reset')return['🕐 Esperando siguiente tanda','wait'];if(o.ffQueueState==='active_daily')return['▶️ Entrega diaria · 220/día','live'];return['▶️ '+raw,'live'];}
 if(o.ownService){if(/completed/i.test(o.providerStatus||o.status||''))return['✅ Completado · cuentas propias','ok'];if(/partial/i.test(o.providerStatus||o.status||''))return['◐ Parcial · cuentas propias','wait'];if(/send_failed|no se envió/i.test(o.providerStatus||o.status||''))return['❌ No se envió','bad'];if(Number(o.delivered||0)>0)return['▶️ Comentando · cuentas propias','live'];return['⏳ En cola · cuentas propias','wait'];}
 const raw=String(o.providerStatus||o.status||'').trim(),key=raw.toLowerCase();
 // Con pedido KraveAI, "Pending" es pendiente, jamás esperando pago.
 if(o.providerOrder&&/pending/.test(key))return['⏳ Pendiente · KraveAI','wait'];
 if(ORDER_STATUS[key])return ORDER_STATUS[key];
 if(/completed/.test(key))return['✅ Completado','ok'];
 if(/partial/.test(key))return['◐ Parcial','wait'];
 if(/in progress|processing|progress/.test(key))return['▶️ En proceso','live'];
 if(/pending/.test(key))return[o.providerOrder?('⏳ Pendiente · KraveAI'):'⏳ Esperando pago','wait'];
 if(/cancel/.test(key))return['🚫 Cancelado','bad'];
 if(/refund/.test(key))return['↩️ Reembolsado','bad'];
 if(/error|fail/.test(key))return['❌ Error','bad'];
 return['📦 '+(raw||'Registrado'),'live'];
}
function fmtDate(v){if(!v)return'—';const d=new Date(v);return isNaN(d)?String(v):d.toLocaleString('es-MX',{day:'2-digit',month:'short',hour:'numeric',minute:'2-digit'});}
function fmtElapsed(v){const t=Date.parse(v||'');if(!Number.isFinite(t))return'—';const mins=Math.max(0,Math.floor((Date.now()-t)/60000));if(mins<1)return'ahora mismo';if(mins<60)return mins+' min';const hours=mins/60;if(hours<48)return (Math.round(hours*10)/10).toLocaleString('es-MX')+' horas';return (Math.round(hours/24*10)/10).toLocaleString('es-MX')+' días';}
let ordersTimer=null,ordersCacheData=null;
const ordersCacheKey=()=>{const t=state.admin||state.user||'';let h=0;for(const c of t)h=(h*31+c.charCodeAt(0))>>>0;return 'krave_orders_cache_'+h;};
function paintOrders(box,d,cached=false){
  const act=o=>Math.max(Date.parse(o.retriedAt||'')||0,Date.parse(o.orderedAt||'')||0,Date.parse(o.createdAt||'')||0);
  const isDone=o=>/completed|cancel|refund/i.test(o.providerStatus||o.status||''); /* v255: cancelado/completado siempre archivado, aunque quede incidencia en revisión */
  const all=[...(d.orders||[])].sort((a,b)=>(isDone(a)-isDone(b))||act(b)-act(a));ordersCacheData={...d,orders:all};
  const tab=window.__ordersTab||'curso';window.__ordersTab=tab;
  const active=all.filter(o=>!isDone(o)),done=all.filter(isDone);
  const list=tab==='completados'?done:active;
  const scrollY=window.scrollY,hadOrders=!!box.querySelector('.smm-order-card');
  const card=o=>{const[st,cls]=orderStatus(o);const qty=Number(o.quantity||0),delivered=o.remains!=null?Math.max(0,qty-Number(o.remains)):(o.delivered==null?null:Number(o.delivered)),pct=qty&&delivered!=null?Math.min(100,Math.round(delivered/qty*100)):o.percent;const canRetry=!!state.admin&&o.status==='send_failed'&&!o.providerOrder&&!o.ownService&&!o.freeFire&&o.username&&o.username!=='Admin'&&Number(o.coinsCharged||0)>0&&Number(o.coinsRefunded||0)>=Number(o.coinsCharged||0);const svc={network:o.network||'other',type:o.type||'other',name:o.serviceName||'',category:o.serviceName||''};const openInc=(o.incidents||[]).find(i=>!i.closed&&i.status!=='resolved');
   return `<article class="smm-order-card smm-order-compact">
    <div class="smm-order-top"><span class="smm-status ${cls}">${esc(st)}</span><small>${esc(fmtDate(o.createdAt))}</small></div>
    <b>${esc(o.serviceName?categoryLabel(o.serviceName):shortName(svc))}${o.combo?' · ✨ Premium':''}</b>
    <div class="smm-order-summary"><span>${pct!=null?pct+'%':'—'}</span><span>Entregado ${delivered==null?'—':delivered.toLocaleString('es-MX')} / ${qty.toLocaleString('es-MX')}</span><span>Faltan ${o.remains==null?'—':Number(o.remains).toLocaleString('es-MX')}</span><span>🪙 ${coinsFmt(o.coinsCharged||o.amountCoins||Number(o.amountMXN||0)*COINS_PER_MXN)}</span></div>
    ${pct!=null?`<div class="smm-progress" aria-label="Progreso ${pct}%"><i style="width:${pct}%"></i></div>`:''}
    ${o.freeFire&&o.ffBatchesTotal?`<div class="smm-order-summary"><span>🧠 Cola inteligente</span><span>Tanda ${Math.min((o.ffBatchesDone||0)+(o.ffQueueState==='completed'?0:1),o.ffBatchesTotal)} de ${o.ffBatchesTotal}</span><span>${Number(o.ffDeliveredConfirmed||0).toLocaleString('es-MX')} / ${qty.toLocaleString('es-MX')} likes</span>${o.ffNextAt&&o.ffQueueState!=='completed'?`<span>Próxima tanda: ${esc(fmtDate(o.ffNextAt))}</span>`:''}${o.ffQueuePosition>1?`<span>Posición ${o.ffQueuePosition} para este UID</span>`:''}</div>`:''}
    ${openInc?`<span class="smm-order-error">⚠️ ${esc(openInc.label)} · ${esc(openInc.stateLabel||openInc.actionLabel||'')}</span>`:''}
    <div class="smm-order-actions">${canRetry?`<button class="btn primary smm-order-retry" data-retry-failed="${esc(o.id)}" type="button">↻ Reenviar y cobrar coins</button>`:''}${o.providerOrder?`<button class="btn primary smm-order-live" data-live="${esc(o.id)}" type="button">🔴 Ver en vivo</button><button class="btn smm-order-incident" data-incident="${esc(o.id)}" type="button">⚠️ Incidencia</button>`:''}<button class="btn smm-order-repeat" data-repeat="${esc(o.id)}" type="button">↻ Repetir</button></div>
    <details class="smm-order-details"><summary>Ver detalle</summary><p class="smm-order-info">
     ${state.admin?`<b>Cuenta:</b> ${esc(o.accountName||o.username||'Admin')}${o.username?' (@'+esc(o.username)+')':''}<br>`:''}
     ${o.freeFire?`<b>UID Free Fire:</b> ${esc(o.ffUid||'—')} · <b>Región:</b> ${esc(o.ffRegion||'—')}<br>`:`<b>Enlace:</b> <a href="${esc(o.link)}" target="_blank" rel="noopener">${esc(o.link)}</a><br>`}
     <b>Servicio:</b> ${o.ownService?'📸 Cuentas propias':'#'+esc(o.service)} · <b>Cantidad:</b> ${qty.toLocaleString('es-MX')} · <b>Inicio:</b> ${o.startCount==null?'consultando…':Number(o.startCount).toLocaleString('es-MX')}<br>
     <b>Total:</b> 🪙 ${coinsFmt(o.coinsCharged||o.amountCoins||Number(o.amountMXN||0)*COINS_PER_MXN)} coins${o.coinsRefunded?' · <b>Regresados:</b> '+coinsFmt(o.coinsRefunded)+' coins':''}<br>
     ${o.freeFire?`${o.ffBatchesTotal?`<b>Cola inteligente:</b> tanda ${o.ffBatchesDone||0} de ${o.ffBatchesTotal} · ${Number(o.ffDeliveredConfirmed||0).toLocaleString('es-MX')} likes confirmados · faltan ${Number(o.ffRemaining??o.remains??0).toLocaleString('es-MX')}${o.ffNextAt&&o.ffQueueState!=='completed'?' · próxima tanda '+esc(fmtDate(o.ffNextAt)):''}<br>`:''}${state.admin&&o.ffCostUSD!=null?`<b>Costo real (solo Admin):</b> $${Number(o.ffCostUSD).toFixed(2)} USD ≈ $${Number(o.ffCostMXN||0).toFixed(2)} MXN${o.ffPoolId?' · pool '+esc(o.ffPoolId):''}<br>`:''}`:(o.providerOrder?`<b>Pedido KraveAI:</b> #${esc(o.providerOrder)}<br>`:`<b>Pedido KraveAI:</b> aún no enviado<br>`)}
     <b>Enviado:</b> ${esc(fmtDate(o.orderedAt||o.createdAt))} · <b>Última consulta real:</b> ${esc(fmtDate(o.lastCheckedAt||o.updatedAt))}
     ${publicOrderError(o.lastError)?`<br><span class="smm-order-error">⚠️ ${esc(publicOrderError(o.lastError))}</span>`:''}
    </p>${(o.providerOrder||o.ownService)?`<button class="btn smm-order-refresh" data-order="${esc(o.id)}" type="button">↻ Consultar este pedido</button>`:''}</details>
   </article>`;};
  box.innerHTML=`<section class="smm-easy smm-one smm-orders">
   <div class="smm-orders-head"><div><b>${state.admin?'Pedidos · Admin':'Mis pedidos'}</b><small>Resumen claro · actualizado ${esc(fmtDate(d.checkedAt))}</small></div><button class="btn" id="ordersRefresh" type="button">↻ Actualizar</button></div>
   <div class="smm-incident-tabs smm-orders-tabs">
    <button type="button" data-orders-tab="curso" class="${tab==='curso'?'active':''}">▶️ En curso · ${active.length}</button>
    <button type="button" id="openIncidentsTab">⚠️ Incidencias${d.openIncidents?' · '+d.openIncidents:''}</button>
    <button type="button" data-orders-tab="completados" class="${tab==='completados'?'active':''}">✅ Completados/archivados · ${done.length}</button>
   </div>
   ${list.length?list.map(card).join(''):`<p class="muted">${tab==='completados'?'Aún no hay pedidos completados.':'✅ Nada en curso. Tus pedidos listos están en Completados.'}</p>`}
  </section>`;
  if(cached){const h=box.querySelector('.smm-orders-head small');if(h)h.textContent+=' · mostrando último dato, actualizando…';}
  if(hadOrders)window.scrollTo(0,scrollY);
  document.getElementById('ordersRefresh').onclick=()=>openOrders(true);document.getElementById('openIncidentsTab').onclick=()=>openIncidents(true);
  box.querySelectorAll('[data-orders-tab]').forEach(b=>b.onclick=()=>{window.__ordersTab=b.dataset.ordersTab;paintOrders(box,ordersCacheData,false);});
  box.querySelectorAll('.smm-order-refresh').forEach(b=>b.onclick=async()=>{b.disabled=true;b.textContent='Consultando KraveAI…';try{await api('order-status',{id:b.dataset.order},30000);openOrders(false);}catch(e){showToast('❌ '+e.message);b.disabled=false;b.textContent='↻ Consultar este pedido';}});
  box.querySelectorAll('.smm-order-retry').forEach(b=>b.onclick=async()=>{const o=(ordersCacheData?.orders||[]).find(x=>String(x.id)===b.dataset.retryFailed);if(!o||!state.admin)return;const body=`Cliente: <b>${esc(o.accountName||o.username)} (@${esc(o.username)})</b><br>Servicio: <b>${esc(brandText(o.serviceName||'Pedido KraveAI'))}</b> (#${esc(o.service)})<br>Cantidad: <b>${Number(o.quantity||0).toLocaleString('es-MX')}</b><br>Se cobrarán los coins originales: <b>🪙 ${coinsFmt(o.coinsCharged)} coins</b>.<br>Si no se acepta, se regresan automáticamente.`;const ok=window.kraveConfirmDecision?await window.kraveConfirmDecision({title:'¿Reenviar este pedido?',body,yes:'Sí, reenviar y cobrar coins',no:'No, volver'}):false;if(!ok)return;b.disabled=true;b.textContent='Reenviando…';try{const d=await api('admin-retry-failed-order',{id:o.id,confirm:true},45000);showToast('✅ Pedido #'+d.order+' reenviado · 🪙 '+coinsFmt(d.coinsCharged??o.coinsCharged)+' coins cobrados a @'+o.username);await openOrders(true);}catch(e){showToast('❌ '+brandText(e.message));await openOrders(true);}});
  box.querySelectorAll('.smm-order-repeat').forEach(b=>b.onclick=async()=>{const o=(ordersCacheData?.orders||[]).find(x=>String(x.id)===b.dataset.repeat);if(!o)return;if(o.freeFire){state.network='freefire';state.group='freefire|likes';state.ffPackage=o.ffPackageId||'ff-220';state.ffUid=o.ffUid||'';state.ffRegion=o.ffRegion||'NA';state.ffConfirm=false;state.ffRequestId='';const nt=document.getElementById('networkTitle');if(nt)nt.textContent='Nuevo pedido · Free Fire';showView('network');if(!state.services.length)await load();else render();showToast('Pedido listo para revisar y enviar ↻');return;}kraveSaveLink(o.link);if(!state.services.length)await load();const svc=state.services.find(x=>x.id===Number(o.service));state.network=o.network||svc?.network||'instagram';state.group=o.combo?((o.network||'instagram')+'|combo'):(svc?svc.network+'|'+svc.type:state.group);state.selected=svc?.id??null;state.link=o.link||'';state.comboLink=o.link||'';state.comboLinks={...(state.comboLinks||{}),[o.network||'instagram']:o.link||''};state.quantity=Number(o.quantity)||null;state.expanded=false;const nt=document.getElementById('networkTitle');if(nt)nt.textContent='Nuevo pedido · '+(NET_ES[state.network]||state.network);showView('network');render();showToast('Pedido listo para revisar y enviar ↻');});
  box.querySelectorAll('.smm-order-live').forEach(b=>b.onclick=()=>openLiveIncident(b.dataset.live));
  box.querySelectorAll('.smm-order-incident').forEach(b=>b.onclick=()=>openLiveIncident(b.dataset.incident,{form:true}));
}
async function openOrders(refresh=true){
 Object.assign(state,kraveSyncIdentityState());
 if(typeof showView==='function')showView('orders');
 const box=document.getElementById('ordersResults');if(!box)return;
 let cached=null;try{cached=JSON.parse(localStorage.getItem(ordersCacheKey())||'null');}catch(e){}
 if(cached?.orders)paintOrders(box,cached,true);else if(!box.querySelector('.smm-order-card'))box.innerHTML=`<section class="smm-easy smm-one"><div class="muted">Cargando tu seguimiento KraveAI…</div></section>`;
 try{
  const d=await api('orders',{refresh},30000);
  try{localStorage.setItem(ordersCacheKey(),JSON.stringify({orders:(d.orders||[]).slice(0,30),openIncidents:d.openIncidents||0,checkedAt:d.checkedAt}));}catch(e){}
  (d.orders||[]).slice(0,5).forEach(o=>kraveSaveLink(o.link));
  paintOrders(box,d,false);
 }catch(e){
  if(cached?.orders){const h=box.querySelector('.smm-orders-head small');if(h)h.textContent='Último dato real · no se pudo actualizar: '+brandText(e.message);}else{box.innerHTML=`<section class="smm-easy smm-one"><b>📦 Pedidos</b><p>${esc(brandText(e.message))}</p><button class="btn primary" id="ordersRetry" type="button">Reintentar</button></section>`;document.getElementById('ordersRetry').onclick=()=>openOrders(true);}
 }
 clearInterval(ordersTimer);
 const hasActive=(ordersCacheData?.orders||[]).some(o=>!/completed|cancel|refund/i.test(o.providerStatus||o.status||''));
 if(hasActive)ordersTimer=setInterval(()=>{const v=document.getElementById('view-orders');if(v&&v.classList.contains('active')&&!document.hidden)openOrders(true);/* oculto o en otra vista: pausa, no se mata el polling */},20000); /* v265: pedidos activos cada 20 s */
}
let kravePrefetchAt=0;
window.kravePrefetchOrders=async()=>{Object.assign(state,kraveSyncIdentityState());if(!state.admin&&!state.user)return;if(Date.now()-kravePrefetchAt<30000)return;kravePrefetchAt=Date.now();try{const d=await api('orders',{refresh:false},20000);localStorage.setItem(ordersCacheKey(),JSON.stringify({orders:(d.orders||[]).slice(0,30),openIncidents:d.openIncidents||0,checkedAt:d.checkedAt}));}catch(e){}};
document.addEventListener('pointerover',e=>{if(e.target.closest?.('[data-go="orders"]'))window.kravePrefetchOrders();},{passive:true});
document.addEventListener('touchstart',e=>{if(e.target.closest?.('[data-go="orders"]'))window.kravePrefetchOrders();},{passive:true});
window.openOrders=openOrders;
let incidentsTimer=null,liveIncidentState=null;
const INC_TYPES=[['delay','⏳ No inició'],['slow','⚡ Va lento'],['partial','◐ Entrega parcial'],['drop','📉 Caída'],['refill','🔁 Reposición'],['cancel','🚫 Cancelación'],['refund','↩️ Reembolso']];
const incTypeLabel=t=>(INC_TYPES.find(x=>x[0]===t)||[])[1]||'⚠️ Incidencia';
function incidentCard(i){
 const replies=(i.ticketReplies||[]).length?i.ticketReplies:(i.ticketReply?[{text:i.ticketReply,at:i.ticketReplyAt}]:[]);
 return `<article class="smm-order-card smm-incident-card ${i.status==='resolved'?'resolved':''}">
  <div class="smm-order-top"><span class="smm-status ${i.status==='resolved'?'ok':'live'}">${esc(i.stateLabel||'📥 Recibida')}</span><small>${esc(fmtDate(i.updatedAt||i.createdAt))}</small></div>
  <b>${esc(i.label||incTypeLabel(i.type))}</b>
  <p class="smm-order-info">
   <b>Incidencia KraveAI:</b> ${esc(i.id)} · <b>Pedido:</b> ${esc(i.orderCode||'')} · <b>Cantidad:</b> ${Number(i.quantity||0).toLocaleString('es-MX')}${i.percent!=null?' · <b>Avance:</b> '+i.percent+'%':''}<br>
   <b>Servicio:</b> ${esc(i.serviceName?categoryLabel(i.serviceName):'KraveAI')}<br>
   ${i.description?`<b>Tu reclamo:</b> ${esc(i.description)}<br>`:i.detail?`${esc(i.detail)}<br>`:''}
   <b>Estado:</b> ${esc(i.actionLabel||'KraveAI lo está revisando')}<br>
   <b>Siguiente paso:</b> ${esc(i.nextStep||'Kravion lo sigue vigilando.')}<br>
   ${replies.length?replies.map(r=>`<span class="smm-ticket-reply">💬 <b>Respuesta de soporte${r.at?' · '+esc(fmtDate(r.at)):''}:</b> ${esc(brandText(r.text))}</span><br>`).join(''):`<span class="smm-ticket-reply">💬 <b>Sin respuesta todavía</b> · última revisión real: ${esc(fmtDate(i.lastCheckedAt||i.updatedAt||i.createdAt))}</span><br>`}
   <b>Creada:</b> ${esc(fmtDate(i.createdAt))}${i.resolvedAt?' · <b>Resuelta:</b> '+esc(fmtDate(i.resolvedAt)):''}
  </p>
  <button class="btn primary" type="button" data-live-inc="${esc(i.orderId)}" data-live-inc-id="${esc(i.id)}">🔴 Ver en vivo</button>
 </article>`;
}

/* ===== v279 Panel Admin incidencias EN CLARO =====
   Solo Admin. Cada incidencia en palabras simples: qué pasó, qué
   respondieron, qué sigue. Resumen arriba por estado con color.
   Original desplegable. Cliente no lo ve. */
let adminIncFilter={q:'',cat:'todas'};
const INC_CATS={
 esperando:{emoji:'⏳',label:'Esperando respuesta',cls:'wait',next:'No tienes que hacer nada. La guardia sigue preguntando hasta que respondan.'},
 acelerando:{emoji:'⚡',label:'Acelerando',cls:'live',next:'Ya lo pusieron en fila urgente. La guardia vigila que empiece a entregar.'},
 reponiendo:{emoji:'🔁',label:'Reponiendo',cls:'live',next:'Están reponiendo lo que bajó. La guardia vigila que se complete.'},
 cancelado:{emoji:'🚫',label:'Cancelado',cls:'bad',next:'Cancelaron lo no entregado. Sigue la reposición o la devolución, sin cobrar otra vez.'},
 reembolsado:{emoji:'💸',label:'Dinero devuelto',cls:'ok',next:'Ya devolvieron el dinero de lo no entregado. No tienes que hacer nada.'},
 completado:{emoji:'✅',label:'Completado',cls:'ok',next:'Ya quedó entregado. No tienes que hacer nada.'}
};
function incPlainText(x){
 return String(x||'')
  .replace(/reembolso parcial/gi,'devolución de lo no entregado')
  .replace(/parcial(es)?/gi,'que no entregó completo')
  .replace(/aceleración urgente/gi,'fila urgente para entregar más rápido')
  .replace(/agregad[oa] a aceleración/gi,'puesto en fila urgente')
  .replace(/agregad[oa] a reposición/gi,'puesto en reposición')
  .replace(/agregad[oa] a reembolso/gi,'puesto en lista de devolución')
  .replace(/sin reflejar/gi,'todavía no se ve aplicado')
  .replace(/aún se ve[n]?/gi,'todavía se ve')
  .replace(/en trámite/gi,'en proceso')
  .replace(/históricos/gi,'viejos')
  .trim();
}
function incClassify(t){
 const txt=[t.request,t.status,t.subject,(t.messages||[]).map(m=>(m.translated||'')+' '+(m.original||'')).join(' ')].join(' ').toLowerCase();
 if(/reembolso (parcial )?(ya )?(procesado|emitido)|refund (processed|issued|added)|devolución.*(procesad|emitid)|reembolso agregado/.test(txt))return'reembolsado';
 if(/cancelad|cancelled|canceled/.test(txt))return'cancelado';
 if(/completad|completed/.test(txt)&&!/no entreg/.test(txt))return'completado';
 if(/aceleraci|acceleration|speed/.test(txt)&&/agregad|added|urgente|urgent/.test(txt))return'acelerando';
 if(/reposici|refill/.test(txt)&&/agregad|added|en curso|reponiendo/.test(txt))return'reponiendo';
 return'esperando';
}
function incWhatHappened(t){
 const n=(t.providerOrders||[]).length;
 const quien=n>1?`Son ${n} pedidos viejos que no entregaron completo.`:'Este pedido no salió bien.';
 const req=String(t.request||'').toLowerCase();
 if(req.includes('refund'))return quien+' Reclamamos que devuelvan el dinero de lo que no se entregó.';
 if(req.includes('speed'))return quien+' Tardaba o no avanzaba, así que pedimos que lo apuren.';
 if(req.includes('cancel'))return quien+' Estaba atorado en cero, así que pedimos cancelarlo para reenviarlo rápido.';
 if(req.includes('refill'))return quien+' Bajó lo ya entregado, así que pedimos que lo repongan.';
 return quien+' Ya metimos el reclamo y lo estamos siguiendo.';
}
function adminTicketCard(t){
 const cat=incClassify(t),c=INC_CATS[cat];
 const clients=(t.clients||[]).filter(x=>x.username||x.accountName);
 const orders=t.providerOrders||[];
 const support=(t.messages||[]).filter(m=>m.from!=='kraveai'&&m.from!=='sistema');
 const last=support[support.length-1];
 const reply=last?incPlainText(last.translated||last.original):'';
 const msgs=(t.messages||[]).map(m=>`<div class="smm-admin-msg ${m.from==='kraveai'?'mine':''}">
   <small>${m.from==='kraveai'?'📤 Lo que pedimos nosotros':m.from==='sistema'?'🛡️ Aviso del sistema':'💬 Lo que respondieron'}${m.at?' · '+esc(fmtDate(m.at)):''}</small>
   <p>${esc(incPlainText(m.translated||m.original||''))}</p>
   ${m.original&&m.original!==(m.translated||'')?`<details><summary>Ver mensaje original tal cual</summary><p class="smm-admin-original">${esc(m.original)}</p></details>`:''}
  </div>`).join('');
 return `<article class="smm-order-card smm-incident-card smm-admin-ticket inc-${cat}" data-ticket="${esc(t.ticketId)}">
  <div class="smm-order-top"><span class="smm-status ${c.cls} inc-badge">${c.emoji} ${c.label}</span><small>${esc(fmtDate(t.lastMessageAt||t.updatedAt||t.createdAt))}</small></div>
  <p class="inc-line"><b>👤 Cliente:</b> ${clients.length?clients.map(x=>'@'+esc(x.username||x.accountName)).join(', '):'pedidos viejos, sin cliente de la app'}${clients.length&&clients[0].serviceName?' · '+esc(categoryLabel(clients[0].serviceName)):''}</p>
  <p class="inc-line"><b>❓ Qué pasó:</b> ${esc(incWhatHappened(t))}</p>
  <p class="inc-line"><b>💬 Qué respondieron:</b> ${reply?esc(reply):'Todavía no responden nada.'}</p>
  <p class="inc-line inc-next"><b>➡️ Qué sigue:</b> ${esc(c.next)}</p>
  <details class="inc-details"><summary>Ver detalles (reclamo #${esc(t.ticketId)} · ${orders.length} pedido${orders.length===1?'':'s'})</summary>
   <p class="smm-order-info"><b>Pedidos:</b> ${orders.map(x=>'#'+esc(x)).join(', ')||'sin pedido'}<br>
   ${clients.map(x=>`@${esc(x.username||x.accountName||'')} · ${esc(x.orderCode||'')} · ${Number(x.quantity||0).toLocaleString('es-MX')} pedidos${x.percent!=null?' · lleva '+x.percent+'%':''}`).join('<br>')}</p>
   <div class="smm-admin-msgs">${msgs||'<p class="muted">Sin mensajes todavía.</p>'}</div>
  </details>
 </article>`;
}
async function openAdminIncidents(){
 const box=document.getElementById('ordersResults');if(!box)return;
 try{
  const d=await api('admin-incidents',{},30000),all=d.tickets||[];
  const counts={};all.forEach(t=>{const k=incClassify(t);counts[k]=(counts[k]||0)+1;});
  const q=adminIncFilter.q.trim().toLowerCase();
  const list=all.filter(t=>{
   if(adminIncFilter.cat!=='todas'&&incClassify(t)!==adminIncFilter.cat)return false;
   if(!q)return true;
   const hay=[t.ticketId,t.subject,t.request,(t.providerOrders||[]).join(' '),(t.clients||[]).map(c=>[c.username,c.accountName,c.orderCode,c.serviceName].join(' ')).join(' '),(t.messages||[]).map(m=>(m.translated||'')+' '+(m.original||'')).join(' ')].join(' ').toLowerCase();
   return hay.includes(q);
  });
  const chip=(k,label,cls)=>`<button type="button" class="inc-chip ${cls} ${adminIncFilter.cat===k?'active':''}" data-inc-cat="${k}">${label} <b>${k==='todas'?all.length:(counts[k]||0)}</b></button>`;
  box.innerHTML=`<section class="smm-easy smm-one smm-orders">
   <div class="smm-orders-head"><div><b>👑 Incidencias · Admin</b><small>En palabras claras · se actualiza solo cada 15 segundos · solo tú ves esto</small></div><button class="btn" id="incidentsRefresh" type="button">↻ Actualizar</button></div>
   <div class="smm-incident-tabs"><button type="button" id="backOrdersTab">📦 Pedidos</button><button type="button" class="active">⚠️ Incidencias · ${all.length}</button></div>
   <div class="inc-summary">
    ${chip('todas','📋 Todas','')}
    ${chip('esperando','⏳ Esperando respuesta','wait')}
    ${chip('acelerando','⚡ Acelerando','live')}
    ${chip('reponiendo','🔁 Reponiendo','live')}
    ${chip('cancelado','🚫 Cancelado','bad')}
    ${chip('reembolsado','💸 Dinero devuelto','ok')}
    ${chip('completado','✅ Completado','ok')}
   </div>
   <p class="inc-help">Toca un color para ver solo esas. En cada tarjeta: qué pasó, qué respondieron y qué sigue.</p>
   <div class="smm-order-card smm-admin-filters">
    <input id="adminIncSearch" class="input" type="search" placeholder="Buscar cliente, pedido o número de reclamo…" value="${esc(adminIncFilter.q)}">
   </div>
   ${list.length?list.map(adminTicketCard).join(''):'<p class="muted">No hay incidencias en este grupo.</p>'}
  </section>`;
  document.getElementById('incidentsRefresh').onclick=()=>openAdminIncidents();
  document.getElementById('backOrdersTab').onclick=()=>openOrders(true);
  box.querySelectorAll('[data-inc-cat]').forEach(b=>b.onclick=()=>{adminIncFilter.cat=b.dataset.incCat;openAdminIncidents();});
  const search=document.getElementById('adminIncSearch');
  search.oninput=()=>{adminIncFilter.q=search.value;const pos=search.selectionStart;openAdminIncidents().then(()=>{const el=document.getElementById('adminIncSearch');if(el){el.focus();try{el.setSelectionRange(pos,pos);}catch(e){}}});};
 }catch(e){
  box.innerHTML=`<section class="smm-easy smm-one"><b>👑 Incidencias · Admin</b><p>${esc(brandText(e.message))}</p><button class="btn primary" id="incidentsRetry" type="button">Reintentar</button></section>`;
  document.getElementById('incidentsRetry').onclick=()=>openAdminIncidents();
 }
 clearInterval(ordersTimer);clearInterval(incidentsTimer);
 incidentsTimer=setInterval(()=>{const v=document.getElementById('view-orders');if(v&&v.classList.contains('active')&&!document.hidden&&document.getElementById('adminIncSearch')&&!document.activeElement?.id?.includes('adminIncSearch'))openAdminIncidents();else if(!document.getElementById('adminIncSearch'))clearInterval(incidentsTimer);},15000);
}

async function openIncidents(refresh=true){
 Object.assign(state,kraveSyncIdentityState());
 if(typeof showView==='function')showView('orders');
 const box=document.getElementById('ordersResults');if(!box)return;
 if(state.admin)return openAdminIncidents();
 if(!box.querySelector('.smm-incident-card'))box.innerHTML=`<section class="smm-easy smm-one"><div class="muted">Abriendo Incidencias KraveAI…</div></section>`;
 try{
  const d=await api('incidents',{},30000),list=d.incidents||[],orders=d.orders||[];
  box.innerHTML=`<section class="smm-easy smm-one smm-orders">
   <div class="smm-orders-head"><div><b>⚠️ Incidencias KraveAI</b><small>Kravion reclama y sigue tus pedidos en vivo · actualizado ${esc(fmtDate(d.checkedAt))}</small></div><button class="btn" id="incidentsRefresh" type="button">↻ Actualizar</button></div>
   <div class="smm-incident-tabs"><button type="button" id="backOrdersTab">📦 Pedidos</button><button type="button" class="active">⚠️ Incidencias${d.open?' · '+d.open:''}</button></div>
   ${state.admin?`<div class="smm-order-card smm-admin-live"><b>🔴 En vivo ahora · Admin</b>${(d.liveSessions||[]).length?(d.liveSessions||[]).map(x=>`<p class="smm-order-info">@${esc(x.username)} · Pedido ${esc(x.orderCode)} · viendo desde su perfil <button class="btn primary" type="button" data-admin-live="${esc(x.orderId)}" data-admin-live-inc="${esc(x.incidentId||'')}">Ver en vivo</button></p>`).join(''):'<p class="muted">Ningún cliente está viendo en vivo ahorita. Abajo puedes abrir en vivo cualquier incidencia de cualquier cliente.</p>'}<p class="muted">Incidencias abiertas de todos: ${list.filter(i=>!i.closed&&i.status!=='resolved').length}</p></div>`:''}
   <p class="smm-incident-note">🛡️ <b>Protección KraveAI activa:</b> si un pedido tarda, se detiene, baja o queda parcial, Kravion crea la incidencia y la sigue solo. También puedes crear tu reclamo aquí y ver en vivo cómo lo escribe y lo envía.</p>
   <form id="incidentCreateForm" class="smm-order-card smm-incident-form">
    <b>✍️ Nueva incidencia</b>
    <label>Pedido<select id="incOrder" required>${orders.length?orders.map(o=>`<option value="${esc(o.id)}">${esc(o.orderCode)} · ${esc(o.serviceName?categoryLabel(o.serviceName):'KraveAI')} · ${Number(o.quantity||0).toLocaleString('es-MX')}${o.percent!=null?' · '+o.percent+'%':''}</option>`).join(''):'<option value="">Sin pedidos reclamables</option>'}</select></label>
    <label>Tipo<select id="incType">${INC_TYPES.map(([v,l])=>`<option value="${v}">${l}</option>`).join('')}</select></label>
    <label>Descripción<textarea id="incDesc" rows="3" maxlength="600" placeholder="Ejemplo: mi pedido no ha iniciado y ya pasaron varias horas, por favor revísenlo."></textarea></label>
    <button class="btn primary" type="submit" ${orders.length?'':'disabled'}>🔴 Enviar viendo en vivo</button>
    <small class="muted">Al enviar, verás a Kravion escribir tu reclamo en la consola KraveAI y quedará en seguimiento al instante.</small>
   </form>
   ${list.filter(i=>!i.closed&&i.status!=='resolved').length?list.filter(i=>!i.closed&&i.status!=='resolved').map(incidentCard).join(''):'<p class="muted">✅ Sin incidencias abiertas. KraveAI sigue vigilando tus pedidos automáticamente.</p>'}${list.some(i=>i.closed||i.status==='resolved')?`<details class="smm-resolved-incidents"><summary>✅ Resueltas/archivadas · ${list.filter(i=>i.closed||i.status==='resolved').length}</summary>${list.filter(i=>i.closed||i.status==='resolved').map(incidentCard).join('')}</details>`:''}
  </section>`;
  document.getElementById('incidentsRefresh').onclick=()=>openIncidents(true);
  document.getElementById('backOrdersTab').onclick=()=>openOrders(true);
  box.querySelectorAll('[data-live-inc]').forEach(b=>b.onclick=()=>openLiveIncident(b.dataset.liveInc,{incidentId:b.dataset.liveIncId}));
  box.querySelectorAll('[data-admin-live]').forEach(b=>b.onclick=()=>openLiveIncident(b.dataset.adminLive,{incidentId:b.dataset.adminLiveInc||undefined}));
  const form=document.getElementById('incidentCreateForm');
  form.onsubmit=e=>{e.preventDefault();const orderId=document.getElementById('incOrder').value,type=document.getElementById('incType').value,description=document.getElementById('incDesc').value.trim();if(description.length<10){showToast('Cuéntanos un poco más: mínimo 10 caracteres');return;}openLiveIncident(orderId,{create:{type,description}});};
 }catch(e){
  box.innerHTML=`<section class="smm-easy smm-one"><b>⚠️ Incidencias KraveAI</b><p>${esc(brandText(e.message))}</p><button class="btn primary" id="incidentsRetry" type="button">Reintentar</button></section>`;
  document.getElementById('incidentsRetry').onclick=()=>openIncidents(true);
 }
 clearInterval(ordersTimer);clearInterval(incidentsTimer);
 incidentsTimer=setInterval(()=>{const v=document.getElementById('view-orders');if(v&&v.classList.contains('active')&&!document.hidden&&document.getElementById('incidentsRefresh')&&!document.getElementById('kraveLiveIncident'))openIncidents(true);else if(!document.getElementById('incidentsRefresh'))clearInterval(incidentsTimer);},60000);
}
window.openIncidents=openIncidents;

/* ===== Seguimiento en vivo real v256 =====
   No reproduce un guion. Al abrir consulta el estado real y luego
   monitorea cambios. Cursor/escritura solo durante una acción real
   que está ocurriendo en ese momento (crear/enviar una incidencia).
   Nunca se muestra proveedor, costo, saldo ni IDs internos. */
function liveSleep(ms){return new Promise(r=>setTimeout(r,ms));}
async function liveType(el,text,speed=24){if(!el)return;el.textContent='';for(const ch of String(text||'')){if(!document.body.contains(el))return;el.textContent+=ch;await liveSleep(speed);}}
async function liveCursorTo(root,sel){
 const cur=root.querySelector('.krave-live-cursor'),target=typeof sel==='string'?root.querySelector(sel):sel;
 if(!cur||!target)return;const rr=root.getBoundingClientRect(),tr=target.getBoundingClientRect();
 cur.style.transform=`translate(${tr.left-rr.left+Math.min(46,tr.width/2)}px,${tr.top-rr.top+Math.min(20,tr.height/2)}px)`;
 await liveSleep(520);cur.classList.add('click');await liveSleep(180);cur.classList.remove('click');
}
function closeChromiumSession(st){
 if(!st?.browserSessionId||st.browserClosed)return;
 st.browserClosed=true;
 api('live-browser-close',{sessionId:st.browserSessionId},8000).catch(()=>null);
}
function closeLiveIncident(){
 const st=liveIncidentState;
 if(st){(st.timers||[]).forEach(t=>clearInterval(t));st.closed=true;closeChromiumSession(st);if(st.frameListener)window.removeEventListener('message',st.frameListener);}
 const el=document.getElementById('kraveLiveIncident');if(el)el.remove();
 document.body.classList.remove('krave-live-open');liveIncidentState=null;
}
function liveOrderStatusLabel(o){
 const raw=String(o?.status||'').toLowerCase();
 if(/completed/.test(raw))return '✅ Completado';
 if(/partial/.test(raw))return '◐ Parcial';
 if(/in progress|processing|progress/.test(raw))return '▶️ En proceso';
 if(/pending/.test(raw))return '⏳ Pendiente';
 if(/cancel/.test(raw))return '🚫 Cancelado';
 if(/refund/.test(raw))return '↩️ Reembolsado';
 if(/send_failed|error|fail/.test(raw))return '❌ No se envió';
 return '📦 '+(o?.status||'Registrado');
}
function liveSignature(d){
 const o=d?.order||{},i=d?.incident||null;
 return JSON.stringify({os:o.status,del:o.delivered,rem:o.remains,pct:o.percent,ref:o.coinsRefunded,inc:i?{id:i.id,status:i.status,state:i.stateLabel,updated:i.updatedAt,sent:i.sentAt,replies:(i.ticketReplies||[]).length,lastReply:i.ticketReplyAt,history:(i.history||[]).length}:null});
}
function liveChangeText(prev,next){
 const po=prev?.order||{},no=next?.order||{},pi=prev?.incident||null,ni=next?.incident||null,parts=[];
 if(po.status!==no.status)parts.push('pedido: '+liveOrderStatusLabel(po)+' → '+liveOrderStatusLabel(no));
 if(po.delivered!==no.delivered||po.remains!==no.remains)parts.push('entregado '+Number(po.delivered||0).toLocaleString('es-MX')+' → '+Number(no.delivered||0).toLocaleString('es-MX')+', faltan '+Number(no.remains||0).toLocaleString('es-MX'));
 if(!pi&&ni)parts.push('incidencia creada: '+ni.stateLabel);
 else if(pi&&ni&&pi.stateLabel!==ni.stateLabel)parts.push('incidencia: '+pi.stateLabel+' → '+ni.stateLabel);
 if(ni&&(ni.ticketReplies||[]).length>(pi?.ticketReplies||[]).length)parts.push('llegó una respuesta nueva');
 if(Number(no.coinsRefunded||0)>Number(po.coinsRefunded||0))parts.push('coins regresados: '+coinsFmt(no.coinsRefunded));
 return parts.join(' · ')||'se actualizó el seguimiento';
}
function liveHistoryHtml(order,incident){
 let events=Array.isArray(incident?.history)?[...incident.history]:[];
 if(!events.length){
  if(order?.orderedAt||order?.createdAt)events.push({at:order.orderedAt||order.createdAt,label:'📦 Pedido enviado'});
  if(order?.lastCheckedAt)events.push({at:order.lastCheckedAt,label:'🔎 Última consulta real del pedido'});
 }
 if(!events.length)return '<p class="muted">Todavía no hay eventos registrados.</p>';
 return events.map(e=>`<div class="krave-live-history-row"><i>${e.kind==='resolved'?'✓':e.kind==='reply'?'💬':'●'}</i><div><b>${esc(brandText(e.label))}</b><small>${esc(fmtDate(e.at))}</small>${e.text?`<p>${esc(brandText(e.text))}</p>`:''}</div></div>`).join('');
}
function liveSummaryHtml(st,final=false){
 const d=st.data||{},o=d.order||{},i=d.incident||null;
 const changes=st.changes.length?st.changes.map(c=>esc(fmtDate(c.at))+' — '+esc(c.text)).join('<br>'):'Sin cambios durante esta sesión.';
 return `<div class="krave-live-summary"><b>✦ ${final?'Resumen de cierre':'Resumen de esta sesión'}</b>
 <p><b>Qué consulté:</b> el estado real del pedido ${esc(o.orderCode||'')} ${st.checks} ${st.checks===1?'vez':'veces'} desde que abriste el en vivo (${esc(fmtDate(st.openedAt))}).</p>
 <p><b>Qué hice:</b> ${esc(brandText(st.action||'Solo monitoreé; no envié ningún reclamo nuevo.'))}</p>
 <p><b>Qué cambió:</b><br>${changes}</p>
 <p><b>Estado actual:</b> ${esc(brandText(i?i.stateLabel:liveOrderStatusLabel(o)))}${o.percent!=null?' · avance '+o.percent+'%':''}${i&&i.status!=='resolved'?' · todavía no está resuelto':''}.</p>
 <p><b>Qué sigue:</b> ${esc(brandText(i?.nextStep||'Kravion sigue vigilando el pedido y te avisa si cambia.'))}</p>
 <div class="krave-live-summary-btns"><button type="button" class="btn primary" data-live-follow>Ver seguimiento</button><button type="button" class="btn" data-live-ask>Preguntar a Kravion</button><button type="button" class="btn" data-live-close2>Cerrar</button></div></div>`;
}
function wireLiveSummary(root){
 const f=root.querySelector('[data-live-follow]');if(f)f.onclick=async()=>{closeLiveIncident();await openIncidents(true);};
 const a=root.querySelector('[data-live-ask]');if(a)a.onclick=()=>{closeLiveIncident();if(window.kraveOpenSupport)window.kraveOpenSupport();};
 const c=root.querySelector('[data-live-close2]');if(c)c.onclick=closeLiveIncident;
}

async function openLiveIncident(orderId,opts={}){
 Object.assign(state,kraveSyncIdentityState());
 closeLiveIncident();
 const root=document.createElement('div');root.id='kraveLiveIncident';root.className='krave-live-incident';
 root.innerHTML=`<div class="krave-live-shell">
  <div class="krave-live-tabbar"><span class="krave-live-tab">⚠️ Incidencias · KraveAI <i>×</i></span><span class="krave-live-badge" data-live-badge>🔴 En vivo · consultando estado real</span></div>
  <div class="krave-live-bar"><span class="krave-live-nav">‹ › ⟳</span><span class="krave-live-dot"></span><span class="krave-live-url">🔒 kraveai.netlify.app/incidencias</span><button type="button" class="krave-live-close" aria-label="Cerrar">✕</button></div>
  <div class="krave-live-loadbar"><i></i></div>
  <div class="krave-live-body">
   <div class="krave-live-hero"><img src="/mascotas-animadas/kravion-celebracion.webp?v=208" alt="Kravion"><div><b data-live-title>Consultando tu pedido…</b><small class="krave-live-status">Trayendo el estado real, sin reproducir nada.</small></div><span class="krave-live-pulse"></span></div>
   <div class="krave-live-change" data-live-change hidden></div>
   <div class="live-browser-wrap" data-live-browser hidden></div>
   <div class="krave-live-console">
    <div class="krave-live-console-head"><b>⚠️ Seguimiento real</b><span class="krave-live-chip" data-live-clock>—</span></div>
    <div class="krave-live-monitor" data-live-monitor><p class="muted">Consultando…</p></div>
    <div class="krave-live-replies" data-live-replies></div>
    <label>Pedido<div class="krave-live-field" data-live-field="order">—</div></label>
    <label>Tipo de incidencia<div class="krave-live-field" data-live-field="type">—</div></label>
    <label>Reclamo registrado<div class="krave-live-field krave-live-text" data-live-field="desc"><span class="krave-live-typed"></span><span class="krave-live-caret" hidden></span></div></label>
    <button type="button" class="krave-live-send" data-live-send disabled>Consultando…</button>
    <div class="krave-live-actions"><button type="button" class="btn" data-live-refresh>↻ Consultar ahora</button><button type="button" class="btn" data-live-finish>Terminar y ver resumen</button></div>
    <div class="krave-live-result" data-live-result></div>
   </div>
   <div class="krave-live-timeline"><b>Historial real</b><div data-live-history><p class="muted">Cargando historial…</p></div></div>
   <div data-live-summary></div>
  </div>
  <div class="krave-live-cursor" aria-hidden="true">➤</div>
 </div>`;
 document.body.appendChild(root);document.body.classList.add('krave-live-open');
 const st={root,orderId,incidentId:opts.incidentId||null,openedAt:new Date().toISOString(),checks:0,changes:[],action:'',data:null,signature:null,timers:[],closed:false,creating:!!opts.create,finished:false};
 liveIncidentState=st;
 root.querySelector('.krave-live-close').onclick=closeLiveIncident;
 const status=t=>{const el=root.querySelector('.krave-live-status');if(el)el.textContent=t;};
 const field=n=>root.querySelector(`[data-live-field="${n}"]`);
 const clock=()=>{
  if(st.closed||!document.body.contains(root))return;
  const el=root.querySelector('[data-live-clock]');if(!el)return;
  const now=new Date(),last=st.data?.checkedAt?new Date(st.data.checkedAt):null;
  const ago=last?Math.max(0,Math.round((now-last)/1000)):null;
  el.textContent='Hora actual '+now.toLocaleTimeString('es-MX',{hour:'numeric',minute:'2-digit',second:'2-digit'})+(ago!=null?' · última consulta hace '+ago+' s':'');
 };
 const renderSummary=(final=false)=>{
  const box=root.querySelector('[data-live-summary]');
  if(box){box.innerHTML=liveSummaryHtml(st,final);wireLiveSummary(root);}
 };
 const render=(d)=>{
  st.data=d;st.incidentId=d.incident?.id||st.incidentId;
  const o=d.order||{},i=d.incident||null;
  const orderLabel=`${o.orderCode||''} · ${o.serviceName?categoryLabel(o.serviceName):'KraveAI'} · ${Number(o.quantity||0).toLocaleString('es-MX')}`;
  field('order').textContent=orderLabel;
  field('type').textContent=i?brandText(i.label||incTypeLabel(i.type)):'Sin incidencia abierta · protección activa';
  const typed=root.querySelector('.krave-live-typed');
  if(!st.creating)typed.textContent=i?brandText(i.description||i.detail||i.actionLabel||'Incidencia registrada en KraveAI.'):'Todavía no hay reclamo en este pedido. Kravion lo vigila y crea incidencia solo si tarda, baja o queda parcial.';
  const replies=i?((i.ticketReplies||[]).length?i.ticketReplies:(i.ticketReply?[{text:i.ticketReply,at:i.ticketReplyAt}]:[])):[];
  const lastReply=replies[replies.length-1]||null;
  root.querySelector('[data-live-monitor]').innerHTML=`
   <div><small>Estado del pedido</small><b>${esc(liveOrderStatusLabel(o))}</b></div>
   <div><small>Avance real</small><b>${o.percent!=null?o.percent+'%':'—'}</b><span>Entregado ${o.delivered==null?'—':Number(o.delivered).toLocaleString('es-MX')} / ${Number(o.quantity||0).toLocaleString('es-MX')} · Faltan ${o.remains==null?'—':Number(o.remains).toLocaleString('es-MX')}</span></div>
   <div><small>Incidencia</small><b>${esc(brandText(i?i.stateLabel:'🛡️ Bajo vigilancia'))}</b><span>${esc(brandText(i?(i.actionLabel||''): 'Sin incidencia abierta'))}</span></div>
   <div><small>Última actualización real</small><b>${esc(fmtDate(o.lastCheckedAt||i?.updatedAt||d.checkedAt))}</b><span>Consulta de esta pantalla: ${esc(fmtDate(d.checkedAt))}${d.refreshed?' · recién consultado':' · dato guardado reciente'}</span></div>
   <div><small>Última respuesta</small><b>${lastReply?esc(fmtDate(lastReply.at)):'Sin respuesta todavía'}</b>${lastReply?`<span>${esc(brandText(lastReply.text))}</span>`:''}</div>
   <div><small>Siguiente paso</small><b>${esc(brandText(i?.nextStep||'Kravion sigue vigilando y te avisa si cambia.'))}</b></div>`;
  root.querySelector('[data-live-replies]').innerHTML=i?(replies.length?replies.map(r=>`<div class="smm-ticket-reply">💬 <b>Respuesta de soporte KraveAI · ${esc(fmtDate(r.at))}</b><br>${esc(brandText(r.text))}</div>`).join(''):`<div class="smm-ticket-reply">💬 <b>Sin respuesta todavía</b> · última revisión real: ${esc(fmtDate(o.lastCheckedAt||i.updatedAt||d.checkedAt))}</div>`):'';
  root.querySelector('[data-live-history]').innerHTML=liveHistoryHtml(o,i);
  const send=root.querySelector('[data-live-send]');
  send.textContent=i?brandText(i.stateLabel):'🛡️ Bajo vigilancia · sin reclamo abierto';
  send.classList.toggle('sent',!!i);
  const title=root.querySelector('[data-live-title]');
  if(title)title.textContent=st.creating?'Kravion está enviando tu reclamo':(i?'En vivo · monitoreando tu incidencia':'En vivo · monitoreando tu pedido');
  const badge=root.querySelector('[data-live-badge]');
  if(badge)badge.textContent=st.finished?'Resumen de cierre':(st.browserLive?'🔴 Chromium real · en vivo':'🔴 En vivo · monitoreando');
  if(!st.creating&&!st.finished)status(i?'Esto es el estado real actual. Si cambia mientras miras, lo verás aquí con la hora.':'Esto es el estado real actual de tu pedido. No se está enviando ningún reclamo nuevo.');
  renderSummary(st.finished);
  clock();
 };
 const fetchLive=async(force=false)=>{
  const d=await api('live-status',{orderId,incidentId:st.incidentId,force},30000);
  st.checks++;
  const sig=liveSignature(d);
  if(st.data&&st.signature&&sig!==st.signature){
   const text=liveChangeText(st.data,d),at=new Date().toISOString();
   st.changes.push({at,text});
   const banner=root.querySelector('[data-live-change]');
   if(banner){banner.hidden=false;banner.innerHTML='🔔 <b>Cambio detectado '+esc(fmtDate(at))+':</b> '+esc(text);}
   status('Cambio real detectado: '+text);
  }
  st.signature=sig;
  render(d);
  return d;
 };
 root.querySelector('[data-live-refresh]').onclick=async()=>{
  if(st.creating||st.finished)return;
  const btn=root.querySelector('[data-live-refresh]');btn.disabled=true;btn.textContent='Consultando ahora…';
  root.classList.add('is-refreshing');status('Consultando el estado real ahora…');
  try{await fetchLive(true);if(!st.changes.length)status('Consulta hecha: sin cambios desde que abriste el en vivo. Sigo monitoreando.');}
  catch(e){status('No se pudo consultar: '+brandText(e.message));}
  finally{btn.disabled=false;btn.textContent='↻ Consultar ahora';root.classList.remove('is-refreshing');}
 };
 root.querySelector('[data-live-finish]').onclick=()=>{
  st.finished=true;root.classList.add('finished');st.timers.forEach(t=>clearInterval(t));st.timers=[];closeChromiumSession(st);
  status('Sesión terminada. Este es el resumen real de lo que pasó mientras mirabas.');
  if(st.data)render(st.data);else renderSummary(true);
  root.querySelector('[data-live-summary]')?.scrollIntoView({behavior:'smooth',block:'start'});
 };
 try{
  const first=await fetchLive(true);
  let browser=null,browserHandledCreate=false;
  try{
   browser=await api('live-browser-session',{orderId,incidentId:st.incidentId||undefined,create:opts.create||undefined},30000);
   if(browser?.incident?.id)st.incidentId=browser.incident.id;
   browserHandledCreate=!!(browser&&(browser.created||browser.duplicate));
   const bw=root.querySelector('[data-live-browser]');
   const showFallback=(reason,code)=>{
    root.classList.remove('browser-live');st.browserLive=false;
    const badge=root.querySelector('[data-live-badge]');if(badge)badge.textContent='🔴 En vivo · monitoreando';
    status(reason);
    if(bw){bw.hidden=false;bw.innerHTML='<div class="live-browser-fallback"><div class="live-browser-head"><strong>Vista interna de respaldo</strong><span>'+esc(brandText(reason))+(code?' · código '+esc(code):'')+'</span></div><button type="button" class="btn primary" data-live-retry-chromium>↻ Reintentar Chromium real</button></div>';
     bw.querySelector('[data-live-retry-chromium]').onclick=()=>openLiveIncident(orderId,{incidentId:st.incidentId});}
   };
   if(browser?.viewerUrl&&bw){
    st.browserSessionId=browser.sessionId||null;st.browserClosed=false;st.frames=0;
    bw.hidden=false;
    bw.innerHTML='<div class="live-browser-head"><strong>🔴 Chromium real en vivo</strong><span data-live-frame-count>Conectando navegador en la nube…</span></div><iframe class="live-browser-frame" title="Chromium real KraveAI en vivo" src="'+esc(browser.viewerUrl)+'" loading="eager" referrerpolicy="no-referrer" allow="autoplay"></iframe>';
    root.classList.add('browser-live');
    status('Abriendo Chromium real: Kravion entrará a Incidencias y se verá trabajando.');
    st.frameListener=e=>{
     if(e.origin!=='https://kraveai-live-relay.karmeang99.workers.dev'||e.data?.source!=='kraveai-live-viewer'||st.closed)return;
     if(e.data.type==='frame'){
      st.frames=Number(e.data.frames||st.frames+1);st.browserLive=true;
      const fc=root.querySelector('[data-live-frame-count]');if(fc)fc.textContent='Solo lectura · frames recibidos: '+st.frames;
      const badge=root.querySelector('[data-live-badge]');if(badge)badge.textContent='🔴 Chromium real · en vivo';
      if(st.frames===1)status(opts.create&&browser.created?'Chromium real trabajando: Kravion escribe tu incidencia ahora.':'Chromium real trabajando: Kravion consulta tu caso ahora, sin repetir el reclamo.');
     }else if(e.data.type==='state'){
      const fc=root.querySelector('[data-live-frame-count]');if(fc&&st.frames)fc.textContent='Solo lectura · '+brandText(e.data.state||'en vivo')+' · frames: '+st.frames;
     }else if(e.data.type==='error'&&!st.frames){
      closeChromiumSession(st);showFallback('No llegaron frames del Chromium real: '+brandText(e.data.error||'error de conexión')+'. Sigo con monitoreo interno real.','sin_frames');
     }
    };
    window.addEventListener('message',st.frameListener);
    st.timers.push(setTimeout(()=>{
     if(!st.closed&&!st.finished&&!st.frames){closeChromiumSession(st);showFallback('El Chromium real no mandó frames en 12 segundos; sigues con el monitoreo interno real.','sin_frames');}
    },12000));
   }else if(browser?.fallback){
    showFallback(browser.message||'Chromium no disponible; monitoreo interno real activo.',browser.relayStatus||browser.fallbackReason);
   }
   if(browser?.created){st.creating=false;st.action='Escribí y envié tu reclamo en esta sesión en el Chromium real; quedó en seguimiento al instante.';await fetchLive(true);}
   if(browser?.duplicate){st.creating=false;st.action='Confirmé que ya estaba abierta y no dupliqué el reclamo.';await fetchLive(true);}
  }catch(e){browser=null;const bw=root.querySelector('[data-live-browser]');const reason='No se pudo abrir el Chromium real: '+brandText(e.message)+'. Sigo con el monitoreo interno real.';status(reason);if(bw){bw.hidden=false;bw.innerHTML='<div class="live-browser-fallback"><div class="live-browser-head"><strong>Vista interna de respaldo</strong><span>'+esc(reason)+'</span></div><button type="button" class="btn primary" data-live-retry-chromium>↻ Reintentar Chromium real</button></div>';bw.querySelector('[data-live-retry-chromium]').onclick=()=>openLiveIncident(orderId,{incidentId:st.incidentId});}}
  if(opts.create&&!browserHandledCreate){
   const {type,description}=opts.create;
   root.classList.add('is-creating');
   root.querySelector('.krave-live-caret').hidden=false;
   field('type').textContent='—';
   status('Acción real en curso: Kravion está creando tu incidencia…');
   await liveCursorTo(root,field('type'));field('type').textContent=incTypeLabel(type);
   const savePromise=api('incident-create',{orderId,type,description},30000);
   status('Escribiendo tu reclamo ahora…');await liveCursorTo(root,field('desc'));
   await liveType(root.querySelector('.krave-live-typed'),description,22);
   status('Enviando incidencia ahora…');await liveCursorTo(root,'[data-live-send]');
   const d=await savePromise;
   st.creating=false;root.classList.remove('is-creating');root.querySelector('.krave-live-caret').hidden=true;
   st.incidentId=d.incident?.id||st.incidentId;
   st.action=d.duplicate?'Confirmé que ya estaba abierta y no dupliqué el reclamo.':'Escribí y envié tu reclamo en esta sesión; quedó en seguimiento al instante.';
   const after=await fetchLive(true);
   const banner=root.querySelector('[data-live-change]');
   if(banner){banner.hidden=false;banner.innerHTML='✅ <b>'+esc(d.duplicate?'Ya estaba abierta, no se duplicó':'Incidencia recibida')+' · '+esc(fmtDate(new Date().toISOString()))+'</b> '+esc(d.message||'');}
   status('Reclamo registrado. Ahora sí: en vivo monitoreando cambios reales.');
   showToast(d.duplicate?'Ya tienes esta incidencia abierta':'✅ Incidencia recibida en KraveAI');
  }else if(opts.form&&!first.incident){
   const result=root.querySelector('[data-live-result]');
   result.innerHTML=`<button type="button" class="btn primary" data-live-go-form>✍️ Crear incidencia</button>`;
   result.querySelector('[data-live-go-form]').onclick=async()=>{closeLiveIncident();await openIncidents(true);const sel=document.getElementById('incOrder');if(sel)sel.value=orderId;document.getElementById('incDesc')?.focus();};
  }
  if(!st.finished){
   st.timers.push(setInterval(clock,1000));
   st.timers.push(setInterval(async()=>{
    if(st.closed||st.finished||st.creating||document.hidden||!document.body.contains(root))return;
    try{await fetchLive(false);}catch(e){status('Monitoreando · no se pudo actualizar: '+brandText(e.message));}
   },12000));
  }
 }catch(e){
  status('No se pudo abrir el seguimiento');
  const box=root.querySelector('[data-live-result]');if(box)box.innerHTML=`<b>⚠️ ${esc(brandText(e.message))}</b>`;
 }
}
window.openLiveIncident=openLiveIncident;

document.addEventListener('click',e=>{if(e.target.closest&&e.target.closest('[data-go="orders"]'))setTimeout(()=>openOrders(true),0);});


const RECHARGE_METHODS=[['bank','🏦 Banco / transferencia'],['card','💳 Tarjeta'],['binance','🟡 Binance Pay'],['usdt','💵 USDT']];
const methodLabel=m=>(RECHARGE_METHODS.find(x=>x[0]===m)||RECHARGE_METHODS[0])[1];
const bankCfg=b=>({...b,cardLink:b?.cardLink||b?.card||'',binancePayId:b?.binancePayId||b?.binanceId||'',usdtRateMXN:Number(b?.usdtRateMXN||b?.usdtRate)||19});
const methodConfigured=(raw,m)=>{const b=bankCfg(raw||{});const configured=m==='bank'?!!(b.clabe||b.account):m==='card'?!!b.cardLink:m==='binance'?!!b.binancePayId:!!b.usdtAddress;if(!configured)return false;try{if(sessionStorage.getItem('krave_admin')&&sessionStorage.getItem('krave_identity_mode')!=='user')return true;const u=JSON.parse(localStorage.getItem('krave_user_profile')||'{}');const pm=window.kravePermsOf?window.kravePermsOf(u):{pay:{bank:!['pasu','alejandro'].includes(String(u.username||'').toLowerCase())}};return pm.pay[m]!==false;}catch(e){return true;}};
const dueOf=(raw,m,coins)=>{const b=bankCfg(raw||{}),mxn=coins/COINS_PER_MXN;return(m==='binance'||m==='usdt')?{amount:Math.round(mxn/(Number(b.usdtRateMXN)||19)*10000)/10000,text:(Math.round(mxn/(Number(b.usdtRateMXN)||19)*10000)/10000).toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:4})+' USDT'}:{amount:mxn,text:mxnFmt(mxn)};};
function methodDest(raw,m){
 const b=bankCfg(raw||{});
 if(!methodConfigured(b,m))return `<p>Este método no está disponible.</p>`;
 if(m==='bank')return `<p><b>Banco:</b> ${esc(b.bank||'—')}<br><b>Titular:</b> ${esc(b.holder||'—')}<br>${b.clabe?`<b>CLABE:</b> ${esc(b.clabe)} <button type="button" class="btn smm-copy" data-copy="${esc(b.clabe)}">Copiar CLABE</button><br>`:''}${b.account?`<b>Cuenta:</b> ${esc(b.account)} <button type="button" class="btn smm-copy" data-copy="${esc(b.account)}">Copiar cuenta</button><br>`:''}</p>`;
 if(m==='card')return `<p>Paga con tarjeta en el enlace seguro de Admin:<br><a class="btn primary" target="_blank" rel="noopener" href="${esc(b.cardLink)}">💳 Pagar con tarjeta</a><br><small>Pon tu código único como referencia/nota si te lo pide.</small></p>`;
 if(m==='binance')return `<p><b>Binance Pay ID:</b> ${esc(b.binancePayId)} <button type="button" class="btn smm-copy" data-copy="${esc(b.binancePayId)}">Copiar ID</button><br><small>Paga en USDT y pon tu código único en la nota.</small></p>`;
 return `<p><b>Wallet USDT:</b> ${esc(b.usdtAddress)} <button type="button" class="btn smm-copy" data-copy="${esc(b.usdtAddress)}">Copiar wallet</button><br>${b.usdtNetwork?`<b>Red:</b> ${esc(b.usdtNetwork)}<br>`:''}<small>Envía solo USDT por esa red y guarda tu comprobante/TxID.</small></p>`;
}
function ensureResultsView(title,sub,navKey){
 const host=document.getElementById('networkServices')||document.getElementById('netServices');
 if(navKey&&window.kraveSetNav)window.kraveSetNav(navKey);
 if(typeof showView==='function')showView('network');
 const titleEl=document.getElementById('networkTitle'),subEl=document.getElementById('networkSub');
 if(titleEl){titleEl.textContent=title;titleEl.dataset.network='';}
 if(subEl)subEl.textContent=sub;
 let box=document.getElementById('smmResults');
 if(!box&&host){host.innerHTML='<div id="smmResults" class="smm-results"></div>';box=document.getElementById('smmResults');}
 return box;
}
async function openWallet(prefill=''){
 Object.assign(state,kraveSyncIdentityState());
 const box=ensureResultsView('Mis coins','Saldo y recarga en coins','coins');
 if(!box)return;
 if(state.admin){box.innerHTML='<section class="smm-easy smm-one"><b>🪙 Coins de clientes</b><p>Admin controla clientes, coins, pagos por código y pedidos en Cuentas.</p><button class="btn" id="walletBack">← Volver</button></section>';document.getElementById('walletBack').onclick=()=>showView('home');return;}
 if(!state.user){box.innerHTML='<section class="smm-easy smm-one"><b>🪙 Mis coins</b><p>Inicia sesión con tu cuenta para recargar.</p></section>';return;}
 box.innerHTML='<section class="smm-easy smm-one"><div class="muted">Cargando tu saldo…</div></section>';
 try{
  const d=await api('wallet',{},20000);state.wallet=d.wallet;if(d.permissions){try{const u=JSON.parse(localStorage.getItem('krave_user_profile')||'{}');u.permissions=d.permissions;u.canViewClients=!!(d.permissions.clients&&d.permissions.vip);localStorage.setItem('krave_user_profile',JSON.stringify(u));if(window.kraveRefreshAccessUI)window.kraveRefreshAccessUI();}catch(e){}}const level=d.level||d.wallet.level||null;const minRecharge=Number(level?.minRecharge||MIN_RECHARGE_COINS);if(window.kraveUpdateCoinMeter)window.kraveUpdateCoinMeter(d.wallet);if(level&&window.kraveApplyLevel)window.kraveApplyLevel(level);
  const bank=bankCfg(d.bank||{}),configuredMethods=RECHARGE_METHODS.filter(([v])=>methodConfigured(bank,v));
  const visibleRecharges=(d.recharges||[]).filter(r=>r.status==='receipt_uploaded'||(r.status==='pending'&&methodConfigured(bank,r.method||'bank')&&!(r.expiresAt&&Date.parse(r.expiresAt)<=Date.now()))).sort((a,b)=>Date.parse(b.createdAt||0)-Date.parse(a.createdAt||0)).slice(0,1);
  const txLabel={recharge:'Recarga aprobada',order:'Pedido',refund:'Reembolso',admin_adjust:'Ajuste Admin'};
  box.innerHTML=`<section class="smm-easy smm-one smm-wallet">
   <button class="btn" id="walletBack">← Volver</button>
   <div class="smm-wallet-hero"><span>🪙</span><div><small>Saldo Krave Coins</small><b id="walletBalanceCoins">${coinsFmt(d.wallet.coins)} coins</b></div></div>
   ${level?`<div class="krave-level-card lvl-${esc(level.id)}"><div class="krave-level-top"><span class="krave-level-badge">◆ ${esc(level.name)}${level.rank>0?' VIP':''}</span><b>${coinsFmt(level.spentCoins)} coins gastados</b></div><div class="krave-level-track"><i style="width:${Number(level.progress||0)}%"></i></div><small>${level.next?'Te faltan '+coinsFmt(level.next.missingCoins)+' coins gastados para '+esc(level.next.name)+' ('+coinsFmt(level.next.minSpent)+' en total)':'Nivel máximo alcanzado ✦'} · prioridad ${esc(level.priority)} · recarga desde ${coinsFmt(minRecharge)} coins</small></div>`:''}
   <b>Recargar coins</b><p class="muted">Elige método y coins, paga el monto exacto, sube tu comprobante y Admin aprueba tus coins.</p>
   <label class="smm-field"><span>Método de pago</span><select class="input" id="rechargeMethod">${configuredMethods.length?configuredMethods.map(([v,l])=>`<option value="${v}">${l}</option>`).join(''):'<option value="">Sin métodos disponibles</option>'}</select></label>
   <div class="smm-payment" id="rechargeDest"></div>
   <div class="smm-coin-presets">${[...new Set([minRecharge,10000,30000,50000,100000])].map(v=>`<button type="button" data-amount="${v}">🪙 ${v.toLocaleString('es-MX')} coins</button>`).join('')}</div>
   <label class="smm-field"><span>Coins que quieres recargar</span><input class="input" id="rechargeAmount" type="number" min="${minRecharge}" step="500" inputmode="numeric" placeholder="Ej. 10000" value="${esc(Math.max(minRecharge,Math.round(Number(prefill)||0)||minRecharge))}"><small id="rechargeCoinsHint"></small></label>
   <button class="btn primary smm-send" id="rechargeCreate" ${configuredMethods.length?'':'disabled'}>Generar código de recarga</button>
   <div id="rechargeBox"></div>
   ${visibleRecharges.length?`<div id="myRecharges"><b>Mis recargas</b>${visibleRecharges.map(r=>`<div class="smm-payrow"><b>${esc(r.code)} · ${coinsFmt(r.coins)} coins</b><p><b>Método:</b> ${esc(r.methodLabel||methodLabel(r.method||'bank'))}</p>${r.status==='pending'?`<p>Paga exactamente <b>${r.amountDue!=null?esc(Number(r.amountDue).toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:4}))+' '+esc(r.currencyDue||'MXN'):mxnFmt(Number(r.coins||0)/COINS_PER_MXN)}</b></p>${methodConfigured(bank,r.method||'bank')?methodDest(bank,r.method||'bank'):'<p>Comprobante recibido; Admin lo está revisando.</p>'}<p><b>Concepto/código único:</b> ${esc(r.code)} <button type="button" class="btn smm-copy" data-copy="${esc(r.code)}">Copiar</button></p>`:''}<p>Estado: <b>${esc({pending:'esperando pago',receipt_uploaded:'comprobante recibido · esperando aprobación Admin',approved:'aprobada · coins acreditados',rejected:'rechazada',cancelled:'cancelada'}[r.status]||r.status)}</b> · ${esc(fmtDate(r.createdAt))}</p>${r.status==='pending'?`<label>Comprobante<input class="input recharge-file" data-code="${esc(r.code)}" type="file" accept="image/png,image/jpeg,image/webp,application/pdf"></label><button class="btn recharge-upload" data-code="${esc(r.code)}">Enviar comprobante</button>`:''}</div>`).join('')}</div>`:''}
   ${d.wallet.transactions?.length?`<b>Movimientos</b><div class="smm-tx-list">${d.wallet.transactions.map(t=>`<div><span><b>${esc(txLabel[t.type]||t.type)}</b><small>${esc(fmtDate(t.createdAt))}${t.note?' · '+esc(brandText(t.note)):''}</small></span><b class="${t.coins>=0?'plus':'minus'}">${t.coins>=0?'+':'−'}${coinsFmt(Math.abs(t.coins))}</b></div>`).join('')}</div>`:''}
  </section>`;
  document.getElementById('walletBack').onclick=()=>showView('home');
  box.querySelectorAll('.smm-copy').forEach(x=>x.onclick=()=>navigator.clipboard?.writeText(x.dataset.copy).then(()=>showToast('Copiado ✓')));
  const rechargeInput=document.getElementById('rechargeAmount'),rechargeHint=document.getElementById('rechargeCoinsHint'),rechargeMethod=document.getElementById('rechargeMethod'),rechargeDest=document.getElementById('rechargeDest');
  const bindCopy=()=>box.querySelectorAll('.smm-copy').forEach(x=>x.onclick=()=>navigator.clipboard?.writeText(x.dataset.copy).then(()=>showToast('Copiado ✓')));
  const syncRechargeHint=()=>{const v=Math.max(0,Math.round(Number(rechargeInput.value||0))),m=rechargeMethod.value,valid=v>=minRecharge,createBtn=document.getElementById('rechargeCreate');box.querySelectorAll('[data-amount]').forEach(b=>{const on=Number(b.dataset.amount)===v;b.classList.toggle('active',on);b.setAttribute('aria-pressed',on?'true':'false');});if(createBtn)createBtn.disabled=!m||!valid;if(!m){rechargeDest.innerHTML='<b>Sin métodos disponibles</b><p>Admin está configurando los métodos de recarga.</p>';rechargeHint.textContent='';return;}rechargeDest.innerHTML=`<b>${methodLabel(m)}</b>${valid?`<p>Paga exactamente <b>${dueOf(bank,m,v).text}</b> · recibes <b>🪙 ${coinsFmt(v)} coins</b></p>`:''}${methodDest(bank,m)}<small>Al generar se crea tu código real y único: KRAVE-${valid?v:minRecharge}- seguido de 6 letras y números aleatorios.</small>`;bindCopy();rechargeHint.innerHTML=valid?`🪙 <b>${coinsFmt(v)} coins</b> = paga exactamente <b>${dueOf(bank,m,v).text}</b> por ${methodLabel(m)}. Admin aprueba tu comprobante y se acreditan tus coins.`:`Recarga mínima <b>${coinsFmt(minRecharge)} coins</b> para tu nivel.`;};
  const clearStaleRecharge=()=>{const b=document.getElementById('rechargeBox');if(b)b.innerHTML='';};
  rechargeMethod.onchange=()=>{clearStaleRecharge();syncRechargeHint();};
  rechargeInput.oninput=()=>{clearStaleRecharge();syncRechargeHint();};rechargeInput.onchange=syncRechargeHint;syncRechargeHint();
  box.querySelectorAll('[data-amount]').forEach(b=>b.onclick=()=>{rechargeInput.value=b.dataset.amount;clearStaleRecharge();syncRechargeHint();});
  const bindUploads=()=>box.querySelectorAll('.recharge-upload').forEach(btn=>btn.onclick=async()=>{
   const input=box.querySelector(`.recharge-file[data-code="${btn.dataset.code}"]`),f=input?.files[0];
   if(!f)return showToast('Elige el comprobante');if(f.size>1300000)return showToast('Comprobante mayor a 1.3 MB');
   btn.disabled=true;btn.textContent='Subiendo…';
   const dataUrl=await new Promise(r=>{const fr=new FileReader();fr.onload=()=>r(fr.result);fr.readAsDataURL(f);});
   try{await api('upload-recharge-receipt',{code:btn.dataset.code,name:f.name,dataUrl},30000);showToast('🧾 Comprobante enviado · Admin recibió el aviso para aprobar tus coins');openWallet();}
   catch(e){showToast('❌ '+e.message);btn.disabled=false;btn.textContent='Enviar comprobante';}
  });
  bindUploads();
  document.getElementById('rechargeCreate').onclick=async e=>{
   const amount=Math.round(Number(document.getElementById('rechargeAmount').value));document.getElementById('rechargeAmount').value=amount||'';syncRechargeHint();
   if(!(amount>=minRecharge))return showToast('Recarga mínima '+coinsFmt(minRecharge)+' coins para tu nivel');
   if(!rechargeMethod.value||!methodConfigured(bank,rechargeMethod.value))return showToast('Ese método no está disponible');
   e.target.disabled=true;e.target.textContent='Generando código…';
   try{
    const method=rechargeMethod.value;const r=await api('create-recharge',{coins:amount,method},20000);const b=bankCfg(r.bank||bank),ok=r.methodConfigured??methodConfigured(b,method),rCoins=Math.round(Number(r.recharge.coins||amount));
    document.getElementById('myRecharges')?.remove();
    document.getElementById('rechargeBox').innerHTML=`<div class="smm-payment"><b>${ok?'✅ Paga y sube tu comprobante':'📦 Recarga registrada'}</b><p>Paga exactamente <b>${esc(Number(r.recharge.amountDue??dueOf(b,method,amount).amount).toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:4}))} ${esc(r.recharge.currencyDue||'MXN')}</b> por <b>${methodLabel(method)}</b>. Tu código único es <b>${esc(r.recharge.code)}</b> — ponlo como concepto/nota. Al aprobar Admin recibes <b>🪙 ${coinsFmt(rCoins)} coins</b>.</p>${methodDest(b,method)}<p><b>Código único:</b> ${esc(r.recharge.code)} <button class="btn smm-copy" data-copy="${esc(r.recharge.code)}">Copiar código</button></p><label>Comprobante<input class="input recharge-file" data-code="${esc(r.recharge.code)}" type="file" accept="image/png,image/jpeg,image/webp,application/pdf"></label><button class="btn primary recharge-upload" data-code="${esc(r.recharge.code)}">Enviar comprobante</button></div>`;
    box.querySelectorAll('.smm-copy').forEach(x=>x.onclick=()=>navigator.clipboard?.writeText(x.dataset.copy).then(()=>showToast('Copiado ✓')));
    bindUploads();
   }catch(err){showToast('❌ '+err.message);}
   e.target.disabled=false;e.target.textContent='Generar código de recarga';
  };
 }catch(e){box.innerHTML=`<section class="smm-easy smm-one"><b>🪙 Mis coins</b><p>${esc(e.message)}</p><button class="btn primary" id="walletRetry">Reintentar</button></section>`;document.getElementById('walletRetry').onclick=()=>openWallet(prefill);}
}
window.openWallet=openWallet;
let walletLiveBusy=false,walletLiveSignature='';
setInterval(async()=>{
 if(document.hidden||walletLiveBusy||sessionStorage.getItem('krave_admin')||!localStorage.getItem('krave_user_session'))return;
 const box=document.getElementById('smmResults'),balance=document.getElementById('walletBalanceCoins');
 if(!box||!balance||!document.getElementById('view-network')?.classList.contains('active'))return;
 if(box.contains(document.activeElement)&&['INPUT','SELECT','TEXTAREA'].includes(document.activeElement.tagName))return;
 if([...box.querySelectorAll('.recharge-file')].some(i=>i.files?.length))return;
 walletLiveBusy=true;
 try{
  const d=await api('wallet',{},15000);state.wallet=d.wallet;if(window.kraveUpdateCoinMeter)window.kraveUpdateCoinMeter(d.wallet);
  balance.textContent=coinsFmt(d.wallet.coins)+' coins';
  const signature=JSON.stringify({coins:d.wallet.coins,tx:(d.wallet.transactions||[]).slice(0,3),r:(d.recharges||[]).map(r=>[r.code,r.status,r.coins])});
  const generated=document.getElementById('rechargeBox')?.textContent.trim();
  if(walletLiveSignature&&signature!==walletLiveSignature&&!generated)openWallet(document.getElementById('rechargeAmount')?.value||'');
  walletLiveSignature=signature;
 }catch(e){}finally{walletLiveBusy=false;}
},30000);

async function openPayments(){
 Object.assign(state,kraveSyncIdentityState());
 if(!state.admin){showToast('Entra como Admin');return;}
 const box=ensureResultsView('Pagos','Métodos de recarga y comprobantes','accounts');
 if(!box)return;
 box.innerHTML='<section class="smm-easy smm-one"><b>🧾 Pagos / Métodos de recarga</b><div class="muted">Cargando métodos…</div></section>';
 let cfg,d,rd;
 try{
  [cfg,d,rd]=await Promise.all([api('payment-config',{},20000),api('payments',{includeReceipt:true},20000),api('recharges',{},20000).catch(()=>({recharges:[]}))]);
 }catch(e){
  box.innerHTML=`<section class="smm-easy smm-one"><button class="btn" id="payBack">← Volver</button><b>🧾 Pagos / Métodos de recarga</b><p>${esc(e.message)}</p><button class="btn primary" id="payRetry" type="button">Reintentar</button></section>`;
  box.querySelectorAll('.smm-payform input').forEach(i=>i.addEventListener('input',()=>{box.dataset.payDirty='1';}));
 document.getElementById('payBack').onclick=()=>showView('home');
  document.getElementById('payRetry').onclick=()=>openPayments();
  return;
 }
 cfg=bankCfg(cfg||{});
 box.innerHTML=`<section class="smm-easy smm-one"><button class="btn" id="payBack">← Volver</button><div><b>💳 Métodos de recarga</b><div class="muted">Banco/tarjeta, Binance Pay y USDT. El cliente verá estos datos y un código único como concepto/nota.</div></div>${rd.pendingReceipts?`<div class="smm-payment"><b>🔔 ${rd.pendingReceipts} comprobante(s) esperando tu aprobación</b><p>Revisa el comprobante y toca “Aprobar y acreditar coins”.</p></div>`:''}
 <div class="smm-payform"><label>Banco<input class="input" id="payBank" value="${esc(cfg.bank||'')}"></label><label>Titular<input class="input" id="payHolder" value="${esc(cfg.holder||'')}"></label><label>CLABE 18 dígitos<input class="input" id="payClabe" inputmode="numeric" value="${esc(cfg.clabe||'')}"></label><label>Cuenta (opcional)<input class="input" id="payAccount" value="${esc(cfg.account||'')}"></label><label>💳 Enlace pago con tarjeta (https://…)<input class="input" id="payCardLink" value="${esc(cfg.cardLink||'')}"></label><label>🟡 Binance Pay ID<input class="input" id="payBinance" value="${esc(cfg.binancePayId||'')}"></label><label>💵 Wallet USDT<input class="input" id="payUsdt" value="${esc(cfg.usdtAddress||'')}"></label><label>Red USDT (ej. TRC20)<input class="input" id="payUsdtNet" value="${esc(cfg.usdtNetwork||'')}"></label><label>Tipo de cambio USDT (MXN por 1 USDT)<input class="input" id="payUsdtRate" type="number" step="0.01" min="1" value="${esc(cfg.usdtRateMXN||19)}"></label><button class="btn primary" id="paySave">Guardar métodos</button></div>
 <h3>🪙 Recargas de coins</h3>${rd.recharges?.filter(r=>r.status!=='cancelled').length?[...rd.recharges].filter(r=>r.status!=='cancelled').sort((a,b)=>(b.status==='receipt_uploaded')-(a.status==='receipt_uploaded')).map(r=>`<div class="smm-payrow"><b>${esc(r.code)} · ${coinsFmt(r.coins)} coins</b><p><b>Método:</b> ${esc(r.methodLabel||methodLabel(r.method||'bank'))} · <b>Debe pagar:</b> ${r.amountDue!=null?esc(Number(r.amountDue).toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:4}))+' '+esc(r.currencyDue||'MXN'):mxnFmt(r.amountMXN)}${r.currencyDue==='USDT'?' (= '+mxnFmt(r.amountMXN)+')':''}<br><b>Cuenta:</b> ${esc(r.accountName||r.username)} (@${esc(r.username)})<br>Estado: <b>${esc({pending:'esperando depósito',receipt_uploaded:'comprobante recibido',approved:'aprobada',rejected:'rechazada',cancelled:'cancelada'}[r.status]||r.status)}</b>${r.approvedMXN?' · Acreditado $'+Number(r.approvedMXN).toFixed(2):''}</p>${r.fraud&&r.fraud.level!=='ok'?`<p style="color:#fda4af"><b>⚠️ Antifraude (${esc(r.fraud.level)}):</b> ${esc((r.fraud.reasons||[]).join('; '))}${r.fraud.duplicates?.length?' · Duplicado de: '+esc(r.fraud.duplicates.map(d=>d.code+' @'+d.username+' ('+d.status+')').join(', ')):''}</p>`:''}${(r.receipt||r.hasReceipt)?`<button type="button" class="btn receipt-view" data-receipt-kind="recharge" data-code="${esc(r.code)}">Ver comprobante</button>`:''} ${['pending','receipt_uploaded'].includes(r.status)?`<button class="btn primary recharge-approve" data-code="${esc(r.code)}" data-amount="${r.amountMXN}">Aprobar y acreditar coins</button> <button class="btn recharge-reject" data-code="${esc(r.code)}">Rechazar</button>`:''}</div>`).join(''):'<p class="muted">Aún no hay recargas.</p>'}
 <h3>Pagos recibidos</h3>${d.payments.length?d.payments.map(p=>`<div class="smm-payrow"><b>${esc(p.code)} · $${Number(p.amountMXN).toFixed(2)} MXN</b><p>${p.username?`<b>Cuenta:</b> ${esc(p.accountName||p.username)} (@${esc(p.username)})<br>`:''}${esc(categoryLabel(p.serviceName))} · ${p.quantity.toLocaleString()} · ${esc(p.link)}<br>Estado: <b>${esc({pending:'esperando pago',receipt_uploaded:'comprobante recibido',paid:'pagado',rejected:'rechazado'}[p.status]||p.status)}</b>${p.order?` · Pedido #${p.order}`:''}</p>${(p.receipt||p.hasReceipt)?`<button type="button" class="btn receipt-view" data-receipt-kind="payment" data-code="${esc(p.code)}">Ver comprobante</button>`:''} ${p.status!=='paid'?`<button class="btn primary pay-confirm" data-code="${p.code}">Confirmar pago y crear pedido</button> <button class="btn pay-reject" data-code="${p.code}">Rechazar</button>`:''}</div>`).join(''):'<p class="muted">Aún no hay pagos.</p>'}</section>`;
 document.getElementById('payBack').onclick=()=>showView('home');
 document.getElementById('paySave').onclick=async e=>{e.target.disabled=true;try{const saved=bankCfg(await api('set-payment-config',{bank:payBank.value,holder:payHolder.value,clabe:payClabe.value,account:payAccount.value,cardLink:payCardLink.value,card:payCardLink.value,binancePayId:payBinance.value.trim(),binanceId:payBinance.value.trim(),usdtAddress:payUsdt.value,usdtNetwork:payUsdtNet.value,usdtRateMXN:Number(payUsdtRate.value),usdtRate:Number(payUsdtRate.value)}));payBank.value=saved.bank||'';payHolder.value=saved.holder||'';payClabe.value=saved.clabe||'';payAccount.value=saved.account||'';payCardLink.value=saved.cardLink||'';payBinance.value=saved.binancePayId||'';payUsdt.value=saved.usdtAddress||'';payUsdtNet.value=saved.usdtNetwork||'';payUsdtRate.value=saved.usdtRateMXN||19;showToast('💳 Métodos guardados');openPayments();}catch(err){showToast('❌ '+err.message);e.target.disabled=false;}};
 box.querySelectorAll('.pay-confirm').forEach(b=>b.onclick=async()=>{b.disabled=true;try{const r=await api('confirm-payment',{code:b.dataset.code,createOrder:true});showToast('✅ Pago registrado · Pedido #'+r.payment.order);openPayments();}catch(e){showToast('❌ '+e.message);b.disabled=false;}});
 box.querySelectorAll('.pay-reject').forEach(b=>b.onclick=async()=>{await api('reject-payment',{code:b.dataset.code});openPayments();});
 const rechargeByCode=new Map((rd.recharges||[]).map(r=>[r.code,r]));
 box.querySelectorAll('.receipt-view').forEach(b=>b.onclick=async()=>{
  const kind=b.dataset.receiptKind,code=b.dataset.code;
  const item=kind==='payment'?(d.payments||[]).find(x=>x.code===code):(rd.recharges||[]).find(x=>x.code===code);
  if(!item||!window.kraveOpenReceipt){showToast('Comprobante no disponible');return;}
  if(!item.receipt?.dataUrl){ /* se descarga solo al tocar verlo, una vez */
   try{const got=await api('admin-receipt',{kind,code},20000);if(got.receipt?.dataUrl)item.receipt=got.receipt;}catch(e){}
  }
  if(item.receipt?.dataUrl)window.kraveOpenReceipt(item.receipt,item.code);else showToast('Comprobante no disponible');
 });
  box.querySelectorAll('.recharge-approve').forEach(b=>b.onclick=async()=>{const r=rechargeByCode.get(b.dataset.code)||{};const coins=Number(r.coinsToCredit||r.coins||0),current=Number(r.accountCoins||0),after=Number(r.balanceAfterCoins??(current+coins));const body=`Cliente: <b>${esc(r.accountName||r.username||'')} (@${esc(r.username||'')})</b><br>Código: <b>${esc(r.code||b.dataset.code)}</b><br>Le corresponden <b>🪙 ${coinsFmt(coins)} coins</b>.<br>Saldo: <b>${coinsFmt(current)} → ${coinsFmt(after)} coins</b>`;const ok=window.kraveConfirmDecision?await window.kraveConfirmDecision({title:'¿Sí llegó este pago?',body,yes:'Sí, acreditar coins',no:'No, volver'}):confirm('¿Sí llegó este pago y acreditas '+coinsFmt(coins)+' coins?');if(!ok)return;b.disabled=true;try{let d;try{d=await api('approve-recharge',{code:b.dataset.code,confirm:true});}catch(e){if(!e.data?.needsFraudOverride)throw e;const ok2=window.kraveConfirmDecision?await window.kraveConfirmDecision({title:'⚠️ Comprobante repetido',body:esc(e.message)+'<br><br>¿Seguro que llegó OTRO pago y acreditas igual?',yes:'Sí, acreditar igual',no:'No, volver',danger:true}):confirm(e.message+' ¿Acreditar igual?');if(!ok2){b.disabled=false;return;}d=await api('approve-recharge',{code:b.dataset.code,confirm:true,fraudOverride:true});}showToast('✅ 🪙 '+coinsFmt(coins)+' coins acreditados · Saldo '+coinsFmt(d.wallet.coins));openPayments();}catch(e){showToast('❌ '+e.message);b.disabled=false;}});
 box.querySelectorAll('.recharge-reject').forEach(b=>b.onclick=async()=>{const r=rechargeByCode.get(b.dataset.code)||{};const ok=window.kraveConfirmDecision?await window.kraveConfirmDecision({title:'¿No llegó este pago?',body:`Se rechazará <b>${esc(r.code||b.dataset.code)}</b> y no se acreditarán 🪙 ${coinsFmt(r.coinsToCredit||r.coins)} coins.`,yes:'Sí, rechazar',no:'No, volver',danger:true}):confirm('¿Rechazar esta recarga?');if(!ok)return;await api('reject-recharge',{code:b.dataset.code,confirm:true});openPayments();});
}
window.openPayments=openPayments;
async function checkAdminRechargeAlerts(){
 if(document.hidden)return; /* pausado oculto; reanuda al volver */
 Object.assign(state,kraveSyncIdentityState());
 const bell=document.querySelector('.krave-bell');
 if(!state.admin){if(bell)bell.title='';return;}
 try{
  const rd=await api('recharges',{},15000);
  const pending=(rd.recharges||[]).filter(r=>['pending','receipt_uploaded'].includes(r.status));
  if(bell){bell.title=pending.length?pending.length+' pago(s) por código esperando tu Sí/No en Cuentas':'Sin pagos pendientes';bell.style.cursor='pointer';bell.onclick=()=>window.kraveOpenAccountsPanel?window.kraveOpenAccountsPanel(true):openPayments();const dot=bell.querySelector('i');if(dot)dot.style.background=pending.length?'#ff3b30':'#087cff';}
  const seen=new Set(JSON.parse(sessionStorage.getItem('krave_recharge_seen')||'[]'));
  const fresh=pending.filter(r=>!seen.has(r.code));
  if(fresh.length)showToast('🔔 Pago por código en Cuentas: '+fresh.map(r=>(r.accountName||r.username)+' · '+r.code+' · 🪙 '+coinsFmt(r.coinsToCredit||r.coins)+' coins').join(', '));
  sessionStorage.setItem('krave_recharge_seen',JSON.stringify(pending.map(r=>r.code)));
 }catch(e){}
}
setInterval(checkAdminRechargeAlerts,30000);setTimeout(checkAdminRechargeAlerts,2000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkAdminRechargeAlerts();});
setInterval(()=>{
 const box=document.getElementById('smmResults');
 if(document.hidden||!state.admin||!box||!document.getElementById('paySave')||box.dataset.payDirty)return;
 if(box.contains(document.activeElement)&&['INPUT','SELECT','TEXTAREA'].includes(document.activeElement.tagName))return;
 if(document.getElementById('decisionSheet')?.classList.contains('open'))return;
 openPayments();
},30000);
window.kraveAdminChanged=function(){Object.assign(state,kraveSyncIdentityState());state.wallet=null;if(window.kraveRefreshCoinMeter)window.kraveRefreshCoinMeter(true);if(document.getElementById('smmResults'))load();checkAdminRechargeAlerts();};
window.kraveGroups=async function(){
 Object.assign(state,kraveSyncIdentityState());
 if(!state.services.length||state.cachedAdmin!==state.admin)await load();
 return serviceGroups();
};
window.openSmmCatalog=function(network,q,group){
 state={...state,network:network||null,offset:0,q:q||'',type:'',category:'',sort:'recommended',selected:null,link:'',quantity:null,customComments:'',customName:'',customContext:'',customCount:100,ownCustomCount:2,ownAccounts:state.ownAccounts||null,ownSelected:state.ownSelected||[],ownAccountsError:'',group:group||(COMBO_NETWORKS.includes(network)?network+'|combo':''),expanded:false,...kraveSyncIdentityState()};
 netTitle.textContent='Nuevo pedido'+(network?' · '+(NET_ES[network]||network):'');netTitle.dataset.network=network||'';
 netServices.innerHTML='<div id="smmResults" class="smm-results"></div>';showView('network');load();
};
window.openNetwork=function(key){
 const net=networks.find(x=>x.key===key);if(!net)return;
 state={...state,network:key,offset:0,q:'',type:'',category:'',sort:'recommended',selected:null,link:'',quantity:null,customComments:'',customName:'',customContext:'',customCount:100,ownCustomCount:2,ownAccounts:state.ownAccounts||null,ownSelected:state.ownSelected||[],ownAccountsError:'',group:COMBO_NETWORKS.includes(key)?key+'|combo':'',expanded:false,...kraveSyncIdentityState()};
 netTitle.textContent='Nuevo pedido · '+net.name;netTitle.dataset.network=key;
 netServices.innerHTML='<div id="smmResults" class="smm-results"></div>';showView('network');load();
};

/* Rapidez v155: precarga el catálogo en reposo tras entrar, para que
   tocar una red abra al instante (la sesión ya existe). */
window.kravePreloadCatalog=function(){try{Object.assign(state,kraveSyncIdentityState());if((state.admin||state.user)&&!state.services.length)load().catch(()=>{});}catch(e){}};
if('requestIdleCallback' in window)requestIdleCallback(()=>window.kravePreloadCatalog(),{timeout:4000});else setTimeout(()=>window.kravePreloadCatalog(),2500);
})();