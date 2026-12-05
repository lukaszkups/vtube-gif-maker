const sharp = require('sharp');

/**
 * Detect and crop sprites from an image file.
 * Uses white-threshold masking + connected-component labeling.
 *
 * @param {string} filePath
 * @param {{
 *   whiteThreshold?: number,
 *   forceSingle?: boolean,
 *   minArea?: number,
 *   padding?: number,
 * }} options
 */
async function detectSpritesFromFile(filePath, options = {}) {
  const { data, info } = await sharp(filePath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  return detectSpritesFromRgba(data, info.width, info.height, options);
}

/**
 * Detect and crop sprites from an RGBA buffer.
 *
 * @param {Buffer|Uint8Array} data
 * @param {number} width
 * @param {number} height
 * @param {{
 *   whiteThreshold?: number,
 *   forceSingle?: boolean,
 *   minArea?: number,
 *   padding?: number,
 *   connectRadius?: number,
 * }} options
 */
async function detectSpritesFromRgba(data, width, height, options = {}) {
  const whiteThreshold = options.whiteThreshold ?? 250;
  const forceSingle = Boolean(options.forceSingle);
  const minArea = options.minArea ?? 80;
  const padding = options.padding ?? 4;
  const connectRadius = options.connectRadius ?? 6;
  const ink = buildInkMask(data, width, height, whiteThreshold);
  const connectedInk = dilateMask(ink, width, height, connectRadius);

  if (forceSingle) {
    const bounds = fullInkBounds(ink, width, height);
    if (!bounds) {
      return [await cropSprite(data, width, height, 0, 0, width, height, 0)];
    }
    return [
      await cropSprite(
        data,
        width,
        height,
        bounds.minX,
        bounds.minY,
        bounds.maxX,
        bounds.maxY,
        padding
      ),
    ];
  }

  const components = labelComponents(connectedInk, width, height, minArea);
  if (components.length === 0) {
    return [await cropSprite(data, width, height, 0, 0, width, height, 0)];
  }

  if (components.length === 1) {
    const c = components[0];
    return [
      await cropSprite(data, width, height, c.minX, c.minY, c.maxX, c.maxY, padding),
    ];
  }

  const sorted = sortReadingOrder(components);
  const sprites = [];
  for (const c of sorted) {
    sprites.push(
      await cropSprite(data, width, height, c.minX, c.minY, c.maxX, c.maxY, padding)
    );
  }
  return sprites;
}

function dilateMask(mask, width, height, radius) {
  if (!radius || radius <= 0) return mask;
  const out = Uint8Array.from(mask);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!mask[y * width + x]) continue;
      for (let dy = -radius; dy <= radius; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          if (dx * dx + dy * dy > radius * radius) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          out[ny * width + nx] = 1;
        }
      }
    }
  }
  return out;
}

function buildInkMask(rgba, width, height, whiteThreshold) {
  const ink = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < ink.length; i += 1, p += 4) {
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    const a = rgba[p + 3];
    if (a < 16) {
      ink[i] = 0;
      continue;
    }
    const isNearWhite =
      r >= whiteThreshold && g >= whiteThreshold && b >= whiteThreshold;
    ink[i] = isNearWhite ? 0 : 1;
  }
  return ink;
}

function fullInkBounds(ink, width, height) {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!ink[y * width + x]) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  return { minX, minY, maxX, maxY };
}

function labelComponents(ink, width, height, minArea) {
  const labels = new Int32Array(width * height);
  const components = [];
  let nextLabel = 1;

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
      labels[start] = nextLabel;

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
          const nidx = ny * width + nx;
          if (!ink[nidx] || labels[nidx]) continue;
          labels[nidx] = nextLabel;
          stack.push(nidx);
        }
      }

      if (area >= minArea) {
        components.push({ label: nextLabel, minX, minY, maxX, maxY, area });
      }
      nextLabel += 1;
    }
  }

  return components;
}

function sortReadingOrder(components) {
  const withCenter = components.map((c) => ({
    ...c,
    cy: (c.minY + c.maxY) / 2,
    cx: (c.minX + c.maxX) / 2,
  }));

  withCenter.sort((a, b) => a.cy - b.cy || a.cx - b.cx);

  const rows = [];
  const rowTolerance = medianHeight(withCenter) * 0.45;

  for (const c of withCenter) {
    const row = rows.find((r) => Math.abs(r.cy - c.cy) <= rowTolerance);
    if (row) {
      row.items.push(c);
      row.cy = (row.cy * (row.items.length - 1) + c.cy) / row.items.length;
    } else {
      rows.push({ cy: c.cy, items: [c] });
    }
  }

  rows.sort((a, b) => a.cy - b.cy);
  const ordered = [];
  for (const row of rows) {
    row.items.sort((a, b) => a.cx - b.cx);
    ordered.push(...row.items);
  }
  return ordered;
}

function medianHeight(components) {
  if (!components.length) return 40;
  const heights = components
    .map((c) => c.maxY - c.minY + 1)
    .sort((a, b) => a - b);
  return heights[(heights.length / 2) | 0];
}

async function cropSprite(rgba, width, height, minX, minY, maxX, maxY, padding) {
  const x0 = Math.max(0, minX - padding);
  const y0 = Math.max(0, minY - padding);
  const x1 = Math.min(width - 1, maxX + padding);
  const y1 = Math.min(height - 1, maxY + padding);
  const cw = x1 - x0 + 1;
  const ch = y1 - y0 + 1;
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

  return { rgba: out, width: cw, height: ch };
}

module.exports = {
  detectSpritesFromFile,
  detectSpritesFromRgba,
  buildInkMask,
  labelComponents,
};
