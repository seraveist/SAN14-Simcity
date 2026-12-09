"""Smoke-test a local or deployed site with Chromium. Requires Python websockets."""
import argparse
import base64
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import subprocess
import tempfile
import threading
import time
from urllib.request import urlopen
from urllib.parse import urljoin

from websockets.sync.client import connect


def check(chrome, url, fixture=None, image=None):
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
        proc=subprocess.Popen([str(chrome),'--headless=new','--disable-gpu','--disable-extensions',
            '--disable-background-networking','--no-first-run','--no-default-browser-check','--remote-debugging-port=0',
            '--user-data-dir='+profile,'about:blank'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        try:
            marker=Path(profile)/'DevToolsActivePort'
            deadline=time.monotonic()+25
            while time.monotonic()<deadline:
                try:
                    port=int(marker.read_text().splitlines()[0])
                    break
                except (OSError,ValueError,IndexError):
                    time.sleep(.1)
            else:
                raise TimeoutError('Chromium debugging port was not ready')
            endpoint=f'http://127.0.0.1:{port}'
            page=next(t for t in json.load(urlopen(endpoint+'/json/list')) if t['type']=='page')
            with connect(page['webSocketDebuggerUrl'],max_size=8_000_000) as ws:
                counter=0
                def call(method,**params):
                    nonlocal counter
                    counter+=1;ws.send(json.dumps(dict(id=counter,method=method,params=params)))
                    while True:
                        msg=json.loads(ws.recv(timeout=20))
                        if msg.get('id')!=counter:continue
                        if 'error' in msg:raise RuntimeError(msg['error'])
                        return msg['result']
                def js(code):
                    r=call('Runtime.evaluate',expression=code,returnByValue=True,awaitPromise=True)
                    if 'exceptionDetails' in r:raise RuntimeError(r['exceptionDetails'])
                    return r['result'].get('value')
                def wait(code):
                    end=time.monotonic()+30
                    while time.monotonic()<end:
                        if js(code):return
                        time.sleep(.12)
                    raise AssertionError((code,js('document.body.innerText.slice(-1500)')))
                call('Emulation.setDeviceMetricsOverride',width=1340,height=900,deviceScaleFactor=1,mobile=False)
                call('Page.navigate',url=url)
                wait("document.getElementById('originCity')?.options.length===51")
                js("""window.E=id=>document.getElementById(id);
                    window.jump=name=>{E('region').value=name;E('jump').click()};
                    window.add=(a,b)=>{E('originCity').value=a;E('targetCity').value=b;E('addRoute').click()};""")
                def center_click(region, dx=0, dy=0):
                    js('jump('+json.dumps(region)+')')
                    point=js("""(()=>{const r=E('map').getBoundingClientRect();
                        return [r.left+r.width/2,r.top+r.height/2]})()""")
                    x,y=point[0]+dx,point[1]+dy
                    for event in ('mousePressed','mouseReleased'):
                        call('Input.dispatchMouseEvent',type=event,x=x,y=y,button='left',clickCount=1)
                center_click('수춘')
                wait("E('prompt').textContent.includes('수춘 출발')")
                center_click('광릉')
                wait("E('days').textContent==='20' && E('moves').textContent==='39'")
                center_click('강도',dy=-66)
                js("E('place').click()")
                wait("E('count').textContent==='1' && E('days').textContent==='21' && E('moves').textContent==='40'")
                js("E('undo').click()")
                wait("E('days').textContent==='20' && E('count').textContent==='0'")
                center_click('광릉')
                center_click('강도',dy=-66)
                wait("E('routeCount').textContent==='2 / 5' && E('routes').innerText.includes('190, 102') && E('days').textContent!=='–'")
                js("add(31691,15468);add(2841,11373);add(32935,21899)")
                wait("E('routes').children.length===5 && E('addRoute').disabled && !E('routes').innerText.includes('계산 중')")
                if image:
                    js("E('fit').click()")
                    time.sleep(.15)
                    image.write_bytes(base64.b64decode(call('Page.captureScreenshot',format='png')['data']))
                downloads=Path(profile)/'world-plans';downloads.mkdir()
                call('Browser.setDownloadBehavior',behavior='allow',downloadPath=str(downloads))
                js("E('savePlan').click()")
                end=time.monotonic()+8
                while not list(downloads.glob('*.json')) and time.monotonic()<end:time.sleep(.08)
                saved=next(downloads.glob('*.json'))
                assert len(json.loads(saved.read_text(encoding='utf8'))['routes'])==5
                js("E('routes').lastChild.lastChild.click()")
                wait("E('routes').children.length===4 && !E('addRoute').disabled")
                picker=call('DOM.querySelector',nodeId=call('DOM.getDocument')['root']['nodeId'],selector='#planFile')['nodeId']
                call('DOM.setFileInputFiles',nodeId=picker,files=[str(saved)])
                wait("E('routes').children.length===5 && E('addRoute').disabled")
                call('Page.reload')
                wait("document.querySelectorAll('#routes li').length===5 && document.getElementById('days').textContent==='20'")
                call('Emulation.setDeviceMetricsOverride',width=390,height=844,deviceScaleFactor=1,mobile=True)
                wait("document.documentElement.scrollWidth<=390 && document.querySelector('#map').clientWidth>250")
                if image:
                    image.with_name(image.stem+'-mobile.png').write_bytes(base64.b64decode(call('Page.captureScreenshot',format='png')['data']))
                print(json.dumps(dict(url=url,cities=51,map_clicks=True,custom_target=True,shared_plan=True,
                    routes=5,save_reload=True,mobile=True)))
                if not fixture:return
                call('Emulation.setDeviceMetricsOverride',width=1340,height=900,deviceScaleFactor=1,mobile=False)
                call('Page.navigate',url=urljoin(url,'local.html'))
                wait("document.getElementById('days')?.textContent==='31'")
                js("window.E=id=>document.getElementById(id);window.change=(id,v)=>{E(id).value=v;E(id).dispatchEvent(new Event('change'))}")
                if image:
                    image.write_bytes(base64.b64decode(call('Page.captureScreenshot',format='png')['data']))
                js("E('examples').click(); [...document.querySelectorAll('.examples button')].find(b=>b.textContent.includes('철쇄 3개')).click()")
                wait("E('days').textContent==='32' && E('count').textContent==='3'")
                js("E('undo').click()")
                wait("E('days').textContent==='–' && E('resultNote').textContent.includes('연결')")
                js("E('undo').click();E('undo').click();change('route','수춘 → 광릉');E('examples').click();[...document.querySelectorAll('.examples button')].find(b=>b.textContent.includes('토성 6개')).click()")
                wait("E('days').textContent==='24' && E('moves').textContent==='42'")
                downloads=Path(profile)/'plans';downloads.mkdir()
                call('Browser.setDownloadBehavior',behavior='allow',downloadPath=str(downloads))
                js("E('savePlan').click()")
                end=time.monotonic()+8
                while not list(downloads.glob('*.json')) and time.monotonic()<end:time.sleep(.08)
                saved=next(downloads.glob('*.json'));assert len(json.loads(saved.read_text(encoding='utf8'))['plan'])==6
                js("E('undo').click()")
                doc=call('DOM.getDocument')['root']['nodeId']
                picker=call('DOM.querySelector',nodeId=doc,selector='#planFile')['nodeId']
                call('DOM.setFileInputFiles',nodeId=picker,files=[str(saved)])
                wait("E('count').textContent==='6' && E('days').textContent==='24'")
                js("E('examples').click();document.querySelector('.examples button').click();E('buildLayer').click()")
                wait("E('days').textContent==='20' && E('buildLayer').getAttribute('aria-pressed')==='true'")
                if fixture:
                    doc=call('DOM.getDocument')['root']['nodeId']
                    file_input=call('DOM.querySelector',nodeId=doc,selector='#localFiles')['nodeId']
                    call('DOM.setFileInputFiles',nodeId=file_input,files=[str((fixture/n).resolve()) for n in ('board.json.gz','preview.bin.gz')])
                    wait("E('source').textContent==='내 지도' && E('days').textContent==='20'")
                    js("E('region').value='강도';E('jump').click();window.up=()=>E('map').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp'}));up();up();up();change('facility','9');E('place').click()")
                    wait("E('count').textContent==='1' && E('days').textContent==='21'")
                    js("up();E('place').click()")
                    wait("E('count').textContent==='2' && E('days').textContent==='21' && E('moves').textContent==='40'")
                    js("E('undo').click();E('undo').click()")
                    wait("E('count').textContent==='0' && E('days').textContent==='20'")
                call('Emulation.setDeviceMetricsOverride',width=390,height=844,deviceScaleFactor=1,mobile=True)
                wait("document.documentElement.scrollWidth<=390 && E('map').getBoundingClientRect().width>250")
                if image:
                    image.with_name(image.stem+'-mobile.png').write_bytes(base64.b64decode(call('Page.captureScreenshot',format='png')['data']))
                print(json.dumps(dict(url=url,public_examples=True,custom_placement=bool(fixture),mobile=True),ensure_ascii=False))
        finally:
            proc.terminate()
            proc.wait(timeout=10)


if __name__=='__main__':
    args=argparse.ArgumentParser()
    args.add_argument('--chrome',type=Path,required=True)
    args.add_argument('--url');args.add_argument('--fixture',type=Path);args.add_argument('--image',type=Path)
    opts=args.parse_args()
    if opts.url:check(opts.chrome,opts.url,opts.fixture,opts.image)
    else:
        root=Path(__file__).resolve().parents[1]/'docs'
        handler=functools.partial(SimpleHTTPRequestHandler,directory=str(root))
        with ThreadingHTTPServer(('127.0.0.1',0),handler) as server:
            threading.Thread(target=server.serve_forever,daemon=True).start()
            try:check(opts.chrome,f'http://127.0.0.1:{server.server_port}/',opts.fixture,opts.image)
            finally:server.shutdown()
