'use strict';
// A single paper-space transform. Offsets are in units of the canvas short side.
// No atom coordinates, camera orientations or measured distances are rewritten.
const plainFigure=()=>({k:1,x:0,y:0,aspect:null});
let figure=plainFigure(),wholeMode=false,figureDrag=null,wheelUntil=0,renderingTiles=false;
function readFigure(raw){
  if(raw===undefined)return plainFigure();
  const {k,x,y,aspect}=raw;
  check(Number.isFinite(k)&&k>=.1&&k<=4&&Number.isFinite(x)&&Number.isFinite(y)&&
    Math.abs(x)<=1000&&Math.abs(y)<=1000&&
    (aspect===null||Number.isFinite(aspect)&&aspect>0&&aspect<=100));
  return {k,x,y,aspect};
}
function figureFill(){
  return beforeExport&&figure.aspect!==null?framingScale/100:1;
}
function figureScale(){return figure.k*figureFill();}
function cropSide(){
  return beforeExport.fh*Math.min(1,outputWidth/outputHeight);
}
function paperSide(v){
  return beforeExport?.fh&&!renderingTiles?cropSide():Math.min(v.width,v.height);
}
function lensScale(v){
  if(beforeExport?.fh&&figure.aspect!==null&&v.camera===v.perspectiveCamera)
    return figureScale()*paperSide(v)/v.height/beforeExport.aspect;
  return figure.k;
}
// NGL sets a view offset for each render tile. Compose the paper transform
// with each tile's own viewport, including for perspective cameras and picking.
function installFigureProjection(view){
  const v=view.stage.viewer,ctrl=view.stage.viewerControls;
  for(const camera of [v.orthographicCamera,v.perspectiveCamera]){
    const original=camera.updateProjectionMatrix;
    camera.updateProjectionMatrix=function(){
      const k=lensScale(v);
      if(k===1&&!figure.x&&!figure.y)return original.call(this);
      const prev=this.view;
      const tile=prev?.enabled?prev:{fullWidth:v.width,fullHeight:v.height,offsetX:0,offsetY:0,width:v.width,height:v.height};
      const W=tile.fullWidth,H=tile.fullHeight,side=paperSide(v)*figureFill();
      this.view={enabled:true,fullWidth:W*k,fullHeight:H*k,width:tile.width,height:tile.height,
        offsetX:tile.offsetX+W*((k-1)/2-figure.x*side/v.width),
        offsetY:tile.offsetY+H*((k-1)/2-figure.y*side/v.height)};
      try{return original.call(this);}finally{this.view=prev;}
    };
  }
  const unit=ctrl.getCanvasScaleFactor.bind(ctrl);
  ctrl.getCanvasScaleFactor=(z=0)=>unit(z)/lensScale(v);
}
// Freeze relative panel placement when the first group gesture starts, including
// if export, a sidebar or a different display changes the canvas aspect ratio.
function paperBounds(){
  const v=mainView.stage.viewer,side=paperSide(v);
  const a=figure.aspect??(beforeExport?outputWidth/outputHeight:v.width/v.height);
  const width=side*Math.max(1,a),height=side*Math.max(1,1/a);
  return {side,width,height,k:figureScale(),
    cx:v.width/2+figure.x*side*figureFill(),cy:v.height/2+figure.y*side*figureFill()};
}
function placeFrame(r){
  const {side,width,height,k,cx,cy}=paperBounds();
  const w=r.free?r.w*side:Math.min(width,r.w*side),h=r.free?r.h*side:Math.min(height,r.h*side);
  const clip=(x,limit)=>r.free?x:Math.max(0,Math.min(limit,x));
  return {w:w*k,h:h*k,x:cx+k*(clip(r.x*width-w/2,width-w)-width/2),
    y:cy+k*(clip(r.y*height-h/2,height-h)-height/2)};
}
function storeFrame({x,y,w,h}){
  const b=paperBounds();
  return {x:.5+(x+w/2-b.cx)/b.width/b.k,y:.5+(y+h/2-b.cy)/b.height/b.k,
    w:w/b.side/b.k,h:h/b.side/b.k,...(figure.aspect!==null?{free:true}:{})};
}
function refreshFigure(){
  const v=mainView.stage.viewer;
  $('figurePercent').textContent=Math.round(100*figure.k)+'%';
  v.camera.updateProjectionMatrix();
  for(const view of [mainView,...insets])for(const o of view.objects)for(const r of o.cache.values())
    if(r.params.pointSize)r.rep.setParameters({pointSize:r.params.pointSize*figureScale()});
  paintFrames();drawNotes();v.requestRender();actions();
}
function changeFigure(next,start=true){
  if(start)record();
  figure=next;dirty=true;refreshFigure();
}
function toggleWhole(enabled){
  if(enabled===wholeMode||!state||beforeExport||exporting)return;
  figureDrag=null;wheelUntil=0;
  if(enabled){
    cancelMarquee();chooseView(mainView);setSpin(false);mobilePanel();
  }
  wholeMode=enabled;
  $('figureSurface').hidden=$('figureStatus').hidden=!enabled;
  $('wholeFigure').classList.toggle('active',enabled);
  $('wholeFigure').setAttribute('aria-pressed',String(enabled));
  $('reset').title=enabled?'Reset whole figure (0)':'Reset view (0)';
  for(const id of ['fit','spin','projection','level'])$(id).disabled=enabled;
  for(const id of ['left','inspector','dock'])$(id).inert=enabled;
  document.querySelector('nav').inert=enabled;
  toolMode(enabled?'whole':'rotate');
  showHandles();refreshFigure();
}
function figureZoom(factor,x=0,y=0,wheel=false){
  const k=Math.max(.1,Math.min(4,figure.k*factor));
  if(k===figure.k)return;
  const v=mainView.stage.viewer,S=Math.min(v.width,v.height),q=k/figure.k,now=performance.now();
  changeFigure({k,x:figure.x*q+(1-q)*x/S,y:figure.y*q+(1-q)*y/S,aspect:figure.aspect??v.width/v.height},
    !wheel||now>wheelUntil);
  wheelUntil=wheel?now+300:0;
}
function resetFigure(){
  wheelUntil=0;
  if(figure.aspect!==null||figure.k!==1||figure.x||figure.y)changeFigure(plainFigure());
}
const surface=$('figureSurface');
on('wholeFigure',()=>toggleWhole(!wholeMode));
on('figureDone',()=>toggleWhole(false));
surface.onpointerdown=e=>{
  if(e.button!==0||figureDrag||!wholeMode)return;
  e.preventDefault();
  surface.setPointerCapture(e.pointerId);
  wheelUntil=0;
  const v=mainView.stage.viewer;
  figureDrag={id:e.pointerId,x:e.clientX,y:e.clientY,base:figure,side:Math.min(v.width,v.height),aspect:v.width/v.height};
};
surface.onpointermove=e=>{
  const d=figureDrag;
  if(!d||e.pointerId!==d.id)return;
  const dx=e.clientX-d.x,dy=e.clientY-d.y;
  if(!d.moved&&!dx&&!dy)return;
  changeFigure({...d.base,aspect:d.base.aspect??d.aspect,x:d.base.x+dx/d.side,y:d.base.y+dy/d.side},!d.moved);
  d.moved=true;
};
surface.onpointerup=surface.onlostpointercapture=surface.onpointercancel=()=>figureDrag=null;
surface.addEventListener('wheel',e=>{
  e.preventDefault();e.stopPropagation();
  if(figureDrag||!wholeMode)return;
  const r=surface.getBoundingClientRect(),delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?r.height:1);
  figureZoom(Math.exp(-Math.min(450,Math.max(-450,delta))*.0015),e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2,true);
},{passive:false});
