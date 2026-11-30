// The version lives in package.json only.
fn main() {
    println!("cargo:rerun-if-changed=../package.json");
    let pkg = std::fs::read_to_string("../package.json").unwrap_or_default();
    let version = pkg
        .lines()
        .find_map(|l| l.trim().strip_prefix("\"version\":"))
        .map(|v| v.trim().trim_matches(|c| c == '"' || c == ',' || c == ' ').to_string())
        .unwrap_or_else(|| "0.0.0".into());
    println!("cargo:rustc-env=OPL_VERSION={version}");
}
