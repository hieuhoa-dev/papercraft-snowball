//! Serves the page and hosts the online rooms. `PORT` (8080) and `WEB_DIR` (web) come from the environment.

mod room;

use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::State;
use axum::http::{header, HeaderValue};
use axum::response::IntoResponse;
use axum::routing::get;
use axum::Router;
use futures_util::{SinkExt, StreamExt};
use tokio::sync::mpsc;
use tokio::time::{interval, timeout, MissedTickBehavior};
use tower_http::compression::CompressionLayer;
use tower_http::services::ServeDir;
use tower_http::set_header::SetResponseHeaderLayer;

use room::{ClientMsg, Hub, RoomMsg};

/// An input batch is ~100 bytes; nothing a player sends is bigger than this.
const MAX_MESSAGE: usize = 1024;
/// Input batches come 30 times a second. Twice that is somebody's script.
const MAX_PER_SECOND: u32 = 90;

pub fn app(web: PathBuf, hub: Arc<Hub>) -> Router {
    Router::new()
        // a page hosted elsewhere asks from its own origin
        .route("/health", get(|| async { ([(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")], "snowball") }))
        .route("/ws", get(upgrade))
        .with_state(hub)
        .fallback_service(ServeDir::new(web))
        .layer(SetResponseHeaderLayer::if_not_present(header::CACHE_CONTROL, HeaderValue::from_static("no-cache")))
        .layer(SetResponseHeaderLayer::overriding(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff")))
        .layer(CompressionLayer::new())
}

#[tokio::main]
async fn main() {
    let port = std::env::var("PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(8080);
    let web = PathBuf::from(std::env::var("WEB_DIR").unwrap_or_else(|_| "web".into()));
    if !web.join("snowball.wasm").exists() {
        eprintln!("{} has no snowball.wasm: run scripts/build-web.sh first", web.display());
    }
    let listener = tokio::net::TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], port))).await.expect("the port is free");
    println!("http://localhost:{port}");
    axum::serve(listener, app(web, Hub::new())).with_graceful_shutdown(stopped()).await.expect("the server runs");
}

async fn stopped() {
    let ctrl_c = tokio::signal::ctrl_c();
    #[cfg(unix)]
    {
        let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).expect("signals work");
        tokio::select! { _ = ctrl_c => {}, _ = term.recv() => {} }
    }
    #[cfg(not(unix))]
    let _ = ctrl_c.await;
    // open sockets would keep a graceful stop waiting for ever
    tokio::spawn(async {
        tokio::time::sleep(Duration::from_secs(2)).await;
        std::process::exit(0);
    });
}

async fn upgrade(ws: WebSocketUpgrade, State(hub): State<Arc<Hub>>) -> impl IntoResponse {
    ws.max_message_size(MAX_MESSAGE).max_frame_size(MAX_MESSAGE).on_upgrade(move |socket| client(socket, hub))
}

async fn client(socket: WebSocket, hub: Arc<Hub>) {
    let (mut sink, mut stream) = socket.split();
    let first = match timeout(Duration::from_secs(10), stream.next()).await {
        Ok(Some(Ok(Message::Text(t)))) => serde_json::from_str::<ClientMsg>(&t).ok(),
        _ => None,
    };
    let (tx, mut rx) = mpsc::channel::<Arc<str>>(64);
    let joined = match first {
        Some(ClientMsg::Create { name, size, diff }) => hub.create(&name, size, diff, tx).await,
        Some(ClientMsg::Join { name, code }) => hub.join(&name, &code, tx).await,
        _ => return,
    };
    let (id, room) = match joined {
        Ok(j) => j,
        Err(why) => {
            let _ = sink.send(Message::Text(format!(r#"{{"t":"err","m":"{why}"}}"#).into())).await;
            let _ = sink.close().await;
            return;
        }
    };

    // the writer ends when the room drops this player's channel
    let mut writer = tokio::spawn(async move {
        let mut ping = interval(Duration::from_secs(15));
        ping.set_missed_tick_behavior(MissedTickBehavior::Delay);
        loop {
            let m = tokio::select! {
                m = rx.recv() => match m { Some(t) => Message::Text(t.as_ref().into()), None => break },
                _ = ping.tick() => Message::Ping(Default::default()),
            };
            match timeout(Duration::from_secs(10), sink.send(m)).await {
                Ok(Ok(())) => {}
                _ => break,
            }
        }
        let _ = timeout(Duration::from_secs(1), sink.close()).await;
    });

    let (mut second, mut count) = (tokio::time::Instant::now(), 0);
    loop {
        // every live browser answers the pings, so silence means it is gone
        let m = tokio::select! {
            _ = &mut writer => break,
            m = timeout(Duration::from_secs(40), stream.next()) => match m { Ok(Some(Ok(m))) => m, _ => break },
        };
        if second.elapsed() >= Duration::from_secs(1) {
            (second, count) = (tokio::time::Instant::now(), 0);
        }
        count += 1;
        if count > MAX_PER_SECOND {
            break;
        }
        match m {
            Message::Text(t) => {
                let Ok(m) = serde_json::from_str::<ClientMsg>(&t) else { break };
                if room.send(RoomMsg::Said(id, m)).await.is_err() {
                    break;
                }
            }
            Message::Close(_) => break,
            _ => {}
        }
    }
    let _ = room.send(RoomMsg::Left(id)).await;
    writer.abort();
}

#[cfg(test)]
mod tests;
