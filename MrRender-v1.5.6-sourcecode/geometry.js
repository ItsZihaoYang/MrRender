'use strict';
// CIAAW 2024 abridged standard atomic weights, https://ciaaw.org/abridged-atomic-weights.htm
const massTable = {"H":1.008,"HE":4.0026,"LI":6.94,"BE":9.0122,"B":10.81,"C":12.011,"N":14.007,"O":15.999,"F":18.998,"NE":20.18,"NA":22.99,"MG":24.305,"AL":26.982,"SI":28.085,"P":30.974,"S":32.06,"CL":35.45,"AR":39.95,"K":39.098,"CA":40.078,"SC":44.956,"TI":47.867,"V":50.942,"CR":51.996,"MN":54.938,"FE":55.845,"CO":58.933,"NI":58.693,"CU":63.546,"ZN":65.38,"GA":69.723,"GE":72.63,"AS":74.922,"SE":78.971,"BR":79.904,"KR":83.798,"RB":85.468,"SR":87.62,"Y":88.906,"ZR":91.222,"NB":92.906,"MO":95.95,"RU":101.07,"RH":102.91,"PD":106.42,"AG":107.87,"CD":112.41,"IN":114.82,"SN":118.71,"SB":121.76,"TE":127.6,"I":126.9,"XE":131.29,"CS":132.91,"BA":137.33,"LA":138.91,"CE":140.12,"PR":140.91,"ND":144.24,"SM":150.36,"EU":151.96,"GD":157.25,"TB":158.93,"DY":162.5,"HO":164.93,"ER":167.26,"TM":168.93,"YB":173.05,"LU":174.97,"HF":178.49,"TA":180.95,"W":183.84,"RE":186.21,"OS":190.23,"IR":192.22,"PT":195.08,"AU":196.97,"HG":200.59,"TL":204.38,"PB":207.2,"BI":208.98,"TH":232.04,"PA":231.04,"U":238.03};
massTable.D=2.0141;
const vec=(...args)=>new NGL.Vector3(...args);
let geomCache=new WeakMap();
function invalidateGeometry(){geomCache=new WeakMap();}
function nonCollinear(points) {
  if(points.length<3) return false;
  const a=points[0], b=points.find(p=>p.distanceToSquared(a)>1e-10);
  if(!b) return false;
  const u=b.clone().sub(a).normalize();
  return points.some(p=>p.clone().sub(a).cross(u).lengthSq()>1e-10);
}
// Jacobi diagonalization of a symmetric 3x3 covariance matrix.
// The least-variance eigenvector is the orthogonal least-squares plane normal.
function fitPlane(points,center) {
  if(!nonCollinear(points)) throw Error('Choose at least three non-collinear atoms.');
  const a=[[0,0,0],[0,0,0],[0,0,0]], v=[[1,0,0],[0,1,0],[0,0,1]];
  for(const p of points) {
    const d=p.clone().sub(center).toArray();
    for(let i=0;i<3;i++) for(let j=0;j<3;j++) a[i][j]+=d[i]*d[j];
  }
  for(let n=0;n<32;n++){
    const [i,j]=[[0,1],[1,2],[0,2]].sort(([p,q],[r,s])=>Math.abs(a[r][s])-Math.abs(a[p][q]))[0];
    if(Math.abs(a[i][j])<1e-12) break;
    const t=.5*Math.atan2(2*a[i][j],a[j][j]-a[i][i]), c=Math.cos(t),s=Math.sin(t);
    const turn=(x,y)=>[c*x-s*y,s*x+c*y];
    for(let k=0;k<3;k++) {
      [a[k][i],a[k][j]]=turn(a[k][i],a[k][j]);
      [v[k][i],v[k][j]]=turn(v[k][i],v[k][j]);
    }
    for(let k=0;k<3;k++) [a[i][k],a[j][k]]=turn(a[i][k],a[j][k]);
  }
  const [min,mid,max]=[0,1,2].sort((i,j)=>a[i][i]-a[j][j]);
  if(a[mid][mid]-a[min][min] < a[max][max]*1e-10) throw Error('No unique plane. Choose a flatter group.');
  const normal=vec(...v.map(row=>row[min])).normalize();
  let radius=0;
  for(const p of points) radius=Math.max(radius,p.distanceTo(center));
  const x=vec(...v.map(row=>row[max])).normalize(), y=normal.clone().cross(x);
  return {normal,x,y,radius,points};
}
function evaluatePoint(point,pool=objects) {
  if(geomCache.has(point)) return geomCache.get(point);
  const center=vec(), points=[];
  let weight=0;
  for(const g of point.groups) {
    const o=pool.find(o=>o.id===g.oid);
    if(!o) throw Error('Object unavailable.');
    const atom=o.comp.structure.getAtomProxy();
    for(const index of g.ids) {
      atom.index=index;
      const p=atom.positionToVector3().applyMatrix4(o.comp.matrix);
      const mass=point.kind==='mass'?massTable[atom.element.toUpperCase()]:1;
      if(!Number.isFinite(mass)) throw Error('Unknown mass for '+(atom.element||'element')+'. Choose geometric center.');
      center.addScaledVector(p,mass);
      weight+=mass;
      if(point.kind==='plane') points.push(p);
    }
  }
  if(!weight) throw Error('Select atoms first.');
  center.divideScalar(weight);
  const result={center,kind:point.kind};
  if(point.kind==='plane') Object.assign(result,fitPlane(points,center));
  geomCache.set(point,result);
  return result;
}
function signedHeight(p,plane){
  return plane.normal.dot(p)-plane.normal.dot(plane.center);
}
function meanHeight(plane,other) {
  return plane.points.reduce((s,p)=>s+Math.abs(signedHeight(p,other)),0)/plane.points.length;
}
function measureGeometry(m) {
  const a=evaluatePoint(m.a), b=m.b?evaluatePoint(m.b):null;
  if(!b) return {a};
  let start=a.center,end=b.center,value;
  if(a.normal && b.normal) {
    if(m.metric==='mean') value=(meanHeight(a,b)+meanHeight(b,a))/2;
  } else if(a.normal || b.normal) {
    const plane=a.normal?a:b;
    start=(a.normal?b:a).center;
    end=start.clone().addScaledVector(plane.normal,-signedHeight(start,plane));
  }
  return {a,b,start,end,value:value??start.distanceTo(end)};
}
function measurementValue(m) {
  try {
    const {value}=measureGeometry(m);
    if(value===undefined) return 'Plane';
    return (m.metric==='mean'?'Avg. ':'')+value.toFixed(m.style.digits)+' Å';
  } catch {return 'Undefined';}
}
// Screen-space annotations share the projection of the WebGL scene. Capture projection
// before tiled output changes the camera. Fonts and strokes scale with the short side.
function projection() {
  const v=stage.viewer, offset=v.translationGroup.position.clone();
  const matrix=v.camera.projectionMatrix.clone().multiply(v.camera.matrixWorldInverse).multiply(v.rotationGroup.matrix);
  const w=v.width,h=v.height;
  return p=>{
    const q=p.clone().add(offset).applyMatrix4(matrix);
    return [(q.x+1)*w/2,(1-q.y)*h/2];
  };
}
function paintMeasurements(ctx,project,scale,preview=false) {
  const line=(a,b)=>{
    ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
  };
  function mark(p,s,color=s.color) {
    const [x,y]=project(p),r=s.size*scale;
    ctx.globalAlpha=s.opacity/100;
    ctx.fillStyle=ctx.strokeStyle=color;
    ctx.lineWidth=1.7*scale;
    ctx.beginPath();
    if(s.shape==='Diamond') {
      ctx.moveTo(x-r,y); ctx.lineTo(x,y-r);ctx.lineTo(x+r,y);ctx.lineTo(x,y+r);ctx.closePath();
    } else ctx.arc(x,y,r,0,Math.PI*2);
    if(s.shape==='Ring') ctx.stroke(); else ctx.fill();
  }
  function plane(g,s) {
    if(!g.normal) return;
    const radius=g.radius*s.size/100;
    const square=s.shape==='Square', n=square?4:60;
    ctx.beginPath();
    for(let j=0;j<n;j++) {
      const angle=(j+(square ? .5 : 0))*Math.PI*2/n;
      const r=radius*(square?Math.SQRT2:1);
      const pt=project(g.center.clone().addScaledVector(g.x,Math.cos(angle)*r).addScaledVector(g.y,Math.sin(angle)*r));
      if(j) ctx.lineTo(...pt); else ctx.moveTo(...pt);
    }
    ctx.closePath();
    ctx.globalAlpha=s.opacity/100;
    ctx.fillStyle=ctx.strokeStyle=s.color;
    ctx.lineWidth=1.4*scale;
    if(s.shape!=='Outline') ctx.fill();
    ctx.stroke();
  }
  paintForegroundPaths(ctx,project,scale);
  const captions=[];
  if(!exporting)workView.hits=[];
  function draw(m) {
    const s=m.style;
    let g;
    try { g=measureGeometry(m); } catch { return; }
    const {a,b,start,end}=g;
    ctx.save();
    plane(a,s.plane);
    if(b) {
      plane(b,s.plane);
      const p=project(start),q=project(end);
      ctx.globalAlpha=s.line.opacity/100;
      ctx.strokeStyle=s.line.color;
      ctx.lineWidth=scale*s.line.size;
      ctx.lineCap='round';
      const dash={'Solid':[],'Dashed':[5,4],'Dotted':[.1,4]}[s.line.shape];
      ctx.setLineDash(dash.map(k=>k*scale));
      line(p,q);
      ctx.setLineDash([]);
      if(!!a.normal!==!!b.normal) mark(end,s.center);
      captions.push({s:s.text,x:(p[0]+q[0])/2,y:(p[1]+q[1])/2,text:measurementValue(m)});
    }
    for(const point of [a,b]) if(point) {
      const marker=point.kind==='atom'?s.atom:s.center;
      mark(point.center,marker,point===b&&marker.colorB?marker.colorB:marker.color);
    }
    ctx.restore();
  }
  if(preview||exportNotes)for(const m of measurements) if(m.visible) draw(m);
  if(preview||exportLabels)for(const item of labels)if(item.visible){
    const [x,y]=project(evaluatePoint(item.point).center);
    captions.push({s:item.style.text,x,y,text:item.text,item});
  }
  for(const {s,x,y,text,item} of captions) {
    ctx.save();
    ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.font=(s.italic?'italic ':'')+(s.bold?'700 ':'400 ')+s.size*scale+'px "'+s.font+'",Arial,sans-serif';
    ctx.globalAlpha=s.opacity/100;
    ctx.fillStyle=s.color;
    ctx.lineJoin='round';
    const px=x+s.x*scale,py=y+s.y*scale;
    if(item&&preview){
      const w=ctx.measureText(text).width+8,h=s.size*scale+6;
      workView.hits.push({item,x:px-w/2,y:py-h/2,w,h});
    }
    if(s.halo) {
      const [r,g,b]=s.color.slice(1).match(/../g).map(v=>parseInt(v,16));
      ctx.strokeStyle=r*.2126+g*.7152+b*.0722<145?'#ffffffe8':'#142037e8';
      ctx.lineWidth=3*scale;ctx.strokeText(text,px,py);
    }
    ctx.fillText(text,px,py);
    ctx.restore();
  }
  if(preview) {
    if(pendingPoint) {
      try {
        const pt=evaluatePoint(pendingPoint);
        plane(pt,defaultStyle().plane);
        mark(pt.center,{color:'#d25d34',size:6,opacity:100,shape:'Diamond'});
      } catch {}
    }
    ctx.fillStyle='#0e87fc';
    ctx.strokeStyle='#fff';
    ctx.globalAlpha=.85;
    for(const [id,set] of picked) {
      const o=objectById(id);
      if(!o?.visible) continue;
      const atom=o.comp.structure.getAtomProxy();
      const stride=Math.max(1,Math.ceil(set.size/3500));
      let i=0;
      ctx.beginPath();
      for(const n of set) {
        if(i++%stride) continue;
        atom.index=n;
        const [x,y]=project(atom.positionToVector3().applyMatrix4(o.comp.matrix));
        const r=set.size<80?4:2;
        ctx.moveTo(x+r,y); ctx.arc(x,y,r,0,2*Math.PI);
      }
      ctx.fill(); ctx.stroke();
    }
  }
}
function drawNotes() {
  if(!stage || exporting) return;
  const c=workView.notes,v=stage.viewer;
  workView.hits=[];
  const preview=!beforeExport;
  c.hidden=!(hasForegroundPaths()||labels.some(l=>l.visible)&&(preview||exportLabels) || measurements.some(m=>m.visible) && (preview||exportNotes) || preview && (picked.size||pendingPoint));
  if(c.hidden) return;
  const ratio=devicePixelRatio||1;
  const w=Math.round(v.width*ratio),h=Math.round(v.height*ratio);
  if(c.width!==w || c.height!==h){c.width=w;c.height=h;}
  const ctx=c.getContext('2d');
  ctx.setTransform(ratio,0,0,ratio,0,0);
  ctx.clearRect(0,0,v.width,v.height);
  const side=preview||workView!==mainView?Math.min(v.width,v.height):beforeExport.fh*Math.min(1,outputWidth/outputHeight);
  ctx.save();
  paintMeasurements(ctx,projection(),side*(workView===mainView?figureScale():1)/600,preview);
  ctx.restore();
}
function composeNotes(ctx,project,w,h) {
  const zoom=h/beforeExport.fh;
  const map=p=>{
    const [x,y]=project(p);
    return [(x-beforeExport.cx)*zoom+w/2,(y-beforeExport.cy)*zoom+h/2];
  };
  paintMeasurements(ctx,map,Math.min(w,h)*figureScale()/600);
}
