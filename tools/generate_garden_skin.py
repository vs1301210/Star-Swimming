"""Generates high-resolution 512x512 smooth, painterly, naturalistic underwater flora & fauna atlas
(assets/garden_skin.png) — ZERO pixel-art, ZERO cartoon outlines!
Rendered with LINEAR_MIPMAP_LINEAR filtering + continuous shader motion & Y-axis billboarding!

512x512 Atlas Layout (clean 256x256 / 128x128 high-res painterly quadrants):
  [x: 0..256,   y: 0..256]:   Kelp Frond (organic translucent sea-kelp leaf with soft glowing veins)
  [x: 256..512, y: 0..256]:   Oasis Coral & Sea Anemone (soft volumetric marine coral cluster)
  [x: 0..256,   y: 256..512]: Bioluminescent Abyssal Jellyfish (delicate translucent dome + silky trailing filaments)
  [x: 256..512, y: 256..384]:
      - [x: 256..384, y: 256..384]: Schooling Fish Species A (Deep Oceanic Blue-Silver Lanternfish)
      - [x: 384..512, y: 256..384]: Schooling Fish Species B (Warm Coral-Amber Reef Anthias)
  [x: 256..512, y: 384..512]: Spotted Abyssal Manta Ray (256x128 smooth oceanic manta dorsal hide)
"""
import math
import os
import numpy as np
from PIL import Image

OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets")
os.makedirs(OUT_DIR, exist_ok=True)

W, H = 512, 512
canvas = np.zeros((H, W, 4), dtype=np.float32)

def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)

def lerp3(a, b, t):
    t = np.clip(t, 0.0, 1.0)[..., None]
    return a * (1.0 - t) + b * t

# ============================================================================
# 1) KELP FROND [x: 0..256, y: 0..256] — Silky translucent marine kelp leaf
# ============================================================================
yy, xx = np.mgrid[0:256, 0:256].astype(np.float32)
fu = (xx + 0.5) / 256.0
fv = (yy + 0.5) / 256.0  # 0 tip -> 1 root

stem_x = 0.5 + 0.075 * np.sin(fv * 7.2) * (1.0 - fv * 0.55)
dx = np.abs(fu - stem_x)
# Organic undulating kelp leaf profile with natural ruffled edges
ruffle = 0.78 + 0.22 * np.sin(fv * 24.0 + 0.6 * np.sin(fv * 9.0))
leaf_w = (0.04 + 0.24 * np.sin(np.power(fv, 0.85) * math.pi * 0.94)) * ruffle
edge_alpha = smoothstep(leaf_w + 0.020, leaf_w - 0.025, dx) * smoothstep(0.0, 0.05, fv) * smoothstep(1.0, 0.96, fv)

# Delicate branching veins + translucent chlorophyll glow
vein = np.power(0.5 + 0.5 * np.sin((fv * 18.0 - dx * 22.0) * math.pi), 6.0)
midrib = np.exp(-((dx / 0.022) ** 2))
tip_glow = smoothstep(0.45, 0.02, fv)

c_deep = np.array([12, 46, 54], dtype=np.float32)
c_mid  = np.array([28, 118, 112], dtype=np.float32)
c_tip  = np.array([76, 184, 168], dtype=np.float32)
c_vein = np.array([128, 224, 206], dtype=np.float32)

kelp_rgb = lerp3(c_tip, c_deep, np.power(fv, 0.85))
kelp_rgb = lerp3(kelp_rgb, c_mid, 0.45 * (1.0 - dx / np.maximum(leaf_w, 0.02)))
kelp_rgb = lerp3(kelp_rgb, c_vein, np.clip(vein * 0.35 + midrib * 0.55 + tip_glow * 0.25, 0.0, 1.0))

# Soft feathered translucent edge (zero dark cartoon outline!)
kelp_a = edge_alpha * (190.0 + 60.0 * midrib)
canvas[0:256, 0:256, :3] = kelp_rgb
canvas[0:256, 0:256, 3]  = np.clip(kelp_a, 0.0, 255.0)

# ============================================================================
# 2) OASIS CORAL & SEA ANEMONE [x: 256..512, y: 0..256] — Painterly marine reef
# ============================================================================
fu = (xx + 0.5) / 256.0
fv = (yy + 0.5) / 256.0  # 0 top polyps -> 1 sandy rock base
dx_c = fu - 0.5

coral_rgb = np.zeros((256, 256, 3), dtype=np.float32)
coral_a = np.zeros((256, 256), dtype=np.float32)

# Soft organic reef base mound at bottom
base_d = np.hypot(dx_c / 0.36, (fv - 0.92) / 0.14)
base_mask = smoothstep(1.05, 0.65, base_d)
rock_tex = 0.5 + 0.5 * np.sin(fu * 38.0 + np.cos(fv * 44.0) * 1.8)
rock_col = lerp3(np.array([26, 40, 54], dtype=np.float32), np.array([56, 74, 88], dtype=np.float32), rock_tex)
coral_rgb = rock_col
coral_a = base_mask * 235.0

# 11 organic curved branching anemone stalks with soft glowing translucent tips
branches = [
    (-0.34, 0.34, 0.030, 0.0),
    (-0.26, 0.22, 0.034, 1.1),
    (-0.18, 0.14, 0.036, 2.3),
    (-0.10, 0.10, 0.038, 0.7),
    (-0.03, 0.08, 0.040, 1.9),
    ( 0.04, 0.09, 0.038, 3.1),
    ( 0.12, 0.13, 0.036, 0.4),
    ( 0.20, 0.20, 0.034, 2.0),
    ( 0.28, 0.28, 0.032, 1.3),
    ( 0.35, 0.38, 0.028, 2.8),
    (-0.01, 0.18, 0.034, 4.1),
]
c_stalk_base = np.array([54, 42, 78], dtype=np.float32)
c_stalk_mid  = np.array([164, 72, 114], dtype=np.float32)
c_polyp_tip  = np.array([232, 168, 178], dtype=np.float32)

for bx_top, top_y, thick, ph in branches:
    t_b = np.clip((fv - top_y) / (0.90 - top_y), 0.0, 1.0)
    curve_x = bx_top * (1.0 - np.power(t_b, 1.35) * 0.78) + 0.022 * np.sin(t_b * 5.2 + ph)
    dist = np.abs(dx_c - curve_x)
    w_stalk = thick * (0.68 + 0.55 * t_b)
    # Rounded glowing bulb at the tip of each stalk
    tip_d = np.hypot((dx_c - curve_x) / (thick * 1.18), (fv - top_y) / (thick * 1.35))
    stalk_m = smoothstep(w_stalk + 0.012, w_stalk - 0.012, dist) * smoothstep(top_y - 0.01, top_y + 0.03, fv) * smoothstep(0.95, 0.84, fv)
    bulb_m = smoothstep(1.15, 0.35, tip_d)
    m = np.clip(np.maximum(stalk_m, bulb_m), 0.0, 1.0)

    # Volumetric cylindrical shading across stalk width
    shade = np.clip(1.0 - (dist / np.maximum(w_stalk, 0.005)) * 0.55, 0.35, 1.0)
    col = lerp3(c_stalk_mid, c_stalk_base, np.power(t_b, 0.9))
    col = lerp3(col, c_polyp_tip, np.clip(bulb_m * 0.95 + smoothstep(0.28, 0.0, t_b) * 0.55, 0.0, 1.0))
    col = col * shade[..., None]

    # Soft alpha-over blend
    a_new = m * 238.0
    w_blend = (a_new / 255.0)[..., None]
    coral_rgb = coral_rgb * (1.0 - w_blend) + col * w_blend
    coral_a = np.maximum(coral_a, a_new)

canvas[0:256, 256:512, :3] = coral_rgb
canvas[0:256, 256:512, 3]  = np.clip(coral_a, 0.0, 255.0)

# ============================================================================
# 3) 3D SCULPTED BIOLUMINESCENT JELLYFISH SKIN [x: 0..256, y: 256..512]
#    Top half [y: 256..384]: Dome bell UV (u = azimuth, v = apex->rim)
#    Bottom half [y: 384..512]: 3D Tentacle ribbon UV (v = root->tip with glowing beads!)
# ============================================================================
jy, jx = np.mgrid[0:128, 0:256].astype(np.float32)
ju = (jx + 0.5) / 256.0
jv = (jy + 0.5) / 128.0  # 0 dome apex -> 1 scalloped bell rim

rib = np.power(0.5 + 0.5 * np.cos(ju * 16.0 * math.pi), 5.0)
ring_band = np.exp(-((jv - 0.88) / 0.08) ** 2)
apex_org = np.exp(-((jv - 0.16) / 0.16) ** 2)
speck = np.power(0.5 + 0.5 * np.sin(ju * 42.0 * math.pi) * np.cos(jv * 26.0 * math.pi), 8.0)

jb_deep = np.array([46, 78, 168], dtype=np.float32)
jb_mid  = np.array([112, 168, 238], dtype=np.float32)
jb_glow = np.array([178, 242, 255], dtype=np.float32)
jb_core = np.array([218, 138, 242], dtype=np.float32)

bell_rgb = lerp3(jb_deep, jb_mid, np.clip(jv * 0.85, 0.0, 1.0))
bell_rgb = lerp3(bell_rgb, jb_core, np.clip(apex_org * 0.78 + speck * 0.25, 0.0, 1.0))
bell_rgb = lerp3(bell_rgb, jb_glow, np.clip(rib * 0.55 + ring_band * 0.85, 0.0, 1.0))
bell_a = np.clip(95.0 + 115.0 * np.power(jv, 1.4) + 55.0 * rib + 65.0 * ring_band + 45.0 * apex_org, 75.0, 245.0)

canvas[256:384, 0:256, :3] = bell_rgb
canvas[256:384, 0:256, 3]  = bell_a

# Bottom half [y: 384..512]: Glowing beaded tentacles
ty, tx = np.mgrid[0:128, 0:256].astype(np.float32)
tu = (tx + 0.5) / 256.0
tv = (ty + 0.5) / 128.0  # 0 root -> 1 delicate tip
core_line = np.exp(-(((tu - 0.5) / 0.26) ** 2))
beads = np.power(0.5 + 0.5 * np.sin(tv * 28.0 * math.pi), 6.0) * core_line
tent_rgb = lerp3(np.array([176, 118, 236], dtype=np.float32), np.array([144, 244, 255], dtype=np.float32), np.clip(beads * 0.85 + (1.0 - tv) * 0.25, 0.0, 1.0))
tent_a = np.clip(core_line * (185.0 * (1.0 - tv * 0.72) + 65.0 * beads), 0.0, 240.0)

canvas[384:512, 0:256, :3] = tent_rgb
canvas[384:512, 0:256, 3]  = tent_a

# ============================================================================
# 4) SCHOOLING FISH SPECIES A & B [x: 256..512, y: 256..384] — Smooth natural fish
# ============================================================================
def paint_smooth_school_fish(ox, oy, top_col, mid_col, stripe_col, belly_col):
    sy, sx = np.mgrid[0:128, 0:128].astype(np.float32)
    u = (sx + 0.5) / 128.0  # 0 nose -> 1 tail
    v = (sy + 0.5) / 128.0  # 0 dorsal -> 1 belly
    dy = np.abs(v - 0.5)

    body_h = 0.36 * np.sin(np.power(np.clip(u / 0.74, 0.0, 1.0), 0.65) * math.pi)
    body_m = smoothstep(body_h + 0.025, body_h - 0.02, dy) * smoothstep(0.76, 0.68, u)

    # Smooth forked tail fin
    ft = np.clip((u - 0.68) / 0.32, 0.0, 1.0)
    tail_outer = 0.06 + ft * 0.34
    tail_inner = ft * 0.13
    tail_m = smoothstep(tail_outer + 0.025, tail_outer - 0.015, dy) * smoothstep(tail_inner - 0.015, tail_inner + 0.025, dy) * smoothstep(0.66, 0.72, u)

    mask = np.clip(np.maximum(body_m, tail_m * 0.82), 0.0, 1.0)
    t1 = np.clip(v / 0.50, 0.0, 1.0)
    t2 = np.clip((v - 0.50) / 0.50, 0.0, 1.0)
    rgb = np.where(v[..., None] < 0.50, lerp3(top_col, mid_col, t1), lerp3(mid_col, belly_col, t2))
    stripe = np.exp(-((v - 0.48) / 0.075) ** 2) * smoothstep(0.75, 0.15, u)
    rgb = lerp3(rgb, stripe_col, stripe * 0.68)

    # Soft glossy eye
    ed = np.hypot(u - 0.18, v - 0.43)
    rgb = lerp3(rgb, np.array([16, 24, 38], dtype=np.float32), smoothstep(0.068, 0.042, ed))
    rgb = lerp3(rgb, np.array([232, 244, 252], dtype=np.float32), smoothstep(0.028, 0.010, np.hypot(u - 0.168, v - 0.415)))

    canvas[oy:oy+128, ox:ox+128, :3] = rgb
    canvas[oy:oy+128, ox:ox+128, 3]  = np.clip(mask * 255.0, 0.0, 255.0)

paint_smooth_school_fish(
    256, 256,
    np.array([22, 56, 118], dtype=np.float32),
    np.array([62, 134, 186], dtype=np.float32),
    np.array([142, 224, 242], dtype=np.float32),
    np.array([204, 224, 236], dtype=np.float32),
)
paint_smooth_school_fish(
    384, 256,
    np.array([154, 62, 88], dtype=np.float32),
    np.array([204, 126, 82], dtype=np.float32),
    np.array([236, 198, 136], dtype=np.float32),
    np.array([228, 212, 198], dtype=np.float32),
)

# ============================================================================
# 5) BIOLUMINESCENT ABYSSAL MANTA RAY [x: 256..512, y: 384..512] — Rich Pandora oceanic manta
# ============================================================================
my, mx = np.mgrid[0:128, 0:256].astype(np.float32)
mu = (mx + 0.5) / 256.0
mv = (my + 0.5) / 128.0
au = np.abs(mu - 0.5) * 2.0

m_dark   = np.array([12, 26, 56], dtype=np.float32)
m_mid    = np.array([28, 64, 114], dtype=np.float32)
m_chev   = np.array([112, 214, 238], dtype=np.float32)
m_spine  = np.array([156, 236, 255], dtype=np.float32)
m_violet = np.array([142, 108, 224], dtype=np.float32)

m_rgb = lerp3(m_dark, m_mid, (1.0 - au) * 0.70 + (1.0 - mv) * 0.25)
# Signature oceanic manta sweeping shoulder chevrons
chev = np.exp(-((mv - (0.14 + au * 0.44)) / 0.065) ** 2) * smoothstep(0.08, 0.20, au) * smoothstep(0.68, 0.45, au)
m_rgb = lerp3(m_rgb, m_chev, chev * 0.82)
# Delicate bioluminescent spine nodes running down the back
spine = np.exp(-((au / 0.055) ** 2)) * (0.45 + 0.55 * np.power(0.5 + 0.5 * np.sin(mv * 22.0), 4.0)) * smoothstep(0.92, 0.15, mv)
m_rgb = lerp3(m_rgb, m_spine, spine * 0.68)
# Trailing-edge subtle cyan/violet wing-rim luminescence
wing_edge = smoothstep(0.62, 0.96, mv) * smoothstep(0.12, 0.45, au)
m_rgb = lerp3(m_rgb, m_violet, wing_edge * 0.52)
# Organic constellation spots across the outer wings (Pandora style!)
spot1 = np.power(0.5 + 0.5 * np.sin(mx * 0.28 + np.cos(my * 0.36) * 2.2) * np.cos(my * 0.34 - mx * 0.18), 9.0)
spot2 = np.power(0.5 + 0.5 * np.sin(mx * 0.17 - my * 0.21) * np.cos(my * 0.23 + mx * 0.14), 10.0)
spots = np.clip(spot1 + spot2 * 0.8, 0.0, 1.0) * smoothstep(0.18, 0.48, au) * smoothstep(0.88, 0.40, mv)
m_rgb = lerp3(m_rgb, m_spine, spots * 0.85)

canvas[384:512, 256:512, :3] = m_rgb
canvas[384:512, 256:512, 3]  = 255.0

out_path = os.path.join(OUT_DIR, "garden_skin.png")
Image.fromarray(np.clip(canvas, 0, 255).astype(np.uint8), "RGBA").save(out_path)
print(f"Generated smooth painterly naturalistic {out_path} ({W}x{H})")
