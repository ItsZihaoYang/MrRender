'use strict';
const $ = (id) => document.getElementById(id);
const lights = { soft: [1.15, 0.42], studio: [1.38, 0.28], flat: [0.76, 0.76], bold: [1.52, 0.18],
  ink:[0,1.4], fine:[0,1.4], silhouette:[.92,.65], surface:[1.1,.61], matte:[.66,.94] };
const styles = {
  Cartoon: 'cartoon',
  Stick: 'licorice',
  Sphere: 'spacefill',
  Surface: 'surface',
  Mesh: 'surface',
  Dot: 'point',
};
const lipids = new Set(
  'POPC POPE POPG POPS POPI POPA DOPC DOPE DOPS DOPG DOPA DPPC DPPE DPPG DPPS DMPC DMPE DMPG DLPC DSPC DPPA DLPE DIPC PSM DPSM SSM CHL1 CHOL CHL CLR CHLS CHO CDL2 CL1 CARD PIP2 PIP3 PI2 SAPI SOPC SOPE SDPC SAPC PLPC LIP LIP1 LIP2 DPC LPC PC PE PS PG PA SM'.split(
    ' ',
  ),
);
const names = {
  protein: 'Protein', nucleic: 'Nucleic acid', ligand: 'Ligands', lipid: 'Lipids',
  ion: 'Ions', water: 'Water', extra: 'Selections',
};
const isChain = (l) => l.kind === 'protein' || l.kind === 'nucleic';
const byKind = (a) =>
  a.isWater() || ['SOL', 'TIP3', 'TIP4', 'WAT', 'TIP', 'H2O'].includes(a.resname)
    ? 'water'
    : lipids.has(a.resname)
      ? 'lipid'
      : a.isProtein()
        ? 'protein'
        : a.isNucleic()
          ? 'nucleic'
          : a.isIon()
            ? 'ion'
            : 'ligand';
const nf = (n) => n.toLocaleString('en-US');
let stage,
  component,
  modelIndex = 0,
  fileName = '',
  pdbSource = '',
  state,
  selected = 'all',
  spinning = false,
  loading = false,
  exporting = false;
let rendered = new Map();
let
  undoStack = [],
  redoStack = [];
let notifyTimer;
function notify(message) {
  const t = $('toast');
  t.textContent = message;
  t.hidden = false;
  clearTimeout(notifyTimer);
  notifyTimer = setTimeout(() => (t.hidden = true), 4000);
}
function groupsFor(structure, model) {
  const map = new Map(),
    chains = new Set(),
    residues = new Set();
  let atoms = 0,
    ordinal = 0;
  structure.eachAtom((a) => {
    if (a.modelIndex !== model) return;
    if (!Number.isFinite(a.x + a.y + a.z)) throw Error('Invalid coordinates. Check the alignment of PDB columns.');
    atoms++;
    residues.add(a.residueIndex);
    const kind = byKind(a),
      chain = a.chainname;
    const key = kind + (isChain({ kind }) ? '_' + chain : '');
    if (isChain({ kind })) chains.add(chain);
    if (!map.has(key))
      map.set(key, {
        id: key,
        kind,
        label: isChain({ kind }) ? 'Chain ' + (chain || '–') : names[kind],
        ids: [],
        ordinal: isChain({ kind }) ? ordinal++ : 0,
        backbone: 0,
      });
    const l = map.get(key);
    l.ids.push(a.index);
    if (a.atomname === 'CA' || a.atomname === "C4'" || a.atomname === 'P') l.backbone++;
  });
  if (!atoms) throw Error('No atoms found in this model.');
  const layers = Array.from(map.values()).sort(
    (a, b) => Object.keys(names).indexOf(a.kind) - Object.keys(names).indexOf(b.kind),
  );
  for (const l of layers) {
    l.sele = '@' + l.ids.join(',');
    l.count = l.ids.length;
    delete l.ids;
    l.canCartoon = isChain(l) && l.backbone >= 2;
    l.visible = l.kind !== 'water' || layers.length === 1;
  }
  return { layers, atoms, residues: residues.size, chains: chains.size };
}
const supports = (l, style) => style !== 'Cartoon' || l.canCartoon;
const hasVisibleRep = l => l.visible && Object.values(l.reps).some(r => r.enabled && r.opacity > 0);
const firstStyle = l => Object.keys(l.reps).find(k => l.reps[k].enabled) || Object.keys(l.reps)[0];
function makeRep(l, style) {
  const seed = l.reps[firstStyle(l)];
  return {
    enabled: true, color: seed.color, scheme: seed.scheme,
    opacity: style === 'Surface' && Object.values(l.reps).some(r => r.enabled) ? 35 : 100,
    size: 100,
  };
}
function applyPreset(i, data) {
  const state = data || active.data;
  const p = presets[i];
  Object.assign(state, {
    preset: i, personal: '', bg: i === 11 ? '#222932' : '#ffffff',
    transparent: false, light: p.light, outline:defaultOutline(), brightness: 100, modified: false,
  });
  const palette = [1,7,9].includes(i)
    ? { water:'#69b6ec', lipid:'#dfba77', ligand:'#ea7951', ion:'#8d78e9', extra:'#e86653' }
    : { water:'#83acb7', lipid:'#c8a860', ligand:'#ab7262', ion:'#90839f', extra:'#956c72' };
  for (const l of state.layers) {
    const chain = isChain(l), k = l.kind;
    const style = chain && l.canCartoon ? p.style :
      k === 'ion' || k === 'water' || (k === 'lipid' && i === 6) ? 'Sphere' : 'Stick';
    const color = chain ? p.colors[l.ordinal % p.colors.length] : i === 9 ? '#55606e' : palette[k];
    const scheme = chain ? (i === 8 ? 'residueindex' : 'chain') :
      i !== 9 && ((k === 'ligand' && i !== 4) || k === 'ion') ? 'element' : 'custom';
    const opacity = chain ? (i === 10 ? 46 : i === 4 ? 64 : 100) :
      k === 'lipid' ? (i === 6 ? 38 : 26) : k === 'water' ? 42 : 100;
    const size = k === 'ligand' ? (i === 4 ? 150 : 106) :
      k === 'lipid' && i === 6 ? 67 : k === 'water' ? 28 : 100;
    const main = {enabled:true, color, scheme, opacity, size};
    l.reps = {[style]:main};
    if (chain && l.canCartoon && i === 3)
      l.reps.Surface = {...main, color:'#bdcacc', scheme:'custom', opacity:24};
    if (chain && l.canCartoon && i === 10)
      l.reps.Cartoon = {...main, opacity:84};
  }
  state.edit = firstStyle((data ? null : targets()[0]) || state.layers[0]);
}
function snapshot() {
  syncScene();
  return {
    figure:workView===mainView?{...figure}:null,
    active: active.id,
    objects: objects.map(o => ({
      id:o.id, selected:o.selected, matrix:o.comp.matrix.toArray(), visible:o.visible,
      data:{...o.data,layers:o.data.layers.map(l => ({ ...l, reps:structuredClone(l.reps) }))},
    })),
    measurements: measurements.map(m => ({...m,style:structuredClone(m.style)})),
    currentMeasure, labels:structuredClone(labels), currentLabel,
  };
}
function record() {
  dirty=true;
  undoStack.push(snapshot());
  if (undoStack.length > 40) undoStack.shift();
  redoStack.length = 0;
  state.modified = true;
}
function restore(from, to) {
  if (!from.length) return;
  dirty=true;
  to.push(snapshot());
  const snap = from.pop();
  if(snap.figure){figure=snap.figure;wheelUntil=0;figureDrag=null;}
  for (const saved of snap.objects) {
    const o = objectById(saved.id);
    Object.assign(o, {data:saved.data,selected:saved.selected,visible:saved.visible});
    setMatrix(o, new NGL.Matrix4().fromArray(saved.matrix));
    o.comp.setVisibility(o.visible);
  }
  measurements = snap.measurements;
  currentMeasure = snap.currentMeasure;
  labels=snap.labels;currentLabel=snap.currentLabel;
  activate(objectById(snap.active), false);
  objects.forEach(o => renderLayers(o));
  refresh();
  if(snap.figure)refreshFigure();
}
function targets() {
  return state.layers.filter((l) => selected === 'all' || l.id === selected);
}
function setLighting() {
  const [key, fill] = lights[state.light],
    power = state.brightness / 100;
  stage.setParameters({
    backgroundColor: state.bg,
    lightIntensity: key * power,
    ambientIntensity: fill * power,
  });
  workView.root.classList.toggle('transparent', state.transparent);
  workView.root.style.setProperty('--bg', state.bg);
}
function visualParams(layer, style, light) {
  const l = { ...layer, ...layer.reps[style] };
  const s = l.size / 100;
  const p = {
    sele: l.sele,
    opacity: l.opacity / 100,
    quality: l.count > 40000 ? 'medium' : 'high',
    roughness: light==='matte' ? 1 : light==='surface' ? .74 : .55,
    color: ['chain', 'custom'].includes(l.scheme) ? l.color : l.scheme,
    useInteriorColor: false,
    disablePicking: false,
  };
  p.colorScale = l.scheme === 'residueindex' ? presets[8].colors : '';
  if (l.scheme === 'residueindex') p.colorMode = 'rgb';
  else p.colorMode = 'hcl';
  if (style === 'Cartoon')
    Object.assign(p, { radiusScale: 0.79 * s, aspectRatio: 5.3, subdiv: 12, radialSegments: 16 });
  if (style === 'Stick') Object.assign(p, { radius: 0.21 * s, multipleBond: 'off' });
  if (style === 'Sphere') p.radiusScale = s;
  if (style === 'Surface' || style === 'Mesh')
    Object.assign(p, {
      wireframe: style === 'Mesh',
      surfaceType: 'ms',
      scaleFactor: l.count > 20000 ? 0.9 : style === 'Mesh' ? 1.2 : 1.8,
      probeRadius: 1.4 * s,
      useWorker: true,
      opaqueBack: false,
      depthWrite: l.opacity === 100,
    });
  if (style === 'Dot')
    Object.assign(p, { pointSize: 4 * s, sizeAttenuation: false, useTexture: true, alphaTest: 0.08 });
  return p;
}
// Cache representations independently so editing a ligand never rebuilds the protein surface.
function releaseRepresentation(rep) {
  // NGL 2.4 detaches the task counter before disposing pending surface jobs.
  // Balance the count while it is still linked so a quick undo cannot stall export.
  if (rep.repr.tasks.count) rep.repr.tasks.clear();
  rep.parent.removeRepresentation(rep);
}
function renderLayers(o = active) {
  const {data:state,comp:component,cache:rendered} = o;
  o.tubes?.setVisibility(o.visible&&state.showPaths);
  syncPaths(o);
  o.lastLight=state.light;
  const keep = new Set();
  for (const l of state.layers) {
    if (!hasVisibleRep(l)) continue;
    function add(key, style, params) {
      const id = l.id + key,
        kind = styles[style];
      const sig = JSON.stringify([kind, params.wireframe, params.probeRadius, l.sele.length, l.count]);
      let old = rendered.get(id);
      if (old && (old.sig !== sig || old.sele !== l.sele)) {
        releaseRepresentation(old.rep);
        rendered.delete(id);
        old = null;
      }
      if (!old) {
        const rep = component.addRepresentation(kind, params);
        rendered.set(id, { rep, sig, sele: l.sele, params });
      } else {
        const changed = {};
        for (const k in params) if (old.params[k] !== params[k]) changed[k] = params[k];
        if (Object.keys(changed).length) old.rep.setParameters(changed);
        old.params = params;
      }
      keep.add(id);
    }
    for (const [style, r] of Object.entries(l.reps)) {
      if (r.enabled && r.opacity) {
        const params=visualParams(l,style,state.light);
        if(style==='Mesh'&&r.scheme==='chain'&&l.pocket?.tints.length>1)
          l.pocket.tints.forEach(({color,sele},i)=>add(':Mesh:'+i,style,{...params,color,sele}));
        else add(':' + style, style, params);
        if(style==='Dot'&&figureScale()!==1){
          const dot=rendered.get(l.id+':Dot');
          dot.rep.setParameters({pointSize:dot.params.pointSize*figureScale()});
        }
      }
    }
  }
  for (const [id, r] of rendered)
    if (!keep.has(id)) {
      releaseRepresentation(r.rep);
      rendered.delete(id);
    }
}
function setSpin(v) {
  spinning = v;
  stage.setSpin(v);
  $('spin').innerHTML = icon(v ? 'pause' : 'play');
  $('spin').classList.toggle('active', v);
}
function fit(reset = false, onlySelected = false) {
  if (!component) return;
  if (reset) {
    setSpin(false);
    stage.viewerControls.orient(new NGL.Matrix4());
  }
  let box;
  for (const o of onlySelected ? [active] : objects) {
    const visible = (onlySelected ? targets() : o.data.layers).filter(hasVisibleRep);
    if (!o.visible || !visible.length) continue;
    const bounds = o.comp.structure.getBoundingBox(new NGL.Selection(visible.map(l=>l.sele).join(' OR '))).applyMatrix4(o.comp.matrix);
    if (!box) box = bounds;
    else box.union(bounds);
  }
  if (!box) return;
  stage.viewerControls.center(box.getCenter(new NGL.Vector3()));
  const k = objects.length === 1 && fileName === '4HHB.pdb' && !onlySelected ? 0.93 : 1.13;
  const ratio = Math.min(1, stage.viewer.width / stage.viewer.height);
  stage.viewerControls.distance(Math.max(10 / ratio, (Math.abs(stage.getZoomForBox(box)) + 2 / ratio) * k));
}
function drawAxes() {
  if (!stage) return;
  const rot = stage.viewer.rotationGroup.quaternion;
  const axes = [
    [1, 0, 0, '#ee6865', 'X'],
    [0, 1, 0, '#38b88b', 'Y'],
    [0, 0, 1, '#4386ec', 'Z'],
  ];
  $('axes').innerHTML =
    axes
      .map(([x, y, z, c, t]) => {
        const v = new NGL.Vector3(x, y, z).applyQuaternion(rot);
        const dx = -v.x + 0.45 * v.z,
          dy = -v.y + 0.38 * v.z;
        return (
          '<g stroke="' +
          c +
          '" fill="' +
          c +
          '"><path stroke-width="2" d="M43 43l' +
          dx * 25 +
          ' ' +
          dy * 25 +
          '"/><circle r="2.7" cx="' +
          (43 + dx * 25) +
          '" cy="' +
          (43 + dy * 25) +
          '"/><text stroke="none" text-anchor="middle" x="' +
          (43 + dx * 36) +
          '" y="' +
          (47 + dy * 36) +
          '">' +
          t +
          '</text></g>'
        );
      })
      .join('') + '<circle r="3.3" fill="#919ba7" cx="43" cy="43"/>';
}
let lastAspect = 1;
function resizeStage() {
  if (!stage || exporting) return;
  stage.handleResize();
  stage.viewer.updateZoom();
  const aspect = Math.min(1, stage.viewer.width / stage.viewer.height);
  if (component && !beforeExport && aspect !== lastAspect)
    stage.viewerControls.distance((stage.viewerControls.getCameraDistance() * lastAspect) / aspect);
  lastAspect = aspect;
  if (!$('crop').hidden) updateCrop();
}
function initStage() {
  stage = new NGL.Stage('viewport', {
    backgroundColor: 'white',
    cameraType: 'orthographic',
    clipDist: 0.1,
    fogNear: 100,
    fogFar: 100,
    tooltip: false,
    hoverTimeout: -1,
    sampleLevel: 0,
  });
  lastAspect = Math.min(1, stage.viewer.width / stage.viewer.height);
  if (!stage.viewer.renderer)
    throw Error('WebGL unavailable. Enable hardware acceleration in Edge or Chrome.');
  setupMain();
  stage.viewerControls.signals.changed.add(()=>{if(workView===mainView) drawAxes();});
  stage.tasks.signals.countChanged.add(() => {
    // A main-canvas surface can finish after the user switches to a detail.
    if (loading || exporting) return;
    $('busy').textContent = 'Building structure…';
    $('busy').hidden = !mainView.stage.tasks.count;
  });
  new ResizeObserver(resize).observe($('scene'));
  drawAxes();
  initInteraction();
  openThemeExample();
}
