"""Converte o histórico do QSM (backup do WordPress) para o formato de registo do painel.
Cada resultado do QSM vira um evento phase_end (fase, pontos da fase, língua, perfil na fase 1).
Sem IPs, nomes ou e-mails. Saída: reports/historico-qsm-eventos.csv (enviar para co2nstruct-data/ no servidor)."""
import csv, datetime, re, sqlite3
db = sqlite3.connect('extract/site.sqlite')
profile = {}
for rid, ua in db.execute("SELECT result_id, user_answer FROM qsm_results_questions WHERE question_id='45'"):
    m = re.match(r'a:1:\{i:(\d+);', ua or '')
    if m: profile[rid] = m.group(1)
cols = ['time_utc', 'event', 'lang', 'session', 'profile', 'phase', 'points', 'total', 'effort', 'remaining', 'ending', 'source']
n = 0
with open('reports/historico-qsm-eventos.csv', 'w', newline='') as f:
    w = csv.writer(f); w.writerow(cols)
    for rid, quiz, pts, t, url in db.execute("SELECT result_id, quiz_id, point_score, time_taken, page_url FROM mlw_results WHERE deleted='0' ORDER BY result_id"):
        when = datetime.datetime.strptime(t, '%I:%M:%S %p %m/%d/%Y').strftime('%Y-%m-%dT%H:%M:%SZ')
        m = re.search(r'lneg\.pt/(pt-pt|es|it|de|da|el)/', url or '')
        w.writerow([when, 'phase_end', m.group(1) if m else 'en', '', profile.get(rid, '') if quiz == '1' else '',
                    quiz, round(float(pts), 1), '', '', '', '', 'qsm'])
        n += 1
print(n, 'eventos históricos')
