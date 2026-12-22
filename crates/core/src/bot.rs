use std::f32::consts::{FRAC_PI_2, PI, TAU};

use crate::game::{Game, Input, MAX_AMMO};
use crate::map::ARENA_X;
use crate::physics::{is_free, launch, solve_throw, DT, GRAVITY};
use crate::rng::Rng;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Difficulty {
    Easy = 0,
    Normal = 1,
    Hard = 2,
}

impl Difficulty {
    pub fn from_index(i: u32) -> Self {
        match i {
            0 => Difficulty::Easy,
            2 => Difficulty::Hard,
            _ => Difficulty::Normal,
        }
    }

    fn skill(self) -> Skill {
        match self {
            Difficulty::Easy => Skill { aim: 0.2, power: 0.14, lead: 0.2, rest: (1.4, 2.6), dodge: 0.1, see: 0.35 },
            Difficulty::Normal => Skill { aim: 0.09, power: 0.06, lead: 0.7, rest: (0.7, 1.5), dodge: 0.45, see: 0.55 },
            Difficulty::Hard => Skill { aim: 0.03, power: 0.02, lead: 1.0, rest: (0.15, 0.6), dodge: 0.9, see: 0.8 },
        }
    }
}

struct Skill {
    /// aiming error in radians
    aim: f32,
    /// error in the charge
    power: f32,
    /// how much of the target's movement is led
    lead: f32,
    /// pause between throws, seconds
    rest: (f32, f32),
    /// chance to react to a ball
    dodge: f32,
    /// how many seconds ahead a ball is noticed
    see: f32,
}

#[derive(Clone, Debug)]
pub struct Bot {
    rng: Rng,
    difficulty: Difficulty,
    goal: Option<(f32, f32)>,
    goal_left: f32,
    rest: f32,
    /// The throw being wound up: aim error and charge error.
    shot: Option<(f32, f32)>,
    blocked: f32,
    stuck: f32,
    hiding: bool,
    judged: u32,
    dodge: Option<(f32, f32, f32)>,
}

impl Bot {
    pub fn new(seed: u64, difficulty: Difficulty) -> Self {
        let mut rng = Rng::new(seed);
        let rest = rng.range(0.2, 1.2);
        Bot {
            rng,
            difficulty,
            goal: None,
            goal_left: 0.0,
            rest,
            shot: None,
            blocked: 0.0,
            stuck: 0.0,
            hiding: false,
            judged: 0,
            dodge: None,
        }
    }

    pub(crate) fn think(&mut self, me: usize, g: &Game) -> Input {
        let p = &g.players[me];
        if !p.alive() {
            self.goal = None;
            self.shot = None;
            self.hiding = false;
            return Input { aim: p.aim, ..Input::default() };
        }
        let skill = self.difficulty.skill();
        self.goal_left -= DT;
        self.rest -= DT;

        let foe = g
            .players
            .iter()
            .filter(|f| f.team != p.team && f.alive())
            .min_by(|a, b| dist2(p, a).total_cmp(&dist2(p, b)));

        // out of snow: get behind cover and pack until there is a good handful
        if p.ammo == 0 && !self.hiding {
            self.hiding = true;
            self.goal = foe.and_then(|f| cover(g, p.team, (p.body.x, p.body.z), (f.body.x, f.body.z)));
            self.goal_left = 2.5;
        }
        if self.hiding && p.ammo >= MAX_AMMO - 1 {
            self.hiding = false;
            self.goal = None;
        }

        let (mut mx, mut mz) = (0.0, 0.0);
        if let Some(step) = self.dodging(me, g, &skill) {
            (mx, mz) = step;
        } else {
            if !self.hiding && (self.goal.is_none() || self.goal_left <= 0.0) {
                self.goal = Some(self.pick_goal(me, g, foe.map(|f| (f.body.x, f.body.z))));
                self.goal_left = self.rng.range(1.2, 2.8);
            }
            if let Some((gx, gz)) = self.goal {
                let (dx, dz) = (gx - p.body.x, gz - p.body.z);
                if dx * dx + dz * dz < 0.5 {
                    self.goal = None;
                } else if let Some(d) = steer(g, (p.body.x, p.body.z), dx.atan2(dz)) {
                    (mx, mz) = d;
                }
            }
            // pushing against something: think again
            let slow = p.body.vx * p.body.vx + p.body.vz * p.body.vz < 1.0;
            self.stuck = if slow && (mx != 0.0 || mz != 0.0) { self.stuck + DT } else { 0.0 };
            if self.stuck > 0.4 {
                self.goal = None;
                self.stuck = 0.0;
            }
        }

        let mut aim = p.aim;
        let mut fire = false;
        if let (Some(f), false) = (foe, self.hiding) {
            // aim where they will be when the ball gets there
            let (mut tx, mut tz) = (f.body.x, f.body.z);
            let mut charge = 0.0;
            for _ in 0..3 {
                let d = ((tx - p.body.x).powi(2) + (tz - p.body.z).powi(2)).sqrt();
                let (c, t) = solve_throw(d);
                charge = c;
                tx = f.body.x + f.body.vx * t * skill.lead;
                tz = f.body.z + f.body.vz * t * skill.lead;
            }
            let bearing = (tx - p.body.x).atan2(tz - p.body.z);
            if self.shot.is_none() && self.rest <= 0.0 && p.ammo > 0 {
                let clear = path_clear(g, me, bearing, charge);
                self.blocked = if clear { 0.0 } else { self.blocked + DT };
                // a wall in the way for long enough is worth breaking down
                if clear || self.blocked > 1.6 {
                    self.shot = Some((self.rng.spread(skill.aim), self.rng.spread(skill.power)));
                    self.blocked = 0.0;
                }
            }
            aim = turn(p.aim, bearing, 9.0 * DT);
            if let Some((da, dc)) = self.shot {
                aim = turn(p.aim, bearing + da, 14.0 * DT);
                fire = p.charge.unwrap_or(0.0) < (charge + dc).clamp(0.02, 0.99) || angle(bearing + da - aim).abs() > 0.05;
                if !fire && p.charge.is_some() {
                    self.shot = None;
                    self.rest = self.rng.range(skill.rest.0, skill.rest.1);
                } else {
                    fire = true;
                }
            }
        } else {
            self.shot = None;
            if mx != 0.0 || mz != 0.0 {
                aim = turn(p.aim, mx.atan2(mz), 9.0 * DT);
            }
        }
        Input { mx, mz, aim, fire }
    }

    /// Step aside from a ball that is about to land on us. Each ball is judged once.
    fn dodging(&mut self, me: usize, g: &Game, skill: &Skill) -> Option<(f32, f32)> {
        let p = &g.players[me];
        if let Some((x, z, left)) = self.dodge {
            self.dodge = (left > DT).then_some((x, z, left - DT));
            return Some((x, z));
        }
        for b in g.balls.iter().filter(|b| b.team != p.team && b.id > self.judged) {
            let v2 = (b.vx * b.vx + b.vz * b.vz).max(0.01);
            let (rx, rz) = (p.body.x - b.x, p.body.z - b.z);
            let t = (rx * b.vx + rz * b.vz) / v2;
            if !(0.0..skill.see).contains(&t) {
                continue;
            }
            let (ox, oz) = (rx - b.vx * t, rz - b.vz * t);
            let y = b.y + b.vy * t - GRAVITY * t * t / 2.0;
            if ox * ox + oz * oz > 1.7 * 1.7 || !(-1.5..4.2).contains(&y) {
                continue;
            }
            self.judged = b.id;
            if self.rng.unit() > skill.dodge {
                return None;
            }
            let v = v2.sqrt();
            let (sx, sz) = (-b.vz / v, b.vx / v);
            let mut side = if ox * sx + oz * sz >= 0.0 { 1.0 } else { -1.0 };
            if !is_free(&g.map, &g.walls, p.body.x + sx * side * 2.0, p.body.z + sz * side * 2.0) {
                side = -side;
            }
            self.dodge = Some((sx * side, sz * side, 0.28));
            return Some((sx * side, sz * side));
        }
        None
    }

    /// A spot at throwing distance from the nearest enemy, moving about so as not to be an easy target.
    fn pick_goal(&mut self, me: usize, g: &Game, foe: Option<(f32, f32)>) -> (f32, f32) {
        let p = &g.players[me];
        let side = if p.team == 0 { -1.0 } else { 1.0 };
        let (fx, fz) = foe.unwrap_or((-side * 12.0, 0.0));
        for _ in 0..12 {
            let reach = self.rng.range(10.0, 17.0);
            let off = self.rng.range(-1.0, 1.0);
            let back = (p.body.x - fx).atan2(p.body.z - fz);
            let x = fx + (back + off).sin() * reach;
            let z = fz + (back + off).cos() * reach;
            if x.abs() < ARENA_X - 1.0 && is_free(&g.map, &g.walls, x, z) {
                return (x, z);
            }
        }
        (side * self.rng.range(8.0, 20.0), self.rng.range(-10.0, 10.0))
    }
}

fn dist2(a: &crate::game::Player, b: &crate::game::Player) -> f32 {
    (a.body.x - b.body.x).powi(2) + (a.body.z - b.body.z).powi(2)
}

fn angle(a: f32) -> f32 {
    (a + PI).rem_euclid(TAU) - PI
}

fn turn(from: f32, to: f32, max: f32) -> f32 {
    angle(from + angle(to - from).clamp(-max, max))
}

/// The nearest place with something solid between us and `foe`.
fn cover(g: &Game, team: u8, me: (f32, f32), foe: (f32, f32)) -> Option<(f32, f32)> {
    let walls = g.map.walls.iter().zip(&g.walls).filter(|(_, hp)| **hp > 0).map(|(w, _)| (w.x, w.z, 2.0));
    let solids = g.map.obstacles.iter().filter(|o| o.kind != "pine").map(|o| (o.x, o.z, o.hx.max(o.hz) + 1.1));
    let home = if team == 0 { -1.0 } else { 1.0 };
    walls
        .chain(solids)
        .filter_map(|(x, z, off)| {
            let away = (x - foe.0).atan2(z - foe.1);
            let (cx, cz) = (x + away.sin() * off, z + away.cos() * off);
            let far = (cx - foe.0).hypot(cz - foe.1);
            // never run past the enemy for cover, and prefer our own side
            (far > 5.0 && is_free(&g.map, &g.walls, cx, cz)).then(|| {
                let cost = (cx - me.0).hypot(cz - me.1) - home * cx * 0.15;
                (cost, (cx, cz))
            })
        })
        .min_by(|a, b| a.0.total_cmp(&b.0))
        .map(|(_, at)| at)
}

/// The free direction closest to `want`.
fn steer(g: &Game, at: (f32, f32), want: f32) -> Option<(f32, f32)> {
    for off in [0.0, 0.5, -0.5, 1.0, -1.0, FRAC_PI_2, -FRAC_PI_2, 2.2, -2.2] {
        let (s, c) = (want + off).sin_cos();
        if [0.7, 1.6].iter().all(|r| is_free(&g.map, &g.walls, at.0 + s * r, at.1 + c * r)) {
            return Some((s, c));
        }
    }
    // squeezed between things: just push on and let the collision slide us out
    Some((want.sin(), want.cos()))
}

/// Would a throw reach the other side without hitting a wall or a tree first?
fn path_clear(g: &Game, me: usize, aim: f32, charge: f32) -> bool {
    let p = &g.players[me];
    let mut b = launch(0, me as u8, p.team, p.body.x, p.body.z, aim, charge);
    while b.y > 1.8 || b.vy > 0.0 {
        b.step();
        if g.map.obstacles.iter().any(|o| b.touches_obstacle(o))
            || g.map.walls.iter().zip(&g.walls).any(|(w, hp)| *hp > 0 && b.touches_wall(w.x, w.z))
        {
            return false;
        }
    }
    true
}
