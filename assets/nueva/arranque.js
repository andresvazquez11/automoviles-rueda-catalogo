// Arranque: pinta, abre el coche de la dirección y aplica lo que se cambia al momento en /admin/ (rebajas y destacados)
// Zona del asesor: 5 toques en el nombre y la contraseña. Hasta entonces no se descarga nada
let tq5=0,ut5=0,_ase;const pideAse=sola=>(_ase=_ase||(async()=>{window.RD_NUEVA=1;const l=document.createElement('link');l.rel='stylesheet';l.href=CFG.aseCss;document.head.append(l);for(const u of CFG.ase)await new Promise((ok,no)=>{const s=document.createElement('script');s.src=u;s.onload=ok;s.onerror=no;document.head.append(s)})})().catch(e=>{_ase=null;aviso('Sin conexión. Prueba otra vez');throw e})).then(()=>entraAse(sola)).catch(()=>false);
$('#nom').onclick=()=>{const a=Date.now();tq5=a-ut5<2000?tq5+1:1;ut5=a;if(tq5<5)return;tq5=0;AS.on?asesor():pideAse()};
// Visitas y contactos: cada coche cuenta en su dirección, aunque se abra sin cambiar de página. Los móviles en modo asesor no cuentan
let gcV={};const gcCuenta=(path,title,event)=>{let as;try{as=localStorage.getItem('rd_asesor')==='1'}catch(e){}if(as||!event&&gcV[path])return;gcV[path]=1;const v={path,title,event:!!event};if(Object.keys(gcV).length>1&&!event)v.referrer=location.origin+CFG.raiz;let n=0;const f=()=>window.goatcounter&&goatcounter.count?goatcounter.count(v):++n<40&&setTimeout(f,250);f()};
addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[href]'),h=a?a.getAttribute('href'):'',k=/^https?:\/\/(wa\.me|api\.whatsapp\.com)\//i.test(h)?'whatsapp':/^tel:/i.test(h)?'llamada':/^mailto:/i.test(h)?'correo':'';if(k)gcCuenta('accion/'+k,'Clic: '+k,1)},true);
const _ficha=ficha;ficha=function(id,el){const c=uno(id);if(c)gcCuenta(CFG.raiz+'coches/'+c.archivo,c.modelo+' '+c.version);return _ficha(id,el)};
(async()=>{
 if(IDI!=='es')await new Promise(ok=>{const s=document.createElement('script');s.src=CFG.idiomas;s.onload=s.onerror=ok;document.head.append(s)});
 const P=new URLSearchParams(location.search),D=$('#detalle'),Q=P.get('q')||'',mat=Q.match(/^([ES]):(.+)/);
 // Enlace enviado por el asesor (simulación o ficha para imprimir): lo abre la página de cálculo de ese coche
 if(D&&/^(sim|ficha)$/.test(P.get('ver')||'')){location.replace(CFG.motor+location.pathname.split('/').pop()+location.search);return}
 if(Q&&!mat){F.q=Q;$('#qp').value=Q}
 $('.idi').textContent=IDI.toUpperCase();pilC();ponIdi();barra();pinta();document.fonts.ready.then(()=>letras());
 // Se entra por el enlace de un coche: detrás queda el catálogo, así «Atrás» o la X llevan a él
 const hs=history.state;if(hs&&hs.y&&!D&&!location.search)scrollTo(0,hs.y);addEventListener('pagehide',()=>history.replaceState({...history.state,y:scrollY},''));
 const id=D?D.dataset.id:P.get('coche'),ver=D&&D.dataset.ver;
 if(!id)gcCuenta(ver?location.pathname:CFG.raiz,document.title);
 if(D||location.search)history.replaceState(null,'',CFG.raiz);
 if(ver==='somos')somos();else if(id&&uno(id))ficha(id);else if(D&&!ver)vendida(D.dataset.modelo,+D.dataset.precio);
 let mio;try{mio=localStorage.getItem('rd_asesor')==='1'&&localStorage.getItem('vn_clave')}catch(e){}
 if(mio)pideAse(1).then(ok=>{if(!ok)return;if(mat)abreMat(mat[2]);else if(ver==='histo')HER.historial();else if(P.has('avisos'))HER.avisos();else if(HER[P.get('her')])HER[P.get('her')]();else if(P.get('calc')&&uno(P.get('calc')))calcula(P.get('calc'));else if(id&&uno(id)&&Hoja.pila.length===1){Hoja.pila=[];ficha(id)}});
 const j=u=>fetch(u,{cache:'no-store'}).then(r=>r.ok?r.json():{}).catch(()=>({})),[R,T_]=await Promise.all([j('/rebajas.json'),j('/destacados.json')]);
 let cambia=0;COCHES.forEach(c=>{const m=R[c.id];if(m&&m.descuento>0&&c.antes!==c.precio+m.descuento){c.antes=c.precio+m.descuento;cambia=1}});
 const l=(T_[CFG.destacados]||[]).map(x=>x.id).filter(uno);if(l.length){DEST=l;cambia=1}
 if(cambia){portada();pinta();if(Hoja.pila.length===1&&id&&R[id]){Hoja.pila=[];ficha(id)}}
})();
