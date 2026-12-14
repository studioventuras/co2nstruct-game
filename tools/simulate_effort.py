"""Simula a economia de esforço: para cada proposta de custos e cada total inicial,
qual é a melhor pontuação possível, quanto custa jogar 'sempre no máximo de pontos' e quanto sobra."""
import json, itertools, random
d = json.load(open('app/content/en.json'))
qs = [(p['n'], [(a['points'], a['tier']) for a in s['answers']])
      for p in d['phases'] for s in p['screens'] if s['kind'] == 'question']
bonus = sum(s['answers'][0]['points'] for p in d['phases'] for s in p['screens'] if s['kind'] == 'bonus')
SCHEMES = {
    'Sofia (2 / 3,5 / 5,5)': {ph: {1: 2, 2: 3.5, 3: 5.5} for ph in (1, 2, 3)},
    'Cristine por fase (1-3-5 / 2-4-6 / 3-5-7)': {1: {1: 1, 2: 3, 3: 5}, 2: {1: 2, 2: 4, 3: 6}, 3: {1: 3, 2: 5, 3: 7}},
}
def best(costs, pool):
    # DP sobre esforço em meio-pontos (cobre o 3,5 / 5,5)
    states = {0: 0}
    for ph, opts in qs:
        nxt = {}
        for used, pts in states.items():
            for p, t in opts:
                u = used + int(costs[ph][t] * 2)
                if u <= pool * 2 and nxt.get(u, -1) < pts + p: nxt[u] = pts + p
        states = nxt
    u, p = max(states.items(), key=lambda kv: (kv[1], -kv[0]))
    return p + bonus, u / 2
out = []
for name, c in SCHEMES.items():
    greedy_cost = sum(c[ph][max(o)[1]] for ph, o in qs)     # sempre a opção de 15 pontos
    mn = sum(min(c[ph][t] for _, t in o) for ph, o in qs)
    mx = sum(max(c[ph][t] for _, t in o) for ph, o in qs)
    rnd = [sum(c[ph][random.choice(o)[1]] for ph, o in qs) for _ in range(20000)]
    rnd.sort()
    out.append(f'## {name}\n- Gasto mínimo possível: {mn} · máximo: {mx}\n'
               f'- Jogar sempre a opção de 15 pontos (330 pts) custa: {greedy_cost}\n'
               f'- Jogador ao acaso: mediana {rnd[len(rnd)//2]}, 90% gastam até {rnd[int(len(rnd)*.9)]}\n'
               '- Melhor pontuação possível por total inicial:')
    for pool in (50, 60, 70, 80, 90, 100, 120):
        p, u = best(c, pool)
        out.append(f'  - total {pool}: {p:.0f} pts (usando {u:g})')
    out.append('')
open('reports/simulacao-esforco.md', 'w').write('# Simulação do esforço\n\n' + '\n'.join(out))
print('\n'.join(out))
