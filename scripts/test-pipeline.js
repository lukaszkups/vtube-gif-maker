#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { detectSpritesFromFile } = require('../src/lib/detectSprites');
const { applyCutout } = require('../src/lib/cutout');
const { encodeStaticGif, encodeAnimatedGif } = require('../src/lib/exportGif');

async function main() {
  const root = path.join(__dirname, '..');
  const sheet = path.join(root, 'samples', 'sheet.jpg');
  const outDir = path.join(root, 'samples', 'out');

  if (!fs.existsSync(sheet)) {
    throw new Error(`Missing sample sheet: ${sheet}`);
  }

  fs.mkdirSync(outDir, { recursive: true });

  console.log('Detecting sprites…');
  const sprites = await detectSpritesFromFile(sheet, {
    whiteThreshold: 250,
    forceSingle: false,
  });
  console.log(`Found ${sprites.length} sprite(s)`);

  const cutFrames = [];
  for (let i = 0; i < sprites.length; i += 1) {
    const sprite = sprites[i];
    const cut = await applyCutout(sprite.rgba, sprite.width, sprite.height, {
      borderPx: 20,
      jaggedness: 0.45,
      whiteThreshold: 250,
      scaleBorder: false,
    });
    const gif = encodeStaticGif(cut.rgba, cut.width, cut.height);
    const outPath = path.join(outDir, `sprite-${i + 1}.gif`);
    fs.writeFileSync(outPath, Buffer.from(gif));
    console.log(`Wrote ${outPath} (${cut.width}x${cut.height})`);
    cutFrames.push(cut);
  }

  if (cutFrames.length >= 2) {
    const anim = encodeAnimatedGif(cutFrames.slice(0, Math.min(4, cutFrames.length)), 140);
    const animPath = path.join(outDir, 'animation.gif');
    fs.writeFileSync(animPath, Buffer.from(anim));
    console.log(`Wrote ${animPath}`);
  }

  console.log('Pipeline OK');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
