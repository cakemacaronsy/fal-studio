// Usage: Bind playback to the selected gallery file URL.
import SwiftUI
import AVKit

/// AppKit AVPlayerView wrapped for SwiftUI. Replaces SwiftUI's VideoPlayer,
/// whose _AVKit_SwiftUI overlay crashed at metadata-instantiation time when
/// the detail sheet opened (getSuperclassMetadata abort on macOS 26).
struct PlayerView: NSViewRepresentable {
    let url: URL

    func makeNSView(context: Context) -> AVPlayerView {
        let view = AVPlayerView()
        view.controlsStyle = .inline
        view.showsFullScreenToggleButton = true
        view.player = AVPlayer(url: url)
        return view
    }

    func updateNSView(_ view: AVPlayerView, context: Context) {
        if (view.player?.currentItem?.asset as? AVURLAsset)?.url != url {
            view.player?.pause()
            view.player = AVPlayer(url: url)
        }
    }

    static func dismantleNSView(_ view: AVPlayerView, coordinator: ()) {
        view.player?.pause()
        view.player = nil
    }
}
