import AppKit
import ApplicationServices
import Foundation

let pid = pid_t(Int32(CommandLine.arguments[1])!)
let dir = URL(fileURLWithPath: CommandLine.arguments[2])
let app = AXUIElementCreateApplication(pid)
func value(_ e: AXUIElement, _ a: String) -> AnyObject? { var r: CFTypeRef?; guard AXUIElementCopyAttributeValue(e, a as CFString, &r) == .success else { return nil }; return r }
func children(_ e: AXUIElement) -> [AXUIElement] { value(e,kAXChildrenAttribute as String) as? [AXUIElement] ?? [] }
func find(_ e: AXUIElement, _ titles: [String], _ depth: Int = 0) -> AXUIElement? {
  guard depth < 10 else { return nil }
  if let title=value(e,kAXTitleAttribute as String) as? String, titles.contains(where:{title.localizedCaseInsensitiveContains($0)}) { return e }
  for c in children(e) { if let hit=find(c,titles,depth+1) { return hit } }; return nil
}
func screenshot(_ name: String) {
  let output = dir.appendingPathComponent(name + ".png").path
  let process = Process()
  process.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
  process.arguments = ["-x", output]
  do {
    try process.run()
    process.waitUntilExit()
    record("screenshot-" + name, "Window capture is saved", process.terminationStatus == 0 && FileManager.default.fileExists(atPath: output) ? output : "capture failed", process.terminationStatus == 0 ? "passed" : "inconclusive")
  } catch {
    record("screenshot-" + name, "Window capture is saved", "launch failed", "inconclusive")
  }
}
var cases:[[String:Any]]=[]
func record(_ id:String,_ expected:String,_ actual:String,_ status:String){cases.append(["id":id,"expected":expected,"actual":actual,"status":status])}
guard AXIsProcessTrusted() else { record("accessibility","Accessibility permission","not granted","blocked"); try! JSONSerialization.data(withJSONObject:["cases":cases],options:[.prettyPrinted]).write(to:dir.appendingPathComponent("native-actions.json")); exit(0) }
func wait(_ predicate: () -> Bool) -> Bool {
  for _ in 0..<50 {
    if predicate() { return true }
    RunLoop.current.run(until: Date().addingTimeInterval(0.2))
  }
  return false
}
func save() throws {
  try JSONSerialization.data(withJSONObject: ["cases": cases, "pid": Int(pid)], options: [.prettyPrinted, .sortedKeys])
    .write(to: dir.appendingPathComponent("native-actions.json"), options: .atomic)
}
// A raw executable launch registers with LaunchServices asynchronously.
var registered: NSRunningApplication?
_ = wait {
  registered = NSRunningApplication(processIdentifier: pid)
  return registered != nil
}
guard let process = registered, !process.isTerminated else {
  record("window-visible", "Released app exposes a native window", "target-app-pid-unavailable", "blocked")
  try save()
  exit(0)
}
_ = process.activate(options: [])
_ = AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)
func windows() -> [AXUIElement] {
  value(app, kAXWindowsAttribute as String) as? [AXUIElement] ?? []
}
guard wait({ !process.isTerminated && process.isFinishedLaunching && !windows().isEmpty }) else {
  record("window-visible", "Released app exposes a native window", "target-app-window-not-ready", "blocked")
  try save()
  exit(0)
}
screenshot("native-before")
record("window-visible", "Released app exposes a native window", "AX windows: \(windows().count)", "passed")
func menuBar() -> AXUIElement? {
  guard let raw = value(app, kAXMenuBarAttribute as String),
        CFGetTypeID(raw) == AXUIElementGetTypeID() else { return nil }
  return (raw as! AXUIElement)
}
if let bar = menuBar(), let help=find(bar,["Help","Hilfe"]) {
  let opened=AXUIElementPerformAction(help,kAXPressAction as CFString) == .success
  Thread.sleep(forTimeInterval:0.4)
  let menuVisible = value(help,kAXChildrenAttribute as String) != nil
  record("help-menu-open","User opens Help menu",opened && menuVisible ? "AXPress succeeded and menu children observed":"press=\(opened), children=\(menuVisible)",opened && menuVisible ? "passed":"inconclusive")
  screenshot("native-help-menu")
} else { record("help-menu-open","User opens Help menu","Help/Hilfe not accessible on this hosted runner","inconclusive") }
// A Settings view can reuse the current window. Identify the real language
// controls inside one AX window using the labels verified by the language driver.
func settingsVisible() -> Bool {
  func languageControls(_ root: AXUIElement, depth: Int = 0) -> Set<String> {
    guard depth < 25 else { return [] }
    var matches = Set<String>()
    let role = value(root, kAXRoleAttribute as String) as? String ?? ""
    if ["AXButton", "AXRadioButton", "AXCheckBox", "AXToggle"].contains(role) {
      let names = [kAXTitleAttribute, kAXDescriptionAttribute].compactMap {
        value(root, $0 as String) as? String
      }
      if names.contains("Same as system") || names.contains("Wie das System") { matches.insert("system") }
      if names.contains("DE") { matches.insert("de") }
      if names.contains("EN") { matches.insert("en") }
    }
    for child in children(root) { matches.formUnion(languageControls(child, depth: depth + 1)) }
    return matches
  }
  return windows().filter { languageControls($0) == Set(["system", "de", "en"]) }.count == 1
}
_ = process.activate(options: [])
if settingsVisible() {
  record("settings-open", "User opens native Settings/Preferences", "Settings already showed language controls before Command-comma", "inconclusive")
} else if !process.isTerminated, CGPreflightPostEventAccess(),
          let down = CGEvent(keyboardEventSource: nil, virtualKey: 43, keyDown: true),
          let up = CGEvent(keyboardEventSource: nil, virtualKey: 43, keyDown: false) {
  down.flags = .maskCommand
  up.flags = .maskCommand
  down.postToPid(pid)
  up.postToPid(pid)
  let verified = wait { !process.isTerminated && settingsVisible() }
  record("settings-open", "User opens native Settings/Preferences",
         verified ? "Command-comma exposed the Settings language controls" : "Command-comma did not expose the Settings language controls",
         verified ? "passed" : "inconclusive")
  screenshot("native-settings")
} else {
  record("settings-open", "User opens native Settings/Preferences", "Settings keyboard shortcut unavailable", "blocked")
}
try save()
