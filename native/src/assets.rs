use glow::HasContext;
use serde::Deserialize;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Deserialize)]
pub struct FishRigJson {
    #[serde(default = "default_scale")]
    pub scale: f32,
    #[serde(rename = "textureWidth", default = "default_tex_dim")]
    pub texture_width: f32,
    #[serde(rename = "textureHeight", default = "default_tex_dim")]
    pub texture_height: f32,
    pub parts: Vec<FishPartDef>,
}

fn default_scale() -> f32 { 0.062 }
fn default_tex_dim() -> f32 { 256.0 }

#[derive(Debug, Deserialize)]
pub struct FishPartDef {
    pub name: String,
    pub parent: Option<String>,
    pub pivot: [f32; 3],
    pub boxes: Vec<FishBoxDef>,
}

#[derive(Debug, Deserialize)]
pub struct FishBoxDef {
    pub size: [f32; 3],
    pub offset: [f32; 3],
    pub rot: Option<[f32; 3]>,
    pub uv: [f32; 2],
    #[serde(rename = "uvSize")]
    pub uv_size: [f32; 3],
    pub layer: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct FourierSplashesJson {
    pub twin_plunge: SplashSeries,
    pub crown_splash: SplashSeries,
    pub curved_breach: SplashSeries,
}

#[derive(Debug, Deserialize)]
pub struct SplashSeries {
    pub dc: f32,
    pub terms: Vec<SplashTerm>,
}

#[derive(Debug, Deserialize)]
pub struct SplashTerm {
    pub kx: f32,
    pub ky: f32,
    pub amp: f32,
    pub phase: f32,
}

#[derive(Debug, Deserialize)]
pub struct BioRigJson {
    #[serde(rename = "cycleSpeedHz", default)]
    pub cycle_speed_hz: Option<f32>,
    pub spine: Option<BioSpine>,
    #[serde(rename = "fourierXYZ")]
    pub fourier_xyz: Option<BioFourierXyz>,
}

#[derive(Debug, Deserialize)]
pub struct BioSpine {
    pub nodes: Vec<BioSpineNode>,
}

#[derive(Debug, Deserialize, Clone)]
pub struct BioSpineNode {
    pub s: f32,
    #[serde(default)]
    pub len: f32,
    #[serde(default)]
    pub radius: f32,
    #[serde(default)]
    pub thickness: f32,
    #[serde(rename = "wingSpan", default)]
    pub wing_span: f32,
}

#[derive(Debug, Deserialize)]
pub struct BioFourierXyz {
    #[serde(rename = "wingY")]
    pub wing_y: Option<BioHarmonicSeries>,
    #[serde(rename = "spineX")]
    pub spine_x: Option<BioHarmonicSeries>,
    #[serde(rename = "depthZ")]
    pub depth_z: Option<BioHarmonicSeries>,
    #[serde(rename = "heaveY")]
    pub heave_y: Option<BioHarmonicSeries>,
}

#[derive(Debug, Deserialize)]
pub struct BioHarmonicSeries {
    pub terms: Vec<BioHarmonicTerm>,
}

#[derive(Debug, Deserialize)]
pub struct BioHarmonicTerm {
    pub ks: Option<f32>,
    pub k: Option<f32>,
    pub kt: Option<f32>,
    pub amp: Option<f32>,
    pub phase: Option<f32>,
}

pub fn locate_dir(sub_candidates: &[&str]) -> PathBuf {
    let mut bases = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        bases.push(cwd.clone());
        if let Some(p) = cwd.parent() { bases.push(p.to_path_buf()); }
    }
    if let Ok(exe) = std::env::current_exe() {
        let mut cur = exe.parent().map(|p| p.to_path_buf());
        for _ in 0..5 {
            if let Some(d) = cur {
                bases.push(d.clone());
                cur = d.parent().map(|p| p.to_path_buf());
            }
        }
    }
    for base in bases {
        for cand in sub_candidates {
            let p = base.join(cand);
            if p.is_dir() {
                return p;
            }
        }
    }
    PathBuf::from(sub_candidates[0])
}

#[allow(dead_code)]
pub fn load_json<T: for<'de> Deserialize<'de>>(path: &Path) -> Result<T, String> {
    let txt = fs::read_to_string(path).map_err(|e| format!("Failed reading {}: {e}", path.display()))?;
    load_json_str(&txt, &path.display().to_string())
}

#[allow(dead_code)]
pub fn load_json_str<T: for<'de> Deserialize<'de>>(txt: &str, label: &str) -> Result<T, String> {
    serde_json::from_str(txt).map_err(|e| format!("Failed parsing {label}: {e}"))
}

pub fn pack_splash_fourier(entry: &SplashSeries) -> Vec<f32> {
    let mut out = vec![0.0f32; 24 * 4];
    for i in 0..24 {
        if let Some(t) = entry.terms.get(i) {
            out[i * 4]     = t.kx;
            out[i * 4 + 1] = t.ky;
            out[i * 4 + 2] = t.amp;
            out[i * 4 + 3] = t.phase;
        }
    }
    out
}

pub fn pack_bio_series(series: Option<&BioHarmonicSeries>, count: usize) -> Vec<f32> {
    let mut out = vec![0.0f32; count * 4];
    if let Some(s) = series {
        for i in 0..count {
            if let Some(t) = s.terms.get(i) {
                out[i * 4]     = t.ks.or(t.k).unwrap_or(0.0);
                out[i * 4 + 1] = t.kt.unwrap_or(0.0);
                out[i * 4 + 2] = t.amp.unwrap_or(0.0);
                out[i * 4 + 3] = t.phase.unwrap_or(0.0);
            }
        }
    }
    out
}

#[allow(dead_code)]
pub unsafe fn load_smooth_png_texture(gl: &glow::Context, path: &Path) -> Result<glow::Texture, String> {
    let bytes = fs::read(path).map_err(|e| format!("Failed opening PNG {}: {e}", path.display()))?;
    load_smooth_png_bytes(gl, &bytes, &path.display().to_string())
}

#[allow(dead_code)]
pub unsafe fn load_smooth_png_bytes(gl: &glow::Context, bytes: &[u8], label: &str) -> Result<glow::Texture, String> {
    let img = image::load_from_memory(bytes)
        .map_err(|e| format!("Failed decoding PNG {label}: {e}"))?
        .to_rgba8();
    let (w, h) = img.dimensions();
    let raw = img.into_raw();

    let tex = gl.create_texture().map_err(|e| e.to_string())?;
    gl.bind_texture(glow::TEXTURE_2D, Some(tex));
    gl.pixel_store_i32(glow::UNPACK_ALIGNMENT, 1);
    gl.tex_image_2d(
        glow::TEXTURE_2D,
        0,
        glow::RGBA8 as i32,
        w as i32,
        h as i32,
        0,
        glow::RGBA,
        glow::UNSIGNED_BYTE,
        Some(&raw),
    );
    gl.generate_mipmap(glow::TEXTURE_2D);
    gl.tex_parameter_i32(glow::TEXTURE_2D, glow::TEXTURE_MIN_FILTER, glow::LINEAR_MIPMAP_LINEAR as i32);
    gl.tex_parameter_i32(glow::TEXTURE_2D, glow::TEXTURE_MAG_FILTER, glow::LINEAR as i32);
    gl.tex_parameter_i32(glow::TEXTURE_2D, glow::TEXTURE_WRAP_S, glow::CLAMP_TO_EDGE as i32);
    gl.tex_parameter_i32(glow::TEXTURE_2D, glow::TEXTURE_WRAP_T, glow::CLAMP_TO_EDGE as i32);
    Ok(tex)
}
