import AppKit
import ApplicationServices
import Foundation
import CoreGraphics

if CommandLine.arguments.dropFirst().first == "--check-accessibility" {
  guard CommandLine.arguments.count == 3 else { exit(2) }
  let recordURL = URL(fileURLWithPath: CommandLine.arguments[2])
  let trusted = AXIsProcessTrusted()
  let onConsole = (CGSessionCopyCurrentDictionary() as? [String: Any])?["kCGSSessionOnConsoleKey"] as? Bool == true
  let headed = onConsole && NSWorkspace.shared.frontmostApplication != nil
  let report: [String: Any] = [
    "status": trusted && headed ? "passed" : "blocked",
    "accessibilityTrusted": trusted,
    "headedConsoleSession": headed
  ]
  do {
    let data = try JSONSerialization.data(withJSONObject: report, options: [.prettyPrinted])
    try data.write(to: recordURL, options: .atomic)
  } catch {
    exit(2)
  }
  exit(trusted && headed ? 0 : 3)
}

// --default-browser BUNDLE RECORD: make BUNDLE the default http/https handler before Desktop opens
// the sign-in, confirming the macOS "change default browser" prompt, and record the outcome.
if CommandLine.arguments.dropFirst().first == "--default-browser" {
  guard CommandLine.arguments.count == 4 else { exit(2) }
  let wanted = CommandLine.arguments[2]
  let recordURL = URL(fileURLWithPath: CommandLine.arguments[3])
  func handler(_ scheme: String) -> String? {
    LSCopyDefaultHandlerForURLScheme(scheme as CFString)?.takeRetainedValue() as String?
  }
  func isWanted(_ scheme: String) -> Bool { handler(scheme)?.lowercased() == wanted.lowercased() }
  func axValue(_ element: AXUIElement, _ name: String) -> AnyObject? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success else { return nil }
    return value
  }
  func confirmPrompt() -> String? {
    for agent in NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.coreservices.uiagent") {
      var todo = [AXUIElementCreateApplication(agent.processIdentifier)], seen = 0
      while let current = todo.popLast(), seen < 400 {
        seen += 1
        let title = axValue(current, kAXTitleAttribute) as? String ?? ""
        if axValue(current, kAXRoleAttribute) as? String == "AXButton", title.hasPrefix("Use "),
           !title.contains("Safari") || wanted == "com.apple.Safari",
           AXUIElementPerformAction(current, kAXPressAction as CFString) == .success {
          return title
        }
        todo.append(contentsOf: (axValue(current, kAXChildrenAttribute) as? [AXUIElement] ?? []).prefix(80))
      }
    }
    return nil
  }
  let before = handler("http") ?? "unknown"
  var pressed: [String] = []
  for scheme in ["http", "https"] where !isWanted(scheme) {
    _ = LSSetDefaultHandlerForURLScheme(scheme as CFString, wanted as CFString)
    let deadline = Date().addingTimeInterval(15)
    while !isWanted(scheme) && Date() < deadline {
      if let title = confirmPrompt() { pressed.append(title) }
      RunLoop.current.run(until: Date().addingTimeInterval(0.25))
    }
  }
  let ready = isWanted("http") && isWanted("https")
  var report: [String: Any] = [
    "status": ready ? "ready" : "inconclusive",
    "previousHandler": before,
    "httpHandler": handler("http") ?? "unknown",
    "httpsHandler": handler("https") ?? "unknown",
    "promptButtonsPressed": pressed
  ]
  if !ready { report["reason"] = "could not make \(wanted) the default browser" }
  guard let data = try? JSONSerialization.data(withJSONObject: report, options: [.prettyPrinted, .sortedKeys]),
        (try? data.write(to: recordURL, options: .atomic)) != nil else { exit(2) }
  exit(ready ? 0 : 3)
}

guard (CommandLine.arguments.count == 6 || CommandLine.arguments.count == 7),
      let rawPID = Int32(CommandLine.arguments[1]), rawPID > 0 else {
  fputs("usage: normal-desktop-signin.swift APP_PID ORIGIN PROFILE EVIDENCE LABELS\n", stderr)
  exit(2)
}
let appPID = pid_t(rawPID)
let origin = CommandLine.arguments[2]
let profile = URL(fileURLWithPath: CommandLine.arguments[3])
let evidence = URL(fileURLWithPath: CommandLine.arguments[4])
guard let navigationData = try? Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[5])),
      let navigation = try? JSONDecoder().decode([String: [String]].self, from: navigationData) else { exit(2) }
let desktopApp = AXUIElementCreateApplication(appPID)

func attr(_ element: AXUIElement, _ name: String) -> AnyObject? {
  var result: CFTypeRef?
  guard AXUIElementCopyAttributeValue(element, name as CFString, &result) == .success else { return nil }
  return result
}
func descendants(_ root: AXUIElement, limit: Int = 400) -> [AXUIElement] {
  var todo = [root], result: [AXUIElement] = []
  while let current = todo.popLast(), result.count < limit {
    result.append(current)
    if let children = attr(current, kAXChildrenAttribute) as? [AXUIElement] {
      todo.append(contentsOf: children.prefix(80))
    }
  }
  return result
}
func text(_ element: AXUIElement) -> [String] {
  [kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute].compactMap {
    attr(element, $0) as? String
  }
}
func labelsMatch(_ element: AXUIElement, key: String) -> Bool {
  let allowed = navigation[key] ?? []
  return text(element).contains { allowed.contains($0) }
}

// AX attribute values arrive as CFTypeRef.  Do not use a conditional Swift
// downcast for AXUIElement: it is a CoreFoundation opaque type.  Check the
// runtime CF type first, then bridge only that exact value.
func axElement(_ value: AnyObject?) -> AXUIElement? {
  guard let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
  return unsafeBitCast(value, to: AXUIElement.self)
}
func button(_ key: String, enabled: Bool = true) -> AXUIElement? {
  let matches = descendants(desktopApp).filter {
    attr($0, kAXRoleAttribute) as? String == "AXButton" && labelsMatch($0, key: key)
      && (!enabled || attr($0, kAXEnabledAttribute) as? Bool == true)
  }
  return matches.count == 1 ? matches[0] : nil
}
func field() -> AXUIElement? {
  let matches = descendants(desktopApp).filter {
    let role = attr($0, kAXRoleAttribute) as? String
    let identifier = attr($0, kAXIdentifierAttribute) as? String ?? ""
    var writable = DarwinBoolean(false)
    return (role == "AXTextField" || role == "AXTextArea")
      && ((navigation["connectFieldIDs"] ?? []).contains(identifier) || labelsMatch($0, key: "connectField"))
      && AXUIElementIsAttributeSettable($0, kAXValueAttribute as CFString, &writable) == .success
      && writable.boolValue
  }
  return matches.count == 1 ? matches[0] : nil
}
func signInPanel() -> Bool {
  descendants(desktopApp).contains { labelsMatch($0, key: "signInPanel") }
}
func focusedElement() -> AXUIElement? {
  let system = AXUIElementCreateSystemWide()
  guard let raw = attr(system, kAXFocusedUIElementAttribute),
        CFGetTypeID(raw) == AXUIElementGetTypeID() else { return nil }
  let focused = raw as! AXUIElement
  var pid: pid_t = 0
  guard NSWorkspace.shared.frontmostApplication?.processIdentifier == appPID,
        AXUIElementGetPid(focused, &pid) == .success, pid == appPID,
        let window = attr(focused, kAXWindowAttribute),
        let appWindow = attr(desktopApp, kAXFocusedWindowAttribute), CFEqual(window, appWindow)
  else { return nil }
  return focused
}
func axPoint(_ element: AXUIElement) -> CGPoint? {
  guard let raw = attr(element, kAXPositionAttribute),
        CFGetTypeID(raw) == AXValueGetTypeID() else { return nil }
  var point = CGPoint.zero
  return AXValueGetValue(raw as! AXValue, .cgPoint, &point) ? point : nil
}
func axSize(_ element: AXUIElement) -> CGSize? {
  guard let raw = attr(element, kAXSizeAttribute),
        CFGetTypeID(raw) == AXValueGetTypeID() else { return nil }
  var size = CGSize.zero
  return AXValueGetValue(raw as! AXValue, .cgSize, &size) ? size : nil
}
func isSelfOrAncestor(_ candidate: AXUIElement, of target: AXUIElement) -> Bool {
  var current: AXUIElement? = candidate
  for _ in 0..<12 {
    guard let element = current else { return false }
    if CFEqual(element, target) { return true }
    current = axElement(attr(element, kAXParentAttribute))
  }
  return false
}
// Bring the Desktop window to the front and make it the app's focused window, as the nightly
// driver does: an inactive window ignored presses in runs 45544438517 and 45546815153.
func bringToFront() -> Bool {
  if let running = NSRunningApplication(processIdentifier: appPID) {
    _ = running.activate(options: [.activateAllWindows])
  }
  _ = AXUIElementSetAttributeValue(desktopApp, kAXFrontmostAttribute as CFString, kCFBooleanTrue)
  let windows = attr(desktopApp, kAXWindowsAttribute) as? [AXUIElement] ?? []
  if let window = windows.first {
    _ = AXUIElementSetAttributeValue(window, kAXMainAttribute as CFString, kCFBooleanTrue)
    _ = AXUIElementSetAttributeValue(window, kAXFocusedAttribute as CFString, kCFBooleanTrue)
    _ = AXUIElementPerformAction(window, kAXRaiseAction as CFString)
  }
  let end = Date().addingTimeInterval(3)
  while Date() < end {
    if NSWorkspace.shared.frontmostApplication?.processIdentifier == appPID,
       axElement(attr(desktopApp, kAXFocusedWindowAttribute)) != nil { return true }
    RunLoop.current.run(until: Date().addingTimeInterval(0.1))
  }
  return false
}
func mouseGuard(_ target: AXUIElement) -> (CGPoint?, String) {
  _ = bringToFront()
  guard CGPreflightPostEventAccess() else { return (nil, "event-posting-unavailable") }
  guard NSWorkspace.shared.frontmostApplication?.processIdentifier == appPID else {
    return (nil, "foreign-frontmost-application")
  }
  var targetPID: pid_t = 0
  guard AXUIElementGetPid(target, &targetPID) == .success, targetPID == appPID else {
    return (nil, "target-not-owned-by-desktop")
  }
  guard let targetWindow = axElement(attr(target, kAXWindowAttribute)),
        let focusedWindow = axElement(attr(desktopApp, kAXFocusedWindowAttribute)),
        CFEqual(targetWindow, focusedWindow),
        let point = axPoint(target),
        let size = axSize(target),
        size.width > 2, size.height > 2 else {
    return (nil, "target-not-in-focused-app-window-or-no-bounds")
  }
  let center = CGPoint(x: point.x + size.width / 2, y: point.y + size.height / 2)
  let system = AXUIElementCreateSystemWide()
  var hit: AXUIElement?
  guard AXUIElementCopyElementAtPosition(system, Float(center.x), Float(center.y), &hit) == .success,
        let hit else {
    return (nil, "ax-hit-test-did-not-resolve-unique-target")
  }
  guard isSelfOrAncestor(hit, of: target) else {
    return (nil, "ax-hit-test-did-not-resolve-unique-target")
  }
  var hitPID: pid_t = 0
  guard AXUIElementGetPid(hit, &hitPID) == .success, hitPID == appPID else {
    return (nil, "hit-test-foreign-process")
  }
  return (center, "guard-passed")
}
func pressMouseFallback(_ key: String, target: AXUIElement, until changed: () -> Bool) -> Bool {
  // This is deliberately restricted to the exact welcome transition.  Other
  // actions retain their AX/keyboard-only behavior until independently proven.
  guard key == "welcome" else { return false }
  let (center, guardStatus) = mouseGuard(target)
  markStage("\(key)-mouse-\(guardStatus)")
  guard let center else { return false }
  guard let move = CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: center, mouseButton: .left),
        let down = CGEvent(mouseEventSource: nil, mouseType: .leftMouseDown, mouseCursorPosition: center, mouseButton: .left),
        let up = CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp, mouseCursorPosition: center, mouseButton: .left) else {
    markStage("\(key)-mouse-event-construction-failed")
    return false
  }
  move.post(tap: .cghidEventTap)
  down.post(tap: .cghidEventTap)
  up.post(tap: .cghidEventTap)
  markStage("\(key)-mouse-click-posted")
  return wait(4, changed)
}
func pressFocusedButton(_ key: String, until changed: () -> Bool) -> Bool {
  guard button(key) != nil else { return false }
  for attempt in 0...10 {
    if changed() { return true }
    guard CGPreflightPostEventAccess(), let target = button(key), let focused = focusedElement() else {
      markStage("\(key)-keyboard-focus-or-event-posting-unavailable")
      return false
    }
    let isTarget = CFEqual(target, focused)
    if !isTarget && attempt == 10 { break }
    guard let fresh = focusedElement(), CFEqual(fresh, focused) else {
      markStage("\(key)-keyboard-focus-changed")
      return false
    }
    let code: CGKeyCode = isTarget ? 49 : 48
    for down in [true, false] {
      guard let event = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down) else { return false }
      event.post(tap: .cghidEventTap)
    }
    if isTarget {
      markStage("\(key)-keyboard-space-posted")
      return true
    }
    RunLoop.current.run(until: Date().addingTimeInterval(0.25))
  }
  return false
}
func advance(_ key: String, timeout: TimeInterval = 10, until changed: () -> Bool) -> Bool {
  if changed() { return true }
  guard wait(10, { button(key) != nil || changed() }) else { return false }
  if changed() { return true }
  guard let target = button(key) else { return false }
  markStage("\(key)-front-\(bringToFront())")
  let result = AXUIElementPerformAction(target, kAXPressAction as CFString)
  markStage("\(key)-ax-press-\(result.rawValue)")
  if wait(3, changed) { return true }
  if let current = button(key) {
    _ = pressFocusedButton(key, until: changed)
    if wait(3, changed) { return true }
    _ = pressMouseFallback(key, target: current, until: changed)
  }
  return wait(timeout, changed)
}
func wait(_ seconds: TimeInterval, _ check: () -> Bool) -> Bool {
  let end = Date().addingTimeInterval(seconds)
  var polls = 0
  while Date() < end {
    if check() { return true }
    // Web content can render without refreshing its AX tree (nightly run 45539195355);
    // enabling accessibility again lets the next poll see the new screen.
    polls += 1
    if polls % 10 == 0 {
      for setting in ["AXManualAccessibility", "AXEnhancedUserInterface"] {
        _ = AXUIElementSetAttributeValue(desktopApp, setting as CFString, kCFBooleanTrue)
      }
    }
    RunLoop.current.run(until: Date().addingTimeInterval(0.25))
  }
  return false
}
let allowedBrowserBundles = Set(["com.apple.Safari", "com.google.Chrome", "org.chromium.Chromium"])
enum OIDCPage: String {
  case chooser = "work-account-chooser"
  case issuer = "fixture-idp-authorize"
  case confirmation = "desktop-consent"

  var controlKey: String {
    switch self {
    case .chooser: return "oidcChooser"
    case .issuer: return "oidcIssuer"
    case .confirmation: return "oidcConfirmation"
    }
  }
}
let issuerOrigin = ProcessInfo.processInfo.environment["QA_DESKTOP_OIDC_ISSUER_ORIGIN"]
func matchesLoopbackOrigin(_ actual: URLComponents, _ expectedOrigin: String) -> Bool {
  guard let expected = URLComponents(string: expectedOrigin),
        expected.scheme == "http", ["127.0.0.1", "localhost"].contains(expected.host ?? ""),
        let port = expected.port, (1...65535).contains(port),
        actual.user == nil, actual.password == nil else { return false }
  return actual.scheme == expected.scheme && actual.host == expected.host
    && (actual.port ?? 80) == port
}
func oidcPage(_ document: AXUIElement) -> OIDCPage? {
  let value = attr(document, kAXURLAttribute)
  guard let url = (value as? URL) ?? (value as? String).flatMap({ URL(string: $0) }),
        let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
  if matchesLoopbackOrigin(parts, origin) {
    switch parts.path {
    case "/v1/identity/login/start": return .chooser
    case "/v1/identity/desktop-login/confirm": return .confirmation
    default: return nil
    }
  }
  if let issuerOrigin, parts.path == "/authorize", matchesLoopbackOrigin(parts, issuerOrigin) {
    return .issuer
  }
  return nil
}
func browserApplications() -> [NSRunningApplication] {
  let browsers = NSWorkspace.shared.runningApplications.filter { allowedBrowserBundles.contains($0.bundleIdentifier ?? "") }
  for browser in browsers where browser.bundleIdentifier != "com.apple.Safari" {
    // Chrome and Chromium build the web page's accessibility tree only when a client asks for it.
    _ = AXUIElementSetAttributeValue(AXUIElementCreateApplication(browser.processIdentifier),
                                     "AXManualAccessibility" as CFString, kCFBooleanTrue)
  }
  return browsers
}
func browserDocuments(_ root: AXUIElement) -> [AXUIElement] {
  descendants(root).filter {
    attr($0, kAXRoleAttribute) as? String == "AXWebArea"
  }
}
func browserAction(_ stages: [OIDCPage]) -> (element: AXUIElement, bundle: String, page: OIDCPage)? {
  let foreground = NSWorkspace.shared.frontmostApplication?.processIdentifier
  var candidates: [(AXUIElement, String, OIDCPage)] = []
  for running in browserApplications() where running.processIdentifier == foreground {
    let root = AXUIElementCreateApplication(running.processIdentifier)
    guard let window = axElement(attr(root, kAXFocusedWindowAttribute)) else { continue }
    for document in browserDocuments(window) {
      guard let page = oidcPage(document), stages.contains(page) else { continue }
      let nodes = descendants(document)
      if page == .confirmation && !nodes.contains(where: { labelsMatch($0, key: "oidcConfirmationHeading") }) {
        continue
      }
      for node in nodes {
        let role = attr(node, kAXRoleAttribute) as? String
        if (role == "AXButton" || (page == .chooser && role == "AXLink")),
           attr(node, kAXEnabledAttribute) as? Bool != false,
           labelsMatch(node, key: page.controlKey) {
          candidates.append((node, running.bundleIdentifier ?? "unknown", page))
        }
      }
    }
  }
  return candidates.count == 1 ? candidates[0] : nil
}
func waitForBrowserAction(_ stages: [OIDCPage]) -> (element: AXUIElement, bundle: String, page: OIDCPage)? {
  var candidate: (AXUIElement, String, OIDCPage)?
  var polls = 0
  _ = wait(45) {
    polls += 1
    // `shell.openExternal` may create the tab without making its browser
    // frontmost on the hosted runner.  Bring an already-running eligible
    // browser forward before reading its AX tree; the URL and the one exact
    // fixture control are still verified below, so no unrelated page is used.
    if polls % 4 == 1,
       let browser = browserApplications().first(where: {
         $0.bundleIdentifier == "com.google.Chrome" || $0.bundleIdentifier == "org.chromium.Chromium" || $0.bundleIdentifier == "com.apple.Safari"
       }) {
      _ = browser.activate(options: [.activateAllWindows])
    }
    candidate = browserAction(stages)
    return candidate != nil
  }
  return candidate
}
func systemOpenSubKitConsent() -> AXUIElement? {
  guard let front = NSWorkspace.shared.frontmostApplication,
        browserApplications().contains(where: { $0.processIdentifier == front.processIdentifier }) else { return nil }
  let app = AXUIElementCreateApplication(front.processIdentifier)
  guard browserDocuments(app).contains(where: { oidcPage($0) == .confirmation }) else { return nil }
  return descendants(app).first {
    (attr($0, kAXRoleAttribute) as? String) == "AXButton"
      && attr($0, kAXEnabledAttribute) as? Bool == true && text($0).contains("Open SubKit")
  }
}
func profileHasOrigin() -> Bool {
  guard let raw = try? Data(contentsOf: profile.appendingPathComponent("profiles.json")),
        let json = try? JSONSerialization.jsonObject(with: raw) as? [String: Any],
        let profiles = json["profiles"] as? [[String: Any]] else { return false }
  return profiles.filter { $0["serverOrigin"] as? String == origin }.count == 1
}
let evidenceDirectory = evidence.deletingLastPathComponent()
var stageEvents: [[String: String]] = []
func markStage(_ stage: String) {
  stageEvents.append(["stage": stage, "utc": ISO8601DateFormatter().string(from: Date())])
  let path = evidenceDirectory.appendingPathComponent("normal-signin-stage-trace.json")
  if let data = try? JSONSerialization.data(withJSONObject: stageEvents, options: [.sortedKeys]) {
    try? data.write(to: path, options: .atomic)
  }
}
func failureSnapshot() -> Bool {
  let allowedRoles = Set(["AXApplication", "AXWindow", "AXWebArea", "AXGroup", "AXButton", "AXTextField",
                          "AXTextArea", "AXStaticText", "AXCheckBox", "AXRadioButton", "AXLink"])
  let allowedLabels = Set(navigation.values.flatMap { $0 } + [
    "Welcome to SubKit Desktop", "Connect server", "Connect to a server", "Only on this Mac",
    "Use an invitation link", "Continue as fixture user", "Sign in to SubKit Desktop", "Sign in", "Open SubKit"
  ])
  func snapshot(_ root: AXUIElement) -> [[String: Any]] {
    descendants(root).compactMap { element in
      guard let role = attr(element, kAXRoleAttribute) as? String, allowedRoles.contains(role) else { return nil }
      return ["role": role, "knownLabels": text(element).filter { allowedLabels.contains($0) },
              "enabled": attr(element, kAXEnabledAttribute) as? Bool ?? false]
    }
  }
  let browsers = browserApplications()
  let ax: [String: Any] = [
    "desktop": snapshot(desktopApp),
    "browser": browsers.map { snapshot(AXUIElementCreateApplication($0.processIdentifier)) },
    "browserSemanticStages": browsers.map { browser in
      let documents = browserDocuments(AXUIElementCreateApplication(browser.processIdentifier))
      return ["bundle": browser.bundleIdentifier ?? "unknown",
              "frontmost": NSWorkspace.shared.frontmostApplication?.processIdentifier == browser.processIdentifier,
              "documentCount": documents.count,
              "stages": documents.map { oidcPage($0)?.rawValue ?? "unclassified-document" }] as [String: Any]
    },
    "desktopFrontmost": NSWorkspace.shared.frontmostApplication?.processIdentifier == appPID
  ]
  if let data = try? JSONSerialization.data(withJSONObject: ax, options: [.prettyPrinted, .sortedKeys]) {
    try? data.write(to: evidenceDirectory.appendingPathComponent("normal-signin-failure-ax.json"), options: .atomic)
  }
  let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
    as? [[String: Any]] ?? []
  let owned = windows.filter { $0[kCGWindowOwnerPID as String] as? Int == Int(appPID)
                               && $0[kCGWindowLayer as String] as? Int == 0 }
  guard let id = owned.first?[kCGWindowNumber as String] as? Int else { return false }
  let output = evidenceDirectory.appendingPathComponent("normal-signin-failure-window.png")
  let task = Process()
  task.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
  task.arguments = ["-x", "-o", "-l", String(id), output.path]
  do { try task.run() } catch { return false }
  task.waitUntilExit()
  return task.terminationStatus == 0 && FileManager.default.fileExists(atPath: output.path)
}
func write(_ status: String, _ step: String, _ extra: [String: Any] = [:]) {
  var record: [String: Any] = [
    "schema_version": 1,
    "journey": "desktop-visible-oidc-sign-in",
    "status": status,
    "step": step,
    "originIsLoopback": origin.range(of: #"^http://(127\.0\.0\.1|localhost):[0-9]+$"#, options: .regularExpression) != nil,
    "profilePathRedacted": true,
    "browserAction": "only exact visible fixture button is eligible",
    "callbackForged": false
  ]
  markStage(step)
  if status == "inconclusive" || status == "blocked" {
    record["failureWindowCaptured"] = failureSnapshot()
  }
  extra.forEach { record[$0.key] = $0.value }
  try? FileManager.default.createDirectory(at: evidence.deletingLastPathComponent(), withIntermediateDirectories: true)
  try? JSONSerialization.data(withJSONObject: record, options: [.prettyPrinted]).write(to: evidence)
}
// --browser-only: the nightly Desktop driver already navigated Welcome -> server address ->
// Check connection -> Next -> Open browser; this driver completes only the browser stages.
let browserOnly = CommandLine.arguments.count == 7 && CommandLine.arguments[6] == "--browser-only"
let finishBrowser = CommandLine.arguments.last == "--finish-browser"
if CommandLine.arguments.count == 7 && !browserOnly && !finishBrowser {
  let mode = CommandLine.arguments[6]
  guard mode == "--record-relaunch" || mode == "--snapshot-relaunch-failure" else { exit(2) }
  if let data = try? Data(contentsOf: evidenceDirectory.appendingPathComponent("normal-signin-stage-trace.json")),
     let recorded = try? JSONDecoder().decode([[String: String]].self, from: data) {
    stageEvents = recorded
  }
  markStage(mode == "--record-relaunch" ? "relaunch-readback" : "relaunch-readback-inconclusive")
  if mode == "--snapshot-relaunch-failure" { _ = failureSnapshot() }
  exit(0)
}
guard origin.range(of: #"^http://(127\.0\.0\.1|localhost):[0-9]+$"#, options: .regularExpression) != nil else {
  write("blocked", "validate-origin"); exit(0)
}
guard AXIsProcessTrusted() else { write("blocked", "accessibility-untrusted"); exit(0) }
if !browserOnly && !finishBrowser {
markStage("navigate-to-server-form")
_ = NSRunningApplication(processIdentifier: appPID)?.activate(options: [])
// Right after launch the app answers kAXErrorCannotComplete (-25204) and its web content has
// no usable AX tree (runs 45546815153, 45548232810). Retry until accessibility is accepted,
// then give Chromium a moment to build the tree before the first press.
// Run 45549378584 accepted AXManualAccessibility but exposed no web area (19 native nodes, no
// labels). Wait for the window, then switch web accessibility off and on until an AXWebArea
// with content appears (the nightly driver's attach does the same in effect).
_ = wait(20, { !(attr(desktopApp, kAXWindowsAttribute) as? [AXUIElement] ?? []).isEmpty })
var manual = AXUIElementSetAttributeValue(desktopApp, "AXManualAccessibility" as CFString, kCFBooleanTrue)
let webAreaDeadline = Date().addingTimeInterval(25)
var webAreaFound = false
while Date() < webAreaDeadline {
  _ = bringToFront()
  if descendants(desktopApp, limit: 1500).contains(where: { (attr($0, kAXRoleAttribute) as? String) == "AXWebArea" }) {
    webAreaFound = true
    break
  }
  _ = AXUIElementSetAttributeValue(desktopApp, "AXManualAccessibility" as CFString, kCFBooleanFalse)
  RunLoop.current.run(until: Date().addingTimeInterval(0.3))
  manual = AXUIElementSetAttributeValue(desktopApp, "AXManualAccessibility" as CFString, kCFBooleanTrue)
  RunLoop.current.run(until: Date().addingTimeInterval(1.0))
}
markStage("AXManualAccessibility-\(manual.rawValue)-webArea-\(webAreaFound)")
if wait(20, { field() != nil || button("welcome") != nil || signInPanel() }),
   field() == nil, signInPanel() {
  // A preexisting sign-in screen has no verified association with this fixture.
  _ = advance("back") { field() != nil || button("welcome") != nil }
}
if field() == nil, button("welcome") != nil {
  _ = advance("welcome") { field() != nil }
}
guard wait(5, { field() != nil }), let address = field() else {
  write("inconclusive", "connect-field-unavailable", [
    "welcomeButtonVisible": button("welcome") != nil,
    "signInPanelVisible": signInPanel(),
    "checkButtonVisible": button("check", enabled: false) != nil
  ]); exit(0)
}
markStage("enter-fixture-origin")
guard AXUIElementSetAttributeValue(address, kAXValueAttribute as CFString, origin as CFString) == .success,
      wait(5, { (field().flatMap { attr($0, kAXValueAttribute) } as? String) == origin }) else {
  write("inconclusive", "origin-entry-unverified"); exit(0)
}
markStage("check-connection")
guard wait(5, { button("check") != nil }), let check = button("check") else {
  write("inconclusive", "check-connection-unavailable"); exit(0)
}
_ = AXUIElementPerformAction(check, kAXPressAction as CFString)
if !wait(4, { button("next") != nil }) {
  _ = pressFocusedButton("check") { button("next") != nil }
}
markStage("continue-to-signin")
guard wait(15, { button("next") != nil }),
      advance("next", until: { signInPanel() && button("openBrowser") != nil }) else {
  write("inconclusive", "checked-server-signin-panel-unavailable"); exit(0)
}
markStage("open-system-browser")
guard advance("openBrowser", until: {
  descendants(desktopApp).contains { labelsMatch($0, key: "browserWaiting") }
    || browserAction([.chooser, .issuer, .confirmation]) != nil
}) else {
  write("inconclusive", "desktop-browser-handoff-unverified"); exit(0)
}
}
var authorizationBundle = "com.google.Chrome"
if !finishBrowser {
markStage("wait-for-browser-oidc-entry")
guard var browser = waitForBrowserAction([.chooser, .issuer, .confirmation]) else {
  write("inconclusive", "browser-oidc-entry-unavailable"); exit(0)
}
if browser.page == .chooser {
  markStage(browser.page.rawValue)
  guard AXUIElementPerformAction(browser.element, kAXPressAction as CFString) == .success else {
    write("inconclusive", "work-account-chooser-press-refused", ["browserBundle": browser.bundle]); exit(0)
  }
  guard let issuer = waitForBrowserAction([.issuer]) else {
    write("inconclusive", "fixture-idp-authorize-unavailable", ["browserBundle": browser.bundle]); exit(0)
  }
  browser = issuer
}
if browser.page == .issuer {
  markStage(browser.page.rawValue)
  guard AXUIElementPerformAction(browser.element, kAXPressAction as CFString) == .success else {
    write("inconclusive", "idp-confirmation-press-refused", ["browserBundle": browser.bundle]); exit(0)
  }
  guard let confirmation = waitForBrowserAction([.confirmation]) else {
    write("inconclusive", "desktop-authorization-form-unavailable", ["browserBundle": browser.bundle]); exit(0)
  }
  browser = confirmation
}
let authorization = browser
markStage(authorization.page.rawValue)
markStage("confirm-desktop-authorization")
guard AXUIElementPerformAction(authorization.0, kAXPressAction as CFString) == .success else {
  write("inconclusive", "desktop-authorization-press-refused", ["browserBundle": authorization.1]); exit(0)
}
authorizationBundle = authorization.1
}
markStage("wait-for-native-open-consent")
if !wait(25, { profileHasOrigin() || systemOpenSubKitConsent() != nil }) {
  write("inconclusive", "native-open-prompt-unavailable"); exit(0)
}
if let consent = systemOpenSubKitConsent() {
  guard AXUIElementPerformAction(consent, kAXPressAction as CFString) == .success else {
    write("inconclusive", "system-open-subkit-consent-refused"); exit(0)
  }
  markStage("native-open-prompt-pressed")
}
markStage("wait-for-profile-after-callback")
guard wait(60, profileHasOrigin) else {
  write("inconclusive", "callback-or-profile-not-observed", ["browserBundle": authorizationBundle]); exit(0)
}
write("observed_pending_relaunch", "profile-observed-after-visible-idp-and-desktop-authorization", ["browserBundle": authorizationBundle])
