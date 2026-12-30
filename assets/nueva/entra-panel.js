// Entrada del Panel: contraseña, datos descifrados en este dispositivo y, solo entonces, las pantallas
const FUENTE=$('link[href*="family=Archivo"]').href;
Object.defineProperty(window,'NOM1',{get:()=>AL.nombre(AL.yo||'')});   // con este nombre se firman los mensajes
let _abre;const abrePanel=()=>_abre=_abre||(async()=>{const e=$('#ent p'),b=$('#ent .gua');
 try{if(!AL.clave()&&!await pideClave())return;b.hidden=true;e.textContent='Abriendo los datos…';
  try{await AL.carga()}catch(x){if(x.name!=='OperationError')throw x;b.hidden=false;e.textContent='La contraseña guardada en este dispositivo ya no vale.';if(!await pideClave())return;b.hidden=true;await AL.carga()}
  for(const u of CFG.pantallas)await trae(u);
  try{localStorage.setItem('rd_asesor','1')}catch(x){}
  const q=new URLSearchParams(location.search);if(location.search)history.replaceState(null,'',location.pathname+location.hash);
  zh();if(!repon()){pinta();scrollTo(0,0)}document.fonts.ready.then(()=>{const g=$('.esc .gig');if(g){g._visto=1;estira(g,innerWidth<1000?82:130)}});
  if(q.get('c'))abreMat(q.get('c'));else if(q.get('nuevo')){const c=COCHES.find(x=>x.id===q.get('nuevo'));if(c)contraNuevo(c)}else abreP();
  let ab='';try{ab=sessionStorage.getItem('rd_abre')||'';sessionStorage.removeItem('rd_abre')}catch(x){}if(ab){const k=ab.slice(2),x=ab[0]==='c'?cliDe(k):leadDe2(k);if(x)ab[0]==='c'?cli(x):lead(x)}
  // Las visitas tardan: el Panel no las espera
  const pv=()=>{ponVis();if(E.z==='panel'&&E.s==='visitas'||E.ord==='vis'&&E.z==='stock')pinta()};AL.visitas(D,pv).catch(x=>{if(!D.visitas.lista){D.visitas.mal=x.message;pv()}});
 }catch(x){b.hidden=false;e.textContent='No se han podido abrir los datos. '+x.message}finally{_abre=null}})();
$('#ent .gua').onclick=abrePanel;abrePanel();
