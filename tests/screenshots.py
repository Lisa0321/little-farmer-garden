"""把每個畫面截圖留存。用法：python3 tests/screenshots.py v1.0 輸出資料夾
使用乾淨的瀏覽器和示範資料，不會讀到真的花園紀錄。需要 Google Chrome。"""
import base64, functools, http.server, json, os, shutil, socket, struct, subprocess, sys, tempfile, threading, time, urllib.request

VER, OUT = (sys.argv + ['', ''])[1:3]
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'docs')
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


class Page:
    """最小的 Chrome 遙控器（只用 Python 內建功能）"""
    def __init__(self, port):
        for _ in range(60):
            try:
                tabs = json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}/json')); url = next(t['webSocketDebuggerUrl'] for t in tabs if t['type'] == 'page'); break
            except Exception: time.sleep(.3)
        self.s = socket.create_connection(('127.0.0.1', port), timeout=90); self.n = 0
        self.s.sendall(f'GET {url.split(str(port), 1)[1]} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {base64.b64encode(os.urandom(16)).decode()}\r\nSec-WebSocket-Version: 13\r\n\r\n'.encode())
        h = b''
        while not h.endswith(b'\r\n\r\n'): h += self.s.recv(1)

    def _read(self, n):
        b = bytearray()
        while len(b) < n: b += self.s.recv(min(1 << 20, n - len(b)))
        return bytes(b)

    def _msg(self):
        out = b''
        while True:
            a, b = self._read(2); n = b & 127
            if n == 126: n = struct.unpack('>H', self._read(2))[0]
            elif n == 127: n = struct.unpack('>Q', self._read(8))[0]
            d = self._read(n)
            if a & 15 in (0, 1): out += d
            if a & 128 and a & 15 in (0, 1): return json.loads(out)

    def __call__(self, method, **params):
        self.n += 1; d = json.dumps({'id': self.n, 'method': method, 'params': params}).encode(); m = os.urandom(4)
        n = len(d); head = bytes([129]) + (bytes([128 | n]) if n < 126 else bytes([254]) + struct.pack('>H', n) if n < 65536 else bytes([255]) + struct.pack('>Q', n))
        self.s.sendall(head + m + bytes(c ^ m[i % 4] for i, c in enumerate(d)))
        while True:
            r = self._msg()
            if r.get('id') == self.n:
                if 'error' in r: raise RuntimeError(method + str(r['error']))
                return r['result']

    def js(self, code):
        r = self('Runtime.evaluate', expression='(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms)),q=s=>[...document.querySelectorAll(s)];' + code + '})()', awaitPromise=True, returnByValue=True)
        if 'exceptionDetails' in r: raise RuntimeError(code[:120] + '\n' + str(r['exceptionDetails'].get('exception', {}).get('description')))
        return r['result'].get('value')


SEED = '''const t=new Date(),ago=n=>{const d=Care.add(t,-n);return Care.key(d)+'T09:00'},R={},put=(k,i,d)=>R[i]={kind:k,id:i,data:d,deleted:false,updatedAt:Date.now(),dirty:false};
put('setting','s-loc',{v:{name:'台北市',lat:25.04,lon:121.51}});
LIST.forEach(([n,k,f,pot,age,wet],i)=>{const id='p'+i;put('plant',id,{name:n,species:n,place:{kind:k,face:f},pot,plantedAt:ago(age),createdAt:ago(age),adj:1,status:'alive'});put('log',id+'w',{plantId:id,type:'water',at:ago(wet)});put('log',id+'c',{plantId:id,type:'check',at:ago(4),health:5,text:'看起來很健康，照現在的方式繼續就好。'});put('log',id+'m',{plantId:id,type:'keep',at:ago(3)})});
if(LIST.length>1)put('plant','g',{name:'薄荷',species:'薄荷',place:{kind:'balcony'},createdAt:ago(200),status:'gone',goneAt:ago(60),lesson:'多半是水太多、根悶壞了。下一株：土乾了才澆，底盤不留水，土裡多加珍珠石。'});
localStorage.clear();if(LIST.length)localStorage.setItem('garden.recs',JSON.stringify(R));'''
MANY = [['萬壽菊', 'balcony', 4, 'M', 60, 14], ['九層塔', 'balcony', 4, 'M', 45, 2], ['黃金葛', 'window', 2, 'M', 200, 6], ['多肉', 'balcony', 3, 'S', 120, 9], ['小番茄', 'yard', 4, 'L', 50, 1], ['虎尾蘭', 'indoor', 0, 'M', 300, 20], ['繡球花', 'balcony', 2, 'L', 150, 3], ['蝴蝶蘭', 'window', 2, 'S', 90, 5]]


def run(page, base, name, w, h, phone):
    out = os.path.join(OUT, name); os.makedirs(out, exist_ok=True); done = []
    page('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=2, mobile=phone)
    page('Emulation.setTouchEmulationEnabled', enabled=phone, maxTouchPoints=5 if phone else 1)

    def shot(title):
        time.sleep(.5); f = f'{title}_{VER}.png'
        open(os.path.join(out, f), 'wb').write(base64.b64decode(page('Page.captureScreenshot', format='png')['data'])); done.append(f)

    def seed(plants):
        page('Page.navigate', url=base); time.sleep(1.5); page.js('while(!window.Care)await w(100);const LIST=' + json.dumps(plants) + ';' + SEED)
        page('Page.navigate', url=base + '?' + str(time.time())); time.sleep(1); page.js("while(!q('#mode')[0]||q('#mode')[0].hidden||!q('#weather b')[0])await w(200);await document.fonts.ready;await w(2500)")

    def tab(i): page.js(f"q('#tabs button')[{i}].click();await w(300)")
    def plant(n='萬壽菊'): tab(1); page.js(f"q('.list button').find(b=>b.querySelector('h3').textContent==='{n}').click();await w(1200)")

    def full(title):
        """手機先把面板拉高；內容超過一個畫面就分成 -2、-3"""
        page.js("q('#toast')[0].classList.remove('on');const g=q('#grip')[0];if(getComputedStyle(g).pointerEvents!=='none'&&!q('#panel')[0].classList.contains('tall'))g.click();await w(500);q('#view')[0].scrollTop=0"); i = 1
        while True:
            shot(title + (f'-{i}' if i > 1 else ''))
            if not page.js("const v=q('#view')[0],y=v.scrollTop;v.scrollTop=y+v.clientHeight-40;await w(150);return v.scrollTop>y+24"): break
            i += 1

    seed([]); full('今日-還沒有植物'); tab(1); full('我的植物-還沒有植物'); page.js("q('[data-go=form-gone]')[0].click();await w(300)"); full('放進紀念角')
    seed(MANY[-1:]); full('今日-都照顧好了')
    seed(MANY); shot('俯瞰花園'); page.js("q('#mode')[0].click();await w(4500)"); shot('走進花園'); page.js("q('#mode')[0].click();await w(4000)")
    tab(0); full('今日-有提醒'); tab(1); full('我的植物'); plant(); full('植物資料')
    for k, title in (('care', '養護小提示'), ('logs', '種植紀錄')): page.js(f"q('[data-go^=\"{k}:\"]')[0].click();await w(300)"); full(title); plant()
    if page.js("return !!q('[data-do=del]')[0]"): page.js("q('[data-do=del]')[0].click();await w(300)"); shot('刪除植物'); page.js("q('[data-do=ask-close]')[0].click()")
    page.js("q('#view [data-do=check]')[0].click();await w(300)"); full('植物健檢')
    page.js("q('#cform [name=s]')[0].click();q('#c-wet')[0].click();q('#cform button')[0].click();await w(300)"); full('檢查結果')
    plant(); page.js("q('[data-go^=\"form:\"]')[0].click();await w(300)"); full('編輯植物'); plant(); page.js("q('[data-go^=\"gone:\"]')[0].click();await w(300)"); full('植物離開了')
    tab(1); page.js("q('[data-go=form]')[0].click();await w(300)"); full('新增植物')
    if phone:  # 量測彈窗只有手機能用，這裡模擬感測器的數值
        send = "for(let i=0;i<14;i++){const e=new Event('TYPE');e.alpha=135;e.beta=BETA;e.gamma=0;dispatchEvent(e);await w(30)}await w(200)"
        page.js("q('[data-do=face]')[0].click();await w(400);" + send.replace('TYPE', 'deviceorientationabsolute').replace('BETA', '2')); shot('窗戶朝哪邊'); page.js("q('#c-no')[0].click()")
        page.js("q('#f-block')[0].click();await w(200);q('[data-do=height]')[0].click();await w(400);" + send.replace('TYPE', 'deviceorientation').replace('BETA', '28')); shot('對面擋到多高'); page.js("q('#c-no')[0].click()")
    tab(2); full('日照天氣'); tab(3); full('設定'); page.js('localStorage.clear()')
    print(name, len(done), '張'); print('  ' + '\n  '.join(done))


def session(work):
    """開一個暫時的伺服器和背景 Chrome，做完就全部關掉"""
    web = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT)); threading.Thread(target=web.serve_forever, daemon=True).start()
    tmp = tempfile.mkdtemp(); s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close()
    chrome = subprocess.Popen([CHROME, '--headless=new', f'--remote-debugging-port={port}', '--remote-allow-origins=*', f'--user-data-dir={tmp}', '--hide-scrollbars', '--enable-unsafe-swiftshader', '--no-first-run', 'about:blank'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try: work(Page(port), f'http://127.0.0.1:{web.server_port}/')
    finally: chrome.terminate(); chrome.wait(); web.shutdown(); shutil.rmtree(tmp, ignore_errors=True)


if __name__ == '__main__':
    session(lambda p, base: (run(p, base, '手機', 414, 896, True), run(p, base, '電腦', 1440, 900, False)))
