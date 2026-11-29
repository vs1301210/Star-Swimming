"""Bio-Fourier 3D Core Engine v2 — Multi-Scene Shot Analyzer & Multi-Angle 3D Motion Fusion
Solves real-world nature video challenges:
  1) Automatic Shot-Cut Detection (splits videos at scene cuts & skips black fade/intro frames)
  2) Multi-Animal Separation & Biological Relevance Filtering (rejects water glare, divers, empty shots)
  3) Automatic Camera View-Angle Classification per shot (top_xz, side_xy, front_yz, oblique_3d)
  4) Persistent Multi-Video / Multi-Clip Observation Corpus + Phase-Aligned 3D XYZ Fourier Fusion!
"""
import base64
import hashlib
import io
import json
import math
import os
import subprocess
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from PIL import Image

STUDIO_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = STUDIO_DIR.parent.parent
RIGS_DIR = PROJECT_ROOT / "assets" / "bio_rigs"
CACHE_DIR = STUDIO_DIR / ".cache"
RIGS_DIR.mkdir(parents=True, exist_ok=True)
CACHE_DIR.mkdir(parents=True, exist_ok=True)


def _check_capabilities() -> Dict[str, Any]:
    caps = {"yt_dlp": False, "ffmpeg": False, "imageio": False}
    try:
        import yt_dlp  # noqa: F401
        caps["yt_dlp"] = True
    except Exception:
        pass
    try:
        import imageio  # noqa: F401
        caps["imageio"] = True
    except Exception:
        pass
    try:
        import imageio_ffmpeg
        caps["ffmpeg"] = bool(imageio_ffmpeg.get_ffmpeg_exe())
    except Exception:
        import shutil
        caps["ffmpeg"] = bool(shutil.which("ffmpeg"))
    return caps


def _get_ffmpeg_exe() -> Optional[str]:
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        import shutil
        return shutil.which("ffmpeg")


# ============================================================================
# FOURIER DECOMPOSITION HELPERS (Zanzlanz Epicycles + Spatiotemporal 2D FFT)
# ============================================================================
def _compute_complex_epicycles(pts_xy: np.ndarray, num_terms: int = 18) -> List[Dict[str, float]]:
    N = len(pts_xy)
    if N < 4:
        return []
    z = pts_xy[:, 0] + 1j * pts_xy[:, 1]
    fft = np.fft.fft(z) / N
    freqs = np.fft.fftfreq(N, d=1.0 / N)

    terms = []
    for i in range(N):
        k = int(round(freqs[i]))
        amp = float(np.abs(fft[i]))
        phase = float(np.angle(fft[i]))
        if amp > 1e-4:
            terms.append({"k": k, "amp": round(amp, 5), "phase": round(phase, 5)})
    terms.sort(key=lambda t: t["amp"], reverse=True)
    return terms[: max(1, min(num_terms, len(terms)))]


def _compute_real_harmonics(signal: np.ndarray, num_terms: int = 8) -> Tuple[float, List[Dict[str, float]]]:
    N = len(signal)
    if N < 2:
        return float(np.mean(signal)) if N else 0.0, []
    rfft = np.fft.rfft(signal) / N
    dc = float(np.real(rfft[0]))
    terms = []
    for k in range(1, len(rfft)):
        scale = 2.0 if (k < len(rfft) - 1 or N % 2 == 1) else 1.0
        c = rfft[k] * scale
        amp = float(np.abs(c))
        phase = float(np.angle(c))
        if amp > 1e-4:
            terms.append({"k": int(k), "amp": round(amp, 5), "phase": round(phase, 5)})
    terms.sort(key=lambda t: t["amp"], reverse=True)
    return round(dc, 5), terms[: max(1, min(num_terms, len(terms)))]


def _compute_2d_wave_harmonics(field_st: np.ndarray, num_terms: int = 12) -> Tuple[float, List[Dict[str, float]]]:
    H, W = field_st.shape
    fft2 = np.fft.fft2(field_st) / (H * W)
    dc = float(np.real(fft2[0, 0]))

    fs = np.fft.fftfreq(H, d=1.0 / H)
    ft = np.fft.fftfreq(W, d=1.0 / W)

    terms = []
    visited = set()
    for i in range(H):
        for j in range(W):
            if i == 0 and j == 0:
                continue
            ks = int(round(fs[i]))
            kt = int(round(ft[j]))
            if (-ks, -kt) in visited:
                continue
            visited.add((ks, kt))
            is_self = (i == (H - i) % H) and (j == (W - j) % W)
            mult = 1.0 if is_self else 2.0
            c = fft2[i, j] * mult
            amp = float(np.abs(c))
            phase = float(np.angle(c))
            if amp > 1e-4:
                terms.append({"ks": ks, "kt": kt, "amp": round(amp, 5), "phase": round(phase, 5)})
    terms.sort(key=lambda t: t["amp"], reverse=True)
    return round(dc, 5), terms[: max(1, min(num_terms, len(terms)))]


def _eval_2d_grid(series: Dict[str, Any], S: int = 16, T: int = 32) -> np.ndarray:
    """Evaluates a 2D Fourier series onto a canonical (S, T) spatiotemporal grid for phase-aligned fusion."""
    s = np.linspace(0.0, 1.0, S, endpoint=False)
    t = np.linspace(0.0, 1.0, T, endpoint=False)
    SS, TT = np.meshgrid(s, t, indexing="ij")
    out = np.full((S, T), float(series.get("dc", 0.0)), dtype=np.float64)
    for h in series.get("terms", []):
        out += float(h["amp"]) * np.cos(math.tau * (h["ks"] * SS + h["kt"] * TT) + float(h["phase"]))
    return out


def _align_temporal_phase(grid_st: np.ndarray) -> np.ndarray:
    """Circularly shifts a spatiotemporal (S, T) wave so its dominant cycle peaks at t=0,
    allowing multiple shots from different cuts/videos to fuse constructively in phase!"""
    S, T = grid_st.shape
    if T < 4:
        return grid_st
    energy_t = np.mean(grid_st, axis=0)
    rfft = np.fft.rfft(energy_t - np.mean(energy_t))
    if len(rfft) < 2:
        return grid_st
    dom_k = int(np.argmax(np.abs(rfft[1:]))) + 1
    dom_phase = float(np.angle(rfft[dom_k]))
    shift = int(round((dom_phase / math.tau) * (T / max(dom_k, 1)))) % T
    return np.roll(grid_st, shift, axis=1)


# ============================================================================
# BUILT-IN BIOLOGICAL PRESETS
# ============================================================================
def _build_preset_manta_ray() -> Dict[str, Any]:
    N = 64
    s_half = np.linspace(0.0, 1.0, N // 2, endpoint=False)
    right_pts = []
    for s in s_half:
        if s < 0.08:
            t = s / 0.08
            x, z = 0.14 + 0.06 * math.sin(t * math.pi), 0.85 - t * 0.12
        elif s < 0.52:
            t = (s - 0.08) / 0.44
            x, z = 0.16 + 0.84 * math.sin(t * math.pi * 0.5), 0.73 - t * 0.78
        elif s < 0.86:
            t = (s - 0.52) / 0.34
            x, z = 1.0 * (1.0 - t) ** 1.15 + 0.05, -0.05 - math.sin(t * math.pi) * 0.18 - t * 0.42
        else:
            t = (s - 0.86) / 0.14
            x, z = 0.05 * (1.0 - t * 0.85), -0.47 - t * 0.50
        right_pts.append([x, z])
    right_arr = np.array(right_pts, dtype=np.float64)
    contour = np.vstack([right_arr, np.column_stack([-right_arr[::-1, 0], right_arr[::-1, 1]])])
    epicycles = _compute_complex_epicycles(contour, num_terms=18)

    u_grid = np.linspace(0.0, 1.0, 24, endpoint=False)
    t_grid = np.linspace(0.0, 1.0, 32, endpoint=False)
    UU, TT = np.meshgrid(u_grid, t_grid, indexing="ij")
    wave = (
        0.58 * np.power(UU, 1.15) * np.sin(math.tau * TT - UU * 2.15)
        + 0.14 * np.power(UU, 1.6) * np.sin(2.0 * math.tau * TT - UU * 3.8 + 0.45)
        - 0.06 * UU * np.cos(math.tau * TT - UU * 1.1)
    )
    wing_dc, wing_harmonics = _compute_2d_wave_harmonics(wave, num_terms=10)
    heave_dc, heave_harmonics = _compute_real_harmonics(
        0.085 * np.sin(math.tau * t_grid + 0.65) + 0.018 * np.sin(2.0 * math.tau * t_grid), num_terms=4
    )

    spine_nodes = [
        {"s": 0.00, "len": 0.00, "radius": 0.24, "thickness": 0.16, "wingSpan": 0.16},
        {"s": 0.12, "len": 0.28, "radius": 0.34, "thickness": 0.22, "wingSpan": 0.62},
        {"s": 0.25, "len": 0.30, "radius": 0.38, "thickness": 0.24, "wingSpan": 1.18},
        {"s": 0.38, "len": 0.30, "radius": 0.35, "thickness": 0.20, "wingSpan": 1.48},
        {"s": 0.50, "len": 0.28, "radius": 0.26, "thickness": 0.14, "wingSpan": 0.92},
        {"s": 0.62, "len": 0.26, "radius": 0.14, "thickness": 0.09, "wingSpan": 0.34},
        {"s": 0.72, "len": 0.24, "radius": 0.06, "thickness": 0.05, "wingSpan": 0.08},
        {"s": 0.82, "len": 0.34, "radius": 0.035, "thickness": 0.03, "wingSpan": 0.03},
        {"s": 0.91, "len": 0.36, "radius": 0.022, "thickness": 0.02, "wingSpan": 0.02},
        {"s": 1.00, "len": 0.38, "radius": 0.012, "thickness": 0.012, "wingSpan": 0.01},
    ]

    return {
        "name": "manta_ray",
        "displayName": "Arraia-Manta Oceânica",
        "creatureType": "manta_ray",
        "symmetry": "bilateral",
        "source": "preset://biology/manta_ray",
        "cycleSpeedHz": 0.36,
        "skinUrl": "/skins/garden_skin.png",
        "skinUvRect": [0.50, 0.75, 1.00, 1.00],
        "epicycles": epicycles,
        "spine": {"nodes": spine_nodes, "maxYawRad": 0.34, "maxPitchRad": 0.26, "lateralWaveAmp": 0.06, "lateralWaveFreq": 1.0},
        "fourierXYZ": {
            "wingY": {"dc": wing_dc, "terms": wing_harmonics},
            "heaveY": {"dc": heave_dc, "terms": heave_harmonics},
            "spineX": {"dc": 0.0, "terms": [{"ks": 1, "kt": -1, "amp": 0.045, "phase": 0.0}, {"ks": 2, "kt": -1, "amp": 0.022, "phase": 1.1}]},
            "chordZ": {"dc": 0.0, "terms": [{"ks": 1, "kt": -1, "amp": 0.055, "phase": 1.57}]},
        },
        "observations": [],
        "stats": {"vertexBudget": 118, "harmonicsCount": len(wing_harmonics) + len(epicycles), "shotsFused": 0},
        "sourcePreviewFrames": [],
    }


def _build_preset_flying_fish() -> Dict[str, Any]:
    N = 64
    s_half = np.linspace(0.0, 1.0, N // 2, endpoint=False)
    right_pts = []
    for s in s_half:
        if s < 0.14:
            t = s / 0.14
            x, z = 0.14 * math.sin(t * math.pi * 0.5), 0.92 - t * 0.22
        elif s < 0.44:
            t = (s - 0.14) / 0.30
            x, z = 0.14 + 0.84 * math.sin(t * math.pi * 0.65), 0.70 - t * 0.58
        elif s < 0.62:
            t = (s - 0.44) / 0.18
            x, z = 0.14 * (1.0 - t * 0.25), 0.12 - t * 0.32
        elif s < 0.78:
            t = (s - 0.62) / 0.16
            x, z = 0.10 + 0.34 * math.sin(t * math.pi), -0.20 - t * 0.28
        else:
            t = (s - 0.78) / 0.22
            x, z = 0.05 + 0.18 * (t ** 1.6), -0.48 - t * 0.46
        right_pts.append([x, z])
    right_arr = np.array(right_pts, dtype=np.float64)
    contour = np.vstack([right_arr, np.column_stack([-right_arr[::-1, 0], right_arr[::-1, 1]])])
    epicycles = _compute_complex_epicycles(contour, num_terms=18)

    s_grid = np.linspace(0.0, 1.0, 24, endpoint=False)
    t_grid = np.linspace(0.0, 1.0, 32, endpoint=False)
    SS, TT = np.meshgrid(s_grid, t_grid, indexing="ij")
    carangiform = (
        (0.04 + 0.38 * np.power(SS, 1.85)) * np.sin(math.tau * TT - SS * 4.4)
        + 0.05 * np.power(SS, 2.2) * np.sin(2.0 * math.tau * TT - SS * 7.2 + 0.5)
    )
    spine_dc, spine_harmonics = _compute_2d_wave_harmonics(carangiform, num_terms=10)
    wing_dc, wing_harmonics = _compute_2d_wave_harmonics(
        0.14 * np.power(SS, 1.2) * np.sin(math.tau * TT - SS * 1.4) + 0.12 * SS, num_terms=6
    )

    spine_nodes = [
        {"s": 0.00, "len": 0.00, "radius": 0.14, "thickness": 0.14, "wingSpan": 0.06},
        {"s": 0.12, "len": 0.24, "radius": 0.19, "thickness": 0.19, "wingSpan": 0.20},
        {"s": 0.24, "len": 0.26, "radius": 0.21, "thickness": 0.21, "wingSpan": 1.15},
        {"s": 0.38, "len": 0.28, "radius": 0.19, "thickness": 0.19, "wingSpan": 0.92},
        {"s": 0.52, "len": 0.28, "radius": 0.16, "thickness": 0.16, "wingSpan": 0.18},
        {"s": 0.65, "len": 0.26, "radius": 0.13, "thickness": 0.13, "wingSpan": 0.44},
        {"s": 0.77, "len": 0.24, "radius": 0.09, "thickness": 0.10, "wingSpan": 0.08},
        {"s": 0.88, "len": 0.22, "radius": 0.06, "thickness": 0.08, "wingSpan": 0.04},
        {"s": 1.00, "len": 0.26, "radius": 0.03, "thickness": 0.28, "wingSpan": 0.02},
    ]

    return {
        "name": "flying_fish",
        "displayName": "Peixe Voador (Exocoetidae)",
        "creatureType": "flying_fish",
        "symmetry": "bilateral",
        "source": "preset://biology/flying_fish",
        "cycleSpeedHz": 1.45,
        "skinUrl": "/skins/fish_skin.png",
        "skinUvRect": [0.0, 0.0, 1.0, 1.0],
        "epicycles": epicycles,
        "spine": {"nodes": spine_nodes, "maxYawRad": 0.42, "maxPitchRad": 0.34, "lateralWaveAmp": 0.26, "lateralWaveFreq": 1.8},
        "fourierXYZ": {
            "wingY": {"dc": wing_dc, "terms": wing_harmonics},
            "heaveY": {"dc": 0.0, "terms": [{"k": 1, "amp": 0.025, "phase": 0.4}]},
            "spineX": {"dc": spine_dc, "terms": spine_harmonics},
            "chordZ": {"dc": 0.0, "terms": [{"ks": 1, "kt": -1, "amp": 0.03, "phase": 0.0}]},
        },
        "observations": [],
        "stats": {"vertexBudget": 108, "harmonicsCount": len(spine_harmonics) + len(epicycles), "shotsFused": 0},
        "sourcePreviewFrames": [],
    }


def _build_preset_jellyfish() -> Dict[str, Any]:
    N = 64
    ang = np.linspace(0.0, math.tau, N, endpoint=False)
    pts = []
    for a in ang:
        c, s = math.cos(a), math.sin(a)
        pts.append([c * 0.78, 0.25 + s * 0.55] if s >= 0 else [c * (0.42 + 0.16 * math.sin(a * 6.0)), 0.25 + s * 0.92])
    epicycles = _compute_complex_epicycles(np.array(pts, dtype=np.float64), num_terms=16)

    v_grid = np.linspace(0.0, 1.0, 20, endpoint=False)
    t_grid = np.linspace(0.0, 1.0, 32, endpoint=False)
    VV, TT = np.meshgrid(v_grid, t_grid, indexing="ij")
    pulse = (
        0.24 * np.sin(VV * math.pi * 0.9) * np.sin(math.tau * TT - VV * 1.35)
        + 0.08 * VV * np.sin(2.0 * math.tau * TT - VV * 2.1 + 0.7)
    )
    bell_dc, bell_harmonics = _compute_2d_wave_harmonics(pulse, num_terms=8)
    heave_dc, heave_harmonics = _compute_real_harmonics(
        0.18 * np.sin(math.tau * t_grid - 0.5) + 0.05 * np.sin(2.0 * math.tau * t_grid), num_terms=4
    )

    spine_nodes = [
        {"s": 0.00, "len": 0.00, "radius": 0.16, "thickness": 0.16, "wingSpan": 0.22},
        {"s": 0.14, "len": 0.16, "radius": 0.52, "thickness": 0.52, "wingSpan": 0.60},
        {"s": 0.30, "len": 0.18, "radius": 0.68, "thickness": 0.68, "wingSpan": 0.74},
        {"s": 0.45, "len": 0.24, "radius": 0.32, "thickness": 0.32, "wingSpan": 0.36},
        {"s": 0.62, "len": 0.32, "radius": 0.24, "thickness": 0.24, "wingSpan": 0.26},
        {"s": 0.80, "len": 0.36, "radius": 0.16, "thickness": 0.16, "wingSpan": 0.18},
        {"s": 1.00, "len": 0.40, "radius": 0.08, "thickness": 0.08, "wingSpan": 0.10},
    ]

    return {
        "name": "moon_jellyfish",
        "displayName": "Água-Viva Abissal",
        "creatureType": "jellyfish",
        "symmetry": "radial",
        "source": "preset://biology/moon_jellyfish",
        "cycleSpeedHz": 0.48,
        "skinUrl": "/skins/garden_skin.png",
        "skinUvRect": [0.00, 0.50, 0.50, 1.00],
        "epicycles": epicycles,
        "spine": {"nodes": spine_nodes, "maxYawRad": 0.45, "maxPitchRad": 0.45, "lateralWaveAmp": 0.18, "lateralWaveFreq": 1.2},
        "fourierXYZ": {
            "wingY": {"dc": bell_dc, "terms": bell_harmonics},
            "heaveY": {"dc": heave_dc, "terms": heave_harmonics},
            "spineX": {"dc": 0.0, "terms": [{"ks": 1, "kt": -1, "amp": 0.16, "phase": 0.4}]},
            "chordZ": {"dc": 0.0, "terms": [{"ks": 1, "kt": -1, "amp": 0.14, "phase": 1.9}]},
        },
        "observations": [],
        "stats": {"vertexBudget": 96, "harmonicsCount": len(bell_harmonics) + len(epicycles), "shotsFused": 0},
        "sourcePreviewFrames": [],
    }


def ensure_presets() -> None:
    for name, fn in [
        ("manta_ray", _build_preset_manta_ray),
        ("flying_fish", _build_preset_flying_fish),
        ("moon_jellyfish", _build_preset_jellyfish),
    ]:
        if not (RIGS_DIR / f"{name}.json").exists():
            save_rig(fn())


def save_rig(rig: Dict[str, Any]) -> Path:
    safe_name = "".join(c for c in rig["name"] if c.isalnum() or c in ("_", "-")).strip() or "custom_creature"
    rig["name"] = safe_name
    out_path = RIGS_DIR / f"{safe_name}.json"
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(rig, f, indent=2, ensure_ascii=False)
    return out_path


def list_rigs() -> List[Dict[str, Any]]:
    ensure_presets()
    items = []
    for p in sorted(RIGS_DIR.glob("*.json")):
        if p.name.startswith("active_"):
            continue
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            items.append({
                "name": data.get("name", p.stem),
                "displayName": data.get("displayName", p.stem),
                "creatureType": data.get("creatureType", "custom"),
                "symmetry": data.get("symmetry", "bilateral"),
                "source": data.get("source", ""),
                "harmonicsCount": data.get("stats", {}).get("harmonicsCount", len(data.get("epicycles", []))),
                "shotsFused": data.get("stats", {}).get("shotsFused", len(data.get("observations", []))),
                "vertexBudget": data.get("stats", {}).get("vertexBudget", 100),
            })
        except Exception:
            continue
    return items


def load_rig(name: str) -> Dict[str, Any]:
    ensure_presets()
    safe = "".join(c for c in name if c.isalnum() or c in ("_", "-"))
    p = RIGS_DIR / f"{safe}.json"
    if not p.exists():
        raise FileNotFoundError(f"Rig '{name}' não encontrado.")
    data = json.loads(p.read_text(encoding="utf-8"))
    data.setdefault("observations", [])
    return data


# ============================================================================
# VIDEO LINK FETCHING & FRAME DECODING
# ============================================================================
def _fetch_video_clip(url_or_path: str, start_sec: float, duration_sec: float, fps: float = 24.0) -> Path:
    """Fetches an exact sequential-FPS clip (default 24 FPS continuous frames — NEVER random sparse frames!)."""
    if os.path.exists(url_or_path):
        return Path(url_or_path)

    dur_clamped = max(0.5, min(duration_sec, 30.0))
    target_fps = max(8.0, min(30.0, float(fps)))
    key = hashlib.sha1(f"{url_or_path}|{start_sec:.2f}|{dur_clamped:.2f}|{target_fps:.1f}".encode("utf-8")).hexdigest()[:16]
    cached_mp4 = CACHE_DIR / f"clip24_{key}.mp4"
    if cached_mp4.exists() and cached_mp4.stat().st_size > 1024:
        return cached_mp4

    low = url_or_path.lower().split("?")[0]
    ffmpeg_exe = _get_ffmpeg_exe()

    if low.endswith((".mp4", ".webm", ".mov", ".gif", ".mkv")):
        raw_path = CACHE_DIR / f"raw_{key}{Path(low).suffix}"
        if not raw_path.exists():
            req = urllib.request.Request(url_or_path, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=30) as resp:
                raw_path.write_bytes(resp.read())
        if ffmpeg_exe and not low.endswith(".gif"):
            cmd = [
                ffmpeg_exe, "-y", "-ss", str(max(0.0, start_sec)),
                "-i", str(raw_path), "-t", str(dur_clamped),
                "-vf", f"scale=320:-2,fps={target_fps:.2f}", "-an", str(cached_mp4),
            ]
            subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
            if cached_mp4.exists() and cached_mp4.stat().st_size > 512:
                return cached_mp4
        return raw_path

    try:
        import yt_dlp
    except ImportError as exc:
        raise RuntimeError("yt-dlp não está instalado. Execute: pip install yt-dlp imageio-ffmpeg") from exc

    ydl_opts = {
        "format": "best[height<=480][ext=mp4]/bestvideo[height<=480][ext=mp4]/bestvideo[height<=480]/best[height<=480]/bestvideo/best",
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "extractor_args": {"youtube": {"player_client": ["android", "ios", "tv_embedded", "web"]}},
    }
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url_or_path, download=False)
        stream_url = info.get("url")
        http_headers = info.get("http_headers") or {}
        if not stream_url and info.get("formats"):
            stream_url = info["formats"][-1].get("url")

    if stream_url and ffmpeg_exe:
        cmd = [ffmpeg_exe, "-y"]
        ua = http_headers.get("User-Agent")
        if ua:
            cmd += ["-user_agent", ua]
        cmd += [
            "-ss", str(max(0.0, start_sec)),
            "-i", stream_url,
            "-t", str(dur_clamped),
            "-vf", f"scale=320:-2,fps={target_fps:.2f}",
            "-an", "-c:v", "libx264", "-preset", "ultrafast",
            str(cached_mp4),
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
        if res.returncode == 0 and cached_mp4.exists() and cached_mp4.stat().st_size > 1024:
            return cached_mp4

    out_tpl = str(CACHE_DIR / f"yt_{key}.%(ext)s")
    dl_opts = {**ydl_opts, "outtmpl": out_tpl, "max_filesize": 80 * 1024 * 1024}
    with yt_dlp.YoutubeDL(dl_opts) as ydl:
        ydl.download([url_or_path])
    for cand in CACHE_DIR.glob(f"yt_{key}.*"):
        if cand.stat().st_size > 1024:
            return cand

    raise RuntimeError("Não foi possível obter o trecho do vídeo a partir do link informado.")


def _decode_frames(video_path: Path, max_frames: int = 720) -> Tuple[List[np.ndarray], float]:
    """Decodes ALL sequential frames continuously at native FPS (no random sub-sampling!)."""
    frames: List[np.ndarray] = []
    fps = 24.0

    if video_path.suffix.lower() == ".gif":
        im = Image.open(video_path)
        idx = 0
        try:
            while idx < max_frames:
                rgb = im.convert("RGB")
                rgb.thumbnail((240, 240))
                frames.append(np.asarray(rgb, dtype=np.float32))
                idx += 1
                im.seek(idx)
        except EOFError:
            pass
    else:
        import imageio.v2 as imageio
        reader = imageio.get_reader(str(video_path), "ffmpeg")
        try:
            meta = reader.get_meta_data()
            fps = float(meta.get("fps", 24.0) or 24.0)
            for i, frame in enumerate(reader):
                if i >= max_frames:
                    break
                pil = Image.fromarray(frame).convert("RGB")
                pil.thumbnail((240, 240))
                frames.append(np.asarray(pil, dtype=np.float32))
        finally:
            reader.close()

    if len(frames) < 4:
        raise RuntimeError(f"Poucos frames extraídos ({len(frames)}). Tente ajustar o tempo inicial/duração.")
    return frames, fps


def scan_video_storyboard(url_or_path: str, max_duration: float = 0.0, interval_sec: float = 0.0) -> Dict[str, Any]:
    """Unlimited-duration video prescan! Scans the ENTIRE video (no artificial time limit)
    by extracting adaptive keyframes across the full duration, building both individual scene cards
    and a timestamped visual storyboard contact sheet for Gemini AI or MCP agent curation."""
    from PIL import ImageDraw

    ffmpeg_exe = _get_ffmpeg_exe()
    if not ffmpeg_exe:
        raise RuntimeError("ffmpeg indisponível para gerar análise prévia.")

    stream_url = url_or_path
    ua = None
    total_dur = 0.0
    title = Path(url_or_path).stem if os.path.exists(url_or_path) else "video"

    if not os.path.exists(url_or_path) and not url_or_path.lower().split("?")[0].endswith((".mp4", ".webm", ".mov", ".mkv")):
        import yt_dlp
        ydl_opts = {
            "format": "best[height<=360][ext=mp4]/bestvideo[height<=360][ext=mp4]/best[height<=480]/bestvideo/best",
            "quiet": True, "no_warnings": True, "noplaylist": True,
            "extractor_args": {"youtube": {"player_client": ["android", "ios", "tv_embedded", "web"]}},
        }
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url_or_path, download=False)
            stream_url = info.get("url") or info["formats"][-1]["url"]
            ua = (info.get("http_headers") or {}).get("User-Agent")
            total_dur = float(info.get("duration") or 60.0)
            title = str(info.get("title") or title)
    else:
        # Probe local/direct video duration via imageio
        try:
            import imageio.v2 as imageio
            r = imageio.get_reader(url_or_path, "ffmpeg")
            total_dur = float(r.get_meta_data().get("duration") or 30.0)
            r.close()
        except Exception:
            total_dur = 30.0

    # No artificial cap: if max_duration <= 0, scan the ENTIRE video!
    scan_dur = total_dur if max_duration <= 0 else min(total_dur, float(max_duration))
    # Adaptively target ~24-36 representative keyframes across the full video length
    step = float(interval_sec) if interval_sec > 0 else max(2.5, scan_dur / 32.0)

    key = hashlib.sha1(f"prescan|{url_or_path}|{scan_dur:.1f}|{step:.2f}".encode("utf-8")).hexdigest()[:12]
    sheet_path = CACHE_DIR / f"storyboard_{key}.jpg"
    tmp_dir = CACHE_DIR / f"scan_{key}"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    for old in tmp_dir.glob("*.jpg"):
        old.unlink()

    sample_fps = 1.0 / max(1.0, step)
    cmd = [ffmpeg_exe, "-y"]
    if ua:
        cmd += ["-user_agent", ua]
    cmd += [
        "-i", stream_url,
        "-t", str(scan_dur),
        "-vf", f"fps={sample_fps:.5f},scale=240:-2",
        str(tmp_dir / "f_%03d.jpg"),
    ]
    subprocess.run(cmd, capture_output=True, text=True, timeout=240, check=False)

    thumbs = sorted(tmp_dir.glob("f_*.jpg"))
    if not thumbs:
        raise RuntimeError("Não foi possível realizar a análise prévia do vídeo.")

    cols = 4
    rows = math.ceil(len(thumbs) / cols)
    im0 = Image.open(thumbs[0])
    tw, th = im0.size
    sheet = Image.new("RGB", (cols * tw, rows * th), (13, 16, 22))
    draw = ImageDraw.Draw(sheet)

    candidates = []
    for idx, p in enumerate(thumbs):
        r, c = divmod(idx, cols)
        im = Image.open(p)
        sheet.paste(im, (c * tw, r * th))
        t_sec = round(idx * step, 1)
        label = f" {t_sec:.1f}s "
        draw.rectangle([c * tw + 4, r * th + 4, c * tw + 66, r * th + 20], fill=(13, 16, 22))
        draw.text((c * tw + 7, r * th + 6), label, fill=(158, 202, 255))

        # Skip totally black fade frames automatically in candidate list
        arr_t = np.asarray(im, dtype=np.float32)
        if float(np.mean(arr_t)) < 10.0 and float(np.std(arr_t)) < 5.0:
            continue
        buf = io.BytesIO()
        im.save(buf, format="JPEG", quality=70)
        b64 = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii")
        candidates.append({
            "index": idx,
            "startSec": t_sec,
            "suggestedDuration": round(min(4.5, max(2.5, step)), 1),
            "thumbnail": b64,
            "recommended": False,
            "viewAngle": "oblique_3d",
            "hiddenSide": "none",
            "symmetryPhase": "in_phase",
            "reason": "Aguardando curadoria IA ou seleção manual",
        })

    sheet.save(sheet_path, format="JPEG", quality=82)
    return {
        "scanId": key,
        "title": title,
        "videoDurationSec": round(total_dur, 1),
        "durationAnalyzedSec": round(scan_dur, 1),
        "intervalSec": round(step, 2),
        "framesSampled": len(thumbs),
        "storyboardPath": str(sheet_path),
        "candidates": candidates,
    }


def curate_scenes_with_gemini(
    prescan: Dict[str, Any],
    creature_type: str = "manta_ray",
    api_key: Optional[str] = None,
) -> Dict[str, Any]:
    """Uses Gemini Vision (gemini-2.5-flash) on the full-video storyboard contact sheet to:
      1) Select ONLY clean single-animal scenes (rejecting divers, boats, crowded groups, text/black fades)
      2) Classify exact 3D camera orientation (top_xz, side_right, side_left, front_yz, oblique_3d)
      3) Determine which 3D side is occluded (hiddenSide) + symmetry phase (in_phase vs anti_phase)
         so the Neural 3D Fourier engine reconstructs the hidden side accurately!
    """
    key = (api_key or os.environ.get("GEMINI_API_KEY") or "").strip()
    if not key:
        prescan["aiCurated"] = False
        prescan["aiNote"] = "Sem chave GEMINI_API_KEY — selecione cenas manualmente abaixo ou peça ao agente via MCP."
        return prescan

    sheet_path = Path(prescan["storyboardPath"])
    img_b64 = base64.b64encode(sheet_path.read_bytes()).decode("ascii")

    prompt = (
        f"You are a 3D marine biomechanics Vision AI curating training scenes for a '{creature_type}' "
        f"3D Fourier + Depth reconstruction pipeline.\n"
        f"This storyboard contact sheet shows timestamped frames (in seconds) across the entire video.\n"
        f"Select the 2 to 5 BEST clean scenes where ONE single '{creature_type}' is clearly visible and "
        f"unobstructed (reject scenes with boats, humans/divers near the animal, extreme cropped close-ups, "
        f"multiple overlapping animals, or black screens).\n"
        f"For each selected scene, specify:\n"
        f"- startSec (number, exact timestamp shown on the frame)\n"
        f"- durationSec (number between 2.5 and 5.0 seconds)\n"
        f"- viewAngle: one of ['top_xz', 'side_xy', 'front_yz', 'oblique_3d']\n"
        f"- hiddenSide: which side of the animal is hidden from camera -> one of ['none', 'left', 'right', 'ventral', 'dorsal']\n"
        f"- symmetryPhase: 'in_phase' (symmetric wingbeat like manta ray/gliding fish) or 'anti_phase' (alternating tail wave like swimming fish)\n"
        f"- confidence: 0.0 to 1.0\n"
        f"- reason: concise Portuguese explanation (max 10 words).\n"
        f"Return STRICT JSON ONLY with schema: {{\"selected\": [ ... ]}}"
    )

    body = json.dumps({
        "contents": [{
            "parts": [
                {"text": prompt},
                {"inline_data": {"mime_type": "image/jpeg", "data": img_b64}},
            ]
        }],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0.15},
    }).encode("utf-8")

    endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={key}"
    req = urllib.request.Request(endpoint, data=body, headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=45) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
        text_out = raw["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(text_out)
        selected = parsed.get("selected", [])

        # Match Gemini's selected timestamps onto prescan candidates
        for sel in selected:
            t_target = float(sel.get("startSec", -999))
            best_c = min(prescan["candidates"], key=lambda c: abs(c["startSec"] - t_target), default=None)
            if best_c and abs(best_c["startSec"] - t_target) <= prescan["intervalSec"] * 1.1:
                best_c["recommended"] = True
                best_c["suggestedDuration"] = float(sel.get("durationSec", best_c["suggestedDuration"]))
                best_c["viewAngle"] = str(sel.get("viewAngle", "oblique_3d"))
                best_c["hiddenSide"] = str(sel.get("hiddenSide", "none"))
                best_c["symmetryPhase"] = str(sel.get("symmetryPhase", "in_phase"))
                best_c["confidence"] = float(sel.get("confidence", 0.85))
                best_c["reason"] = str(sel.get("reason", "Selecionada por IA Gemini"))

        prescan["aiCurated"] = True
        prescan["aiNote"] = f"Gemini Vision selecionou {len(selected)} melhores cenas multi-ângulo no vídeo inteiro."
    except Exception as exc:
        prescan["aiCurated"] = False
        prescan["aiNote"] = f"Curadoria Gemini falhou ({exc}). Você pode selecionar as cenas manualmente."
    return prescan


def extract_sequential_clip_frames(
    url_or_path: str,
    start_sec: float,
    duration_sec: float = 3.5,
    fps: float = 24.0,
    max_width: int = 256,
) -> Dict[str, Any]:
    """Extracts TRUE contiguous sequential frames (24 FPS) of a selected scene so the browser's
    WebGPU Neural Pipeline (RMBG-1.4 + Depth Anything V2) can run per-frame AI segmentation & depth!"""
    clip_path = _fetch_video_clip(url_or_path, start_sec, min(duration_sec, 12.0), fps=fps)
    frames, actual_fps = _decode_frames(clip_path, max_frames=int(round(min(duration_sec, 12.0) * fps)) + 4)

    encoded = []
    for fr in frames:
        pil = Image.fromarray(np.clip(fr, 0, 255).astype(np.uint8))
        pil.thumbnail((max_width, max_width))
        buf = io.BytesIO()
        pil.save(buf, format="JPEG", quality=82)
        encoded.append("data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii"))

    return {
        "fps": round(actual_fps, 2),
        "startSec": start_sec,
        "durationSec": round(len(encoded) / max(actual_fps, 1.0), 2),
        "framesCount": len(encoded),
        "frames": encoded,
    }


def commit_neural_observation(
    name: str,
    creature_type: str,
    symmetry: str,
    observation: Dict[str, Any],
    append_to_rig: bool = True,
    num_harmonics: int = 12,
    spine_count: int = 10,
) -> Dict[str, Any]:
    """Persists a WebGPU Neural 3D observation (RMBG-1.4 + Depth Anything V2 + Hidden-Side 3D Mirror
    + True 3D XYZ Fourier harmonics!) into the rig and fuses all active multi-angle observations."""
    rig = None
    if append_to_rig:
        try:
            rig = load_rig(name)
        except FileNotFoundError:
            rig = None

    if rig is None:
        skin_url = "/skins/fish_skin.png" if creature_type == "flying_fish" else "/skins/garden_skin.png"
        skin_rect = (
            [0.0, 0.0, 1.0, 1.0] if creature_type == "flying_fish"
            else ([0.0, 0.5, 0.5, 1.0] if creature_type == "jellyfish" else [0.5, 0.75, 1.0, 1.0])
        )
        rig = {
            "name": name,
            "displayName": name.replace("_", " ").title(),
            "creatureType": creature_type,
            "symmetry": symmetry,
            "source": observation.get("source", "neural_webgpu"),
            "cycleSpeedHz": 0.42 if creature_type == "manta_ray" else (0.50 if creature_type == "jellyfish" else 1.25),
            "skinUrl": skin_url,
            "skinUvRect": skin_rect,
            "epicycles": [],
            "epicyclesZ": [],
            "spine": {
                "nodes": [],
                "maxYawRad": 0.36,
                "maxPitchRad": 0.28,
                "lateralWaveAmp": 0.14 if creature_type != "manta_ray" else 0.06,
                "lateralWaveFreq": 1.4,
            },
            "fourierXYZ": {},
            "observations": [],
            "stats": {},
            "sourcePreviewFrames": [],
        }

    # Replace if same obs id, else append
    obs_list = [o for o in rig.get("observations", []) if o.get("id") != observation.get("id")]
    obs_list.append(observation)
    rig["observations"] = obs_list

    # Preserve true 3D depth epicycles & hidden-side metadata during fusion!
    rig = fuse_observations_into_rig(rig, num_harmonics=num_harmonics, spine_count=spine_count)
    if observation.get("epicyclesZ"):
        rig["epicyclesZ"] = observation["epicyclesZ"]
    if observation.get("depthZ"):
        rig["fourierXYZ"]["chordZ"] = observation["depthZ"]
    rig["hiddenSideReconstructed"] = observation.get("hiddenSide", "none")
    rig["neuralEngine"] = observation.get("neuralEngine", "RMBG-1.4 + Depth-Anything-V2")
    save_rig(rig)
    return rig


# ============================================================================
# 1) AUTOMATIC SHOT-CUT DETECTION (Splits edited videos into continuous takes!)
# ============================================================================
def _detect_continuous_shots(frames: List[np.ndarray], min_shot_len: int = 5) -> List[Tuple[int, int]]:
    """Splits a multi-cut video into continuous non-black camera shots using RGB histogram
    + structural frame difference, automatically discarding black fades/title cards!"""
    T = len(frames)
    is_black = [float(np.mean(fr)) < 11.0 or float(np.std(fr)) < 5.0 for fr in frames]

    # Compute compact 4x4x4 RGB color histogram per frame
    hists = []
    for fr in frames:
        q = np.clip((fr / 64.0).astype(np.int32), 0, 3)
        bins = q[:, :, 0] * 16 + q[:, :, 1] * 4 + q[:, :, 2]
        h = np.bincount(bins.ravel(), minlength=64).astype(np.float32)
        h /= max(float(np.sum(h)), 1.0)
        hists.append(h)

    hist_diffs = np.zeros(T, dtype=np.float32)
    pix_diffs = np.zeros(T, dtype=np.float32)
    for t in range(1, T):
        hist_diffs[t] = float(np.sum(np.abs(hists[t] - hists[t - 1])))
        pix_diffs[t] = float(np.mean(np.abs(frames[t] - frames[t - 1]))) / 255.0

    # Adaptive cut threshold (robust against normal swimming motion)
    valid_hd = hist_diffs[1:]
    cut_thr = max(0.42, float(np.median(valid_hd) + 3.0 * np.std(valid_hd))) if len(valid_hd) else 0.5

    shots: List[Tuple[int, int]] = []
    cur_start: Optional[int] = None
    for t in range(T):
        if is_black[t]:
            if cur_start is not None and (t - cur_start) >= min_shot_len:
                shots.append((cur_start, t))
            cur_start = None
            continue
        if cur_start is None:
            cur_start = t
            continue
        if hist_diffs[t] > cut_thr or (hist_diffs[t] > 0.30 and pix_diffs[t] > 0.20):
            if (t - cur_start) >= min_shot_len:
                shots.append((cur_start, t))
            cur_start = t

    if cur_start is not None and (T - cur_start) >= min_shot_len:
        shots.append((cur_start, T))

    if not shots:
        non_black = [i for i, b in enumerate(is_black) if not b]
        if len(non_black) >= 4:
            shots.append((non_black[0], non_black[-1] + 1))
    return shots


# ============================================================================
# 2) WATER-PLANE REMOVAL, MULTI-OBJECT SEPARATION & BIOLOGICAL RELEVANCE FILTER
# ============================================================================
def _label_connected_components(mask: np.ndarray) -> Tuple[np.ndarray, int]:
    H, W = mask.shape
    labels = np.zeros((H, W), dtype=np.int32)
    cur = 0
    for y in range(H):
        row = mask[y]
        lrow = labels[y]
        for x in range(W):
            if row[x] and lrow[x] == 0:
                cur += 1
                stack = [(y, x)]
                labels[y, x] = cur
                while stack:
                    cy, cx = stack.pop()
                    if cy > 0 and mask[cy - 1, cx] and labels[cy - 1, cx] == 0:
                        labels[cy - 1, cx] = cur
                        stack.append((cy - 1, cx))
                    if cy + 1 < H and mask[cy + 1, cx] and labels[cy + 1, cx] == 0:
                        labels[cy + 1, cx] = cur
                        stack.append((cy + 1, cx))
                    if cx > 0 and mask[cy, cx - 1] and labels[cy, cx - 1] == 0:
                        labels[cy, cx - 1] = cur
                        stack.append((cy, cx - 1))
                    if cx + 1 < W and mask[cy, cx + 1] and labels[cy, cx + 1] == 0:
                        labels[cy, cx + 1] = cur
                        stack.append((cy, cx + 1))
    return labels, cur


def _morph_clean(mask: np.ndarray, erode_passes: int = 1, dilate_passes: int = 1) -> np.ndarray:
    m = mask.astype(np.uint8)
    for _ in range(erode_passes):
        p = np.pad(m, 1, mode="constant", constant_values=0)
        s = (
            p[:-2, :-2] + p[:-2, 1:-1] + p[:-2, 2:]
            + p[1:-1, :-2] + p[1:-1, 1:-1] + p[1:-1, 2:]
            + p[2:, :-2] + p[2:, 1:-1] + p[2:, 2:]
        )
        m = (s >= 6).astype(np.uint8)
    for _ in range(dilate_passes):
        p = np.pad(m, 1, mode="constant", constant_values=0)
        s = (
            p[:-2, :-2] + p[:-2, 1:-1] + p[:-2, 2:]
            + p[1:-1, :-2] + p[1:-1, 1:-1] + p[1:-1, 2:]
            + p[2:, :-2] + p[2:, 1:-1] + p[2:, 2:]
        )
        m = (s >= 3).astype(np.uint8)
    return m


def _fit_water_plane(fr: np.ndarray) -> np.ndarray:
    H, W, _ = fr.shape
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    xn = (xx / max(W - 1, 1)) * 2.0 - 1.0
    yn = (yy / max(H - 1, 1)) * 2.0 - 1.0

    bm = np.zeros((H, W), dtype=bool)
    mh, mw = max(4, H // 10), max(4, W // 10)
    bm[:mh, :] = True
    bm[-mh:, :] = True
    bm[:, :mw] = True
    bm[:, -mw:] = True

    A_border = np.column_stack([np.ones(np.sum(bm)), xn[bm], yn[bm]])
    Y_border = fr[bm]
    coef, _, _, _ = np.linalg.lstsq(A_border, Y_border, rcond=None)
    pred_b = A_border @ coef
    resid = np.linalg.norm(Y_border - pred_b, axis=1)
    inliers = resid <= np.percentile(resid, 75.0)
    if np.sum(inliers) >= 12:
        coef, _, _, _ = np.linalg.lstsq(A_border[inliers], Y_border[inliers], rcond=None)

    return (
        coef[0][None, None, :]
        + coef[1][None, None, :] * xn[..., None]
        + coef[2][None, None, :] * yn[..., None]
    )


def _biological_shape_fit(comp: np.ndarray, creature_type: str) -> Tuple[float, float, float]:
    """Scores how well a candidate blob matches the expected biological silhouette (rejecting
    vertical standing humans/divers, flat banners, or chaotic foam!) + returns (fit, aspect, symmetry)."""
    ys, xs = np.nonzero(comp)
    area = float(len(xs))
    if area < 24:
        return 0.0, 1.0, 0.0

    w = float(np.max(xs) - np.min(xs) + 1)
    h = float(np.max(ys) - np.min(ys) + 1)
    aspect = w / max(h, 1.0)
    fill_ratio = area / max(w * h, 1.0)  # solidity proxy

    # Measure bilateral symmetry around the blob's horizontal center
    sub = comp[int(np.min(ys)):int(np.max(ys)) + 1, int(np.min(xs)):int(np.max(xs)) + 1]
    sym_lr = float(np.sum(sub & sub[:, ::-1])) / max(area, 1.0)
    sym_tb = float(np.sum(sub & sub[::-1, :])) / max(area, 1.0)
    sym = max(sym_lr, sym_tb)

    if creature_type == "manta_ray":
        # Manta rays have broad winged diamond silhouettes (aspect 0.8..3.4, moderate fill 0.30..0.75, high symmetry!)
        asp_fit = math.exp(-((math.log(max(aspect, 0.25)) - math.log(1.65)) ** 2) / 0.90)
        fill_fit = 1.0 if 0.22 <= fill_ratio <= 0.78 else 0.45
        fit = (0.45 * asp_fit + 0.35 * sym + 0.20 * fill_fit)
    elif creature_type == "jellyfish":
        asp_fit = math.exp(-((math.log(max(aspect, 0.25)) - math.log(0.85)) ** 2) / 0.85)
        fit = (0.40 * asp_fit + 0.45 * sym_lr + 0.15 * min(1.0, fill_ratio * 1.6))
    else:
        # Flying fish / fish: elongated streamlined silhouette (aspect 1.2..4.5)
        asp_fit = math.exp(-((math.log(max(aspect, 0.25)) - math.log(2.3)) ** 2) / 1.0)
        fit = (0.50 * asp_fit + 0.30 * sym + 0.20 * (1.0 if 0.20 <= fill_ratio <= 0.76 else 0.5))

    return float(max(0.05, min(1.0, fit))), float(aspect), float(sym)


def _track_primary_subject_in_shot(
    shot_frames: List[np.ndarray],
    creature_type: str,
    seg_mode: str = "auto",
    sensitivity: float = 0.50,
) -> Dict[str, Any]:
    """Within a single continuous shot (no cuts!), tracks ONE consistent biological subject,
    separating multiple animals and rejecting unrelated elements (divers, reefs, text)."""
    T = len(shot_frames)
    H, W, _ = shot_frames[0].shape
    cx0, cy0 = W * 0.5, H * 0.5
    sens = max(0.10, min(0.90, float(sensitivity)))
    base_pct = 93.0 - sens * 18.0

    masks: List[np.ndarray] = []
    centers: List[Tuple[float, float]] = []
    areas: List[float] = []
    fits: List[float] = []
    aspects: List[float] = []
    syms: List[float] = []
    multi_animals_seen = 0

    prev_center = np.array([cx0, cy0], dtype=np.float32)
    prev_area = float(H * W) * 0.06
    has_track = False

    for t in range(T):
        fr = shot_frames[t]
        water_plane = _fit_water_plane(fr)
        diff_vec = fr - water_plane

        luma = fr[:, :, 0] * 0.299 + fr[:, :, 1] * 0.587 + fr[:, :, 2] * 0.114
        w_luma = water_plane[:, :, 0] * 0.299 + water_plane[:, :, 1] * 0.587 + water_plane[:, :, 2] * 0.114
        chroma_dist = np.linalg.norm(diff_vec, axis=2)

        fr_n = fr / (np.linalg.norm(fr, axis=2, keepdims=True) + 8.0)
        wp_n = water_plane / (np.linalg.norm(water_plane, axis=2, keepdims=True) + 8.0)
        hue_dist = np.linalg.norm(fr_n - wp_n, axis=2) * 160.0

        if seg_mode == "dark":
            dark_gate = (luma < (w_luma + 6.0)).astype(np.float32)
            score = (np.maximum(0.0, w_luma - luma) * 1.25 + hue_dist * 0.35) * dark_gate
        elif seg_mode == "bright":
            bright_gate = (luma > (w_luma - 6.0)).astype(np.float32)
            score = (np.maximum(0.0, luma - w_luma) * 1.25 + hue_dist * 0.35) * bright_gate
        else:
            score = chroma_dist * 0.62 + hue_dist * 0.72 + np.abs(luma - w_luma) * 0.30

        p = np.pad(score, 1, mode="edge")
        score = (
            p[:-2, :-2] + p[:-2, 1:-1] + p[:-2, 2:]
            + p[1:-1, :-2] + p[1:-1, 1:-1] * 2.0 + p[1:-1, 2:]
            + p[2:, :-2] + p[2:, 1:-1] + p[2:, 2:]
        ) / 10.0

        thr = max(float(np.percentile(score, base_pct)), float(np.median(score) + np.std(score) * (1.35 - sens * 0.65)))
        raw_mask = _morph_clean((score >= thr).astype(np.uint8), erode_passes=1, dilate_passes=1)

        labels, num_comp = _label_connected_components(raw_mask)
        if num_comp == 0:
            masks.append(np.zeros((H, W), dtype=np.uint8))
            continue

        valid_candidates = []
        for cid in range(1, num_comp + 1):
            comp = labels == cid
            area = int(np.sum(comp))
            area_frac = area / float(H * W)
            if area < 30 or area_frac > 0.50:
                continue

            cys, cxs = np.nonzero(comp)
            cx, cy = float(np.mean(cxs)), float(np.mean(cys))
            border_touch = (
                int(np.sum(comp[0, :])) + int(np.sum(comp[-1, :]))
                + int(np.sum(comp[:, 0])) + int(np.sum(comp[:, -1]))
            )
            border_pen = max(0.10, 1.0 - (border_touch / float(max(W + H, 1))) * 5.0)
            bio_fit, aspect, sym = _biological_shape_fit(comp, creature_type)

            ref = prev_center if has_track else np.array([cx0, cy0], dtype=np.float32)
            dist_norm = math.hypot((cx - ref[0]) / W, (cy - ref[1]) / H)
            # Strong temporal lock prevents jumping to a second animal in the same frame!
            track_bonus = math.exp(-dist_norm * dist_norm * (12.0 if has_track else 3.0))
            size_consistency = math.exp(-abs(math.log(max(area, 1.0) / max(prev_area, 1.0))) * 0.85) if has_track else 1.0

            mean_sal = float(np.mean(score[comp]))
            rank = (area ** 0.62) * mean_sal * border_pen * (0.35 + 0.65 * bio_fit) * (0.20 + 0.80 * track_bonus) * (0.45 + 0.55 * size_consistency)
            valid_candidates.append((rank, cid, cx, cy, float(area), bio_fit, aspect, sym))

        if len(valid_candidates) >= 2:
            multi_animals_seen += 1

        if valid_candidates:
            valid_candidates.sort(key=lambda x: x[0], reverse=True)
            _, cid, cx, cy, area, bio_fit, aspect, sym = valid_candidates[0]
            chosen = _morph_clean((labels == cid).astype(np.uint8), erode_passes=0, dilate_passes=1)
            masks.append(chosen)
            centers.append((cx, cy))
            areas.append(area)
            fits.append(bio_fit)
            aspects.append(aspect)
            syms.append(sym)
            prev_center = np.array([cx, cy], dtype=np.float32)
            prev_area = 0.7 * prev_area + 0.3 * area if has_track else area
            has_track = True
        else:
            masks.append(np.zeros((H, W), dtype=np.uint8))

    coverage = len(areas) / max(T, 1)
    # Tracking stability: low frame-to-frame centroid jump = clean subject lock!
    if len(centers) >= 2:
        jumps = [math.hypot((centers[i][0] - centers[i - 1][0]) / W, (centers[i][1] - centers[i - 1][1]) / H) for i in range(1, len(centers))]
        stability = max(0.0, 1.0 - float(np.median(jumps)) * 7.5)
    else:
        stability = 0.0

    mean_fit = float(np.mean(fits)) if fits else 0.0
    mean_aspect = float(np.median(aspects)) if aspects else 1.0
    mean_sym = float(np.median(syms)) if syms else 0.0

    # Quality score [0..1] combines tracking stability, coverage, and biological silhouette fit!
    quality = max(0.0, min(1.0, coverage * 0.35 + stability * 0.35 + mean_fit * 0.30))

    # Classify camera view angle from silhouette geometry & symmetry!
    if creature_type == "jellyfish":
        view_angle = "side_xy" if mean_aspect < 1.35 else "top_xz"
    elif mean_sym >= 0.68 and 0.78 <= mean_aspect <= 1.85:
        view_angle = "top_xz"
    elif mean_aspect > 2.05 and mean_sym < 0.76:
        view_angle = "side_xy"
    elif mean_sym >= 0.72 and mean_aspect > 1.85:
        view_angle = "front_yz"
    else:
        view_angle = "oblique_3d"

    return {
        "masks": masks,
        "quality": round(quality, 3),
        "viewAngle": view_angle,
        "coverage": round(coverage, 3),
        "stability": round(stability, 3),
        "bioFit": round(mean_fit, 3),
        "multiSubjectFrames": multi_animals_seen,
    }


def _extract_ordered_contour(mask: np.ndarray, num_samples: int = 80) -> np.ndarray:
    ys, xs = np.nonzero(mask)
    if len(xs) < 20:
        ang = np.linspace(0, math.tau, num_samples, endpoint=False)
        return np.column_stack([np.cos(ang) * 0.5, np.sin(ang) * 0.5])

    pad = np.pad(mask, 1, mode="constant", constant_values=0)
    start_idx = int(np.lexsort((xs, ys))[0])
    sy, sx = int(ys[start_idx]) + 1, int(xs[start_idx]) + 1

    dirs = [(0, -1), (-1, -1), (-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1)]
    boundary = [(sx, sy)]
    cy, cx = sy, sx
    back_dir = 0
    max_steps = min(4000, int(len(xs)) * 4 + 64)

    for _ in range(max_steps):
        found = False
        for k in range(8):
            d = (back_dir + k) % 8
            ny, nx = cy + dirs[d][0], cx + dirs[d][1]
            if pad[ny, nx]:
                cy, cx = ny, nx
                back_dir = (d + 5) % 8
                found = True
                break
        if not found:
            break
        if cy == sy and cx == sx and len(boundary) > 8:
            break
        boundary.append((cx, cy))

    if len(boundary) < 12:
        pts = np.column_stack([xs.astype(np.float64), -ys.astype(np.float64)])
        pts -= np.mean(pts, axis=0)
        mr = float(np.max(np.linalg.norm(pts, axis=1))) or 1.0
        idxs = np.linspace(0, len(pts) - 1, num_samples).astype(int)
        return pts[idxs] / mr

    b = np.array(boundary, dtype=np.float64)
    pts = np.column_stack([b[:, 0] - np.mean(b[:, 0]), -(b[:, 1] - np.mean(b[:, 1]))])
    closed = np.vstack([pts, pts[0:1]])
    seg_lens = np.linalg.norm(np.diff(closed, axis=0), axis=1)
    cum = np.concatenate([[0.0], np.cumsum(seg_lens)])
    total = float(cum[-1]) or 1.0
    target_s = np.linspace(0.0, total, num_samples, endpoint=False)
    arr = np.column_stack([np.interp(target_s, cum, closed[:, 0]), np.interp(target_s, cum, closed[:, 1])])
    for _ in range(2):
        arr = 0.20 * np.roll(arr, -1, axis=0) + 0.60 * arr + 0.20 * np.roll(arr, 1, axis=0)
    max_r = float(np.max(np.linalg.norm(arr, axis=1))) or 1.0
    return arr / max_r


def _encode_thumb_b64(frame: np.ndarray, mask: np.ndarray, max_dim: int = 180) -> str:
    fr_u8 = np.clip(frame, 0, 255).astype(np.uint8).copy()
    pad = np.pad(mask, 1, mode="constant")
    edge = (mask == 1) & (
        (pad[:-2, 1:-1] == 0) | (pad[2:, 1:-1] == 0) | (pad[1:-1, :-2] == 0) | (pad[1:-1, 2:] == 0)
    )
    fr_u8[edge] = np.array([120, 232, 255], dtype=np.uint8)
    pil = Image.fromarray(fr_u8)
    pil.thumbnail((max_dim, max_dim))
    buf = io.BytesIO()
    pil.save(buf, format="JPEG", quality=70)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def _extract_shot_observation(
    shot_frames: List[np.ndarray],
    track: Dict[str, Any],
    source_url: str,
    shot_idx: int,
    t_start_sec: float,
    t_end_sec: float,
    num_harmonics: int,
    spine_count: int,
) -> Dict[str, Any]:
    """Extracts a complete self-contained Fourier + silhouette observation from ONE clean continuous shot."""
    masks = track["masks"]
    T = len(masks)
    H, W = masks[0].shape
    S = max(6, min(16, int(spine_count)))

    spine_y_st = np.zeros((S, T), dtype=np.float64)
    wing_amp_st = np.zeros((S, T), dtype=np.float64)
    width_profile = np.zeros(S, dtype=np.float64)
    heave_t = np.zeros(T, dtype=np.float64)
    valid_t = 0

    for t in range(T):
        ys, xs = np.nonzero(masks[t])
        if len(xs) < 20:
            continue
        valid_t += 1
        x_min, x_max = float(np.min(xs)), float(np.max(xs))
        y_min, y_max = float(np.min(ys)), float(np.max(ys))
        span_x = max(x_max - x_min, 8.0)
        span_y = max(y_max - y_min, 8.0)
        cy = float(np.mean(ys))
        heave_t[t] = -(cy - H * 0.5) / (H * 0.45)

        edges = np.linspace(x_min, x_max, S + 1)
        for i in range(S):
            sel = (xs >= edges[i]) & (xs <= edges[i + 1])
            if np.any(sel):
                ys_slice = ys[sel]
                mid_y = float(np.mean(ys_slice))
                half_h = 0.5 * float(np.max(ys_slice) - np.min(ys_slice))
                spine_y_st[i, t] = -(mid_y - cy) / (span_x * 0.5)
                wing_amp_st[i, t] = half_h / (span_x * 0.5)
                width_profile[i] += half_h / (span_y * 0.5)

    width_profile = width_profile / max(valid_t, 1)
    if np.max(width_profile) > 1e-4:
        width_profile = width_profile / np.max(width_profile)
    else:
        width_profile = np.sin(np.linspace(0.1, math.pi - 0.1, S))

    areas = [int(np.sum(m)) for m in masks]
    best_idx = int(np.argmax(areas))
    contour = _extract_ordered_contour(masks[best_idx], num_samples=80)
    epicycles = _compute_complex_epicycles(contour, num_terms=max(8, min(24, num_harmonics + 6)))

    wing_osc = (wing_amp_st - np.mean(wing_amp_st, axis=1, keepdims=True)) * 1.45
    wing_dc, wing_terms = _compute_2d_wave_harmonics(wing_osc, num_terms=num_harmonics)

    spine_osc = (spine_y_st - np.mean(spine_y_st, axis=1, keepdims=True)) * 1.10
    spine_dc, spine_terms = _compute_2d_wave_harmonics(spine_osc, num_terms=max(4, num_harmonics // 2))

    heave_osc = (heave_t - np.mean(heave_t)) * 0.35
    heave_dc, heave_terms = _compute_real_harmonics(heave_osc, num_terms=4)

    # Store contiguous sequential frames (up to 72 sequential frames = 3 full seconds @ 24fps!)
    # NEVER random sparse frames jumping across scenes!
    seq_end = min(T, 72)
    preview_frames = [_encode_thumb_b64(shot_frames[idx], masks[idx], max_dim=190) for idx in range(seq_end)]
    thumb = _encode_thumb_b64(shot_frames[best_idx], masks[best_idx], max_dim=140)

    obs_id = hashlib.sha1(f"{source_url}|{shot_idx}|{t_start_sec:.2f}|{t_end_sec:.2f}".encode("utf-8")).hexdigest()[:10]
    return {
        "id": obs_id,
        "enabled": track["quality"] >= 0.42,
        "source": source_url,
        "shotIndex": shot_idx,
        "timeRange": [round(t_start_sec, 1), round(t_end_sec, 1)],
        "framesCount": T,
        "viewAngle": track["viewAngle"],
        "quality": track["quality"],
        "stability": track["stability"],
        "bioFit": track["bioFit"],
        "multiSubjectFrames": track["multiSubjectFrames"],
        "thumbnail": thumb,
        "previewFrames": preview_frames,
        "widthProfile": [round(float(x), 4) for x in width_profile],
        "epicycles": epicycles,
        "wingY": {"dc": wing_dc, "terms": wing_terms},
        "spineX": {"dc": spine_dc, "terms": spine_terms},
        "heaveY": {"dc": heave_dc, "terms": heave_terms},
    }


# ============================================================================
# 3) MULTI-ANGLE & MULTI-VIDEO 3D MOTION FUSION ENGINE!
# ============================================================================
# View-angle affinity weights: each camera angle contributes most strongly to the 3D axes it directly observes!
ANGLE_WEIGHTS = {
    "top_xz":     {"wingY": 0.45, "spineX": 1.00, "heaveY": 0.25, "contour": 1.00, "width": 1.00},
    "side_xy":    {"wingY": 1.00, "spineX": 0.45, "heaveY": 1.00, "contour": 0.55, "width": 0.50},
    "front_yz":   {"wingY": 1.00, "spineX": 0.35, "heaveY": 0.80, "contour": 0.65, "width": 0.85},
    "oblique_3d": {"wingY": 0.80, "spineX": 0.75, "heaveY": 0.70, "contour": 0.80, "width": 0.75},
}


def fuse_observations_into_rig(rig: Dict[str, Any], num_harmonics: int = 12, spine_count: int = 10) -> Dict[str, Any]:
    """Fuses all enabled multi-angle observations (across cuts AND multiple videos!) into a single
    unified, phase-aligned 3D Bio-Fourier equation set + Argonaut 3D skeleton."""
    obs_list = [o for o in rig.get("observations", []) if o.get("enabled", True)]
    if not obs_list:
        rig.setdefault("stats", {})["shotsFused"] = 0
        return rig

    S_grid, T_grid = 16, 32
    wing_acc = np.zeros((S_grid, T_grid), dtype=np.float64)
    wing_w = 0.0
    spine_acc = np.zeros((S_grid, T_grid), dtype=np.float64)
    spine_w = 0.0
    heave_acc = np.zeros(T_grid, dtype=np.float64)
    heave_w = 0.0

    S_nodes = max(6, min(16, int(spine_count)))
    width_acc = np.zeros(S_nodes, dtype=np.float64)
    width_w = 0.0

    # Pick highest-weighted contour epicycles (preferring top_xz / oblique_3d!)
    best_contour_score = -1.0
    best_epicycles = rig.get("epicycles", [])
    merged_previews: List[str] = []

    # Pick the highest-quality enabled observation's TRUE sequential preview frames (never mix chopped frames from different shots!)
    best_obs_for_preview = max(obs_list, key=lambda o: float(o.get("quality", 0.0)))
    merged_previews = list(best_obs_for_preview.get("previewFrames", []))

    for o in obs_list:
        q = max(0.15, float(o.get("quality", 0.5)))
        dur_bonus = min(1.8, max(0.5, float(o.get("framesCount", 24)) / 48.0))
        aw = ANGLE_WEIGHTS.get(o.get("viewAngle", "oblique_3d"), ANGLE_WEIGHTS["oblique_3d"])

        w_wing = q * dur_bonus * aw["wingY"]
        g_wing = _align_temporal_phase(_eval_2d_grid(o["wingY"], S_grid, T_grid))
        wing_acc += g_wing * w_wing
        wing_w += w_wing

        w_spine = q * dur_bonus * aw["spineX"]
        g_spine = _align_temporal_phase(_eval_2d_grid(o["spineX"], S_grid, T_grid))
        spine_acc += g_spine * w_spine
        spine_w += w_spine

        w_heave = q * dur_bonus * aw["heaveY"]
        t_axis = np.linspace(0.0, 1.0, T_grid, endpoint=False)
        h_sig = np.full(T_grid, float(o["heaveY"].get("dc", 0.0)), dtype=np.float64)
        for term in o["heaveY"].get("terms", []):
            h_sig += float(term["amp"]) * np.cos(math.tau * term["k"] * t_axis + float(term["phase"]))
        heave_acc += h_sig * w_heave
        heave_w += w_heave

        w_width = q * aw["width"]
        wp = np.array(o.get("widthProfile", [0.5] * S_nodes), dtype=np.float64)
        wp_resamp = np.interp(np.linspace(0, 1, S_nodes), np.linspace(0, 1, len(wp)), wp)
        width_acc += wp_resamp * w_width
        width_w += w_width

        c_score = q * aw["contour"]
        if c_score > best_contour_score and o.get("epicycles"):
            best_contour_score = c_score
            best_epicycles = o["epicycles"]

    wing_fused = wing_acc / max(wing_w, 1e-5)
    spine_fused = spine_acc / max(spine_w, 1e-5)
    heave_fused = heave_acc / max(heave_w, 1e-5)
    width_fused = width_acc / max(width_w, 1e-5)
    if np.max(width_fused) > 1e-4:
        width_fused /= np.max(width_fused)

    wing_dc, wing_terms = _compute_2d_wave_harmonics(wing_fused, num_terms=num_harmonics)
    spine_dc, spine_terms = _compute_2d_wave_harmonics(spine_fused, num_terms=max(4, num_harmonics // 2))
    heave_dc, heave_terms = _compute_real_harmonics(heave_fused, num_terms=4)

    creature_type = rig.get("creatureType", "manta_ray")
    spine_nodes = []
    seg_len = 2.6 / max(S_nodes - 1, 1)
    for i in range(S_nodes):
        s_frac = i / max(S_nodes - 1, 1)
        w_n = float(width_fused[i])
        if creature_type == "manta_ray":
            span = max(0.03, w_n * 1.48 * math.sin(min(1.0, s_frac * 1.35) * math.pi))
            rad = max(0.02, 0.36 * math.sin(min(1.0, s_frac * 1.4) * math.pi))
            thick = rad * 0.62
        elif creature_type == "jellyfish":
            span = max(0.08, w_n * 0.78)
            rad = span * 0.92
            thick = rad
        else:
            span = max(0.04, w_n * 1.15)
            rad = max(0.04, 0.22 * math.sin(max(0.08, s_frac) * math.pi))
            thick = rad * 0.95
        spine_nodes.append({
            "s": round(s_frac, 4),
            "len": 0.0 if i == 0 else round(seg_len, 4),
            "radius": round(rad, 4),
            "thickness": round(thick, 4),
            "wingSpan": round(span, 4),
        })

    rig["epicycles"] = best_epicycles
    rig["spine"]["nodes"] = spine_nodes
    rig["fourierXYZ"] = {
        "wingY": {"dc": wing_dc, "terms": wing_terms},
        "heaveY": {"dc": heave_dc, "terms": heave_terms},
        "spineX": {"dc": spine_dc, "terms": spine_terms},
        "chordZ": {"dc": 0.0, "terms": [{"ks": 1, "kt": -1, "amp": 0.045, "phase": 1.57}]},
    }
    rig["sourcePreviewFrames"] = merged_previews
    angles_seen = sorted(list({o["viewAngle"] for o in obs_list}))
    rig["stats"] = {
        "vertexBudget": S_nodes * 11,
        "harmonicsCount": len(wing_terms) + len(spine_terms) + len(best_epicycles),
        "framesAnalyzed": sum(int(o.get("framesCount", 0)) for o in obs_list),
        "shotsFused": len(obs_list),
        "shotsTotal": len(rig.get("observations", [])),
        "anglesCovered": angles_seen,
    }
    return rig


def analyze_video_to_bio_fourier(
    url_or_path: str,
    name: str = "extracted_creature",
    creature_type: str = "manta_ray",
    symmetry: str = "bilateral",
    start_sec: float = 0.0,
    duration_sec: float = 5.0,
    num_harmonics: int = 12,
    spine_count: int = 10,
    seg_mode: str = "auto",
    sensitivity: float = 0.50,
    append_to_rig: bool = False,
    fps: float = 24.0,
    view_angle_override: Optional[str] = None,
) -> Dict[str, Any]:
    """True sequential 24 FPS extraction -> Shot-Cut Detector -> Biological Tracker -> Multi-Angle 3D Fusion!"""
    video_path = _fetch_video_clip(url_or_path, start_sec, duration_sec, fps=fps)
    frames, actual_fps = _decode_frames(video_path, max_frames=int(round(max(1.0, min(duration_sec, 30.0)) * fps)) + 12)

    shots = _detect_continuous_shots(frames, min_shot_len=8)
    if not shots:
        raise RuntimeError("Nenhuma cena contínua com conteúdo válido foi detectada nesse trecho.")

    new_obs: List[Dict[str, Any]] = []
    sec_per_frame = 1.0 / max(actual_fps, 1.0)

    for idx, (s0, s1) in enumerate(shots):
        shot_frames = frames[s0:s1]
        track = _track_primary_subject_in_shot(
            shot_frames, creature_type=creature_type, seg_mode=seg_mode, sensitivity=sensitivity
        )
        if view_angle_override in ANGLE_WEIGHTS:
            track["viewAngle"] = view_angle_override
        obs = _extract_shot_observation(
            shot_frames=shot_frames,
            track=track,
            source_url=url_or_path,
            shot_idx=idx + 1,
            t_start_sec=start_sec + s0 * sec_per_frame,
            t_end_sec=start_sec + s1 * sec_per_frame,
            num_harmonics=num_harmonics,
            spine_count=spine_count,
        )
        obs["fps"] = round(actual_fps, 1)
        new_obs.append(obs)

    # Ensure at least the highest-quality shot is enabled if all scored slightly below 0.42
    if new_obs and not any(o["enabled"] for o in new_obs):
        best_o = max(new_obs, key=lambda o: o["quality"])
        best_o["enabled"] = True

    if append_to_rig:
        try:
            rig = load_rig(name)
        except FileNotFoundError:
            rig = None
    else:
        rig = None

    if rig is None:
        skin_url = "/skins/fish_skin.png" if creature_type == "flying_fish" else "/skins/garden_skin.png"
        skin_rect = (
            [0.0, 0.0, 1.0, 1.0] if creature_type == "flying_fish"
            else ([0.0, 0.5, 0.5, 1.0] if creature_type == "jellyfish" else [0.5, 0.75, 1.0, 1.0])
        )
        rig = {
            "name": name,
            "displayName": name.replace("_", " ").title(),
            "creatureType": creature_type,
            "symmetry": symmetry,
            "source": url_or_path,
            "cycleSpeedHz": 0.42 if creature_type == "manta_ray" else (0.50 if creature_type == "jellyfish" else 1.25),
            "skinUrl": skin_url,
            "skinUvRect": skin_rect,
            "epicycles": [],
            "spine": {
                "nodes": [],
                "maxYawRad": 0.36,
                "maxPitchRad": 0.28,
                "lateralWaveAmp": 0.14 if creature_type != "manta_ray" else 0.06,
                "lateralWaveFreq": 1.4,
            },
            "fourierXYZ": {},
            "observations": [],
            "stats": {},
            "sourcePreviewFrames": [],
        }

    # Append deduplicated observations by id
    existing_ids = {o["id"] for o in rig.get("observations", [])}
    for o in new_obs:
        if o["id"] not in existing_ids:
            rig["observations"].append(o)
            existing_ids.add(o["id"])

    rig = fuse_observations_into_rig(rig, num_harmonics=num_harmonics, spine_count=spine_count)
    save_rig(rig)
    return rig


def toggle_rig_observation(name: str, obs_id: str, enabled: bool) -> Dict[str, Any]:
    rig = load_rig(name)
    found = False
    for o in rig.get("observations", []):
        if o["id"] == obs_id:
            o["enabled"] = bool(enabled)
            found = True
            break
    if not found:
        raise ValueError(f"Observação '{obs_id}' não encontrada em '{name}'.")
    spine_n = len(rig.get("spine", {}).get("nodes", [])) or 10
    rig = fuse_observations_into_rig(rig, num_harmonics=12, spine_count=spine_n)
    save_rig(rig)
    return rig


def merge_rigs(target_name: str, source_names: List[str]) -> Dict[str, Any]:
    """Merges motion observations from multiple rigs (different videos/angles) into one unified 3D rig."""
    base = load_rig(target_name)
    existing_ids = {o["id"] for o in base.get("observations", [])}
    for sname in source_names:
        src = load_rig(sname)
        for o in src.get("observations", []):
            if o["id"] not in existing_ids:
                base["observations"].append(o)
                existing_ids.add(o["id"])
    spine_n = len(base.get("spine", {}).get("nodes", [])) or 10
    base = fuse_observations_into_rig(base, num_harmonics=12, spine_count=spine_n)
    save_rig(base)
    return base


def export_rig_to_game(name: str, slot: str = "manta_ray") -> Dict[str, Any]:
    rig = load_rig(name)
    compact = {k: v for k, v in rig.items() if k not in ("sourcePreviewFrames", "observations")}
    safe_slot = "".join(c for c in slot if c.isalnum() or c in ("_", "-")) or "manta_ray"
    out_path = RIGS_DIR / f"active_{safe_slot}.json"
    out_path.write_text(json.dumps(compact, indent=2, ensure_ascii=False), encoding="utf-8")
    return {
        "exportedPath": str(out_path),
        "slot": safe_slot,
        "sizeBytes": out_path.stat().st_size,
        "harmonicsCount": compact.get("stats", {}).get("harmonicsCount", 0),
        "shotsFused": compact.get("stats", {}).get("shotsFused", 0),
    }
