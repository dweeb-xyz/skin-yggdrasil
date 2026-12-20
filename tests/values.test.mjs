// node --test tests/        (YGG_APP=<app checkout> and YGG_SKIN_PLAYWRIGHT=<playwright dir> turn on the app comparisons)
//
// 1. the pack is well-formed (no app needed)
// 2. `extract.mjs --check` finds nothing to change
// 3. every var of every theme equals what Chromium computes from the app's own CSS (tokens.css + brand.css) on
//    <html data-theme="<world>">, and no world-specific var of the CSS is missing from the themes
// 4. every word in words.json is a string the app's source really contains
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const J = (p) => JSON.parse(readFileSync(join(repo, p), 'utf8'));
const APP = process.env.YGG_APP && resolve(process.env.YGG_APP);
const skin = J('skin.json');
const worlds = Object.keys(skin.themes);
const theme = (w) => J(skin.themes[w]);
const needApp = APP ? false : 'set YGG_APP to an app checkout';

test('skin.json: today\'s look, no stage', () => {
  assert.equal(skin.id, 'yggdrasil');
  assert.deepEqual(skin.slots, {});
  assert.deepEqual(skin.looks, []);
  assert.equal(skin.voice, undefined);
  assert.deepEqual(worlds, ['aether', 'terminus', 'drift', 'divergence', 'transcendence', 'control', 'utopia', 'stagnation']);
  assert.ok(worlds.includes(skin.defaultTheme));
  for (const p of [...Object.values(skin.themes), skin.words, skin.preview]) assert.ok(existsSync(join(repo, p)), p);
});

test('themes: {name, vars}, --oz-* only, one var set for all eight, no url(', () => {
  const first = Object.keys(theme(worlds[0]).vars);
  assert.ok(first.length >= 10);
  for (const w of worlds) {
    const t = theme(w);
    assert.deepEqual(Object.keys(t).sort(), ['name', 'vars']);
    assert.equal(t.name, w);
    assert.deepEqual(Object.keys(t.vars), first, w);
    for (const [k, v] of Object.entries(t.vars)) {
      assert.match(k, /^--oz-[a-z0-9-]+$/);
      assert.equal(typeof v, 'string');
      assert.ok(!/url\(/i.test(v), `${w} ${k}`);
      assert.match(v, /^[#%.,()\s\w/+*-]{1,120}$/, `${w} ${k}`);
    }
  }
});

test('words.json: every host key, 1–40 printable chars', { skip: existsSync(join(repo, '../ygg-skin/kit/words-keys.json')) ? false : 'no ../ygg-skin checkout' }, () => {
  const keys = J('../ygg-skin/kit/words-keys.json').keys;
  const w = J('words.json');
  assert.deepEqual(Object.keys(w), Object.keys(keys));
  for (const [k, v] of Object.entries(w)) {
    assert.equal(v, keys[k].default);
    assert.ok([...v].length >= 1 && [...v].length <= 40 && !/[\u0000-\u001f]/.test(v), k);
  }
});

test('no home paths, hosts or keys in the pack files', () => {
  const rx = /\/home\/|\.ts\.net|tail[0-9a-f]{4,}|ssh-|BEGIN [A-Z ]*KEY|sk-[A-Za-z0-9]{16,}/;
  for (const p of ['skin.json', 'words.json', 'RECIPE.md', 'src/SOURCE.json', ...Object.values(skin.themes)]) {
    assert.ok(!rx.test(readFileSync(join(repo, p), 'utf8')), p);
  }
});

test('extract --check: nothing to change', { skip: needApp }, () => {
  execFileSync('node', [join(repo, 'src/extract.mjs'), APP, '--check'], { stdio: 'pipe' });
});

test('every var = Chromium\'s computed value from the app CSS, and none is missing', { skip: needApp }, async () => {
  const pw = process.env.YGG_SKIN_PLAYWRIGHT;
  const req = createRequire(join(repo, 'x.js'));
  const { chromium } = req(pw ? (existsSync(join(pw, 'package.json')) ? pw : join(pw, 'playwright')) : 'playwright');
  const css = ['styles/tokens.css', 'styles/brand.css'].map((p) => readFileSync(join(APP, p), 'utf8')).join('\n');
  // the names the CSS sets on :root or a world (found by a plain scan, not by the extractor's parser)
  const flat = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const names = new Set();
  for (const m of flat.matchAll(/(?:^|\})\s*((?::root|\[data-theme[^{]*)[^{]*)\{([^{}]*)\}/g))
    for (const d of m[2].matchAll(/(--oz-[a-z0-9-]+)\s*:/g)) names.add(d[1]);
  const varying = new Set();
  for (const m of flat.matchAll(/(?:^|\})\s*(\[data-theme[^{]*)\{([^{}]*)\}/g)) for (const d of m[2].matchAll(/(--oz-[a-z0-9-]+)\s*:/g)) varying.add(d[1]);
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
      const t = theme(w).vars;
      for (const [k, v] of Object.entries(t)) {
        assert.equal(v, got[k], `${w} ${k}`);
        compared++;
      }
      for (const n of varying) assert.ok(n in t, `${w}: ${n} varies by world in the CSS but is not in the theme`);
      // palette vars of tokens.css are all there
      for (const n of names) if (/^--oz-(bg|surface|surface-hover|border|text|dim|success|active|danger|info)$/.test(n)) assert.ok(n in t, `${w}: ${n}`);
    }
    assert.equal(compared, worlds.length * Object.keys(theme(worlds[0]).vars).length);
  } finally {
    await b.close();
  }
});

test('every word is in the app\'s source', { skip: needApp }, () => {
  const src = ['app/session/[slug]/page.tsx', 'components/app/error-box.tsx', 'app/page.tsx']
    .filter((p) => existsSync(join(APP, p)))
    .map((p) => readFileSync(join(APP, p), 'utf8'))
    .join('\n');
  const missing = Object.entries(J('words.json')).filter(([, v]) => !src.includes(v)).map(([k]) => k);
  // the words-keys list was written from these files (app commit f9220c54): a miss means the app's words moved
  assert.deepEqual(missing, []);
});
