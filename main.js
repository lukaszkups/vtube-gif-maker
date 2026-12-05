const { app, BrowserWindow, ipcMain, dialog, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { applyCutout } = require('./src/lib/cutout');
const { encodeStaticGif, encodeAnimatedGif } = require('./src/lib/exportGif');

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 640,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'src', 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('dialog:openImage', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Open sprite sheet image',
    properties: ['openFile'],
    filters: [
      { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] },
    ],
  });
  if (result.canceled || !result.filePaths[0]) return null;
  return result.filePaths[0];
});

ipcMain.handle('dialog:chooseFolder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose export folder',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || !result.filePaths[0]) return null;
  return result.filePaths[0];
});

ipcMain.handle('dialog:saveGif', async (_event, defaultName = 'animation.gif') => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Save GIF',
    defaultPath: defaultName,
    filters: [{ name: 'GIF', extensions: ['gif'] }],
  });
  if (result.canceled || !result.filePath) return null;
  return result.filePath;
});

ipcMain.handle('sprites:extractFromSheet', async (_event, payload) => {
  const { filePath, options = {} } = payload;
  const image = nativeImage.createFromPath(filePath);
  if (image.isEmpty()) {
    throw new Error(`Failed to load image: ${filePath}`);
  }
  const { width, height } = image.getSize();
  const bgra = image.toBitmap();
  const rgba = bgraToRgba(bgra);

  const whiteThreshold = options.whiteThreshold ?? 250;
  let cols = Math.max(1, Number(options.cols) || 1);
  let rows = Math.max(1, Number(options.rows) || 1);

  if (options.autoDetectGrid) {
    const inferred = inferGridFromMask(rgba, width, height, whiteThreshold);
    cols = inferred.cols;
    rows = inferred.rows;
  }

  const sprites = splitSheetByGrid(
    rgba,
    width,
    height,
    rows,
    cols,
    options.cellPadding ?? 2
  );
  const allSprites = sprites.map((sprite, index) => ({
    id: `sprite-${index + 1}`,
    name: `sprite-${index + 1}`,
    sourcePath: filePath,
    sourceName: path.basename(filePath),
    width: sprite.width,
    height: sprite.height,
    rgbaBase64: sprite.rgba.toString('base64'),
    selected: true,
  }));

  return { sprites: allSprites, cols, rows };
});

ipcMain.handle('sprites:bakeOffset', async (_event, payload) => {
  const { rgbaBase64, width, height, padding = 0, offsetX = 0, offsetY = 0 } = payload;
  const src = Buffer.from(rgbaBase64, 'base64');
  const pad = Math.max(0, Math.round(Number(padding) || 0));
  const ox = Math.round(Number(offsetX) || 0);
  const oy = Math.round(Number(offsetY) || 0);
  const outW = width + pad * 2;
  const outH = height + pad * 2;
  const out = Buffer.alloc(outW * outH * 4, 255);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = pad + ox + x;
      const dy = pad + oy + y;
      if (dx < 0 || dy < 0 || dx >= outW || dy >= outH) continue;
      const sp = (y * width + x) * 4;
      const dp = (dy * outW + dx) * 4;
      out[dp] = src[sp];
      out[dp + 1] = src[sp + 1];
      out[dp + 2] = src[sp + 2];
      out[dp + 3] = src[sp + 3];
    }
  }

  return {
    width: outW,
    height: outH,
    rgbaBase64: out.toString('base64'),
  };
});

ipcMain.handle('sprites:previewCutout', async (_event, payload) => {
  const { rgbaBase64, width, height, options } = payload;
  const rgba = Buffer.from(rgbaBase64, 'base64');
  const result = await applyCutout(rgba, width, height, options);
  return {
    width: result.width,
    height: result.height,
    rgbaBase64: result.rgba.toString('base64'),
  };
});

ipcMain.handle('sprites:previewCutoutFrames', async (_event, payload) => {
  const { rgbaBase64, width, height, options = {}, frameCount } = payload;
  const count = Math.max(2, Math.min(60, Number(frameCount) || 6));
  const rgba = Buffer.from(rgbaBase64, 'base64');
  const frames = [];
  const baseSeed = Math.floor(Math.random() * 1e9);

  for (let i = 0; i < count; i += 1) {
    const result = await applyCutout(rgba, width, height, {
      ...options,
      noiseSeed: (baseSeed + i * 9973) >>> 0,
    });
    frames.push({
      width: result.width,
      height: result.height,
      rgbaBase64: result.rgba.toString('base64'),
    });
  }

  return frames;
});

ipcMain.handle('export:staticGifs', async (_event, payload) => {
  const { sprites, folderPath, options } = payload;
  const written = [];

  for (const sprite of sprites) {
    const rgba = Buffer.from(sprite.rgbaBase64, 'base64');
    const cut = await applyCutout(rgba, sprite.width, sprite.height, {
      ...options,
      manualFillPolygons: sprite.manualFillPolygons || [],
    });
    const gif = encodeStaticGif(cut.rgba, cut.width, cut.height);
    const safeName = sanitizeFilename(sprite.name || 'sprite');
    const outPath = path.join(folderPath, `${safeName}.gif`);
    fs.writeFileSync(outPath, Buffer.from(gif));
    written.push(outPath);
  }

  return written;
});

ipcMain.handle('export:animatedGifs', async (_event, payload) => {
  const { sprites, folderPath, frameCount, delayMs, options } = payload;
  const count = Math.max(2, Math.min(60, Number(frameCount) || 6));
  const written = [];

  for (const sprite of sprites) {
    const rgba = Buffer.from(sprite.rgbaBase64, 'base64');
    const cutFrames = [];
    const baseSeed = Math.floor(Math.random() * 1e9);
    for (let i = 0; i < count; i += 1) {
      // Fresh cutout each frame so jagged border re-rolls while art stays the same.
      const cut = await applyCutout(rgba, sprite.width, sprite.height, {
        ...options,
        manualFillPolygons: sprite.manualFillPolygons || [],
        noiseSeed: (baseSeed + i * 9973) >>> 0,
      });
      cutFrames.push(cut);
    }
    const gif = encodeAnimatedGif(cutFrames, delayMs);
    const safeName = sanitizeFilename(sprite.name || 'sprite');
    const outPath = path.join(folderPath, `${safeName}.gif`);
    fs.writeFileSync(outPath, Buffer.from(gif));
    written.push(outPath);
  }

  return written;
});

function sanitizeFilename(name) {
  return String(name)
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^\.+/, '')
    .slice(0, 80) || 'sprite';
}

function bgraToRgba(bgra) {
  const out = Buffer.alloc(bgra.length);
  for (let i = 0; i < bgra.length; i += 4) {
    out[i] = bgra[i + 2];
    out[i + 1] = bgra[i + 1];
    out[i + 2] = bgra[i];
    out[i + 3] = bgra[i + 3];
  }
  return out;
}

function inferGridFromMask(rgba, width, height, whiteThreshold) {
  const ink = buildInkMask(rgba, width, height, whiteThreshold);
  const components = labelComponents(ink, width, height, 120);
  if (!components.length) return { cols: 1, rows: 1 };

  const xCenters = components.map((c) => (c.minX + c.maxX) / 2);
  const yCenters = components.map((c) => (c.minY + c.maxY) / 2);
  const medianW = median(components.map((c) => c.maxX - c.minX + 1));
  const medianH = median(components.map((c) => c.maxY - c.minY + 1));
  const cols = clusterCount(xCenters, Math.max(30, medianW * 0.55));
  const rows = clusterCount(yCenters, Math.max(30, medianH * 0.55));
  return { cols: Math.max(1, cols), rows: Math.max(1, rows) };
}

function splitSheetByGrid(rgba, width, height, rows, cols, padding) {
  const sprites = [];
  const cellW = width / cols;
  const cellH = height / rows;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const x0 = Math.max(0, Math.floor(c * cellW) + padding);
      const y0 = Math.max(0, Math.floor(r * cellH) + padding);
      const x1 = Math.min(width, Math.floor((c + 1) * cellW) - padding);
      const y1 = Math.min(height, Math.floor((r + 1) * cellH) - padding);
      const cw = Math.max(1, x1 - x0);
      const ch = Math.max(1, y1 - y0);
      const out = Buffer.alloc(cw * ch * 4);
      for (let y = 0; y < ch; y += 1) {
        for (let x = 0; x < cw; x += 1) {
          const src = ((y0 + y) * width + (x0 + x)) * 4;
          const dst = (y * cw + x) * 4;
          out[dst] = rgba[src];
          out[dst + 1] = rgba[src + 1];
          out[dst + 2] = rgba[src + 2];
          out[dst + 3] = rgba[src + 3];
        }
      }
      sprites.push({ rgba: out, width: cw, height: ch });
    }
  }
  return sprites;
}

function buildInkMask(rgba, width, height, whiteThreshold) {
  const ink = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < ink.length; i += 1, p += 4) {
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    const a = rgba[p + 3];
    if (a < 16) continue;
    const isNearWhite = r >= whiteThreshold && g >= whiteThreshold && b >= whiteThreshold;
    ink[i] = isNearWhite ? 0 : 1;
  }
  return ink;
}

function labelComponents(ink, width, height, minArea) {
  const labels = new Int32Array(width * height);
  const components = [];
  let label = 1;
  const dx = [1, -1, 0, 0, 1, 1, -1, -1];
  const dy = [0, 0, 1, -1, 1, -1, 1, -1];

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const start = y * width + x;
      if (!ink[start] || labels[start]) continue;
      let minX = x;
      let minY = y;
      let maxX = x;
      let maxY = y;
      let area = 0;
      const stack = [start];
      labels[start] = label;
      while (stack.length) {
        const idx = stack.pop();
        const cx = idx % width;
        const cy = (idx / width) | 0;
        area += 1;
        if (cx < minX) minX = cx;
        if (cy < minY) minY = cy;
        if (cx > maxX) maxX = cx;
        if (cy > maxY) maxY = cy;
        for (let n = 0; n < 8; n += 1) {
          const nx = cx + dx[n];
          const ny = cy + dy[n];
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const ni = ny * width + nx;
          if (!ink[ni] || labels[ni]) continue;
          labels[ni] = label;
          stack.push(ni);
        }
      }
      if (area >= minArea) components.push({ minX, minY, maxX, maxY, area });
      label += 1;
    }
  }
  return components;
}

function clusterCount(values, tolerance) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return 1;
  let count = 1;
  let anchor = sorted[0];
  for (let i = 1; i < sorted.length; i += 1) {
    if (Math.abs(sorted[i] - anchor) > tolerance) {
      count += 1;
      anchor = sorted[i];
    } else {
      anchor = (anchor + sorted[i]) / 2;
    }
  }
  return count;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return 1;
  return sorted[(sorted.length / 2) | 0];
}
