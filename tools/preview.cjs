// node tools/preview.cjs <out.png>      env PW = the playwright package dir
// preview.webp (3:2): today's MAIN page (tools/main-aether.png, a 360×640 twin render) beside the eight worlds,
// drawn from themes/*.json. Then: python3 tools/to_webp.py <out.png> preview.webp
const fs = require('fs');
const path = require('path');
const { chromium } = require(process.env.PW || 'playwright');
const root = path.resolve(__dirname, '..');
const skin = JSON.parse(fs.readFileSync(path.join(root, 'skin.json'), 'utf8'));
const shot = fs.readFileSync(path.join(__dirname, 'main-aether.png')).toString('base64');
const cards = Object.keys(skin.themes)
  .map((w) => {
    const v = JSON.parse(fs.readFileSync(path.join(root, skin.themes[w]), 'utf8')).vars;
    const dots = ['success', 'active', 'danger', 'info'].map((k) => `<i style="background:${v['--oz-' + k]}"></i>`).join('');
    return `<div class="c" style="background:${v['--oz-bg']};color:${v['--oz-text']};border-color:${v['--oz-border']}">
      <div class="s" style="background:${v['--oz-surface']};border:1px ${v['--oz-rule'] || 'solid'} ${v['--oz-border']}"><b>${w}</b><span style="color:${v['--oz-dim']}">${v['--oz-rule']}${v['--oz-tick'] === '1' ? ' · ticks' : ''}</span></div>
      <div class="d">${dots}</div></div>`;
  })
  .join('');
const html = `<!doctype html><meta charset=utf-8><style>
*{box-sizing:border-box;margin:0}body{width:900px;height:600px;background:#07080e;color:#e9ebf5;font:14px/1.3 ui-monospace,Menlo,Consolas,monospace;display:flex;gap:22px;padding:20px}
.p{width:315px;height:560px;border:1px solid rgba(196,204,255,.18);flex:none;overflow:hidden}.p img{width:315px;height:560px;display:block}
.r{flex:1;display:flex;flex-direction:column}.h{font-size:26px;letter-spacing:.04em;margin:4px 0 2px}.t{color:#8b90a8;font-size:13px;margin-bottom:14px}
.g{display:grid;grid-template-columns:1fr 1fr;gap:10px;flex:1}
.c{border:1px solid;padding:10px;display:flex;flex-direction:column;justify-content:space-between}
.s{padding:8px 10px;display:flex;justify-content:space-between;font-size:13px}.s b{font-weight:600}.d{display:flex;gap:6px}.d i{width:14px;height:14px;border-radius:50%;display:block}
</style><div class=p><img src="data:image/png;base64,${shot}"></div>
<div class=r><div class=h>yggdrasil</div><div class=t>today's look · 8 worlds · no stage</div><div class=g>${cards}</div></div>`;
(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 900, height: 600 } });
  await page.setContent(html);
  await page.screenshot({ path: process.argv[2] });
  await b.close();
})();
