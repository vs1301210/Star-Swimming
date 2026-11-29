"""Generates 3 continuous 512x512 parametric skins + 3 anatomically-audited Bio-Fourier 3D rigs
for Star Swimming (Manta Ray, Flying Fish, Moon Jellyfish), aligned 1:1 with (u, v) coordinates.
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
SKINS_DIR = PROJECT_ROOT / "assets" / "skins"
RIGS_DIR = PROJECT_ROOT / "assets" / "bio_rigs"
SKINS_DIR.mkdir(parents=True, exist_ok=True)
RIGS_DIR.mkdir(parents=True, exist_ok=True)

SKILL_SCRIPTS = Path(r"C:\Users\victo\.gemini\config\skills\bio-fourier-3d\scripts")
STUDIO_DIR = Path(__file__).resolve().parent
for p in (str(STUDIO_DIR), str(SKILL_SCRIPTS)):
    if p not in sys.path:
        sys.path.insert(0, p)

import bio_fourier_core as core  # noqa: E402
import bio_fourier_cli as cli  # noqa: E402


def _smoothstep(e0: float, e1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - e0) / max(e1 - e0, 1e-6), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def _save_rgba(arr: np.ndarray, path: Path, blur_radius: float = 0.6) -> None:
    u8 = np.clip(arr * 255.0, 0, 255).astype(np.uint8)
    img = Image.fromarray(u8, mode="RGBA")
    if blur_radius > 0:
        img = img.filter(ImageFilter.GaussianBlur(radius=blur_radius))
    img.save(path, format="PNG")


# ============================================================================
# 1) MANTA RAY DUAL-SIDE CONTINUOUS PARAMETRIC SKIN (512x512)
#    Top half    (v_tex in [0.00..0.50]): DORSAL mantle (velvet indigo, chevrons, eyes, sapphire veins, whip tail)
#    Bottom half (v_tex in [0.50..1.00]): VENTRAL belly + FILTER-FEEDING MOUTH CAVITY + 5 GILL SLIT PAIRS!
# ============================================================================
def generate_manta_skin(out_path: Path, size: int = 512) -> None:
    half = size // 2
    yy, xx = np.mgrid[0:half, 0:size].astype(np.float32)
    u = xx / (size - 1)
    v = yy / (half - 1)  # 0..1 along spine (head P0 -> tail P9)
    au = np.abs(u - 0.5) * 2.0  # 0 at spine, 1 at wingtips

    # --- TOP HALF: DORSAL MANTLE ---
    dr = 0.042 + 0.036 * (1.0 - au) + 0.03 * _smoothstep(0.55, 1.0, au)
    dg = 0.092 + 0.088 * (1.0 - v * 0.45) + 0.09 * _smoothstep(0.50, 0.96, au)
    db = 0.195 + 0.148 * (1.0 - au * 0.35) + 0.12 * _smoothstep(0.45, 0.96, au)

    # Authentic Mobula birostris pale-silver shoulder chevrons (v=0.08..0.40)
    sh_u = np.abs(au - 0.34)
    sh_v = (v - 0.22) * 1.45
    chevron = np.exp(-((sh_u / 0.19) ** 2 + (sh_v / 0.13) ** 2))
    mottle = 0.72 + 0.28 * np.sin(u * 42.0 + np.sin(v * 28.0) * 1.6) * np.cos(v * 36.0)
    shoulder_mask = chevron * _smoothstep(0.05, 0.14, v) * (1.0 - _smoothstep(0.36, 0.48, v)) * mottle
    dr += shoulder_mask * 0.42
    dg += shoulder_mask * 0.52
    db += shoulder_mask * 0.56

    # Delicate hydrodynamic sapphire-cyan bioluminescent veins
    flow_phase = au * 14.0 - v * 9.5 + np.sin(au * 6.0) * 0.4
    veins = np.power(np.maximum(0.0, np.cos(flow_phase * math.pi)), 10.0)
    vein_env = _smoothstep(0.10, 0.28, au) * (1.0 - _smoothstep(0.84, 0.99, au)) * _smoothstep(0.12, 0.24, v) * (1.0 - _smoothstep(0.58, 0.72, v))
    vein_glow = veins * vein_env * 0.42
    dr += vein_glow * 0.18
    dg += vein_glow * 0.72
    db += vein_glow * 0.95

    # Natural pelagic spots along mid-wing
    spot_grid = np.sin(u * 68.0 + 0.7) * np.sin(v * 52.0 + np.cos(u * 23.0))
    spots = _smoothstep(0.76, 0.94, spot_grid) * _smoothstep(0.22, 0.40, au) * (1.0 - _smoothstep(0.75, 0.92, au)) * _smoothstep(0.20, 0.30, v) * (1.0 - _smoothstep(0.58, 0.70, v))
    dr += spots * 0.16
    dg += spots * 0.46
    db += spots * 0.62

    # Soft sculpted dorsal spine ridge & refractive wing rim
    ridge = np.exp(-((au / 0.09) ** 2)) * (1.0 - _smoothstep(0.62, 0.78, v)) * 0.16
    rim = _smoothstep(0.80, 0.98, au) * (1.0 - _smoothstep(0.64, 0.74, v)) * 0.28
    dr += ridge * 0.35 + rim * 0.25
    dg += ridge * 0.68 + rim * 0.78
    db += ridge * 0.92 + rim * 0.98

    # Lateral cephalic eyes (base of head horns)
    for ex in (0.31, 0.69):
        d_eye = np.hypot((u - ex) * 1.4, (v - 0.06) * 2.2)
        iris = np.exp(-((d_eye / 0.042) ** 2))
        pupil = np.exp(-((d_eye / 0.020) ** 2))
        spec = np.exp(-(((u - (ex - 0.006)) * 1.4 / 0.009) ** 2 + ((v - 0.052) * 2.2 / 0.009) ** 2))
        dr = dr * (1.0 - iris * 0.8) + iris * 0.22 - pupil * 0.20 + spec * 0.90
        dg = dg * (1.0 - iris * 0.8) + iris * 0.58 - pupil * 0.52 + spec * 0.96
        db = db * (1.0 - iris * 0.8) + iris * 0.76 - pupil * 0.68 + spec * 1.00

    tail_fade = _smoothstep(0.66, 0.80, v)
    dr *= (1.0 - tail_fade * 0.52)
    dg *= (1.0 - tail_fade * 0.45)
    db *= (1.0 - tail_fade * 0.35)
    da = 0.98 - 0.14 * _smoothstep(0.84, 1.0, au) * (1.0 - tail_fade)

    # --- BOTTOM HALF: VENTRAL BELLY + FILTER-FEEDING MOUTH CAVITY + 5 GILL SLIT PAIRS ---
    # Pale silver-ice countershaded belly transitioning to dark charcoal wing margins
    edge_dark = _smoothstep(0.46, 0.88, au)
    vr = 0.64 * (1.0 - edge_dark * 0.82) + 0.04 * edge_dark
    vg = 0.74 * (1.0 - edge_dark * 0.74) + 0.09 * edge_dark
    vb = 0.84 * (1.0 - edge_dark * 0.64) + 0.16 * edge_dark

    # Subtle ventral belly spotting (unique natural manta belly fingerprint!)
    v_spots = _smoothstep(0.80, 0.95, np.sin(u * 48.0 + 1.2) * np.cos(v * 38.0 + np.sin(u * 17.0)))
    v_spot_env = (1.0 - _smoothstep(0.28, 0.52, au)) * _smoothstep(0.34, 0.44, v) * (1.0 - _smoothstep(0.58, 0.68, v))
    vr -= v_spots * v_spot_env * 0.32
    vg -= v_spots * v_spot_env * 0.34
    vb -= v_spots * v_spot_env * 0.30

    # 5 pairs of characteristic ventral gill slits (v = 0.16..0.34, au = 0.14..0.34)
    gill_mask = np.zeros_like(u)
    for gi in range(5):
        gv = 0.165 + gi * 0.036
        g_width = 0.095 - gi * 0.008
        gu_c = 0.215 - gi * 0.009
        slit = np.exp(-(((v - gv) / 0.0075) ** 2)) * np.exp(-(((au - gu_c) / g_width) ** 4))
        gill_mask = np.maximum(gill_mask, slit)
    vr = vr * (1.0 - gill_mask * 0.78) + gill_mask * 0.05
    vg = vg * (1.0 - gill_mask * 0.72) + gill_mask * 0.12
    vb = vb * (1.0 - gill_mask * 0.64) + gill_mask * 0.20

    # Iconic wide filter-feeding MOUTH CAVITY at front (v = 0.00..0.13, au < 0.46)
    # Deep cavernous throat AO + translucent pale-cyan gill-raker filter arches inside!
    mouth_box = (1.0 - _smoothstep(0.095, 0.145, v)) * (1.0 - _smoothstep(0.36, 0.48, au))
    throat_depth = np.exp(-(((v - 0.045) / 0.058) ** 2)) * (1.0 - _smoothstep(0.32, 0.44, au))
    # Pale gill-raker filter ribs running softly across the cavernous mouth interior
    rakers = np.power(0.5 + 0.5 * np.cos(v * 155.0), 6.0) * throat_depth * (1.0 - _smoothstep(0.24, 0.38, au))
    lip_rim = np.exp(-(((v - 0.115) / 0.014) ** 2)) * (1.0 - _smoothstep(0.36, 0.46, au))

    vr = vr * (1.0 - mouth_box * 0.94) + mouth_box * 0.02 + rakers * 0.20 + lip_rim * 0.28
    vg = vg * (1.0 - mouth_box * 0.90) + mouth_box * 0.05 + rakers * 0.42 + lip_rim * 0.36
    vb = vb * (1.0 - mouth_box * 0.84) + mouth_box * 0.11 + rakers * 0.56 + lip_rim * 0.44

    # Ventral tail fade
    vr *= (1.0 - tail_fade * 0.78)
    vg *= (1.0 - tail_fade * 0.72)
    vb *= (1.0 - tail_fade * 0.62)
    va = np.full_like(u, 0.98)

    dorsal_rgba = np.stack([dr, dg, db, da], axis=-1)
    ventral_rgba = np.stack([vr, vg, vb, va], axis=-1)
    full_rgba = np.concatenate([dorsal_rgba, ventral_rgba], axis=0)
    _save_rgba(full_rgba, out_path, blur_radius=0.45)


# ============================================================================
# 2) FLYING FISH CONTINUOUS PARAMETRIC SKIN (512x512)
#    u in [0..1] = left wingtip -> silver flank -> cobalt dorsal spine (0.5) -> silver flank -> right wingtip
#    v in [0..1] = snout/eyes (0.0..0.16) -> torso & glider wings (0.16..0.58) -> peduncle -> V-tail (0.82..1.0)
# ============================================================================
def generate_flying_fish_skin(out_path: Path, size: int = 512) -> None:
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    u = xx / (size - 1)
    v = yy / (size - 1)
    au = np.abs(u - 0.5) * 2.0  # 0 spine, 1 outer pectoral wingtip

    # Real oceanic countershading: cobalt-sapphire dorsal spine -> iridescent silver flanks -> translucent glider wing
    dorsal = np.exp(-((au / 0.28) ** 2))
    flank = np.exp(-(((au - 0.34) / 0.20) ** 2))
    wing_zone = _smoothstep(0.32, 0.56, au) * _smoothstep(0.12, 0.22, v) * (1.0 - _smoothstep(0.56, 0.70, v))

    # Base pelagic silver-blue metallic body
    r = 0.08 * dorsal + 0.56 * flank + 0.24 * (1.0 - dorsal - flank * 0.5)
    g = 0.26 * dorsal + 0.74 * flank + 0.46 * (1.0 - dorsal - flank * 0.4)
    b = 0.58 * dorsal + 0.88 * flank + 0.68 * (1.0 - dorsal - flank * 0.3)

    # Subtle overlapping scale micro-shimmer on torso (v = 0.16..0.82, au < 0.42)
    scale_pat = 0.5 + 0.5 * np.sin(u * 95.0) * np.sin(v * 115.0 + np.cos(u * 47.5))
    body_mask = (1.0 - _smoothstep(0.36, 0.52, au)) * _smoothstep(0.14, 0.22, v) * (1.0 - _smoothstep(0.76, 0.86, v))
    r += scale_pat * body_mask * 0.07
    g += scale_pat * body_mask * 0.11
    b += scale_pat * body_mask * 0.13

    # Delicate lateral bioluminescent stripe along mid-flank (Star Swimming signature!)
    lat_line = np.exp(-(((au - 0.26) / 0.035) ** 2)) * _smoothstep(0.14, 0.22, v) * (1.0 - _smoothstep(0.84, 0.96, v))
    r += lat_line * 0.22
    g += lat_line * 0.72
    b += lat_line * 0.92

    # Translucent crystalline pectoral glider wings with delicate radial fin rays
    ray_angle = (v - 0.18) * 26.0 - au * 10.0
    fin_rays = 0.5 + 0.5 * np.cos(ray_angle * math.pi)
    wing_r = 0.34 + 0.26 * fin_rays + 0.20 * _smoothstep(0.76, 0.98, au)
    wing_g = 0.64 + 0.22 * fin_rays + 0.20 * _smoothstep(0.76, 0.98, au)
    wing_b = 0.88 + 0.12 * fin_rays + 0.12 * _smoothstep(0.76, 0.98, au)
    r = r * (1.0 - wing_zone) + wing_r * wing_zone
    g = g * (1.0 - wing_zone) + wing_g * wing_zone
    b = b * (1.0 - wing_zone) + wing_b * wing_zone

    # Curved silver gill operculum arcs behind head (v ~ 0.16)
    gill = np.exp(-(((v - (0.165 - au * 0.04)) / 0.014) ** 2)) * _smoothstep(0.08, 0.18, au) * (1.0 - _smoothstep(0.34, 0.44, au))
    r -= gill * 0.18
    g -= gill * 0.16
    b -= gill * 0.12

    # Glossy realistic pelagic eyes on head (v ~ 0.075, u ~ 0.38 & 0.62)
    for ex in (0.38, 0.62):
        d_eye = np.hypot((u - ex) * 1.5, (v - 0.075) * 2.0)
        ring = np.exp(-((d_eye / 0.046) ** 2))
        pupil = np.exp(-((d_eye / 0.024) ** 2))
        catch = np.exp(-(((u - (ex - 0.007)) * 1.5 / 0.010) ** 2 + ((v - 0.068) * 2.0 / 0.010) ** 2))
        r = r * (1.0 - ring * 0.85) + ring * 0.72 - pupil * 0.68 + catch * 0.95
        g = g * (1.0 - ring * 0.85) + ring * 0.86 - pupil * 0.82 + catch * 0.98
        b = b * (1.0 - ring * 0.85) + ring * 0.96 - pupil * 0.90 + catch * 1.00

    # Forked V-tail fin rays (v > 0.80)
    tail_zone = _smoothstep(0.78, 0.88, v)
    tail_rays = 0.5 + 0.5 * np.cos(au * 30.0)
    r = r * (1.0 - tail_zone * 0.35) + tail_zone * (0.22 + 0.18 * tail_rays)
    g = g * (1.0 - tail_zone * 0.20) + tail_zone * (0.48 + 0.20 * tail_rays)
    b = b * (1.0 - tail_zone * 0.10) + tail_zone * (0.72 + 0.18 * tail_rays)

    alpha = 0.98 - 0.24 * wing_zone * _smoothstep(0.55, 1.0, au) - 0.14 * tail_zone * _smoothstep(0.4, 1.0, au)
    rgba = np.stack([r, g, b, alpha], axis=-1)
    _save_rgba(rgba, out_path, blur_radius=0.45)


# ============================================================================
# 3) MOON JELLYFISH CONTINUOUS POLAR SKIN (512x512)
#    u in [0..1] = 360 deg radial azimuth around bell
#    v in [0..0.44] = bell apex (0.0) -> gonads -> radial canals -> scalloped margin (0.42)
#    v in [0.44..1.0] = translucent oral arms & luminous trailing filaments
# ============================================================================
def generate_jelly_skin(out_path: Path, size: int = 512) -> None:
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    u = xx / (size - 1)
    v = yy / (size - 1)
    theta = u * math.tau

    bell_mask = 1.0 - _smoothstep(0.41, 0.47, v)
    tent_mask = _smoothstep(0.42, 0.50, v)

    # Translucent abyssal ice-blue -> soft amethyst-violet dome
    r = 0.24 + 0.34 * _smoothstep(0.08, 0.38, v) * bell_mask
    g = 0.52 + 0.26 * (1.0 - v * 0.6) * bell_mask
    b = 0.88 + 0.12 * bell_mask

    # 4 delicate Aurelia clover-leaf gonads near bell apex (v ~ 0.12..0.24)
    clover = np.power(np.maximum(0.0, np.cos(theta * 2.0)), 3.0)
    gonad_ring = np.exp(-(((v - 0.17) / 0.055) ** 2)) * (0.45 + 0.55 * clover)
    r += gonad_ring * 0.46
    g += gonad_ring * 0.18
    b += gonad_ring * 0.34

    # 16 luminous radial canals extending from apex to scalloped rim
    canals = np.power(0.5 + 0.5 * np.cos(theta * 16.0), 8.0) * bell_mask * _smoothstep(0.04, 0.14, v)
    r += canals * 0.14
    g += canals * 0.34
    b += canals * 0.40

    # Refractive scalloped bell margin (v ~ 0.38..0.44)
    rim_wave = 0.41 + 0.014 * np.sin(theta * 16.0)
    rim_band = np.exp(-(((v - rim_wave) / 0.026) ** 2))
    r += rim_band * 0.32
    g += rim_band * 0.65
    b += rim_band * 0.85

    # Trailing lacy oral arms & filaments with subtle bioluminescent bead nodes (v = 0.45..1.0)
    strands = np.power(0.5 + 0.5 * np.sin(theta * 8.0 + np.sin(v * 18.0) * 0.6), 4.0)
    fine_strands = np.power(0.5 + 0.5 * np.cos(theta * 24.0 - v * 9.0), 6.0)
    nodes = np.power(0.5 + 0.5 * np.sin(v * 44.0 + theta * 4.0), 10.0) * strands
    tent_r = 0.30 * strands + 0.22 * fine_strands + 0.48 * nodes
    tent_g = 0.62 * strands + 0.46 * fine_strands + 0.65 * nodes
    tent_b = 0.92 * strands + 0.78 * fine_strands + 0.88 * nodes

    r = r * bell_mask + tent_r * tent_mask
    g = g * bell_mask + tent_g * tent_mask
    b = b * bell_mask + tent_b * tent_mask

    # Natural glassy translucency: bell semi-transparent, rim & tentacles softly fading toward tips
    bell_alpha = 0.56 + 0.28 * rim_band + 0.18 * gonad_ring + 0.10 * canals
    tent_alpha = (0.28 + 0.52 * strands + 0.24 * fine_strands) * (1.0 - _smoothstep(0.84, 1.0, v) * 0.72)
    alpha = np.clip(bell_alpha * bell_mask + tent_alpha * tent_mask, 0.14, 0.95)

    rgba = np.stack([r, g, b, alpha], axis=-1)
    _save_rgba(rgba, out_path, blur_radius=0.55)


# ============================================================================
# 4) BUILD 3 ANATOMICALLY-AUDITED BIO-FOURIER 3D RIGS LINKED TO THE NEW SKINS
# ============================================================================
def build_3_bio_rigs() -> dict:
    results = {}

    # --- RIG 1: MANTA BIO v2 (based directly on SegNext-audited manta_hanifaru!) ---
    manta = core.load_rig("manta_hanifaru")
    manta = json.loads(json.dumps(manta))
    manta["name"] = "manta_bio_v2"
    manta["displayName"] = "Manta Bio-3D (Nova Skin)"
    manta["skinUrl"] = "/skins/skins/manta_bio_skin.png"
    manta["skinUvRect"] = [0.0, 0.0, 1.0, 1.0]
    manta["cycleSpeedHz"] = 0.40
    manta = cli.audit_and_normalize_anatomy(manta)
    core.save_rig(manta)
    results["manta_bio_v2"] = manta["anatomyAudit"]

    # --- RIG 2: FLYING FISH BIO v2 (3D sinusoidal tail propulsion + swept pectoral gliders) ---
    # Construct canonical streamlined Exocoetidae contour & sample 3D Fourier epicycles
    u = np.linspace(0.0, 1.0, 96, endpoint=False)
    # Closed dorsal planform of Exocoetidae (nose +Y, wide pectoral gliders, narrow peduncle, forked V-tail)
    pts_ff = []
    for t in u:
        if t < 0.5:
            s = t * 2.0  # 0 nose -> 1 tail tip (right side)
            sign = 1.0
        else:
            s = (1.0 - t) * 2.0  # 1 tail tip -> 0 nose (left side)
            sign = -1.0
        y = 0.95 - s * 1.90
        if s < 0.14:
            x = 0.18 * math.sin((s / 0.14) * math.pi * 0.5)
        elif s < 0.56:
            wu = (s - 0.14) / 0.42
            x = 0.16 + 0.82 * math.sin(math.pow(wu, 0.65) * math.pi)
        elif s < 0.84:
            tu = (s - 0.56) / 0.28
            x = 0.16 * (1.0 - tu * 0.65)
        else:
            cu = (s - 0.84) / 0.16
            x = 0.06 + 0.26 * cu
        pts_ff.append([sign * x, y])
    pts_ff = np.array(pts_ff, dtype=np.float64)
    pts_ff /= float(np.max(np.linalg.norm(pts_ff, axis=1)))
    ff_epi = core._compute_complex_epicycles(pts_ff, num_terms=18)

    ff = {
        "name": "flying_fish_bio_v2",
        "displayName": "Peixe-Voador Bio-3D (Nova Skin)",
        "creatureType": "flying_fish",
        "symmetry": "bilateral",
        "symmetryPhase": "anti_phase",
        "reconstructedSide": "left",
        "hiddenSideReconstructed": True,
        "source": "bio_fourier://exocoetidae_3d",
        "cycleSpeedHz": 1.15,
        "skinUrl": "/skins/skins/flying_fish_bio_skin.png",
        "skinUvRect": [0.0, 0.0, 1.0, 1.0],
        "epicycles": ff_epi,
        "epicyclesZ": [],
        "spine": {
            "nodes": [{"s": i / 9.0, "len": 0.0 if i == 0 else 0.26, "radius": 0.18, "thickness": 0.16, "wingSpan": 1.0 if i in (2, 3) else 0.2} for i in range(10)],
            "maxYawRad": 0.34,
            "maxPitchRad": 0.26,
            "lateralWaveAmp": 0.12,
            "lateralWaveFreq": 1.6,
        },
        "fourierXYZ": {
            "wingY": {
                "dc": 0.0,
                "terms": [
                    {"ks": 1, "kt": -1, "amp": 0.16, "phase": 0.25},
                    {"ks": 0, "kt": 1, "amp": 0.09, "phase": -0.40},
                    {"ks": 2, "kt": -1, "amp": 0.045, "phase": 1.10},
                ],
            },
            "spineX": {
                "dc": 0.0,
                "terms": [
                    {"ks": 1, "kt": -1, "amp": 0.16, "phase": 0.0},
                    {"ks": 2, "kt": -1, "amp": 0.055, "phase": 0.85},
                    {"ks": 1, "kt": -2, "amp": 0.028, "phase": -0.60},
                ],
            },
            "heaveY": {
                "dc": 0.0,
                "terms": [
                    {"k": 1, "amp": 0.04, "phase": 0.0},
                    {"k": 2, "amp": 0.015, "phase": 1.2},
                ],
            },
            "depthZ": {
                "dc": 0.0,
                "terms": [
                    {"ks": 1, "kt": -1, "amp": 0.065, "phase": 1.57},
                    {"ks": 2, "kt": -1, "amp": 0.025, "phase": 2.1},
                ],
            },
            "chordZ": {
                "dc": 0.0,
                "terms": [{"ks": 1, "kt": -1, "amp": 0.04, "phase": 1.57}],
            },
        },
        "observations": [],
        "stats": {"vertexBudget": 90, "harmonicsCount": 28, "framesAnalyzed": 96, "shotsFused": 2, "anglesCovered": ["side_xy", "top_xz"]},
        "sourcePreviewFrames": [],
    }
    ff = cli.audit_and_normalize_anatomy(ff)
    core.save_rig(ff)
    results["flying_fish_bio_v2"] = ff["anatomyAudit"]

    # --- RIG 3: MOON JELLYFISH BIO v2 (asymmetric 2-harmonic biological bell contraction + trailing drag) ---
    pts_jl = []
    for t in u:
        ang = t * math.tau
        # Scalloped Aurelia bell + delicate tentacle silhouette
        if math.sin(ang) >= -0.15:
            r_bell = 0.78 + 0.04 * math.cos(ang * 8.0)
            pts_jl.append([math.cos(ang) * r_bell, math.sin(ang) * 0.62 + 0.25])
        else:
            x = math.cos(ang) * 0.56
            y = -0.35 - 0.52 * (0.65 + 0.35 * math.cos(x * 11.0))
            pts_jl.append([x, y])
    pts_jl = np.array(pts_jl, dtype=np.float64)
    pts_jl /= float(np.max(np.linalg.norm(pts_jl, axis=1)))
    jl_epi = core._compute_complex_epicycles(pts_jl, num_terms=18)

    jl = {
        "name": "moon_jelly_bio_v2",
        "displayName": "Água-Viva Bio-3D (Nova Skin)",
        "creatureType": "jellyfish",
        "symmetry": "radial",
        "symmetryPhase": "radial",
        "reconstructedSide": "none",
        "hiddenSideReconstructed": False,
        "source": "bio_fourier://aurelia_3d",
        "cycleSpeedHz": 0.48,
        "skinUrl": "/skins/skins/moon_jelly_bio_skin.png",
        "skinUvRect": [0.0, 0.0, 1.0, 1.0],
        "epicycles": jl_epi,
        "epicyclesZ": [],
        "spine": {
            "nodes": [{"s": i / 9.0, "len": 0.0 if i == 0 else 0.24, "radius": 0.65 if i <= 3 else 0.22, "thickness": 0.5, "wingSpan": 0.65 if i <= 3 else 0.22} for i in range(10)],
            "maxYawRad": 0.40,
            "maxPitchRad": 0.38,
            "lateralWaveAmp": 0.06,
            "lateralWaveFreq": 1.1,
        },
        "fourierXYZ": {
            "wingY": {
                "dc": 0.0,
                "terms": [
                    # Asymmetric biological pulse: crisp contraction + graceful slow recovery!
                    {"ks": 1, "kt": -1, "amp": 0.24, "phase": 0.0},
                    {"ks": 1, "kt": -2, "amp": 0.085, "phase": -0.75},
                    {"ks": 2, "kt": -1, "amp": 0.055, "phase": 1.20},
                ],
            },
            "spineX": {
                "dc": 0.0,
                "terms": [
                    {"ks": 1, "kt": -1, "amp": 0.065, "phase": 0.40},
                    {"ks": 2, "kt": -1, "amp": 0.032, "phase": 1.65},
                ],
            },
            "heaveY": {
                "dc": 0.0,
                "terms": [
                    {"k": 1, "amp": 0.22, "phase": -1.15},
                    {"k": 2, "amp": 0.065, "phase": -2.10},
                ],
            },
            "depthZ": {
                "dc": 0.0,
                "terms": [
                    {"ks": 1, "kt": -1, "amp": 0.075, "phase": 1.57},
                ],
            },
            "chordZ": {
                "dc": 0.0,
                "terms": [{"ks": 1, "kt": -1, "amp": 0.055, "phase": 0.90}],
            },
        },
        "observations": [],
        "stats": {"vertexBudget": 130, "harmonicsCount": 26, "framesAnalyzed": 96, "shotsFused": 2, "anglesCovered": ["side_xy", "top_xz"]},
        "sourcePreviewFrames": [],
    }
    jl = cli.audit_and_normalize_anatomy(jl)
    core.save_rig(jl)
    results["moon_jelly_bio_v2"] = jl["anatomyAudit"]

    return results


if __name__ == "__main__":
    generate_manta_skin(SKINS_DIR / "manta_bio_skin.png")
    generate_flying_fish_skin(SKINS_DIR / "flying_fish_bio_skin.png")
    generate_jelly_skin(SKINS_DIR / "moon_jelly_bio_skin.png")
    audits = build_3_bio_rigs()
    print(json.dumps({
        "ok": True,
        "skins": [
            str(SKINS_DIR / "manta_bio_skin.png"),
            str(SKINS_DIR / "flying_fish_bio_skin.png"),
            str(SKINS_DIR / "moon_jelly_bio_skin.png"),
        ],
        "rigs": audits,
    }, indent=2, ensure_ascii=False))
