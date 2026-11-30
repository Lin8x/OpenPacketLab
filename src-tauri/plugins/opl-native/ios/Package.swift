// swift-tools-version:5.3
import PackageDescription

let package = Package(
  name: "tauri-plugin-opl-native",
  platforms: [.iOS(.v14)],
  products: [
    .library(name: "tauri-plugin-opl-native", type: .static, targets: ["tauri-plugin-opl-native"])
  ],
  dependencies: [
    .package(name: "Tauri", path: "../.tauri/tauri-api")
  ],
  targets: [
    .target(name: "tauri-plugin-opl-native", dependencies: [.byName(name: "Tauri")], path: "Sources")
  ]
)
