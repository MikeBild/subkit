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
var needsRecovery = false
var recovered = false
var recoveryWorks = true
var writeFails = false
var identityValid = true
var clock = 0.0
var unrelatedWeb = false
var expireDuringOpen = false
var loseIdentityAfterOff = false
var failOnWrite = false
func navigationNow() -> Double { clock }
func recoveryPause(_ seconds: Double) { clock += seconds }
func testedIdentityMatches() -> Bool { identityValid }
func setManualAccessibility(_ enabled: Bool) -> Int {
  calls.append(enabled ? "ax-on" : "ax-off")
  if !enabled && loseIdentityAfterOff { identityValid = false }
  if writeFails || (enabled && failOnWrite) { return -25204 }
  if enabled { recovered = true }
  return 0
}
func openSettingsMenu() -> [String: Any] {
  calls.append("menu")
  let status = settingsMenuStatus(count: menuCount, enabled: menuEnabled)
  if status == "ready" && menuPressWorks { settings = settingsRenders }
  return ["status": status == "ready" ? (menuPressWorks ? "pressed" : "press-failed") : status, "matches": menuCount, "enabled": menuEnabled]
}
func openTestedEntry(_ timeout: Double) -> [String: Any] {
  calls.append("open-entry")
  opened = activationWorks
  if expireDuringOpen { clock += 11 }
  return ["completed": activationWorks, "error": false,
    "same_process": sameProcess, "same_bundle": sameBundle]
}
func activate() -> Bool { calls.append("activate"); return foreground }
func enableAccessibility() {}
func pidWindows() -> [Int] { visible ? [1] : [] }
func settingsSurface() -> [String: Any] {
  let shown = settings && (!needsRecovery || (recovered && recoveryWorks))
  let markers = shown ? ["launch-at-login", "notifications"] : (opened && renders ? ["welcome"] : [])
  return ["observed": shown, "web_area": shown || (recovered && unrelatedWeb), "windows": [["markers": markers, "roles": ["AXWindow": 1, "AXGroup": 9, "AXButton": 3, "AXWebArea": (shown || (recovered && unrelatedWeb)) ? 1 : 0]]]]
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
  clock = 0
  let (ok, detail) = executeNavigation()
  let diagnostic = detail["language_diagnostics"] as? [String: Any] ?? [:]
  if needsRecovery {
    let rows = diagnostic["ax_recovery"] as? [[String: Any]] ?? []
    precondition(rows.count <= 3)
    if name == "recovered" {
      precondition(rows.count == 1)
      precondition((rows[0]["before"] as? [String: Int])?["web_areas"] == 0)
      precondition((rows[0]["after"] as? [String: Int])?["web_areas"] == 1)
      precondition((rows[0]["after"] as? [String: Int])?["markers"] == 2)
      precondition(rows[0]["off_status"] as? Int == 0 && rows[0]["on_status"] as? Int == 0)
    }
    if expireDuringOpen { precondition(rows.isEmpty) }
  }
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

func recoveryReplay(_ name: String, works: Bool = true, valid: Bool = true, fails: Bool = false, unrelated: Bool = false, expired: Bool = false, lost: Bool = false, onFails: Bool = false) {
  unrelatedWeb = unrelated; expireDuringOpen = expired; loseIdentityAfterOff = lost; failOnWrite = onFails
  needsRecovery = true; recovered = false; recoveryWorks = works
  identityValid = valid; writeFails = fails
  replay(name, content: false)
  needsRecovery = false; identityValid = true; writeFails = false
  unrelatedWeb = false; expireDuringOpen = false; loseIdentityAfterOff = false; failOnWrite = false
}
