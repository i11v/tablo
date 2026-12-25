import Foundation
import Honeycomb
import UIKit

/// A bug report: what the user wrote, the screen they took a screenshot of,
/// and the state the app was in when they took it.
struct BugReport {
    var note: String
    /// JPEG of the app's window, when the user keeps it attached.
    var screenshot: Data?
    var context: ReportContext
}

/// What the app was doing when the screenshot was taken. Sent as JSON next to
/// the screenshot. No coordinates: the screenshot's map is enough to place it.
struct ReportContext: Codable, Equatable {
    var takenAt: Date
    var appVersion: String
    var appBuild: String
    var os: String
    var device: String
    var locale: String
    var appearance: String
    var apiBase: String
    /// Honeycomb's `session.id`: every span of this app session, in `tablo-ios`.
    var sessionId: String?
    /// The trace of the report itself (span `report`).
    var traceId: String?
    var screen: ScreenState?

    /// What the stop screen showed.
    struct ScreenState: Codable, Equatable {
        var stopKey: String
        var stopName: String
        var isNearest: Bool
        var modes: [String]
        var platform: String
        var feed: String
        var searchOpen: Bool
        /// The departure being followed (journey mode).
        var followTrip: String?
        var followRoute: String?
        var hasLocation: Bool
    }

    @MainActor static func current(screen: ScreenState?, at date: Date = Date()) -> ReportContext {
        let info = Bundle.main.infoDictionary ?? [:]
        let device = UIDevice.current
        let style = UITraitCollection.current.userInterfaceStyle
        return ReportContext(
            takenAt: date,
            appVersion: info["CFBundleShortVersionString"] as? String ?? "?",
            appBuild: info["CFBundleVersion"] as? String ?? "?",
            os: "\(device.systemName) \(device.systemVersion)",
            device: Self.modelIdentifier(),
            locale: Locale.current.identifier,
            appearance: style == .dark ? "dark" : "light",
            apiBase: APIConfig.base.absoluteString,
            sessionId: Honeycomb.currentSession()?.id,
            traceId: nil,
            screen: screen
        )
    }

    /// "iPhone17,1"; the simulator reports the model it simulates.
    static func modelIdentifier() -> String {
        if let simulated = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] {
            return "\(simulated) (simulator)"
        }
        var info = utsname()
        uname(&info)
        return withUnsafeBytes(of: &info.machine) { raw in
            String(decoding: raw.prefix { $0 != 0 }, as: UTF8.self)
        }
    }

    /// The lines the report sheet lists under "Sent with it".
    @MainActor var summary: [String] {
        var lines = ["tablo \(appVersion) (\(appBuild)) · \(os) · \(device)"]
        if let screen {
            var stop = "Stop: \(screen.stopName)"
            if screen.isNearest { stop += " (nearest)" }
            if screen.platform != StopModel.allPlatforms { stop += " · platform \(screen.platform)" }
            lines.append(stop)
            if let route = screen.followRoute { lines.append("Following: \(route)") }
            lines.append("Feed: \(screen.feed)\(screen.hasLocation ? "" : " · no location")")
        }
        if apiBase != APIConfig.production.absoluteString { lines.append("Backend: \(apiBase)") }
        if sessionId != nil { lines.append("Telemetry session id") }
        return lines
    }
}

extension StopModel {
    /// The stop screen's state, for a bug report.
    var reportScreen: ReportContext.ScreenState {
        ReportContext.ScreenState(
            stopKey: currentStop.key,
            stopName: currentStop.name,
            isNearest: isNearest,
            modes: modes.map(\.rawValue),
            platform: activePlatform,
            feed: String(describing: feed.status),
            searchOpen: searchOpen,
            followTrip: follow?.departure.tripId,
            followRoute: follow.map { "\($0.departure.route) → \($0.departure.headsign)" },
            hasLocation: location.coordinate != nil
        )
    }
}

/// A multipart/form-data body: named text fields and files.
struct MultipartForm {
    let boundary: String
    private(set) var body = Data()

    init(boundary: String = "tablo-\(UUID().uuidString)") {
        self.boundary = boundary
    }

    var contentType: String { "multipart/form-data; boundary=\(boundary)" }

    mutating func add(name: String, filename: String? = nil, type: String, data: Data) {
        var head = "--\(boundary)\r\nContent-Disposition: form-data; name=\"\(name)\""
        if let filename { head += "; filename=\"\(filename)\"" }
        head += "\r\nContent-Type: \(type)\r\n\r\n"
        body.append(Data(head.utf8))
        body.append(data)
        body.append(Data("\r\n".utf8))
    }

    /// The body with its closing boundary.
    var finished: Data {
        body + Data("--\(boundary)--\r\n".utf8)
    }
}

extension BugReport {
    /// The `report` part: `BugReportPayload` in packages/contract/src/report.ts.
    func payload() throws -> Data {
        struct Payload: Encodable {
            let note: String
            let context: ReportContext
        }
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        return try encoder.encode(Payload(note: note, context: context))
    }

    /// `report`: the payload JSON; `screenshot`: the JPEG, if kept.
    func form(boundary: String = "tablo-\(UUID().uuidString)") throws -> MultipartForm {
        var form = MultipartForm(boundary: boundary)
        form.add(name: "report", type: "application/json", data: try payload())
        if let screenshot {
            form.add(name: "screenshot", filename: "screenshot.jpg", type: "image/jpeg", data: screenshot)
        }
        return form
    }
}
