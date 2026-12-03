import AppKit
import ApplicationServices
import Foundation

guard CommandLine.arguments.count == 4,
      let rawPID = Int32(CommandLine.arguments[1]),
      rawPID > 0 else {
  fputs("usage: cockpit-transition-observation <pid> <evidence-dir> <disposable-profile>\n", stderr)
  exit(2)
}

let pid = pid_t(rawPID)
let evidence = URL(fileURLWithPath: CommandLine.arguments[2], isDirectory: true)
let profile = URL(fileURLWithPath: CommandLine.arguments[3], isDirectory: true)
let app = AXUIElementCreateApplication(pid)

func axValue(_ element: AXUIElement, _ attribute: String) -> AnyObject? {
  var result: CFTypeRef?
  guard AXUIElementCopyAttributeValue(element, attribute as CFString, &result) == .success else {
    return nil
  }
  return result
}

func axText(_ element: AXUIElement, _ attribute: String) -> String? {
  axValue(element, attribute) as? String
}

func axBool(_ element: AXUIElement, _ attribute: String) -> Bool? {
  axValue(element, attribute) as? Bool
}

func axRect(_ element: AXUIElement) -> CGRect? {
  guard let position = axValue(element, kAXPositionAttribute as String),
        let size = axValue(element, kAXSizeAttribute as String),
        CFGetTypeID(position) == AXValueGetTypeID(),
        CFGetTypeID(size) == AXValueGetTypeID() else {
    return nil
  }
  var point = CGPoint.zero
  var extent = CGSize.zero
  guard AXValueGetValue(position as! AXValue, .cgPoint, &point),
        AXValueGetValue(size as! AXValue, .cgSize, &extent) else {
    return nil
  }
  return CGRect(origin: point, size: extent)
}

func descendants(_ root: AXUIElement, limit: Int = 500) -> [AXUIElement] {
  var pending: [(AXUIElement, Int)] = [(root, 0)]
  var result: [AXUIElement] = []
  while let (element, depth) = pending.popLast(), result.count < limit {
    result.append(element)
    guard depth < 12 else { continue }
    let children = axValue(element, kAXChildrenAttribute as String) as? [AXUIElement] ?? []
    pending.append(contentsOf: children.prefix(80).reversed().map { ($0, depth + 1) })
  }
  return result
}

func normalized(_ text: String) -> String {
  text.precomposedStringWithCanonicalMapping.lowercased().filter { $0.isLetter || $0.isNumber }
}

// These are real Cockpit navigation destinations from the released shell.  Generic
// "Cockpit", onboarding labels and a Settings-only match deliberately do not qualify.
let cockpitNavigationMarkers = [
  "Inbox", "Workflows", "Knowledge", "Tasks", "Audit", "Connectors",
  "Eingang", "Arbeitsabläufe", "Wissen", "Aufgaben", "Prüfprotokoll", "Verbindungen",
]

func knownCockpitNavigationMarkers(in window: AXUIElement) -> [String] {
  let wanted = Set(cockpitNavigationMarkers.map(normalized))
  var found = Set<String>()
  for element in descendants(window) {
    let values = [
      axText(element, kAXTitleAttribute as String),
      axText(element, kAXDescriptionAttribute as String),
      axText(element, kAXValueAttribute as String),
    ].compactMap { $0 }
    for value in values where wanted.contains(normalized(value)) {
      if let marker = cockpitNavigationMarkers.first(where: { normalized($0) == normalized(value) }) {
        found.insert(marker)
      }
    }
  }
  return found.sorted()
}

func cgWindows() -> [[String: Any]] {
  CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
    as? [[String: Any]] ?? []
}

func matchingCGWindow(_ frame: CGRect, _ windows: [[String: Any]]) -> [String: Any]? {
  windows.first { entry in
    guard entry[kCGWindowOwnerPID as String] as? Int == Int(pid),
          entry[kCGWindowLayer as String] as? Int == 0,
          let raw = entry[kCGWindowBounds as String] as? NSDictionary,
          let bounds = CGRect(dictionaryRepresentation: raw) else {
      return false
    }
    return abs(bounds.minX - frame.minX) < 3 &&
      abs(bounds.minY - frame.minY) < 3 &&
      abs(bounds.width - frame.width) < 3 &&
      abs(bounds.height - frame.height) < 3
  }
}

func safeTitle(_ title: String?) -> Any {
  // The shipped windows explicitly use app.name. Preserve only that public title.
  title == "SubKit" ? title! : NSNull()
}

func inventory() -> [[String: Any]] {
  let cg = cgWindows()
  let windows = axValue(app, kAXWindowsAttribute as String) as? [AXUIElement] ?? []
  return windows.enumerated().map { index, window in
    let frame = axRect(window)
    let match = frame.flatMap { matchingCGWindow($0, cg) }
    let role = axText(window, kAXRoleAttribute as String)
    let subrole = axText(window, kAXSubroleAttribute as String)
    let identifier = axText(window, kAXIdentifierAttribute as String)
    let title = axText(window, kAXTitleAttribute as String)
    let markers = knownCockpitNavigationMarkers(in: window)
    return [
      "axIndex": index,
      "role": role as Any? ?? NSNull(),
      "subrole": subrole as Any? ?? NSNull(),
      "identifier": identifier as Any? ?? NSNull(),
      "title": safeTitle(title),
      "titleWasExpectedAppName": title == "SubKit",
      "windowNumber": match?[kCGWindowNumber as String] as Any? ?? NSNull(),
      "visibleOnScreen": match != nil,
      "minimized": axBool(window, kAXMinimizedAttribute as String) as Any? ?? NSNull(),
      "frame": frame.map { [Double($0.minX), Double($0.minY), Double($0.width), Double($0.height)] } as Any? ?? NSNull(),
      "cockpitNavigationMarkers": markers,
    ]
  }
}

func jsonFile(_ name: String) -> [String: Any]? {
  let path = profile.appendingPathComponent(name)
  guard let data = try? Data(contentsOf: path),
        let object = try? JSONSerialization.jsonObject(with: data),
        let result = object as? [String: Any] else {
    return nil
  }
  return result
}

func parsedDisposableLoopbackOrigin(_ raw: String?) -> (origin: String, port: Int)? {
  guard let origin = raw, !origin.isEmpty,
        let parts = URLComponents(string: origin),
        parts.scheme == "http",
        parts.host == "127.0.0.1",
        let port = parts.port, (1...65535).contains(port),
        parts.user == nil, parts.password == nil,
        parts.query == nil, parts.fragment == nil,
        parts.path.isEmpty || parts.path == "/" else {
    return nil
  }
  return (origin, port)
}

func documentedWorkspaceReadback() -> [String: Any] {
  let local = jsonFile("local-workspace.json")
  let store = jsonFile("profiles.json")
  let localOrigin = parsedDisposableLoopbackOrigin(local?["origin"] as? String)
  let rawActiveID = store?["activeProfileId"] as? String
  let activeID = rawActiveID?.trimmingCharacters(in: .whitespacesAndNewlines)
  let usableActiveID = (activeID?.isEmpty == false) ? activeID : nil
  let profiles = store?["profiles"] as? [[String: Any]] ?? []
  let selected: [String: Any]? = {
    guard let usableActiveID, let localOrigin else { return nil }
    return profiles.first { profile in
      profile["id"] as? String == usableActiveID &&
        profile["serverOrigin"] as? String == localOrigin.origin
    }
  }()
  let selectedPath = selected?["cockpitPath"] as? String
  let installationID = selected?["installationId"] as? String
  let handoff = selected != nil && !(selectedPath?.isEmpty ?? true) && !(installationID?.isEmpty ?? true)
  return [
    "status": handoff ? "documented_profile_handoff" : "unavailable",
    "workspace": "default",
    "localOrigin": localOrigin?.origin as Any? ?? NSNull(),
    "localOriginPort": localOrigin?.port as Any? ?? NSNull(),
    "activeProfileId": usableActiveID as Any? ?? NSNull(),
    "activeProfileIdPresent": usableActiveID != nil,
    "selectedProfileMatchesExactLocalOrigin": selected != nil,
    "selectedProfileHasCockpitPath": !(selectedPath?.isEmpty ?? true),
    "selectedProfileHasInstallationID": !(installationID?.isEmpty ?? true),
    "authentication": "not independently asserted; this reads only non-secret profile metadata",
  ]
}

func isCockpitObservation(_ entry: [String: Any]) -> Bool {
  let title = entry["titleWasExpectedAppName"] as? Bool == true
  let visible = entry["visibleOnScreen"] as? Bool == true
  let frame = entry["frame"] as? [Double] ?? []
  let sizeable = frame.count == 4 && frame[2] >= 700 && frame[3] >= 450
  let markers = entry["cockpitNavigationMarkers"] as? [String] ?? []
  return title && visible && sizeable && markers.count >= 2
}

func waitForObservation() -> [[String: Any]] {
  var latest: [[String: Any]] = []
  for _ in 0..<80 {
    latest = inventory()
    if latest.contains(where: isCockpitObservation) { return latest }
    Thread.sleep(forTimeInterval: 0.25)
  }
  return latest
}

var result: [String: Any] = [
  "schema_version": 1,
  "targetPID": Int(pid),
  "appRunning": NSRunningApplication(processIdentifier: pid)?.isTerminated == false,
  "phase": "after-local-setup-done",
  "authentication": "not independently asserted from /ready or metadata",
]
guard AXIsProcessTrusted() else {
  result["status"] = "inconclusive"
  result["reason"] = "Accessibility permission is not granted"
  try? JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted, .sortedKeys])
    .write(to: evidence.appendingPathComponent("cockpit-transition-observation.json"))
  exit(0)
}

_ = AXUIElementSetMessagingTimeout(app, 0.25)
let windows = waitForObservation()
let workspace = documentedWorkspaceReadback()
let cockpit = windows.filter(isCockpitObservation)
let handoff = workspace["status"] as? String == "documented_profile_handoff"

result["windows"] = windows
result["documentedWorkspaceReadback"] = workspace
result["cockpitWindowCount"] = cockpit.count
result["status"] = !cockpit.isEmpty && handoff ? "passed" : "inconclusive"
if cockpit.isEmpty {
  result["reason"] = "No visible sizeable SubKit window exposed two independent Cockpit navigation markers after Done"
} else if !handoff {
  result["reason"] = "Cockpit-like window appeared, but the disposable profile did not expose a matching documented local profile handoff"
}
if let data = try? JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted, .sortedKeys]) {
  try? data.write(to: evidence.appendingPathComponent("cockpit-transition-observation.json"), options: .atomic)
}
