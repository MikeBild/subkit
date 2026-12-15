// v14.11.7 Settings navigation (66e7e17fd). Offline AX and window primitives for the driver's press handler. A press changes
// the controls that the next poll sees, just as opening the sidebar or a page does.
typealias AXUIElement = String
var overview: [String] = []
var expanded = false
var toggleOpensNavigation = true
var connectorsPage = false
var presses: [String] = []
var harnessActions: [[String: Any]] = []

func allElements() -> [AXUIElement] {
  ["Settings"] + (expanded ? ["Connectors"] : []) + (connectorsPage ? ["Add connector"] : [])
}

func role(_ element: AXUIElement) -> String {
  ["Settings", "Connectors", "Add connector"].contains(element) ? "AXButton" : "AXStaticText"
}
func labels(_ element: AXUIElement) -> [String] { [element] }
func visibleStrings(_ element: AXUIElement) -> [String] { [element] }

func matches(_ text: String, _ wanted: [String], contains: Bool) -> Bool {
  wanted.contains { contains ? text.contains($0) : text == $0 }
}

func press(_ element: AXUIElement) -> String? {
  guard allElements().contains(element) else { return nil }
  presses.append(element)
  switch element {
  case "Settings" where toggleOpensNavigation: expanded = true; connectorsPage = false
  case "Connectors": connectorsPage = true
  default: break
  }
  return "ax"
}

func waitFor(_ seconds: Double, _ condition: () -> Bool) -> Bool {
  for _ in 0..<4 {
    if condition() { return true }
  }
  return false
}

// This window has enabled AX buttons and no pointer frames or OCR hits.
func isEnabled(_ element: AXUIElement) -> Bool { true }
func allTexts() -> [String] { allElements() }
struct CGPoint { let x, y: Double }
func frame(_ element: AXUIElement) -> (midX: Double, midY: Double)? { nil }
func activate() -> Bool { true }
func clickAt(_ point: CGPoint) -> Bool { false }
func ocr() -> [(text: String, point: CGPoint)] { [] }

// The WASI replay uses the Swift standard library and a fixed transcript clock.
struct Date {}
struct ISO8601DateFormatter { func string(from: Date) -> String { "fixture-time" } }

func replay(_ steps: [[String: Any]], settingsWorks: Bool) {
  toggleOpensNavigation = settingsWorks
  expanded = false
  connectorsPage = false
  presses = []
  harnessActions = []
  var outcome = "completed"
  for step in steps {
    let (ok, detail) = execute(step)
    if !ok {
      outcome = detail["reason"] as? String ?? "failed"
      break
    }
  }
  print(([outcome] + presses).joined(separator: "|"))
}
