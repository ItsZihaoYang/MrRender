'use strict';
let pathEditing=null;
const pathRanges={width:[1,12],opacity:[0,100],head:[5,36],haloWidth:[1,8]};
const pathTypes=['Arrow','Solid','Dashed','Dotted'];
function defaultPathStyle(){
  return {visible:false,mode:'3D',route:'Computed',type:'Arrow',color:'#000000',width:4,opacity:100,
    head:16,halo:true,haloColor:'#ffffff',haloWidth:2};
}
function checkedPocket(raw,atoms){
  const {center,points,tints,style:s}=raw;
  checkedPath([center]);checkedPath(points);
  check(!points.length||points.length>1&&points[0].every((v,i)=>v===center[i]));
  check(Array.isArray(tints)&&tints.length&&tints.length<=atoms.length);
  const rest=new Set(atoms);
  for(const {color,sele} of tints){
    check(validColor(color)&&typeof sele==='string'&&/^@\d+(,\d+)*$/.test(sele));
    for(const id of sele.slice(1).split(','))check(rest.delete(+id));
  }
  check(!rest.size&&['3D','Foreground'].includes(s.mode)&&['Computed','Straight'].includes(s.route)&&pathTypes.includes(s.type));
  check(typeof s.visible==='boolean'&&typeof s.halo==='boolean'&&validColor(s.color)&&validColor(s.haloColor));
  for(const [key,range] of Object.entries(pathRanges))check(inRange(s[key],...range));
  return {center,points,tints,style:Object.fromEntries(Object.keys(defaultPathStyle()).map(k=>[k,s[k]]))};
}
const pathLayers=o=>o.data.layers.filter(l=>l.pocket?.points.length);
function inwardPath({points,style}){
  const route=style.route==='Straight'?[points.at(-1),points[0]]:points.slice().reverse();
  return route.filter((p,i)=>!i||i===route.length-1||p.some((x,k)=>2*x!==route[i-1][k]+route[i+1][k]));
}
// The analyzed grid is immutable. Build the arrow from the exterior towards the pocket.
function pathShape(o,pocket,halo){
  const s=pocket.style,pts=inwardPath(pocket).map(p=>vec(...p));
  const color=(halo?s.haloColor:s.color).slice(1).match(/../g).map(x=>parseInt(x,16)/255);
  const shape=new NGL.Shape('Candidate path',{disableImpostor:true,radialSegments:20,sphereDetail:1});
  const pad=halo?s.haloWidth*.08:0,r=s.width*.04+pad;
  const dot=p=>shape.addSphere(p.toArray(),color,r);
  const line=(a,b)=>shape.addCylinder(a.toArray(),b.toArray(),color,r);
  if(s.type==='Arrow'){
    const tip=pts.at(-1),prev=pts.at(-2),delta=tip.clone().sub(prev);
    const len=Math.min(delta.length()*.92,s.head*.12),dir=delta.normalize();
    const base=tip.clone().addScaledVector(dir,-len);
    shape.addCone(base.clone().addScaledVector(dir,-pad).toArray(),tip.clone().addScaledVector(dir,pad*1.7).toArray(),
      color,Math.max(s.width*.068,s.head*.043)+pad);
    pts[pts.length-1]=base;
  }
  const unit=Math.max(.11,s.width*.04);
  let traveled=0;
  for(let i=1;i<pts.length;i++){
    const a=pts[i-1],b=pts[i],len=a.distanceTo(b);
    if(!len)continue;
    if(s.type==='Dotted'||s.type==='Dashed'){
      const period=(s.type==='Dotted'?5:10)*unit,span=s.type==='Dotted'?0:5.5*unit;
      const at=x=>a.clone().lerp(b,x/len);
      for(let x=-(traveled%period);x<len;x+=period){
        if(!span){if(x>=0)dot(at(x));}
        else if(x+span>0)line(at(Math.max(0,x)),at(Math.min(len,x+span)));
      }
      traveled+=len;
    }else{
      line(a,b);dot(a);
      if(i===pts.length-1&&s.type==='Solid')dot(b);
    }
  }
  const part=stage.addComponentFromObject(shape);
  const rep=part.addRepresentation('buffer',{opacity:s.opacity/100,side:halo?'back':'front',disablePicking:true,depthWrite:true});
  // Keep annotation colors independent of the molecular lighting preset.
  for(const buffer of rep.repr.bufferList){
    const mat=buffer.material;
    if(mat?.fragmentShader){
      mat.fragmentShader=mat.fragmentShader.replace('gl_FragColor = vec4( outgoingLight,','gl_FragColor = vec4( vColor,');
      mat.needsUpdate=true;
    }
  }
  part.setTransform(o.comp.matrix);
  return part;
}
function clearPathShapes(o){
  for(const entry of o.pathShapes?.values()||[])for(const part of entry.parts)stage.removeComponent(part);
  o.pathShapes?.clear();
}
function syncPaths(o){
  const visible=pathLayers(o).filter(l=>{
    const s=l.pocket.style;
    return s.mode==='3D'&&s.visible&&s.opacity;
  });
  if(!visible.length&&!o.pathShapes)return;
  o.pathShapes??=new Map();
  for(const [id,entry] of o.pathShapes){
    if(visible.some(l=>l.id===id&&l.pocket===entry.pocket))continue;
    for(const part of entry.parts)stage.removeComponent(part);
    o.pathShapes.delete(id);
  }
  for(const {id,pocket} of visible){
    if(!o.pathShapes.has(id)){
      const parts=[pathShape(o,pocket,false)];
      if(pocket.style.halo)parts.push(pathShape(o,pocket,true));
      o.pathShapes.set(id,{pocket,parts});
    }
    for(const part of o.pathShapes.get(id).parts)part.setVisibility(o.visible);
  }
}
const foregroundPath=l=>l.pocket?.points.length&&l.pocket.style.mode==='Foreground'&&l.pocket.style.visible&&l.pocket.style.opacity;
const hasForegroundPaths=()=>objects.some(o=>o.visible&&o.data.layers.some(foregroundPath));
function paintForegroundPaths(ctx,project,scale){
  for(const o of objects)if(o.visible)for(const l of o.data.layers)if(foregroundPath(l)){
    const s=l.pocket.style;
    const path=inwardPath(l.pocket).map(p=>project(vec(...p).applyMatrix4(o.comp.matrix)));
    paintPathLine(ctx,path,s,scale);
  }
}
function paintPathLine(ctx,path,s,scale){
  const [x,y]=path.at(-1);
  const before=path.slice(0,-1).reverse().find(([u,v])=>Math.hypot(x-u,y-v)>.01);
  if(!before)return;
  const dx=x-before[0],dy=y-before[1],len=Math.hypot(dx,dy),size=Math.min(s.head*scale,len);
  const ux=dx/len,uy=dy/len,head=s.type==='Arrow';
  const half=Math.max(s.head*.4,s.width*.9)*scale;
  if(head)path[path.length-1]=[x-ux*size*.82,y-uy*size*.82];
  ctx.save();ctx.globalAlpha=s.opacity/100;ctx.lineJoin=ctx.lineCap='round';
  for(const halo of s.halo?[true,false]:[false]){
    ctx.strokeStyle=ctx.fillStyle=halo?s.haloColor:s.color;
    ctx.lineWidth=scale*(s.width+(halo?2*s.haloWidth:0));
    const dash={Dashed:[3.5,2.8],Dotted:[.01,2.6]}[s.type]||[];
    ctx.setLineDash(dash.map(n=>n*scale*s.width));
    ctx.beginPath();for(const p of path)ctx.lineTo(...p);ctx.stroke();
    if(head){
      ctx.beginPath();ctx.moveTo(x,y);
      ctx.lineTo(x-size*ux+uy*half,y-size*uy-ux*half);
      ctx.lineTo(x-size*ux-uy*half,y-size*uy+ux*half);
      ctx.closePath();ctx.fill();
      if(halo){ctx.lineWidth=scale*s.haloWidth*2;ctx.stroke();}
    }
  }
  ctx.restore();
}
function pathRows(){
  const layers=pathLayers(active);
  const links=[];
  if(workView===mainView){
    for(const view of [mainView,...insets.filter(d=>d.layout.visible)]){
      const pool=view===mainView?objects:view.objects;
      for(const [i,o] of pool.entries()){
        if(o===active)continue;
        const location=(view===mainView?'Main canvas':'Detail '+view.id)+(pool.length>1?' · Object '+(i+1):'');
        for(const l of pathLayers(o)){
          const label=location+' · '+esc(l.label);
          links.push('<div class="row"><button class="label" data-view="'+(view.id||0)+'" data-oid="'+o.id+'" data-path="'+l.id+'" title="Edit '+label+'">'+
            '<i class="dot" style="--c:'+l.pocket.style.color+'"></i><span class="ellipsis">'+label+'</span>↗</button></div>');
        }
      }
    }
  }
  const count=layers.length+links.length;
  if(!count)return '';
  const rows=layers.map(l=>'<div class="row pathRow '+(pathEditing===l?'selected':'')+'">'+
      '<button class="label" data-path="'+l.id+'"><i class="dot" style="--c:'+l.pocket.style.color+'"></i><span class="ellipsis">'+esc(l.label)+'</span></button>'+
      '<button class="eye" data-path-eye="'+l.id+'" title="'+(l.pocket.style.visible?'Hide':'Show')+' path for '+esc(l.label)+'">'+
      icon(l.pocket.style.visible?'eye':'blind')+'</button></div>').join('');
  return '<div class="group"><button data-first-path>Candidate paths ('+count+')</button></div>'+rows+links.join('');
}
function changePath(l,key,value,save=true){
  if(save)record();
  l.pocket={...l.pocket,style:{...l.pocket.style,[key]:value}};
  syncPaths(active);stage.viewer.requestRender();drawNotes();actions();
}
function editPath(l){
  pathEditing=l;selected=l.id;
  setTab(false);tree();inspector();
  $('layers').querySelector('.pathRow.selected')?.scrollIntoView({block:'nearest'});
}
function pathClick(b){
  if(b.dataset.view!==undefined){
    const view=+b.dataset.view?insets.find(v=>v.id===+b.dataset.view&&v.layout.visible):mainView;
    if(!view)return;
    chooseView(view);
    const o=objectById(+b.dataset.oid);
    if(!o)return;
    if(o!==active){activate(o);refresh();}
  }
  const l=pathLayers(active).find(l=>l.id===(b.dataset.path||b.dataset.pathEye));
  if(!l)return;
  if(!b.dataset.pathEye)return editPath(l);
  changePath(l,'visible',!l.pocket.style.visible);
  tree();inspector();
}
function showPathEditor(){
  const panel=$('pathEditor');
  if(!state.layers.includes(pathEditing)||selected!==pathEditing.id)pathEditing=null;
  panel.hidden=!pathEditing;
  if(!pathEditing)return;
  const l=pathEditing,s=l.pocket.style;
  const select=(title,key,values)=>rowSelect(title,'path-'+key,choices(values),s[key]);
  const checkBox=(title,key)=>'<label><input id="path-'+key+'" type="checkbox" '+(s[key]?'checked':'')+'>'+title+'</label>';
  const palette=key=>'<div class="line"><label for="path-'+key+'">'+(key==='color'?'Color':'Halo color')+'</label>'+
    '<input type="color" id="path-'+key+'" value="'+s[key]+'"></div>'+
    '<div data-palette="'+key+'"><div class="mColors">'+families.map((f,i)=>'<button class="swatch" title="'+f.name+'" aria-label="'+f.name+'" data-tone="'+i+'" style="--c:'+f.tones[3]+'"></button>').join('')+
    '</div><div class="mShades" hidden></div></div>';
  const range=(title,key)=>slider('path-'+key,title,...pathRanges[key]);
  panel.innerHTML='<div class="line"><h3>Candidate paths</h3><button id="pathDone">Done</button></div>'+
    '<div class="line"><span>'+esc(l.label)+'</span>'+checkBox('Visible','visible')+'</div>'+
    select('Display','mode',['3D','Foreground'])+select('Route','route',['Computed','Straight'])+select('Style','type',pathTypes)+
    range('Width','width')+range('Opacity','opacity')+(s.type==='Arrow'?range('Arrow size','head'):'')+
    palette('color')+'<div class="line">'+checkBox('Halo','halo')+'</div>'+
    (s.halo?range('Halo width','haloWidth')+palette('haloColor'):'');
  const set=(key,value)=>{changePath(l,key,value);tree();showPathEditor();};
  on('pathDone',()=>{pathEditing=null;tree();inspector();});
  for(const key of ['visible','mode','route','type','halo','color','haloColor']){
    const el=$('path-'+key);
    if(el)el.onchange=()=>set(key,el.type==='checkbox'?el.checked:el.value);
  }
  for(const key of Object.keys(pathRanges)){
    const el=$('path-'+key);if(!el)continue;
    const show=value=>{rangeUI(el,value);if(key!=='opacity')el.nextElementSibling.textContent=value;};
    show(s[key]);
    el.oninput=()=>{changePath(l,key,+el.value,!el.editing);el.editing=true;show(+el.value);};
    el.onchange=()=>el.editing=false;
  }
  for(const pal of panel.querySelectorAll('[data-palette]'))pal.onclick=e=>{
    const b=e.target.closest('button');if(!b)return;
    const key=pal.dataset.palette;
    if(b.dataset.color)return set(key,b.dataset.color);
    const shades=pal.querySelector('.mShades');
    shades.innerHTML=families[+b.dataset.tone].tones.map(c=>swatch(c,s[key])).join('');
    shades.hidden=false;
  };
}
