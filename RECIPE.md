# RECIPE — yggdrasil, today's look as a skin (for an agent)

This repo is the **built-in skin** of the `ygg-skin/1` contract (`spec/ygg-skin-1.md` in the ygg-skin repo): what the
app looks like when no other skin is worn. It has **no stage** (`slots: {}`): its presence is the app's own UI. What
it carries are the app's **eight worlds** as themes, and the app's own words. Nothing in the pack is hand-written
except `skin.json`'s fixed fields (`src/skin.base.json`) and the preview.

## Pack and not-pack
Pack (what the host installs and the pack hash covers): `skin.json`, `themes/<world>.json` ×8, `words.json`,
`preview.webp`. Not pack: `src/`, `tests/`, `tools/`, `RECIPE.md`, `conformance.json`.

## The files
```
src/skin.base.json   the fixed fields of skin.json (id, name, version, kind, slots {}, looks [], channels [], poses [])
src/extract.mjs      app checkout → themes/*.json, words.json, skin.json (+ themes, defaultTheme), src/SOURCE.json
src/SOURCE.json      the app commit and the sha256 of every source file the extract read
themes/<world>.json  { "name": "<world>", "vars": { "--oz-*": "<value exactly as the app's CSS has it>" } }
words.json           every key of the host's kit/words-keys.json, with today's word
tests/values.test.mjs
tools/preview.cjs, tools/to_webp.py, tools/main-aether.png   preview.webp (3:2)
```
A theme = the ten palette vars of the world (`--oz-bg surface surface-hover border text dim success active danger info`,
styles/tokens.css) + the two ornament vars (`--oz-rule`: solid/dotted/dashed/double, `--oz-tick`: 0/1, styles/brand.css).
Chrome-scale constants that only `:root` sets (`--oz-gap`, `--oz-line` …) are the app's layout, not part of a world.
Drift and utopia are the light worlds; there are no dark/light pairs — each world is one mode.
`defaultTheme` = the `defaultTheme` of the app's ThemeProvider (`app/layout.tsx`): `aether`.

## When the app's worlds change
```
node src/extract.mjs <app checkout>            # rewrites themes/, words.json, skin.json, src/SOURCE.json
node src/extract.mjs <app checkout> --check    # exit 1 and a list if anything would change
YGG_APP=<app checkout> YGG_SKIN_PLAYWRIGHT=<playwright dir> node --test tests/
node <ygg-skin>/kit/check .                    # writes conformance.json
```
extract refuses an app whose `app/layout.tsx` themes ≠ `lib/world-seed.ts` WORLDS, or a var set twice with different
values. A world added in the app = a new `themes/<id>.json` and a line in `skin.json` `themes` (extract does both);
bump `version` in `src/skin.base.json`, rebuild the preview, commit, and add the new commit + pack hash to the
registry (and to the app's `branch/skins-builtin.json`).
The values test asks **Chromium** what `getComputedStyle` says for every var on `<html data-theme=world>` with the
app's own tokens.css + brand.css loaded — a second reading of the same CSS, not the extractor's parser.

## Voice
None. The app's default voice (`af_heart`) is the speech server's own default (env `TTS_VOICE_EN`), not a choice of the
look; a skin voice would pin it over a root's own. A skin with no `voice` leaves the host's voice as it is.

## Preview
`tools/main-aether.png` is a 360×640 (×2) render of MAIN on a twin rig with a scratch brain (a mock model; no real
names, no host). `node tools/preview.cjs out.png && python3 tools/to_webp.py out.png preview.webp` composes it with
the eight worlds drawn from the themes (900×600, 3:2 as the kit requires).

## conformance.json
Written by `kit/check`. The kit of ygg-skin 38d2f6d did not accept a stage-less skin (schema wants `slots.presence`, a
look, a pose; themes must be looks; theme files flat). This one was written by a scratch copy of that kit with exactly
those rules relaxed (`slots` may be `{}`, `looks`/`poses` may be empty, `defaultTheme`, themes are `{name, vars}`, no
run checks without a stage). Re-run it with the real kit once ygg-skin carries stage-less support; the pack hash does
not change (conformance.json is not in the pack).
