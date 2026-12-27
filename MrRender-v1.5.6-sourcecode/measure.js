'use strict';
let picked=new Map();
let pendingPoint=null, pickingDistance=false, collectingPlane=false, centerKind='mass',
  planeMetric='mean', lastPointer={}, currentMeasure, measurements=[], exportNotes=true, nextMeasure=1;
const levels={atom:'Atoms',residue:'Residues',chain:'Chains',molecule:'Molecules',object:'Objects',ca:'C-alphas'};
const options=(pairs,value)=>Object.entries(pairs).map(([k,v])=>
  '<option value="'+esc(k)+'" '+(k===value?'selected':'')+'>'+esc(v)+'</option>').join('');
$('level').innerHTML=options(levels,'atom');
$('level').onchange=()=>{
  toolMode('pick'); updateMeasurements();
};
function expandPick(o,index,level) {
  const s=o.comp.structure, atom=s.getAtomProxy(index);
  if(atom.modelIndex!==o.model) throw Error('Pick an atom in the current model.');
  if(level==='atom') return [index];
  if(level==='molecule'){
    const seen=new Set([index]), adjacent=s.getAtomProxy();
    for(const n of seen) {
      atom.index=n;
      atom.eachBondedAtom(a=>{if(a.modelIndex===o.model)seen.add(a.index);},adjacent);
    }
    return [...seen];
  }
  const ids=[];
  const residue=atom.residueIndex, chain=atom.chainname;
  s.eachAtom(a=>{
    if(a.modelIndex!==o.model) return;
    if(level==='object' || level==='chain' && a.chainname===chain ||
      a.residueIndex===residue && (level==='residue'||level==='ca' && a.atomname==='CA' && a.isProtein())) ids.push(a.index);
  });
  if(level==='ca') {
    if(!ids.length) throw Error('This residue has no protein Cα atom.');
    return [ids[0]];
  }
  return ids;
}
function atomLabel(o,n) {
  const a=o.comp.structure.getAtomProxy(n);
  return (objects.indexOf(o)+1)+' / '+(a.chainname||'–')+' '+a.resname+a.resno+(a.inscode||'')+' '+a.atomname;
}
function onPick(proxy) {
  if(lastPointer.box||modeTool!=='pick'||loading||exporting||lastPointer.button===2) return;
  try {
    if(!proxy) return;
    // NGL atom/bond pickers return the parent structure for a StructureView.
    const parent=mainView.objects.find(o=>o.comp.structure===proxy.picker?.data);
    const o=objects.find(o=>o.comp===proxy.component)||(parent&&objectById(parent.id))||(objects.length===1&&active);
    if(!o || !o.visible) throw Error('Pick a visible atom.');
    if(proxy.component!==o.comp)proxy=Object.create(proxy,{component:{value:o.comp}});
    const a=proxy.atom || proxy.closestBondAtom;
    let index=a?.index;
    if(index===undefined && proxy.position) {
      const pos=proxy.position;
      let min=Infinity;
      const visible=visibleAtoms(o);
      o.comp.structure.eachAtom(t=>{
        if(t.modelIndex!==o.model||!visible.has(t.index)) return;
        const d=t.positionToVector3().applyMatrix4(o.comp.matrix).distanceToSquared(pos);
        if(d<min){min=d;index=t.index;}
      });
    }
    if(index===undefined) throw Error('Switch to Stick or Sphere for atom picking.');
    const ids=expandPick(o,index,$('level').value);
    if(pickingDistance && !collectingPlane) {
      acceptPoint(makePoint([{oid:o.id,ids}]));
      return;
    }
    if(!lastPointer.shift && !lastPointer.ctrl && !collectingPlane) picked.clear();
    const set=picked.get(o.id)||new Set();
    const remove=lastPointer.ctrl && ids.every(n=>set.has(n));
    for(const n of ids) remove?set.delete(n):set.add(n);
    if(set.size) picked.set(o.id,set); else picked.delete(o.id);
    dirty=true;
    if(o!==active) {activate(o);refresh();}
    if(autoNames()) createNames([{oid:o.id,ids}],$('level').value);
    updateMeasurements();
  } catch(err) {notify(err.message);}
}
function resetPicking() {
  picked.clear();
  pendingPoint=null;
  pickingDistance=collectingPlane=false;
}
function selectionGroups() {
  return Array.from(picked,([oid,set])=>({oid,ids:Array.from(set).sort((a,b)=>a-b)}));
}
const atomCountOf=groups=>groups.reduce((n,g)=>n+g.ids.length,0);
function selectionLayer(name='',spheres=false){
  const groups=selectionGroups();
  if(!groups.length) return;
  record();
  for(const {oid,ids} of groups) {
    const o=objectById(oid), atom=o.comp.structure.getAtomProxy();
    let backbone=0;
    for(const i of ids) {
      atom.index=i;
      if(atom.isProtein() && atom.atomname==='CA' || atom.isNucleic() && atom.atomname==='P') backbone++;
    }
    const id='extra'+Date.now();
    o.data.layers.push({id,label:name||'Selection '+(1+o.data.layers.filter(l=>l.kind==='extra').length),kind:'extra',
      visible:true,ordinal:0,canCartoon:backbone>=2,count:ids.length,sele:'@'+ids.join(','),
      reps:ids.length===1||spheres?{Sphere:{enabled:true,color:'#ab7262',scheme:'custom',size:60,opacity:100}}:
        {Stick:{enabled:true,color:'#ab7262',scheme:'custom',size:115,opacity:100}}});
    o.data.edit=ids.length===1||spheres?'Sphere':'Stick';
    o.selected=id;
    renderLayers(o);
  }
  if(!picked.has(active.id)) activate(objectById(groups[0].oid),false);
  selected=active.selected;
  folded.delete('extra'); resetPicking(); toolMode('rotate'); setTab(false); refresh();
  notify('Selection saved as an editable layer.');
}
function makePoint(groups,plane=false){
  const count=atomCountOf(groups);
  if(!count) throw Error('Select atoms first.');
  const kind=plane?'plane':count===1?'atom':centerKind;
  const point={groups,kind};
  evaluatePoint(point);
  return point;
}
function pointLabel(p) {
  if(p.kind==='atom') return atomLabel(objectById(p.groups[0].oid),p.groups[0].ids[0]);
  const where=p.groups.map(g=>{
    const o=objectById(g.oid),a=o.comp.structure.getAtomProxy(g.ids[0]);
    const last=o.comp.structure.getAtomProxy(g.ids.at(-1));
    return (objects.indexOf(o)+1)+(a.residueIndex===last.residueIndex?' / '+a.chainname+' '+a.resname+a.resno:'');
  }).join(', ');
  return where+' · '+({mass:'Mass center',center:'Geometric center',plane:'Plane'})[p.kind]+' · '+nf(atomCountOf(p.groups))+' atoms';
}
function acceptPoint(point,standalone=false){
  picked.clear(); collectingPlane=false;
  if(standalone || pendingPoint) {
    const a=standalone?point:pendingPoint,b=standalone?null:point;
    record();
    const style=structuredClone(selectedMeasure()?.style||defaultStyle());
    // A second endpoint color belongs to the original interaction only.
    delete style.atom.colorB;
    delete style.center.colorB;
    const metric=a.kind==='plane' && b?.kind==='plane'?planeMetric:'distance';
    editingPart=standalone?'plane':'text';
    currentMeasure=nextMeasure++;
    measurements.push({id:currentMeasure,a,b,metric,style,visible:true});
    pendingPoint=null;
    pickingDistance=false;
    toolMode('rotate');
  } else {
    pendingPoint=point;
    pickingDistance=true;
    toolMode('pick');
  }
  updateMeasurements();
}
function usePicked(plane,standalone=false) {
  try {acceptPoint(makePoint(selectionGroups(),plane),standalone);}
  catch(err){notify(err.message);}
}
function newPick(plane) {
  collectingPlane=plane;
  pickingDistance=true;
  picked.clear();
  toolMode('pick'); mobilePanel(); updateMeasurements();
}
function cancelPick(){
  resetPicking(); toolMode('rotate'); updateMeasurements();
}
function updateActionBar(){
  const bar=$('actionBar');
  bar.hidden=!['move','pick'].includes(modeTool);
  if(bar.hidden) return;
  let msg='',buttons='';
  const count=[...picked.values()].reduce((n,set)=>n+set.size,0);
  if(modeTool==='move') {
    msg=active.name+' · Drag to move · Right-drag to rotate · Shift for depth';
  } else if(collectingPlane) {
    msg='Plane · '+nf(count)+' atoms · Click to add';
    buttons='<button id="finishPlane">Use plane</button>';
  } else if(pickingDistance) {
    msg=pendingPoint?'Pick B · '+levels[$('level').value]:'Pick A · '+levels[$('level').value];
    buttons='<button id="pickPlane">Plane</button>';
  } else if(count) {
    msg=count===1?atomLabel(objectById([...picked.keys()][0]),[...picked.values()][0].values().next().value):nf(count)+' atoms';
    buttons='<button id="toLayer">Save layer</button><button id="toMeasure">Measure</button>';
  } else msg='Click to select · Shift adds · Ctrl toggles';
  bar.innerHTML='<span class="ellipsis" title="'+esc(msg)+'">'+esc(msg)+'</span>'+buttons+
    '<button id="endPicking" title="Done (Esc)">'+icon('x')+'</button>';
  on('endPicking',cancelPick);
  if($('toLayer')) on('toLayer',()=>selectionLayer());
  if($('toMeasure')) on('toMeasure',()=>{labelMode=false;setTab(true); if(!desktop.matches) mobilePanel('inspector');});
  if($('finishPlane')) on('finishPlane',()=>usePicked(true));
  if($('pickPlane')) on('pickPlane',()=>newPick(true));
}
function setTab(measure) {
  interactions.hide();
  $('detailPanel').hidden=true;
  $('detailTab').setAttribute('aria-pressed','false');
  detailDrawing=false;
  showHandles();
  if(!measure) labelMode=false;
  $('lookTab').setAttribute('aria-pressed',String(!measure));
  $('measureTab').setAttribute('aria-pressed',String(measure));
  $('lookPanel').hidden=measure;
  $('measurePanel').hidden=!measure;
  $('inspector').scrollTop=0;
  $(measure?'measurePanel':'lookPanel').scrollTop=0;
  if(!measure && (collectingPlane||pickingDistance||pendingPoint)) cancelPick();
  updateMeasurements();
}
on('lookTab',()=>setTab(false));
on('measureTab',()=>setTab(true));
const fonts=['Arial','Helvetica','Times New Roman','Calibri','Cambria','Verdana','Georgia'];
const parts={text:'Label',line:'Line',atom:'Atoms',center:'Centers',plane:'Planes'};
const shapes={line:['Dashed','Solid','Dotted'],atom:['Ring','Disc','Diamond'],center:['Diamond','Disc','Ring'],plane:['Disc','Square','Outline']};
const ranges={text:[8,64],line:[1,12],atom:[2,25],center:[2,25],plane:[20,250]};
function defaultStyle() {
  return {
    digits:2,
    text:{color:'#253956',opacity:100,size:17,font:'Arial',bold:true,italic:false,halo:true,x:0,y:-14},
    line:{color:'#354760',opacity:100,size:2,shape:'Dashed'},
    atom:{color:'#885e54',opacity:100,size:6,shape:'Ring'},
    center:{color:'#ab7262',opacity:100,size:6,shape:'Diamond'},
    plane:{color:'#4f7985',opacity:35,size:115,shape:'Disc'},
  };
}
function checkedGroups(rawGroups,pool) {
  check(Array.isArray(rawGroups) && new Set(rawGroups.map(g=>g.oid)).size===rawGroups.length);
  return rawGroups.map(({oid,ids})=>{
    const o=pool.find(o=>o.id===oid);
    check(o && Array.isArray(ids) && ids.length && new Set(ids).size===ids.length);
    const atom=o.comp.structure.getAtomProxy();
    for(const n of ids){
      check(inRange(n,0,o.comp.structure.atomCount-1));
      atom.index=n;
      check(atom.modelIndex===o.model);
    }
    return {oid,ids};
  });
}
function validateNotes(list,pool) {
  check(Array.isArray(list));
  const known=new Set();
  function point(raw){
    check(raw && ['atom','center','mass','plane'].includes(raw.kind) && Array.isArray(raw.groups) && raw.groups.length);
    const groups=checkedGroups(raw.groups,pool);
    check(raw.kind!=='atom'||atomCountOf(groups)===1);
    return {kind:raw.kind,groups};
  }
  return list.map(({id,visible,metric,a,b,style})=>{
    check(inRange(id,1,1e9)&&!known.has(id)&&typeof visible==='boolean'&&inRange(style.digits,0,5));
    known.add(id);
    nextMeasure=Math.max(nextMeasure,id+1);
    a=point(a); b=b?point(b):null;
    check(b || a.kind==='plane');
    check(metric==='distance'||metric==='mean'&&a.kind==='plane'&&b?.kind==='plane');
    for(const key of Object.keys(parts)){
      const s=style[key];
      check(validColor(s.color)&&inRange(s.opacity,0,100)&&inRange(s.size,...ranges[key]));
      if(s.colorB!==undefined)check((key==='atom'||key==='center')&&validColor(s.colorB));
      if(key==='text') check(fonts.includes(s.font)&&['bold','italic','halo'].every(k=>typeof s[k]==='boolean')&&
        inRange(s.x,-250,250)&&inRange(s.y,-250,250));
      else check(shapes[key].includes(s.shape));
    }
    return {id,visible,metric,a,b,style};
  });
}
let editingPart='text';
const selectedMeasure=()=>measurements.find(m=>m.id===currentMeasure);
const choices=arr=>Object.fromEntries(arr.map(x=>[x,x]));
function rowSelect(label,id,pairs,value) {
  return '<label class="line">'+label+'<select id="'+id+'">'+options(pairs,value)+'</select></label>';
}
const metrics={mean:'Mean separation',distance:'Center distance'};
function visibilityHeader(title,items){
  const count=items.filter(item=>item.visible).length;
  const all=items.length>0&&count===items.length;
  const disabled=items.length?'':' disabled';
  return '<div class="line"><h3>'+title+'</h3><span class="visibleCount">'+count+' / '+items.length+' visible</span></div>'+
    '<div class="mButtons"><button id="toggleAll"'+disabled+'>'+icon(all?'blind':'eye')+(all?'Hide all':'Show all')+'</button>'+
    '<button id="invertVisible" title="Invert visibility"'+disabled+'>'+icon('invert')+'Invert</button></div>';
}
function wireVisibility(items){
  function change(invert){
    if(!items.length)return;
    const show=items.some(item=>!item.visible);
    const listTop=$('mList')?.scrollTop;
    record();
    for(const item of items)item.visible=invert?!item.visible:show;
    updateMeasurements();actions();
    if($('mList'))$('mList').scrollTop=listTop;
  }
  on('toggleAll',()=>change(false));
  on('invertVisible',()=>change(true));
}
function wireApply(items,source,part){
  const button=$('styleAll');
  const targets=items.filter(item=>item.visible&&item!==source);
  button.disabled=!targets.length;
  button.title='Apply to other visible '+(items===labels?'labels':'measurements')+' in this view';
  button.onclick=()=>{
    if(!targets.length)return;
    record();
    for(const item of targets){
      const copy={...source.style[part]};
      if(part==='text'){
        copy.x=item.style.text.x;
        copy.y=item.style.text.y;
      }
      item.style[part]=copy;
    }
    drawNotes();actions();
  };
}
function updateMeasurements(){
  updateActionBar();
  drawNotes();
  if($('measurePanel').hidden) return;
  if(labelMode) return labelEditor();
  const m=selectedMeasure(), count=[...picked.values()].reduce((n,set)=>n+set.size,0);
  $('measurePanel').innerHTML=
    noteSwitcher(false)+'<section><h3>New measurement</h3>'+
    (pendingPoint?'<p>A · '+esc(pointLabel(pendingPoint))+'</p>':'')+
    rowSelect('Pick','measureLevel',levels,$('level').value)+
    rowSelect('Group','centerKind',{mass:'Center of mass',center:'Geometric center'},centerKind)+
    '<div class="mButtons"><button id="pointMode" class="soft">'+icon('ruler')+'Pick '+(pendingPoint?'B':'A')+'</button>'+
    '<button id="planeMode" class="soft">Pick plane</button></div>'+
    (selected!=='all'?'<button class="wide" id="pickLayer">Select '+esc(targets()[0].label)+' atoms</button>':'')+
    (collectingPlane?'<p>Click to add atoms. Ctrl toggles. Fit at least three non-collinear points.</p>':'')+
    (count?'<p>'+nf(count)+' selected atoms</p><div class="mButtons"><button id="useGroup">Use point</button><button id="usePlane">Use plane</button></div>'+
      (!pendingPoint?'<button id="showPlane" class="wide">Show plane only</button>':''):'')+
    (pendingPoint?.kind==='plane'?rowSelect('Planes','planeMetric',metrics,planeMetric):'')+
    (pickingDistance||pendingPoint||count?'<button class="wide" id="cancelMeasure">Clear picks</button>':'')+
    '</section><section>'+visibilityHeader('Measurements',measurements)+
    '<div id="mList">'+measurements.map((item,i)=>
      '<div class="row '+(item===m?'selected':'')+'" data-note="'+item.id+'">'+
      '<button class="mEye" title="Toggle visibility">'+icon(item.visible?'eye':'blind')+'</button>'+
      '<button class="label" title="Edit measurement">'+(i+1)+' · <span class="mValue">'+measurementValue(item)+'</span></button>'+
      '<button class="mRemove" title="Remove">'+icon('delete')+'</button></div>').join('')+'</div>'+
    (!m?'<p>Your distances and planes appear here.</p>':
      '<p>'+esc(pointLabel(m.a))+(m.b?'<br>'+esc(pointLabel(m.b)):'')+'</p>'+
      (m.a.kind==='plane'&&m.b?.kind==='plane'?rowSelect('Planes','editMetric',metrics,m.metric):'')+
      (!m.b?'<button id="reusePlane" class="wide">Measure from this plane</button>':''))+
    '</section><section id="format" '+(!m?'hidden':'')+'></section>';
  wireSwitcher();
  wireVisibility(measurements);
  $('measureLevel').onchange=e=>{$('level').value=e.target.value;updateActionBar();};
  $('centerKind').onchange=e=>centerKind=e.target.value;
  if($('planeMetric')) $('planeMetric').onchange=e=>planeMetric=e.target.value;
  on('pointMode',()=>newPick(false));
  on('planeMode',()=>newPick(true));
  if($('pickLayer')) on('pickLayer',()=>{
    picked.clear();
    picked.set(active.id,new Set(targets()[0].sele.slice(1).split(',').map(Number)));
    pickingDistance=collectingPlane=false;
    toolMode('pick');updateMeasurements();
  });
  if($('cancelMeasure')) on('cancelMeasure',cancelPick);
  if(count) {
    on('useGroup',()=>usePicked(false));
    on('usePlane',()=>usePicked(true));
    if($('showPlane')) on('showPlane',()=>usePicked(true,true));
  }
  on('mList',e=>{
    const b=e.target.closest('button');
    if(!b) return;
    const id=+b.parentElement.dataset.note;
    const item=measurements.find(x=>x.id===id);
    if(b.classList.contains('mEye')) {record();item.visible=!item.visible;}
    else if(b.classList.contains('mRemove')) {
      record();measurements=measurements.filter(x=>x!==item);
      if(item===m) currentMeasure=measurements.at(-1)?.id;
    } else currentMeasure=id;
    updateMeasurements();actions();
  });
  if(!m) return;
  if($('reusePlane')) on('reusePlane',()=>{pendingPoint=m.a;newPick(false);});
  if($('editMetric')) $('editMetric').onchange=e=>{record();m.metric=e.target.value;actions();updateValues();};
  if(!m.b && !['plane','center'].includes(editingPart)) editingPart='plane';
  formatEditor(m);
}
function updateValues(){
  document.querySelectorAll('#mList .mValue').forEach((el,i)=>el.textContent=measurementValue(measurements[i]));
  drawNotes();
}
function formatEditor(m,isName=false) {
  const part=isName?'text':editingPart,s=m.style[part];
  const allowed=isName?{text:'Name label'}:m.b?parts:{plane:'Planes',center:'Centers'};
  const toggle=(key,name)=>'<label><input type="checkbox" id="m'+key+'" '+(s[key]?'checked':'')+'>'+name+'</label>';
  $('format').innerHTML='<div class="line"><h3>Style</h3><input id="mColor" aria-label="Custom color" type="color" value="'+s.color+'"></div>'+
    rowSelect('Edit','part',allowed,part)+
    '<div class="mColors">'+families.map((f,i)=>'<button class="swatch" title="'+f.name+'" data-tone="'+i+'" style="--c:'+f.tones[3]+'"></button>').join('')+'</div>'+
    '<div class="mShades" hidden></div>'+
    (part==='text'?rowSelect('Font','mfont',choices(fonts),s.font)+
    '<div class="mChecks">'+toggle('bold','Bold')+toggle('italic','Italic')+toggle('halo','Halo')+'</div>':
    rowSelect('Style','mshape',choices(shapes[part]),s.shape))+
    slider('msize',part==='line'?'Width':'Size',...ranges[part])+slider('mopacity','Opacity',0,100)+
    (part==='text'?slider('mx','Offset X',-250,250)+slider('my','Offset Y',-250,250)+(isName?'':slider('mdigits','Decimals',0,5)):'')+
    (isName?'':'<button id="styleAll" class="wide">Apply type and color to all</button>');
  wireApply(isName?labels:measurements,m,part);
  if(s.colorB){
    $('mColor').title='A '+s.color+' · B '+s.colorB+' · Choose a color for both endpoints';
  }
  $('part').onchange=e=>{editingPart=e.target.value;formatEditor(m,isName);};
  const edit=(key,value,save=true)=>{
    if(save) record();
    if(key==='color'){
      delete s.colorB;
      $('mColor').removeAttribute('title');
    }
    if(key==='digits') m.style.digits=value;
    else s[key]=value;
    updateValues();actions();
  };
  const shades=$('format').querySelector('.mShades');
  $('format').querySelector('.mColors').onclick=e=>{
    const b=e.target.closest('button');
    if(!b) return;
    shades.hidden=!shades.hidden && shades.dataset.family===b.dataset.tone;
    shades.dataset.family=b.dataset.tone;
    shades.innerHTML=families[+b.dataset.tone].tones.map(c=>swatch(c,s.color)).join('');
  };
  shades.onclick=e=>{
    const c=e.target.closest('button')?.dataset.color;
    if(c){edit('color',c);$('mColor').value=c;shades.hidden=true;}
  };
  $('mColor').onchange=e=>edit('color',e.target.value);
  for(const key of part==='text'?['font','italic','bold','halo']:['shape']) {
    $('m'+key).onchange=e=>edit(key,e.target.type==='checkbox'?e.target.checked:e.target.value);
  }
  for(const key of part==='text'?['size','opacity','x','y','digits']:['size','opacity']) {
    const el=$('m'+key);
    if(!el) continue;
    function show(v) {
      rangeUI(el,v);
      el.nextElementSibling.textContent=v+(key==='opacity'||key==='size'&&part==='plane'?'%':'');
    }
    show(key==='digits'?m.style.digits:s[key]);
    el.oninput=()=>{edit(key,+el.value,!el.editing);el.editing=true;show(+el.value);};
    el.onchange=()=>el.editing=false;
  }
}
