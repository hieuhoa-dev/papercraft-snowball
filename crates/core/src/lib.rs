//! Game rules shared by the browser (WebAssembly) and the online server.
//!
//! World units match the papercraft kit: a player is ~3.6 units tall. The page is the x/z plane, y is up.
//! An angle `a` points along `(sin a, cos a)` on the page, so it is also the yaw of a model facing +z.

pub mod bot;
pub mod game;
pub mod map;
pub mod physics;
pub mod rng;

pub use bot::Difficulty;
pub use game::{Event, Game, Input, Phase, Player, Snapshot};
pub use map::Map;
