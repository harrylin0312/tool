import AppKit
import Foundation
import OSLog
import ServiceManagement

private let logger = Logger(subsystem: "local.kakaotalkreader.capturelab", category: "capture")
private let fm = FileManager.default

struct LabError: Error {}

struct Settings: Decodable {
    struct Capture: Decodable {
        let database: String
        let keyFile: String
    }
    let repo: String
    let witness: String
    let capture: Capture
}

func configuredLoginRoot() -> URL? {
    let base = fm.homeDirectoryForCurrentUser.appendingPathComponent(
        "Library/Application Support/KakaoTalkReaderV2/CaptureLabIntegration")
        .resolvingSymlinksInPath()
    let config = base.appendingPathComponent("login-profile")
    guard (try? config.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true,
          config.resolvingSymlinksInPath() == config,
          let attributes = try? fm.attributesOfItem(atPath: config.path),
          (attributes[.posixPermissions] as? NSNumber)?.intValue == 0o600,
          (attributes[.ownerAccountID] as? NSNumber)?.uint32Value == getuid(),
          let value = try? String(contentsOf: config, encoding: .utf8) else { return nil }
    let name = value.trimmingCharacters(in: .whitespacesAndNewlines)
    guard name.range(of: "^[A-Za-z0-9][A-Za-z0-9_-]*$", options: .regularExpression) != nil else { return nil }
    let root = base.appendingPathComponent(name)
    guard root.resolvingSymlinksInPath() == root,
          fm.isReadableFile(atPath: root.appendingPathComponent(".menu-enabled").path) else { return nil }
    return root
}

final class CaptureLab {
    private let root: URL
    private let settings: Settings
    private let worker: URL
    private var child: Process?
    private var stopped = false
    private let instanceLock: FileHandle

    init(root: URL) throws {
        self.root = root.resolvingSymlinksInPath()
        let settingsURL = self.root.appendingPathComponent("settings.json")
        let mark = self.root.appendingPathComponent(".capture-lab")
        let permissions = try fm.attributesOfItem(atPath: self.root.path)[.posixPermissions] as? NSNumber
        guard permissions?.intValue == 0o700,
              fm.isReadableFile(atPath: mark.path),
              let resources = Bundle.main.resourceURL else { throw LabError() }
        settings = try JSONDecoder().decode(Settings.self, from: Data(contentsOf: settingsURL))
        for file in [settings.repo, settings.witness, settings.capture.keyFile] {
            let target = URL(fileURLWithPath: file).resolvingSymlinksInPath()
            guard target.deletingLastPathComponent().path == self.root.path,
                  fm.isReadableFile(atPath: target.path) else { throw LabError() }
        }
        let lockPath = self.root.appendingPathComponent("capture-lab.lock")
        let fd = open(lockPath.path, O_CREAT | O_RDWR | O_NOFOLLOW | O_CLOEXEC, 0o600)
        guard fd >= 0 else { throw LabError() }
        guard flock(fd, LOCK_EX | LOCK_NB) == 0 else { close(fd); throw LabError() }
        instanceLock = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        worker = resources.appendingPathComponent("product/live-v2/worker.py")
    }

    func note(_ status: String) {
        logger.notice("\(status, privacy: .public)")
        print(status)
        fflush(stdout)
        let file = root.appendingPathComponent("capture-lab.log")
        if !fm.fileExists(atPath: file.path) {
            _ = fm.createFile(atPath: file.path, contents: nil, attributes: [.posixPermissions: 0o600])
        }
        if let log = try? FileHandle(forWritingTo: file) {
            defer { try? log.close() }
            _ = try? log.seekToEnd()
            let line = ISO8601DateFormatter().string(from: Date()) + " " + status + "\n"
            try? log.write(contentsOf: Data(line.utf8))
        }
    }

    func probe() -> Bool {
        do {
            let handle = try FileHandle(forReadingFrom: URL(fileURLWithPath: settings.capture.database))
            defer { try? handle.close() }
            guard try handle.read(upToCount: 1)?.isEmpty == false else {
                note("source-empty")
                return false
            }
            note("source-read-ok")
            return true
        } catch {
            let ns = error as NSError
            let underlying = ns.userInfo[NSUnderlyingErrorKey] as? NSError
            if ns.code == NSFileReadNoPermissionError || underlying?.code == Int(EPERM) ||
                underlying?.code == Int(EACCES) {
                note("source-access-denied")
            } else {
                note("source-read-failed")
            }
            return false
        }
    }

    func capture(then: @escaping (Bool) -> Void) {
        guard !stopped, child == nil else { return }
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/opt/homebrew/bin/python3")
        process.arguments = ["-B", worker.path, "capture", root.path]
        process.environment = ["PATH": "/opt/homebrew/bin:/usr/bin:/bin",
                               "PYTHONDONTWRITEBYTECODE": "1"]
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        process.terminationHandler = { [weak self] result in
            DispatchQueue.main.async {
                guard let self else { return }
                self.child = nil
                let ok = result.terminationStatus == 0
                if result.terminationReason == .uncaughtSignal {
                    self.note("capture-interrupted")
                } else {
                    switch result.terminationStatus {
                    case 0: self.note("capture-ok")
                    case 21: self.note("capture-witness-recovery-required")
                    case 22: self.note("capture-retry-sqlite-busy")
                    case 23: self.note("capture-sqlite-failed")
                    default: self.note("capture-failed")
                    }
                }
                if self.stopped { exit(0) }
                then(ok)
            }
        }
        do {
            try process.run()
            child = process
        } catch {
            note("worker-start-failed")
            then(false)
        }
    }

    func stop() {
        stopped = true
        if let child, child.isRunning { child.terminate() }
        else { exit(0) }
    }
}

func scheduleCaptureTimer(_ action: @escaping @Sendable (Timer) -> Void) -> Timer {
    let interval: TimeInterval = 3
    let next = (floor(Date().timeIntervalSince1970 / interval) + 1) * interval
    let timer = Timer(fire: Date(timeIntervalSince1970: next), interval: interval,
                      repeats: true, block: action)
    RunLoop.main.add(timer, forMode: .common)
    return timer
}

@main
struct Main {
    static func main() {
        var args = Array(CommandLine.arguments.dropFirst())
        if args.isEmpty {
            guard let root = configuredLoginRoot() else {
                fputs("invalid-login-profile\n", stderr)
                exit(2)
            }
            args = ["--menu", root.path]
        }
        if args == ["--login-status"] {
            if #available(macOS 13, *) {
                print(SMAppService.mainApp.status.rawValue)
            }
            return
        }
        guard args.count == 2, ["--probe", "--once", "--run", "--menu"].contains(args[0]),
              NSString(string: args[1]).isAbsolutePath else {
            fputs("Usage: CaptureLab --probe|--once|--run PRIVATE_ROOT\n", stderr)
            exit(2)
        }
        do {
            let lab = try CaptureLab(root: URL(fileURLWithPath: args[1]))
            if args[0] == "--probe" { exit(lab.probe() ? 0 : 1) }
            guard lab.probe() else { exit(1) }
            signal(SIGTERM, SIG_IGN)
            signal(SIGINT, SIG_IGN)
            let signals = [SIGTERM, SIGINT].map { value in
                let source = DispatchSource.makeSignalSource(signal: value, queue: .main)
                source.setEventHandler { lab.stop() }
                source.resume()
                return source
            }
            let mode = args[0]
            if mode == "--menu" {
                let app = NSApplication.shared
                app.setActivationPolicy(.accessory)
                let menu = CaptureMenu(lab: lab, root: URL(fileURLWithPath: args[1]))
                menu.start()
                withExtendedLifetime((signals, menu)) { app.run() }
                return
            }
            if mode == "--once" {
                lab.capture { exit($0 ? 0 : 1) }
            } else {
                lab.capture { _ in }
                _ = scheduleCaptureTimer { _ in
                    lab.capture { _ in }
                }
            }
            withExtendedLifetime(signals) { RunLoop.main.run() }
        } catch {
            fputs("invalid-isolated-configuration\n", stderr)
            exit(2)
        }
    }
}
