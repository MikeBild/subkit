import AppKit
import ApplicationServices
import Foundation

guard CommandLine.arguments.count == 5,
      let rawPID = Int32(CommandLine.arguments[1]), rawPID > 0 else {
  fputs("usage: post-login-menu-reopen.swift PID EVIDENCE AUTH_RECEIPT ARM_CHALLENGE\n", stderr)
  exit(2)
}

let pid = pid_t(rawPID)
let evidence = URL(fileURLWithPath: CommandLine.arguments[2])
let authReceipt = URL(fileURLWithPath: CommandLine.arguments[3])
let armChallenge = URL(fileURLWithPath: CommandLine.arguments[4])
let app = AXUIElementCreateApplication(pid)

func attribute(_ element: AXUIElement, _ name: CFString) -> AnyObject? {
  var value: CFTypeRef?
  guard AXUIElementCopyAttributeValue(element, name, &value) == .success else { return nil }
  return value
}

func axElement(_ value: AnyObject?) -> AXUIElement? {
  guard let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
  return value as! AXUIElement
}

func children(_ element: AXUIElement) -> [AXUIElement] {
  attribute(element, kAXChildrenAttribute) as? [AXUIElement] ?? []
}

func text(_ element: AXUIElement) -> [String] {
  [kAXTitleAttribute, kAXDescriptionAttribute, kAXHelpAttribute].compactMap {
    attribute(element, $0) as? String
  }
}

func role(_ element: AXUIElement) -> String {
  attribute(element, kAXRoleAttribute) as? String ?? ""
}

func normalized(_ value: String) -> String {
  value.precomposedStringWithCanonicalMapping.lowercased().filter { $0.isLetter || $0.isNumber }
}

func descendants(_ root: AXUIElement, limit: Int = 800, depthLimit: Int = 8) -> [AXUIElement] {
  var result: [AXUIElement] = []
  var pending: [(AXUIElement, Int)] = [(root, 0)]
  while let (next, depth) = pending.popLast(), result.count < limit {
    result.append(next)
    guard depth < depthLimit else { continue }
    pending.append(contentsOf: children(next).prefix(80).reversed().map { ($0, depth + 1) })
  }
  return result
}

func visibleWindowIDs() -> [Int] {
  let rows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                        kCGNullWindowID) as? [[String: Any]] ?? []
  return rows.compactMap { row in
    guard row[kCGWindowOwnerPID as String] as? Int == Int(pid),
          row[kCGWindowLayer as String] as? Int == 0,
          let windowID = row[kCGWindowNumber as String] as? Int else { return nil }
    return windowID
  }
}

func wait(_ seconds: TimeInterval, condition: () -> Bool) -> Bool {
  let deadline = Date().addingTimeInterval(seconds)
  while Date() < deadline {
    if condition() { return true }
    RunLoop.current.run(until: Date().addingTimeInterval(0.2))
  }
  return condition()
}

func screenshot(_ name: String) -> String? {
  guard let windowID = visibleWindowIDs().first else { return nil }
  let output = evidence.appendingPathComponent(name)
  let capture = Process()
  capture.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
  capture.arguments = ["-x", "-o", "-l", String(windowID), output.path]
  guard (try? capture.run()) != nil else { return nil }
  capture.waitUntilExit()
  return capture.terminationStatus == 0 ? output.lastPathComponent : nil
}

func receipt(_ url: URL) -> [String: Any]? {
  guard let data = try? Data(contentsOf: url),
        let value = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
        value["status"] as? String == "verified" else { return nil }
  return value
}
func exact(_ value: Any?) -> String { value as? String ?? "" }

func emit(_ status: String, _ actual: [String: Any], _ files: [String]) {
  let item: [String: Any] = [
    "id": "desktop-menu-bar-reopen-signed-cockpit",
    "title": "Member reopens a signed Cockpit from the macOS menu bar",
    "action": "Close the app window, use the exact Open SubKit menu-bar item, then inspect the reopened app window and the independent workspace receipt.",
    "expected": "The same signed Desktop process stays running and reopens its Cockpit window without returning to sign-in or onboarding.",
    "actual": actual,
    "status": status,
    "evidence": files
  ]
  let document: [String: Any] = ["schema_version": 1, "cases": [item]]
  let output = evidence.appendingPathComponent("post-login-menu-reopen.json")
  try? JSONSerialization.data(withJSONObject: document, options: [.prettyPrinted, .sortedKeys]).write(to: output)
}

guard AXIsProcessTrusted() else {
  emit("blocked", ["accessibilityTrusted": false], [])
  exit(0)
}
guard let auth = receipt(authReceipt),
      exact(auth["status"]) == "verified",
      exact(auth["suite"]) == "fixture_bound_desktop_workspace_readback",
      let runtime = ProcessInfo.processInfo.environment["QA_RUNTIME"],
      let origin = ProcessInfo.processInfo.environment["QA_DESKTOP_NORMAL_LOGIN_ORIGIN"] else {
  emit("blocked", ["reason": "authenticated_profile_and_workspace_contract_unavailable"], [])
  exit(0)
}
let profile = URL(fileURLWithPath: runtime).appendingPathComponent("native-normal-server-signin")
let workspaceName = "QA Desktop Fixture"
let markerNames = ["Inbox", "Settings"].map(normalized)

func armWorkspaceReadback() -> Bool {
  let task = Process()
  task.executableURL = URL(fileURLWithPath: "/usr/bin/env")
  task.arguments = ["python3", "qa/desktop/fixture-bound-workspace-readback.py", "arm",
    "--runtime", runtime, "--profile", profile.appendingPathComponent("profile").path,
    "--origin", origin, "--state", profile.appendingPathComponent("receipt-state.json").path,
    "--output", armChallenge.path]
  do { try task.run() } catch { return false }
  task.waitUntilExit()
  guard task.terminationStatus == 0, let armed = receipt(armChallenge) else { return false }
  return exact(armed["status"]) == "armed"
}
guard let running = NSRunningApplication(processIdentifier: pid),
      !running.isTerminated,
      wait(15, condition: { !visibleWindowIDs().isEmpty }) else {
  emit("inconclusive", ["initialVisibleWindow": false, "processRunning": false], [])
  exit(0)
}

let before = screenshot("post-login-menu-reopen-before.png")
guard let appWindow = (attribute(app, kAXWindowsAttribute) as? [AXUIElement])?.first,
      let closeButton = axElement(attribute(appWindow, kAXCloseButtonAttribute)),
      AXUIElementPerformAction(closeButton, kAXPressAction as CFString) == .success,
      wait(12, condition: { visibleWindowIDs().isEmpty }),
      NSRunningApplication(processIdentifier: pid)?.isTerminated == false else {
  emit("inconclusive", [
    "normalWindowCloseObserved": false,
    "processStillRunning": NSRunningApplication(processIdentifier: pid)?.isTerminated == false
  ], [before].compactMap { $0 })
  exit(0)
}

let system = AXUIElementCreateSystemWide()
let menuBarItems = descendants(system).filter {
  role($0) == (kAXMenuBarItemRole as String)
    && text($0).contains(where: { ["subkit"].contains(normalized($0)) })
}
guard menuBarItems.count == 1,
      let item = menuBarItems.first,
      AXUIElementPerformAction(item, kAXPressAction as CFString) == .success else {
  emit("inconclusive", [
    "windowClosed": true,
    "processStillRunning": true,
    "subkitMenuBarItemUniquelyAccessible": false
  ], [before].compactMap { $0 })
  exit(0)
}

let openLabels = Set(["opensubkit", "subkitöffnen"])
let openItem = wait(5, condition: {
  descendants(system).filter {
    role($0) == (kAXMenuItemRole as String)
      && text($0).contains(where: { openLabels.contains(normalized($0)) })
  }.count == 1
})
let openCommands = descendants(system).filter {
  role($0) == (kAXMenuItemRole as String)
    && text($0).contains(where: { openLabels.contains(normalized($0)) })
}
guard openItem, openCommands.count == 1, let command = openCommands.first else {
  emit("inconclusive", ["windowClosed": true, "openSubKitMenuItemObserved": openItem], [before].compactMap { $0 })
  exit(0)
}
guard armWorkspaceReadback() else {
  emit("blocked", ["windowClosed": true, "reason": "fixture_readback_arm_unavailable"], [before].compactMap { $0 })
  exit(0)
}
guard AXUIElementPerformAction(command, kAXPressAction as CFString) == .success else {
  emit("inconclusive", ["windowClosed": true, "openSubKitMenuItemPressed": false], [before].compactMap { $0 })
  exit(0)
}

let reopened = wait(15, condition: { !visibleWindowIDs().isEmpty })
let after = screenshot("post-login-menu-reopen-after.png")
let reopenedLabels = descendants(app).flatMap(text).map(normalized)
let workspaceVisible = reopenedLabels.contains(normalized(workspaceName))
let markersVisible = markerNames.allSatisfy { reopenedLabels.contains($0) }
let forbidden = ["signin", "signinagain", "welcome", "getstarted"]
let signedCockpitVisible = reopened && workspaceVisible && markersVisible
  && !reopenedLabels.contains(where: { forbidden.contains($0) })
// A separate post-action server readback is still required by the wrapper.
// This driver intentionally cannot promote a UI observation to passed.
emit(signedCockpitVisible ? "inconclusive" : "failed", [
  "windowClosed": true,
  "sameProcessRunning": NSRunningApplication(processIdentifier: pid)?.isTerminated == false,
  "menuBarItemCount": menuBarItems.count,
  "openSubKitMenuItemCount": openCommands.count,
  "openSubKitMenuItemPressed": true,
  "reopenedVisibleWindowCount": visibleWindowIDs().count,
  "workspaceIdentityVisible": workspaceVisible,
  "authenticatedCockpitMarkersVisible": markersVisible,
  "freshServerReadbackRequired": true
], [before, after].compactMap { $0 })
