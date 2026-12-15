"""Gera registos SIMULADOS (source=amostra) com as regras reais do jogo, só para testar o painel.
Nunca enviar para o servidor. Saída: reports/amostra/AMOSTRA-events-AAAA-MM.csv"""
import csv, json, os, random
random.seed(7)
C = json.load(open('app/content/en.json')); CFG = json.load(open('app/config.json'))
cost = lambda ph, t: CFG['effort']['costs'][str(ph)][str(t)] if t else 0
qs = [(p['n'], s) for p in C['phases'] for s in p['screens'] if s['kind'] in ('question', 'bonus')]
langs = ['en'] * 10 + ['pt-pt'] * 4 + ['da', 'el', 'it', 'de', 'es']
cols = ['time_utc', 'event', 'lang', 'session', 'profile', 'phase', 'points', 'total', 'effort', 'remaining', 'ending', 'source']
rows = []
for g in range(420):
    day = random.randint(0, 120); when = lambda h: f"2027-{1 + day // 31:02d}-{1 + day % 28:02d}T{h:02d}:{random.randint(0, 59):02d}:00Z"
    sid = ''.join(random.choice('abcdefghijklmnopqrstuvwxyz0123456789') for _ in range(8))
    lang, prof, style = random.choice(langs), random.randint(0, 5), random.choice(['max', 'cheap', 'random', 'random'])
    rows.append([when(9), 'start', lang, sid, prof, '', '', '', '', '', '', 'amostra'])
    spent, total, quit_ = 0, 0, False
    for ph in (1, 2, 3):
        if random.random() < (0.18 if ph == 1 else 0.12): quit_ = True; break
        pts = eff = 0
        phase_qs = [(i, s) for i, (p, s) in enumerate(qs) if p == ph]
        for i, s in phase_qs:
            reserve = sum(min(cost(p, a['tier']) for a in x['answers']) for p, x in qs[i + 1:])
            ok = [a for a in s['answers'] if spent + cost(ph, a['tier']) + reserve <= CFG['effort']['pool']]
            a = max(ok, key=lambda a: a['points']) if style == 'max' else min(ok, key=lambda a: a['tier']) if style == 'cheap' else random.choice(ok)
            spent += cost(ph, a['tier']); eff += cost(ph, a['tier']); pts += a['points']
        total += pts
        rows.append([when(9 + ph), 'phase_end', lang, sid, prof, ph, pts, total, eff, CFG['effort']['pool'] - spent, '', 'amostra'])
    if not quit_:
        ending = 2 if total >= 260 else 1 if total >= 190 else 0
        rows.append([when(13), 'game_end', lang, sid, prof, '', '', total, spent, '', ending, 'amostra'])
os.makedirs('reports/amostra', exist_ok=True)
by_month = {}
for r in rows: by_month.setdefault(r[0][:7], []).append(r)
for m, rs in by_month.items():
    with open(f'reports/amostra/AMOSTRA-events-{m}.csv', 'w', newline='') as f:
        w = csv.writer(f); w.writerow(cols); w.writerows(sorted(rs))
print(len(rows), 'eventos simulados em', len(by_month), 'ficheiros')
