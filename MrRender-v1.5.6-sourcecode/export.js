'use strict';
let beforeExport,
  outputWidth = 4096,
  outputHeight = 3072,
  outputRatio = '4:3',
  alpha = true, framingScale = 100, antialias = true;
const ratios = ['1:1', '4:3', '3:2', '16:9', '3:4', '2:3', '9:16', 'Custom'];
function ratioValue() {
  const [w, h] = outputRatio.split(':').map(Number);
  return w / h;
}
function updateCrop() {
  if (!beforeExport || exporting) return;
  const v = stage.viewer,
    w = $('pw').valueAsNumber,
    h = $('ph').valueAsNumber;
  const valid = Number.isInteger(w) && Number.isInteger(h) && w >= 64 && h >= 64 && w <= 8192 && h <= 8192;
  $('save').disabled = !valid;
  $('exportHint').textContent = !valid
    ? 'Enter whole numbers from 64 to 8192 pixels.'
    : w * h > 36000000
      ? 'Large images use more memory. Reduce the size if rendering slows.'
      : 'Only the area inside the blue frame is rendered.';
  if (!valid) return;
  outputWidth = w;
  outputHeight = h;
  const scale = 0.93 * Math.min(v.width / w, v.height / h);
  const fw = w * scale,
    fh = h * scale,
    box = $('crop');
  Object.assign(box.style, {
    width: fw + 'px',
    height: fh + 'px',
    left: (v.width - fw) / 2 + 'px',
    top: (v.height - fh) / 2 + 'px',
  });
  box.firstElementChild.textContent = w + ' × ' + h;
  framingScale = +$('fill').value;
  const fill = framingScale / 100;
  $('fill').nextElementSibling.textContent = Math.round(fill * 100) + '%';
  $('fill').style.setProperty('--v', ((fill - 0.5) / 1.5) * 100 + '%');
  // Preserve the apparent scale relative to the shorter side of the frame.
  const d = (beforeExport.distance * beforeExport.aspect * v.height) / Math.min(fw, fh) / fill;
  // Perspective zoom must keep the camera-to-object distance (and thus depth) fixed.
  const fixed=figure.aspect!==null&&v.camera===v.perspectiveCamera;
  stage.viewerControls.distance(fixed?beforeExport.distance:d);
  beforeExport.targetDistance = fixed?beforeExport.distance:(d * fh) / v.height;
  beforeExport.fh = fh;
  beforeExport.cx=v.width/2;
  beforeExport.cy=v.height/2;
  v.camera.updateProjectionMatrix();
  $('scene').classList.toggle('transparent', $('alpha').checked);
  refreshPreview();
}
function openExport() {
  if (!component || loading) return;
  if (!(workView===mainView?objects:mainView.objects).some(o=>o.visible && o.data.layers.some(hasVisibleRep))) return notify('Show a representation first.');
  const editing=workView;
  chooseView(mainView);
  setSpin(false);
  beforeExport = {
    editing,
    distance: stage.viewerControls.getCameraDistance(),
    aspect: Math.min(1, stage.viewer.width / stage.viewer.height),
  };
  document.body.classList.add('framing');
  modal(
    'Export image',
    '<label class="line">Aspect ratio<select id="ratio">' +
      ratios
        .map((r) => '<option>' + r + '</option>')
        .join('') +
      '</select></label>' +
      '<div id="resolution">' +
      [1024, 2048, 4096, 8192]
        .map((w) => '<button data-px="' + w + '">' + w / 1024 + 'K</button>')
        .join('') +
      '</div>' +
      '<p>Width × height (px)</p><div id="dimensions"><input id="pw" type="number" aria-label="Width" value="' +
      outputWidth +
      '">×<input id="ph" type="number" aria-label="Height" value="' +
      outputHeight +
      '"></div>' +
      slider('fill', 'Frame zoom', 50, 200) +
      '<label class="line">Transparent background<input id="alpha" type="checkbox"></label><label class="line">Antialiasing<input id="aa" type="checkbox" checked></label><label class="line">Measurements<input id="includeNotes" type="checkbox"></label><label class="line">Labels<input id="includeLabels" type="checkbox"></label><label class="line">Detail views<input id="includeDetails" type="checkbox"></label><p id="exportHint"></p><button id="save" class="primary">' +
      icon('download') +
      'Render and save PNG</button>',
    'export',
  );
  $('includeNotes').checked=exportNotes;
  $('includeNotes').parentElement.hidden=!measurements.length&&!insets.some(d=>d.measurements.length);
  $('includeNotes').onchange=e=>{exportNotes=e.target.checked;refreshPreview();};
  $('includeLabels').checked=exportLabels;
  $('includeLabels').parentElement.hidden=!labels.length&&!insets.some(d=>d.labels.length);
  $('includeLabels').onchange=e=>{exportLabels=e.target.checked;refreshPreview();};
  $('includeDetails').checked=exportDetails;
  $('includeDetails').parentElement.hidden=!insets.length;
  $('includeDetails').onchange=e=>{exportDetails=e.target.checked;refreshPreview();};
  $('alpha').checked = alpha;
  $('fill').value = framingScale;
  $('aa').checked = antialias;
  $('aa').onchange = () => { antialias = $('aa').checked; };
  $('ratio').value = outputRatio;
  function adjust(key) {
    const ratio = ratioValue();
    if (ratio) {
      if (key === 'ph') $('pw').value = Math.round($('ph').valueAsNumber * ratio);
      else $('ph').value = Math.round($('pw').valueAsNumber / ratio);
    }
    updateCrop();
  }
  for (const key of ['pw', 'ph']) $(key).oninput = () => adjust(key);
  $('ratio').onchange = (e) => {
    outputRatio = e.target.value;
    const r = ratioValue(),
      size = Math.max(outputWidth, outputHeight);
    if (r) {
      $('pw').value = Math.round(size * Math.min(1, r));
      $('ph').value = Math.round(size / Math.max(1, r));
    }
    updateCrop();
  };
  on('resolution', (e) => {
    const size = Number(e.target.dataset.px);
    if (!size) return;
    const r = ratioValue() || outputWidth / outputHeight;
    $('pw').value = Math.round(size * Math.min(1, r));
    $('ph').value = Math.round(size / Math.max(1, r));
    updateCrop();
  });
  $('alpha').onchange = () => {
    alpha = $('alpha').checked;
    updateCrop();
  };
  $('fill').oninput = updateCrop;
  on('save', saveImage);
  $('crop').hidden = false;
  resize();
}
$('modal').oncancel = (e) => {
  if (exporting) e.preventDefault();
};
$('modal').onclose = () => {
  if (!beforeExport) return;
  $('crop').hidden = true;
  document.body.classList.remove('framing');
  // Measure the restored viewport before re-enabling automatic camera adjustment.
  resize();
  const aspect = Math.min(1, stage.viewer.width / stage.viewer.height);
  stage.viewerControls.distance(beforeExport.distance * (beforeExport.aspect / aspect));
  const {editing}=beforeExport;
  beforeExport = null;
  setLighting();refreshFigure();
  for(const d of insets)withView(d,drawNotes);
  chooseView(editing);
};
async function saveImage() {
  if (exporting || $('save').disabled) return;
  const v = stage.viewer,
    ctrl = stage.viewerControls,
    oldDistance = ctrl.getCameraDistance();
  const aa = $('aa').checked,
    transparent = $('alpha').checked,
    w = outputWidth,
    h = outputHeight;
  exporting = true;
  const fields = $('modal').querySelectorAll('input,select,button');
  fields.forEach((el) => (el.disabled = true));
  $('save').textContent = 'Preparing render…';
  const dots = [];
  try {
    await new Promise((resolve) => stage.tasks.onZeroOnce(resolve));
    if (v.renderer.getContext().isContextLost()) throw Error('WebGL context lost');
    // Keep individual GPU render targets small. Only the final canvas is full size.
    let factor = Math.max(1, Math.ceil((Math.max(w, h) * devicePixelRatio) / 1500));
    // Common dimensions including 4K and 8K divide evenly into a power-of-two tile grid.
    const aligned = 2 ** Math.ceil(Math.log2(factor));
    if (w % aligned === 0 && h % aligned === 0) factor = aligned;
    const tw = Math.ceil(w / factor),
      th = Math.ceil(h / factor);
    const overlay=hasForegroundPaths()||exportNotes&&measurements.some(m=>m.visible)||exportLabels&&labels.some(l=>l.visible);
    const figures=exportDetails&&insets.some(d=>d.layout.visible);
    await new Promise(resolve=>requestAnimationFrame(resolve));
    const project=overlay?projection():null;
    const boxes=figures?figureRects(w,h):[];
    for (const o of objects) for (const r of o.cache.values())
      if (r.params.pointSize) {
        dots.push(r);
        r.rep.setParameters({ pointSize: (r.params.pointSize * figureScale() * th) / beforeExport.fh });
      }
    $('viewport').style.visibility = 'hidden';
    renderingTiles=true;
    v.setSize(tw, th);
    ctrl.distance(beforeExport.targetDistance);
    const blob = await stage.makeImage({
      factor,
      antialias: aa,
      transparent,
      trim: false,
      onProgress: (k, n) => {
        $('save').textContent = 'Rendering ' + Math.min(99, Math.round((k / n) * 100)) + '%';
      },
    });
    let png = blob;
    if (state.outline.mode!=='off' || overlay || figures || tw * factor !== w || th * factor !== h) {
      const bmp = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, 0, 0, w, h);
      bmp.close();
      paintOutline(ctx,mainView,{x:0,y:0,w,h},factor);
      if(overlay) composeNotes(ctx,project,w,h);
      if(figures) await renderDetails(ctx,boxes,w,h,aa);
      png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    }
    if (!png || !png.size || v.renderer.getContext().isContextLost()) throw Error('Export failed');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(png);
    a.download = fileName.replace(/\.[^.]+$/, '') + '_' + w + 'x' + h + '.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    $('modal').close();
    notify('Rendered ' + w + ' × ' + h + ' PNG');
  } catch (error) {
    console.error(error);
    $('exportHint').textContent = 'Try a smaller size or turn off antialiasing.';
  } finally {
    renderingTiles=false;
    for (const r of dots) r.rep.setParameters({ pointSize: r.params.pointSize*figureScale() });
    v.camera.view = null;
    v.renderer.setClearAlpha(0);
    exporting = false;
    resize();
    ctrl.distance(oldDistance);
    v.camera.updateProjectionMatrix();
    v.requestRender();
    $('viewport').style.visibility = '';
    fields.forEach((el) => (el.disabled = false));
    $('save').textContent = 'Render and save PNG';
  }
}
on('export', openExport);
try {
  initStage();
} catch (e) {
  $('busy').hidden = false;
  $('busy').textContent = e.message;
  console.error(e);
}
