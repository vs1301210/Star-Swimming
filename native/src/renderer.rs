#[path = "projected_grid.rs"]
mod projected_grid;

use crate::assets::{
    load_json, load_smooth_png_texture, pack_bio_series,
    BioRigJson, FishRigJson,
};
use crate::fish::{FlyingFishController, PARTICLE_STRIDE_FLOATS};
use crate::math::{mat4_look_at, mat4_mul, mat4_perspective, CamBasis};
use crate::ocean::{OceanState, CASCADE_L, FFT_N};
use crate::rigs::{as_u8_slice, build_abyssal_wildlife, build_kelp_forest, AbyssalWildlife, ArticulatedFishRig, InstancedBatch};
use projected_grid::{compute_projected_grid, ProjectedGridMesh};
use glow::HasContext;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Instant, SystemTime};

const SIM_RES: i32 = 256;
const WAVE_WORLD_SIZE: f32 = 96.0;
const HIBERNATE_DELAY_SEC: f32 = 6.0;

#[derive(Clone)]
pub struct HardwareProfile {
    pub name: &'static str,
    pub tier_define: &'static str,
    pub droplet_scale: f32,
    pub renderer_str: String,
    pub sky_w: i32,
    pub sky_h: i32,
    pub sky_hz_surface: f32,
    pub sky_hz_under: f32,
}

impl HardwareProfile {
    pub unsafe fn detect(gl: &glow::Context) -> Self {
        let renderer_str = gl.get_parameter_string(glow::RENDERER);
        let low = renderer_str.to_lowercase();
        if low.contains("rtx") || low.contains("gtx") || low.contains("radeon rx") {
            Self {
                name: "High-GPU",
                tier_define: "#define TIER_HIGH\n",
                droplet_scale: 1.25,
                renderer_str,
                sky_w: 1024,
                sky_h: 512,
                sky_hz_surface: 60.0,
                sky_hz_under: 15.0,
            }
        } else if low.contains("uhd graphics 60") || low.contains("hd graphics") || low.contains("celeron") || low.contains("llvmpipe") {
            Self {
                name: "Eco-Smart (iGPU)",
                tier_define: "#define TIER_LOW\n",
                droplet_scale: 0.55,
                renderer_str,
                sky_w: 512,
                sky_h: 256,
                sky_hz_surface: 20.0,
                sky_hz_under: 6.0,
            }
        } else {
            Self {
                name: "Balanced (iGPU)",
                tier_define: "#define TIER_MID\n",
                droplet_scale: 1.0,
                renderer_str,
                sky_w: 1024,
                sky_h: 512,
                sky_hz_surface: 20.0,
                sky_hz_under: 4.0,
            }
        }
    }
}

struct RenderTarget {
    fbo: glow::Framebuffer,
    tex: glow::Texture,
    w: i32,
    h: i32,
}

unsafe fn create_rt(gl: &glow::Context, w: i32, h: i32, rgba16f: bool, repeat_x: bool, clear: [f32; 4]) -> Result<RenderTarget, String> {
    let tex = gl.create_texture().map_err(|e| e.to_string())?;
    gl.bind_texture(glow::TEXTURE_2D, Some(tex));
    let (internal, ty) = if rgba16f {
        (glow::RGBA16F as i32, glow::HALF_FLOAT)
    } else {
        (glow::RGBA8 as i32, glow::UNSIGNED_BYTE)
    };
    gl.tex_image_2d(glow::TEXTURE_2D, 0, internal, w, h, 0, glow::RGBA, ty, None);
    gl.tex_parameter_i32(glow::TEXTURE_2D, glow::TEXTURE_MIN_FILTER, glow::LINEAR as i32);
    gl.tex_parameter_i32(glow::TEXTURE_2D, glow::TEXTURE_MAG_FILTER, glow::LINEAR as i32);
    gl.tex_parameter_i32(glow::TEXTURE_2D, glow::TEXTURE_WRAP_S, (if repeat_x { glow::REPEAT } else { glow::CLAMP_TO_EDGE }) as i32);
    gl.tex_parameter_i32(glow::TEXTURE_2D, glow::TEXTURE_WRAP_T, glow::CLAMP_TO_EDGE as i32);

    let fbo = gl.create_framebuffer().map_err(|e| e.to_string())?;
    gl.bind_framebuffer(glow::FRAMEBUFFER, Some(fbo));
    gl.framebuffer_texture_2d(glow::FRAMEBUFFER, glow::COLOR_ATTACHMENT0, glow::TEXTURE_2D, Some(tex), 0);
    gl.clear_color(clear[0], clear[1], clear[2], clear[3]);
    gl.clear(glow::COLOR_BUFFER_BIT);
    gl.bind_framebuffer(glow::FRAMEBUFFER, None);

    Ok(RenderTarget { fbo, tex, w, h })
}

unsafe fn destroy_rt(gl: &glow::Context, rt: RenderTarget) {
    gl.delete_framebuffer(rt.fbo);
    gl.delete_texture(rt.tex);
}

unsafe fn create_fft_tex(gl: &glow::Context) -> Result<glow::Texture, String> {
    let tex = gl.create_texture().map_err(|e| e.to_string())?;
    gl.bind_texture(glow::TEXTURE_2D, Some(tex));
    gl.tex_image_2d(
        glow::TEXTURE_2D,
        0,
        glow::RGBA16F as i32,
        FFT_N as i32,
        FFT_N as i32,
        0,
        glow::RGBA,
        glow::FLOAT,
        None,
    );
    gl.tex_parameter_i32(glow::TEXTURE_2D, glow::TEXTURE_MIN_FILTER, glow::LINEAR_MIPMAP_LINEAR as i32);
    gl.tex_parameter_i32(glow::TEXTURE_2D, glow::TEXTURE_MAG_FILTER, glow::LINEAR as i32);
    gl.tex_parameter_i32(glow::TEXTURE_2D, glow::TEXTURE_WRAP_S, glow::REPEAT as i32);
    gl.tex_parameter_i32(glow::TEXTURE_2D, glow::TEXTURE_WRAP_T, glow::REPEAT as i32);
    gl.generate_mipmap(glow::TEXTURE_2D);
    gl.bind_texture(glow::TEXTURE_2D, None);
    Ok(tex)
}

unsafe fn upload_fft_tex(gl: &glow::Context, tex: glow::Texture, data: &[f32]) {
    gl.bind_texture(glow::TEXTURE_2D, Some(tex));
    let bytes = std::slice::from_raw_parts(data.as_ptr() as *const u8, data.len() * 4);
    gl.tex_sub_image_2d(
        glow::TEXTURE_2D,
        0,
        0,
        0,
        FFT_N as i32,
        FFT_N as i32,
        glow::RGBA,
        glow::FLOAT,
        glow::PixelUnpackData::Slice(bytes),
    );
    gl.generate_mipmap(glow::TEXTURE_2D);
}

#[cfg(feature = "portable")]
mod embedded {
    pub const FISH_RIG_JSON: &str = include_str!("../../assets/fish_rig.json");
    pub const MANTA_RIG_JSON: &str = include_str!("../../assets/bio_rigs/active_manta_ray.json");
    pub const JELLY_RIG_JSON: &str = include_str!("../../assets/bio_rigs/active_jellyfish.json");

    pub const FISH_SKIN_PNG: &[u8] = include_bytes!("../../assets/fish_skin.png");
    pub const GARDEN_SKIN_PNG: &[u8] = include_bytes!("../../assets/garden_skin.png");
    pub const MANTA_SKIN_PNG: &[u8] = include_bytes!("../../assets/skins/manta_bio_skin.png");
    pub const JELLY_SKIN_PNG: &[u8] = include_bytes!("../../assets/skins/moon_jelly_bio_skin.png");

    pub const SH_FULLSCREEN_VERT: &str = include_str!("../shaders/fullscreen.vert");
    pub const SH_WAVE_SIM_FRAG: &str = include_str!("../shaders/wave_sim.frag");
    pub const SH_OIL_WARP_FRAG: &str = include_str!("../shaders/oil_warp.frag");
    pub const SH_SKY_DOME_FRAG: &str = include_str!("../shaders/sky_dome.frag");
    pub const SH_SKY_BG_FRAG: &str = include_str!("../shaders/sky_bg.frag");
    pub const SH_VOL_HALF_FRAG: &str = include_str!("../shaders/volumetric_half.frag");
    pub const SH_OCEAN_GRID_VERT: &str = include_str!("../shaders/ocean_grid.vert");
    pub const SH_OCEAN_GRID_FRAG: &str = include_str!("../shaders/ocean_grid.frag");
    pub const SH_WORLD_UNDER_FRAG: &str = include_str!("../shaders/world_underwater.frag");
    pub const SH_SKIN_FISH_VERT: &str = include_str!("../shaders/skin_fish.vert");
    pub const SH_SKIN_FISH_FRAG: &str = include_str!("../shaders/skin_fish.frag");
    pub const SH_KELP_VERT: &str = include_str!("../shaders/kelp.vert");
    pub const SH_KELP_FRAG: &str = include_str!("../shaders/kelp.frag");
    pub const SH_LIFE_VERT: &str = include_str!("../shaders/life.vert");
    pub const SH_LIFE_FRAG: &str = include_str!("../shaders/life.frag");
    pub const SH_PARTICLE_VERT: &str = include_str!("../shaders/particle.vert");
    pub const SH_PARTICLE_FRAG: &str = include_str!("../shaders/particle.frag");
}

unsafe fn compile_program_sources(
    gl: &glow::Context,
    vname: &str,
    vsrc: &str,
    fname: &str,
    fsrc_raw: &str,
    tier_define: &str,
) -> Result<glow::Program, String> {
    // Inject hardware scalability #define TIER_LOW / TIER_MID / TIER_HIGH at shader compile time for Intel loop unrolling!
    let fsrc = if fsrc_raw.contains("// TIER_DEFINE_INJECTED_HERE") {
        fsrc_raw.replace("// TIER_DEFINE_INJECTED_HERE", tier_define.trim_end())
    } else {
        fsrc_raw.to_string()
    };

    let vs = gl.create_shader(glow::VERTEX_SHADER).map_err(|e| e.to_string())?;
    gl.shader_source(vs, vsrc);
    gl.compile_shader(vs);
    if !gl.get_shader_compile_status(vs) {
        let log = gl.get_shader_info_log(vs);
        gl.delete_shader(vs);
        return Err(format!("VERT {vname}: {log}"));
    }

    let fs_sh = gl.create_shader(glow::FRAGMENT_SHADER).map_err(|e| e.to_string())?;
    gl.shader_source(fs_sh, &fsrc);
    gl.compile_shader(fs_sh);
    if !gl.get_shader_compile_status(fs_sh) {
        let log = gl.get_shader_info_log(fs_sh);
        gl.delete_shader(vs);
        gl.delete_shader(fs_sh);
        return Err(format!("FRAG {fname}: {log}"));
    }

    let prog = gl.create_program().map_err(|e| e.to_string())?;
    gl.attach_shader(prog, vs);
    gl.attach_shader(prog, fs_sh);
    gl.link_program(prog);
    gl.delete_shader(vs);
    gl.delete_shader(fs_sh);
    if !gl.get_program_link_status(prog) {
        let log = gl.get_program_info_log(prog);
        gl.delete_program(prog);
        return Err(format!("LINK {vname}+{fname}: {log}"));
    }
    Ok(prog)
}

#[cfg(not(feature = "portable"))]
unsafe fn compile_program_files(
    gl: &glow::Context,
    vpath: &Path,
    fpath: &Path,
    tier_define: &str,
) -> Result<glow::Program, String> {
    let vsrc = fs::read_to_string(vpath).map_err(|e| format!("read {}: {e}", vpath.display()))?;
    let fsrc_raw = fs::read_to_string(fpath).map_err(|e| format!("read {}: {e}", fpath.display()))?;
    compile_program_sources(gl, &vpath.display().to_string(), &vsrc, &fpath.display().to_string(), &fsrc_raw, tier_define)
}

pub struct Settings {
    pub water_strength: f32,
    pub cloud_strength: f32,
    pub oil_strength: f32,
    pub theme_mode: i32,
    pub vol_scale: f32,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            water_strength: 0.65,
            cloud_strength: 0.75,
            oil_strength: 0.80,
            theme_mode: 0,
            vol_scale: 0.5,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Domain {
    Underwater,  // 0: Abyssal garden, god-rays, bio-creatures
    WaterMirror, // 1: Surface transition & Hop-Hop / Water-Skipping domain (0m .. 4.2m)
    Sky,         // 2: High aerial gliding domain (> 4.2m), panoramic ocean & volumetric clouds
}

impl Domain {
    pub fn label(self) -> &'static str {
        match self {
            Self::Underwater => "Abismo",
            Self::WaterMirror => "Espelho",
            Self::Sky => "Ceu",
        }
    }
}

pub struct Renderer {
    pub hw: HardwareProfile,
    pub startup_compile_ms: f32,
    shaders_dir: PathBuf,
    shader_mtimes: HashMap<PathBuf, SystemTime>,
    last_hot_check: Instant,

    prog_wave: glow::Program,
    prog_oil: glow::Program,
    prog_sky: glow::Program,
    prog_sky_bg: glow::Program,
    prog_vol: glow::Program,
    prog_ocean_grid: glow::Program,
    prog_under: glow::Program,
    prog_fish: glow::Program,
    prog_kelp: glow::Program,
    prog_life: glow::Program,
    prog_part: glow::Program,

    empty_vao: glow::VertexArray,
    grid_mesh: ProjectedGridMesh,
    fft_disp0: glow::Texture,
    fft_grad0: glow::Texture,
    fft_disp1: glow::Texture,
    fft_grad1: glow::Texture,
    particle_vao: glow::VertexArray,
    particle_vbo: glow::Buffer,

    wave_a: RenderTarget,
    wave_b: RenderTarget,
    oil_a: RenderTarget,
    oil_b: RenderTarget,
    sky_rt: RenderTarget,
    vol_rt: RenderTarget,

    fish_skin: glow::Texture,
    garden_skin: glow::Texture,
    manta_skin: glow::Texture,
    jelly_skin: glow::Texture,

    pub fish_rig: ArticulatedFishRig,
    kelp: InstancedBatch,
    wildlife: AbyssalWildlife,

    manta_wing: Vec<f32>,
    manta_spine: Vec<f32>,
    manta_depth: Vec<f32>,
    jelly_pulse: Vec<f32>,
    jelly_heave: Vec<f32>,
    jelly_drag: Vec<f32>,
    bio_hz: [f32; 2],

    width: i32,
    height: i32,
    prev_fish_x: f32,
    prev_fish_z: f32,

    pub current_domain: Domain,
    last_vol_update: f32,
    time_in_under: f32,
    pde_active_timer: f32,
    /// Fixed 120 Hz accumulator for Wave PDE & Oil Feedback (100% framerate-independent from 30..500+ FPS!)
    pde_accum: f32,
    pde_dx: f32,
    pde_dz: f32,
    pde_splash_imp: f32,
    pde_splash_rad: f32,
    last_sky_update: f32,
    sky_slice: i32,
    pub force_sky_refresh: bool,
    pub sky_updates: u32,
    pub pde_hibernated_frames: u32,
}

impl Renderer {
    pub unsafe fn new(gl: &glow::Context, assets_dir: &Path, shaders_dir: &Path, width: i32, height: i32) -> Result<Self, String> {
        gl.enable(glow::PROGRAM_POINT_SIZE);
        let hw = HardwareProfile::detect(gl);

        #[cfg(feature = "portable")]
        let (rig_json, manta_json, jelly_json, fish_skin, garden_skin, manta_skin, jelly_skin) = {
            let rig_json: FishRigJson = crate::assets::load_json_str(embedded::FISH_RIG_JSON, "fish_rig.json")?;
            let manta_json: BioRigJson = crate::assets::load_json_str(embedded::MANTA_RIG_JSON, "active_manta_ray.json")?;
            let jelly_json: BioRigJson = crate::assets::load_json_str(embedded::JELLY_RIG_JSON, "active_jellyfish.json")?;
            let fish_skin = crate::assets::load_smooth_png_bytes(gl, embedded::FISH_SKIN_PNG, "fish_skin.png")?;
            let garden_skin = crate::assets::load_smooth_png_bytes(gl, embedded::GARDEN_SKIN_PNG, "garden_skin.png")?;
            let manta_skin = crate::assets::load_smooth_png_bytes(gl, embedded::MANTA_SKIN_PNG, "manta_bio_skin.png")?;
            let jelly_skin = crate::assets::load_smooth_png_bytes(gl, embedded::JELLY_SKIN_PNG, "moon_jelly_bio_skin.png")?;
            (rig_json, manta_json, jelly_json, fish_skin, garden_skin, manta_skin, jelly_skin)
        };
        #[cfg(not(feature = "portable"))]
        let (rig_json, manta_json, jelly_json, fish_skin, garden_skin, manta_skin, jelly_skin) = {
            let rig_json: FishRigJson = load_json(&assets_dir.join("fish_rig.json"))?;
            let manta_json: BioRigJson = load_json(&assets_dir.join("bio_rigs").join("active_manta_ray.json"))?;
            let jelly_json: BioRigJson = load_json(&assets_dir.join("bio_rigs").join("active_jellyfish.json"))?;
            let fish_skin = load_smooth_png_texture(gl, &assets_dir.join("fish_skin.png"))?;
            let garden_skin = load_smooth_png_texture(gl, &assets_dir.join("garden_skin.png"))?;
            let manta_skin = load_smooth_png_texture(gl, &assets_dir.join("skins").join("manta_bio_skin.png"))?;
            let jelly_skin = load_smooth_png_texture(gl, &assets_dir.join("skins").join("moon_jelly_bio_skin.png"))?;
            (rig_json, manta_json, jelly_json, fish_skin, garden_skin, manta_skin, jelly_skin)
        };

        let t0 = Instant::now();
        let td = hw.tier_define;
        #[cfg(feature = "portable")]
        let (prog_wave, prog_oil, prog_sky, prog_sky_bg, prog_vol, prog_ocean_grid, prog_under, prog_fish, prog_kelp, prog_life, prog_part) = (
            compile_program_sources(gl, "fullscreen.vert", embedded::SH_FULLSCREEN_VERT, "wave_sim.frag",         embedded::SH_WAVE_SIM_FRAG, td)?,
            compile_program_sources(gl, "fullscreen.vert", embedded::SH_FULLSCREEN_VERT, "oil_warp.frag",         embedded::SH_OIL_WARP_FRAG, td)?,
            compile_program_sources(gl, "fullscreen.vert", embedded::SH_FULLSCREEN_VERT, "sky_dome.frag",         embedded::SH_SKY_DOME_FRAG, td)?,
            compile_program_sources(gl, "fullscreen.vert", embedded::SH_FULLSCREEN_VERT, "sky_bg.frag",           embedded::SH_SKY_BG_FRAG, td)?,
            compile_program_sources(gl, "fullscreen.vert", embedded::SH_FULLSCREEN_VERT, "volumetric_half.frag",  embedded::SH_VOL_HALF_FRAG, td)?,
            compile_program_sources(gl, "ocean_grid.vert", embedded::SH_OCEAN_GRID_VERT, "ocean_grid.frag",       embedded::SH_OCEAN_GRID_FRAG, td)?,
            compile_program_sources(gl, "fullscreen.vert", embedded::SH_FULLSCREEN_VERT, "world_underwater.frag", embedded::SH_WORLD_UNDER_FRAG, td)?,
            compile_program_sources(gl, "skin_fish.vert",  embedded::SH_SKIN_FISH_VERT,  "skin_fish.frag",        embedded::SH_SKIN_FISH_FRAG, td)?,
            compile_program_sources(gl, "kelp.vert",       embedded::SH_KELP_VERT,       "kelp.frag",             embedded::SH_KELP_FRAG, td)?,
            compile_program_sources(gl, "life.vert",       embedded::SH_LIFE_VERT,       "life.frag",             embedded::SH_LIFE_FRAG, td)?,
            compile_program_sources(gl, "particle.vert",   embedded::SH_PARTICLE_VERT,   "particle.frag",         embedded::SH_PARTICLE_FRAG, td)?,
        );
        #[cfg(not(feature = "portable"))]
        let (prog_wave, prog_oil, prog_sky, prog_sky_bg, prog_vol, prog_ocean_grid, prog_under, prog_fish, prog_kelp, prog_life, prog_part) = (
            compile_program_files(gl, &shaders_dir.join("fullscreen.vert"), &shaders_dir.join("wave_sim.frag"), td)?,
            compile_program_files(gl, &shaders_dir.join("fullscreen.vert"), &shaders_dir.join("oil_warp.frag"), td)?,
            compile_program_files(gl, &shaders_dir.join("fullscreen.vert"), &shaders_dir.join("sky_dome.frag"), td)?,
            compile_program_files(gl, &shaders_dir.join("fullscreen.vert"), &shaders_dir.join("sky_bg.frag"), td)?,
            compile_program_files(gl, &shaders_dir.join("fullscreen.vert"), &shaders_dir.join("volumetric_half.frag"), td)?,
            compile_program_files(gl, &shaders_dir.join("ocean_grid.vert"), &shaders_dir.join("ocean_grid.frag"), td)?,
            compile_program_files(gl, &shaders_dir.join("fullscreen.vert"), &shaders_dir.join("world_underwater.frag"), td)?,
            compile_program_files(gl, &shaders_dir.join("skin_fish.vert"),  &shaders_dir.join("skin_fish.frag"), td)?,
            compile_program_files(gl, &shaders_dir.join("kelp.vert"),       &shaders_dir.join("kelp.frag"), td)?,
            compile_program_files(gl, &shaders_dir.join("life.vert"),       &shaders_dir.join("life.frag"), td)?,
            compile_program_files(gl, &shaders_dir.join("particle.vert"),   &shaders_dir.join("particle.frag"), td)?,
        );
        let startup_compile_ms = t0.elapsed().as_secs_f32() * 1000.0;
        let _ = assets_dir;

        let mut shader_mtimes = HashMap::new();
        if let Ok(rd) = fs::read_dir(shaders_dir) {
            for ent in rd.flatten() {
                if let Ok(md) = ent.metadata() {
                    if let Ok(mt) = md.modified() {
                        shader_mtimes.insert(ent.path(), mt);
                    }
                }
            }
        }

        let empty_vao = gl.create_vertex_array().map_err(|e| e.to_string())?;
        let (gx, gy) = if hw.tier_define.contains("TIER_HIGH") {
            (256, 168)
        } else if hw.tier_define.contains("TIER_LOW") {
            (160, 104)
        } else {
            (224, 144)
        };
        let grid_mesh = ProjectedGridMesh::build(gl, gx, gy)?;
        let fft_disp0 = create_fft_tex(gl)?;
        let fft_grad0 = create_fft_tex(gl)?;
        let fft_disp1 = create_fft_tex(gl)?;
        let fft_grad1 = create_fft_tex(gl)?;
        // Instanced 3D Spherical Impostor Particle VAO (divisor = 1 per quad instance!)
        let particle_vao = gl.create_vertex_array().map_err(|e| e.to_string())?;
        let particle_vbo = gl.create_buffer().map_err(|e| e.to_string())?;
        let stride_bytes = (PARTICLE_STRIDE_FLOATS * 4) as i32;
        gl.bind_vertex_array(Some(particle_vao));
        gl.bind_buffer(glow::ARRAY_BUFFER, Some(particle_vbo));
        gl.buffer_data_size(glow::ARRAY_BUFFER, (512 * stride_bytes) as i32, glow::DYNAMIC_DRAW);
        // loc 0: aPos (vec3)
        gl.enable_vertex_attrib_array(0);
        gl.vertex_attrib_pointer_f32(0, 3, glow::FLOAT, false, stride_bytes, 0);
        gl.vertex_attrib_divisor(0, 1);
        // loc 1: aVel (vec3)
        gl.enable_vertex_attrib_array(1);
        gl.vertex_attrib_pointer_f32(1, 3, glow::FLOAT, false, stride_bytes, 12);
        gl.vertex_attrib_divisor(1, 1);
        // loc 2: aSize (float)
        gl.enable_vertex_attrib_array(2);
        gl.vertex_attrib_pointer_f32(2, 1, glow::FLOAT, false, stride_bytes, 24);
        gl.vertex_attrib_divisor(2, 1);
        // loc 3: aAlpha (float)
        gl.enable_vertex_attrib_array(3);
        gl.vertex_attrib_pointer_f32(3, 1, glow::FLOAT, false, stride_bytes, 28);
        gl.vertex_attrib_divisor(3, 1);
        // loc 4: aUnderwater (float)
        gl.enable_vertex_attrib_array(4);
        gl.vertex_attrib_pointer_f32(4, 1, glow::FLOAT, false, stride_bytes, 32);
        gl.vertex_attrib_divisor(4, 1);
        gl.bind_vertex_array(None);

        let wave_a = create_rt(gl, SIM_RES, SIM_RES, true, false, [0.5, 0.5, 0.0, 1.0])?;
        let wave_b = create_rt(gl, SIM_RES, SIM_RES, true, false, [0.5, 0.5, 0.0, 1.0])?;
        let oil_a  = create_rt(gl, SIM_RES, SIM_RES, false, false, [0.0, 0.0, 0.0, 1.0])?;
        let oil_b  = create_rt(gl, SIM_RES, SIM_RES, false, false, [0.0, 0.0, 0.0, 1.0])?;
        let sky_rt = create_rt(gl, hw.sky_w, hw.sky_h, true, true, [0.0, 0.0, 0.0, 1.0])?;
        let vol_rt = create_rt(gl, (width / 2).clamp(160, 640), (height / 2).clamp(100, 360), true, false, [0.0, 0.0, 0.0, 1.0])?;

        let fish_rig = ArticulatedFishRig::new(gl, &rig_json)?;
        let kelp = build_kelp_forest(gl)?;
        let wildlife = build_abyssal_wildlife(gl, &manta_json, &jelly_json)?;

        let mf = manta_json.fourier_xyz.as_ref();
        let jf = jelly_json.fourier_xyz.as_ref();
        let manta_wing  = pack_bio_series(mf.and_then(|x| x.wing_y.as_ref()), 6);
        let manta_spine = pack_bio_series(mf.and_then(|x| x.spine_x.as_ref()), 4);
        let manta_depth = pack_bio_series(mf.and_then(|x| x.depth_z.as_ref()), 4);
        let jelly_pulse = pack_bio_series(jf.and_then(|x| x.wing_y.as_ref()), 4);
        let jelly_heave = pack_bio_series(jf.and_then(|x| x.heave_y.as_ref()), 2);
        let jelly_drag  = pack_bio_series(jf.and_then(|x| x.spine_x.as_ref()), 3);
        let bio_hz = [
            manta_json.cycle_speed_hz.unwrap_or(0.40),
            jelly_json.cycle_speed_hz.unwrap_or(0.48),
        ];

        let r = Self {
            hw,
            startup_compile_ms,
            shaders_dir: shaders_dir.to_path_buf(),
            shader_mtimes,
            last_hot_check: Instant::now(),
            prog_wave, prog_oil, prog_sky, prog_sky_bg, prog_vol, prog_ocean_grid, prog_under,
            prog_fish, prog_kelp, prog_life, prog_part,
            empty_vao, grid_mesh, fft_disp0, fft_grad0, fft_disp1, fft_grad1, particle_vao, particle_vbo,
            wave_a, wave_b, oil_a, oil_b, sky_rt, vol_rt,
            fish_skin, garden_skin, manta_skin, jelly_skin,
            fish_rig, kelp, wildlife,
            manta_wing, manta_spine, manta_depth, jelly_pulse, jelly_heave, jelly_drag, bio_hz,
            width: width.max(320),
            height: height.max(200),
            prev_fish_x: 0.0,
            prev_fish_z: 0.0,
            current_domain: Domain::Underwater,
            last_vol_update: -10.0,
            time_in_under: 0.0,
            pde_active_timer: 2.0,
            pde_accum: 0.0,
            pde_dx: 0.0,
            pde_dz: 0.0,
            pde_splash_imp: 0.0,
            pde_splash_rad: 0.018,
            last_sky_update: -10.0,
            sky_slice: 0,
            force_sky_refresh: true,
            sky_updates: 0,
            pde_hibernated_frames: 0,
        };
        r.upload_static_uniforms(gl);
        Ok(r)
    }

    unsafe fn upload_static_uniforms(&self, gl: &glow::Context) {
        gl.use_program(Some(self.prog_life));
        if let Some(l) = gl.get_uniform_location(self.prog_life, "uMantaWing")  { gl.uniform_4_f32_slice(Some(&l), &self.manta_wing); }
        if let Some(l) = gl.get_uniform_location(self.prog_life, "uMantaSpine") { gl.uniform_4_f32_slice(Some(&l), &self.manta_spine); }
        if let Some(l) = gl.get_uniform_location(self.prog_life, "uMantaDepth") { gl.uniform_4_f32_slice(Some(&l), &self.manta_depth); }
        if let Some(l) = gl.get_uniform_location(self.prog_life, "uJellyPulse") { gl.uniform_4_f32_slice(Some(&l), &self.jelly_pulse); }
        if let Some(l) = gl.get_uniform_location(self.prog_life, "uJellyHeave") { gl.uniform_4_f32_slice(Some(&l), &self.jelly_heave); }
        if let Some(l) = gl.get_uniform_location(self.prog_life, "uJellyDrag")  { gl.uniform_4_f32_slice(Some(&l), &self.jelly_drag); }
        if let Some(l) = gl.get_uniform_location(self.prog_life, "uBioCycleHz") { gl.uniform_2_f32(Some(&l), self.bio_hz[0], self.bio_hz[1]); }
    }

    pub unsafe fn resize(&mut self, gl: &glow::Context, width: i32, height: i32, vol_scale: f32) {
        self.width = width.max(320);
        self.height = height.max(200);
        self.ensure_vol_rt(gl, vol_scale);
    }

    pub unsafe fn ensure_vol_rt(&mut self, gl: &glow::Context, vol_scale: f32) {
        // Cap volumetric RT resolution so HiDPI / Fullscreen never explodes god-ray fillrate on iGPUs!
        let (max_w, max_h) = if vol_scale <= 0.55 { (640.0f32, 360.0f32) } else { (1280.0f32, 720.0f32) };
        let vw = ((self.width as f32) * vol_scale).round().clamp(160.0, max_w) as i32;
        let vh = ((self.height as f32) * vol_scale).round().clamp(100.0, max_h) as i32;
        if self.vol_rt.w != vw || self.vol_rt.h != vh {
            if let Ok(new_rt) = create_rt(gl, vw, vh, true, false, [0.0, 0.0, 0.0, 1.0]) {
                let old = std::mem::replace(&mut self.vol_rt, new_rt);
                destroy_rt(gl, old);
            }
        }
    }

    #[cfg(feature = "portable")]
    pub unsafe fn poll_hot_reload(&mut self, _gl: &glow::Context) {}

    #[cfg(not(feature = "portable"))]
    pub unsafe fn poll_hot_reload(&mut self, gl: &glow::Context) {
        if self.last_hot_check.elapsed().as_millis() < 400 {
            return;
        }
        self.last_hot_check = Instant::now();
        let mut changed = false;
        if let Ok(rd) = fs::read_dir(&self.shaders_dir) {
            for ent in rd.flatten() {
                if let Ok(md) = ent.metadata() {
                    if let Ok(mt) = md.modified() {
                        let p = ent.path();
                        if self.shader_mtimes.get(&p) != Some(&mt) {
                            self.shader_mtimes.insert(p, mt);
                            changed = true;
                        }
                    }
                }
            }
        }
        if !changed { return; }

        let t0 = Instant::now();
        let sd = &self.shaders_dir;
        let td = self.hw.tier_define;
        let try_swap = |dst: &mut glow::Program, v: &str, f: &str| {
            match compile_program_files(gl, &sd.join(v), &sd.join(f), td) {
                Ok(new_p) => {
                    gl.delete_program(*dst);
                    *dst = new_p;
                }
                Err(e) => eprintln!("[Hot-Reload] Keeping previous {f}: {e}"),
            }
        };
        try_swap(&mut self.prog_sky,        "fullscreen.vert", "sky_dome.frag");
        try_swap(&mut self.prog_sky_bg,     "fullscreen.vert", "sky_bg.frag");
        try_swap(&mut self.prog_vol,        "fullscreen.vert", "volumetric_half.frag");
        try_swap(&mut self.prog_ocean_grid, "ocean_grid.vert", "ocean_grid.frag");
        try_swap(&mut self.prog_under,      "fullscreen.vert", "world_underwater.frag");
        try_swap(&mut self.prog_fish,  "skin_fish.vert",  "skin_fish.frag");
        try_swap(&mut self.prog_life,  "life.vert",       "life.frag");
        try_swap(&mut self.prog_part,  "particle.vert",   "particle.frag");
        self.upload_static_uniforms(gl);
        self.force_sky_refresh = true;
        println!("[Hot-Reload] Shaders reloaded in {:.1} ms", t0.elapsed().as_secs_f32() * 1000.0);
    }

    pub unsafe fn render(
        &mut self,
        gl: &glow::Context,
        fish: &FlyingFishController,
        ocean: &OceanState,
        settings: &Settings,
        elapsed: f32,
        dt: f32,
    ) {
        self.fish_rig.update_pose(fish, elapsed);

        let dx_world = fish.pos[0] - self.prev_fish_x;
        let dz_world = fish.pos[2] - self.prev_fish_z;
        self.prev_fish_x = fish.pos[0];
        self.prev_fish_z = fish.pos[2];

        // 3-DOMAIN STATE MACHINE with clean hysteresis:
        //   0 = Underwater  (< wave - 0.14m)
        //   1 = WaterMirror (transition & Hop-Hop skipping zone: 0m .. 4.2m above wave)
        //   2 = Sky         (high aerial flight > 4.6m above wave)
        let cam_wave_y = ocean.sample_surface(fish.cam_pos[0], fish.cam_pos[2], elapsed).height;
        let cam_alt = fish.cam_pos[1] - cam_wave_y;
        let prev_domain = self.current_domain;
        let domain = match prev_domain {
            Domain::Underwater => {
                if cam_alt >= 0.10 || fish.hop_hop_active {
                    if cam_alt >= 4.6 { Domain::Sky } else { Domain::WaterMirror }
                } else {
                    Domain::Underwater
                }
            }
            Domain::WaterMirror => {
                if cam_alt < -0.15 && !fish.hop_hop_active {
                    Domain::Underwater
                } else if cam_alt >= 4.6 {
                    Domain::Sky
                } else {
                    Domain::WaterMirror
                }
            }
            Domain::Sky => {
                if cam_alt < -0.15 && !fish.hop_hop_active {
                    Domain::Underwater
                } else if cam_alt < 3.8 {
                    Domain::WaterMirror
                } else {
                    Domain::Sky
                }
            }
        };
        self.current_domain = domain;
        let cam_above = domain != Domain::Underwater;
        if cam_above {
            self.time_in_under = 0.0;
        } else {
            self.time_in_under += dt;
        }

        let active_splashes = ocean.count_active_splashes(elapsed);
        let (hero_splashes, max_splash_h) = ocean.pack_hero_splashes(elapsed);
        let splash_just_fired = fish.splash_impulse.abs() > 0.01;
        let near_surface = (fish.pos[1] - cam_wave_y).abs() < 2.6 || splash_just_fired || active_splashes > 0;
        if near_surface {
            self.pde_active_timer = HIBERNATE_DELAY_SEC;
        } else {
            self.pde_active_timer = (self.pde_active_timer - dt).max(0.0);
        }

        gl.disable(glow::DEPTH_TEST);
        gl.disable(glow::BLEND);
        gl.bind_vertex_array(Some(self.empty_vao));

        // PASS 1 & 2: Wave PDE + MilkDrop Oil Feedback (Fixed 120 Hz timestep, hibernates after 6s calm/deep!)
        // Accumulates fish displacement & splash impulse across high-FPS frames so 30, 60, 144, and 500 FPS
        // produce 100% identical ripple speed and MilkDrop oil flow!
        self.pde_dx += dx_world;
        self.pde_dz += dz_world;
        if fish.splash_impulse.abs() > self.pde_splash_imp.abs() {
            self.pde_splash_imp = fish.splash_impulse;
            self.pde_splash_rad = fish.splash_radius;
        }
        if self.pde_active_timer > 0.0 {
            const PDE_STEP: f32 = 1.0 / 120.0;
            self.pde_accum = (self.pde_accum + dt).min(PDE_STEP * 4.0);
            let mut steps: i32 = 0;
            if self.pde_accum >= PDE_STEP {
                let step_dx = self.pde_dx;
                let step_dz = self.pde_dz;
                let step_imp = self.pde_splash_imp;
                let step_rad = self.pde_splash_rad;
                self.pde_dx = 0.0;
                self.pde_dz = 0.0;
                self.pde_splash_imp = 0.0;

                gl.use_program(Some(self.prog_wave));
                gl.viewport(0, 0, SIM_RES, SIM_RES);
                u2f(gl, self.prog_wave, "uTexel", 1.0 / SIM_RES as f32, 1.0 / SIM_RES as f32);
                u1f(gl, self.prog_wave, "uFishHeight", fish.pos[1]);
                u1f(gl, self.prog_wave, "uFishSpeed", fish.speed);
                u1f(gl, self.prog_wave, "uTime", elapsed);

                while self.pde_accum >= PDE_STEP && steps < 4 {
                    gl.bind_framebuffer(glow::FRAMEBUFFER, Some(self.wave_b.fbo));
                    gl.active_texture(glow::TEXTURE0);
                    gl.bind_texture(glow::TEXTURE_2D, Some(self.wave_a.tex));
                    u1i(gl, self.prog_wave, "uWavePrev", 0);
                    u2f(
                        gl, self.prog_wave, "uWorldDelta",
                        if steps == 0 { step_dx / WAVE_WORLD_SIZE } else { 0.0 },
                        if steps == 0 { step_dz / WAVE_WORLD_SIZE } else { 0.0 },
                    );
                    u1f(gl, self.prog_wave, "uSplashImpulse", if steps == 0 { step_imp } else { 0.0 });
                    u1f(gl, self.prog_wave, "uSplashRadius", step_rad);
                    gl.draw_arrays(glow::TRIANGLES, 0, 3);
                    std::mem::swap(&mut self.wave_a, &mut self.wave_b);
                    self.pde_accum -= PDE_STEP;
                    steps += 1;
                }

                if cam_above || self.time_in_under < HIBERNATE_DELAY_SEC {
                    let oil_dt = (steps as f32) * PDE_STEP;
                    gl.use_program(Some(self.prog_oil));
                    gl.bind_framebuffer(glow::FRAMEBUFFER, Some(self.oil_b.fbo));
                    gl.viewport(0, 0, SIM_RES, SIM_RES);
                    gl.active_texture(glow::TEXTURE0); gl.bind_texture(glow::TEXTURE_2D, Some(self.oil_a.tex));  u1i(gl, self.prog_oil, "uPrevOil", 0);
                    gl.active_texture(glow::TEXTURE1); gl.bind_texture(glow::TEXTURE_2D, Some(self.wave_a.tex)); u1i(gl, self.prog_oil, "uWaveTex", 1);
                    u2f(gl, self.prog_oil, "uTexel", 1.0 / SIM_RES as f32, 1.0 / SIM_RES as f32);
                    u2f(gl, self.prog_oil, "uWorldDelta", step_dx / WAVE_WORLD_SIZE, step_dz / WAVE_WORLD_SIZE);
                    u1f(gl, self.prog_oil, "uTime", elapsed);
                    u1f(gl, self.prog_oil, "uDt", oil_dt);
                    u1f(gl, self.prog_oil, "uFishHeight", fish.pos[1]);
                    u1f(gl, self.prog_oil, "uFishSpeed", fish.speed);
                    u1f(gl, self.prog_oil, "uOilStrength", settings.oil_strength);
                    gl.draw_arrays(glow::TRIANGLES, 0, 3);
                    std::mem::swap(&mut self.oil_a, &mut self.oil_b);
                }
            }
        } else {
            self.pde_accum = 0.0;
            self.pde_dx = 0.0;
            self.pde_dz = 0.0;
            self.pde_splash_imp = 0.0;
            self.pde_hibernated_frames += 1;
        }

        // PASS 2B: Live Hybrid MilkDrop Sky Dome (4-slice Scissor Amortized Update!)
        // Instead of redrawing all 1024x512 sky pixels in a single heavy frame (which spikes p99 and drops VSync),
        // we amortize across 4 horizontal bands per cycle -> 4x lower frame spike, butter-smooth 60 FPS lock!
        let sky_needed = cam_above || (fish.cam_pos[1] > -5.5 && self.time_in_under <= 5.0);
        let slices_per_sec = if cam_above {
            self.hw.sky_hz_surface * 2.0 // e.g. 40 slices/s = 10 full smooth domes/sec with 1/4th peak cost!
        } else {
            self.hw.sky_hz_under * 2.0
        };
        if self.force_sky_refresh {
            gl.use_program(Some(self.prog_sky));
            gl.bind_framebuffer(glow::FRAMEBUFFER, Some(self.sky_rt.fbo));
            gl.viewport(0, 0, self.sky_rt.w, self.sky_rt.h);
            u1f(gl, self.prog_sky, "uTime", elapsed);
            u3f(gl, self.prog_sky, "uCamPos", fish.cam_pos);
            u1i(gl, self.prog_sky, "uThemeMode", settings.theme_mode);
            gl.draw_arrays(glow::TRIANGLES, 0, 3);
            self.last_sky_update = elapsed;
            self.force_sky_refresh = false;
            self.sky_slice = 0;
            self.sky_updates += 1;
        } else if sky_needed && !splash_just_fired && (elapsed - self.last_sky_update) >= (1.0 / slices_per_sec) {
            let num_slices = 4;
            let slice_h = self.sky_rt.h / num_slices;
            let y0 = self.sky_slice * slice_h;
            let h = if self.sky_slice == num_slices - 1 { self.sky_rt.h - y0 } else { slice_h };

            gl.use_program(Some(self.prog_sky));
            gl.bind_framebuffer(glow::FRAMEBUFFER, Some(self.sky_rt.fbo));
            gl.viewport(0, 0, self.sky_rt.w, self.sky_rt.h);
            gl.enable(glow::SCISSOR_TEST);
            gl.scissor(0, y0, self.sky_rt.w, h);
            u1f(gl, self.prog_sky, "uTime", elapsed);
            u3f(gl, self.prog_sky, "uCamPos", fish.cam_pos);
            u1i(gl, self.prog_sky, "uThemeMode", settings.theme_mode);
            gl.draw_arrays(glow::TRIANGLES, 0, 3);
            gl.disable(glow::SCISSOR_TEST);

            self.sky_slice = (self.sky_slice + 1) % num_slices;
            self.last_sky_update = elapsed;
            self.sky_updates += 1;
        }

        // Camera matrices
        let aspect = self.width as f32 / (self.height.max(1) as f32);
        let fov_rad = fish.cam_fov_deg.to_radians();
        let tan_half_fov = (fov_rad * 0.5).tan();
        let mut basis = CamBasis::default();
        let proj = mat4_perspective(fov_rad, aspect, 0.1, 1600.0);
        let view = mat4_look_at(fish.cam_pos, fish.cam_target, fish.cam_up, &mut basis);
        let view_proj = mat4_mul(&proj, &view);

        // Strict sign-locked cam pos for shaders that branch on uCamPos.y >= 0.0 (volumetric, kelp, wildlife)
        let vol_cam_pos = [
            fish.cam_pos[0],
            if cam_above { fish.cam_pos[1].max(0.05) } else { fish.cam_pos[1].min(-0.05) },
            fish.cam_pos[2],
        ];
        // Real physical cam pos for 3D wave heightfield intersection (allows seeing 1.5m wave crests from inside a trough!)
        let domain_cam_pos = fish.cam_pos;

        // PASS 2C: Domain-Aware Volumetric Pass
        // - Underwater: every frame (smooth god-rays)
        // - Sky (High): every frame (lush drifting volumetric clouds)
        // - WaterMirror (Transition & Hop-Hop): throttled to 10 Hz & skipped on splash frames -> huge GPU headroom!
        let domain_changed = prev_domain != domain;
        let vol_needed = match domain {
            Domain::Underwater | Domain::Sky => true,
            Domain::WaterMirror => domain_changed || (!splash_just_fired && (elapsed - self.last_vol_update) >= 0.10),
        };
        if vol_needed {
            gl.use_program(Some(self.prog_vol));
            gl.bind_framebuffer(glow::FRAMEBUFFER, Some(self.vol_rt.fbo));
            gl.viewport(0, 0, self.vol_rt.w, self.vol_rt.h);
            u2f(gl, self.prog_vol, "uResolution", self.vol_rt.w as f32, self.vol_rt.h as f32);
            u1f(gl, self.prog_vol, "uTime", elapsed);
            u3f(gl, self.prog_vol, "uCamPos", vol_cam_pos);
            u3f(gl, self.prog_vol, "uCamForward", basis.forward);
            u3f(gl, self.prog_vol, "uCamRight", basis.right);
            u3f(gl, self.prog_vol, "uCamUp", basis.up);
            u1f(gl, self.prog_vol, "uFov", tan_half_fov);
            u1f(gl, self.prog_vol, "uCloudStrength", settings.cloud_strength);
            u1i(gl, self.prog_vol, "uThemeMode", settings.theme_mode);
            gl.draw_arrays(glow::TRIANGLES, 0, 3);
            self.last_vol_update = elapsed;
        }

        // Upload live 2-Cascade 64x64 JONSWAP IFFT Displacement & Gradient Maps (128 KB total -> <0.04 ms!)
        upload_fft_tex(gl, self.fft_disp0, &ocean.fft.cascades[0].disp_rgba);
        upload_fft_tex(gl, self.fft_grad0, &ocean.fft.cascades[0].grad_rgba);
        upload_fft_tex(gl, self.fft_disp1, &ocean.fft.cascades[1].disp_rgba);
        upload_fft_tex(gl, self.fft_grad1, &ocean.fft.cascades[1].grad_rgba);

        // PASS 3A / 3B: Surface (Sky Backdrop + 3D IFFT Projected Grid) vs Underwater World Shader
        gl.bind_framebuffer(glow::FRAMEBUFFER, None);
        gl.viewport(0, 0, self.width, self.height);
        gl.clear(glow::DEPTH_BUFFER_BIT);

        if cam_above {
            // 3A-1: Clean 360-deg Sky Backdrop + Volumetric Clouds (depth = 1.0, depth_write off)
            gl.disable(glow::DEPTH_TEST);
            gl.depth_mask(false);
            gl.use_program(Some(self.prog_sky_bg));
            gl.active_texture(glow::TEXTURE0); gl.bind_texture(glow::TEXTURE_2D, Some(self.sky_rt.tex)); u1i(gl, self.prog_sky_bg, "uSkyTex", 0);
            gl.active_texture(glow::TEXTURE1); gl.bind_texture(glow::TEXTURE_2D, Some(self.vol_rt.tex)); u1i(gl, self.prog_sky_bg, "uVolTex", 1);
            u2f(gl, self.prog_sky_bg, "uResolution", self.width as f32, self.height as f32);
            u3f(gl, self.prog_sky_bg, "uCamForward", basis.forward);
            u3f(gl, self.prog_sky_bg, "uCamRight", basis.right);
            u3f(gl, self.prog_sky_bg, "uCamUp", basis.up);
            u1f(gl, self.prog_sky_bg, "uFov", tan_half_fov);
            gl.bind_vertex_array(Some(self.empty_vao));
            gl.draw_arrays(glow::TRIANGLES, 0, 3);

            // 3A-2: 3D Displaced JONSWAP IFFT Projected Grid Ocean + Acerola PBR Lighting
            let proj_grid = compute_projected_grid(
                domain_cam_pos,
                basis.forward,
                fov_rad,
                aspect,
                ocean.max_wave_height.max(1.2),
            );
            if proj_grid.visible {
                gl.enable(glow::DEPTH_TEST);
                gl.depth_func(glow::LESS);
                gl.depth_mask(true);
                gl.disable(glow::CULL_FACE);

                let p = self.prog_ocean_grid;
                gl.use_program(Some(p));
                gl.active_texture(glow::TEXTURE0); gl.bind_texture(glow::TEXTURE_2D, Some(self.fft_disp0));  u1i(gl, p, "uDisp0", 0);
                gl.active_texture(glow::TEXTURE1); gl.bind_texture(glow::TEXTURE_2D, Some(self.fft_grad0));  u1i(gl, p, "uGrad0", 1);
                gl.active_texture(glow::TEXTURE2); gl.bind_texture(glow::TEXTURE_2D, Some(self.fft_disp1));  u1i(gl, p, "uDisp1", 2);
                gl.active_texture(glow::TEXTURE3); gl.bind_texture(glow::TEXTURE_2D, Some(self.fft_grad1));  u1i(gl, p, "uGrad1", 3);
                gl.active_texture(glow::TEXTURE4); gl.bind_texture(glow::TEXTURE_2D, Some(self.wave_a.tex)); u1i(gl, p, "uWaveTex", 4);
                gl.active_texture(glow::TEXTURE5); gl.bind_texture(glow::TEXTURE_2D, Some(self.oil_a.tex));  u1i(gl, p, "uOilTex", 5);
                gl.active_texture(glow::TEXTURE6); gl.bind_texture(glow::TEXTURE_2D, Some(self.sky_rt.tex)); u1i(gl, p, "uSkyTex", 6);

                um4(gl, p, "uViewProj", &view_proj);
                um4(gl, p, "uProjInvVp", &proj_grid.proj_inv_vp);
                u3f(gl, p, "uCamPos", domain_cam_pos);
                u3f(gl, p, "uFishPos", fish.pos);
                u1f(gl, p, "uTime", elapsed);
                u1f(gl, p, "uWaveWorldSize", WAVE_WORLD_SIZE);
                u1f(gl, p, "uOilStrength", settings.oil_strength);
                u1i(gl, p, "uActiveSplashes", active_splashes);
                u1i(gl, p, "uDomainMode", if domain == Domain::Sky { 2 } else { 1 });
                u2f(gl, p, "uCascadeL", CASCADE_L[0], CASCADE_L[1]);
                if let Some(l) = gl.get_uniform_location(p, "uGridBounds") {
                    gl.uniform_4_f32(Some(&l), proj_grid.bounds[0], proj_grid.bounds[1], proj_grid.bounds[2], proj_grid.bounds[3]);
                }
                if let Some(l) = gl.get_uniform_location(p, "uWind") {
                    gl.uniform_4_f32(Some(&l), ocean.wind_dir[0], ocean.wind_dir[1], ocean.wind_strength, ocean.wave_steepness);
                }
                if let Some(l) = gl.get_uniform_location(p, "uOceanBounds") {
                    gl.uniform_4_f32(Some(&l), ocean.max_wave_height, max_splash_h, ocean.big_wave_blend, 0.0);
                }
                if let Some(l) = gl.get_uniform_location(p, "uHeroSplash") {
                    gl.uniform_4_f32_slice(Some(&l), &hero_splashes);
                }
                if let Some(l) = gl.get_uniform_location(p, "uSplashEvents") {
                    gl.uniform_4_f32_slice(Some(&l), &ocean.splash_ring);
                }

                gl.bind_vertex_array(Some(self.grid_mesh.vao));
                gl.draw_elements(glow::TRIANGLES, self.grid_mesh.index_count, glow::UNSIGNED_INT, 0);
                gl.bind_vertex_array(Some(self.empty_vao));
            }
        } else {
            gl.enable(glow::DEPTH_TEST);
            gl.depth_func(glow::ALWAYS);
            gl.depth_mask(true);
            gl.use_program(Some(self.prog_under));
            gl.active_texture(glow::TEXTURE0); gl.bind_texture(glow::TEXTURE_2D, Some(self.wave_a.tex)); u1i(gl, self.prog_under, "uWaveTex", 0);
            gl.active_texture(glow::TEXTURE1); gl.bind_texture(glow::TEXTURE_2D, Some(self.sky_rt.tex)); u1i(gl, self.prog_under, "uSkyTex", 1);
            gl.active_texture(glow::TEXTURE2); gl.bind_texture(glow::TEXTURE_2D, Some(self.vol_rt.tex)); u1i(gl, self.prog_under, "uVolTex", 2);
            gl.active_texture(glow::TEXTURE3); gl.bind_texture(glow::TEXTURE_2D, Some(self.fft_grad0));  u1i(gl, self.prog_under, "uGrad0", 3);
            gl.active_texture(glow::TEXTURE4); gl.bind_texture(glow::TEXTURE_2D, Some(self.fft_grad1));  u1i(gl, self.prog_under, "uGrad1", 4);
            u2f(gl, self.prog_under, "uCascadeL", CASCADE_L[0], CASCADE_L[1]);
            u2f(gl, self.prog_under, "uResolution", self.width as f32, self.height as f32);
            u1f(gl, self.prog_under, "uTime", elapsed);
            u3f(gl, self.prog_under, "uCamPos", domain_cam_pos);
            u3f(gl, self.prog_under, "uCamForward", basis.forward);
            u3f(gl, self.prog_under, "uCamRight", basis.right);
            u3f(gl, self.prog_under, "uCamUp", basis.up);
            u1f(gl, self.prog_under, "uFov", tan_half_fov);
            um4(gl, self.prog_under, "uViewProj", &view_proj);
            u3f(gl, self.prog_under, "uFishPos", fish.pos);
            u1f(gl, self.prog_under, "uWaveWorldSize", WAVE_WORLD_SIZE);
            u1f(gl, self.prog_under, "uWaterStrength", settings.water_strength);
            u1i(gl, self.prog_under, "uThemeMode", settings.theme_mode);
            u1i(gl, self.prog_under, "uActiveSplashes", active_splashes);
            if let Some(l) = gl.get_uniform_location(self.prog_under, "uWind") {
                gl.uniform_4_f32(Some(&l), ocean.wind_dir[0], ocean.wind_dir[1], ocean.wind_strength, ocean.wave_steepness);
            }
            if let Some(l) = gl.get_uniform_location(self.prog_under, "uOceanBounds") {
                gl.uniform_4_f32(Some(&l), ocean.max_wave_height, max_splash_h, ocean.big_wave_blend, 0.0);
            }
            if let Some(l) = gl.get_uniform_location(self.prog_under, "uSplashEvents") {
                gl.uniform_4_f32_slice(Some(&l), &ocean.splash_ring);
            }
            gl.draw_arrays(glow::TRIANGLES, 0, 3);
        }

        gl.depth_func(glow::LESS);
        gl.depth_mask(true);
        gl.enable(glow::DEPTH_TEST);
        gl.enable(glow::BLEND);
        gl.blend_func_separate(glow::SRC_ALPHA, glow::ONE_MINUS_SRC_ALPHA, glow::ZERO, glow::ONE);

        // PASS 4: Abyssal Garden + Bio-Fourier 3D Creatures (100% skipped above water!)
        if !cam_above {
            gl.active_texture(glow::TEXTURE0);
            gl.bind_texture(glow::TEXTURE_2D, Some(self.garden_skin));

            gl.use_program(Some(self.prog_kelp));
            u1i(gl, self.prog_kelp, "uGardenSkin", 0);
            um4(gl, self.prog_kelp, "uViewProj", &view_proj);
            u3f(gl, self.prog_kelp, "uCamPos", vol_cam_pos);
            u1f(gl, self.prog_kelp, "uTime", elapsed);
            gl.bind_vertex_array(Some(self.kelp.vao));
            gl.draw_elements_instanced(glow::TRIANGLES, self.kelp.index_count, glow::UNSIGNED_SHORT, 0, self.kelp.instance_count);

            gl.use_program(Some(self.prog_life));
            u1i(gl, self.prog_life, "uGardenSkin", 0);
            um4(gl, self.prog_life, "uViewProj", &view_proj);
            u3f(gl, self.prog_life, "uCamPos", vol_cam_pos);
            u1f(gl, self.prog_life, "uTime", elapsed);

            gl.bind_vertex_array(Some(self.wildlife.coral.vao));
            gl.draw_elements_instanced(glow::TRIANGLES, self.wildlife.coral.index_count, glow::UNSIGNED_SHORT, 0, self.wildlife.coral.instance_count);

            gl.bind_vertex_array(Some(self.wildlife.school.vao));
            gl.draw_elements_instanced(glow::TRIANGLES, self.wildlife.school.index_count, glow::UNSIGNED_SHORT, 0, self.wildlife.school.instance_count);

            gl.bind_texture(glow::TEXTURE_2D, Some(self.manta_skin));
            gl.bind_vertex_array(Some(self.wildlife.manta.vao));
            gl.draw_elements_instanced(glow::TRIANGLES, self.wildlife.manta.index_count, glow::UNSIGNED_SHORT, 0, self.wildlife.manta.instance_count);

            gl.bind_texture(glow::TEXTURE_2D, Some(self.jelly_skin));
            gl.depth_mask(false);
            gl.bind_vertex_array(Some(self.wildlife.jelly.vao));
            gl.draw_elements_instanced(glow::TRIANGLES, self.wildlife.jelly.index_count, glow::UNSIGNED_SHORT, 0, self.wildlife.jelly.instance_count);
            gl.depth_mask(true);
        }

        // PASS 5: Articulated Crystal Flying Fish (1-tap uSkyTex reflection)
        gl.use_program(Some(self.prog_fish));
        gl.active_texture(glow::TEXTURE0); gl.bind_texture(glow::TEXTURE_2D, Some(self.fish_skin)); u1i(gl, self.prog_fish, "uSkinTex", 0);
        gl.active_texture(glow::TEXTURE1); gl.bind_texture(glow::TEXTURE_2D, Some(self.sky_rt.tex)); u1i(gl, self.prog_fish, "uSkyTex", 1);
        um4(gl, self.prog_fish, "uViewProj", &view_proj);
        u1f(gl, self.prog_fish, "uTime", elapsed);
        u3f(gl, self.prog_fish, "uCamPos", fish.cam_pos);
        u1i(gl, self.prog_fish, "uThemeMode", settings.theme_mode);

        let draw_fish = |is_refl: bool| {
            u1f(gl, self.prog_fish, "uReflection", if is_refl { 1.0 } else { 0.0 });
            for part in &self.fish_rig.parts {
                gl.bind_vertex_array(Some(part.vao));
                um4(gl, self.prog_fish, "uPartWorld", &part.world_mat);
                gl.draw_elements(glow::TRIANGLES, part.index_count, glow::UNSIGNED_SHORT, 0);
            }
        };
        if cam_above && fish.pos[1] > -0.35 {
            gl.depth_mask(false);
            draw_fish(true);
            gl.depth_mask(true);
        }
        draw_fish(false);

        // PASS 6: Instanced 3D Velocity-Stretched Spherical Impostor Droplets & Bubbles (1 draw call!)
        if fish.active_particles > 0 {
            gl.depth_mask(false);
            gl.use_program(Some(self.prog_part));
            gl.active_texture(glow::TEXTURE0);
            gl.bind_texture(glow::TEXTURE_2D, Some(self.sky_rt.tex));
            u1i(gl, self.prog_part, "uSkyTex", 0);
            gl.bind_vertex_array(Some(self.particle_vao));
            gl.bind_buffer(glow::ARRAY_BUFFER, Some(self.particle_vbo));
            gl.buffer_sub_data_u8_slice(
                glow::ARRAY_BUFFER,
                0,
                as_u8_slice(&fish.particle_buffer[..fish.active_particles * PARTICLE_STRIDE_FLOATS]),
            );
            um4(gl, self.prog_part, "uViewProj", &view_proj);
            u3f(gl, self.prog_part, "uCamPos", fish.cam_pos);
            u3f(gl, self.prog_part, "uCamRight", basis.right);
            u3f(gl, self.prog_part, "uCamUp", basis.up);
            gl.draw_arrays_instanced(glow::TRIANGLES, 0, 6, fish.active_particles as i32);
            gl.depth_mask(true);
        }
    }
}

unsafe fn u1i(gl: &glow::Context, p: glow::Program, name: &str, v: i32) {
    if let Some(l) = gl.get_uniform_location(p, name) { gl.uniform_1_i32(Some(&l), v); }
}
unsafe fn u1f(gl: &glow::Context, p: glow::Program, name: &str, v: f32) {
    if let Some(l) = gl.get_uniform_location(p, name) { gl.uniform_1_f32(Some(&l), v); }
}
unsafe fn u2f(gl: &glow::Context, p: glow::Program, name: &str, x: f32, y: f32) {
    if let Some(l) = gl.get_uniform_location(p, name) { gl.uniform_2_f32(Some(&l), x, y); }
}
unsafe fn u3f(gl: &glow::Context, p: glow::Program, name: &str, v: [f32; 3]) {
    if let Some(l) = gl.get_uniform_location(p, name) { gl.uniform_3_f32(Some(&l), v[0], v[1], v[2]); }
}
unsafe fn um4(gl: &glow::Context, p: glow::Program, name: &str, m: &[f32; 16]) {
    if let Some(l) = gl.get_uniform_location(p, name) { gl.uniform_matrix_4_f32_slice(Some(&l), false, m); }
}
