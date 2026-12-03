"""X-PAD bridge: joins Traktor's Ableton Link session and serves the X-PAD app to the
iPad over the local network, streaming tempo and beat position over a WebSocket.

Run with start.command (double click), or: python3 xpad_bridge.py [--port 8770]
"""
import argparse
import asyncio
import json
import socket
import time
import warnings
from pathlib import Path

import aalink
import qrcode
from aiohttp import WSMsgType, web

ROOT = Path(__file__).resolve().parent.parent
# Only the app's own files are served, never anything else in the folder.
APP_FILES = {
    "index.html", "style.css", "app.js", "onset-worklet.js", "manifest.webmanifest",
}
APP_DIRS = {"samples", "icons"}
STATE_HZ = 20


def now_ms():
    return time.monotonic() * 1000.0


def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


class Bridge:
    def __init__(self):
        self.link = None
        self.clients = set()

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
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", DeprecationWarning)
            self.link = aalink.Link(120, asyncio.get_running_loop())
        self.link.quantum = 4
        self.link.enabled = True

    async def broadcast(self):
        last_peers = None
        while True:
            await asyncio.sleep(1 / STATE_HZ)
            msg = self.snapshot()
            if msg["peers"] != last_peers:
                last_peers = msg["peers"]
                if last_peers:
                    print(f"  Link: {last_peers} peer(s) — tempo {msg['tempo']:.2f} BPM")
                else:
                    print("  Link: sin peers. Activa LINK en Traktor (barra superior).")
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


def print_banner(port):
    ip = lan_ip()
    host = socket.gethostname()
    if not host.endswith(".local"):
        host = host.split(".")[0] + ".local"
    url = f"http://{ip}:{port}/"
    print()
    print("  X-PAD bridge en marcha")
    print("  ----------------------")
    print(f"  En el iPad (misma wifi), abre en Safari:  {url}")
    print(f"  o también:                               http://{host}:{port}/")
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
