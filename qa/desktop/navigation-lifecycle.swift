import AppKit
import ApplicationServices
import Foundation

guard CommandLine.arguments.count == 5, let initialRaw = Int32(CommandLine.arguments[1]), initialRaw > 0 else {
  fputs("usage: navigation-lifecycle.swift PID EXECUTABLE PROFILE EVIDENCE\n", stderr)
  exit(2)
}
let initialPID = pid_t(initialRaw)
let executable = URL(fileURLWithPath: CommandLine.arguments[2])
let profile = CommandLine.arguments[3]
let output = URL(fileURLWithPath: CommandLine.arguments[4])

func visibleWindowIDs(_ pid: pid_t) -> [Int] {
  let rows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                        kCGNullWindowID) as? [[String: Any]] ?? []
  return rows.filter {
    ($0[kCGWindowOwnerPID as String] as? Int) == Int(pid) &&
    ($0[kCGWindowLayer as String] as? Int) == 0
  }.compactMap { $0[kCGWindowNumber as String] as? Int }
}
func wait(_ seconds: TimeInterval, _ condition: () -> Bool) -> Bool {
  let end = Date().addingTimeInterval(seconds)
  while Date() < end {
    if condition() { return true }
    RunLoop.current.run(until: Date().addingTimeInterval(0.2))
  }
  return condition()
}
func screenshot(_ pid: pid_t, _ name: String) -> String? {
  guard let window = visibleWindowIDs(pid).first else { return nil }
  let target = output.deletingLastPathComponent().appendingPathComponent(name)
  let task = Process()
  task.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
  task.arguments = ["-x", "-o", "-l", String(window), target.path]
  guard (try? task.run()) != nil else { return nil }
  task.waitUntilExit()
  return task.terminationStatus == 0 ? target.lastPathComponent : nil
}
var item: [String: Any] = [
  "id": "desktop-relaunch-restores-safe-window-state",
  "title": "Operator normally quits and relaunches Desktop",
  "action": "Terminate the signed Desktop process normally, relaunch its exact executable with the same disposable profile, and inspect native windows.",
  "expected": "A new process exposes exactly one visible application window after a normal relaunch; no force-kill is used."
]
guard AXIsProcessTrusted() else {
  item["status"] = "blocked"
  item["actual"] = ["accessibilityTrusted": false]
  try? JSONSerialization.data(withJSONObject: ["schema_version": 1, "cases": [item]], options: [.prettyPrinted]).write(to: output)
  exit(0)
}
func ready(_ running: NSRunningApplication) -> Bool {
  guard !running.isTerminated, running.isFinishedLaunching else { return false }
  let axApp = AXUIElementCreateApplication(running.processIdentifier)
  var value: CFTypeRef?
  return AXUIElementCopyAttributeValue(axApp, kAXWindowsAttribute as CFString, &value) == .success
    && !(value as? [AXUIElement] ?? []).isEmpty
}

// A raw executable launch registers with LaunchServices asynchronously.
var registered: NSRunningApplication?
_ = wait(10, {
  registered = NSRunningApplication(processIdentifier: initialPID)
  return registered != nil
})
guard let running = registered, !running.isTerminated else {
  item["status"] = "blocked"
  item["actual"] = ["reason": "initial-app-pid-unavailable"]
  try? JSONSerialization.data(withJSONObject: ["schema_version": 1, "cases": [item]], options: [.prettyPrinted]).write(to: output)
  exit(0)
}
_ = running.activate(options: [])
guard wait(10, { ready(running) && !visibleWindowIDs(initialPID).isEmpty }) else {
  item["status"] = "inconclusive"
  item["actual"] = ["initialWindowObserved": false]
  try? JSONSerialization.data(withJSONObject: ["schema_version": 1, "cases": [item]], options: [.prettyPrinted]).write(to: output)
  exit(0)
}
let before = screenshot(initialPID, "navigation-before-relaunch.png")
let terminationRequested = running.terminate()
let initialExited = terminationRequested && wait(20, { NSRunningApplication(processIdentifier: initialPID) == nil })
guard initialExited else {
  item["status"] = "inconclusive"
  item["actual"] = ["normalTerminationRequested": terminationRequested, "initialProcessExited": initialExited]
  try? JSONSerialization.data(withJSONObject: ["schema_version": 1, "cases": [item]], options: [.prettyPrinted]).write(to: output)
  exit(0)
}
let launched = Process()
launched.executableURL = executable
launched.arguments = ["--user-data-dir=\(profile)"]
do { try launched.run() } catch {
  item["status"] = "failed"
  item["actual"] = ["normalTerminationRequested": true, "initialProcessExited": true, "relaunchStarted": false]
  try? JSONSerialization.data(withJSONObject: ["schema_version": 1, "cases": [item]], options: [.prettyPrinted]).write(to: output)
  exit(0)
}
let newPID = launched.processIdentifier
defer {
  if let replacement = NSRunningApplication(processIdentifier: newPID) { _ = replacement.terminate() }
}
let replacementVisible = newPID != initialPID && wait(25) {
  guard let replacement = NSRunningApplication(processIdentifier: newPID) else { return false }
  if !replacement.isActive { _ = replacement.activate(options: []) }
  return ready(replacement) && visibleWindowIDs(newPID).count == 1
}
let after = screenshot(newPID, "navigation-after-relaunch.png")
item["status"] = replacementVisible ? "passed" : "failed"
item["actual"] = [
  "normalTerminationRequested": terminationRequested,
  "initialProcessExited": initialExited,
  "relaunchPIDChanged": newPID != initialPID,
  "replacementVisibleWindowCount": visibleWindowIDs(newPID).count,
  "forcedKillUsed": false
]
item["evidence"] = [before, after].compactMap { $0 }
try? JSONSerialization.data(withJSONObject: ["schema_version": 1, "cases": [item]], options: [.prettyPrinted, .sortedKeys]).write(to: output)
