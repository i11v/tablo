/**
 * Read the bug reports people filed from the iOS app (screenshot → "Report").
 *
 *   bun run reports              fetch new reports, list them newest first
 *   bun run reports <id>         one report in full, and where its screenshot is
 *   bun run reports --api <url>  another backend (a PR preview, say)
 *
 * Reports live in the worker's private R2 bucket (apps/worker/src/reports.ts);
 * reading them takes the worker's TABLO_REPORTS_TOKEN, from $TABLO_REPORTS_TOKEN
 * or ~/.config/tablo/reports-token. Each one is kept under
 * ~/.cache/tablo/reports/<host>/<id>/ (report.json + the screenshot), or
 * $TABLO_REPORTS_DIR, so a report is downloaded once.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

interface StoredReport {
  id: string
  receivedAt: string
  screenshot: string | null
  note: string
  context: {
    appVersion: string
    appBuild: string
    os: string
    device: string
    sessionId?: string
    traceId?: string
    screen?: { stopName: string; followRoute?: string; feed: string }
  }
}

const args = process.argv.slice(2)
const flag = (name: string) => {
  const i = args.indexOf(name)
  if (i < 0) return undefined
  const value = args[i + 1]
  args.splice(i, 2)
  return value
}
if (args.includes("--help") || args.includes("-h")) {
  console.log(readFileSync(import.meta.filename, "utf8").split("*/")[0])
  process.exit(0)
}

const api = (flag("--api") ?? process.env.TABLO_API_BASE ?? "https://tablo.run").replace(/\/+$/, "")
const tokenFile = join(homedir(), ".config/tablo/reports-token")
const token =
  process.env.TABLO_REPORTS_TOKEN?.trim() ||
  (existsSync(tokenFile) ? readFileSync(tokenFile, "utf8").trim() : "")
if (!token) {
  console.error(`No read token: set TABLO_REPORTS_TOKEN or put it in ${tokenFile}.`)
  process.exit(1)
}
const root = join(
  process.env.TABLO_REPORTS_DIR ?? join(homedir(), ".cache/tablo/reports"),
  new URL(api).host,
)

const fetchOk = async (path: string) => {
  const res = await fetch(api + path, { headers: { authorization: `Bearer ${token}` } })
  if (res.status === 401) throw new Error(`${api} refused the token (401).`)
  if (res.status === 404 && path === "/api/reports") {
    throw new Error(
      `${api} has no report reading (no TABLO_REPORTS_TOKEN deployed, or an older build).`,
    )
  }
  if (!res.ok) throw new Error(`GET ${path}: HTTP ${res.status}`)
  return res
}

/** Download what isn't on disk yet; return every report id, newest first. */
const sync = async (): Promise<string[]> => {
  const { reports } = (await (await fetchOk("/api/reports")).json()) as { reports: string[] }
  for (const id of reports) {
    const dir = join(root, id)
    if (existsSync(join(dir, "report.json"))) continue
    mkdirSync(dir, { recursive: true })
    const text = await (await fetchOk(`/api/reports/${id}`)).text()
    const report = JSON.parse(text) as StoredReport
    if (report.screenshot) {
      const bytes = await (await fetchOk(`/api/reports/${id}/screenshot`)).arrayBuffer()
      writeFileSync(join(dir, report.screenshot), new Uint8Array(bytes))
    }
    // last, so a half-finished download is retried
    writeFileSync(join(dir, "report.json"), text)
  }
  return reports
}

const load = (id: string) =>
  JSON.parse(readFileSync(join(root, id, "report.json"), "utf8")) as StoredReport

const firstLine = (text: string) => text.split("\n")[0]!.slice(0, 80) || "(no note)"

try {
  const [id] = args
  if (id === undefined) {
    const ids = await sync()
    if (ids.length === 0) console.log(`No reports on ${api}.`)
    for (const r of ids.map(load)) {
      const where = r.context.screen?.stopName ?? "?"
      console.log(`${r.id}  ${r.receivedAt.slice(0, 16)}  ${where}  ${firstLine(r.note)}`)
    }
    if (ids.length > 0) console.log(`\n${ids.length} report(s) in ${root}`)
  } else {
    if (!existsSync(join(root, id, "report.json"))) await sync()
    if (!existsSync(join(root, id, "report.json"))) throw new Error(`No report ${id} on ${api}.`)
    const r = load(id)
    console.log(JSON.stringify(r, null, 2))
    const shots = readdirSync(join(root, id)).filter((f) => f.startsWith("screenshot."))
    for (const f of shots) console.log(`\nscreenshot: ${join(root, id, f)}`)
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
