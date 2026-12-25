import XCTest
@testable import Tablo

/// The screenshot → bug report flow and the report's wire form.
@MainActor
final class ReportTests: XCTestCase {
    private var defaults: UserDefaults!
    private var suite: String!

    override func setUp() {
        suite = "ReportTests-\(UUID().uuidString)"
        defaults = UserDefaults(suiteName: suite)
    }

    override func tearDown() {
        defaults.removePersistentDomain(forName: suite)
    }

    private func context(screen: ReportContext.ScreenState? = nil) -> ReportContext {
        ReportContext(
            takenAt: Date(timeIntervalSince1970: 1_798_000_000), appVersion: "0.1.0", appBuild: "1",
            os: "iOS 26.1", device: "iPhone17,1", locale: "en_CZ", appearance: "dark",
            apiBase: "https://tablo.run", sessionId: "s1", traceId: "t1", screen: screen
        )
    }

    private let screen = ReportContext.ScreenState(
        stopKey: "539", stopName: "Národní třída", isNearest: true, modes: ["tram", "bus"],
        platform: StopModel.allPlatforms, feed: "live", searchOpen: false,
        followTrip: "22_1", followRoute: "22 → Bílá Hora", hasLocation: true
    )

    // MARK: Wire form

    func testFormCarriesTheReportJSONAndTheScreenshot() throws {
        let jpeg = Data([0xFF, 0xD8, 0xFF, 0xD9])
        let report = BugReport(note: "Tram 22 missing", screenshot: jpeg, context: context(screen: screen))
        let form = try report.form(boundary: "B")
        XCTAssertEqual(form.contentType, "multipart/form-data; boundary=B")

        let body = form.finished
        let text = String(decoding: body, as: UTF8.self)
        XCTAssertTrue(text.hasPrefix("--B\r\nContent-Disposition: form-data; name=\"report\"\r\nContent-Type: application/json\r\n\r\n"))
        XCTAssertTrue(text.contains("--B\r\nContent-Disposition: form-data; name=\"screenshot\"; filename=\"screenshot.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n"))
        XCTAssertTrue(text.hasSuffix("\r\n--B--\r\n"))
        XCTAssertNotNil(body.range(of: jpeg))

        // the JSON part decodes back to what was sent
        let start = try XCTUnwrap(text.range(of: "\r\n\r\n")).upperBound
        let end = try XCTUnwrap(text.range(of: "\r\n--B", range: start ..< text.endIndex)).lowerBound
        struct Payload: Decodable {
            let note: String
            let context: ReportContext
        }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        let payload = try decoder.decode(Payload.self, from: Data(text[start ..< end].utf8))
        XCTAssertEqual(payload.note, "Tram 22 missing")
        XCTAssertEqual(payload.context, context(screen: screen))
    }

    func testFormWithoutScreenshotHasOnlyTheReport() throws {
        let form = try BugReport(note: "x", screenshot: nil, context: context()).form(boundary: "B")
        let text = String(decoding: form.finished, as: UTF8.self)
        XCTAssertFalse(text.contains("name=\"screenshot\""))
        XCTAssertEqual(text.components(separatedBy: "--B\r\n").count, 2)
    }

    func testSummaryNamesTheStopAndTheJourney() {
        let lines = context(screen: screen).summary
        XCTAssertEqual(lines.first, "tablo 0.1.0 (1) · iOS 26.1 · iPhone17,1")
        XCTAssertTrue(lines.contains("Stop: Národní třída (nearest)"))
        XCTAssertTrue(lines.contains("Following: 22 → Bílá Hora"))
        XCTAssertTrue(lines.contains("Feed: live"))
        XCTAssertFalse(lines.contains { $0.hasPrefix("Backend") })
    }

    // MARK: Flow

    func testScreenshotPromptsThenOpensTheSheetWithThatMoment() throws {
        let reporter = BugReporter(defaults: defaults, center: NotificationCenter())
        reporter.screen = { self.screen }
        reporter.screenshotTaken()
        let prompt = try XCTUnwrap(reporter.prompt)
        XCTAssertEqual(prompt.context.screen, screen)

        reporter.openReport()
        XCTAssertNil(reporter.prompt)
        XCTAssertEqual(reporter.draft?.id, prompt.id)
        XCTAssertEqual(reporter.sendState, .editing)

        // another screenshot while writing (of the sheet itself) isn't a new report
        reporter.screenshotTaken()
        XCTAssertNil(reporter.prompt)
    }

    func testScreenshotNotificationShowsThePrompt() async {
        let center = NotificationCenter()
        let reporter = BugReporter(defaults: defaults, center: center)
        center.post(name: UIApplication.userDidTakeScreenshotNotification, object: nil)
        for _ in 0 ..< 100 where reporter.prompt == nil {
            try? await Task.sleep(for: .milliseconds(20))
        }
        XCTAssertNotNil(reporter.prompt)
    }

    func testDismissingThePromptLeavesNoDraft() {
        let reporter = BugReporter(defaults: defaults, center: NotificationCenter())
        reporter.screenshotTaken()
        reporter.dismissPrompt()
        XCTAssertNil(reporter.prompt)
        XCTAssertNil(reporter.draft)
    }

    func testTurnedOffNoLongerPrompts() {
        let reporter = BugReporter(defaults: defaults, center: NotificationCenter())
        reporter.screenshotTaken()
        reporter.openReport()
        reporter.turnOff()
        XCTAssertNil(reporter.draft)
        reporter.screenshotTaken()
        XCTAssertNil(reporter.prompt)
        XCTAssertFalse(BugReporter(defaults: defaults, center: NotificationCenter()).isEnabled)
    }

    func testNeedsANoteOrTheScreenshotToSend() {
        let reporter = BugReporter(defaults: defaults, center: NotificationCenter())
        reporter.screenshotTaken()
        reporter.openReport()
        let hasImage = reporter.draft?.image != nil
        XCTAssertEqual(reporter.canSend, hasImage)
        reporter.includeScreenshot = false
        XCTAssertFalse(reporter.canSend)
        reporter.note = "  \n"
        XCTAssertFalse(reporter.canSend)
        reporter.note = "Wrong platform"
        XCTAssertTrue(reporter.canSend)
    }
}
