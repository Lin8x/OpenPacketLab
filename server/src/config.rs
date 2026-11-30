// Settings, all from environment variables (documented in docs/self-hosting.md).

use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Signup {
    /// Only the first account can sign up (it becomes the admin). The default.
    First,
    Open,
    Closed,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum UpdateMode {
    /// No update checks at all (no outbound requests).
    Off,
    /// Check for newer releases and show them in the app. The default.
    Notify,
    /// Also let an admin update the container from the app (needs the Docker socket).
    Auto,
}

#[derive(Clone, Debug)]
pub struct Config {
    pub listen: SocketAddr,
    pub data: PathBuf,
    pub web: Option<PathBuf>,
    pub sync: bool,
    pub signup: Signup,
    /// Header set by an SSO proxy (oauth2-proxy, Authelia, Authentik...), e.g. "Remote-User".
    pub auth_header: Option<String>,
    /// Proxies whose X-Forwarded-For and auth header we believe.
    pub trusted_proxies: Vec<Cidr>,
    pub auth_per_minute: u32,
    pub api_per_minute: u32,
    pub max_body: usize,
    pub metrics_token: Option<String>,
    pub update: UpdateMode,
    pub image: String,
    pub docker_socket: PathBuf,
    pub watchtower_image: String,
    pub release_url: String,
}

fn var(k: &str) -> Option<String> {
    std::env::var(k).ok().filter(|v| !v.trim().is_empty())
}

fn num<T: std::str::FromStr>(k: &str, d: T) -> Result<T, String> {
    match var(k) {
        None => Ok(d),
        Some(v) => v.trim().parse().map_err(|_| format!("{k}: not a number: {v}")),
    }
}

fn flag(k: &str, d: bool) -> Result<bool, String> {
    match var(k).map(|v| v.to_lowercase()) {
        None => Ok(d),
        Some(v) if ["1", "true", "yes", "on"].contains(&v.as_str()) => Ok(true),
        Some(v) if ["0", "false", "no", "off"].contains(&v.as_str()) => Ok(false),
        Some(v) => Err(format!("{k}: expected true or false, got {v}")),
    }
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        let port: u16 = num("OPL_PORT", 8080)?;
        let listen = match var("OPL_LISTEN") {
            Some(l) => l.parse().map_err(|_| format!("OPL_LISTEN: not an address: {l}"))?,
            None => SocketAddr::from(([0, 0, 0, 0], port)),
        };
        let signup = match var("OPL_SIGNUP").as_deref().map(str::to_lowercase).as_deref() {
            None | Some("first") => Signup::First,
            Some("open") => Signup::Open,
            Some("closed") => Signup::Closed,
            Some(v) => return Err(format!("OPL_SIGNUP: expected first, open or closed, got {v}")),
        };
        let update = match var("OPL_UPDATE").as_deref().map(str::to_lowercase).as_deref() {
            Some("off") => UpdateMode::Off,
            None | Some("notify") => UpdateMode::Notify,
            Some("auto") => UpdateMode::Auto,
            Some(v) => return Err(format!("OPL_UPDATE: expected off, notify or auto, got {v}")),
        };
        let trusted_proxies = var("OPL_TRUSTED_PROXIES")
            .unwrap_or_default()
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(Cidr::parse)
            .collect::<Result<_, _>>()?;
        let web = match var("OPL_WEB_DIR") {
            Some(d) => Some(PathBuf::from(d)),
            None => [PathBuf::from("/web"), PathBuf::from("dist"), PathBuf::from("../dist")]
                .into_iter()
                .find(|p| p.join("index.html").exists()),
        };
        Ok(Config {
            listen,
            data: PathBuf::from(var("OPL_DATA").unwrap_or_else(|| "data".into())),
            web,
            sync: flag("OPL_SYNC", true)?,
            signup,
            auth_header: var("OPL_AUTH_HEADER"),
            trusted_proxies,
            auth_per_minute: num("OPL_RATE_LIMIT_AUTH", 10)?,
            api_per_minute: num("OPL_RATE_LIMIT", 600)?,
            max_body: num::<usize>("OPL_MAX_BODY_MB", 16)? * 1024 * 1024,
            metrics_token: var("OPL_METRICS_TOKEN"),
            update,
            image: var("OPL_IMAGE").unwrap_or_else(|| "ghcr.io/lin8x/openpacketlab:latest".into()),
            docker_socket: PathBuf::from(var("OPL_DOCKER_SOCKET").unwrap_or_else(|| "/var/run/docker.sock".into())),
            watchtower_image: var("OPL_WATCHTOWER_IMAGE").unwrap_or_else(|| "nickfedor/watchtower:latest".into()),
            release_url: var("OPL_RELEASE_URL").unwrap_or_else(|| {
                "https://github.com/Lin8x/OpenPacketLab/releases/latest/download/latest.json".into()
            }),
        })
    }

    pub fn trusted(&self, ip: IpAddr) -> bool {
        self.trusted_proxies.iter().any(|c| c.contains(ip))
    }
}

#[derive(Clone, Debug)]
pub struct Cidr {
    net: IpAddr,
    bits: u8,
}

impl Cidr {
    pub fn parse(s: &str) -> Result<Self, String> {
        let (ip, bits) = match s.split_once('/') {
            Some((ip, b)) => (ip, Some(b)),
            None => (s, None),
        };
        let net: IpAddr = ip
            .parse()
            .map_err(|_| format!("OPL_TRUSTED_PROXIES: not an address: {s}"))?;
        let max = if net.is_ipv4() { 32 } else { 128 };
        let bits = match bits {
            Some(b) => b
                .parse::<u8>()
                .ok()
                .filter(|b| *b <= max)
                .ok_or(format!("OPL_TRUSTED_PROXIES: bad prefix: {s}"))?,
            None => max,
        };
        Ok(Cidr { net, bits })
    }

    pub fn contains(&self, ip: IpAddr) -> bool {
        let ip = match ip {
            IpAddr::V6(v6) => v6.to_ipv4_mapped().map(IpAddr::V4).unwrap_or(ip),
            v4 => v4,
        };
        match (self.net, ip) {
            (IpAddr::V4(n), IpAddr::V4(i)) => {
                let mask = if self.bits == 0 {
                    0
                } else {
                    u32::MAX << (32 - self.bits)
                };
                u32::from(n) & mask == u32::from(i) & mask
            }
            (IpAddr::V6(n), IpAddr::V6(i)) => {
                let mask = if self.bits == 0 {
                    0
                } else {
                    u128::MAX << (128 - self.bits)
                };
                u128::from(n) & mask == u128::from(i) & mask
            }
            _ => false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cidr() {
        let c = Cidr::parse("10.0.0.0/8").unwrap();
        assert!(c.contains("10.1.2.3".parse().unwrap()));
        assert!(c.contains("::ffff:10.1.2.3".parse().unwrap()));
        assert!(!c.contains("11.0.0.1".parse().unwrap()));
        assert!(Cidr::parse("172.18.0.2")
            .unwrap()
            .contains("172.18.0.2".parse().unwrap()));
        assert!(Cidr::parse("fd00::/8").unwrap().contains("fd12::1".parse().unwrap()));
        assert!(Cidr::parse("10.0.0.0/33").is_err());
    }
}
