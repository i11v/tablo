import { describe, expect, it } from "vitest"
import { Effect, Exit } from "effect"
import { REPORT_LIMITS } from "@app/contract"
import report from "../../ios/TabloTests/ContractFixtures/report.json"
import {
  handleReports,
  parseReport,
  ReportRejected,
  type ReportBucket,
  type StoredReport,
} from "../src/reports.ts"

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9])
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])

const post = (form: FormData | string, headers: Record<string, string> = {}) =>
  new Request("https://tablo.run/api/reports", { method: "POST", body: form, headers })

const formOf = (parts: Record<string, string | Blob>) => {
  const form = new FormData()
  for (const [name, value] of Object.entries(parts)) {
    if (typeof value === "string") form.set(name, value)
    else form.set(name, value, "screenshot.jpg")
  }
  return form
}

const run = (req: Request) => Effect.runPromiseExit(parseReport(req))

const rejection = async (req: Request) => {
  const exit = await run(req)
  if (Exit.isSuccess(exit)) throw new Error("expected a rejection")
  const error = exit.cause.reasons.find((r) => r._tag === "Fail")?.error
  expect(error).toBeInstanceOf(ReportRejected)
  return error as ReportRejected
}

describe("parseReport", () => {
  it("accepts the app's report with a JPEG screenshot", async () => {
    const exit = await run(
      post(
        formOf({
          report: JSON.stringify(report),
          screenshot: new Blob([JPEG], { type: "image/jpeg" }),
        }),
      ),
    )
    expect(Exit.isSuccess(exit)).toBe(true)
    if (!Exit.isSuccess(exit)) return
    expect(exit.value.payload.note).toBe("Tram 22 isn't on the board")
    expect(exit.value.payload.context.screen?.stopName).toBe("Národní třída")
    expect(exit.value.screenshot?.type).toBe("image/jpeg")
    expect(exit.value.screenshot?.bytes).toEqual(JPEG)
  })

  it("accepts a report part sent as a file, and no screenshot", async () => {
    const exit = await run(
      post(formOf({ report: new Blob([JSON.stringify(report)], { type: "application/json" }) })),
    )
    expect(Exit.isSuccess(exit) && exit.value.screenshot).toBe(undefined)
  })

  it("trusts the bytes, not the part's type", async () => {
    const exit = await run(
      post(
        formOf({
          report: JSON.stringify(report),
          screenshot: new Blob([PNG], { type: "image/jpeg" }),
        }),
      ),
    )
    expect(Exit.isSuccess(exit) && exit.value.screenshot?.type).toBe("image/png")
  })

  it("refuses what isn't multipart", async () => {
    const error = await rejection(
      post(JSON.stringify(report), { "content-type": "application/json" }),
    )
    expect(error.status).toBe(415)
  })

  it("refuses a missing or malformed report", async () => {
    expect((await rejection(post(formOf({ note: "x" })))).status).toBe(400)
    expect((await rejection(post(formOf({ report: "{" })))).status).toBe(400)
    expect((await rejection(post(formOf({ report: JSON.stringify({ note: "x" }) })))).reason).toBe(
      "invalid report",
    )
  })

  it("bounds the note", async () => {
    const long = { ...report, note: "x".repeat(REPORT_LIMITS.noteChars + 1) }
    expect((await rejection(post(formOf({ report: JSON.stringify(long) })))).status).toBe(400)
  })

  it("refuses a screenshot that isn't an image", async () => {
    const error = await rejection(
      post(formOf({ report: JSON.stringify(report), screenshot: new Blob(["<svg/>"]) })),
    )
    expect(error.status).toBe(415)
  })

  it("refuses oversized screenshots and bodies", async () => {
    const big = new Uint8Array(REPORT_LIMITS.screenshotBytes + 1)
    big.set(JPEG)
    const error = await rejection(
      post(formOf({ report: JSON.stringify(report), screenshot: new Blob([big]) })),
    )
    expect(error.status).toBe(413)

    const declared = post(formOf({ report: JSON.stringify(report) }), {
      "content-length": String(REPORT_LIMITS.bodyBytes + 1),
    })
    expect((await rejection(declared)).status).toBe(413)
  })
})

/** R2 stand-in: objects in a Map, listed the way R2 lists with a delimiter. */
const fakeBucket = () => {
  const objects = new Map<string, { bytes: Uint8Array; contentType?: string }>()
  const bucket: ReportBucket = {
    put: async (key, value, options) => {
      const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value
      objects.set(key, {
        bytes,
        ...(options?.httpMetadata?.contentType
          ? { contentType: options.httpMetadata.contentType }
          : {}),
      })
    },
    get: async (key) => {
      const o = objects.get(key)
      if (!o) return null
      return {
        arrayBuffer: async () => o.bytes.slice().buffer,
        httpMetadata: o.contentType ? { contentType: o.contentType } : {},
      }
    },
    list: async ({ prefix, delimiter }) => {
      const prefixes = new Set<string>()
      for (const key of objects.keys()) {
        if (!key.startsWith(prefix)) continue
        const rest = key.slice(prefix.length)
        const cut = rest.indexOf(delimiter)
        if (cut >= 0) prefixes.add(prefix + rest.slice(0, cut + 1))
      }
      return { delimitedPrefixes: [...prefixes], truncated: false }
    },
  }
  return { bucket, objects }
}

describe("handleReports", () => {
  const TOKEN = "s3cret"
  const at = (iso: string) => () => new Date(iso)
  const handle = (
    req: Request,
    bucket: ReportBucket,
    token: string | undefined = TOKEN,
    now = at("2026-12-25T21:40:00.123Z"),
  ) => Effect.runPromise(handleReports(req, bucket, token, now))
  const get = (path: string, token?: string) =>
    new Request(
      `https://tablo.run${path}`,
      token ? { headers: { authorization: `Bearer ${token}` } } : {},
    )

  it("files a report anyone can post, and reads it back with the token", async () => {
    const { bucket, objects } = fakeBucket()
    const res = await handle(
      post(formOf({ report: JSON.stringify(report), screenshot: new Blob([JPEG]) })),
      bucket,
    )
    expect(res.status).toBe(201)
    const { id } = (await res.json()) as { id: string }
    expect(id).toMatch(/^20261225T214000Z-[0-9a-f]{8}$/)
    expect([...objects.keys()].sort()).toEqual([
      `reports/${id}/report.json`,
      `reports/${id}/screenshot.jpg`,
    ])

    const list = await handle(get("/api/reports", TOKEN), bucket)
    expect(await list.json()).toEqual({ reports: [id] })

    const one = await handle(get(`/api/reports/${id}`, TOKEN), bucket)
    const stored = (await one.json()) as StoredReport
    expect(stored).toMatchObject({
      id,
      receivedAt: "2026-12-25T21:40:00.123Z",
      screenshot: "screenshot.jpg",
      note: report.note,
    })
    expect(stored.context.screen?.stopKey).toBe("539")

    const shot = await handle(get(`/api/reports/${id}/screenshot`, TOKEN), bucket)
    expect(shot.headers.get("content-type")).toBe("image/jpeg")
    expect(new Uint8Array(await shot.arrayBuffer())).toEqual(JPEG)
  })

  it("lists newest first", async () => {
    const { bucket } = fakeBucket()
    for (const iso of ["2026-12-24T10:00:00Z", "2026-12-25T10:00:00Z", "2026-12-23T10:00:00Z"]) {
      await handle(post(formOf({ report: JSON.stringify(report) })), bucket, TOKEN, at(iso))
    }
    const { reports } = (await (await handle(get("/api/reports", TOKEN), bucket)).json()) as {
      reports: string[]
    }
    expect(reports.map((id) => id.slice(0, 8))).toEqual(["20261225", "20261224", "20261223"])
  })

  it("keeps reports private", async () => {
    const { bucket } = fakeBucket()
    const res = await handle(post(formOf({ report: JSON.stringify(report) })), bucket)
    const { id } = (await res.json()) as { id: string }
    expect((await handle(get("/api/reports"), bucket)).status).toBe(401)
    expect((await handle(get(`/api/reports/${id}`, "wrong"), bucket)).status).toBe(401)
    // no token configured: nothing can be read
    const unset = await Effect.runPromise(
      handleReports(get("/api/reports", TOKEN), bucket, undefined),
    )
    expect(unset.status).toBe(404)
  })

  it("answers rejected reports with their status", async () => {
    const { bucket, objects } = fakeBucket()
    const res = await handle(post(formOf({ report: "{" })), bucket)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ reason: "invalid report" })
    expect(objects.size).toBe(0)
  })

  it("404s unknown ids and a report without a screenshot", async () => {
    const { bucket } = fakeBucket()
    const { id } = (await (
      await handle(post(formOf({ report: JSON.stringify(report) })), bucket)
    ).json()) as { id: string }
    expect((await handle(get(`/api/reports/${id}/screenshot`, TOKEN), bucket)).status).toBe(404)
    expect((await handle(get("/api/reports/nope", TOKEN), bucket)).status).toBe(404)
    expect(
      (await handle(get("/api/reports/20261225T214000Z-00000000", TOKEN), bucket)).status,
    ).toBe(404)
  })
})
