"""Bio-Fourier 3D Studio — Native Zero-Dependency MCP Server (stdio JSON-RPC 2.0)
Allows AI agents (Antigravity / Claude / etc.) to directly:
  - Analyze any linked video (YouTube, Vimeo, MP4, WebM, GIF) into 3D Fourier XYZ + Argonaut skeleton rigs
  - List, inspect, and update saved Bio-Fourier rigs & equations
  - Export rigs directly into Star Swimming (assets/bio_rigs/)
"""
import json
import sys
import traceback
from pathlib import Path
from typing import Any, Dict

# Ensure sibling module import works regardless of working directory
STUDIO_DIR = Path(__file__).resolve().parent
if str(STUDIO_DIR) not in sys.path:
    sys.path.insert(0, str(STUDIO_DIR))

from bio_fourier_core import (
    _check_capabilities,
    analyze_video_to_bio_fourier,
    commit_neural_observation,
    curate_scenes_with_gemini,
    ensure_presets,
    export_rig_to_game,
    list_rigs,
    load_rig,
    merge_rigs,
    save_rig,
    scan_video_storyboard,
    toggle_rig_observation,
)

SERVER_INFO = {
    "name": "bio-fourier-3d-studio",
    "version": "1.0.0",
}

TOOLS = [
    {
        "name": "bio_fourier_list_rigs",
        "description": "List all saved Bio-Fourier 3D rigs (Fourier XYZ equations + Argonaut 3D invisible skeletons) in assets/bio_rigs/.",
        "inputSchema": {"type": "object", "properties": {}, "required": []},
    },
    {
        "name": "bio_fourier_get_rig",
        "description": "Retrieve the complete Bio-Fourier 3D rig JSON (Zanzlanz epicycles, XYZ spatiotemporal Fourier harmonics, and Argonaut 3D spine nodes) by name.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "name": {"type": "string", "description": "Rig name (e.g. manta_ray, flying_fish, moon_jellyfish, or custom extracted name)."},
                "include_preview_frames": {"type": "boolean", "description": "Whether to include base64 video preview frames (default false to keep payload compact)."},
            },
            "required": ["name"],
        },
    },
    {
        "name": "bio_fourier_scan_video",
        "description": "Generate a timestamped visual storyboard contact sheet of a video URL so the agent can visually inspect all cuts, camera angles, and clean single-animal intervals before extracting exact 24 FPS sequential clips.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "url": {"type": "string", "description": "Video URL (YouTube/MP4/WebM) or local path."},
                "max_duration": {"type": "number", "description": "Max seconds of the video to scan (default 90)."},
                "interval_sec": {"type": "number", "description": "Seconds between storyboard thumbnails (default 3.0)."},
            },
            "required": ["url"],
        },
    },
    {
        "name": "bio_fourier_analyze_video",
        "description": "Extract TRUE sequential 24 FPS frames from a clean interval of a video URL (YouTube, Vimeo, MP4, GIF), compute 3D Fourier locomotion equations (X, Y, Z) + Zanzlanz contour epicycles + Argonaut 3D skeleton, and optionally append/fuse into an existing rig.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "url": {"type": "string", "description": "Video URL (YouTube/MP4/GIF) or local file path."},
                "name": {"type": "string", "description": "Output rig name (e.g. real_manta_glide)."},
                "creature_type": {"type": "string", "enum": ["manta_ray", "flying_fish", "jellyfish", "fish"], "description": "Biological archetype guiding 3D Z-symmetry reconstruction."},
                "symmetry": {"type": "string", "enum": ["bilateral", "radial"], "description": "Symmetry assumption for 3D reconstruction (default bilateral)."},
                "start_sec": {"type": "number", "description": "Clip start timestamp in seconds (default 0)."},
                "duration_sec": {"type": "number", "description": "Sequential clip duration in seconds (default 5.0, max 30.0 at 24 FPS)."},
                "fps": {"type": "number", "description": "Sequential frames per second (default 24.0)."},
                "view_angle_override": {"type": "string", "enum": ["top_xz", "side_xy", "front_yz", "oblique_3d"], "description": "Optional explicit camera view angle verified visually by the agent."},
                "num_harmonics": {"type": "integer", "description": "Number of Fourier harmonics to retain per axis (default 12)."},
                "spine_count": {"type": "integer", "description": "Number of Argonaut 3D invisible spine vertebrae (default 10)."},
                "seg_mode": {"type": "string", "enum": ["auto", "dark", "bright"], "description": "Subject segmentation mode."},
                "sensitivity": {"type": "number", "description": "Segmentation sensitivity 0.1..0.9 (default 0.50)."},
                "append_to_rig": {"type": "boolean", "description": "If true, appends and fuses this 24 FPS clip into an existing rig (multi-angle / multi-video fusion!)."},
            },
            "required": ["url", "name"],
        },
    },
    {
        "name": "bio_fourier_toggle_observation",
        "description": "Enable or disable an individual extracted video shot/observation inside a rig and re-fuse the 3D Fourier equations immediately.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "name": {"type": "string", "description": "Rig name."},
                "obs_id": {"type": "string", "description": "Observation/shot ID."},
                "enabled": {"type": "boolean", "description": "Whether this shot should contribute to the 3D fusion."},
            },
            "required": ["name", "obs_id", "enabled"],
        },
    },
    {
        "name": "bio_fourier_merge_rigs",
        "description": "Merge motion observations from multiple rigs (different videos or camera angles) into one unified 3D Bio-Fourier rig.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "target_name": {"type": "string", "description": "Destination rig name to receive fused observations."},
                "source_names": {"type": "array", "items": {"type": "string"}, "description": "List of rig names whose observations will be fused into target_name."},
            },
            "required": ["target_name", "source_names"],
        },
    },
    {
        "name": "bio_fourier_update_rig",
        "description": "Update motion parameters (cycleSpeedHz, spine constraints, or harmonic scaling) of an existing Bio-Fourier 3D rig.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "name": {"type": "string", "description": "Existing rig name."},
                "cycle_speed_hz": {"type": "number", "description": "Locomotion cycle frequency in Hz."},
                "wing_amp_scale": {"type": "number", "description": "Multiplier applied to wingY Fourier amplitudes."},
                "spine_amp_scale": {"type": "number", "description": "Multiplier applied to spineX Fourier amplitudes."},
                "max_yaw_rad": {"type": "number", "description": "Argonaut 3D max yaw bend per vertebra in radians."},
                "max_pitch_rad": {"type": "number", "description": "Argonaut 3D max pitch bend per vertebra in radians."},
            },
            "required": ["name"],
        },
    },
    {
        "name": "bio_fourier_export_to_game",
        "description": "Export a compact game-ready Bio-Fourier 3D rig JSON into Star Swimming (assets/bio_rigs/active_<slot>.json).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "name": {"type": "string", "description": "Source rig name."},
                "slot": {"type": "string", "description": "Target game slot (e.g. manta_ray, flying_fish, moon_jellyfish)."},
            },
            "required": ["name", "slot"],
        },
    },
    {
        "name": "bio_fourier_studio_status",
        "description": "Check Bio-Fourier 3D Studio capabilities (yt-dlp, ffmpeg, imageio), saved rigs count, and visual web UI URL (http://127.0.0.1:8766).",
        "inputSchema": {"type": "object", "properties": {}, "required": []},
    },
]


def _handle_tool_call(name: str, args: Dict[str, Any]) -> Dict[str, Any]:
    ensure_presets()
    if name == "bio_fourier_list_rigs":
        return {"rigs": list_rigs()}

    if name == "bio_fourier_get_rig":
        rig = load_rig(str(args["name"]))
        if not args.get("include_preview_frames", False):
            rig = {k: v for k, v in rig.items() if k != "sourcePreviewFrames"}
            rig["observations"] = [
                {k: v for k, v in o.items() if k not in ("thumbnail", "previewFrames")}
                for o in rig.get("observations", [])
            ]
        return rig

    if name == "bio_fourier_scan_video":
        res = scan_video_storyboard(
            url_or_path=str(args["url"]),
            max_duration=float(args.get("max_duration", 0.0)),
            interval_sec=float(args.get("interval_sec", 0.0)),
        )
        res = curate_scenes_with_gemini(res, creature_type=str(args.get("creature_type", "manta_ray")))
        res["candidates"] = [{k: v for k, v in c.items() if k != "thumbnail"} for c in res.get("candidates", [])]
        return res

    if name == "bio_fourier_analyze_video":
        rig = analyze_video_to_bio_fourier(
            url_or_path=str(args["url"]),
            name=str(args["name"]),
            creature_type=str(args.get("creature_type", "manta_ray")),
            symmetry=str(args.get("symmetry", "bilateral")),
            start_sec=float(args.get("start_sec", 0.0)),
            duration_sec=float(args.get("duration_sec", 5.0)),
            num_harmonics=int(args.get("num_harmonics", 12)),
            spine_count=int(args.get("spine_count", 10)),
            seg_mode=str(args.get("seg_mode", "auto")),
            sensitivity=float(args.get("sensitivity", 0.50)),
            append_to_rig=bool(args.get("append_to_rig", False)),
            fps=float(args.get("fps", 24.0)),
            view_angle_override=args.get("view_angle_override"),
        )
        compact = {k: v for k, v in rig.items() if k != "sourcePreviewFrames"}
        compact["observations"] = [
            {k: v for k, v in o.items() if k not in ("thumbnail", "previewFrames")}
            for o in compact.get("observations", [])
        ]
        return {"ok": True, "studioUrl": "http://127.0.0.1:8766", "rig": compact}

    if name == "bio_fourier_toggle_observation":
        rig = toggle_rig_observation(str(args["name"]), str(args["obs_id"]), bool(args["enabled"]))
        return {"ok": True, "stats": rig.get("stats", {})}

    if name == "bio_fourier_merge_rigs":
        rig = merge_rigs(str(args["target_name"]), list(args["source_names"]))
        return {"ok": True, "stats": rig.get("stats", {})}

    if name == "bio_fourier_update_rig":
        rig = load_rig(str(args["name"]))
        if "cycle_speed_hz" in args:
            rig["cycleSpeedHz"] = float(args["cycle_speed_hz"])
        if "wing_amp_scale" in args:
            sc = float(args["wing_amp_scale"])
            for t in rig["fourierXYZ"]["wingY"]["terms"]:
                t["amp"] = round(t["amp"] * sc, 5)
        if "spine_amp_scale" in args:
            sc = float(args["spine_amp_scale"])
            for t in rig["fourierXYZ"]["spineX"]["terms"]:
                t["amp"] = round(t["amp"] * sc, 5)
        if "max_yaw_rad" in args:
            rig["spine"]["maxYawRad"] = float(args["max_yaw_rad"])
        if "max_pitch_rad" in args:
            rig["spine"]["maxPitchRad"] = float(args["max_pitch_rad"])
        save_rig(rig)
        compact = {k: v for k, v in rig.items() if k != "sourcePreviewFrames"}
        return {"ok": True, "rig": compact}

    if name == "bio_fourier_export_to_game":
        return export_rig_to_game(str(args["name"]), str(args["slot"]))

    if name == "bio_fourier_studio_status":
        return {
            "studioUrl": "http://127.0.0.1:8766",
            "capabilities": _check_capabilities(),
            "rigsCount": len(list_rigs()),
            "rigs": [r["name"] for r in list_rigs()],
        }

    raise ValueError(f"Unknown tool: {name}")


def _send(msg: Dict[str, Any]) -> None:
    sys.stdout.write(json.dumps(msg, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def main():
    ensure_presets()
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            method = req.get("method", "")
            params = req.get("params") or {}

            if method == "initialize":
                _send({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "protocolVersion": "2024-11-05",
                        "capabilities": {"tools": {}},
                        "serverInfo": SERVER_INFO,
                    },
                })
            elif method in ("notifications/initialized", "notifications/cancelled"):
                continue
            elif method == "ping":
                _send({"jsonrpc": "2.0", "id": req_id, "result": {}})
            elif method == "tools/list":
                _send({"jsonrpc": "2.0", "id": req_id, "result": {"tools": TOOLS}})
            elif method == "tools/call":
                t_name = params.get("name", "")
                t_args = params.get("arguments") or {}
                try:
                    res = _handle_tool_call(t_name, t_args)
                    _send({
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "result": {
                            "content": [{"type": "text", "text": json.dumps(res, indent=2, ensure_ascii=False)}],
                            "isError": False,
                        },
                    })
                except Exception as exc:
                    _send({
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "result": {
                            "content": [{"type": "text", "text": f"Error: {exc}"}],
                            "isError": True,
                        },
                    })
            elif req_id is not None:
                _send({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": -32601, "message": f"Method not found: {method}"},
                })
        except Exception as exc:
            if req_id is not None:
                _send({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": -32603, "message": str(exc)},
                })


if __name__ == "__main__":
    main()
