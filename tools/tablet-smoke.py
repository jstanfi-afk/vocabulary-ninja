"""Exercise the offline app in the stock WebView on an Android 11 tablet."""
import json
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from urllib.request import urlopen

from websocket import create_connection

PACKAGE = 'com.realenglish.vocabularyninja.standalone.preview'


def adb(*args):
    return subprocess.check_output(['adb', *args], text=True, timeout=90).strip()


def retry(action, label, attempts=25):
    for _ in range(attempts):
        try:
            result = action()
            if result:
                return result
        except (OSError, subprocess.SubprocessError, RuntimeError):
            pass
        time.sleep(1)
    raise RuntimeError(f'Timed out waiting for {label}')


def launch():
    adb('shell', 'am', 'start', '-W', '-n',
        PACKAGE + '/com.realenglish.vocabularyninja.MainActivity')
    pid = retry(lambda: adb('shell', 'pidof', PACKAGE), 'app process')
    adb('forward', 'tcp:9225', f'localabstract:webview_devtools_remote_{pid}')

    def page_endpoint():
        with urlopen('http://127.0.0.1:9225/json', timeout=2) as response:
            return next((page['webSocketDebuggerUrl'] for page in json.load(response)
                         if page.get('url', '').endswith('game.html')), None)

    return create_connection(retry(page_endpoint, 'WebView page'), timeout=10, suppress_origin=True)


class WebView:
    def __init__(self):
        self.ws = launch()
        self.sequence = 0
        self.offset = None

    def call(self, method, **params):
        self.sequence += 1
        self.ws.send(json.dumps({'id': self.sequence, 'method': method, 'params': params}))
        while True:
            response = json.loads(self.ws.recv())
            if response.get('id') == self.sequence:
                if 'error' in response:
                    raise RuntimeError(response['error'])
                return response['result']

    def js(self, expression):
        result = self.call('Runtime.evaluate', expression=expression, returnByValue=True)
        if 'exceptionDetails' in result:
            raise RuntimeError(result['exceptionDetails'])
        return result['result'].get('value')

    def tap(self, text):
        node = f"Array.from(document.querySelectorAll('button')).find(b => (b.querySelector('.game-wordmark strong') || b).textContent.trim() === {json.dumps(text)} && b.offsetWidth)"
        # Use Android's actual touch events rather than invoking HTMLElement.click.
        centers = self.js(f"""(() => {{
            const button = {node};
            if (!button) return null;
            button.scrollIntoView({{block:'center'}});
            const r = button.getBoundingClientRect();
            return {{x:r.left+r.width/2,y:r.top+r.height/2}};
        }})()""")
        if centers is None:
            raise RuntimeError(f'Missing button {text}')
        if self.offset is None:
            def webview_origin():
                adb('shell', 'uiautomator', 'dump', '/sdcard/ninja-smoke.xml')
                xml = ET.fromstring(adb('exec-out', 'cat', '/sdcard/ninja-smoke.xml'))
                for item in xml.iter('node'):
                    if item.get('class') == 'android.webkit.WebView':
                        return tuple(map(int, re.findall(r'\d+', item.get('bounds'))[:2]))
                return None

            self.offset = retry(webview_origin, 'WebView bounds')
        scale = self.js('devicePixelRatio')
        x = round(self.offset[0] + centers['x'] * scale)
        y = round(self.offset[1] + centers['y'] * scale)
        adb('shell', 'input', 'tap', str(x), str(y))


print(adb('shell', 'dumpsys', 'webviewupdate').splitlines()[1], flush=True)
adb('shell', 'wm', 'dismiss-keyguard')
adb('shell', 'svc', 'wifi', 'disable')
adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0')
adb('shell', 'wm', 'size', '900x1440')
if len(sys.argv) == 4:
    print(adb('install', '-r', sys.argv[2]), flush=True)
    print(adb('install', '-r', sys.argv[3]), flush=True)
    original = 'com.realenglish.vocabularyninja'
    standalone = 'com.realenglish.vocabularyninja.standalone'
    for package in (original, standalone):
        assert adb('shell', 'pm', 'path', package).startswith('package:'), package
        component = package + '/com.realenglish.vocabularyninja.MainActivity'
        result = adb('shell', 'am', 'start', '-W', '-n', component)
        assert 'Status: ok' in result, result
    print('PASS: both published APKs install and launch side by side', flush=True)
print(adb('install', '-r', sys.argv[1]), flush=True)
app = WebView()
retry(lambda: app.js("typeof arcadeGames !== 'undefined' && !!document.querySelector('#introPlay')"), 'offline scripts')
assert app.js("units.reduce((sum, unit) => sum + unit.words.length, 0)") == 960
app.tap('모험 시작 →')
app.tap('아케이드 연습 →')
app.js("document.getElementById('newName').value = 'Stock WebView Student'")
app.tap('선택')
games = app.js('arcadeGames.map(game => game.name)')
assert len(games) == 6
# Set the display dimensions directly so this tests WebView relayout even on
# headless emulator images that ignore rotation settings or sensor events.
for label, size in [('portrait', '900x1440'), ('landscape', '1440x900')]:
    adb('shell', 'wm', 'size', size)
    retry(lambda: app.js('innerWidth > innerHeight') == (label == 'landscape'),
          f'{label} tablet viewport')
    app.offset = None
    for index, name in enumerate(games):
        app.tap(name)
        app.tap('게임 방법 보기')
        app.tap('연습 시작')
        assert app.js("""(() => {
          const a = document.getElementById('arena');
          return a.height === 432 && a.getContext('2d').getImageData(360,200,1,1).data[3] === 255 &&
            document.documentElement.scrollWidth <= innerWidth &&
            Array.from(document.querySelectorAll('#controls button')).every(b =>
              b.getBoundingClientRect().height >= 54 && b.getBoundingClientRect().bottom <= innerHeight);
        })()"""), name
        if index == 4:
            app.tap('SLOW')
            assert app.js("document.querySelector('#speeds button[value=\".5\"]').getAttribute('aria-pressed')") == 'true'
        if index != 1:
            app.tap('←')
        app.tap('‹ 뒤로')
    print(f'PASS: six games render offline with tablet controls, {label}', flush=True)
app.ws.close()
print(adb('install', '-r', sys.argv[1]), flush=True)
app = WebView()
retry(lambda: app.js("typeof state !== 'undefined' && !!state.profiles['Stock WebView Student']"),
      'persisted student after native reinstall')
app.ws.close()
print('PASS: saved student survives an Android in-place reinstall', flush=True)
