"""ROLLPAD bridge: serves the app to the iPad over the local network and streams, over a
WebSocket, Traktor's tempo and beat position (Ableton Link) and the MIDI coming from
USB gear plugged into this Mac (Pioneer DJM mixers, DDJ and pad controllers),
MIDI clock included.

Run with start.command (double click), or: python3 xpad_bridge.py [--port 8770]
"""
import argparse
import asyncio
import json
import socket
import subprocess
import threading
import time
import warnings
from pathlib import Path

import aalink
import qrcode
from aiohttp import WSMsgType, web

try:
    import rtmidi
except ImportError:  # MIDI is optional: Link keeps working without it
    rtmidi = None

ROOT = Path(__file__).resolve().parent.parent
# Only the app's own files are served, never anything else in the folder.
APP_FILES = {
    "index.html", "style.css", "app.js", "sounds.js", "onset-worklet.js", "manifest.webmanifest",
}
APP_DIRS = {"samples", "icons"}
STATE_HZ = 20
MIDI_SCAN_S = 2.0
# Ableton Link discovery (multicast) and how the bridge joins and leaves Link.
LINK_GROUP, LINK_PORT = "224.76.78.75", 20808
LINK_MAGIC = b"_asdp_v"
LINK_SEEN_S = 2.0       # another peer announced itself this recently: join
LINK_ALONE_S = 6.0      # alone in Link this long: leave
LINK_COOLDOWN_S = 3.0   # ignore our own last announcements after leaving
NET_CHECK_S = 2.0       # how often to look for network changes


def now_ms():
    return time.monotonic() * 1000.0


class LinkWatcher:
    """Listens, without joining, for Ableton Link peers announcing themselves on the
    network (Link's discovery multicast), so the bridge knows Traktor or Rekordbox is in
    Link before it joins."""

    def __init__(self):
        self.last_seen = 0.0
        self.sock = None
        self.joined = set()

    def seen_since(self, t):
        return self.last_seen >= t

    def start(self):
        try:
            sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            if hasattr(socket, "SO_REUSEPORT"):
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
            sock.bind(("", LINK_PORT))
        except OSError as e:
            print(f"  Link: no se puede escuchar la red ({e}); el puente entra en Link directamente.")
            self.last_seen = float("inf")
            return
        self.sock = sock
        self.refresh(local_ipv4s())
        threading.Thread(target=self._run, args=(sock,), daemon=True).start()

    def refresh(self, ips):
        # Listen on interfaces that appeared since (wifi back, VPN off).
        if self.sock is None:
            return
        group = socket.inet_aton(LINK_GROUP)
        for ip in ips:
            if ip in self.joined:
                continue
            try:
                self.sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, group + socket.inet_aton(ip))
                self.joined.add(ip)
            except OSError:
                pass

    def _run(self, sock):
        while True:
            try:
                data, _addr = sock.recvfrom(2048)
            except OSError:
                return
            # Header "_asdp_v" + version, then the message type: 1 alive, 2 response, 3 bye.
            if data.startswith(LINK_MAGIC) and len(data) > 8 and data[8] in (1, 2):
                self.last_seen = time.monotonic()


def local_ipv4s():
    ips = {"0.0.0.0", "127.0.0.1", lan_ip()}
    try:
        out = subprocess.run(["ifconfig"], capture_output=True, text=True, timeout=2).stdout
        for line in out.splitlines():
            parts = line.split()
            if len(parts) > 1 and parts[0] == "inet":
                ips.add(parts[1])
    except (OSError, subprocess.SubprocessError):
        pass
    return sorted(ips)


def lan_ip():
    # Wifi or Ethernet first: the default route can be a VPN the iPad cannot reach.
    for iface in ("en0", "en1", "en2"):
        try:
            ip = subprocess.run(["ipconfig", "getifaddr", iface], capture_output=True,
                                text=True, timeout=2).stdout.strip()
        except (OSError, subprocess.SubprocessError):
            ip = ""
        if ip:
            return ip
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


class Midi:
    """Opens every MIDI input on the Mac (and any plugged in later) and hands each
    message, timestamped on arrival, to `on_message` on the asyncio loop."""

    def __init__(self, loop, on_message, on_ports):
        self.loop = loop
        self.on_message = on_message
        self.on_ports = on_ports
        self.inputs = {}  # port name -> MidiIn

    def scan(self):
        if rtmidi is None:
            return
        try:
            names = rtmidi.MidiIn().get_ports()
        except Exception:
            return
        changed = False
        for name in list(self.inputs):
            if name not in names:
                self.inputs.pop(name).close_port()
                print(f"  MIDI: desconectado {name}")
                changed = True
        for idx, name in enumerate(names):
            if name in self.inputs or name.startswith("RtMidi"):
                continue
            try:
                mi = rtmidi.MidiIn()
                mi.ignore_types(sysex=True, timing=False, active_sense=True)
                mi.open_port(idx)
                mi.set_callback(self._callback, name)
            except Exception as e:
                print(f"  MIDI: no se pudo abrir {name}: {e}")
                continue
            self.inputs[name] = mi
            print(f"  MIDI: conectado {name}")
            changed = True
        if changed:
            self.on_ports(sorted(self.inputs))

    def _callback(self, event, name):
        # Runs on rtmidi's thread: stamp now, then move to the loop.
        msg, _delta = event
        t = now_ms()
        self.loop.call_soon_threadsafe(self.on_message, list(msg), t)

    async def run(self):
        while True:
            self.scan()
            await asyncio.sleep(MIDI_SCAN_S)


class Bridge:
    def __init__(self):
        self.link = None
        self.clients = set()
        self.ports = []
        self.link_alone_since = 0.0
        self.link_cooldown = 0.0
        self.net = frozenset(local_ipv4s())
        self.net_check = 0.0

    def snapshot(self):
        link = self.link
        t = now_ms()
        beat = link.beat
        return {
            "type": "state",
            "t": t,
            "beat": beat,
            "tempo": link.tempo,
            "peers": link.num_peers,
        }

    async def start_link(self):
        # Link starts off: a peer that joins a session takes on the session's tempo, so if
        # the bridge were in Link first, Traktor or Rekordbox would jump to the bridge's
        # tempo when their LINK is switched on. The watcher below turns it on only once
        # another peer is already announcing itself, so the bridge always follows.
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", DeprecationWarning)
            self.link = aalink.Link(120, asyncio.get_running_loop())
        self.link.quantum = 4
        self.link.enabled = False
        self.watcher = LinkWatcher()
        self.watcher.start()

    def manage_link(self):
        link, now = self.link, time.monotonic()
        if now >= self.net_check:
            self.net_check = now + NET_CHECK_S
            net = frozenset(local_ipv4s())
            if net != self.net:
                self.net = net
                self.watcher.refresh(net)
                if link.enabled:
                    # After a network change (VPN on/off, other wifi) Link can stay in a
                    # session split off from Traktor's, a fraction of a beat away. Leave
                    # and join again so we land in the DJ software's session.
                    link.enabled = False
                    self.link_cooldown = now + LINK_COOLDOWN_S
                    print("  Red cambiada: reconectando con Traktor/Rekordbox…")
        if not link.enabled:
            if self.watcher.seen_since(now - LINK_SEEN_S) and now >= self.link_cooldown:
                link.enabled = True
                self.link_alone_since = now
                print("  Link: Traktor/Rekordbox detectado, uniéndose a su sesión…")
        elif link.num_peers:
            self.link_alone_since = now
        elif now - self.link_alone_since > LINK_ALONE_S:
            # The DJ software left: step out so it never joins a session we started.
            link.enabled = False
            self.link_cooldown = now + LINK_COOLDOWN_S
            print("  Link: en espera hasta que vuelva Traktor/Rekordbox.")

    def send_all(self, msg):
        data = json.dumps(msg)
        for ws in list(self.clients):
            if ws.closed:
                self.clients.discard(ws)
                continue
            asyncio.ensure_future(self._send(ws, data))

    async def _send(self, ws, data):
        try:
            await ws.send_str(data)
        except (ConnectionError, RuntimeError):
            self.clients.discard(ws)

    def on_midi(self, data, t):
        if self.clients:
            self.send_all({"type": "midi", "t": t, "d": data})

    def on_ports(self, names):
        self.ports = names
        self.send_all({"type": "ports", "names": names})

    async def broadcast(self):
        last_peers = None
        while True:
            await asyncio.sleep(1 / STATE_HZ)
            self.manage_link()
            msg = self.snapshot()
            if msg["peers"] != last_peers:
                last_peers = msg["peers"]
                if last_peers:
                    print(f"  Link: {last_peers} peer(s) — tempo {msg['tempo']:.2f} BPM")
                else:
                    print("  Link: sin peers. Activa LINK en Traktor o Rekordbox.")
            if not self.clients:
                continue
            data = json.dumps(msg)
            for ws in list(self.clients):
                try:
                    await ws.send_str(data)
                except ConnectionError:
                    self.clients.discard(ws)

    async def ws_handler(self, request):
        ws = web.WebSocketResponse(heartbeat=5)
        await ws.prepare(request)
        self.clients.add(ws)
        print(f"  iPad conectado ({request.remote}). Clientes: {len(self.clients)}")
        await ws.send_str(json.dumps(self.snapshot()))
        await ws.send_str(json.dumps({"type": "ports", "names": self.ports}))
        try:
            async for msg in ws:
                if msg.type != WSMsgType.TEXT:
                    continue
                try:
                    m = json.loads(msg.data)
                except ValueError:
                    continue
                if m.get("type") == "ping":
                    # Clock sync: the client measures the round trip and our clock.
                    await ws.send_str(json.dumps({"type": "pong", "c": m.get("c"), "s": now_ms()}))
        finally:
            self.clients.discard(ws)
            print(f"  iPad desconectado. Clientes: {len(self.clients)}")
        return ws

    async def file_handler(self, request):
        rel = request.match_info.get("path") or "index.html"
        parts = Path(rel).parts
        ok = (len(parts) == 1 and rel in APP_FILES) or (
            len(parts) == 2 and parts[0] in APP_DIRS and not parts[1].startswith(".")
        )
        path = (ROOT / rel).resolve()
        if not ok or ROOT not in path.parents or not path.is_file():
            raise web.HTTPNotFound()
        resp = web.FileResponse(path)
        resp.headers["Cache-Control"] = "no-cache"
        return resp


def local_hostname():
    # The Bonjour name stays the same on every network, unlike the IP.
    try:
        name = subprocess.run(["scutil", "--get", "LocalHostName"], capture_output=True,
                              text=True, timeout=2).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        name = ""
    return (name or socket.gethostname().split(".")[0]) + ".local"


def print_banner(port):
    ip = lan_ip()
    url = f"http://{local_hostname()}:{port}/"
    print()
    print("  Puente ROLLPAD en marcha")
    print("  ------------------------")
    print(f"  En el iPad (misma wifi), abre en Safari:  {url}")
    print(f"  si no carga, prueba con la IP:           http://{ip}:{port}/")
    print()
    qr = qrcode.QRCode(border=1)
    qr.add_data(url)
    qr.make()
    qr.print_ascii(invert=True)
    print("  (Escanea el QR con la cámara del iPad)")
    print("  Deja esta ventana abierta mientras pinchas. Ctrl+C para salir.")
    print()


async def main(port):
    bridge = Bridge()
    await bridge.start_link()
    if rtmidi is None:
        print("  MIDI desactivado: falta python-rtmidi (vuelve a abrir start.command con internet).")
    else:
        midi = Midi(asyncio.get_running_loop(), bridge.on_midi, bridge.on_ports)
        asyncio.ensure_future(midi.run())
    app = web.Application()
    app.router.add_get("/ws", bridge.ws_handler)
    app.router.add_get("/", bridge.file_handler)
    app.router.add_get("/{path:.+}", bridge.file_handler)
    runner = web.AppRunner(app, access_log=None)
    await runner.setup()
    await web.TCPSite(runner, "0.0.0.0", port).start()
    print_banner(port)
    await bridge.broadcast()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8770)
    args = ap.parse_args()
    try:
        asyncio.run(main(args.port))
    except KeyboardInterrupt:
        pass
