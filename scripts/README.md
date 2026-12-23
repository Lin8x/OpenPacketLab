# Dev scripts

Plain bash scripts for testing and releasing. Run them from anywhere.

| Script | What it does |
| --- | --- |
| `./scripts/run.sh [--web\|--release]` | Run the app straight from the source: the desktop app (default), the browser version, or an optimized desktop build |
| `./scripts/setup.sh` | Install npm dependencies |
| `./scripts/dev.sh [app\|web\|server\|android\|ios]` | Run with hot reload: the desktop app (default), the browser version, the sync server, or a phone app |
| `./scripts/doctor.sh` | Check the toolchain: Node, Rust, Docker, WebKitGTK, Android SDK/NDK and Java, Xcode, gpg, Playwright and release signing |
| `./scripts/test.sh [name\|all] [--watch]` | Run the tests, optionally filtered; `all` adds the server and browser tests |
| `./scripts/lint.sh` | Type check, Svelte check, `cargo fmt --check` and `clippy` |
| `./scripts/format.sh` | Format the Rust code (`cargo fmt`) |
| `./scripts/check.sh [--fast]` | Everything CI checks (types, tests, build, Rust fmt/clippy/tests) |
| `./scripts/build.sh [web\|app\|deb\|rpm\|appimage\|dmg\|msi\|nsis\|release\|server\|docker\|android\|ios\|ios-xcode]` | Build the web app, installers, the server, the image or the phone apps |
| `./scripts/icons.sh` | Export every icon for every platform from the layered SVGs in `design/icons`; `icons.sh mockup` builds the page that compares app icon concepts |
| `./scripts/android.sh`, `./scripts/ios.sh` | Set up and build the Android and iOS projects |
| `./scripts/size.sh` | Show the web bundle size |
| `./scripts/docker.sh [up\|pull\|down\|logs\|test]` | Run or smoke-test the container |
| `./scripts/backup-it.sh [--keep]` | Test S3, WebDAV, SFTP and FTP backups against servers in Docker |
| `./scripts/status.sh [--json] [--no-fetch]` | Read-only overview: your checkout, main on GitHub, the latest release (and whether all its files are attached) and what's waiting to be released |
| `./scripts/version.sh [x.y.z\|patch\|minor\|major]` | Show or set the version everywhere |
| `./scripts/release.sh [version] [--dry\|--ci]` | Ship a release in one step: pulls main, checks, version bump, changelog, tag, push, then waits for GitHub to build and publish it and shows `status.sh`. Stops on uncommitted changes or if main can't fast-forward. `--ci` has GitHub Actions do all of it instead |
| `./scripts/verify.sh FILE` | Check a release file against the signed `SHA256SUMS` |
| `./scripts/keys.sh` | Create the release, updater and Android signing keys (maintainers, once) |
| `./scripts/install.sh`, `install.ps1` | The one-line installers published with each release |
| `./scripts/clean.sh [--all]` | Remove build output (`--all` also removes `node_modules`) |
