// With telemetry off, does Lightpanda talk to anyone but the page's own host?
// Serves one page on 127.0.0.1, fetches it with Lightpanda, and lists every
// remote address the process had open (lsof, every 20 ms).
//   bun bench/egress-check.js

import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");
const LP = path.join(ROOT, "vendor/lightpanda-1.0.3/lightpanda");

const server = Bun.serve({
  hostname: "127.0.0.1", port: 0,
  // Answers slowly (1.5 s) so the process lives long enough for lsof to see its sockets;
  // seeing the 127.0.0.1 connection proves the watcher works.
  fetch: async () => {
    await Bun.sleep(1500);
    return new Response(`<!doctype html><title>local</title><ul id=l></ul>
<script>for (let i = 0; i < 500; i++) { const li = document.createElement("li"); li.textContent = "item " + i; l.append(li); }</script>`,
      { headers: { "content-type": "text/html" } });
  },
});
const url = `http://127.0.0.1:${server.port}/`;

const proc = Bun.spawn({
  cmd: [LP, "fetch", "--dump", "html", url],
  env: { ...process.env, LIGHTPANDA_DISABLE_TELEMETRY: "true" },
  stdout: "pipe", stderr: "pipe",
});
const seen = new Set();
const watch = (async () => {
  while (proc.exitCode === null) {
    const o = await new Response(Bun.spawn(["lsof", "-a", "-i", "-n", "-P", "-p", String(proc.pid)], { stdout: "pipe", stderr: "ignore" }).stdout).text();
    for (const l of o.split("\n").slice(1)) { const m = l.match(/(TCP|UDP)\s+(\S+)/); if (m) seen.add(`${m[1]} ${m[2]}`); }
    await Bun.sleep(20);
  }
})();
const out = await new Response(proc.stdout).text();
await proc.exited; await watch; server.stop(true);

const items = (out.match(/<li>/g) || []).length;
const foreign = [...seen].filter((s) => !s.includes("127.0.0.1"));
console.log(`exit ${proc.exitCode}, <li> built by page JS: ${items}/500`);
console.log(`connections seen: ${seen.size ? [...seen].join(", ") : "(none caught)"}`);
console.log(foreign.length ? `NON-LOCAL: ${foreign.join(", ")}` : "no connection to any host other than 127.0.0.1");
