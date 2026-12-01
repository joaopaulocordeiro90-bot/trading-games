#!/usr/bin/env python3
"""Mobile emulation: use CDP touch input and verify hit targets, not JS clicks."""
import functools,http.server,threading,json
from pathlib import Path
from selenium import webdriver
from selenium.webdriver.support.ui import WebDriverWait
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'test-artifacts';OUT.mkdir(exist_ok=True)
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(ROOT)))
threading.Thread(target=server.serve_forever,daemon=True).start()
url='http://127.0.0.1:%s/'%server.server_address[1]
opts=webdriver.ChromeOptions()
for flag in ['--headless=new','--no-sandbox','--disable-dev-shm-usage','--window-size=500,900']:opts.add_argument(flag)
opts.add_experimental_option('mobileEmulation',{'deviceMetrics':{'width':390,'height':844,'pixelRatio':2,'mobile':True,'touch':True}})
opts.set_capability('goog:loggingPrefs',{'browser':'ALL'})
d=webdriver.Chrome(options=opts);w=WebDriverWait(d,35)
def js(s,*args):return d.execute_script(s,*args)
def wait(s):return w.until(lambda _:js(s))
def tap(css):
    wait("return !!document.querySelector("+repr(css)+")")
    js("document.querySelector(arguments[0]).scrollIntoView({block:'nearest',inline:'nearest'});",css)
    def target(_):
        hit=js("""const e=document.querySelector(arguments[0]);if(!e||e.disabled)return null;
        const r=e.getBoundingClientRect(),x=(r.left+r.right)/2,y=(r.top+r.bottom)/2,h=document.elementFromPoint(x,y);
        return {x,y,ok:!!h&&e.contains(h),hit:h?.outerHTML.slice(0,180),rect:r.toJSON(),scroll:scrollY};""",css)
        if hit and hit['ok']:return hit
        return False
    hit=w.until(target,message='Control covered: '+css)
    print('TOUCH',css,json.dumps(hit,ensure_ascii=False),flush=True)
    d.execute_cdp_cmd('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':hit['x'],'y':hit['y']}]})
    d.execute_cdp_cmd('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
def modal():
    wait("return document.getElementById('tg-round-dialog')?.open")
    assert js("const x=document.getElementById('tg-round-dialog').getBoundingClientRect();return x.left>=0&&x.right<=innerWidth+1&&x.bottom<=innerHeight+1")
    assert js("const x=document.querySelector('#tg-round-dialog .tg-ru-footer').getBoundingClientRect();return x.bottom<=innerHeight+1")
def ready():
    wait("return document.querySelectorAll('#l1m-map .l1m-money-pin').length===4")
    wait("return !!document.querySelector('.l1m-tabs button.active') && document.querySelector('.l1m-side-scroll').textContent.length>20")
    assert js("return document.querySelector('#l1m-map').clientWidth<=400 && innerWidth<=400")
    assert js("return !document.querySelector('#canvasWrap,#canvasStage,#bgImg,#overlayLayer,.hotspot,canvas')")
try:
    d.get(url+'?campaign=1')
    wait("return !document.getElementById('campanha').hidden && !!document.querySelector('[data-launch=level1]')")
    js("localStorage.setItem('tg_campaign_unlocked_level','3')")
    d.get(url+'?campaign=1')
    wait("return !!document.querySelector('[data-launch=level3]')")
    tap('[data-launch=level1]')
    ready()
    d.save_screenshot(str(OUT/'mobile-l1-start.png'))
    tap('#l1m-tabs [data-l1m-tab=offers]')
    wait("return state.campaign.l1Tab==='offers' && document.querySelectorAll('#l1m-panel .l1m-offer').length===4")
    tap('#l1m-panel .l1m-offer');wait("return !document.getElementById('l1m-buy').disabled")
    tap('#l1m-buy');modal();d.save_screenshot(str(OUT/'mobile-l1-confirm.png'));tap('#tg-ru-cancel')
    wait("return !document.getElementById('tg-round-dialog').open")
    assert js("return !state.confirmed.exw[state.round] && state.round===1")
    tap('#l1m-buy');modal();tap('#tg-ru-confirm')
    wait("return state.round===2 && !!state.confirmed.exw[1]")
    for level in (2,3):
        d.get(url+'campaign-multimodal.html?level='+str(level))
        ready()
        tap('#multi-tabs [data-tab=offers]');wait("return document.querySelectorAll('[data-offer]').length===4")
        tap('[data-offer="1"]');wait("return !!document.querySelector('[data-mode=rail]')")
        tap('[data-mode=rail]');wait("return !document.getElementById('multi-buy').disabled")
        tap('#multi-buy');modal()
        d.save_screenshot(str(OUT/f'mobile-l{level}-confirm.png'));tap('#tg-ru-cancel')
        wait("return !document.getElementById('tg-round-dialog').open")
        assert js("return document.getElementById('multi-volume').textContent.includes('0 /')")
        tap('#multi-buy');modal();tap('#tg-ru-confirm')
        wait("return document.querySelector('#multi-rounds .active')?.textContent==='2'")
        assert not js("return document.getElementById('multi-volume').textContent.includes('0 / 60.000') && document.getElementById('multi-volume').textContent.startsWith('0 /')")
    print('OK: 390×844 mobile emulation, three levels, real touch input, hit targets, modal containment, cancel and advance.')
except Exception:
    d.save_screenshot(str(OUT/'mobile-failure.png'))
    print('MOBILE STATE',js("return {stage:typeof state!=='undefined'?state.stage:null,tab:typeof state!=='undefined'?state.campaign.l1Tab:null,width:innerWidth,height:innerHeight,scrollY,active:document.querySelector('.l1m-tabs .active')?.outerHTML,panel:document.querySelector('.l1m-side-scroll')?.textContent.slice(0,400)}"),flush=True)
    print('BROWSER LOGS',d.get_log('browser')[-20:],flush=True)
    raise
finally:
    d.quit();server.shutdown()
