// OpenPacketLab server: serves the web app and, optionally, syncs labs between a person's devices.
//
//   openpacketlab-server [serve]            run the server (the default)
//   openpacketlab-server healthcheck        exit 0 when the server answers (for Docker)
//   openpacketlab-server user add NAME [--admin]   (password from OPL_PASSWORD or stdin)
//   openpacketlab-server user list | passwd NAME | delete NAME
//   openpacketlab-server device list NAME | revoke NAME ID
//   openpacketlab-server backup FILE        a consistent copy of the database
//   openpacketlab-server version

mod api;
mod config;
mod db;
mod ratelimit;
mod update;

use std::io::BufRead;
use std::net::SocketAddr;
use std::process::ExitCode;

fn log(level: &str, msg: &str) {
    let msg = serde_json::to_string(msg).unwrap_or_default();
    eprintln!("{{\"time\":{},\"level\":\"{level}\",\"msg\":{msg}}}", db::now());
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let a: Vec<&str> = args.iter().map(String::as_str).collect();
    let r = match a.as_slice() {
        [] | ["serve"] => serve(),
        ["healthcheck"] => healthcheck(),
        ["version" | "--version" | "-V"] => {
            println!("openpacketlab-server {}", update::VERSION);
            Ok(())
        }
        ["help" | "--help" | "-h"] => {
            println!(
                "{}",
                include_str!("main.rs")
                    .lines()
                    .skip(2)
                    .take(7)
                    .map(|l| l.trim_start_matches("//"))
                    .collect::<Vec<_>>()
                    .join("\n")
            );
            Ok(())
        }
        rest => admin(rest),
    };
    match r {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("openpacketlab-server: {e}");
            ExitCode::FAILURE
        }
    }
}

fn open_db() -> Result<(config::Config, db::Db), String> {
    let cfg = config::Config::from_env()?;
    let db = db::Db::open(&cfg.data).map_err(|e| e.to_string())?;
    Ok((cfg, db))
}

fn password() -> Result<String, String> {
    if let Ok(p) = std::env::var("OPL_PASSWORD") {
        return Ok(p);
    }
    eprint!("Password (at least 8 characters): ");
    let mut line = String::new();
    std::io::stdin()
        .lock()
        .read_line(&mut line)
        .map_err(|e| e.to_string())?;
    Ok(line.trim_end_matches(['\r', '\n']).to_string())
}

fn admin(a: &[&str]) -> Result<(), String> {
    let (_, db) = open_db()?;
    let e = |e: db::Error| e.to_string();
    let user = |name: &str| {
        db.user_by_name(name)
            .map_err(e)?
            .ok_or(format!("no account named {name}"))
    };
    match a {
        ["user", "add", name, rest @ ..] => {
            let admin = rest.contains(&"--admin");
            let u = db.add_user(name, Some(&password()?), admin).map_err(e)?;
            println!("Added {}{}", u.name, if admin { " (admin)" } else { "" });
        }
        ["user", "list"] => {
            for (u, devices, ops) in db.users().map_err(e)? {
                println!(
                    "{}{}\t{devices} devices\t{ops} changes",
                    u.name,
                    if u.admin { " (admin)" } else { "" }
                );
            }
        }
        ["user", "passwd", name] => {
            db.set_password(name, &password()?).map_err(e)?;
            println!("Changed the password for {name}");
        }
        ["user", "delete", name] => {
            db.delete_user(name).map_err(e)?;
            println!("Deleted {name} and everything synced to that account");
        }
        ["device", "list", name] => {
            let u = user(name)?;
            for d in db.devices(u.id, "").map_err(e)? {
                println!("{}\t{}\tlast seen {}", d.id, d.name, d.last_seen);
            }
        }
        ["device", "revoke", name, id] => {
            let u = user(name)?;
            db.revoke_device(u.id, id).map_err(e)?;
            println!("Signed out device {id}");
        }
        ["backup", file] => {
            db.backup_to(std::path::Path::new(file)).map_err(e)?;
            println!("Saved a copy of the database to {file}");
        }
        _ => return Err("unknown command; try --help".into()),
    }
    Ok(())
}

fn healthcheck() -> Result<(), String> {
    use std::io::{Read, Write};
    let cfg = config::Config::from_env()?;
    let port = cfg.listen.port();
    let mut s = std::net::TcpStream::connect_timeout(
        &SocketAddr::from(([127, 0, 0, 1], port)),
        std::time::Duration::from_secs(3),
    )
    .map_err(|e| format!("not answering on port {port}: {e}"))?;
    s.set_read_timeout(Some(std::time::Duration::from_secs(3))).ok();
    s.write_all(b"GET /readyz HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")
        .map_err(|e| e.to_string())?;
    let mut buf = String::new();
    s.read_to_string(&mut buf).ok();
    if buf.starts_with("HTTP/1.1 200") {
        Ok(())
    } else {
        Err(format!("unhealthy: {}", buf.lines().next().unwrap_or("no answer")))
    }
}

fn serve() -> Result<(), String> {
    let (cfg, db) = open_db()?;
    let rt = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .map_err(|e| e.to_string())?;
    rt.block_on(async move {
        let listen = cfg.listen;
        match &cfg.web {
            Some(w) => log("info", &format!("serving the web app from {}", w.display())),
            None => log("warn", "no web app found (set OPL_WEB_DIR); only the API is served"),
        }
        if cfg.auth_header.is_some() && cfg.trusted_proxies.is_empty() {
            log(
                "warn",
                "OPL_AUTH_HEADER is set but OPL_TRUSTED_PROXIES is empty, so single sign-on is ignored",
            );
        }
        let app = api::App::new(cfg, db);
        let router = api::router(app);
        let l = tokio::net::TcpListener::bind(listen)
            .await
            .map_err(|e| format!("can't listen on {listen}: {e}"))?;
        log(
            "info",
            &format!("OpenPacketLab server {} listening on {listen}", update::VERSION),
        );
        axum::serve(l, router.into_make_service_with_connect_info::<SocketAddr>())
            .with_graceful_shutdown(shutdown())
            .await
            .map_err(|e| e.to_string())?;
        log("info", "stopped");
        Ok(())
    })
}

async fn shutdown() {
    let ctrl_c = tokio::signal::ctrl_c();
    #[cfg(unix)]
    {
        let mut term =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).expect("signal handler");
        tokio::select! { _ = ctrl_c => {}, _ = term.recv() => {} }
    }
    #[cfg(not(unix))]
    let _ = ctrl_c.await;
}

#[cfg(test)]
mod tests;
