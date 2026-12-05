/**
 * Apply sticker cut-out: white dilated silhouette with jagged edge + original ink on top.
 *
 * @param {Buffer} rgba
 * @param {number} width
 * @param {number} height
 * @param {{
 *   whiteThreshold?: number,
 *   borderPx?: number,
 *   jaggedness?: number,
 *   bodyFillStrength?: number,
 *   manualFillPolygons?: Array<Array<{x:number,y:number}>>,
 *   noiseSeed?: number,
 *   scaleBorder?: boolean,
 * }} options
 */
async function applyCutout(rgba, width, height, options = {}) {
  const whiteThreshold = options.whiteThreshold ?? 250;
  const jaggedness = clamp(options.jaggedness ?? 0.45, 0, 1);
  const bodyFillStrength = clamp((options.bodyFillStrength ?? 55) / 100, 0, 1);
  const manualPolygons = sanitizeManualPolygons(options.manualFillPolygons);
  const noiseSeed =
    options.noiseSeed == null ? Math.floor(Math.random() * 1e9) : Number(options.noiseSeed) >>> 0;
  let borderPx = options.borderPx ?? 20;

  if (options.scaleBorder !== false) {
    const shortSide = Math.min(width, height);
    const scaled = Math.round(shortSide * 0.07);
    borderPx = Math.max(8, Math.min(48, options.borderPx ?? scaled));
  }

  const ink = new Uint8Array(width * height);
  const clipMask =
    manualPolygons.length > 0
      ? buildClipMask(width, height, manualPolygons)
      : null;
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
    if (isNearWhite) {
      ink[i] = 0;
      continue;
    }
    if (clipMask && !clipMask[i]) {
      ink[i] = 0;
      continue;
    }
    ink[i] = 1;
  }

  const pad = borderPx + Math.ceil(borderPx * jaggedness) + 4;
  const outW = width + pad * 2;
  const outH = height + pad * 2;
  const paddedInk = new Uint8Array(outW * outH);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (ink[y * width + x]) {
        paddedInk[(y + pad) * outW + (x + pad)] = 1;
      }
    }
  }

  const silhouetteSeed = Uint8Array.from(paddedInk);
  // Close open line-art gaps (like shirt hems) so the sticker body stays filled.
  const closeRadius = Math.max(
    0,
    Math.min(10, Math.round(borderPx * (0.08 + 0.52 * bodyFillStrength)))
  );
  if (closeRadius > 0) {
    morphologicalClose(silhouetteSeed, outW, outH, closeRadius);
  }

  // Manual node-tool shapes: keep outside erased (clip above), but paint the
  // interior solid so open shirt areas become white sticker fill.
  if (manualPolygons.length) {
    applyManualFillPolygons(silhouetteSeed, outW, outH, manualPolygons, pad, width, height);
  }

  const distance = distanceTransform(silhouetteSeed, outW, outH);
  const sticker = new Uint8Array(outW * outH);

  // Precompute a low-frequency noise field for jagged edges (seeded so frames differ).
  const noise = makeNoiseField(
    outW,
    outH,
    Math.max(4, Math.round(borderPx * 0.4)),
    noiseSeed
  );

  for (let i = 0; i < sticker.length; i += 1) {
    const d = distance[i];
    if (d > borderPx + borderPx * jaggedness + 2) continue;

    let threshold = borderPx;
    if (jaggedness > 0) {
      // Offset between -jaggedness*borderPx and +jaggedness*borderPx
      const n = noise[i] * 2 - 1;
      threshold = borderPx + n * jaggedness * borderPx;
    }

    if (d <= threshold) sticker[i] = 1;
  }

  // Light smooth only - do not re-fill the manual polygon here, or inward
  // jagged variation gets wiped and every animation frame looks the same.
  morphologicalClose(sticker, outW, outH, 1);

  const out = Buffer.alloc(outW * outH * 4);

  for (let i = 0; i < sticker.length; i += 1) {
    if (!sticker[i]) continue;
    const p = i * 4;
    out[p] = 255;
    out[p + 1] = 255;
    out[p + 2] = 255;
    out[p + 3] = 255;
  }

  // Composite original ink (non-white pixels) on top
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const srcIdx = y * width + x;
      if (!ink[srcIdx]) continue;
      const sp = srcIdx * 4;
      const dp = ((y + pad) * outW + (x + pad)) * 4;
      out[dp] = rgba[sp];
      out[dp + 1] = rgba[sp + 1];
      out[dp + 2] = rgba[sp + 2];
      out[dp + 3] = 255;
    }
  }

  // Tight crop to sticker bounds
  const bounds = maskBounds(sticker, outW, outH);
  if (!bounds) {
    return { rgba: out, width: outW, height: outH };
  }

  const margin = 2;
  const x0 = Math.max(0, bounds.minX - margin);
  const y0 = Math.max(0, bounds.minY - margin);
  const x1 = Math.min(outW - 1, bounds.maxX + margin);
  const y1 = Math.min(outH - 1, bounds.maxY + margin);
  const cw = x1 - x0 + 1;
  const ch = y1 - y0 + 1;
  const cropped = Buffer.alloc(cw * ch * 4);

  for (let y = 0; y < ch; y += 1) {
    for (let x = 0; x < cw; x += 1) {
      const src = ((y0 + y) * outW + (x0 + x)) * 4;
      const dst = (y * cw + x) * 4;
      cropped[dst] = out[src];
      cropped[dst + 1] = out[src + 1];
      cropped[dst + 2] = out[src + 2];
      cropped[dst + 3] = out[src + 3];
    }
  }

  return { rgba: cropped, width: cw, height: ch };
}

/**
 * Approximate Euclidean distance transform for binary mask (1 = ink / foreground).
 * Returns distance to nearest foreground pixel (0 on foreground).
 */
function distanceTransform(mask, width, height) {
  const INF = 1e9;
  const dist = new Float32Array(width * height);

  for (let i = 0; i < dist.length; i += 1) {
    dist[i] = mask[i] ? 0 : INF;
  }

  // Forward pass
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      if (x > 0) dist[i] = Math.min(dist[i], dist[i - 1] + 1);
      if (y > 0) dist[i] = Math.min(dist[i], dist[i - width] + 1);
      if (x > 0 && y > 0) dist[i] = Math.min(dist[i], dist[i - width - 1] + 1.414);
      if (x < width - 1 && y > 0) dist[i] = Math.min(dist[i], dist[i - width + 1] + 1.414);
    }
  }

  // Backward pass
  for (let y = height - 1; y >= 0; y -= 1) {
    for (let x = width - 1; x >= 0; x -= 1) {
      const i = y * width + x;
      if (x < width - 1) dist[i] = Math.min(dist[i], dist[i + 1] + 1);
      if (y < height - 1) dist[i] = Math.min(dist[i], dist[i + width] + 1);
      if (x < width - 1 && y < height - 1) {
        dist[i] = Math.min(dist[i], dist[i + width + 1] + 1.414);
      }
      if (x > 0 && y < height - 1) {
        dist[i] = Math.min(dist[i], dist[i + width - 1] + 1.414);
      }
    }
  }

  return dist;
}

function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeNoiseField(width, height, cellSize, seed = Math.floor(Math.random() * 1e9)) {
  const rand = makeRng(seed);
  const cols = Math.ceil(width / cellSize) + 2;
  const rows = Math.ceil(height / cellSize) + 2;
  const grid = new Float32Array(cols * rows);
  for (let i = 0; i < grid.length; i += 1) {
    grid[i] = rand();
  }

  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const gx = x / cellSize;
      const gy = y / cellSize;
      const x0 = Math.floor(gx);
      const y0 = Math.floor(gy);
      const fx = gx - x0;
      const fy = gy - y0;
      const sx = fx * fx * (3 - 2 * fx);
      const sy = fy * fy * (3 - 2 * fy);
      const v00 = grid[y0 * cols + x0];
      const v10 = grid[y0 * cols + x0 + 1];
      const v01 = grid[(y0 + 1) * cols + x0];
      const v11 = grid[(y0 + 1) * cols + x0 + 1];
      const v0 = v00 + (v10 - v00) * sx;
      const v1 = v01 + (v11 - v01) * sx;
      out[y * width + x] = v0 + (v1 - v0) * sy;
    }
  }
  return out;
}

function morphologicalClose(mask, width, height, radius) {
  dilateInPlace(mask, width, height, radius);
  erodeInPlace(mask, width, height, radius);
}

function dilateInPlace(mask, width, height, radius) {
  const copy = Uint8Array.from(mask);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!copy[y * width + x]) continue;
      for (let dy = -radius; dy <= radius; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          mask[ny * width + nx] = 1;
        }
      }
    }
  }
}

function erodeInPlace(mask, width, height, radius) {
  const copy = Uint8Array.from(mask);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!copy[y * width + x]) continue;
      let keep = true;
      for (let dy = -radius; dy <= radius && keep; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height || !copy[ny * width + nx]) {
            keep = false;
            break;
          }
        }
      }
      if (!keep) mask[y * width + x] = 0;
    }
  }
}

function maskBounds(mask, width, height) {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!mask[y * width + x]) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  return { minX, minY, maxX, maxY };
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function sanitizeManualPolygons(polygons) {
  if (!Array.isArray(polygons)) return [];
  return polygons
    .filter((poly) => Array.isArray(poly) && poly.length >= 3)
    .map((poly) =>
      poly.map((p) => ({
        x: clamp(Number(p.x) || 0, 0, 1),
        y: clamp(Number(p.y) || 0, 0, 1),
      }))
    );
}

function buildClipMask(width, height, polygons) {
  const mask = new Uint8Array(width * height);
  for (const poly of polygons) {
    const points = poly.map((p) => ({
      x: p.x * width,
      y: p.y * height,
    }));
    rasterFillPolygon(mask, width, height, points);
  }
  return mask;
}

function applyManualFillPolygons(mask, maskW, maskH, polygons, pad, srcW, srcH) {
  for (const poly of polygons) {
    if (!Array.isArray(poly) || poly.length < 3) continue;
    const points = poly.map((p) => ({
      x: pad + clamp(Number(p.x) || 0, 0, 1) * srcW,
      y: pad + clamp(Number(p.y) || 0, 0, 1) * srcH,
    }));
    rasterFillPolygon(mask, maskW, maskH, points);
  }
}

function rasterFillPolygon(mask, width, height, points) {
  let minY = height - 1;
  let maxY = 0;
  for (const p of points) {
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const yStart = Math.max(0, Math.floor(minY));
  const yEnd = Math.min(height - 1, Math.ceil(maxY));

  for (let y = yStart; y <= yEnd; y += 1) {
    const scanY = y + 0.5;
    const intersections = [];
    for (let i = 0; i < points.length; i += 1) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      if ((a.y <= scanY && b.y > scanY) || (b.y <= scanY && a.y > scanY)) {
        const t = (scanY - a.y) / (b.y - a.y);
        intersections.push(a.x + t * (b.x - a.x));
      }
    }
    intersections.sort((a, b) => a - b);
    for (let i = 0; i + 1 < intersections.length; i += 2) {
      const x0 = Math.max(0, Math.floor(intersections[i]));
      const x1 = Math.min(width - 1, Math.ceil(intersections[i + 1]));
      for (let x = x0; x <= x1; x += 1) {
        mask[y * width + x] = 1;
      }
    }
  }
}

module.exports = {
  applyCutout,
};
