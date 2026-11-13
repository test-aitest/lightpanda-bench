// One side of the side-by-side demo. One engine reads the page(s); the pane shows,
// live: time, memory (macOS footprint of the whole process tree, shared memory counted
// once) and how many processes the engine started. Settings are the benchmark's "tuned" ones.
//   bun demo/watch.js lightpanda|chrome [--pages N | <url> ...] [--go <file>]

import fs from "node:fs";
import path from "node:path";
import { AUTOMATION_FLAGS, chromeKind } from "../bench/chrome-flags.js";

const ROOT = path.resolve(import.meta.dir, "..");
const LP = path.join(ROOT, "vendor/lightpanda-1.0.3/lightpanda");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const DEFAULT_URL = "https://developer.apple.com/design/human-interface-guidelines/materials";

const args = process.argv.slice(2);
const engine = args.shift();
const take = (n) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : ""; };
const go = take("--go");
const SAMPLE_MS = Number(take("--sample-ms") || 300);
const nPages = Number(take("--pages") || 0);
const urls = args.length ? args
  : nPages ? fs.readFileSync(path.join(ROOT, "demo/pages.txt"), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).slice(0, nPages)
    : [DEFAULT_URL];
if (!["lightpanda", "chrome"].includes(engine)) { console.error("usage: bun demo/watch.js lightpanda|chrome [--pages N | url ...] [--go file]"); process.exit(2); }

let n = 0;
function specFor(url) {
  if (engine === "lightpanda") return {
    cmd: [LP, "fetch", "--dump", "html", "--obey-robots", "--block-private-networks",
      "--wait-until", "networkidle", "--wait-ms", "10000", "--block-urls", "*static.cloudflareinsights.com*", url],
    env: { ...process.env, LIGHTPANDA_DISABLE_TELEMETRY: "true" },
  };
  const dir = path.join(ROOT, "tmp", `demo-chrome-${process.pid}-${++n}`);
  fs.mkdirSync(dir, { recursive: true });
  return {
    // Launched the way Puppeteer launches it (bench/chrome-flags.js).
    cmd: [CHROME, ...AUTOMATION_FLAGS, "--dump-dom", `--user-data-dir=${dir}`, "--virtual-time-budget=10000", url],
    env: process.env, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

// ---------------------------------------------------------------- measuring
const commands = new Map(); // pid -> command line, to name Chrome's process kinds
async function children() {
  const t = await new Response(Bun.spawn(["ps", "-A", "-o", "pid=,ppid=,command="], { stdout: "pipe" }).stdout).text();
  const kids = new Map();
  for (const l of t.split("\n")) {
    const m = l.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/);
    if (!m) continue;
    commands.set(Number(m[1]), m[3]);
    (kids.get(Number(m[2])) || kids.set(Number(m[2]), []).get(Number(m[2]))).push(Number(m[1]));
  }
  return kids;
}
const treeOf = (root, kids) => { const out = [root]; for (let i = 0; i < out.length; i++) out.push(...(kids.get(out[i]) || [])); return out; };
// footprint(1): "Summary Footprint" de-duplicates memory the processes share; each
// process's own "Footprint:" line is used to split the total by kind.
async function footprint(pids) {
  if (!pids.length) return { total: 0, each: new Map() };
  const o = await new Response(Bun.spawn(["footprint", "--noCategories", "-f", "bytes", ...pids.flatMap((p) => ["-p", String(p)])],
    { stdout: "pipe", stderr: "ignore" }).stdout).text();
  const each = new Map();
  for (const m of o.matchAll(/\[(\d+)\]: 64-bit\s+Footprint:\s*(\d+) B/g)) each.set(Number(m[1]), Number(m[2]));
  const m = o.match(/Summary Footprint:\s*(\d+) B/) || o.match(/Footprint:\s*(\d+) B/);
  return { total: m ? Number(m[1]) : 0, each };
}
const kindOf = (pid) => (engine === "lightpanda" ? "whole browser" : chromeKind(commands.get(pid) || ""));

const textOf = (h) => h.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ")
  .replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
const titleOf = (h) => (h.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").replace(/\s+/g, " ").replace(/&amp;/g, "&").trim();

// ---------------------------------------------------------------- screen
const E = { b: "\x1b[1m", d: "\x1b[2m", r: "\x1b[0m", ok: "\x1b[32m", bad: "\x1b[31m", hi: engine === "lightpanda" ? "\x1b[36m" : "\x1b[33m" };
const NAME = engine === "lightpanda" ? "LIGHTPANDA" : "HEADLESS CHROME";
const MB_PER_BLOCK = urls.length > 1 ? 100 : 25;
const width = () => Math.max(30, (process.stdout.columns || 60) - 4);
const cut = (s, w) => (s.length > w ? s.slice(0, w - 1) + "…" : s);
const fmtMB = (b) => `${Math.round(b / 1048576).toLocaleString("en-US")} MB`;

// kinds: each process's footprint at the moment the whole browser peaked, summed by kind.
const state = { started: 0, ended: 0, mem: 0, peak: 0, procs: 0, peakProcs: 0, kinds: {}, pages: urls.map((u) => ({ url: u })) };

function render(waiting = false) {
  const W = width();
  const L = [];
  L.push("", `  ${E.b}${E.hi}${NAME}${E.r}`);
  L.push(`  ${E.d}${urls.length === 1 ? "reading 1 page" : `reading ${urls.length} pages at once`}${E.r}`, "");
  if (waiting) { L.push(`  ${E.d}ready…${E.r}`); return draw(L); }
  const secs = ((state.ended || performance.now()) - state.started) / 1000;
  const blocks = Math.round(state.peak / 1048576 / MB_PER_BLOCK);
  const bar = "█".repeat(Math.min(blocks, W - 4)) + (blocks > W - 4 ? "▸" : "");
  L.push(`  time        ${E.b}${secs.toFixed(1)} s${E.r}`);
  const now = !state.ended && state.mem < state.peak ? `, now ${fmtMB(state.mem)}` : "";
  L.push(`  memory      ${E.b}${fmtMB(state.peak)}${E.r}${E.d}  peak${now}${E.r}`);
  L.push(`  ${E.hi}${bar || "▏"}${E.r}`);
  L.push(`  processes   ${E.b}${state.ended ? state.peakProcs : state.procs}${E.r}${state.ended ? `${E.d}  at most${E.r}` : ""}`);
  // Where the memory is, at the peak: one line per kind of process, biggest first.
  const kinds = Object.entries(state.kinds).sort((a, b) => b[1] - a[1]);
  if (kinds.length) {
    L.push(`  ${E.d}at the peak:${E.r}`);
    for (const [k, b] of kinds) {
      const n = Math.max(1, Math.round(b / 1048576 / MB_PER_BLOCK));
      L.push(`    ${cut(k, 16).padEnd(16)} ${fmtMB(b).padStart(8)}  ${E.hi}${"▇".repeat(Math.min(n, Math.max(1, W - 32)))}${E.r}`);
    }
  }
  L.push("");
  for (const p of state.pages) {
    if (!p.done) { L.push(`  ${E.d}…  ${cut(new URL(p.url).host + new URL(p.url).pathname, W - 6)}${E.r}`); continue; }
    const mark = p.ok ? `${E.ok}✓${E.r}` : `${E.bad}✗${E.r}`;
    const head = `${(p.ms / 1000).toFixed(1)} s  ${p.chars.toLocaleString("en-US").padStart(7)} chars  `;
    L.push(`  ${mark} ${head}${cut(p.title || p.why || new URL(p.url).host, W - head.length - 4)}`);
  }
  if (state.ended) {
    const ok = state.pages.filter((p) => p.ok).length;
    L.push("", `  ${E.b}done: ${ok}/${urls.length} ${urls.length === 1 ? "page" : "pages"} in ${secs.toFixed(1)} s · peak ${fmtMB(state.peak)}${E.r}`);
  }
  draw(L);
}
function draw(lines) { process.stdout.write("\x1b[H" + lines.map((l) => l + "\x1b[K").join("\n") + "\x1b[J"); }

// ---------------------------------------------------------------- run
process.stdout.write("\x1b[?25l\x1b[2J");
process.on("exit", () => process.stdout.write("\x1b[?25h"));
if (go) { render(true); while (!fs.existsSync(go)) await Bun.sleep(30); }

state.started = performance.now();
const roots = new Map(); // pid -> last known tree
let running = true;
const ticker = setInterval(() => render(), 100);
const sampler = (async () => {
  while (running) {
    const kids = await children();
    let pids = [];
    for (const pid of roots.keys()) { const t = treeOf(pid, kids); roots.set(pid, t); pids.push(...t); }
    state.procs = pids.length;
    state.peakProcs = Math.max(state.peakProcs, pids.length);
    const { total: mem, each } = await footprint(pids);
    if (running) {
      state.mem = mem;
      if (mem > state.peak) {
        state.peak = mem;
        state.kinds = {};
        for (const p of pids) { const k = kindOf(p); state.kinds[k] = (state.kinds[k] || 0) + (each.get(p) || 0); }
      }
    }
    // footprint is not free; sampling hard slows both browsers down, so stay gentle.
    await Bun.sleep(SAMPLE_MS);
  }
})();

await Promise.all(state.pages.map(async (p) => {
  const spec = specFor(p.url);
  const t0 = performance.now();
  const proc = Bun.spawn({ cmd: spec.cmd, env: spec.env, stdout: "pipe", stderr: "pipe" });
  roots.set(proc.pid, [proc.pid]);
  const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  const code = await proc.exited;
  roots.delete(proc.pid);
  spec.cleanup?.();
  Object.assign(p, {
    done: true, ms: performance.now() - t0, chars: textOf(out).length, title: titleOf(out),
    ok: code === 0 && textOf(out).length > 0,
    why: /RobotsBlocked/.test(err) ? "refused by robots.txt" : code ? `exit ${code}` : "",
  });
}));

state.ended = performance.now();
running = false;
await sampler;
clearInterval(ticker);
render();
process.stdout.write("\n");
