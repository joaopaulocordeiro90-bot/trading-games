#!/usr/bin/env python3
"""Narrow-viewport smoke: real visible controls, map and purchase cancellation; not physical device testing."""
import functools,http.server,threading
from pathlib import Path
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'test-artifacts';OUT.mkdir(exist_ok=True)
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(ROOT)))
threading.Thread(target=server.serve_forever,daemon=True).start()
url='http://127.0.0.1:%s/'%server.server_address[1]
opts=webdriver.ChromeOptions()
for flag in ['--headless=new','--no-sandbox','--disable-dev-shm-usage','--window-size=500,900']:opts.add_argument(flag)
opts.add_experimental_option('mobileEmulation',{'deviceMetrics':{'width':390,'height':844,'pixelRatio':2}})
d=webdriver.Chrome(options=opts);w=WebDriverWait(d,35)
def js(s):return d.execute_script(s)
def wait(s):return w.until(lambda _:js(s))
def click(css):
    el=w.until(lambda _:d.find_element(By.CSS_SELECTOR,css))
    js("arguments[0].scrollIntoView({block:'nearest'});",) if False else None
    d.execute_script("arguments[0].scrollIntoView({block:'nearest'});",el)
    el.click()
def modal():
    wait("return document.getElementById('tg-round-dialog')?.open")
    assert js("const x=document.getElementById('tg-round-dialog').getBoundingClientRect();return x.left>=0&&x.right<=innerWidth+1&&x.bottom<=innerHeight+1")
    assert js("const x=document.querySelector('#tg-round-dialog .tg-ru-footer').getBoundingClientRect();return x.bottom<=innerHeight+1")
try:
    d.get(url+'?campaign=1')
    wait("return !!document.getElementById('campaignLevelsContainer')")
    js("localStorage.setItem('tg_campaign_unlocked_level','3')")
    d.get(url+'?campaign=1')
    wait("return !!document.querySelector('[onclick=\"window.startCampaignLevel(1)\"]')")
    js("window.startCampaignLevel(1)")
    wait("return document.querySelectorAll('#l1m-map .l1m-money-pin').length===4")
    assert js("return document.querySelector('#l1m-map').clientWidth<760")
    click('[data-l1m-tab=offers]')
    click('#l1m-panel .l1m-offer')
    click('#l1m-buy');modal();d.save_screenshot(str(OUT/'mobile-l1-confirm.png'));click('#tg-ru-cancel')
    for level in (2,3):
        d.get(url+'campaign-multimodal.html?level='+str(level))
        wait("return document.querySelectorAll('#l1m-map .l1m-money-pin').length===4")
        click('[data-tab=offers]');click('[data-offer="1"]');click('[data-mode=rail]')
        click('#multi-buy');modal()
        d.save_screenshot(str(OUT/f'mobile-l{level}-confirm.png'));click('#tg-ru-cancel')
        assert js("return document.getElementById('multi-volume').textContent.includes('0 /')")
    print('OK: 390×844 mobile emulation, three levels, native clicks, modal within viewport and cancel.')
finally:
    d.quit();server.shutdown()
