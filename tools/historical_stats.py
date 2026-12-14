"""Estatísticas do histórico do QSM (antes de desligar o WordPress). Só agregados: sem nomes, e-mails ou IPs.
Saída: reports/estatisticas-historico.md e reports/estatisticas-historico.csv"""
import collections, csv, datetime, json, re, sqlite3
db = sqlite3.connect('extract/site.sqlite')
rows = db.execute("SELECT result_id, quiz_id, point_score, time_taken, page_url FROM mlw_results WHERE deleted='0'").fetchall()
def lang(url):
    m = re.search(r'lneg\.pt/(pt-pt|es|it|de|da|el)/', url or '')
    return m.group(1) if m else 'en'
def month(t):
    return datetime.datetime.strptime(t, '%I:%M:%S %p %m/%d/%Y').strftime('%Y-%m')
by_phase = collections.Counter(r[1] for r in rows)
by_month = collections.defaultdict(collections.Counter)
by_lang = collections.defaultdict(collections.Counter)
scores = collections.defaultdict(list)
for rid, q, pts, t, url in rows:
    by_month[month(t)][q] += 1; by_lang[lang(url)][q] += 1; scores[q].append(float(pts))
# escolhas de perfil e de resposta
src = json.load(open('extract/source.json'))
qtitle = {q['question_id']: q for q in src['questions']}
answers = collections.defaultdict(collections.Counter)
for qid, ua in db.execute("SELECT question_id, user_answer FROM qsm_results_questions q JOIN mlw_results r ON r.result_id=q.result_id WHERE r.deleted='0'"):
    m = re.match(r'a:1:\{i:(\d+);', ua or '')   # resposta guardada como {índice: texto na língua do jogador}
    answers[int(qid)][int(m.group(1)) if m else None] += 1
L = ['# Histórico de uso do jogo (QSM, fevereiro–novembro 2026; fevereiro a abril são sobretudo testes internos)', '',
     f'Partidas registadas (resultados não apagados): **{len(rows)}**. Fonte: backup do WordPress de 20/11/2026.', '',
     '## Por fase', '| Fase | Partidas concluídas | Média de pontos da fase |', '|---|---|---|']
for q in sorted(by_phase):
    L.append(f'| {q} | {by_phase[q]} | {sum(scores[q]) / len(scores[q]):.1f} |')
L += ['', f'Conversão: de cada 100 jogadores que terminam a fase 1, {by_phase["2"] / by_phase["1"] * 100:.0f} terminam a fase 2 e {by_phase["3"] / by_phase["1"] * 100:.0f} terminam o jogo.', '',
      '## Por mês (fases concluídas)', '| Mês | Fase 1 | Fase 2 | Fase 3 |', '|---|---|---|---|']
for m in sorted(by_month):
    L.append(f'| {m} | {by_month[m]["1"]} | {by_month[m]["2"]} | {by_month[m]["3"]} |')
L += ['', '## Por língua (fases concluídas)', '| Língua | Fase 1 | Fase 2 | Fase 3 |', '|---|---|---|---|']
for l in sorted(by_lang, key=lambda x: -sum(by_lang[x].values())):
    L.append(f'| {l} | {by_lang[l]["1"]} | {by_lang[l]["2"]} | {by_lang[l]["3"]} |')
prof = qtitle[45]
L += ['', '## Perfil escolhido', '| Perfil | Vezes |', '|---|---|']
names = {i: a['caption'].split(' - ')[0] for i, a in enumerate(prof['answers'])}
for ua, n in answers[45].most_common():
    L.append(f'| {names.get(ua, "(sem resposta)")} | {n} |')
L += ['', '## Escolhas por pergunta', 'Quantas vezes cada opção foi escolhida (o nível € da opção entre parênteses).', '']
with open('reports/estatisticas-historico.csv', 'w', newline='') as f:
    w = csv.writer(f); w.writerow(['phase', 'question_id', 'question', 'answer', 'effort_tier', 'points', 'times_chosen'])
    for q in src['quizzes']:
        for page in q['settings']['pages']:
            for qid in page:
                qq = qtitle[int(qid)]
                if qq['type'] == '6' or qid in (45, '45'): continue
                L.append(f'**{qq["title"][:110]}**')
                for i, a in enumerate(qq['answers']):
                    tier = len(re.match(r'\s*(€*)', a['text']).group(1))
                    text = re.sub(r'^\s*€+\s*\|\s*', '', a['text'])
                    n = answers[int(qid)][i]
                    L.append(f'- ({"€" * tier or "bónus"}) {text[:90]} — {n}')
                    w.writerow([q['quiz_id'], qid, qq['title'], text, tier, a['points'], n])
                L.append('')
open('reports/estatisticas-historico.md', 'w').write('\n'.join(L))
print('\n'.join(L[:40]))
