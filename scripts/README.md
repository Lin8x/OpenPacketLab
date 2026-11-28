# Dev scripts

Plain bash scripts for testing and releasing. Run them from anywhere.

| Script | What it does |
| --- | --- |
| `./scripts/run.sh [--web\|--release]` | Run the app straight from the source: the desktop app (default), the browser version, or an optimized desktop build |
| `./scripts/setup.sh` | Install npm dependencies |
| `./scripts/doctor.sh` | Check Node, Rust, Docker, WebKitGTK and gh are installed |
| `./scripts/test.sh [name] [--watch]` | Run the tests, optionally filtered |
| `./scripts/check.sh [--fast]` | Everything CI checks (types, tests, build, Rust fmt/clippy/tests) |
| `./scripts/build.sh [web\|app\|deb\|rpm\|appimage\|dmg\|msi\|nsis]` | Build the web app or desktop installers |
| `./scripts/size.sh` | Show the web bundle size |
| `./scripts/docker.sh [up\|pull\|down\|logs\|test]` | Run or smoke-test the container |
| `./scripts/backup-it.sh [--keep]` | Test S3, WebDAV, SFTP and FTP backups against servers in Docker |
| `./scripts/version.sh [x.y.z\|patch\|minor\|major]` | Show or set the version everywhere |
| `./scripts/release.sh [version] [--dry]` | Ship a release in one step: checks, version bump, changelog, tag, push, then waits for GitHub to build and publish it |
| `./scripts/clean.sh` | Remove build output |
