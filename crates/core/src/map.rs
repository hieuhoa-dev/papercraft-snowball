use serde::Serialize;

/// Half sizes of the walkable arena.
pub const ARENA_X: f32 = 25.0;
pub const ARENA_Z: f32 = 14.0;

pub const WALL_HP: u8 = 3;
pub const WALL_HX: f32 = 0.8;
pub const WALL_HZ: f32 = 1.2;
pub const WALL_H: f32 = 2.3;

/// Something solid that never breaks.
#[derive(Clone, Debug, Serialize)]
pub struct Obstacle {
    pub kind: &'static str,
    pub x: f32,
    pub z: f32,
    /// Half sizes. For a round obstacle `hx == hz` is the radius.
    pub hx: f32,
    pub hz: f32,
    pub h: f32,
    pub round: bool,
}

/// One block of a snow wall. It breaks after `WALL_HP` hits.
#[derive(Clone, Debug, Serialize)]
pub struct WallBlock {
    pub x: f32,
    pub z: f32,
}

/// The village square. The renderer draws from this same data, so what you see is what you bump into.
#[derive(Clone, Debug, Serialize)]
pub struct Map {
    pub obstacles: Vec<Obstacle>,
    pub walls: Vec<WallBlock>,
}

fn round(kind: &'static str, x: f32, z: f32, r: f32, h: f32) -> Obstacle {
    Obstacle { kind, x, z, hx: r, hz: r, h, round: true }
}

impl Map {
    pub fn village() -> Self {
        let mut obstacles = vec![
            Obstacle { kind: "house", x: 0.0, z: -11.6, hx: 3.0, hz: 2.0, h: 5.5, round: false },
            round("pine", 0.0, -3.0, 0.9, 6.5),
            round("rock", 0.0, 4.2, 1.9, 2.0),
            round("snowman", 0.0, 11.4, 1.1, 3.4),
        ];
        let mut walls = Vec::new();
        for side in [-1.0, 1.0] {
            obstacles.push(round("pine", side * 9.6, -11.6, 0.9, 6.5));
            obstacles.push(round("pine", side * 18.5, 1.0, 0.9, 6.0));
            obstacles.push(round("rock", side * 8.6, 9.6, 1.5, 1.8));
            // the fort in front of each home side, in two halves with a gap to run through
            for z in [-8.6, -6.2, -3.8, 5.0, 7.4, 9.8] {
                walls.push(WallBlock { x: side * 14.0, z });
            }
            // forward cover
            for z in [-6.4, -4.0, 1.6, 4.0] {
                walls.push(WallBlock { x: side * 6.0, z });
            }
        }
        Map { obstacles, walls }
    }

    /// Where a player stands at the start and after being knocked down. Team 0 lives on the left.
    pub fn spawn(team: u8, slot: usize) -> (f32, f32) {
        let side = if team == 0 { -1.0 } else { 1.0 };
        let z = [-2.6, 4.2, -8.6, 10.0][slot % 4];
        (side * 22.0, z)
    }
}
