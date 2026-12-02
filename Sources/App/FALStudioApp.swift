// Usage: Launch the main and Settings windows with the saved Studio appearance.
import SwiftUI

@main
struct FALStudioApp: App {
    @AppStorage(StudioTheme.preferenceKey) private var theme: StudioTheme = .riceCake
    @AppStorage(StudioTheme.toppingsKey) private var toppings = StudioTheme.defaultToppings
    @State private var library: LibraryStore
    @State private var generator: GenerationManager
    @State private var draft = GenerationDraft()

    init() {
        let lib = LibraryStore()
        _library = State(initialValue: lib)
        _generator = State(initialValue: GenerationManager(library: lib))
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
                .task { await ModelStore.shared.appleToken.refresh() }
                .environment(library)
                .environment(generator)
                .environment(draft)
                .frame(minWidth: 880, minHeight: 560)
                .studioAppearance(theme.palette(toppings: toppings))
        }
        Settings {
            SettingsView()
                .studioAppearance(theme.palette(toppings: toppings))
        }
    }
}
