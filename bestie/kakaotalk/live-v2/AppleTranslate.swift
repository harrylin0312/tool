import Foundation
import Translation

@main
struct AppleTranslate {
    static func main() async {
        let source = Locale.Language(identifier: "ko")
        let target = Locale.Language(identifier: "zh-Hant")
        let availability = await LanguageAvailability().status(from: source, to: target)
        if CommandLine.arguments.dropFirst().first == "--status" {
            switch availability {
            case .installed: print("installed")
            case .supported: print("supported; language packs unavailable locally")
            case .unsupported: print("unsupported")
            @unknown default: print("unknown")
            }
            return
        }
        guard availability == .installed,
              let body = String(data: FileHandle.standardInput.readDataToEndOfFile(), encoding: .utf8)
        else { exit(2) }
        do {
            let session = TranslationSession(installedSource: source, target: target)
            let artist = #"(?<![가-힣])유지(?=\s*(?:언니|누나|님|씨|야|양))"#
            var lines = body.components(separatedBy: "\n")
            let indices = lines.indices.filter { lines[$0].range(of: #"[가-힣]"#, options: .regularExpression) != nil }
            let requests = indices.map { index in
                let line = lines[index].replacingOccurrences(of: artist, with: "有智", options: .regularExpression)
                return TranslationSession.Request(sourceText: line, clientIdentifier: String(index))
            }
            for response in try await session.translations(from: requests) {
                guard let id = response.clientIdentifier, let index = Int(id), lines.indices.contains(index)
                else { exit(1) }
                let mentionsArtist = lines[index].range(of: artist, options: .regularExpression) != nil
                lines[index] = mentionsArtist
                    ? response.targetText.replacingOccurrences(of: "柳智", with: "有智")
                    : response.targetText
            }
            print(lines.joined(separator: "\n"))
        } catch {
            exit(1)
        }
    }
}
