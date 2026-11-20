import AppKit
import Foundation

let output = CommandLine.arguments[1]
let size: CGFloat = 1024
let image = NSImage(size: NSSize(width: size, height: size))
image.lockFocus()
let bounds = NSRect(x: 0, y: 0, width: size, height: size)

// 白底
NSColor.white.setFill()
bounds.fill()

let inkColor = NSColor(srgbRed: 0.173, green: 0.188, blue: 0.173, alpha: 1)
let gridColor = NSColor(srgbRed: 0.886, green: 0.706, blue: 0.651, alpha: 1)

// 以左上角为原点描述矩形，换算成 AppKit 的底部原点
func rect(_ x: CGFloat, _ top: CGFloat, _ width: CGFloat, _ height: CGFloat) -> NSRect {
    NSRect(x: x, y: size - top - height, width: width, height: height)
}

func sheet(_ x: CGFloat, _ top: CGFloat, _ width: CGFloat, _ height: CGFloat, fill: NSColor, border: NSColor) {
    let path = NSBezierPath(rect: rect(x, top, width, height))
    fill.setFill()
    path.fill()
    border.setStroke()
    path.lineWidth = 3
    path.stroke()
}

// 叠放的三页稿纸
sheet(280, 270, 610, 610, fill: NSColor(srgbRed: 0.976, green: 0.957, blue: 0.922, alpha: 1), border: NSColor(srgbRed: 0.894, green: 0.867, blue: 0.820, alpha: 1))
sheet(225, 220, 610, 610, fill: NSColor(srgbRed: 0.988, green: 0.976, blue: 0.949, alpha: 1), border: NSColor(srgbRed: 0.882, green: 0.855, blue: 0.804, alpha: 1))
sheet(170, 170, 610, 610, fill: NSColor.white, border: NSColor(srgbRed: 0.859, green: 0.831, blue: 0.776, alpha: 1))

// 田字格：外框 + 虚线十字
let front = rect(170, 170, 610, 610)
let frame = NSBezierPath(rect: front)
frame.lineWidth = 3
gridColor.setStroke()
frame.stroke()

let cross = NSBezierPath()
cross.lineWidth = 3
cross.setLineDash([16, 12], count: 2, phase: 0)
cross.move(to: NSPoint(x: front.midX, y: front.minY))
cross.line(to: NSPoint(x: front.midX, y: front.maxY))
cross.move(to: NSPoint(x: front.minX, y: front.midY))
cross.line(to: NSPoint(x: front.maxX, y: front.midY))
cross.stroke()

// 墨色「稿」
let font = NSFont(name: "Songti SC Bold", size: 520) ?? NSFont.systemFont(ofSize: 520, weight: .bold)
let paragraph = NSMutableParagraphStyle()
paragraph.alignment = .center
let attributes: [NSAttributedString.Key: Any] = [
    .font: font,
    .foregroundColor: inkColor,
    .paragraphStyle: paragraph
]
let text = NSAttributedString(string: "稿", attributes: attributes)
let textSize = text.size()
let textRect = NSRect(x: front.minX, y: front.midY - textSize.height / 2, width: front.width, height: textSize.height + 20)
text.draw(in: textRect)
image.unlockFocus()

guard let tiff = image.tiffRepresentation,
      let bitmap = NSBitmapImageRep(data: tiff),
      let png = bitmap.representation(using: .png, properties: [:]) else {
    fatalError("Could not render icon PNG")
}
try png.write(to: URL(fileURLWithPath: output))
