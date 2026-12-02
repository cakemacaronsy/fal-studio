// Usage: display a family logo at menu size for a catalog label.
import SwiftUI

enum ModelIcon {
    private static let families: [String] = {
        guard let url = Bundle.main.url(forResource: "ModelIconFamilies", withExtension: "json"),
              let data = try? Data(contentsOf: url) else { return [] }
        return (try? JSONDecoder().decode([String].self, from: data)) ?? []
    }()

    static func nativeImage(for label: String) -> NSImage? {
        let name = label.lowercased().filter { $0.isLetter || $0.isNumber }
        let family = families.first(where: name.contains) ?? "other"
        guard let icon = NSImage(named: "model-" + family)?.copy() as? NSImage else {
            return NSImage(systemSymbolName: "square.dashed", accessibilityDescription: nil)
        }
        icon.size = NSSize(width: 18, height: 18)
        return icon
    }
}

// Each row draws its own icon so macOS menu icon preferences cannot hide it.
struct ModelMenuRow {
    let id: String
    let title: String
    let model: String
    var section: String? = nil
    var enabled = true
}

struct ModelLogoMenu: View {
    let rows: [ModelMenuRow]
    let selection: String
    let placeholder: String
    let select: (String) -> Void
    @State private var open = false
    @State private var section: String?

    private func logo(_ name: String) -> some View {
        Image(nsImage: ModelIcon.nativeImage(for: name) ?? NSImage())
            .resizable().scaledToFit().frame(width: 20, height: 20)
            .accessibilityHidden(true)
    }

    var body: some View {
        let current = rows.first { $0.id == selection }
        Button {
            section = nil
            open.toggle()
        } label: {
            HStack {
                if let current { logo(current.model) }
                Text(current?.model ?? placeholder).lineLimit(1)
                Spacer()
                Image(systemName: "chevron.down")
            }
        }
        .accessibilityLabel(tr("Model", "模型"))
        .accessibilityValue(current?.model ?? placeholder)
        .popover(isPresented: $open, arrowEdge: .bottom) {
            VStack(alignment: .leading, spacing: 4) {
                if let section {
                    Button { self.section = nil } label: {
                        Label(section, systemImage: "chevron.left")
                    }
                    .padding(6)
                    Divider()
                }
                ScrollView {
                    VStack(spacing: 0) {
                        ForEach(visibleRows, id: \.id) { row in
                            let group = section == nil ? row.section : nil
                            Button {
                                if let group { section = group }
                                else { open = false; select(row.id) }
                            } label: {
                                HStack(spacing: 9) {
                                    if group == "NSFW" {
                                        Image(systemName: "eye.slash").frame(width: 20)
                                    } else { logo(row.model) }
                                    Text(group ?? row.title).lineLimit(2)
                                    Spacer()
                                    if group != nil { Image(systemName: "chevron.right") }
                                    else if row.id == selection { Image(systemName: "checkmark") }
                                }
                                .padding(.horizontal, 8).frame(minHeight: 32)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .disabled(group == nil && !row.enabled)
                        }
                    }
                }
                .frame(height: min(384, CGFloat(visibleRows.count) * 32 + 2))
            }
            .padding(8).frame(width: 320)
        }
    }

    private var visibleRows: [ModelMenuRow] {
        if let section { return rows.filter { $0.section == section } }
        var seen = Set<String>()
        return rows.filter { row in
            guard let group = row.section else { return true }
            return seen.insert(group).inserted
        }
    }
}
