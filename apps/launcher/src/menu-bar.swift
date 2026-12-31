/// The icon in the menu bar of a Mac, which shows that the server runs. `menu-bar.ts` starts it, with
/// the version, the command `clanki` and the service. It ends together with the launcher.
import AppKit

let arguments = CommandLine.arguments
let (version, clanki, service) = (arguments[1], arguments[2], arguments[3])

/// The face of the app. macOS only uses how opaque it is, and picks the color.
let icon = NSImage(size: NSSize(width: 18, height: 18), flipped: true) { _ in
  NSColor.black.set()
  let antenna = NSBezierPath()
  antenna.move(to: NSPoint(x: 10, y: 6))
  antenna.line(to: NSPoint(x: 10, y: 3.8))
  antenna.line(to: NSPoint(x: 8.7, y: 2.4))
  antenna.lineWidth = 1.3
  antenna.stroke()
  circle(8.6, 2.2, 1.3).fill()
  NSBezierPath(
    roundedRect: NSRect(x: 2, y: 5.4, width: 14, height: 11), xRadius: 4.6, yRadius: 4.6
  ).fill()

  let context = NSGraphicsContext.current
  context?.compositingOperation = .destinationOut
  circle(11.2, 10, 2.3).fill()
  circle(6.2, 10.4, 1.1).fill()
  let mouth = NSBezierPath()
  mouth.move(to: NSPoint(x: 7, y: 13.4))
  mouth.curve(
    to: NSPoint(x: 10, y: 13.4), controlPoint1: NSPoint(x: 7.9, y: 14.1),
    controlPoint2: NSPoint(x: 9.1, y: 14.1))
  mouth.lineCapStyle = .round
  mouth.stroke()
  context?.compositingOperation = .sourceOver
  circle(11.2, 10, 1).fill()
  return true
}
icon.isTemplate = true
icon.accessibilityDescription = "Clanki"

func circle(_ x: Double, _ y: Double, _ radius: Double) -> NSBezierPath {
  NSBezierPath(
    ovalIn: NSRect(x: x - radius, y: y - radius, width: 2 * radius, height: 2 * radius))
}

final class Actions: NSObject {
  /// Without the desktop app, in the browser. That needs a link, because it has no session.
  @objc func open() {
    let workspace = NSWorkspace.shared
    if let app = workspace.urlForApplication(withBundleIdentifier: "ai.clanki.desktop") {
      workspace.openApplication(at: app, configuration: NSWorkspace.OpenConfiguration())
      return
    }
    let link = Process()
    let output = Pipe()
    link.executableURL = URL(fileURLWithPath: clanki)
    link.arguments = ["link"]
    link.standardOutput = output
    link.terminationHandler = { _ in
      let text = String(decoding: output.fileHandleForReading.availableData, as: UTF8.self)
      if let url = URL(string: text.trimmingCharacters(in: .whitespacesAndNewlines)) {
        workspace.open(url)
      }
    }
    try? link.run()
  }

  /// Until the next login, or until the desktop app opens. This program ends with it.
  @objc func stop() {
    _ = try? Process.run(
      URL(fileURLWithPath: "/bin/launchctl"), arguments: ["bootout", service])
  }
}

let actions = Actions()
let menu = NSMenu()
menu.addItem(withTitle: "Clanki \(version) is running", action: nil, keyEquivalent: "")
menu.addItem(.separator())
menu.addItem(withTitle: "Open Clanki", action: #selector(Actions.open), keyEquivalent: "")
menu.addItem(withTitle: "Stop Clanki", action: #selector(Actions.stop), keyEquivalent: "")
for item in menu.items where item.action != nil {
  item.target = actions
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let status = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
status.button?.image = icon
status.menu = menu

// The launcher never writes to it, so it ends when the launcher does, also after a crash.
Thread.detachNewThread {
  _ = FileHandle.standardInput.readDataToEndOfFile()
  exit(0)
}
app.run()
