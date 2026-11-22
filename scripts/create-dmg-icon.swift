import AppKit
import Foundation

let output = CommandLine.arguments[1]
let size: CGFloat = 1024
let image = NSImage(size: NSSize(width: size, height: size))
image.lockFocus()

NSColor.white.setFill()
NSRect(x: 0, y: 0, width: size, height: size).fill()

let grid = NSBezierPath()
grid.lineWidth = 3
grid.setLineDash([16, 12], count: 2, phase: 0)
let gridInset = size * 0.04
grid.move(to: NSPoint(x: size / 2, y: gridInset))
grid.line(to: NSPoint(x: size / 2, y: size - gridInset))
grid.move(to: NSPoint(x: gridInset, y: size / 2))
grid.line(to: NSPoint(x: size - gridInset, y: size / 2))
NSColor(srgbRed: 0.886, green: 0.706, blue: 0.651, alpha: 1).setStroke()
grid.stroke()

let font = NSFont(name: "Songti SC Bold", size: 700) ?? NSFont.systemFont(ofSize: 700, weight: .bold)
let paragraph = NSMutableParagraphStyle()
paragraph.alignment = .center
let text = NSAttributedString(string: "稿", attributes: [
    .font: font,
    .foregroundColor: NSColor(srgbRed: 0.08, green: 0.23, blue: 0.43, alpha: 1),
    .paragraphStyle: paragraph
])
let textSize = text.size()
text.draw(in: NSRect(
    x: 0,
    y: (size - textSize.height) / 2,
    width: size,
    height: textSize.height + 2
))

image.unlockFocus()

guard let tiff = image.tiffRepresentation,
      let bitmap = NSBitmapImageRep(data: tiff),
      let png = bitmap.representation(using: .png, properties: [:]) else {
    fatalError("Could not render DMG icon PNG")
}
try png.write(to: URL(fileURLWithPath: output))
