// Arranque: pinta, abre el coche de la dirección y aplica lo que se cambia al momento en /admin/ (rebajas y destacados)
// Zona del asesor: 5 toques en el nombre y la contraseña. Hasta entonces no se descarga nada
let tq5=0,ut5=0,_ase;const pideAse=sola=>(_ase=_ase||(async()=>{window.RD_NUEVA=1;const l=document.createElement('link');l.rel='stylesheet';l.href=CFG.aseCss;document.head.append(l);await Promise.all(CFG.ase.map(u=>new Promise((ok,no)=>{const s=document.createElement('script');s.src=u;s.async=false;s.onload=ok;s.onerror=no;document.head.append(s)})))})().catch(e=>{_ase=null;aviso('Sin conexión. Prueba otra vez');throw e})).then(()=>entraAse(sola)).catch(()=>false);
$('#nom').onclick=()=>{const a=Date.now();tq5=a-ut5<2000?tq5+1:1;ut5=a;if(tq5<5)return;tq5=0;AS.on?asesor():pideAse()};
// Visitas y contactos: cada coche cuenta en su dirección, aunque se abra sin cambiar de página. Los móviles en modo asesor no cuentan
let gcV={};const gcCuenta=(path,title,event)=>{let as;try{as=localStorage.getItem('rd_asesor')==='1'}catch(e){}if(as||!event&&gcV[path])return;gcV[path]=1;const v={path,title,event:!!event};if(Object.keys(gcV).length>1&&!event)v.referrer=location.origin+CFG.raiz;let n=0;const f=()=>window.goatcounter&&goatcounter.count?goatcounter.count(v):++n<40&&setTimeout(f,250);f()};
addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[href]'),h=a?a.getAttribute('href'):'',k=/^https?:\/\/(wa\.me|api\.whatsapp\.com)\//i.test(h)?'whatsapp':/^tel:/i.test(h)?'llamada':/^mailto:/i.test(h)?'correo':'';if(k)gcCuenta('accion/'+k,'Clic: '+k,1)},true);
(async()=>{
 if(IDI!=='es')await new Promise(ok=>{const s=document.createElement('script');s.src=CFG.idiomas;s.onload=s.onerror=ok;document.head.append(s)});
 // Si la portada guardada era vieja se recarga sola nada más abrirse: lo que pedía el enlace (cargar Excel, un coche…) no se pierde
 let bus=location.search;try{const k='rd_pide',g=JSON.parse(sessionStorage.getItem(k)||'null');if(bus)sessionStorage.setItem(k,JSON.stringify({b:bus,p:location.pathname,t:Date.now()}));else{sessionStorage.removeItem(k);if(g&&g.p===location.pathname&&Date.now()-g.t<8e3&&(performance.getEntriesByType('navigation')[0]||{}).type==='reload')bus=g.b}}catch(e){}
 const P=new URLSearchParams(bus),D=$('#detalle'),Q=P.get('q')||'',mat=Q.match(/^([ES]):(.+)/);
 // Enlace enviado por el asesor (simulación o ficha para imprimir): lo abre la página de cálculo de ese coche
 if(D&&/^(sim|ficha)$/.test(P.get('ver')||'')){location.replace(CFG.motor+location.pathname.split('/').pop()+location.search);return}
 if(Q&&!mat){F.q=Q;$('#qp').value=Q}
 const id=D?D.dataset.id:P.get('coche'),ver=D&&D.dataset.ver,coche=id&&uno(id);
 if(coche&&!D){location.replace(coche.url);return}
 let mio;try{mio=localStorage.getItem('rd_asesor')==='1'&&localStorage.getItem('vn_clave')}catch(e){}if(mio)document.documentElement.classList.add('mio');
 if(coche){window.PF=id;gcCuenta(CFG.raiz+'coches/'+coche.archivo,coche.modelo+' '+coche.version)}else gcCuenta(ver?location.pathname:CFG.raiz,document.title);
 // De vuelta de la página de un coche: todo como estaba
 let V=null;const hs=history.state;const nav=(performance.getEntriesByType('navigation')[0]||{}).type;let toco=0;['touchstart','wheel','keydown','mousedown'].forEach(k=>addEventListener(k,()=>toco=1,{passive:true,once:true}));
 if((hs&&'y'in hs||/back|reload/.test(nav))&&!D&&!location.search)try{V=JSON.parse(sessionStorage.getItem(VUE));if(V&&V.p!==location.pathname)V=null}catch(e){}
 if(V){F.q=V.F.q;F.max=V.F.max;F.ord=V.F.ord;V.F.f.filter(k=>FT[k]).forEach(k=>F.f.add(k));$('#qp').value=F.q}
 $('.idi').textContent=IDI.toUpperCase();pilC();ponIdi();barra();pinta();document.fonts.ready.then(()=>letras());
 if(V){history.scrollRestoration='manual';pone(V);document.fonts.ready.then(()=>requestAnimationFrame(()=>toco||pone(V)));addEventListener('load',()=>setTimeout(()=>toco||pone(V),50));if(V.v&&GR.some(g=>g.id===V.v)){if(hs.hoja)Hoja.enH=1;abreGrupo(V.v);$('.hoja .caja').scrollTop=V.vy}}else if(hs&&hs.y&&coche)scrollTo(0,hs.y);
 if((D&&!coche)||location.search)history.replaceState(null,'',window.PF?location.pathname:CFG.raiz);
 if(ver==='somos')somos();else if(D&&!ver&&!coche)vendida(D.dataset.modelo,+D.dataset.precio);
 if(mio)pideAse(1).then(ok=>{if(!ok){document.documentElement.classList.remove('mio');return}
  if(V){const f=V.F.f.filter(k=>FT[k]&&!F.f.has(k));if(f.length){f.forEach(k=>F.f.add(k));pinta()}if(!toco)pone(V)}
  const am=mat?mat[2]:/^(\d{4}[A-Z]{3}|[A-Z]\d{4}[A-Z]{2,3})$/i.test(Q.replace(/\s/g,''))?Q:'';if(am)abreMat(am);else if(ver==='histo')HER.historial();else if(P.has('avisos'))HER.avisos();else if(HER[P.get('her')])HER[P.get('her')]();else if(P.get('calc')&&uno(P.get('calc')))calcula(P.get('calc'))});
 const j=u=>fetch(u,{cache:'no-store'}).then(r=>r.ok?r.json():{}).catch(()=>({})),[R,T_]=await Promise.all([j('/rebajas.json'),j('/destacados.json')]);
 let cambia=0;COCHES.forEach(c=>{const m=R[c.id];if(m&&m.descuento>0&&c.antes!==c.precio+m.descuento){c.antes=c.precio+m.descuento;if(!window.PF||c.id===window.PF)cambia=1}});
 const l=(T_[CFG.destacados]||[]).map(x=>x.id).filter(uno);if(l.length){DEST=l;if(!window.PF)cambia=1}
 if(cambia){const s=toma();portada();pinta();window.PF||pone(V&&!toco?V:s)}
})();
