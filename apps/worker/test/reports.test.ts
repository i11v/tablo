import { describe, expect, it } from "vitest"
import { Effect, Exit } from "effect"
import { REPORT_LIMITS } from "@app/contract"
import report from "../../ios/TabloTests/ContractFixtures/report.json"
import { parseReport, ReportRejected } from "../src/reports.ts"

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
