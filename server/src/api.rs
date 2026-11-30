// HTTP routes. The REST API is described in openapi.json (served at /api/openapi.json).

use crate::config::{Config, Signup, UpdateMode};
use crate::db::{self, Db, User};
use crate::ratelimit::Limiter;
use crate::update::{self, Checker};
use axum::body::Body;
use axum::extract::{ConnectInfo, DefaultBodyLimit, Path, Query, Request, State};
use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{json, Value};
use std::net::{IpAddr, SocketAddr};
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::sync::Arc;
use std::time::Instant;
use tower_http::compression::CompressionLayer;
use tower_http::cors::{Any, CorsLayer};
use tower_http::decompression::RequestDecompressionLayer;
use tower_http::services::{ServeDir, ServeFile};

pub const MAX_OPS_PER_PUSH: usize = 5000;
pub const MAX_PULL: i64 = 1000;

#[derive(Default)]
pub struct Metrics {
    pub requests: AtomicU64,
    pub rate_limited: AtomicU64,
    pub auth_failures: AtomicU64,
    pub ops_pushed: AtomicU64,
    pub ops_pulled: AtomicU64,
}

pub struct App {
    pub cfg: Config,
    pub db: Db,
    auth_limit: Limiter,
    api_limit: Limiter,
    updates: Checker,
    pub metrics: Metrics,
    started: Instant,
}

pub type Shared = Arc<App>;

impl App {
    pub fn new(cfg: Config, db: Db) -> Shared {
        Arc::new(App {
            auth_limit: Limiter::new(cfg.auth_per_minute),
            api_limit: Limiter::new(cfg.api_per_minute),
            cfg,
            db,
            updates: Checker::default(),
            metrics: Metrics::default(),
            started: Instant::now(),
        })
    }
}

pub struct ApiError(StatusCode, String);

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.0, Json(json!({ "error": self.1 }))).into_response()
    }
}

impl From<db::Error> for ApiError {
    fn from(e: db::Error) -> Self {
        let code = match e {
            db::Error::Exists => StatusCode::CONFLICT,
            db::Error::NotFound => StatusCode::NOT_FOUND,
            db::Error::BadPassword => StatusCode::UNAUTHORIZED,
            db::Error::Invalid(_) => StatusCode::BAD_REQUEST,
            db::Error::Sql(_) => {
                eprintln!(
                    "{{\"level\":\"error\",\"msg\":\"{}\"}}",
                    e.to_string().replace('"', "'")
                );
                return ApiError(StatusCode::INTERNAL_SERVER_ERROR, "server error".into());
            }
        };
        ApiError(code, e.to_string())
    }
}

fn err(code: StatusCode, msg: &str) -> ApiError {
    ApiError(code, msg.into())
}

type ApiResult<T> = Result<T, ApiError>;

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> db::Result<T> + Send + 'static) -> ApiResult<T> {
    tokio::task::spawn_blocking(f)
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "server error"))?
        .map_err(Into::into)
}

/// The client's address: the peer, or the first untrusted address in X-Forwarded-For when the
/// peer is a trusted proxy.
pub fn client_ip(cfg: &Config, peer: IpAddr, h: &HeaderMap) -> IpAddr {
    if !cfg.trusted(peer) {
        return peer;
    }
    let xff = h.get("x-forwarded-for").and_then(|v| v.to_str().ok()).unwrap_or("");
    for part in xff.rsplit(',') {
        match part.trim().parse::<IpAddr>() {
            Ok(ip) if cfg.trusted(ip) => continue,
            Ok(ip) => return ip,
            Err(_) => break,
        }
    }
    peer
}

struct Caller {
    user: User,
    device: String,
}

/// Who is calling: a device token, or the SSO header from a trusted proxy.
async fn caller(app: &App, peer: IpAddr, h: &HeaderMap) -> ApiResult<Caller> {
    if let Some(t) = h
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
    {
        let (db, t) = (app.db.clone(), t.trim().to_string());
        if let Some((user, device)) = blocking(move || db.authenticate(&t)).await? {
            return Ok(Caller { user, device });
        }
        app.metrics.auth_failures.fetch_add(1, Relaxed);
        return Err(err(
            StatusCode::UNAUTHORIZED,
            "this device was signed out; sign in again",
        ));
    }
    if let Some(user) = sso_user(app, peer, h).await? {
        return Ok(Caller {
            user,
            device: String::new(),
        });
    }
    Err(err(StatusCode::UNAUTHORIZED, "sign in first"))
}

async fn sso_user(app: &App, peer: IpAddr, h: &HeaderMap) -> ApiResult<Option<User>> {
    let Some(name_header) = &app.cfg.auth_header else {
        return Ok(None);
    };
    if !app.cfg.trusted(peer) {
        return Ok(None);
    }
    let Some(name) = h
        .get(name_header.as_str())
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|n| !n.is_empty())
    else {
        return Ok(None);
    };
    let (db, name) = (app.db.clone(), name.to_string());
    let user = blocking(move || match db.user_by_name(&name)? {
        Some(u) => Ok(u),
        None => {
            let first = db.user_count()? == 0;
            match db.add_user(&name, None, first) {
                Err(db::Error::Exists) => db.user_by_name(&name)?.ok_or(db::Error::NotFound),
                r => r,
            }
        }
    })
    .await?;
    Ok(Some(user))
}

pub fn router(app: Shared) -> Router {
    let api = Router::new()
        .route("/info", get(info))
        .route("/auth/signup", post(signup))
        .route("/auth/login", post(login))
        .route("/auth/sso", post(sso))
        .route("/auth/logout", post(logout))
        .route("/me", get(me))
        .route("/devices", get(devices))
        .route("/devices/{id}", delete(revoke).patch(rename))
        .route("/sync/push", post(push))
        .route("/sync/pull", get(pull))
        .layer(DefaultBodyLimit::max(app.cfg.max_body))
        .layer(RequestDecompressionLayer::new())
        .layer(
            // Tokens go in the Authorization header, never cookies, so any origin may call the
            // API (the desktop and mobile apps run on their own origins).
            CorsLayer::new()
                .allow_origin(Any)
                .allow_methods([Method::GET, Method::POST, Method::PATCH, Method::DELETE])
                .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE, header::CONTENT_ENCODING]),
        );

    let web: Router<Shared> = match &app.cfg.web {
        Some(dir) => {
            Router::new().fallback_service(ServeDir::new(dir).fallback(ServeFile::new(dir.join("index.html"))))
        }
        None => Router::new().fallback(|| async {
            (
                StatusCode::NOT_FOUND,
                "This server doesn't include the web app. Set OPL_WEB_DIR.\n",
            )
        }),
    };

    Router::new()
        .route("/healthz", get(|| async { "ok\n" }))
        .route("/readyz", get(readyz))
        .route("/metrics", get(metrics))
        .route(
            "/api/openapi.json",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "application/json")],
                    include_str!("../openapi.json"),
                )
            }),
        )
        .route("/api/server/update", get(update_status).post(update_start))
        .nest("/api/v1", api)
        .merge(web)
        .layer(middleware::from_fn_with_state(app.clone(), guard))
        .layer(CompressionLayer::new())
        .with_state(app)
}

/// Rate limits, security headers and cache headers for every request.
async fn guard(
    State(app): State<Shared>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    req: Request,
    next: Next,
) -> Response {
    app.metrics.requests.fetch_add(1, Relaxed);
    let path = req.uri().path().to_string();
    let ip = client_ip(&app.cfg, peer.ip(), req.headers());
    if path.starts_with("/api/") && req.method() != Method::OPTIONS {
        let limiter = if path.starts_with("/api/v1/auth/") {
            &app.auth_limit
        } else {
            &app.api_limit
        };
        if !limiter.allow(ip) {
            app.metrics.rate_limited.fetch_add(1, Relaxed);
            let mut r = err(
                StatusCode::TOO_MANY_REQUESTS,
                "too many requests; try again in a minute",
            )
            .into_response();
            r.headers_mut()
                .insert(header::RETRY_AFTER, HeaderValue::from_static("60"));
            return r;
        }
    }
    let mut res = next.run(req).await;
    let h = res.headers_mut();
    h.insert("x-content-type-options", HeaderValue::from_static("nosniff"));
    h.insert("referrer-policy", HeaderValue::from_static("no-referrer"));
    if !path.starts_with("/api/") {
        h.insert(
            "content-security-policy",
            HeaderValue::from_static(
                "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' https: http:; worker-src 'self'",
            ),
        );
        let cache = if path.starts_with("/assets/") {
            "public, max-age=31536000, immutable"
        } else {
            "no-cache"
        };
        h.insert(header::CACHE_CONTROL, HeaderValue::from_static(cache));
    } else {
        h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    res
}

async fn readyz(State(app): State<Shared>) -> Response {
    let db = app.db.clone();
    let ok = tokio::task::spawn_blocking(move || db.ready()).await.unwrap_or(false);
    if ok {
        (StatusCode::OK, "ready\n").into_response()
    } else {
        (StatusCode::SERVICE_UNAVAILABLE, "database unavailable\n").into_response()
    }
}

async fn metrics(State(app): State<Shared>, h: HeaderMap) -> ApiResult<Response> {
    if let Some(t) = &app.cfg.metrics_token {
        let given = h
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer "));
        if given != Some(t.as_str()) {
            return Err(err(StatusCode::UNAUTHORIZED, "metrics need OPL_METRICS_TOKEN"));
        }
    }
    let db = app.db.clone();
    let (users, devices, ops) = blocking(move || db.stats()).await?;
    let m = &app.metrics;
    let body = format!(
        "# HELP openpacketlab_info Server version.\n# TYPE openpacketlab_info gauge\nopenpacketlab_info{{version=\"{}\"}} 1\n\
         # TYPE openpacketlab_uptime_seconds gauge\nopenpacketlab_uptime_seconds {}\n\
         # TYPE openpacketlab_http_requests_total counter\nopenpacketlab_http_requests_total {}\n\
         # TYPE openpacketlab_rate_limited_total counter\nopenpacketlab_rate_limited_total {}\n\
         # TYPE openpacketlab_auth_failures_total counter\nopenpacketlab_auth_failures_total {}\n\
         # TYPE openpacketlab_ops_pushed_total counter\nopenpacketlab_ops_pushed_total {}\n\
         # TYPE openpacketlab_ops_pulled_total counter\nopenpacketlab_ops_pulled_total {}\n\
         # TYPE openpacketlab_users gauge\nopenpacketlab_users {users}\n\
         # TYPE openpacketlab_devices gauge\nopenpacketlab_devices {devices}\n\
         # TYPE openpacketlab_ops_stored gauge\nopenpacketlab_ops_stored {ops}\n",
        update::VERSION,
        app.started.elapsed().as_secs(),
        m.requests.load(Relaxed),
        m.rate_limited.load(Relaxed),
        m.auth_failures.load(Relaxed),
        m.ops_pushed.load(Relaxed),
        m.ops_pulled.load(Relaxed),
    );
    Ok(([(header::CONTENT_TYPE, "text/plain; version=0.0.4")], body).into_response())
}

fn sync_on(app: &App) -> ApiResult<()> {
    if app.cfg.sync {
        Ok(())
    } else {
        Err(err(StatusCode::NOT_FOUND, "sync is turned off on this server"))
    }
}

async fn info(State(app): State<Shared>) -> ApiResult<Json<Value>> {
    let db = app.db.clone();
    let users = blocking(move || db.user_count()).await?;
    let signup = match app.cfg.signup {
        Signup::Open => true,
        Signup::First => users == 0,
        Signup::Closed => false,
    };
    Ok(Json(json!({
        "name": "OpenPacketLab",
        "version": update::VERSION,
        "sync": app.cfg.sync,
        "signup": signup && app.cfg.sync,
        "sso": app.cfg.auth_header.is_some(),
        "api": 1,
    })))
}

#[derive(Deserialize)]
struct Credentials {
    name: String,
    password: String,
    #[serde(default)]
    device: String,
}

fn session(user: &User, id: String, token: String) -> Json<Value> {
    Json(json!({ "token": token, "device": id, "user": user }))
}

async fn signup(State(app): State<Shared>, Json(c): Json<Credentials>) -> ApiResult<Json<Value>> {
    sync_on(&app)?;
    let db = app.db.clone();
    let policy = app.cfg.signup;
    let (user, id, token) = blocking(move || {
        let first = db.user_count()? == 0;
        let allowed = match policy {
            Signup::Open => true,
            Signup::First => first,
            Signup::Closed => false,
        };
        if !allowed {
            return Err(db::Error::Invalid(
                "sign-ups are closed on this server; ask its admin for an account".into(),
            ));
        }
        let user = db.add_user(&c.name, Some(&c.password), first)?;
        let (id, token) = db.add_device(user.id, &c.device)?;
        Ok((user, id, token))
    })
    .await
    .map_err(|e| {
        if e.1.contains("closed") {
            ApiError(StatusCode::FORBIDDEN, e.1)
        } else {
            e
        }
    })?;
    Ok(session(&user, id, token))
}

async fn login(State(app): State<Shared>, Json(c): Json<Credentials>) -> ApiResult<Json<Value>> {
    sync_on(&app)?;
    let db = app.db.clone();
    let r = blocking(move || {
        let user = db.check_password(&c.name, &c.password)?;
        let (id, token) = db.add_device(user.id, &c.device)?;
        Ok((user, id, token))
    })
    .await;
    if r.is_err() {
        app.metrics.auth_failures.fetch_add(1, Relaxed);
    }
    let (user, id, token) = r?;
    Ok(session(&user, id, token))
}

#[derive(Deserialize, Default)]
struct DeviceName {
    #[serde(default)]
    device: String,
    #[serde(default)]
    name: String,
}

/// Turns an SSO session (the trusted proxy's header) into a device token for the apps.
async fn sso(
    State(app): State<Shared>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    h: HeaderMap,
    body: axum::body::Bytes,
) -> ApiResult<Json<Value>> {
    sync_on(&app)?;
    let user = sso_user(&app, peer.ip(), &h).await?.ok_or(err(
        StatusCode::UNAUTHORIZED,
        "single sign-on isn't set up, or the proxy didn't send the user",
    ))?;
    let device = serde_json::from_slice::<DeviceName>(&body)
        .map(|b| b.device)
        .unwrap_or_default();
    let (db, uid) = (app.db.clone(), user.id);
    let (id, token) = blocking(move || db.add_device(uid, &device)).await?;
    Ok(session(&user, id, token))
}

async fn logout(
    State(app): State<Shared>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    h: HeaderMap,
) -> ApiResult<StatusCode> {
    let c = caller(&app, peer.ip(), &h).await?;
    if !c.device.is_empty() {
        let db = app.db.clone();
        blocking(move || db.revoke_device(c.user.id, &c.device)).await?;
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn me(
    State(app): State<Shared>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    h: HeaderMap,
) -> ApiResult<Json<Value>> {
    let c = caller(&app, peer.ip(), &h).await?;
    Ok(Json(json!({ "user": c.user, "device": c.device })))
}

async fn devices(
    State(app): State<Shared>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    h: HeaderMap,
) -> ApiResult<Json<Value>> {
    let c = caller(&app, peer.ip(), &h).await?;
    let db = app.db.clone();
    let list = blocking(move || db.devices(c.user.id, &c.device)).await?;
    Ok(Json(json!({ "devices": list })))
}

async fn revoke(
    State(app): State<Shared>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    h: HeaderMap,
    Path(id): Path<String>,
) -> ApiResult<StatusCode> {
    let c = caller(&app, peer.ip(), &h).await?;
    let db = app.db.clone();
    blocking(move || db.revoke_device(c.user.id, &id)).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn rename(
    State(app): State<Shared>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    h: HeaderMap,
    Path(id): Path<String>,
    Json(b): Json<DeviceName>,
) -> ApiResult<StatusCode> {
    let c = caller(&app, peer.ip(), &h).await?;
    let db = app.db.clone();
    blocking(move || db.rename_device(c.user.id, &id, &b.name)).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct Push {
    ops: Vec<Value>,
}

fn check_op(op: &Value) -> Result<(String, String), String> {
    let o = op.as_object().ok_or("each op is an object")?;
    let s = |k: &str| o.get(k).and_then(Value::as_str);
    let id = s("id")
        .filter(|i| !i.is_empty() && i.len() <= 200)
        .ok_or("each op needs an id")?;
    for k in ["lab", "entity", "field", "hlc", "node"] {
        if s(k).is_none() {
            return Err(format!("op {id} has no {k}"));
        }
    }
    Ok((id.to_string(), op.to_string()))
}

async fn push(
    State(app): State<Shared>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    h: HeaderMap,
    Json(p): Json<Push>,
) -> ApiResult<Json<Value>> {
    sync_on(&app)?;
    let c = caller(&app, peer.ip(), &h).await?;
    if p.ops.len() > MAX_OPS_PER_PUSH {
        return Err(err(
            StatusCode::PAYLOAD_TOO_LARGE,
            &format!("send at most {MAX_OPS_PER_PUSH} ops at a time"),
        ));
    }
    let ops = p
        .ops
        .iter()
        .map(check_op)
        .collect::<Result<Vec<_>, _>>()
        .map_err(|m| ApiError(StatusCode::BAD_REQUEST, m))?;
    let n = ops.len();
    let db = app.db.clone();
    let stored = blocking(move || db.push(c.user.id, &ops)).await?;
    app.metrics.ops_pushed.fetch_add(stored as u64, Relaxed);
    Ok(Json(json!({ "received": n, "stored": stored })))
}

#[derive(Deserialize)]
struct PullQuery {
    #[serde(default)]
    since: i64,
    limit: Option<i64>,
}

async fn pull(
    State(app): State<Shared>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    h: HeaderMap,
    Query(q): Query<PullQuery>,
) -> ApiResult<Response> {
    sync_on(&app)?;
    let c = caller(&app, peer.ip(), &h).await?;
    let limit = q.limit.unwrap_or(500).clamp(1, MAX_PULL);
    let db = app.db.clone();
    let (ops, next) = blocking(move || db.pull(c.user.id, q.since.max(0), limit)).await?;
    app.metrics.ops_pulled.fetch_add(ops.len() as u64, Relaxed);
    // The ops are stored as JSON already; join them without parsing.
    let body = format!("{{\"ops\":[{}],\"next\":{next}}}", ops.join(","));
    Ok(([(header::CONTENT_TYPE, "application/json")], Body::from(body)).into_response())
}

async fn update_status(State(app): State<Shared>) -> Json<update::Status> {
    Json(app.updates.status(&app.cfg).await)
}

async fn update_start(
    State(app): State<Shared>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    h: HeaderMap,
) -> ApiResult<Json<Value>> {
    if app.cfg.update != UpdateMode::Auto {
        return Err(err(
            StatusCode::FORBIDDEN,
            "updating from the app is off on this server (OPL_UPDATE=auto turns it on)",
        ));
    }
    let c = caller(&app, peer.ip(), &h).await?;
    if !c.user.admin {
        return Err(err(StatusCode::FORBIDDEN, "only the server's admin can update it"));
    }
    update::start(&app.cfg)
        .await
        .map_err(|m| ApiError(StatusCode::BAD_GATEWAY, m))?;
    Ok(Json(json!({ "started": true })))
}
