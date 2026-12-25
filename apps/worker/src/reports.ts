import { BugReportPayload, REPORT_LIMITS } from "@app/contract"
import { Effect, Schema } from "effect"

/** A bug report the worker accepted, ready to hand to wherever reports go. */
export interface ParsedReport {
  readonly payload: BugReportPayload
  readonly screenshot?: {
    readonly bytes: Uint8Array
    readonly type: "image/jpeg" | "image/png"
  }
}

/** Why a report was refused, as the HTTP status the client gets. */
export class ReportRejected extends Schema.TaggedError<ReportRejected>()("ReportRejected", {
  status: Schema.Literals([400, 413, 415]),
  reason: Schema.String,
}) {}

const reject = (status: 400 | 413 | 415, reason: string) =>
  Effect.fail(new ReportRejected({ status, reason }))

/** JPEG and PNG by their first bytes, whatever the part claims. */
const sniffImage = (bytes: Uint8Array): "image/jpeg" | "image/png" | undefined => {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg"
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (png.every((b, i) => bytes[i] === b)) return "image/png"
  return undefined
}

/**
 * A form part. The default @cloudflare/workers-types entry types `get` as the
 * pre-2021 runtime did (string only); at this worker's compatibility date file
 * parts come back as File.
 */
const part = (form: FormData, name: string) => form.get(name) as unknown as string | File | null

const decodePayload = Schema.decodeUnknownEffect(Schema.fromJsonString(BugReportPayload))

/**
 * `POST /api/reports`: multipart/form-data with a `report` JSON part (see
 * BugReportPayload) and an optional `screenshot` (JPEG or PNG). Checks the
 * declared size before reading the body, then each part.
 */
export const parseReport = (request: Request): Effect.Effect<ParsedReport, ReportRejected> =>
  Effect.gen(function* () {
    const type = request.headers.get("content-type") ?? ""
    if (!type.toLowerCase().startsWith("multipart/form-data")) {
      return yield* reject(415, "expected multipart/form-data")
    }
    const declared = Number(request.headers.get("content-length") ?? NaN)
    if (declared > REPORT_LIMITS.bodyBytes) return yield* reject(413, "report too large")

    const form = yield* Effect.tryPromise({
      try: () => request.formData(),
      catch: () => new ReportRejected({ status: 400, reason: "unreadable form" }),
    })

    const report = part(form, "report")
    if (report === null) return yield* reject(400, "missing report part")
    const json =
      typeof report === "string"
        ? report
        : report.size > REPORT_LIMITS.reportBytes
          ? undefined
          : yield* Effect.promise(() => report.text())
    if (json === undefined || json.length > REPORT_LIMITS.reportBytes) {
      return yield* reject(413, "report part too large")
    }
    const payload = yield* decodePayload(json).pipe(
      Effect.mapError(() => new ReportRejected({ status: 400, reason: "invalid report" })),
    )

    const file = part(form, "screenshot")
    if (file === null) return { payload }
    if (typeof file === "string") return yield* reject(400, "screenshot must be a file")
    if (file.size > REPORT_LIMITS.screenshotBytes) {
      return yield* reject(413, "screenshot too large")
    }
    const bytes = new Uint8Array(yield* Effect.promise(() => file.arrayBuffer()))
    const image = sniffImage(bytes)
    if (image === undefined) return yield* reject(415, "screenshot must be JPEG or PNG")
    return { payload, screenshot: { bytes, type: image } }
  })
