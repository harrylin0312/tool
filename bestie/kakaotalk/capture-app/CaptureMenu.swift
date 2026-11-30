import AppKit
import Foundation
import ServiceManagement

final class CaptureMenu: NSObject {
    private struct Health: Decodable {
        struct Release: Decodable { let revision: String }
        let reportedAt: String
        let serviceOnline: Bool
        let sourceCaptureReady: Bool
        let lastSuccessfulCaptureAt: String?
        let lastTrustedRelease: Release?
        let translation: String?
        let backup: String
    }

    private let lab: CaptureLab
    private let healthURL: URL
    private var paused = false
    private var timer: Timer?
    private let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    private let menu = NSMenu()
    private let source = NSMenuItem()
    private let live = NSMenuItem()
    private let sync = NSMenuItem()
    private let translation = NSMenuItem()
    private let backup = NSMenuItem()
    private let pause = NSMenuItem()
    private let login = NSMenuItem()

    init(lab: CaptureLab, root: URL) {
        self.lab = lab
        healthURL = root.appendingPathComponent("live-state/local-health.json")
        super.init()
    }

    func start() {
        menu.autoenablesItems = false
        item.button?.title = "Kakao Reader"
        for entry in [source, live, sync, translation, backup] {
            entry.isEnabled = false
            menu.addItem(entry)
        }
        menu.addItem(.separator())
        for (entry, action) in [(pause, #selector(togglePause)), (login, #selector(toggleLogin))] {
            entry.target = self
            entry.action = action
            menu.addItem(entry)
        }
        let quit = NSMenuItem(title: "停止並結束", action: #selector(stop), keyEquivalent: "q")
        quit.target = self
        menu.addItem(quit)
        item.menu = menu
        tick()
        timer = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in self?.tick() }
    }

    private func tick() {
        render()
        if !paused { lab.capture { [weak self] _ in self?.render() } }
    }

    private func render() {
        let status = (try? Data(contentsOf: healthURL)).flatMap { try? JSONDecoder().decode(Health.self, from: $0) }
        let parser = ISO8601DateFormatter()
        parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let at = status.flatMap { parser.date(from: $0.reportedAt) }
        let online = at.map { abs($0.timeIntervalSinceNow) <= 10 } == true && status?.serviceOnline == true
        source.title = paused ? "擷取：暫停" : (online && status?.sourceCaptureReady == true ? "擷取：就緒" : "擷取：狀態未確認")
        live.title = online ? "Live：在線（版本 \(status?.lastTrustedRelease?.revision ?? "—")）" : "Live：未確認在線"
        sync.title = "最後擷取：\(status?.lastSuccessfulCaptureAt ?? "—")"
        translation.title = "翻譯：\(online ? status?.translation ?? "未啟用或尚無狀態" : "—")"
        backup.title = "備援：\(online ? (status?.backup == "configured" ? "已設定" : "未設定") : "—")"
        pause.title = paused ? "繼續擷取" : "暫停後續擷取"
        if #available(macOS 13, *) {
            let state = SMAppService.mainApp.status
            login.title = state == .enabled ? "關閉登入啟動" :
                state == .requiresApproval ? "在系統設定核准登入啟動" : "開啟登入啟動"
            login.isEnabled = Bundle.main.bundleIdentifier == "local.kakaotalkreader.capturelab.integration"
                && FileManager.default.fileExists(atPath: FileManager.default.homeDirectoryForCurrentUser
                    .appendingPathComponent("Library/Application Support/KakaoTalkReaderV2/CaptureLabIntegration/isolated-source/.menu-enabled").path)
        } else { login.title = "登入啟動不可用"; login.isEnabled = false }
    }

    @objc private func togglePause() { paused.toggle(); render() }
    @objc private func stop() { lab.stop() }

    @objc private func toggleLogin() {
        if #available(macOS 13, *) {
            let service = SMAppService.mainApp
            do {
                switch service.status {
                case .enabled: try service.unregister()
                case .requiresApproval: SMAppService.openSystemSettingsLoginItems()
                default: try service.register()
                }
            } catch { lab.note("login-setting-failed") }
            render()
        }
    }
}
