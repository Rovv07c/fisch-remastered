from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright
from pathlib import Path
import os

os.chdir(Path(__file__).parent)
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

server = ThreadingHTTPServer(('127.0.0.1', 0), Quiet)
Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}/index.html'
try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv('FISCH_CHROMIUM') or None,
            args=['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'])
        page = browser.new_page(viewport={'width': 390, 'height': 844})
        page.set_default_timeout(5000)
        errors = []
        page.on('pageerror', lambda err: errors.append(str(err)))
        page.goto(url)
        page.get_by_role('button', name='Entrar como mestre (teste)').click()
        page.get_by_role('button', name='Mapa e ações', exact=True).click()
        page.get_by_text('Lago Maroto / Cais', exact=True).first.wait_for()
        page.get_by_role('button', name='Aceitar missão').click()
        page.get_by_text('0/1 capturas', exact=True).wait_for()
        page.get_by_role('button', name='Pesca', exact=True).click()
        def submit(selector, values):
            form = page.locator(selector)
            for key, value in values.items():
                form.locator(f'[name="{key}"]').fill(str(value))
            form.locator('button').last.click()
        def next_player_round():
            page.locator('#advance').click()
            page.locator('#advance').click()
        submit('#cast', {'wait': 1})
        next_player_round()
        page.locator('#wait button').click()
        next_player_round()
        submit('#rarity8', {'d': 10})
        submit('#species8', {'d': 1})
        submit('#mutationRoll8', {'d': 1})
        submit('#hook', {'weight': 5})
        submit('#pull', {'a': 20, 'b': 1})
        next_player_round()
        submit('#pull', {'a': 20, 'b': 1})
        page.get_by_text('Peixe capturado! Inventário e XP atualizados.', exact=True).last.wait_for()
        next_player_round()
        page.get_by_role('button', name='Mapa e ações', exact=True).click()
        page.get_by_text('1/1 capturas', exact=True).wait_for()
        page.get_by_role('button', name='Reivindicar recompensa').click()
        snapshot = page.evaluate("JSON.parse(localStorage.getItem('fisch-demo'))")
        assert snapshot['players'][0]['money'] == 5150
        assert snapshot['players'][0]['xp'] == 10
        assert len(snapshot['discoveries']) == 1
        assert snapshot['items'][-1]['name'] == 'Lambari'
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        page.get_by_role('button', name='Inventário', exact=True).click()
        page.get_by_role('heading', name='Lambari × 1', exact=True).wait_for()
        page.get_by_role('button', name='Bestiário', exact=True).click()
        page.get_by_text('1 de 3 espécies descobertas').wait_for()
        page.reload()
        page.get_by_role('button', name='Entrar como mestre (teste)').click()
        page.get_by_text('1 de 3 espécies descobertas').wait_for()
        page.get_by_role('button', name='Espécies', exact=True).click()
        page.get_by_role('button', name='Nova espécie').click()
        form = page.locator('#species')
        form.locator('[name=name]').fill('Peixe-Nariz')
        form.locator('[name=details]').fill('Espécie de teste do catálogo.')
        form.locator('[name=pulls]').fill('4')
        form.locator('[name=island]').select_option('Ilha da Brisa')
        form.locator('[name=fishRegion]').select_option('Porto dos Corais')
        form.get_by_role('button', name='Usar preço recomendado').click()
        form.get_by_role('button', name='Salvar espécie').click()
        data = page.evaluate("JSON.parse(localStorage.getItem('fisch-demo'))")
        species = next(f for f in data['species'] if f['name'] == 'Peixe-Nariz')
        assert species['price'] > 0
        assert data['catalog']['fish-rules'][species['id']]['region'] == 'Porto dos Corais'
        assert data['catalog']['fish-rules'][species['id']]['pulls'] == 4
        assert not errors, errors
        browser.close()
        print('Chromium móvel: pescaria, troca de turno, XP, missão, bestiário, inventário e salvamento passaram.')
finally:
    server.shutdown()
