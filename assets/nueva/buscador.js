// Buscador del asesor: la misma caja, en la barra flotante, en las cuatro zonas del Panel y en el catálogo (modo asesor).
// Busca a la vez en stock, cartera, vendidos, clientes y leads. Los datos son los de almacen.js (window.D), ya descifrados.
const BUSCA={q:'',ab:false,mas:{},
 junta:s=>nor(s).replace(/[-.]/g,''),
 grupos(q){const D=window.D,W=this.junta(q).split(/\s+/).filter(Boolean),ok=t=>{const n=this.junta(t);return W.every(w=>n.includes(w))},car=x=>ok([x.coche,x.marca,x.mat,x.color,x.b].join(' '));
  if(!D||W.join('').length<2)return[];
  const f=(a,b)=>String(b.fecha||b.salida||'').localeCompare(String(a.fecha||a.salida||''));
  return[['stock','En stock',D.stock.filter(car)],['cartera','Vendidos, sin entregar',D.cartera.filter(car)],['venta','Vendidos',[...D.ventas,...D.salidas].filter(car).sort(f)],
   ['gente','Clientes y leads',[...D.clientes.filter(x=>x.n&&ok([x.n,x.t,x.e].join(' '))),...D.leads.filter(x=>ok([x.n,x.t,x.e].join(' ')))]]].filter(g=>g[2].length)},
 fe:s=>/^\d{4}-\d\d-\d\d/.test(s||'')?s.slice(8,10)+'/'+s.slice(5,7)+'/'+s.slice(0,4):'',
 marca(x){if(x.t==='stock'){const e=nor(x.estado);return/reserv/.test(e)?['Reservado','am']:/cartera/.test(e)?['Vendido, sin entregar','az']:/disponible/.test(e)?['Disponible','ve']:/^alta/.test(e)?['Alta','gr']:['En taller','gr']}
  if(x.t==='cartera')return['Vendido, sin entregar','az'];if(x.t==='venta')return[(x.dev?'Devuelto. Entregado el ':'Entregado el ')+this.fe(x.fecha),'bl'];
  if(x.t==='salida')return['Vendido, visto hasta el '+this.fe(x.salida),'bl'];return x.k!=null?['Cliente','az']:['Lead','am']},
 fila(x,g,i){const m=this.marca(x),p=g==='gente',mt=String(x.mat||'sin matrícula').replace(/^E(?=\d{4})/,'');
  return'<button type="button" class="bgf" data-bg="'+g+'|'+i+'"><span><b>'+esc(p?String(x.n||'').trim()||'Sin nombre':x.coche)+'</b><small>'+esc(p?[x.coche||(x.a||{}).veh,x.t].filter(Boolean).join(', '):mt+(x.km!=null?', '+num(x.km)+' km':''))+'</small></span><i class="'+m[1]+'">'+esc(m[0])+'</i></button>'},
 caja(extra){this.estilo();return'<div class="bst"><div id="bgr" role="region" aria-label="Resultados de la búsqueda" hidden></div><label class="busq">'+ic('lupa')+'<input id="bg" type="search" enterkeyhint="search" autocomplete="off" placeholder="Matrícula, modelo o cliente" aria-label="Buscar en stock, vendidos y clientes" value="'+esc(this.q)+'"></label><button type="button" class="esk" aria-label="Escanear una matrícula" title="Escanear una matrícula">'+ic('cam',22)+'</button>'+(extra||'')+'</div>'},
 // n: la barra. o: {coche, gente, escanea, filtra?(texto)}
 monta(n,o){const b=$('#bg',n),r=$('#bgr',n),v=window.visualViewport;if(!b)return;this.n=n;
  const sube=()=>{const tec=n.classList.contains('tec')&&v&&innerHeight-v.height>80;n.style.bottom=tec?Math.max(0,innerHeight-v.height-v.offsetTop)+8+'px':'';r.style.maxHeight=Math.max(150,Math.min(520,(v?v.height:innerHeight)-(tec?90:170)))+'px'};
  const pinta=()=>{const G=this.ab?this.grupos(this.q):[],hay=this.ab&&this.junta(this.q).trim().length>1;r.hidden=!hay;if(!hay){r.innerHTML='';return}
   const st=(G.find(g=>g[0]==='stock')||[0,0,[]])[2].length;
   r.innerHTML=(o.filtra&&st?'<button type="button" class="bgm" data-bgs>Ver solo '+(st===1?'este coche':'estos '+st+' coches')+' en la lista de Stock</button>':'')
    +(G.map(([k,t,l])=>{const c=this.mas[k]?60:8;return'<h3>'+t+' <span>'+l.length+'</span></h3>'+l.slice(0,c).map((x,i)=>this.fila(x,k,i)).join('')+(l.length>c&&!this.mas[k]?'<button type="button" class="bgm" data-bgv="'+k+'">Ver más, quedan '+(l.length-c)+'</button>':l.length>c?'<p>Hay '+(l.length-c)+' más. Escribe algo más para acotar.</p>':'')}).join('')||'<p>No aparece ni en stock, ni en vendidos, ni en clientes.</p>');
   r._G=G};
  const abre=()=>{this.ab=true;pinta()},cierra=this.cierra=()=>{this.ab=false;pinta()};
  b.oninput=()=>{this.q=b.value;this.mas={};r.scrollTop=0;abre()};
  b.onfocus=()=>{n.classList.add('tec');sube();abre()};b.onblur=()=>{n.classList.remove('tec');sube()};
  b.onkeydown=e=>{if(e.key==='Enter'){const G=r._G||[];if(G.length===1&&G[0][2].length===1)$('[data-bg]',r).click();b.blur()}else if(e.key==='Escape'){e.stopPropagation();cierra();b.blur()}};
  r.onmousedown=e=>e.preventDefault();   // al tocar un resultado la barra no se recoloca bajo el dedo
  r.onclick=e=>{const t=e.target.closest('button');if(!t)return;const d=t.dataset;
   if(d.bgv){this.mas[d.bgv]=1;pinta();return}b.blur();if('bgs'in d){const q=this.q;this.vacia();b.value='';pinta();o.filtra(q.trim());return}
   const[g,i]=d.bg.split('|'),x=r._G.find(a=>a[0]===g)[2][+i];g==='gente'?o.gente(x):o.coche(x)};
  $('.esk',n).onclick=o.escanea;if(v)v.onresize=v.onscroll=sube;sube();pinta()},
 vacia(){this.q='';this.ab=false;this.mas={}},
 estilo(){if($('#bgcss'))return;const s=document.createElement('style');s.id='bgcss';s.textContent=`
.bst{grid-column:1/-1;flex:1 0 100%;min-width:0;display:grid;grid-template-columns:minmax(0,1fr) 46px;gap:6px;margin-bottom:2px}.bst:has(.ubi){grid-template-columns:minmax(0,1fr) 46px auto}
#bar{flex-wrap:wrap}#bar.tec>button{display:none!important}
.bst label.busq{display:flex;align-items:center;gap:8px;height:46px;max-width:none;padding:0 12px;border-radius:15px;background:rgba(255,255,255,.12);color:#c3d1de}
.bst label.busq input{flex:1;min-width:0;width:100%;height:100%;padding:0;margin:0;background:none;border:0;outline:0;color:#fff;font:600 16px/1.2 inherit;font-family:inherit}.bst label.busq input::placeholder{color:#c3d1de;opacity:1}
#nav .bst .esk,#bar .bst .esk{display:grid;place-items:center;min-height:46px;height:46px;padding:0;border-radius:13px;background:#fff;color:#0c1b2a}
#bgr{grid-column:1/-1;overflow-y:auto;overscroll-behavior:contain;padding:2px 4px 6px;color:#fff}#bgr[hidden]{display:none}
#bgr h3{margin:12px 6px 4px;font-size:14px;font-weight:800;color:#fff;letter-spacing:0}#bgr h3 span{color:#c3d1de;font-weight:700}#bgr p{margin:10px 6px;font-size:15px;color:#dfe6ec}
#bgr .bgf{display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:10px;width:100%;min-height:54px;padding:8px 6px;border-radius:12px;text-align:left;color:#fff;font-weight:600}
#bgr .bgf:hover,#bgr .bgf:focus-visible{background:rgba(255,255,255,.1)}#bgr .bgf span{flex:1;min-width:0}#bgr .bgf b{display:block;font-size:15px;line-height:1.25;font-weight:750;overflow:visible;white-space:normal}#bgr .bgf small{display:block;font-size:14px;color:#c3d1de}
#bgr .bgf i{position:static;width:auto;height:auto;flex:none;max-width:44%;font-style:normal;font-size:13px;line-height:1.2;font-weight:800;padding:6px 9px;border-radius:9px;background:rgba(255,255,255,.14);color:#fff;text-align:center}
#bgr .bgf i.ve{background:#9fe3b6;color:#06351a}#bgr .bgf i.am{background:#ffd98a;color:#3a2400}#bgr .bgf i.az{background:#a9d3ff;color:#07294a}#bgr .bgf i.bl{background:#fff;color:#0c1b2a}
#bgr .bgm{display:block;width:100%;min-height:44px;margin:6px 0;padding:10px;border-radius:12px;background:rgba(255,255,255,.14);color:#fff;font-size:14.5px;font-weight:750;text-align:center}`;document.head.append(s)}};
document.addEventListener('pointerdown',e=>{if(BUSCA.ab&&BUSCA.n&&!BUSCA.n.contains(e.target)&&!e.target.closest('.hoja'))BUSCA.cierra()});
