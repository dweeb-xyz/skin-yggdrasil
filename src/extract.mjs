#!/usr/bin/env node
// extract.mjs <path to an app checkout> [--keys <words-keys.json>] [--check]
//
// Reads today's look out of the app — styles/tokens.css (the eight worlds' palettes), styles/brand.css (the world
// ornament: --oz-rule, --oz-tick), lib/world-seed.ts (the world ids, in order), app/layout.tsx (the default world) —
// and writes the pack's generated files:
//   themes/<world>.json   { "name": "<world>", "vars": { "--oz-*": "<value exactly as the CSS has it>" } }
//   words.json            every key of the host's kit/words-keys.json, with today's word
//   skin.json             src/skin.base.json + themes + defaultTheme
//   src/SOURCE.json       which app commit and which source bytes this came from
// Same input → same bytes. `--check` writes nothing and exits 1 if a file would change.
// No dependencies.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..');

// ---------------------------------------------------------------- css
/** strip /* comments *​/ */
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
    const body = src.slice(open + 1, j - 1);
    // a `;`-terminated statement (@import …;) before the head belongs to nobody
    const sel = head.slice(head.lastIndexOf(';') + 1).trim();
    if (sel && !sel.startsWith('@')) out.push({ sel, body });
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

/** the world a selector list names: ':root' → null (the base), "[data-theme='x']" → 'x'; any other selector → undefined */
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

// ---------------------------------------------------------------- main
export function extract(app, keysFile) {
  const rd = (p) => readFileSync(join(app, p), 'utf8');
  const sources = ['styles/tokens.css', 'styles/brand.css', 'lib/world-seed.ts', 'app/layout.tsx'];
  for (const p of sources) if (!existsSync(join(app, p))) throw new Error(`not an app checkout: no ${p} in ${app}`);

  // the worlds: ids in the order the app lists them
  const seed = rd('lib/world-seed.ts');
  const wBlock = /export const WORLDS = \[([\s\S]*?)\] as const;/.exec(seed);
  if (!wBlock) throw new Error('lib/world-seed.ts: WORLDS not found');
  const ids = [...wBlock[1].matchAll(/\{\s*id:\s*'([a-z][a-z0-9-]*)'/g)].map((m) => m[1]);
  if (ids.length === 0) throw new Error('lib/world-seed.ts: WORLDS has no ids');
  // layout.tsx must agree with it: the same list given to ThemeProvider, and the default world
  const layout = rd('app/layout.tsx');
  const tBlock = /themes=\{\[([\s\S]*?)\]\}/.exec(layout);
  const layoutIds = tBlock ? [...tBlock[1].matchAll(/'([a-z][a-z0-9-]*)'/g)].map((m) => m[1]) : [];
  if (layoutIds.join() !== ids.join()) throw new Error(`app/layout.tsx themes [${layoutIds}] ≠ WORLDS [${ids}]`);
  const dm = /defaultTheme="([a-z][a-z0-9-]*)"/.exec(layout);
  if (!dm || !ids.includes(dm[1])) throw new Error('app/layout.tsx: defaultTheme is not a world');
  const defaultTheme = dm[1];

  // the cascade: :root first, then each world's own rule, tokens.css then brand.css (the app's import order is
  // globals.css's; both files only set vars, so a var set in both would be a conflict — refused)
  const base = new Map(); // var → value, from :root
  const perWorld = Object.fromEntries(ids.map((w) => [w, new Map()]));
  const tokenVars = [];
  const seen = new Map(); // var → file that set it for a world/base
  for (const file of ['styles/tokens.css', 'styles/brand.css']) {
    for (const { sel, body } of topRules(rd(file))) {
      const names = worldsOf(sel);
      if (!names) continue; // other selectors (components, .oz-white …) are not a world
      const decls = ozDecls(body);
      for (const n of names) {
        if (n !== null && !ids.includes(n)) throw new Error(`${file}: [data-theme=${n}] is not in WORLDS`);
        for (const [k, v] of decls) {
          const target = n === null ? base : perWorld[n];
          if (target.has(k) && seen.get(`${n}\0${k}`) !== file) throw new Error(`${k} for ${n ?? ':root'} is set in two files`);
          if (target.has(k) && target.get(k) !== v) throw new Error(`${k} for ${n ?? ':root'} is set twice with different values`);
          target.set(k, v);
          seen.set(`${n}\0${k}`, file);
          if (file === 'styles/tokens.css' && !tokenVars.includes(k)) tokenVars.push(k);
        }
      }
    }
  }
  // a var belongs to the look when it is a palette var (tokens.css) or varies by world (a per-world rule sets it);
  // chrome-scale constants that only :root sets (--oz-gap …) are the app's layout, not the skin's
  const varying = new Set(ids.flatMap((w) => [...perWorld[w].keys()]));
  const names = [...new Set([...tokenVars, ...[...base.keys()].filter((k) => varying.has(k)), ...varying])];
  const themes = {};
  for (const w of ids) {
    const vars = {};
    for (const k of names) {
      const v = perWorld[w].has(k) ? perWorld[w].get(k) : base.get(k);
      if (v === undefined) throw new Error(`world ${w}: no value for ${k}`);
      vars[k] = v;
    }
    themes[w] = { name: w, vars };
  }
  // aether is the :root of tokens.css too: its own rule must say what :root says
  for (const [k, v] of perWorld[defaultTheme]) if (base.has(k) && base.get(k) !== v) throw new Error(`${k}: :root and ${defaultTheme} differ`);

  // the words: the host's key list with today's word for each
  const keys = JSON.parse(readFileSync(keysFile, 'utf8')).keys;
  const words = {};
  for (const [k, e] of Object.entries(keys)) {
    if (typeof e.default !== 'string' || !e.default) throw new Error(`words key ${k}: no default`);
    words[k] = e.default;
  }

  const skin = JSON.parse(readFileSync(join(repo, 'src/skin.base.json'), 'utf8'));
  skin.themes = Object.fromEntries(ids.map((w) => [w, `themes/${w}.json`]));
  skin.defaultTheme = defaultTheme;

  let commit = null;
  try {
    commit = execFileSync('git', ['-C', app, 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    /* not a git checkout */
  }
  const sha = (b) => createHash('sha256').update(b).digest('hex');
  const source = {
    note: 'what themes/ and words.json were generated from (src/extract.mjs); the app paths are relative to an app checkout',
    app_commit: commit,
    files: Object.fromEntries(sources.map((p) => [p, sha(readFileSync(join(app, p)))])),
    words_keys: sha(readFileSync(keysFile)),
  };
  return { skin, themes, words, source, ids };
}

const json = (o) => JSON.stringify(o, null, 2) + '\n';

function main() {
  const args = process.argv.slice(2);
  const checkOnly = args.includes('--check');
  const ki = args.indexOf('--keys');
  const keysFile = resolve(ki >= 0 ? args[ki + 1] : join(repo, '../ygg-skin/kit/words-keys.json'));
  const pos = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--keys');
  if (!pos[0]) {
    console.error('usage: extract.mjs <path to an app checkout> [--keys <words-keys.json>] [--check]');
    process.exit(2);
  }
  const r = extract(resolve(pos[0]), keysFile);
  const files = new Map([
    ['skin.json', json(r.skin)],
    ['words.json', json(r.words)],
    ['src/SOURCE.json', json(r.source)],
    ...r.ids.map((w) => [`themes/${w}.json`, json(r.themes[w])]),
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
  // a theme file of a world the app no longer has goes away
  if (existsSync(join(repo, 'themes')))
    for (const f of readdirSync(join(repo, 'themes')))
      if (!files.has(`themes/${f}`)) {
        stale++;
        if (checkOnly) console.log(`would remove: themes/${f}`);
        else (unlinkSync(join(repo, 'themes', f)), console.log(`removed themes/${f}`));
      }
  console.log(stale ? (checkOnly ? `${stale} file(s) out of date` : `${stale} file(s) written`) : 'up to date');
  process.exit(checkOnly && stale ? 1 : 0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
