'use strict';
// Projects are self-contained. Presets never store coordinates or atom indices.
const presetStore = 'mrrender:personal:1';
let personal = [];
const validColor = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
const inRange = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
const validName = n => typeof n === 'string' && n.trim().length && n.length <= 120;
const validStyle = s => Object.hasOwn(styles,s);
function check(ok) {
  if (!ok) throw Error('Invalid or incompatible MrRender file.');
}
function checkedReps(reps) {
  check(reps && Object.keys(reps).length);
  const result = {};
  for (const [style,r] of Object.entries(reps)) {
    check(validStyle(style) && typeof r.enabled === 'boolean' &&
      validColor(r.color) && inRange(r.opacity,0,100) && inRange(r.size,20,200) &&
      Array.from($('scheme').options).some(o => o.value === r.scheme));
    const {enabled, color, scheme, opacity, size} = r;
    result[style] = {enabled, color, scheme, opacity, size};
  }
  return result;
}
function appearance(source) {
  const {preset, bg, transparent, light, brightness} = source;
  check(inRange(preset,0,presets.length-1) && validColor(bg) && typeof transparent === 'boolean'
    && typeof light === 'string' && Object.hasOwn(lights,light) && inRange(brightness,20,180));
  const {mode,color,width,opacity,smoothness=0}=source.outline===undefined?{...defaultOutline(),smoothness:0}:source.outline;
  check(inRange(smoothness,0,100));
  check(['off','full','outer'].includes(mode)&&validColor(color)&&inRange(width,1,60)&&inRange(opacity,0,100));
  return {preset, bg, transparent, light, brightness,outline:{mode,color,width,opacity,smoothness}};
}
function saveObject(o) {
  return {
    ...(o.data.paths?{paths:o.data.paths,showPaths:o.data.showPaths}:{}),
    order:objects.indexOf(o), oid:o.id,file:o.name,pdb:o.pdb,model:o.model,shown:o.visible,
    transform:o.comp.matrix.toArray(), ...appearance(o.data),selected:o.selected,
    edit:o.data.edit,personal:o.data.personal,
    layers:o.data.layers.map(({id,kind,label,sele,visible,reps,pocket})=>({
      ...(pocket?{pocket}:{}),
      id,visible,reps,...(kind==='extra'?{label,sele}:{}),
    })),
  };
}
function getProject(){
  const doc=withView(mainView,sceneDocument);
  // Detail numbers can have gaps after deletion. Store the position in the saved list.
  if(workView!==mainView)doc.editDetail=insets.indexOf(workView);
  if(pathEditing&&pathEditing.id===selected&&!$('lookPanel').hidden)doc.editPath=selected;
  if(tunnels.runs.length){
    doc.tunnels=structuredClone(tunnels.runs);
    doc.currentTunnel=tunnels.index;
    if(tunnels.focus>=0)doc.previewPocket=tunnels.focus;
  }
  if(interactions.runs.length){
    doc.interactions=structuredClone(interactions.runs);
    doc.currentInteraction=interactions.index;
  }
  if(figure.aspect!==null)doc.figure={...figure};
  doc.details=insets.map(view=>{
    const data=withView(view,sceneDocument);
    for(const item of [data,...data.others])delete item.pdb;
    delete data.output;
    return {layout:structuredClone(view.layout),data};
  });
  return doc;
}
function sceneDocument() {
  syncScene();
  const camera=stage.viewerControls;
  return {
    format:'MrRender',version:2,...saveObject(active),
    others:objects.filter(o=>o!==active).map(saveObject),
    labels,measurements,selection:selectionGroups(),
    view: {matrix:camera.getOrientation().toArray(),
      aspect:Math.min(1,stage.viewer.width/stage.viewer.height),
      perspective:stage.viewer.camera === stage.viewer.perspectiveCamera},
    output: {outputWidth,outputHeight,outputRatio,alpha,framingScale,antialias,annotations:exportNotes,labels:exportLabels,details:exportDetails},
  };
}
// Rebuild native layers from the PDB and verify every custom selection before replacing a scene.
function validateScene(doc, data, structure) {
  if(doc.paths!==undefined){
    check(Array.isArray(doc.paths)&&doc.paths.length<=100&&doc.paths.reduce((n,p)=>n+p.length,0)<=20000);
    data.paths=doc.paths.map(checkedPath);
    check(doc.showPaths===undefined||typeof doc.showPaths==='boolean');
    data.showPaths=data.paths.length>0&&doc.showPaths!==false;
  }
  const {matrix,aspect,perspective} = doc.view;
  const out = doc.output;
  check(typeof doc.file === 'string' && doc.file.length > 0 && doc.file.length <= 512 &&
    inRange(doc.model,0,structure.modelStore.count-1) && Array.isArray(doc.layers) &&
    Array.isArray(matrix) && matrix.length === 16 && matrix.every(Number.isFinite) &&
    new NGL.Matrix4().fromArray(matrix).determinant() > 0 &&
    Number.isFinite(aspect) && aspect > 0 && aspect <= 1 && typeof perspective === 'boolean' &&
    inRange(out.outputWidth,64,8192) && inRange(out.outputHeight,64,8192) &&
    ratios.includes(out.outputRatio) && inRange(out.framingScale,50,200) &&
    typeof out.alpha === 'boolean' && typeof out.antialias === 'boolean');
  const ids = new Map(data.layers.map(l => [l.id,l]));
  const seen = new Set();
  for (const item of doc.layers) {
    check(typeof item.id === 'string' && !seen.has(item.id) && typeof item.visible === 'boolean');
    seen.add(item.id);
    let l = ids.get(item.id);
    if (!l) {
      check(/^extra\d+$/.test(item.id) && validName(item.label) && typeof item.sele === 'string'
        && /^@\d+(,\d+)*$/.test(item.sele));
      const atoms = item.sele.slice(1).split(',').map(Number);
      const atom = structure.getAtomProxy();
      let backbone = 0, previous = -1;
      for (const index of atoms) {
        check(inRange(index,previous+1,structure.atomCount-1));
        previous = atom.index = index;
        check(atom.modelIndex === doc.model);
        if ((atom.isProtein() && atom.atomname === 'CA') || (atom.isNucleic() && atom.atomname === 'P')) backbone++;
      }
      l = {id:item.id, label:item.label, kind:'extra', ordinal:0, canCartoon:backbone>1,
        count:atoms.length, sele:item.sele};
      if(item.pocket!==undefined)l.pocket=checkedPocket(item.pocket,atoms);
      data.layers.push(l);
    }
    l.visible = item.visible;
    l.reps = checkedReps(item.reps);
    check(!l.reps.Cartoon || l.canCartoon);
  }
  check(ids.size <= seen.size && data.layers.every(l => l.reps) && validStyle(doc.edit)
    && (doc.selected === 'all' || seen.has(doc.selected)));
  Object.assign(data,appearance(doc), {edit:doc.edit, personal:validName(doc.personal) ? doc.personal : ''});
}
function restoreProject(doc, data) {
  setSpin(false);
  undoStack.length = redoStack.length = 0;
  state = data;
  modelIndex = doc.model;
  selected = doc.selected;
  ({outputWidth,outputHeight,outputRatio,alpha,framingScale,antialias} = doc.output);
  const {matrix,aspect,perspective} = doc.view;
  stage.setParameters({cameraType:perspective ? 'perspective' : 'orthographic'});
  $('projection').querySelector('span').textContent = perspective ? 'Perspective' : 'Orthographic';
  refresh();
  const camera = stage.viewerControls;
  camera.orient(new NGL.Matrix4().fromArray(matrix));
  camera.distance(camera.getCameraDistance()*aspect/Math.min(1,stage.viewer.width/stage.viewer.height));
  if (!embeddedProjects.has(doc)) notify('Project opened');
}
function downloadData(name, doc) {
  const a = document.createElement('a');
  a.download = name.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(doc)],{type:'application/octet-stream'}));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href),60000);
}
function getPersonal(name) {
  return {format:'MrRenderPreset',version:1,name,...appearance(state),
    layers:state.layers.filter(l => l.kind !== 'extra').map(l => ({
      kind:l.kind, reps:structuredClone(l.reps), visible:l.visible,
    }))};
}
function checkedPreset(p) {
  check(p.format === 'MrRenderPreset' && p.version === 1 && validName(p.name)
    && Array.isArray(p.layers) && p.layers.length);
  const layers = p.layers.map(({kind,reps,visible}) => {
    check(typeof kind === 'string' && Object.hasOwn(names,kind) && kind !== 'extra' && typeof visible === 'boolean');
    return {kind, reps:checkedReps(reps), visible};
  });
  return {format:p.format,version:1,name:p.name,...appearance(p),layers};
}
function readLibrary() {
  try {
    const items = JSON.parse(localStorage.getItem(presetStore) || '[]');
    personal = items.map(checkedPreset);
  } catch { /* A session library also works when storage is unavailable. */ }
}
readLibrary();
function persist() {
  try {
    localStorage.setItem(presetStore,JSON.stringify(personal));
    return true;
  } catch { return false; }
}
function importPersonal(p) {
  const item = checkedPreset(p);
  const base = item.name.slice(0,100);
  let i = 2;
  while (personal.some(x => x.name === item.name)) item.name = base + ' (' + i++ + ')';
  personal.unshift(item);
  const saved = persist();
  openLibrary();
  if (!saved) $('storageNote').textContent = 'Session only. Export your presets to keep them.';
}
function applyPersonal(p) {
  record();
  const groups = new Map(), offsets = {};
  for (const l of p.layers) {
    if (!groups.has(l.kind)) groups.set(l.kind,[]);
    groups.get(l.kind).push(l);
  }
  for (const l of state.layers) {
    const matches = groups.get(l.kind);
    if (!matches) continue;
    const index = offsets[l.kind] || 0;
    offsets[l.kind] = index + 1;
    const src = matches[index % matches.length];
    const reps = structuredClone(src.reps);
    if (!l.canCartoon && reps.Cartoon) {
      if (reps.Cartoon.enabled && !Object.values(reps).some(r => r !== reps.Cartoon && r.enabled))
        reps.Stick = reps.Cartoon;
      delete reps.Cartoon;
    }
    if (Object.keys(reps).length) l.reps = reps;
    l.visible = src.visible;
  }
  Object.assign(state,appearance(p),{personal:p.name});
  state.edit = firstStyle(targets()[0]);
  refresh();
  $('modal').close();
  notify('Applied ' + p.name);
}
function openLibrary() {
  const items = personal.map((p,i) => {
    const colors = [...new Set(p.layers.flatMap(l => Object.values(l.reps).filter(r => r.enabled).map(r => r.color)))];
    return '<div class="personal" data-index="' + i + '"><button class="usePreset" title="Apply preset">' +
      '<span class="miniPalette">' + colors.slice(0,5).map(c => '<i style="background:' + c + '"></i>').join('') +
      '</span><span class="ellipsis">' + esc(p.name) + '</span></button>' +
      '<button class="backup" title="Export .mrpreset">' + icon('download') + '</button>' +
      '<button class="remove" title="Delete preset">' + icon('delete') + '</button></div>';
  }).join('');
  modal('Preset library',
    '<div class="line"><h3>Personal</h3><div><button id="loadPreset">' + icon('upload') +
    ' Import</button><button id="addPreset">' + icon('plus') + ' Save</button></div></div>' +
    '<div id="personal">' + items + '</div><p id="storageNote">' +
    (items ? 'Select a name to apply. Export a copy to use in another browser.' :
    'Save a design here to reuse it on other structures.') +
    '</p><h3>Built-in</h3><div id="grid">' + presetButtons() +
    '</div><p>Previews use 4HHB. Built-in presets keep your view and layer visibility.</p>', 'gallery');
  actions();
  on('grid', choosePreset);
  on('loadPreset', () => { $('modal').close(); $('file').click(); });
  on('addPreset', () => openSave(true));
  on('personal', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const i = +b.parentElement.dataset.index, p = personal[i];
    if (b.classList.contains('usePreset')) applyPersonal(p);
    else if (b.classList.contains('backup')) downloadData(p.name + '.mrpreset', p);
    else if (!b.dataset.confirm) {
      b.dataset.confirm = 'yes';
      b.textContent = 'Delete?';
      b.title = 'Click again to confirm';
    } else {
      personal.splice(i,1);
      const saved = persist();
      openLibrary();
      if (!saved) $('storageNote').textContent = 'Deletion only applies to this session.';
    }
  });
}
function openSave(presetOnly = false) {
  if (!state || loading || exporting) return;
  modal(presetOnly ? 'Save personal preset' : 'Save design',
    (presetOnly ? '' : '<h3>Project file</h3><p>Keep all PDB files, object poses, layers, selections, measurements, labels, details, view and export settings in one editable file.</p>' +
    '<button id="saveProject" class="primary">' + icon('download') + ' Save project (.mr)</button><hr><h3>Personal preset</h3>') +
    '<p>Reuse colors, representations, visibility and lighting by component type and chain order. Coordinates and selections stay out of presets.</p>' +
    '<form id="presetForm"><input id="presetName" type="text" required maxlength="64" placeholder="Preset name" aria-label="Preset name">' +
    '<button id="savePreset" class="soft">' + icon('plus') + ' Save to library</button><p id="presetHint" role="status"></p></form>');
  if (!presetOnly) on('saveProject', () => {
    const doc=getProject();
    downloadData(doc.file.replace(/\.[^.]+$/,'')+'.mr',doc);
    dirty=false;
    $('modal').close();
  });
  $('presetForm').onsubmit = e => {
    e.preventDefault();
    const name = $('presetName').value.trim();
    if (!name || personal.some(p => p.name.toLowerCase() === name.toLowerCase())) {
      $('presetHint').textContent = 'Choose a unique preset name.';
      return;
    }
    importPersonal(getPersonal(name));
  };
  if (presetOnly) $('presetName').focus();
}
on('project', () => openSave());
