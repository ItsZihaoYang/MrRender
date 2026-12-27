'use strict';
// Static 1 Å lattice in object coordinates. All distances are geometric estimates.
function scanVoids(atoms){
  if(!atoms.length)throw Error('No protein heavy atoms in this selection.');
  const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
  for(const a of atoms)for(let k=0;k<3;k++){
    lo[k]=Math.min(lo[k],Math.floor(a[k])-10);
    hi[k]=Math.max(hi[k],Math.ceil(a[k])+10);
  }
  const [w,h,l]=hi.map((v,k)=>v-lo[k]+1),slice=w*h,n=slice*l;
  if(n>4000000||atoms.length>100000)throw Error('Grid too large. Select fewer or closer chains.');
  const space=new Float32Array(n).fill(6),nearest=new Int32Array(n).fill(-1);
  for(const [x,y,z,r,id] of atoms){
    const a=x-lo[0],b=y-lo[1],c=z-lo[2];
    for(let k=Math.ceil(c-7);k<=c+7;k++)for(let j=Math.ceil(b-7);j<=b+7;j++){
      const yz=(j-b)**2+(k-c)**2;
      if(yz>49)continue;
      for(let i=Math.ceil(a-7),q=i+j*w+k*slice;i<=a+7;i++,q++){
        const gap=Math.sqrt(yz+(i-a)**2)-r;
        if(gap<space[q]){space[q]=gap;nearest[q]=id;}
      }
    }
  }
  const xyz=q=>[lo[0]+q%w,lo[1]+Math.floor(q/w)%h,lo[2]+Math.floor(q/slice)];
  const steps=[1,-1,w,-w,slice,-slice],rays=[];
  for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++)
    if(x||y||z)rays.push([x+y*w+z*slice,Math.floor(9/Math.hypot(x,y,z))]);
  const pocket=new Uint8Array(n),parent=new Int32Array(n).fill(-1),queue=new Int32Array(n);
  // First flood the open exterior. Only exterior-connected cells seed escape paths.
  let end=1;
  parent[0]=0;
  for(let i=0;i<end;i++){
    const q=queue[i],x=q%w,y=Math.floor(q/w)%h;
    for(const step of steps){
      const j=q+step;
      if(parent[j]!==-1||space[j]<4||step===1&&x===w-1||step===-1&&!x||step===w&&y===h-1||step===-w&&!y)continue;
      parent[j]=j;queue[end++]=j;
    }
  }
  for(let z=5;z<l-5;z++)for(let y=5;y<h-5;y++)for(let x=5,q=z*slice+y*w+x;x<w-5;x++,q++){
    if(space[q]<1||parent[q]!==-1||nearest[q]<0)continue;
    let hits=0;
    for(const [delta,count] of rays){
      for(let t=1;t<=count;t++)if(space[q+t*delta]<.35){hits++;break;}
    }
    if(hits>=20)pocket[q]=1;
  }
  // One shortest six-neighbor route per pocket, with a 1 Å clearance at lattice sites.
  for(let i=0;i<end;i++){
    const q=queue[i];
    for(const step of steps){
      const j=q+step;
      if(parent[j]===-1&&space[j]>=1){parent[j]=q;queue[end++]=j;}
    }
  }
  const rows=[];
  for(let q=0;q<n;q++){
    if(!pocket[q])continue;
    end=1;queue[0]=q;pocket[q]=0;
    let seed=q;
    const walls=new Map();
    for(let i=0;i<end;i++){
      const j=queue[i],a=nearest[j];
      if(space[j]>space[seed])seed=j;
      walls.set(a,(walls.get(a)||0)+1);
      for(const step of steps)if(pocket[j+step]){
        pocket[j+step]=0;queue[end++]=j+step;
      }
    }
    if(end<12||walls.size<3)continue;
    const path=[];
    if(parent[seed]>=0){
      let j=seed;
      while(parent[j]!==j){path.push(xyz(j));j=parent[j];}
      path.push(xyz(j));
    }
    const ids=[...walls.keys()].sort((a,b)=>walls.get(b)-walls.get(a)).slice(0,96);
    rows.push({volume:end,center:xyz(seed),ids,path});
  }
  return rows.sort((a,b)=>b.volume-a.volume);
}

// Tunnel panel
function checkedPath(path){
  check(Array.isArray(path)&&path.length<=10000);
  for(const [i,p] of path.entries()){
    check(Array.isArray(p)&&p.length===3&&p.every(v=>inRange(v,-100000,100000)));
    if(i)check(Math.hypot(...p.map((x,j)=>x-path[i-1][j]))===1);
  }
  return path;
}
function mountPaths(o){
  if(!o.data.paths?.length)return;
  const shape=new NGL.Shape('Candidate paths'),color=[.12,.48,.55];
  for(const path of o.data.paths){
    let start=0;
    for(let i=0;i<path.length;i++){
      if(i&&i+1<path.length&&path[i].every((v,k)=>2*v===path[i-1][k]+path[i+1][k]))continue;
      shape.addSphere(path[i],color,.51);
      if(i)shape.addCylinder(path[start],path[i],color,.51);
      start=i;
    }
  }
  o.tubes=stage.addComponentFromObject(shape);
  o.tubes.addRepresentation('buffer',{opacity:.68,disablePicking:true});
  o.tubes.setTransform(o.comp.matrix);
  o.tubes.setVisibility(o.visible&&o.data.showPaths);
}
const tunnels=(()=>{
  const panel=$('interactionPanel');
  let runs=[],run,oid,chains=[],focus=-1,merge=false,worker;
  const proteins=o=>o.data.layers.filter(l=>l.kind==='protein');
  function validate(list,pool){
    check(Array.isArray(list));
    return list.map(({oid,chains,pose,rows,selected})=>{
      const o=pool.find(o=>o.id===oid);
      check(o&&Array.isArray(chains)&&chains.length&&new Set(chains).size===chains.length);
      const layers=proteins(o).filter(l=>chains.includes(l.id));
      check(layers.length===chains.length&&Array.isArray(rows)&&Array.isArray(selected));
      checkRigid(pose);
      const allowed=new Set(layers.flatMap(l=>l.sele.slice(1).split(',').map(Number)));
      rows=rows.map(({volume,center,ids,path})=>{
        check(inRange(volume,1,4000000)&&Array.isArray(ids)&&ids.length>0&&ids.length<=96&&ids.every(n=>allowed.has(n)));
        checkedPath([center]);checkedPath(path);
        check(!path.length||path.length>=2&&path[0].every((v,i)=>v===center[i]));
        return {volume,center,ids,path};
      });
      check(selected.every(i=>inRange(i,0,rows.length-1)));
      return {oid,chains,pose,rows,selected:[...new Set(selected)]};
    });
  }
  function select(t){
    run=t;oid=t?.oid;chains=t?.chains.slice()||[];focus=-1;
  }
  function reset(list,index,previewPocket){
    worker?.terminate();worker=null;
    runs=list;
    const valid=inRange(index,0,runs.length-1);
    select(valid?runs[index]:runs.at(-1));
    if(valid&&inRange(previewPocket,0,run.rows.length-1))focus=previewPocket;
  }
  function removeObject(id){
    runs=runs.filter(t=>t.oid!==id);
    if(run?.oid===id||oid===id)select(runs.at(-1));
    focus=-1;
    worker?.terminate();worker=null;
  }
  const stale=()=>!!run&&objectById(run.oid).comp.matrix.elements.some((n,i)=>Math.abs(n-run.pose[i])>1e-6);
  function analyze(id,ids){
    if(worker||!ids.length||loading)return;
    const o=objectById(id),atoms=[],a=o.comp.structure.getAtomProxy();
    for(const l of proteins(o))if(ids.includes(l.id))for(const token of l.sele.slice(1).split(',')){
      a.index=+token;
      if(!['H','D'].includes(a.element))atoms.push([a.x,a.y,a.z,a.vdw||1.7,a.index]);
    }
    const item={oid:id,chains:ids.slice(),pose:o.comp.matrix.toArray(),selected:[]};
    const code=scanVoids.toString()+'\nonmessage=e=>{try{postMessage({rows:scanVoids(e.data)})}catch(err){postMessage({error:err.message})}}';
    const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
    try{
      worker=new Worker(url);
      worker.onmessage=e=>{
        if(e.data.error)notify(e.data.error);
        else{
          item.rows=e.data.rows;runs.push(item);dirty=true;select(item);
        }
        worker.terminate();worker=null;interactions.refresh();
      };
      worker.onerror=()=>{worker.terminate();worker=null;notify('Unable to calculate this grid.');interactions.refresh();};
      worker.postMessage(atoms);refresh();
    }finally{URL.revokeObjectURL(url);}
  }
  function residueNames(r){
    const a=objectById(run.oid).comp.structure.getAtomProxy();
    return [...new Set(r.ids.map(i=>{a.index=i;return (a.chainname||'–')+' '+a.resname+a.resno+(a.inscode||'');}))];
  }
  function csv(){
    const o=objectById(run.oid);
    const table=[['Object','Protein chains','Pocket','Grid volume (Å³)','Center (Å)','Wall residues','Grid route length (Å)','Path (Å)','Selected','Status']];
    run.rows.forEach((r,i)=>table.push([o.name,run.chains.map(c=>c.slice(8)||'–').join(' '),i+1,r.volume,r.center.join(' '),residueNames(r).join(' / '),
      r.path.length?r.path.length-1:'',r.path.map(p=>p.join(' ')).join(' | '),run.selected.includes(i)?'Yes':'No',stale()?'Outdated':'Snapshot']));
    downloadTable('tunnels',runs.indexOf(run)+1,table);
  }
  function preview(canvas){
    const r=run?.rows[focus];
    canvas.hidden=panel.hidden||!r||!!beforeExport||wholeMode||workView!==mainView||stale();
    if(canvas.hidden)return;
    const o=objectById(run.oid),v=stage.viewer,ctx=clearCanvas(canvas,v.width,v.height);
    const projectionFn=projection(),map=p=>projectionFn(p.applyMatrix4(o.comp.matrix));
    const a=o.comp.structure.getAtomProxy();
    ctx.save();ctx.fillStyle='#bb803690';ctx.beginPath();
    for(const i of r.ids){
      a.index=i;const [x,y]=map(a.positionToVector3());
      ctx.moveTo(x+5,y);ctx.arc(x,y,5,0,2*Math.PI);
    }
    ctx.fill();ctx.lineCap=ctx.lineJoin='round';
    if(r.path.length){
      const style=defaultPathStyle();
      paintPathLine(ctx,inwardPath({style,points:r.path}).map(p=>map(vec(...p))),style,1);
    }else{
      ctx.strokeStyle='#216174';ctx.lineWidth=3;ctx.beginPath();ctx.arc(...map(vec(...r.center)),9,0,2*Math.PI);ctx.stroke();
    }
    ctx.restore();
  }
  function refresh(){
    $('contactPreview').hidden=true;
    const choices=objects.filter(o=>proteins(o).length);
    if(!choices.length){panel.innerHTML='<p>No protein chains in the current model.</p>';return;}
    let o=choices.find(o=>o.id===oid);
    if(!o){o=choices.includes(active)?active:choices[0];oid=o.id;chains=proteins(o).map(l=>l.id);}
    const old=stale(),rows=run?.rows;
    const history=Object.fromEntries(runs.map((t,i)=>[i,(i+1)+' · '+objectById(t.oid).name+' · '+t.chains.map(c=>c.slice(8)||'–').join(', ')]));
    const region=rows?.[focus];
    panel.innerHTML='<section><div class="line"><h3>Protein</h3><button id="tInfo">How it works</button></div>'+
      '<div class="iBar"><select id="tProtein" aria-label="Protein object">'+options(Object.fromEntries(choices.map(t=>[t.id,(objects.indexOf(t)+1)+' · '+t.name])),String(oid))+'</select></div>'+
      '<div id="tChains">'+proteins(o).map((l,i)=>'<label title="'+esc(l.label)+'"><input type="checkbox" aria-label="'+esc(l.label)+'" value="'+i+'" '+(chains.includes(l.id)?'checked':'')+'>'+esc(l.label.slice(6))+'</label>').join('')+'</div>'+
      '<button id="tAnalyze" class="'+(run?'soft':'primary')+'">'+(worker?'Scanning…':run?'New analysis':'Analyze')+'</button>'+
      '<p>Geometry only · Transport unverified</p></section>'+
      (!run?'':'<section><div class="line"><h3>Pockets · '+rows.length+'</h3><button id="tCSV">Export CSV</button></div>'+
      '<div class="iBar"><select id="tHistory" aria-label="Tunnel history">'+options(history,String(runs.indexOf(run)))+'</select><button id="tDelete" title="Delete analysis">'+icon('delete')+'</button></div>'+
      (old?'<div class="iAlert">Position changed · Outdated<button id="tAgain" class="soft">Reanalyze</button></div>':'')+
      (!rows.length?'<p>No pockets found on this grid.</p>':'<div id="tList">'+rows.map((r,i)=>
        '<div class="iRow '+(i===focus?'current':'')+'"><input type="checkbox" aria-label="Include pocket '+(i+1)+'" value="'+i+'" '+(run.selected.includes(i)?'checked':'')+'>'+
        '<button data-row="'+i+'"><span>Pocket '+(i+1)+'<strong>≈ '+nf(r.volume)+' Å³</strong></span><small>'+esc(residueNames(r).slice(0,3).join(' · '))+'</small></button></div>').join('')+'</div>'+
        '<div id="tPaths"><h3>Candidate paths'+(region?' · P'+(focus+1):'')+'</h3><p>'+(!region?'Select a pocket to preview its route.':region.path.length?
        'Exterior route · '+(region.path.length-1)+' Å along the grid':'No exterior path on this grid.')+'</p></div>'+
        '<div class="iBar"><select id="tLayout" aria-label="Pocket detail layout">'+options({separate:'By pocket',one:'One detail'},merge?'one':'separate')+'</select><button class="primary" id="tCreate">Make detail</button></div><button class="soft" id="tMain">Add to Main Canvas</button>')+'</section>');
    $('tProtein').onchange=e=>{oid=+e.target.value;chains=proteins(objectById(oid)).map(l=>l.id);refresh();};
    const update=()=>{
      $('tAnalyze').disabled=!!worker||!chains.length;
      if($('tCreate'))$('tMain').disabled=$('tCreate').disabled=!!worker||old||!run.selected.length;
    };
    $('tChains').onchange=()=>{chains=Array.from($('tChains').querySelectorAll(':checked'),el=>proteins(o)[+el.value].id);update();};
    on('tInfo',()=>modal('Pockets and paths','<p>Choose one object and its protein chains. All selected protein heavy atoms are included, even on hidden layers. Ligands, cofactors, water and other objects are omitted. This can expose occupied sites.</p>'+
      '<p>A 1 Å grid samples space around atomic spheres. Clusters of at least 12 sites with at least 1 Å clearance and 20 of 26 directions obstructed are pocket candidates. Volumes count grid sites. One six-neighbor route from the widest sampled point to the exterior is shown if found.</p>'+
      '<p>Resolution, missing atoms, alternate positions and chain choice affect results. Route lengths follow grid steps. No dynamics or functional prediction. CSV positions use the original PDB frame.</p>'+
      '<p>Click a pocket to preview its wall atoms and path. Check pockets to create Mesh details or add them to the main canvas. In Structure, use the eye under Candidate paths to show an inward arrow. Click its name to edit the path. Arrows illustrate orientation only.</p>'));
    on('tAnalyze',()=>analyze(oid,chains));update();preview($('contactPreview'));
    if(!run)return;
    on('tCSV',csv);
    $('tHistory').onchange=e=>{select(runs[+e.target.value]);refresh();};
    on('tDelete',()=>{
      modal('Delete analysis?','<p>Existing detail views will stay in your project.</p><button id="tConfirm" class="primary">Delete analysis</button>');
      on('tConfirm',()=>{$('modal').close();runs.splice(runs.indexOf(run),1);select(runs.at(-1));dirty=true;refresh();});
    });
    if(old)on('tAgain',()=>analyze(run.oid,run.chains));
    if(!rows.length)return;
    $('tList').onchange=e=>{
      const i=+e.target.value;
      if(e.target.checked)run.selected.push(i);else run.selected=run.selected.filter(n=>n!==i);
      dirty=true;update();
      if(e.target.checked&&focus!==i)e.target.nextElementSibling.click();
    };
    on('tList',e=>{
      const b=e.target.closest('button');if(!b)return;
      const top=$('tList').scrollTop;
      focus=+b.dataset.row===focus?-1:+b.dataset.row;refresh();$('tList').scrollTop=top;
    });
    $('tLayout').onchange=e=>merge=e.target.value==='one';
    const items=()=>run.selected.map(i=>({...rows[i],oid:run.oid,number:i+1}));
    on('tMain',()=>{if(!stale())interactions.addPockets(items());});
    on('tCreate',()=>{
      if(stale()||!run.selected.length)return;
      const chosen=items();
      interactions.createPockets(merge?[chosen]:chosen.map(r=>[r]));
    });
  }
  return {refresh,validate,reset,removeObject,preview,stale,get runs(){return runs;},get index(){return runs.indexOf(run);},get focus(){return focus;}};
})();
