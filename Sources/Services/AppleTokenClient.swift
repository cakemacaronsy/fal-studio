// Usage: run AppleToken media requests against the selected account.
import Foundation
import AppKit

nonisolated struct AppleTokenClient: FALClientProtocol {
    let apiKey: String
    let recordQuote: @MainActor @Sendable (Double) -> Void
    private var http: MediaHTTP { MediaHTTP(apiKey: apiKey, base: "https://appletoken.app/v2") }

    static func normalize(model: String, video: Bool, payload: [String: JSONValue]) -> [String: JSONValue] {
        var body = payload
        body["model"] = .string(model)
        body.removeValue(forKey: "approved_price")
        body.removeValue(forKey: "quote_id")
        if let refs = body.removeValue(forKey: "image_urls") {
            body[video ? "input_references" : "image"] = video
                ? .array(refs.arrayValue.map { .object(["type": .string("image"), "url": $0, "role": .string("reference_image")]) })
                : refs
        }
        if video, let videos = body.removeValue(forKey: "video_urls"), !videos.arrayValue.isEmpty {
            var refs = body["input_references"]?.arrayValue ?? []
            refs += videos.arrayValue.map { .object(["type": .string("video"), "url": $0, "role": .string("reference_video")]) }
            body["input_references"] = .array(refs)
            body["reference_mode"] = body["reference_mode"] ?? .string("reference")
        }
        if video, let end = body.removeValue(forKey: "end_image_url") {
            var frames: [JSONValue] = []
            // AppleToken reads image strings in first/last order. Siraya's direct API uses objects.
            if let start = body.removeValue(forKey: "image_url") { frames.append(start) }
            frames.append(end)
            body["frame_images"] = .array(frames)
        }
        if !video, body["response_format"] == nil { body["response_format"] = .string("b64_json") }
        return body
    }

    private func uploadSource(_ source: String, name: String) async throws -> String {
        let created = try await http.json("/assets", body: ["source": .string(source), "name": .string(name)])
        guard let id = created["id"]?.stringValue else { throw MediaAPIError.message("AppleToken returned no asset ID") }
        let deadline = Date().addingTimeInterval(180)
        var asset = created
        while Date() < deadline {
            if asset["status"]?.stringValue == "active", let reference = asset["reference"]?.stringValue { return reference }
            if asset["status"]?.stringValue == "failed" { throw MediaAPIError.message("AppleToken could not activate the reference asset") }
            try await Task.sleep(for: .seconds(3))
            asset = try await http.json("/assets/\(id)")
        }
        throw MediaAPIError.message("AppleToken asset activation timed out; no generation submitted")
    }

    func quote(_ body: [String: JSONValue]) async throws -> [String: JSONValue] {
        guard let model = body["model"]?.stringValue else {
            throw MediaAPIError.message("Select a model before getting a quote.")
        }
        let response = try await http.json("/quote", body: body, expectedModelID: model.hasPrefix("mdl_") ? model : nil)
        guard response["model"]?.stringValue == model else {
            throw MediaAPIError.message("AppleToken did not confirm the selected model. Refresh the catalog and check the price again.")
        }
        return response
    }

    func generate(endpoint: String, queued: Bool, payload: [String: JSONValue],
                  onUpdate: @escaping @Sendable (String?, String?) -> Void) async throws -> [MediaFile] {
        var body = Self.normalize(model: endpoint, video: queued, payload: payload)
        if queued, let references = body["input_references"]?.arrayValue {
            var prepared: [JSONValue] = []
            for ref in references {
                var entry = ref.objectValue
                if let source = entry["url"]?.stringValue, source.hasPrefix("data:") {
                    entry["url"] = .string(try await uploadSource(source, name: "Studio reference"))
                }
                prepared.append(.object(entry))
            }
            body["input_references"] = .array(prepared)
        }
        let offer = try await quote(body)
        guard let price = offer["price"]?.numberValue, price.isFinite, price >= 0,
              let available = offer["available"]?.numberValue, available >= price else {
            throw MediaAPIError.message("AppleToken could not confirm a price within your balance.")
        }
        try Task.checkCancellation()
        let approved = await MainActor.run {
            let alert = NSAlert()
            alert.messageText = tr("Generate with AppleToken?", "使用 AppleToken 生成？")
            alert.informativeText = String(format: tr("Quoted price: $%.6f", "報價：$%.6f"), price)
            alert.addButton(withTitle: tr("Generate", "生成"))
            alert.addButton(withTitle: tr("Cancel", "取消"))
            return alert.runModal() == .alertFirstButtonReturn
        }
        if approved { await recordQuote(price) }
        guard approved else { throw MediaAPIError.message("Cancelled before generation") }
        try Task.checkCancellation()
        if !queued {
            onUpdate("GENERATING", nil)
            let result = try await http.json("/images/generations", body: body)
            var files: [MediaFile] = []
            for value in result["data"]?.arrayValue ?? [] {
                let image = value.objectValue
                var bytes: Data?
                if let encoded = image["b64_json"]?.stringValue { bytes = Data(base64Encoded: encoded) }
                else if let text = image["url"]?.stringValue, let url = URL(string: text), url.scheme == "https" {
                    let (data, response) = try await MediaHTTP.session.data(from: url)
                    guard (response as? HTTPURLResponse).map({ (200...299).contains($0.statusCode) }) == true else { throw MediaAPIError.message("Image download failed") }
                    bytes = data
                }
                if let bytes {
                    let ext = bytes.starts(with: [0xFF, 0xD8, 0xFF]) ? "jpeg" : (bytes.count > 12 && bytes[8..<12] == Data("WEBP".utf8) ? "webp" : "png")
                    files.append(MediaFile(data: bytes, fileExtension: ext))
                }
            }
            guard !files.isEmpty else { throw MediaAPIError.message("AppleToken returned no images") }
            return files
        }
        guard let quoteID = offer["quote_id"]?.stringValue else { throw MediaAPIError.message("Get a fresh video quote first.") }
        onUpdate("SUBMITTING", nil)
        let job = try await http.json("/videos/generations", body: ["quote_id": .string(quoteID), "confirm": .bool(true)])
        guard let id = job["id"]?.stringValue else { throw MediaAPIError.message("AppleToken returned no job ID") }
        onUpdate("PROCESSING", id)
        return try await retrieveVideo(id: id, onUpdate: onUpdate)
    }

    // Retrieving an accepted video uses only status and content GET requests.
    func retrieveVideo(id: String, onUpdate: @escaping @Sendable (String?, String?) -> Void) async throws -> [MediaFile] {
        let deadline = Date().addingTimeInterval(6 * 3600)
        while Date() < deadline {
            try Task.checkCancellation()
            let job = try await http.json("/videos/\(id)")
            let state = job["status"]?.stringValue ?? "processing"
            onUpdate(state.uppercased(), id)
            if state == "completed" { return [MediaFile(data: try await http.data("/videos/\(id)/content"), fileExtension: "mp4")] }
            if ["failed", "cancelled", "canceled", "expired"].contains(state) { throw MediaAPIError.message("AppleToken generation failed: \(job["error"]?.displayString ?? "unknown error")") }
            try await Task.sleep(for: .seconds(5))
        }
        throw MediaAPIError.message("Timed out waiting for AppleToken; check the portal before retrying.")
    }

    func generateText(model: String, systemPrompt: String, prompt: String) async throws -> String {
        throw MediaAPIError.message("Prompt improvement is available using a FAL key.")
    }
}
