#!/usr/bin/env python3
"""City Pop music bridge (MIT, j0j0): what Spotify or Apple Music is playing, on the City Pop radios in MOLTamp.

MOLTamp's music.nowPlaying can answer widgets with nothing, and a widget cannot run AppleScript itself. This small
program runs beside MOLTamp instead:
- one long-running osascript (JXA) reads the player every 2 s;
- each change goes to the radios as a "NowPlaying" hook event, sent through the hook script MOLTamp installs for
  Claude Code, so the radios find it in the event store they subscribe to (it is re-sent every 10 minutes);
- the radios' buttons: a radio writes {musicCommand: {action, at}} to its own widget settings, which MOLTamp saves
  in ~/Moltamp/config.json; the bridge reads that file, never writes it, and sends the command to the player;
- the trip map: the Windshield writes where its car is ({tripPos}) to its settings the same way; each new position
  goes out as a "TripPosition" event for the Trip Map widget (re-sent every 10 minutes too);
- travel by click: the Trip Map writes {travelCommand: {stageId, country, at}} to its settings; each new one goes out
  once as a "TripTravel" event, which the Windshield follows (retried for a while if the hook script fails).
It sleeps while MOLTamp is closed.

Usage: python3 music_bridge.py install | uninstall | status | run
  install    copies itself to ~/Moltamp/music-bridge and starts at login (LaunchAgent)
  uninstall  stops it and removes the LaunchAgent and ~/Moltamp/music-bridge
"""
import json
import os
import plistlib
import select
import shutil
import signal
import subprocess
import sys
import time

LABEL = 'com.j0j0.citypop-music-bridge'
HOME = os.path.expanduser('~')
MOLTAMP = '/Applications/MOLTamp.app/Contents/MacOS/MOLTamp'
HOOK_SCRIPT = '/Applications/MOLTamp.app/Contents/Resources/app.asar.unpacked/electron/hooks/hook-script.js'
CONFIG = os.path.join(HOME, 'Moltamp', 'config.json')
INSTALL_DIR = os.path.join(HOME, 'Moltamp', 'music-bridge')
LOG = os.path.join(INSTALL_DIR, 'bridge.log')
PLIST = os.path.join(HOME, 'Library', 'LaunchAgents', LABEL + '.plist')
RADIOS = ('/cp-autoradio', '/cp-fm-tuner')
WINDSHIELD = '/cp-windshield'
TRIP_MAP = '/cp-trip-map'
EVERY = 2               # seconds between two reads of the player
WATCH_ROUNDS = 1800     # the osascript reader is restarted every hour
HEARTBEAT = 600         # the current track is re-sent this often, for radios loaded since
SEEK = 4                # a position this far from the expected one is a seek
COMMAND_MAX_AGE = 10    # a button press older than this is never replayed
TRAVEL_MAX_AGE = 120    # a map click older than this is never sent
TRAVEL_RETRY = 5        # seconds between two tries of a travel the hook script refused

# Snapshots of the player, one JSON line each; a playing player wins over a paused one.
WATCH_JS = r"""
ObjC.import('Foundation');
const OUT = $.NSFileHandle.fileHandleWithStandardOutput;
function emit(o) { OUT.writeData($(JSON.stringify(o) + '\n').dataUsingEncoding($.NSUTF8StringEncoding)); }
function read(name) {
  const app = Application(name);
  if (!app.running()) return null;
  const state = String(app.playerState());
  if (state !== 'playing' && state !== 'paused') return null;
  const t = app.currentTrack, d = Number(t.duration()) || 0;
  // Spotify gives the duration in milliseconds, Music in seconds.
  return { player: name, playing: state === 'playing', title: String(t.name() || ''), artist: String(t.artist() || ''),
    album: String(t.album() || ''), duration: name === 'Spotify' ? d / 1000 : d, position: Number(app.playerPosition()) || 0 };
}
function snapshot() {
  let paused = null, error = null;
  for (const name of ['Spotify', 'Music']) {
    try {
      const s = read(name);
      if (s && s.playing) return s;
      if (s && !paused) paused = s;
    } catch (e) { error = name + ': ' + (e && e.message || e); }
  }
  return paused || (error ? { error } : { player: '', playing: false, title: '' });
}
function run(argv) {
  const rounds = Number(argv[0]) || 1, every = Number(argv[1]) || 0;
  for (let i = 0; i < rounds; i++) { emit(snapshot()); if (every) delay(every); }
}
"""

COMMAND_JS = 'function run(a) { Application(a[0])[a[1]](); }'
COMMANDS = {'playPause': 'playpause', 'next': 'nextTrack', 'previous': 'previousTrack'}


def log(msg):
    print(time.strftime('%Y-%m-%d %H:%M:%S ') + msg, flush=True)


class Bridge:
    def __init__(self):
        self.watcher, self.started, self.buf = None, 0.0, b''
        self.moltamp, self.next_check, self.resend = None, 0.0, []
        self.current, self.sent, self.sent_time = None, None, 0.0
        self.cfg_mtime, self.done = None, {}
        self.trip, self.trip_sent, self.trip_time, self.trip_resend = None, None, 0.0, []
        self.travel, self.travel_try = None, 0.0
        self.last_error = ''

    def error(self, msg):
        # The same failure every 2 s is logged once.
        if msg != self.last_error:
            self.last_error = msg
            log('error: ' + msg + (' (allow it in System Settings > Privacy & Security > Automation)' if '1743' in msg or 'authori' in msg else ''))

    # -------------------------------------------------------------- MOLTamp
    def moltamp_pid(self):
        # The app itself, not the short-lived hook-script processes that run the same binary.
        out = subprocess.run(['/bin/ps', '-axo', 'pid=,command='], capture_output=True, text=True).stdout
        for line in out.splitlines():
            pid, _, cmd = line.strip().partition(' ')
            cmd = cmd.strip()
            if cmd == MOLTAMP or cmd.startswith(MOLTAMP + ' -psn'):
                return int(pid)
        return None

    def check_moltamp(self, now):
        pid = self.moltamp_pid()
        if pid == self.moltamp:
            return
        self.moltamp = pid
        if pid:
            log('MOLTamp is running (pid %d)' % pid)
            # Its event store starts empty: send again once its hook server is surely up.
            self.sent, self.resend = None, [now + 5, now + 20]
            self.trip_sent, self.trip_resend = None, [now + 5, now + 20]
        else:
            log('MOLTamp closed, the bridge sleeps')
            self.stop_watcher()

    # -------------------------------------------------------------- the player
    def start_watcher(self):
        self.watcher = subprocess.Popen(['/usr/bin/osascript', '-l', 'JavaScript', '-e', WATCH_JS, str(WATCH_ROUNDS), str(EVERY)],
                                        stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.started, self.buf = time.time(), b''

    def stop_watcher(self):
        if self.watcher and self.watcher.poll() is None:
            self.watcher.terminate()
            try:
                self.watcher.wait(3)
            except subprocess.TimeoutExpired:
                self.watcher.kill()
        self.watcher = None

    def snapshot_now(self):
        r = subprocess.run(['/usr/bin/osascript', '-l', 'JavaScript', '-e', WATCH_JS, '1', '0'], capture_output=True, timeout=15)
        line = r.stdout.decode('utf-8', 'replace').strip()
        if line:
            self.handle(line)

    def handle(self, line):
        try:
            snap = json.loads(line)
        except ValueError:
            return
        if 'error' in snap:
            self.error(str(snap['error']))
            return
        now = time.time()
        self.current = snap
        key = (snap['player'], snap['playing'], snap['title'], snap['artist'])
        if self.sent is None or key != self.sent[0]:
            if snap['title']:
                log('%s %s: %s - %s' % ('playing' if snap['playing'] else 'paused', snap['player'], snap['artist'], snap['title']))
            elif self.sent is not None:
                log('nothing playing')
            self.send(now)
            return
        prev = self.sent[1]
        expected = prev['position'] + (now - self.sent_time if prev['playing'] else 0)
        if snap['playing'] and abs(snap['position'] - expected) > SEEK:
            self.send(now)

    def send(self, now):
        s = self.current
        if not s or not self.moltamp:
            return
        payload = {'hook_event_name': 'NowPlaying', '_bridge': 'citypop-music-bridge', 'now_playing': {
            'player': s['player'], 'title': s['title'], 'artist': s.get('artist', ''), 'album': s.get('album', ''),
            'duration': s.get('duration', 0), 'position': s.get('position', 0), 'isPlaying': s['playing'],
            'sent_at': int(now * 1000)}}
        if self.post(payload):
            self.sent, self.sent_time = ((s['player'], s['playing'], s['title'], s['artist']), dict(s)), now

    def post(self, payload):
        # One hook event into MOLTamp's event store, through its hook script; True once it went through.
        env = dict(os.environ, CLAUDE_HOOK_EVENT=payload['hook_event_name'], ELECTRON_RUN_AS_NODE='1')
        try:
            r = subprocess.run([MOLTAMP, HOOK_SCRIPT], input=json.dumps(payload).encode(), env=env,
                               stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=10)
        except (OSError, subprocess.TimeoutExpired) as e:
            self.error('hook script: %s' % e)
            return False
        if r.returncode:
            self.error('hook script exit %d: %s' % (r.returncode, r.stderr.decode('utf-8', 'replace').strip()[:200]))
            return False
        return True

    # -------------------------------------------------------------- the radios' buttons
    def read_config(self):
        try:
            with open(CONFIG, encoding='utf-8') as f:
                data = json.load(f)
        except (OSError, ValueError):
            return None
        return data if isinstance(data, dict) else None

    def radio_commands(self, data):
        out = {}
        for k, v in data.items():
            if k.startswith('widgetData_') and k.endswith(RADIOS) and isinstance(v, dict):
                c = v.get('musicCommand')
                if isinstance(c, dict) and c.get('action') in COMMANDS and isinstance(c.get('at'), (int, float)):
                    out[k] = c
        return out

    def check_commands(self, first=False):
        try:
            m = os.stat(CONFIG).st_mtime_ns
        except OSError:
            return
        if m == self.cfg_mtime:
            return
        data = self.read_config()
        if data is None:
            return  # read while MOLTamp was writing it: try again on the next tick
        self.cfg_mtime = m
        self.trip = windshield_trip(data) or self.trip
        self.travel_commands(data, first)
        cmds = self.radio_commands(data)
        for k, c in cmds.items():
            if c['at'] <= self.done.get(k, 0):
                continue
            self.done[k] = c['at']
            if first or time.time() * 1000 - c['at'] > COMMAND_MAX_AGE * 1000:
                continue
            player = (self.current or {}).get('player') or 'Spotify'
            r = subprocess.run(['/usr/bin/osascript', '-l', 'JavaScript', '-e', COMMAND_JS, player, COMMANDS[c['action']]],
                               capture_output=True, timeout=15)
            if r.returncode:
                self.error('%s %s: %s' % (player, c['action'], r.stderr.decode('utf-8', 'replace').strip()[:200]))
            else:
                log('button: %s on %s' % (c['action'], player))
                time.sleep(0.3)
                self.snapshot_now()

    # -------------------------------------------------------------- the trip map
    def trip_payload(self, now):
        return {'hook_event_name': 'TripPosition', '_bridge': 'citypop-music-bridge',
                'trip': dict(self.trip, sent_at=int(now * 1000))}

    def check_trip(self, now):
        # A new position goes out at once (a failed send is retried 5 s later), the same one every 10 minutes.
        if not self.trip or not self.moltamp:
            return
        due = self.trip_resend and now >= self.trip_resend[0]
        if due:
            self.trip_resend.pop(0)
        changed = self.trip != self.trip_sent and now - self.trip_time >= 5
        if not (due or changed or now - self.trip_time >= HEARTBEAT):
            return
        self.trip_time = now
        if self.post(self.trip_payload(now)):
            if self.trip != self.trip_sent:
                log('trip: %s %s %.2f%s' % (self.trip.get('country'), self.trip.get('stage'), self.trip.get('frac', 0),
                                           ' (ferry)' if self.trip.get('ferry') else ''))
            self.trip_sent = self.trip

    # -------------------------------------------------------------- travel by click
    def travel_commands(self, data, first=False):
        # A new travelCommand from the Trip Map; one already there at start-up, or too old, is only marked as done.
        for k, c in trip_map_travels(data).items():
            if c['at'] <= self.done.get(k, 0):
                continue
            self.done[k] = c['at']
            if first or time.time() * 1000 - c['at'] > TRAVEL_MAX_AGE * 1000:
                continue
            if self.travel is None or c['at'] > self.travel['at']:
                self.travel, self.travel_try = c, 0.0

    def check_travel(self, now):
        # The pending travel goes out once; a refused send is tried again every few seconds until it gets too old.
        c = self.travel
        if not c or not self.moltamp or now < self.travel_try:
            return
        if now * 1000 - c['at'] > TRAVEL_MAX_AGE * 1000:
            self.travel = None
            return
        payload = {'hook_event_name': 'TripTravel', '_bridge': 'citypop-music-bridge', 'travel': dict(c, sent_at=int(now * 1000))}
        if self.post(payload):
            log('travel: %s %s' % (c['country'], c['stageId']))
            self.travel = None
        else:
            self.travel_try = now + TRAVEL_RETRY

    # -------------------------------------------------------------- main loop
    def run(self):
        log('bridge started (pid %d)' % os.getpid())
        self.check_commands(first=True)
        while True:
            now = time.time()
            if now >= self.next_check:
                self.next_check = now + 5
                self.check_moltamp(now)
            if not self.moltamp:
                time.sleep(1)
                continue
            if self.watcher is None or self.watcher.poll() is not None:
                if self.watcher is not None:
                    err = self.watcher.stderr.read().decode('utf-8', 'replace').strip()
                    if err:
                        self.error('osascript: ' + err[:200])
                    # A reader that dies right away is not restarted in a tight loop.
                    if time.time() - self.started < 10:
                        self.watcher = None
                        time.sleep(10)
                        continue
                self.start_watcher()
            ready, _, _ = select.select([self.watcher.stdout], [], [], 0.5)
            if ready:
                chunk = os.read(self.watcher.stdout.fileno(), 65536)
                if not chunk:
                    try:
                        self.watcher.wait(2)
                    except subprocess.TimeoutExpired:
                        self.stop_watcher()
                    continue
                self.buf += chunk
                while b'\n' in self.buf:
                    line, self.buf = self.buf.split(b'\n', 1)
                    self.handle(line.decode('utf-8', 'replace'))
            self.check_commands()
            now = time.time()
            self.check_travel(now)
            self.check_trip(now)
            if self.resend and now >= self.resend[0]:
                self.resend.pop(0)
                self.send(now)
            elif self.sent and self.current and self.current.get('title') and now - self.sent_time >= HEARTBEAT:
                self.send(now)


def windshield_trip(data):
    # The Windshield's last position from MOLTamp's config ({tripPos} in its widget settings), or None; with the
    # widget in several slots, the newest one.
    best = None
    for k, v in data.items():
        if k.startswith('widgetData_') and k.endswith(WINDSHIELD) and isinstance(v, dict):
            t = v.get('tripPos')
            if isinstance(t, dict) and isinstance(t.get('stage'), str) and isinstance(t.get('at'), (int, float)):
                if best is None or t['at'] > best['at']:
                    best = {f: t[f] for f in ('country', 'stage', 'stageIndex', 'journeyIndex', 'frac', 'rhd', 'ferry', 'at') if f in t}
    return best


def trip_map_travels(data):
    # The Trip Map's last travelCommand per widget slot ({stageId, country, at}), from MOLTamp's config.
    out = {}
    for k, v in data.items():
        if k.startswith('widgetData_') and k.endswith(TRIP_MAP) and isinstance(v, dict):
            c = v.get('travelCommand')
            if isinstance(c, dict) and isinstance(c.get('stageId'), str) and isinstance(c.get('country'), str) \
                    and isinstance(c.get('at'), (int, float)) and not isinstance(c.get('at'), bool):
                out[k] = {'stageId': c['stageId'], 'country': c['country'], 'at': c['at']}
    return out


def launchctl(*args):
    return subprocess.run(['/bin/launchctl'] + list(args), capture_output=True, text=True)


def install():
    os.makedirs(INSTALL_DIR, exist_ok=True)
    target = os.path.join(INSTALL_DIR, 'music_bridge.py')
    if os.path.abspath(__file__) != target:
        shutil.copyfile(os.path.abspath(__file__), target)
    os.makedirs(os.path.dirname(PLIST), exist_ok=True)
    with open(PLIST, 'wb') as f:
        plistlib.dump({'Label': LABEL, 'ProgramArguments': ['/usr/bin/python3', target, 'run'], 'RunAtLoad': True,
                       'KeepAlive': True, 'ProcessType': 'Background', 'StandardOutPath': LOG, 'StandardErrorPath': LOG}, f)
    domain = 'gui/%d' % os.getuid()
    launchctl('bootout', domain + '/' + LABEL)
    for _ in range(50):
        if launchctl('print', domain + '/' + LABEL).returncode:
            break
        time.sleep(0.1)
    if os.path.exists(LOG) and os.path.getsize(LOG) > 512 * 1024:
        open(LOG, 'w').close()
    r = launchctl('bootstrap', domain, PLIST)
    if r.returncode:
        sys.exit('launchctl bootstrap failed: ' + (r.stderr or r.stdout).strip())
    print('installed: ' + PLIST + '\nlog: ' + LOG + '\nremove with: python3 "' + target + '" uninstall')


def uninstall():
    launchctl('bootout', 'gui/%d/%s' % (os.getuid(), LABEL))
    if os.path.exists(PLIST):
        os.remove(PLIST)
    shutil.rmtree(INSTALL_DIR, ignore_errors=True)
    print('removed: ' + PLIST + ' and ' + INSTALL_DIR)


def status():
    r = launchctl('print', 'gui/%d/%s' % (os.getuid(), LABEL))
    print('\n'.join(l for l in r.stdout.splitlines() if l.strip().startswith(('state', 'pid', 'last exit'))) or 'not loaded')
    if os.path.exists(LOG):
        with open(LOG, encoding='utf-8', errors='replace') as f:
            print(''.join(f.readlines()[-15:]), end='')


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else ''
    if cmd == 'run':
        bridge = Bridge()

        def stop(*_):
            bridge.stop_watcher()
            sys.exit(0)
        signal.signal(signal.SIGTERM, stop)
        try:
            bridge.run()
        finally:
            bridge.stop_watcher()
    elif cmd in ('install', 'uninstall', 'status'):
        {'install': install, 'uninstall': uninstall, 'status': status}[cmd]()
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main()
