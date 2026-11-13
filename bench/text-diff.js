// Why do two dumps of the same page have different text lengths? Compares the visible
// text the benchmark counts (same textOf as bench/run.js) and shows where it differs.
//   bun bench/text-diff.js <a.html> <b.html>

import fs from "node:fs";

const [fa, fb] = process.argv.slice(2);
const ha = fs.readFileSync(fa, "utf8"), hb = fs.readFileSync(fb, "utf8");
const textOf = (h) => h.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ")
  .replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
const ta = textOf(ha), tb = textOf(hb);

console.log(`text length: a ${ta.length}, b ${tb.length}, difference ${ta.length - tb.length}`);
const count = (s, re) => (s.match(re) || []).length;
for (const [name, re] of [["<noscript>", /<noscript/gi], ["<template>", /<template/gi], ["<svg>", /<svg/gi], ["<iframe>", /<iframe/gi],
  ["HTML entities (&...;)", /&[a-z#0-9]+;/gi], ["non-breaking spaces (U+00A0)", / /g], ["non-ASCII characters", /[^\x00-\x7f]/g]]) {
  console.log(`${name.padEnd(30)} a ${String(count(ha, re)).padStart(6)}   b ${String(count(hb, re)).padStart(6)}`);
}

// Word-level difference: which words appear more often in one dump than the other.
const words = (t) => { const m = new Map(); for (const w of t.split(" ")) m.set(w, (m.get(w) || 0) + 1); return m; };
const wa = words(ta), wb = words(tb);
const diff = [];
for (const w of new Set([...wa.keys(), ...wb.keys()])) { const d = (wa.get(w) || 0) - (wb.get(w) || 0); if (d) diff.push([w, d]); }
const onlyA = diff.filter(([, d]) => d > 0), onlyB = diff.filter(([, d]) => d < 0);
const chars = (xs) => xs.reduce((s, [w, d]) => s + (w.length + 1) * Math.abs(d), 0);
console.log(`\nwords more often in a: ${onlyA.length} kinds, about ${chars(onlyA)} chars`);
console.log(onlyA.sort((x, y) => (y[0].length + 1) * y[1] - (x[0].length + 1) * x[1]).slice(0, 25).map(([w, d]) => `${JSON.stringify(w)}×${d}`).join("  "));
console.log(`\nwords more often in b: ${onlyB.length} kinds, about ${chars(onlyB)} chars`);
console.log(onlyB.sort((x, y) => (y[0].length + 1) * -y[1] - (x[0].length + 1) * -x[1]).slice(0, 25).map(([w, d]) => `${JSON.stringify(w)}×${-d}`).join("  "));

// The first place the two texts part ways, with some context.
let i = 0; while (i < ta.length && ta[i] === tb[i]) i++;
console.log(`\nfirst difference at character ${i}:\n  a: …${ta.slice(Math.max(0, i - 80), i + 120)}\n  b: …${tb.slice(Math.max(0, i - 80), i + 120)}`);
