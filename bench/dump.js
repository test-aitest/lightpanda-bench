// Save what each engine actually returned for some pages, so "got the page" can be
// checked by reading, not by length. Writes tmp/dumps/<n>-<engine>.html and prints
// title, text length, and a slice of text from the middle of the page.
//   bun bench/dump.js <url> [<url> ...] [--lp-args "..."] [--chrome-args "..."] [--tag name]

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");
const LP = path.join(ROOT, "vendor/lightpanda-1.0.3/lightpanda");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : ""; };
const lpExtra = opt("--lp-args").split(" ").filter(Boolean);
const chExtra = opt("--chrome-args").split(" ").filter(Boolean);
const tag = opt("--tag") || "default";
const urls = args;
const outDir = path.join(ROOT, "tmp", "dumps", tag);
fs.mkdirSync(outDir, { recursive: true });

const textOf = (h) => h.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ")
  .replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();

async function run(cmd, env) {
  const t0 = performance.now();
  const p = Bun.spawn({ cmd, env, stdout: "pipe", stderr: "pipe" });
  const [o, e] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  return { out: o, err: e, code: await p.exited, ms: Math.round(performance.now() - t0) };
}

for (const [i, url] of urls.entries()) {
  const dir = path.join(ROOT, "tmp", `chrome-dump-${process.pid}-${i}`);
  fs.mkdirSync(dir, { recursive: true });
  const res = {
    lp: await run([LP, "fetch", "--dump", "html", "--obey-robots", "--block-private-networks", ...lpExtra, url],
      { ...process.env, LIGHTPANDA_DISABLE_TELEMETRY: "true" }),
    ch: await run([CHROME, "--headless", "--dump-dom", "--no-first-run", "--no-default-browser-check", `--user-data-dir=${dir}`, ...chExtra, url], process.env),
  };
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\n## ${i + 1} ${url}`);
  for (const [k, r] of Object.entries(res)) {
    fs.writeFileSync(path.join(outDir, `${i + 1}-${k}.html`), r.out);
    const t = textOf(r.out);
    const title = (r.out.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").trim().slice(0, 70);
    const mid = t.slice(Math.floor(t.length / 2), Math.floor(t.length / 2) + 160);
    const warn = r.err.split("\n").filter((l) => /robots|error|fail|warn/i.test(l)).slice(0, 2).join(" | ").slice(0, 200);
    console.log(`${k}: exit ${r.code} ${r.ms}ms text ${t.length} title "${title}"\n    mid: ${mid}${warn ? `\n    log: ${warn}` : ""}`);
  }
}
