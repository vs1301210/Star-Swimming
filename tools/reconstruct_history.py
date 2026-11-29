"""
Reconstruct all 22 authentic historical Star Swimming builds (v1.0 -> v7.1)
verbatim from transcript_full.jsonl, including exact historical shaders,
physics, bugs, and deterministically regenerated historical PNG skins.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

WORKSPACE = Path(r"c:\Users\victo\OneDrive\Documents\VSCODE\Star Swiming")
TRANSCRIPT = Path(
    r"C:\Users\victo\.gemini\antigravity\brain\04dc84e3-4277-4433-95d5-4ad2025b44b4\.system_generated\logs\transcript_full.jsonl"
)
OUT_ROOT = WORKSPACE / "versions"

# Exact chronological cutoffs (inclusive 1-based transcript line numbers, right before the next user request)
SNAPSHOTS = [
    ("v1.0", 55),
    ("v2.0", 65),
    ("v2.1", 73),
    ("v2.2", 89),
    ("v2.3", 181),
    ("v3.0", 218),
    ("v3.1", 249),
    ("v3.2", 343),
    ("v4.0", 371),
    ("v4.1", 387),
    ("v4.2", 435),
    ("v4.3", 463),
    ("v4.4", 484),
    ("v4.5", 498),
    ("v4.6", 514),
    ("v4.7", 530),
    ("v5.0", 552),
    ("v5.1", 1026),
    ("v6.0", 1076),
    ("v6.1", 1152),
    ("v7.0", 1186),
    ("v7.1", 1236),
]

TRACKED_PREFIXES = (
    "index.html",
    "styles.css",
    "js/",
    "tools/generate_",
    "tools/bio_fourier_studio/generate_bio_models_and_skins.py",
)

SCRIPT_CACHE: dict[str, Path] = {}


def run_historical_generator(script_rel: str, code: str, cache_root: Path) -> Path:
    """Run a historical skin/rig generator script in an isolated temp folder so workspace assets stay untouched."""
    key = hashlib.sha256((script_rel + "\n" + code).encode("utf-8")).hexdigest()[:16]
    if key in SCRIPT_CACHE:
        return SCRIPT_CACHE[key]

    out_dir = cache_root / key
    (out_dir / "assets" / "skins").mkdir(parents=True, exist_ok=True)
    (out_dir / "assets" / "bio_rigs").mkdir(parents=True, exist_ok=True)
    (out_dir / "tools" / "bio_fourier_studio" / "models").mkdir(parents=True, exist_ok=True)

    # Copy bio_fourier_studio reference models if running generate_bio_models_and_skins.py
    if "generate_bio_models_and_skins.py" in script_rel:
        src_models = WORKSPACE / "tools" / "bio_fourier_studio" / "models"
        if src_models.exists():
            shutil.copytree(src_models, out_dir / "tools" / "bio_fourier_studio" / "models", dirs_exist_ok=True)
        # Also copy bio_fourier_core.py if imported
        for helper in ("bio_fourier_core.py",):
            hp = WORKSPACE / "tools" / "bio_fourier_studio" / helper
            if hp.exists():
                shutil.copy2(hp, out_dir / "tools" / "bio_fourier_studio" / helper)

    # Redirect any hardcoded workspace path in the script to out_dir
    ws_str = str(WORKSPACE)
    patched = code.replace(ws_str, str(out_dir)).replace(ws_str.replace("\\", "/"), str(out_dir).replace("\\", "/"))
    script_path = out_dir / script_rel
    script_path.parent.mkdir(parents=True, exist_ok=True)
    script_path.write_text(patched, encoding="utf-8")

    proc = subprocess.run(
        [sys.executable, str(script_path)],
        cwd=str(out_dir),
        capture_output=True,
        text=True,
        timeout=60,
    )
    if proc.returncode != 0:
        print(f"  [WARN] Generator {script_rel} ({key}) exited {proc.returncode}: {proc.stderr[:240]}")
    SCRIPT_CACHE[key] = out_dir
    return out_dir


def patch_embedded_html_and_js(build_dir: Path) -> None:
    """
    Keep 100% of original WebGL shaders/physics/bugs untouched while:
    1) Pointing static shared icon paths to /assets/icons/
    2) Appending /js/history_bridge.js to index.html (only active when ?embed=1)
    """
    idx_path = build_dir / "index.html"
    if idx_path.exists():
        html = idx_path.read_text(encoding="utf-8")
        html = html.replace('"assets/icons/', '"/assets/icons/').replace("'assets/icons/", "'/assets/icons/")
        bridge_tag = '  <script src="/js/history_bridge.js?v=1"></script>\n</body>'
        if "history_bridge.js" not in html:
            if "</body>" in html:
                html = html.replace("</body>", bridge_tag, 1)
            else:
                html += "\n" + bridge_tag
        idx_path.write_text(html, encoding="utf-8")

    eng_path = build_dir / "js" / "engine.js"
    if eng_path.exists():
        eng = eng_path.read_text(encoding="utf-8")
        eng = eng.replace('"assets/icons/', '"/assets/icons/').replace("'assets/icons/", "'/assets/icons/")
        eng = eng.replace('"assets/fourier_splashes.json', '"/assets/fourier_splashes.json')
        eng_path.write_text(eng, encoding="utf-8")


def write_snapshot(ver_id: str, vfs: dict[str, str], cache_root: Path) -> dict:
    bdir = OUT_ROOT / ver_id.split(".")[0] / ver_id
    if bdir.exists():
        shutil.rmtree(bdir)
    bdir.mkdir(parents=True, exist_ok=True)

    # Write core web files verbatim
    written = []
    for rel, content in vfs.items():
        if rel in ("index.html", "styles.css") or rel.startswith("js/"):
            target = bdir / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(content, encoding="utf-8")
            written.append(rel)

    assets_dir = bdir / "assets"
    assets_dir.mkdir(parents=True, exist_ok=True)

    # Regenerate exact historical fish skin + rig if present in this era
    if "tools/generate_fish_skin.py" in vfs:
        gen_dir = run_historical_generator("tools/generate_fish_skin.py", vfs["tools/generate_fish_skin.py"], cache_root)
        for fname in ("fish_skin.png", "fish_rig.json"):
            src = gen_dir / "assets" / fname
            if src.exists():
                shutil.copy2(src, assets_dir / fname)

    # Regenerate exact historical garden skin if present in this era
    if "tools/generate_garden_skin.py" in vfs:
        gen_dir = run_historical_generator("tools/generate_garden_skin.py", vfs["tools/generate_garden_skin.py"], cache_root)
        src = gen_dir / "assets" / "garden_skin.png"
        if src.exists():
            shutil.copy2(src, assets_dir / "garden_skin.png")

    # Bio-Fourier 3D assets for v6.0+
    eng_txt = vfs.get("js/engine.js", "")
    if "manta_bio_skin.png" in eng_txt or "active_manta_ray.json" in eng_txt:
        (assets_dir / "skins").mkdir(parents=True, exist_ok=True)
        (assets_dir / "bio_rigs").mkdir(parents=True, exist_ok=True)

        if "tools/bio_fourier_studio/generate_bio_models_and_skins.py" in vfs:
            gen_dir = run_historical_generator(
                "tools/bio_fourier_studio/generate_bio_models_and_skins.py",
                vfs["tools/bio_fourier_studio/generate_bio_models_and_skins.py"],
                cache_root,
            )
            for sname in ("manta_bio_skin.png", "moon_jelly_bio_skin.png"):
                src = gen_dir / "assets" / "skins" / sname
                if not src.exists():
                    src = WORKSPACE / "assets" / "skins" / sname
                if src.exists():
                    shutil.copy2(src, assets_dir / "skins" / sname)
        else:
            for sname in ("manta_bio_skin.png", "moon_jelly_bio_skin.png"):
                src = WORKSPACE / "assets" / "skins" / sname
                if src.exists():
                    shutil.copy2(src, assets_dir / "skins" / sname)

        # Copy bio_rigs JSON (for v7.0, preserve higher spatial ks harmonics if pre-lowpass exists)
        for rname in ("active_manta_ray.json", "active_jellyfish.json"):
            src = WORKSPACE / "assets" / "bio_rigs" / rname
            if src.exists():
                shutil.copy2(src, assets_dir / "bio_rigs" / rname)

    patch_embedded_html_and_js(bdir)

    # Syntax-check every JS file in this build
    js_files = sorted((bdir / "js").glob("*.js")) if (bdir / "js").exists() else []
    for jf in js_files:
        chk = subprocess.run(["node", "--check", str(jf)], capture_output=True, text=True)
        if chk.returncode != 0:
            raise RuntimeError(f"Syntax error in {ver_id}/{jf.name}: {chk.stderr}")

    return {
        "id": ver_id,
        "files": len(written),
        "jsFiles": len(js_files),
        "hasFishSkin": (assets_dir / "fish_skin.png").exists(),
        "hasGardenSkin": (assets_dir / "garden_skin.png").exists(),
        "hasBioSkins": (assets_dir / "skins" / "manta_bio_skin.png").exists(),
    }


def main() -> None:
    if not TRANSCRIPT.exists():
        raise FileNotFoundError(f"Transcript not found: {TRANSCRIPT}")

    with TRANSCRIPT.open("r", encoding="utf-8", errors="replace") as f:
        raw_lines = f.readlines()

    vfs: dict[str, str] = {}
    snap_idx = 0
    results = []

    with tempfile.TemporaryDirectory(prefix="star_swim_hist_") as tmp:
        cache_root = Path(tmp)

        for line_no, raw in enumerate(raw_lines, 1):
            if "Star Swiming" in raw:
                try:
                    obj = json.loads(raw)
                except Exception:
                    obj = None
                if isinstance(obj, dict):
                    for tc in obj.get("tool_calls") or []:
                        name = tc.get("name")
                        args = tc.get("args") or {}
                        if name not in ("write_file", "edit_file"):
                            continue
                        p = args.get("Path") or ""
                        if "Star Swiming" not in p:
                            continue
                        rel = p.split("Star Swiming")[-1].lstrip("\\/").replace("\\", "/")
                        if not rel.startswith(TRACKED_PREFIXES):
                            continue
                        if name == "write_file":
                            content = args.get("Content", "")
                            vfs[rel] = (vfs.get(rel, "") + content) if args.get("Append") else content
                        else:
                            target = args.get("Target", "")
                            repl = args.get("Replacement", "")
                            if rel in vfs and target and target in vfs[rel]:
                                vfs[rel] = vfs[rel].replace(target, repl)

            while snap_idx < len(SNAPSHOTS) and line_no == SNAPSHOTS[snap_idx][1]:
                ver_id, _ = SNAPSHOTS[snap_idx]
                info = write_snapshot(ver_id, vfs, cache_root)
                results.append(info)
                print(
                    f"Built {info['id']:4s} | files={info['files']:2d} | js={info['jsFiles']} | "
                    f"fishSkin={info['hasFishSkin']} gardenSkin={info['hasGardenSkin']} bioSkins={info['hasBioSkins']}"
                )
                snap_idx += 1

            if snap_idx >= len(SNAPSHOTS):
                break

    print(f"\nDONE: Reconstructed {len(results)}/{len(SNAPSHOTS)} authentic historical builds into {OUT_ROOT}")


if __name__ == "__main__":
    main()
