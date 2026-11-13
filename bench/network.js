// What each engine actually downloads for a page. Every connection goes through a local
// HTTP CONNECT proxy that counts connections, hosts and bytes each way. TLS is not opened,
// so this sees hosts and bytes, not URLs. Separate from timing (a proxy adds a hop).
// Lightpanda's robots.txt lookups are counted from its own debug log.
//
// Bytes are put in three groups:
//   browser's own  hosts the same browser setup contacts while it opens an empty local page
//   page's site    same site as the page (last two labels of the host name)
//   other sites    everything else the page pulls in (CDNs, fonts, analytics, ...)
//
//   bun bench/network.js urls.txt [--profile default|tuned]   -> results/network-<profile>.json

import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { AUTOMATION_FLAGS, BARE_FLAGS } from "./chrome-flags.js";

const ROOT = path.resolve(import.meta.dir, "..");
const LP = path.join(ROOT, "vendor/lightpanda-1.0.3/lightpanda");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : d; };
const PROFILE = opt("--profile", "tuned");
const OUT = opt("--out", "");
const EXTRA = {
  default: { lp: [], chrome: [] },
  tuned: { lp: ["--wait-until", "networkidle", "--wait-ms", "10000", "--block-urls", "*static.cloudflareinsights.com*"], chrome: ["--virtual-time-budget=10000"] },
}[PROFILE];
const urls = fs.readFileSync(path.resolve(ROOT, args[0] || "urls.txt"), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));

// ---------------------------------------------------------------- counting proxy
let bucket = null; // the fetch in progress
const newBucket = () => ({ connections: 0, down: 0, up: 0, hosts: {} });
const server = net.createServer((client) => {
  const b = bucket || newBucket(); // a connection outside any fetch is counted nowhere
  let head = Buffer.alloc(0);
  const onHead = (chunk) => {
    head = Buffer.concat([head, chunk]);
    const end = head.indexOf("\r\n\r\n");
    if (end < 0) return;
    client.off("data", onHead);
    const first = head.subarray(0, end).toString("latin1").split("\r\n")[0];
    const rest = head.subarray(end + 4);
    let host, port, preface = null;
    const c = first.match(/^CONNECT ([^\s:]+):(\d+) /);
    if (c) { host = c[1]; port = Number(c[2]); }
    else { const u = new URL(first.split(" ")[1]); host = u.hostname; port = Number(u.port || 80); preface = head; }
    const h = (b.hosts[host] ||= { connections: 0, down: 0, up: 0 });
    b.connections++; h.connections++;
    const up = net.connect(port, host, () => {
      if (preface) up.write(preface); else { client.write("HTTP/1.1 200 Connection Established\r\n\r\n"); if (rest.length) up.write(rest); }
      up.on("data", (d) => { b.down += d.length; h.down += d.length; });
      client.on("data", (d) => { b.up += d.length; h.up += d.length; });
      up.pipe(client); client.pipe(up);
      if (!preface && rest.length) { b.up += rest.length; h.up += rest.length; }
    });
    up.on("error", () => client.destroy());
    client.on("error", () => up.destroy());
  };
  client.on("data", onHead);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const PROXY = `http://127.0.0.1:${server.address().port}`;

// ---------------------------------------------------------------- engines through the proxy
// --block-private-networks is left off here: it would also block the proxy at 127.0.0.1.
let seq = 0;
const chromeWith = (flags) => (url) => {
  const dir = path.join(ROOT, "tmp", `chrome-net-${process.pid}-${++seq}`);
  fs.mkdirSync(dir, { recursive: true });
  return {
    cmd: [CHROME, ...flags, "--dump-dom", `--user-data-dir=${dir}`, `--proxy-server=${PROXY}`, ...EXTRA.chrome, url],
    env: process.env, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
};
const setups = {
  lightpanda: (url) => ({
    cmd: [LP, "fetch", "--dump", "html", "--obey-robots", "--http-proxy", PROXY, "--log-level", "debug", ...EXTRA.lp, url],
    env: { ...process.env, LIGHTPANDA_DISABLE_TELEMETRY: "true" },
  }),
  chrome: chromeWith(AUTOMATION_FLAGS),
  "chrome-bare": chromeWith(BARE_FLAGS),
};

const textLen = (h) => h.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().length;
async function run(name, url) {
  bucket = newBucket();
  const s = setups[name](url);
  const t0 = performance.now();
  const p = Bun.spawn({ cmd: s.cmd, env: s.env, stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const code = await p.exited;
  await Bun.sleep(200); // let the last bytes on closing tunnels land in this bucket
  s.cleanup?.();
  const b = bucket; bucket = null;
  return {
    ms: Math.round(performance.now() - t0), code, textChars: textLen(out), ...b,
    robotsLookups: name === "lightpanda" ? (err.match(/fetching robots\.txt/g) || []).length : null,
  };
}

const site = (host) => host.split(".").slice(-2).join(".");
const NAMES = Object.keys(setups);
const result = { profile: PROFILE, extraArgs: EXTRA, flags: { chrome: AUTOMATION_FLAGS, "chrome-bare": BARE_FLAGS }, baseline: {}, pages: [] };

// What each setup contacts on its own: it opens an empty page on this Mac that takes 3 s
// to answer, so background work has time to start. Chrome does not send 127.0.0.1 through
// the proxy; Lightpanda does, so 127.0.0.1 is dropped. Every other host seen here is the
// browser's own.
const blank = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: async () => { await Bun.sleep(3000); return new Response("<!doctype html><title>blank</title>", { headers: { "content-type": "text/html" } }); } });
const BLANK = `http://127.0.0.1:${blank.port}/`;
for (const n of NAMES) {
  result.baseline[n] = [];
  for (let i = 0; i < 3; i++) { result.baseline[n].push(await run(n, BLANK)); await Bun.sleep(300); }
  const own = new Set(result.baseline[n].flatMap((r) => Object.keys(r.hosts)).filter((h) => h !== "127.0.0.1"));
  console.error(`blank page ${n}: ${result.baseline[n].map((r) => `${r.connections} conn ${(r.down / 1024).toFixed(0)} KB`).join(" / ")}; hosts: ${[...own].join(", ") || "none"}`);
}
blank.stop(true);
const ownHosts = Object.fromEntries(NAMES.map((n) => [n, new Set(result.baseline[n].flatMap((r) => Object.keys(r.hosts)).filter((h) => h !== "127.0.0.1"))]));

function groups(n, url, r) {
  const g = { own: 0, page: 0, other: 0 };
  for (const [h, v] of Object.entries(r.hosts)) {
    const k = ownHosts[n].has(h) ? "own" : site(h) === site(new URL(url).hostname) ? "page" : "other";
    g[k] += v.down;
  }
  return g;
}

for (const [i, url] of urls.entries()) {
  const row = { url };
  for (const n of NAMES) { row[n] = await run(n, url); row[n].groups = groups(n, url, row[n]); await Bun.sleep(300); }
  result.pages.push(row);
  const f = (n) => { const r = row[n], g = r.groups; return `${n} ${r.connections}c page ${(g.page / 1024).toFixed(0)} other ${(g.other / 1024).toFixed(0)} own ${(g.own / 1024).toFixed(0)} KB`; };
  console.error(`${String(i + 1).padStart(2)} ${url.slice(0, 56).padEnd(56)} ${NAMES.map(f).join(" | ")}`);
}
server.close();
const out = OUT ? path.resolve(ROOT, OUT) : path.join(ROOT, "results", `network-${PROFILE}.json`);
fs.writeFileSync(out, JSON.stringify(result, null, 2));
console.error(`wrote ${path.relative(ROOT, out)}`);
