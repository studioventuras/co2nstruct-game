# CO₂nstruct Serious Game — versão estática

Substitui o WordPress (Elementor + QSM + WPML + plugin de esforço da ExpressTech) por um site estático:
HTML, CSS e JavaScript sem dependências, 7 línguas, ~4 MB. Só o registo de estatísticas usa PHP (`api/track.php`).

## Estrutura

```
extract/        o que veio do backup do WordPress (20/11/2026): banco em SQLite, source.json, imagens
tools/          scripts de geração (Python 3, sem pacotes, exceto openpyxl para a planilha MASTER)
app/            fonte da ferramenta: config.json, assets/ (game.js, game.css), content/ (1 JSON por língua), media/, api/, pages/
dist/           site pronto para publicar (gerado; não editar à mão)
tests/          playtest.js: joga o jogo inteiro no Chrome headless e corre o axe (WCAG 2.1 AA)
reports/        simulação do esforço, estatísticas do histórico, screenshots dos testes
```

## Fluxo de trabalho

```bash
python3 tools/build_content.py     # source.json (+ overlay da MASTER) -> app/content/<lang>.json
python3 tools/build_site.py        # app/ -> dist/ (e espelho em ~/.co2nstruct-preview para a prévia)
```

Prévia local: servidor `co2nstruct-game` em `.claude/launch.json` do workspace (porta 8792).

## Regras do jogo (app/config.json)

- `effort.pool`: esforço inicial (100).
- `effort.costs`: custo por nível (1 = €, 2 = €€, 3 = €€€) por fase. Padrão: proposta da Cristine aprovada pela Sofia (1-3-5 / 2-4-6 / 3-5-7).
- `effort.guard`: `reserve` impede escolhas que deixariam o jogador sem esforço para as decisões seguintes (o jogo nunca trava).
- Pontos por resposta, ordem das telas, bónus e faixas dos finais vêm do QSM sem alteração.
- Os finais usam faixas contíguas 120–189 / 190–259 / 260–330. No QSM havia um buraco entre 160 e 189 (nenhum final aparecia).

## Traduções

- Fonte: WPML String Translation do backup. O prefixo `€ |` sai do texto e vira o nível de esforço.
- Textos novos (barra de esforço, placar, rodapé): `tools/ui_strings.json` — rascunho, precisa de revisão dos parceiros.
- Quando a planilha MASTER voltar revista:
  `python3 tools/import_master.py MASTER.xlsx` (simulação) e depois `--apply`; em seguida os dois builds.
- `app/content/_report.json` lista o que ainda cai para inglês.

## Publicação (servidor da LNEG, Apache + PHP 8.3)

1. Backup completo do WordPress atual (ficheiros + base de dados) guardado fora do servidor.
2. Mover o WordPress para fora de `public_html` (não apagar até à aprovação final).
3. Enviar o conteúdo de `dist/` para `public_html` (inclui `.htaccess` com redirecionamentos dos endereços antigos).
4. Confirmar que `api/track.php` consegue escrever em `../co2nstruct-data/` (fora da pasta pública).
5. Testar: as 7 línguas, endereços antigos (`/?qsm_quiz=phase-1`, `/pt-pt/?qsm_quiz=fase-1`, `/construct/phase-1/`), registo de uma partida.
6. Correr o AccessMonitor e preencher a declaração no gerador oficial; substituir `app/pages/acessibilidade.pt-pt.html`.

## Site de validação (GitHub Pages)

Cada `git push` na branch `main` publica a versão de validação (workflow `.github/workflows/pages.yml`).
Esse build usa `PREVIEW=1`: sem registo de estatísticas, com `noindex` e `robots.txt` a bloquear motores de busca.
O GitHub só roda `build_site.py`; o conteúdo (`app/content/`) é gerado no Mac, porque `extract/` (backup com a base
de dados do WordPress) nunca vai para o repositório.

Para alterar textos: editar `tools/ui_strings.json` ou aplicar a MASTER, rodar `build_content.py`, fazer commit e push.

## Painel de uso (`/panel/`)

Página só de visualização, em português, que lê os registos anónimos de `api/track.php`:
percurso fase a fase, partidas por mês, língua, perfil, pontuação final, final mostrado e esforço usado,
com filtros (período, língua, origem), tabela por gráfico e botão "Exportar CSV filtrado".

- **No servidor da LNEG:** os dados chegam por `panel/data.php`, que junta os `events-AAAA-MM.csv` de
  `co2nstruct-data/` (fora da pasta pública). A pasta tem senha (`.htaccess` + `.htpasswd`):
  `htpasswd -c /home/seriousgame-co2nstruct/co2nstruct-data/.htpasswd lneg`
- **Histórico do WordPress:** `python3 tools/historical_events.py` gera `reports/historico-qsm-eventos.csv`;
  copiá-lo para `co2nstruct-data/` faz o painel mostrar também as 743 partidas antigas (origem "QSM").
- **Em qualquer outro lugar** (GitHub Pages, ficheiro local): o painel pede os CSV e lê-os só no navegador.
- **Teste:** `python3 tools/make_sample_events.py` cria dados SIMULADOS em `reports/amostra/` (o painel avisa
  em destaque quando os carrega). Nunca enviar estes ficheiros para o servidor.
