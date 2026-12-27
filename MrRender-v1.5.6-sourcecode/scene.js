'use strict';
// Immutable structure coordinates, one rigid world transform and representation cache per object.
let objects = [], active = null, nextObject = 1, modeTool = 'rotate';
const objectById = id => objects.find(o=>o.id===id);
const sharedLook = s => ({bg:s.bg,transparent:s.transparent,light:s.light,outline:s.outline,brightness:s.brightness});
function syncScene() {
  if (!active) return;
  active.selected = selected;
  for (const o of objects) if (o !== active) Object.assign(o.data,sharedLook(state));
}
function activate(o,sync=true) {
  if (sync) syncScene();
  pathEditing=null;
  active=o;
  component=o.comp; fileName=o.name; pdbSource=o.pdb; modelIndex=o.model;
  state=o.data; rendered=o.cache; selected=o.selected;
  $('filename').textContent = fileName;
  const m=$('model'), n=component.structure.modelStore.count;
  m.replaceChildren();
  m.hidden=n<2;
  if (n>1) for(let i=0;i<n;i++) m.add(new Option('Model '+(i+1),i));
  m.value=String(modelIndex);
  folded.clear();
}
function setMatrix(o,matrix) {
  o.comp.setTransform(matrix);o.tubes?.setTransform(matrix);
  for(const entry of o.pathShapes?.values()||[])for(const part of entry.parts)part.setTransform(matrix);
  if(workView===mainView)interactions.moved();
  invalidateGeometry();
  stage.viewer.requestRender();
}
function releaseObject(o) {
  for (const {rep} of o.cache.values()) releaseRepresentation(rep);
  o.cache.clear();
  if(o.tubes)stage.removeComponent(o.tubes);
  clearPathShapes(o);
  stage.removeComponent(o.comp);
}
function clearHistory() {
  undoStack.length=redoStack.length=0;
}
function objectList() {
  const multi=objects.length>1;
  $('objects').hidden = $('objectTools').hidden = !multi;
  $('align').disabled=!multi;
  $('align').title=multi?'Align protein chains':'Add a second PDB to align';
  $('currentObject').textContent=multi ? (objects.indexOf(active)+1)+' · '+active.name : 'Edit';
  $('objects').innerHTML=objects.map((o,i)=>
    '<div class="row '+(o===active?'selected ':'')+(o.visible?'':'muted')+'" data-object="'+o.id+'">'+
    '<button class="label" title="'+esc(o.name)+'"><span class="ellipsis">'+(i+1)+' · '+esc(o.name)+'</span></button>'+
    '<button class="objEye" title="'+(o.visible?'Hide':'Show')+' object">'+icon(o.visible?'eye':'blind')+'</button>'+
    '<button class="discard" title="Remove object">'+icon('x')+'</button></div>').join('');
  $('moveObject').classList.toggle('engaged',modeTool==='move');
}
function dropReferences(id) {
  if(workView===mainView){interactions.removeObject(id);tunnels.removeObject(id);}
  labels=labels.filter(l=>!l.point.groups.some(g=>g.oid===id));
  measurements = measurements.filter(m=>![m.a,m.b].some(p=>p?.groups.some(g=>g.oid===id)));
  currentMeasure=measurements.at(-1)?.id;
  resetPicking();
  clearHistory();dirty=true;
  toolMode('rotate');
}
on('objects',e=>{
  const b=e.target.closest('button');
  if(!b || loading) return;
  const o=objectById(+b.parentElement.dataset.object);
  if(b.classList.contains('objEye')){
    record();
    o.visible=!o.visible;
    o.comp.setVisibility(o.visible);o.tubes?.setVisibility(o.visible&&o.data.showPaths);syncPaths(o);
  } else if(b.classList.contains('discard')){
    modal('Remove object?', '<p>'+esc(o.name)+' and its linked annotations and detail views will be removed from the scene. This clears undo history. The original file stays unchanged.</p><button class="primary" id="removeObject">Remove from scene</button>');
    on('removeObject',()=>{
      $('modal').close();
      syncScene();
      discardLinked(o.id);
      dropReferences(o.id);
      objects=objects.filter(x=>x!==o);
      releaseObject(o);
      if(o===active) activate(objects[0],false);
      refresh();
    });
    return;
  } else {
    activate(o);
    updateActionBar();
  }
  refresh();
});
function switchModel(index) {
  if(index===modelIndex) return;
  const o=active;
  const change=()=>{
    const data=groupsFor(o.comp.structure,index);
    applyPreset(0,data);
    Object.assign(data,sharedLook(state));
    dropReferences(o.id);
    o.model=index; o.data=data; o.selected='all';
    activate(o,false);
    refresh(); fit(true);
  };
  if(labels.some(l=>l.point.groups[0].oid===o.id)||measurements.some(m=>[m.a,m.b].some(p=>p?.groups.some(g=>g.oid===o.id)))) {
    $('model').value=modelIndex;
    modal('Change model?', '<p>This resets the active layers and clears annotations tied to this object.</p><button class="primary" id="changeModel">Change model</button>');
    on('changeModel',()=>{$('modal').close();change();});
  } else change();
}
async function openFiles(files,append=false) {
  if (!files.length || loading || exporting) return;
  if(!/\.mrpreset$/i.test(files[0].name))chooseView(mainView);
  if (!append && files.length===1) return readFile(files[0]);
  if(files.some(f=>/\.mr(preset)?$/i.test(f.name))) return notify('Open one project or preset at a time.');
  try {
    const input=await Promise.all(files.map(async f=>({file:f.name,pdb:await f.text()})));
    await loadObjects(input,append);
  } catch { notify('Cannot read these files.'); }
}
function importPDB(pdb,file,project=null) {
  chooseView(mainView);
  if(project?.version===2) {
    check(Array.isArray(project.others));
    const list=[project,...project.others].sort((a,b)=>a.order-b.order);
    check(list.every((d,i)=>d.order===i));
    return loadObjects(list,false,project);
  }
  return loadObjects([project || {file,pdb}],false,project);
}
async function loadObjects(input,append,project=null) {
  if(loading || exporting) return;
  loading=true;
  $('busy').hidden=false;
  const candidates=[], added=[];
  let committed=false;
  try {
    const v2=project?.version===2;
    for(const doc of input) {
      const {file:name,pdb}=doc;
      $('busy').textContent='Reading '+(added.length+1)+' / '+input.length+'…';
      if(typeof pdb!=='string' || !/^(ATOM  |HETATM)/m.test(pdb)) throw Error('Choose a PDB with ATOM or HETATM records.');
      const comp=await stage.loadFile(new Blob([pdb]), {ext:'pdb',defaultRepresentation:false});
      candidates.push(comp);
      const model=project?doc.model:0;
      const data=groupsFor(comp.structure,model);
      if (project) validateScene({...doc,view:project.view,output:project.output},data,comp.structure);
      else {
        applyPreset(0,data);
        const offset=(append?objects.length:0)+added.length;
        if(offset) for(const l of data.layers.filter(isChain)){
          const colors=presets[0].colors;
          for(const r of Object.values(l.reps)) r.color=colors[(offset+l.ordinal)%colors.length];
        }
      }
      const id=v2?doc.oid:nextObject++;
      const o={id,comp,name,pdb,model,data,selected:project?doc.selected:'all',visible:v2?doc.shown:true,cache:new Map()};
      if(v2) {
        check(inRange(id,1,1e9) && !added.some(x=>x.id===id) && typeof o.visible==='boolean');
        checkRigid(doc.transform);
        comp.setTransform(new NGL.Matrix4().fromArray(doc.transform));
      }
      added.push(o);
    }
    const savedTunnels=tunnels.validate(v2?project.tunnels??[]:[],added);
    const savedRuns=interactions.validate(v2?project.interactions??[]:[],added);
    const savedFigure=readFigure(v2?project.figure:undefined);
    const savedLabels=v2?checkLabels(project.labels??[],added):[];
    const plans=v2?checkDetails(project.details??[],added,project.output):[];
    const savedNotes=v2?validateNotes(project.measurements,added):[];
    const selection=v2 && project.selection?.length ? checkedGroups(project.selection,added) : [];
    if(v2) check(typeof project.output.annotations==='boolean');
    if(wholeMode)toggleWhole(false);
    if(append) syncScene();
    setSpin(false);
    resetPicking();
    if(!append) {
      interactions.reset(savedRuns,project?.currentInteraction);
      tunnels.reset(savedTunnels,project?.currentTunnel,project?.previewPocket);
      clearDetails();
      figure=savedFigure;
      stage.viewer.camera.updateProjectionMatrix();
      labels=savedLabels;currentLabel=labels.at(-1)?.id;
      exportLabels=project?.output?.labels!==false;
      exportDetails=project?.output?.details!==false;
      for(const o of objects) releaseObject(o);
      objects=[];
      measurements=savedNotes;
      currentMeasure=measurements.at(-1)?.id;
      exportNotes=v2?project.output.annotations:true;
    }
    const initial=project && v2 ? added.find(o=>o.id===project.oid) : added[0];
    const shared=sharedLook(append?state:initial.data);
    objects.push(...added);
    committed=true;
    clearHistory();
    for(const o of added) {
      nextObject=Math.max(nextObject,o.id+1);
      Object.assign(o.data,shared);
      renderLayers(o);
      o.comp.setVisibility(o.visible);
      mountPaths(o);
    }
    activate(initial,false);
    toolMode('rotate');
    setTab(false);
    invalidateGeometry();
    if(project) {
      restoreProject(project,initial.data);
      for(const g of selection) picked.set(g.oid,new Set(g.ids));
      if(selection.length) {toolMode('pick');updateMeasurements();}
    }
    else { refresh(); fit(!append); }
    captureView();
    for(const plan of plans)mountDetail(plan);
    if(v2){
      const index=project.editDetail;
      const detail=inRange(index,0,insets.length-1)?insets[index]:null;
      if(detail?.layout.visible)chooseView(detail);
      else if(insets.length)tree();
      if((index===undefined||workView===detail)&&project.editPath===selected){
        const layer=pathLayers(active).find(l=>l.id===selected);
        if(layer)editPath(layer);
      }
    }
    dirty=append;
    if(selection.length)toolMode('pick');
    updateDetails();
  } catch(err) {
    if(!committed) candidates.forEach(c=>stage.removeComponent(c));
    notify(err.message || 'Cannot open structure.');
    console.error(err);
  } finally {
    loading=false;
    $('busy').hidden=!stage.tasks.count;
    $('busy').textContent='Building structure…';
  }
}
function checkRigid(a){
  check(Array.isArray(a) && a.length===16 && a.every(Number.isFinite) &&
    a[3]===0 && a[7]===0 && a[11]===0 && a[15]===1);
  const mat=new NGL.Matrix4().fromArray(a);
  check(Math.abs(mat.determinant()-1)<1e-4);
  for(const i of [0,4,8]) check(Math.abs(Math.hypot(...a.slice(i,i+3))-1)<1e-4);
}

// World-space drag with a pivot at the active model's center, independent of camera motion.
let dragStarted=false, dragPivot;
function moveDrag(dx,dy,rotate,depth=false) {
  if (!active.visible || loading || !dx && !dy) return;
  const mat=new NGL.Matrix4(), camera=stage.viewer.camera;
  if (!dragStarted) {
    record(); actions(); dragStarted=true;
    dragPivot=active.comp.structure.getBoundingBox(new NGL.Selection('/'+modelIndex)).getCenter(new NGL.Vector3());
    dragPivot.applyMatrix4(component.matrix);
  }
  const viewAxis=v=>v.applyQuaternion(camera.quaternion).applyQuaternion(stage.viewer.rotationGroup.quaternion.clone().invert());
  if (rotate) {
    const axis=viewAxis(new NGL.Vector3(-dy,-dx,0)).normalize();
    mat.makeTranslation(...dragPivot.toArray()).multiply(new NGL.Matrix4().makeRotationAxis(axis,Math.hypot(dx,dy)*.012));
    mat.multiply(new NGL.Matrix4().makeTranslation(...dragPivot.clone().negate().toArray()));
  } else {
    const v=viewAxis(depth?new NGL.Vector3(0,0,dy):new NGL.Vector3(-dx,dy,0)).multiplyScalar(stage.viewerControls.getCanvasScaleFactor());
    mat.makeTranslation(...v.toArray());
  }
  setMatrix(active,mat.multiply(component.matrix));
  updateValues();
}
function toolMode(tool) {
  modeTool=tool;
  for(const id of ['rotate','pan','pick']) $(id).classList.toggle('active',tool===id);
  $('moveObject').classList.toggle('engaged',tool==='move');
  workView.host.style.cursor=tool==='pick'?'crosshair':tool==='move'?'move':'grab';
  const controls=stage.mouseControls;
  controls.remove('drag-left'); controls.remove('drag-right'); controls.remove('drag-shift-left');
  controls.remove('drag-ctrl-left');
  if(tool!=='pick') controls.add('drag-ctrl-left',NGL.MouseActions.panDrag);
  if(tool==='move') {
    controls.add('drag-left',(_,x,y)=>moveDrag(x,y,false));
    controls.add('drag-right',(_,x,y)=>moveDrag(x,y,true));
    controls.add('drag-shift-left',(_,x,y)=>moveDrag(x,y,false,true));
  } else if(tool!=='whole') {
    if(tool!=='pick') controls.add('drag-left',tool==='pan'?NGL.MouseActions.panDrag:NGL.MouseActions.rotateDrag);
    controls.add('drag-right',NGL.MouseActions.panDrag);
    if(tool!=='pick') controls.add('drag-shift-left',NGL.MouseActions.zoomDrag);
  }
  if(tool==='pick'&&spinning)setSpin(false);
  if(tool!=='pick') {pickingDistance=false; collectingPlane=false; pendingPoint=null;}
  updateActionBar();
}
on('moveObject',()=>{
  if(modeTool==='move') {toolMode('rotate');return;}
  if(!active.visible) return notify('Show the object before moving it.');
  setSpin(false);
  toolMode(modeTool==='move'?'rotate':'move');
  mobilePanel();
});
on('resetObject',()=>{
  record();
  setMatrix(active,new NGL.Matrix4());
  refresh();
});
function initInteraction(){
  for(const trigger of ['clickPick-left','clickPick-right','clickPick-ctrl-left','drag-ctrl-shift-left','drag-ctrl-shift-right'])
    stage.mouseControls.remove(trigger);
  const view=workView;
  wirePointer(view);
  stage.signals.clicked.add(proxy=>{if(view===workView&&!detailDrawing)onPick(proxy);});
  stage.viewer.signals.rendered.add(()=>{
    if(view.disposed||!view.active)return;
    if(view===mainView)paintFrames();
    if(!exporting&&!view.stage.viewer.lastRenderedPicking)previewOutline(view);
    withView(view,drawNotes);
  });
  toolMode('rotate');
}
function proteinChains(o) {
  const chains=new Map(),s=o.comp.structure, rp=s.getResidueProxy();
  s.eachAtom(a=>{
    if(a.modelIndex!==o.model || a.atomname!=='CA' || !a.isProtein()) return;
    if(!chains.has(a.chainname)) chains.set(a.chainname,{name:a.chainname||'–',entries:[]});
    const arr=chains.get(a.chainname).entries;
    if(arr.at(-1)?.res===a.residueIndex) return;
    rp.index=a.residueIndex;
    arr.push({aa:rp.getResname1(),res:rp.index,pos:a.positionToVector3()});
  });
  return Array.from(chains.values());
}
// Needleman–Wunsch global alignment over residues with resolved Cα coordinates.
function matchChains(a,b) {
  const w=b.length+1,h=a.length+1;
  if(w*h>64000000) throw Error('These chains are too long for the local alignment workspace.');
  const trace=new Uint8Array(w*h), score=new Int32Array(w);
  for(let j=1;j<w;j++) score[j]=-2*j;
  for(let i=1;i<h;i++){
    let prev=score[0]; score[0]=-2*i;
    for(let j=1;j<w;j++){
      const diag=prev+(a[i-1].aa===b[j-1].aa?3:-1), up=score[j]-2, left=score[j-1]-2;
      prev=score[j]; score[j]=Math.max(diag,up,left);
      trace[i*w+j]=score[j]===diag?0:score[j]===up?1:2;
    }
  }
  const pairs=[];
  let i=a.length,j=b.length;
  while(i && j) {
    const dir=trace[i*w+j];
    if(!dir) pairs.push([a[--i],b[--j]]);
    else if(dir===1) i--;
    else j--;
  }
  return pairs.reverse();
}
function fitChains(ref,mob) {
  if(ref.o===mob.o) throw Error('Choose chains in two different objects.');
  const pairs=matchChains(ref.entries,mob.entries);
  const dest=pairs.map(([a])=>a.pos.clone().applyMatrix4(ref.o.comp.matrix));
  const source=pairs.map(([,b])=>b.pos);
  if(!nonCollinear(dest)||!nonCollinear(source)) throw Error('At least three non-collinear Cα pairs are needed.');
  const coords=arr=>new Float32Array(arr.flatMap(p=>p.toArray()));
  const fit=new NGL.Superposition(coords(source),coords(dest));
  const matrix=new NGL.Matrix4().fromArray(fit.transformationMatrix.elements);
  checkRigid(matrix.toArray());
  const rmsd=Math.sqrt(source.reduce((s,p,i)=>s+p.clone().applyMatrix4(matrix).distanceToSquared(dest[i]),0)/pairs.length);
  const identity=Math.round(100*pairs.filter(([a,b])=>a.aa===b.aa).length/pairs.length);
  return {matrix,rmsd,count:pairs.length,identity};
}
on('align',()=>{
  const chains=objects.flatMap((o,i)=>proteinChains(o).map(c=>({...c,o,label:(i+1)+' · '+o.name+' / '+c.name+' ('+c.entries.length+')'})));
  if(new Set(chains.map(c=>c.o)).size<2) return notify('Two objects with protein Cα atoms are required.');
  const opts=chains.map((c,i)=>'<option value="'+i+'">'+esc(c.label)+'</option>').join('');
  modal('Alignment','<p>Pair residues by sequence and fit their Cα coordinates. Only the mobile object moves.</p>'+
    '<label class="line">Reference<select id="reference">'+opts+'</select></label>'+
    '<label class="line">Mobile<select id="mobileChain">'+opts+'</select></label>'+
    '<p id="fitReport" role="status"></p><button class="primary" id="applyFit">Align object</button>');
  const mob=chains.findIndex(c=>c.o===active);
  $('mobileChain').value=mob<0?chains.length-1:mob;
  $('reference').value=chains.findIndex(c=>c.o!==chains[+$('mobileChain').value].o);
  function preview(){
    const ref=chains[+$('reference').value], target=chains[+$('mobileChain').value];
    try {
      const result=fitChains(ref,target);
      const report=result.count+' Cα pairs · '+result.identity+'% identity · RMSD '+result.rmsd.toFixed(2)+' Å';
      $('fitReport').textContent=report+(result.identity<25?' · Low identity. Inspect the match carefully.':'');
      $('applyFit').disabled=false;
      on('applyFit',()=>{
        record();
        setSpin(false);
        setMatrix(target.o,result.matrix);
        for(const o of [ref.o,target.o]) {o.visible=true;o.comp.setVisibility(true);}
        activate(target.o);
        $('modal').close(); toolMode('rotate'); refresh(); fit();
        notify(report);
      });
    } catch(err) {
      $('applyFit').disabled=true;
      $('fitReport').textContent=err.message;
    }
  }
  $('reference').onchange=$('mobileChain').onchange=preview;
  preview();
});
