// Does Chrome's window size explain why Chrome and Lightpanda return different text for the
// same page? Lightpanda does no layout, so a page that builds only what fits on screen builds
// everything there. If that is the reason, a taller Chrome window should close the gap.
//
// Pages: every page in results/run-tuned.json where both browsers got real text (> 100 chars)
// and Chrome's median text differs from Lightpanda's by more than 1%.
// Commands: exactly the tuned ones from bench/run.js, Chrome with Puppeteer's flags; the only
// change is --window-size (taller, then also wider). Each setting runs twice to show
// run-to-run change.
// Text: the same textOf as bench/run.js; "main" is the text inside <main>…</main>, "rest" the
// rest of the page (menus, header, footer). "mainKey" is a short hash of the <main> text with
// every space removed, to tell "same characters, spaced differently" from "different text".
//   bun bench/window-check.js [--runs 2]
// Writes results/window-check.json; dumps go to tmp/dumps/window/.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { AUTOMATION_FLAGS } from "./chrome-flags.js";

const ROOT = path.resolve(import.meta.dir, "..");
const LP = path.join(ROOT, "vendor/lightpanda-1.0.3/lightpanda");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const args = process.argv.slice(2);
const RUNS = Number(args[args.indexOf("--runs") + 1]) || 2;
const TIMEOUT_MS = 30000;
const OUT_DIR = path.join(ROOT, "tmp", "dumps", "window");
fs.mkdirSync(OUT_DIR, { recursive: true });

// Same as bench/run.js, profile "tuned".
const LP_TUNED = ["--wait-until", "networkidle", "--wait-ms", "10000", "--block-urls", "*static.cloudflareinsights.com*"];
const CHROME_TUNED = ["--virtual-time-budget=10000"];
const SETTINGS = [
  { key: "lightpanda", label: "Lightpanda" },
  { key: "chrome", label: "Chrome, window as it comes", size: null },
  { key: "chrome-6000", label: "Chrome, window 1280×6000", size: "1280,6000" },
  { key: "chrome-20000", label: "Chrome, window 1280×20000", size: "1280,20000" },
  { key: "chrome-wide", label: "Chrome, window 2560×20000", size: "2560,20000" },
];

const textOf = (h) => h.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ")
  .replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
function parts(html) {
  const a = html.search(/<main[\s>]/i), b = html.toLowerCase().lastIndexOf("</main>");
  const all = textOf(html).length;
  if (a < 0 || b < a) return { all, main: null, rest: null, mainKey: null };
  const mainText = textOf(html.slice(a, b + 7));
  const mainKey = crypto.createHash("sha1").update(mainText.replace(/[\s\u200b]/g, "")).digest("hex").slice(0, 8);
  return { all, main: mainText.length, rest: textOf(html.slice(0, a) + " " + html.slice(b + 7)).length, mainKey };
}

let seq = 0;
function command(s, url) {
  if (s.key === "lightpanda") return {
    cmd: [LP, "fetch", "--dump", "html", "--obey-robots", "--block-private-networks", ...LP_TUNED, url],
    env: { ...process.env, LIGHTPANDA_DISABLE_TELEMETRY: "true" },
  };
  const dir = path.join(ROOT, "tmp", `chrome-win-${process.pid}-${++seq}`);
  fs.mkdirSync(dir, { recursive: true });
  return {
    cmd: [CHROME, ...AUTOMATION_FLAGS, "--dump-dom", `--user-data-dir=${dir}`, ...CHROME_TUNED,
      ...(s.size ? [`--window-size=${s.size}`] : []), url],
    env: process.env, dir,
  };
}

async function once(s, url) {
  const c = command(s, url);
  const p = Bun.spawn({ cmd: c.cmd, env: c.env, stdout: "pipe", stderr: "ignore" });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    try { process.kill(p.pid, "SIGKILL"); } catch { }
    if (c.dir) Bun.spawnSync(["pkill", "-KILL", "-f", c.dir]);
  }, TIMEOUT_MS);
  const out = await new Response(p.stdout).text();
  const code = await p.exited;
  clearTimeout(timer);
  if (c.dir) fs.rmSync(c.dir, { recursive: true, force: true });
  return { out, code, timedOut };
}

// ---------------------------------------------------------------- which pages
const tuned = JSON.parse(fs.readFileSync(path.join(ROOT, "results", "run-tuned.json"), "utf8"));
const med = (a) => { a = a.filter((x) => x != null).sort((x, y) => x - y); return a.length ? a[Math.floor((a.length - 1) / 2)] : null; };
const pages = tuned.sequential.map((p) => ({
  url: p.url,
  lp: med((p.runs.lightpanda || []).map((r) => r.textChars)),
  ch: med((p.runs.chrome || []).map((r) => r.textChars)),
})).filter((p) => p.lp > 100 && p.ch > 100 && Math.abs(p.ch - p.lp) / p.lp > 0.01);
console.log(`${pages.length} pages where Chrome's text differed from Lightpanda's by more than 1% in the benchmark\n`);

// ---------------------------------------------------------------- run
const result = { runs: RUNS, timeoutMs: TIMEOUT_MS, lpArgs: LP_TUNED, chromeFlags: AUTOMATION_FLAGS, chromeArgs: CHROME_TUNED, settings: SETTINGS, pages: [] };
for (const [i, pg] of pages.entries()) {
  const row = { url: pg.url, benchmark: { lightpanda: pg.lp, chrome: pg.ch }, runs: {} };
  console.log(`## ${i + 1} ${pg.url}`);
  for (let r = 0; r < RUNS; r++) {
    // A different setting goes first each round, as in bench/run.js.
    const order = SETTINGS.slice(r % SETTINGS.length).concat(SETTINGS.slice(0, r % SETTINGS.length));
    for (const s of order) {
      const x = await once(s, pg.url);
      fs.writeFileSync(path.join(OUT_DIR, `${i + 1}-${s.key}-${r + 1}.html`), x.out);
      (row.runs[s.key] ||= []).push({ code: x.code, timedOut: x.timedOut, ...parts(x.out) });
    }
  }
  for (const s of SETTINGS) {
    const rs = row.runs[s.key];
    const f = (k) => rs.map((x) => (x[k] == null ? "–" : x[k])).join(" / ");
    console.log(`  ${s.label.padEnd(28)} all ${f("all").padEnd(16)} main ${f("main").padEnd(16)} rest ${f("rest").padEnd(14)} ${f("mainKey")}`
      + (rs.some((x) => x.code || x.timedOut) ? `  [exit ${rs.map((x) => (x.timedOut ? "timeout" : x.code)).join("/")}]` : ""));
  }
  result.pages.push(row);
}
fs.writeFileSync(path.join(ROOT, "results", "window-check.json"), JSON.stringify(result, null, 1));
console.log("\nwrote results/window-check.json");
