// Only OS AX primitives are replaced: the selector and readback run from driver.swift.
typealias AXUIElement = String
var order: [String] = []
var opened = false
var works = true
var exact = true
var applicationDialog = false
var presses: [String] = []
var captures: [String: Any] = [:]
func allElements() -> [String] { order }
func role(_ e: String) -> String { e.hasPrefix("sheet") ? "AXGroup" : (e.contains("details") ? "AXButton" : "AXStaticText") }
func subrole(_ e: String) -> String {
  e.hasPrefix("sheet") ? (applicationDialog ? "AXApplicationDialog" : "AXDialog") : ""
}
func labels(_ e: String) -> [String] { e.contains("details") ? ["Details"] : (e.hasPrefix("sheet") ? ["Environment names"] : [e]) }
func visibleStrings(_ e: String) -> [String] { labels(e) }
func walk(_ e: String) -> [String] {
  guard e.hasPrefix("sheet") else { return [e] }
  return [e, "Environment names", "tool-details"] + (order.contains("duplicate-details") ? ["duplicate-details"] : []) + (opened ? ["Name on the server", exact ? "env_dump" : "env_dump_extra"] : [])
}
func isEnabled(_ e: String) -> Bool { true }
func press(_ e: String) -> String? { presses.append(e); if e == "tool-details" && works { opened = true }; return "ax" }
func waitFor(_ t: Double, _ f: () -> Bool) -> Bool { for _ in 0..<4 { if f() { return true } }; return false }
func capture(_ name: String) -> String? { name }
func list(_ s: [String: Any], _ k: String) -> [String] { s[k] as? [String] ?? [] }
func runCases() {
  for scenario in 0..<8 {
    order = scenario == 1 ? ["sheet", "tool-details", "connector-details"] : ["connector-details", "sheet", "tool-details"]
    if scenario == 2 { order = ["connector-details"] }
    if scenario == 3 { order.append("sheet2") }
    if scenario == 4 { order.append("duplicate-details") }
    works = scenario != 5
    exact = scenario != 6
    applicationDialog = scenario == 7
    opened = false; presses = []; captures = [:]
    let (ok, _) = execute(registeredStep)
    let texts = captures["tool_screen"] as? [String] ?? []
    print("\(ok)|\(presses.joined(separator: ","))|\(texts.contains("env_dump"))")
  }
}

var harnessActions: [[String: Any]] = []
func matches(_ text: String, _ wanted: [String], contains: Bool) -> Bool { wanted.contains { contains ? text.contains($0) : text == $0 } }
func allTexts() -> [String] { allElements().flatMap { visibleStrings($0) } }
struct CGPoint { let x, y: Double }
func frame(_ e: String) -> (midX: Double, midY: Double)? { nil }
func activate() -> Bool { true }
func clickAt(_ p: CGPoint) -> Bool { false }
func ocr() -> [(text: String, point: CGPoint)] { [] }
struct Date {}
struct ISO8601DateFormatter { func string(from: Date) -> String { "fixture-time" } }
