// og-image.mjs — render assets/img/og-image.png (1200×630), the social card. Zero dependencies.
//
//   npm run og          (needs Google Chrome or Chromium; set CHROME=/path/to/binary to pick one)
//
// Builds an HTML card with the site's own fonts (inlined from assets/fonts as data: URLs) and the
// Four Takes ranks from content/facts.json, then screenshots it with headless Chrome. Not part of
// `npm run build` (Vercel has no Chrome): run it by hand when the card's text or a rank changes,
// and commit the PNG with this script. The card HTML is kept in .build/og-card.html for checking.

import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'assets', 'img', 'og-image.png');
const CARD = join(ROOT, '.build', 'og-card.html');
const W = 1200, H = 630;

const facts = JSON.parse(readFileSync(join(ROOT, 'content', 'facts.json'), 'utf8')).facts;
const person = JSON.parse(readFileSync(join(ROOT, 'content', 'person.json'), 'utf8'));
const fact = (id) => {
  const f = facts[id];
  if (!f || f.status !== 'verified' || !String(f.value).trim()) throw new Error(`og-image: fact "${id}" missing or not verified`);
  return f.value;
};
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const font = (family, file, weight) => {
  const b64 = readFileSync(join(ROOT, 'assets', 'fonts', family, file)).toString('base64');
  return `@font-face{font-family:"${family}";font-weight:${weight};src:url(data:font/woff2;base64,${b64}) format("woff2")}`;
};

const takes = [['jun', 'Take 1 · June'], ['aug', 'Take 2 · August'], ['sep', 'Take 3 · September'], ['oct', 'Take 4 · October']]
  .map(([k, label]) => `<li><p class="mono">${esc(label)}</p><p class="rank">${esc(fact(`orch.${k}.rank`))}<span> / ${esc(fact(`orch.${k}.field`))}</span></p><p class="mono top">Top ${esc(fact(`orch.${k}.top`))}</p></li>`)
  .join('');

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
${font('league-gothic', 'league-gothic-latin-400.woff2', 400)}
${font('instrument-sans', 'instrument-sans-latin-600.woff2', 600)}
${font('jetbrains-mono', 'jetbrains-mono-latin-400.woff2', 400)}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:${W}px;height:${H}px;overflow:hidden}
body{background:#F3F0E9;color:#111;font-family:"instrument-sans",sans-serif;display:flex;flex-direction:column}
.stripe{height:22px;flex:none;background:repeating-linear-gradient(-45deg,#F3F0E9 0 14px,#111 14px 28px)}
.top-band{flex:1;padding:34px 64px 0}
.mono{font-family:"jetbrains-mono",monospace;font-size:17px;letter-spacing:.05em;text-transform:uppercase;color:#5A5650}
.meta{display:flex;justify-content:space-between}
.name{margin-top:18px;font-size:38px;font-weight:600;line-height:1.1}
h1{margin-top:12px;font-family:"league-gothic",sans-serif;font-weight:400;font-size:112px;line-height:.9;text-transform:uppercase;letter-spacing:.005em}
h1 span{display:block;color:#B3301A}
.ink{flex:none;background:#111;padding:22px 64px 28px}
.ink .mono{color:#A8A39A;font-size:15px}
ul{list-style:none;display:grid;grid-template-columns:repeat(4,1fr);gap:16px;margin-top:14px}
li{background:#1C1B19;border:1px solid #3A3833;padding:14px 18px 16px}
.rank{margin-top:4px;font-family:"league-gothic",sans-serif;font-size:58px;line-height:.95;color:#F3F0E9}
.rank span{font-size:26px;color:#A8A39A}
.ink .top{margin-top:4px;color:#F08A6E}
</style></head><body>
<div class="stripe"></div>
<div class="top-band">
  <div class="meta mono"><span>Applied AI engineer · ${esc(fact('me.location'))}</span><span>srikanthreddynandireddy.me</span></div>
  <p class="name">${esc(person.name)}</p>
  <h1>The model reads. <span>The code sets the bounds.</span></h1>
</div>
<div class="ink">
  <p class="mono">Four takes · HackerRank Orchestrate · solo · ${esc(fact('orch.hours'))} each</p>
  <ul>${takes}</ul>
</div>
</body></html>`;

mkdirSync(dirname(CARD), { recursive: true });
writeFileSync(CARD, html);

const candidates = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].filter(Boolean);
const chrome = candidates.find((p) => existsSync(p));
if (!chrome) {
  console.error('og-image: no Chrome or Chromium found. Set CHROME=/path/to/chrome and run again.');
  console.error(`  the card HTML is at ${CARD}`);
  process.exit(1);
}

execFileSync(chrome, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--force-device-scale-factor=1', `--window-size=${W},${H}`, '--virtual-time-budget=3000',
  `--screenshot=${OUT}`, pathToFileURL(CARD).href,
], { stdio: ['ignore', 'ignore', 'pipe'] });

// Confirm the PNG's size from its IHDR chunk (bytes 16-23: width, height).
const png = readFileSync(OUT);
const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
if (w !== W || h !== H) { console.error(`og-image: got ${w}×${h}, expected ${W}×${H}`); process.exit(1); }
console.log(`og-image: wrote assets/img/og-image.png (${w}×${h}, ${(statSync(OUT).size / 1024).toFixed(1)} KB) with ${chrome}`);
