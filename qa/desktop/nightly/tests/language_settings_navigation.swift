// OS-boundary doubles for replaying the real navigation branch without AppKit.
struct NSNull {}
var activationWorks = true
var sameProcess = true
var sameBundle = true
var visible = true
var renders = true
var foreground = true
var opened = false
var settings = false
var calls: [String] = []
var menuCount = 1
var menuEnabled = true
var settingsRenders = true
var menuPressWorks = true
func openSettingsMenu() -> [String: Any] {
  calls.append("menu")
  let status = settingsMenuStatus(count: menuCount, enabled: menuEnabled)
  if status == "ready" && menuPressWorks { settings = settingsRenders }
  return ["status": status == "ready" ? (menuPressWorks ? "pressed" : "press-failed") : status, "matches": menuCount, "enabled": menuEnabled]
}
func openTestedEntry(_ timeout: Double) -> [String: Any] {
  calls.append("open-entry")
  opened = activationWorks
  return ["completed": activationWorks, "error": false,
    "same_process": sameProcess, "same_bundle": sameBundle]
}
func activate() -> Bool { calls.append("activate"); return foreground }
func enableAccessibility() {}
func pidWindows() -> [Int] { visible ? [1] : [] }
func settingsSurface() -> [String: Any] {
  let markers = settings ? ["launch-at-login", "notifications"] : (opened && renders ? ["welcome"] : [])
  return ["observed": settings, "windows": [["markers": markers, "roles": ["AXWindow": 1, "AXGroup": 9, "AXButton": 3]]]]
}
func diagnosticDetail(_ missing: String) -> [String: Any] { ["first_missing": missing] }
func waitFor(_ timeout: Double, _ condition: () -> Bool) -> Bool {
  for _ in 0..<3 { if condition() { return true } }
  return false
}
var lastOCRObservations: [[String: Any]] = [["status": "recognized", "text_count": 0]]
func ocr() -> [(text: String, point: Int)] { [] }
func settingsMarkers(_ texts: [String]) -> [String] { [] }
func replay(_ name: String, activation: Bool = true, same: Bool = true, bundle: Bool = true,
            window: Bool = true, content: Bool = true, front: Bool = true, count: Int = 1, enabled: Bool = true, renderSettings: Bool = true, pressWorks: Bool = true) {
  menuPressWorks = pressWorks; menuCount = count; menuEnabled = enabled; settingsRenders = renderSettings
  activationWorks = activation; sameProcess = same; sameBundle = bundle; visible = window
  renders = content; foreground = front; opened = false; settings = false; calls = []
  let (ok, detail) = executeNavigation()
  let diagnostic = detail["language_diagnostics"] as? [String: Any] ?? [:]
  if !content && window && activation && same && bundle && front {
    let entry = diagnostic["entry_surface"] as? [String: Any] ?? [:]
    precondition(entry["observed"] as? Bool == false)
  }
  if diagnostic["first_missing"] as? String == "settings-surface" {
    let capture = diagnostic["visual_capture"] as? [[String: Any]] ?? []
    precondition(capture.count == 1)
    precondition(capture[0]["status"] as? String == "recognized")
  }
  print(([name, ok ? "pass" : "inconclusive", diagnostic["first_missing"] as? String ?? "missing"] + calls).joined(separator: "|"))
}
