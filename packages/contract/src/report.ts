import { Schema } from "effect"

/**
 * Bug reports from the iOS app: `POST /api/reports`, multipart/form-data with
 * a `report` part (this JSON) and an optional `screenshot` part (JPEG or PNG).
 * Anonymous client input, so every string and the whole body are bounded.
 */
export const REPORT_LIMITS = {
  /** The whole request body. */
  bodyBytes: 4 * 1024 * 1024,
  /** The screenshot part (the app sends ~300 KB JPEGs at 2×). */
  screenshotBytes: 3 * 1024 * 1024,
  /** The `report` JSON part. */
  reportBytes: 32 * 1024,
  noteChars: 4000,
} as const

const Text = (max: number) => Schema.String.check(Schema.isMaxLength(max))
const Short = Text(200)

/** What the stop screen showed when the screenshot was taken. */
export const ReportScreen = Schema.Struct({
  stopKey: Short,
  stopName: Short,
  isNearest: Schema.Boolean,
  modes: Schema.Array(Short).check(Schema.isMaxLength(10)),
  platform: Short,
  feed: Short,
  searchOpen: Schema.Boolean,
  /** The departure being followed (journey mode). */
  followTrip: Schema.optionalKey(Short),
  followRoute: Schema.optionalKey(Short),
  hasLocation: Schema.Boolean,
})
export type ReportScreen = typeof ReportScreen.Type

/** The app's state at the screenshot. No coordinates: the screenshot shows the map. */
export const ReportContext = Schema.Struct({
  /** ISO 8601. */
  takenAt: Short,
  appVersion: Short,
  appBuild: Short,
  os: Short,
  device: Short,
  locale: Short,
  appearance: Short,
  apiBase: Short,
  /** Honeycomb `session.id` of the app session (dataset tablo-ios). */
  sessionId: Schema.optionalKey(Short),
  /** Trace id of the app's `report` span. */
  traceId: Schema.optionalKey(Short),
  screen: Schema.optionalKey(ReportScreen),
})
export type ReportContext = typeof ReportContext.Type

/** The `report` part. */
export const BugReportPayload = Schema.Struct({
  note: Text(REPORT_LIMITS.noteChars),
  context: ReportContext,
})
export type BugReportPayload = typeof BugReportPayload.Type
