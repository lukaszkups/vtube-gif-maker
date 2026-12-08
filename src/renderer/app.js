const state = {
  sprites: [],
  previewUrls: new Map(),
  rawUrls: new Map(),
  refreshing: false,
  sheetPath: null,
  editor: {
    spriteId: null,
    polygons: [],
    activePolygonIndex: -1,
    drag: null,
    fit: null,
    padding: 0,
    offsetX: 0,
    offsetY: 0,
    baseCrop: null,
    baseWidth: 0,
    baseHeight: 0,
    previewUrl: null,
    previewToken: 0,
  },
  animPreview: {
    spriteId: null,
    frames: [],
    index: 0,
    timer: null,
  },
};

const els = {
  open: document.getElementById('btn-open'),
  optClearShapes: document.getElementById('opt-clear-shapes'),
  optKeepGrid: document.getElementById('opt-keep-grid'),
  autoGrid: document.getElementById('btn-auto-grid'),
  applyGrid: document.getElementById('btn-apply-grid'),
  gridCols: document.getElementById('grid-cols'),
  gridRows: document.getElementById('grid-rows'),
  borderPx: document.getElementById('border-px'),
  borderPxVal: document.getElementById('border-px-val'),
  jaggedness: document.getElementById('jaggedness'),
  jaggednessVal: document.getElementById('jaggedness-val'),
  bodyFill: document.getElementById('body-fill'),
  bodyFillVal: document.getElementById('body-fill-val'),
  whiteThreshold: document.getElementById('white-threshold'),
  whiteThresholdVal: document.getElementById('white-threshold-val'),
  previewBg: document.getElementById('preview-bg'),
  refresh: document.getElementById('btn-refresh-previews'),
  selectAll: document.getElementById('btn-select-all'),
  selectNone: document.getElementById('btn-select-none'),
  exportStatic: document.getElementById('btn-export-static'),
  status: document.getElementById('status'),
  grid: document.getElementById('sprite-grid'),
  animFrameCount: document.getElementById('anim-frame-count'),
  delayMs: document.getElementById('delay-ms'),
  exportAnim: document.getElementById('btn-export-anim'),
  nodeModal: document.getElementById('node-modal'),
  nodeTitle: document.getElementById('node-modal-title'),
  nodeCanvas: document.getElementById('node-canvas'),
  nodeClose: document.getElementById('node-close'),
  nodeNewPoly: document.getElementById('node-new-poly'),
  nodeClosePoly: document.getElementById('node-close-poly'),
  nodeUndo: document.getElementById('node-undo'),
  nodeClear: document.getElementById('node-clear'),
  nodeSave: document.getElementById('node-save'),
  nodePadding: document.getElementById('node-padding'),
  nodeOffsetX: document.getElementById('node-offset-x'),
  nodeOffsetY: document.getElementById('node-offset-y'),
  nodeNudgeUp: document.getElementById('node-nudge-up'),
  nodeNudgeLeft: document.getElementById('node-nudge-left'),
  nodeNudgeRight: document.getElementById('node-nudge-right'),
  nodeNudgeDown: document.getElementById('node-nudge-down'),
  nodeZoomIn: document.getElementById('node-zoom-in'),
  nodeZoomOut: document.getElementById('node-zoom-out'),
  nodeZoomReset: document.getElementById('node-zoom-reset'),
  nodeZoomVal: document.getElementById('node-zoom-val'),
  animPreviewModal: document.getElementById('anim-preview-modal'),
  animPreviewTitle: document.getElementById('anim-preview-title'),
  animPreviewImage: document.getElementById('anim-preview-image'),
  animPreviewMeta: document.getElementById('anim-preview-meta'),
  animPreviewClose: document.getElementById('anim-preview-close'),
  animPreviewRegen: document.getElementById('anim-preview-regen'),
};

function setStatus(message, isError = false) {
  els.status.textContent = message;
  els.status.classList.toggle('error', isError);
}

function cutoutOptions() {
  return {
    borderPx: Number(els.borderPx.value),
    jaggedness: Number(els.jaggedness.value) / 100,
    bodyFillStrength: Number(els.bodyFill.value),
    whiteThreshold: Number(els.whiteThreshold.value),
    scaleBorder: false,
  };
}

function gridOptions(autoDetectGrid) {
  return {
    cols: Number(els.gridCols.value) || 1,
    rows: Number(els.gridRows.value) || 1,
    whiteThreshold: Number(els.whiteThreshold.value),
    autoDetectGrid,
  };
}

function rgbaToObjectUrl(base64, width, height) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const imageData = ctx.createImageData(width, height);
  imageData.data.set(bytes);
  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/png');
}

function revokePreview(id) {
  const url = state.previewUrls.get(id);
  if (url && url.startsWith('blob:')) URL.revokeObjectURL(url);
  state.previewUrls.delete(id);
}

function updateControlLabels() {
  els.borderPxVal.textContent = els.borderPx.value;
  els.jaggednessVal.textContent = (Number(els.jaggedness.value) / 100).toFixed(2);
  els.bodyFillVal.textContent = els.bodyFill.value;
  els.whiteThresholdVal.textContent = els.whiteThreshold.value;
}

function previewBgClass() {
  const v = els.previewBg.value;
  if (v === 'black') return 'bg-black';
  if (v === 'white') return 'bg-white';
  return '';
}

function stripGifExt(name) {
  return String(name || '').replace(/\.gif$/i, '');
}

function normalizeExportName(value, fallback = 'sprite') {
  const cleaned = stripGifExt(value)
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^\.+/, '')
    .slice(0, 80);
  return cleaned || stripGifExt(fallback) || 'sprite';
}

function renderSprites() {
  els.grid.innerHTML = '';
  const bgClass = previewBgClass();

  for (const sprite of state.sprites) {
    const card = document.createElement('article');
    card.className = `sprite-card${sprite.selected ? ' selected' : ''}`;

    const preview = document.createElement('img');
    preview.className = `sprite-preview ${bgClass}`.trim();
    preview.alt = sprite.name;
    preview.src = state.previewUrls.get(sprite.id) || state.rawUrls.get(sprite.id) || '';
    preview.title = 'Double-click to edit cutout mask';
    preview.addEventListener('dblclick', () => openNodeEditor(sprite.id));

    const meta = document.createElement('div');
    meta.className = 'sprite-meta';

    const fileRow = document.createElement('div');
    fileRow.className = 'filename-row';

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'filename-input';
    nameInput.placeholder = 'filename';
    nameInput.spellcheck = false;
    nameInput.value = stripGifExt(sprite.name || sprite.id);
    nameInput.title = 'Export filename (.gif is added automatically)';
    nameInput.addEventListener('change', () => {
      sprite.name = normalizeExportName(nameInput.value, sprite.id);
      nameInput.value = sprite.name;
    });
    nameInput.addEventListener('blur', () => {
      sprite.name = normalizeExportName(nameInput.value, sprite.id);
      nameInput.value = sprite.name;
    });

    const ext = document.createElement('span');
    ext.className = 'filename-ext';
    ext.textContent = '.gif';

    fileRow.append(nameInput, ext);

    const row = document.createElement('div');
    row.className = 'row';

    const selectLabel = document.createElement('label');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = sprite.selected;
    checkbox.addEventListener('change', () => {
      sprite.selected = checkbox.checked;
      card.classList.toggle('selected', sprite.selected);
    });
    selectLabel.append(checkbox, document.createTextNode(' Export'));

    const size = document.createElement('span');
    const polyCount = (sprite.manualFillPolygons || []).length;
    size.textContent = polyCount ? `${sprite.width}×${sprite.height} • ${polyCount} mask` : `${sprite.width}×${sprite.height}`;

    const actions = document.createElement('div');
    actions.className = 'row-actions';
    const previewBtn = document.createElement('button');
    previewBtn.type = 'button';
    previewBtn.className = 'secondary';
    previewBtn.textContent = 'Preview anim';
    previewBtn.addEventListener('click', () => openAnimPreview(sprite.id));
    actions.append(previewBtn);

    row.append(selectLabel, size);
    meta.append(fileRow, row, actions);
    card.append(preview, meta);
    els.grid.append(card);
  }
}

async function refreshCutoutPreviews() {
  if (!state.sprites.length || state.refreshing) return;
  state.refreshing = true;
  setStatus('Rendering cut-out previews…');

  try {
    for (const sprite of state.sprites) {
      const result = await window.api.previewCutout({
        rgbaBase64: sprite.rgbaBase64,
        width: sprite.width,
        height: sprite.height,
        options: {
          ...cutoutOptions(),
          manualFillPolygons: sprite.manualFillPolygons || [],
        },
      });
      revokePreview(sprite.id);
      state.previewUrls.set(
        sprite.id,
        rgbaToObjectUrl(result.rgbaBase64, result.width, result.height)
      );
    }
    renderSprites();
    setStatus(`${state.sprites.length} sprite(s) ready.`);
  } catch (err) {
    console.error(err);
    setStatus(`Preview failed: ${err.message || err}`, true);
  } finally {
    state.refreshing = false;
  }
}

function clearAllSprites() {
  for (const id of state.previewUrls.keys()) revokePreview(id);
  state.previewUrls.clear();
  state.rawUrls.clear();
  state.sprites = [];
}

function replaceSprites(sprites, { clearShapes = false } = {}) {
  const previous = state.sprites.slice();
  clearAllSprites();
  state.sprites = sprites.map((sprite, index) => {
    const prev = previous[index];
    const defaultName = `sprite-${index + 1}`;
    return {
      ...sprite,
      id: defaultName,
      name: normalizeExportName(prev?.name || sprite.name || defaultName, defaultName),
      selected: prev ? Boolean(prev.selected) : true,
      manualFillPolygons: clearShapes
        ? []
        : clonePolygons(prev?.manualFillPolygons || []),
      crop: sprite.crop
        ? { ...sprite.crop }
        : { x0: 0, y0: 0, width: sprite.width, height: sprite.height },
    };
  });

  for (const sprite of state.sprites) {
    state.rawUrls.set(
      sprite.id,
      rgbaToObjectUrl(sprite.rgbaBase64, sprite.width, sprite.height)
    );
  }
}

async function rebuildFromSheet(autoDetectGrid, { clearShapes = false } = {}) {
  if (!state.sheetPath) {
    setStatus('Open a sprite sheet first.', true);
    return;
  }

  setStatus(autoDetectGrid ? 'Auto-detecting grid…' : 'Applying grid…');
  try {
    const result = await window.api.extractFromSheet(state.sheetPath, gridOptions(autoDetectGrid));
    if (autoDetectGrid) {
      els.gridCols.value = result.cols;
      els.gridRows.value = result.rows;
    }
    replaceSprites(result.sprites, { clearShapes });
    renderSprites();
    await refreshCutoutPreviews();
  } catch (err) {
    console.error(err);
    setStatus(`Grid extraction failed: ${err.message || err}`, true);
  }
}

async function openSheet() {
  const filePath = await window.api.openImage();
  if (!filePath) return;
  state.sheetPath = filePath;
  const keepGrid = Boolean(els.optKeepGrid.checked);
  const clearShapes = Boolean(els.optClearShapes.checked);
  await rebuildFromSheet(!keepGrid, { clearShapes });
}

async function exportStatic() {
  const selected = state.sprites.filter((s) => s.selected);
  if (!selected.length) {
    setStatus('Select at least one sprite to export.', true);
    return;
  }

  const folderPath = await window.api.chooseFolder();
  if (!folderPath) return;

  setStatus(`Exporting ${selected.length} GIF(s)…`);
  try {
    const written = await window.api.exportStaticGifs({
      sprites: selected,
      folderPath,
      options: cutoutOptions(),
    });
    setStatus(`Saved ${written.length} GIF(s) to ${folderPath}`);
  } catch (err) {
    console.error(err);
    setStatus(`Export failed: ${err.message || err}`, true);
  }
}

async function exportAnimated() {
  const selected = state.sprites.filter((s) => s.selected);
  if (!selected.length) {
    setStatus('Select at least one sprite to export.', true);
    return;
  }

  const folderPath = await window.api.chooseFolder();
  if (!folderPath) return;

  const frameCount = Math.max(2, Math.min(60, Number(els.animFrameCount.value) || 6));
  setStatus(`Exporting ${selected.length} animated GIF(s) with ${frameCount} cutout frames…`);
  try {
    const written = await window.api.exportAnimatedGifs({
      sprites: selected,
      folderPath,
      frameCount,
      delayMs: Number(els.delayMs.value) || 120,
      options: cutoutOptions(),
    });
    setStatus(`Saved ${written.length} animated GIF(s) to ${folderPath}`);
  } catch (err) {
    console.error(err);
    setStatus(`Animated export failed: ${err.message || err}`, true);
  }
}

function stopAnimPreview() {
  if (state.animPreview.timer) {
    clearInterval(state.animPreview.timer);
    state.animPreview.timer = null;
  }
}

function closeAnimPreview() {
  stopAnimPreview();
  state.animPreview.spriteId = null;
  state.animPreview.frames = [];
  state.animPreview.index = 0;
  els.animPreviewModal.classList.add('hidden');
}

function showAnimPreviewFrame() {
  const frames = state.animPreview.frames;
  if (!frames.length) return;
  const frame = frames[state.animPreview.index];
  if (!frame.previewUrl) {
    frame.previewUrl = rgbaToObjectUrl(frame.rgbaBase64, frame.width, frame.height);
  }
  els.animPreviewImage.src = frame.previewUrl;
  els.animPreviewMeta.textContent = `Frame ${state.animPreview.index + 1} / ${frames.length}`;
}

async function openAnimPreview(spriteId) {
  const sprite = state.sprites.find((s) => s.id === spriteId);
  if (!sprite) return;

  stopAnimPreview();
  state.animPreview.spriteId = spriteId;
  state.animPreview.frames = [];
  state.animPreview.index = 0;
  els.animPreviewTitle.textContent = `Cutout preview - ${sprite.name}`;
  els.animPreviewMeta.textContent = 'Generating frames…';
  els.animPreviewImage.removeAttribute('src');
  els.animPreviewModal.classList.remove('hidden');

  try {
    const frameCount = Math.max(2, Math.min(60, Number(els.animFrameCount.value) || 6));
    const frames = await window.api.previewCutoutFrames({
      rgbaBase64: sprite.rgbaBase64,
      width: sprite.width,
      height: sprite.height,
      frameCount,
      options: {
        ...cutoutOptions(),
        manualFillPolygons: sprite.manualFillPolygons || [],
      },
    });
    state.animPreview.frames = frames;
    state.animPreview.index = 0;
    showAnimPreviewFrame();

    const delay = Math.max(40, Number(els.delayMs.value) || 120);
    state.animPreview.timer = setInterval(() => {
      if (!state.animPreview.frames.length) return;
      state.animPreview.index =
        (state.animPreview.index + 1) % state.animPreview.frames.length;
      showAnimPreviewFrame();
    }, delay);
  } catch (err) {
    console.error(err);
    els.animPreviewMeta.textContent = `Preview failed: ${err.message || err}`;
  }
}

function syncOffsetInputsFromEditor() {
  els.nodePadding.value = String(state.editor.padding);
  els.nodeOffsetX.value = String(state.editor.offsetX);
  els.nodeOffsetY.value = String(state.editor.offsetY);
}

function readOffsetInputsToEditor() {
  state.editor.padding = Math.max(0, Math.min(200, Number(els.nodePadding.value) || 0));
  state.editor.offsetX = Math.max(-200, Math.min(200, Number(els.nodeOffsetX.value) || 0));
  state.editor.offsetY = Math.max(-200, Math.min(200, Number(els.nodeOffsetY.value) || 0));
  syncOffsetInputsFromEditor();
}

const EDITOR_PAD_STEP = 8;

function editorCanvasSize() {
  const pad = state.editor.padding;
  return {
    width: state.editor.baseWidth + pad * 2,
    height: state.editor.baseHeight + pad * 2,
  };
}

function syncZoomLabel() {
  const { width, height } = editorCanvasSize();
  const pad = state.editor.padding;
  els.nodeZoomVal.textContent = pad > 0 ? `${width}×${height} (+${pad})` : `${width}×${height}`;
}

function remapPolygonsForPadding(oldPad, newPad) {
  if (oldPad === newPad) return;
  const baseW = state.editor.baseWidth;
  const baseH = state.editor.baseHeight;
  const oldW = baseW + oldPad * 2;
  const oldH = baseH + oldPad * 2;
  const newW = baseW + newPad * 2;
  const newH = baseH + newPad * 2;
  if (oldW <= 0 || oldH <= 0 || newW <= 0 || newH <= 0) return;

  for (const poly of state.editor.polygons) {
    for (const p of poly.points) {
      const x = p.x * oldW - oldPad + newPad;
      const y = p.y * oldH - oldPad + newPad;
      p.x = clamp01(x / newW);
      p.y = clamp01(y / newH);
    }
  }
}

function setEditorPadding(nextPad, { syncInput = true } = {}) {
  const oldPad = state.editor.padding;
  const pad = Math.max(0, Math.min(200, Math.round(Number(nextPad) || 0)));
  remapPolygonsForPadding(oldPad, pad);
  state.editor.padding = pad;
  if (syncInput) els.nodePadding.value = String(pad);
  syncZoomLabel();
  refreshEditorSheetPreview();
}

function nudgeEditorPadding(delta) {
  setEditorPadding(state.editor.padding + delta);
}

function openNodeEditor(spriteId) {
  const sprite = state.sprites.find((s) => s.id === spriteId);
  if (!sprite) return;
  state.editor.spriteId = spriteId;
  state.editor.polygons = wrapPolygons(sprite.manualFillPolygons || []);
  state.editor.activePolygonIndex = state.editor.polygons.length ? state.editor.polygons.length - 1 : -1;
  state.editor.drag = null;
  state.editor.padding = 0;
  state.editor.offsetX = 0;
  state.editor.offsetY = 0;
  state.editor.baseWidth = sprite.width;
  state.editor.baseHeight = sprite.height;
  state.editor.baseCrop = sprite.crop
    ? { ...sprite.crop }
    : { x0: 0, y0: 0, width: sprite.width, height: sprite.height };
  state.editor.previewUrl = state.rawUrls.get(sprite.id) || null;
  syncOffsetInputsFromEditor();
  syncZoomLabel();
  els.nodeTitle.textContent = `Cutout editor - ${sprite.name}`;
  els.nodeModal.classList.remove('hidden');
  drawNodeEditor();
  refreshEditorSheetPreview();
}

function closeNodeEditor() {
  els.nodeModal.classList.add('hidden');
  state.editor.spriteId = null;
  state.editor.polygons = [];
  state.editor.activePolygonIndex = -1;
  state.editor.drag = null;
  state.editor.fit = null;
  state.editor.padding = 0;
  state.editor.offsetX = 0;
  state.editor.offsetY = 0;
  state.editor.baseCrop = null;
  state.editor.baseWidth = 0;
  state.editor.baseHeight = 0;
  state.editor.previewUrl = null;
  state.editor.previewToken += 1;
  syncZoomLabel();
}

function wrapPolygons(polyList) {
  return polyList.map((poly) => ({ points: poly.map((p) => ({ x: p.x, y: p.y })), closed: true }));
}

function clonePolygons(polyList) {
  return polyList.map((poly) => poly.map((p) => ({ x: p.x, y: p.y })));
}

async function refreshEditorSheetPreview() {
  const sprite = state.sprites.find((s) => s.id === state.editor.spriteId);
  if (!sprite || !state.editor.baseCrop || !sprite.sourcePath) {
    drawNodeEditor();
    return;
  }

  const token = ++state.editor.previewToken;
  readOffsetInputsToEditor();

  try {
    const preview = await window.api.recropFromSheet({
      sourcePath: sprite.sourcePath,
      crop: state.editor.baseCrop,
      padding: state.editor.padding,
      offsetX: state.editor.offsetX,
      offsetY: state.editor.offsetY,
    });
    if (token !== state.editor.previewToken) return;
    state.editor.previewUrl = rgbaToObjectUrl(
      preview.rgbaBase64,
      preview.width,
      preview.height
    );
    drawNodeEditor();
  } catch (err) {
    console.error(err);
    setStatus(`Sheet preview failed: ${err.message || err}`, true);
  }
}

async function saveNodeEditor() {
  const sprite = state.sprites.find((s) => s.id === state.editor.spriteId);
  if (!sprite) return;

  readOffsetInputsToEditor();
  const clean = state.editor.polygons
    .filter((poly) => poly.closed && poly.points.length >= 3)
    .map((poly) => poly.points.map((p) => ({ x: clamp01(p.x), y: clamp01(p.y) })));

  try {
    if (
      sprite.sourcePath &&
      state.editor.baseCrop &&
      (state.editor.padding !== 0 || state.editor.offsetX !== 0 || state.editor.offsetY !== 0)
    ) {
      const baked = await window.api.recropFromSheet({
        sourcePath: sprite.sourcePath,
        crop: state.editor.baseCrop,
        padding: state.editor.padding,
        offsetX: state.editor.offsetX,
        offsetY: state.editor.offsetY,
      });
      sprite.rgbaBase64 = baked.rgbaBase64;
      sprite.width = baked.width;
      sprite.height = baked.height;
      sprite.crop = baked.crop;
      state.rawUrls.set(
        sprite.id,
        rgbaToObjectUrl(sprite.rgbaBase64, sprite.width, sprite.height)
      );
    }

    sprite.manualFillPolygons = clean;
    closeNodeEditor();
    await refreshCutoutPreviews();
  } catch (err) {
    console.error(err);
    setStatus(`Save cutout failed: ${err.message || err}`, true);
  }
}

function drawNodeEditor() {
  const sprite = state.sprites.find((s) => s.id === state.editor.spriteId);
  if (!sprite) return;
  const canvas = els.nodeCanvas;
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.max(320, Math.round(rect.width));
  canvas.height = Math.max(320, Math.round(rect.height));
  const ctx = canvas.getContext('2d');

  const previewUrl = state.editor.previewUrl || state.rawUrls.get(sprite.id);
  if (!previewUrl) return;

  const img = new Image();
  img.onload = () => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const virtual = editorCanvasSize();
    const scale = Math.min(canvas.width / virtual.width, canvas.height / virtual.height);
    const drawW = virtual.width * scale;
    const drawH = virtual.height * scale;
    const ox = (canvas.width - drawW) / 2;
    const oy = (canvas.height - drawH) / 2;
    state.editor.fit = {
      ox,
      oy,
      drawW,
      drawH,
      virtualW: virtual.width,
      virtualH: virtual.height,
    };

    ctx.fillStyle = '#fff';
    ctx.fillRect(ox, oy, drawW, drawH);
    // Full recrop from the original sheet (includes neighboring missing pose pixels).
    ctx.drawImage(img, ox, oy, drawW, drawH);

    ctx.strokeStyle = '#3d8bfd';
    ctx.lineWidth = 1;
    ctx.strokeRect(ox + 0.5, oy + 0.5, drawW - 1, drawH - 1);

    for (let i = 0; i < state.editor.polygons.length; i += 1) {
      const poly = state.editor.polygons[i];
      drawPolygon(ctx, poly, i === state.editor.activePolygonIndex);
    }

    ctx.fillStyle = '#d7e4ff';
    ctx.font = '13px sans-serif';
    ctx.fillText(
      'Zoom expands/shrinks crop on all sides. Draw cutout, then Save.',
      12,
      20
    );
  };
  img.src = previewUrl;
}

function drawPolygon(ctx, poly, active) {
  if (!state.editor.fit || !poly.points.length) return;
  const { ox, oy, drawW, drawH } = state.editor.fit;
  ctx.strokeStyle = active ? '#53a3ff' : '#8d95aa';
  ctx.lineWidth = active ? 2.5 : 1.5;
  ctx.beginPath();
  for (let i = 0; i < poly.points.length; i += 1) {
    const p = poly.points[i];
    const x = ox + p.x * drawW;
    const y = oy + p.y * drawH;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  if (poly.closed && poly.points.length >= 3) ctx.closePath();
  ctx.stroke();

  if (poly.closed && poly.points.length >= 3) {
    ctx.fillStyle = active ? 'rgba(83, 163, 255, 0.2)' : 'rgba(141, 149, 170, 0.15)';
    ctx.fill();
  }

  for (const p of poly.points) {
    const x = ox + p.x * drawW;
    const y = oy + p.y * drawH;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0d1118';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function canvasToNorm(clientX, clientY) {
  const rect = els.nodeCanvas.getBoundingClientRect();
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  const fit = state.editor.fit;
  if (!fit) return null;
  const nx = (x - fit.ox) / fit.drawW;
  const ny = (y - fit.oy) / fit.drawH;
  if (nx < 0 || ny < 0 || nx > 1 || ny > 1) return null;
  return { x: clamp01(nx), y: clamp01(ny) };
}

function findNearbyPoint(nx, ny) {
  const fit = state.editor.fit;
  if (!fit) return null;
  const pxTol = 10;
  const tolX = pxTol / fit.drawW;
  const tolY = pxTol / fit.drawH;
  for (let pi = 0; pi < state.editor.polygons.length; pi += 1) {
    const poly = state.editor.polygons[pi];
    for (let i = 0; i < poly.points.length; i += 1) {
      const p = poly.points[i];
      if (Math.abs(p.x - nx) <= tolX && Math.abs(p.y - ny) <= tolY) {
        return { polygonIndex: pi, pointIndex: i };
      }
    }
  }
  return null;
}

function ensureActivePolygon() {
  const idx = state.editor.activePolygonIndex;
  if (idx >= 0 && idx < state.editor.polygons.length && !state.editor.polygons[idx].closed) {
    return state.editor.polygons[idx];
  }
  const poly = { points: [], closed: false };
  state.editor.polygons.push(poly);
  state.editor.activePolygonIndex = state.editor.polygons.length - 1;
  return poly;
}

function handleCanvasDown(ev) {
  const pos = canvasToNorm(ev.clientX, ev.clientY);
  if (!pos) return;
  const near = findNearbyPoint(pos.x, pos.y);
  if (near) {
    state.editor.activePolygonIndex = near.polygonIndex;
    state.editor.drag = near;
    drawNodeEditor();
    return;
  }

  const poly = ensureActivePolygon();
  poly.points.push(pos);
  drawNodeEditor();
}

function handleCanvasMove(ev) {
  if (!state.editor.drag) return;
  const pos = canvasToNorm(ev.clientX, ev.clientY);
  if (!pos) return;
  const { polygonIndex, pointIndex } = state.editor.drag;
  const poly = state.editor.polygons[polygonIndex];
  if (!poly || !poly.points[pointIndex]) return;
  poly.points[pointIndex] = pos;
  drawNodeEditor();
}

function handleCanvasUp() {
  state.editor.drag = null;
}

function newPolygon() {
  state.editor.polygons.push({ points: [], closed: false });
  state.editor.activePolygonIndex = state.editor.polygons.length - 1;
  drawNodeEditor();
}

function closeActivePolygon() {
  const idx = state.editor.activePolygonIndex;
  if (idx < 0) return;
  const poly = state.editor.polygons[idx];
  if (!poly || poly.points.length < 3) return;
  poly.closed = true;
  drawNodeEditor();
}

function undoPoint() {
  const idx = state.editor.activePolygonIndex;
  if (idx < 0) return;
  const poly = state.editor.polygons[idx];
  if (!poly) return;
  poly.points.pop();
  if (!poly.points.length) {
    state.editor.polygons.splice(idx, 1);
    state.editor.activePolygonIndex = state.editor.polygons.length - 1;
  }
  drawNodeEditor();
}

function clearPolygons() {
  state.editor.polygons = [];
  state.editor.activePolygonIndex = -1;
  drawNodeEditor();
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

els.open.addEventListener('click', openSheet);
els.autoGrid.addEventListener('click', () => rebuildFromSheet(true));
els.applyGrid.addEventListener('click', () => rebuildFromSheet(false));
els.refresh.addEventListener('click', refreshCutoutPreviews);
els.exportStatic.addEventListener('click', exportStatic);
els.exportAnim.addEventListener('click', exportAnimated);

els.selectAll.addEventListener('click', () => {
  state.sprites.forEach((s) => {
    s.selected = true;
  });
  renderSprites();
});

els.selectNone.addEventListener('click', () => {
  state.sprites.forEach((s) => {
    s.selected = false;
  });
  renderSprites();
});

els.previewBg.addEventListener('change', () => {
  renderSprites();
});

els.animPreviewClose.addEventListener('click', closeAnimPreview);
els.animPreviewRegen.addEventListener('click', () => {
  if (state.animPreview.spriteId) openAnimPreview(state.animPreview.spriteId);
});
els.animPreviewModal.addEventListener('click', (ev) => {
  if (ev.target === els.animPreviewModal) closeAnimPreview();
});

function nudgeOffset(dx, dy) {
  readOffsetInputsToEditor();
  state.editor.offsetX = Math.max(-200, Math.min(200, state.editor.offsetX + dx));
  state.editor.offsetY = Math.max(-200, Math.min(200, state.editor.offsetY + dy));
  syncOffsetInputsFromEditor();
  refreshEditorSheetPreview();
}

els.nodeClose.addEventListener('click', closeNodeEditor);
els.nodeSave.addEventListener('click', () => {
  saveNodeEditor();
});
els.nodeNewPoly.addEventListener('click', newPolygon);
els.nodeClosePoly.addEventListener('click', closeActivePolygon);
els.nodeUndo.addEventListener('click', undoPoint);
els.nodeClear.addEventListener('click', clearPolygons);
els.nodePadding.addEventListener('change', () => {
  setEditorPadding(els.nodePadding.value, { syncInput: false });
});
for (const el of [els.nodeOffsetX, els.nodeOffsetY]) {
  el.addEventListener('change', () => {
    readOffsetInputsToEditor();
    refreshEditorSheetPreview();
  });
  el.addEventListener('input', () => {
    readOffsetInputsToEditor();
    refreshEditorSheetPreview();
  });
}
els.nodeNudgeUp.addEventListener('click', () => nudgeOffset(0, -4));
els.nodeNudgeDown.addEventListener('click', () => nudgeOffset(0, 4));
els.nodeNudgeLeft.addEventListener('click', () => nudgeOffset(-4, 0));
els.nodeNudgeRight.addEventListener('click', () => nudgeOffset(4, 0));
els.nodeCanvas.addEventListener('mousedown', handleCanvasDown);
els.nodeCanvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
els.nodeCanvas.addEventListener(
  'wheel',
  (ev) => {
    if (els.nodeModal.classList.contains('hidden')) return;
    ev.preventDefault();
    // Wheel up = zoom in = shrink crop; wheel down = expand crop on all sides.
    nudgeEditorPadding(ev.deltaY < 0 ? -EDITOR_PAD_STEP : EDITOR_PAD_STEP);
  },
  { passive: false }
);
els.nodeZoomIn.addEventListener('click', () => nudgeEditorPadding(-EDITOR_PAD_STEP));
els.nodeZoomOut.addEventListener('click', () => nudgeEditorPadding(EDITOR_PAD_STEP));
els.nodeZoomReset.addEventListener('click', () => setEditorPadding(0));
window.addEventListener('mousemove', handleCanvasMove);
window.addEventListener('mouseup', handleCanvasUp);
els.nodeModal.addEventListener('click', (ev) => {
  if (ev.target === els.nodeModal) closeNodeEditor();
});

for (const el of [els.borderPx, els.jaggedness, els.bodyFill, els.whiteThreshold]) {
  el.addEventListener('input', updateControlLabels);
}

updateControlLabels();
