import AppKit
import CoreGraphics
import Foundation

// Exercise LaunchServices routing from another app to an existing signed Desktop instance.
let pid = Int32(CommandLine.arguments[1])!
let directory = URL(fileURLWithPath: CommandLine.arguments[2])
let link = URL(string: "subkit://open")!
let workspace = NSWorkspace.shared
var app: NSRunningApplication?
func visibleWindows() -> [Int] {
    let entries = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    return entries.filter { ($0[kCGWindowOwnerPID as String] as? Int32) == pid &&
                            ($0[kCGWindowLayer as String] as? Int) == 0 }
                  .compactMap { $0[kCGWindowNumber as String] as? Int }
}
func waitFor(_ condition: () -> Bool) -> Bool {
    for _ in 0..<100 {
        if condition() { return true }
        RunLoop.current.run(until: Date().addingTimeInterval(0.1))
    }
    return condition()
}
let ready = waitFor { !visibleWindows().isEmpty }
let registered = waitFor {
    app = NSRunningApplication(processIdentifier: pid)
    return app?.isFinishedLaunching == true
}
let handler = workspace.urlForApplication(toOpen: link)?.resolvingSymlinksInPath()
let correctHandler = handler == app?.bundleURL?.resolvingSymlinksInPath()
// Hide the way a user does: activate the app and press Command-H. Fall back to
// NSRunningApplication.hide() only when the keyboard path is unavailable.
var hideMethod = "none"
func isHiddenNow() -> Bool { app?.isHidden == true && visibleWindows().isEmpty }
var hidden = false
if ready && registered {
    _ = app?.activate(options: [])
    _ = waitFor { app?.isActive == true }
    if CGPreflightPostEventAccess() {
        hideMethod = "command-h"
        for down in [true, false] {
            let event = CGEvent(keyboardEventSource: nil, virtualKey: 4, keyDown: down)
            event?.flags = .maskCommand
            event?.postToPid(pid)
        }
        hidden = waitFor { isHiddenNow() }
    }
    if !hidden {
        hideMethod += "+hide()"
        hidden = app?.hide() == true && waitFor { isHiddenNow() }
    }
}
let opened = hidden && correctHandler && workspace.open(link)
let restored = opened && waitFor { app?.isHidden == false && !visibleWindows().isEmpty && app?.isActive == true }
var screenshots: [String] = []
if restored, let window = visibleWindows().first {
    let capture = Process()
    capture.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
    capture.arguments = ["-x", "-l", String(window), directory.appendingPathComponent("native-return-via-link.png").path]
    if (try? capture.run()) != nil {
        capture.waitUntilExit()
        if capture.terminationStatus == 0 { screenshots.append("native-return-via-link.png") }
    }
}
let observed: [String: Any] = ["initialWindowVisible": ready, "releaseIsRegisteredHandler": correctHandler,
    "hiddenBeforeClick": hidden, "hideMethod": hideMethod, "macOSOpenedLink": opened, "sameProcessVisibleAndActive": restored]
let item: [String: Any] = ["id": "desktop-return-via-open-link",
    "expected": "Opening subkit://open from macOS brings the running, hidden signed Desktop window back into view.",
    "actual": observed, "status": !ready || !hidden ? "inconclusive" : (restored ? "passed" : "failed"),
    "screenshots": screenshots]
try JSONSerialization.data(withJSONObject: ["cases": [item]], options: [.prettyPrinted, .sortedKeys])
    .write(to: directory.appendingPathComponent("native-link.json"))
