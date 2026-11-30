// End-to-end tests of the HTTP API against an in-memory database.

use crate::api::{self, App};
use crate::config::{Cidr, Config, Signup, UpdateMode};
use crate::db::Db;
use axum::body::Body;
use axum::extract::connect_info::MockConnectInfo;
use axum::http::{Request, StatusCode};
use axum::Router;
use http_body_util::BodyExt;
use serde_json::{json, Value};
use std::net::SocketAddr;
use tower::ServiceExt;

fn cfg() -> Config {
    Config {
        listen: "127.0.0.1:0".parse().unwrap(),
        data: "unused".into(),
        web: None,
        sync: true,
        signup: Signup::First,
        auth_header: Some("Remote-User".into()),
        trusted_proxies: vec![Cidr::parse("10.0.0.1").unwrap()],
        auth_per_minute: 0,
        api_per_minute: 0,
        max_body: 1 << 20,
        metrics_token: None,
        update: UpdateMode::Off,
        image: "ghcr.io/lin8x/openpacketlab:latest".into(),
        docker_socket: "/nonexistent".into(),
        watchtower_image: "nickfedor/watchtower:latest".into(),
        release_url: String::new(),
    }
}

fn server(c: Config, peer: &str) -> Router {
    let peer: SocketAddr = format!("{peer}:5000").parse().unwrap();
    api::router(App::new(c, Db::memory().unwrap())).layer(MockConnectInfo(peer))
}

async fn call(
    r: &Router,
    method: &str,
    path: &str,
    token: Option<&str>,
    body: Option<Value>,
    headers: &[(&str, &str)],
) -> (StatusCode, Value) {
    let mut b = Request::builder()
        .method(method)
        .uri(path)
        .header("content-type", "application/json");
    if let Some(t) = token {
        b = b.header("authorization", format!("Bearer {t}"));
    }
    for (k, v) in headers {
        b = b.header(*k, *v);
    }
    let req = b
        .body(body.map(|v| Body::from(v.to_string())).unwrap_or_else(Body::empty))
        .unwrap();
    let res = r.clone().oneshot(req).await.unwrap();
    let status = res.status();
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::String(String::from_utf8_lossy(&bytes).into())),
    )
}

fn op(id: &str, value: i64) -> Value {
    json!({ "id": id, "lab": "L", "entity": "device", "key": "R1", "field": "x", "value": value, "hlc": format!("{:015}-0000-A", value), "node": "A" })
}

#[tokio::test]
async fn accounts_devices_and_sync() {
    let r = server(cfg(), "192.0.2.7");
    let (s, info) = call(&r, "GET", "/api/v1/info", None, None, &[]).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(info["signup"], true);

    // The first account becomes the admin; after that, sign-ups are closed.
    let (s, a) = call(
        &r,
        "POST",
        "/api/v1/auth/signup",
        None,
        Some(json!({"name":"dana","password":"correct horse","device":"Laptop"})),
        &[],
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{a}");
    assert_eq!(a["user"]["admin"], true);
    let ta = a["token"].as_str().unwrap().to_string();
    let (s, _) = call(
        &r,
        "POST",
        "/api/v1/auth/signup",
        None,
        Some(json!({"name":"sam","password":"correct horse"})),
        &[],
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, _) = call(
        &r,
        "POST",
        "/api/v1/auth/login",
        None,
        Some(json!({"name":"dana","password":"wrong one!"})),
        &[],
    )
    .await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    let (s, b) = call(
        &r,
        "POST",
        "/api/v1/auth/login",
        None,
        Some(json!({"name":"dana","password":"correct horse","device":"Phone"})),
        &[],
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let tb = b["token"].as_str().unwrap().to_string();

    // Push is idempotent; pull pages through the log in order.
    let ops: Vec<Value> = (1..=5).map(|i| op(&format!("op{i}"), i)).collect();
    let (s, p) = call(
        &r,
        "POST",
        "/api/v1/sync/push",
        Some(&ta),
        Some(json!({ "ops": ops })),
        &[],
    )
    .await;
    assert_eq!((s, p["stored"].as_i64()), (StatusCode::OK, Some(5)));
    let (_, p) = call(
        &r,
        "POST",
        "/api/v1/sync/push",
        Some(&ta),
        Some(json!({ "ops": [op("op5", 5), op("op6", 6)] })),
        &[],
    )
    .await;
    assert_eq!(p["stored"], 1);
    let mut since = 0;
    let mut got = vec![];
    loop {
        let (s, page) = call(
            &r,
            "GET",
            &format!("/api/v1/sync/pull?since={since}&limit=4"),
            Some(&tb),
            None,
            &[],
        )
        .await;
        assert_eq!(s, StatusCode::OK);
        let ops = page["ops"].as_array().unwrap().clone();
        if ops.is_empty() {
            break;
        }
        got.extend(ops.iter().map(|o| o["id"].as_str().unwrap().to_string()));
        since = page["next"].as_i64().unwrap();
    }
    assert_eq!(got, ["op1", "op2", "op3", "op4", "op5", "op6"]);

    // Bad ops are refused as a whole.
    let (s, _) = call(
        &r,
        "POST",
        "/api/v1/sync/push",
        Some(&ta),
        Some(json!({ "ops": [{"id": "x"}] })),
        &[],
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);

    // Linked devices, and revoking one signs it out.
    let (_, d) = call(&r, "GET", "/api/v1/devices", Some(&ta), None, &[]).await;
    let list = d["devices"].as_array().unwrap();
    assert_eq!(list.len(), 2);
    let phone = list.iter().find(|x| x["name"] == "Phone").unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();
    assert_eq!(list.iter().find(|x| x["current"] == true).unwrap()["name"], "Laptop");
    let (s, _) = call(&r, "DELETE", &format!("/api/v1/devices/{phone}"), Some(&ta), None, &[]).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (s, _) = call(&r, "GET", "/api/v1/sync/pull", Some(&tb), None, &[]).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    let (s, _) = call(&r, "GET", "/api/v1/sync/pull", None, None, &[]).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn single_sign_on_only_from_trusted_proxies() {
    let direct = server(cfg(), "192.0.2.7");
    let (s, _) = call(
        &direct,
        "POST",
        "/api/v1/auth/sso",
        None,
        None,
        &[("remote-user", "mallory")],
    )
    .await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);

    let proxied = server(cfg(), "10.0.0.1");
    let (s, a) = call(
        &proxied,
        "POST",
        "/api/v1/auth/sso",
        None,
        Some(json!({"device":"Work PC"})),
        &[("remote-user", "alex")],
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{a}");
    assert_eq!(a["user"]["name"], "alex");
    let t = a["token"].as_str().unwrap();
    let (s, me) = call(&proxied, "GET", "/api/v1/me", Some(t), None, &[]).await;
    assert_eq!((s, me["user"]["name"].as_str()), (StatusCode::OK, Some("alex")));
    // An SSO account has no password, so it can't sign in with one.
    let (s, e) = call(
        &proxied,
        "POST",
        "/api/v1/auth/login",
        None,
        Some(json!({"name":"alex","password":"anything at all"})),
        &[],
    )
    .await;
    assert_eq!(s, StatusCode::UNAUTHORIZED, "{e}");
}

#[tokio::test]
async fn rate_limits_health_and_metrics() {
    let mut c = cfg();
    c.auth_per_minute = 2;
    let r = server(c, "192.0.2.9");
    let creds = json!({"name":"x","password":"nope nope"});
    for _ in 0..2 {
        assert_eq!(
            call(&r, "POST", "/api/v1/auth/login", None, Some(creds.clone()), &[])
                .await
                .0,
            StatusCode::UNAUTHORIZED
        );
    }
    assert_eq!(
        call(&r, "POST", "/api/v1/auth/login", None, Some(creds), &[]).await.0,
        StatusCode::TOO_MANY_REQUESTS
    );
    // Other routes have their own limit.
    assert_eq!(call(&r, "GET", "/api/v1/info", None, None, &[]).await.0, StatusCode::OK);

    assert_eq!(call(&r, "GET", "/healthz", None, None, &[]).await.0, StatusCode::OK);
    assert_eq!(call(&r, "GET", "/readyz", None, None, &[]).await.0, StatusCode::OK);
    let (s, m) = call(&r, "GET", "/metrics", None, None, &[]).await;
    assert_eq!(s, StatusCode::OK);
    let m = m.as_str().unwrap();
    assert!(m.contains("openpacketlab_rate_limited_total 1"), "{m}");
    assert!(m.contains("openpacketlab_auth_failures_total 2"), "{m}");

    let (s, u) = call(&r, "GET", "/api/server/update", None, None, &[]).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        (u["latest"].clone(), u["canUpdate"].clone()),
        (Value::Null, Value::Bool(false))
    );
    assert_eq!(
        call(&r, "POST", "/api/server/update", None, None, &[]).await.0,
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn sync_can_be_turned_off_and_web_is_served() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("index.html"), "<title>OpenPacketLab</title>").unwrap();
    std::fs::create_dir(dir.path().join("assets")).unwrap();
    std::fs::write(dir.path().join("assets/app.js"), "1").unwrap();
    let mut c = cfg();
    c.sync = false;
    c.web = Some(dir.path().to_path_buf());
    let r = server(c, "192.0.2.1");
    assert_eq!(
        call(
            &r,
            "POST",
            "/api/v1/auth/signup",
            None,
            Some(json!({"name":"a","password":"12345678"})),
            &[]
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    let (s, page) = call(&r, "GET", "/labs/some/deep/link", None, None, &[]).await;
    assert_eq!(s, StatusCode::OK);
    assert!(page.as_str().unwrap().contains("OpenPacketLab"));
    let res = r
        .clone()
        .oneshot(Request::get("/assets/app.js").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert!(res.headers()["cache-control"].to_str().unwrap().contains("immutable"));
    assert!(res.headers().contains_key("content-security-policy"));
}

#[test]
fn forwarded_for_only_from_trusted_proxies() {
    let c = cfg();
    let mut h = axum::http::HeaderMap::new();
    h.insert("x-forwarded-for", "203.0.113.5, 10.0.0.1".parse().unwrap());
    assert_eq!(
        api::client_ip(&c, "10.0.0.1".parse().unwrap(), &h).to_string(),
        "203.0.113.5"
    );
    assert_eq!(
        api::client_ip(&c, "192.0.2.3".parse().unwrap(), &h).to_string(),
        "192.0.2.3"
    );
}
