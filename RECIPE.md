# RECIPE — yggdrasil, today's look as a skin (for an agent)

This repo is the **built-in skin** of the `ygg-skin/1` contract (`contract/` in the ygg-skin repo): what the app looks
like when no other skin is worn. Kind **plain**: no stage (`slots: []`), so the app's own UI is the presence. What the
pack carries is the app's **eight worlds**, one theme file each. It is data only: no code, no CSS, no script.
The app maps `tokens` → `--oz-*` itself; the shape of every control (`brand.css`), the font and the icons stay in the app.

## Layout (ADDENDUM 7)
```
pack/                 exactly what ships; nothing outside it reaches the app
  skin.json           id yggdrasil, kind plain, slots [], themes [8 ids], default aether
  themes/<id>.json    { id, desc, scheme: light|dark, tone, tokens: { bg surface surface-hover border text dim
                        success active danger info rule tick } }
  preview.webp        3:2, ≤ 200 KB
PACK.sha256           sha256sum lines `<hex>  <path under pack/>`, bytewise sorted, LF. sha256 of THIS FILE = the pack id
RECIPE.md  conformance.json   (kit result; not in the pack)
src/skin.base.json    the fixed fields of pack/skin.json
src/extract.mjs       app checkout → pack/themes, pack/skin.json, src/SOURCE.json
src/SOURCE.json       the app commit + sha256 of every app file the import read
tests/values.test.mjs
tools/preview.cjs, tools/to_webp.py, tools/main-aether.png   the preview
```
Where each field comes from in today's app (one world was written in up to 7 places; this is the one file now):
`tokens.bg…info` ← `styles/tokens.css` · `rule`, `tick` ← `styles/brand.css` · `scheme` ← `styles/globals.css`
(`[data-theme=drift|utopia] .oz * { color-scheme: light }`, else dark) · `id`, `desc` ← `lib/world-seed.ts WORLDS` ·
`tone` ← `root/src/switch.rs tone_of` · `default` ← `app/layout.tsx defaultTheme` (aether). A theme's `tick` is 0/1 and
`rule` one of solid/dotted/dashed/double. Chrome-scale constants (`--oz-gap`, `--oz-line` …) are the app's, not a world's.
The old `words.json` is gone: words wait for v1.1 (one words file in the app), and are optional until then.

## Change a world, add a world
1. Edit `pack/themes/<id>.json` (a new world also: its id in `pack/skin.json` `themes`, and in `src/skin.base.json`
   nothing — `extract` writes the list from the app; by hand, keep the order the app lists them).
2. Bump `version` in `src/skin.base.json` and `pack/skin.json`, rebuild the preview if the look changed
   (`node tools/preview.cjs out.png && python3 tools/to_webp.py out.png pack/preview.webp`).
3. `<ygg-skin>/kit/ygg-skin pack .` (writes PACK.sha256), `kit/ygg-skin check .` (writes conformance.json),
   `node --test tests/`, secret scan, commit, tag `v<version>`.
4. A reviewed line in `ygg-skin/registry.json`, then the app re-pins it (`scripts/skin-pin.sh <ygg-skin commit> <this
   commit>`) — that is the ONLY writer of the app's copy, its `tokens.css`, world lists and the brain's list.
   A new world needs an app release.

`src/extract.mjs` is the one-way import that made these files from the app as it was on 12-20 (`--check` says whether the
app still says the same). After the first pin the pack is the source and the app's files are generated from it.

## Tests (`YGG_APP=<app checkout root> YGG_SKIN_PLAYWRIGHT=<playwright dir> node --test tests/`)
Pack shape · PACK.sha256 (every line true, sorted, LF) · extract `--check` · desc/tone/scheme equal the app's by a second
parser · every token equals what **Chromium** computes (`getComputedStyle`, `--oz-<token>` on `<html data-theme=w>`) from
the app's own tokens.css + brand.css, and no var the CSS sets is missing. Without `YGG_APP` the app comparisons skip.

## Voice
None. The default voice (`af_heart`) is the speech server's own default (`TTS_VOICE_EN`), not the look's.

## Preview
`tools/main-aether.png` = MAIN on a twin rig (scratch brain, mock model, root named "home"; no real names). `tools/preview.cjs`
composes it with the eight worlds drawn from the themes (900×600, 3:2).
