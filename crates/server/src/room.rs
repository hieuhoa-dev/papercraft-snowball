use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use rand::Rng;
use serde::Deserialize;
use snowball_core::physics::TICK_RATE;
use snowball_core::{Difficulty, Game, Input, Phase};
use tokio::sync::{mpsc, oneshot};
use tokio::time::{interval, Instant, MissedTickBehavior};

const MAX_ROOMS: usize = 200;
/// Send every 3rd tick: 20 pictures a second, the page draws the moments between.
const SEND_EVERY: u32 = 3;
/// A code stays good this long after everyone left, so a reload finds the room again.
const EMPTY_FOR: Duration = Duration::from_secs(60);
/// After this long without anyone doing anything in the lobby the room closes.
const IDLE_FOR: Duration = Duration::from_secs(30 * 60);
/// Inputs waiting their turn. One is used per tick, so sending faster never moves anyone faster.
const QUEUE: usize = 12;
/// No 0/O or 1/I: codes get read out loud.
const LETTERS: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

type Out = mpsc::Sender<Arc<str>>;
type Joined = Result<(u32, mpsc::Sender<RoomMsg>), &'static str>;

#[derive(Deserialize, Debug)]
#[serde(tag = "t", rename_all = "lowercase")]
pub enum ClientMsg {
    Create { name: String, size: usize, diff: u32 },
    Join { name: String, code: String },
    Start,
    Lobby,
    Team { team: u8 },
    /// Inputs `[mx, mz, aim, fire]`, one per tick; `s` numbers the first.
    I { s: u32, i: Vec<(f32, f32, f32, u8)> },
}

pub enum RoomMsg {
    Enter { name: String, out: Out, reply: oneshot::Sender<Result<u32, &'static str>> },
    Said(u32, ClientMsg),
    Left(u32),
}

#[derive(Default)]
pub struct Hub {
    rooms: Mutex<HashMap<String, mpsc::Sender<RoomMsg>>>,
}

impl Hub {
    pub fn new() -> Arc<Self> {
        Arc::default()
    }

    pub async fn create(self: &Arc<Self>, name: &str, size: usize, diff: u32, out: Out) -> Joined {
        let (tx, rx) = mpsc::channel(256);
        let code = {
            let mut rooms = self.rooms.lock().unwrap();
            if rooms.len() >= MAX_ROOMS {
                return Err("busy");
            }
            let mut rng = rand::rng();
            let code = loop {
                let c: String = (0..4).map(|_| LETTERS[rng.random_range(0..LETTERS.len())] as char).collect();
                if !rooms.contains_key(&c) {
                    break c;
                }
            };
            rooms.insert(code.clone(), tx.clone());
            code
        };
        let room = Room {
            code: code.clone(),
            size: size.clamp(1, 4),
            difficulty: Difficulty::from_index(diff),
            members: Vec::new(),
            next_id: 1,
            game: None,
            touched: Instant::now(),
        };
        let hub = self.clone();
        tokio::spawn(async move {
            room.run(rx).await;
            hub.rooms.lock().unwrap().remove(&code);
        });
        enter(tx, name, out).await
    }

    pub async fn join(&self, name: &str, code: &str, out: Out) -> Joined {
        let room = self.rooms.lock().unwrap().get(&code.to_ascii_uppercase()).cloned();
        enter(room.ok_or("missing")?, name, out).await
    }

    #[cfg(test)]
    pub fn count(&self) -> usize {
        self.rooms.lock().unwrap().len()
    }
}

async fn enter(room: mpsc::Sender<RoomMsg>, name: &str, out: Out) -> Joined {
    let (reply, answer) = oneshot::channel();
    room.send(RoomMsg::Enter { name: tidy(name), out, reply }).await.map_err(|_| "missing")?;
    let id = answer.await.map_err(|_| "missing")??;
    Ok((id, room))
}

/// Names are shown to others: no control or invisible characters, 14 letters at most.
fn tidy(name: &str) -> String {
    let hidden = |c: char| c.is_control() || matches!(c, '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}');
    let n: String = name.chars().filter(|c| !hidden(*c)).take(14).collect();
    let n = n.trim();
    if n.is_empty() { "Bạn".into() } else { n.into() }
}

struct Member {
    id: u32,
    name: String,
    team: u8,
    out: Out,
    /// Their place in the running game.
    player: Option<usize>,
    inputs: VecDeque<(u32, Input)>,
    ack: u32,
    /// Fell too far behind to keep.
    lost: bool,
}

impl Member {
    fn send(&mut self, m: Arc<str>, must: bool) {
        match self.out.try_send(m) {
            Ok(()) => {}
            // a picture may be skipped on a slow line; news of the room may not
            Err(mpsc::error::TrySendError::Full(_)) if !must => {}
            Err(_) => self.lost = true,
        }
    }
}

struct Room {
    code: String,
    size: usize,
    difficulty: Difficulty,
    members: Vec<Member>,
    next_id: u32,
    game: Option<Game>,
    touched: Instant,
}

impl Room {
    async fn run(mut self, mut rx: mpsc::Receiver<RoomMsg>) {
        let mut clock = interval(Duration::from_secs(1) / TICK_RATE);
        // after a hiccup catch up, so the match clock stays true
        clock.set_missed_tick_behavior(MissedTickBehavior::Burst);
        let mut check = interval(Duration::from_secs(1));
        check.set_missed_tick_behavior(MissedTickBehavior::Delay);
        loop {
            tokio::select! {
                m = rx.recv() => match m { Some(m) => self.handle(m), None => return },
                _ = clock.tick(), if self.game.is_some() => self.tick(),
                _ = check.tick() => {
                    let quiet = self.touched.elapsed();
                    if (self.members.is_empty() && quiet > EMPTY_FOR) || quiet > IDLE_FOR {
                        return;
                    }
                }
            }
            if self.members.iter().any(|m| m.lost) {
                for id in self.members.iter().filter(|m| m.lost).map(|m| m.id).collect::<Vec<_>>() {
                    self.leave(id);
                }
            }
            if self.game.is_none() {
                // the clock stands still in the lobby; do not replay that time later
                clock.reset();
            }
        }
    }

    fn handle(&mut self, m: RoomMsg) {
        match m {
            RoomMsg::Enter { name, out, reply } => {
                self.touched = Instant::now();
                if self.members.len() >= self.size * 2 {
                    let _ = reply.send(Err("full"));
                    return;
                }
                let team = u8::from(self.on_team(0) > self.on_team(1));
                let id = self.next_id;
                self.next_id += 1;
                if reply.send(Ok(id)).is_err() {
                    return;
                }
                self.members.push(Member { id, name, team, out, player: None, inputs: VecDeque::new(), ack: 0, lost: false });
                self.announce();
                if self.playing() {
                    self.seat(self.members.len() - 1);
                }
            }
            RoomMsg::Left(id) => self.leave(id),
            RoomMsg::Said(id, m) => self.said(id, m),
        }
    }

    fn said(&mut self, id: u32, m: ClientMsg) {
        let Some(at) = self.members.iter().position(|m| m.id == id) else { return };
        self.touched = Instant::now();
        match m {
            ClientMsg::I { s, i } => {
                let member = &mut self.members[at];
                if member.player.is_none() {
                    return;
                }
                for (n, (mx, mz, aim, fire)) in i.into_iter().take(QUEUE).enumerate() {
                    let seq = s.saturating_add(n as u32);
                    if member.inputs.back().map_or(member.ack, |(last, _)| *last) < seq {
                        member.inputs.push_back((seq, Input { mx, mz, aim, fire: fire != 0 }));
                    }
                }
                while member.inputs.len() > QUEUE {
                    member.inputs.pop_front();
                }
            }
            ClientMsg::Team { team } if team < 2 && !self.playing() => {
                if self.members[at].team != team && self.on_team(team) < self.size {
                    self.members[at].team = team;
                }
                self.announce();
            }
            ClientMsg::Start if at == 0 && !self.playing() => {
                self.game = Some(Game::new(rand::rng().random(), self.size, self.difficulty));
                self.announce();
                for i in 0..self.members.len() {
                    self.seat(i);
                }
            }
            ClientMsg::Lobby => self.announce(),
            _ => {}
        }
    }

    /// Put a member in the running game, in a bot's place.
    fn seat(&mut self, at: usize) {
        let Some(game) = &mut self.game else { return };
        let m = &mut self.members[at];
        let Some(player) = game.take_slot(m.team, &m.name).or_else(|| {
            m.team = 1 - m.team;
            game.take_slot(m.team, &m.name)
        }) else {
            return;
        };
        m.player = Some(player);
        m.inputs.clear();
        m.ack = 0;
        m.send(format!(r#"{{"t":"start","pid":{player}}}"#).into(), true);
    }

    fn leave(&mut self, id: u32) {
        let Some(at) = self.members.iter().position(|m| m.id == id) else { return };
        let gone = self.members.remove(at);
        if let (Some(game), Some(p)) = (&mut self.game, gone.player) {
            game.release_slot(p, self.difficulty);
        }
        if self.members.is_empty() {
            self.game = None;
        }
        self.touched = Instant::now();
        self.announce();
    }

    fn tick(&mut self) {
        let Some(game) = &mut self.game else { return };
        for m in &mut self.members {
            if let (Some(p), Some((seq, input))) = (m.player, m.inputs.pop_front()) {
                m.ack = seq;
                game.set_input(p, input);
                // a backlog is lag: work it off two at a time, letting go of the button is never skipped
                if m.inputs.len() > 6 && m.inputs.front().is_some_and(|(_, next)| next.fire == input.fire) {
                    let (seq, next) = m.inputs.pop_front().expect("just looked");
                    m.ack = seq;
                    game.set_input(p, next);
                }
            }
        }
        game.step();
        let over = game.phase == Phase::Ended;
        if game.tick % SEND_EVERY == 0 || over {
            let state = game.snapshot_json();
            game.clear_events();
            for m in &mut self.members {
                m.send(format!(r#"{{"t":"s","ack":{},"s":{state}}}"#, m.ack).into(), over);
            }
        }
        if over {
            self.game = None;
            for m in &mut self.members {
                m.player = None;
                m.inputs.clear();
            }
            self.announce();
        }
    }

    fn playing(&self) -> bool {
        self.game.is_some()
    }

    fn on_team(&self, team: u8) -> usize {
        self.members.iter().filter(|m| m.team == team).count()
    }

    /// Tell everyone who is here. The first member is the host.
    fn announce(&mut self) {
        let list: Vec<_> = self.members.iter().map(|m| serde_json::json!({ "id": m.id, "name": m.name, "team": m.team })).collect();
        let host = self.members.first().map(|m| m.id);
        let (code, size, diff, playing) = (self.code.clone(), self.size, self.difficulty as u8, self.playing());
        for m in &mut self.members {
            let news = serde_json::json!({
                "t": "room", "code": code, "you": m.id, "host": host, "size": size, "diff": diff, "playing": playing, "members": list,
            });
            m.send(news.to_string().into(), true);
        }
    }
}
