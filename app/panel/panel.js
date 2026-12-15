/*
 * Painel de uso do CO₂nstruct Serious Game.
 * Lê os registos anónimos gravados por api/track.php (CSV) e mostra números, gráficos e tabelas.
 * No servidor da LNEG os dados chegam por data.php (protegido por senha); em qualquer outro lugar
 * o painel pede os ficheiros CSV e lê-os só no navegador.
 */
(function () {
  'use strict';

  var PROFILES = ['Carla Carbon', 'Verda Green', 'Gina Factory', 'Bob Builder', 'Rico Tech', 'Mario Circulare'];
  var LANGS = { en: 'Inglês', 'pt-pt': 'Português', es: 'Espanhol', it: 'Italiano', de: 'Alemão', da: 'Dinamarquês', el: 'Grego' };
  var ENDINGS = ['Desafios permanecem (120–189)', 'Progresso significativo (190–259)', 'Parabéns (260–330)'];
  var SVGNS = 'http://www.w3.org/2000/svg';
  var rows = [];
  var $ = function (id) { return document.getElementById(id); };
  var fmt = function (n, d) { return Number(n).toLocaleString('pt-PT', { maximumFractionDigits: d === undefined ? 0 : d }); };

  // ---------- leitura dos CSV ----------
  function parseCSV(text) {
    var out = [], row = [], cell = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') q = false;
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); cell = '';
        if (row.length > 1 || row[0] !== '') out.push(row);
        row = [];
      } else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); out.push(row); }
    return out;
  }
  function toObjects(text) {
    var table = parseCSV(text), head = null, list = [];
    table.forEach(function (r) {
      if (r[0] === 'time_utc') { head = r; return; }   // cada ficheiro mensal traz o seu cabeçalho
      if (!head) return;
      var o = {};
      head.forEach(function (h, i) { o[h] = r[i] === undefined ? '' : r[i]; });
      o.source = o.source || 'new';
      o.month = (o.time_utc || '').slice(0, 7);
      list.push(o);
    });
    return list;
  }

  // ---------- filtros ----------
  function filtered() {
    var from = $('from').value, to = $('to').value, lang = $('lang').value, origin = $('origin').value;
    return rows.filter(function (r) {
      return (!from || r.month >= from) && (!to || r.month <= to) && (!lang || r.lang === lang) && (!origin || r.source === origin);
    });
  }
  function count(list, key) {
    var m = {};
    list.forEach(function (r) { var k = r[key]; if (k !== '' && k !== undefined) m[k] = (m[k] || 0) + 1; });
    return m;
  }
  function avg(list, key) {
    var v = list.map(function (r) { return parseFloat(r[key]); }).filter(function (x) { return !isNaN(x); });
    return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null;
  }

  // ---------- componentes ----------
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === 'text') e.textContent = attrs[k]; else e.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (k) { if (k) e.appendChild(k); });
    return e;
  }
  function s(tag, attrs) {
    var e = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === 'text') e.textContent = attrs[k]; else e.setAttribute(k, attrs[k]); });
    return e;
  }
  function kpi(label, value, note) {
    return el('div', { class: 'kpi' }, [el('p', { class: 'label', text: label }), el('p', { class: 'value', text: value }), note ? el('p', { class: 'note', text: note }) : null]);
  }
  function niceMax(v) {
    if (v <= 5) return 5;
    var p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
  }

  var tip = el('div', { class: 'tip', hidden: '' });
  document.body.appendChild(tip);
  function hover(node, text) {
    node.setAttribute('tabindex', '0');
    node.setAttribute('role', 'img');
    node.setAttribute('aria-label', text);
    var show = function (x, y) { tip.textContent = text; tip.hidden = false; tip.style.left = (x + 12) + 'px'; tip.style.top = (y - 36) + 'px'; };
    node.addEventListener('mousemove', function (e) { show(e.clientX, e.clientY); });
    node.addEventListener('mouseleave', function () { tip.hidden = true; });
    node.addEventListener('focus', function () { var b = node.getBoundingClientRect(); show(b.right, b.top + 20); });
    node.addEventListener('blur', function () { tip.hidden = true; });
  }

  // barras horizontais (categorias com nomes longos)
  function hbars(data, unit) {
    var longest = Math.max.apply(null, data.map(function (d) { return String(d[0]).length; }));
    var W = 520, rowH = 30, left = Math.min(260, Math.max(110, longest * 7 + 12)), right = 48, H = data.length * rowH + 8;
    var max = niceMax(Math.max.apply(null, data.map(function (d) { return d[1]; })) || 1);
    var svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img' });
    svg.appendChild(s('line', { class: 'baseline', x1: left, x2: left, y1: 0, y2: H }));
    data.forEach(function (d, i) {
      var y = i * rowH + 4, w = (W - left - right) * d[1] / max, bh = 18;
      svg.appendChild(s('text', { class: 'cat', x: left - 8, y: y + bh / 2 + 4, 'text-anchor': 'end', text: d[0] })).classList.add('cat');
      var hit = s('rect', { class: 'bar-hit', x: left, y: y - 3, width: W - left - right + 40, height: bh + 6 });
      var path = s('path', { class: 'bar', d: barH(left, y, Math.max(w, d[1] ? 2 : 0), bh) });
      hover(hit, d[0] + ': ' + fmt(d[1]) + (unit ? ' ' + unit : ''));
      svg.appendChild(hit); svg.appendChild(path);
      svg.appendChild(s('text', { class: 'val', x: left + w + 6, y: y + bh / 2 + 4, text: fmt(d[1]) }));
    });
    return svg;
  }
  function barH(x, y, w, h) {   // ponta arredondada de 4px, base reta na linha de base
    var r = Math.min(4, w / 2, h / 2);
    return 'M' + x + ',' + y + 'h' + (w - r) + 'a' + r + ',' + r + ' 0 0 1 ' + r + ',' + r + 'v' + (h - 2 * r) + 'a' + r + ',' + r + ' 0 0 1 -' + r + ',' + r + 'h-' + (w - r) + 'z';
  }
  function barV(x, y, w, h, base) {
    var r = Math.min(4, w / 2, h / 2);
    return 'M' + x + ',' + base + 'v-' + (h - r) + 'a' + r + ',' + r + ' 0 0 1 ' + r + ',-' + r + 'h' + (w - 2 * r) + 'a' + r + ',' + r + ' 0 0 1 ' + r + ',' + r + 'v' + (h - r) + 'z';
  }

  // colunas (meses, faixas de pontuação)
  function columns(data, opts) {
    opts = opts || {};
    var W = 520, H = 220, left = 40, right = 10, top = 16, bottom = 34, ph = H - top - bottom;
    var max = niceMax(Math.max.apply(null, data.map(function (d) { return d[1]; })) || 1);
    var svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img' });
    for (var t = 0; t <= 4; t++) {
      var gy = top + ph - ph * t / 4;
      svg.appendChild(s('line', { class: t ? 'gridline' : 'baseline', x1: left, x2: W - right, y1: gy, y2: gy }));
      svg.appendChild(s('text', { class: 'axis', x: left - 6, y: gy + 4, 'text-anchor': 'end', text: fmt(max * t / 4) })).classList.add('axis');
    }
    var slot = (W - left - right) / data.length, bw = Math.min(24, slot - 2);
    var every = Math.ceil(data.length / 12);
    data.forEach(function (d, i) {
      var x = left + slot * i + (slot - bw) / 2, h = ph * d[1] / max, base = top + ph;
      var hit = s('rect', { class: 'bar-hit', x: left + slot * i, y: top, width: slot, height: ph });
      hover(hit, d[0] + ': ' + fmt(d[1]) + (opts.unit ? ' ' + opts.unit : ''));
      svg.appendChild(hit);
      if (h > 0) svg.appendChild(s('path', { class: 'bar', d: barV(x, base - h, bw, h, base) }));
      if (i % every === 0) svg.appendChild(s('text', { class: 'axis', x: x + bw / 2, y: H - 14, 'text-anchor': 'middle', text: opts.tick ? opts.tick(d[0]) : d[0] })).classList.add('axis');
    });
    if (opts.ref !== undefined && opts.ref !== null) {
      var rx = left + (W - left - right) * opts.refPos;
      svg.appendChild(s('line', { class: 'ref', x1: rx, x2: rx, y1: top - 6, y2: top + ph }));
      svg.appendChild(s('text', { class: 'ref-label', x: rx + 4, y: top + 4, text: opts.refLabel })).classList.add('ref-label');
    }
    return svg;
  }

  function table(headers, data) {
    return el('details', {}, [
      el('summary', { text: 'Ver tabela' }),
      el('table', {}, [
        el('thead', {}, [el('tr', {}, headers.map(function (h) { return el('th', { scope: 'col', text: h }); }))]),
        el('tbody', {}, data.map(function (d) { return el('tr', {}, d.map(function (c, i) { return el(i ? 'td' : 'th', i ? { text: typeof c === 'number' ? fmt(c) : c } : { scope: 'row', text: c }); })); }))
      ])
    ]);
  }

  function card(title, sub, body, tableEl) {
    if (body && body.tagName === 'svg') body.setAttribute('aria-label', title + '. ' + sub + '. Os valores estão na tabela abaixo.');
    return el('section', { class: 'chart', 'aria-label': title }, [el('h2', { text: title }), el('p', { class: 'sub', text: sub }), body, tableEl]);
  }
  function empty(msg) { return el('p', { class: 'empty', text: msg }); }

  // ---------- painel ----------
  function render() {
    var list = filtered();
    var starts = list.filter(function (r) { return r.event === 'start'; });
    var phases = list.filter(function (r) { return r.event === 'phase_end'; });
    var ends = list.filter(function (r) { return r.event === 'game_end'; });
    var byPhase = count(phases, 'phase');
    var p1 = byPhase['1'] || 0, p3 = byPhase['3'] || 0;

    var k = $('kpis'); k.innerHTML = '';
    // dados de teste nunca podem passar por reais: o aviso fica no próprio painel
    var sample = list.some(function (r) { return r.source === 'amostra'; });
    var warn = document.getElementById('sample-warning');
    if (sample && !warn) $('dashboard').insertBefore(el('p', { id: 'sample-warning', class: 'sample', role: 'note', text: 'Atenção: estes dados são SIMULADOS, gerados só para testar o painel. Não são partidas reais.' }), k);
    if (!sample && warn) warn.remove();
    k.appendChild(kpi('Partidas iniciadas', fmt(starts.length), starts.length ? null : 'o histórico do QSM não regista inícios'));
    k.appendChild(kpi('Fase 1 concluída', fmt(p1)));
    k.appendChild(kpi('Jogo concluído (fase 3)', fmt(p3)));
    k.appendChild(kpi('Chegam ao fim', p1 ? fmt(p3 / p1 * 100) + '%' : '–', 'de quem conclui a fase 1'));
    var avgScore = avg(ends, 'total'), avgEffort = avg(ends, 'effort');
    k.appendChild(kpi('Pontuação final média', avgScore === null ? '–' : fmt(avgScore), avgScore === null ? 'só na ferramenta nova' : 'de 330'));
    k.appendChild(kpi('Esforço médio usado', avgEffort === null ? '–' : fmt(avgEffort, 1), avgEffort === null ? 'só na ferramenta nova' : 'de 100'));

    var c = $('charts'); c.innerHTML = '';

    var funnel = [['Iniciadas', starts.length], ['Fase 1 concluída', p1], ['Fase 2 concluída', byPhase['2'] || 0], ['Fase 3 concluída', p3]]
      .filter(function (d, i) { return i > 0 || starts.length; });
    var mixed = starts.length && phases.some(function (r) { return r.source === 'qsm'; });
    c.appendChild(card('Percurso dos jogadores', 'Quantos chegam ao fim de cada fase' + (mixed ? ' — "Iniciadas" só existe na ferramenta nova; filtre a origem para comparar' : ''), hbars(funnel, 'partidas'), table(['Etapa', 'Partidas'], funnel)));

    var months = {};
    phases.forEach(function (r) { if (r.phase === '1') months[r.month] = (months[r.month] || 0) + 1; });
    var mk = Object.keys(months).sort();
    if (mk.length) {   // meses sem partidas aparecem a zero, para o eixo do tempo não mentir
      var all = [], cur = mk[0];
      while (cur <= mk[mk.length - 1]) {
        all.push([cur, months[cur] || 0]);
        var y = +cur.slice(0, 4), m = +cur.slice(5) + 1; if (m > 12) { m = 1; y++; }
        cur = y + '-' + String(m).padStart(2, '0');
      }
      c.appendChild(card('Partidas por mês', 'Fase 1 concluída, por mês', columns(all, { unit: 'partidas', tick: function (v) { return v.slice(5) + '/' + v.slice(2, 4); } }), table(['Mês', 'Partidas'], all)));
    } else c.appendChild(card('Partidas por mês', 'Fase 1 concluída, por mês', empty('Sem partidas no período.')));

    var byLang = count(phases.filter(function (r) { return r.phase === '1'; }), 'lang');
    var langData = Object.keys(LANGS).map(function (l) { return [LANGS[l], byLang[l] || 0]; }).sort(function (a, b) { return b[1] - a[1]; });
    c.appendChild(card('Por língua', 'Fase 1 concluída, por língua do jogo', hbars(langData, 'partidas'), table(['Língua', 'Partidas'], langData)));

    var byProfile = count(phases.filter(function (r) { return r.phase === '1'; }), 'profile');
    var profData = PROFILES.map(function (n, i) { return [n, byProfile[String(i)] || byProfile[String(i) + '.0'] || 0]; }).sort(function (a, b) { return b[1] - a[1]; });
    c.appendChild(card('Perfil escolhido', 'Personagem escolhida no início (fase 1 concluída)', hbars(profData, 'partidas'), table(['Perfil', 'Partidas'], profData)));

    if (ends.length) {
      var bins = [];
      for (var b = 120; b < 330; b += 15) bins.push([b, 0]);
      ends.forEach(function (r) { var v = parseFloat(r.total); var i = Math.min(bins.length - 1, Math.max(0, Math.floor((v - 120) / 15))); bins[i][1]++; });
      var labelled = bins.map(function (d) { return [d[0] + '–' + (d[0] + 14), d[1]]; });
      c.appendChild(card('Pontuação final', 'Distribuição da pontuação no fim do jogo (de 330)',
        columns(labelled, { unit: 'partidas', tick: function (v) { return v.split('–')[0]; }, ref: avgScore, refPos: (avgScore - 120) / 210, refLabel: 'média ' + fmt(avgScore) }),
        table(['Pontos', 'Partidas'], labelled)));

      var byEnd = count(ends, 'ending');
      var endData = ENDINGS.map(function (n, i) { return [n, byEnd[String(i)] || byEnd[String(i) + '.0'] || 0]; });
      c.appendChild(card('Final mostrado', 'Qual dos três finais o jogador viu', hbars(endData, 'partidas'), table(['Final', 'Partidas'], endData)));

      var eb = [];
      for (var e = 40; e < 100; e += 5) eb.push([e, 0]);
      ends.forEach(function (r) { var v = parseFloat(r.effort); var i = Math.min(eb.length - 1, Math.max(0, Math.floor((v - 40) / 5))); eb[i][1]++; });
      var effData = eb.map(function (d) { return [d[0] + '–' + (d[0] + 4), d[1]]; });
      c.appendChild(card('Esforço usado no jogo', 'Esforço de implementação gasto até ao fim (de 100)',
        columns(effData, { unit: 'partidas', tick: function (v) { return v.split('–')[0]; }, ref: avgEffort, refPos: (avgEffort - 40) / 60, refLabel: 'média ' + fmt(avgEffort, 1) }),
        table(['Esforço', 'Partidas'], effData)));
    } else {
      c.appendChild(card('Pontuação final e esforço', 'Só existe para partidas jogadas na ferramenta nova', empty('Ainda não há partidas concluídas na ferramenta nova neste período.')));
    }
  }

  // ---------- exportação ----------
  function exportCSV() {
    var cols = ['time_utc', 'event', 'lang', 'session', 'profile', 'phase', 'points', 'total', 'effort', 'remaining', 'ending', 'source'];
    var esc = function (v) { v = v === undefined ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var lines = [cols.join(',')].concat(filtered().map(function (r) { return cols.map(function (c) { return esc(r[c]); }).join(','); }));
    var blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });   // BOM: o Excel abre os acentos certos
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'co2nstruct-registos-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
  }

  // ---------- arranque ----------
  function ready(list, sourceText) {
    rows = list.sort(function (a, b) { return a.time_utc < b.time_utc ? -1 : 1; });
    $('source').textContent = sourceText + ' · ' + fmt(rows.length) + ' registos';
    $('loader').hidden = true; $('filters').hidden = false; $('dashboard').hidden = false;
    var ms = rows.map(function (r) { return r.month; }).filter(Boolean);
    if (ms.length) { $('from').value = ms[0]; $('to').value = ms[ms.length - 1]; }
    render();
  }
  function askFiles() {
    $('source').textContent = 'Sem ligação ao servidor de dados: carregue os ficheiros CSV.';
    $('loader').hidden = false; $('filters').hidden = true; $('dashboard').hidden = true;
  }
  $('files').addEventListener('change', function (e) {
    var files = [].slice.call(e.target.files);
    Promise.all(files.map(function (f) { return f.text(); })).then(function (texts) {
      var list = [];
      texts.forEach(function (t) { list = list.concat(toObjects(t)); });
      ready(list, files.length + ' ficheiro(s) carregado(s) neste navegador');
      $('reload').hidden = false;
    });
  });
  ['from', 'to', 'lang', 'origin'].forEach(function (id) { $(id).addEventListener('change', render); });
  $('export').addEventListener('click', exportCSV);
  $('reload').addEventListener('click', askFiles);

  fetch('data.php', { cache: 'no-store', credentials: 'same-origin' })
    .then(function (r) { if (!r.ok || !/csv/.test(r.headers.get('content-type') || '')) throw new Error(); return r.text(); })
    .then(function (t) { ready(toObjects(t), 'Dados do servidor, atualizados às ' + new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })); })
    .catch(askFiles);
})();
