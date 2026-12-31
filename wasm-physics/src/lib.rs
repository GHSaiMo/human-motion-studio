//! Zero-dependency Rust -> WebAssembly XPBD Cloth & Soft-Attachment Solver.
//!
//! Designed for locked 60+ FPS cloth drape and zero-clipping collision against
//! animated human body tapered capsules inside Three.js with zero per-frame JS allocations.
//!
//! Key anti-clipping, anti-buckling & performance features:
//! - True tapered round-cone capsules (`[ax, ay, az, bx, by, bz, r_a, r_b_encoded]`)
//! - Cloth-AABB active-capsule culling + precomputed per-substep cone constants
//! - Continuous substep interpolation of both pin targets and moving body capsules
//! - Soft-tethered yoke vertices (`0 < PIN_WEIGHT < 1`): keep waistbands/yokes flat and
//!   free of Run/Dance bunching while remaining 100% collidable over hips/Under_Shorts
//! - 3 constraint classes: structural (0), panel bend (1), crisp pleat-crease (2)
//! - Interleaved + post-constraint collision projection with impulse absorption & air drag
//!
//! Build both SIMD128 and scalar targets via `wasm-physics/build.sh`.

#![allow(clippy::needless_range_loop)]

const MAX_PARTICLES: usize = 4096;
const MAX_CONSTRAINTS: usize = 24576;
const MAX_TRIANGLES: usize = 8192;
const MAX_CAPSULES: usize = 64;

// Flat buffers residing in static WASM linear memory so JS can read/write directly
// via Float32Array/Uint32Array views with zero copies.
static mut POS: [f32; MAX_PARTICLES * 3] = [0.0; MAX_PARTICLES * 3];
static mut PREV_POS: [f32; MAX_PARTICLES * 3] = [0.0; MAX_PARTICLES * 3];
static mut PIN_TARGET: [f32; MAX_PARTICLES * 3] = [0.0; MAX_PARTICLES * 3];
static mut PREV_PIN_TARGET: [f32; MAX_PARTICLES * 3] = [0.0; MAX_PARTICLES * 3];
static mut NORMALS: [f32; MAX_PARTICLES * 3] = [0.0; MAX_PARTICLES * 3];
static mut INV_MASS: [f32; MAX_PARTICLES] = [0.0; MAX_PARTICLES];
// 0.0 = free, 1.0 = hard pin (INV_MASS == 0), 0.0 < w < 1.0 = soft-tethered yoke vertex
static mut PIN_WEIGHT: [f32; MAX_PARTICLES] = [0.0; MAX_PARTICLES];

// Distance constraints: (idx_a, idx_b), rest_length, kind (0=structural, 1=bend, 2=pleat-crease)
static mut C_IDX_A: [u32; MAX_CONSTRAINTS] = [0; MAX_CONSTRAINTS];
static mut C_IDX_B: [u32; MAX_CONSTRAINTS] = [0; MAX_CONSTRAINTS];
static mut C_REST: [f32; MAX_CONSTRAINTS] = [0.0; MAX_CONSTRAINTS];
static mut C_KIND: [u8; MAX_CONSTRAINTS] = [0; MAX_CONSTRAINTS];

// Triangle indices for fast in-WASM smooth normal recomputation
static mut TRI_INDICES: [u32; MAX_TRIANGLES * 3] = [0; MAX_TRIANGLES * 3];

// Body collision tapered capsules: [ax, ay, az, bx, by, bz, r_a, r_b_encoded] * MAX_CAPSULES
static mut CAPSULES: [f32; MAX_CAPSULES * 8] = [0.0; MAX_CAPSULES * 8];
static mut PREV_CAPSULES: [f32; MAX_CAPSULES * 8] = [0.0; MAX_CAPSULES * 8];

// Per-substep active precomputed capsules (culled against cloth AABB for O(1) skip of far limbs)
// Layout (16 f32s per active capsule):
// [0..3]=A, [3..6]=AB, [6]=ra, [7]=rb, [8..11]=unit u, [11]=ab_len, [12]=ab_len_sq,
// [13]=sin_a, [14]=cos_a, [15]=tan_a
static mut ACT_CAPS: [f32; MAX_CAPSULES * 16] = [0.0; MAX_CAPSULES * 16];
// [minX, maxX, minY, maxY, minZ, maxZ]
static mut ACT_AABB: [f32; MAX_CAPSULES * 6] = [0.0; MAX_CAPSULES * 6];
// mode: 0 = sphere, 1 = uniform/inward capsule, 2 = tapered cone
static mut ACT_MODE: [u8; MAX_CAPSULES] = [0; MAX_CAPSULES];
static mut ACT_INWARD: [u8; MAX_CAPSULES] = [0; MAX_CAPSULES];
static mut NUM_ACTIVE_CAPS: usize = 0;

static mut BODY_CENTER_X: f32 = 0.0;
static mut BODY_CENTER_Z: f32 = 0.0;

static mut NUM_PARTICLES: usize = 0;
static mut NUM_CONSTRAINTS: usize = 0;
static mut NUM_TRIANGLES: usize = 0;
static mut NUM_CAPSULES: usize = 0;
static mut HAS_PREV_STATE: bool = false;
static mut SIM_TIME: f32 = 0.0;

use core::ptr::addr_of_mut;

#[no_mangle]
pub extern "C" fn get_pos_ptr() -> *mut f32 {
    addr_of_mut!(POS).cast::<f32>()
}

#[no_mangle]
pub extern "C" fn get_prev_pos_ptr() -> *mut f32 {
    addr_of_mut!(PREV_POS).cast::<f32>()
}

#[no_mangle]
pub extern "C" fn get_pin_target_ptr() -> *mut f32 {
    addr_of_mut!(PIN_TARGET).cast::<f32>()
}

#[no_mangle]
pub extern "C" fn get_normals_ptr() -> *mut f32 {
    addr_of_mut!(NORMALS).cast::<f32>()
}

#[no_mangle]
pub extern "C" fn get_inv_mass_ptr() -> *mut f32 {
    addr_of_mut!(INV_MASS).cast::<f32>()
}

#[no_mangle]
pub extern "C" fn get_pin_weight_ptr() -> *mut f32 {
    addr_of_mut!(PIN_WEIGHT).cast::<f32>()
}

#[no_mangle]
pub extern "C" fn get_c_idx_a_ptr() -> *mut u32 {
    addr_of_mut!(C_IDX_A).cast::<u32>()
}

#[no_mangle]
pub extern "C" fn get_c_idx_b_ptr() -> *mut u32 {
    addr_of_mut!(C_IDX_B).cast::<u32>()
}

#[no_mangle]
pub extern "C" fn get_c_rest_ptr() -> *mut f32 {
    addr_of_mut!(C_REST).cast::<f32>()
}

#[no_mangle]
pub extern "C" fn get_c_kind_ptr() -> *mut u8 {
    addr_of_mut!(C_KIND).cast::<u8>()
}

#[no_mangle]
pub extern "C" fn get_tri_indices_ptr() -> *mut u32 {
    addr_of_mut!(TRI_INDICES).cast::<u32>()
}

#[no_mangle]
pub extern "C" fn get_capsules_ptr() -> *mut f32 {
    addr_of_mut!(CAPSULES).cast::<f32>()
}

#[no_mangle]
pub extern "C" fn get_max_particles() -> u32 {
    MAX_PARTICLES as u32
}

#[no_mangle]
pub extern "C" fn get_max_constraints() -> u32 {
    MAX_CONSTRAINTS as u32
}

#[no_mangle]
pub extern "C" fn get_max_capsules() -> u32 {
    MAX_CAPSULES as u32
}

#[no_mangle]
pub extern "C" fn configure(
    num_particles: u32,
    num_constraints: u32,
    num_triangles: u32,
    num_capsules: u32,
) {
    unsafe {
        NUM_PARTICLES = (num_particles as usize).min(MAX_PARTICLES);
        NUM_CONSTRAINTS = (num_constraints as usize).min(MAX_CONSTRAINTS);
        NUM_TRIANGLES = (num_triangles as usize).min(MAX_TRIANGLES);
        NUM_CAPSULES = (num_capsules as usize).min(MAX_CAPSULES);
        for i in 0..NUM_PARTICLES {
            PIN_WEIGHT[i] = 0.0;
        }
        HAS_PREV_STATE = false;
    }
}

#[no_mangle]
pub extern "C" fn set_capsule_count(num_capsules: u32) {
    unsafe {
        let next = (num_capsules as usize).min(MAX_CAPSULES);
        if next != NUM_CAPSULES {
            HAS_PREV_STATE = false;
        }
        NUM_CAPSULES = next;
    }
}

#[no_mangle]
pub extern "C" fn reset_velocities() {
    unsafe {
        let n = NUM_PARTICLES * 3;
        for i in 0..n {
            PREV_POS[i] = POS[i];
        }
    }
}

#[no_mangle]
pub extern "C" fn sync_prev_state() {
    unsafe {
        let np3 = NUM_PARTICLES * 3;
        for i in 0..np3 {
            PREV_PIN_TARGET[i] = PIN_TARGET[i];
        }
        let nc8 = NUM_CAPSULES * 8;
        for i in 0..nc8 {
            PREV_CAPSULES[i] = CAPSULES[i];
        }
        HAS_PREV_STATE = true;
    }
}

#[inline(always)]
unsafe fn solve_constraints_pass(
    n_c: usize,
    alpha_stretch: f32,
    alpha_bend: f32,
    alpha_pleat: f32,
) {
    for c in 0..n_c {
        let ia = C_IDX_A[c] as usize;
        let ib = C_IDX_B[c] as usize;
        let wa = INV_MASS[ia];
        let wb = INV_MASS[ib];
        let w_sum = wa + wb;
        if w_sum <= 0.0 {
            continue;
        }

        let ba = ia * 3;
        let bb = ib * 3;

        let dx = POS[ba] - POS[bb];
        let dy = POS[ba + 1] - POS[bb + 1];
        let dz = POS[ba + 2] - POS[bb + 2];
        let len_sq = dx * dx + dy * dy + dz * dz;
        if len_sq < 1e-12 {
            continue;
        }

        let len = len_sq.sqrt();
        let rest = C_REST[c];
        let diff = len - rest;
        let kind = C_KIND[c];
        let alpha = if kind == 0 {
            alpha_stretch
        } else if kind == 2 {
            alpha_pleat
        } else {
            alpha_bend
        };
        let corr = -diff / (w_sum + alpha) / len;

        if wa > 0.0 {
            let s = corr * wa;
            POS[ba] += dx * s;
            POS[ba + 1] += dy * s;
            POS[ba + 2] += dz * s;
        }
        if wb > 0.0 {
            let s = corr * wb;
            POS[bb] -= dx * s;
            POS[bb + 1] -= dy * s;
            POS[bb + 2] -= dz * s;
        }
    }
}

#[inline(always)]
unsafe fn apply_soft_tethers(n_p: usize, frac: f32, inv_frac: f32, strength_scale: f32) {
    for i in 0..n_p {
        let pw = PIN_WEIGHT[i];
        if pw <= 0.0 || INV_MASS[i] == 0.0 {
            continue;
        }
        let b = i * 3;
        let tx = PREV_PIN_TARGET[b] * inv_frac + PIN_TARGET[b] * frac;
        let ty = PREV_PIN_TARGET[b + 1] * inv_frac + PIN_TARGET[b + 1] * frac;
        let tz = PREV_PIN_TARGET[b + 2] * inv_frac + PIN_TARGET[b + 2] * frac;
        let k = (pw * strength_scale).min(0.95);
        let dx = (tx - POS[b]) * k;
        let dy = (ty - POS[b + 1]) * k;
        let dz = (tz - POS[b + 2]) * k;
        POS[b] += dx;
        POS[b + 1] += dy;
        POS[b + 2] += dz;
        // Damp yoke velocity subtly so waistband rows track the pelvis smoothly without oscillation
        PREV_POS[b] += dx * 0.65;
        PREV_POS[b + 1] += dy * 0.65;
        PREV_POS[b + 2] += dz * 0.65;
    }
}

#[inline(always)]
unsafe fn push_out_of_sphere(
    px: &mut f32,
    py: &mut f32,
    pz: &mut f32,
    cx: f32,
    cy: f32,
    cz: f32,
    r: f32,
    deflect_inward: bool,
) -> bool {
    let mut nx = *px - cx;
    let mut ny = *py - cy;
    let mut nz = *pz - cz;
    let d2 = nx * nx + ny * ny + nz * nz;
    if d2 >= r * r {
        return false;
    }
    if deflect_inward {
        if ny > 0.0 {
            ny = 0.0;
        }
        let ox = cx - BODY_CENTER_X;
        let oz = cz - BODY_CENTER_Z;
        let o_len = (ox * ox + oz * oz).sqrt();
        if o_len > 1e-4 {
            let ux = ox / o_len;
            let uz = oz / o_len;
            let radial_dot = nx * ux + nz * uz;
            if radial_dot > 0.0 {
                nx -= 2.0 * radial_dot * ux;
                nz -= 2.0 * radial_dot * uz;
            }
            let new_d2 = nx * nx + ny * ny + nz * nz;
            if new_d2 < 1e-8 {
                *px = cx - ux * r;
                *pz = cz - uz * r;
                return true;
            }
            let dist = new_d2.sqrt();
            let inv = r / dist;
            *px = cx + nx * inv;
            *py = cy + ny * inv;
            *pz = cz + nz * inv;
            return true;
        }
    }
    let dist = d2.sqrt();
    if dist > 1e-6 {
        let push = (r - dist) / dist;
        *px += nx * push;
        *py += ny * push;
        *pz += nz * push;
    } else {
        *pz += r;
    }
    true
}

#[inline(always)]
unsafe fn project_particle_against_active_capsule(
    px: &mut f32,
    py: &mut f32,
    pz: &mut f32,
    k: usize,
) -> bool {
    let ab = k * 6;
    if *py < ACT_AABB[ab + 2]
        || *py > ACT_AABB[ab + 3]
        || *px < ACT_AABB[ab]
        || *px > ACT_AABB[ab + 1]
        || *pz < ACT_AABB[ab + 4]
        || *pz > ACT_AABB[ab + 5]
    {
        return false;
    }

    let cb = k * 16;
    let ax = ACT_CAPS[cb];
    let ay = ACT_CAPS[cb + 1];
    let az = ACT_CAPS[cb + 2];
    let mode = ACT_MODE[k];
    let deflect_inward = ACT_INWARD[k] != 0;

    if mode == 0 {
        return push_out_of_sphere(px, py, pz, ax, ay, az, ACT_CAPS[cb + 6], deflect_inward);
    }

    let abx = ACT_CAPS[cb + 3];
    let aby = ACT_CAPS[cb + 4];
    let abz = ACT_CAPS[cb + 5];
    let ra = ACT_CAPS[cb + 6];
    let rb = ACT_CAPS[cb + 7];

    if mode == 1 {
        let ab_len_sq = ACT_CAPS[cb + 12];
        let t_seg = (((*px - ax) * abx + (*py - ay) * aby + (*pz - az) * abz) / ab_len_sq)
            .clamp(0.0, 1.0);
        let cx = ax + abx * t_seg;
        let cy = ay + aby * t_seg;
        let cz = az + abz * t_seg;
        let r = ra + (rb - ra) * t_seg;
        return push_out_of_sphere(px, py, pz, cx, cy, cz, r, deflect_inward);
    }

    // Exact precomputed tapered round-cone SDF projection (mode == 2)
    let ux = ACT_CAPS[cb + 8];
    let uy = ACT_CAPS[cb + 9];
    let uz = ACT_CAPS[cb + 10];
    let ab_len = ACT_CAPS[cb + 11];
    let sin_a = ACT_CAPS[cb + 13];
    let cos_a = ACT_CAPS[cb + 14];
    let tan_a = ACT_CAPS[cb + 15];

    let pax = *px - ax;
    let pay = *py - ay;
    let paz = *pz - az;

    let h = pax * ux + pay * uy + paz * uz;
    let rx = pax - h * ux;
    let ry = pay - h * uy;
    let rz = paz - h * uz;
    let d_perp = (rx * rx + ry * ry + rz * rz).sqrt();
    let y0 = h - d_perp * tan_a;

    if y0 <= 0.0 {
        return push_out_of_sphere(px, py, pz, ax, ay, az, ra, false);
    }
    if y0 >= ab_len {
        return push_out_of_sphere(px, py, pz, ax + abx, ay + aby, az + abz, rb, false);
    }

    let sd = d_perp * cos_a + h * sin_a - ra;
    if sd < 0.0 {
        let pen = -sd;
        let (erx, ery, erz) = if d_perp > 1e-6 {
            let inv_d = 1.0 / d_perp;
            (rx * inv_d, ry * inv_d, rz * inv_d)
        } else {
            let mut tx = -uz * ux;
            let mut ty = -uz * uy;
            let mut tz = 1.0 - uz * uz;
            let tl = (tx * tx + ty * ty + tz * tz).sqrt();
            if tl > 1e-5 {
                tx /= tl;
                ty /= tl;
                tz /= tl;
                (tx, ty, tz)
            } else {
                (1.0, 0.0, 0.0)
            }
        };
        let nx = cos_a * erx + sin_a * ux;
        let ny = cos_a * ery + sin_a * uy;
        let nz = cos_a * erz + sin_a * uz;
        *px += nx * pen;
        *py += ny * pen;
        *pz += nz * pen;
        return true;
    }
    false
}

#[inline(always)]
unsafe fn solve_collisions_pass(
    n_p: usize,
    floor_y: f32,
    sweeps: usize,
    absorb_impulse: f32,
    friction: f32,
) {
    let n_act = NUM_ACTIVE_CAPS;
    for i in 0..n_p {
        if INV_MASS[i] == 0.0 {
            continue;
        }
        let b = i * 3;
        let orig_x = POS[b];
        let orig_y = POS[b + 1];
        let orig_z = POS[b + 2];
        let mut px = orig_x;
        let mut py = orig_y;
        let mut pz = orig_z;
        let mut hit = false;

        for _sweep in 0..sweeps {
            for k in 0..n_act {
                if project_particle_against_active_capsule(&mut px, &mut py, &mut pz, k) {
                    hit = true;
                }
            }
        }

        if hit {
            let dx = px - orig_x;
            let dy = py - orig_y;
            let dz = pz - orig_z;
            PREV_POS[b] += dx * absorb_impulse;
            PREV_POS[b + 1] += dy * absorb_impulse;
            PREV_POS[b + 2] += dz * absorb_impulse;
            PREV_POS[b] += (px - PREV_POS[b]) * friction;
            PREV_POS[b + 1] += (py - PREV_POS[b + 1]) * friction;
            PREV_POS[b + 2] += (pz - PREV_POS[b + 2]) * friction;
        }

        if py < floor_y {
            py = floor_y;
            PREV_POS[b] += (px - PREV_POS[b]) * 0.35;
            PREV_POS[b + 1] = floor_y;
            PREV_POS[b + 2] += (pz - PREV_POS[b + 2]) * 0.35;
        }

        POS[b] = px;
        POS[b + 1] = py;
        POS[b + 2] = pz;
    }
}

#[no_mangle]
pub extern "C" fn step(
    dt: f32,
    substeps: u32,
    stretch_compliance: f32,
    bend_compliance: f32,
    damping: f32,
    gravity: f32,
    wind_x: f32,
    wind_y: f32,
    wind_z: f32,
    wind_turbulence: f32,
    floor_y: f32,
) {
    let clamped_dt = dt.clamp(1.0 / 240.0, 1.0 / 25.0);
    let steps = substeps.clamp(1, 10);
    let sdt = clamped_dt / (steps as f32);
    let sdt2 = sdt * sdt;
    let alpha_stretch = stretch_compliance / sdt2;
    let alpha_bend = bend_compliance / sdt2;
    let alpha_pleat = (stretch_compliance * 2.5 + bend_compliance * 0.025) / sdt2;
    let vel_keep = (1.0 - damping.clamp(0.0, 0.75)).powf(1.0 / (steps as f32));
    let max_step = (3.4 * sdt).min(0.016);

    unsafe {
        let n_p = NUM_PARTICLES;
        let n_c = NUM_CONSTRAINTS;
        let n_cap = NUM_CAPSULES;

        if n_p == 0 {
            return;
        }

        if !HAS_PREV_STATE {
            sync_prev_state();
        }

        let inv_steps = 1.0 / (steps as f32);

        for s in 0..steps {
            SIM_TIME += sdt;
            let t = SIM_TIME;
            let frac = ((s + 1) as f32) * inv_steps;
            let inv_frac = 1.0 - frac;

            // 1. Symplectic Verlet prediction + interpolated hard pins + live cloth AABB
            let mut pin_sum_x = 0.0f32;
            let mut pin_sum_z = 0.0f32;
            let mut pin_cnt = 0.0f32;
            let mut c_min_x = 1e9f32;
            let mut c_max_x = -1e9f32;
            let mut c_min_y = 1e9f32;
            let mut c_max_y = -1e9f32;
            let mut c_min_z = 1e9f32;
            let mut c_max_z = -1e9f32;

            for i in 0..n_p {
                let b = i * 3;
                let w = INV_MASS[i];
                if w == 0.0 {
                    let tx = PREV_PIN_TARGET[b] * inv_frac + PIN_TARGET[b] * frac;
                    let ty = PREV_PIN_TARGET[b + 1] * inv_frac + PIN_TARGET[b + 1] * frac;
                    let tz = PREV_PIN_TARGET[b + 2] * inv_frac + PIN_TARGET[b + 2] * frac;
                    POS[b] = tx;
                    POS[b + 1] = ty;
                    POS[b + 2] = tz;
                    PREV_POS[b] = tx;
                    PREV_POS[b + 1] = ty;
                    PREV_POS[b + 2] = tz;
                    pin_sum_x += tx;
                    pin_sum_z += tz;
                    pin_cnt += 1.0;
                    if tx < c_min_x { c_min_x = tx; }
                    if tx > c_max_x { c_max_x = tx; }
                    if ty < c_min_y { c_min_y = ty; }
                    if ty > c_max_y { c_max_y = ty; }
                    if tz < c_min_z { c_min_z = tz; }
                    if tz > c_max_z { c_max_z = tz; }
                    continue;
                }

                let px = POS[b];
                let py = POS[b + 1];
                let pz = POS[b + 2];

                let mut vx = (px - PREV_POS[b]) * vel_keep;
                let mut vy = (py - PREV_POS[b + 1]) * vel_keep;
                let mut vz = (pz - PREV_POS[b + 2]) * vel_keep;

                let v2 = vx * vx + vy * vy + vz * vz;
                if v2 > 1e-10 {
                    let v_len = v2.sqrt();
                    let drag = 1.0 / (1.0 + 2.4 * v_len);
                    vx *= drag;
                    vy *= drag;
                    vz *= drag;
                    let clamped_len = v_len * drag;
                    if clamped_len > max_step {
                        let scale = max_step / clamped_len;
                        vx *= scale;
                        vy *= scale;
                        vz *= scale;
                    }
                }

                let phase = t * 2.4 + px * 3.5 + py * 2.7 + pz * 3.1;
                let gust = phase.sin() * 0.65 + (phase * 1.73 + 1.1).cos() * 0.35;
                let ax = wind_x + wind_turbulence * gust;
                let ay = gravity + wind_y + wind_turbulence * 0.12 * (phase * 0.8).cos();
                let az = wind_z + wind_turbulence * (phase * 1.2 + 0.7).cos();

                PREV_POS[b] = px;
                PREV_POS[b + 1] = py;
                PREV_POS[b + 2] = pz;

                let nx = px + vx + ax * sdt2;
                let ny = py + vy + ay * sdt2;
                let nz = pz + vz + az * sdt2;
                POS[b] = nx;
                POS[b + 1] = ny;
                POS[b + 2] = nz;

                if nx < c_min_x { c_min_x = nx; }
                if nx > c_max_x { c_max_x = nx; }
                if ny < c_min_y { c_min_y = ny; }
                if ny > c_max_y { c_max_y = ny; }
                if nz < c_min_z { c_min_z = nz; }
                if nz > c_max_z { c_max_z = nz; }
            }

            if pin_cnt > 0.0 {
                BODY_CENTER_X = pin_sum_x / pin_cnt;
                BODY_CENTER_Z = pin_sum_z / pin_cnt;
            }

            // Pad cloth AABB slightly so capsules pushed into range during constraint solve stay active
            let pad = 0.045;
            c_min_x -= pad;
            c_max_x += pad;
            c_min_y -= pad;
            c_max_y += pad;
            c_min_z -= pad;
            c_max_z += pad;

            // 2. Interpolate capsules, cull against cloth AABB, and precompute tapered cone constants
            let mut n_act = 0usize;
            for k in 0..n_cap {
                let cb = k * 8;
                let ax = PREV_CAPSULES[cb] * inv_frac + CAPSULES[cb] * frac;
                let ay = PREV_CAPSULES[cb + 1] * inv_frac + CAPSULES[cb + 1] * frac;
                let az = PREV_CAPSULES[cb + 2] * inv_frac + CAPSULES[cb + 2] * frac;
                let bx = PREV_CAPSULES[cb + 3] * inv_frac + CAPSULES[cb + 3] * frac;
                let by = PREV_CAPSULES[cb + 4] * inv_frac + CAPSULES[cb + 4] * frac;
                let bz = PREV_CAPSULES[cb + 5] * inv_frac + CAPSULES[cb + 5] * frac;
                let ra = PREV_CAPSULES[cb + 6] * inv_frac + CAPSULES[cb + 6] * frac;
                let curr_rb_enc = CAPSULES[cb + 7];
                let prev_rb_enc = PREV_CAPSULES[cb + 7];
                let deflect_inward = curr_rb_enc < 0.0;
                let rb_interp = prev_rb_enc.abs() * inv_frac + curr_rb_enc.abs() * frac;
                let rb = if rb_interp > 1e-6 { rb_interp } else { ra };

                let r_max = ra.max(rb) + 0.001;
                let min_x = ax.min(bx) - r_max;
                let max_x = ax.max(bx) + r_max;
                let min_y = ay.min(by) - r_max;
                let max_y = ay.max(by) + r_max;
                let min_z = az.min(bz) - r_max;
                let max_z = az.max(bz) + r_max;

                // Broad-phase cloth AABB reject skips irrelevant body parts (head/shoulders for skirts, etc.)
                if max_y < c_min_y
                    || min_y > c_max_y
                    || max_x < c_min_x
                    || min_x > c_max_x
                    || max_z < c_min_z
                    || min_z > c_max_z
                {
                    continue;
                }

                let ab = n_act * 6;
                ACT_AABB[ab] = min_x;
                ACT_AABB[ab + 1] = max_x;
                ACT_AABB[ab + 2] = min_y;
                ACT_AABB[ab + 3] = max_y;
                ACT_AABB[ab + 4] = min_z;
                ACT_AABB[ab + 5] = max_z;

                let ac = n_act * 16;
                let abx = bx - ax;
                let aby = by - ay;
                let abz = bz - az;
                let ab_len_sq = abx * abx + aby * aby + abz * abz;
                let dr = ra - rb;

                ACT_INWARD[n_act] = if deflect_inward { 1 } else { 0 };

                if ab_len_sq < 1e-8 {
                    ACT_MODE[n_act] = 0;
                    ACT_CAPS[ac] = ax;
                    ACT_CAPS[ac + 1] = ay;
                    ACT_CAPS[ac + 2] = az;
                    ACT_CAPS[ac + 6] = ra.max(rb);
                } else if dr.abs() < 1e-5 || deflect_inward {
                    ACT_MODE[n_act] = 1;
                    ACT_CAPS[ac] = ax;
                    ACT_CAPS[ac + 1] = ay;
                    ACT_CAPS[ac + 2] = az;
                    ACT_CAPS[ac + 3] = abx;
                    ACT_CAPS[ac + 4] = aby;
                    ACT_CAPS[ac + 5] = abz;
                    ACT_CAPS[ac + 6] = ra;
                    ACT_CAPS[ac + 7] = rb;
                    ACT_CAPS[ac + 12] = ab_len_sq;
                } else {
                    let ab_len = ab_len_sq.sqrt();
                    if dr.abs() >= ab_len * 0.98 {
                        ACT_MODE[n_act] = 0;
                        if ra >= rb {
                            ACT_CAPS[ac] = ax;
                            ACT_CAPS[ac + 1] = ay;
                            ACT_CAPS[ac + 2] = az;
                            ACT_CAPS[ac + 6] = ra;
                        } else {
                            ACT_CAPS[ac] = bx;
                            ACT_CAPS[ac + 1] = by;
                            ACT_CAPS[ac + 2] = bz;
                            ACT_CAPS[ac + 6] = rb;
                        }
                    } else {
                        let inv_l = 1.0 / ab_len;
                        let sin_a = dr * inv_l;
                        let cos_a = (1.0 - sin_a * sin_a).max(1e-6).sqrt();
                        ACT_MODE[n_act] = 2;
                        ACT_CAPS[ac] = ax;
                        ACT_CAPS[ac + 1] = ay;
                        ACT_CAPS[ac + 2] = az;
                        ACT_CAPS[ac + 3] = abx;
                        ACT_CAPS[ac + 4] = aby;
                        ACT_CAPS[ac + 5] = abz;
                        ACT_CAPS[ac + 6] = ra;
                        ACT_CAPS[ac + 7] = rb;
                        ACT_CAPS[ac + 8] = abx * inv_l;
                        ACT_CAPS[ac + 9] = aby * inv_l;
                        ACT_CAPS[ac + 10] = abz * inv_l;
                        ACT_CAPS[ac + 11] = ab_len;
                        ACT_CAPS[ac + 12] = ab_len_sq;
                        ACT_CAPS[ac + 13] = sin_a;
                        ACT_CAPS[ac + 14] = cos_a;
                        ACT_CAPS[ac + 15] = sin_a / cos_a;
                    }
                }
                n_act += 1;
            }
            NUM_ACTIVE_CAPS = n_act;

            // 3. Soft-tethered yoke pull + interleaved constraints & collisions.
            // Final collision runs strictly AFTER all constraints and soft tethers so
            // thighs, pelvis, Under_Shorts, and hands are never penetrated.
            solve_constraints_pass(n_c, alpha_stretch, alpha_bend, alpha_pleat);
            apply_soft_tethers(n_p, frac, inv_frac, 0.85);
            solve_collisions_pass(n_p, floor_y, 1, 0.78, 0.12);
            solve_constraints_pass(n_c, alpha_stretch, alpha_bend, alpha_pleat);
            apply_soft_tethers(n_p, frac, inv_frac, 0.45);
            let final_sweeps = if s + 1 == steps { 2 } else { 1 };
            solve_collisions_pass(n_p, floor_y, final_sweeps, 0.86, 0.16);
        }

        // Save end-of-frame pin targets and capsules for next frame's substep interpolation
        let np3 = n_p * 3;
        for i in 0..np3 {
            PREV_PIN_TARGET[i] = PIN_TARGET[i];
        }
        let nc8 = n_cap * 8;
        for i in 0..nc8 {
            PREV_CAPSULES[i] = CAPSULES[i];
        }

        recompute_normals();
    }
}

#[no_mangle]
pub extern "C" fn recompute_normals() {
    unsafe {
        let n_p = NUM_PARTICLES;
        let n_t = NUM_TRIANGLES;

        for i in 0..(n_p * 3) {
            NORMALS[i] = 0.0;
        }

        for t in 0..n_t {
            let tb = t * 3;
            let i0 = (TRI_INDICES[tb] as usize) * 3;
            let i1 = (TRI_INDICES[tb + 1] as usize) * 3;
            let i2 = (TRI_INDICES[tb + 2] as usize) * 3;

            let e1x = POS[i1] - POS[i0];
            let e1y = POS[i1 + 1] - POS[i0 + 1];
            let e1z = POS[i1 + 2] - POS[i0 + 2];

            let e2x = POS[i2] - POS[i0];
            let e2y = POS[i2 + 1] - POS[i0 + 1];
            let e2z = POS[i2 + 2] - POS[i0 + 2];

            let nx = e1y * e2z - e1z * e2y;
            let ny = e1z * e2x - e1x * e2z;
            let nz = e1x * e2y - e1y * e2x;

            NORMALS[i0] += nx;
            NORMALS[i0 + 1] += ny;
            NORMALS[i0 + 2] += nz;
            NORMALS[i1] += nx;
            NORMALS[i1 + 1] += ny;
            NORMALS[i1 + 2] += nz;
            NORMALS[i2] += nx;
            NORMALS[i2 + 1] += ny;
            NORMALS[i2 + 2] += nz;
        }

        for i in 0..n_p {
            let b = i * 3;
            let nx = NORMALS[b];
            let ny = NORMALS[b + 1];
            let nz = NORMALS[b + 2];
            let len = (nx * nx + ny * ny + nz * nz).sqrt();
            if len > 1e-8 {
                let inv = 1.0 / len;
                NORMALS[b] = nx * inv;
                NORMALS[b + 1] = ny * inv;
                NORMALS[b + 2] = nz * inv;
            } else {
                NORMALS[b] = 0.0;
                NORMALS[b + 1] = 1.0;
                NORMALS[b + 2] = 0.0;
            }
        }
    }
}
