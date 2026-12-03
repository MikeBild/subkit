import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

// Read the documented, browser-session-only device inventory through a visible
// browser. This never reads cookies or calls the endpoint itself.
guard CommandLine.arguments.count == 4,
      let origin = URL(string: CommandLine.arguments[1]),
      origin.scheme == "http", origin.host == "127.0.0.1", origin.port != nil else { exit(2) }
let profile = URL(fileURLWithPath: CommandLine.arguments[2])
let output = URL(fileURLWithPath: CommandLine.arguments[3])

func write(_ status: String, _ reason: String? = nil, _ extra: [String: Any] = [:]) {
  var value: [String: Any] = [
    "schema_version": 1, "journey": "desktop-browser-device-inventory",
    "status": status,
    "browserSessionRead": true, "cookiesRead": false,
    "rawIdentifiersRetained": false, "originIsLoopback": true
  ]
  if let reason { value["reason"] = reason }
  extra.forEach { value[$0.key] = $0.value }
  try? FileManager.default.createDirectory(at: output.deletingLastPathComponent(), withIntermediateDirectories: true)
  try? JSONSerialization.data(withJSONObject: value, options: [.prettyPrinted, .sortedKeys]).write(to: output)
}
func attr(_ node: AXUIElement, _ name: String) -> AnyObject? {
  var raw: CFTypeRef?
  guard AXUIElementCopyAttributeValue(node, name as CFString, &raw) == .success else { return nil }
  return raw
}
func elements(_ root: AXUIElement, limit: Int = 1200) -> [AXUIElement] {
  var todo = [root], all = [AXUIElement]()
  while let node = todo.popLast(), all.count < limit {
    all.append(node)
    if let children = attr(node, kAXChildrenAttribute) as? [AXUIElement] { todo.append(contentsOf: children.prefix(100)) }
  }
  return all
}
func webURLs(_ root: AXUIElement) -> [URL] {
  elements(root).compactMap { node in
    guard attr(node, kAXRoleAttribute) as? String == "AXWebArea" else { return nil }
    return (attr(node, kAXURLAttribute) as? URL) ?? (attr(node, kAXURLAttribute) as? String).flatMap(URL.init(string:))
  }
}
func sameOrigin(_ url: URL) -> Bool {
  url.scheme == origin.scheme && url.host == origin.host && url.port == origin.port &&
    url.user == nil && url.password == nil
}
func expectedInstallation() -> String? {
  guard let data = try? Data(contentsOf: profile.appendingPathComponent("profiles.json")),
        let store = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
        let active = store["activeProfileId"] as? String,
        let profiles = store["profiles"] as? [[String: Any]],
        let record = profiles.first(where: { ($0["id"] as? String) == active && ($0["serverOrigin"] as? String) == origin.absoluteString }),
        let id = record["installationId"] as? String, UUID(uuidString: id) != nil else { return nil }
  return id.lowercased()
}
guard let installation = expectedInstallation() else {
  write("inconclusive", "active_desktop_profile_not_available"); exit(0)
}
let allowed = Set(["com.apple.Safari", "com.google.Chrome", "org.chromium.Chromium"])
let candidates = NSWorkspace.shared.runningApplications.filter { app in
  guard allowed.contains(app.bundleIdentifier ?? "") else { return false }
  return webURLs(AXUIElementCreateApplication(app.processIdentifier)).contains(where: sameOrigin)
}
guard candidates.count == 1, let browser = candidates.first else {
  write("inconclusive", "unique_authenticated_loopback_browser_not_available"); exit(0)
}
guard browser.activate(options: [.activateIgnoringOtherApps]), CGPreflightPostEventAccess() else {
  write("inconclusive", "browser_activation_or_input_permission_unavailable"); exit(0)
}
let route = origin.appendingPathComponent("v1/cockpit/installations").absoluteString
NSPasteboard.general.clearContents()
NSPasteboard.general.setString(route, forType: .string)
func key(_ code: CGKeyCode, flags: CGEventFlags = []) {
  for down in [true, false] {
    let event = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down)!
    event.flags = flags; event.post(tap: .cghidEventTap)
  }
}
key(37, flags: .maskCommand) // Cmd-L
key(9, flags: .maskCommand)  // Cmd-V
key(36)                      // Return
let deadline = Date().addingTimeInterval(12)
var response: [String: Any]?
while Date() < deadline {
  let text = elements(AXUIElementCreateApplication(browser.processIdentifier)).map { node in
    [kAXValueAttribute, kAXTitleAttribute, kAXDescriptionAttribute].compactMap { name in
      attr(node, name) as? String
    }.joined(separator: "\n")
  }.joined(separator: "\n")
  if let start = text.firstIndex(of: "{"), let end = text.lastIndex(of: "}"),
     let data = String(text[start...end]).data(using: .utf8),
     let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
    response = object; break
  }
  RunLoop.current.run(until: Date().addingTimeInterval(0.25))
}
guard let body = response, let rows = body["installations"] as? [[String: Any]] else {
  write("inconclusive", "browser_inventory_response_not_visibly_observed"); exit(0)
}
let matching = rows.filter { ($0["id"] as? String)?.lowercased() == installation }
guard matching.count == 1, let row = matching.first,
      row["kind"] as? String == "desktop",
      row["device_label"] as? String != nil else {
  write("inconclusive", "expected_desktop_installation_not_in_browser_inventory",
        ["inventoryItemCount": rows.count]); exit(0)
}
write("observed", nil, ["inventoryItemCount": rows.count, "matchingDesktopInstallationCount": 1,
                         "browserSessionOwnerScope": "documented_own_installations_route"])
