use serde::Serialize;

use crate::bot::{Bot, Difficulty};
use crate::map::{Map, WALL_HP};
use crate::physics::{self, Ball, Body, CHARGE_SPEED, CHARGE_TIME, DT, SPEED};
use crate::rng::Rng;

pub const MAX_HP: u8 = 3;
pub const MAX_AMMO: u8 = 5;
pub const PACK_TIME: f32 = 0.55;
pub const DOWN_TIME: f32 = 3.0;
pub const SAFE_TIME: f32 = 1.5;
pub const MATCH_TIME: f32 = 180.0;
pub const COUNTDOWN: f32 = 3.0;
const COOLDOWN: f32 = 0.25;
const KNOCKBACK: f32 = 7.0;

/// What a player wants this tick.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Input {
    pub mx: f32,
    pub mz: f32,
    pub aim: f32,
    /// Held to wind up; the ball flies when it is let go.
    pub fire: bool,
}

impl Input {
    /// Input from outside (a browser, the network): anything that is not a number becomes "do nothing".
    pub fn sanitized(self) -> Self {
        let ok = |v: f32| if v.is_finite() { v } else { 0.0 };
        Input {
            mx: ok(self.mx).clamp(-1.0, 1.0),
            mz: ok(self.mz).clamp(-1.0, 1.0),
            aim: ok(self.aim) % std::f32::consts::TAU,
            fire: self.fire,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Phase {
    Countdown = 0,
    Playing = 1,
    Ended = 2,
}

#[derive(Clone, Debug)]
pub struct Player {
    pub name: String,
    pub team: u8,
    pub slot: usize,
    pub body: Body,
    pub aim: f32,
    pub hp: u8,
    pub ammo: u8,
    /// Winding up: 0..=1. `None` when not throwing.
    pub charge: Option<f32>,
    pub pack: f32,
    pub down: f32,
    pub safe: f32,
    pub kills: u16,
    pub deaths: u16,
    cooldown: f32,
    pub(crate) bot: Option<Bot>,
}

impl Player {
    pub fn alive(&self) -> bool {
        self.down <= 0.0
    }
    pub fn is_bot(&self) -> bool {
        self.bot.is_some()
    }
}

/// Something worth a sound or a puff of paper. `p` did it, `q` received it.
#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Event {
    pub k: &'static str,
    pub p: i32,
    pub q: i32,
    pub x: f32,
    pub y: f32,
    pub z: f32,
}

#[derive(Serialize)]
pub struct PlayerView<'a> {
    n: &'a str,
    /// team
    t: u8,
    bot: bool,
    x: f32,
    z: f32,
    vx: f32,
    vz: f32,
    a: f32,
    hp: u8,
    am: u8,
    /// charge 0..1, or -1 when not winding up
    ch: f32,
    /// packing progress 0..1
    pk: f32,
    /// seconds until back up, 0 when standing
    dn: f32,
    sf: bool,
    k: u16,
    d: u16,
}

/// Everything a screen needs to draw one moment, short keys because it goes over the wire 20 times a second.
#[derive(Serialize)]
pub struct Snapshot<'a> {
    tick: u32,
    ph: u8,
    /// seconds left in the phase
    tl: f32,
    sc: [u16; 2],
    p: Vec<PlayerView<'a>>,
    /// `[id, x, y, z, vx, vy, vz]`
    b: Vec<(u32, f32, f32, f32, f32, f32, f32)>,
    w: &'a [u8],
    e: &'a [Event],
}

pub struct Game {
    pub map: Map,
    pub tick: u32,
    pub phase: Phase,
    pub left: f32,
    pub score: [u16; 2],
    pub players: Vec<Player>,
    pub balls: Vec<Ball>,
    pub walls: Vec<u8>,
    /// Since the last `clear_events`.
    pub events: Vec<Event>,
    inputs: Vec<Input>,
    next_ball: u32,
    rng: Rng,
}

const BOT_NAMES: [&str; 8] = ["Tuyết", "Bông", "Mận", "Sóc", "Cam", "Quế", "Gừng", "Bơ"];

impl Game {
    /// A match of `size` against `size`, all bots. Hand slots to people with `take_slot`.
    pub fn new(seed: u64, size: usize, difficulty: Difficulty) -> Self {
        let size = size.clamp(1, 4);
        let map = Map::village();
        let mut rng = Rng::new(seed);
        let players: Vec<Player> = (0..size * 2)
            .map(|i| {
                let (team, slot) = ((i % 2) as u8, i / 2);
                let (x, z) = Map::spawn(team, slot);
                Player {
                    name: BOT_NAMES[i].into(),
                    team,
                    slot,
                    body: Body { x, z, ..Body::default() },
                    aim: home_aim(team),
                    hp: MAX_HP,
                    ammo: MAX_AMMO,
                    charge: None,
                    pack: 0.0,
                    down: 0.0,
                    safe: 0.0,
                    kills: 0,
                    deaths: 0,
                    cooldown: 0.0,
                    bot: Some(Bot::new(rng.next_u64(), difficulty)),
                }
            })
            .collect();
        Game {
            walls: vec![WALL_HP; map.walls.len()],
            map,
            tick: 0,
            phase: Phase::Countdown,
            left: COUNTDOWN,
            score: [0, 0],
            inputs: vec![Input::default(); players.len()],
            players,
            balls: Vec::new(),
            events: Vec::new(),
            next_ball: 1,
            rng,
        }
    }

    /// Give a bot's place on `team` to a person. Returns the player index.
    pub fn take_slot(&mut self, team: u8, name: &str) -> Option<usize> {
        let i = self.players.iter().position(|p| p.team == team && p.is_bot())?;
        self.players[i].bot = None;
        self.players[i].name = name.to_string();
        self.players[i].charge = None;
        self.inputs[i] = Input::default();
        Some(i)
    }

    /// Someone left: a bot plays on in their place.
    pub fn release_slot(&mut self, i: usize, difficulty: Difficulty) {
        let seed = self.rng.next_u64();
        if let Some(p) = self.players.get_mut(i) {
            p.bot = Some(Bot::new(seed, difficulty));
            p.name = BOT_NAMES[i].into();
        }
    }

    pub fn set_difficulty(&mut self, i: usize, difficulty: Difficulty) {
        let seed = self.rng.next_u64();
        self.players[i].bot = Some(Bot::new(seed, difficulty));
    }

    pub fn set_input(&mut self, i: usize, input: Input) {
        if self.players.get(i).is_some_and(|p| !p.is_bot()) {
            self.inputs[i] = input.sanitized();
        }
    }

    pub fn clear_events(&mut self) {
        self.events.clear();
    }

    pub fn step(&mut self) {
        self.tick += 1;
        self.left = (self.left - DT).max(0.0);
        match self.phase {
            Phase::Countdown if self.left <= 0.0 => {
                self.phase = Phase::Playing;
                self.left = MATCH_TIME;
                self.emit("start", -1, -1, 0.0, 0.0, 0.0);
            }
            Phase::Playing if self.left <= 0.0 => {
                self.phase = Phase::Ended;
                self.balls.clear();
                self.emit("end", -1, -1, 0.0, 0.0, 0.0);
            }
            _ => {}
        }
        if self.phase != Phase::Playing {
            for p in &mut self.players {
                p.charge = None;
                p.body.vx = 0.0;
                p.body.vz = 0.0;
            }
            return;
        }
        for i in 0..self.players.len() {
            if let Some(mut bot) = self.players[i].bot.take() {
                self.inputs[i] = bot.think(i, self);
                self.players[i].bot = Some(bot);
            }
        }
        for i in 0..self.players.len() {
            self.step_player(i);
        }
        self.step_balls();
    }

    fn step_player(&mut self, i: usize) {
        let input = self.inputs[i];
        let p = &mut self.players[i];
        if p.down > 0.0 {
            p.down -= DT;
            if p.down <= 0.0 {
                p.down = 0.0;
                let (x, z) = Map::spawn(p.team, p.slot);
                p.body = Body { x, z, ..Body::default() };
                p.hp = MAX_HP;
                p.ammo = MAX_AMMO;
                p.safe = SAFE_TIME;
                p.aim = home_aim(p.team);
                self.emit("up", i as i32, -1, x, 0.0, z);
            }
            return;
        }
        p.safe = (p.safe - DT).max(0.0);
        p.cooldown = (p.cooldown - DT).max(0.0);
        p.aim = input.aim;

        let still = input.mx * input.mx + input.mz * input.mz < 0.02;
        if still && !input.fire && p.charge.is_none() && p.ammo < MAX_AMMO {
            p.pack += DT;
            if p.pack >= PACK_TIME {
                p.pack = 0.0;
                p.ammo += 1;
                let (x, z) = (p.body.x, p.body.z);
                self.emit("pack", i as i32, -1, x, 0.5, z);
            }
        } else {
            p.pack = 0.0;
        }

        let p = &mut self.players[i];
        let mut thrown = None;
        if input.fire {
            if p.ammo > 0 && p.cooldown <= 0.0 {
                p.charge = Some((p.charge.unwrap_or(0.0) + DT / CHARGE_TIME).min(1.0));
            }
        } else if let Some(charge) = p.charge.take() {
            p.ammo -= 1;
            p.cooldown = COOLDOWN;
            p.safe = 0.0;
            thrown = Some(charge);
        }
        let speed = if p.charge.is_some() { CHARGE_SPEED } else { SPEED };
        physics::step_body(&mut p.body, input.mx, input.mz, speed, &self.map, &self.walls);
        if let Some(charge) = thrown {
            let b = physics::launch(self.next_ball, i as u8, p.team, p.body.x, p.body.z, p.aim, charge);
            self.next_ball += 1;
            self.balls.push(b);
            self.emit("throw", i as i32, -1, b.x, b.y, b.z);
        }
    }

    fn step_balls(&mut self) {
        let mut balls = std::mem::take(&mut self.balls);
        balls.retain_mut(|b| {
            b.step();
            !self.collide(b)
        });
        self.balls = balls;
    }

    /// Did the ball burst on something?
    fn collide(&mut self, b: &Ball) -> bool {
        let owner = b.owner as i32;
        let hit = self.players.iter().position(|p| p.team != b.team && p.alive() && b.touches_player(p.body.x, p.body.z));
        if let Some(q) = hit {
            let p = &mut self.players[q];
            if p.safe > 0.0 {
                self.emit("splat", owner, q as i32, b.x, b.y, b.z);
                return true;
            }
            p.hp -= 1;
            let flat = (b.vx * b.vx + b.vz * b.vz).sqrt().max(0.1);
            p.body.vx += b.vx / flat * KNOCKBACK;
            p.body.vz += b.vz / flat * KNOCKBACK;
            if p.hp == 0 {
                p.down = DOWN_TIME;
                p.deaths += 1;
                p.charge = None;
                p.pack = 0.0;
                p.body.vx = 0.0;
                p.body.vz = 0.0;
                self.players[b.owner as usize].kills += 1;
                self.score[b.team as usize] += 1;
                self.emit("down", owner, q as i32, b.x, b.y, b.z);
            } else {
                self.emit("hit", owner, q as i32, b.x, b.y, b.z);
            }
            return true;
        }
        let wall = (0..self.walls.len()).find(|&w| self.walls[w] > 0 && b.touches_wall(self.map.walls[w].x, self.map.walls[w].z));
        if let Some(w) = wall {
            self.walls[w] -= 1;
            let kind = if self.walls[w] == 0 { "break" } else { "wall" };
            self.emit(kind, owner, w as i32, b.x, b.y, b.z);
            return true;
        }
        if b.y <= 0.15 || self.map.obstacles.iter().any(|o| b.touches_obstacle(o)) {
            self.emit("splat", owner, -1, b.x, b.y.max(0.1), b.z);
            return true;
        }
        false
    }

    fn emit(&mut self, k: &'static str, p: i32, q: i32, x: f32, y: f32, z: f32) {
        self.events.push(Event { k, p, q, x: r2(x), y: r2(y), z: r2(z) });
    }

    pub fn snapshot(&self) -> Snapshot<'_> {
        Snapshot {
            tick: self.tick,
            ph: self.phase as u8,
            tl: r2(self.left),
            sc: self.score,
            p: self
                .players
                .iter()
                .map(|p| PlayerView {
                    n: &p.name,
                    t: p.team,
                    bot: p.is_bot(),
                    x: r3(p.body.x),
                    z: r3(p.body.z),
                    vx: r3(p.body.vx),
                    vz: r3(p.body.vz),
                    a: r3(p.aim),
                    hp: p.hp,
                    am: p.ammo,
                    ch: p.charge.map_or(-1.0, r2),
                    pk: r2(p.pack / PACK_TIME),
                    dn: r2(p.down),
                    sf: p.safe > 0.0,
                    k: p.kills,
                    d: p.deaths,
                })
                .collect(),
            b: self.balls.iter().map(|b| (b.id, r2(b.x), r2(b.y), r2(b.z), r2(b.vx), r2(b.vy), r2(b.vz))).collect(),
            w: &self.walls,
            e: &self.events,
        }
    }

    pub fn snapshot_json(&self) -> String {
        serde_json::to_string(&self.snapshot()).expect("a snapshot always serialises")
    }
}

/// Facing the other team.
fn home_aim(team: u8) -> f32 {
    std::f32::consts::FRAC_PI_2 * if team == 0 { 1.0 } else { -1.0 }
}

fn r2(v: f32) -> f32 {
    (v * 100.0).round() / 100.0
}
fn r3(v: f32) -> f32 {
    (v * 1000.0).round() / 1000.0
}
