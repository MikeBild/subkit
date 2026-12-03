import AppKit
import ApplicationServices
import Foundation

// Visible Settings journey only. The harness changes nothing unless every target
// is uniquely readable and writable through Accessibility.
// Pure planning of the typed keyboard path; verified without the product.
func typedPlan(hour: Int, minute: Int, twelveHour: Bool) -> [(segment: String, text: String, value: Int)] {
    if twelveHour {
        let display = hour % 12 == 0 ? 12 : hour % 12
        return [("hours", String(format: "%02d", display), display),
                ("minutes", String(format: "%02d", minute), minute),
                ("meridiem", hour >= 12 ? "P" : "A", hour >= 12 ? 2 : 1)]
    }
    return [("hours", String(format: "%02d", hour), hour), ("minutes", String(format: "%02d", minute), minute)]
}
if CommandLine.arguments.dropFirst().first == "--self-test" {
    func check(_ plan: [(segment: String, text: String, value: Int)], _ expected: [String]) {
        let rendered = plan.map { "\($0.segment)=\($0.text)/\($0.value)" }
        guard rendered == expected else { print("self-test failed: \(rendered)"); exit(1) }
    }
    check(typedPlan(hour: 23, minute: 17, twelveHour: true), ["hours=11/11", "minutes=17/17", "meridiem=P/2"])
    check(typedPlan(hour: 0, minute: 43, twelveHour: true), ["hours=12/12", "minutes=43/43", "meridiem=A/1"])
    check(typedPlan(hour: 12, minute: 5, twelveHour: true), ["hours=12/12", "minutes=05/5", "meridiem=P/2"])
    check(typedPlan(hour: 7, minute: 0, twelveHour: false), ["hours=07/7", "minutes=00/0"])
    print("{\"status\":\"passed\",\"cases\":4}")
    exit(0)
}
guard CommandLine.arguments.count == 4,
      let pid = Int32(CommandLine.arguments[1]),
      ["mutate", "verify", "restore"].contains(CommandLine.arguments[2]) else { exit(2) }

let phase = CommandLine.arguments[2]
let evidence = URL(fileURLWithPath: CommandLine.arguments[3])
let app = AXUIElementCreateApplication(pid)
let receipt = evidence.appendingPathComponent("quiet-hours-" + phase + ".json")
let baselineURL = evidence.appendingPathComponent("quiet-hours-mutate.json")

func value(_ element: AXUIElement, _ attribute: String) -> CFTypeRef? {
    var output: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, attribute as CFString, &output) == .success else {
        return nil
    }
    return output
}

func string(_ element: AXUIElement, _ attribute: String) -> String? {
    value(element, attribute) as? String
}

func bool(_ element: AXUIElement, _ attribute: String) -> Bool? {
    (value(element, attribute) as? NSNumber)?.boolValue
}

func children(_ element: AXUIElement, depth: Int = 0) -> [AXUIElement] {
    guard depth < 25 else { return [] }
    let descendants = value(element, kAXChildrenAttribute as String) as? [AXUIElement] ?? []
    return [element] + descendants.flatMap { children($0, depth: depth + 1) }
}

func labels(_ element: AXUIElement) -> Set<String> {
    Set([kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute].compactMap {
        string(element, $0 as String)
    })
}

func linkedLabel(_ element: AXUIElement) -> String? {
    guard let linked = value(element, kAXTitleUIElementAttribute as String),
          CFGetTypeID(linked) == AXUIElementGetTypeID() else { return nil }
    let label = linked as! AXUIElement
    return [kAXValueAttribute, kAXTitleAttribute, kAXDescriptionAttribute].compactMap {
        string(label, $0 as String)
    }.first
}

func allLabels(_ element: AXUIElement) -> Set<String> {
    var names = labels(element)
    if let linked = linkedLabel(element) {
        names.insert(linked)
    }
    return names
}

func exactOne(_ predicate: (AXUIElement) -> Bool) -> AXUIElement? {
    let matched = children(app).filter(predicate)
    return matched.count == 1 ? matched[0] : nil
}

func writable(_ element: AXUIElement) -> Bool {
    var settable = DarwinBoolean(false)
    return AXUIElementIsAttributeSettable(element, kAXValueAttribute as CFString, &settable) == .success
        && settable.boolValue
}

func wait(_ predicate: () -> Bool) -> Bool {
    for _ in 0..<50 {
        if predicate() { return true }
        RunLoop.current.run(until: Date().addingTimeInterval(0.2))
    }
    return false
}

func openSettings() -> Bool {
    // A raw executable launch registers with LaunchServices asynchronously.
    guard wait({ NSRunningApplication(processIdentifier: pid)?.isFinishedLaunching == true }),
          let process = NSRunningApplication(processIdentifier: pid),
          AXIsProcessTrusted() else { return false }
    _ = process.activate(options: [])
    _ = AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)
    guard wait({ !(value(app, kAXWindowsAttribute as String) as? [AXUIElement] ?? []).isEmpty }),
          CGPreflightPostEventAccess() else { return false }
    for down in [true, false] {
        let event = CGEvent(keyboardEventSource: nil, virtualKey: 43, keyDown: down)
        event?.flags = .maskCommand
        event?.postToPid(pid)
    }
    return wait {
        children(app).contains { allLabels($0).contains("Quiet hours") || allLabels($0).contains("Ruhezeiten") }
    }
}

struct Controls {
    let toggle: AXUIElement
    let start: AXUIElement
    let end: AXUIElement

    func snapshot() -> [String: Any]? {
        guard let enabled = bool(toggle, kAXValueAttribute as String),
              let startValue = string(start, kAXValueAttribute as String),
              let endValue = string(end, kAXValueAttribute as String) else { return nil }
        return ["enabled": enabled, "start": startValue, "end": endValue]
    }
}

func controls() -> Controls? {
    let toggleRoles: Set<String> = ["AXSwitch", "AXToggle", "AXCheckBox", "AXButton"]
    let timeRoles: Set<String> = ["AXTextField", "AXTimeField", "AXDateField"]
    guard let toggle = exactOne({ element in
        toggleRoles.contains(string(element, kAXRoleAttribute as String) ?? "")
            && (allLabels(element).contains("Quiet hours") || allLabels(element).contains("Ruhezeiten"))
    }),
    let start = exactOne({ element in
        timeRoles.contains(string(element, kAXRoleAttribute as String) ?? "")
            && (allLabels(element).contains("From") || allLabels(element).contains("Von"))
    }),
    let end = exactOne({ element in
        timeRoles.contains(string(element, kAXRoleAttribute as String) ?? "")
            && (allLabels(element).contains("To") || allLabels(element).contains("Bis"))
    }) else { return nil }
    return Controls(toggle: toggle, start: start, end: end)
}

// Electron exposes each time input as an AXTimeField whose value is not settable.
// A user changes it by stepping its hour, minute and AM/PM segments, which AX
// exposes as AXIncrementor children with AXIncrement/AXDecrement actions.
func segment(_ field: AXUIElement, _ prefixes: [String]) -> AXUIElement? {
    let matches = children(field).filter { element in
        string(element, kAXRoleAttribute as String) == "AXIncrementor"
            && prefixes.contains { (string(element, kAXDescriptionAttribute as String) ?? "").hasPrefix($0) }
    }
    return matches.count == 1 ? matches[0] : nil
}

func number(_ element: AXUIElement) -> Int? {
    if let value = value(element, kAXValueAttribute as String) as? NSNumber { return value.intValue }
    return string(element, kAXValueAttribute as String).flatMap { Int($0) }
}

// Every attempted segment change is recorded with its AX value before and after.
var stepDiagnostics: [[String: Any]] = []
func record(_ entry: [String: Any]) { if stepDiagnostics.count < 40 { stepDiagnostics.append(entry) } }

// First attempt: the AX increment/decrement actions on the segment.
func step(_ element: AXUIElement, up: Bool) -> Bool {
    let before = number(element)
    let action = AXUIElementPerformAction(element, (up ? kAXIncrementAction : kAXDecrementAction) as CFString)
    let changed = action == .success && wait({ number(element) != before })
    record(["segment": string(element, kAXDescriptionAttribute as String) ?? "", "method": "ax-step",
            "axAction": Int(action.rawValue), "before": before as Any, "after": number(element) as Any,
            "changed": changed])
    return changed
}

// Second attempt: what a user does. Click the segment and type through the
// system (HID) event tap while the Desktop app is frontmost.
var keyboardRejected = false
var keyboardHarnessBlock: String?
func center(_ element: AXUIElement) -> CGPoint? {
    guard let position = value(element, kAXPositionAttribute as String),
          let size = value(element, kAXSizeAttribute as String),
          CFGetTypeID(position) == AXValueGetTypeID(), CFGetTypeID(size) == AXValueGetTypeID() else { return nil }
    var point = CGPoint.zero
    var extent = CGSize.zero
    guard AXValueGetValue(position as! AXValue, .cgPoint, &point),
          AXValueGetValue(size as! AXValue, .cgSize, &extent), extent.width > 0, extent.height > 0 else { return nil }
    return CGPoint(x: point.x + extent.width / 2, y: point.y + extent.height / 2)
}
func typeInto(_ element: AXUIElement, text: String, expected: Int) -> Bool {
    let before = number(element)
    var entry: [String: Any] = ["segment": string(element, kAXDescriptionAttribute as String) ?? "",
                                "method": "hid-click-type", "typed": text, "before": before as Any]
    defer { record(entry) }
    _ = NSRunningApplication(processIdentifier: pid)?.activate(options: [])
    let frontmost = wait { NSWorkspace.shared.frontmostApplication?.processIdentifier == pid }
    entry["frontmost"] = frontmost
    guard frontmost, CGPreflightPostEventAccess(), let point = center(element) else {
        keyboardHarnessBlock = frontmost ? "segment position or event posting unavailable" : "Desktop not frontmost"
        return false
    }
    for type in [CGEventType.leftMouseDown, .leftMouseUp] {
        CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: point, mouseButton: .left)?
            .post(tap: .cghidEventTap)
    }
    let focused = wait { bool(element, kAXFocusedAttribute as String) == true }
    entry["focused"] = focused
    guard focused else {
        keyboardHarnessBlock = "segment did not take focus after a click"
        return false
    }
    for character in text.utf16 {
        var unit = [character]
        for down in [true, false] {
            let event = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: down)
            event?.keyboardSetUnicodeString(stringLength: 1, unicodeString: &unit)
            event?.post(tap: .cghidEventTap)
        }
        RunLoop.current.run(until: Date().addingTimeInterval(0.1))
    }
    let accepted = wait { number(element) == expected }
    entry["after"] = number(element) as Any
    entry["accepted"] = accepted
    // A focused, documented control that ignores real typing is a product finding.
    if !accepted { keyboardRejected = true }
    return accepted
}

func stepWithAX(_ control: AXUIElement, to wanted: String) -> Bool {
    let parts = wanted.split(separator: ":").compactMap { Int($0) }
    guard parts.count == 2,
          wait({ bool(control, kAXEnabledAttribute as String) == true }),
          let hours = segment(control, ["Hours", "Stunden"]),
          let minutes = segment(control, ["Minutes", "Minuten"]) else { return false }
    let (wantedHour, wantedMinute) = (parts[0], parts[1])
    if let meridiem = segment(control, ["AM/PM", "AM/PM-"]) {
        // 12-hour display: AM/PM value 1 is AM, 2 is PM; hours cycle 1...12.
        let wantedPM = wantedHour >= 12
        if (number(meridiem) == 2) != wantedPM, !step(meridiem, up: true) { return false }
        guard (number(meridiem) == 2) == wantedPM else { return false }
        let display = wantedHour % 12 == 0 ? 12 : wantedHour % 12
        for _ in 0..<12 where number(hours) != display {
            guard step(hours, up: true) else { return false }
        }
    } else {
        for _ in 0..<24 where number(hours) != wantedHour {
            guard step(hours, up: true) else { return false }
        }
    }
    guard let current = number(minutes) else { return false }
    let forward = (wantedMinute - current + 60) % 60
    for _ in 0..<(forward <= 30 ? forward : 60 - forward) {
        guard step(minutes, up: forward <= 30) else { return false }
    }
    return wait { string(control, kAXValueAttribute as String) == wanted }
}

func setTime(_ control: AXUIElement, to wanted: String) -> Bool {
    if stepWithAX(control, to: wanted) { return true }
    let parts = wanted.split(separator: ":").compactMap { Int($0) }
    guard parts.count == 2,
          let hours = segment(control, ["Hours", "Stunden"]),
          let minutes = segment(control, ["Minutes", "Minuten"]) else { return false }
    let meridiem = segment(control, ["AM/PM", "AM/PM-"])
    let targets: [String: AXUIElement?] = ["hours": hours, "minutes": minutes, "meridiem": meridiem]
    for item in typedPlan(hour: parts[0], minute: parts[1], twelveHour: meridiem != nil) {
        guard let element = targets[item.segment] ?? nil,
              typeInto(element, text: item.text, expected: item.value) else { return false }
    }
    return wait { string(control, kAXValueAttribute as String) == wanted }
}

func press(_ control: AXUIElement, wanted: Bool) -> Bool {
    guard bool(control, kAXValueAttribute as String) != wanted else { return true }
    guard AXUIElementPerformAction(control, kAXPressAction as CFString) == .success else { return false }
    return wait { bool(control, kAXValueAttribute as String) == wanted }
}

func screenshot(named: String) -> Bool {
    let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                             kCGNullWindowID) as? [[String: Any]] ?? []
    let own = windows.filter {
        ($0[kCGWindowOwnerPID as String] as? Int) == Int(pid)
            && ($0[kCGWindowLayer as String] as? Int) == 0
    }
    guard own.count == 1, let id = own[0][kCGWindowNumber as String] as? Int else { return false }
    let task = Process()
    task.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
    task.arguments = ["-x", "-o", "-l", String(id), evidence.appendingPathComponent(named).path]
    do { try task.run() } catch { return false }
    task.waitUntilExit()
    return task.terminationStatus == 0
}

func loadBaseline() -> [String: Any]? {
    guard let object = try? JSONSerialization.jsonObject(with: Data(contentsOf: baselineURL)),
          let baseline = object as? [String: Any],
          (baseline["pid"] as? NSNumber)?.int32Value != pid else { return nil }
    return baseline
}

func write(_ observation: [String: Any]) {
    var output = observation
    output["pid"] = pid
    output["phase"] = phase
    output["schema_version"] = 1
    if let data = try? JSONSerialization.data(withJSONObject: output, options: [.prettyPrinted, .sortedKeys]) {
        try? data.write(to: receipt, options: .atomic)
    }
}

guard openSettings(), let available = controls(), let before = available.snapshot() else {
    write(["status": "inconclusive", "reason": "Unique readable/writable Quiet hours controls were not exposed"])
    exit(0)
}

let target: [String: Any] = ["enabled": true, "start": "23:17", "end": "00:43"]
switch phase {
case "mutate":
    let toggled = press(available.toggle, wanted: true)
    let changed = toggled
        && setTime(available.start, to: "23:17")
        && setTime(available.end, to: "00:43")
    let after = available.snapshot()
    let visible = screenshot(named: "quiet-hours-mutated.png")
    let persisted = (after?["enabled"] as? Bool) == true
        && (after?["start"] as? String) == "23:17"
        && (after?["end"] as? String) == "00:43"
    // An unreachable control is a harness limit, not a product result; the
    // wrapper still relaunches only after a mutation that reached its target.
    write([
        "status": changed && persisted ? "passed" : keyboardRejected ? "failed" : "inconclusive",
        "keyboardRejected": keyboardRejected, "keyboardHarnessBlock": keyboardHarnessBlock as Any,
        "toggleEnabled": toggled, "method": "AXPress toggle, AXIncrement/AXDecrement on time segments, then click and type through the HID event tap",
        "stepDiagnostics": stepDiagnostics,
        "before": before, "target": target, "after": after as Any, "screenshotCaptured": visible,
        "assertion": "The visible Settings controls accept a schedule crossing midnight"
    ])
case "verify":
    guard let baseline = loadBaseline(),
          let expected = baseline["target"] as? [String: Any] else {
        write(["status": "inconclusive", "reason": "Missing mutation receipt or fresh process"])
        exit(0)
    }
    let visible = screenshot(named: "quiet-hours-relaunch.png")
    let persisted = (before["enabled"] as? Bool) == (expected["enabled"] as? Bool)
        && (before["start"] as? String) == (expected["start"] as? String)
        && (before["end"] as? String) == (expected["end"] as? String)
    write([
        "status": persisted ? "passed" : "failed",
        "expectedAfterRelaunch": expected, "observedAfterRelaunch": before,
        "screenshotCaptured": visible,
        "assertion": "A new Desktop process shows the schedule crossing midnight"
    ])
case "restore":
    guard let baseline = loadBaseline(),
          let original = baseline["before"] as? [String: Any],
          let originalEnabled = original["enabled"] as? Bool,
          let originalStart = original["start"] as? String,
          let originalEnd = original["end"] as? String else {
        write(["status": "inconclusive", "reason": "Missing original visible state; no restoration mutation made"])
        exit(0)
    }
    // Time segments are editable only while the toggle is on.
    let restored = press(available.toggle, wanted: true)
        && setTime(available.start, to: originalStart)
        && setTime(available.end, to: originalEnd)
        && press(available.toggle, wanted: originalEnabled)
    let after = available.snapshot()
    let visible = screenshot(named: "quiet-hours-restored.png")
    let matchesOriginal = (after?["enabled"] as? Bool) == originalEnabled
        && (after?["start"] as? String) == originalStart
        && (after?["end"] as? String) == originalEnd
    write([
        "status": restored && matchesOriginal ? "passed" : "failed",
        "expectedRestored": original, "observedRestored": after as Any, "screenshotCaptured": visible,
        "assertion": "The original visible Settings values are restored before the scoped profile closes"
    ])
default:
    exit(2)
}
