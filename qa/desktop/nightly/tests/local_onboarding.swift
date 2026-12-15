// Offline AX boundary for the real driver's press handler. Done text can appear
// on completed phase rows even while the final button is disabled or absent.
typealias AXUIElement = String
var state = "success"
var started = false
var polls = 0
var presses: [String] = []
var harnessActions: [[String: Any]] = []
func allElements() -> [String] {
  if !started { return ["Next"] }
  return ["phase-done"] + (state == "text-only" ? [] : ["Done"])
}
func role(_ e: String) -> String { e == "phase-done" ? "AXStaticText" : "AXButton" }
func labels(_ e: String) -> [String] { [e == "phase-done" ? "Done" : e] }
func visibleStrings(_ e: String) -> [String] { labels(e) }
func matches(_ text: String, _ wanted: [String], contains: Bool) -> Bool {
  wanted.contains { contains ? text.contains($0) : text == $0 }
}
func isEnabled(_ e: String) -> Bool {
  if e != "Done" { return true }
  polls += 1
  return state == "success" && polls >= 3
}
func press(_ e: String) -> String? {
  presses.append(e)
  if e == "Next" { started = true }
  return "ax"
}
func waitFor(_ seconds: Double, _ condition: () -> Bool) -> Bool {
  for _ in 0..<4 { if condition() { return true } }
  return false
}
func allTexts() -> [String] { allElements().flatMap { labels($0) } }
struct CGPoint { let x, y: Double }
func frame(_ e: String) -> (midX: Double, midY: Double)? { nil }
func activate() -> Bool { true }
func clickAt(_ p: CGPoint) -> Bool { presses.append("unsafe-ocr-click"); return true }
func ocr() -> [(text: String, point: CGPoint)] { [("Done", CGPoint(x: 0, y: 0))] }
struct Date {}
struct ISO8601DateFormatter { func string(from: Date) -> String { "fixture-time" } }
func replay(_ steps: [[String: Any]], scenario: String) {
  state = scenario; started = false; polls = 0; presses = []; harnessActions = []
  var outcome = "completed"
  for step in steps {
    let (ok, detail) = execute(step)
    if !ok { outcome = detail["reason"] as? String ?? "failed"; break }
  }
  print(([outcome] + presses).joined(separator: "|"))
}
