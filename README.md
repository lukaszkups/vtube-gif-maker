# VTuber GIF Generator

Electron app that takes one sprite sheet, splits it by a grid (auto-detected or manual rows/cols), and exports sticker-style GIFs with an automatic white cut-out border.

## Features

- Open a single sprite sheet image (PNG / JPG / WebP / GIF)
- Auto-detect rows and columns from consistent sprite spacing
- Manually set rows and columns when needed
- Apply jagged white sticker cut-out border
- Rename and export selected sprites as static transparent GIFs
- Build an ordered frame list and export an animated looping GIF

## Setup

```bash
npm install
npm start
```

On some Linux setups, Electron fails with a `chrome-sandbox` SUID error. The default `npm start`
script already runs with `--no-sandbox --disable-setuid-sandbox` to avoid that in local dev.
If you have proper sandbox permissions configured, you can use:

```bash
npm run start:sandbox
```

## Usage

1. Click **Open sprite sheet** and pick one image.
2. Click **Auto grid** or set **Columns** and **Rows** and click **Apply grid**.
3. Tune **Border**, **Jaggedness**, and **White threshold**, then **Refresh cut-outs**.
4. Rename sprites, select which ones to keep, and **Export selected GIFs** for static stickers.
5. For animated stickers: set **Frames** + **Delay**, then **Export animated GIFs**.
   Each selected sprite becomes one looping GIF; the artwork stays the same and only the cutout border is re-randomized per frame.

Sample art lives in `samples/` (`sheet.jpg` and `laugh-reference.gif`).

## Headless pipeline check

```bash
npm run test:pipeline
```

Writes cut-out GIFs under `samples/out/` from the sample sheet.
