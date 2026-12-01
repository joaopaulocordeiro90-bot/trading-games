#!/usr/bin/env python3
"""E2E Chrome da interface L1 integrada ao caderno e quadro de ofertas originais.
Usado somente nas PRs; percorre 5 rodadas e verifica outros modos.
"""
import functools
import http.server
from pathlib import Path
import threading
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
from selenium.common.exceptions import NoAlertPresentException

ROOT = Path(__file__).resolve().parents[1]
ARTIFACTS = ROOT / 'test-artifacts'
ARTIFACTS.mkdir(exist_ok=True)
handler=functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(ROOT))
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
opt=webdriver.ChromeOptions()
for flag in ('--headless=new','--no-sandbox','--disable-dev-shm-usage','--window-size=1600,960'):
    opt.add_argument(flag)
opt.set_capability('goog:loggingPrefs',{'browser':'ALL'})
driver=webdriver.Chrome(options=opt)
wait=WebDriverWait(driver,25)
def js(x): return driver.execute_script(x)
def click(css):
    return js(f"""const el=document.querySelector({css!r}); if(!el) throw Error('Botão não encontrado: {css}'); el.click();""")
def no_canvas():
    assert not driver.find_elements(By.CSS_SELECTOR,'#canvasWrap,#canvasStage,#bgImg,#overlayLayer,.hotspot,canvas'), 'Tela legada presente na campanha'
    assert not js("return !!document.querySelector('.topbar') && getComputedStyle(document.querySelector('.topbar')).display!=='none' && !!document.querySelector('#screen')"), 'Topbar legada visível'
def ready():
    wait.until(lambda d:js("return !!document.getElementById('campaign-l1-realmap') && document.querySelectorAll('#l1m-map .l1m-money-pin').length===4"))
    no_canvas()
def stage(name):
    wait.until(lambda d:js("return state.stage")==name)
    no_canvas()
try:
    base=f'http://127.0.0.1:{server.server_address[1]}/'
    driver.get(base)
    wait.until(lambda d:js("return document.body.classList.contains('at-home') && !!document.querySelector('.harbor')"))
    no_canvas()
    # Verifica o primeiro paint sem o motor JS: não pode piscar a topbar antiga.
    driver.execute_cdp_cmd('Network.enable',{})
    driver.execute_cdp_cmd('Network.setBlockedURLs',{'urls':['*game.js*']})
    driver.get(base+'game.html?campaign=1&level=1')
    assert js("return getComputedStyle(document.querySelector('.topbar')).display")== 'none'
    assert js("return getComputedStyle(document.querySelector('.campaign-entry-loading')).display")=='grid'
    no_canvas()
    driver.execute_cdp_cmd('Network.setBlockedURLs',{'urls':[]})
    driver.get_log('browser')
    driver.get(base+'game.html?campaign=1')
    wait.until(lambda d:js("return !!document.getElementById('campanha') && !document.getElementById('campanha').hidden"))
    no_canvas()
    driver.get(base+'game.html')
    wait.until(lambda d:js("return !!document.getElementById('modos') && !document.getElementById('modos').hidden"))
    no_canvas()
    driver.get(base)
    wait.until(lambda d:js("return document.body.classList.contains('at-home')"))
    click('#theme-toggle')
    assert js("return document.documentElement.dataset.theme")=='light'
    click('#theme-toggle')
    assert js("return document.documentElement.dataset.theme")=='dark'
    click('#motion')
    assert js("return document.body.classList.contains('paused')")
    click('#motion')
    click('.hero .primary')
    wait.until(lambda d:js("return !document.getElementById('modos').hidden"))
    click('a[href="#campanha"]')
    wait.until(lambda d:js("return !document.getElementById('campanha').hidden"))
    assert js("return document.querySelectorAll('#levels .level').length")==3
    assert js("return document.querySelectorAll('#levels button[disabled]').length")==2
    click('[data-launch=level1]')
    ready()
    assert 'China reduz' in driver.find_element(By.ID,'l1m-news').text
    click('[data-l1m-action=news]')
    stage('r1_news')
    assert 'China reduz' in driver.find_element(By.ID,'screen').text
    click('.campaign-actions button')
    ready()
    click('#l1m-tabs [data-l1m-tab=book]')
    click('[data-l1m-action=partials]')
    stage('partials_menu')
    click('.campaign-actions .campaign-btn-dark')
    stage('partials_soja')
    assert 'Nenhuma compra confirmada' in driver.find_element(By.ID,'screen').text
    click('.campaign-actions button')
    stage('partials_menu')
    click('.campaign-actions .campaign-btn-light')
    ready()
    click('#l1m-tabs [data-l1m-tab=offers]')
    click('[data-l1m-offer="3"]')
    assert 'Rio Verde' in driver.find_element(By.ID,'l1m-panel').text
    click('[data-l1m-action=calculator]')
    wait.until(lambda d:len(d.find_elements(By.ID,'l1m-calc-backdrop'))==1)
    assert 'Custo CFR equivalente' in driver.find_element(By.ID,'l1m-calc-backdrop').text
    no_canvas()
    click('#l1m-calc-backdrop [data-l1-action=close]')
    click('[data-l1m-action=discard]')
    assert js("return !state.choices.exw[1]")
    click('[data-l1m-offer="3"]')
    click('#l1m-buy')
    wait.until(lambda d:js("return document.getElementById('tg-round-dialog')?.open"))
    assert js("return !state.confirmed.exw[1]")
    click('#tg-ru-cancel')
    assert js("return !state.confirmed.exw[1] && state.round===1")
    click('#l1m-buy')
    wait.until(lambda d:js("return document.getElementById('tg-round-dialog')?.open"))
    click('#tg-ru-confirm')
    wait.until(lambda d:js("return state.round===2 && !!state.confirmed.exw[1]"))
    ready()
    click('#l1m-tabs [data-l1m-tab=book]')
    click('[data-l1m-action=partials]')
    stage('partials_menu')
    click('.campaign-actions .campaign-btn-dark')
    stage('partials_soja')
    assert 'Rio Verde' in driver.find_element(By.ID,'screen').text
    click('.campaign-actions button')
    stage('partials_menu')
    click('.campaign-actions .campaign-btn-light')
    ready()
    click('[data-l1m-action=back]')
    wait.until(lambda d:js("return !!document.getElementById('campanha') && !document.getElementById('campanha').hidden"))
    no_canvas()
    # Teste isolado do motor original nos dois modos, sem modificar o acesso Expert.
    driver.get(base+'game.html?mode=guided')
    wait.until(lambda d:js("return typeof state!=='undefined' && state.gameMode==='guided' && !!document.getElementById('canvasWrap')"))
    for mode in ('guided','expert'):
        js("state.primaryMode='scenarios';state.gameMode='"+mode+"';state.campaign.active=false;state.round=1;state.guideOverlayOpen=false;state.guideFlow=null;setStage('r1_exw');")
        wait.until(lambda d:len(d.find_elements(By.ID,'overlayLayer'))==1)
        assert driver.find_elements(By.ID,'canvasWrap')
        assert not driver.find_elements(By.ID,'campaign-l1-realmap')
    driver.set_window_size(430,900)
    driver.get(base+'game.html?campaign=1&level=1')
    ready()
    driver.save_screenshot(str(ARTIFACTS/'campaign-native-mobile.png'))
    errors=[e for e in driver.get_log('browser') if e.get('level')=='SEVERE' and 'favicon' not in e.get('message','') and '/assets/audio/r1_home.mp3' not in e.get('message','') and 'server.arcgisonline.com' not in e.get('message','') and 'router.project-osrm.org' not in e.get('message','')]
    assert not errors,errors
    print('OK: portal, L1 nativo, notícia, posição, calculadora, compra/cancelamento, retorno, mobile e isolamento dos modos legados.')
finally:
    driver.quit()
    server.shutdown()
