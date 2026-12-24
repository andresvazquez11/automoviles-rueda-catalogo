// Arranque: pinta, abre el coche de la dirección y aplica lo que se cambia al momento en /admin/ (rebajas y destacados)
(async()=>{
 if(IDI!=='es')await new Promise(ok=>{const s=document.createElement('script');s.src=CFG.idiomas;s.onload=s.onerror=ok;document.head.append(s)});
 const P=new URLSearchParams(location.search),D=$('#detalle');
 if(P.get('q')){F.q=P.get('q');$('#qp').value=F.q}
 $('.idi').textContent=IDI.toUpperCase();pilC();ponIdi();barra();pinta();document.fonts.ready.then(()=>letras());
 // Se entra por el enlace de un coche: detrás queda el catálogo, así «Atrás» o la X llevan a él
 const id=D?D.dataset.id:P.get('coche');
 if(D||location.search)history.replaceState(null,'',CFG.raiz);
 if(id&&uno(id))ficha(id);else if(D)vendida(D.dataset.modelo,+D.dataset.precio);
 const j=u=>fetch(u,{cache:'no-store'}).then(r=>r.ok?r.json():{}).catch(()=>({})),[R,T_]=await Promise.all([j('/rebajas.json'),j('/destacados.json')]);
 let cambia=0;COCHES.forEach(c=>{const m=R[c.id];if(m&&m.descuento>0&&c.antes!==c.precio+m.descuento){c.antes=c.precio+m.descuento;cambia=1}});
 const l=(T_[CFG.destacados]||[]).map(x=>x.id).filter(uno);if(l.length){DEST=l;cambia=1}
 if(cambia){portada();pinta();if(Hoja.pila.length===1&&id&&R[id]){Hoja.pila=[];ficha(id)}}
})();
