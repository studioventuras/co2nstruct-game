// Joga o jogo inteiro no Chrome headless: estratégia escolhida, screenshots, erros de consola e axe (WCAG 2.1 AA).
// Uso: node tests/playtest.js <url> <lang-path> <estrategia: max|cheap|random> <largura> <pasta-screens>
const path = require('path');
const NM = process.env.NODE_PATH_TOOLS;
const puppeteer = require(path.join(NM, 'puppeteer-core'));
const axeSource = require('fs').readFileSync(path.join(NM, 'axe-core/axe.min.js'), 'utf8');
const [,, base, langPath = '', strategy = 'max', width = '1280', out = '/tmp'] = process.argv;

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new' });
  const page = await browser.newPage();
  await page.setViewport({ width: +width, height: 900 });
  const errors = []; const violations = {};
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(base + langPath, { waitUntil: 'networkidle0' });
  let shot = 0, guard = 0;
  const snap = async (name) => { await page.screenshot({ path: `${out}/${String(++shot).padStart(2, '0')}-${name}.png`, fullPage: true }); };
  const axe = async (label) => {
    await page.evaluate(axeSource);
    const r = await page.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }));
    r.violations.forEach(v => { violations[v.id] = violations[v.id] || { impact: v.impact, help: v.help, where: new Set() }; violations[v.id].where.add(label); });
  };
  const kindOf = () => page.evaluate(() => (document.querySelector('#game section') || {}).className || '');
  await page.waitForSelector('.nav .btn', { timeout: 10000 }).catch(async () => { console.error('NO NAV', await page.evaluate(() => document.body.innerHTML.slice(0, 400))); });
  await snap('intro'); await axe('intro');
  await page.$eval('.nav .btn', e => e.click());
  const log = [];
  while (guard++ < 80) {
    const kind = await kindOf();
    if (kind.includes('card-ending')) { await snap('ending'); await axe('ending'); break; }
    if (kind.includes('card-result')) {
      const txt = await page.evaluate(() => document.querySelector('.stats').innerText.replace(/\s+/g, ' '));
      log.push('RESULT ' + txt); await snap('result'); await axe('result');
      await page.$eval('.nav .btn', e => e.click()); continue;
    }
    if (kind.includes('card-intro')) { await snap('phase-intro'); await page.$eval('.nav .btn', e => e.click()); continue; }
    if (kind.includes('card-profile')) { await snap('profile'); await axe('profile'); await page.$eval('label.profile:nth-of-type(2) input', e => e.click()); }
    if (kind.includes('card-question') || kind.includes('card-bonus')) {
      const opts = await page.$$eval('label.choice', ls => ls.map((l, i) => ({ i, blocked: l.classList.contains('is-blocked'), cost: (l.querySelector('.effort-chip') || {}).innerText || '' })));
      const ok = opts.filter(o => !o.blocked);
      const points = await page.evaluate(() => {
        // pontos de cada opção visível, lidos do conteúdo embutido (só para a estratégia de teste)
        const s = window.GAME_CONTENT.phases.flatMap(p => p.screens).find(x => document.querySelector('input[name="q' + x.id + '"]'));
        return [...document.querySelectorAll('label.choice input')].map(inp => s.answers.find(a => a.i == inp.value).points);
      });
      let pick;
      if (strategy === 'max') pick = ok.sort((a, b) => points[b.i] - points[a.i])[0];
      else if (strategy === 'cheap') pick = ok.sort((a, b) => parseFloat(a.cost.replace(/[^\d.,]/g, '').replace(',', '.') || 0) - parseFloat(b.cost.replace(/[^\d.,]/g, '').replace(',', '.') || 0))[0];
      else pick = ok[Math.floor(Math.random() * ok.length)];
      const blockedCount = opts.length - ok.length;
      if (shot < 6 && kind.includes('card-question')) { await snap('question-before'); await axe('question'); }
      await page.$eval(`label.choice:nth-of-type(${pick.i + 1}) input`, e => e.click());
      if (blockedCount && !log.some(l => l.startsWith('BLOCKED'))) { log.push('BLOCKED first seen'); await snap('question-blocked'); await axe('question-blocked'); }
      if (shot < 8 && kind.includes('card-question')) await snap('question-selected');
      if (kind.includes('card-bonus') && !log.includes('bonus')) { log.push('bonus'); await snap('bonus'); }
    }
    await page.$eval('.nav .btn-next', e => e.click());
  }
  const hud = await page.evaluate(() => document.querySelector('.scorecard') && document.querySelector('.scorecard').innerText.replace(/\s+/g, ' '));
  console.log(JSON.stringify({ strategy, width, log, scorecard: hud, errors, violations: Object.fromEntries(Object.entries(violations).map(([k, v]) => [k, { impact: v.impact, help: v.help, where: [...v.where] }])) }, null, 1));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
