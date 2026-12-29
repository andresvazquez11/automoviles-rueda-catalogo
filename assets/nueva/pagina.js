// Página de cada coche (/coches/…): la misma dirección que se comparte. window.PF es el coche que se está viendo.
const cierraPag=()=>{let mia=0;try{mia=document.referrer&&new URL(document.referrer).origin===location.origin&&history.length>1}catch(e){}mia?history.back():location.href=CFG.raiz};
const fotosDe=id=>{const c=uno(id);Hoja.abre('Fotos','<div class="fts">'+c.fotos.map((f,i)=>'<img src="'+f+'" loading="lazy" alt="'+esc(c.modelo)+', foto '+(i+1)+'">').join('')+'</div>','','ancha')};
function paginaCoche(id){const c=uno(id),[pa,mis]=cerca(c.modelo,c.precio,id),as=AS.on,y=scrollY,ya=$('#pf'),N=c.fotos.length;window.PF=id;document.documentElement.classList.add('pf');
 let z=ya;if(!z){z=document.createElement('div');z.id='pf';$('main').after(z);const b=document.createElement('button');b.id='atr';b.className='red';b.setAttribute('aria-label','Volver');b.innerHTML=ic('izq');b.onclick=cierraPag;$('.top').prepend(b)}
 z.style.cssText=esce(fam(c));
 z.innerHTML='<div class="pg"><div class="ph"><div class="gig" aria-hidden="true"><span>'+esc(corto(c.modelo))+'</span></div>'+cx(c.recorte)+'</div>'
 +'<section class="pi fch">'+fmo(c)+'<h1>'+esc(c.modelo)+'<small>'+esc(c.version)+'</small></h1>'+precio(c)+exs(c)+(as?AS.fic(c):(/\d/.test(c.cuota)?'<p class="cuo">'+esc(c.cuota)+(c.pfc?'<small>sin el descuento por financiar</small>':'')+'</p>':'')+tuAse(c)+btCmp(id))+'</section>'
 +'<div class="pd fch">'+(as?AS.dudas():'')+(N?'<div class="desl gal">'+c.fotos.map((f,i)=>'<button data-fo="'+id+'" aria-label="Ver las fotos"><img src="'+f+'" loading="lazy" alt="'+esc(c.modelo)+', foto '+(i+1)+'"></button>').join('')+'</div><button class="chip vfo" data-fo="'+id+'">Ver las '+N+' fotos</button>':'')
 +(as?'':'<div class="cua"><div><small>Kilómetros</small>'+num(c.km)+' km</div><div><small>Matriculación</small>'+esc(c.fecha||c.anio)+'</div><div><small>Cambio</small>'+(/auto/i.test(c.cambio)?'Automático':'Manual')+'</div><div><small>Motor</small>'+MOT[mot(c)][0]+'</div>'+(c.color?'<div><small>Color</small>'+esc(c.color)+'</div>':'')+'<div'+(c.color?'':' style="grid-column:1/-1"')+'><small>Estado</small>'+(c.estado==='Disponible'?'Disponible':'Reservado')+'</div></div>')
 +'<div class="vie">'+(c.garantia?'<h3>Garantía</h3><p>'+esc(c.garantia)+'</p>':'')+'</div><div class="fcm"></div>'+(pa.length?'<h3>Otros '+(mis?esc(corto(c.modelo)):'coches')+' de precio parecido</h3>'+lis(pa,!mis).replace('class="lst"',''):'')+'</div></div>'
 +'<div class="ver pie2">'+(as?AS.pie(id):'<a href="tel:+34'+PER[1].replace(/ /g,'')+'" aria-label="Llamar">'+ic('tel',22)+'</a><button class="wa" data-pr="'+id+'">'+ic('wa',20)+'<span>WhatsApp</span></button>')+'</div>';
 $('.top').style.color='#fff';completa(id,$('.fcm',z)).then(()=>{as&&AS.abre(c,z);if(ya)scrollTo(0,y)});
 setTimeout(()=>{const g=$('.ph .gig',z);if(!g)return;estira(g,innerWidth<760?104:170);crece(g);if(ya)return;setTimeout(()=>luz($('.ph .cx',z)),480);if(esOf(c))setTimeout(()=>{const g=$('.ph .gig',z);if(g&&g.isConnected)cambia(g,'−'+eur(c.antes-c.precio),innerWidth<760?130:170)},1300)},30)}
const btCmp=id=>'<button class="chip cmpb'+(CMP.has(id)?' on':'')+'" data-cp="'+id+'" aria-pressed="'+CMP.has(id)+'">'+ic('comp',18)+'<span>Comparar</span></button>';
document.addEventListener('click',e=>{const b=e.target.closest('[data-fo]');if(b)fotosDe(b.dataset.fo)});

// Volver al catálogo exactamente donde estaba: altura, filtros, qué coche había delante en cada fila y la lista abierta
const VUE='rd_vuelta',toma=()=>{const h=Hoja.pila[Hoja.pila.length-1];return{p:location.pathname,y:scrollY,x:$$('.esc .pista').map(p=>[p.closest('.esc').id,p.scrollLeft]),F:{q:F.q,f:[...F.f],max:F.max,ord:F.ord},v:h&&h.v,vy:h&&h.v?$('.hoja .caja').scrollTop:0}},
 pone=V=>{V.x.forEach(([i,x])=>{const s=document.getElementById(i),p=s&&$('.pista',s);if(p&&x){p.style.scrollBehavior='auto';p.scrollLeft=x;p.style.scrollBehavior=''}});scrollTo(0,V.y)};
addEventListener('pagehide',()=>{history.replaceState({...history.state,y:scrollY},'');if(!window.PF)try{sessionStorage.setItem(VUE,JSON.stringify(toma()))}catch(e){}});
