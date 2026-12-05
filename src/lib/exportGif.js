const { GIFEncoder, quantize, applyPalette } = require('gifenc');

/**
 * Encode a single-frame transparent GIF from RGBA.
 * @param {Buffer|Uint8Array} rgba
 * @param {number} width
 * @param {number} height
 * @returns {Uint8Array}
 */
function encodeStaticGif(rgba, width, height) {
  return encodeAnimatedGif([{ rgba, width, height }], 0);
}

/**
 * Encode an animated (or static) GIF. Frames are padded to a shared canvas.
 * @param {Array<{ rgba: Buffer|Uint8Array, width: number, height: number }>} frames
 * @param {number} delayMs
 * @returns {Uint8Array}
 */
function encodeAnimatedGif(frames, delayMs = 120) {
  if (!frames.length) {
    throw new Error('No frames to encode');
  }

  let maxW = 0;
  let maxH = 0;
  for (const f of frames) {
    if (f.width > maxW) maxW = f.width;
    if (f.height > maxH) maxH = f.height;
  }

  const gif = GIFEncoder();
  const delay = Math.max(2, Math.round((delayMs || 120) / 10)); // gifenc uses centiseconds

  // Build a shared palette favoring black/white/transparent line-art stickers
  const samplePixels = [];
  for (const f of frames) {
    const centered = centerOnCanvas(f.rgba, f.width, f.height, maxW, maxH);
    for (let i = 0; i < centered.length; i += 4) {
      if (centered[i + 3] < 128) continue;
      samplePixels.push(centered[i], centered[i + 1], centered[i + 2], 255);
    }
  }

  let palette;
  if (samplePixels.length === 0) {
    palette = [
      [0, 0, 0],
      [255, 255, 255],
    ];
  } else {
    const sample = Uint8Array.from(samplePixels);
    palette = quantize(sample, 255, { format: 'rgba4444' });
  }

  // Ensure black and white exist
  ensureColor(palette, [0, 0, 0]);
  ensureColor(palette, [255, 255, 255]);

  // Reserve last index conceptually; gifenc uses transparent index separately
  const transparentIndex = palette.length;
  palette.push([0, 0, 0]); // placeholder; never shown when transparent

  for (const f of frames) {
    const centered = centerOnCanvas(f.rgba, f.width, f.height, maxW, maxH);
    const index = rgbaToIndexed(centered, maxW, maxH, palette, transparentIndex);

    gif.writeFrame(index, maxW, maxH, {
      palette,
      delay,
      transparent: true,
      transparentIndex,
      dispose: 2,
    });
  }

  gif.finish();
  return gif.bytes();
}

function centerOnCanvas(rgba, width, height, canvasW, canvasH) {
  const out = Buffer.alloc(canvasW * canvasH * 4);
  const ox = Math.floor((canvasW - width) / 2);
  const oy = Math.floor((canvasH - height) / 2);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const sp = (y * width + x) * 4;
      const a = rgba[sp + 3];
      if (a < 8) continue;
      const dx = x + ox;
      const dy = y + oy;
      if (dx < 0 || dy < 0 || dx >= canvasW || dy >= canvasH) continue;
      const dp = (dy * canvasW + dx) * 4;
      out[dp] = rgba[sp];
      out[dp + 1] = rgba[sp + 1];
      out[dp + 2] = rgba[sp + 2];
      out[dp + 3] = a;
    }
  }
  return out;
}

function rgbaToIndexed(rgba, width, height, palette, transparentIndex) {
  const index = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < index.length; i += 1, p += 4) {
    if (rgba[p + 3] < 128) {
      index[i] = transparentIndex;
      continue;
    }
    index[i] = nearestColorIndex(palette, rgba[p], rgba[p + 1], rgba[p + 2], transparentIndex);
  }
  return index;
}

function nearestColorIndex(palette, r, g, b, skipIndex) {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < palette.length; i += 1) {
    if (i === skipIndex) continue;
    const c = palette[i];
    const dr = c[0] - r;
    const dg = c[1] - g;
    const db = c[2] - b;
    const dist = dr * dr + dg * dg + db * db;
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
      if (dist === 0) break;
    }
  }
  return best;
}

function ensureColor(palette, rgb) {
  for (const c of palette) {
    if (c[0] === rgb[0] && c[1] === rgb[1] && c[2] === rgb[2]) return;
  }
  if (palette.length < 255) palette.push(rgb);
}

module.exports = {
  encodeStaticGif,
  encodeAnimatedGif,
};
