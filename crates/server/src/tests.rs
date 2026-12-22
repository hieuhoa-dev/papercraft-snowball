use std::sync::Arc;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio_tungstenite::{connect_async, tungstenite::Message, MaybeTlsStream, WebSocketStream};

use crate::room::Hub;

type Ws = WebSocketStream<MaybeTlsStream<tokio::net::TcpStream>>;

async fn serve() -> (String, Arc<Hub>) {
    let hub = Hub::new();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("ws://{}/ws", listener.local_addr().unwrap());
    let app = crate::app("web".into(), hub.clone());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (url, hub)
}

async fn say(ws: &mut Ws, v: Value) {
    ws.send(Message::text(v.to_string())).await.unwrap();
}

/// The next message of this kind, skipping others.
async fn hear(ws: &mut Ws, kind: &str) -> Value {
    let wait = async {
        loop {
            match ws.next().await.expect("still open").expect("a good frame") {
                Message::Text(t) => {
                    let v: Value = serde_json::from_str(&t).unwrap();
                    if v["t"] == kind {
                        return v;
                    }
                }
                Message::Close(_) => panic!("closed while waiting for {kind}"),
                _ => {}
            }
        }
    };
    tokio::time::timeout(Duration::from_secs(8), wait).await.unwrap_or_else(|_| panic!("no {kind}"))
}

async fn open(url: &str, first: Value) -> Ws {
    let (mut ws, _) = connect_async(url).await.unwrap();
    say(&mut ws, first).await;
    ws
}

#[tokio::test]
async fn friends_meet_play_and_leave() {
    let (url, _) = serve().await;
    let mut a = open(&url, json!({"t":"create","name":"An","size":2,"diff":0})).await;
    let code = hear(&mut a, "room").await["code"].as_str().unwrap().to_string();
    let mut b = open(&url, json!({"t":"join","name":"  Bình\u{202e} ","code":code.to_lowercase()})).await;
    let room = hear(&mut b, "room").await;
    assert_eq!(room["members"][1]["name"], "Bình");
    assert_eq!((room["members"][0]["team"].as_u64(), room["members"][1]["team"].as_u64()), (Some(0), Some(1)));

    // only the host starts
    say(&mut b, json!({"t":"start"})).await;
    say(&mut b, json!({"t":"lobby"})).await;
    assert_eq!(hear(&mut b, "room").await["playing"], false);
    say(&mut a, json!({"t":"start"})).await;
    let (pa, pb) = (hear(&mut a, "start").await["pid"].as_u64().unwrap(), hear(&mut b, "start").await["pid"].as_u64().unwrap());
    assert_ne!(pa, pb);

    // after the countdown A walks and B sees it
    let first = loop {
        let s = hear(&mut b, "s").await;
        if s["s"]["ph"] == 1 {
            break s;
        }
    };
    let x0 = first["s"]["p"][pa as usize]["x"].as_f64().unwrap();
    let mut seq = 1;
    for _ in 0..15 {
        say(&mut a, json!({"t":"i","s":seq,"i":[[1,0,1.57,0],[1,0,1.57,0]]})).await;
        seq += 2;
        tokio::time::sleep(Duration::from_millis(33)).await;
    }
    let moved = loop {
        let s = hear(&mut b, "s").await;
        if s["s"]["p"][pa as usize]["x"].as_f64().unwrap() - x0 > 2.0 {
            break s;
        }
    };
    assert_eq!(moved["s"]["p"][pa as usize]["n"], "An");
    let acked = loop {
        let s = hear(&mut a, "s").await;
        if s["ack"].as_u64().unwrap() > 0 {
            break s;
        }
    };
    assert!(acked["ack"].as_u64().unwrap() <= seq);

    // A leaves: a bot takes over, B is host now
    drop(a);
    loop {
        let s = hear(&mut b, "s").await;
        if s["s"]["p"][pa as usize]["bot"] == true {
            break;
        }
    }
    say(&mut b, json!({"t":"lobby"})).await;
    let room = hear(&mut b, "room").await;
    assert_eq!(room["host"], room["you"]);

    // someone new walks into the running match
    let mut c = open(&url, json!({"t":"join","name":"Chi","code":code})).await;
    assert!(hear(&mut c, "start").await["pid"].is_u64());
    hear(&mut c, "s").await;
}

#[tokio::test]
async fn full_and_missing_rooms_say_so() {
    let (url, _) = serve().await;
    let mut a = open(&url, json!({"t":"create","name":"a","size":1,"diff":2})).await;
    let code = hear(&mut a, "room").await["code"].clone();
    let mut b = open(&url, json!({"t":"join","name":"b","code":code})).await;
    hear(&mut b, "room").await;
    let mut c = open(&url, json!({"t":"join","name":"c","code":code})).await;
    assert_eq!(hear(&mut c, "err").await["m"], "full");
    let mut d = open(&url, json!({"t":"join","name":"d","code":"0000"})).await;
    assert_eq!(hear(&mut d, "err").await["m"], "missing");
}

#[tokio::test]
async fn sending_faster_does_not_run_faster() {
    let (url, _) = serve().await;
    let mut a = open(&url, json!({"t":"create","name":"a","size":1,"diff":0})).await;
    hear(&mut a, "room").await;
    say(&mut a, json!({"t":"start"})).await;
    let me = hear(&mut a, "start").await["pid"].as_u64().unwrap() as usize;
    let at = |s: &Value| (s["s"]["tick"].as_f64().unwrap(), s["s"]["p"][me]["z"].as_f64().unwrap());
    let begin = loop {
        let s = hear(&mut a, "s").await;
        if s["s"]["ph"] == 1 {
            break at(&s);
        }
    };
    let mut seq = 1u32;
    for _ in 0..30 {
        say(&mut a, json!({"t":"i","s":seq,"i": vec![(0, 1, 0, 0); 12]})).await;
        seq += 12;
        tokio::time::sleep(Duration::from_millis(16)).await;
    }
    let mut end = begin;
    for _ in 0..10 {
        end = at(&hear(&mut a, "s").await);
    }
    let speed = (end.1 - begin.1) / ((end.0 - begin.0) / 60.0);
    assert!(speed > 1.0 && speed <= 9.1, "ran at {speed}");
}

#[tokio::test]
async fn rubbish_ends_the_line_not_the_room() {
    let (url, hub) = serve().await;
    let mut a = open(&url, json!({"t":"create","name":"a","size":1,"diff":0})).await;
    let code = hear(&mut a, "room").await["code"].clone();
    let mut b = open(&url, json!({"t":"join","name":"b","code":code})).await;
    hear(&mut b, "room").await;
    b.send(Message::text("{\"t\":\"i\",\"s\":1,\"i\":\"nope\"}")).await.unwrap();
    let ended = tokio::time::timeout(Duration::from_secs(3), async { while let Some(Ok(m)) = b.next().await { if m.is_close() { break } } }).await;
    assert!(ended.is_ok());
    say(&mut a, json!({"t":"lobby"})).await;
    while hear(&mut a, "room").await["members"].as_array().unwrap().len() != 1 {}
    assert_eq!(hub.count(), 1);
}
