// Updates for the server itself.
//
// The server checks the release metadata (latest.json) at most every six hours, unless
// OPL_UPDATE=off. With OPL_UPDATE=auto and the Docker socket mounted, an admin can update from the
// app: the server starts a one-shot Watchtower container that pulls the new image and recreates
// this container with the same settings and volumes. Otherwise the app shows the command to run.

use crate::config::{Config, UpdateMode};
use serde::Serialize;
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub const VERSION: &str = env!("OPL_VERSION");
const CHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);

#[derive(Serialize, Clone)]
pub struct Status {
    pub version: &'static str,
    pub image: String,
    pub latest: Option<String>,
    #[serde(rename = "canUpdate")]
    pub can_update: bool,
    pub command: String,
}

#[derive(Default)]
pub struct Checker {
    last: Mutex<Option<(Instant, Option<String>)>>,
}

impl Checker {
    pub async fn status(&self, cfg: &Config) -> Status {
        let latest = if cfg.update == UpdateMode::Off {
            None
        } else {
            self.latest(cfg).await
        };
        let latest = latest.filter(|l| newer(l, VERSION));
        Status {
            version: VERSION,
            image: cfg.image.clone(),
            can_update: latest.is_some() && cfg.update == UpdateMode::Auto && cfg.docker_socket.exists(),
            latest,
            command: "docker compose pull && docker compose up -d".into(),
        }
    }

    async fn latest(&self, cfg: &Config) -> Option<String> {
        if let Some((at, v)) = self.last.lock().unwrap_or_else(|p| p.into_inner()).clone() {
            if at.elapsed() < CHECK_EVERY {
                return v;
            }
        }
        let v = fetch_latest(&cfg.release_url).await;
        *self.last.lock().unwrap_or_else(|p| p.into_inner()) = Some((Instant::now(), v.clone()));
        v
    }
}

/// The version in a latest.json file. The request carries no personal data or ID.
async fn fetch_latest(url: &str) -> Option<String> {
    if !url.starts_with("https://") && !url.starts_with("http://127.0.0.1") && !url.starts_with("http://localhost") {
        return None;
    }
    let client = reqwest::Client::builder()
        .user_agent(concat!("OpenPacketLab-server/", env!("OPL_VERSION")))
        .timeout(Duration::from_secs(15))
        .build()
        .ok()?;
    let v: serde_json::Value = client
        .get(url)
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?
        .json()
        .await
        .ok()?;
    let s = v.get("version")?.as_str()?.trim_start_matches('v').to_string();
    semver::Version::parse(&s).ok().map(|_| s)
}

pub fn newer(a: &str, b: &str) -> bool {
    match (
        semver::Version::parse(a.trim_start_matches('v')),
        semver::Version::parse(b.trim_start_matches('v')),
    ) {
        (Ok(a), Ok(b)) => a > b,
        _ => false,
    }
}

/// Starts the update. Returns once Watchtower is running; it then replaces this container.
pub async fn start(cfg: &Config) -> Result<(), String> {
    if cfg.update != UpdateMode::Auto {
        return Err("updating from the app is off; set OPL_UPDATE=auto and mount the Docker socket".into());
    }
    let sock = cfg.docker_socket.clone();
    if !sock.exists() {
        return Err(format!("the Docker socket isn't mounted at {}", sock.display()));
    }
    // Our own container: its ID is the hostname unless someone changed it.
    let me = std::env::var("OPL_CONTAINER")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_default();
    let (code, body) = docker(&sock, "GET", &format!("/containers/{me}/json"), None).await?;
    if code != 200 {
        return Err("couldn't find this container through the Docker socket; set OPL_CONTAINER to its name".into());
    }
    let info: serde_json::Value = serde_json::from_slice(&body).map_err(|e| e.to_string())?;
    let name = info["Name"]
        .as_str()
        .unwrap_or_default()
        .trim_start_matches('/')
        .to_string();
    if name.is_empty() {
        return Err("the container has no name".into());
    }
    let (repo, tag) = split_image(&cfg.watchtower_image);
    let (code, _) = docker(
        &sock,
        "POST",
        &format!("/images/create?fromImage={repo}&tag={tag}"),
        None,
    )
    .await?;
    if code != 200 {
        return Err(format!("couldn't pull {}", cfg.watchtower_image));
    }
    let spec = serde_json::json!({
        "Image": cfg.watchtower_image,
        "Cmd": ["--run-once", "--cleanup", name],
        "HostConfig": { "AutoRemove": true, "Binds": [format!("{}:/var/run/docker.sock", sock.display())] },
        "Labels": { "io.github.lin8x.openpacketlab.updater": "1" },
    });
    let (code, body) = docker(&sock, "POST", "/containers/create", Some(spec.to_string())).await?;
    if code != 201 {
        return Err(format!(
            "couldn't start the updater: {}",
            String::from_utf8_lossy(&body)
        ));
    }
    let id = serde_json::from_slice::<serde_json::Value>(&body)
        .ok()
        .and_then(|v| v["Id"].as_str().map(String::from))
        .unwrap_or_default();
    let (code, _) = docker(&sock, "POST", &format!("/containers/{id}/start"), None).await?;
    if code != 204 && code != 304 {
        return Err("couldn't start the updater".into());
    }
    Ok(())
}

fn split_image(image: &str) -> (String, String) {
    match image.rsplit_once(':') {
        Some((r, t)) if !t.contains('/') => (r.to_string(), t.to_string()),
        _ => (image.to_string(), "latest".into()),
    }
}

/// A tiny HTTP/1.1 client for the Docker Engine API on a unix socket.
#[cfg(unix)]
async fn docker(
    sock: &std::path::Path,
    method: &str,
    path: &str,
    body: Option<String>,
) -> Result<(u16, Vec<u8>), String> {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let mut s = tokio::net::UnixStream::connect(sock)
        .await
        .map_err(|e| format!("Docker socket: {e}"))?;
    let body = body.unwrap_or_default();
    let req = format!(
        "{method} /v1.44{path} HTTP/1.1\r\nHost: docker\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",
        body.len()
    );
    s.write_all(req.as_bytes()).await.map_err(|e| e.to_string())?;
    let mut buf = Vec::new();
    tokio::time::timeout(Duration::from_secs(300), s.read_to_end(&mut buf))
        .await
        .map_err(|_| "Docker didn't answer".to_string())?
        .map_err(|e| e.to_string())?;
    parse_response(&buf)
}

#[cfg(not(unix))]
async fn docker(_: &std::path::Path, _: &str, _: &str, _: Option<String>) -> Result<(u16, Vec<u8>), String> {
    Err("updating through Docker needs a unix socket".into())
}

fn parse_response(buf: &[u8]) -> Result<(u16, Vec<u8>), String> {
    let end = buf
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .ok_or("bad response from Docker")?;
    let head = String::from_utf8_lossy(&buf[..end]).to_string();
    let code = head
        .split_whitespace()
        .nth(1)
        .and_then(|c| c.parse().ok())
        .ok_or("bad response from Docker")?;
    let mut body = buf[end + 4..].to_vec();
    if head.to_lowercase().contains("transfer-encoding: chunked") {
        body = dechunk(&body);
    }
    Ok((code, body))
}

fn dechunk(mut b: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    while let Some(i) = b.windows(2).position(|w| w == b"\r\n") {
        let size = usize::from_str_radix(
            String::from_utf8_lossy(&b[..i]).split(';').next().unwrap_or("").trim(),
            16,
        )
        .unwrap_or(0);
        if size == 0 || b.len() < i + 2 + size {
            break;
        }
        out.extend_from_slice(&b[i + 2..i + 2 + size]);
        b = &b[(i + 4 + size).min(b.len())..];
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_and_images() {
        assert!(newer("0.2.0", "0.1.9"));
        assert!(newer("v1.0.0", "1.0.0-beta.1"));
        assert!(!newer("0.1.0", "0.1.0"));
        assert!(!newer("garbage", "0.1.0"));
        assert_eq!(
            split_image("nickfedor/watchtower:1.2"),
            ("nickfedor/watchtower".into(), "1.2".into())
        );
        assert_eq!(
            split_image("localhost:5000/wt"),
            ("localhost:5000/wt".into(), "latest".into())
        );
    }

    #[test]
    fn docker_responses() {
        let r = b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n6\r\n world\r\n0\r\n\r\n";
        assert_eq!(parse_response(r).unwrap(), (200, b"hello world".to_vec()));
        let r = b"HTTP/1.1 201 Created\r\nContent-Length: 2\r\n\r\n{}";
        assert_eq!(parse_response(r).unwrap(), (201, b"{}".to_vec()));
    }
}
