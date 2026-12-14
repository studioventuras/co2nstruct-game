"""
Importa a planilha de revisão MASTER_CO2NSTRUCT_TODAS_AS_LINGUAS.xlsx para a ferramenta.

Cada linha da planilha aponta para um texto do WPML pela coluna "WPML key" e, quando o texto tem
formatação (títulos, parágrafos), pela coluna "seg." = o n-ésimo trecho de texto entre as tags.
A coluna CORRECTED, quando preenchida, substitui exatamente esse trecho; as tags ficam intactas.

Uso:
  python3 tools/import_master.py <planilha.xlsx>            # simulação: só relata o que mudaria
  python3 tools/import_master.py <planilha.xlsx> --apply    # grava tools/translations_overlay.json

O build_content.py aplica o overlay por cima das traduções extraídas do WordPress.
Requer openpyxl.
"""
import html
import json
import os
import re
import sys

import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = json.load(open(os.path.join(ROOT, 'extract/source.json'), encoding='utf-8'))
T = SRC['translations']
OVERLAY = os.path.join(ROOT, 'tools/translations_overlay.json')
TABS = {'PT-PT': 'pt-pt', 'ES': 'es', 'IT': 'it', 'DE': 'de', 'DA': 'da', 'EL': 'el'}
CONTEXTS = ('QSM Meta', 'QSM Questions', 'QSM Answers')
norm = lambda s: re.sub(r'\s+', ' ', html.unescape(s or '').replace(' ', ' ')).strip()


def find_key(name):
    for c in CONTEXTS:
        if f'{c}|{name}' in T:
            return f'{c}|{name}'
    return None


def caption_key(name):
    """As legendas dos perfis aparecem na planilha pela chave-slug; a ferramenta usa caption-45-<i>."""
    if not name.startswith('caption-'):
        return None
    for k, v in T.items():
        if k.startswith('QSM Answers|caption-45-'):
            slug = re.sub(r'[^a-z0-9]+', '-', v['en'].lower()).strip('-')
            if slug.startswith(name[len('caption-'):][:40]):
                return k
    return None


def replace_segment(value, seg, current, corrected):
    """Troca o n-ésimo trecho de texto (fora das tags) por `corrected`, conferindo que é o `current`."""
    parts = re.split(r'(<[^>]+>)', value)
    runs = [i for i, p in enumerate(parts) if not p.startswith('<') and norm(p)]
    if seg > len(runs):
        return None, 'segmento inexistente'
    i = runs[seg - 1]
    if norm(parts[i]) != norm(current):
        return None, 'o texto atual no site é diferente do da planilha'
    lead, trail = re.match(r'^\s*', parts[i]).group(0), re.search(r'\s*$', parts[i]).group(0)
    parts[i] = lead + html.escape(corrected.strip(), quote=False) + trail
    return ''.join(parts), None


def main(path, apply):
    wb = openpyxl.load_workbook(path, data_only=True)
    overlay = json.load(open(OVERLAY, encoding='utf-8')) if os.path.exists(OVERLAY) else {}
    done, skipped = 0, []
    for tab, lang in TABS.items():
        if tab not in wb.sheetnames:
            continue
        for r in wb[tab].iter_rows(min_row=5, values_only=True):
            rid, _, en, current, corrected, status, _, key, seg = (list(r) + [None] * 9)[:9]
            if not key or not corrected or str(status or '').lower() == 'do not translate':
                continue
            full = find_key(key) or caption_key(key)
            if not full:
                skipped.append([rid, key, 'chave sem uso no jogo atual']); continue
            base = overlay.get(full, {}).get(lang) or T[full].get(lang) or T[full]['en']
            runs = [x for x in re.split(r'<[^>]+>', base) if norm(x)]
            if not seg and len(runs) == 1 and '<' in base:
                seg = 1   # texto único dentro de uma tag (<h3>…</h3>): troca só o texto
            if seg:
                new, err = replace_segment(base, int(float(seg)), current, corrected)
            else:
                new, err = (corrected.strip(), None) if norm(base) == norm(current) or not current else (None, 'o texto atual no site é diferente do da planilha')
            if err:
                skipped.append([rid, key, err]); continue
            overlay.setdefault(full, {})[lang] = new
            done += 1
    print(f'{done} correções aplicáveis; {len(skipped)} linhas ignoradas')
    for s in skipped:
        print('  ignorada:', *s)
    if apply:
        json.dump(overlay, open(OVERLAY, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        print('overlay gravado em', OVERLAY, '- rode tools/build_content.py e tools/build_site.py')


if __name__ == '__main__':
    main(sys.argv[1], '--apply' in sys.argv)
