//! Plain C-style exports: no binding generator, so `cargo build` alone makes the browser module.
//!
//! Text and JSON cross through one shared buffer: JS writes into `input_ptr(len)` before a call that takes a length, and reads
//! `output_ptr()` after a call that returns one.

use std::cell::RefCell;
use std::collections::VecDeque;

use snowball_core::game::{Input, MAX_HP};
use snowball_core::map::{Map, ARENA_X, ARENA_Z, WALL_H, WALL_HP, WALL_HX, WALL_HZ};
use snowball_core::physics::{self, step_body, Body, CHARGE_SPEED, CHARGE_TIME, DT, SPEED};
use snowball_core::{Difficulty, Game};

/// The local player of an online match, moved at once instead of waiting for the server to answer.
struct Predictor {
    map: Map,
    walls: Vec<u8>,
    body: Body,
    charge: f32,
    ammo: u32,
    /// The server lets nobody move: countdown, knocked down, match over.
    frozen: bool,
    /// Sent but not yet confirmed.
    pending: VecDeque<(u32, Input)>,
}

impl Predictor {
    fn new() -> Self {
        let map = Map::village();
        Predictor {
            walls: vec![WALL_HP; map.walls.len()],
            map,
            body: Body::default(),
            charge: -1.0,
            ammo: 0,
            frozen: true,
            pending: VecDeque::new(),
        }
    }

    fn apply(&mut self, i: Input) {
        if self.frozen {
            return;
        }
        if i.fire && self.ammo > 0 {
            self.charge = (self.charge.max(0.0) + DT / CHARGE_TIME).min(1.0);
        } else {
            self.charge = -1.0;
        }
        let speed = if self.charge >= 0.0 { CHARGE_SPEED } else { SPEED };
        step_body(&mut self.body, i.mx, i.mz, speed, &self.map, &self.walls);
    }
}

#[derive(Default)]
struct State {
    game: Option<Game>,
    me: Option<usize>,
    predictor: Option<Predictor>,
    input: Vec<u8>,
    output: String,
}

thread_local!(static STATE: RefCell<State> = RefCell::new(State::default()));

fn with<T>(f: impl FnOnce(&mut State) -> T) -> T {
    STATE.with(|s| f(&mut s.borrow_mut()))
}

#[no_mangle]
pub extern "C" fn input_ptr(len: usize) -> *mut u8 {
    with(|s| {
        s.input.resize(len, 0);
        s.input.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn output_ptr() -> *const u8 {
    with(|s| s.output.as_ptr())
}

/// The map and the numbers the page needs to draw a throw. Returns the length of the JSON.
#[no_mangle]
pub extern "C" fn map_json() -> usize {
    with(|s| {
        s.output = serde_json::json!({
            "map": Map::village(),
            "arena": [ARENA_X, ARENA_Z],
            "wall": { "hx": WALL_HX, "hz": WALL_HZ, "h": WALL_H, "hp": WALL_HP },
            "throw": {
                "gravity": physics::GRAVITY, "pitch": physics::PITCH, "hand": physics::HAND_H,
                "reach": physics::HAND_REACH, "vMin": physics::V_MIN, "vMax": physics::V_MAX,
            },
            "dt": DT,
            "maxHp": MAX_HP,
        })
        .to_string();
        s.output.len()
    })
}

/// Start an offline match. `human` puts the player (name in the input buffer) on the red team; otherwise only bots play.
#[no_mangle]
pub extern "C" fn game_new(seed: u32, size: usize, difficulty: u32, human: bool, name_len: usize) {
    with(|s| {
        let mut g = Game::new(seed as u64, size, Difficulty::from_index(difficulty));
        s.me = human.then(|| {
            let name = String::from_utf8_lossy(&s.input[..name_len.min(s.input.len())]).into_owned();
            g.take_slot(0, &name).expect("a new match has a free place")
        });
        s.game = Some(g);
    })
}

/// One tick. Events pile up until the next `game_snapshot`.
#[no_mangle]
pub extern "C" fn game_step(mx: f32, mz: f32, aim: f32, fire: bool) {
    with(|s| {
        if let Some(g) = &mut s.game {
            if let Some(me) = s.me {
                g.set_input(me, Input { mx, mz, aim, fire });
            }
            g.step();
        }
    })
}

#[no_mangle]
pub extern "C" fn game_snapshot() -> usize {
    with(|s| {
        s.output.clear();
        if let Some(g) = &mut s.game {
            s.output = g.snapshot_json();
            g.clear_events();
        }
        s.output.len()
    })
}

#[no_mangle]
pub extern "C" fn predict_new() {
    with(|s| s.predictor = Some(Predictor::new()))
}

#[no_mangle]
pub extern "C" fn predict_step(seq: u32, mx: f32, mz: f32, aim: f32, fire: bool) {
    with(|s| {
        if let Some(p) = &mut s.predictor {
            let i = Input { mx, mz, aim, fire }.sanitized();
            p.apply(i);
            p.pending.push_back((seq, i));
            if p.pending.len() > 240 {
                p.pending.pop_front();
            }
        }
    })
}

/// The server's word on us up to input `ack`: start from there and replay what it has not seen. Walls are read from the
/// input buffer, one byte each.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn predict_correct(ack: u32, x: f32, z: f32, vx: f32, vz: f32, charge: f32, ammo: u32, frozen: bool, walls: usize) {
    with(|s| {
        let State { predictor, input, .. } = s;
        if let Some(p) = predictor {
            if walls == p.walls.len() && input.len() >= walls {
                p.walls.copy_from_slice(&input[..walls]);
            }
            p.body = Body { x, z, vx, vz };
            p.charge = charge;
            p.ammo = ammo;
            p.frozen = frozen;
            while p.pending.front().is_some_and(|(seq, _)| *seq <= ack) {
                p.pending.pop_front();
            }
            let pending = std::mem::take(&mut p.pending);
            for (_, i) in &pending {
                p.apply(*i);
            }
            p.pending = pending;
        }
    })
}

#[no_mangle]
pub extern "C" fn predict_x() -> f32 {
    with(|s| s.predictor.as_ref().map_or(0.0, |p| p.body.x))
}
#[no_mangle]
pub extern "C" fn predict_z() -> f32 {
    with(|s| s.predictor.as_ref().map_or(0.0, |p| p.body.z))
}
#[no_mangle]
pub extern "C" fn predict_charge() -> f32 {
    with(|s| s.predictor.as_ref().map_or(-1.0, |p| p.charge))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A browser 12 ticks ahead of the server must agree with it once everything is confirmed.
    #[test]
    fn prediction_matches_the_server() {
        let mut g = Game::new(3, 1, Difficulty::Easy);
        let me = g.take_slot(0, "me").unwrap();
        g.take_slot(1, "you").unwrap();
        while g.phase != snowball_core::Phase::Playing {
            g.step();
        }
        predict_new();
        let input = |seq: u32| {
            let a = seq as f32 * 0.02;
            Input { mx: a.sin(), mz: (a * 1.7).cos(), aim: a, fire: seq % 90 > 50 }
        };
        let correct = |g: &Game, ack: u32| {
            let p = &g.players[me];
            predict_correct(ack, p.body.x, p.body.z, p.body.vx, p.body.vz, p.charge.unwrap_or(-1.0), p.ammo as u32, false, 0);
        };
        correct(&g, 0);
        for seq in 1..=612 {
            let i = input(seq);
            predict_step(seq, i.mx, i.mz, i.aim, i.fire);
            if seq > 12 {
                g.set_input(me, input(seq - 12));
                g.step();
                if seq % 3 == 0 {
                    correct(&g, seq - 12);
                }
            }
        }
        let predicted = (predict_x(), predict_z());
        for seq in 601..=612 {
            g.set_input(me, input(seq));
            g.step();
        }
        let b = g.players[me].body;
        assert!((b.x - predicted.0).abs() < 0.05 && (b.z - predicted.1).abs() < 0.05, "{predicted:?} vs {b:?}");
    }
}
