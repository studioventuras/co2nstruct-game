"""
Gera o conteúdo do jogo (um JSON por língua) a partir do que foi extraído do WordPress.

Fonte: extract/source.json (perguntas, respostas, pontos, telas de resultado do QSM
e todas as traduções do WPML String Translation).
Saída: app/content/<lang>.json e app/media/*.

Regras de preservação:
- Os pontos de cada resposta, a ordem das telas e as faixas dos finais vêm do QSM, sem alteração.
- Os textos traduzidos vêm do WPML. Quando uma língua não tem tradução, cai para o inglês
  (como o WPML faz no site) e o caso fica registado em app/content/_report.json.
- O prefixo "€ | €€ | €€€ |" sai do texto e vira o nível de esforço (1, 2 ou 3) da resposta.
"""
import html
import json
import os
import re
import shutil
import subprocess
from html.parser import HTMLParser

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = json.load(open(os.path.join(ROOT, 'extract/source.json'), encoding='utf-8'))
T = SRC['translations']
# correções vindas da planilha MASTER (tools/import_master.py --apply) têm prioridade sobre o WPML
_overlay = os.path.join(ROOT, 'tools/translations_overlay.json')
if os.path.exists(_overlay):
    for _k, _langs in json.load(open(_overlay, encoding='utf-8')).items():
        T.setdefault(_k, {}).update(_langs)
OUT = os.path.join(ROOT, 'app/content')
MEDIA = os.path.join(ROOT, 'app/media')
LANGS = ['en', 'pt-pt', 'es', 'it', 'de', 'da', 'el']
EURO = re.compile(r'^\s*(€{1,3})\s*\|\s*')
UI = json.load(open(os.path.join(ROOT, 'tools/ui_strings.json'), encoding='utf-8'))
report = {'fallback_to_en': {}, 'euro_prefix_mismatch': []}
# botões sem tradução no WPML -> chave em ui_strings.json, por fase (a fase 1 diz "Start Game", as outras "Start Quiz"; a fase 3 envia com "Submit")
UI_BUTTONS = {
    'start_quiz_survey_text': {1: 'btn_start_game', 2: 'btn_start_phase', 3: 'btn_start_phase'},
    'next_button_text': {1: 'btn_next', 2: 'btn_next', 3: 'btn_next'},
    'submit_button_text': {1: 'btn_next', 2: 'btn_next', 3: 'btn_submit'},
}


def t(context, name, lang, default=None):
    entry = T.get(f'{context}|{name}')
    if not entry:
        return default
    if lang in entry and entry[lang].strip():
        return entry[lang]
    if lang != 'en':
        report['fallback_to_en'].setdefault(lang, []).append(name)
    return entry['en']


class Clean(HTMLParser):
    """Mantém só a estrutura de texto (títulos, parágrafos, ênfases, links) e descarta estilos inline."""
    KEEP = {'h1', 'h2', 'h3', 'h4', 'p', 'strong', 'b', 'em', 'i', 'br', 'sub', 'sup', 'ul', 'ol', 'li', 'a', 'hr'}
    VOID = {'br', 'hr'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out = []

    def handle_starttag(self, tag, attrs):
        if tag in self.KEEP:
            if tag == 'a':
                href = dict(attrs).get('href', '')
                self.out.append(f'<a href="{html.escape(href)}">')
            elif tag == 'b':
                self.out.append('<strong>')
            else:
                self.out.append(f'<{tag}>')

    def handle_endtag(self, tag):
        if tag in self.KEEP and tag not in self.VOID:
            self.out.append('</strong>' if tag == 'b' else f'</{tag}>')

    def handle_data(self, data):
        self.out.append(html.escape(data, quote=False))


def clean(fragment):
    p = Clean()
    p.feed(fragment or '')
    s = ''.join(p.out)
    s = re.sub(r'<(h\d|p|strong|em)>\s*</\1>', '', s)
    s = re.sub(r'(<br>\s*){3,}', '<br><br>', s)
    return s.strip()


def tokens(s):
    """%QSM_QUIZ_POINTS_n% vira {{p:n}}; uma soma de vários tokens vira {{sum:1,2,3}}."""
    s = s.replace('\u00a0', ' ')
    tok = r'%QSM_QUIZ_POINTS_\d%'
    s = re.sub(rf'{tok}(?:\s*\+\s*{tok})+',
               lambda m: '{{sum:' + ','.join(re.findall(r'POINTS_(\d)', m.group(0))) + '}}', s)
    return re.sub(r'%QSM_QUIZ_POINTS_(\d)%', r'{{p:\1}}', s)


def phase_fields(body):
    """Tela de fim de fase (fases 1 e 2): título, subtítulo, rótulos do placar e a pergunta final."""
    m = re.match(r'\s*<h1>(.*?)</h1>\s*<p>(.*?)</p>(.*?)(\{\{(?:p|sum):[\d,]+\}\})(.*?)<h3>(.*?)</h3>', body, re.S)
    if not m:
        return None
    strip = lambda x: re.sub(r'<[^>]+>', ' ', x).strip()
    return {'title': strip(m.group(1)), 'subtitle': strip(m.group(2)), 'score_label': strip(m.group(3)),
            'score': m.group(4), 'points_label': strip(m.group(5)), 'continue': strip(m.group(6))}


def result_page(raw):
    """Separa a tela de resultado do QSM em: ícone, corpo traduzido e rótulo do botão."""
    icon = re.search(r'twemoji/[\d.]+/svg/([0-9a-f-]+)\.svg', raw)
    link = re.search(r'\[qsm_link id=["“”]?(\d+)["“”]?\s*\](.*?)\[/qsm_link\]', html.unescape(raw), re.S)
    raw = html.unescape(raw)
    label = clean(link.group(2)) if link else ''
    body = raw[:link.start()] + raw[link.end():] if link else raw
    body = re.sub(r'<img[^>]*>', '', body)
    return {'icon': icon.group(1) if icon else None,
            'html': tokens(clean(body)),
            'button': html.unescape(re.sub('<[^>]+>', '', label)).strip(),
            'target_phase': int(link.group(1)) if link else None}


def media(url):
    if not url or '/wp-content/uploads/' not in url:
        return None
    if url.endswith('/1f3c6.gif'):
        # troféu do bónus: o GIF animado (700 KB) vira o mesmo emoji em SVG estático (WCAG 2.2.2)
        return 'media/1f3c6.svg'
    rel = url.split('/wp-content/')[1]
    src = os.path.join(ROOT, 'extract', rel)
    name = os.path.basename(rel)
    dst = os.path.join(MEDIA, name)
    if not os.path.exists(dst):
        if name.lower().endswith('.jpg'):
            # fotos isométricas: 1200px de largura e qualidade 78 bastam para o card
            subprocess.run(['sips', '-Z', '1200', '-s', 'formatOptions', '78', src, '--out', dst],
                           check=True, capture_output=True)
        else:
            shutil.copy(src, dst)
    return 'media/' + name


def build(lang):
    qs = {q['question_id']: q for q in SRC['questions']}
    phases = []
    for quiz in SRC['quizzes']:
        n = quiz['quiz_id']
        qt = quiz['settings']['quiz_text']
        screens = []
        for page in quiz['settings']['pages']:
            for qid in page:
                q = qs[int(qid)]
                qid = q['question_id']
                title = t('QSM Questions', f'question-{qid}', lang, q['title'])
                body = clean(t('QSM Questions', f'question-description-{qid}', lang, q['description']))
                screen = {'id': qid, 'title': html.unescape(title), 'html': body, 'image': media(q['image'])}
                if q['type'] == '6':
                    screen['kind'] = 'info'
                elif q['answers'] and q['answers'][0]['text'].startswith('http'):
                    screen['kind'] = 'profile'
                    screen['options'] = [{
                        'i': i, 'image': media(a['text']),
                        'caption': html.unescape(t('QSM Answers', f'caption-{qid}-{i}', lang, a['caption']) or a['caption'])
                    } for i, a in enumerate(q['answers'])]
                else:
                    answers = []
                    for i, a in enumerate(q['answers']):
                        en = a['text']
                        tr = t('QSM Answers', f'answer-{qid}-{i}', lang, en)
                        m_en, m_tr = EURO.match(en), EURO.match(tr)
                        tier = len(m_en.group(1)) if m_en else 0
                        if m_tr and m_en and m_tr.group(1) != m_en.group(1):
                            report['euro_prefix_mismatch'].append([lang, qid, i])
                        answers.append({'i': i, 'text': html.unescape(EURO.sub('', tr)).strip(),
                                        'points': a['points'], 'tier': tier})
                    screen['kind'] = 'bonus' if all(x['tier'] == 0 for x in answers) else 'question'
                    screen['answers'] = answers
                screens.append(screen)
        intro = clean(t('QSM Meta', f'quiz_message_before-{n}', lang, qt['message_before']))
        results = [result_page(t('QSM Meta', f'quiz-result-page-{i}-{n}', lang, p['page']))
                   for i, p in enumerate(quiz['results_pages'])]
        buttons = {}
        for k in ('start_quiz_survey_text', 'next_button_text', 'previous_button_text', 'submit_button_text'):
            entry = T.get(f'QSM Meta|quiz_{k}-{n}', {})
            if lang in entry and entry[lang].strip():
                buttons[k] = html.unescape(entry[lang])
            elif lang != 'en' and k in UI_BUTTONS:
                # o WPML não tem esse botão traduzido: usa o rascunho de tools/ui_strings.json
                buttons[k] = UI[UI_BUTTONS[k][n]].get(lang) or entry.get('en') or qt.get(k, '')
            else:
                buttons[k] = html.unescape(entry.get('en') or qt.get(k, ''))
        phase = {'n': n, 'intro': intro, 'screens': screens, 'buttons': buttons}
        if len(results) == 1:
            phase['result'] = results[0]
            fields = phase_fields(results[0]['html'])
            if fields:
                phase['result'].update(fields)
            else:
                report.setdefault('phase_result_unparsed', []).append([lang, n])
        else:
            # finais do jogo: faixas lidas das condições do QSM (soma das 3 fases)
            for r, p in zip(results, quiz['results_pages']):
                vals = {c['operator']: float(c['value']) for c in p['conditions']}
                r['min'], r['max'] = vals.get('greater-equal'), vals.get('less-equal')
            # o QSM deixa um buraco entre 160 e 189 pontos (nenhum final aparece);
            # aqui as faixas ficam contíguas, como na planilha de pontuação (120–189)
            results.sort(key=lambda r: r['min'])
            for lower, upper in zip(results, results[1:]):
                if lower['max'] is not None and lower['max'] < upper['min'] - 1:
                    report.setdefault('ending_gap_fixed', []).append([lang, lower['max'], upper['min']])
                    lower['max'] = upper['min'] - 1
            phase['endings'] = results
        phases.append(phase)
    ui = {k: (v.get(lang) or v['en']) for k, v in UI.items()}
    return {'lang': lang, 'ui': ui, 'phases': phases}


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(MEDIA, exist_ok=True)
    for lang in LANGS:
        data = build(lang)
        json.dump(data, open(os.path.join(OUT, f'{lang}.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    for lang, names in report['fallback_to_en'].items():
        report['fallback_to_en'][lang] = sorted(set(names))
    json.dump(report, open(os.path.join(OUT, '_report.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('ok', {k: len(v) for k, v in report['fallback_to_en'].items()}, 'mismatches', len(report['euro_prefix_mismatch']))
