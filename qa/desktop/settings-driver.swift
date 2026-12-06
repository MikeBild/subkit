import AppKit
import ApplicationServices
import Foundation

guard CommandLine.arguments.count == 3, let pid = Int32(CommandLine.arguments[1]), pid > 0 else { exit(2) }
let output = URL(fileURLWithPath: CommandLine.arguments[2])
let app = AXUIElementCreateApplication(pid)

func read(_ element: AXUIElement, _ key: String) -> (AXError, CFTypeRef?) {
    var value: CFTypeRef?
    let status = AXUIElementCopyAttributeValue(element, key as CFString, &value)
    return (status, value)
}

struct Node {
    let element: AXUIElement
    let path: [Int]
    var role: String? { read(element, kAXRoleAttribute as String).1 as? String }
    var identifier: String? { read(element, kAXIdentifierAttribute as String).1 as? String }
    var linkedLabel: String? {
        guard let raw = read(element, kAXTitleUIElementAttribute as String).1,
              CFGetTypeID(raw) == AXUIElementGetTypeID() else { return nil }
        let label = raw as! AXUIElement
        return [kAXValueAttribute, kAXTitleAttribute, kAXDescriptionAttribute].compactMap {
            read(label, $0 as String).1 as? String
        }.first
    }
    var names: Set<String> {
        var names = Set([kAXTitleAttribute, kAXDescriptionAttribute].compactMap { read(element, $0 as String).1 as? String })
        if let linkedLabel { names.insert(linkedLabel) }
        return names
    }
    var visibleNames: Set<String> {
        guard ["AXStaticText", "AXHeading"].contains(role ?? ""),
              let value = read(element, kAXValueAttribute as String).1 as? String else { return names }
        return names.union([value])
    }
}

func tree(_ root: AXUIElement) -> [Node] {
    var queue = [Node(element: root, path: [])]
    var index = 0
    while index < queue.count && queue.count < 500 {
        let node = queue[index]
        index += 1
        if node.path.count >= 24 { continue }
        let children = read(node.element, kAXChildrenAttribute as String).1 as? [AXUIElement] ?? []
        for (offset, child) in children.prefix(500 - queue.count).enumerated() {
            queue.append(Node(element: child, path: node.path + [offset]))
        }
    }
    return queue
}

struct Target {
    let id: String
    let names: Set<String>
    let identifiers: Set<String>
    let roles: Set<String>
}

let toggleRoles: Set<String> = ["AXSwitch", "AXToggle", "AXCheckBox", "AXButton"]
let timeRoles: Set<String> = ["AXTextField", "AXTimeField", "AXDateField", "AXGroup", "AXIncrementor"]
let localLabels: Set<String> = ["Local capabilities", "Lokale Fähigkeiten"]
let targets = [
    Target(id: "quiet-hours", names: ["Quiet hours", "Ruhezeiten"], identifiers: ["quiet", "settings-quiet"], roles: toggleRoles),
    Target(id: "quiet-start", names: ["From", "Von"], identifiers: ["settings-quiet-start"], roles: timeRoles),
    Target(id: "quiet-end", names: ["To", "Bis"], identifiers: ["settings-quiet-end"], roles: timeRoles),
    Target(id: "launch-at-login",
           names: ["Launch when you log in to your computer", "Beim Anmelden am Computer starten"],
           identifiers: ["launch", "settings-launch"], roles: toggleRoles),
    Target(id: "live-view", names: ["Open live view", "Live-Ansicht öffnen"], identifiers: ["settings-live-open"], roles: ["AXButton"]),
    Target(id: "local-capabilities", names: ["Manage", "Verwalten"], identifiers: ["settings-local-open"], roles: ["AXButton"]),
]

func settingsTree() -> [Node]? {
    let windows = read(app, kAXWindowsAttribute as String).1 as? [AXUIElement] ?? []
    let settingsNames: Set<String> = ["Settings", "Einstellungen"]
    let candidates = windows.map(tree).filter { nodes in
        let heading = nodes.contains {
            $0.role == "AXHeading" && !$0.visibleNames.isDisjoint(with: settingsNames)
        }
        let language = nodes.contains { !$0.visibleNames.isDisjoint(with: ["Language", "Sprache"]) }
        let system = nodes.contains { !$0.names.isDisjoint(with: ["Same as system", "Wie das System"]) }
        let german = nodes.contains { $0.names.contains("DE") }
        let english = nodes.contains { $0.names.contains("EN") }
        return (heading || language) && system && german && english
    }
    return candidates.count == 1 ? candidates.first : nil
}

func containsPath(_ parent: [Int], _ child: [Int]) -> Bool {
    child.count > parent.count && child.starts(with: parent)
}

func isLocalManage(_ node: Node, in nodes: [Node]) -> Bool {
    nodes.contains { group in
        // Require a nearby Settings row/group anchor. The entire window or web area
        // would also contain unrelated "Manage" controls.
        ["AXGroup", "AXSection", "AXRow"].contains(group.role ?? "") &&
            node.path.count - group.path.count <= 4 && containsPath(group.path, node.path) &&
            nodes.contains { containsPath(group.path, $0.path) && !$0.visibleNames.isDisjoint(with: localLabels) }
    }
}

func axSnapshot(_ node: Node) -> [String: Any] {
    let fields = [
        ("role", kAXRoleAttribute), ("subrole", kAXSubroleAttribute),
        ("title", kAXTitleAttribute), ("description", kAXDescriptionAttribute),
        ("identifier", kAXIdentifierAttribute), ("value", kAXValueAttribute),
        ("enabled", kAXEnabledAttribute),
    ]
    var row: [String: Any] = ["path": node.path, "linkedLabel": node.linkedLabel as Any? ?? NSNull()]
    var statuses: [String: Int32] = [:]
    for (name, key) in fields {
        let (status, value) = read(node.element, key as String)
        statuses[name] = status.rawValue
        if let string = value as? String { row[name] = string }
        else if let number = value as? NSNumber { row[name] = number }
        else if let date = value as? Date { row[name] = ISO8601DateFormatter().string(from: date) }
        else {
            row[name] = NSNull()
            if value != nil { row[name + "Type"] = "nonScalar" }
        }
    }
    var writable = DarwinBoolean(false)
    let writableStatus = AXUIElementIsAttributeSettable(node.element, kAXValueAttribute as CFString, &writable)
    row["valueWritable"] = writableStatus == .success && writable.boolValue
    statuses["valueWritable"] = writableStatus.rawValue
    var actions: CFArray?
    let actionStatus = AXUIElementCopyActionNames(node.element, &actions)
    row["actions"] = actions as? [String] ?? []
    statuses["actions"] = actionStatus.rawValue
    row["axStatus"] = statuses
    return row
}

func inventory(_ nodes: [Node]) -> [[String: Any]] {
    targets.map { target in
        let matches = nodes.filter { node in
            if let id = node.identifier, target.identifiers.contains(id) { return true }
            guard target.roles.contains(node.role ?? ""), !node.names.isDisjoint(with: target.names) else { return false }
            return target.id != "local-capabilities" || isLocalManage(node, in: nodes)
        }
        var result: [String: Any] = [
            "id": target.id, "status": matches.isEmpty ? "notExposed" : matches.count == 1 ? "observed" : "ambiguous",
            "candidateCount": matches.count, "candidates": matches.prefix(10).map(axSnapshot),
            "exactLabelEvidence": nodes.filter {
                ["AXStaticText", "AXHeading"].contains($0.role ?? "") &&
                    !$0.visibleNames.isDisjoint(with: target.id == "local-capabilities" ? localLabels : target.names)
            }.prefix(10).map(axSnapshot),
        ]
        if matches.count == 1, let match = matches.first, ["quiet-start", "quiet-end"].contains(target.id) {
            result["timeFieldChildren"] = nodes.filter { containsPath(match.path, $0.path) }.prefix(16).map(axSnapshot)
        }
        return result
    }
}

func captureSettings() -> Bool {
    let entries = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                           kCGNullWindowID) as? [[String: Any]] ?? []
    let windows = entries.filter {
        ($0[kCGWindowOwnerPID as String] as? Int) == Int(pid) && ($0[kCGWindowLayer as String] as? Int) == 0
    }
    guard windows.count == 1, let window = windows.first,
          let id = window[kCGWindowNumber as String] as? Int else { return false }
    let process = Process()
    process.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
    process.arguments = ["-x", "-o", "-l", String(id), output.appendingPathComponent("settings-inventory.png").path]
    do { try process.run() } catch { return false }
    process.waitUntilExit()
    return process.terminationStatus == 0
}

func run() -> [String: Any] {
    guard AXIsProcessTrusted() else {
        return ["status": "blocked", "reason": "accessibility-untrusted"]
    }
    // A raw executable launch registers with LaunchServices asynchronously.
    var registered = NSRunningApplication(processIdentifier: pid)
    for _ in 0..<60 where registered == nil {
        RunLoop.current.run(until: Date().addingTimeInterval(0.25))
        registered = NSRunningApplication(processIdentifier: pid)
    }
    guard let process = registered,
          !process.isTerminated else {
        return ["status": "blocked", "reason": "target-app-pid-unavailable"]
    }
    _ = AXUIElementSetMessagingTimeout(app, 0.25)
    let activated = process.activate(options: [])
    var writable = DarwinBoolean(false)
    let attribute = "AXManualAccessibility" as CFString
    let probe = AXUIElementIsAttributeSettable(app, attribute, &writable)
    if probe == .success && writable.boolValue {
        _ = AXUIElementSetAttributeValue(app, attribute, kCFBooleanTrue)
    }
    for _ in 0..<40 {
        if process.isTerminated { break }
        if process.isFinishedLaunching && !(read(app, kAXWindowsAttribute as String).1 as? [AXUIElement] ?? []).isEmpty { break }
        RunLoop.current.run(until: Date().addingTimeInterval(0.25))
    }
    guard !process.isTerminated else {
        return ["status": "blocked", "reason": "target-app-pid-exited", "activateReturned": activated]
    }
    guard process.isFinishedLaunching,
          !(read(app, kAXWindowsAttribute as String).1 as? [AXUIElement] ?? []).isEmpty else {
        return ["status": "blocked", "reason": "target-app-window-not-ready", "activateReturned": activated]
    }
    guard CGPreflightPostEventAccess(),
          let down = CGEvent(keyboardEventSource: nil, virtualKey: 43, keyDown: true),
          let up = CGEvent(keyboardEventSource: nil, virtualKey: 43, keyDown: false) else {
        return ["status": "blocked", "reason": "Settings keyboard shortcut unavailable", "activateReturned": activated]
    }
    down.flags = .maskCommand
    up.flags = .maskCommand
    down.postToPid(pid)
    up.postToPid(pid)
    for _ in 0..<40 {
        if let nodes = settingsTree() {
            return ["status": "observed", "activateReturned": activated, "settingsVerified": true,
                    "inventoryNodeCount": nodes.count, "targets": inventory(nodes), "screenshotCaptured": captureSettings()]
        }
        RunLoop.current.run(until: Date().addingTimeInterval(0.25))
    }
    return ["status": "blocked", "reason": "Command-comma did not produce a unique corroborated Settings AX tree",
            "activateReturned": activated]
}

var result = run()
result["schema_version"] = 1
result["mode"] = "read-only"
result["targetPID"] = pid
if result["targets"] == nil {
    result["targets"] = targets.map { ["id": $0.id, "status": "notInspected"] }
}
try JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted, .sortedKeys])
    .write(to: output.appendingPathComponent("settings-inventory.json"), options: .atomic)
