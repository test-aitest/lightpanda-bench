// How Lightpanda says a fetch failed: exit code, the JSON "error" field, HTTP status.
//   bun bench/failure-check.js

import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");
const LP = path.join(ROOT, "vendor/lightpanda-1.0.3/lightpanda");
const BASE = ["fetch", "--obey-robots", "--block-private-networks", "--json"];

const cases = [
  ["normal page", ["https://news.ycombinator.com/item?id=49468507"]],
  ["unknown host", ["https://no-such-host.invalid/"]],
  ["HTTP 404", ["https://docs.stripe.com/agentic-commerce/testing"]],
  ["HTTP 404 + --fail-on-http-error", ["--fail-on-http-error", "https://docs.stripe.com/agentic-commerce/testing"]],
  ["robots.txt says no", ["https://arxiv.org/abs/2609.11757"]],
  ["private address", ["http://127.0.0.1:9/"]],
  ["page JS cut off (--terminate-ms 50)", ["--terminate-ms", "50", "https://developer.apple.com/documentation/virtualization/vzvirtualmachine"]],
];

// A server that is really listening, to tell "blocked" from "nothing there".
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("<title>local</title><p>hello", { headers: { "content-type": "text/html" } }) });
const local = `http://127.0.0.1:${server.port}/`;
cases.push(["listening local server, blocked", [local]]);
cases.push(["listening local server, not blocked", ["--json", local]]);

for (const [name, extra] of cases) {
  const base = name.endsWith("not blocked") ? ["fetch", "--obey-robots"] : BASE;
  const p = Bun.spawn({ cmd: [LP, ...base, ...extra], env: { ...process.env, LIGHTPANDA_DISABLE_TELEMETRY: "true" }, stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const code = await p.exited;
  let j = null; try { j = JSON.parse(out); } catch { }
  const logErr = err.match(/err=(\S+)/)?.[1] || "";
  console.log(`${name.padEnd(38)} exit ${code}  status ${j?.http_status ?? "-"}  error ${j?.error ?? "null"}${logErr ? `  log err=${logErr}` : ""}`);
}
server.stop(true);
