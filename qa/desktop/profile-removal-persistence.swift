import AppKit
import ApplicationServices
import Foundation

// Prepared-only driver for a *disposable copied* Desktop profile.
// Invocation: profile-removal-persistence <pid> <evidence-directory> <phase> <expected-host>
// phase is mutate, verify, or quit. It never removes a profile unless the caller
// supplies an explicit expected host and Accessibility identifies exactly one
// corresponding Remove control.

guard CommandLine.arguments.count == 5,
      let parsedPID = Int32(CommandLine.arguments[1]), parsedPID > 0 else {
    fputs("usage: profile-removal-persistence <pid> <evidence-directory> <mutate|verify|quit> <expected-host>\n", stderr)
    exit(2)
}

let pid = pid_t(parsedPID)
let evidence = URL(fileURLWithPath: CommandLine.arguments[2], isDirectory: true)
let phase = CommandLine.arguments[3]
let expectedHost = CommandLine.arguments[4]
let app = AXUIElementCreateApplication(pid)

func attribute(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
    var raw: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, name as CFString, &raw) == .success else {
        return nil
    }
    return raw
}

func textValues(_ element: AXUIElement) -> [String] {
    [kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute, kAXHelpAttribute]
        .compactMap { attribute(element, $0 as String) as? String }
}

func role(_ element: AXUIElement) -> String {
    (attribute(element, kAXRoleAttribute as String) as? String) ?? ""
}

func descendants(_ root: AXUIElement, max: Int = 600) -> [AXUIElement] {
    var queue: [(AXUIElement, Int)] = [(root, 0)]
    var result: [AXUIElement] = []
    var index = 0
    while index < queue.count, result.count < max {
        let (element, depth) = queue[index]
        index += 1
        result.append(element)
        guard depth < 20,
              let children = attribute(element, kAXChildrenAttribute as String) as? [AXUIElement] else {
            continue
        }
        for child in children.prefix(max - result.count) {
            queue.append((child, depth + 1))
        }
    }
    return result
}

func normalized(_ value: String) -> String {
    value.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: .current)
}

func hasHost(_ element: AXUIElement) -> Bool {
    textValues(element).contains { normalized($0).contains(normalized(expectedHost)) }
}

func windows() -> [AXUIElement] {
    (attribute(app, kAXWindowsAttribute as String) as? [AXUIElement]) ?? []
}

func tree() -> [AXUIElement] {
    windows().flatMap { descendants($0) }
}

func screenshot(_ name: String) -> String? {
    let entries = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                              kCGNullWindowID) as? [[String: Any]] ?? []
    let candidate = entries.first {
        ($0[kCGWindowOwnerPID as String] as? Int) == Int(pid) &&
        ($0[kCGWindowLayer as String] as? Int) == 0 &&
        (($0[kCGWindowBounds as String] as? NSDictionary)?["Width"] as? CGFloat ?? 0) > 200
    }
    guard let id = candidate?[kCGWindowNumber as String] as? Int else { return nil }
    let output = evidence.appendingPathComponent(name + ".png")
    let task = Process()
    task.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
    task.arguments = ["-x", "-o", "-l", String(id), output.path]
    do {
        try task.run()
        task.waitUntilExit()
        return task.terminationStatus == 0 &&
            FileManager.default.fileExists(atPath: output.path) ? output.lastPathComponent : nil
    } catch {
        return nil
    }
}

func waitFor(_ condition: () -> Bool, attempts: Int = 40) -> Bool {
    for _ in 0..<attempts {
        if condition() { return true }
        RunLoop.current.run(until: Date().addingTimeInterval(0.25))
    }
    return false
}

func snapshot(_ elements: [AXUIElement]) -> [[String: Any]] {
    elements.prefix(12).map {
        [
            "role": role($0),
            "titles": textValues($0),
            "enabled": (attribute($0, kAXEnabledAttribute as String) as? NSNumber)?.boolValue as Any? ?? NSNull(),
        ]
    }
}

func removeControls(_ elements: [AXUIElement]) -> [AXUIElement] {
    let removeWords = ["remove", "entfernen"]
    return elements.filter {
        role($0) == "AXButton" && hasHost($0) &&
        textValues($0).contains { label in removeWords.contains { normalized(label).contains($0) } }
    }
}

func confirmationControls(_ elements: [AXUIElement]) -> [AXUIElement] {
    let removeWords = ["remove", "entfernen"]
    return elements.filter {
        role($0) == "AXButton" && !hasHost($0) &&
        textValues($0).contains { label in removeWords.contains { normalized(label) == normalized($0) } }
    }
}

func press(_ element: AXUIElement) -> Bool {
    AXUIElementPerformAction(element, kAXPressAction as CFString) == .success
}

func emit(_ payload: [String: Any]) {
    let file = evidence.appendingPathComponent("profile-removal-" + phase + ".json")
    var output = payload
    output["schema_version"] = 1
    output["expectedHost"] = expectedHost
    output["phase"] = phase
    output["targetPID"] = Int(pid)
    output["prepared_not_executed"] = true
    if let data = try? JSONSerialization.data(withJSONObject: output, options: [.prettyPrinted, .sortedKeys]) {
        try? data.write(to: file, options: .atomic)
    }
}

guard let running = NSRunningApplication(processIdentifier: pid), !running.isTerminated else {
    emit(["status": "blocked", "reason": "tracked synthetic application PID is unavailable"])
    exit(0)
}

if phase == "quit" {
    let terminated = running.terminate()
    emit(["status": terminated ? "observed" : "blocked", "gracefulTerminateRequested": terminated])
    exit(0)
}

guard phase == "mutate" || phase == "verify" else {
    emit(["status": "blocked", "reason": "unknown phase"])
    exit(2)
}

guard AXIsProcessTrusted() else {
    emit(["status": "blocked", "reason": "Accessibility permission is not granted"])
    exit(0)
}

_ = running.activate(options: [])
guard waitFor({ !windows().isEmpty }) else {
    emit(["status": "blocked", "reason": "application window did not become available"])
    exit(0)
}

let beforeTree = tree()
let hostNodesBefore = beforeTree.filter(hasHost)
let removeBefore = removeControls(beforeTree)
let beforeImage = screenshot("profile-removal-" + phase + "-before")

if phase == "verify" {
    let absent = hostNodesBefore.isEmpty && removeBefore.isEmpty
    let afterImage = screenshot("profile-removal-verify-readback")
    emit([
        "status": absent ? "passed" : "failed",
        "expected": "Removed disposable profile remains absent after fresh-process relaunch.",
        "actual": [
            "hostNodeCount": hostNodesBefore.count,
            "removeControlCount": removeBefore.count,
            "hostEvidence": snapshot(hostNodesBefore),
        ],
        "evidence": [beforeImage, afterImage].compactMap { $0 },
    ])
    exit(0)
}

guard removeBefore.count == 1 else {
    emit([
        "status": "blocked",
        "reason": "expected exactly one accessible Remove control anchored to the supplied disposable host before mutation",
        "actual": ["hostNodeCount": hostNodesBefore.count, "removeControlCount": removeBefore.count,
                   "hostEvidence": snapshot(hostNodesBefore)],
        "evidence": [beforeImage].compactMap { $0 },
    ])
    exit(0)
}

guard press(removeBefore[0]) else {
    emit(["status": "blocked", "reason": "accessible Remove control did not accept AXPress",
          "evidence": [beforeImage].compactMap { $0 }])
    exit(0)
}

guard waitFor({ !confirmationControls(tree()).isEmpty }) else {
    emit(["status": "blocked", "reason": "profile deletion confirmation was not uniquely accessible; mutation was not confirmed",
          "evidence": [beforeImage, screenshot("profile-removal-confirmation-unavailable")].compactMap { $0 }])
    exit(0)
}

let confirmation = confirmationControls(tree())
guard confirmation.count == 1, press(confirmation[0]) else {
    emit(["status": "blocked", "reason": "profile deletion confirmation was absent or ambiguous; no pass may be recorded",
          "actual": ["confirmationControlCount": confirmation.count],
          "evidence": [beforeImage, screenshot("profile-removal-confirmation")].compactMap { $0 }])
    exit(0)
}

let removed = waitFor({ tree().filter(hasHost).isEmpty && removeControls(tree()).isEmpty })
let afterTree = tree()
let afterImage = screenshot("profile-removal-mutated")
emit([
    "status": removed ? "passed" : "failed",
    "expected": "After explicit confirmation, the selected disposable server profile disappears from Settings.",
    "actual": [
        "hostNodeCount": afterTree.filter(hasHost).count,
        "removeControlCount": removeControls(afterTree).count,
        "hostEvidence": snapshot(afterTree.filter(hasHost)),
    ],
    "evidence": [beforeImage, afterImage].compactMap { $0 },
])
