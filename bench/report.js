// Builds RESULTS.md and results/report.html from the raw results. Every number on both
// comes from these files; nothing is typed in by hand.
//   bun bench/report.js
// reads  results/run-tuned.json, results/run-default.json, results/network-tuned.json

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");
const load = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, "results", f), "utf8"));
const T = load("run-tuned.json"), D = load("run-default.json"), N = load("network-tuned.json");

const ENG = ["lightpanda", "chrome", "chrome-nogpu"];
const NAME = { lightpanda: "Lightpanda", chrome: "Chrome", "chrome-nogpu": "Chrome, GPU off", "chrome-bare": "Chrome, bare launch" };
const med = (xs) => { const a = xs.filter((x) => x != null && !Number.isNaN(x)).sort((x, y) => x - y); return a.length ? a[Math.floor((a.length - 1) / 2)] : null; };
const mean = (xs) => { const a = xs.filter((x) => x != null); return a.length ? a.reduce((s, x) => s + x, 0) / a.length : null; };
const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);
const short = (u) => { const x = new URL(u); return (x.host.replace(/^www\./, "") + x.pathname.replace(/\/$/, "") + (x.search || "")).slice(0, 60); };

// ---------------------------------------------------------------- per page, per engine
const urls = T.sequential.map((r) => r.url);
const rowOf = (P, u) => P.sequential.find((r) => r.url === u);
const allRuns = (P, u, e) => { const r = rowOf(P, u); return r ? [...r.runs[e], r.memory[e]].filter(Boolean) : []; };
// Reference text: the longest text any engine produced for that page, in either profile.
const ref = new Map(urls.map((u) => [u, Math.max(...[T, D].flatMap((P) => ENG.flatMap((e) => allRuns(P, u, e).map((x) => x.textChars))))]));
const dead = new Set(urls.filter((u) => [T, D].every((P) => ENG.every((e) => allRuns(P, u, e).every((x) => /not found/i.test(x.title))))));
const live = urls.filter((u) => !dead.has(u));
const got = (u, x) => x.code === 0 && !x.timedOut && x.textChars >= 0.5 * ref.get(u);
const capOf = (P) => { const a = P.extraArgs?.lp || []; const i = a.indexOf("--wait-ms"); return i >= 0 ? Number(a[i + 1]) : 5000; };

function stat(P, u, e) {
  const r = rowOf(P, u), rs = r.runs[e], m = r.memory[e];
  return {
    ms: med(rs.map((x) => x.ms)),
    // Lightpanda is one process: /usr/bin/time's exact lifetime peak footprint.
    // Chrome is many: the highest de-duplicated total footprint seen in its memory run.
    mb: e === "lightpanda" ? med(rs.map((x) => x.mainPeakMB)) : m.treeDedupPeakMB,
    sumMB: m.treeSumPeaksMB, sampledMB: m.treeDedupPeakMB, mainMB: med(rs.map((x) => x.mainPeakMB)),
    procs: m.procs, kinds: m.atPeakMB || {}, text: med(rs.map((x) => x.textChars)),
    got: rs.filter((x) => got(u, x)).length, n: rs.length,
    robots: rs.some((x) => x.robots), timeouts: rs.filter((x) => x.timedOut).length,
    capped: e === "lightpanda" && med(rs.map((x) => x.ms)) >= capOf(P) * 0.98,
  };
}
const S = (P) => Object.fromEntries(live.map((u) => [u, Object.fromEntries(ENG.map((e) => [e, stat(P, u, e)]))]));
const ST = S(T), SD = S(D);
const allGot = (s, u) => ENG.every((e) => s[u][e].got === s[u][e].n);
const both = live.filter((u) => allGot(ST, u));

// ---------------------------------------------------------------- headline numbers (tuned)
const H = {};
for (const e of ENG) {
  H[e] = {
    mb: med(both.map((u) => ST[u][e].mb)), ms: med(both.map((u) => ST[u][e].ms)),
    startup: med(T.startup[e].map((x) => x.ms)), gotPages: live.filter((u) => ST[u][e].got === ST[u][e].n).length,
    procs: med(both.map((u) => ST[u][e].procs)),
  };
}
const ratios = (e) => both.map((u) => ST[u][e].mb / ST[u].lightpanda.mb);
const RATIO = Object.fromEntries(["chrome", "chrome-nogpu"].map((e) => { const r = ratios(e); return [e, { med: med(r), min: Math.min(...r), max: Math.max(...r) }]; }));
const lpFaster = both.filter((u) => ST[u].lightpanda.ms < ST[u].chrome.ms).length;
const gpuSaved = both.map((u) => ST[u].chrome.mb - ST[u]["chrome-nogpu"].mb);
const gpuShare = both.map((u) => (ST[u].chrome.kinds.GPU || 0) / ST[u].chrome.mb);

// Memory by kind of process, at the moment the whole browser peaked: mean over pages.
const KIND_GROUP = (k) => (k === "GPU" ? "gpu" : k.startsWith("renderer") ? "renderer" : k === "browser (main)" ? "main" : k === "lightpanda" ? "whole" : "rest");
const kindMeans = Object.fromEntries(ENG.map((e) => {
  const g = { whole: [], gpu: [], renderer: [], main: [], rest: [] };
  for (const u of both) {
    const sums = { whole: 0, gpu: 0, renderer: 0, main: 0, rest: 0 };
    for (const [k, v] of Object.entries(ST[u][e].kinds)) sums[KIND_GROUP(k)] += v || 0;
    for (const k in g) g[k].push(sums[k]);
  }
  return [e, Object.fromEntries(Object.entries(g).map(([k, v]) => [k, r1(mean(v))]))];
}));

// Network: mean KB per page by group.
const netPages = N.pages.filter((p) => !dead.has(p.url));
const SETUPS = ["lightpanda", "chrome", "chrome-bare"];
const NET = Object.fromEntries(SETUPS.map((s) => [s, {
  page: r1(mean(netPages.map((p) => p[s].groups.page / 1024))), other: r1(mean(netPages.map((p) => p[s].groups.other / 1024))),
  own: r1(mean(netPages.map((p) => p[s].groups.own / 1024))), connections: r1(mean(netPages.map((p) => p[s].connections))),
  robots: s === "lightpanda" ? r1(mean(netPages.map((p) => p[s].robotsLookups))) : null,
}]));
const ownBlank = Object.fromEntries(SETUPS.map((s) => [s, r1(med(N.baseline[s].map((r) => Object.entries(r.hosts).filter(([h]) => h !== "127.0.0.1").reduce((a, [, v]) => a + v.down, 0) / 1024)))]));

// Markdown vs HTML (Lightpanda, tuned).
const mdRows = both.map((u) => rowOf(T, u)).filter((r) => r.markdown?.code === 0);
const perHtml = mdRows.map((r) => med(r.runs.lightpanda.map((x) => x.bytes))), perMd = mdRows.map((r) => r.markdown.bytes);

// Parallel.
const PAR = T.parallel.map((p) => ({ engine: p.engine, workers: p.workers, s: r1(p.totalMs / 1000), mb: Math.round(p.peakDedupMB), sumMB: Math.round(p.peakSumPeaksMB), timeline: p.timeline }));

// What went wrong.
// One line per page: everything that went wrong on it.
const problems = (P, s) => live.flatMap((u) => {
  const out = [];
  const l = s[u].lightpanda;
  if (l.robots) out.push(`Lightpanda refused by robots.txt`);
  else if (l.got < l.n) out.push(`Lightpanda got it ${l.got} of ${l.n} times`);
  if (l.capped) out.push(`Lightpanda waited to its ${capOf(P) / 1000} s cap`);
  for (const e of ["chrome", "chrome-nogpu"]) {
    const c = s[u][e];
    if (c.timeouts) out.push(`${NAME[e]} went past the 30 s limit ${c.timeouts} of ${c.n} times`);
    else if (c.got < c.n) out.push(`${NAME[e]} got it ${c.got} of ${c.n} times`);
  }
  return out.length ? [`${short(u)}: ${out.join("; ")}`] : [];
});

const DATA = {
  versions: { lightpanda: T.lightpanda, chrome: T.chrome }, pages: urls.length, live: live.length, dead: [...dead].map(short), both: both.length,
  runs: T.runs, sampleMs: T.sampleMs, H, RATIO, lpFaster,
  gpuSaved: { min: Math.round(Math.min(...gpuSaved)), max: Math.round(Math.max(...gpuSaved)), med: Math.round(med(gpuSaved)) },
  gpuShare: { min: Math.round(Math.min(...gpuShare) * 100), max: Math.round(Math.max(...gpuShare) * 100), med: Math.round(med(gpuShare) * 100) },
  kindMeans, NET, ownBlank, PAR,
  md: { html: med(perHtml), md: med(perMd), pct: Math.round(med(mdRows.map((r, i) => perMd[i] / perHtml[i] * 100))) },
  problems: { default: problems(D, SD), tuned: problems(T, ST) },
  perPage: live.map((u) => ({ page: short(u), url: u, both: both.includes(u), ...Object.fromEntries(ENG.map((e) => [e, { ms: ST[u][e].ms, mb: r1(ST[u][e].mb), text: ST[u][e].text, got: `${ST[u][e].got}/${ST[u][e].n}`, robots: ST[u][e].robots, procs: ST[u][e].procs }])) })),
  net: netPages.map((p) => ({ page: short(p.url), ...Object.fromEntries(SETUPS.map((s) => [s, { page: r1(p[s].groups.page / 1024), other: r1(p[s].groups.other / 1024), own: r1(p[s].groups.own / 1024), conn: p[s].connections }])) })),
  commands: {
    lightpanda: ["lightpanda", "fetch", "--dump", "html", "--obey-robots", "--block-private-networks", ...T.extraArgs.lp, "<url>"].join(" "),
    chrome: ["Google Chrome", ...T.chromeFlags, "--dump-dom", "--user-data-dir=<fresh empty folder>", ...T.extraArgs.chrome, "<url>"].join(" "),
    nogpu: "the same, plus --disable-gpu",
  },
  checks: {
    // how close the two ways of adding up Chrome's memory are
    sumVsDedupPct: (() => { const d = both.map((u) => Math.abs(ST[u].chrome.sumMB - ST[u].chrome.sampledMB) / ST[u].chrome.sampledMB * 100); return { med: r1(med(d)), max: r1(Math.max(...d)), page: short(both[d.indexOf(Math.max(...d))]) }; })(),
    // Lightpanda: sampled peak vs exact peak
    lpSampledVsExact: both.map((u) => rowOf(T, u).memory.lightpanda.treeDedupPeakMB / ST[u].lightpanda.mb).map((x) => Math.round(x * 100)),
  },
};

// ---------------------------------------------------------------- RESULTS.md
const fmt = (x, d = 0) => (x == null ? "–" : Number(x).toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d }));
const md = [];
md.push(`# Results`, ``, `Lightpanda ${DATA.versions.lightpanda}, ${DATA.versions.chrome}. MacBook Pro 14", M3 Pro, 18 GB, macOS 27.2.1. How it was measured: METHOD.md. Charts: results/report.html.`, ``);
md.push(`${DATA.pages} pages coding agents on this Mac had fetched; ${dead.size} dead link left out. ${DATA.both} pages that all three got every time are used for the medians. Tuned settings (see METHOD.md).`, ``);
md.push(`| | Lightpanda | Chrome | Chrome, GPU off |`, `|---|---|---|---|`);
md.push(`| Memory per page (median) | ${fmt(H.lightpanda.mb, 1)} MB | ${fmt(H.chrome.mb)} MB | ${fmt(H["chrome-nogpu"].mb)} MB |`);
md.push(`| Chrome ÷ Lightpanda, per page | | ${fmt(RATIO.chrome.min, 1)}–${fmt(RATIO.chrome.max)}x (median ${fmt(RATIO.chrome.med, 1)}x) | ${fmt(RATIO["chrome-nogpu"].min, 1)}–${fmt(RATIO["chrome-nogpu"].max)}x (median ${fmt(RATIO["chrome-nogpu"].med, 1)}x) |`);
md.push(`| Processes per page | 1 | ${H.chrome.procs} | ${H["chrome-nogpu"].procs} |`);
md.push(`| Time per page (median) | ${fmt(H.lightpanda.ms / 1000, 2)} s | ${fmt(H.chrome.ms / 1000, 2)} s | ${fmt(H["chrome-nogpu"].ms / 1000, 2)} s |`);
md.push(`| Start-up (about:blank, median of 5) | ${fmt(H.lightpanda.startup)} ms | ${fmt(H.chrome.startup)} ms | ${fmt(H["chrome-nogpu"].startup)} ms |`);
md.push(`| Pages got every time (of ${live.length}) | ${H.lightpanda.gotPages} | ${H.chrome.gotPages} | ${H["chrome-nogpu"].gotPages} |`, ``);
md.push(`Lightpanda was faster than Chrome on ${lpFaster} of ${DATA.both} pages. Turning Chrome's GPU off saved ${DATA.gpuSaved.min}–${DATA.gpuSaved.max} MB per page (median ${DATA.gpuSaved.med}); the GPU process was ${DATA.gpuShare.min}–${DATA.gpuShare.max}% of Chrome's memory at its peak.`, ``);
md.push(`## Memory by process, at the peak (mean per page, MB)`, ``, `| | whole browser | GPU | renderer | browser (main) | network, storage, other |`, `|---|---|---|---|---|---|`);
for (const e of ENG) { const k = kindMeans[e]; md.push(`| ${NAME[e]} | ${fmt(k.whole, 1)} | ${fmt(k.gpu, 1)} | ${fmt(k.renderer, 1)} | ${fmt(k.main, 1)} | ${fmt(k.rest, 1)} |`); }
md.push(``, `## Downloaded per page (mean KB)`, ``, `| | page's site | other sites | browser's own | connections |`, `|---|---|---|---|---|`);
for (const s of SETUPS) md.push(`| ${NAME[s]} | ${fmt(NET[s].page)} | ${fmt(NET[s].other)} | ${fmt(NET[s].own)} | ${fmt(NET[s].connections, 1)} |`);
md.push(``, `Opening an empty page, the browser alone downloaded: Lightpanda ${fmt(ownBlank.lightpanda)} KB, Chrome ${fmt(ownBlank.chrome)} KB, Chrome bare launch ${fmt(ownBlank["chrome-bare"])} KB.`, ``);
md.push(`## All ${urls.length} pages, several at once`, ``, `| Workers | Engine | Total time | Peak memory |`, `|---|---|---|---|`);
for (const p of PAR) md.push(`| ${p.workers} | ${NAME[p.engine]} | ${fmt(p.s, 1)} s | ${fmt(p.mb)} MB |`);
md.push(``, `## What an agent is handed`, ``, `Median page: HTML ${fmt(DATA.md.html / 1024)} KB, Markdown ${fmt(DATA.md.md / 1024, 1)} KB (${DATA.md.pct}%).`, ``);
md.push(`## What went wrong`, ``, `**As they come (default)**`, ``, ...DATA.problems.default.map((x) => `- ${x}`), ``, `**Tuned**`, ``, ...DATA.problems.tuned.map((x) => `- ${x}`), ``);
if (dead.size) md.push(`Dead link left out: ${DATA.dead.join(", ")}.`, ``);
md.push(`## Every page (tuned)`, ``, `| Page | LP s | Chrome s | GPU-off s | LP MB | Chrome MB | GPU-off MB | LP got | Chrome got |`, `|---|---|---|---|---|---|---|---|---|`);
for (const p of DATA.perPage) md.push(`| ${p.page} | ${fmt(p.lightpanda.ms / 1000, 2)} | ${fmt(p.chrome.ms / 1000, 2)} | ${fmt(p["chrome-nogpu"].ms / 1000, 2)} | ${fmt(p.lightpanda.mb, 1)} | ${fmt(p.chrome.mb)} | ${fmt(p["chrome-nogpu"].mb)} | ${p.lightpanda.robots ? "robots.txt" : p.lightpanda.got} | ${p.chrome.got} |`);
fs.writeFileSync(path.join(ROOT, "RESULTS.md"), md.join("\n") + "\n");

// ---------------------------------------------------------------- report.html
const html = fs.readFileSync(path.join(ROOT, "bench/report-template.html"), "utf8")
  .replace("/*DATA*/null", JSON.stringify(DATA).replace(/</g, "\\u003c"));
fs.writeFileSync(path.join(ROOT, "results/report.html"), html);
console.log(`wrote RESULTS.md and results/report.html (${both.length} pages in the medians)`);
console.log(JSON.stringify({ H, RATIO, lpFaster, gpuSaved: DATA.gpuSaved, gpuShare: DATA.gpuShare, kindMeans, NET, ownBlank, PAR: PAR.map(({ timeline, ...p }) => p), md: DATA.md, checks: DATA.checks }, null, 1));
