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
  return ["observed": settings, "windows": [["markers": markers]]]
}
func diagnosticDetail(_ missing: String) -> [String: Any] { ["first_missing": missing] }
func CGPreflightPostEventAccess() -> Bool { true }
func key(_ name: String, modifiers: [String]) -> Bool {
  calls.append("shortcut"); settings = true; return true
}
func waitFor(_ timeout: Double, _ condition: () -> Bool) -> Bool {
  for _ in 0..<3 { if condition() { return true } }
  return false
}
func ocr() -> [(text: String, point: Int)] { [] }
func settingsMarkers(_ texts: [String]) -> [String] { [] }
func replay(_ name: String, activation: Bool = true, same: Bool = true, bundle: Bool = true,
            window: Bool = true, content: Bool = true, front: Bool = true) {
  activationWorks = activation; sameProcess = same; sameBundle = bundle; visible = window
  renders = content; foreground = front; opened = false; settings = false; calls = []
  let (ok, detail) = executeNavigation()
  let diagnostic = detail["language_diagnostics"] as? [String: Any] ?? [:]
  print(([name, ok ? "pass" : "inconclusive", diagnostic["first_missing"] as? String ?? "missing"] + calls).joined(separator: "|"))
}
