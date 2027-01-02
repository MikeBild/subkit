// Generic native Accessibility driver for the nightly Desktop journeys.
//
// Usage: driver <pid> <script.json> <transcript.json> <evidence-dir>
//        driver --self-test
//
// The script is a JSON array of steps. Each step is executed in order. The
// first failing step stops the script. A step marked "assert": true is a
// product assertion: its failure is a product observation, not a driver error.
// Every other failing step is a navigation or mechanism failure. The
// transcript records every step, its result, named captures and timings.
// Helpers follow qa/desktop/connect-journeys.swift (AX tree walk, label
// normalization, guarded window clicks, Vision OCR fallback).
import AppKit
import ApplicationServices
import Foundation
import Vision

func normalized(_ text: String) -> String {
  text.precomposedStringWithCanonicalMapping.lowercased().filter { $0.isLetter || $0.isNumber }
}

func matches(_ observed: String, _ wanted: [String], contains: Bool) -> Bool {
  let value = normalized(observed)
  guard !value.isEmpty else { return false }
  return wanted.contains { label in
    let needle = normalized(label)
    return !needle.isEmpty && (contains ? value.contains(needle) : value == needle)
  }
}

// The modal alert an older Desktop build shows once it has downloaded a newer release
// (apps/desktop/src/shared/i18n.ts updates.ready.title / updates.later, English and German).
let updateAlertTitles = ["Update ready", "Update bereit"]
let updateAlertLater = ["Later", "Später"]

func isUpdateReadyAlert(_ texts: [String]) -> Bool {
  texts.contains { matches($0, updateAlertTitles, contains: false) }
    && texts.contains { matches($0, updateAlertLater, contains: false) }
}

// Diagnostic export accepts language UI vocabulary only, never arbitrary window text.
let diagnosticLanguageLabels: Set<String> = ["de", "en", "system", "default", "system default",
  "language", "sprache", "deutsch", "english", "german", "systemstandard", "same as system", "wie das system"]
func languageDiagnosticValue(_ value: Any?) -> Any {
  guard let value else { return NSNull() }
  if let number = value as? NSNumber { return number }
  if let text = value as? String,
     diagnosticLanguageLabels.union(["true", "false", "0", "1"]).contains(text.lowercased()) { return text }
  return "[redacted]"
}

// Release v14.11.2 Settings row labels; menu titles are not surface evidence.
func settingsMarkers(_ texts: [String]) -> [String] {
  let markers = [
    ("launch-at-login", ["Launch when you log in to your computer", "Beim Anmelden am Computer starten"]),
    ("notifications", ["Notifications", "Benachrichtigungen"]),
    ("connect-form", ["Server address", "Serveradresse"]),
    ("welcome", ["Welcome to SubKit Desktop", "Willkommen bei SubKit Desktop"])
  ]
  return markers.compactMap { id, labels in
    texts.contains { matches($0, labels, contains: false) } ? id : nil
  }
}

// Entry markers describe the first view; the native app menu is independent.
func entrySurfaceReady(_ windows: [[String: Any]]) -> Bool {
  windows.contains { window in
    let markers = window["markers"] as? [String] ?? []
    return markers.contains("welcome") || markers.contains("connect-form")
      || (markers.contains("launch-at-login") && markers.contains("notifications"))
  }
}

func settingsMenuStatus(count: Int, enabled: Bool) -> String {
  if count == 0 { return "missing" }
  if count != 1 { return "ambiguous" }
  return enabled ? "ready" : "disabled"
}

if CommandLine.arguments.count == 2 && CommandLine.arguments[1] == "--self-test" {
  // Pure checks that run before any product launch.
  precondition(matches("Server not reachable", ["server not reachable"], contains: false))
  precondition(matches("Version 12.0.0 isn’t supported", ["isn’t supported"], contains: true))
  precondition(!matches("Connected", ["Not connected"], contains: false))
  precondition(!matches("", ["x"], contains: true))
  precondition(matches("„QA“ entfernen?", ["qa entfernen"], contains: true))
  precondition(isUpdateReadyAlert(["SubKit alert", "Update ready", "Later", "Restart now"]))
  precondition(isUpdateReadyAlert(["Update bereit", "Jetzt neu starten", "Später"]))
  precondition(!isUpdateReadyAlert(["Check for updates", "Later"]))
  precondition(!isUpdateReadyAlert(["Update ready", "Restart now"]))
  precondition(languageDiagnosticValue("DE") as? String == "DE")
  precondition(languageDiagnosticValue("private@example.test") as? String == "[redacted]")
  precondition(languageDiagnosticValue(nil) is NSNull)
  precondition((languageDiagnosticValue(false) as? NSNumber)?.boolValue == false)
  precondition(settingsMarkers(["Settings", "DE", "EN"]).isEmpty)
  precondition(settingsMarkers(["Launch when you log in to your computer", "Notifications"]).count == 2)
  precondition(settingsMarkers(["Beim Anmelden am Computer starten", "Benachrichtigungen"]).count == 2)
  precondition(settingsMarkers(["Notifications"]).count == 1)
  precondition(settingsMarkers(["Server address"]) == ["connect-form"])
  precondition(settingsMarkers(["Welcome to SubKit Desktop"]) == ["welcome"])
  precondition(!entrySurfaceReady([["markers": [], "roles": ["AXWindow": 1, "AXGroup": 9, "AXButton": 3]]]))
  precondition(entrySurfaceReady([["markers": ["welcome"]]]))
  precondition(entrySurfaceReady([["markers": ["connect-form"]]]))
  precondition(!entrySurfaceReady([["markers": ["notifications"]]]))
  precondition(entrySurfaceReady([["markers": ["launch-at-login", "notifications"]]]))
  print("{\"status\":\"passed\",\"checks\":24}")
  exit(0)
}

guard CommandLine.arguments.count == 5, let rawPID = Int32(CommandLine.arguments[1]), rawPID > 0 else {
  FileHandle.standardError.write("usage: driver <pid> <script.json> <transcript.json> <evidence-dir>\n".data(using: .utf8)!)
  exit(2)
}
let pid = pid_t(rawPID)
let scriptURL = URL(fileURLWithPath: CommandLine.arguments[2])
let transcriptURL = URL(fileURLWithPath: CommandLine.arguments[3])
let evidence = URL(fileURLWithPath: CommandLine.arguments[4])
let stdioPrivateEvidence = ProcessInfo.processInfo.environment["QA_STDIO_PRIVATE_EVIDENCE"] == "1"
var stdioExpectedCommand = ""
let app = AXUIElementCreateApplication(pid)
let started = Date()
// Set by run.py for every journey except the update journeys: an older build than the newest
// release shows a modal "Update ready" alert that would block every step. The driver presses
// "Later" and records it as a harness action in the transcript (never as a product step).
let dismissUpdateAlerts = ProcessInfo.processInfo.environment["QA_DISMISS_UPDATE_ALERT"] == "1"
var harnessActions: [[String: Any]] = []
var lastUpdateAlertCheck = Date.distantPast

// MARK: AX primitives

func attr(_ element: AXUIElement, _ name: String) -> AnyObject? {
  var result: CFTypeRef?
  guard AXUIElementCopyAttributeValue(element, name as CFString, &result) == .success else { return nil }
  return result
}

func role(_ element: AXUIElement) -> String { attr(element, kAXRoleAttribute as String) as? String ?? "" }

func subrole(_ element: AXUIElement) -> String { attr(element, kAXSubroleAttribute as String) as? String ?? "" }

func children(_ element: AXUIElement) -> [AXUIElement] {
  attr(element, kAXChildrenAttribute as String) as? [AXUIElement] ?? []
}

func walk(_ root: AXUIElement, limit: Int = 2500, depth maxDepth: Int = 40) -> [AXUIElement] {
  var queue: [(AXUIElement, Int)] = [(root, 0)]
  var result: [AXUIElement] = []
  var index = 0
  while index < queue.count && result.count < limit {
    let (element, depth) = queue[index]
    index += 1
    result.append(element)
    if depth < maxDepth {
      for child in children(element) { queue.append((child, depth + 1)) }
    }
  }
  return result
}

func stringValue(_ element: AXUIElement) -> String? {
  if let text = attr(element, kAXValueAttribute as String) as? String { return text }
  return nil
}

func labels(_ element: AXUIElement) -> [String] {
  var result = [kAXTitleAttribute, kAXDescriptionAttribute, kAXHelpAttribute, "AXPlaceholderValue"]
    .compactMap { attr(element, $0 as String) as? String }
  if let raw = attr(element, kAXTitleUIElementAttribute as String), CFGetTypeID(raw) == AXUIElementGetTypeID() {
    let linked = raw as! AXUIElement
    result += [kAXValueAttribute, kAXTitleAttribute, kAXDescriptionAttribute].compactMap { attr(linked, $0 as String) as? String }
  }
  return result.filter { !$0.isEmpty }
}

func visibleStrings(_ element: AXUIElement) -> [String] {
  var result = labels(element)
  if ["AXStaticText", "AXHeading", "AXTextField", "AXTextArea", "AXLink", "AXCell"].contains(role(element)),
     let value = stringValue(element) { result.append(value) }
  return result.filter { !$0.isEmpty }
}

func appWindows() -> [AXUIElement] { attr(app, kAXWindowsAttribute as String) as? [AXUIElement] ?? [] }

func allElements() -> [AXUIElement] {
  var result: [AXUIElement] = []
  for window in appWindows() { result += walk(window) }
  return result
}

func allTexts() -> [String] {
  var seen = Set<String>()
  var ordered: [String] = []
  for element in allElements() {
    for text in visibleStrings(element) where seen.insert(text).inserted { ordered.append(text) }
  }
  return ordered
}

func frame(_ element: AXUIElement) -> CGRect? {
  guard let position = attr(element, kAXPositionAttribute as String), let size = attr(element, kAXSizeAttribute as String),
        CFGetTypeID(position) == AXValueGetTypeID(), CFGetTypeID(size) == AXValueGetTypeID() else { return nil }
  var point = CGPoint.zero
  var extent = CGSize.zero
  guard AXValueGetValue(position as! AXValue, .cgPoint, &point), AXValueGetValue(size as! AXValue, .cgSize, &extent) else { return nil }
  return CGRect(origin: point, size: extent)
}

func isEnabled(_ element: AXUIElement) -> Bool { attr(element, kAXEnabledAttribute as String) as? Bool ?? true }

let pressRoles: Set<String> = ["AXButton", "AXRadioButton", "AXCheckBox", "AXMenuItem", "AXLink", "AXPopUpButton", "AXMenuButton", "AXTab", "AXSwitch", "AXToggle", "AXDisclosureTriangle"]
let fieldRoles: Set<String> = ["AXTextField", "AXTextArea", "AXComboBox", "AXSearchField"]
let toggleRoles: Set<String> = ["AXCheckBox", "AXSwitch", "AXToggle", "AXButton", "AXRadioButton"]

func find(_ wanted: [String], roles: Set<String>, contains: Bool = false, within: [AXUIElement]? = nil) -> [AXUIElement] {
  // roles ["*"] matches any role by its labels or its own text (for example a listbox option).
  (within ?? allElements()).filter { element in
    if roles.contains("*") { return visibleStrings(element).contains { matches($0, wanted, contains: contains) } }
    return roles.contains(role(element)) && labels(element).contains { matches($0, wanted, contains: contains) }
  }
}

// MARK: windows, screenshots, OCR, events

struct WindowInfo { let id: Int; let frame: CGRect }

func pidWindows() -> [WindowInfo] {
  let entries = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
  return entries.compactMap { item in
    guard item[kCGWindowOwnerPID as String] as? Int == Int(pid), item[kCGWindowLayer as String] as? Int == 0,
          let bounds = item[kCGWindowBounds as String] as? NSDictionary,
          let rect = CGRect(dictionaryRepresentation: bounds), rect.width > 150, rect.height > 100,
          let id = item[kCGWindowNumber as String] as? Int else { return nil }
    return WindowInfo(id: id, frame: rect)
  }
}

func capture(_ name: String, screen: Bool = false) -> URL? {
  guard !stdioPrivateEvidence else { return nil }
  let output = evidence.appendingPathComponent(name)
  let process = Process()
  process.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
  if screen {
    process.arguments = ["-x", output.path]
  } else {
    guard let window = pidWindows().first else { return nil }
    process.arguments = ["-x", "-o", "-l", String(window.id), output.path]
  }
  do { try process.run() } catch { return nil }
  process.waitUntilExit()
  return process.terminationStatus == 0 ? output : nil
}

struct OCRHit { let text: String; let point: CGPoint }

var lastOCRObservations: [[String: Any]] = []

func ocr(screen: Bool = false) -> [OCRHit] {
  lastOCRObservations = []
  if screen { return ocrRegion(nil) }
  // A process can own several windows (for example a dialog next to the main window).
  return pidWindows().flatMap { ocrRegion($0) }
}

func ocrRegion(_ window: WindowInfo?) -> [OCRHit] {
  guard !stdioPrivateEvidence else { return [] }
  var observation: [String: Any] = ["status": "capture-failed", "text_count": 0]
  defer {
    if lastOCRObservations.count < 8 { lastOCRObservations.append(observation) }
  }
  let name = ".ocr-\(UUID().uuidString).png"
  let region = window?.frame ?? (NSScreen.screens.first.map { CGRect(origin: .zero, size: $0.frame.size) } ?? .zero)
  let output = evidence.appendingPathComponent(name)
  defer { try? FileManager.default.removeItem(at: output) }
  let process = Process()
  process.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
  process.arguments = window.map { ["-x", "-o", "-l", String($0.id), output.path] } ?? ["-x", output.path]
  do { try process.run() } catch { return [] }
  process.waitUntilExit()
  guard process.terminationStatus == 0 else { return [] }
  let url = output
  observation["status"] = "recognition-failed"
  let request = VNRecognizeTextRequest()
  request.recognitionLevel = .accurate
  request.recognitionLanguages = ["en-US", "de-DE"]
  do { try VNImageRequestHandler(url: url).perform([request]) } catch { return [] }
  observation["status"] = "recognized"
  observation["text_count"] = min(request.results?.count ?? 0, 1000)
  return (request.results ?? []).compactMap { hit in
    guard let candidate = hit.topCandidates(1).first else { return nil }
    let point = CGPoint(x: region.minX + region.width * hit.boundingBox.midX,
                        y: region.minY + region.height * (1 - hit.boundingBox.midY))
    return OCRHit(text: candidate.string, point: point)
  }
}

func activate() -> Bool {
  guard let running = NSRunningApplication(processIdentifier: pid) else { return false }
  _ = running.activate(options: [])
  for _ in 0..<20 {
    if NSWorkspace.shared.frontmostApplication?.processIdentifier == pid { return true }
    RunLoop.current.run(until: Date().addingTimeInterval(0.1))
  }
  return NSWorkspace.shared.frontmostApplication?.processIdentifier == pid
}

// A page that changes while another app covers its window can keep its previous frame and AX tree.
// Accessibility may raise the app where macOS ignores a background activation request.
func bringForward() -> Bool {
  if NSWorkspace.shared.frontmostApplication?.processIdentifier == pid { return true }
  _ = AXUIElementSetAttributeValue(app, kAXFrontmostAttribute as CFString, kCFBooleanTrue)
  return activate()
}

// Address the supported entry to the verified running copy, never the default
// protocol handler (which may still point at the startup-smoke installation).
func openTestedEntry(_ timeout: Double) -> [String: Any] {
  var result: [String: Any] = ["requested": false, "completed": false,
    "same_process": false, "same_bundle": false, "error": false]
  guard let expected = ProcessInfo.processInfo.environment["QA_TESTED_APP_BUNDLE"],
        let running = NSRunningApplication(processIdentifier: pid),
        let bundle = running.bundleURL,
        bundle.resolvingSymlinksInPath().path == URL(fileURLWithPath: expected).resolvingSymlinksInPath().path,
        !running.isTerminated else { return result }
  let configuration = NSWorkspace.OpenConfiguration()
  configuration.activates = true
  configuration.createsNewApplicationInstance = false
  result["requested"] = true
  NSWorkspace.shared.open([URL(string: "subkit://open")!], withApplicationAt: bundle,
      configuration: configuration) { application, error in
    result["completed"] = true
    result["error"] = error != nil
    result["same_process"] = application?.processIdentifier == pid
    result["same_bundle"] = application?.bundleURL?.resolvingSymlinksInPath() == bundle.resolvingSymlinksInPath()
  }
  _ = waitFor(timeout) { result["completed"] as? Bool == true }
  return result
}

func clickAt(_ point: CGPoint) -> Bool {
  guard CGPreflightPostEventAccess() else { return false }
  for type in [CGEventType.leftMouseDown, .leftMouseUp] {
    guard let event = CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: point, mouseButton: .left) else { return false }
    event.post(tap: .cghidEventTap)
    Thread.sleep(forTimeInterval: 0.05)
  }
  return true
}

let keyCodes: [String: CGKeyCode] = [
  "a": 0, "c": 8, "v": 9, "w": 13, "q": 12, "h": 4, "comma": 43, "tab": 48, "space": 49, "return": 36,
  "escape": 53, "delete": 51, "up": 126, "down": 125, "left": 123, "right": 124, "g": 5,
]

func key(_ name: String, modifiers: [String]) -> Bool {
  guard let code = keyCodes[name] else { return false }
  var flags: CGEventFlags = []
  for modifier in modifiers {
    switch modifier {
    case "cmd": flags.insert(.maskCommand)
    case "shift": flags.insert(.maskShift)
    case "alt": flags.insert(.maskAlternate)
    case "ctrl": flags.insert(.maskControl)
    default: return false
    }
  }
  let frontmost = activate()
  for down in [true, false] {
    guard let event = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down) else { return false }
    event.flags = flags
    if frontmost { event.post(tap: .cghidEventTap) } else { event.postToPid(pid) }
    Thread.sleep(forTimeInterval: 0.04)
  }
  return true
}

func typeText(_ text: String) {
  let frontmost = NSWorkspace.shared.frontmostApplication?.processIdentifier == pid
  for scalarChunk in Array(text.utf16).chunked(16) {
    var characters = scalarChunk
    for down in [true, false] {
      let event = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: down)
      event?.keyboardSetUnicodeString(stringLength: characters.count, unicodeString: &characters)
      if frontmost { event?.post(tap: .cghidEventTap) } else { event?.postToPid(pid) }
    }
    Thread.sleep(forTimeInterval: 0.03)
  }
}

extension Array {
  func chunked(_ size: Int) -> [[Element]] {
    stride(from: 0, to: count, by: size).map { Array(self[$0..<Swift.min($0 + size, count)]) }
  }
}

// Language navigation owns a single deadline; other journeys retain their AX behavior.
func navigationNow() -> Double { ProcessInfo.processInfo.systemUptime }
func recoveryPause(_ seconds: Double) {
  RunLoop.current.run(until: Date().addingTimeInterval(max(0, seconds)))
}
func testedIdentityMatches() -> Bool {
  guard let expected = ProcessInfo.processInfo.environment["QA_TESTED_APP_BUNDLE"],
        let running = NSRunningApplication(processIdentifier: pid), !running.isTerminated,
        let bundle = running.bundleURL else { return false }
  return bundle.resolvingSymlinksInPath().path == URL(fileURLWithPath: expected).resolvingSymlinksInPath().path
}
func setManualAccessibility(_ enabled: Bool) -> Int {
  Int(AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString,
    enabled ? kCFBooleanTrue : kCFBooleanFalse).rawValue)
}

func enableAccessibility() {
  _ = AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)
  _ = AXUIElementSetAttributeValue(app, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue)
}

func dismissUpdateAlertIfShown(force: Bool = false) {
  guard dismissUpdateAlerts, force || Date().timeIntervalSince(lastUpdateAlertCheck) >= 1 else { return }
  lastUpdateAlertCheck = Date()  // set first: press() may wait, and must not re-enter this check
  for window in appWindows() {
    let elements = walk(window, limit: 300, depth: 12)
    guard isUpdateReadyAlert(elements.flatMap { visibleStrings($0) }) else { continue }
    let method = find(updateAlertLater, roles: ["AXButton"], within: elements).first.flatMap { press($0) }
    harnessActions.append(["action": "dismiss_update_ready_alert", "button": "Later", "method": method ?? "failed",
                           "at": ISO8601DateFormatter().string(from: Date())])
  }
}

func waitFor(_ seconds: Double, _ condition: () -> Bool) -> Bool {
  let deadline = Date().addingTimeInterval(seconds)
  repeat {
    dismissUpdateAlertIfShown()
    if condition() { return true }
    RunLoop.current.run(until: Date().addingTimeInterval(0.2))
  } while Date() < deadline
  return condition()
}

func waitForContent(_ seconds: Double, _ condition: () -> Bool) -> Bool {
  var polls = 0
  return waitFor(seconds) {
    polls += 1
    if polls % 10 == 0 { enableAccessibility() }
    return condition()
  }
}

func press(_ element: AXUIElement) -> String? {
  if AXUIElementPerformAction(element, kAXPressAction as CFString) == .success { return "ax" }
  if let rect = frame(element), activate(), clickAt(CGPoint(x: rect.midX, y: rect.midY)) { return "click" }
  return nil
}

// Read only this process's native application menu, never a tray or web control.
func openSettingsMenu() -> [String: Any] {
  guard let raw = attr(app, kAXMenuBarAttribute as String),
        CFGetTypeID(raw) == AXUIElementGetTypeID() else {
    return ["status": "missing", "matches": 0, "enabled": false]
  }
  let bar = raw as! AXUIElement
  let candidates = walk(bar).filter {
    role($0) == "AXMenuItem" && matches(attr($0, kAXTitleAttribute as String) as? String ?? "",
      ["Settings", "Settings…", "Settings...", "Einstellungen", "Einstellungen…", "Einstellungen..."], contains: false)
  }
  let enabled = candidates.count == 1 && (attr(candidates[0], kAXEnabledAttribute as String) as? NSNumber)?.boolValue == true
  let status = settingsMenuStatus(count: candidates.count, enabled: enabled)
  guard status == "ready" else {
    return ["status": status, "matches": min(candidates.count, 100), "enabled": enabled]
  }
  let pressed = AXUIElementPerformAction(candidates[0], kAXPressAction as CFString) == .success
  return ["status": pressed ? "pressed" : "press-failed", "matches": 1, "enabled": true]
}

// MARK: menu bar status item (tray)

func extrasItems() -> [AXUIElement] {
  guard let bar = attr(app, "AXExtrasMenuBar"), CFGetTypeID(bar) == AXUIElementGetTypeID() else { return [] }
  return children(bar as! AXUIElement)
}

func openMenus() -> [AXUIElement] {
  var menus: [AXUIElement] = []
  for item in extrasItems() { menus += children(item).filter { role($0) == "AXMenu" } }
  return menus
}

func menuItems() -> [AXUIElement] {
  openMenus().flatMap { children($0) }.filter { role($0) == "AXMenuItem" }
}

func describeMenuItem(_ item: AXUIElement) -> [String: Any] {
  let title = attr(item, kAXTitleAttribute as String) as? String ?? ""
  let mark = attr(item, "AXMenuItemMarkChar") as? String ?? ""
  return ["title": title, "enabled": isEnabled(item), "checked": !mark.isEmpty]
}

func openTray() -> Bool {
  // Closed NSMenus can keep stale AX children, so always open through the status item.
  closeTray()
  guard let item = extrasItems().first else { return false }
  _ = AXUIElementPerformAction(item, kAXPressAction as CFString)
  return waitFor(4) { !menuItems().isEmpty }
}

func closeTray() {
  for menu in openMenus() { _ = AXUIElementPerformAction(menu, kAXCancelAction as CFString) }
  RunLoop.current.run(until: Date().addingTimeInterval(0.3))
}

// MARK: stdio AX observation

// Observation only: do not infer a tool region or change the selector from this tree.
// Breadth-first indices retain ancestry even when WebKit exposes no AXDialog.
func stdioAXObservation() -> [String: Any] {
  let limit = 512
  let maxDepth = 40
  let allowed = ["Environment names", "Details", "Name on the server", "env_dump", "Copy identifier"]
  let windows = appWindows()
  var queue: [(AXUIElement, Int?, Int)] = windows.prefix(limit).map { ($0, nil, 0) }
  var nodes: [[String: Any]] = []
  var truncated = windows.count > limit
  func structural(_ value: String) -> String {
    value.hasPrefix("AX") && value.count <= 64 && value.allSatisfy({ $0.isASCII && $0.isLetter }) ? value : ""
  }
  while nodes.count < queue.count && nodes.count < limit {
    let index = nodes.count
    let (element, parent, depth) = queue[index]
    let expanded = attr(element, kAXExpandedAttribute as String) as? Bool
    let texts = visibleStrings(element)
    nodes.append(["index": index, "parent": parent ?? -1,
                  "role": structural(role(element)), "subrole": structural(subrole(element)),
                  "labels": Array(Set(texts.filter { allowed.contains($0) })).sorted(),
                  "synthetic_title_prefix": texts.contains { $0.hasPrefix("Environment names ") || $0.hasPrefix("Environment names\n") },
                  "expanded": expanded.map { $0 as Any } ?? "unknown"])
    let descendants = children(element)
    let remaining = limit - queue.count
    if depth < maxDepth {
      for child in descendants.prefix(remaining) { queue.append((child, index, depth + 1)) }
      if descendants.count > remaining { truncated = true }
    } else if !descendants.isEmpty { truncated = true }
  }
  return ["schema_version": 1, "nodes": nodes, "truncated": truncated]
}

// MARK: stdio tool readback

func stdioLabels(_ texts: [String]) -> [String] {
  let allowed = ["Environment names", "Details", "Name on the server", "env_dump", "Copy identifier"]
  return Array(Set(texts.filter { allowed.contains($0) })).sorted()
}

// Deliberately separate from generic press: this journey must never fall back to
// the background connector's Details control or an unscoped OCR click.
func stdioToolDetails(_ timeout: Double) -> (Bool, [String: Any]) {
  func sheets() -> [AXUIElement] {
    allElements().filter { element in
      (["AXDialog", "AXSheet"].contains(role(element)) ||
       ["AXDialog", "AXApplicationDialog"].contains(subrole(element))) &&
        walk(element).contains { visibleStrings($0).contains("Environment names") }
    }
  }
  func snapshot(_ element: AXUIElement) -> [String: Any] {
    let roles = ["AXDialog", "AXSheet", "AXGroup", "AXButton", "AXStaticText", "AXHeading", "AXDisclosureTriangle", "AXCheckBox"]
    let subroles = ["AXDialog", "AXApplicationDialog"]
    return ["role": roles.contains(role(element)) ? role(element) : "",
     "subrole": subroles.contains(subrole(element)) ? subrole(element) : "", "labels": stdioLabels(labels(element)),
     "enabled": isEnabled(element)]
  }
  var roots: [AXUIElement] = []
  var targets: [AXUIElement] = []
  let ready = waitFor(timeout) {
    roots = sheets()
    targets = roots.count == 1 ? walk(roots[0]).filter {
      pressRoles.contains(role($0)) && labels($0).contains("Details") && isEnabled($0)
    } : []
    return roots.count == 1 && targets.count == 1
  }
  var detail: [String: Any] = ["dialogs": roots.map { snapshot($0) },
                              "candidates": targets.map { snapshot($0) }]
  guard ready else {
    detail["reason"] = "tool-disclosure-not-unique"
    return (false, detail)
  }
  detail["selected"] = snapshot(targets[0])
  detail["before"] = walk(roots[0]).map { snapshot($0) }
  guard let method = press(targets[0]) else {
    detail["reason"] = "tool-disclosure-press-failed"
    return (false, detail)
  }
  detail["method"] = method
  var texts: [String] = []
  let opened = waitFor(timeout) {
    let current = sheets()
    texts = current.count == 1 ? walk(current[0]).flatMap { visibleStrings($0) } : []
    return texts.contains("Name on the server") && texts.contains("env_dump")
  }
  // Retain the scoped readback even on failure; it is not an absent later capture.
  captures["tool_screen"] = stdioLabels(texts)
  detail["after"] = stdioLabels(texts)
  detail["disclosure_open"] = texts.contains("Name on the server")
  detail["exact_name_visible"] = texts.contains("env_dump")
  if !opened { detail["reason"] = "tool-disclosure-readback-missing" }
  return (opened, detail)
}

// MARK: step execution

var captures: [String: Any] = [:]
var steps: [[String: Any]] = []

func list(_ step: [String: Any], _ key: String) -> [String] {
  if let values = step[key] as? [String] { return values }
  if let value = step[key] as? String { return [value] }
  return []
}

func execute(_ step: [String: Any]) -> (Bool, [String: Any]) {
  let op = step["op"] as? String ?? ""
  let timeout = step["timeout"] as? Double ?? 8
  let contains = step["contains"] as? Bool ?? true
  let wanted = list(step, "any")
  switch op {
  case "attach":
    var registered = NSRunningApplication(processIdentifier: pid)
    _ = waitFor(timeout) {
      registered = NSRunningApplication(processIdentifier: pid)
      return registered != nil
    }
    guard registered != nil else { return (false, ["reason": "pid-not-registered"]) }
    _ = AXUIElementSetMessagingTimeout(app, 1.0)
    enableAccessibility()
    let windowed = step["window"] as? Bool ?? true
    let ready = !windowed || waitFor(timeout) { !appWindows().isEmpty && !pidWindows().isEmpty }
    return (ready, ["trusted": AXIsProcessTrusted(), "frontmost": activate(), "windows": appWindows().count])
  case "stdio_ax_observation":
    let observation = stdioAXObservation()
    captures["stdio_ax_observation"] = observation
    return (true, observation)
  case "stdio_tool_details":
    return stdioToolDetails(timeout)
  case "sleep":
    RunLoop.current.run(until: Date().addingTimeInterval(step["seconds"] as? Double ?? 1))
    return (true, [:])
  case "activate":
    return (activate(), [:])
  case "wait_text", "assert_text":
    let all = list(step, "all")
    var source = "ax"
    var found: [String] = []
    // Opt-in for steps whose own action hands over to the browser, which then covers the app.
    let foreground = step["foreground"] as? Bool ?? false
    var raised = 0, raiseFailures = 0
    let ok = waitForContent(timeout) {
      if foreground && NSWorkspace.shared.frontmostApplication?.processIdentifier != pid {
        if bringForward() { raised += 1 } else { raiseFailures += 1 }
      }
      let texts = allTexts()
      if !all.isEmpty {
        let missing = all.filter { label in !texts.contains { matches($0, [label], contains: contains) } }
        found = all.filter { !missing.contains($0) }
        return missing.isEmpty
      }
      if let hit = texts.first(where: { matches($0, wanted, contains: contains) }) { found = [hit]; return true }
      return false
    } || ((step["ocr"] as? Bool ?? true) && {
      let hits = ocr().map { $0.text }
      source = "ocr"
      if !all.isEmpty {
        found = all.filter { label in hits.contains { matches($0, [label], contains: true) } }
        return found.count == all.count
      }
      if let hit = hits.first(where: { matches($0, wanted, contains: true) }) { found = [hit]; return true }
      return false
    }())
    var detail: [String: Any] = ["source": source, "found": found]
    if foreground { detail["foreground"] = ["raised": raised, "failed": raiseFailures] }
    if !ok {
      detail["visible"] = Array(allTexts().prefix(80))
      if source == "ocr" { detail["ocr"] = lastOCRObservations }
    }
    return (ok, detail)
  case "absent_text":
    RunLoop.current.run(until: Date().addingTimeInterval(step["settle"] as? Double ?? 1.5))
    let texts = allTexts()
    let present = texts.filter { matches($0, wanted, contains: contains) }
    return (present.isEmpty, ["present": present])
  case "press":
    let roles = Set(list(step, "roles")).isEmpty ? pressRoles : Set(list(step, "roles"))
    var targets: [AXUIElement] = []
    var revealWith = step["reveal_with"] as? String
    _ = waitFor(timeout) {
      let elements = allElements()
      targets = find(wanted, roles: roles, contains: step["contains"] as? Bool ?? false, within: elements)
      if targets.isEmpty, let label = revealWith,
         let button = find([label], roles: ["AXButton"], within: elements).first, isEnabled(button) {
        revealWith = nil  // Toggle once, then wait for the destination to appear.
        let method = press(button)
        harnessActions.append(["action": "reveal_press_target", "button": label, "method": method ?? "failed",
                               "at": ISO8601DateFormatter().string(from: Date())])
      }
      return !targets.isEmpty
    }
    let index = step["index"] as? Int ?? 0
    if targets.count > index {
      let target = targets[index]
      // Controls can be briefly disabled while the app applies the previous step.
      if !waitFor(timeout, { isEnabled(target) }) { return (false, ["reason": "disabled", "candidates": targets.count]) }
      if step["click"] as? Bool == true, let rect = frame(target), activate(), clickAt(CGPoint(x: rect.midX, y: rect.midY)) {
        // A real pointer click carries user activation (needed for clipboard writes).
        return (true, ["method": "pointer-click", "candidates": targets.count])
      }
      if let method = press(target) { return (true, ["method": method, "candidates": targets.count]) }
      return (false, ["reason": "press-failed"])
    }
    if step["ocr"] as? Bool ?? true, activate() {
      let hits = ocr().filter { matches($0.text, wanted, contains: false) }
      if hits.count == 1, clickAt(hits[0].point) { return (true, ["method": "ocr-click"]) }
      return (false, ["reason": "not-found", "ocrHits": hits.count, "visible": Array(allTexts().prefix(80))])
    }
    return (false, ["reason": "not-found", "visible": Array(allTexts().prefix(80))])
  case "set_field", "clear_field":
    let text = op == "clear_field" ? "" : (step["text"] as? String ?? "")
    var fields: [AXUIElement] = []
    _ = waitFor(timeout) {
      fields = find(wanted, roles: fieldRoles, contains: step["contains"] as? Bool ?? false)
      if fields.isEmpty && step["only_field"] as? Bool == true {
        fields = allElements().filter { fieldRoles.contains(role($0)) }
        if fields.count != 1 { fields = [] }
      }
      return !fields.isEmpty
    }
    guard let input = fields.first else { return (false, ["reason": "field-not-found", "visible": Array(allTexts().prefix(60))]) }
    _ = waitFor(timeout) { isEnabled(input) }
    _ = activate()
    if AXUIElementSetAttributeValue(input, kAXFocusedAttribute as CFString, kCFBooleanTrue) != .success,
       let rect = frame(input) { _ = clickAt(CGPoint(x: rect.midX, y: rect.midY)) }
    _ = waitFor(2) { attr(input, kAXFocusedAttribute as String) as? Bool == true }
    let existing = stringValue(input) ?? ""
    if !existing.isEmpty {
      var range = CFRange(location: 0, length: (existing as NSString).length)
      if let selection = AXValueCreate(.cfRange, &range) {
        _ = AXUIElementSetAttributeValue(input, kAXSelectedTextRangeAttribute as CFString, selection)
      }
      _ = key("delete", modifiers: [])
    }
    let first = String(text.prefix(1))
    if !text.isEmpty { typeText(first) }
    let landed = text.isEmpty || waitFor(2) { (stringValue(input) ?? "") == first }
    if landed { typeText(String(text.dropFirst())) }
    var method = "typed"
    var ok = landed && waitFor(4) { (stringValue(input) ?? "") == text }
    if !ok && !text.isEmpty {
      // Typing did not land (for example a field that was enabled late): set the value through AX,
      // which Chromium delivers as an input event.
      method = "ax-value"
      _ = AXUIElementSetAttributeValue(input, kAXValueAttribute as CFString, text as CFString)
      ok = waitFor(3) { (stringValue(input) ?? "") == text }
    }
    return (ok, ["value": stringValue(input) ?? NSNull(), "previous": existing, "method": method,
                 "enabled": isEnabled(input)])
  case "read_field":
    let fields = find(wanted, roles: fieldRoles, contains: step["contains"] as? Bool ?? false)
    guard let input = fields.first else { return (false, ["reason": "field-not-found"]) }
    let value = stringValue(input) ?? ""
    if let name = step["as"] as? String { captures[name] = value }
    return (true, ["value": value])
  case "navigate_settings", "verify_settings", "read_language", "change_language":
    // Find the three language toggles as siblings, independent of the localized system label.
    func languageControls() -> [String: AXUIElement] {
      guard let de = find(["DE"], roles: toggleRoles).first else { return [:] }
      var parent = de
      for _ in 0..<4 {
        guard let next = attr(parent, kAXParentAttribute as String) else { break }
        guard CFGetTypeID(next) == AXUIElementGetTypeID() else { break }
        parent = next as! AXUIElement
        let items = walk(parent).filter {
          toggleRoles.contains(attr($0, kAXRoleAttribute as String) as? String ?? "")
        }
        let german = find(["DE"], roles: toggleRoles, within: items)
        let english = find(["EN"], roles: toggleRoles, within: items)
        if items.count == 3, german.count == 1, english.count == 1,
           let system = items.first(where: { !CFEqual($0, german[0]) && !CFEqual($0, english[0]) }) {
          return ["de": german[0], "en": english[0], "system": system]
        }
      }
      return [:]
    }
    func settingsSurface() -> [String: Any] {
      let windows: [[String: Any]] = appWindows().prefix(8).map { window in
        let elements = walk(window)
        let markers = settingsMarkers(elements.flatMap { visibleStrings($0) })
        var roles: [String: Int] = [:]
        for item in elements {
          let name = role(item)
          if name.hasPrefix("AX"), roles.count < 40 || roles[name] != nil {
            roles[name, default: 0] += 1
          }
        }
        return ["markers": markers, "roles": roles]
      }
      let observed = windows.contains {
        let markers = $0["markers"] as? [String] ?? []
        return markers.contains("launch-at-login") && markers.contains("notifications")
      }
      return ["observed": observed, "windows": windows,
        "visible_windows": min(pidWindows().count, 8),
        "web_area": windows.contains { ($0["roles"] as? [String: Int])?["AXWebArea"] != nil }]
    }
    func diagnosticDetail(_ firstMissing: String) -> [String: Any] {
      var controls: [[String: Any]] = []
      var seen: [AXUIElement] = []
      func record(_ item: AXUIElement, _ relation: String) {
        guard controls.count < 60, !seen.contains(where: { CFEqual($0, item) }) else { return }
        seen.append(item)
        var attributes: [String: Any] = [:]
        for name in ["AXValue", "AXSelected", "AXEnabled", "AXFocused"] {
          attributes[name] = languageDiagnosticValue(attr(item, name))
        }
        controls.append(["role": role(item), "relation": relation,
          "labels": Array(visibleStrings(item).prefix(8)).map { languageDiagnosticValue($0) },
          "attributes": attributes])
      }
      // Do not reuse the reader's role filter: the failed assumption may be that role.
      let candidates = allElements().filter { item in
        visibleStrings(item).contains { diagnosticLanguageLabels.contains($0.lowercased()) }
      }
      for item in candidates.prefix(20) {
        record(item, "language-label")
        for child in children(item).prefix(8) { record(child, "child") }
        if let raw = attr(item, kAXParentAttribute as String), CFGetTypeID(raw) == AXUIElementGetTypeID() {
          let parent = raw as! AXUIElement
          record(parent, "parent")
          for sibling in children(parent).prefix(8) { record(sibling, "child") }
        }
      }
      return ["first_missing": firstMissing, "controls": controls, "settings_surface": settingsSurface()]
    }
    if op == "navigate_settings" {
      let deadline = navigationNow() + timeout
      func remaining() -> Double { max(0, deadline - navigationNow()) }
      var recovery: [[String: Any]] = []
      func counts(_ surface: [String: Any]) -> [String: Int] {
        let windows = surface["windows"] as? [[String: Any]] ?? []
        return ["web_areas": windows.reduce(0) { $0 + (($1["roles"] as? [String: Int])?["AXWebArea"] ?? 0) },
          "markers": windows.reduce(0) { $0 + ($1["markers"] as? [String] ?? []).count }]
      }
      var navigation: [String: Any] = ["entry_ready": false, "frontmost": NSNull(),
        "event_access": NSNull(), "shortcut_posted": false]
      let beforeActivation = settingsSurface()
      var activation: [String: Any] = [:]
      var entry: [String: Any] = [:]
      var menu: [String: Any] = [:]
      var postMenu: [String: Any] = [:]
      func result(_ missing: String) -> (Bool, [String: Any]) {
        var detail = diagnosticDetail(missing)
        detail["activation"] = activation
        detail["before_activation"] = beforeActivation
        detail["navigation"] = navigation
        detail["entry_surface"] = entry
        detail["settings_menu"] = menu
        detail["ax_recovery"] = recovery
        detail["post_menu_surface"] = postMenu
        // A blank AX tree does not identify the visible surface. Export only
        // known marker IDs from one OCR observation, never arbitrary screen text.
        if missing == "entry-surface" || missing == "settings-surface" {
          detail["visual_markers"] = settingsMarkers(ocr().map { $0.text })
          detail["visual_capture"] = lastOCRObservations
        }
        return (missing == "none", ["source": "ax", "language_diagnostics": detail])
      }
      activation = openTestedEntry(remaining())
      guard activation["completed"] as? Bool == true,
            activation["error"] as? Bool == false else { return result("entry-open") }
      guard activation["same_process"] as? Bool == true,
            activation["same_bundle"] as? Bool == true else { return result("entry-process") }
      let frontmost = activate()
      navigation["frontmost"] = frontmost
      guard frontmost else { return result("frontmost") }
      let visible = waitFor(remaining()) {
        enableAccessibility()
        entry = settingsSurface()
        return !pidWindows().isEmpty
      }
      let ready = entrySurfaceReady(entry["windows"] as? [[String: Any]] ?? [])
      entry["observed"] = ready
      navigation["entry_ready"] = ready
      guard visible else { return result("entry-window") }
      guard remaining() > 0 else { return result("settings-surface") }
      menu = openSettingsMenu()
      let menuStatus = menu["status"] as? String ?? "missing"
      guard menuStatus == "pressed" else { return result("settings-menu-" + menuStatus) }
      // Preserve the post-menu observation before attempting bounded Chromium AX recovery.
      var surface = settingsSurface()
      postMenu = surface
      for _ in 0..<3 {
        if surface["web_area"] as? Bool == true || surface["observed"] as? Bool == true { break }
        guard remaining() > 1.3, !pidWindows().isEmpty else { break }
        guard testedIdentityMatches() else { return result("recovery-identity") }
        let before = counts(surface)
        let off = setManualAccessibility(false)
        recoveryPause(min(0.3, remaining()))
        guard testedIdentityMatches() else {
          recovery.append(["before": before, "after": counts(settingsSurface()), "off_status": off])
          return result("recovery-identity")
        }
        // Always restore true, including when the off write failed.
        let on = setManualAccessibility(true)
        recoveryPause(min(1.0, remaining()))
        surface = settingsSurface()
        recovery.append(["before": before, "after": counts(surface), "off_status": off, "on_status": on])
        guard off == 0, on == 0 else { return result("recovery-write") }
      }
      let observed = remaining() > 0 && waitFor(remaining()) {
        return testedIdentityMatches() && !pidWindows().isEmpty && settingsSurface()["observed"] as? Bool == true
      }
      return result(observed ? "none" : "settings-surface")
    }
    if op == "verify_settings" {
      let observed = waitFor(timeout) {
        enableAccessibility()
        return !pidWindows().isEmpty && settingsSurface()["observed"] as? Bool == true
      }
      return (observed, ["source": "ax", "language_diagnostics":
        diagnosticDetail(observed ? "none" : "settings-surface")])
    }
    func selection() -> String? {
      let selected = languageControls().filter { _, item in
        [kAXValueAttribute, kAXSelectedAttribute].contains {
          (attr(item, $0 as String) as? NSNumber)?.boolValue == true
        }
      }
      return selected.count == 1 ? selected.keys.first : nil
    }
    guard waitFor(timeout, { selection() != nil }), let original = selection() else {
      let missing = find(["DE"], roles: toggleRoles).isEmpty ? "de-toggle"
        : (languageControls().isEmpty ? "three-sibling-controls" : "unique-selection")
      return (false, ["reason": "language-selection-unavailable", "language_diagnostics": diagnosticDetail(missing)])
    }
    var observed = original
    if op == "change_language" {
      let target = step["language"] as? String ?? (original == "de" ? "en" : "de")
      guard let control = languageControls()[target], press(control) != nil,
            waitFor(5, { selection() == target }) else {
        return (false, ["reason": "language-change-not-observed", "original": original, "target": target,
                       "language_diagnostics": diagnosticDetail("target-selection")])
      }
      observed = target
    }
    if let name = step["as"] as? String { captures[name] = observed }
    return (true, ["selection": observed, "language_diagnostics": diagnosticDetail("none")])
  case "toggle", "read_toggle":
    let roles = Set(list(step, "roles")).isEmpty ? toggleRoles : Set(list(step, "roles"))
    var targets: [AXUIElement] = []
    _ = waitFor(timeout) {
      targets = find(wanted, roles: roles, contains: step["contains"] as? Bool ?? true).filter { attr($0, kAXValueAttribute as String) is NSNumber }
      return !targets.isEmpty
    }
    guard let target = targets.first else { return (false, ["reason": "toggle-not-found", "visible": Array(allTexts().prefix(60))]) }
    let before = (attr(target, kAXValueAttribute as String) as? NSNumber)?.intValue ?? -1
    if let name = step["as"] as? String { captures[name] = before == 1 }
    if op == "read_toggle" { return (true, ["value": before == 1]) }
    let desired = step["state"] as? Bool ?? (before != 1)
    if (before == 1) == desired { return (true, ["value": desired, "changed": false]) }
    guard press(target) != nil else { return (false, ["reason": "press-failed"]) }
    let ok = waitFor(4) { ((attr(target, kAXValueAttribute as String) as? NSNumber)?.intValue ?? -1) == (desired ? 1 : 0) }
    return (ok, ["before": before == 1, "after": (attr(target, kAXValueAttribute as String) as? NSNumber)?.intValue ?? -1])
  case "key":
    return (key(step["key"] as? String ?? "", modifiers: list(step, "modifiers")), [:])
  case "type":
    _ = activate()
    typeText(step["text"] as? String ?? "")
    return (true, [:])
  case "screenshot":
    let name = step["name"] as? String ?? "capture.png"
    let output = capture(name, screen: step["screen"] as? Bool ?? false)
    return (output != nil || step["optional"] as? Bool == true, ["file": output?.lastPathComponent ?? NSNull()])
  case "texts":
    let texts = allTexts()
    if let name = step["as"] as? String { captures[name] = texts }
    return (true, ["count": texts.count])
  case "ocr_texts":
    let texts = ocr(screen: step["screen"] as? Bool ?? false).map { $0.text }
    if let name = step["as"] as? String { captures[name] = texts }
    return (true, ["count": texts.count])
  case "tray_open":
    let ok = openTray()
    let items = menuItems().map(describeMenuItem)
    if let name = step["as"] as? String { captures[name] = items }
    return (ok, ["extras": extrasItems().count, "items": items])
  case "tray_press":
    guard openTray() else { return (false, ["reason": "tray-unavailable", "extras": extrasItems().count]) }
    let item = menuItems().first { item in matches(attr(item, kAXTitleAttribute as String) as? String ?? "", wanted, contains: contains) }
    guard let item else { closeTray(); return (false, ["reason": "item-not-found", "items": menuItems().map(describeMenuItem)]) }
    let state = describeMenuItem(item)
    guard state["enabled"] as? Bool == true else { closeTray(); return (false, ["reason": "disabled", "item": state]) }
    let ok = AXUIElementPerformAction(item, kAXPressAction as CFString) == .success
    return (ok, ["item": state])
  case "tray_close":
    closeTray()
    return (true, [:])
  case "payment_notices":
    guard AXIsProcessTrusted(),
          let center = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.notificationcenterui").first else {
      return (false, ["reason": "notification-center-unavailable"])
    }
    let centerApp = AXUIElementCreateApplication(center.processIdentifier)
    // Keep only individual SubKit payment alerts. An unreadable center cannot establish a baseline.
    func paymentNotices() -> [String]? {
      guard let windows = attr(centerApp, kAXWindowsAttribute as String) as? [AXUIElement] else { return nil }
      func alerts(_ node: AXUIElement, _ depth: Int) -> [String] {
        guard depth < 15 else { return [] }
        let nested = children(node).flatMap { alerts($0, depth + 1) }
        if !nested.isEmpty { return nested }
        let description = attr(node, kAXRoleDescriptionAttribute as String) as? String ?? ""
        guard description.localizedCaseInsensitiveContains("notification"),
              !description.localizedCaseInsensitiveContains("center") else { return [] }
        let words = walk(node, limit: 60).flatMap(visibleStrings)
        guard words.contains(where: { ["subkit", "subkitdesktop"].contains(normalized($0)) }),
              words.contains(where: { normalized($0) == "approvepayment" }) else { return [] }
        return [words.joined(separator: " ")]
      }
      return windows.flatMap { alerts($0, 0) }
    }
    var notices = paymentNotices()
    if timeout > 0 && notices?.isEmpty == true {
      _ = waitFor(timeout) { notices = paymentNotices(); return notices?.isEmpty == false }
    }
    guard let observed = notices else { return (false, ["reason": "unreadable-notifications"]) }
    captures["notices"] = observed
    return (true, ["count": observed.count])
  case "copy_live_png":
    // Copy the displayed image through its own context menu. A window screenshot has different bytes.
    guard let image = find(wanted, roles: ["AXImage"], contains: false).first,
          AXUIElementPerformAction(image, kAXShowMenuAction as CFString) == .success else {
      return (false, ["reason": "image-menu-unavailable"])
    }
    let pasteboard = NSPasteboard.general
    let before = pasteboard.changeCount
    var copy: AXUIElement?
    guard waitFor(timeout, {
      copy = walk(app).first { role($0) == "AXMenuItem" && labels($0).contains("Copy Image") }
      return copy != nil
    }), let item = copy, AXUIElementPerformAction(item, kAXPressAction as CFString) == .success,
       waitFor(timeout, { pasteboard.changeCount != before }) else {
      return (false, ["reason": "copy-image-unavailable"])
    }
    let change = pasteboard.changeCount
    defer { if pasteboard.changeCount == change { pasteboard.clearContents() } }
    guard let bytes = pasteboard.data(forType: .png), bytes.count <= 16 * 1024 * 1024 else {
      return (false, ["reason": "original-png-unavailable"])
    }
    do {
      try bytes.write(to: evidence.appendingPathComponent("live.png"), options: .withoutOverwriting)
      return (true, ["source": "live-view-image"])
    } catch {
      return (false, ["reason": "private-capture-unavailable"])
    }
  case "clipboard_clear":
    NSPasteboard.general.clearContents()
    return (true, ["changeCount": NSPasteboard.general.changeCount])
  case "clipboard_read":
    var text = ""
    _ = waitFor(timeout) {
      text = NSPasteboard.general.string(forType: .string) ?? ""
      return !text.isEmpty
    }
    if let name = step["as"] as? String { captures[name] = text }
    return (!text.isEmpty || step["allow_empty"] as? Bool == true, ["length": text.count])
  case "window_count":
    let count = pidWindows().count
    if let name = step["as"] as? String { captures[name] = count }
    if let expected = step["equals"] as? Int { return (count == expected, ["count": count]) }
    return (true, ["count": count])
  case "wait_windows":
    let expected = step["equals"] as? Int ?? 1
    let ok = waitFor(timeout) { pidWindows().count == expected }
    return (ok, ["count": pidWindows().count])
  case "close_window":
    let buttons = appWindows().compactMap { attr($0, kAXCloseButtonAttribute as String) }
      .filter { CFGetTypeID($0) == AXUIElementGetTypeID() }.map { $0 as! AXUIElement }
    guard let button = buttons.first else { return (key("w", modifiers: ["cmd"]), ["method": "cmd-w"]) }
    return (AXUIElementPerformAction(button, kAXPressAction as CFString) == .success, ["method": "ax-close"])
  case "choose_path":
    // Drive the native open panel without guessing: open "Go to folder", set the
    // full path through AX and confirm only after verifying what the panel holds:
    // mode "folder" (default) -> the panel shows that folder as its current folder;
    // mode "file" -> the named item is the panel's selection.
    let confirmLabels = list(step, "confirm")
    let target = URL(fileURLWithPath: step["path"] as? String ?? "")
    let parent = target.deletingLastPathComponent().path
    let name = target.lastPathComponent
    var info: [String: Any] = ["parent": parent, "name": name]
    guard waitFor(timeout, { !find(confirmLabels, roles: ["AXButton"]).isEmpty }) else {
      return (false, ["reason": "panel-not-found", "visible": Array(allTexts().prefix(60))])
    }
    RunLoop.current.run(until: Date().addingTimeInterval(0.6))
    var goField: AXUIElement? = nil
    let systemWide = AXUIElementCreateSystemWide()
    func focusedField() -> AXUIElement? {
      for source in [systemWide, app] {
        if let raw = attr(source, kAXFocusedUIElementAttribute as String), CFGetTypeID(raw) == AXUIElementGetTypeID() {
          let element = raw as! AXUIElement
          if fieldRoles.contains(role(element)) { return element }
        }
      }
      return nil
    }
    // The panel's own file list or search field may hold focus first; remember it to detect the Go to field.
    let before = focusedField()
    for trigger in [("g", ["cmd", "shift"]), ("g", ["cmd", "shift"])] where goField == nil {
      _ = activate()
      _ = key(trigger.0, modifiers: trigger.1)
      _ = waitFor(3) {
        if let field = focusedField(), before == nil || !CFEqual(field, before!) { goField = field }
        return goField != nil
      }
    }
    if goField == nil {
      // "/" opens the same Go to field in macOS open panels.
      typeText("/")
      _ = waitFor(3) {
        if let field = focusedField() { goField = field }
        return goField != nil
      }
      if goField != nil { info["trigger"] = "slash" }
    }
    if goField == nil {
      info["panel"] = allElements().filter { !["AXWebArea", "AXGroup", "AXStaticText"].contains(role($0)) }
        .prefix(60).map { "\(role($0)) \(labels($0).first ?? "") \((attr($0, kAXIdentifierAttribute as String) as? String) ?? "")" }
    }
    guard let goField else { return (false, info.merging(["reason": "go-to-sheet-not-found"]) { $1 }) }
    let fullPath = target.path
    let mode = step["mode"] as? String ?? "folder"
    _ = AXUIElementSetAttributeValue(goField, kAXFocusedAttribute as CFString, kCFBooleanTrue)
    if AXUIElementSetAttributeValue(goField, kAXValueAttribute as CFString, fullPath as CFString) != .success
        || stringValue(goField) != fullPath {
      _ = key("a", modifiers: ["cmd"])
      typeText(fullPath)
    }
    info["goValue"] = stringValue(goField) ?? NSNull()
    _ = key("return", modifiers: [])
    RunLoop.current.run(until: Date().addingTimeInterval(1.0))
    let short = name.replacingOccurrences(of: ".app", with: "")
    func panelRoots() -> [AXUIElement] {
      var roots: [AXUIElement] = []
      for window in appWindows() {
        roots += children(window).filter { role($0) == "AXSheet" }
        if (attr(window, kAXSubroleAttribute as String) as? String) == "AXDialog" { roots.append(window) }
      }
      return roots
    }
    func panelElements() -> [AXUIElement] { panelRoots().flatMap { walk($0, limit: 5000, depth: 40) } }
    func currentFolderShown() -> Bool {
      panelElements().contains { element in
        role(element) == "AXPopUpButton" && ([stringValue(element)] + labels(element).map { Optional($0) })
          .compactMap { $0 }.contains(name)
      }
    }
    func selectedNames() -> [String] {
      panelElements().filter { (attr($0, kAXSelectedAttribute as String) as? Bool) == true }
        .flatMap { walk($0, limit: 20, depth: 4).flatMap(visibleStrings) }
    }
    var verified = false
    if mode == "folder" {
      verified = waitFor(5) { currentFolderShown() }
      info["verification"] = verified ? "current-folder-popup" : "none"
    } else {
      verified = waitFor(5) { selectedNames().contains { $0 == name || $0 == short } }
      info["verification"] = verified ? "selected-item" : "none"
    }
    info["selected"] = Array(selectedNames().prefix(8))
    info["popups"] = panelElements().filter { role($0) == "AXPopUpButton" }.prefix(4).map { stringValue($0) ?? labels($0).first ?? "" }
    guard verified else {
      // Never confirm an unverified panel state: it would return a different folder or file.
      _ = capture("picker-unverified.png")
      return (false, info.merging(["reason": "selection-not-verified"]) { $1 })
    }
    _ = capture("picker-before-confirm.png")
    guard let confirm = find(confirmLabels, roles: ["AXButton"]).first(where: isEnabled) else {
      return (false, info.merging(["reason": "confirm-disabled"]) { $1 })
    }
    info["confirmed"] = press(confirm) ?? NSNull()
    return (true, info)
  case "matching_processes":
    guard let command = step["command"] as? String, let name = step["as"] as? String else {
      return (false, ["reason": "missing process command or capture name"])
    }
    let ps = Process()
    ps.executableURL = URL(fileURLWithPath: "/bin/ps")
    ps.arguments = ["-axww", "-o", "pid=", "-o", "command="]
    let pipe = Pipe()
    ps.standardOutput = pipe
    do { try ps.run() } catch { return (false, ["reason": "could not read process list"]) }
    let data = pipe.fileHandleForReading.readDataToEndOfFile()
    ps.waitUntilExit()
    guard ps.terminationStatus == 0, let output = String(data: data, encoding: .utf8) else {
      return (false, ["reason": "process list unavailable"])
    }
    let pids: [Int] = output.split(separator: "\n").compactMap { row in
      let fields = row.trimmingCharacters(in: .whitespaces).split(maxSplits: 1, whereSeparator: { $0.isWhitespace })
      guard fields.count == 2, fields[1] == command else { return nil }
      return Int(fields[0])
    }
    captures[name] = pids
    return (true, ["pids": pids])
  case "mark":
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    let stamp = formatter.string(from: Date())
    if let name = step["as"] as? String { captures[name] = stamp }
    return (true, ["at": stamp])
  case "probe_alive":
    let alive = !(NSRunningApplication(processIdentifier: pid)?.isTerminated ?? true) && kill(pid, 0) == 0
    captures["alive"] = alive
    return (alive, ["alive": alive])
  case "probe_text":
    let found = waitForContent(timeout) { allTexts().contains { matches($0, wanted, contains: contains) } }
    if let name = step["as"] as? String { captures[name] = found }
    return (true, ["found": found])
  case "wait_exit":
    let ok = waitFor(timeout) { NSRunningApplication(processIdentifier: pid)?.isTerminated ?? true }
    return (ok, ["terminated": ok])
  default:
    return (false, ["reason": "unknown-op", "op": op])
  }
}

// MARK: stdio transcript privacy

// Keep machine outcomes and the exact synthetic proof; never persist general AX dumps.
func stdioTranscript(_ payload: [String: Any], command: String) -> [String: Any] {
  var safe = payload
  func row(_ value: [String: Any]) -> [String: Any] {
    var result = value.filter { ["index", "op", "ok", "assert", "seconds"].contains($0.key) }
    let op = value["op"] as? String ?? ""
    if ["stdio_ax_observation", "stdio_tool_details"].contains(op) {
      result["detail"] = value["detail"]
    }
    return result
  }
  safe["steps"] = (payload["steps"] as? [[String: Any]] ?? []).map(row)
  if let failed = payload["failed_step"] as? [String: Any] { safe["failed_step"] = row(failed) }
  safe.removeValue(forKey: "harness_actions")
  let raw = payload["captures"] as? [String: Any] ?? [:]
  var captured = raw.filter { ["before_pids", "allow_click", "save_at", "stdio_ax_observation"].contains($0.key) }
  captured["tool_screen"] = stdioLabels(raw["tool_screen"] as? [String] ?? [])
  captured["dialog"] = (raw["dialog"] as? [String] ?? []).filter { !command.isEmpty && $0 == command }
  captured["save_screen"] = (raw["save_screen"] as? [String] ?? []).contains { $0.contains("Not saved") } ? ["Not saved"] : []
  safe["captures"] = captured
  return safe
}

// MARK: transcript output
func writeTranscript(_ status: String, failed: [String: Any]?) {
  var payload: [String: Any] = [
    "schema_version": 1, "pid": Int(pid), "status": status, "steps": steps, "captures": captures,
    "started": ISO8601DateFormatter().string(from: started), "finished": ISO8601DateFormatter().string(from: Date()),
    "accessibility_trusted": AXIsProcessTrusted(),
  ]
  if let failed { payload["failed_step"] = failed }
  if !harnessActions.isEmpty { payload["harness_actions"] = harnessActions }
  let output = stdioPrivateEvidence ? stdioTranscript(payload, command: stdioExpectedCommand) : payload
  let data = try! JSONSerialization.data(withJSONObject: output, options: [.prettyPrinted, .sortedKeys])
  try! data.write(to: transcriptURL)
}

guard AXIsProcessTrusted() else {
  writeTranscript("blocked", failed: ["reason": "accessibility-untrusted"])
  exit(0)
}
guard let data = try? Data(contentsOf: scriptURL),
      let script = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
  writeTranscript("harness_error", failed: ["reason": "invalid-script"])
  exit(3)
}
if stdioPrivateEvidence {
  stdioExpectedCommand = script.first { ($0["assert"] as? Bool == true) && ($0["contains"] as? Bool == false) }
    .flatMap { ($0["any"] as? [String])?.first } ?? ""
}
var outcome = "completed"
var failedStep: [String: Any]? = nil
for (index, step) in script.enumerated() {
  if index > 0 { dismissUpdateAlertIfShown(force: true) }  // step 0 attaches to the process
  let begin = Date()
  let (ok, detail) = execute(step)
  // Once the scoped disclosure is open, a missing exact name is a failed
  // assertion. Targeting or opening failures remain harness failures.
  let isAssertion = (step["assert"] as? Bool ?? false) ||
    ((step["op"] as? String == "stdio_tool_details") && (detail["disclosure_open"] as? Bool == true))
  var row: [String: Any] = ["index": index, "op": step["op"] as? String ?? "", "ok": ok, "detail": detail,
                            "assert": isAssertion,
                            "seconds": (Date().timeIntervalSince(begin) * 100).rounded() / 100]
  if let label = step["label"] as? String { row["label"] = label }
  steps.append(row)
  writeTranscript("running", failed: nil)
  if !ok && !(step["optional"] as? Bool ?? false) {
    outcome = isAssertion ? "assertion_failed" : "step_failed"
    failedStep = row
    // Accessibility dump of what the driver saw at the failing step (harness-vs-product diagnosis).
    if !stdioPrivateEvidence { failedStep?["ax_texts"] = Array(allTexts().prefix(200)) }
    _ = capture("failure-\(index).png")
    break
  }
}
writeTranscript(outcome, failed: failedStep)
