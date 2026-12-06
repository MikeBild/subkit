import AppKit
import ApplicationServices
import Foundation

guard CommandLine.arguments.count == 3, let rawPID = Int32(CommandLine.arguments[1]) else {
  fputs("usage: diagnostics.swift APP_PID OUTPUT_DIRECTORY\n", stderr)
  exit(2)
}
let pid = pid_t(rawPID)
let directory = CommandLine.arguments[2]
let app = AXUIElementCreateApplication(pid)
let pasteboard = NSPasteboard.general

func value(_ element: AXUIElement, _ attribute: String) -> AnyObject? {
  var result: CFTypeRef?
  guard AXUIElementCopyAttributeValue(element, attribute as CFString, &result) == .success else {
    return nil
  }
  return result
}
func descendants(_ root: AXUIElement, depth: Int = 0) -> [AXUIElement] {
  guard depth < 14 else { return [root] }
  let children = value(root, kAXChildrenAttribute as String) as? [AXUIElement] ?? []
  return [root] + children.flatMap { descendants($0, depth: depth + 1) }
}
func labels(_ element: AXUIElement) -> [String] {
  [kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute]
    .compactMap { value(element, $0 as String) as? String }
}
func wait(_ role: String, _ titles: [String], attempts: Int = 40) throws -> AXUIElement {
  for _ in 0..<attempts {
    let matches = descendants(app).filter { element in
      let roleMatches = (value(element, kAXRoleAttribute as String) as? String) == role
      let titleMatches = titles.isEmpty || labels(element).contains { label in
        titles.contains { label.localizedCaseInsensitiveContains($0) }
      }
      return roleMatches && titleMatches
    }
    if matches.count == 1 { return matches[0] }
    Thread.sleep(forTimeInterval: 0.25)
  }
  throw NSError(domain: "QA desktop control unavailable: \(role)", code: 2)
}
func press(_ titles: [String]) throws -> Bool {
  let control = try wait("AXButton", titles)
  return AXUIElementPerformAction(control, kAXPressAction as CFString) == .success
}
func key(_ code: CGKeyCode, _ flags: CGEventFlags = []) {
  for down in [true, false] {
    let event = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down)
    event?.flags = flags
    event?.postToPid(pid)
  }
}

do {
  guard AXIsProcessTrusted() else {
    throw NSError(domain: "QA desktop control unavailable: Accessibility permission", code: 3)
  }
  _ = NSRunningApplication(processIdentifier: pid)?.activate(options: [])
  _ = try wait("AXWindow", [], attempts: 40)

  // The released first-run page exposes the support report action. This is a
  // visible user action; no diagnostic payload is synthesized by the harness.
  _ = try press(["Report a problem", "Problem melden"])
  let copyActivated = (try? press(["Copy diagnostics", "Diagnose kopieren"])) ?? false

  var copiedJSON: [String: Any]?
  if copyActivated {
    for _ in 0..<40 {
      let candidate = pasteboard.string(forType: .string)
        .flatMap { $0.data(using: .utf8) }
        .flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]
      if let candidate {
        copiedJSON = candidate
        if candidate["schema"] as? String == "subkit-desktop-diagnostics.v2" { break }
      }
      Thread.sleep(forTimeInterval: 0.25)
    }
  }
  let copiedApp = copiedJSON?["app"] as? [String: Any]
  let copiedOS = copiedJSON?["os"] as? [String: Any]
  let copiedVersion = copiedApp?["version"] as? String
  let copiedPackaged = copiedApp?["packaged"] as? Bool
  let copiedPlatform = copiedOS?["platform"] as? String
  let copiedValid =
    copiedJSON?["schema"] as? String == "subkit-desktop-diagnostics.v2" &&
    copiedVersion != nil && copiedPackaged != nil &&
    copiedJSON?["runtime"] is [String: Any] && copiedOS != nil &&
    !(copiedPlatform?.isEmpty ?? true)
  let copiedSummary: [String: Any] = [
    "status": copiedValid ? "passed" : "inconclusive",
    "reason": copiedValid ? NSNull() : (copyActivated
      ? "copied_payload_missing_or_not_the_documented_structured_contract"
      : "Copy_diagnostics_control_unavailable"),
    "copyActivation": copyActivated,
    "schema": copiedValid ? "subkit-desktop-diagnostics.v2" : NSNull(),
    "appVersion": copiedValid ? copiedVersion! : NSNull(),
    "fieldCount": copiedValid ? copiedJSON!.count : NSNull(),
    "hasRuntime": copiedValid,
    "hasOS": copiedValid,
    "hasPlatform": copiedValid,
    "hasAppPackagedFlag": copiedValid,
    "clipboardCleared": true
  ]
  if let data = try? JSONSerialization.data(withJSONObject: copiedSummary, options: [.prettyPrinted, .sortedKeys]) {
    try? data.write(to: URL(fileURLWithPath: directory).appendingPathComponent("clipboard-diagnostics-summary.json"), options: .atomic)
  }
  pasteboard.clearContents()

  _ = try press(["Save as file…", "Als Datei speichern …"])
  let name = try wait("AXTextField", [], attempts: 30)
  _ = AXUIElementSetAttributeValue(name, kAXValueAttribute as CFString, "desktop-diagnostics.json" as CFString)
  key(5, [.maskCommand, .maskShift])
  Thread.sleep(forTimeInterval: 1)
  var pathChars = Array(directory.utf16)
  let input = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: true)
  input?.keyboardSetUnicodeString(stringLength: pathChars.count, unicodeString: &pathChars)
  input?.postToPid(pid)
  key(36)
  Thread.sleep(forTimeInterval: 1)
  key(36)
  for _ in 0..<40 {
    if FileManager.default.fileExists(atPath: directory + "/desktop-diagnostics.json") { exit(0) }
    Thread.sleep(forTimeInterval: 0.25)
  }
  throw NSError(domain: "QA diagnostic file was not saved", code: 4)
} catch {
  fputs((error as NSError).domain + "\n", stderr)
  exit(1)
}
