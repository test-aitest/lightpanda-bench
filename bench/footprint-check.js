// One-off: physical footprint (shared memory counted once) of a headless Chrome
// tree and of Lightpanda while each is loading one page. ps RSS sums count shared
// pages once per process, so this checks how far off the RSS sum in run.js is.
//   bun bench/footprint-check.js <url>

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");
const LP = path.join(ROOT, "vendor/lightpanda-1.0.3/lightpanda");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const url = process.argv[2] || "https://developer.apple.com/design/human-interface-guidelines/materials";

async function tree(root) {
  const t = await new Response(Bun.spawn(["ps", "-A", "-o", "pid=,ppid="], { stdout: "pipe" }).stdout).text();
  const kids = new Map();
  for (const l of t.split("\n")) { const [p, pp] = l.trim().split(/\s+/).map(Number); if (!p) continue; (kids.get(pp) || kids.set(pp, []).get(pp)).push(p); }
  const out = [root]; for (let i = 0; i < out.length; i++) out.push(...(kids.get(out[i]) || [])); return out;
}

async function measure(name, cmd, env) {
  const proc = Bun.spawn({ cmd, env, stdout: "ignore", stderr: "ignore" });
  let best = null;
  for (let i = 0; i < 12 && proc.exitCode === null; i++) {
    await Bun.sleep(400);
    const pids = await tree(proc.pid);
    const f = Bun.spawn(["footprint", "--noCategories", "-f", "bytes", ...pids.flatMap((p) => ["-p", String(p)])], { stdout: "pipe", stderr: "pipe" });
    const [o, e] = await Promise.all([new Response(f.stdout).text(), new Response(f.stderr).text()]);
    const m = o.match(/Summary Footprint:\s*([\d,]+)\s*B/) || o.match(/Footprint:\s*([\d,]+)\s*B/);
    const bytes = m ? Number(m[1].replace(/,/g, "")) : null;
    if (bytes && (!best || bytes > best.bytes)) best = { bytes, procs: pids.length };
    if (!m && i === 0) console.log(name, "footprint said:", (o + e).split("\n").slice(0, 6).join(" / "));
  }
  await proc.exited;
  console.log(name, best ? `peak footprint ${(best.bytes / 1048576).toFixed(0)} MB over ${best.procs} processes` : "no reading");
}

const dir = path.join(ROOT, "tmp", `chrome-fp-${process.pid}`);
fs.mkdirSync(dir, { recursive: true });
await measure("chrome", [CHROME, "--headless", "--dump-dom", "--no-first-run", "--no-default-browser-check", `--user-data-dir=${dir}`, url], process.env);
fs.rmSync(dir, { recursive: true, force: true });
await measure("lightpanda", [LP, "fetch", "--dump", "html", "--obey-robots", "--block-private-networks", url], { ...process.env, LIGHTPANDA_DISABLE_TELEMETRY: "true" });
