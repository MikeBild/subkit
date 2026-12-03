import AppKit
import CoreGraphics
import Foundation

guard CommandLine.arguments.count == 3, let rawPID = Int32(CommandLine.arguments[1]), rawPID > 0 else {
  fputs("usage: startup-window.swift PID OUTPUT\\n", stderr)
  exit(2)
}
let pid = pid_t(rawPID)
let output = URL(fileURLWithPath: CommandLine.arguments[2])
let windows = (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                          kCGNullWindowID) as? [[String: Any]] ?? []).filter { row in
  guard row[kCGWindowOwnerPID as String] as? Int == Int(pid),
        row[kCGWindowLayer as String] as? Int == 0,
        let bounds = row[kCGWindowBounds as String] as? NSDictionary,
        let rect = CGRect(dictionaryRepresentation: bounds) else { return false }
  return rect.width > 1 && rect.height > 1
}
let result: [String: Any] = [
  "schema_version": 1,
  "pid": Int(pid),
  "scope": "current_process_visible_windows",
  "visibleWindowCount": windows.count,
  "status": windows.isEmpty ? "failed" : "passed"
]
try JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted, .sortedKeys])
  .write(to: output, options: .atomic)
if windows.isEmpty { exit(1) }
