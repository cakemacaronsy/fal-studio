// Usage: Filter the gallery by project, media type, and visibility, and organize individual works.
import SwiftUI

/// The gallery wall (作品牆): this session's works up top, older works
/// grouped in a collapsible "Past generations" section.
struct GalleryView: View {
    enum MediaFilter: String, CaseIterable {
        case all, images, videos, failed

        var title: String {
            switch self {
            case .all: return tr("All", "全部")
            case .images: return tr("Images", "圖片")
            case .videos: return tr("Videos", "影片")
            case .failed: return tr("Failed", "失敗")
            }
        }

        func matches(_ item: GalleryItem) -> Bool {
            if self == .failed { return item.status.isFailed }
            switch self {
            case .all: return true
            case .images: return item.kind == .image
            case .videos: return item.kind == .video
            case .failed: return false
            }
        }
    }

    @Environment(\.studioTheme) private var theme
    @Environment(LibraryStore.self) private var library
    @State private var selectedItem: GalleryItem?
    @State private var deleteTarget: GalleryItem?
    @State private var showPast = false
    @State private var appliedInitialExpand = false
    @State private var mediaFilter: MediaFilter = .all

    @State private var projectFilter: UUID?
    @State private var showHidden = false
    @State private var showNewProject = false
    @State private var projectItemID: UUID?
    @State private var projectName = ""
    @State private var organizationError: String?

    private var scopedItems: [GalleryItem] {
        library.sortedItems.filter { item in
            (item.isHidden == true) == showHidden
                && (projectFilter == nil || item.projectID == projectFilter)
        }
    }

    private var visibleItems: [GalleryItem] {
        scopedItems.filter(mediaFilter.matches)
    }

    private var latestImage: GalleryItem? {
        scopedItems.last { item in
            guard item.kind == .image, item.status == .completed,
                  let url = library.mediaFileURL(for: item) else { return false }
            return FileManager.default.fileExists(atPath: url.path)
        }
    }

    private var currentItems: [GalleryItem] {
        visibleItems.filter { $0.createdAt >= library.launchedAt }.reversed()
    }

    private var pastItems: [GalleryItem] {
        visibleItems.filter { $0.createdAt < library.launchedAt }
    }

    var body: some View {
        VStack(spacing: 0) {
            organizationBar
                .padding(.horizontal, 20)
                .padding(.vertical, 10)
            Divider()
            if library.items.isEmpty && projectFilter == nil && !showHidden {
                emptyState
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        filterTabs
                        if let error = organizationError {
                            Text(error).font(.caption).foregroundStyle(.red)
                        }
                        if let error = library.deletionError {
                            Text(tr("Could not delete: ", "無法刪除：") + error)
                                .font(.caption).foregroundStyle(.red)
                        }

                        if currentItems.isEmpty && pastItems.isEmpty {
                            Text(mediaFilter == .failed ? tr("No failed attempts here.", "這裡沒有失敗的生成。")
                                 : showHidden ? tr("No hidden items here.", "這裡沒有隱藏的作品。")
                                 : tr("No items in this view yet.", "這個檢視還沒有作品。"))
                                .font(.callout)
                                .foregroundStyle(.tertiary)
                                .frame(maxWidth: .infinity, alignment: .center)
                                .padding(.top, 40)
                        }

                        if !currentItems.isEmpty {
                            sectionHeader(tr("This session", "本次生成"),
                                          count: currentItems.count)
                            grid(for: currentItems)
                        }
                        if !pastItems.isEmpty {
                            Button {
                                withAnimation(.easeInOut(duration: 0.15)) {
                                    showPast.toggle()
                                }
                            } label: {
                                HStack(spacing: 6) {
                                    Image(systemName: showPast ? "chevron.down" : "chevron.right")
                                        .font(.caption.weight(.semibold))
                                    Text(tr("Past generations", "過往作品"))
                                        .font(.caption.weight(.semibold))
                                    Text("\(pastItems.count)")
                                        .font(.caption2.weight(.semibold))
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 1)
                                        .background(Capsule().fill(Color(nsColor: .quaternarySystemFill)))
                                }
                                .foregroundStyle(.secondary)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .padding(.top, currentItems.isEmpty ? 0 : 8)

                            if showPast {
                                grid(for: pastItems.reversed())  // newest past work first
                            }
                        }
                    }
                    .padding(20)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(theme.background)
        .sheet(item: $selectedItem) { item in
            ItemDetailSheet(item: item).id(item.id)
        }
        .alert(tr("New project", "新增專案"), isPresented: $showNewProject) {
            TextField(tr("Project name", "專案名稱"), text: $projectName)
            Button(tr("Cancel", "取消"), role: .cancel) { projectItemID = nil }
            Button(projectItemID == nil ? tr("Create", "建立") : tr("Create and move", "建立並移入")) {
                defer { projectItemID = nil }
                organize {
                    if let id = projectItemID {
                        guard let item = library.item(id: id), item.status != .generating else { return }
                    }
                    if let project = try library.createProject(named: projectName) {
                        if let id = projectItemID {
                            try library.moveItem(id, to: project.id)
                            showPast = true
                        }
                        projectFilter = project.id
                    }
                }
            }
            .disabled(projectName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
        .alert(tr("Delete this work?", "刪除這件作品？"), isPresented: Binding(
            get: { deleteTarget != nil },
            set: { if !$0 { deleteTarget = nil } }
        ), presenting: deleteTarget) { target in
            Button(tr("Cancel", "取消"), role: .cancel) {}
            Button(tr("Delete", "刪除"), role: .destructive) {
                guard let item = library.item(id: target.id), item.status != .generating else { return }
                library.delete(item)
            }
        } message: { target in
            Text(tr("This permanently removes the selected gallery item.",
                    "這會永久刪除選取的作品。") + "\n" + String(target.prompt.prefix(160)))
        }
        .onAppear {
            // Nothing new yet on launch → open the past section so the wall
            // isn't a lone collapsed row.
            if !appliedInitialExpand {
                appliedInitialExpand = true
                showPast = currentItems.isEmpty
            }
        }
    }

    private var organizationBar: some View {
        HStack {
            Menu {
                Button(tr("All projects", "所有專案")) { projectFilter = nil; showPast = true }
                ForEach(library.projects) { project in
                    Button(project.name) { projectFilter = project.id; showPast = true }
                }
                Divider()
                Button(tr("New project…", "新增專案…")) {
                    beginNewProject()
                }
            } label: {
                Label(library.projects.first(where: { $0.id == projectFilter })?.name
                      ?? tr("All projects", "所有專案"), systemImage: "folder")
            }
            Spacer()
            if let latestImage {
                Button {
                    if deleteTarget == nil { selectedItem = latestImage }
                } label: {
                    Label(tr("Latest image", "最新圖片"), systemImage: "photo")
                        .labelStyle(.titleOnly)
                }
                .help(tr("Open the newest saved image in this view.", "開啟此檢視中最新儲存的圖片。"))
            }
            Toggle(isOn: $showHidden) {
                Label(tr("Hidden", "已隱藏"), systemImage: "eye.slash")
            }
            .toggleStyle(.button)
            .onChange(of: showHidden) { _, _ in showPast = true }
        }
    }

    private func beginNewProject(for itemID: UUID? = nil) {
        projectItemID = itemID
        projectName = ""
        showNewProject = true
    }

    private func organize(_ action: () throws -> Void) {
        organizationError = nil
        do { try action() }
        catch { organizationError = error.localizedDescription }
    }

    /// Media-type tabs (all / images / videos), the way Higgsfield's asset
    /// library segments its gallery.
    private var filterTabs: some View {
        HStack(spacing: 4) {
            ForEach(MediaFilter.allCases, id: \.self) { filter in
                let selected = mediaFilter == filter
                Button {
                    withAnimation(.easeInOut(duration: 0.12)) {
                        mediaFilter = filter
                        if filter == .failed { showPast = true }
                    }
                } label: {
                    Text(filter.title)
                        .font(.caption.weight(selected ? .semibold : .regular))
                        .padding(.horizontal, 12)
                        .padding(.vertical, 5)
                        .background(Capsule().fill(selected
                                                   ? Color.accentColor.opacity(0.18)
                                                   : Color(nsColor: .quaternarySystemFill)))
                        .foregroundStyle(selected ? Color.accentColor : Color.secondary)
                        .contentShape(Capsule())
                }
                .buttonStyle(.plain)
            }
            Spacer()
        }
    }

    private func sectionHeader(_ title: String, count: Int) -> some View {
        HStack(spacing: 6) {
            Text(title)
                .font(.system(.subheadline, design: .rounded, weight: .semibold))
                .foregroundStyle(theme.ink)
            Text("\(count)")
                .font(.caption2.weight(.semibold))
                .padding(.horizontal, 6)
                .padding(.vertical, 1)
                .background(Capsule().fill(Color(nsColor: .quaternarySystemFill)))
        }
        .foregroundStyle(.secondary)
    }

    private func grid(for items: [GalleryItem]) -> some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 220), spacing: 16)],
                  spacing: 16) {
            ForEach(items) { item in
                GalleryCardView(item: item, onSelect: {
                    guard deleteTarget == nil, let current = library.item(id: item.id),
                          current.status == .completed else { return }
                    selectedItem = current
                }, onDelete: {
                    guard deleteTarget == nil else { return }
                    deleteTarget = library.item(id: item.id)
                })
                .contextMenu {
                    if item.status != .generating {
                        Button(item.isHidden == true ? tr("Unhide", "取消隱藏") : tr("Hide", "隱藏")) {
                            organize { try library.setHidden(item.isHidden != true, for: item.id) }
                        }
                        Button {
                            beginNewProject(for: item.id)
                        } label: {
                            Label(tr("New project folder…", "新增專案資料夾…"), systemImage: "folder.badge.plus")
                        }
                        Menu(tr("Move to project", "移至專案")) {
                            Button(tr("No project", "無專案")) {
                                organize { try library.moveItem(item.id, to: nil) }
                            }
                            ForEach(library.projects) { project in
                                Button(project.name) {
                                    organize { try library.moveItem(item.id, to: project.id) }
                                }
                            }
                        }
                        .disabled(library.projects.isEmpty && item.projectID == nil)
                    }
                }
            }
        }
    }

    private var emptyState: some View {
        VStack(spacing: 10) {
            Image(systemName: "photo.on.rectangle.angled")
                .font(.system(size: 42))
                .foregroundStyle(.tertiary)
            Text(tr("Your gallery wall is empty", "作品牆還是空的"))
                .font(.title3.weight(.medium))
                .foregroundStyle(.secondary)
            Text(tr("Describe something on the left and press Generate.",
                    "在左邊描述想生成的內容，然後按「生成」。"))
                .font(.callout)
                .foregroundStyle(.tertiary)
        }
    }
}
