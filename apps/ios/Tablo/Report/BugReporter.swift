import Observation
import OpenTelemetryApi
import UIKit

/// Screenshot → bug report. When the user takes a screenshot, the app grabs
/// its own window at that moment (an app can't read the screenshot itself
/// without photo-library access), then offers to report a problem with it for
/// a few seconds. Accepting opens the report sheet with that capture and the
/// app's state from the same moment.
///
/// Each prompt is one `report` trace in `tablo-ios`; its `tablo.outcome` is
/// sent, cancelled, ignored or failed.
@MainActor
@Observable
final class BugReporter {
    /// A screenshot moment the prompt offers to report.
    struct Capture: Identifiable {
        let id = UUID()
        let image: UIImage?
        var context: ReportContext
    }

    enum SendState: Equatable {
        case editing
        case sending
        case sent
        case failed(String)
    }

    /// How long the prompt stays up.
    static let promptDuration: Duration = .seconds(6)
    /// The `UserDefaults` switch (default on).
    static let enabledKey = "TabloReportOnScreenshot"

    /// Shown as the prompt banner.
    private(set) var prompt: Capture?
    /// Shown as the report sheet.
    var draft: Capture?
    var note = ""
    var includeScreenshot = true
    private(set) var sendState: SendState = .editing

    /// The stop screen's state, read when a screenshot is taken.
    @ObservationIgnored var screen: (() -> ReportContext.ScreenState?)?

    @ObservationIgnored private let api: TabloAPI
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private var observer: NSObjectProtocol?
    @ObservationIgnored private var promptTimer: Task<Void, Never>?
    @ObservationIgnored private var span: Span?

    init(api: TabloAPI = TabloAPI(), defaults: UserDefaults = .standard, center: NotificationCenter = .default) {
        self.api = api
        self.defaults = defaults
        observer = center.addObserver(forName: UIApplication.userDidTakeScreenshotNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.screenshotTaken() }
        }
    }

    var isEnabled: Bool {
        defaults.object(forKey: Self.enabledKey) as? Bool ?? true
    }

    var canSend: Bool {
        sendState != .sending && sendState != .sent
            && (!note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || (includeScreenshot && draft?.image != nil))
    }

    // MARK: Flow

    func screenshotTaken() {
        // a screenshot of the report sheet, or with reporting off, isn't a new report
        guard isEnabled, draft == nil else { return }
        if prompt != nil { finish("ignored") }
        let span = Telemetry.span("report", parent: nil)
        self.span = span
        var context = ReportContext.current(screen: screen?())
        context.traceId = span.context.isValid ? span.context.traceId.hexString : nil
        prompt = Capture(image: Self.captureWindow(), context: context)
        promptTimer?.cancel()
        promptTimer = Task { [weak self] in
            try? await Task.sleep(for: Self.promptDuration)
            guard !Task.isCancelled else { return }
            self?.dismissPrompt()
        }
    }

    /// The prompt's "Report" button.
    func openReport() {
        guard let prompt else { return }
        promptTimer?.cancel()
        self.prompt = nil
        note = ""
        includeScreenshot = prompt.image != nil
        sendState = .editing
        span?.addEvent(name: "opened")
        draft = prompt
    }

    /// The prompt timed out or was closed.
    func dismissPrompt() {
        promptTimer?.cancel()
        guard prompt != nil else { return }
        prompt = nil
        finish("ignored")
    }

    /// "Don't ask again" from the sheet: no more prompts on screenshots.
    func turnOff() {
        defaults.set(false, forKey: Self.enabledKey)
        cancel()
    }

    func cancel() {
        draft = nil
        if sendState != .sent { finish("cancelled") }
    }

    func send() async {
        guard let draft, canSend else { return }
        sendState = .sending
        let report = BugReport(
            note: note.trimmingCharacters(in: .whitespacesAndNewlines),
            screenshot: includeScreenshot ? draft.image?.jpegData(compressionQuality: 0.7) : nil,
            context: draft.context
        )
        span?.setAttribute(key: "report.has_screenshot", value: report.screenshot != nil)
        span?.setAttribute(key: "report.note_length", value: report.note.count)
        do {
            try await api.sendReport(report, parent: span)
            sendState = .sent
            finish("sent")
            try? await Task.sleep(for: .seconds(1.2))
            if self.draft?.id == draft.id { self.draft = nil }
        } catch {
            sendState = .failed(Self.message(for: error))
            span?.setAttribute(key: "report.error", value: String(describing: error))
        }
    }

    private func finish(_ outcome: String) {
        guard let span else { return }
        span.setAttribute(key: "tablo.outcome", value: outcome)
        span.end()
        self.span = nil
    }

    private static func message(for error: Error) -> String {
        if let url = error as? URLError, [.notConnectedToInternet, .networkConnectionLost, .timedOut].contains(url.code) {
            return "No connection. Try again in a moment."
        }
        if error as? APIError == .notFound {
            return "This server doesn't take reports yet."
        }
        return "Couldn't send the report. Try again."
    }

    // MARK: Capture

    /// The key window as the user sees it, at up to 2× (enough to read, a few hundred KB as JPEG).
    static func captureWindow() -> UIImage? {
        let window = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap(\.windows)
            .first { $0.isKeyWindow }
        guard let window, window.bounds.width > 0 else { return nil }
        let format = UIGraphicsImageRendererFormat()
        format.scale = min(2, window.screen.scale)
        return UIGraphicsImageRenderer(bounds: window.bounds, format: format).image { _ in
            window.drawHierarchy(in: window.bounds, afterScreenUpdates: false)
        }
    }
}
