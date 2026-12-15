// Abre o painel, carrega CSV, tira screenshots e corre o axe. Uso: node tests/panel_test.js <url> <pasta> <csv...>
const path = require('path'), fs = require('fs');
const NM = process.env.NODE_PATH_TOOLS;
const puppeteer = require(path.join(NM, 'puppeteer-core'));
const axeSource = fs.readFileSync(path.join(NM, 'axe-core/axe.min.js'), 'utf8');
const [,, url, out, ...files] = process.argv;
(async () => {
  const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new' });
  const errs = []; let p;
  for (const w of [390, 1280]) {
    p = await b.newPage();
    p.on('pageerror', e => errs.push(e.message));
    await p.setViewport({ width: w, height: 900 });
    await p.goto(url, { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => !document.getElementById('loader').hidden || !document.getElementById('dashboard').hidden);
    await p.waitForSelector('#files');
    const input = await p.$('#files'); await input.uploadFile(...files);
    await p.waitForSelector('#dashboard:not([hidden])');
    await p.screenshot({ path: `${out}/panel-${w}.png`, fullPage: true });
  }
  // filtro: só histórico
  await p.select('#origin', 'qsm');
  await p.screenshot({ path: `${out}/panel-qsm.png`, fullPage: true });
  const kpis = await p.$$eval('.kpi', ks => ks.map(k => k.innerText.replace(/\s+/g, ' ')));
  await p.evaluate(axeSource);
  const r = await p.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }));
  console.log(JSON.stringify({ kpis, errs, violations: r.violations.map(v => [v.id, v.nodes.length, v.help]) }, null, 1));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
