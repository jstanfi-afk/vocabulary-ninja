import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

adb = 'adb'
apk = sys.argv[1] if len(sys.argv) > 1 else 'VocabularyNinja.apk'
package = 'com.realenglish.vocabularyninja'


def run(*args, check=True):
    result = subprocess.run([adb, *args], capture_output=True, text=True, timeout=40)
    if check and result.returncode:
        raise RuntimeError(f'{args}: {result.stdout} {result.stderr}')
    return result.stdout.strip()


def launch():
    print(run('shell', 'am', 'start', '-W', '-n', package + '/.MainActivity'), flush=True)


def nodes():
    run('shell', 'uiautomator', 'dump', '/sdcard/vn-window.xml', check=False)
    xml = run('exec-out', 'cat', '/sdcard/vn-window.xml')
    return list(ET.fromstring(xml).iter('node'))


def find(text):
    recent = []
    for _ in range(8):
        try:
            current = nodes()
            recent = [n.get('text') for n in current if n.get('text')]
            match = next((n for n in current
                          if text in (n.get('text'), n.get('content-desc'))), None)
            if match is not None:
                return match
        except (RuntimeError, subprocess.TimeoutExpired, ET.ParseError):
            pass
        time.sleep(1)
    raise RuntimeError(f'Missing {text!r}: {recent}')


def tap(text):
    node = find(text)
    x1, y1, x2, y2 = map(int, re.findall(r'\d+', node.get('bounds')))
    run('shell', 'input', 'tap', str((x1 + x2) // 2), str((y1 + y2) // 2))


def open_adventure():
    try:
        tap('Student adventure')
    except RuntimeError:
        # Some WebView accessibility dumps omit the hero action after the intro.
        tagline = find('Word Up 400 · 16 units · 320 entries')
        left, _, _, bottom = map(int, re.findall(r'\d+', tagline.get('bounds')))
        run('shell', 'input', 'tap', str(left + 80), str(bottom + 27))
    find('Choose a student')


for _ in range(12):
    if (run('shell', 'getprop', 'sys.boot_completed', check=False) == '1' and
            'Service window: found' in run('shell', 'service', 'check', 'window', check=False)):
        break
    time.sleep(3)
else:
    sys.exit('Still waiting for emulator boot')
print(run('shell', 'dumpsys', 'webviewupdate').splitlines()[1], flush=True)
print(run('install', '--no-streaming', '-r', apk), flush=True)
run('shell', 'svc', 'wifi', 'disable')
run('shell', 'svc', 'data', 'disable', check=False)
run('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP')
run('shell', 'wm', 'dismiss-keyguard')
launch()
tap('Enter the dojo')
open_adventure()
field = next(n for n in nodes() if n.get('class') == 'android.widget.EditText')
x1, y1, x2, y2 = map(int, re.findall(r'\d+', field.get('bounds')))
run('shell', 'input', 'tap', str((x1 + x2) // 2), str((y1 + y2) // 2))
run('shell', 'input', 'text', 'TabletSmoke')
if 'mInputShown=true' in run('shell', 'dumpsys', 'input_method'):
    run('shell', 'input', 'keyevent', 'KEYCODE_BACK')
tap('Open student profile')
find('TabletSmoke’s adventure')
print('PASS: offline APK launch and tablet profile creation', flush=True)
run('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0')
run('shell', 'settings', 'put', 'system', 'user_rotation', '1')
time.sleep(2)
find('TabletSmoke’s adventure')
rotation = run('shell', 'dumpsys', 'input')
if not re.search(r'(SurfaceOrientation: 1|orientation=1|rotation=1)', rotation):
    raise RuntimeError('Could not confirm landscape rotation')
print('PASS: landscape rotation preserves the active screen', flush=True)
print(run('install', '--no-streaming', '-r', sys.argv[2] if len(sys.argv) > 2 else apk), flush=True)
launch()
tap('Enter the dojo')
open_adventure()
tap('TabletSmoke')
find('TabletSmoke’s adventure')
print('PASS: signed APK installation preserves the student profile', flush=True)
