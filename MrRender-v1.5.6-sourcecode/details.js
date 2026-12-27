'use strict';
// Each canvas owns a stage and an editing context. StructureViews share immutable atom coordinates.
let mainView,workView,insets=[],nextInset=1,detailDrawing=false,dirty=false,exportDetails=true;
let chosenDetail,framePart='source',frameDrag=null;
function setupMain(){
  mainView=workView={stage,host:$('viewport'),root:$('scene'),notes:$('notes'),hits:[]};
  installFigureProjection(mainView);
}
function captureView(){
  if(!workView)return;
  Object.assign(workView,{active,objects,selected,measurements,labels,currentLabel,currentMeasure,picked,undoStack,redoStack,lastAspect,spinning});
}
function bindView(view){
  workView=view;
  ({stage,active,objects,selected,measurements,labels,currentLabel,currentMeasure,picked,undoStack,redoStack,lastAspect,spinning}=view);
  component=active?.comp;state=active?.data;rendered=active?.cache;modelIndex=active?.model;fileName=active?.name;pdbSource=active?.pdb;
}
function withView(view,fn){
  if(view===workView)return fn();
  const prev=workView;
  captureView();bindView(view);
  try{return fn();}finally{captureView();bindView(prev);}
}
function chooseView(view){
  if(!view||view===workView||view.disposed||beforeExport)return;
  syncScene();setSpin(false);captureView();
  pendingPoint=null;pickingDistance=collectingPlane=detailDrawing=false;
  bindView(view);
  if(view!==mainView)chosenDetail=view;
  activate(active,false);toolMode(modeTool==='move'?'rotate':modeTool);
  $('projection').querySelector('span').textContent=stage.viewer.camera===stage.viewer.perspectiveCamera?'Perspective':'Orthographic';
  drawAxes();refresh();paintFrames();
}
function resize(){
  if(!mainView||exporting)return;
  withView(mainView,resizeStage);
  paintFrames();
}
function checkDetails(list,pool,output){
  check(Array.isArray(list));
  return list.map(({layout,data})=>{
    const {anchor,extent,rect,visible,style}=layout;
    check(Array.isArray(anchor)&&anchor.length===3&&anchor.every(Number.isFinite)&&typeof visible==='boolean');
    check(Array.isArray(extent)&&extent.length===2&&extent.every(n=>Number.isFinite(n)&&n>0));
    check([rect.x,rect.y].every(n=>Number.isFinite(n)&&Math.abs(n)<=1000)&&
      [rect.w,rect.h].every(n=>Number.isFinite(n)&&n>0&&n<=100)&&
      (rect.free===undefined||rect.free===true));
    for(const part of ['source','frame','links']){
      const s=style[part];
      check(validColor(s.color)&&inRange(s.opacity,0,100)&&inRange(s.width,1,12)&&inRange(s.radius,0,50)&&shapes.line.includes(s.shape));
    }
    check(Array.isArray(data.others)&&data.format==='MrRender'&&data.version===2);
    const docs=[data,...data.others].sort((a,b)=>a.order-b.order);
    check(new Set(docs.map(d=>d.oid)).size===docs.length);
    const copies=docs.map(d=>{
      const src=pool.find(o=>o.id===d.oid);
      check(src&&typeof d.shown==='boolean');
      const state=groupsFor(src.comp.structure,d.model);
      validateScene({...d,view:data.view,output},state,src.comp.structure);
      checkRigid(d.transform);
      return {src,id:src.id,comp:src.comp,model:d.model,data:state,selected:d.selected,visible:d.shown,matrix:d.transform};
    });
    const notes=validateNotes(data.measurements,copies);
    const names=checkLabels(data.labels??[],copies);
    const groups=checkedGroups(data.selection??[],copies);
    return {layout,copies,notes,names,groups,view:data.view,activeId:data.oid};
  });
}
function newDetailLayout(r){
  const v=mainView.stage.viewer,W=v.width,H=v.height,side=Math.min(W,H);
  const k=Math.min(Math.max(.52*side,1.25*Math.max(r.w,r.h)),.82*side)/Math.max(r.w,r.h);
  const w=Math.max(.16,r.w*k/side),h=Math.max(.16,r.h*k/side);
  const bw=w*side,bh=h*side,margin=14;
  // Prefer a short horizontal pair of connectors without covering another region.
  const occupied=[r,...insets.filter(d=>d.layout.visible).flatMap(d=>[frameBox(d.layout),sourceBox(d.layout)])];
  const candidates=[];
  for(const x of [margin,W-bw-margin])for(const y of [
    Math.min(H-bh-margin,Math.max(margin,r.y+(r.h-bh)/2)),margin,H-bh-margin]){
    const overlap=occupied.reduce((sum,b)=>sum+
      Math.max(0,Math.min(x+bw,b.x+b.w+margin)-Math.max(x,b.x-margin))*
      Math.max(0,Math.min(y+bh,b.y+b.h+margin)-Math.max(y,b.y-margin)),0);
    const cost=overlap*100+Math.abs(y+bh/2-r.y-r.h/2)-Math.abs(x+bw/2-r.x-r.w/2)*.2;
    candidates.push({x:(x+bw/2)/W,y:(y+bh/2)/H,w,h,cost});
  }
  const {cost,...rect}=candidates.sort((a,b)=>a.cost-b.cost)[0];
  const stroke=(shape,radius=0,width=2)=>({color:'#272f3b',opacity:100,width,radius,shape});
  return {...sourceCoords(r),visible:true,
    rect:storeFrame({x:rect.x*W-bw/2,y:rect.y*H-bh/2,w:bw,h:bh}),
    style:{source:stroke('Solid',0,1),frame:stroke('Solid',10),links:stroke('Dashed',0,1)}};
}
function sourceCoords(r){
  const v=mainView.stage.viewer,center=mainView.stage.viewerControls,
    matrix=v.camera.projectionMatrix.clone().multiply(v.camera.matrixWorldInverse).multiply(v.rotationGroup.matrix);
  const z=vec().applyMatrix4(matrix).z;
  const anchor=vec((2*r.x+r.w)/v.width-1,1-(2*r.y+r.h)/v.height,z)
    .applyMatrix4(matrix.invert()).sub(v.translationGroup.position);
  const unit=center.getCanvasScaleFactor();
  return {anchor:anchor.toArray(),extent:[r.w*unit,r.h*unit]};
}
function sourceBox(layout){
  const [x,y]=withView(mainView,()=>projection()(vec(...layout.anchor)));
  const [w,h]=layout.extent.map(n=>n/mainView.stage.viewerControls.getCanvasScaleFactor());
  return {x:x-w/2,y:y-h/2,w,h};
}
function frameBox(layout){
  return placeFrame(layout.rect);
}
function reframe(view){
  const main=mainView.stage,ctrl=view.stage.viewerControls,r=sourceBox(view.layout),v=view.stage.viewer;
  view.stage.setParameters({cameraType:main.viewer.camera===main.viewer.perspectiveCamera?'perspective':'orthographic'});
  ctrl.orient(main.viewerControls.getOrientation());
  ctrl.center(vec(...view.layout.anchor));
  ctrl.distance(main.viewerControls.getCameraDistance()*Math.max(r.h,r.w*v.height/v.width)/main.viewer.height/figure.k);
  view.stage.viewer.requestRender();
}
function createDetail(r){
  if(r.w<14||r.h<14)return notify('Draw a larger region.');
  detailDrawing=false;toolMode('rotate');setSpin(false);
  const layout=newDetailLayout(r);
  const doc=structuredClone(sceneDocument());
  doc.selection=[];
  const plan=checkDetails([{layout,data:doc}],objects,doc.output)[0];
  const view=mountDetail(plan);
  reframe(view);chosenDetail=view;dirty=true;
  chooseView(view);updateDetails();paintFrames();
}
function mountDetail(plan){
  const id=nextInset++;
  const root=document.createElement('div');
  root.className='lens';
  root.innerHTML='<div id="lens'+id+'" class="lensHost"></div><canvas class="lensNotes"></canvas><canvas class="lensRim"></canvas>';
  $('insets').append(root);
  const host=root.firstChild,notes=host.nextSibling;
  const view={id,root,host,notes,layout:plan.layout,hits:[],picked:new Map(plan.groups.map(g=>[g.oid,new Set(g.ids)])),
    measurements:plan.notes,labels:plan.names,currentMeasure:plan.notes.at(-1)?.id,currentLabel:plan.names.at(-1)?.id,
    undoStack:[],redoStack:[],spinning:false};
  const box=frameBox(plan.layout);
  setFrameSize(view,box);
  const local=view.stage=new NGL.Stage(host,{backgroundColor:'white',cameraType:plan.view.perspective?'perspective':'orthographic',
    clipDist:.1,fogNear:100,fogFar:100,tooltip:false,hoverTimeout:-1,sampleLevel:0});
  view.objects=plan.copies.map(({src,data,model,matrix,visible,selected})=>{
    const comp=local.addComponentFromObject(src.comp.structure.getView(new NGL.Selection('')));
    comp.setTransform(new NGL.Matrix4().fromArray(matrix));comp.setVisibility(visible);
    return {id:src.id,comp,data,model,visible,selected,name:src.name,pdb:src.pdb,cache:new Map()};
  });
  view.active=view.objects.find(o=>o.id===plan.activeId);
  view.selected=view.active.selected;
  view.lastAspect=Math.min(1,local.viewer.width/local.viewer.height);
  insets.push(view);
  withView(view,()=>{
    initInteraction();setLighting();
    objects.forEach(o=>{renderLayers(o);o.comp.setVisibility(o.visible);mountPaths(o);});
    const camera=stage.viewerControls;
    camera.orient(new NGL.Matrix4().fromArray(plan.view.matrix));
    camera.distance(camera.getCameraDistance()*plan.view.aspect/lastAspect);
    stage.viewerControls.signals.changed.add(()=>{if(workView===view)drawAxes();});
    stage.viewer.requestRender();
  });
  for(const type of ['source','frame']){
    const el=document.createElement('div');el.className='detailGrip '+type;
    el.innerHTML='<button aria-label="Move '+type+'">'+(type==='source'?'Source':'Detail '+id)+'</button><i title="Resize"></i>';
    $('insets').append(el);view[type+'Grip']=el;
    el.onpointerdown=e=>startFrameDrag(e,view,type);
  }
  chosenDetail=view;paintFrames();return view;
}
function discardDetail(view){
  if(view===workView)chooseView(mainView);
  insets=insets.filter(v=>v!==view);
  view.disposed=true;
  for(const o of view.objects)for(const {rep} of o.cache.values())releaseRepresentation(rep);
  view.stage.dispose();
  // NGL leaves a final render queued and the WebGL context alive after disposal.
  view.stage.viewer.render=()=>{};
  view.stage.viewer.renderer.forceContextLoss();
  for(const el of [view.root,view.sourceGrip,view.frameGrip])el.remove();
  if(chosenDetail===view)chosenDetail=insets.at(-1);
}
function clearDetails(){
  for(const view of [...insets])discardDetail(view);
  nextInset=1;frameDrag=null;detailDrawing=false;
}
function discardLinked(oid){
  if(workView===mainView)for(const view of [...insets])if(view.objects.some(o=>o.id===oid))discardDetail(view);
  paintFrames();
}
function rectStyle(el,r){
  Object.assign(el.style,{left:r.x+'px',top:r.y+'px',width:r.w+'px',height:r.h+'px'});
}
function setFrameSize(view,r){
  rectStyle(view.root,r);
  view.root.style.borderRadius=Math.min(r.w,r.h)*view.layout.style.frame.radius/100+'px';
  const v=view.stage?.viewer;
  if(v&&!view.root.hidden){
    // Match NGL's fractional CSS dimensions so a main render won't resize unchanged insets.
    const {width,height}=view.host.getBoundingClientRect();
    if(width===v.width&&height===v.height)return;
    const d=view.stage.viewerControls.getCameraDistance()*view.lastAspect;
    view.stage.handleResize();
    view.lastAspect=Math.min(1,v.width/v.height);
    view.stage.viewerControls.distance(d/view.lastAspect);
  }
}
function pathStyle(ctx,s,scale){
  ctx.strokeStyle=s.color;ctx.globalAlpha=s.opacity/100;ctx.lineWidth=scale*s.width;
  ctx.lineCap='round';
  ctx.setLineDash(({Solid:[],Dashed:[6,4],Dotted:[.1,4]})[s.shape].map(n=>n*scale));
}
function framePath(ctx,r,s,scale){
  const m=s.width*scale/2;
  ctx.beginPath();
  ctx.roundRect(r.x+m,r.y+m,Math.max(0,r.w-2*m),Math.max(0,r.h-2*m),Math.min(r.w,r.h)*s.radius/100);
}
function border(ctx,r,s,scale){
  ctx.save();pathStyle(ctx,s,scale);framePath(ctx,r,s,scale);ctx.stroke();ctx.restore();
}
function guides(ctx,a,b,style,scale){
  const dx=b.x+b.w/2-a.x-a.w/2,dy=b.y+b.h/2-a.y-a.h/2;
  const wide=Math.abs(dx)*(a.h+b.h)>=Math.abs(dy)*(a.w+b.w);
  const edge=(r,forward,s)=>{
    const offset=Math.min(r.w,r.h)*s.radius*.00293+s.width*scale*.5;
    if(wide){
      const x=r.x+((dx>0)===forward?r.w-offset:offset);
      return [[x,r.y+offset],[x,r.y+r.h-offset]];
    }
    const y=r.y+((dy>0)===forward?r.h-offset:offset);
    return [[r.x+offset,y],[r.x+r.w-offset,y]];
  };
  const left=edge(a,true,style.source),right=edge(b,false,style.frame);
  ctx.save();pathStyle(ctx,style.links,scale);
  for(let i=0;i<2;i++){ctx.beginPath();ctx.moveTo(...left[i]);ctx.lineTo(...right[i]);ctx.stroke();}
  ctx.restore();border(ctx,a,style.source,scale);
}
function clearCanvas(c,w,h){
  const ratio=devicePixelRatio||1;
  if(c.width!==Math.round(w*ratio)||c.height!==Math.round(h*ratio)){c.width=Math.round(w*ratio);c.height=Math.round(h*ratio);}
  const ctx=c.getContext('2d');ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);return ctx;
}
function showHandles(){
  $('scene').classList.toggle('drawing',detailDrawing);
  for(const d of insets){
    const hide=wholeMode||$('detailPanel').hidden||beforeExport||!d.layout.visible||detailDrawing;
    d.sourceGrip.hidden=d.frameGrip.hidden=!!hide;
    d.root.classList.toggle('chosen',workView===d&&!beforeExport);
  }
}
function paintFrames(){
  if(exporting||!mainView)return;
  interactions.preview();
  const c=$('frames'),v=mainView.stage.viewer;
  c.hidden=!insets.length||!!beforeExport&&!exportDetails;
  if(!insets.length)return;
  if(beforeExport&&!beforeExport.fh)return;
  const scale=paperSide(v)*figureScale()/600;
  const ctx=clearCanvas(c,v.width,v.height);
  for(const d of insets){
    d.root.hidden=!d.layout.visible||c.hidden;
    if(d.root.hidden)continue;
    const a=sourceBox(d.layout),b=frameBox(d.layout);
    setFrameSize(d,b);
    guides(ctx,a,b,d.layout.style,scale);
    const rim=clearCanvas(d.root.lastChild,b.w,b.h);
    border(rim,{...b,x:0,y:0},d.layout.style.frame,scale);
    rectStyle(d.sourceGrip,a);rectStyle(d.frameGrip,b);
  }
  showHandles();
}
function startFrameDrag(e,d,type){
  if(e.button!==0||e.target===e.currentTarget)return;
  e.preventDefault();e.stopPropagation();
  chosenDetail=d;
  const resize=e.target.tagName==='I';
  frameDrag={d,type,resize,x:e.clientX,y:e.clientY,id:e.pointerId,r:type==='source'?sourceBox(d.layout):frameBox(d.layout)};
  updateDetails();
}
window.addEventListener('pointermove',e=>{
  if(!frameDrag||e.pointerId!==frameDrag.id)return;
  const {d,type,resize,x,y,r}=frameDrag,v=mainView.stage.viewer,W=v.width,H=v.height,side=Math.min(W,H);
  const dx=e.clientX-x,dy=e.clientY-y,b={...r};
  if(resize){
    const min=type==='source'?16:60;
    b.w=Math.max(min,Math.min(W-r.x,r.w+dx));b.h=Math.max(min,Math.min(H-r.y,r.h+dy));
  }else{
    b.x=Math.max(0,Math.min(W-b.w,r.x+dx));b.y=Math.max(0,Math.min(H-b.h,r.y+dy));
  }
  if(type==='frame')d.layout.rect=storeFrame(b);
  else {Object.assign(d.layout,sourceCoords(b));reframe(d);}
  paintFrames();dirty=true;
});
for(const key of ['pointerup','pointercancel','blur'])window.addEventListener(key,()=>{if(frameDrag){frameDrag=null;updateDetails();}});
on('detailTab',()=>{
  setTab(false);$('lookPanel').hidden=true;$('lookTab').setAttribute('aria-pressed','false');
  $('detailTab').setAttribute('aria-pressed','true');$('detailPanel').hidden=false;
  toolMode('rotate');updateDetails();showHandles();
});
function updateDetails(){
  const choose=$('viewChoice');
  choose.hidden=!insets.length;
  if(!choose.hidden){
    choose.innerHTML=rowSelect('Edit view','editView',Object.fromEntries([[0,'Main canvas'],...insets.filter(d=>d.layout.visible).map(d=>[d.id,'Detail '+d.id])]),String(workView.id||0));
    $('editView').onchange=e=>chooseView(insets.find(d=>d.id===+e.target.value)||mainView);
  }
  if($('detailPanel').hidden)return;
  const d=chosenDetail;
  const s=d?.layout.style[framePart];
  $('detailPanel').innerHTML='<section><h3>Detail views</h3><button class="wide soft" id="drawDetail">'+(detailDrawing?'Cancel drawing':'Draw region')+'</button>'+
    '<p>'+(detailDrawing?'Drag a rectangle on the main canvas.':insets.length?'Drag a tag to move a frame. Drag its corner to resize.':'Draw a region to create a magnified view.')+'</p>'+
    insets.map(v=>'<div data-lens="'+v.id+'" class="row '+(v===d?'selected':'')+'"><button class="lensEye" title="Show or hide">'+icon(v.layout.visible?'eye':'blind')+'</button><button class="label">Detail '+v.id+'</button><button class="lensDelete" title="Delete detail">'+icon('delete')+'</button></div>').join('')+'</section>'+
    (d?'<section><div class="line"><h3>Detail '+d.id+'</h3><button id="refit" class="soft">Match source</button></div>'+
      '<div class="mButtons"><button id="showMain">Main canvas</button><button id="showDetail">Edit detail</button></div>'+
      slider('detailSize','Frame size',10,100)+
      '</section><section><h3>Frame style</h3>'+rowSelect('Edit','framePart',{source:'Source box',frame:'Detail box',links:'Connectors'},framePart)+
      rowSelect('Line','frameLine',choices(shapes.line),s.shape)+
      '<label class="line">Color<input type="color" id="frameColor" value="'+s.color+'"></label>'+
      '<div class="mColors">'+families.map((f,i)=>'<button class="swatch" title="'+f.name+'" data-hue="'+i+'" style="--c:'+f.tones[3]+'"></button>').join('')+'</div><div class="mShades" hidden></div>'+
      slider('frameWidth','Width',1,12)+slider('frameOpacity','Opacity',0,100)+(framePart==='links'?'':slider('frameRadius','Corners',0,50))+'</section>':'');
  on('drawDetail',()=>{
    if(detailDrawing){cancelMarquee();return;}
    chooseView(mainView);setSpin(false);toolMode('pick');detailDrawing=true;showHandles();updateDetails();mobilePanel();
  });
  for(const row of $('detailPanel').querySelectorAll('[data-lens]'))row.onclick=e=>{
    const view=insets.find(v=>v.id===+row.dataset.lens);
    const b=e.target.closest('button');if(!b)return;
    if(b.classList.contains('lensDelete')){
      modal('Delete detail?', '<p>Remove Detail '+view.id+' and its annotations?</p><button class="primary" id="deleteDetail">Delete detail</button>');
      on('deleteDetail',()=>{$('modal').close();discardDetail(view);dirty=true;tree();updateDetails();paintFrames();});return;
    }
    chosenDetail=view;
    if(b.classList.contains('lensEye')){
      view.layout.visible=!view.layout.visible;
      if(!view.layout.visible&&view===workView)chooseView(mainView);
      if(workView===mainView)tree();
    }else{view.layout.visible=true;chooseView(view);}
    dirty=true;paintFrames();updateDetails();
  };
  if(!d)return;
  const edit=()=>{d.layout.visible=true;paintFrames();chooseView(d);updateDetails();};
  on('showDetail',edit);on('showMain',()=>chooseView(mainView));
  on('refit',()=>{edit();reframe(d);dirty=true;});
  $('framePart').onchange=e=>{framePart=e.target.value;updateDetails();};
  const change=(k,v)=>{s[k]=v;dirty=true;paintFrames();};
  $('frameLine').onchange=e=>change('shape',e.target.value);
  $('frameColor').oninput=e=>change('color',e.target.value);
  const shades=$('detailPanel').querySelector('.mShades');
  $('detailPanel').querySelector('.mColors').onclick=e=>{
    const b=e.target.closest('[data-hue]');if(!b)return;
    shades.hidden=false;shades.innerHTML=families[+b.dataset.hue].tones.map(c=>swatch(c,s.color)).join('');
  };
  shades.onclick=e=>{
    const c=e.target.closest('button')?.dataset.color;
    if(c){change('color',c);$('frameColor').value=c;shades.hidden=true;}
  };
  const size=d.layout.rect;
  for(const [id,key] of [['frameOpacity','opacity'],['frameWidth','width'],['frameRadius','radius'],['detailSize','size']]){
    const el=$(id);if(!el)continue;
    const show=n=>{rangeUI(el,n);el.nextElementSibling.textContent=n+(key==='width'?'':'%');};
    show(key==='size'?Math.round(100*Math.max(size.w,size.h)*figure.k):s[key]);
    el.oninput=()=>{
      const n=+el.value;
      if(key==='size'){
        const ratio=n/100/Math.max(size.w,size.h)/figure.k;
        size.w*=ratio;size.h*=ratio;dirty=true;paintFrames();
      }else change(key,n);
      show(n);
    };
  }
}
on('logo',()=>{
  if(loading||exporting)return;
  const open=()=>importPDB(LOGO_PROJECT.pdb,LOGO_PROJECT.file,LOGO_PROJECT);
  if(!dirty)return open();
  modal('Open 6inf.mr?', '<p>Opening the example will replace your current scene. Save your changes first if you want to keep them.</p><button id="keepScene" class="soft">Cancel</button><button id="openLogo" class="primary">Open 6inf.mr</button>');
  on('keepScene',()=>$('modal').close());
  on('openLogo',()=>{$('modal').close();open();});
});

function refreshPreview(){
  paintFrames();drawNotes();
  for(const d of insets)withView(d,drawNotes);
}
function figureRects(w,h){
  const k=h/beforeExport.fh;
  const map=r=>({x:(r.x-beforeExport.cx)*k+w/2,y:(r.y-beforeExport.cy)*k+h/2,w:r.w*k,h:r.h*k});
  return insets.filter(d=>d.layout.visible).map(d=>({d,a:map(sourceBox(d.layout)),b:map(frameBox(d.layout))}));
}
async function renderDetails(ctx,boxes,w,h,aa){
  const scale=Math.min(w,h)*figureScale()/600;
  for(const {d,a,b} of boxes)guides(ctx,a,b,d.layout.style,scale);
  for(const {d,b} of boxes){
    const v=d.stage.viewer,ctrl=d.stage.viewerControls,s=d.layout.style.frame;
    await new Promise(resolve=>d.stage.tasks.onZeroOnce(resolve));
    const pw=v.width,ph=v.height,dist=ctrl.getCameraDistance(),project=withView(d,projection);
    const factor=Math.max(1,Math.ceil(Math.max(b.w,b.h)*devicePixelRatio/1500));
    const tw=Math.max(1,Math.round(b.w/factor)),th=Math.max(1,Math.round(b.h/factor));
    const dots=d.objects.flatMap(o=>[...o.cache.values()].filter(r=>r.params.pointSize));
    ctx.save();
    try{
      framePath(ctx,b,s,scale);ctx.clip();
      for(const r of dots)r.rep.setParameters({pointSize:r.params.pointSize*figureScale()*th/ph});
      d.host.style.visibility='hidden';v.setSize(tw,th);ctrl.distance(dist);
      const blob=await d.stage.makeImage({factor,antialias:aa,transparent:d.active.data.transparent,trim:false});
      const bmp=await createImageBitmap(blob);ctx.drawImage(bmp,b.x,b.y,b.w,b.h);bmp.close();
      paintOutline(ctx,d,b,factor);
      withView(d,()=>paintMeasurements(ctx,p=>{
        const [x,y]=project(p);
        return [b.x+x*b.w/pw,b.y+y*b.h/ph];
      },Math.min(b.w,b.h)/600));
    }finally{
      ctx.restore();
      for(const r of dots)r.rep.setParameters({pointSize:r.params.pointSize*figureScale()});
      v.camera.view=null;v.renderer.setClearAlpha(0);v.setSize(pw,ph);
      ctrl.distance(dist);v.camera.updateProjectionMatrix();v.requestRender();d.host.style.visibility='';
    }
    border(ctx,b,s,scale);
  }
}
