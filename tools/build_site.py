"""Monta o site estático em dist/: uma página por língua (inglês na raiz), assets e media partilhados.
Uso: python3 tools/build_site.py"""
import html, json, os, re, shutil, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP, DIST = os.path.join(ROOT, 'app'), os.path.join(ROOT, 'dist')
CFG = json.load(open(os.path.join(APP, 'config.json'), encoding='utf-8'))
TPL = open(os.path.join(APP, 'index.template.html'), encoding='utf-8').read()
VERSION = time.strftime('%Y%m%d%H%M')
# PREVIEW=1: versão de validação (GitHub Pages) — sem registo de estatísticas, fora dos motores de busca
PREVIEW = os.environ.get('PREVIEW') == '1'
NOSCRIPT = {'en': 'This game needs JavaScript to run.', 'pt-pt': 'Este jogo precisa de JavaScript para funcionar.'}


def js(obj):
    # JSON seguro dentro de <script>
    return json.dumps(obj, ensure_ascii=False).replace('</', '<\\/')


def page(lang, base=None):
    content = json.load(open(os.path.join(APP, 'content', f'{lang}.json'), encoding='utf-8'))
    ui = content['ui']
    me = next(l for l in CFG['languages'] if l['code'] == lang)
    if base is None:
        base = '' if not me['path'] else '../'
    links, alternates = [], []
    for l in CFG['languages']:
        href = base + (l['path'] + '/' if l['path'] else '')
        href = href or './'
        cur = ' aria-current="true"' if l['code'] == lang else ''
        links.append(f'<li><a href="{href}" lang="{l["code"]}" hreflang="{l["code"]}"{cur}>'
                     f'<img src="{base}media/flags/{l["code"]}.svg" alt="" width="20" height="14">{html.escape(l["name"])}</a></li>')
        alternates.append(f'<link rel="alternate" hreflang="{l["code"]}" href="/{l["path"] + "/" if l["path"] else ""}">')
    intro = re.sub('<[^>]+>', ' ', content['phases'][0]['intro'])
    desc = ' '.join(intro.split())[:155]
    cfg = {k: v for k, v in CFG.items() if not k.startswith('_')}
    cfg['tracking'] = dict(cfg['tracking'], url=base + cfg['tracking']['url'])
    if PREVIEW:
        cfg['tracking']['enabled'] = False
        alternates = ['<meta name="robots" content="noindex, nofollow">']
    rep = {
        'LANG': lang, 'BASE': base, 'TITLE': html.escape(ui['site_title']), 'DESCRIPTION': html.escape(desc),
        'VERSION': VERSION, 'ALTERNATES': '\n'.join(alternates), 'SKIP': html.escape(ui['skip_link']),
        'HOME': base or './', 'LANGUAGE': html.escape(ui['language']), 'LANGS': ''.join(links),
        'NOSCRIPT': NOSCRIPT.get(lang, NOSCRIPT['en']), 'FUNDED_ALT': html.escape(ui['funded_alt']),
        'FUNDING': html.escape(ui['funding']), 'A11Y': html.escape(ui['accessibility']),
        'A11Y_PATH': 'acessibilidade/' if lang == 'pt-pt' else 'accessibility/', 'RIGHTS': html.escape(ui['rights']),
        'CONFIG': js(cfg), 'CONTENT': js(content),
    }
    out = TPL
    for k, v in rep.items():
        out = out.replace('{{' + k + '}}', v)
    return out, me['path']


if __name__ == '__main__':
    if os.path.exists(DIST):
        shutil.rmtree(DIST)
    os.makedirs(DIST)
    shutil.copytree(os.path.join(APP, 'assets'), os.path.join(DIST, 'assets'))
    shutil.copytree(os.path.join(APP, 'media'), os.path.join(DIST, 'media'))
    if os.path.isdir(os.path.join(APP, 'api')):
        shutil.copytree(os.path.join(APP, 'api'), os.path.join(DIST, 'api'))
    if PREVIEW:
        open(os.path.join(DIST, 'robots.txt'), 'w').write('User-agent: *\nDisallow: /\n')
        open(os.path.join(DIST, '.nojekyll'), 'w').write('')
        shutil.rmtree(os.path.join(DIST, 'api'), ignore_errors=True)
    else:
        shutil.copy(os.path.join(APP, 'static', 'htaccess.txt'), os.path.join(DIST, '.htaccess'))
    for l in CFG['languages']:
        out, path = page(l['code'])
        d = os.path.join(DIST, path)
        os.makedirs(d, exist_ok=True)
        open(os.path.join(d, 'index.html'), 'w', encoding='utf-8').write(out)
    # painel de uso (estático; no servidor da LNEG recebe os dados por data.php, atrás de senha)
    panel = os.path.join(DIST, 'panel')
    shutil.copytree(os.path.join(APP, 'panel'), panel)
    os.remove(os.path.join(panel, 'htaccess.txt'))
    idx = os.path.join(panel, 'index.html')
    html_panel = open(idx, encoding='utf-8').read().replace('{{VERSION}}', VERSION)
    open(idx, 'w', encoding='utf-8').write(html_panel)
    if PREVIEW:
        os.remove(os.path.join(panel, 'data.php'))   # sem PHP no GitHub Pages: o painel pede os CSV
    else:
        shutil.copy(os.path.join(APP, 'panel', 'htaccess.txt'), os.path.join(panel, '.htaccess'))
    # páginas de acessibilidade (sem o motor do jogo)
    for slug, lang in (('acessibilidade', 'pt-pt'), ('accessibility', 'en')):
        body = open(os.path.join(APP, 'pages', f'{slug}.{lang}.html'), encoding='utf-8').read()
        out, _ = page(lang, base='../')
        out = re.sub(r'<div id="game".*?</div>\n', '<div id="game">' + body + '</div>\n', out, flags=re.S)
        out = re.sub(r'<script>window\.GAME_CONFIG.*?</script>\n<script src="[^"]+"></script>\n', '', out, flags=re.S)
        d = os.path.join(DIST, slug); os.makedirs(d, exist_ok=True)
        open(os.path.join(d, 'index.html'), 'w', encoding='utf-8').write(out)
    size = sum(os.path.getsize(os.path.join(dp, f)) for dp, _, fs in os.walk(DIST) for f in fs)
    print('dist ok', round(size / 1e6, 1), 'MB')
    # espelho para o servidor de prévia local (~/.co2nstruct-serve.py serve esta pasta)
    preview = os.path.expanduser('~/.co2nstruct-preview')
    if os.environ.get('CI'):
        raise SystemExit(0)
    if os.path.exists(preview):
        shutil.rmtree(preview)
    shutil.copytree(DIST, preview)
