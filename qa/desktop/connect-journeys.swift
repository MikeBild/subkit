import AppKit
import ApplicationServices
import Foundation
import Vision

if CommandLine.arguments.count == 3 && CommandLine.arguments[1] == "--check-normalization" {
  struct Fixture: Decodable { let observed: String; let expected: String; let matches: Bool }
  let data = try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[2]))
  let fixtures = try JSONDecoder().decode([Fixture].self, from: data)
  guard !fixtures.isEmpty, fixtures.allSatisfy({
    (normalized($0.observed) == normalized($0.expected)) == $0.matches
  }) else { fatalError("Native label normalization regression") }
  print("Native label normalization: \(fixtures.count) fixtures passed")
  exit(0)
}

guard (3...4).contains(CommandLine.arguments.count),
      let processID = Int32(CommandLine.arguments[1]), processID > 0 else { exit(2) }
let pid = pid_t(processID)
let directory = URL(fileURLWithPath: CommandLine.arguments[2])
let app = AXUIElementCreateApplication(pid)

func value(_ element: AXUIElement, _ attribute: String) -> AnyObject? {
  var result: CFTypeRef?
  guard AXUIElementCopyAttributeValue(element, attribute as CFString, &result) == .success else { return nil }
  return result
}
func descendants(_ root: AXUIElement) -> [AXUIElement] {
  var pending = [(root, 0)]
  var result: [AXUIElement] = []
  while let (element, depth) = pending.popLast(), result.count < 200 {
    result.append(element)
    if depth < 16 {
      let children = value(element, kAXChildrenAttribute as String) as? [AXUIElement] ?? []
      pending.append(contentsOf: children.prefix(50).reversed().map { ($0, depth + 1) })
    }
  }
  return result
}

func labels(_ element: AXUIElement) -> [String] {
  [kAXTitleAttribute, kAXDescriptionAttribute, kAXHelpAttribute]
    .compactMap { value(element, $0 as String) as? String }
}

func window() -> (Int, CGRect)? {
  let entries = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                           kCGNullWindowID) as? [[String: Any]] ?? []
  for item in entries where item[kCGWindowOwnerPID as String] as? Int == Int(pid)
      && item[kCGWindowLayer as String] as? Int == 0 {
    guard let bounds = item[kCGWindowBounds as String] as? NSDictionary,
          let frame = CGRect(dictionaryRepresentation: bounds), frame.width > 300, frame.height > 300,
          let id = item[kCGWindowNumber as String] as? Int else { continue }
    return (id, frame)
  }
  return nil
}

func screenshot(_ name: String) -> (image: URL, id: Int, frame: CGRect)? {
  guard let (id, frame) = window() else { return nil }
  let output = directory.appendingPathComponent(name)
  let process = Process()
  process.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
  process.arguments = ["-x", "-o", "-l", String(id), output.path]
  do { try process.run() } catch { return nil }
  process.waitUntilExit()
  guard process.terminationStatus == 0 else { return nil }
  return (output, id, frame)
}

func normalized(_ text: String) -> String {
  text.precomposedStringWithCanonicalMapping.lowercased().filter { $0.isLetter || $0.isNumber }
}

struct VisibleText {
  let label: String
  let point: CGPoint
  let windowID: Int
  let frame: CGRect
}

func recognize(_ capture: (image: URL, id: Int, frame: CGRect)) -> (status: String, hits: [VisibleText]) {
  let request = VNRecognizeTextRequest()
  request.recognitionLevel = .accurate
  request.recognitionLanguages = ["en-US", "de-DE"]
  do { try VNImageRequestHandler(url: capture.image).perform([request]) } catch { return ("recognitionFailed", []) }
  let hits: [VisibleText] = (request.results ?? []).compactMap { hit in
    guard let candidate = hit.topCandidates(1).first else { return nil }
    // Vision returns normalized image coordinates from the bottom left.
    // Quartz uses global points from the top left, independent of image pixel scale.
    let frame = capture.frame
    let point = CGPoint(x: frame.minX + frame.width * hit.boundingBox.midX,
                        y: frame.minY + frame.height * (1 - hit.boundingBox.midY))
    guard frame.contains(point) else { return nil }
    return VisibleText(label: candidate.string, point: point, windowID: capture.id, frame: frame)
  }
  return (hits.isEmpty ? "noText" : "recognized", hits)
}

func recognize() -> [VisibleText] {
  let name = ".qa-ocr-" + UUID().uuidString + ".png"
  guard let capture = screenshot(name) else { return [] }
  defer { try? FileManager.default.removeItem(at: capture.image) }
  return recognize(capture).hits
}

func windowGuards(_ hit: VisibleText) -> (diagnostic: [String: Any], blockers: [String]) {
  let foreground = NSWorkspace.shared.frontmostApplication?.processIdentifier
  let target = NSRunningApplication(processIdentifier: pid)
  let targetRunning = target?.isTerminated == false
  let current = window()
  let windowMatches = current?.0 == hit.windowID
  let geometryMatches = current?.1 == hit.frame
  let inside = current?.1.contains(hit.point) == true
  let permission = CGPreflightPostEventAccess()
  let diagnostic: [String: Any] = [
    "targetPID": Int(pid), "targetRunning": targetRunning,
    "targetBundleID": target?.bundleIdentifier as Any? ?? NSNull(),
    "frontmostPID": foreground.map { Int($0) } as Any? ?? NSNull(),
    "frontmostMatches": foreground == pid, "capturedWindowID": hit.windowID,
    "currentWindowID": current.map { $0.0 } as Any? ?? NSNull(),
    "windowIDMatches": windowMatches, "geometryMatches": geometryMatches, "pointInsideWindow": inside,
    "capturedGeometry": [hit.frame.minX, hit.frame.minY, hit.frame.width, hit.frame.height].map { Double($0) },
    "currentGeometry": current.map { [$0.1.minX, $0.1.minY, $0.1.width, $0.1.height].map { Double($0) } } as Any? ?? NSNull(),
    "eventPostingAllowed": permission,
  ]
  var blockers: [String] = []
  if !targetRunning { blockers.append("targetPIDUnavailable") }
  if foreground != pid { blockers.append("unexpectedFrontmostPID") }
  if current == nil { blockers.append("targetWindowUnavailable") }
  else {
    if !windowMatches { blockers.append("windowIDChanged") }
    if !geometryMatches { blockers.append("windowGeometryChanged") }
    if !inside { blockers.append("pointOutsideTargetWindow") }
  }
  if !permission { blockers.append("eventPostingDenied") }
  return (diagnostic, blockers)
}

func clickVisible(_ hit: VisibleText) -> (posted: Bool, diagnostic: [String: Any]) {
  var (diagnostic, blockers) = windowGuards(hit)
  let entries = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                          kCGNullWindowID) as? [[String: Any]] ?? []
  let topWindow = entries.first {
    guard ($0[kCGWindowAlpha as String] as? Double ?? 1) > 0,
          let bounds = $0[kCGWindowBounds as String] as? NSDictionary,
          let rect = CGRect(dictionaryRepresentation: bounds) else { return false }
    return rect.contains(hit.point)
  }
  let topID = topWindow?[kCGWindowNumber as String] as? Int
  let owner = topWindow?[kCGWindowOwnerPID as String] as? Int
  diagnostic["topmostWindowID"] = topID as Any? ?? NSNull()
  diagnostic["topmostWindowPID"] = owner as Any? ?? NSNull()
  if topWindow == nil { blockers.append("topmostWindowUnavailable") }
  else {
    if topID != hit.windowID { blockers.append("topmostWindowIDMismatch") }
    if owner != Int(pid) { blockers.append("topmostWindowOwnerMismatch") }
  }
  diagnostic["blockers"] = blockers
  guard blockers.isEmpty else { return (false, diagnostic) }
  guard let down = CGEvent(mouseEventSource: nil, mouseType: .leftMouseDown,
                           mouseCursorPosition: hit.point, mouseButton: .left),
        let up = CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp,
                         mouseCursorPosition: hit.point, mouseButton: .left) else {
    diagnostic["blockers"] = ["mouseEventCreationFailed"]
    return (false, diagnostic)
  }
  down.post(tap: .cghidEventTap)
  up.post(tap: .cghidEventTap)
  return (true, diagnostic)
}

func click(_ point: CGPoint) {
  for type in [CGEventType.leftMouseDown, .leftMouseUp] {
    CGEvent(mouseEventSource: nil, mouseType: type,
            mouseCursorPosition: point, mouseButton: .left)?.postToPid(pid)
  }
}

func sendKey(_ key: CGKeyCode, flags: CGEventFlags = []) {
  for down in [true, false] {
    let event = CGEvent(keyboardEventSource: nil, virtualKey: key, keyDown: down)
    event?.flags = flags
    event?.postToPid(pid)
  }
}

func setPublicAccessibility(_ attribute: String) -> String {
  var writable = DarwinBoolean(false)
  let probe = AXUIElementIsAttributeSettable(app, attribute as CFString, &writable)
  guard probe == .success, writable.boolValue else { return "unavailable (\(probe.rawValue))" }
  let result = AXUIElementSetAttributeValue(app, attribute as CFString, kCFBooleanTrue)
  return result == .success ? "enabled" : "refused (\(result.rawValue))"
}
var cases: [[String: Any]] = []
func record(_ id: String, _ title: String, _ action: String, _ expected: String, _ actual: [String: Any], _ status: String, _ screenshot: String? = nil) {
  var evidence: [String] = []
  if let screenshot { evidence.append(screenshot) }
  cases.append(["id": id, "title": title, "action": action, "expected": expected, "actual": actual, "status": status, "evidence": evidence])
}

let invitation = CommandLine.arguments.last == "invite"
let localWorkspace = CommandLine.arguments.last == "local-workspace"
let filename = localWorkspace ? "local-workspace-onboarding.json" : invitation ? "invite-journeys.json" : "connect-journeys.json"
let caseID = localWorkspace ? "desktop-local-workspace-onboarding" : invitation ? "desktop-invalid-invitation" : "desktop-invalid-recovery"
let title = localWorkspace ? "Create a disposable workspace on this Mac" : invitation ? "Correct an incomplete invitation" : "Recover from an unreachable server"
let expected = localWorkspace ? "The native local workspace opens without an AI provider." : invitation
  ? "Desktop explains that the invitation is incomplete and accepts replacement text."
  : "Desktop reports that the server is unreachable and accepts a corrected address."
let welcomeLabels = ["Welcome to SubKit Desktop", "Willkommen bei SubKit Desktop"]
let initialButtons = localWorkspace
  ? ["Create a new workspace", "Neuen Arbeitsbereich anlegen"]
  : invitation ? ["Use an invitation link", "Einladungslink verwenden"] : ["Get started", "Loslegen"]
let submitButtons = invitation ? ["Open invitation", "Einladung öffnen"] : ["Check connection", "Verbindung prüfen"]
let errors = invitation
  ? ["This isn’t a complete invitation link. Copy the whole link from the invitation email.",
     "Das ist kein vollständiger Einladungslink. Kopiere den ganzen Link aus der Einladungs-Mail."]
  : ["Server not reachable", "Server nicht erreichbar"]
let fieldIDs = localWorkspace ? ["local-name"] : invitation ? ["invitation-link", "welcome-invite-link"] : ["server-url", "connect-address"]
let fieldLabels = localWorkspace ? ["Your name", "Dein Name"] : invitation ? ["Invitation link", "Einladungslink"] : ["Server address", "Serveradresse"]
let localChoice = ["Only on this Mac", "Nur auf diesem Mac"]
let localNext = ["Next", "Weiter"]
let localSkip = ["Set up later", "Später einrichten"]
let localDone = ["Done", "Fertig"]
let localProgress = ["Data folder", "Datenordner", "AI access", "KI-Zugang", "Local workspace is starting",
                     "Lokaler Arbeitsbereich startet", "Local workspace doesn’t start", "Start failed",
                     "The database doesn’t start", "The engine doesn’t start", "Folder not suitable",
                     "Overview", "Übersicht", "Workflows", "Settings", "Einstellungen"]
let publicLabels = initialButtons + submitButtons + fieldLabels + errors + welcomeLabels + localChoice
  + localNext + localSkip + localDone + localProgress + [
  "Create a new workspace",
  "Report a problem", "Problem melden"
]

func waitUntil(attempts: Int = 36, _ condition: () -> Bool) -> Bool {
  for _ in 0..<attempts {
    if condition() { return true }
    Thread.sleep(forTimeInterval: 0.25)
  }
  return false
}

func button(_ names: [String]) -> AXUIElement? {
  let allowed = Set(names.map(normalized))
  return descendants(app).first { element in
    let role = value(element, kAXRoleAttribute as String) as? String ?? ""
    let localChoiceCheckbox = localWorkspace && names == localChoice && role == "AXCheckBox"
    return (["AXButton", "AXRadioButton"].contains(role) || localChoiceCheckbox)
      && labels(element).contains { allowed.contains(normalized($0)) }
  }
}

func press(_ names: [String]) -> String? {
  if let element = button(names),
     AXUIElementPerformAction(element, kAXPressAction as CFString) == .success { return "ax" }
  let allowed = Set(names.map(normalized))
  let matches = recognize().filter { allowed.contains(normalized($0.label)) }
  guard matches.count == 1, let hit = matches.first, clickVisible(hit).posted else { return nil }
  return "window-ocr"
}

func field() -> AXUIElement? {
  let fields = descendants(app).filter {
    ["AXTextField", "AXTextArea"].contains(value($0, kAXRoleAttribute as String) as? String ?? "")
  }
  let named = fields.filter { element in
    let identifier = value(element, kAXIdentifierAttribute as String) as? String ?? ""
    return fieldIDs.contains(identifier)
      || labels(element).contains { label in fieldLabels.contains { normalized($0) == normalized(label) } }
  }
  if named.count == 1 { return named.first }
  return !localWorkspace && fields.count == 1 ? fields.first : nil
}

func edit(_ input: AXUIElement, to text: String) -> Bool {
  let focused = AXUIElementSetAttributeValue(input, kAXFocusedAttribute as CFString, kCFBooleanTrue)
  if focused != .success {
    var position: CFTypeRef?
    var size: CFTypeRef?
    guard AXUIElementCopyAttributeValue(input, kAXPositionAttribute as CFString, &position) == .success,
          AXUIElementCopyAttributeValue(input, kAXSizeAttribute as CFString, &size) == .success,
          let position, let size, CFGetTypeID(position) == AXValueGetTypeID(),
          CFGetTypeID(size) == AXValueGetTypeID() else { return false }
    var point = CGPoint.zero
    var extent = CGSize.zero
    guard AXValueGetValue(position as! AXValue, .cgPoint, &point),
          AXValueGetValue(size as! AXValue, .cgSize, &extent),
          let (_, frame) = window() else { return false }
    let center = CGPoint(x: point.x + extent.width / 2, y: point.y + extent.height / 2)
    guard frame.contains(center) else { return false }
    click(center)
  }
  guard waitUntil(attempts: 8, {
    value(input, kAXFocusedAttribute as String) as? Bool == true
  }) else { return false }
  // A prefilled field (the server address has a default) must be replaced, not
  // appended to. Command-A posted to the process does not reach Electron's Edit
  // menu reliably, so select the existing text through AX first.
  let existing = (value(input, kAXValueAttribute as String) as? String) ?? ""
  var range = CFRange(location: 0, length: (existing as NSString).length)
  if range.length > 0, let selection = AXValueCreate(.cfRange, &range) {
    _ = AXUIElementSetAttributeValue(input, kAXSelectedTextRangeAttribute as CFString, selection)
  } else {
    sendKey(0, flags: [.maskCommand])
  }
  var characters = Array(text.utf16)
  for down in [true, false] {
    let event = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: down)
    event?.keyboardSetUnicodeString(stringLength: characters.count, unicodeString: &characters)
    event?.postToPid(pid)
  }
  return waitUntil(attempts: 12) {
    guard let current = field() else { return false }
    return value(current, kAXValueAttribute as String) as? String == text
  }
}

func hasAXError() -> Bool {
  let needles = errors.map(normalized)
  return descendants(app).contains { element in
    let role = value(element, kAXRoleAttribute as String) as? String ?? ""
    var observed = labels(element)
    if role == "AXStaticText", let text = value(element, kAXValueAttribute as String) as? String {
      observed.append(text)
    }
    return observed.contains { text in needles.contains { normalized(text).contains($0) } }
  }
}

let casePrefix = caseID
var captures: [String] = []
var accessibility: [String: String] = [:]
func formOpened() -> Bool {
  if localWorkspace { return button(localChoice) != nil || recognize().contains { hit in localChoice.contains { normalized($0) == normalized(hit.label) } } }
  return field() != nil && button(submitButtons) != nil
}

func keyboardWelcome(_ hit: VisibleText) -> (posted: Bool, diagnostic: [String: Any]) {
  let allowed = Set(initialButtons.map(normalized))
  let system = AXUIElementCreateSystemWide()
  _ = AXUIElementSetMessagingTimeout(system, 0.25)
  var trace: [[String: Any]] = []
  for attempt in 0...10 {
    if formOpened() { return (false, ["result": "formAlreadyOpen", "focusTrace": trace]) }
    let (guards, blockers) = windowGuards(hit)
    if !blockers.isEmpty {
      return (false, ["result": "windowGuardsFailed", "blockers": blockers, "windowGuards": guards, "focusTrace": trace])
    }
    var raw: CFTypeRef?
    let status = AXUIElementCopyAttributeValue(system, kAXFocusedUIElementAttribute as CFString, &raw)
    guard status == .success, let raw, CFGetTypeID(raw) == AXUIElementGetTypeID() else {
      return (false, ["result": "focusedElementUnavailable", "axStatus": status.rawValue, "focusTrace": trace])
    }
    let focused = raw as! AXUIElement
    var owner: pid_t = 0
    let ownerStatus = AXUIElementGetPid(focused, &owner)
    guard ownerStatus == .success, owner == pid else {
      return (false, ["result": "focusedElementOwnerMismatch", "focusedPID": Int(owner),
                      "axStatus": ownerStatus.rawValue, "focusTrace": trace])
    }
    guard let focusWindow = value(focused, kAXWindowAttribute as String),
          let appWindow = value(app, kAXFocusedWindowAttribute as String),
          CFEqual(focusWindow, appWindow) else {
      return (false, ["result": "focusedWindowUnavailableOrDifferent", "focusTrace": trace])
    }
    let role = value(focused, kAXRoleAttribute as String) as? String
    let expectedFocus = role == "AXButton" && labels(focused).contains { allowed.contains(normalized($0)) }
    trace.append(["step": attempt, "focusedPID": Int(owner), "buttonFocused": role == "AXButton",
                  "expectedControlFocused": expectedFocus])
    if expectedFocus {
      let candidates = descendants(app).filter { element in
        value(element, kAXRoleAttribute as String) as? String == "AXButton"
          && labels(element).contains { allowed.contains(normalized($0)) }
      }
      guard candidates.count == 1, let candidate = candidates.first, CFEqual(candidate, focused),
            value(focused, kAXEnabledAttribute as String) as? Bool == true else {
        return (false, ["result": "ambiguousOrDisabledFocusedControl", "candidateCount": candidates.count, "focusTrace": trace])
      }
    }
    if !expectedFocus && attempt == 10 { break }

    // Recheck focus and foreground immediately before posting either Tab or Space.
    var latest: CFTypeRef?
    let freshStatus = AXUIElementCopyAttributeValue(system, kAXFocusedUIElementAttribute as CFString, &latest)
    let (freshGuards, freshBlockers) = windowGuards(hit)
    guard freshStatus == .success, let latest, CFEqual(focused, latest), freshBlockers.isEmpty else {
      return (false, ["result": "focusOrWindowChanged", "axStatus": freshStatus.rawValue,
                      "blockers": freshBlockers, "windowGuards": freshGuards, "focusTrace": trace])
    }
    let key: CGKeyCode = expectedFocus ? 49 : 48
    guard let down = CGEvent(keyboardEventSource: nil, virtualKey: key, keyDown: true),
          let up = CGEvent(keyboardEventSource: nil, virtualKey: key, keyDown: false) else {
      return (false, ["result": "keyboardEventCreationFailed", "focusTrace": trace])
    }
    down.post(tap: .cghidEventTap)
    up.post(tap: .cghidEventTap)
    if expectedFocus { return (true, ["result": "spacePosted", "focusTrace": trace]) }
    Thread.sleep(forTimeInterval: 0.25)
  }
  return (false, ["result": "expectedControlNotFocusedWithinTabLimit", "focusTrace": trace])
}

@discardableResult
func observe(_ stage: String, action: [String: Any] = [:]) -> [VisibleText] {
  let name = casePrefix + "-" + stage
  let capture = screenshot(name + ".png")
  if capture != nil { captures.append(name + ".png") }
  let allowed = Set(publicLabels.map(normalized))
  let ocr = capture.map { recognize($0) }
  let visible = ocr?.hits ?? []
  let visibleLabels = visible.map { $0.label }.filter { allowed.contains(normalized($0)) }
  let visual = Set(visibleLabels.map(normalized))
  let form: [String: Any] = [
    "welcomeVisible": welcomeLabels.contains { visual.contains(normalized($0)) },
    "formFieldAX": field() != nil,
    "formSubmitAX": button(submitButtons) != nil,
    "formLabelVisible": fieldLabels.contains { visual.contains(normalized($0)) },
    "formSubmitVisible": submitButtons.contains { visual.contains(normalized($0)) },
    "visibleKnownLabels": visibleLabels, "ocrStatus": ocr?.status ?? "captureUnavailable",
    "ocrTextCount": visible.count,
  ]
  let rows = descendants(app).compactMap { element -> [String: Any]? in
    guard let role = value(element, kAXRoleAttribute as String) as? String,
          role.hasPrefix("AX"), role.allSatisfy({ $0.isLetter || $0.isNumber }) else { return nil }
    var row: [String: Any] = ["role": String(role.prefix(40))]
    var observed = labels(element)
    if role == "AXStaticText", let text = value(element, kAXValueAttribute as String) as? String {
      observed.append(text)
    }
    row["knownLabels"] = observed.filter { allowed.contains(normalized($0)) }
    var writable = DarwinBoolean(false)
    row["valueWritable"] = AXUIElementIsAttributeSettable(element, kAXValueAttribute as CFString, &writable)
      == .success && writable.boolValue
    return row
  }
  let payload: [String: Any] = ["stage": stage, "accessibility": accessibility, "elements": rows,
                                "derived": form, "action": action]
  let axName = name + "-ax.json"
  if let data = try? JSONSerialization.data(withJSONObject: payload, options: [.prettyPrinted, .sortedKeys]),
     (try? data.write(to: directory.appendingPathComponent(axName), options: .atomic)) != nil {
    captures.append(axName)
  }
  return visible
}

func localSetup() -> (String, [String: Any]) {
  var observed: [String: Any] = [:]
  func stop(_ reason: String) -> (String, [String: Any]) {
    observed["reason"] = reason
    observe("blocked", action: observed)
    return ("inconclusive", observed)
  }
  func hasText(_ names: [String]) -> Bool {
    let allowed = Set(names.map(normalized))
    return descendants(app).contains { element in
      let strings = labels(element) + [value(element, kAXValueAttribute as String) as? String ?? ""]
      return strings.contains { allowed.contains(normalized($0)) }
    }
  }
  guard let choice = press(localChoice) else { return stop("Only on this Mac control unavailable") }
  observed["localChoiceActivation"] = choice
  guard waitUntil(attempts: 24, { hasText(["Data folder", "Datenordner"]) }) else {
    return stop("Only on this Mac did not reveal Data folder")
  }
  // The caller sets an empty user-data directory on a hosted VM. Keep the product's
  // suggested folder. The runner verifies engine state only inside that directory.
  guard let disposable = ProcessInfo.processInfo.environment["QA_NATIVE_DISPOSABLE_PROFILE"],
        hasText([disposable]) else {
    return stop("The suggested data folder did not verify as the disposable profile")
  }
  observed["dataFolderPage"] = true
  observed["disposableFolderVerified"] = true
  observe("data-folder", action: observed)
  guard press(localNext) != nil, waitUntil(attempts: 24, { field() != nil }), let input = field() else {
    return stop("Data folder did not advance to the Your name field")
  }
  let owner = "Synthetic Backup QA"
  let set = AXUIElementSetAttributeValue(input, kAXValueAttribute as CFString, owner as CFString)
  let verified = set == .success && waitUntil(attempts: 8) {
    field().flatMap { value($0, kAXValueAttribute as String) as? String } == owner
  }
  guard verified || edit(input, to: owner) else { return stop("Synthetic name did not verify in the native field") }
  observed["nameVerified"] = true
  guard press(localNext) != nil, waitUntil(attempts: 24, { button(localSkip) != nil }) else {
    return stop("Your name did not advance to AI access")
  }
  guard let skipped = press(localSkip) else { return stop("Set up later control unavailable") }
  observed["providerSkipped"] = skipped
  observe("setting-up", action: observed)
  // The shipped Done action dispatches LocalOpen. The resulting Cockpit is an
  // Electron window, not a promise that its remote web text is exposed through
  // the connection window's AX subtree. Require the native setup view to leave
  // its completed state instead of guessing from "Overview" or "Workflows".
  guard waitUntil(attempts: 180, { button(localDone) != nil }) else {
    return stop("Local setup did not expose the completed Done action within 45 seconds")
  }
  guard let doneActivation = press(localDone) else {
    return stop("Done was visible but could not be activated")
  }
  observed["doneActivation"] = doneActivation
  let transitioned = waitUntil(attempts: 80) { button(localDone) == nil }
  observed["doneNoLongerVisible"] = transitioned
  observe("after-done", action: observed)
  guard transitioned else {
    return stop("Done activation did not leave the completed local-setup view; Cockpit text is not used as a proxy")
  }
  return ("passed", observed)
}

func run() -> (String, [String: Any]) {
  guard AXIsProcessTrusted() else {
    return ("inconclusive", ["reason": "Accessibility unavailable", "targetPID": Int(pid),
                             "accessibilityTrusted": false, "eventPostingAllowed": CGPreflightPostEventAccess()])
  }
  _ = AXUIElementSetMessagingTimeout(app, 0.25)
  let target = NSRunningApplication(processIdentifier: pid)
  let activate = target?.activate(options: []) ?? false
  let activation: [String: Any] = [
    "targetPID": Int(pid), "applicationFound": target != nil, "activateReturned": activate,
    "frontmostPID": NSWorkspace.shared.frontmostApplication.map { Int($0.processIdentifier) } as Any? ?? NSNull(),
    "eventPostingAllowed": CGPreflightPostEventAccess(),
  ]
  guard waitUntil({ window() != nil }) else {
    observe("activation", action: activation)
    return ("inconclusive", ["reason": "No visible window for launched PID"])
  }
  for attribute in ["AXManualAccessibility", "AXEnhancedUserInterface"] {
    accessibility[attribute] = setPublicAccessibility(attribute)
  }
  _ = waitUntil(attempts: 12) { button(initialButtons) != nil }
  observe("before", action: activation)
  let axPress = button(initialButtons).map {
    AXUIElementPerformAction($0, kAXPressAction as CFString)
  }
  var formReady = waitUntil(attempts: 12) { formOpened() }
  let visibleAfterPress = observe("after-ax-press", action: [
    "axPressStatus": axPress.map { String($0.rawValue) } ?? "button unavailable",
    "formVerified": formReady,
  ])
  var startMethod = "ax"
  if !formReady {
    let visible = visibleAfterPress
    let labels = Set(initialButtons.map(normalized))
    let matches = visible.filter { labels.contains(normalized($0.label)) }
    let welcome = visible.contains { hit in welcomeLabels.contains { normalized($0) == normalized(hit.label) } }
    let submitVisible = visible.contains { hit in (submitButtons + (localWorkspace ? localChoice : [])).contains { normalized($0) == normalized(hit.label) } }
    let fieldVisible = visible.contains { hit in fieldLabels.contains { normalized($0) == normalized(hit.label) } }
    var action: [String: Any] = [
      "welcomeVerified": welcome, "matchingControls": matches.count,
      "formLabelVisible": fieldVisible, "formSubmitVisible": submitVisible,
    ]
    var ocrBlockers: [String] = []
    if !welcome { ocrBlockers.append("welcomeNotRecognized") }
    if submitVisible || fieldVisible { ocrBlockers.append("formCueRecognized") }
    if matches.count != 1 { ocrBlockers.append("controlMatchCountNotOne") }
    action["ocrBlockers"] = ocrBlockers
    if ocrBlockers.isEmpty, let hit = matches.first {
      action["windowRelativePoint"] = [Double(hit.point.x - hit.frame.minX), Double(hit.point.y - hit.frame.minY)]
      action["windowSizePoints"] = [Double(hit.frame.width), Double(hit.frame.height)]
      let clicked = clickVisible(hit)
      action["clickPosted"] = clicked.posted
      action["clickGuards"] = clicked.diagnostic
      if clicked.posted { startMethod = "window-ocr-click" }
    }
    formReady = waitUntil { formOpened() }
    if formReady && (action["clickPosted"] as? Bool) != true { startMethod = "ax-delayed" }
    action["formVerified"] = formReady
    let afterClick = observe("after-native-fallback", action: action)
    if !formReady {
      let controls = afterClick.filter { labels.contains(normalized($0.label)) }
      let visible = Set(afterClick.map { normalized($0.label) })
      let welcome = welcomeLabels.contains { visible.contains(normalized($0)) }
      let formCue = (fieldLabels + submitButtons + (localWorkspace ? localChoice : [])).contains { visible.contains(normalized($0)) }
      var keyboard: [String: Any] = [
        "welcomeVerified": welcome, "formCueVisible": formCue, "matchingControls": controls.count,
      ]
      if welcome, !formCue, controls.count == 1, let hit = controls.first {
        let result = keyboardWelcome(hit)
        keyboard["activationPosted"] = result.posted
        keyboard["diagnostics"] = result.diagnostic
        if result.posted { startMethod = "keyboard-tab-space" }
        formReady = waitUntil { formOpened() }
      }
      keyboard["formVerified"] = formReady
      observe("after-keyboard-fallback", action: keyboard)
    }
  }
  if localWorkspace {
    guard formReady else { return ("inconclusive", ["reason": "Get started did not show the local-workspace choice", "welcomeActivation": startMethod]) }
    return localSetup()
  }
  guard formReady, let input = field() else {
    return ("inconclusive", ["reason": "Could not verify the expected form after welcome activation",
                             "welcomeActivation": startMethod])
  }
  observe("form", action: ["welcomeActivation": startMethod, "formVerified": true])
  let invalid = invitation ? "incomplete-invite" : "http://127.0.0.1:1"
  guard !hasAXError() else {
    return ("inconclusive", ["reason": "Expected error appeared before invalid entry", "welcomeActivation": startMethod])
  }
  let entered = edit(input, to: invalid)
  observe("entry", action: ["invalidInputVerified": entered])
  guard entered else {
    return ("inconclusive", ["reason": "Invalid entry could not be verified", "welcomeActivation": startMethod])
  }
  guard let submit = press(submitButtons) else {
    observe("submit-unavailable")
    return ("inconclusive", ["reason": "Submit control could not be activated", "welcomeActivation": startMethod])
  }
  observe("submitted", action: ["invalidInputVerified": true, "submitActivation": submit])
  let axExplained = waitUntil(attempts: 24) { hasAXError() }
  let visible = axExplained ? "" : normalized(recognize().map { $0.label }.joined(separator: " "))
  let explained = axExplained || errors.contains { visible.contains(normalized($0)) }
  observe("after-submit", action: ["localizedExplanationAppeared": explained])
  let replacement = invitation ? "replacement-invitation" : "https://subkit.example.invalid"
  let updated = field().map { edit($0, to: replacement) } ?? false
  observe("after-edit", action: ["replacementAccepted": updated])
  return (explained && updated ? "passed" : "failed",
          ["localizedExplanationAppeared": explained, "replacementAccepted": updated,
           "welcomeActivation": startMethod, "submitActivation": submit])
}
let (outcome, observations) = run()
let action = localWorkspace
  ? "Choose Only on this Mac, verify the disposable folder and open Cockpit without an AI provider."
  : "Open the localized form, enter an invalid value, submit and edit again."
record(caseID, title, action, expected, observations, outcome)
cases[0]["evidence"] = captures
try JSONSerialization.data(withJSONObject: ["schema_version": 1, "cases": cases],
                            options: [.prettyPrinted]).write(to: directory.appendingPathComponent(filename))
