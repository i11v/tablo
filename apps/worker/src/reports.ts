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

/**
 * Where reports are kept: the worker's R2 bucket, structurally (so tests can
 * pass a Map-backed fake). Each report is `reports/<id>/report.json`, plus
 * `reports/<id>/screenshot.jpg|png` when it came with one.
 */
export interface ReportBucket {
  put(
    key: string,
    value: string | Uint8Array,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>
  get(key: string): Promise<{
    arrayBuffer(): Promise<ArrayBuffer>
    httpMetadata?: { contentType?: string }
  } | null>
  list(options: { prefix: string; delimiter: string; cursor?: string }): Promise<{
    delimitedPrefixes: string[]
    truncated: boolean
    cursor?: string
  }>
}

/** What `reports/<id>/report.json` holds. */
export interface StoredReport {
  readonly id: string
  readonly receivedAt: string
  /** `screenshot.jpg` / `screenshot.png` next to report.json, or null. */
  readonly screenshot: string | null
  readonly note: string
  readonly context: BugReportPayload["context"]
}

/** `20261225T214000Z-1a2b3c4d`: sorts by arrival, unguessable enough to not collide. */
export const reportId = (
  now: Date,
  random: Uint8Array = crypto.getRandomValues(new Uint8Array(4)),
) =>
  now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "Z") +
  "-" +
  [...random].map((b) => b.toString(16).padStart(2, "0")).join("")

const ID = /^\d{8}T\d{6}Z-[0-9a-f]{8}$/

export const storeReport = (bucket: ReportBucket, report: ParsedReport, now = new Date()) =>
  Effect.promise(async () => {
    const id = reportId(now)
    const screenshot = report.screenshot
      ? `screenshot.${report.screenshot.type === "image/png" ? "png" : "jpg"}`
      : null
    if (report.screenshot && screenshot) {
      await bucket.put(`reports/${id}/${screenshot}`, report.screenshot.bytes, {
        httpMetadata: { contentType: report.screenshot.type },
      })
    }
    const stored: StoredReport = {
      id,
      receivedAt: now.toISOString(),
      screenshot,
      note: report.payload.note,
      context: report.payload.context,
    }
    // report.json last: a listed report always has its screenshot in place
    await bucket.put(`reports/${id}/report.json`, JSON.stringify(stored, null, 2), {
      httpMetadata: { contentType: "application/json" },
    })
    return id
  })

/** Every report id, newest first. */
export const listReports = (bucket: ReportBucket) =>
  Effect.promise(async () => {
    const ids: string[] = []
    let cursor: string | undefined
    do {
      const page = await bucket.list({
        prefix: "reports/",
        delimiter: "/",
        ...(cursor ? { cursor } : {}),
      })
      for (const prefix of page.delimitedPrefixes) ids.push(prefix.slice("reports/".length, -1))
      cursor = page.truncated ? page.cursor : undefined
    } while (cursor)
    return ids
      .filter((id) => ID.test(id))
      .sort()
      .reverse()
  })

/** Constant-time string comparison, for the read token. */
const sameSecret = (a: string, b: string) => {
  const x = new TextEncoder().encode(a)
  const y = new TextEncoder().encode(b)
  let diff = x.length ^ y.length
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return diff === 0
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  })

/**
 * `/api/reports`, `/api/reports/:id`, `/api/reports/:id/screenshot`.
 *
 * Anyone may POST a report (the app has no accounts). Reading takes
 * `Authorization: Bearer <TABLO_REPORTS_TOKEN>`; with no token configured,
 * reports can be filed but not read back over HTTP.
 */
export const handleReports = (
  request: Request,
  bucket: ReportBucket,
  readToken: string | undefined,
  now: () => Date = () => new Date(),
): Effect.Effect<Response> =>
  Effect.gen(function* () {
    const path = new URL(request.url).pathname.replace(/\/+$/, "")
    const [, , , id, part, ...rest] = path.split("/") // "", "api", "reports", id?, part?

    if (request.method === "POST" && id === undefined) {
      return yield* parseReport(request).pipe(
        Effect.flatMap((report) => storeReport(bucket, report, now())),
        Effect.map((stored) => json({ id: stored }, 201)),
        Effect.catchTag("ReportRejected", (e) =>
          Effect.succeed(json({ reason: e.reason }, e.status)),
        ),
      )
    }
    if (request.method !== "GET") return json({ reason: "method not allowed" }, 405)

    const auth = request.headers.get("authorization") ?? ""
    const given = auth.startsWith("Bearer ") ? auth.slice("Bearer ".length) : ""
    if (readToken === undefined || readToken.length === 0) return json({ reason: "not found" }, 404)
    if (!sameSecret(given, readToken)) return json({ reason: "unauthorized" }, 401)

    if (id === undefined) return json({ reports: yield* listReports(bucket) })
    if (!ID.test(id) || rest.length > 0) return json({ reason: "not found" }, 404)

    const report = yield* Effect.promise(() => bucket.get(`reports/${id}/report.json`))
    if (report === null) return json({ reason: "not found" }, 404)
    if (part === undefined) {
      return new Response(yield* Effect.promise(() => report.arrayBuffer()), {
        headers: { "content-type": "application/json", "cache-control": "no-store" },
      })
    }
    if (part !== "screenshot") return json({ reason: "not found" }, 404)
    const stored = JSON.parse(
      new TextDecoder().decode(yield* Effect.promise(() => report.arrayBuffer())),
    ) as StoredReport
    const image = stored.screenshot
      ? yield* Effect.promise(() => bucket.get(`reports/${id}/${stored.screenshot}`))
      : null
    if (image === null) return json({ reason: "no screenshot" }, 404)
    return new Response(yield* Effect.promise(() => image.arrayBuffer()), {
      headers: {
        "content-type": image.httpMetadata?.contentType ?? "application/octet-stream",
        "cache-control": "no-store",
      },
    })
  })
