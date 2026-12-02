// Usage: display a family logo at menu size for a catalog label.
import SwiftUI

enum ModelIcon {
    private static let families: [String] = {
        guard let url = Bundle.main.url(forResource: "ModelIconFamilies", withExtension: "json"),
              let data = try? Data(contentsOf: url) else { return [] }
        return (try? JSONDecoder().decode([String].self, from: data)) ?? []
    }()

    static func image(for label: String) -> Image {
        let name = label.lowercased().filter { $0.isLetter || $0.isNumber }
        let family = families.first(where: name.contains) ?? "other"
        guard let icon = NSImage(named: "model-" + family)?.copy() as? NSImage else {
            return Image(systemName: "square.dashed")
        }
        icon.size = NSSize(width: 18, height: 18)
        return Image(nsImage: icon).renderingMode(.original)
    }
}
