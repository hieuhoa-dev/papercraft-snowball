use snowball_core::game::{DOWN_TIME, MATCH_TIME, MAX_AMMO, MAX_HP};
use snowball_core::map::{Map, ARENA_X, ARENA_Z, WALL_HP};
use snowball_core::physics::{self, is_free, launch, solve_throw, Body, TICK_RATE};
use snowball_core::{Difficulty, Game, Input, Phase};

/// Two people, no bots, the countdown over.
fn duel() -> Game {
    let mut g = Game::new(1, 1, Difficulty::Easy);
    g.take_slot(0, "a").unwrap();
    g.take_slot(1, "b").unwrap();
    while g.phase == Phase::Countdown {
        g.step();
    }
    g.clear_events();
    g
}

fn run(g: &mut Game, seconds: f32) {
    for _ in 0..(seconds * TICK_RATE as f32).round() as u32 {
        g.step();
    }
}

fn put(g: &mut Game, i: usize, x: f32, z: f32) {
    g.players[i].body = Body { x, z, ..Body::default() };
}

/// Throw from player 0 at a point and wait for the ball to land.
fn throw_at(g: &mut Game, x: f32, z: f32) {
    let b = g.players[0].body;
    let (dx, dz) = (x - b.x, z - b.z);
    let (charge, _) = solve_throw((dx * dx + dz * dz).sqrt());
    let aim = dx.atan2(dz);
    while g.players[0].charge.unwrap_or(0.0) < charge.max(0.01) {
        g.set_input(0, Input { aim, fire: true, ..Input::default() });
        g.step();
    }
    g.set_input(0, Input { aim, ..Input::default() });
    g.step();
    while !g.balls.is_empty() {
        g.step();
    }
}

#[test]
fn a_solved_throw_lands_on_target() {
    for dist in [4.0f32, 8.0, 14.0, 20.0, 26.0] {
        let (charge, _) = solve_throw(dist);
        let mut b = launch(1, 0, 0, 0.0, 0.0, 0.0, charge);
        while b.y > 1.8 || b.vy > 0.0 {
            b.step();
        }
        assert!((b.z - dist).abs() < 1.0, "aimed {dist}, landed {}", b.z);
    }
}

#[test]
fn three_hits_knock_down_then_back_home() {
    let mut g = duel();
    put(&mut g, 0, -12.0, 12.5);
    put(&mut g, 1, -4.0, 12.5);
    for hit in 1..=MAX_HP {
        let at = g.players[1].body;
        throw_at(&mut g, at.x, at.z);
        assert_eq!(g.players[1].hp, MAX_HP - hit);
    }
    assert!(!g.players[1].alive());
    assert_eq!((g.score, g.players[0].kills, g.players[1].deaths), ([1, 0], 1, 1));
    run(&mut g, DOWN_TIME + 0.1);
    let p = &g.players[1];
    assert!(p.alive() && p.hp == MAX_HP && p.safe > 0.0);
    assert_eq!((p.body.x, p.body.z), Map::spawn(1, 0));
}

#[test]
fn teammates_are_never_hit() {
    let mut g = Game::new(1, 2, Difficulty::Easy);
    for _ in 0..2 {
        g.take_slot(0, "a");
        g.take_slot(1, "b");
    }
    run(&mut g, 3.1);
    put(&mut g, 0, -12.0, 12.5);
    put(&mut g, 2, -4.0, 12.5);
    throw_at(&mut g, -4.0, 12.5);
    assert_eq!(g.players[2].hp, MAX_HP);
}

#[test]
fn packing_needs_standing_still() {
    let mut g = duel();
    g.players[0].ammo = 0;
    g.set_input(0, Input { mz: 0.5, ..Input::default() });
    run(&mut g, 2.0);
    assert_eq!(g.players[0].ammo, 0);
    g.set_input(0, Input { fire: true, ..Input::default() });
    run(&mut g, 0.5);
    assert!(g.players[0].charge.is_none(), "nothing to throw");
    g.set_input(0, Input::default());
    run(&mut g, 5.0);
    assert_eq!(g.players[0].ammo, MAX_AMMO);
}

#[test]
fn walls_stop_people_and_wear_down() {
    let mut g = duel();
    let w = g.map.walls[0].clone();
    put(&mut g, 0, w.x - 6.0, w.z);
    g.set_input(0, Input { mx: 1.0, ..Input::default() });
    run(&mut g, 1.5);
    assert!(g.players[0].body.x < w.x, "walked through a wall");
    put(&mut g, 0, w.x - 6.0, w.z);
    for _ in 0..WALL_HP {
        throw_at(&mut g, w.x, w.z);
    }
    assert_eq!(g.walls[0], 0);
    g.set_input(0, Input { mx: 1.0, ..Input::default() });
    run(&mut g, 1.5);
    assert!(g.players[0].body.x > w.x, "a broken wall still blocks");
}

#[test]
fn hostile_input_is_harmless() {
    let mut g = duel();
    g.set_input(0, Input { mx: f32::NAN, mz: f32::INFINITY, aim: f32::NAN, fire: true });
    run(&mut g, 1.0);
    g.set_input(0, Input { mx: 1e30, mz: -1e30, aim: 1e30, fire: false });
    run(&mut g, 1.0);
    let b = g.players[0].body;
    assert!(b.x.is_finite() && b.z.is_finite() && b.x.abs() <= ARENA_X && b.z.abs() <= ARENA_Z);
    assert!((b.vx * b.vx + b.vz * b.vz).sqrt() <= physics::SPEED + 0.01);
}

#[test]
fn spawns_are_free() {
    let map = Map::village();
    let walls = vec![WALL_HP; map.walls.len()];
    for team in 0..2 {
        for slot in 0..4 {
            let (x, z) = Map::spawn(team, slot);
            assert!(is_free(&map, &walls, x, z), "team {team} slot {slot}");
        }
    }
}

#[test]
fn a_seed_replays_the_same_match() {
    let play = || {
        let mut g = Game::new(42, 3, Difficulty::Normal);
        run(&mut g, 40.0);
        g.snapshot_json()
    };
    assert_eq!(play(), play());
}

#[test]
fn bots_finish_a_lively_match_inside_the_arena() {
    for level in [Difficulty::Easy, Difficulty::Normal, Difficulty::Hard] {
        let mut g = Game::new(7, 4, level);
        while g.phase != Phase::Ended {
            g.step();
            for p in &g.players {
                assert!(p.body.x.abs() <= ARENA_X && p.body.z.abs() <= ARENA_Z);
            }
            g.clear_events();
        }
        let total = g.score[0] + g.score[1];
        println!("{level:?}: {:?} in {MATCH_TIME}s, walls left {}", g.score, g.walls.iter().filter(|h| **h > 0).count());
        assert!(total >= 4, "{level:?} bots barely fought: {:?}", g.score);
    }
}

#[test]
fn harder_bots_win() {
    for (weak, strong) in [(Difficulty::Easy, Difficulty::Normal), (Difficulty::Normal, Difficulty::Hard)] {
        let mut sum = [0u32; 2];
        for seed in 0..6 {
            let mut g = Game::new(seed, 3, weak);
            // swap sides every other match so the map cannot decide it
            let side = (seed % 2) as u8;
            for i in 0..g.players.len() {
                if g.players[i].team == side {
                    g.set_difficulty(i, strong);
                }
            }
            while g.phase != Phase::Ended {
                g.step();
                g.clear_events();
            }
            sum[0] += g.score[1 - side as usize] as u32;
            sum[1] += g.score[side as usize] as u32;
        }
        println!("{weak:?} {} : {} {strong:?}", sum[0], sum[1]);
        assert!(sum[1] > sum[0], "{strong:?} should beat {weak:?}: {sum:?}");
    }
}
