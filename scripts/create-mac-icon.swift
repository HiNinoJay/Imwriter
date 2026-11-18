import AppKit
import CoreGraphics
import Foundation

let output = CommandLine.arguments[1]
let size: CGFloat = 1024
let image = NSImage(size: NSSize(width: size, height: size))
image.lockFocus()
let bounds = NSRect(x: 0, y: 0, width: size, height: size)
NSColor.white.setFill()
bounds.fill()
let font = NSFont(name: "Songti SC", size: 610) ?? NSFont.systemFont(ofSize: 610, weight: .regular)
let paragraph = NSMutableParagraphStyle()
paragraph.alignment = .center
let attributes: [NSAttributedString.Key: Any] = [
    .font: font,
    .foregroundColor: NSColor.black,
    .paragraphStyle: paragraph
]
let text = NSAttributedString(string: "稿", attributes: attributes)
let textSize = text.size()
let textRect = NSRect(x: 0, y: (size - textSize.height) / 2 - 12, width: size, height: textSize.height + 24)
text.draw(in: textRect)
image.unlockFocus()
guard let tiff = image.tiffRepresentation,
      let bitmap = NSBitmapImageRep(data: tiff),
      let png = bitmap.representation(using: .png, properties: [:]) else {
    fatalError("Could not render icon PNG")
}
try png.write(to: URL(fileURLWithPath: output))
