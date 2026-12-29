import AppKit

func ink(_ rgb: UInt32) -> NSColor {
    NSColor(srgbRed: CGFloat((rgb >> 16) & 255) / 255,
            green: CGFloat((rgb >> 8) & 255) / 255, blue: CGFloat(rgb & 255) / 255, alpha: 1)
}

// The standard app uses the same SVG as the browser. Menu-bar glyphs need a
// separate silhouette so that the OS can tint them in either appearance.
func artwork(_ path: String) throws -> NSImage {
    guard let image = NSImage(contentsOfFile: path), image.isValid else {
        throw CocoaError(.fileReadCorruptFile, userInfo: [NSFilePathErrorKey: path])
    }
    return image
}

func png(of image: NSImage) -> Data {
    NSBitmapImageRep(data: image.tiffRepresentation!)!.representation(using: .png, properties: [:])!
}

let localBrand = CommandLine.arguments.count > 3
guard !localBrand || CommandLine.arguments.count == 6 else {
    fatalError("Expected MenuCompass.png, compass-mark.svg and MenuCompass.svg")
}
let source = localBrand ? try artwork(CommandLine.arguments[4]) : nil
let menu = localBrand ? try artwork(CommandLine.arguments[5]) : nil

let output = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
try FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)
var largestPNG = Data()
for size in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let pixels = size * scale
        let image = NSImage(size: NSSize(width: pixels, height: pixels), flipped: false) { _ in
            guard let graph = NSGraphicsContext.current?.cgContext else { return false }
            graph.scaleBy(x: CGFloat(pixels) / 1024, y: CGFloat(pixels) / 1024)
            let tile = NSBezierPath(roundedRect: NSRect(x: 86, y: 86, width: 852, height: 852), xRadius: 194, yRadius: 194)
            if let source {
                NSGradient(starting: .white, ending: ink(0xEEEEF8))!.draw(in: tile, angle: -65)
                let inset: CGFloat = pixels <= 32 ? 72 : 95
                source.draw(in: tile.bounds.insetBy(dx: inset, dy: inset))
                return true
            }
            let gradient = NSGradient(starting: NSColor(srgbRed: 0.71, green: 0.61, blue: 0.98, alpha: 1),
                                      ending: NSColor(srgbRed: 0.47, green: 0.38, blue: 0.88, alpha: 1))!
            gradient.draw(in: tile, angle: 42)
            NSColor(srgbRed: 0.125, green: 0.09, blue: 0.245, alpha: 1).setStroke()
            let mark = NSBezierPath(roundedRect: NSRect(x: 278, y: 322, width: 468, height: 380), xRadius: 64, yRadius: 64)
            mark.lineWidth = 40
            mark.stroke()
            let divider = NSBezierPath()
            divider.move(to: NSPoint(x: 446, y: 338))
            divider.line(to: NSPoint(x: 446, y: 686))
            divider.lineWidth = 34
            divider.lineCapStyle = .round
            divider.stroke()
            return true
        }
        let raster = png(of: image)
        if pixels == 1024 { largestPNG = raster }
        let suffix = scale == 2 ? "@2x" : ""
        try raster.write(to: output.appendingPathComponent("icon_\(size)x\(size)\(suffix).png"))
    }
}

// The ICNS fallback uses the same embedded 1024-pixel PNG and TOC layout
// as macOS's single-image ICNS converter.
if CommandLine.arguments.count > 2 {
    func chunkHeader(_ type: String, _ length: Int) -> Data {
        var bytes = Data(type.utf8)
        var size = UInt32(length).bigEndian
        bytes.append(withUnsafeBytes(of: &size) { Data($0) })
        return bytes
    }
    let iconHeader = chunkHeader("ic10", largestPNG.count + 8)
    var data = chunkHeader("icns", 8 + 16 + iconHeader.count + largestPNG.count)
    data.append(chunkHeader("TOC ", 16))
    data.append(iconHeader)
    data.append(iconHeader)
    data.append(largestPNG)
    try data.write(to: URL(fileURLWithPath: CommandLine.arguments[2]))
}

if let menu {
    let size = NSSize(width: 36, height: 36)
    let glyph = NSImage(size: size, flipped: false) { _ in
        menu.draw(in: NSRect(origin: .zero, size: size))
        return true
    }
    try png(of: glyph).write(to: URL(fileURLWithPath: CommandLine.arguments[3]))
}
