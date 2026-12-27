'use strict';
function defaultOutline(light){
  const [mode,width,opacity,color]=({
    ink:['full',15,100,'#252934'],fine:['full',8,76,'#60666c'],
    silhouette:['outer',19,100,'#303643'],surface:['outer',12,85,'#38323c']
  })[light]||['off',12,100,'#303643'];
  return {mode,width,opacity,color,smoothness:50};
}
$('edgeStyle').innerHTML='<div class="mColors">'+families.map((f,i)=>
  '<button class="swatch" title="'+f.name+'" aria-label="'+f.name+'" data-tone="'+i+'" style="--c:'+f.tones[3]+'"></button>').join('')+
  '</div><div class="mShades" hidden></div>'+slider('edgeWidth','Width',1,60)+slider('edgeOpacity','Opacity',0,100)+slider('edgeSmoothness','Smoothness',0,100);
const edgeShades=$('edgeStyle').querySelector('.mShades');
function showOutline(){
  const s=state.outline;
  $('edgeMode').value=s.mode;
  $('edgeColor').value=s.color;
  $('edgeStyle').hidden=$('edgeColor').hidden=s.mode==='off';
  rangeUI($('edgeOpacity'),s.opacity);
  rangeUI($('edgeWidth'),s.width);
  rangeUI($('edgeSmoothness'),s.smoothness);
  $('edgeWidth').nextElementSibling.textContent=(s.width/10).toFixed(1);
  edgeShades.hidden=true;
}
function editEdge(key,value,save=true){
  if(save)record();
  state.outline={...state.outline,[key]:value};
  syncScene();showOutline();actions();stage.viewer.requestRender();
}
$('edgeMode').onchange=e=>editEdge('mode',e.target.value);
$('edgeColor').onchange=e=>editEdge('color',e.target.value);
on('edgeStyle',e=>{
  const b=e.target.closest('button');
  if(!b)return;
  if(b.dataset.color)editEdge('color',b.dataset.color);
  else{
    edgeShades.innerHTML=families[+b.dataset.tone].tones.map(c=>swatch(c,state.outline.color)).join('');
    edgeShades.hidden=false;
  }
});
for(const key of ['Width','Opacity','Smoothness']){
  const el=$('edge'+key);
  el.oninput=()=>{editEdge(key.toLowerCase(),+el.value,!el.editing);el.editing=true;};
  el.onchange=()=>el.editing=false;
}

// Keep NGL's clipping and analytic sphere/cylinder depth in the silhouette pass.
const depthMaterials=new WeakMap();
function depthMaterial(src){
  let mat=depthMaterials.get(src);
  if(!mat){
    mat=src.clone();
    mat.transparent=false;mat.depthWrite=true;
    depthMaterials.set(src,mat);
    src.addEventListener('dispose',()=>mat.dispose());
  }
  mat.uniforms=src.uniforms;mat.side=src.side;
  if(mat.original!==src.fragmentShader){
    mat.original=src.fragmentShader;
    const z=/gl_FragDepthEXT\s*=/.test(mat.original)?'gl_FragDepthEXT':'gl_FragCoord.z';
    mat.fragmentShader=mat.original.replace(/}\s*$/, '\nfloat inkZ = '+z+' * 255.0; gl_FragColor = vec4(floor(inkZ)/255.0, fract(inkZ), 0., 1.);\n}');
    mat.needsUpdate=true;
  }
  return mat;
}
function depthMap(view,factor,preview){
  const v=view.stage.viewer,hidden=[];
  // Wire already draws the pocket edges. Avoid inking them and the path halo twice.
  function omit(rep){
    for(const buf of rep.repr.bufferList)for(const group of [buf.group,buf.wireframeGroup]){
      if(group?.visible){hidden.push(group);group.visible=false;}
    }
  }
  const w=Math.round(v.width),h=Math.round(v.height),W=w*factor,H=h*factor;
  const pixels=new Uint8Array(w*h*4),depth=new Uint16Array(W*H);
  const target=new v.pickingTarget.constructor(w,h),original=[],alpha=v.renderer.getClearAlpha();
  const cam=v.camera,oldView=cam.view;
  try{
    for(const o of view.objects){
      for(const l of o.data.layers)if(l.pocket)for(const [id,r] of o.cache)
        if(id.startsWith(l.id+':Mesh'))omit(r.rep);
      for(const entry of o.pathShapes?.values()||[])for(const part of entry.parts)part.reprList.forEach(omit);
    }
    v.modelGroup.traverseVisible(mesh=>{
      if(!mesh.material?.fragmentShader)return;
      original.push([mesh,mesh.material]);mesh.material=depthMaterial(mesh.material);
    });
    v.renderer.setClearAlpha(0);
    for(let y=0;y<H;y+=h)for(let x=0;x<W;x+=w){
      if(preview)v.__renderModelGroup(cam,target);
      else{cam.setViewOffset(W,H,x,y,w,h);v.render(false,target);}
      v.renderer.readRenderTargetPixels(target,0,0,w,h,pixels);
      for(let j=0;j<h;j++){
        let i=(h-j-1)*w*4,offset=(j+y)*W+x;
        for(let k=0;k<w;k++,i+=4)if(pixels[i+3])depth[offset+k]=1+pixels[i]*255+pixels[i+1];
      }
    }
  }finally{
    for(const group of hidden)group.visible=true;
    for(const [mesh,mat] of original)mesh.material=mat;
    target.dispose();v.renderer.setClearAlpha(alpha);
    if(!preview){cam.view=oldView;cam.updateProjectionMatrix();}
  }
  return {depth,W,H};
}
// Mark only background connected to a canvas edge. Enclosed gaps stay unlined.
function fillHoles(depth,w,h){
  const queue=new Int32Array(depth.length);
  let head=0,tail=0;
  function visit(i){if(depth[i]===0){depth[i]=65535;queue[tail++]=i;}}
  for(let x=0;x<w;x++){visit(x);visit(depth.length-w+x);}
  for(let y=0;y<depth.length;y+=w){visit(y);visit(y+w-1);}
  while(head<tail){
    const i=queue[head++];
    if(i%w)visit(i-1);
    if(i%w!==w-1)visit(i+1);
    if(i>=w)visit(i-w);
    if(i<depth.length-w)visit(i+w);
  }
  for(let i=0;i<depth.length;i++)depth[i]=depth[i]===65535?0:1;
}
// Each bit is a crossing on one side of a pixel cell. Follow shared sides only,
// keeping endpoints at branches fixed so adjacent ribbons never get stitched together.
function traceContours(ctx,d,w,h,threshold,strength,scale){
  const cells=new Uint8Array(w*h),step=[-w,1,w,-1],ox=[0,.5,0,-.5],oy=[-.5,0,.5,0];
  const pair=m=>m===3||m===5||m===6||m===9||m===10||m===12;
  function edge(i,k,delta){
    const a=d[i],b=d[i+k];
    if(!a||!b)return a!==b;
    const gap=Math.abs(a-b);
    if(gap>threshold)return true;
    // Recover a weak sample between two strong depth steps in the same direction.
    if(gap<threshold*(1-.68*strength))return false;
    for(const j of [i-delta,i+delta])
      if(!d[j]||!d[j+k]||(d[j]-d[j+k])*Math.sign(a-b)<=threshold)return false;
    return true;
  }
  for(let y=1;y<h;y++)for(let x=1,i=y*w+1;x<w;x++,i++){
    const a=i-w-1;
    if(!(d[a]||d[a+1]||d[i]||d[i-1]))continue;
    const mask=+edge(a,1,w)|edge(a+1,w,1)<<1|edge(i-1,1,w)<<2|edge(a,w,1)<<3;
    cells[i]=pair(mask)?mask|16:mask;
  }
  const radius=Math.max(1,Math.round((.6+2.4*strength)*scale));
  function stroke(points,loop){
    const n=points.length/2;
    if(n<2)return;
    const r=Math.min(radius,Math.floor((n-1)/2));
    const filtered=[];
    for(let i=0;i<n;i++){
      const x=points[i*2],y=points[i*2+1];
      let sx=0,sy=0;
      const limit=loop?r:Math.min(r,i,n-1-i);
      for(let j=1;j<=limit;j++){
        const a=2*((i+n-j)%n),b=2*((i+j)%n),weight=limit+1-j;
        sx+=(points[a]+points[b]-2*x)*weight;
        sy+=(points[a+1]+points[b+1]-2*y)*weight;
      }
      const mix=strength/(limit+1)**2;
      filtered.push(x+sx*mix,y+sy*mix);
    }
    if(loop)ctx.moveTo((filtered[0]+filtered.at(-2))/2,(filtered[1]+filtered.at(-1))/2);
    else ctx.moveTo(filtered[0],filtered[1]);
    for(let i=0;i<n;i++){
      const a=i*2,b=(a+2)%(2*n);
      if(!loop&&i===n-1)ctx.lineTo(filtered[a],filtered[a+1]);
      else ctx.quadraticCurveTo(filtered[a],filtered[a+1],(filtered[a]+filtered[b])/2,(filtered[a+1]+filtered[b+1])/2);
    }
    if(loop)ctx.closePath();
  }
  // Trace open ends first, then the remaining closed contours.
  for(let pass=0;pass<2;pass++)for(let i=w+1;i<cells.length;i++){
    if(!(cells[i]&15)||(!pass&&cells[i]&16))continue;
    while(cells[i]&15){
      const points=[];
      let j=i,loop=false;
      if(!pass)points.push(i%w,Math.floor(i/w));
      do{
        const bit=cells[j]&-cells[j],k=31-Math.clz32(bit);
        cells[j]^=bit;
        points.push(j%w+ox[k],Math.floor(j/w)+oy[k]);
        j+=step[k];
        if(j<0||j>=cells.length||!(cells[j]&(1<<(k^2))))break;
        const through=cells[j]&16;
        cells[j]^=1<<(k^2);
        if(pass&&j===i){loop=true;break;}
        if(!through){points.push(j%w,Math.floor(j/w));break;}
      }while(cells[j]&15);
      stroke(points,loop);
    }
  }
}
function paintOutline(ctx,view,box,factor=1,preview=false){
  const s=view.active.data.outline;
  if(!s||s.mode==='off'||!s.opacity)return;
  const v=view.stage.viewer,{depth:d,W,H}=depthMap(view,factor,preview);
  if(s.mode==='outer')fillHoles(d,W,H);
  const threshold=Math.max(36,65025*1.05/(v.camera.far-v.camera.near));
  const edge=(a,b)=>a&&b?Math.abs(a-b)>threshold:!!(a||b);
  ctx.save();ctx.translate(box.x,box.y);ctx.scale(box.w/W,box.h/H);
  ctx.strokeStyle=s.color;ctx.globalAlpha=s.opacity/100;
  const side=preview&&view===mainView?paperSide(v):Math.min(W,H);
  ctx.lineWidth=s.width/10*side/600*(view===mainView?figureScale():1);
  ctx.lineCap=ctx.lineJoin='round';ctx.beginPath();
  if(s.smoothness){
    traceContours(ctx,d,W,H,threshold,s.smoothness/100,side/600*(view===mainView?figureScale():1));
    ctx.stroke();ctx.restore();return;
  }
  // March between pixel centers, connecting diagonals without stair-step corners.
  for(let y=1;y<H;y++)for(let x=1,i=y*W+1;x<W;x++,i++){
    const a=d[i-W-1],b=d[i-W],c=d[i],e=d[i-1];
    if(!(a||b||c||e))continue;
    const top=edge(a,b),right=edge(b,c),bottom=edge(c,e),left=edge(e,a);
    if(!top&&!right&&!bottom&&!left)continue;
    const u=x-.5,t=y-.5;
    if(top+right+bottom+left===2){
      if(top)ctx.moveTo(x,t);else if(left)ctx.moveTo(u,y);else ctx.moveTo(x+0.5,y);
      if(bottom)ctx.lineTo(x,y+.5);else if(right)ctx.lineTo(x+.5,y);else ctx.lineTo(u,y);
    }else{
      if(top){ctx.moveTo(x,t);ctx.lineTo(x,y);}
      if(left){ctx.moveTo(u,y);ctx.lineTo(x,y);}
      if(right){ctx.moveTo(x+.5,y);ctx.lineTo(x,y);}
      if(bottom){ctx.moveTo(x,y+.5);ctx.lineTo(x,y);}
    }
  }
  ctx.stroke();ctx.restore();
}
function previewOutline(view){
  const s=view.active.data.outline,v=view.stage.viewer;
  if(!s||s.mode==='off'||!s.opacity){
    if(view.ink)view.ink.hidden=true;
    return;
  }
  if(!view.ink){
    view.ink=document.createElement('canvas');view.ink.className='inkOverlay';
    view.host.after(view.ink);
  }
  const c=view.ink;
  c.hidden=false;c.width=Math.round(v.width*devicePixelRatio);c.height=Math.round(v.height*devicePixelRatio);
  const ctx=c.getContext('2d');ctx.scale(devicePixelRatio,devicePixelRatio);
  paintOutline(ctx,view,{x:0,y:0,w:v.width,h:v.height},1,true);
}
