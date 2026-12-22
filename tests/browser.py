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

from websockets.sync.client import connect


def check(chrome, url, image=None):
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
                def press(x,y,touch=False):
                    if touch:
                        call('Input.dispatchTouchEvent',type='touchStart',touchPoints=[dict(x=x,y=y)])
                        call('Input.dispatchTouchEvent',type='touchEnd',touchPoints=[])
                    else:
                        for event in ('mousePressed','mouseReleased'):
                            call('Input.dispatchMouseEvent',type=event,x=x,y=y,button='left',clickCount=1)
                def button(id,touch=False):
                    x,y=js("""(()=>{const key=%s,el=document.getElementById(key)||document.querySelector(key);
                        el.scrollIntoView({block:'nearest'});const r=el.getBoundingClientRect();
                        const x=r.left+r.width/2,y=r.top+r.height/2;
                        if(el.disabled||!el.contains(document.elementFromPoint(x,y)))throw Error(el.id+' unreachable');
                        return [x,y]})()"""%json.dumps(id))
                    press(x,y,touch)
                def center_click(region, dx=0, dy=0,touch=False):
                    js('jump('+json.dumps(region)+')')
                    js("E('map').scrollIntoView({block:'center'})")
                    point=js("""(()=>{const r=E('map').getBoundingClientRect();
                        return [r.left+r.width/2,r.top+r.height/2]})()""")
                    x,y=point[0]+dx,point[1]+dy
                    press(x,y,touch)
                    return x,y
                def toggle_closed(point,touch=False):
                    press(*point,touch=touch)
                    wait("E('tilePopup').hidden && document.activeElement===E('map')")
                    # Enter only reopens the popup if a tile is still selected.
                    call('Input.dispatchKeyEvent',type='keyDown',key='Enter',code='Enter')
                    call('Input.dispatchKeyEvent',type='keyUp',key='Enter',code='Enter')
                    assert js("E('tilePopup').hidden")
                def build(kind,touch=False):
                    button('openBuild',touch)
                    button('#allowedFacilities [data-kind="'+str(kind)+'"]',touch)
                def wait_for_paint():
                    # Atlas queues its canvas draw on the next frame, after the controls change.
                    js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))')
                def capture(suffix):
                    wait_for_paint()
                    if image:
                        image.with_name(image.stem+suffix+'.png').write_bytes(base64.b64decode(call('Page.captureScreenshot',format='png')['data']))
                def route_info(text):
                    wait("E('routes').querySelector('small')?.textContent==="+json.dumps(text))
                def load_plan(file):
                    root=call('DOM.getDocument')['root']['nodeId']
                    picker=call('DOM.querySelector',nodeId=root,selector='#planFile')['nodeId']
                    call('DOM.setFileInputFiles',nodeId=picker,files=[str(file)])
                def check_plan_actions(touch=False):
                    assert js("""(()=>{const actions=[...document.querySelectorAll('.plan-actions button')];
                        const boxes=actions.map(b=>b.getBoundingClientRect());
                        return actions.map(b=>b.textContent).join(',')==='저장,로드,초기화' &&
                          boxes.every(r=>r.top===boxes[0].top && Math.abs(r.width-boxes[0].width)<1 &&
                            r.left>=0 && r.right<=innerWidth && r.height>=%d)})()"""%(44 if touch else 30))
                def habi_marker(reason):
                    # Sample the upper right of (188, 85) at the zoom used by region search.
                    wait("""(()=>{const c=E('map'),icon=E('layerKey').querySelector('[data-reason="%s"]');
                        const target=icon.getContext('2d').getImageData(14,14,1,1).data;
                        const patch=c.getContext('2d').getImageData(c.width/2+57,c.height/2+68,9,8).data;
                        for(let i=0;i<patch.length;i+=4){
                            if([0,1,2].every(k=>Math.abs(patch[i+k]-target[k])<9))return true;
                        }
                        return false})()"""%reason)
                assert js(r"!document.querySelector('.result,.basekey,.build-tools,#status,#examples') && !performance.getEntriesByType('resource').some(r=>/\/data\/(routes|movement)[.]json/.test(r.name))")
                assert js("!document.querySelector('#builder,#overlayFacility,#blockedGroup,#blockedFacilities')")
                assert js("!E('buildLayer') && !E('terrainLayer') && !E('empty').hidden")
                assert js("E('comparison').hidden && E('baseLegend').hidden")
                wait("!E('overviewKey').hidden && E('layerKey').hidden")
                assert js("""!E('overviewKey').hidden && E('layerKey').hidden && [...E('layerKey').querySelectorAll('canvas')].map(c=>{
                    const pixel=c.getContext('2d').getImageData(14,14,1,1).data;
                    return pixel[3]>0 && c.dataset.reason;
                }).join(',')==='terrain,partial,cap,other'""")
                assert js("""(()=>{const alpha=(id,x,y)=>E('layerKey').querySelector('[data-reason="'+id+'"]')
                    .getContext('2d').getImageData(x,y,1,1).data[3];
                    return alpha('partial',14,11)>0 && !alpha('partial',7,14) &&
                        alpha('cap',7,14)>0 && !alpha('cap',14,10) &&
                        alpha('other',8,8)>0 && !alpha('other',7,14);
                })()""")
                center_click('하비',dx=19,dy=-7)
                wait("E('popupTile').textContent==='하비 186,81' && !E('layerKey').hidden && E('overviewKey').hidden")
                center_click('하비',dx=-19,dy=99)
                build(5)
                center_click('하비',dx=38,dy=110)
                build(3)
                center_click('하비',dx=57,dy=77)
                wait("E('popupTile').textContent==='하비 188,85' && E('empty').hidden && E('quota').innerText==='평지 · 시설 1/18' && E('reasonTitle').innerText.includes('6종 제한')")
                habi_marker('partial')
                assert js("E('restrictionList').textContent.includes('진 (187, 87)') && !E('restrictions').hidden")
                js("E('restrictions').open=true")
                wait("E('restrictionList').innerText.includes('2칸 이내 제한')")
                if image:
                    image.with_name(image.stem+'-boundary.png').write_bytes(base64.b64decode(call('Page.captureScreenshot',format='png')['data']))
                js("E('restrictions').open=false")
                button('openBuild')
                assert js("""[...E('allowedFacilities').children].map(b=>b.textContent).join(',')===
                    '토성,석벽,불함정,맹화함정,구덩이'""")
                # Fill the 17 remaining Habi slots through the same construction menu.
                for y,columns in [(75,range(184,187)),(76,range(182,188)),(77,range(182,189)),(78,[182])]:
                    for x in columns:
                        center_click('하비',dx=(x-185)*22*3**.5/2,dy=(y-82.0+.5-(x%2)*.5)*22)
                        build(9)
                center_click('하비',dx=57,dy=77)
                wait("E('quota').innerText==='평지 · 시설 18/18' && E('reasonTitle').innerText.includes('한도 도달') && E('openBuild').disabled")
                habi_marker('cap')
                if image:
                    image.with_name(image.stem+'-cap.png').write_bytes(base64.b64decode(call('Page.captureScreenshot',format='png')['data']))
                for _ in range(17):
                    button('undo')
                center_click('하비',dx=57,dy=77)
                wait("E('quota').innerText==='평지 · 시설 1/18' && E('reasonTitle').innerText.includes('6종 제한') && !E('openBuild').disabled")
                habi_marker('partial')
                button('undo')
                button('undo')
                wait("!E('empty').hidden && E('count').textContent==='0'")
                center_click('해염',dx=-95,dy=-33)
                wait("E('popupTile').textContent==='해염 205,142' && E('openBuild').disabled && E('openBuild').hidden")
                js("E('openBuild').click()")
                assert js("E('buildMenu').hidden && !E('startRoute').disabled")
                assert js("E('quota').innerText.includes('숲') && E('tileHint').innerText.includes('지형상 건설 불가') && !E('quota').hidden")
                point=center_click('수춘')
                wait("!E('tilePopup').hidden && !E('cancel').offsetWidth")
                toggle_closed(point)
                press(*point)
                wait("!E('tilePopup').hidden && !E('tileActions').hidden")
                press(point[0],point[1]-88)
                wait("!E('tilePopup').hidden && E('popupTile').textContent.includes('157,100')")
                press(*point)
                button('startRoute')
                press(*point)
                wait("!E('cancel').hidden && E('tilePopup').hidden && E('prompt').textContent.includes('다른 목표')")
                center_click('광릉')
                route_info('38칸')
                assert js("!E('wallOptions') && !document.body.textContent.includes('예시 배치') && E('resetPlan').disabled && E('undo').disabled")
                check_plan_actions()
                assert js("E('comparison').hidden && E('baseLegend').hidden && E('pinBaseline').disabled")
                capture('-empty')
                center_click('강도',dy=-66)
                build(9)
                route_info('39칸')
                wait("!E('baseLegend').hidden && E('comparisonNote').innerText==='시설 없음 38칸 → 현재 39칸'")
                assert js("E('comparison').hidden===false && !E('compareOptions').open && E('pinnedLayout').hidden && E('tileChanges').hidden")
                assert js("E('showBaseline').closest('.map-footer') && E('lineLabel').innerText==='시설이 없을 때의 경로'")
                button('#routes li button:first-child')
                capture('-wall')
                button('routeDetails')
                assert js("!E('tileChanges').hidden && E('tileChanges').innerText.includes('새로 지나는 타일 2칸')")
                button('lineLabel')
                assert js("!E('showBaseline').checked && !E('baseLegend').hidden && !E('tileChanges').hidden && E('routes').innerText.includes('+1칸')")
                button('showBaseline')
                button('routeDetails')
                button('compareSummary')
                capture('-options')
                button('pinBaseline')
                wait("E('baseLegend').hidden && E('comparisonNote').innerText.includes('현재 배치가 같습니다')")
                assert js("E('baselineTitle').innerText==='비교용 배치 · 토성 1개' && E('compareOptions').hidden && document.activeElement===E('resetBaseline')")
                capture('-pinned')
                center_click('강도',dy=-66)
                button('removeFacility')
                route_info('38칸')
                wait("E('comparisonNote').innerText==='고정한 배치 39칸 → 현재 38칸' && E('lineLabel').innerText==='고정한 배치의 경로'")
                assert js("E('resetPlan').disabled && !E('pinnedLayout').hidden && !E('baseLegend').hidden")
                button('resetBaseline')
                wait("E('comparison').hidden && E('baseLegend').hidden")
                js("E('undo').click()")
                route_info('39칸')
                js("E('undo').click()")
                route_info('38칸')
                # Older saves can include original walls even though the example controls are gone.
                legacy=Path(profile)/'old-walls.json'
                legacy.write_text(json.dumps(dict(version=3,map='ce-world-1',plan=[],removedWalls=[],routes=[[23037,22195]])),encoding='utf8')
                js("E('planFile').addEventListener('click',e=>{e.preventDefault();window.choseFile=true},{once:true})")
                button('openPlan')
                assert js("window.choseFile")
                load_plan(legacy)
                route_info('39칸')
                assert js("E('count').textContent==='5' && E('items').children.length===5 && !E('resetPlan').disabled")
                button('resetPlan')
                route_info('38칸')
                assert js("E('resetPlan').disabled && E('items').children.length===0 && !E('empty').hidden")
                button('undo')
                route_info('39칸')
                center_click('강도',dy=-66)
                build(5)
                point=center_click('강도',dx=-19,dy=-77)
                assert js("!E('openBuild').disabled && E('openBuild').textContent==='시설 5종'")
                button('openBuild')
                assert js("""[...E('allowedFacilities').children].map(b=>b.textContent).join(',')===
                    '토성,석벽,불함정,맹화함정,구덩이'""")
                toggle_closed(point)
                press(*point)
                wait("!E('tilePopup').hidden && E('buildMenu').hidden")
                button('openBuild')
                button('backTile')
                button('startRoute')
                center_click('강도',dy=-88)
                wait("E('routes').children.length===2 && E('routes').innerText.includes('189, 102') && E('tilePopup').hidden")
                js("E('undo').click()")
                js("add(31691,15468);add(2841,11373);add(32935,21899)")
                wait("E('routes').children.length===5 && E('addRoute').disabled && !E('routes').innerText.includes('계산 중')")
                center_click('당읍',dx=-19,dy=11)
                wait("E('popupTile').textContent.includes('180,100') && E('removeFacility').textContent==='토성 삭제'")
                button('removeFacility')
                if image:
                    js("E('fit').click()")
                    time.sleep(.15)
                    image.write_bytes(base64.b64decode(call('Page.captureScreenshot',format='png')['data']))
                downloads=Path(profile)/'world-plans';downloads.mkdir()
                call('Browser.setDownloadBehavior',behavior='allow',downloadPath=str(downloads))
                button('savePlan')
                end=time.monotonic()+8
                while not list(downloads.glob('*.json')) and time.monotonic()<end:time.sleep(.08)
                saved=next(downloads.glob('*.json'))
                plan=json.loads(saved.read_text(encoding='utf8'))
                assert plan['version']==6 and len(plan['routes'])==len(plan['units'])==5 and plan['removedWalls']==[22180] and [22629,22410] in plan['routes']
                # Import a previous public save that assigned this facility to a city.
                saved.write_text(json.dumps(dict(plan,version=3,plan=[[22630,9,2]])),encoding='utf8')
                js("E('undo').click()")
                js("E('routes').lastChild.lastChild.click()")
                wait("E('routes').children.length===4 && !E('addRoute').disabled")
                load_plan(saved)
                wait("E('routes').children.length===5 && E('addRoute').disabled")
                wait("E('count').textContent==='5' && !E('items').innerText.includes('측')")
                assert js("JSON.parse(localStorage.getItem('san14-simcity:public-world:v2')).plan[0].join(',')==='22630,9'")
                before_reset=js("JSON.parse(localStorage.getItem('san14-simcity:public-world:v2'))")
                button('resetPlan')
                wait("E('resetPlan').disabled && E('routes').children.length===5 && !E('routes').innerText.includes('계산 중')")
                assert js("JSON.parse(localStorage.getItem('san14-simcity:public-world:v2'))")==dict(before_reset,plan=[],removedWalls=[21960,22180,22620,23501,23721])
                button('undo')
                assert js("JSON.parse(localStorage.getItem('san14-simcity:public-world:v2'))")==before_reset
                call('Page.reload')
                wait("document.querySelectorAll('#routes li').length===5 && !document.getElementById('routes').innerText.includes('계산 중')")
                js("""window.E=id=>document.getElementById(id);
                    window.jump=name=>{E('region').value=name;E('jump').click()};""")
                call('Emulation.setDeviceMetricsOverride',width=390,height=844,deviceScaleFactor=1,mobile=True)
                wait("document.documentElement.scrollWidth<=390 && document.querySelector('#map').clientWidth>250")
                call('Emulation.setTouchEmulationEnabled',enabled=True)
                assert js("E('zoomIn').getBoundingClientRect().height>=44")
                assert js("E('mobileRoute').offsetHeight>=40 && E('mobileRoute').innerText.includes('칸')")
                js("jump('하비');E('map').scrollIntoView({block:'center'})")
                cx,cy=js("(()=>{const r=E('map').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()")
                def fingers(span):
                    return [dict(x=cx-span,y=cy,id=1),dict(x=cx+span,y=cy,id=2)]
                call('Input.dispatchTouchEvent',type='touchStart',touchPoints=fingers(40))
                call('Input.dispatchTouchEvent',type='touchMove',touchPoints=fingers(80))
                call('Input.dispatchTouchEvent',type='touchEnd',touchPoints=[])
                assert js("E('tilePopup').hidden && E('routes').children.length===5")
                press(cx+38,cy+22,touch=True)
                wait("!E('tilePopup').hidden && E('popupTile').textContent.includes('186,82') && E('hover').hidden")
                button('fit',touch=True)
                center_click('당읍',dx=-19,dy=11,touch=True)
                wait("!E('tilePopup').hidden && E('removeFacility').hidden")
                legacy.write_text(json.dumps(dict(before_reset,plan=[],removedWalls=[])),encoding='utf8')
                load_plan(legacy)
                wait("E('count').textContent==='5' && E('undo').disabled && E('tilePopup').hidden")
                center_click('당읍',dx=-19,dy=11,touch=True)
                wait("""(()=>{const box=E('tilePopup').getBoundingClientRect(),map=E('map').getBoundingClientRect();
                    return !E('tilePopup').hidden && box.left>=map.left && box.right<=map.right &&
                    box.top>=map.bottom && box.bottom<=innerHeight+1 && !E('removeFacility').hidden})()""")
                button('removeFacility',touch=True)
                wait("E('tilePopup').hidden")
                point=center_click('해염',dx=-95,dy=-33,touch=True)
                wait("E('popupTile').textContent==='해염 205,142' && E('openBuild').disabled && E('buildMenu').hidden")
                toggle_closed(point,touch=True)
                press(*point,touch=True)
                wait("!E('tilePopup').hidden && E('openBuild').disabled")
                point=center_click('강도',dy=-66,touch=True)
                button('openBuild',touch=True)
                assert js("!E('buildMenu').hidden")
                toggle_closed(point,touch=True)
                center_click('건업',dx=95,dy=-121,touch=True)
                button('chainBuild',touch=True)
                js("E('items').lastChild.firstChild.click()")
                wait("""(()=>{const c=E('map'),pixel=c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data;
                    return E('removeFacility').textContent==='철쇄 삭제' && Array.from(pixel).join(',')==='71,44,134,255'})()""")
                if image:
                    image.with_name(image.stem+'-mobile.png').write_bytes(base64.b64decode(call('Page.captureScreenshot',format='png')['data']))
                wuyi=Path(__file__).resolve().parents[1]/'planning/field-layouts/wuyi-only.json'
                load_plan(wuyi)
                route_info('19칸')
                js("E('unitSettings').open=true")
                def unit_value(id,value):
                    js("E(%s).value=%s;E(%s).dispatchEvent(new Event('change'))"%(json.dumps(id),json.dumps(value),json.dumps(id)))
                unit_value('unitFormation',4)
                route_info('21칸')
                unit_value('unitFormation',7)
                route_info('18칸')
                assert js("E('unitMobility').textContent.includes('30.507') && E('unitMobility').textContent.includes('21.333')")
                unit_value('unitNavalPolicy',5)
                wait("E('unitMobility').textContent.includes('24.533')")
                unit_value('unitNavalPolicy',0)
                js("[...E('unitTraits').querySelectorAll('input')].find(i=>i.value==='166').click()")
                wait("E('unitMobility').textContent.includes('+45%')")
                js("[...E('unitTraits').querySelectorAll('input')].find(i=>i.value==='198').click()")
                wait("E('unitMobility').textContent.includes('+50%')")
                assert js("JSON.parse(localStorage.getItem('san14-simcity:public-world:v2')).units[0].traits.join(',')==='166,198'")
                call('Page.reload')
                wait("document.getElementById('unitFormation')?.value==='7'")
                js("window.E=id=>document.getElementById(id)")
                assert js("[...E('unitTraits').querySelectorAll('input')].find(i=>i.value==='166').checked && [...E('unitTraits').querySelectorAll('input')].find(i=>i.value==='198').checked")
                js("E('originCity').value=22195;E('targetCity').value=27251;E('addRoute').click()")
                wait("E('routes').children.length===2 && !E('routes').textContent.includes('계산 중')")
                unit_value('unitFormation',4)
                units=js("JSON.parse(localStorage.getItem('san14-simcity:public-world:v2')).units")
                assert [u['formation'] for u in units]==[7,4]
                js("E('routes').firstChild.firstChild.click()")
                assert js("E('unitFormation').value==='7'")
                for trait in ['166','198','177']:
                    js("[...E('unitTraits').querySelectorAll('input')].find(i=>i.value==="+json.dumps(trait)+").click()")
                unit_value('unitAge',65)
                wait("!E('unitAgeLabel').hidden && E('unitMobility').textContent.includes('+25%')")
                js("[...E('unitTraits').querySelectorAll('input')].find(i=>i.value==='144').click()")
                wait("E('unitMobility').textContent.includes('+25%')")
                current=js("JSON.parse(localStorage.getItem('san14-simcity:public-world:v2'))")
                invalid=Path(profile)/'invalid-unit.json'
                bad=json.loads(json.dumps(current));bad['units'][0]['formation']=999
                invalid.write_text(json.dumps(bad),encoding='utf8');load_plan(invalid)
                wait("E('dialog').open && E('dialogTitle').textContent==='배치 불러오기 실패'")
                assert js("JSON.parse(localStorage.getItem('san14-simcity:public-world:v2')).units[0].formation===7")
                js("E('close').click()")
                restored=Path(profile)/'unit-save.json';restored.write_text(json.dumps(current),encoding='utf8')
                unit_value('unitFormation',6);load_plan(restored)
                wait("E('unitFormation').value==='7' && !E('routes').textContent.includes('계산 중')")
                assert js("E('unitAge').value==='65' && E('unitMobility').textContent.includes('+25%')")
                if image:
                    js("E('unitSettings').open=true;E('unitSettings').scrollIntoView({block:'center'})")
                    image.with_name(image.stem+'-units.png').write_bytes(base64.b64decode(call('Page.captureScreenshot',format='png')['data']))
                # Use a temporary browser profile throughout, including recovery tests.
                def reload_ui():
                    js("window.previousPage=true")
                    call('Page.reload')
                    wait("!window.previousPage && document.getElementById('originCity')?.options.length===51")
                    js("""window.E=id=>document.getElementById(id);
                        window.saved=()=>JSON.parse(localStorage.getItem('san14-simcity:public-world:v2'));
                        window.add=(a,b)=>{E('originCity').value=a;E('targetCity').value=b;E('addRoute').click()};""")
                    wait("!E('routes').textContent.includes('계산 중')")
                unit_value('unitAge',151)
                assert js("E('unitAge').value==='65' && !E('unitWarning').hidden")
                unit_value('unitFormation',14)
                wait("E('unitPolicy').disabled && E('unitSummary').textContent.includes('미적용')")
                wait("!E('baseLegend').hidden")
                button('lineLabel',True)
                assert js("!E('showBaseline').checked")
                button('#routes li:nth-child(2) button:first-child',True)
                button('compareSummary',True)
                button('pinBaseline',True)
                wait("E('unitFormation').value==='4' && E('unitPolicy').disabled===false")
                reload_ui()
                assert js("saved().activeSlot===1 && saved().newUnit.formation===4 && !E('showBaseline').checked && saved().baseline.plan.length===8")
                assert js("!E('pinnedLayout').hidden && E('baseLegend').hidden && !E('compareOptions').open")
                before_reset=js("saved()")
                check_plan_actions(True)
                button('resetPlan',True)
                wait("E('resetPlan').disabled && !E('routes').innerText.includes('계산 중')")
                assert js("saved()")==dict(before_reset,plan=[],removedWalls=[21960,22180,22620,23501,23721])
                button('undo',True)
                assert js("saved()")==before_reset
                js("add(42770,47572)")
                wait("saved().units[2]?.formation===4 && !E('routes').innerText.includes('계산 중')")
                broken=js("const s=saved();s.units[0].formation=999;JSON.stringify(s)")
                js("localStorage.setItem('san14-simcity:public-world:v2',"+json.dumps(broken)+")")
                reload_ui()
                assert js("!E('storageWarning').hidden && !E('recover').hidden && E('routes').children.length===0")
                js("add(23037,22195)")
                route_info('38칸')
                assert js("localStorage.getItem('san14-simcity:public-world:v2')")==broken
                js("E('recover').click()")
                end=time.monotonic()+5
                while not list(downloads.glob('*복구*.json')) and time.monotonic()<end:time.sleep(.05)
                assert next(downloads.glob('*복구*.json')).read_text(encoding='utf8')==broken
                js("E('resumeSave').click()")
                assert js("E('storageWarning').hidden && saved().routes.length===1 && Object.keys(localStorage).some(k=>k.includes(':backup:'))")
                js("E('region').value='장사'; E('jump').click()")
                wait("E('dialog').open && document.querySelectorAll('.region-choice').length===2")
                js("document.querySelectorAll('.region-choice')[1].click()")
                assert js("E('region').value.includes('128, 173') && !E('dialog').open")
                call('Emulation.setDeviceMetricsOverride',width=1340,height=900,deviceScaleFactor=1,mobile=False)
                js("window.scrollTo(0,0); E('region').value=''; E('routes').firstChild.lastChild.click(); add(42770,47572)")
                route_info('183칸')
                capture('-long')
                js("E('routes').firstChild.firstChild.focus();E('routes').firstChild.firstChild.click()")
                assert js("document.activeElement===E('routes').firstChild.firstChild")
                js("E('routes').firstChild.lastChild.click();add(22195,27251)")
                route_info('32칸')
                unit_value('unitPolicy',3)
                js("window.jump=name=>{E('region').value=name;E('jump').click()}")
                center_click('건업',dx=95,dy=-121)
                button('chainBuild')
                wait("E('comparisonNote').innerText==='32칸 유지 · 새로 지나는 타일 3칸' && !E('baseLegend').hidden")
                assert js("E('routeDetails').hidden && E('routes').innerText.includes('경로 변경') && E('showBaseline').checked")
                button('#routes li button:first-child')
                button('lineLabel')
                assert js("!E('baseLegend').hidden && !E('showBaseline').checked && !saved().showBaseline")
                capture('-no-dashes')
                js("window.noDashes=E('map').toDataURL()")
                button('lineLabel')
                wait("E('showBaseline').checked && saved().showBaseline")
                capture('-compare')
                wait("E('map').toDataURL()!==window.noDashes")
                button('lineLabel')
                wait_for_paint()
                wait("E('map').toDataURL()===window.noDashes")
                button('lineLabel')
                wait_for_paint()
                assert js("E('showBaseline').checked && E('map').toDataURL()!==window.noDashes")
                assert js("E('comparisonNote').innerText==='32칸 유지 · 새로 지나는 타일 3칸'")
                button('undo')
                wait("E('comparison').hidden && E('baseLegend').hidden")
                # A blocked destination remains identifiable and the baseline can be recovered.
                blocked=js("const s2=saved();s2.routes=[[23037,22630]];s2.plan=[[22630,9]];s2")
                restored.write_text(json.dumps(blocked),encoding='utf8')
                load_plan(restored)
                route_info('도달 불가')
                assert js("E('comparisonNote').innerText.includes('목표에 시설') && !E('baseLegend').hidden")
                button('compareSummary')
                button('pinBaseline')
                wait("E('comparisonNote').innerText.includes('두 배치 모두 도달 불가')")
                assert js("!E('routes').querySelector('.delta') && E('comparisonNote').innerText.includes('목표에 시설')")
                button('resetBaseline')
                wait("!E('baseLegend').hidden")
                assert js("E('count').innerText==='1' && !E('compareOptions').open && !saved().baseline")
                button('undo')
                wait("E('comparison').hidden && E('baseLegend').hidden")
                # The next checks start with a clean plan in the same disposable profile.
                js("localStorage.removeItem('san14-simcity:public-world:v2')")
                reload_ui()
                js("window.jump=name=>{E('region').value=name;E('jump').click()}")
                def escape():
                    for typ in ['keyDown','keyUp']:
                        call('Input.dispatchKeyEvent',type=typ,key='Escape',code='Escape',windowsVirtualKeyCode=27)
                center_click('강도',dy=-66)
                button('openBuild')
                escape()
                assert js("!E('tilePopup').hidden && E('buildMenu').hidden && document.activeElement===E('openBuild')")
                escape()
                assert js("E('tilePopup').hidden && document.activeElement===E('map')")
                center_click('강도',dy=-66)
                build(11)
                center_click('강도',dy=-66)
                assert js("E('openBuild').textContent==='교체 10종'")
                button('openBuild')
                assert js("""!E('allowedFacilities').querySelector('[data-kind="11"]') &&
                           E('allowedFacilities').children.length===10 && E('currentKind').textContent.includes('불함정')""")
                capture('-replacement')
                button('#allowedFacilities [data-kind="10"]')
                assert js("E('count').textContent==='1' && E('items').innerText.includes('석벽')")
                button('undo')
                assert js("E('items').innerText.includes('불함정')")
                button('undo')
                assert js("E('undo').disabled")
                center_click('파구항',dx=38,dy=22)
                button('towerBuild')
                center_click('파구항',dx=57,dy=11)
                assert js("E('towerBuild').hidden && !E('rockBuild').hidden && E('openBuild').hidden")
                button('rockBuild')
                assert js("E('count').textContent==='2'")
                button('undo')
                button('undo')
                js("add(23037,22195);add(22195,27251)")
                wait("E('routes').children.length===2 && !E('routes').innerText.includes('계산 중')")
                unit_value('unitFormation',7)
                center_click('파구항',dx=38,dy=22)
                button('startRoute')
                button('#routes li:first-child button:first-child')
                assert js("E('cancel').hidden && E('unitSummary').textContent.includes('1번')")
                center_click('강도',dy=-66)
                assert js("!E('tilePopup').hidden && saved().routes.length===2")
                build(9)
                route_info('39칸')
                button('#routes li:nth-child(2) button:first-child')
                previous=js("saved()")
                button('#routes li:nth-child(2) button:last-child')
                wait("saved().routes.length===1 && !E('routeRecovery').hidden")
                capture('-recovery')
                button('restoreRoute')
                wait("saved().routes.length===2 && E('routeRecovery').hidden && !E('routes').innerText.includes('계산 중')")
                assert js("saved()")==previous
                button('undo')
                route_info('38칸')
                assert js("E('undo').disabled && saved().routes.length===2")
                center_click('수춘')
                button('startRoute')
                center_click('광릉')
                wait("!E('mapExisting').hidden && !E('cancel').hidden")
                assert js("E('baseLegend').hidden && E('comparison').hidden")
                assert js("!E('mapExisting').hidden && E('prompt').innerText.includes('1번')")
                button('mapExisting')
                assert js("E('cancel').hidden && saved().activeSlot===0")
                call('Emulation.setDeviceMetricsOverride',width=390,height=844,deviceScaleFactor=1,mobile=True)
                call('Emulation.setTouchEmulationEnabled',enabled=True)
                js("E('addRoute').scrollIntoView({block:'center'});E('originCity').value=23037;E('targetCity').value=23037")
                button('addRoute',True)
                wait("!E('routeFeedback').hidden && E('routeError').innerText.includes('다른 목표') && E('viewExisting').hidden")
                assert js("['addRoute','originCity','targetCity','jump','region'].every(id=>E(id).offsetHeight>=44)")
                js("E('targetCity').value=22195;E('targetCity').dispatchEvent(new Event('change'))")
                button('addRoute',True)
                wait("!E('viewExisting').hidden && E('viewExisting').innerText==='1번 보기'")
                assert js("E('routeFeedback').getBoundingClientRect().bottom<=innerHeight && E('routeFeedback').getBoundingClientRect().top>=0")
                capture('-duplicate')
                button('viewExisting',True)
                wait("E('routeFeedback').hidden && E('map').getBoundingClientRect().top>=-1 && saved().routes.length===2")
                js("window.scrollTo(0,document.documentElement.scrollHeight)")
                button('#routes li:nth-child(2) button:first-child',True)
                wait("E('map').getBoundingClientRect().top>=-1 && saved().activeSlot===1")
                call('Emulation.setDeviceMetricsOverride',width=320,height=640,deviceScaleFactor=1,mobile=True)
                js("E('fit').click()")
                center_click('강도',dy=-66,touch=True)
                button('openBuild',True)
                wait("E('tilePopup').getBoundingClientRect().bottom<=innerHeight+1")
                button('#allowedFacilities [data-kind="9"]',True)
                wait("!E('mobileUndo').disabled && E('mobileUndo').getBoundingClientRect().bottom<=innerHeight+1")
                assert js("document.documentElement.scrollWidth<=innerWidth && E('mobileUndo').offsetHeight>=44")
                wait("E('comparisonNote').textContent.includes('경로 변화 없음') && E('baseLegend').hidden")
                capture('-compact')
                button('#routes li:first-child button:first-child',True)
                wait("!E('baseLegend').hidden && E('mobileRoute').innerText.includes('현재 39칸')")
                assert js("E('baseLegend').offsetHeight>=44 && document.documentElement.scrollWidth<=innerWidth")
                capture('-narrow')
                button('lineLabel',True)
                assert js("!E('showBaseline').checked && !E('baseLegend').hidden && E('comparisonNote').innerText.includes('39칸')")
                button('lineLabel',True)
                button('compareSummary',True)
                button('pinBaseline',True)
                wait("E('baseLegend').hidden && !E('pinnedLayout').hidden")
                wait("E('mobileRoute').innerText.includes('39칸 · 고정한 배치와 동일')")
                button('resetPlan',True)
                wait("!E('baseLegend').hidden && E('lineLabel').innerText==='고정한 배치의 경로'")
                assert js("document.documentElement.scrollWidth<=innerWidth && saved().baseline.plan.length===1")
                capture('-narrow-pinned')
                button('mobileUndo',True)
                button('resetBaseline',True)
                wait("E('lineLabel').innerText==='시설이 없을 때의 경로' && !E('baseLegend').hidden")
                button('mobileUndo',True)
                assert js("!saved().plan.length && saved().routes.length===2")
                js("E('routes').querySelector('li button:last-child').click();E('routes').querySelector('li button:last-child').click()")
                center_click('강도',dy=-66,touch=True)
                button('quickBuild',True)
                wait("!E('mobileSummary').hidden && !E('mobileCount').hidden && E('mobileCount').innerText==='배치 시설 1개'")
                assert js("E('comparison').hidden && E('baseLegend').hidden")
                js("E('resetPlan').scrollIntoView({block:'center'})")
                check_plan_actions(True)
                capture('-buttons')
                button('resetPlan',True)
                wait("E('mobileCount').innerText==='배치 시설 0개' && !saved().routes.length && E('resetPlan').disabled")
                button('mobileUndo',True)
                assert js("E('count').textContent==='1' && !E('resetPlan').disabled")
                button('resetPlan',True)
                reload_ui()
                assert js("E('resetPlan').disabled && E('undo').disabled && !saved().plan.length")
                print(json.dumps(dict(url=url,cities=51,map_clicks=True,custom_target=True,shared_plan=True,
                    routes=5,save_reload=True,mobile=True,unit_settings=True,recovery=True,comparison=True,route_restore=True,compact=True,reset=True,pin_release=True,dashed_toggle=True)))
        finally:
            proc.terminate()
            proc.wait(timeout=10)


if __name__=='__main__':
    args=argparse.ArgumentParser()
    args.add_argument('--chrome',type=Path,required=True)
    args.add_argument('--url');args.add_argument('--image',type=Path)
    opts=args.parse_args()
    if opts.url:check(opts.chrome,opts.url,opts.image)
    else:
        root=Path(__file__).resolve().parents[1]/'docs'
        handler=functools.partial(SimpleHTTPRequestHandler,directory=str(root))
        with ThreadingHTTPServer(('127.0.0.1',0),handler) as server:
            threading.Thread(target=server.serve_forever,daemon=True).start()
            try:check(opts.chrome,f'http://127.0.0.1:{server.server_port}/',opts.image)
            finally:server.shutdown()
