// Lightpanda vs headless Chrome on the pages coding agents on this Mac fetched.
// What is measured and how: METHOD.md.
//
//   bun bench/run.js urls.txt [--profile default|tuned] [--runs 3] [--parallel 4,8]
//
// Timing runs and memory runs are separate. Watching memory (ps + footprint) costs CPU
// and slows both browsers, so nothing watches a timing run.

import fs from "node:fs";
import path from "node:path";
import { AUTOMATION_FLAGS, chromeKind } from "./chrome-flags.js";

const ROOT = path.resolve(import.meta.dir, "..");
const LP = path.join(ROOT, "vendor/lightpanda-1.0.3/lightpanda");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const TIME = "/usr/bin/time";
const TIMEOUT_MS = 30000;
const SAMPLE_MS = 100;

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : dflt; };
const RUNS = Number(opt("--runs", "3"));
const PARALLEL = String(opt("--parallel", "4,8")).split(",").filter(Boolean).map(Number);
const PROFILE = opt("--profile", "default");
const OUT = opt("--out", "");
const CHROME_EXTRA = opt("--chrome-extra", "").split(" ").filter(Boolean); // for one-off checks, e.g. --disable-gpu
const urlFile = args[0] || "urls.txt";

// default: both engines as they come (dump at `load`; Lightpanda caps the wait at 5 s).
// tuned: JS-built pages are not done at `load`, so wait for the network to settle; and
// Lightpanda with --obey-robots asks every third-party script host for robots.txt, which
// stalled pages on Cloudflare's analytics beacon, so that one script is not loaded.
const PROFILES = {
  default: { lp: [], chrome: [] },
  tuned: {
    lp: ["--wait-until", "networkidle", "--wait-ms", "10000", "--block-urls", "*static.cloudflareinsights.com*"],
    chrome: ["--virtual-time-budget=10000"],
  },
};
const EXTRA = PROFILES[PROFILE];
if (!EXTRA) { console.error(`unknown profile ${PROFILE}`); process.exit(2); }
const urls = fs.readFileSync(path.resolve(ROOT, urlFile), "utf8").split("\n")
  .map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));

// ---------------------------------------------------------------- the commands
let seq = 0;
const LP_ENV = { ...process.env, LIGHTPANDA_DISABLE_TELEMETRY: "true" };
const engines = {
  lightpanda: (url, dump = "html") => ({
    cmd: [LP, "fetch", "--dump", dump, "--obey-robots", "--block-private-networks", ...EXTRA.lp, url],
    env: LP_ENV,
  }),
  // Puppeteer's default launch (bench/chrome-flags.js).
  chrome: (url) => chromeWith([], url),
  // The same, with the GPU process off: the lightest Chrome that still gets the pages.
  "chrome-nogpu": (url) => chromeWith(["--disable-gpu"], url),
};
function chromeWith(more, url) {
  const dir = path.join(ROOT, "tmp", `chrome-${process.pid}-${++seq}`); // fresh profile: no cache, no cookies
  fs.mkdirSync(dir, { recursive: true });
  return {
    cmd: [CHROME, ...AUTOMATION_FLAGS, ...more, "--dump-dom", `--user-data-dir=${dir}`, ...EXTRA.chrome, ...CHROME_EXTRA, url],
    env: process.env, profileDir: dir,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

// ---------------------------------------------------------------- process tree and footprint
const commands = new Map(); // pid -> command line, for naming Chrome's process kinds
async function childrenMap() {
  const t = await new Response(Bun.spawn(["ps", "-A", "-o", "pid=,ppid=,command="], { stdout: "pipe" }).stdout).text();
  const kids = new Map();
  for (const l of t.split("\n")) {
    const m = l.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/);
    if (!m) continue;
    const p = Number(m[1]), pp = Number(m[2]);
    commands.set(p, m[3]);
    (kids.get(pp) || kids.set(pp, []).get(pp)).push(p);
  }
  return kids;
}
// By the program that runs, not by any text in the arguments (Chrome's profile folder sits
// under this project, whose name contains "lightpanda").
const kindOf = (pid) => { const c = commands.get(pid) || ""; return c.startsWith(LP) ? "lightpanda" : chromeKind(c); };
const treeOf = (root, kids) => { const out = [root]; for (let i = 0; i < out.length; i++) out.push(...(kids.get(out[i]) || [])); return out; };

// footprint(1): with several pids it de-duplicates memory they share and prints
// "Summary Footprint". Each process also reports phys_footprint_peak, its own peak so far.
async function footprintOf(pids) {
  const f = Bun.spawn(["footprint", "--noCategories", "-f", "bytes", ...pids.flatMap((p) => ["-p", String(p)])],
    { stdout: "pipe", stderr: "ignore" });
  const o = await new Response(f.stdout).text();
  const peaks = new Map(), now = new Map();
  for (const m of o.matchAll(/\[(\d+)\]: 64-bit[\s\S]*?phys_footprint_peak:\s*(\d+) B/g)) peaks.set(Number(m[1]), Number(m[2]));
  for (const m of o.matchAll(/\[(\d+)\]: 64-bit\s+Footprint:\s*(\d+) B/g)) now.set(Number(m[1]), Number(m[2]));
  const summary = o.match(/Summary Footprint:\s*(\d+) B/) || o.match(/Footprint:\s*(\d+) B/);
  return { dedup: summary ? Number(summary[1]) : null, peaks, now };
}

// Watches the trees under each /usr/bin/time wrapper (the wrapper itself is left out).
// At the sample with the highest de-duplicated total it also keeps each process's own
// footprint at that moment, grouped by kind (Chrome: browser, renderer, GPU, network, ...).
// With `timeline` set, every sample is kept as { t, mb, procs } for the over-time chart.
class Sampler {
  roots = new Map(); // time pid -> { pids, dedupPeak, sumPeaks, samples, atPeak }
  totalDedupPeak = 0;
  totalSumPeaks = 0;
  timeline = null;
  t0 = 0;
  stopped = false;
  add(pid) { const s = { pids: [], dedupPeak: 0, sumPeaks: 0, samples: 0, atPeak: {} }; this.roots.set(pid, s); return s; }
  remove(pid) { this.roots.delete(pid); }
  reset(withTimeline = false) { this.totalDedupPeak = 0; this.totalSumPeaks = 0; this.timeline = withTimeline ? [] : null; this.t0 = performance.now(); }
  async loop() {
    while (!this.stopped) {
      if (this.roots.size) {
        const kids = await childrenMap();
        const live = [...this.roots.values()];
        for (const [root, s] of this.roots) { const t = treeOf(root, kids).slice(1); if (t.length) s.pids = t; }
        const all = live.flatMap((s) => s.pids);
        if (all.length) {
          const { dedup, peaks, now } = await footprintOf(all);
          let sumAll = 0;
          for (const s of live) {
            const sp = s.pids.reduce((a, p) => a + (peaks.get(p) || 0), 0);
            s.sumPeaks = Math.max(s.sumPeaks, sp);
            sumAll += sp;
            if (dedup != null) s.samples++;
            if (dedup != null && live.length === 1 && dedup > s.dedupPeak) {
              s.dedupPeak = dedup;
              s.atPeak = {};
              for (const p of s.pids) { const k = kindOf(p); s.atPeak[k] = (s.atPeak[k] || 0) + (now.get(p) || 0); }
            }
          }
          if (dedup != null) this.totalDedupPeak = Math.max(this.totalDedupPeak, dedup);
          this.totalSumPeaks = Math.max(this.totalSumPeaks, sumAll);
          if (dedup != null && this.timeline) this.timeline.push({ t: Math.round(performance.now() - this.t0), mb: MB(dedup), procs: all.length });
        }
      }
      await Bun.sleep(SAMPLE_MS);
    }
  }
}

// ---------------------------------------------------------------- one fetch
const textOf = (h) => h.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ")
  .replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
const MB = (b) => (b == null ? null : +(b / 1048576).toFixed(1));

// Two runs once went past the time limit and finished on their own at 45 s (cause not found),
// so the kill is done twice: the process tree, and for Chrome every process that has the
// run's own profile folder on its command line. Failures are logged.
async function killTree(root, pattern) {
  try {
    const kids = await childrenMap();
    for (const p of treeOf(root, kids).reverse()) { try { process.kill(p, "SIGKILL"); } catch { } }
  } catch (e) { console.error(`timeout kill of ${root} failed: ${e?.message}`); }
  if (pattern) Bun.spawnSync(["pkill", "-KILL", "-f", pattern]);
}

// /usr/bin/time -l prints, after the child exits, its exact lifetime "peak memory
// footprint" and "maximum resident set size" (that one process only, not its children).
function timeStats(err) {
  const num = (re) => { const m = err.match(re); return m ? Number(m[1]) : null; };
  return { peakFootprint: num(/(\d+)\s+peak memory footprint/), maxRss: num(/(\d+)\s+maximum resident set size/) };
}
// Log excerpts are kept for reading, without the home folder or clock times in them.
const HOME = process.env.HOME || "";
const clean = (s) => (HOME ? s.replaceAll(HOME, "~") : s)
  .replace(/\$time=\d+ /g, "").replace(/\[(\d+):(\d+):\d{4}\/\d{6}\.\d+:/g, "[$1:$2:");
const stripTime = (err) => err.split("\n").filter((l) => !/^\s+[\d.]+\s+(real|[a-z ]+)$|^\s*\d+\s+[a-z ]+$/.test(l)).join("\n");

async function fetchOnce(spec, sampler = null) {
  const t0 = performance.now();
  const proc = Bun.spawn({ cmd: [TIME, "-l", ...spec.cmd], env: spec.env, stdout: "pipe", stderr: "pipe" });
  const s = sampler?.add(proc.pid);
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; killTree(proc.pid, spec.profileDir); }, TIMEOUT_MS);
  const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  const code = await proc.exited;
  const ms = performance.now() - t0;
  clearTimeout(timer);
  sampler?.remove(proc.pid);
  spec.cleanup?.();
  const ts = timeStats(err);
  const log = stripTime(err);
  const text = textOf(out);
  const r = {
    ms: Math.round(ms), code, timedOut,
    mainPeakMB: MB(ts.peakFootprint), mainMaxRssMB: MB(ts.maxRss),
    bytes: out.length, textChars: text.length,
    title: (out.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").replace(/\s+/g, " ").trim().slice(0, 80),
    robots: /RobotsBlocked/.test(log),
    err: clean(log.split("\n").filter((l) => /error|fail/i.test(l) && !/CVDisplayLink/.test(l)).slice(0, 2).join(" | ")).slice(0, 240),
  };
  if (s) Object.assign(r, {
    treeDedupPeakMB: MB(s.dedupPeak), treeSumPeaksMB: MB(s.sumPeaks), samples: s.samples, procs: s.pids.length,
    atPeakMB: Object.fromEntries(Object.entries(s.atPeak).map(([k, v]) => [k, MB(v)])),
  });
  return r;
}

// ---------------------------------------------------------------- main
const sampler = new Sampler();
const loop = sampler.loop();
const E = Object.keys(engines);
const result = {
  profile: PROFILE, extraArgs: EXTRA, chromeFlags: AUTOMATION_FLAGS, chromeExtra: CHROME_EXTRA, runs: RUNS, timeoutMs: TIMEOUT_MS, sampleMs: SAMPLE_MS, urls: urls.length,
  lightpanda: (await new Response(Bun.spawn([LP, "version"], { stdout: "pipe", env: LP_ENV }).stdout).text()).trim(),
  chrome: (await new Response(Bun.spawn([CHROME, "--version"], { stdout: "pipe" }).stdout).text()).trim(),
  sequential: [], parallel: [],
};

// Start-up: launch, open about:blank, write it out, exit. Subtracted from a page's time to
// split it into "starting the browser" and "the page itself".
result.startup = {};
for (const e of E) {
  result.startup[e] = [];
  for (let i = 0; i < 5; i++) { result.startup[e].push(await fetchOnce(engines[e]("about:blank"))); await Bun.sleep(300); }
  console.error(`start-up ${e}: ${result.startup[e].map((x) => x.ms).join("/")} ms`);
}

console.error(`[${PROFILE}] ${urls.length} pages: ${RUNS} timing runs + 1 memory run per engine, then Lightpanda markdown`);
for (const [i, url] of urls.entries()) {
  const row = { url, runs: Object.fromEntries(E.map((e) => [e, []])), memory: {} };
  for (let r = 0; r < RUNS; r++) {
    // A different engine goes first each round, so none always meets a cold server or CDN.
    const order = E.slice(r % E.length).concat(E.slice(0, r % E.length));
    for (const e of order) { row.runs[e].push(await fetchOnce(engines[e](url))); await Bun.sleep(300); }
  }
  for (const e of E) { row.memory[e] = await fetchOnce(engines[e](url), sampler); await Bun.sleep(300); }
  row.markdown = await fetchOnce(engines.lightpanda(url, "markdown"));
  result.sequential.push(row);
  const ms = (e) => row.runs[e].map((x) => x.ms).join("/");
  console.error(`${String(i + 1).padStart(2)} ${url.slice(0, 56).padEnd(56)} lp ${ms("lightpanda")} ms ${row.runs.lightpanda.map((x) => x.mainPeakMB).join("/")} MB` +
    E.filter((e) => e !== "lightpanda").map((e) => ` | ${e} ${ms(e)} ms tree ${row.memory[e].treeDedupPeakMB}–${row.memory[e].treeSumPeaksMB} MB (${row.memory[e].samples} samples, ${row.memory[e].procs} procs)`).join(""));
}

async function pass(e, n, watch) {
  const queue = urls.slice(), done = [];
  if (watch) sampler.reset(true);
  const t0 = performance.now();
  await Promise.all(Array.from({ length: n }, async () => {
    while (queue.length) { const url = queue.shift(); done.push({ url, ...(await fetchOnce(engines[e](url), watch ? sampler : null)) }); }
  }));
  return { totalMs: Math.round(performance.now() - t0), done };
}
for (const n of PARALLEL) {
  for (const e of E) {
    const timing = await pass(e, n, false);
    await Bun.sleep(1000);
    const mem = await pass(e, n, true);
    const p = {
      engine: e, workers: n, pages: urls.length, totalMs: timing.totalMs,
      peakDedupMB: MB(sampler.totalDedupPeak), peakSumPeaksMB: MB(sampler.totalSumPeaks),
      memoryPassMs: mem.totalMs, timeline: sampler.timeline, results: timing.done,
    };
    result.parallel.push(p);
    console.error(`parallel ${n} ${e}: ${p.totalMs} ms (memory pass ${p.memoryPassMs} ms), peak ${p.peakDedupMB}–${p.peakSumPeaksMB} MB`);
    await Bun.sleep(1000);
  }
}

sampler.stopped = true;
await loop;
const out = OUT ? path.resolve(ROOT, OUT) : path.join(ROOT, "results", `run-${PROFILE}.json`);
fs.writeFileSync(out, JSON.stringify(result, null, 2));
console.error(`wrote ${path.relative(ROOT, out)}`);
