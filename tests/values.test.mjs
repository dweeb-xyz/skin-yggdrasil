// node --test tests/        (YGG_APP=<app checkout root> and YGG_SKIN_PLAYWRIGHT=<playwright dir> turn on the app comparisons)
//
// 1. the pack is what ADDENDUM 7 says: pack/ = skin.json + themes/<id>.json ×8 + preview.webp, kind plain, slots []
// 2. PACK.sha256 lists every pack file (sha256sum lines, sorted bytewise, LF), and every line is true
// 3. `extract.mjs --check` finds nothing to change
// 4. every token of every theme equals what Chromium computes from the app's own CSS (tokens.css + brand.css) on
//    <html data-theme="<world>"> (--oz-<token>), scheme/tone/desc equal the app's globals.css / switch.rs / world-seed.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const J = (p) => JSON.parse(readFileSync(join(repo, p), 'utf8'));
const APP = process.env.YGG_APP && resolve(process.env.YGG_APP);
const needApp = APP ? false : 'set YGG_APP to the root of an app checkout';
const skin = J('pack/skin.json');
const worlds = skin.themes;
const theme = (w) => J(`pack/themes/${w}.json`);
const COLOURS = ['bg', 'surface', 'surface-hover', 'border', 'text', 'dim', 'success', 'active', 'danger', 'info'];

const walk = (dir, pre = '') =>
  readdirSync(join(repo, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name), pre + e.name + '/') : [pre + e.name]));

test('skin.json: plain, no stage, eight worlds, default aether', () => {
  assert.deepEqual(Object.keys(skin).sort(), ['default', 'id', 'interface', 'kind', 'name', 'slots', 'themes', 'version']);
  assert.equal(skin.id, 'yggdrasil');
  assert.equal(skin.kind, 'plain');
  assert.deepEqual(skin.slots, []);
  assert.deepEqual(worlds, ['aether', 'terminus', 'drift', 'divergence', 'transcendence', 'control', 'utopia', 'stagnation']);
  assert.equal(skin.default, 'aether');
});

test('pack/ holds exactly skin.json, preview.webp and the eight theme files', () => {
  assert.deepEqual(walk('pack').sort(), ['preview.webp', 'skin.json', ...worlds.map((w) => `themes/${w}.json`)].sort());
});

test('themes: {id, desc, scheme, tone, tokens} with the twelve tokens, nothing else', () => {
  for (const w of worlds) {
    const t = theme(w);
    assert.deepEqual(Object.keys(t), ['id', 'desc', 'scheme', 'tone', 'tokens']);
    assert.equal(t.id, w);
    assert.ok(typeof t.desc === 'string' && t.desc.length > 0 && t.desc.length <= 80);
    assert.ok(t.scheme === 'light' || t.scheme === 'dark');
    assert.ok(typeof t.tone === 'string' && t.tone.length > 0 && !t.tone.includes(w));
    assert.deepEqual(Object.keys(t.tokens), [...COLOURS, 'rule', 'tick']);
    for (const c of COLOURS) assert.match(t.tokens[c], /^(#[0-9a-f]{6}|rgba\(\d{1,3},\d{1,3},\d{1,3},[.\d]+\))$/, `${w} ${c}`);
    assert.match(t.tokens.rule, /^(solid|dotted|dashed|double)$/);
    assert.ok(t.tokens.tick === 0 || t.tokens.tick === 1);
  }
  assert.deepEqual(worlds.filter((w) => theme(w).scheme === 'light'), ['drift', 'utopia']);
});

test('PACK.sha256: sha256sum lines of every pack file, sorted bytewise, LF; every line is true', () => {
  assert.ok(existsSync(join(repo, 'PACK.sha256')), 'PACK.sha256 missing (run: <ygg-skin>/kit/ygg-skin pack .)');
  const raw = readFileSync(join(repo, 'PACK.sha256'));
  const text = raw.toString('utf8');
  assert.ok(text.endsWith('\n') && !text.includes('\r'));
  const lines = text.slice(0, -1).split('\n');
  const files = walk('pack');
  const want = files
    .sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
    .map((p) => `${sha(readFileSync(join(repo, 'pack', p)))}  ${p}`);
  assert.deepEqual(lines, want);
  assert.match(sha(raw), /^[0-9a-f]{64}$/); // the pack id
});

test('no home paths, hosts or keys in the repo files', () => {
  const rx = /\/home\/|\.ts\.net|tail[0-9a-f]{4,}|ssh-|BEGIN [A-Z ]*KEY|sk-[A-Za-z0-9]{16,}/;
  for (const p of ['pack/skin.json', 'RECIPE.md', 'src/SOURCE.json', 'PACK.sha256', ...worlds.map((w) => `pack/themes/${w}.json`)]) {
    if (existsSync(join(repo, p))) assert.ok(!rx.test(readFileSync(join(repo, p), 'utf8')), p);
  }
});

test('extract --check: nothing to change', { skip: needApp }, () => {
  execFileSync('node', [join(repo, 'src/extract.mjs'), APP, '--check'], { stdio: 'pipe' });
});

test('desc, tone and scheme are the app\'s (world-seed.ts, switch.rs, globals.css), read by a second parser', { skip: needApp }, () => {
  const seed = readFileSync(join(APP, 'branch/lib/world-seed.ts'), 'utf8');
  const rs = readFileSync(join(APP, 'root/src/switch.rs'), 'utf8');
  const css = readFileSync(join(APP, 'branch/styles/globals.css'), 'utf8');
  const lightLine = /^(\[data-theme='[a-z-]+'\] \.oz \*(?:, )?)+ \{ color-scheme: light; \}$/m.exec(css);
  const light = lightLine ? [...lightLine[0].matchAll(/data-theme='([a-z-]+)'/g)].map((m) => m[1]) : [];
  assert.ok(/^\.oz \* \{ color-scheme: dark; \}$/m.test(css));
  for (const w of worlds) {
    const t = theme(w);
    assert.ok(seed.includes(`{ id: '${w}', desc: '${t.desc}' }`), `${w} desc`);
    assert.ok(rs.includes(`"${w}" => "${t.tone}",`), `${w} tone`);
    assert.equal(t.scheme, light.includes(w) ? 'light' : 'dark', `${w} scheme`);
  }
});

test('every token = Chromium\'s computed --oz-<token> from the app CSS, and none is missing', { skip: needApp }, async () => {
  const pw = process.env.YGG_SKIN_PLAYWRIGHT;
  const req = createRequire(join(repo, 'x.js'));
  const { chromium } = req(pw ? (existsSync(join(pw, 'package.json')) ? pw : join(pw, 'playwright')) : 'playwright');
  const css = ['branch/styles/tokens.css', 'branch/styles/brand.css'].map((p) => readFileSync(join(APP, p), 'utf8')).join('\n');
  // every --oz-* name the CSS sets on :root or a world, found by a plain scan (not the extractor's parser)
  const flat = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const names = new Set();
  for (const m of flat.matchAll(/(?:^|\})\s*((?::root|\[data-theme[^{]*)[^{]*)\{([^{}]*)\}/g)) for (const d of m[2].matchAll(/(--oz-[a-z0-9-]+)\s*:/g)) names.add(d[1]);
  const b = await chromium.launch();
  try {
    const page = await b.newPage();
    await page.setContent(`<!doctype html><html><head><style>${css}</style></head><body></body></html>`);
    let compared = 0;
    for (const w of worlds) {
      const got = await page.evaluate(
        ([w, names]) => {
          document.documentElement.setAttribute('data-theme', w);
          const cs = getComputedStyle(document.documentElement);
          return Object.fromEntries(names.map((n) => [n, cs.getPropertyValue(n).trim()]));
        },
        [w, [...names]],
      );
      const t = theme(w).tokens;
      for (const [k, v] of Object.entries(t)) {
        assert.equal(String(v), got['--oz-' + k], `${w} ${k}`);
        compared++;
      }
      // a palette or ornament var the CSS sets that the theme does not carry (chrome-scale constants excepted)
      for (const n of names) if (!/^--oz-(gap|line|key|roots-h)$/.test(n)) assert.ok(n.slice(5) in t, `${w}: ${n} is in the CSS but not in the theme`);
    }
    assert.equal(compared, worlds.length * 12);
  } finally {
    await b.close();
  }
});
