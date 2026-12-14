/*
 * CO₂nstruct Serious Game — motor do jogo.
 * Sem dependências: lê o conteúdo da língua (window.GAME_CONTENT) e as regras (window.GAME_CONFIG),
 * ambos embutidos na página pelo tools/build_site.py.
 *
 * Fluxo, igual ao do QSM: para cada fase -> tela de abertura -> telas (info, perfil, perguntas, bónus)
 * -> resultado da fase. No fim da fase 3, o final escolhido pela soma das três fases.
 * Pontuação incremental: cada fase guarda os seus pontos; os ecrãs mostram a soma acumulada.
 */
(function () {
  'use strict';

  var C = window.GAME_CONTENT;
  var CFG = window.GAME_CONFIG;
  var UI = C.ui;
  var STORE_KEY = 'co2nstruct-game-v1';
  var app = document.getElementById('game');
  var live = document.getElementById('live');
  var assetBase = document.documentElement.getAttribute('data-base') || '';

  // ---------- estado ----------
  var state = load() || fresh();

  function fresh() {
    return { phase: 1, step: -1, answers: {}, profile: null, sid: Math.random().toString(36).slice(2, 10), done: [] };
  }
  function save() {
    try { sessionStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* modo privado: o jogo continua sem guardar */ }
  }
  function load() {
    try { return JSON.parse(sessionStorage.getItem(STORE_KEY)); } catch (e) { return null; }
  }

  // ---------- regras ----------
  function phaseData(n) { return C.phases[n - 1]; }
  function questions() {
    var list = [];
    C.phases.forEach(function (p) {
      p.screens.forEach(function (s) { if (s.kind === 'question') list.push({ phase: p.n, screen: s }); });
    });
    return list;
  }
  var ALL_Q = questions();

  function cost(phase, tier) {
    if (!CFG.effort.enabled || !tier) return 0;
    return CFG.effort.costs[String(phase)][String(tier)];
  }
  function answerOf(screen) {
    var i = state.answers[screen.id];
    return i === undefined ? null : screen.answers.filter(function (a) { return a.i === i; })[0];
  }
  function effortSpent(exceptId) {
    var total = 0;
    ALL_Q.forEach(function (q) {
      if (q.screen.id === exceptId) return;
      var a = answerOf(q.screen);
      if (a) total += cost(q.phase, a.tier);
    });
    return round(total);
  }
  function minCost(q) {
    return Math.min.apply(null, q.screen.answers.map(function (a) { return cost(q.phase, a.tier); }));
  }
  // esforço que precisa de ficar guardado para as perguntas ainda sem resposta (fora a atual)
  function reserveFor(exceptId) {
    var total = 0;
    ALL_Q.forEach(function (q) {
      if (q.screen.id !== exceptId && state.answers[q.screen.id] === undefined) total += minCost(q);
    });
    return total;
  }
  function affordable(phase, screen, ans) {
    if (!CFG.effort.enabled) return true;
    var after = effortSpent(screen.id) + cost(phase, ans.tier);
    var limit = CFG.effort.pool - (CFG.effort.guard === 'reserve' ? reserveFor(screen.id) : 0);
    return after <= limit + 1e-9;
  }
  function phasePoints(n) {
    var total = 0;
    phaseData(n).screens.forEach(function (s) {
      if (!s.answers) return;
      var a = answerOf(s);
      if (a) total += a.points;
    });
    return total;
  }
  function phaseEffort(n) {
    var total = 0;
    phaseData(n).screens.forEach(function (s) {
      if (s.kind !== 'question') return;
      var a = answerOf(s);
      if (a) total += cost(n, a.tier);
    });
    return round(total);
  }
  function totalPoints(upTo) {
    var t = 0;
    for (var n = 1; n <= upTo; n++) t += phasePoints(n);
    return t;
  }
  function remaining() { return round(CFG.effort.pool - effortSpent(null)); }
  function round(x) { return Math.round(x * 10) / 10; }

  // ---------- utilidades de texto ----------
  function fmt(key, vars) {
    return (UI[key] || key).replace(/\{(\w+)\}/g, function (_, k) { return vars && vars[k] !== undefined ? vars[k] : ''; });
  }
  function num(x) { return Number(x).toLocaleString(document.documentElement.lang, { maximumFractionDigits: 1 }); }
  function fillTokens(html) {
    return html
      .replace(/\{\{sum:([\d,]+)\}\}/g, function (_, list) {
        return '<span class="score-value">' + num(list.split(',').reduce(function (t, n) { return t + phasePoints(+n); }, 0)) + '</span>';
      })
      .replace(/\{\{p:(\d)\}\}/g, function (_, n) { return '<span class="score-value">' + num(phasePoints(+n)) + '</span>'; });
  }
  function el(tag, attrs, children) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'html') e.innerHTML = attrs[k];
      else if (k === 'text') e.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) e.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function announce(msg) {
    live.textContent = '';
    window.setTimeout(function () { live.textContent = msg; }, 50);
  }
  // embaralha as respostas uma vez por pergunta (o QSM tinha "random" nas respostas); a ordem fica guardada
  function order(screen) {
    state.order = state.order || {};
    if (!state.order[screen.id]) {
      var idx = screen.answers.map(function (a) { return a.i; });
      for (var i = idx.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1)); var t = idx[i]; idx[i] = idx[j]; idx[j] = t;
      }
      state.order[screen.id] = idx;
    }
    return state.order[screen.id].map(function (i) { return screen.answers.filter(function (a) { return a.i === i; })[0]; });
  }

  // ---------- estatísticas anónimas ----------
  function track(event, extra) {
    if (!CFG.tracking.enabled) return;
    var payload = { event: event, lang: C.lang, sid: state.sid, profile: state.profile };
    Object.keys(extra || {}).forEach(function (k) { payload[k] = extra[k]; });
    try {
      var body = JSON.stringify(payload);
      if (navigator.sendBeacon) navigator.sendBeacon(CFG.tracking.url, new Blob([body], { type: 'application/json' }));
    } catch (e) { /* estatística nunca pode travar o jogo */ }
  }

  // ---------- componentes ----------
  function hud(n) {
    var r = remaining();
    var pct = Math.max(0, Math.min(100, r / CFG.effort.pool * 100));
    var score = totalPoints(n);
    var low = pct <= 25 ? ' is-low' : '';
    return el('div', { class: 'hud', role: 'group', 'aria-label': fmt('phase_label', { n: n }) }, [
      el('p', { class: 'hud-phase', text: fmt('phase_label', { n: n }) }),
      el('div', { class: 'hud-stat hud-score' }, [
        el('span', { class: 'hud-label', text: UI.score_label }),
        el('span', { class: 'hud-value', text: num(score) + ' ' + UI.points_unit })
      ]),
      CFG.effort.enabled ? el('div', { class: 'hud-stat hud-effort' + low }, [
        el('span', { class: 'hud-label', id: 'effort-label', text: UI.effort_label }),
        el('div', { class: 'effort-meter', role: 'meter', 'aria-labelledby': 'effort-label',
          'aria-valuemin': 0, 'aria-valuemax': CFG.effort.pool, 'aria-valuenow': r,
          'aria-valuetext': fmt('effort_left', { r: num(r), t: num(CFG.effort.pool) }) }, [
          el('span', { class: 'effort-fill', style: 'width:' + pct + '%' })
        ]),
        el('span', { class: 'hud-value', text: CFG.effort.show_total ? fmt('effort_left', { r: num(r), t: num(CFG.effort.pool) }) : num(r) })
      ]) : null
    ]);
  }

  function progress(p, step) {
    var total = p.screens.length;
    return el('div', { class: 'progress', role: 'progressbar', 'aria-label': UI.progress_label,
      'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': step + 1 }, [
      el('span', { class: 'progress-fill', style: 'width:' + ((step + 1) / total * 100) + '%' })
    ]);
  }

  function nav(opts) {
    var row = el('div', { class: 'nav' });
    if (opts.prev) row.appendChild(el('button', { type: 'button', class: 'btn btn-outline btn-prev', onclick: opts.prev }, [
      el('span', { 'aria-hidden': 'true', text: '←' }), opts.prevLabel
    ]));
    var next = el('button', { type: 'button', class: 'btn btn-primary btn-next', onclick: opts.next }, [opts.nextLabel, el('span', { 'aria-hidden': 'true', text: '→' })]);
    if (opts.disabled) {
      next.setAttribute('aria-disabled', 'true');
      next.setAttribute('aria-describedby', 'next-hint');
    }
    row.appendChild(next);
    return row;
  }

  function heading(level, text, cls) {
    return el('h' + level, { class: cls || 'screen-title', tabindex: '-1', html: text });
  }

  // ---------- telas ----------
  function render() {
    save();
    var same = state._noFocus;   // true = mesma tela redesenhada (ex.: escolha de resposta)
    state._noFocus = false;
    var keepY = window.scrollY;
    app.style.minHeight = app.offsetHeight + 'px';   // evita o salto de altura durante a troca
    app.innerHTML = '';
    var p = phaseData(state.phase);
    var view;
    if (state.ending) view = endingView();
    else if (state.step === -1) view = introView(p);
    else if (state.step >= p.screens.length) view = resultView(p);
    else view = screenView(p, p.screens[state.step]);
    app.appendChild(view);
    app.style.minHeight = '';
    var h = app.querySelector('[tabindex="-1"]');
    if (same) {
      window.scrollTo(0, keepY);
    } else {
      // tela nova: volta ao topo e leva o foco ao título, para leitores de ecrã anunciarem a mudança
      window.scrollTo(0, 0);
      if (h) h.focus({ preventScroll: true });
    }
    document.title = (h ? h.textContent.trim().slice(0, 60) + ' – ' : '') + UI.site_title;
  }

  function introView(p) {
    var wrap = el('section', { class: 'card card-intro' });
    var tmp = el('div', { html: p.intro });
    var first = tmp.querySelector('h1');
    if (first) { first.setAttribute('tabindex', '-1'); first.classList.add('screen-title'); }
    wrap.appendChild(el('div', { class: 'rich' }, [].slice.call(tmp.childNodes)));
    if (state.phase === 1 && hasProgress()) {
      wrap.appendChild(el('div', { class: 'nav' }, [
        el('button', { type: 'button', class: 'btn btn-dark', onclick: resume }, [UI.resume]),
        el('button', { type: 'button', class: 'btn btn-outline', onclick: restart }, [UI.restart])
      ]));
    } else {
      wrap.appendChild(el('div', { class: 'nav' }, [
        el('button', { type: 'button', class: 'btn btn-dark', onclick: start }, [p.buttons.start_quiz_survey_text, el('span', { 'aria-hidden': 'true', text: '→' })])
      ]));
    }
    return wrap;
  }

  function hasProgress() { return Object.keys(state.answers).length > 0 || state.profile !== null; }
  function resume() {
    var saved = state.resume;
    state.phase = saved ? saved.phase : 1; state.step = saved ? saved.step : 0;
    render();
  }
  function restart() { state = fresh(); start(); }
  function start() {
    if (state.phase === 1) {
      var sid = state.sid;
      state = fresh(); state.sid = sid;
      track('start');
    }
    state.step = 0;
    render();
  }

  function screenView(p, s) {
    var wrap = el('section', { class: 'card card-' + s.kind });
    var top = el('div', { class: 'card-top' });
    if (state.step > 0) top.appendChild(el('button', { type: 'button', class: 'btn btn-outline btn-sm', onclick: back }, [
      el('span', { 'aria-hidden': 'true', text: '←' }), p.buttons.previous_button_text
    ]));
    top.appendChild(progress(p, state.step));
    wrap.appendChild(top);
    var gameStarted = s.kind === 'question' || s.kind === 'bonus';
    if (gameStarted) wrap.appendChild(hud(p.n));

    wrap.appendChild(heading(2, escapeText(s.title)));
    var body = el('div', { class: 'screen-body' + (s.image || s.kind === 'bonus' ? ' has-media' : '') });
    if (s.image) body.appendChild(el('div', { class: 'media' }, [el('img', { src: assetBase + s.image, alt: '', loading: 'lazy', decoding: 'async' })]));
    var main = el('div', { class: 'screen-main' });
    if (s.html) main.appendChild(el('div', { class: 'rich', html: s.html }));

    var selected = s.kind === 'profile' ? state.profile : state.answers[s.id];
    var needsChoice = s.kind === 'profile' || s.kind === 'question' || s.kind === 'bonus';

    if (s.kind === 'profile') main.appendChild(profileChoices(s));
    if (s.kind === 'question' || s.kind === 'bonus') main.appendChild(answerChoices(p, s));
    body.appendChild(main);
    wrap.appendChild(body);

    var last = state.step === p.screens.length - 1;
    var label = last ? p.buttons.submit_button_text : p.buttons.next_button_text;
    var missing = needsChoice && (selected === undefined || selected === null);
    wrap.appendChild(el('p', { id: 'next-hint', class: 'hint is-hidden', text: UI.choose_first }));
    wrap.appendChild(nav({ next: forward, nextLabel: label, disabled: missing }));
    return wrap;
  }

  function escapeText(t) { var d = document.createElement('div'); d.textContent = t; return d.innerHTML; }

  function answerChoices(p, s) {
    var fs = el('fieldset', { class: 'choices' });
    var legendText = (s.html ? s.html.replace(/<[^>]+>/g, ' ') : s.title).replace(/\s+/g, ' ').trim();
    fs.appendChild(el('legend', { class: 'visually-hidden', text: legendText }));
    order(s).forEach(function (a) {
      var id = 'q' + s.id + 'a' + a.i;
      var c = cost(p.n, a.tier);
      var checked = state.answers[s.id] === a.i;
      var ok = checked || affordable(p.n, s, a);
      var input = el('input', { type: 'radio', name: 'q' + s.id, id: id, value: a.i, checked: checked, disabled: !ok,
        'aria-describedby': a.tier ? id + 'c' : null });
      input.addEventListener('change', function () { choose(p, s, a); });
      var chip = null;
      if (a.tier && CFG.effort.enabled) {
        chip = el('span', { class: 'effort-chip tier-' + a.tier, id: id + 'c' }, [
          el('span', { class: 'chip-bars', 'aria-hidden': 'true' }, [el('i'), el('i'), el('i')]),
          el('span', { class: 'visually-hidden', text: UI['tier_' + a.tier] + ', ' }),
          fmt('effort_cost', { n: num(c) })
        ]);
      }
      var label = el('label', { for: id, class: 'choice' + (checked ? ' is-checked' : '') + (ok ? '' : ' is-blocked') }, [
        input,
        el('span', { class: 'choice-text', text: a.text }),
        chip,
        ok ? null : el('span', { class: 'choice-blocked', text: UI.not_enough })
      ]);
      fs.appendChild(label);
    });
    if (s.kind === 'question' && CFG.effort.guard === 'reserve' && CFG.effort.enabled) {
      var blocked = fs.querySelectorAll('.is-blocked').length;
      if (blocked) fs.appendChild(el('p', { class: 'hint', text: UI.reserve_hint }));
    }
    return fs;
  }

  function profileChoices(s) {
    var fs = el('fieldset', { class: 'choices profiles' });
    fs.appendChild(el('legend', { class: 'visually-hidden', text: s.title }));
    s.options.forEach(function (o) {
      var id = 'profile' + o.i;
      var checked = state.profile === o.i;
      var input = el('input', { type: 'radio', name: 'profile', id: id, value: o.i, checked: checked });
      input.addEventListener('change', function () {
        state.profile = o.i; state._noFocus = true; render();
        var again = document.getElementById(id); if (again) again.focus();
      });
      fs.appendChild(el('label', { for: id, class: 'profile' + (checked ? ' is-checked' : '') }, [
        input,
        el('img', { src: assetBase + o.image, alt: '', width: 120, height: 120, loading: 'lazy' }),
        el('span', { class: 'profile-caption', text: o.caption })
      ]));
    });
    return fs;
  }

  function choose(p, s, a) {
    state.answers[s.id] = a.i;
    state._noFocus = true;
    render();
    var again = document.getElementById('q' + s.id + 'a' + a.i);
    if (again) again.focus();
    announce(fmt('announce_select', {
      cost: num(cost(p.n, a.tier)), r: num(remaining()), t: num(CFG.effort.pool), s: num(totalPoints(p.n))
    }));
  }

  function back() {
    state.step = Math.max(0, state.step - 1);
    render();
  }

  function forward() {
    var p = phaseData(state.phase);
    var s = p.screens[state.step];
    var selected = s.kind === 'profile' ? state.profile : state.answers[s.id];
    if ((s.kind === 'profile' || s.kind === 'question' || s.kind === 'bonus') && (selected === undefined || selected === null)) {
      var hint = document.getElementById('next-hint');
      hint.classList.remove('is-hidden');
      announce(UI.choose_first);
      return;
    }
    state.step += 1;
    state.resume = { phase: state.phase, step: state.step };
    if (state.step >= p.screens.length) {
      if (state.done.indexOf(p.n) === -1) state.done.push(p.n);
      track('phase_end', { phase: p.n, points: phasePoints(p.n), effort: phaseEffort(p.n), total: totalPoints(p.n), remaining: remaining() });
    }
    render();
  }

  function resultView(p) {
    var r = p.result;
    var wrap = el('section', { class: 'card card-result' });
    if (p.endings) return endingView();
    wrap.appendChild(el('p', { class: 'badge', text: '✓ ' + fmt('phase_label', { n: p.n }) }));
    if (r.title) {
      wrap.appendChild(heading(1, escapeText(r.title)));
      wrap.appendChild(el('p', { class: 'lead', text: r.subtitle }));
      var stats = el('div', { class: 'stats' }, [
        stat(r.score_label, fillTokens(r.score), r.points_label, '1f3c6'),
        CFG.effort.enabled ? stat(UI.effort_remaining, num(remaining()), CFG.effort.show_total ? fmt('effort_left', { r: num(remaining()), t: num(CFG.effort.pool) }) : '', null, 'effort') : null
      ]);
      wrap.appendChild(stats);
      wrap.appendChild(el('p', { class: 'continue', text: r['continue'] }));
    } else {
      wrap.appendChild(el('div', { class: 'rich', html: fillTokens(r.html) }));
    }
    wrap.appendChild(el('div', { class: 'nav' }, [
      el('button', { type: 'button', class: 'btn btn-primary', onclick: function () {
        state.phase = r.target_phase || p.n + 1; state.step = -1; render();
      } }, [r.button.replace(/\s*→\s*$/, ''), el('span', { 'aria-hidden': 'true', text: '→' })])
    ]));
    return wrap;
  }

  function stat(label, valueHtml, unit, icon, kind) {
    var box = el('div', { class: 'stat' + (kind ? ' stat-' + kind : '') });
    if (icon) box.appendChild(el('span', { class: 'stat-icon', 'aria-hidden': 'true' }, [el('img', { src: assetBase + 'media/' + icon + '.svg', alt: '' })]));
    if (kind === 'effort') box.appendChild(el('span', { class: 'stat-icon stat-icon-effort', 'aria-hidden': 'true' }, [el('span', { class: 'chip-bars' }, [el('i'), el('i'), el('i')])]));
    box.appendChild(el('div', {}, [
      el('span', { class: 'stat-label', text: label }),
      el('span', { class: 'stat-value', html: valueHtml }),
      unit ? el('span', { class: 'stat-unit', text: unit }) : null
    ]));
    return box;
  }

  function endingView() {
    var last = C.phases[C.phases.length - 1];
    var total = totalPoints(C.phases.length);
    var end = last.endings.filter(function (e) { return total >= e.min && total <= e.max; })[0]
      || (total < last.endings[0].min ? last.endings[0] : last.endings[last.endings.length - 1]);
    if (!state.ending) {
      state.ending = true;
      track('game_end', { total: total, effort: effortSpent(null), ending: last.endings.indexOf(end) });
      save();
    }
    var wrap = el('section', { class: 'card card-ending' });
    if (end.icon) wrap.appendChild(el('div', { class: 'ending-icon', 'aria-hidden': 'true' }, [el('img', { src: assetBase + 'media/' + end.icon + '.svg', alt: '' })]));
    var tmp = el('div', { class: 'rich', html: fillTokens(end.html) });
    var h = tmp.querySelector('h1');
    if (h) { h.setAttribute('tabindex', '-1'); h.classList.add('screen-title'); }
    wrap.appendChild(tmp);
    // o placar entra antes do separador, para "Want to try a different strategy?" ficar junto do botão
    var hr = tmp.querySelector('hr');
    if (hr) tmp.insertBefore(scorecard(), hr); else wrap.appendChild(scorecard());
    wrap.appendChild(el('div', { class: 'nav nav-center' }, [
      el('button', { type: 'button', class: 'btn btn-dark', onclick: function () { state = fresh(); state.step = -1; render(); } }, [end.button])
    ]));
    return wrap;
  }

  function scorecard() {
    var rows = C.phases.map(function (p) {
      return el('tr', {}, [
        el('th', { scope: 'row', text: UI.col_phase + ' ' + p.n }),
        el('td', { text: num(phasePoints(p.n)) }),
        CFG.effort.enabled ? el('td', { text: num(phaseEffort(p.n)) }) : null
      ]);
    });
    rows.push(el('tr', { class: 'total' }, [
      el('th', { scope: 'row', text: UI.col_total }),
      el('td', { text: num(totalPoints(C.phases.length)) + ' / ' + num(CFG.score.max) }),
      CFG.effort.enabled ? el('td', { text: num(effortSpent(null)) + ' / ' + num(CFG.effort.pool) }) : null
    ]));
    // a tabela pode rolar na horizontal em telas estreitas: a região precisa de ser alcançável pelo teclado
    return el('div', { class: 'scorecard', role: 'region', tabindex: '0', 'aria-labelledby': 'scorecard-title' }, [
      el('h2', { id: 'scorecard-title', text: UI.scorecard }),
      el('table', { 'aria-labelledby': 'scorecard-title' }, [
        el('thead', {}, [el('tr', {}, [
          el('th', { scope: 'col', text: UI.col_phase }),
          el('th', { scope: 'col', text: UI.score_label }),
          CFG.effort.enabled ? el('th', { scope: 'col', text: UI.effort_used }) : null
        ])]),
        el('tbody', {}, rows)
      ])
    ]);
  }

  // Enter avança: nas perguntas (com a opção escolhida pelas setas ou pelo clique) faz o mesmo que "Seguinte";
  // nas telas de abertura e de fim de fase, o mesmo que o botão principal. Em botões e links o Enter já age sozinho.
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    var t = e.target;
    if (t.closest && t.closest('button, a, textarea, select, .site-footer, [contenteditable]')) return;
    var section = app.querySelector('section');
    if (!section || section.classList.contains('card-ending')) return;
    var next = section.querySelector('.btn-next') || section.querySelector('.nav .btn-primary, .nav .btn-dark');
    if (!next) return;
    e.preventDefault();
    next.click();
  });

  // novo jogo sempre que se abre a página sem progresso; com progresso, a tela inicial oferece continuar
  if (state.ending) state = fresh();
  state.phase = 1;
  state.step = -1;
  render();
})();
