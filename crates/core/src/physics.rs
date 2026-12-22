use crate::map::{Map, Obstacle, ARENA_X, ARENA_Z, WALL_H, WALL_HX, WALL_HZ};

pub const TICK_RATE: u32 = 60;
pub const DT: f32 = 1.0 / TICK_RATE as f32;

pub const PLAYER_R: f32 = 0.75;
pub const PLAYER_H: f32 = 3.5;
pub const SPEED: f32 = 9.0;
pub const CHARGE_SPEED: f32 = 5.0;
const ACCEL: f32 = 70.0;

pub const BALL_R: f32 = 0.35;
pub const GRAVITY: f32 = 30.0;
/// Every throw leaves the hand at this angle: the charge alone decides how far it goes.
pub const PITCH: f32 = 0.56;
pub const HAND_H: f32 = 2.7;
pub const HAND_REACH: f32 = 0.9;
pub const V_MIN: f32 = 10.0;
pub const V_MAX: f32 = 32.0;
pub const CHARGE_TIME: f32 = 0.85;

/// The part of a player that moves. The browser predicts exactly this for the local player.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Body {
    pub x: f32,
    pub z: f32,
    pub vx: f32,
    pub vz: f32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ball {
    pub id: u32,
    pub owner: u8,
    pub team: u8,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub vx: f32,
    pub vy: f32,
    pub vz: f32,
}

pub fn throw_speed(charge: f32) -> f32 {
    V_MIN + (V_MAX - V_MIN) * charge.clamp(0.0, 1.0)
}

pub fn launch(id: u32, owner: u8, team: u8, x: f32, z: f32, aim: f32, charge: f32) -> Ball {
    let v = throw_speed(charge);
    let (s, c) = aim.sin_cos();
    let flat = v * PITCH.cos();
    Ball {
        id,
        owner,
        team,
        x: x + s * HAND_REACH,
        y: HAND_H,
        z: z + c * HAND_REACH,
        vx: s * flat,
        vy: v * PITCH.sin(),
        vz: c * flat,
    }
}

impl Ball {
    pub fn step(&mut self) {
        self.vy -= GRAVITY * DT;
        self.x += self.vx * DT;
        self.y += self.vy * DT;
        self.z += self.vz * DT;
    }

    pub fn touches_player(&self, x: f32, z: f32) -> bool {
        let r = PLAYER_R + BALL_R + 0.1;
        let (dx, dz) = (self.x - x, self.z - z);
        self.y < PLAYER_H + BALL_R && dx * dx + dz * dz < r * r
    }

    pub fn touches_obstacle(&self, o: &Obstacle) -> bool {
        self.y < o.h && inside(self.x, self.z, o.x, o.z, o.hx, o.hz, o.round, BALL_R)
    }

    pub fn touches_wall(&self, x: f32, z: f32) -> bool {
        self.y < WALL_H && inside(self.x, self.z, x, z, WALL_HX, WALL_HZ, false, BALL_R)
    }
}

/// The charge and the flight time that land a ball at chest height `dist` away from the thrower.
pub fn solve_throw(dist: f32) -> (f32, f32) {
    let d = (dist - HAND_REACH).max(0.5);
    let (s, c) = PITCH.sin_cos();
    let drop = (HAND_H - 1.8 + d * s / c).max(0.1);
    let v = (GRAVITY * d * d / (2.0 * c * c * drop)).sqrt();
    let v = v.clamp(V_MIN, V_MAX);
    ((v - V_MIN) / (V_MAX - V_MIN), d / (v * c))
}

#[allow(clippy::too_many_arguments)]
fn inside(px: f32, pz: f32, x: f32, z: f32, hx: f32, hz: f32, round: bool, pad: f32) -> bool {
    let (dx, dz) = (px - x, pz - z);
    if round {
        let r = hx + pad;
        dx * dx + dz * dz < r * r
    } else {
        let ox = (dx.abs() - hx).max(0.0);
        let oz = (dz.abs() - hz).max(0.0);
        ox * ox + oz * oz < pad * pad
    }
}

/// Can a player stand here?
pub fn is_free(map: &Map, walls: &[u8], x: f32, z: f32) -> bool {
    x.abs() <= ARENA_X
        && z.abs() <= ARENA_Z
        && !map.obstacles.iter().any(|o| inside(x, z, o.x, o.z, o.hx, o.hz, o.round, PLAYER_R))
        && !map
            .walls
            .iter()
            .zip(walls)
            .any(|(w, hp)| *hp > 0 && inside(x, z, w.x, w.z, WALL_HX, WALL_HZ, false, PLAYER_R))
}

/// One tick of walking. `mx, mz` is the wanted direction (any length above 1 counts as 1).
pub fn step_body(b: &mut Body, mx: f32, mz: f32, speed: f32, map: &Map, walls: &[u8]) {
    let len = (mx * mx + mz * mz).sqrt();
    let k = if len > 1.0 { speed / len } else { speed };
    let (dx, dz) = (mx * k - b.vx, mz * k - b.vz);
    let gap = (dx * dx + dz * dz).sqrt();
    let step = ACCEL * DT;
    if gap <= step {
        b.vx += dx;
        b.vz += dz;
    } else {
        b.vx += dx / gap * step;
        b.vz += dz / gap * step;
    }
    b.x += b.vx * DT;
    b.z += b.vz * DT;
    // twice, so being pushed out of one block into its neighbour still ends outside both
    for _ in 0..2 {
        for o in &map.obstacles {
            push_out(b, o.x, o.z, o.hx, o.hz, o.round);
        }
        for (w, hp) in map.walls.iter().zip(walls) {
            if *hp > 0 {
                push_out(b, w.x, w.z, WALL_HX, WALL_HZ, false);
            }
        }
    }
    b.x = b.x.clamp(-ARENA_X, ARENA_X);
    b.z = b.z.clamp(-ARENA_Z, ARENA_Z);
}

fn push_out(b: &mut Body, x: f32, z: f32, hx: f32, hz: f32, round: bool) {
    let (cx, cz, r) = if round {
        (x, z, hx + PLAYER_R)
    } else {
        (b.x.clamp(x - hx, x + hx), b.z.clamp(z - hz, z + hz), PLAYER_R)
    };
    let (dx, dz) = (b.x - cx, b.z - cz);
    let d2 = dx * dx + dz * dz;
    if d2 >= r * r {
        return;
    }
    let (nx, nz, depth) = if d2 > 1e-6 {
        let d = d2.sqrt();
        (dx / d, dz / d, r - d)
    } else if round {
        (1.0, 0.0, r)
    } else {
        // the centre is inside the box: leave through the nearest face
        let (ex, ez) = (hx - (b.x - x).abs(), hz - (b.z - z).abs());
        if ex < ez {
            ((b.x - x).signum(), 0.0, ex + r)
        } else {
            (0.0, (b.z - z).signum(), ez + r)
        }
    };
    b.x += nx * depth;
    b.z += nz * depth;
    let into = b.vx * nx + b.vz * nz;
    if into < 0.0 {
        b.vx -= into * nx;
        b.vz -= into * nz;
    }
}
