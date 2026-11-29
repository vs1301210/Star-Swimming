"""Generates high-resolution smooth, naturalistic Exocoetidae flying fish skin (256x256 RGBA)
+ matching articulated rig (assets/fish_rig.json).
Zero pixel-art or cartoon outlines — smooth metallic cobalt-to-silver-to-pearl gradients,
delicate iridescent scale shimmer, realistic glossy eye, and translucent finely-veined gliding wings!
"""
import json
import math
import os
import numpy as np
from PIL import Image

OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets")
os.makedirs(OUT_DIR, exist_ok=True)

# 256x256 smooth naturalistic atlas (2x crispness with LINEAR mipmap filtering!)
W, H = 256, 256
arr = np.zeros((H, W, 4), dtype=np.float32)

def lerp3(a, b, t):
    t = np.clip(t, 0.0, 1.0)
    return a * (1.0 - t) + b * t

# Smooth naturalistic oceanic flying fish palette (no cartoon saturation)
COBALT_DEEP  = np.array([16, 46, 102], dtype=np.float32)
COBALT_MID   = np.array([36, 92, 152], dtype=np.float32)
STEEL_BLUE   = np.array([86, 146, 188], dtype=np.float32)
SILVER_SHEEN = np.array([186, 206, 220], dtype=np.float32)
PEARL_BELLY  = np.array([224, 232, 238], dtype=np.float32)
WING_ROOT    = np.array([56, 98, 138], dtype=np.float32)
WING_MEMBR   = np.array([124, 166, 198], dtype=np.float32)
WING_EDGE    = np.array([196, 218, 234], dtype=np.float32)
TAIL_DARK    = np.array([34, 62, 104], dtype=np.float32)

def paint_box_uv(u, v, uw, uh, ud, kind="body", is_head=False):
    faces = [
        ("right",  u,              v + ud, ud, uh),
        ("front",  u + ud,         v + ud, uw, uh),
        ("left",   u + ud + uw,    v + ud, ud, uh),
        ("back",   u + 2*ud + uw,  v + ud, uw, uh),
        ("top",    u + ud,         v,      uw, ud),
        ("bottom", u + ud + uw,    v,      uw, ud),
    ]
    for face_name, rx, ry, rw, rh in faces:
        if rw <= 0 or rh <= 0:
            continue
        yy, xx = np.mgrid[0:rh, 0:rw].astype(np.float32)
        fu = (xx + 0.5) / rw
        fv = (yy + 0.5) / rh

        # Subtle organic iridescent scale sheen (smooth sine harmonics, never blocky pixels)
        shimmer = 0.5 + 0.5 * np.sin(xx * 0.55 + np.sin(yy * 0.45) * 1.4) * np.cos(yy * 0.65)
        patch = np.zeros((rh, rw, 4), dtype=np.float32)

        if kind == "body":
            if face_name == "top":
                c = lerp3(COBALT_DEEP, COBALT_MID, 0.35 + 0.35 * np.sin(fu * math.pi) + 0.15 * shimmer)[..., None] if False else None
                t = np.clip(0.25 + 0.45 * np.sin(fu * math.pi) + 0.16 * shimmer, 0.0, 1.0)[..., None]
                rgb = lerp3(COBALT_DEEP, COBALT_MID, t)
            elif face_name == "bottom":
                t = np.clip(0.35 + 0.35 * shimmer, 0.0, 1.0)[..., None]
                rgb = lerp3(SILVER_SHEEN, PEARL_BELLY, t)
            else:
                # Smooth natural dorsal-to-ventral countershading (Exocoetidae!)
                t1 = np.clip(fv / 0.38, 0.0, 1.0)[..., None]
                t2 = np.clip((fv - 0.38) / 0.32, 0.0, 1.0)[..., None]
                t3 = np.clip((fv - 0.70) / 0.30, 0.0, 1.0)[..., None]
                rgb = np.where(
                    fv[..., None] < 0.38,
                    lerp3(COBALT_DEEP, STEEL_BLUE, t1),
                    np.where(
                        fv[..., None] < 0.70,
                        lerp3(STEEL_BLUE, SILVER_SHEEN, t2),
                        lerp3(SILVER_SHEEN, PEARL_BELLY, t3),
                    )
                )
                # Subtle silvery lateral band & smooth scale glint
                lat = np.exp(-((fv - 0.44) / 0.08) ** 2)[..., None]
                rgb = lerp3(rgb, np.array([214, 230, 244], dtype=np.float32), lat * (0.28 + 0.16 * shimmer[..., None]))

                # Realistic large glossy eye on head sides
                if is_head and face_name in ("right", "left"):
                    ex = 0.36 if face_name == "right" else 0.64
                    ey = 0.44
                    ed = np.hypot((fu - ex) * 1.15, (fv - ey) * 1.15)
                    iris_mask = np.clip((0.28 - ed) / 0.05, 0.0, 1.0)[..., None]
                    pupil_mask = np.clip((0.17 - ed) / 0.04, 0.0, 1.0)[..., None]
                    glint = np.exp(-((fu - (ex - 0.06)) ** 2 + (fv - (ey - 0.07)) ** 2) / (0.045 ** 2))[..., None]
                    rgb = lerp3(rgb, np.array([182, 198, 212], dtype=np.float32), iris_mask * 0.90)
                    rgb = lerp3(rgb, np.array([8, 14, 24], dtype=np.float32), pupil_mask * 0.96)
                    rgb = lerp3(rgb, np.array([245, 250, 255], dtype=np.float32), np.clip(glint, 0.0, 1.0) * 0.92)
            patch[..., :3] = rgb
            patch[..., 3] = 255.0

        elif kind in ("wing", "pelvic"):
            span = fu
            chord = fv
            # Delicate fan-like translucent fin rays (continuous smooth sine waves)
            ray_angle = chord * 14.0 - span * 3.8
            rays = np.power(0.5 + 0.5 * np.sin(ray_angle * math.pi), 4.0)[..., None]
            t = np.clip(span * 0.8 + chord * 0.25, 0.0, 1.0)[..., None]
            rgb = lerp3(WING_ROOT, WING_MEMBR, t)
            rgb = lerp3(rgb, WING_EDGE, rays * 0.42 + np.clip((chord - 0.78) / 0.22, 0.0, 1.0)[..., None] * 0.38)
            # Soft leading-edge spine + gentle translucent membrane alpha
            alpha = 165.0 + 60.0 * rays[..., 0] + 28.0 * np.exp(-((chord - 0.08) / 0.12) ** 2)
            alpha *= np.clip(1.12 - 0.25 * span - 0.15 * chord, 0.45, 1.0)
            patch[..., :3] = rgb
            patch[..., 3] = np.clip(alpha, 90.0, 248.0)

        elif kind in ("tail", "dorsal"):
            rays = np.power(0.5 + 0.5 * np.sin((fu * 10.0 + fv * 6.0) * math.pi), 3.0)[..., None]
            rgb = lerp3(TAIL_DARK, STEEL_BLUE, np.clip(fu * 0.75 + fv * 0.25, 0.0, 1.0)[..., None])
            rgb = lerp3(rgb, SILVER_SHEEN, rays * 0.35)
            patch[..., :3] = rgb
            patch[..., 3] = np.clip(195.0 + 45.0 * rays[..., 0], 140.0, 248.0)

        arr[ry:ry+rh, rx:rx+rw] = patch

# Scale UV boxes by 2x to fill 256x256 smoothly!
def s(x): return x * 2

paint_box_uv(s(0),  s(0),  s(6), s(5), s(6),  kind="body", is_head=True)    # Head
paint_box_uv(s(0),  s(14), s(7), s(6), s(11), kind="body")                  # Torso front
paint_box_uv(s(0),  s(34), s(6), s(5), s(9),  kind="body")                  # Torso mid
paint_box_uv(s(0),  s(52), s(4), s(4), s(8),  kind="body")                  # Torso back
paint_box_uv(s(0),  s(68), s(3), s(3), s(6),  kind="body")                  # Tail peduncle
paint_box_uv(s(44), s(0),  s(18), s(1), s(11), kind="wing")                 # Pectoral inner wing
paint_box_uv(s(44), s(18), s(20), s(1), s(9),  kind="wing")                 # Pectoral outer wing
paint_box_uv(s(44), s(34), s(10), s(1), s(6),  kind="pelvic")               # Pelvic gliding wing
paint_box_uv(s(44), s(48), s(1),  s(9), s(7),  kind="tail")                 # Upper tail lobe
paint_box_uv(s(44), s(68), s(1),  s(12), s(9), kind="tail")                 # Lower tail lobe (longer!)
paint_box_uv(s(76), s(48), s(1),  s(4), s(6),  kind="dorsal")               # Rear dorsal fin

skin_path = os.path.join(OUT_DIR, "fish_skin.png")
Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGBA").save(skin_path)

rig = {
    "name": "Exocoetidae Flying Fish (Naturalistic Smooth)",
    "textureWidth": W,
    "textureHeight": H,
    "scale": 0.062,
    "parts": [
        {
            "name": "torso_front", "parent": None, "pivot": [0, 0, 0],
            "boxes": [{"size": [5.4, 5.2, 11.0], "offset": [0, 0, 1.2], "uv": [s(0), s(14)], "uvSize": [s(7), s(6), s(11)], "layer": "base"}]
        },
        {
            "name": "head", "parent": "torso_front", "pivot": [0, 0.15, 6.6],
            "boxes": [
                {"size": [4.8, 4.4, 5.6], "offset": [0, -0.05, 2.5], "uv": [s(0), s(0)], "uvSize": [s(6), s(5), s(6)], "layer": "base"},
                {"size": [3.6, 2.8, 2.4], "offset": [0, -0.30, 5.6], "uv": [s(0), s(0)], "uvSize": [s(6), s(5), s(6)], "layer": "base"}
            ]
        },
        {
            "name": "torso_mid", "parent": "torso_front", "pivot": [0, 0.0, -4.2],
            "boxes": [{"size": [4.4, 4.4, 8.8], "offset": [0, 0, -4.1], "uv": [s(0), s(34)], "uvSize": [s(6), s(5), s(9)], "layer": "base"}]
        },
        {
            "name": "torso_back", "parent": "torso_mid", "pivot": [0, 0.0, -8.3],
            "boxes": [
                {"size": [3.2, 3.3, 7.6], "offset": [0, 0, -3.5], "uv": [s(0), s(52)], "uvSize": [s(4), s(4), s(8)], "layer": "base"},
                {"size": [0.35, 3.2, 5.6], "offset": [0, 2.6, -2.5], "rot": [-0.30, 0, 0], "uv": [s(76), s(48)], "uvSize": [s(1), s(4), s(6)], "layer": "overlay"}
            ]
        },
        {
            "name": "tail_base", "parent": "torso_back", "pivot": [0, 0, -7.1],
            "boxes": [{"size": [2.0, 2.2, 5.6], "offset": [0, 0, -2.6], "uv": [s(0), s(68)], "uvSize": [s(3), s(3), s(6)], "layer": "base"}]
        },
        {
            "name": "tail_fin", "parent": "tail_base", "pivot": [0, 0, -5.2],
            "boxes": [
                {"size": [0.32, 8.0, 5.6], "offset": [0, 3.6, -3.2], "rot": [-0.58, 0, 0], "uv": [s(44), s(48)], "uvSize": [s(1), s(9), s(7)], "layer": "overlay"},
                {"size": [0.32, 11.4, 6.8], "offset": [0, -5.0, -4.0], "rot": [0.54, 0, 0], "uv": [s(44), s(68)], "uvSize": [s(1), s(12), s(9)], "layer": "overlay"}
            ]
        },
        {
            "name": "wing_left_inner", "parent": "torso_front", "pivot": [2.5, 1.35, 4.4],
            "boxes": [{"size": [19.0, 0.34, 10.6], "offset": [9.4, 0, -3.2], "rot": [-0.05, 0.24, 0.10], "uv": [s(44), s(0)], "uvSize": [s(18), s(1), s(11)], "layer": "overlay"}]
        },
        {
            "name": "wing_left_outer", "parent": "wing_left_inner", "pivot": [18.4, 0.0, -2.6],
            "boxes": [{"size": [19.5, 0.28, 7.6], "offset": [9.4, 0, -1.6], "rot": [-0.04, 0.28, 0.08], "uv": [s(44), s(18)], "uvSize": [s(20), s(1), s(9)], "layer": "overlay"}]
        },
        {
            "name": "wing_right_inner", "parent": "torso_front", "pivot": [-2.5, 1.35, 4.4],
            "boxes": [{"size": [19.0, 0.34, 10.6], "offset": [-9.4, 0, -3.2], "rot": [-0.05, -0.24, -0.10], "uv": [s(44), s(0)], "uvSize": [s(18), s(1), s(11)], "layer": "overlay"}]
        },
        {
            "name": "wing_right_outer", "parent": "wing_right_inner", "pivot": [-18.4, 0.0, -2.6],
            "boxes": [{"size": [19.5, 0.28, 7.6], "offset": [-9.4, 0, -1.6], "rot": [-0.04, -0.28, -0.08], "uv": [s(44), s(18)], "uvSize": [s(20), s(1), s(9)], "layer": "overlay"}]
        },
        {
            "name": "pelvic_left", "parent": "torso_mid", "pivot": [1.8, -1.5, -3.2],
            "boxes": [{"size": [10.6, 0.28, 5.6], "offset": [5.2, 0, -1.8], "rot": [-0.03, 0.28, -0.06], "uv": [s(44), s(34)], "uvSize": [s(10), s(1), s(6)], "layer": "overlay"}]
        },
        {
            "name": "pelvic_right", "parent": "torso_mid", "pivot": [-1.8, -1.5, -3.2],
            "boxes": [{"size": [10.6, 0.28, 5.6], "offset": [-5.2, 0, -1.8], "rot": [-0.03, -0.28, 0.06], "uv": [s(44), s(34)], "uvSize": [s(10), s(1), s(6)], "layer": "overlay"}]
        }
    ]
}

rig_path = os.path.join(OUT_DIR, "fish_rig.json")
with open(rig_path, "w", encoding="utf-8") as f:
    json.dump(rig, f, indent=2)

print(f"Generated smooth naturalistic {skin_path} ({W}x{H}) and {rig_path}")
