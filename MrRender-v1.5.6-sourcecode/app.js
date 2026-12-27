'use strict';
const esc = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (k) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[k],
  );
const thumbnail = (i) => window.embeddedImages?.[i] || 'assets/t' + i + '.png';
const on = (id, fn) => ($(id).onclick = fn);
const folded = new Set();
// Interface settings are separate from the molecule, presets and undo history.
const desktop = matchMedia('(min-width: 961px)');
const systemTheme = matchMedia('(prefers-color-scheme: dark)');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
let mode = 'system';
const embeddedProjects = new WeakSet();
function openThemeExample() {
  // Give each opening a fresh copy, including editable frames, styles and contact selections.
  const doc = structuredClone(THEME_PROJECTS[document.documentElement.dataset.theme]);
  embeddedProjects.add(doc);
  return importPDB(doc.pdb, doc.file, doc);
}
function paintTheme() {
  document.documentElement.dataset.theme = mode === 'system' ? (systemTheme.matches ? 'dark' : 'light') : mode;
  for (const b of $('themes').children) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
}
on('themes', e => {
  const b = e.target.closest('button');
  if (!b) return;
  mode = b.dataset.mode;
  paintTheme();
});
systemTheme.addEventListener('change', paintTheme);
paintTheme();
function actions() {
  $('undo').disabled = !undoStack.length;
  $('redo').disabled = !redoStack.length;
  document
    .querySelectorAll('[data-preset]')
    .forEach((b) => b.classList.toggle('active', !state.personal && Number(b.dataset.preset) === state.preset));
}
function layerRow(l) {
  const all = !l,
    visible = all ? state.layers.some(x=>x.visible||x.pocket?.style.visible)||state.showPaths : l.visible;
  const key = all ? 'all' : l.id;
  const sym = all
    ? icon('layers')
    : isChain(l)
      ? '<i class="dot" style="--c:' + l.reps[firstStyle(l)].color + '"></i>'
      : icon(l.kind === 'extra' ? 'select' : l.kind === 'water' ? 'water' : 'molecule');
  return (
    '<div class="row ' +
    (!pathEditing && selected === key ? 'selected ' : '') +
    (visible ? '' : 'muted ') +
    (l && isChain(l) ? 'child' : '') +
    '" data-layer="' +
    esc(key) +
    '">' +
    '<button class="label" title="' +
    (all ? 'All layers' : esc(l.label) + ' · ' + nf(l.count) + ' atoms · Double-click to focus') +
    '">' +
    sym +
    '<span class="ellipsis">' +
    (all ? 'All layers' : esc(l.label)) +
    '</span></button>' +
    (l?.kind === 'extra'
      ? '<button class="icon delete" title="Delete selection">' + icon('delete') + '</button>'
      : '') +
    '<button class="eye" title="' +
    (visible ? 'Hide' : 'Show') +
    '">' +
    icon(visible ? 'eye' : 'blind') +
    '</button></div>'
  );
}
function tree() {
  let html = layerRow(null);
  for (const k of Object.keys(names)) {
    const rows = state.layers.filter((l) => l.kind === k);
    if (!rows.length) continue;
    if (isChain(rows[0]) || k === 'extra') {
      html +=
        '<div class="group"><button data-fold="' +
        k +
        '"><span class="' +
        (folded.has(k) ? 'folded' : '') +
        '">' +
        icon('down') +
        '</span>' +
        names[k] +
        ' (' +
        rows.length +
        ')</button></div>';
      if (folded.has(k)) continue;
    }
    html += rows.map(layerRow).join('');
  }
  if(state.paths?.length)html+='<div class="row"><button id="togglePaths" aria-pressed="'+state.showPaths+'">'+icon(state.showPaths?'eye':'blind')+' Candidate paths</button></div>';
  $('layers').innerHTML = html+pathRows();
  $('stats').innerHTML =
    '<h3>Structure details</h3>' +
    [
      ['Chains', state.chains],
      ['Residues', state.residues],
      ['Atoms', state.atoms],
    ]
      .map(([k, n]) => '<div><b>' + nf(n) + '</b><span>' + k + '</span></div>')
      .join('');
}
on('layers', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if(b.hasAttribute('data-first-path'))return pathClick($('layers').querySelector('[data-path]'));
  if(b.dataset.path||b.dataset.pathEye)return pathClick(b);
  if(b.id==='togglePaths'){record();state.showPaths=!state.showPaths;refresh();return;}
  const k = b.dataset.fold;
  if (k) {
    folded.has(k) ? folded.delete(k) : folded.add(k);
    tree();
    return;
  }
  const key = b.parentElement.dataset.layer,
    l = state.layers.find((x) => x.id === key);
  if (b.classList.contains('eye')) {
    record();
    if (l) l.visible = !l.visible;
    else {
      const visible = !state.layers.some(x=>x.visible||x.pocket?.style.visible)&&!state.showPaths;
      for(const layer of pathLayers(active))layer.pocket={...layer.pocket,style:{...layer.pocket.style,visible}};
      if(state.paths?.length)state.showPaths=visible;
      state.layers.forEach((x) => (x.visible = visible));
    }
  } else if (b.classList.contains('delete')) {
    record();
    state.layers = state.layers.filter((x) => x !== l);
    if (selected === key) selected = 'all';
  } else {
    pathEditing=null;
    selected = key;
    document
      .querySelectorAll('#layers .row')
      .forEach((r) => r.classList.toggle('selected', r.dataset.layer === key));
    inspector();
    if (!$('detailPanel').hidden) updateDetails();
    else if ($('measurePanel').hidden && $('interactionPanel').hidden) setTab(false);
    else updateMeasurements();
    return;
  }
  refresh();
});
$('layers').ondblclick = (e) => {
  if (e.target.closest('[data-layer] .label')) fit(false, true);
};
function editedLayers() {
  return targets().filter(l => l.reps[state.edit]?.enabled);
}
function setStyles(fn) {
  if (!editedLayers().length) return;
  record();
  editedLayers().forEach(l => fn(l.reps[state.edit], l));
  refresh();
}
function slider(key, label, min, max) {
  return '<label class="slider"><span>' + label + '</span><input type="range" id="' +
    key + '" min="' + min + '" max="' + max + '"><output></output></label>';
}
$('sliders').innerHTML = slider('opacity', 'Opacity', 0, 100) + slider('size', 'Thickness', 20, 200);
$('brightness').innerHTML = slider('lightPower', 'Brightness', 20, 180);
function rangeUI(el, v) {
  el.value = v;
  el.nextElementSibling.textContent = v + '%';
  el.style.setProperty('--v', (100 * (v - el.min)) / (el.max - el.min) + '%');
}
for (const key of ['opacity', 'size', 'lightPower']) {
  const el = $(key);
  el.oninput = () => {
    if (!el.editing) {
      record();
      el.editing = true;
      actions();
    }
    const v = +el.value;
    rangeUI(el, v);
    if (key === 'lightPower') {
      state.brightness = v;
      setLighting();
    } else {
      for (const l of editedLayers()) l.reps[state.edit][key] = v;
      if (key !== 'size' || !['Surface', 'Mesh'].includes(state.edit)) renderLayers();
    }
  };
  el.onchange = () => {
    el.editing = false;
    renderLayers();
  };
}
function swatch(c, current, label = c) {
  return '<button title="' + (label || 'Transparent') + '" aria-label="' + (label || 'Transparent') +
    '" class="swatch ' + (c ? '' : 'checker ') + (current === c ? 'chosen' : '') +
    '" style="--c:' + (c || 'white') + '" data-color="' + c + '"></button>';
}
const setColor = c => setStyles(r => {r.color = c; r.scheme = 'custom';});
$('picker').querySelector('input').onchange = e => setColor(e.target.value);
function closeShades() {
  $('shades').hidden = true;
  for (const b of $('colors').children) b.setAttribute('aria-expanded', 'false');
}
on('colors', e => {
  const button = e.target.closest('button');
  if (!button) return;
  const expanded = button.getAttribute('aria-expanded') === 'true';
  closeShades();
  if (expanded) return;
  const family = families[button.dataset.family];
  const r = editedLayers()[0].reps[state.edit];
  $('shades').innerHTML = '<span>' + family.name + '</span><div>' +
    family.tones.map(c => swatch(c, r.color, family.name + ' · ' + c)).join('') + '</div>';
  $('shades').hidden = false;
  button.setAttribute('aria-expanded','true');
});
on('shades', e => {
  const c = e.target.closest('button')?.dataset.color;
  if (c) setColor(c);
});
document.addEventListener('click', e => {
  if (!e.target.closest('#colors,#shades')) closeShades();
});
function changeBackground(c) {
  record();
  if (c) state.bg = c;
  state.transparent = !c;
  if (!c&&workView===mainView) alpha = true;
  refresh();
}
on('background', e => {
  const b = e.target.closest('button');
  if (b) changeBackground(b.dataset.color);
});
function inspector() {
  const layers = targets(), l = layers[0];
  if (!l) return;
  showPathEditor();
  if (!editedLayers().length) state.edit = firstStyle(layers.find(x => Object.values(x.reps).some(r => r.enabled)) || l);
  const active = editedLayers(), r = active[0]?.reps[state.edit];
  $('target').textContent = selected === 'all' ? 'All layers' : l.label;
  $('editing').textContent = r ? state.edit : 'None';
  for (const tile of $('styles').children) {
    const b = tile.querySelector('button'), check = tile.querySelector('input'), style = b.dataset.style;
    const applicable = layers.filter(x => supports(x, style));
    const count = applicable.filter(x => x.reps[style]?.enabled).length;
    check.checked = count > 0 && count === applicable.length;
    check.indeterminate = count > 0 && count < applicable.length;
    check.disabled = b.disabled = !applicable.length;
    tile.classList.toggle('active', !!r && state.edit === style);
    b.setAttribute('aria-pressed', String(!!r && state.edit === style));
  }
  $('colors').parentElement.hidden = !r;
  closeShades();
  if (r) {
    $('scheme').value = r.scheme;
    $('size').previousElementSibling.textContent =
      { Surface: 'Probe radius', Mesh: 'Probe radius', Dot: 'Point size', Sphere: 'Radius' }[state.edit] || 'Thickness';
    rangeUI($('opacity'), r.opacity);
    rangeUI($('size'), r.size);
    $('picker').querySelector('input').value = r.color;
    $('picker').style.backgroundColor = r.color;
    $('colors').innerHTML = families.map(({name, tones}, i) =>
      '<button class="swatch ' + (['chain','custom'].includes(r.scheme) && tones.includes(r.color) ? 'chosen' : '') +
      '" aria-expanded="false" aria-controls="shades" title="' + name + '" aria-label="' + name +
      '" data-family="' + i + '" style="--c:' + tones[3] + '"></button>').join('');
  }
  $('lighting').value = state.light;
  showOutline();
  rangeUI($('lightPower'), state.brightness);
  $('background').innerHTML = ['#ffffff','#f4f3eb','#dce9e1','#c1d2c6','#546268','#242932','#000000','']
    .map(c => swatch(c, state.transparent ? '' : state.bg)).join('') +
    '<label class="swatch custom" title="Custom background"><input type="color" aria-label="Custom background" value="' + state.bg + '"></label>';
  $('background').querySelector('input').onchange = e => changeBackground(e.target.value);
}
function refresh() {
  setLighting();
  syncScene();
  for(const o of objects)if(o===active||o.lastLight!==state.light)renderLayers(o);
  objectList();
  tree();
  inspector();
  updateMeasurements();
  captureView();updateDetails();interactions.refresh();
  actions();
}
$('styles').innerHTML = Object.keys(styles).map((s, i) =>
  '<div class="style"><input type="checkbox" title="Toggle ' + s + '" aria-label="Show ' + s +
  '" data-toggle-style="' + s + '"><button data-style="' + s + '" title="Edit ' + s +
  '"><img src="' + thumbnail(12+i) + '" alt="">' + s + '</button></div>').join('');
function switchStyle(style, enabled) {
  record();
  for (const l of targets()) {
    if (!supports(l, style)) continue;
    if (enabled) l.reps[style] ??= makeRep(l, style);
    if (l.reps[style]) l.reps[style].enabled = enabled;
  }
  if (enabled) state.edit = style;
  refresh();
}
$('styles').onchange = e => switchStyle(e.target.dataset.toggleStyle, e.target.checked);
on('styles', e => {
  const style = e.target.closest('button')?.dataset.style;
  if (!style) return;
  if (!targets().some(l => l.reps[style]?.enabled)) return switchStyle(style, true);
  state.edit = style;
  inspector();
});
$('scheme').onchange = e => setStyles((r, l) => {
  r.scheme = e.target.value;
  if (r.scheme === 'chain') {
    const pal = presets[state.preset].colors;
    r.color = pal[l.ordinal % pal.length];
  }
});
$('lighting').onchange = (e) => {
  record();
  state.light = e.target.value;
  state.outline = defaultOutline(state.light);
  refresh();
  $('illumination').scrollIntoView({block:'nearest'});
};
function presetButtons() {
  return presets
    .map(
      (p, i) =>
        '<button class="preset" data-preset="' +
        i +
        '"><img draggable="false" src="' +
        thumbnail(i) +
        '" alt="">' +
        p.name +
        '</button>',
    )
    .join('');
}
$('strip').innerHTML = presetButtons();
function scrollState() {
  const s = $('strip');
  $('prev').disabled = s.scrollLeft < 2;
  $('next').disabled = s.scrollLeft + s.clientWidth >= s.scrollWidth - 2;
}
$('strip').onscroll = scrollState;
new ResizeObserver(scrollState).observe($('strip'));
for (const id of ['prev', 'next'])
  on(id, () =>
    $('strip').scrollBy({
      left: $('strip').clientWidth * 0.8 * (id === 'prev' ? -1 : 1),
      behavior: reduceMotion.matches ? 'instant' : 'smooth',
    }),
  );
function choosePreset(e) {
  const tile = e.target.closest('[data-preset]');
  if (!tile || !state) return;
  const i = Number(tile.dataset.preset);
  record();
  applyPreset(i);
  refresh();
  if ($('modal').open) $('modal').close();
  $('strip').children[i].scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduceMotion.matches ? 'instant' : 'smooth' });
}
on('strip', choosePreset);
function modal(title, html, cls = '') {
  const d = $('modal');
  d.className = cls;
  d.querySelector('h2').textContent = title;
  $('content').innerHTML = html;
  d.showModal();
}
on('close', () => $('modal').close());
$('modal').onclick = (e) => {
  if (e.target === $('modal') && !exporting) {
    const r = $('modal').getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      $('modal').close();
  }
};
on('gallery', () => openLibrary());
on('new', () => openSelection());
on('add', () => openSelection());
on('document', () => {
  modal(
    'Current structure',
    '<h3>' +
      esc(fileName) +
      '</h3><p>' +
      esc(component?.structure.title || 'Local PDB file') +
      '</p><p>Files stay on your device. Opening a new structure replaces the current scene.</p><button class="soft" id="sample">Open example · 4HHB hemoglobin</button><button id="another" class="primary">Open PDB or project</button>',
  );
  on('sample', () => {
    $('modal').close();
    openThemeExample();
  });
  on('another', () => {
    $('modal').close();
    $('file').click();
  });
});
on('help', () => modal('Using MrRender',
  '<p class="credit">Designed and Built by <a href="https://github.com/ItsZihaoYang" target="_blank" rel="noopener noreferrer">ItsZihaoYang</a></p>' +
  '<h3>Open and navigate</h3><p>Drop PDB files or a .mr project here. Shift-drop to append PDB files. Drag to rotate, right-drag to pan and scroll to zoom. Double-click a layer to frame it. Press 0 to reset or F for focus mode.</p>' +
  '<h3>Compare and measure</h3><p>Open replaces the scene. Add PDB keeps existing objects. Choose an object to style it. Move object enables left-drag translation and right-drag rotation. Shift-drag moves in depth. Align fits matching protein Cα pairs.</p>' +
  '<p>Use Select (S) and its menu to pick atoms or groups. Shift adds and Ctrl toggles. Save a layer or open Measurements for distances and planes. Measurement labels follow objects, including manually moved ones. Distances use the current scene coordinates.</p>' +
  '<h3>Combine representations</h3><p>Select a chain or selection. Check Surface over Cartoon for a translucent shell. Click a tile to edit its color, opacity and size. Uncheck to hide it without losing settings. A dash indicates a mix of on and off. All layers shows the first enabled value and edits enabled copies only.</p>' +
  '<h3>Select and label</h3><p>Drag in Select mode to pick atoms through the visible layers. New selection filters by element, atom name, chain or residue. Measurements → Labels adds names. Drag a name to position it.</p>' +
  '<h3>Details</h3><p>Click Draw region and drag on the main canvas. Move the frames by their tags and resize them with the corner handles. Click inside a view to edit its appearance, labels and distances. Match source restores the original projection of that region.</p>' +
  '<h3>Computation</h3><p>On the main canvas, choose two partners in C → Interactions and click Analyze. Review geometric candidates, click a row to preview it and check the contacts to include. Create detail makes independent views with editable labels and measurements. Reanalyze after moving an object. Inferred contacts are not experimental evidence.</p>' +
  '<p>In C → Tunnels, choose a protein and chains, then Analyze. Preview a pocket and check it to make a detail. Make detail starts with Mesh only. Add to Main Canvas keeps the current composition. In Structure, click the eye under Candidate paths to show an inward arrow or its name to edit it. Arrows illustrate geometric routes only.</p><h3>Outlines</h3><p>Ink Cartoon and Fine Cartoon remove directional shading. Full outlines mark depth breaks. Outer follows only the exterior. Adjust color, width, opacity and smoothness separately in each view.</p><h3>Rendering</h3><p>Cartoon needs a polymer backbone. Dot marks atom centers. A 100% probe radius is 1.4 Å. Choose a color family to see six shades. Changing models resets the layers. Click the logo to open 6inf.mr.</p>' +
  '<h3>Save locally</h3><p>Ctrl+S opens Save. A .mr project includes all original PDB files. Personal presets store styles for reuse by component type and chain order. Back them up as .mrpreset files before moving the app or clearing browser data.</p>' +
  '<h3>Whole Figure</h3><p>Use the button to the right of Reset view. Drag anywhere to pan the figure. Scroll to zoom around the pointer or use + and − to zoom around the center. Reset restores the group placement. Press Esc to keep it and resume editing.</p>' +
  '<h3>Batch editing</h3><p>Show all, Hide all and Invert change visibility in the current view. Apply type and color to all copies only the selected style category to visible entries. Text positions and decimal places stay unchanged. Interaction details inherit main canvas colors when created.</p>' +
  '<p>MrRender v1.5.6 · NGL 2.4 · RCSB PDB 4HHB<br>Palette reference · Morandi Colour</p>'));
on('import', () => $('file').click());
async function readFile(file) {
  if (!file || exporting || loading) return;
  try {
    const source = await file.text();
    if (/\.mr$/i.test(file.name)) {
      const doc = JSON.parse(source);
      if (doc?.format !== 'MrRender' || ![1,2].includes(doc.version) || typeof doc.pdb !== 'string') throw Error();
      await importPDB(doc.pdb, doc.file, doc);
    } else if (/\.mrpreset$/i.test(file.name)) importPersonal(JSON.parse(source));
    else await importPDB(source, file.name);
  } catch {
    notify('Unable to read file. Check the file type and version.');
  }
}
for (const input of ['file','addFiles']) $(input).onchange = e => {
  openFiles([...e.target.files],input === 'addFiles');
  e.target.value = '';
};
on('append', () => $('addFiles').click());
$('model').onchange = e => switchModel(+e.target.value);
window.ondragover = (e) => {
  e.preventDefault();
  $('drop').textContent=e.shiftKey?'Add PDB files to this scene':'Open files · Hold Shift to add PDBs';
  if (!$('modal').open) $('drop').hidden = false;
};
window.ondragleave = (e) => {
  if (!e.relatedTarget) $('drop').hidden = true;
};
window.ondrop = (e) => {
  e.preventDefault();
  $('drop').hidden = true;
  if (!$('modal').open) openFiles([...e.dataTransfer.files], e.shiftKey);
};
on('undo', () => restore(undoStack, redoStack));
on('redo', () => restore(redoStack, undoStack));
$('tools').addEventListener('click',e=>{if(e.target.closest('#in,#out,#fit,#reset,#spin'))dirty=true;});
for (const id of ['rotate','pan','pick']) on(id,()=>{if(wholeMode)toggleWhole(false);toolMode(id);});
on('in', () => wholeMode?figureZoom(1.15):stage.viewerControls.zoom(0.13));
on('out', () => wholeMode?figureZoom(1/1.15):stage.viewerControls.zoom(-0.15));
on('fit', () => fit());
on('reset', () => wholeMode?resetFigure():fit(true));
on('spin', () => setSpin(!spinning));
on('projection', () => {
  dirty=true;
  const ortho = stage.viewer.camera === stage.viewer.perspectiveCamera;
  stage.setParameters({ cameraType: ortho ? 'orthographic' : 'perspective' });
  // The newly active camera may still have its pre-export world matrix until the next frame.
  stage.viewer.camera.updateMatrixWorld(true);
  $('projection').querySelector('span').textContent = ortho ? 'Orthographic' : 'Perspective';
});
function mobilePanel(name = '') {
  for (const id of ['left', 'inspector']) $(id).classList.toggle('show', id === name);
  document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.panel === name)));
}
mobilePanel();
desktop.addEventListener('change', () => mobilePanel());
for (const b of document.querySelectorAll('nav button')) {
  b.onclick = () => {
    const name = b.dataset.panel;
    mobilePanel(name && !$(name).classList.contains('show') ? name : '');
  };
}
for (const b of document.querySelectorAll('[data-toggle]')) {
  const id = b.dataset.toggle;
  b.setAttribute('aria-expanded', 'true');
  b.onclick = () => {
    if (!desktop.matches && id !== 'dock') return mobilePanel();
    const closed = document.body.classList.toggle('hide-' + id);
    document.querySelectorAll('[data-toggle="' + id + '"]').forEach(btn => btn.setAttribute('aria-expanded', String(!closed)));
    if (id === 'dock') {
      b.title = closed ? 'Show presets' : 'Hide presets';
      b.setAttribute('aria-label', b.title);
    }
    resize();
  };
}
on('focus', () => {
  mobilePanel();
  const active = document.body.classList.toggle('focus');
  $('focus').innerHTML = icon(active ? 'shrink' : 'expand');
  $('focus').title = active ? 'Exit focus (F)' : 'Focus (F)';
  resize();
});
window.onkeydown = (e) => {
  if ($('modal').open || !stage || !state || loading) return;
  if(wholeMode&&e.key==='Escape'){toggleWhole(false);return;}
  if (e.key==='Escape' && cancelMarquee()) return;
  if (e.key === 'Escape' && (modeTool === 'pick' || modeTool === 'move' || picked.size)) {
    cancelPick(); return;
  }
  if (!e.ctrlKey && !e.metaKey && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
  if (e.key === 'Escape' && !$('shades').hidden) return closeShades();
  if (e.key === 'Escape' && !desktop.matches) mobilePanel();
  const cmd = e.ctrlKey || e.metaKey,
    k = e.key.toLowerCase();
  const id = cmd
    ? { z: e.shiftKey ? 'redo' : 'undo', y: 'redo', o: 'import', s: 'project' }[k]
    : {
        s: 'pick', r: 'rotate',
        h: 'pan',
        f: 'focus',
        0: 'reset',
        escape: document.body.classList.contains('focus') ? 'focus' : null,
      }[k];
  if (id) {
    e.preventDefault();
    $(id).click();
  }
};
