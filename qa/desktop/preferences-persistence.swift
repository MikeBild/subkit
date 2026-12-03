import AppKit
import ApplicationServices
import Foundation

// Run once per phase, against a PID owned by the isolated hosted runner.
guard CommandLine.arguments.count == 4,
      let pid = Int32(CommandLine.arguments[1]) else { exit(2) }
let phase = CommandLine.arguments[2]
let folder = URL(fileURLWithPath: CommandLine.arguments[3])
let app = AXUIElementCreateApplication(pid)
let phaseURL = folder.appendingPathComponent("preference-" + phase + ".json")
func save(_ result: [String: Any]) throws {
    var observation = result
    observation["pid"] = pid
    try JSONSerialization.data(withJSONObject: observation, options: [.prettyPrinted, .sortedKeys])
        .write(to: phaseURL, options: .atomic)
}
func attribute(_ e: AXUIElement, _ key: String) -> AnyObject? {
    var result: CFTypeRef?
    guard AXUIElementCopyAttributeValue(e, key as CFString, &result) == .success else { return nil }
    return result
}
func controls(_ root: AXUIElement, depth: Int = 0) -> [AXUIElement] {
    guard depth < 25 else { return [] }
    let children = attribute(root, kAXChildrenAttribute as String) as? [AXUIElement] ?? []
    return [root] + children.flatMap { controls($0, depth: depth + 1) }
}
let options = ["system": ["Same as system", "Wie das System"], "de": ["DE"], "en": ["EN"]]
func option(_ name: String) -> AXUIElement? {
    let labels = options[name] ?? []
    return controls(app).first { e in
        let role = attribute(e, kAXRoleAttribute as String) as? String ?? ""
        return ["AXButton","AXRadioButton","AXCheckBox","AXToggle"].contains(role) &&
            [kAXTitleAttribute, kAXDescriptionAttribute].contains {
                labels.contains(attribute(e, $0 as String) as? String ?? "")
            }
    }
}
func selected() -> String? {
    let names = options.keys.filter { key in
        guard let e = option(key) else { return false }
        return [kAXValueAttribute, kAXSelectedAttribute].contains {
            (attribute(e, $0 as String) as? NSNumber)?.boolValue == true
        }
    }
    return names.count == 1 ? names.first : nil
}
func wait(_ predicate: () -> Bool) -> Bool {
    for _ in 0..<50 {
        if predicate() { return true }
        RunLoop.current.run(until: Date().addingTimeInterval(0.2))
    }
    return false
}
func choose(_ name: String) -> Bool {
    guard let control = option(name),
          AXUIElementPerformAction(control, kAXPressAction as CFString) == .success else { return false }
    return wait { selected() == name }
}
func run() throws -> [String: Any] {
    guard AXIsProcessTrusted(), wait({ NSRunningApplication(processIdentifier: pid)?.isFinishedLaunching == true }),
          let process = NSRunningApplication(processIdentifier: pid) else {
        return ["status": "inconclusive", "reason": "No ready application or Accessibility access"]
    }
    _ = process.activate(options: [])
    _ = AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)
    guard wait({ !(attribute(app, kAXWindowsAttribute as String) as? [AXUIElement] ?? []).isEmpty })
        else { return ["status": "inconclusive", "reason": "Window unavailable"] }
    for down in [true, false] {
        let event = CGEvent(keyboardEventSource: nil, virtualKey: 43, keyDown: down)
        event?.flags = .maskCommand
        event?.postToPid(pid)
    }
    guard wait({ selected() != nil }), let current = selected() else {
        return ["status": "inconclusive", "reason": "Cannot read a unique selected language in Settings"]
    }
    if phase == "mutate" {
        let target = current == "de" ? "en" : "de"
        return ["status": choose(target) ? "passed" : "failed", "original": current, "target": target,
                "observedAfterChange": selected() ?? "unavailable"]
    }
    let baseline = try JSONSerialization.jsonObject(with: Data(contentsOf:
        folder.appendingPathComponent("preference-mutate.json"))) as? [String: Any]
    guard phase == "verify", let original = baseline?["original"] as? String,
          let target = baseline?["target"] as? String,
          (baseline?["pid"] as? NSNumber)?.int32Value != pid else {
        return ["status": "inconclusive", "reason": "Missing independently observed baseline or fresh PID"]
    }
    let restored = choose(original)
    return ["status": current == target && restored ? "passed" : "failed", "expectedOnReopen": target,
            "observedOnReopen": current, "restoredOriginal": restored]
}
if phase == "quit" {
    guard let process = NSRunningApplication(processIdentifier: pid) else { exit(0) }
    exit(process.terminate() ? 0 : 1)
}
try save(run())
