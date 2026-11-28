// images.mjs — make resized JPEG copies of the screenshots for srcset. Zero dependencies.
//
//   npm run images      (macOS: uses the built-in `sips`)
//
// For each PNG listed below, writes <name>-<w>.jpg next to it for every width in WIDTHS that is
// smaller than the original. Pages list them in the <img srcset> with the original PNG as the
// largest candidate (and as the full-size link target). Not part of `npm run build` (Vercel has
// no sips): rerun when a screenshot changes and commit the JPEGs.
// JPEG, not AVIF: sips's AVIF output rendered blank in the Electron Chromium 156 browser pane
// (Chrome 158 was fine), so it was dropped on 2026-11-27 (Phase 7) as untested elsewhere.

import { existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const IMAGES = ['assets/img/scholium/landing.png', 'assets/img/scholium/langfuse-trace.png'];
const WIDTHS = [800, 1200, 1600];
const QUALITY = 80; // sips formatOptions for JPEG; UI text in the screenshots stays sharp at 80

const sips = (args) => execFileSync('sips', args, { encoding: 'utf8' });
try { sips(['--help']); } catch {
  console.error('images: `sips` not found (macOS only). Resize the PNGs to JPEG another way.');
  process.exit(1);
}

for (const rel of IMAGES) {
  const src = join(ROOT, rel);
  if (!existsSync(src)) { console.error(`images: missing ${rel}`); process.exit(1); }
  const width = Number(sips(['-g', 'pixelWidth', src]).match(/pixelWidth:\s*(\d+)/)[1]);
  for (const w of WIDTHS.filter((x) => x < width)) {
    const out = src.replace(/\.png$/, `-${w}.jpg`);
    sips(['-s', 'format', 'jpeg', '-s', 'formatOptions', String(QUALITY), '--resampleWidth', String(w), src, '--out', out]);
    console.log(`  ${rel.replace(/\.png$/, `-${w}.jpg`)}  ${(statSync(out).size / 1024).toFixed(1)} KB`);
  }
}
