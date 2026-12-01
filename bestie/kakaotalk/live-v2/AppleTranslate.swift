import Foundation
import Translation

@main
struct AppleTranslate {
    // Require an explicit name or form of address for the ambiguous 유지.
    static let particle = #"가|이|는|은|를|을|도|랑|와|과|의|에게|한테"#
    static let address = #"언니|온냐|언냐|누나|님|씨|양"#
    static let protectedAddress = #"(?i:(?:[a-z][a-z0-9+.-]*://|www\.)[^\s<>"']+|[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*|(?:[a-z0-9-]+\.)+[a-z]{2,}(?:/[^\s<>"']*)?)"#
    static let romanNickname = #"(?<![\p{Latin}\p{M}\p{N}_])(?<![\p{Latin}\p{M}\p{N}_]-)[Yy][Uu](?:[Dd][Ii])+(?![\p{Latin}\p{M}\p{N}_])(?!-[\p{Latin}\p{M}\p{N}_])"#
    static let terms = try! NSRegularExpression(pattern:
        protectedAddress + "|(" + romanNickname + #")|(?<![\p{L}\p{N}_])(?:"# +
        #"(정유지|유디+)(?=$|[^\p{L}\p{N}_]|(?:(?:"# + address +
        #")?(?:"# + particle + #")|(?:"# + address + #"|야))(?![가-힣]))|"# +
        #"(유지)(?=(?:[ \t]*(?:"# + address + #")|야)(?:"# + particle + #")?(?![가-힣])))"#)

    static func canonical(_ text: String, match: NSTextCheckingResult) -> String {
        if match.range(at: 1).location != NSNotFound { return text.lowercased() }
        if match.range(at: 2).location != NSNotFound {
            return text == "정유지" ? "鄭有智" : "yu" + String(repeating: "di", count: text.count - 1)
        }
        if match.range(at: 3).location != NSNotFound { return "有智" }
        return text
    }

    static func protect(_ line: String) -> (text: String, replacements: [(String, String)]) {
        let replacementText = NSMutableString(string: line)
        let matches = terms.matches(in: line, range: NSRange(line.startIndex..., in: line))
        let original = line as NSString
        var prefix = "ZXQ"
        while line.range(of: prefix, options: .caseInsensitive) != nil { prefix += "Z" }
        let replacements = matches.enumerated().map { index, match in
            let matched = original.substring(with: match.range)
            return (prefix + String(index) + "QXZ", canonical(matched, match: match))
        }
        for (match, replacement) in zip(matches, replacements).reversed() {
            replacementText.replaceCharacters(in: match.range, with: replacement.0)
        }
        return (replacementText as String, replacements)
    }

    static func restore(_ text: String, replacements: [(String, String)]) throws -> String {
        var result = text
        for (token, name) in replacements {
            guard let match = result.range(of: token, options: .caseInsensitive),
                  result.range(of: token, options: .caseInsensitive, range: match.upperBound..<result.endIndex) == nil
            else { throw CocoaError(.formatting) }
            result.replaceSubrange(match, with: name)
        }
        return result
    }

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
            var lines = body.precomposedStringWithCanonicalMapping.components(separatedBy: "\n")
            let indices = lines.indices.filter { lines[$0].range(of: #"[가-힣]"#, options: .regularExpression) != nil }
            let protected = lines.map(protect)
            let translated = Set(indices)
            for index in lines.indices where !translated.contains(index) {
                lines[index] = try restore(protected[index].text, replacements: protected[index].replacements)
            }
            if indices.isEmpty {
                print(lines.joined(separator: "\n"))
                return
            }
            let requests = indices.map { index in
                TranslationSession.Request(sourceText: protected[index].text, clientIdentifier: String(index))
            }
            var remaining = Set(indices)
            for response in try await session.translations(from: requests) {
                guard let id = response.clientIdentifier, let index = Int(id),
                      remaining.remove(index) != nil else { exit(1) }
                lines[index] = try restore(response.targetText, replacements: protected[index].replacements)
            }
            guard remaining.isEmpty else { exit(1) }
            print(lines.joined(separator: "\n"))
        } catch {
            exit(1)
        }
    }
}
