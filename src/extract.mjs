#!/usr/bin/env node
// extract.mjs <path to an app checkout> [--check]
//
// Imports today's look from the app's own files, as they are, into the pack:
//   branch/styles/tokens.css   the eight worlds' ten colours             → tokens.bg … tokens.info
//   styles/brand.css    the world ornament (--oz-rule, --oz-tick) → tokens.rule, tokens.tick
//   styles/globals.css  which worlds are light                    → scheme
//   lib/world-seed.ts   the world ids, in order, + one line each  → id, desc
//   root/src/switch.rs  tone_of(world)                            → tone
//   app/layout.tsx      the ThemeProvider's list + defaultTheme   → skin.json themes[], default
// and writes   pack/themes/<id>.json   { id, desc, scheme, tone, tokens: {…} }
//              pack/skin.json          src/skin.base.json + themes + default
//              src/SOURCE.json         the app commit and the sha256 of every file read
// Same input → same bytes. `--check` writes nothing and exits 1 if a file would change.
// This is the one-way IMPORT from the app's files. Once the app pins this pack (scripts/skin-pin.sh) the pack is the
// source and the app's tokens.css is generated from it; `--check` then proves the two still agree.
// No dependencies.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..');

// ---------------------------------------------------------------- css
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** the top-level rules of a stylesheet (brace depth 0): [{ sel, body }]; at-rule blocks are skipped whole */
export function topRules(css) {
  const src = stripComments(css);
  const out = [];
  let i = 0;
  while (i < src.length) {
    const open = src.indexOf('{', i);
    if (open < 0) break;
    const head = src.slice(i, open).trim();
    let depth = 1;
    let j = open + 1;
    while (j < src.length && depth > 0) {
      if (src[j] === '{') depth++;
      else if (src[j] === '}') depth--;
      j++;
    }
    const sel = head.slice(head.lastIndexOf(';') + 1).trim();
    if (sel && !sel.startsWith('@')) out.push({ sel, body: src.slice(open + 1, j - 1) });
    i = j;
  }
  return out;
}

/** `--oz-x: value;` declarations of a rule body, in order. Values are kept exactly (trimmed). */
export function ozDecls(body) {
  const out = [];
  for (const d of body.split(';')) {
    const m = /^\s*(--oz-[a-z0-9-]+)\s*:\s*([\s\S]*?)\s*$/.exec(d);
    if (m) out.push([m[1], m[2]]);
  }
  return out;
}

/** the worlds a selector list names: ':root' → null (the base), "[data-theme='x']" → 'x'; any other selector → undefined */
function worldsOf(sel) {
  const names = [];
  for (const part of sel.split(',').map((s) => s.trim())) {
    if (part === ':root') names.push(null);
    else {
      const m = /^\[data-theme\s*=\s*(["'])([a-z][a-z0-9-]*)\1\]$/.exec(part);
      if (!m) return undefined;
      names.push(m[2]);
    }
  }
  return names;
}

// the ten colours in the order a theme file lists them, then the ornament
export const COLOURS = ['bg', 'surface', 'surface-hover', 'border', 'text', 'dim', 'success', 'active', 'danger', 'info'];

// ---------------------------------------------------------------- main
export function extract(app) {
  // `app` = the root of an app checkout: branch/ (styles, lib, app), root/src (the brain)
  const sources = ['branch/styles/tokens.css', 'branch/styles/brand.css', 'branch/styles/globals.css', 'branch/lib/world-seed.ts', 'branch/app/layout.tsx', 'root/src/switch.rs'];
  const read = (p) => readFileSync(join(app, p.startsWith('root/') ? p : 'branch/' + p), 'utf8');
  for (const p of sources) if (!existsSync(join(app, p))) throw new Error(`not an app checkout (give its root): no ${p}`);

  // worlds: ids + desc, in the order the app lists them
  const seed = read('lib/world-seed.ts');
  const wBlock = /export const WORLDS = \[([\s\S]*?)\] as const;/.exec(seed);
  if (!wBlock) throw new Error('lib/world-seed.ts: WORLDS not found');
  const worlds = [...wBlock[1].matchAll(/\{\s*id:\s*'([a-z][a-z0-9-]*)'\s*,\s*desc:\s*'([^']*)'\s*\}/g)].map((m) => ({ id: m[1], desc: m[2] }));
  const ids = worlds.map((w) => w.id);
  if (ids.length === 0) throw new Error('lib/world-seed.ts: WORLDS has no ids');
  const layout = read('app/layout.tsx');
  const tBlock = /themes=\{\[([\s\S]*?)\]\}/.exec(layout);
  const layoutIds = tBlock ? [...tBlock[1].matchAll(/'([a-z][a-z0-9-]*)'/g)].map((m) => m[1]) : [];
  if (layoutIds.join() !== ids.join()) throw new Error(`app/layout.tsx themes [${layoutIds}] ≠ WORLDS [${ids}]`);
  const dm = /defaultTheme="([a-z][a-z0-9-]*)"/.exec(layout);
  if (!dm || !ids.includes(dm[1])) throw new Error('app/layout.tsx: defaultTheme is not a world');
  const defaultTheme = dm[1];

  // colours + ornament: :root first, then each world's own rule
  const rootVars = new Map();
  const perWorld = Object.fromEntries(ids.map((w) => [w, new Map()]));
  for (const file of ['styles/tokens.css', 'styles/brand.css']) {
    for (const { sel, body } of topRules(read(file))) {
      const names = worldsOf(sel);
      if (!names) continue;
      for (const n of names) {
        if (n !== null && !ids.includes(n)) throw new Error(`${file}: [data-theme=${n}] is not in WORLDS`);
        for (const [k, v] of ozDecls(body)) {
          const target = n === null ? rootVars : perWorld[n];
          if (target.has(k) && target.get(k) !== v) throw new Error(`${k} for ${n ?? ':root'} is set twice with different values`);
          target.set(k, v);
        }
      }
    }
  }
  for (const [k, v] of perWorld[defaultTheme]) if (rootVars.has(k) && rootVars.get(k) !== v) throw new Error(`${k}: :root and ${defaultTheme} differ`);

  // light worlds: `.oz * { color-scheme: dark }` and `[data-theme='x'] .oz * { color-scheme: light }`
  let baseScheme = null;
  const scheme = {};
  for (const { sel, body } of topRules(read('styles/globals.css'))) {
    const cs = /color-scheme\s*:\s*(light|dark)\s*(;|$)/.exec(body);
    if (!cs) continue;
    if (sel === '.oz *') baseScheme = cs[1];
    else {
      const parts = sel.split(',').map((s) => s.trim());
      if (parts.every((p) => /^\[data-theme=(["'])[a-z][a-z0-9-]*\1\] \.oz \*$/.test(p)))
        for (const p of parts) scheme[/data-theme=["']([a-z][a-z0-9-]*)["']/.exec(p)[1]] = cs[1];
    }
  }
  if (!baseScheme) throw new Error('styles/globals.css: no `.oz * { color-scheme }`');

  // tone: the arms of tone_of
  const rs = read('root/src/switch.rs');
  const fn = /pub fn tone_of\([^)]*\)[^{]*\{([\s\S]*?)\n\}/.exec(rs);
  if (!fn) throw new Error('root/src/switch.rs: tone_of not found');
  const tones = Object.fromEntries([...fn[1].matchAll(/"([a-z][a-z0-9-]*)"\s*=>\s*"([^"]*)"/g)].map((m) => [m[1], m[2]]));

  const themes = {};
  for (const w of worlds) {
    const val = (k) => (perWorld[w.id].has(k) ? perWorld[w.id].get(k) : rootVars.get(k));
    const tokens = {};
    for (const c of COLOURS) {
      const v = val('--oz-' + c);
      if (v === undefined) throw new Error(`world ${w.id}: no --oz-${c}`);
      tokens[c] = v;
    }
    const rule = val('--oz-rule');
    const tick = val('--oz-tick');
    if (!/^(solid|dotted|dashed|double)$/.test(rule ?? '')) throw new Error(`world ${w.id}: --oz-rule ${rule}`);
    if (!/^[01]$/.test(tick ?? '')) throw new Error(`world ${w.id}: --oz-tick ${tick}`);
    tokens.rule = rule;
    tokens.tick = Number(tick);
    if (!tones[w.id]) throw new Error(`world ${w.id}: no tone in switch.rs`);
    themes[w.id] = { id: w.id, desc: w.desc, scheme: scheme[w.id] ?? baseScheme, tone: tones[w.id], tokens };
  }
  for (const k of Object.keys(tones)) if (!ids.includes(k)) throw new Error(`switch.rs tone_of has a world the app does not: ${k}`);

  const skin = JSON.parse(readFileSync(join(repo, 'src/skin.base.json'), 'utf8'));
  skin.themes = ids;
  skin.default = defaultTheme;

  let commit = null;
  try {
    commit = execFileSync('git', ['-C', app, 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    /* not a git checkout */
  }
  const sha = (b) => createHash('sha256').update(b).digest('hex');
  const source = {
    note: 'what pack/themes/ was imported from (src/extract.mjs); paths are relative to an app checkout',
    app_commit: commit,
    files: Object.fromEntries(sources.map((p) => [p, sha(readFileSync(join(app, p)))])),
  };
  return { skin, themes, source, ids };
}

const json = (o) => JSON.stringify(o, null, 2) + '\n';

function main() {
  const args = process.argv.slice(2);
  const checkOnly = args.includes('--check');
  const pos = args.filter((a) => !a.startsWith('--'));
  if (!pos[0]) {
    console.error('usage: extract.mjs <path to an app checkout> [--check]');
    process.exit(2);
  }
  const r = extract(resolve(pos[0]));
  const files = new Map([
    ['pack/skin.json', json(r.skin)],
    ['src/SOURCE.json', json(r.source)],
    ...r.ids.map((w) => [`pack/themes/${w}.json`, json(r.themes[w])]),
  ]);
  let stale = 0;
  for (const [p, text] of files) {
    const f = join(repo, p);
    const cur = existsSync(f) ? readFileSync(f, 'utf8') : null;
    if (cur === text) continue;
    stale++;
    if (checkOnly) console.log(`would change: ${p}`);
    else {
      mkdirSync(dirname(f), { recursive: true });
      writeFileSync(f, text);
      console.log(`wrote ${p}`);
    }
  }
  if (existsSync(join(repo, 'pack/themes')))
    for (const f of readdirSync(join(repo, 'pack/themes')))
      if (!files.has(`pack/themes/${f}`)) {
        stale++;
        if (checkOnly) console.log(`would remove: pack/themes/${f}`);
        else (unlinkSync(join(repo, 'pack/themes', f)), console.log(`removed pack/themes/${f}`));
      }
  console.log(stale ? (checkOnly ? `${stale} file(s) out of date` : `${stale} file(s) written`) : 'up to date');
  process.exit(checkOnly && stale ? 1 : 0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
