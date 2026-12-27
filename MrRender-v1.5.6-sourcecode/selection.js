'use strict';
// Selections always refer to indices in the source object's current model.
let labels=[], currentLabel, nextLabel=1, labelMode=false, autoLabel=true, exportLabels=true;
let marquee=null;
const autoNames=()=>labelMode && autoLabel && !$('measurePanel').hidden;
const selectedName=()=>labels.find(l=>l.id===currentLabel);
function openSelection(){
  const fields=[
    ['Name','selName','Binding site'],['Element','selElement','C or C,P'],['Atom name','selAtom','CA or N,O'],
    ['Chain ID','selChain','A or A,B'],['Residue name','selRes','GLY or ASP,LYS'],['Residue range','selNum','23-146 or 1-50,75']
  ];
  modal('New selection','<form id="selection">'+fields.map(([title,id,placeholder])=>
    '<label class="line">'+title+'<input id="'+id+'" maxlength="120" autocomplete="off" placeholder="'+placeholder+'"></label>').join('')+
    rowSelect('Numbering','selOrder',{pdb:'PDB number',ordinal:'Position in chain'},'pdb')+
    '<p id="selCount" role="status"></p><div class="filterActions"><button class="primary" type="submit">Add selection</button><button type="button" id="pickMatches" class="soft">Select atoms</button></div></form>');
  const tokens=id=>$(id).value.trim().split(/[,，\s]+/).filter(Boolean);
  const upper=id=>tokens(id).map(t=>t.toUpperCase());
  const positions=new Map(), sequence=new Map();
  component.structure.eachAtom(a=>{
    if(a.modelIndex!==modelIndex || positions.has(a.residueIndex) || !(a.isProtein()||a.isNucleic()))return;
    const pos=(sequence.get(a.chainname)||0)+1;
    sequence.set(a.chainname,pos); positions.set(a.residueIndex,pos);
  });
  function search(){
    const chains=tokens('selChain'), names=upper('selRes'),elements=upper('selElement'),atoms=upper('selAtom');
    const ordinal=$('selOrder').value==='ordinal';
    const ranges=$('selNum').value.trim().replace(/(\d)\s*[-–—]\s*(?=-?\d)/g,'$1-').split(/[,，\s]+/).filter(Boolean)
      .map(t=>t.match(/^(-?\d+)(?:-(-?\d+))?$/));
    const ids=[], residues=new Set();
    if(ranges.some(r=>!r||+r[1]>Number(r[2]??r[1])||(ordinal&&+r[1]<1))){
      $('selCount').textContent='Use ranges such as 10-20,35.';return ids;
    }
    component.structure.eachAtom(a=>{
      const n=ordinal?positions.get(a.residueIndex):a.resno;
      if(a.modelIndex!==modelIndex || (chains.length&&!chains.includes(a.chainname)) ||
        (names.length&&!names.includes(a.resname.toUpperCase())) ||
        (elements.length&&!elements.includes(a.element.toUpperCase())) ||
        (atoms.length&&!atoms.includes(a.atomname.toUpperCase())) ||
        (ranges.length&&!ranges.some(r=>n>=+r[1]&&n<=+(r[2]??r[1])))) return;
      ids.push(a.index);residues.add(a.residueIndex);
    });
    $('selCount').textContent=nf(ids.length)+' atoms · '+nf(residues.size)+' residues'+(ordinal?' · Polymer positions start at 1':'');
    return ids;
  }
  function apply(save){
    const ids=search();
    if(!ids.length)return;
    resetPicking(); picked.set(active.id,new Set(ids));
    $('modal').close();
    if(save) selectionLayer($('selName').value.trim()||upper('selRes').join(',').slice(0,64),!!(tokens('selElement').length||tokens('selAtom').length));
    else {
      dirty=true;
      toolMode('pick');
      if(autoNames())createNames(selectionGroups(),$('level').value);
      updateMeasurements();mobilePanel();
    }
  }
  $('selection').oninput=search;search();
  $('selection').onsubmit=e=>{e.preventDefault();apply(true);};
  on('pickMatches',()=>apply(false));
}
function visibleAtoms(o){
  const ids=new Set();
  if(o.visible) for(const l of o.data.layers) if(hasVisibleRep(l))
    for(const n of l.sele.slice(1).split(','))ids.add(+n);
  return ids;
}
function expandHits(o,hits,level){
  if(!hits.length||level==='atom')return hits;
  if(level==='object')return expandPick(o,hits[0],level);
  if(level==='molecule'){
    const ids=new Set();
    for(const n of hits)if(!ids.has(n))for(const i of expandPick(o,n,level))ids.add(i);
    return [...ids];
  }
  const st=o.comp.structure, a=st.getAtomProxy(), keys=new Set(), result=[];
  const key=t=>level==='chain'?t.chainname:t.residueIndex;
  for(const i of hits){a.index=i;keys.add(key(a));}
  st.eachAtom(t=>{
    if(t.modelIndex!==o.model||!keys.has(key(t)))return;
    if(level==='ca'){
      if(t.atomname!=='CA'||!t.isProtein())return;
      keys.delete(key(t));
    }
    result.push(t.index);
  });
  return result;
}
function boxPick(rect,mod){
  const project=projection(),groups=[],level=$('level').value;
  for(const o of objects){
    const a=o.comp.structure.getAtomProxy(),hits=[];
    for(const n of visibleAtoms(o)){
      a.index=n;
      const [x,y]=project(a.positionToVector3().applyMatrix4(o.comp.matrix));
      if(x>=rect.x&&x<=rect.x+rect.w&&y>=rect.y&&y<=rect.y+rect.h)hits.push(n);
    }
    const ids=expandHits(o,hits,level);
    if(ids.length)groups.push({oid:o.id,ids});
  }
  if(pickingDistance&&!collectingPlane){
    if(groups.length)try{acceptPoint(makePoint(groups));}catch(err){notify(err.message);}
    return;
  }
  if(!mod.shift&&!mod.ctrl&&!collectingPlane)picked.clear();
  for(const {oid,ids} of groups){
    const set=picked.get(oid)||new Set();
    for(const n of ids)mod.ctrl&&set.has(n)?set.delete(n):set.add(n);
    if(set.size)picked.set(oid,set);else picked.delete(oid);
  }
  if(groups.length&&!picked.has(active.id)&&picked.size)activate(objectById(picked.keys().next().value));
  if(groups.length)dirty=true;
  if(autoNames())createNames(groups,level);
  refresh();
}
function cancelMarquee(){
  if(!marquee&&!detailDrawing)return false;
  lastPointer.box=true;marquee=null;detailDrawing=false;
  $('rubber').hidden=true;
  toolMode('rotate');showHandles();updateDetails();return true;
}
function wirePointer(view){
  const host=view.host;
  host.addEventListener('pointerdown',e=>{
    if(loading||beforeExport||exporting)return;
    if(view!==workView)chooseView(view);
    dragStarted=false;
    lastPointer={button:e.button,shift:e.shiftKey,ctrl:e.ctrlKey||e.metaKey};
    if(e.button!==0||e.pointerType==='touch'&&!detailDrawing&&modeTool!=='pick')return;
    const b=host.getBoundingClientRect(),x=e.clientX-b.left,y=e.clientY-b.top;
    const hit=view.hits?.findLast(h=>x>=h.x&&x<=h.x+h.w&&y>=h.y&&y<=h.y+h.h);
    if(hit&&labelMode&&!detailDrawing){
      currentLabel=hit.item.id;
      marquee={hit,b,x,y,id:e.pointerId,ox:hit.item.style.text.x,oy:hit.item.style.text.y};
      lastPointer.box=true;e.preventDefault();return;
    }
    if(modeTool==='pick'||detailDrawing){
      marquee={b,x,y,id:e.pointerId,detail:detailDrawing};
    }
  },true);
  host.addEventListener('wheel',()=>{
    if(beforeExport||loading)return;
    if(view!==workView)chooseView(view);
    dirty=true;
  },{capture:true,passive:true});
  host.addEventListener('pointermove',e=>{
    if(e.buttons && !loading && !beforeExport && modeTool!=='pick')dirty=true;
  },true);
}
function moveMarquee(e){
  const m=marquee;
  if(!m||m.id!==e.pointerId)return;
  const x=Math.max(0,Math.min(m.b.width,e.clientX-m.b.left)),y=Math.max(0,Math.min(m.b.height,e.clientY-m.b.top));
  if(!m.drag&&Math.hypot(x-m.x,y-m.y)<4)return;
  if(!m.drag&&m.hit)record();
  lastPointer.box=m.drag=true;
  if(m.hit){
    const scale=600/Math.min(m.b.width,m.b.height)/(workView===mainView?figure.k:1);
    const offset=n=>Math.max(-250,Math.min(250,Math.round(n)));
    Object.assign(m.hit.item.style.text,{x:offset(m.ox+(x-m.x)*scale),y:offset(m.oy+(y-m.y)*scale)});
    drawNotes();return;
  }
  const scene=$('scene').getBoundingClientRect(),r=m.rect={x:Math.min(x,m.x),y:Math.min(y,m.y),w:Math.abs(m.x-x),h:Math.abs(m.y-y)};
  $('rubber').hidden=false;
  Object.assign($('rubber').style,{left:m.b.left-scene.left+r.x+'px',top:m.b.top-scene.top+r.y+'px',width:r.w+'px',height:r.h+'px'});
}
window.addEventListener('pointermove',moveMarquee,true);
window.addEventListener('pointerup',e=>{
  if(!marquee||e.pointerId!==marquee.id)return;
  moveMarquee(e);
  const m=marquee;marquee=null;$('rubber').hidden=true;
  if(m.hit){updateMeasurements();actions();return;}
  if(!m.drag)return;
  if(m.detail)createDetail(m.rect);else boxPick(m.rect,lastPointer);
},true);
for(const event of ['pointercancel','blur'])window.addEventListener(event,()=>{if(marquee)cancelMarquee();});
function nameGroups(groups,level){
  const items=[];
  for(const {oid,ids} of groups){
    const o=objectById(oid),seen=new Set(),a=o.comp.structure.getAtomProxy();
    for(const index of ids){
      if(seen.has(index))continue;
      a.index=index;
      const key=level==='chain'?'c'+a.chainname:level==='object'?'o':level==='residue'||level==='ca'?'r'+a.residueIndex:index;
      if(seen.has(key))continue;
      seen.add(key);
      let anchor=[index],text=a.atomname;
      const res=a.resname[0]+a.resname.slice(1).toLowerCase()+a.resno+(a.inscode||'');
      if(level==='residue'||level==='ca'){
        text=res;
        const rp=o.comp.structure.getResidueProxy(a.residueIndex);
        const atom=o.comp.structure.getAtomProxy();
        anchor=[];
        for(let n=rp.atomOffset;n<rp.atomOffset+rp.atomCount;n++){
          atom.index=n;
          if(atom.atomname==='CA'&&atom.isProtein()){anchor=[n];break;}
          anchor.push(n);
        }
      }else if(level!=='atom'){
        anchor=expandPick(o,index,level);
        if(level==='molecule') for(const n of anchor)seen.add(n);
        text=level==='chain'?'Chain '+(a.chainname||'–'):level==='object'?o.name.replace(/\.pdb$/i,''):a.isProtein()?'Protein '+a.chainname:a.resname;
      }
      items.push({text,point:{kind:anchor.length===1?'atom':'center',groups:[{oid,ids:anchor}]}});
    }
  }
  return items;
}
function nameKey(point){
  const {oid,ids}=point.groups[0];
  return oid+'-'+ids.length+'-'+ids.reduce((a,b)=>Math.min(a,b),Infinity);
}
function createNames(groups,level){
  const items=nameGroups(groups,level);
  if(!items.length)return;
  const existing=new Map(labels.map(l=>[l.level+nameKey(l.point),l]));
  record();
  const style=selectedName()?.style.text||defaultStyle().text;
  for(const item of items){
    const old=existing.get(level+nameKey(item.point));
    if(old){currentLabel=old.id;old.visible=true;continue;}
    currentLabel=nextLabel++;
    labels.push({...item,id:currentLabel,level,visible:true,style:{text:{...style}}});
  }
  actions();
}
function checkLabels(raw,pool){
  check(Array.isArray(raw));
  const ids=new Set();
  return raw.map(({id,text,level,visible,style,point})=>{
    check(inRange(id,1,1e9)&&!ids.has(id)&&typeof text==='string'&&text.length<=512&&Object.hasOwn(levels,level)&&typeof visible==='boolean');
    ids.add(id);nextLabel=Math.max(nextLabel,id+1);
    const s=style.text;
    check(validColor(s.color)&&inRange(s.opacity,0,100)&&inRange(s.size,...ranges.text)&&fonts.includes(s.font)&&
      ['bold','italic','halo'].every(k=>typeof s[k]==='boolean')&&inRange(s.x,-250,250)&&inRange(s.y,-250,250));
    const groups=checkedGroups(point.groups,pool);
    check(groups.length===1&&['atom','center'].includes(point.kind));
    return {id,text,level,visible,style:{text:{...s}},point:{kind:point.kind,groups}};
  });
}
function noteSwitcher(isLabel){
  return '<div id="noteChoice"><button id="distances" aria-pressed="'+!isLabel+'">Distances</button><button id="labels" aria-pressed="'+isLabel+'">Labels</button></div>';
}
function wireSwitcher(){
  for(const name of ['distances','labels'])on(name,()=>{
    labelMode=name==='labels';pendingPoint=null;pickingDistance=collectingPlane=false;
    toolMode(labelMode?'pick':'rotate');$('measurePanel').scrollTop=0;updateMeasurements();
  });
}
function labelEditor(){
  const item=selectedName()||labels.at(-1);
  currentLabel=item?.id;
  $('measurePanel').innerHTML=noteSwitcher(true)+
    '<section><div class="line"><h3>Names</h3><label>Auto label <input type="checkbox" id="autoLabel" '+(autoLabel?'checked':'')+'></label></div>'+
    rowSelect('Pick','labelLevel',levels,$('level').value)+
    '<div class="mButtons"><button id="labelPick">Pick names</button><button id="nameSelected" '+(!picked.size?'disabled':'')+'>Label selection</button></div>'+
    '<p>Click or drag to select. Drag a name to place it.</p></section>'+
    '<section>'+visibilityHeader('Labels',labels)+
    (item?'<div class="line"><button class="mEye" title="Show or hide" id="nameEye">'+icon(item.visible?'eye':'blind')+'</button>'+
    '<select id="nameList">'+labels.map(l=>'<option value="'+l.id+'" '+(l===item?'selected':'')+'>'+esc(l.text)+' · '+esc(atomLabel(objectById(l.point.groups[0].oid),l.point.groups[0].ids[0]))+'</option>').join('')+
    '</select><button id="nameDelete" title="Delete label">'+icon('delete')+'</button></div>'+
    '<label class="line">Text<input id="nameText" maxlength="120" value="'+esc(item.text)+'"></label>'+
    '<button id="styleAll" class="wide">Apply type and color to all</button>':'')+
    '</section><section id="format" '+(!item?'hidden':'')+'></section>';
  wireSwitcher();
  wireVisibility(labels);
  $('autoLabel').onchange=e=>{autoLabel=e.target.checked;toolMode('pick');};
  $('labelLevel').onchange=e=>{$('level').value=e.target.value;toolMode('pick');};
  on('labelPick',()=>{autoLabel=true;$('autoLabel').checked=true;toolMode('pick');mobilePanel();});
  on('nameSelected',()=>{createNames(selectionGroups(),$('level').value);updateMeasurements();});
  if(!item)return;
  const change=fn=>{record();fn();updateMeasurements();actions();};
  $('nameList').onchange=e=>{currentLabel=+e.target.value;updateMeasurements();};
  on('nameEye',()=>change(()=>item.visible=!item.visible));
  on('nameDelete',()=>change(()=>{labels=labels.filter(l=>l!==item);}));
  $('nameText').oninput=e=>{
    if(!e.target.editing){record();e.target.editing=true;}
    item.text=e.target.value;$('nameList').selectedOptions[0].textContent=item.text;drawNotes();actions();
  };
  $('nameText').onchange=e=>e.target.editing=false;
  formatEditor(item,true);
}
