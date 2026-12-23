import BackgroundTasks
import Foundation
import SwiftRs
import Tauri
import UIKit
import WebKit

struct ScheduleArgs: Decodable {
  let minutes: Double?
}

struct IconArgs: Decodable {
  let id: String
}

let refreshTask = "io.github.lin8x.openpacketlab.refresh"

class NativePlugin: Plugin {
  private static var registered = false

  override func load(webview: WKWebView) {
    // Safe areas: draw under the notch, Dynamic Island and home indicator and let the
    // page pad itself with env(safe-area-inset-*). With the default automatic
    // adjustment the scroll view adds the insets too, which pushes the page down
    // and cuts off the bottom bar.
    DispatchQueue.main.async {
      webview.scrollView.contentInsetAdjustmentBehavior = .never
      webview.scrollView.contentInset = .zero
      webview.scrollView.scrollIndicatorInsets = .zero
    }
    // Background refresh: iOS decides when it runs (usually a few times a day, more often for
    // apps used often). The app then runs due backups, sync and update checks.
    if !NativePlugin.registered {
      NativePlugin.registered = true
      BGTaskScheduler.shared.register(forTaskWithIdentifier: refreshTask, using: nil) { [weak self] task in
        self?.handle(task: task)
      }
    }
  }

  private func handle(task: BGTask) {
    schedule(minutes: 60)
    trigger("background", data: [:])
    let done = DispatchWorkItem { task.setTaskCompleted(success: true) }
    task.expirationHandler = { done.cancel(); task.setTaskCompleted(success: false) }
    DispatchQueue.main.asyncAfter(deadline: .now() + 25, execute: done)
  }

  private func schedule(minutes: Double) {
    let request = BGAppRefreshTaskRequest(identifier: refreshTask)
    request.earliestBeginDate = Date(timeIntervalSinceNow: max(15, minutes) * 60)
    try? BGTaskScheduler.shared.submit(request)
  }

  /// appstore, testflight or sideload (AltStore, SideStore, Xcode).
  @objc public func installSource(_ invoke: Invoke) {
    var source = "appstore"
    if Bundle.main.path(forResource: "embedded", ofType: "mobileprovision") != nil {
      source = "sideload"
    } else if Bundle.main.appStoreReceiptURL?.lastPathComponent == "sandboxReceipt" {
      source = "testflight"
    }
    invoke.resolve(["source": source])
  }

  @objc public func signingCert(_ invoke: Invoke) {
    invoke.resolve(["sha256": ""])
  }

  @objc public func installApk(_ invoke: Invoke) {
    invoke.reject("Not available on iOS")
  }

  /// Switches to an alternate icon from the asset catalog. iOS tells the user it changed.
  @objc public func setAppIcon(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(IconArgs.self)
    let name = args.id == "default" ? nil : "AppIcon-\(args.id)"
    DispatchQueue.main.async {
      guard UIApplication.shared.supportsAlternateIcons else {
        invoke.reject("This device can't change the app icon")
        return
      }
      if UIApplication.shared.alternateIconName == name {
        invoke.resolve()
        return
      }
      UIApplication.shared.setAlternateIconName(name) { error in
        if let error = error { invoke.reject(error.localizedDescription) } else { invoke.resolve() }
      }
    }
  }

  @objc public func scheduleBackground(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(ScheduleArgs.self)
    schedule(minutes: args.minutes ?? 60)
    invoke.resolve()
  }
}

@_cdecl("init_plugin_opl_native")
func initPlugin() -> Plugin {
  return NativePlugin()
}
