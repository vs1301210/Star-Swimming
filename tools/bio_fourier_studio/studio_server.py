"""Bio-Fourier 3D Studio — Local Web & REST API Server (port 8766)
Serves the interactive Material Design 3 visual Studio + video-link extraction API
+ proxies Star Swimming skins so you can inspect the live 3D Argonaut skeleton,
Zanzlanz Fourier epicycles, XYZ equations, and skin overlay directly in your browser!
"""
import json
import mimetypes
import os
import socket
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

from bio_fourier_core import (
    PROJECT_ROOT,
    STUDIO_DIR,
    _check_capabilities,
    analyze_video_to_bio_fourier,
    commit_neural_observation,
    curate_scenes_with_gemini,
    ensure_presets,
    export_rig_to_game,
    extract_sequential_clip_frames,
    list_rigs,
    load_rig,
    merge_rigs,
    save_rig,
    scan_video_storyboard,
    toggle_rig_observation,
)

UI_DIR = STUDIO_DIR / "ui"
ICONS_DIR = STUDIO_DIR / "icons"
ASSETS_DIR = PROJECT_ROOT / "assets"
PORT = 8766


class ExclusiveHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = False

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


class StudioHandler(BaseHTTPRequestHandler):
    def _send_json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _send_file(self, file_path: Path):
        if not file_path.exists() or not file_path.is_file():
            self.send_error(404, "Not found")
            return
        mime, _ = mimetypes.guess_type(str(file_path))
        if file_path.suffix == ".svg":
            mime = "image/svg+xml"
        elif file_path.suffix == ".js":
            mime = "application/javascript; charset=utf-8"
        elif file_path.suffix == ".css":
            mime = "text/css; charset=utf-8"
        data = file_path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mime or "application/octet-stream")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        parsed = urlparse(self.path)
        path = unquote(parsed.path)

        if path == "/api/health":
            self._send_json({"ok": True, "port": PORT, "capabilities": _check_capabilities()})
            return
        if path == "/api/rigs":
            self._send_json({"rigs": list_rigs()})
            return
        if path.startswith("/api/rigs/"):
            name = path[len("/api/rigs/"):].strip("/")
            try:
                self._send_json(load_rig(name))
            except FileNotFoundError:
                self._send_json({"error": f"Rig '{name}' não encontrado"}, status=404)
            return

        if path.startswith("/icons/"):
            rel = path[len("/icons/"):].lstrip("/")
            self._send_file((ICONS_DIR / rel).resolve())
            return
        if path.startswith("/skins/"):
            rel = path[len("/skins/"):].lstrip("/")
            self._send_file((ASSETS_DIR / rel).resolve())
            return

        if path in ("/", "/index.html"):
            self._send_file(UI_DIR / "index.html")
            return
        rel = path.lstrip("/")
        target = (UI_DIR / rel).resolve()
        if str(target).startswith(str(UI_DIR.resolve())):
            self._send_file(target)
            return
        self.send_error(404, "Not found")

    def do_POST(self):
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        length = int(self.headers.get("Content-Length", "0") or 0)
        raw = self.rfile.read(length) if length > 0 else b"{}"
        try:
            body = json.loads(raw.decode("utf-8"))
        except Exception:
            self._send_json({"error": "JSON inválido"}, status=400)
            return

        try:
            if path == "/api/prescan":
                url = str(body.get("url", "")).strip()
                if not url:
                    self._send_json({"error": "Informe a URL do vídeo para análise prévia."}, status=400)
                    return
                prescan = scan_video_storyboard(
                    url_or_path=url,
                    max_duration=float(body.get("maxDuration", 0.0)),
                    interval_sec=float(body.get("intervalSec", 0.0)),
                )
                gemini_key = str(body.get("geminiApiKey", "")).strip() or None
                creature_type = str(body.get("creatureType", "manta_ray"))
                prescan = curate_scenes_with_gemini(prescan, creature_type=creature_type, api_key=gemini_key)
                self._send_json({"ok": True, **prescan})
                return

            if path == "/api/extract_clip_frames":
                url = str(body.get("url", "")).strip()
                if not url:
                    self._send_json({"error": "URL obrigatória."}, status=400)
                    return
                clip = extract_sequential_clip_frames(
                    url_or_path=url,
                    start_sec=float(body.get("startSec", 0.0)),
                    duration_sec=float(body.get("durationSec", 3.5)),
                    fps=float(body.get("fps", 24.0)),
                    max_width=int(body.get("maxWidth", 256)),
                )
                self._send_json({"ok": True, **clip})
                return

            if path == "/api/commit_neural":
                rig = commit_neural_observation(
                    name=str(body.get("name", "neural_creature")).strip() or "neural_creature",
                    creature_type=str(body.get("creatureType", "manta_ray")),
                    symmetry=str(body.get("symmetry", "bilateral")),
                    observation=body.get("observation") or {},
                    append_to_rig=bool(body.get("appendToRig", True)),
                    num_harmonics=int(body.get("numHarmonics", 12)),
                    spine_count=int(body.get("spineCount", 10)),
                )
                self._send_json({"ok": True, "rig": rig})
                return

            if path == "/api/analyze":
                url = str(body.get("url", "")).strip()
                if not url:
                    self._send_json({"error": "Informe o link (URL) ou caminho local de um vídeo."}, status=400)
                    return
                rig = analyze_video_to_bio_fourier(
                    url_or_path=url,
                    name=str(body.get("name", "video_creature")).strip() or "video_creature",
                    creature_type=str(body.get("creatureType", "manta_ray")),
                    symmetry=str(body.get("symmetry", "bilateral")),
                    start_sec=float(body.get("startSec", 0.0)),
                    duration_sec=float(body.get("durationSec", 4.0)),
                    num_harmonics=int(body.get("numHarmonics", 12)),
                    spine_count=int(body.get("spineCount", 10)),
                    seg_mode=str(body.get("segMode", "auto")),
                    sensitivity=float(body.get("sensitivity", 0.50)),
                    append_to_rig=bool(body.get("appendToRig", False)),
                    fps=float(body.get("fps", 24.0)),
                    view_angle_override=body.get("viewAngleOverride") or None,
                )
                self._send_json({"ok": True, "rig": rig})
                return

            if path == "/api/toggle_observation":
                rig = toggle_rig_observation(
                    name=str(body.get("name", "")).strip(),
                    obs_id=str(body.get("obsId", "")).strip(),
                    enabled=bool(body.get("enabled", True)),
                )
                self._send_json({"ok": True, "rig": rig})
                return

            if path == "/api/merge_rigs":
                rig = merge_rigs(
                    target_name=str(body.get("targetName", "")).strip(),
                    source_names=list(body.get("sourceNames", [])),
                )
                self._send_json({"ok": True, "rig": rig})
                return

            if path == "/api/export_game":
                name = str(body.get("name", "")).strip()
                slot = str(body.get("slot", name)).strip()
                result = export_rig_to_game(name, slot)
                self._send_json({"ok": True, **result})
                return

            if path.startswith("/api/rigs/"):
                name = path[len("/api/rigs/"):].strip("/")
                body["name"] = name
                out = save_rig(body)
                self._send_json({"ok": True, "saved": str(out), "rig": body})
                return

            self._send_json({"error": "Rota não encontrada"}, status=404)
        except Exception as exc:
            traceback.print_exc()
            self._send_json({"error": str(exc)}, status=500)

    def log_message(self, fmt, *args):
        pass


def main():
    ensure_presets()
    server = ExclusiveHTTPServer(("127.0.0.1", PORT), StudioHandler)
    print(f"Bio-Fourier 3D Studio running at http://127.0.0.1:{PORT}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
