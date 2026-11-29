"""Zanzlanz-style 2D Fourier Sine-Wave Decomposer Tool (inspired by Crow Sign).
Analyzes the user's uploaded water splash reference sheet, isolates the real
photographed splash structures (twin crown splash on black + curved wave splash
on black), computes their exact 2D FFT, selects the top dominant sine-wave
harmonics (kx, ky, amp, phase), and emits ready-to-embed GLSL constants!
"""
import json
import math
import os
import numpy as np
from PIL import Image

REF_IMG = r"C:/Users/victo/.gemini/antigravity/brain/04dc84e3-4277-4433-95d5-4ad2025b44b4/.user_uploaded/media_1795722793822_80662f68.jpg"
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets")
os.makedirs(OUT_DIR, exist_ok=True)

img = Image.open(REF_IMG).convert("RGB")
W, H = img.size
print(f"Loaded reference image: {W}x{H}")

# Locate the two clean black-background splash photographs in the top row:
# 1) Top-left twin erupting splash crown on black: x in [1.5%..17%], y in [13%..29%]
# 2) Top-right-ish sweeping curved splash on black: x in [66%..83%], y in [13%..30%]
# 3) Bottom-center classic crown splash (light bg -> invert saturation/luminance): x in [50.5%..65%], y in [55%..80%]
crops = {
    "twin_plunge": (int(W * 0.018), int(H * 0.135), int(W * 0.168), int(H * 0.285), "dark_bg"),
    "curved_breach": (int(W * 0.668), int(H * 0.135), int(W * 0.830), int(H * 0.295), "dark_bg"),
    "crown_splash": (int(W * 0.506), int(H * 0.560), int(W * 0.648), int(H * 0.785), "light_bg"),
}

def extract_fourier_harmonics(crop_img, mode, num_terms=24, grid=64):
    # Resize to clean 64x64 field and compute normalized splash density [0..1]
    small = crop_img.resize((grid, grid), Image.Resampling.LANCZOS)
    arr = np.asarray(small, dtype=np.float32) / 255.0
    lum = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]

    if mode == "dark_bg":
        # Water splash is bright on pitch-black background
        field = np.clip((lum - 0.08) / 0.72, 0.0, 1.0)
    else:
        # Crown splash on checkerboard/white background: blue-tinted water stands out from white/grey
        chroma = arr[:, :, 2] - 0.5 * (arr[:, :, 0] + arr[:, :, 1])
        darkness = np.clip(1.0 - lum, 0.0, 1.0)
        field = np.clip(chroma * 2.4 + darkness * 0.85, 0.0, 1.0)

    # Smooth windowing at side/top edges so Fourier reconstruction tiles without harsh boundary wrap
    wx = np.sin(np.linspace(0, np.pi, grid)) ** 0.35
    wy = np.sin(np.linspace(0, np.pi, grid)) ** 0.25
    field = field * np.outer(wy, wx)

    # Flip vertically so v=0 is bottom (water surface) and v=1 is top (splash tips)
    field = np.flipud(field)

    # 2D FFT decomposition -> real-valued cosine series:
    # f(u, v) ~= dc + sum_k A_k * cos(2*pi*(kx*u + ky*v) + phi_k)
    fft = np.fft.fft2(field) / (grid * grid)
    dc = float(np.real(fft[0, 0]))

    candidates = []
    # Collect unique conjugate-symmetric half-plane frequencies (kx in [-8..8], ky in [-8..8])
    max_f = 9
    for ky_idx in range(-max_f, max_f + 1):
        for kx_idx in range(-max_f, max_f + 1):
            if kx_idx == 0 and ky_idx == 0:
                continue
            # Keep only half-plane to avoid double counting conjugate pairs
            if ky_idx < 0 or (ky_idx == 0 and kx_idx < 0):
                continue
            c = fft[ky_idx % grid, kx_idx % grid]
            amp = float(2.0 * np.abs(c))
            phase = float(np.angle(c))
            candidates.append((amp, kx_idx, ky_idx, phase))

    candidates.sort(key=lambda t: t[0], reverse=True)
    top = candidates[:num_terms]

    # Verify reconstruction fidelity
    u = np.linspace(0.0, 1.0, grid, endpoint=False)
    v = np.linspace(0.0, 1.0, grid, endpoint=False)
    uu, vv = np.meshgrid(u, v)
    recon = np.full((grid, grid), dc, dtype=np.float32)
    for amp, kx, ky, phi in top:
        recon += amp * np.cos(2.0 * math.pi * (kx * uu + ky * vv) + phi)

    corr = float(np.corrcoef(field.ravel(), recon.ravel())[0, 1])
    return {
        "dc": round(dc, 5),
        "correlation": round(corr, 4),
        "terms": [
            {"kx": kx, "ky": ky, "amp": round(amp, 5), "phase": round(phi, 5)}
            for amp, kx, ky, phi in top
        ]
    }

results = {}
for name, (x0, y0, x1, y1, mode) in crops.items():
    sub = img.crop((x0, y0, x1, y1))
    res = extract_fourier_harmonics(sub, mode, num_terms=24, grid=64)
    results[name] = res
    print(f"[{name}] dc={res['dc']:.4f}, correlation={res['correlation']:.4f}, top3={res['terms'][:3]}")

out_json = os.path.join(OUT_DIR, "fourier_splashes.json")
with open(out_json, "w", encoding="utf-8") as f:
    json.dump(results, f, indent=2)
print(f"Saved exact Fourier splash harmonics to {out_json}")
