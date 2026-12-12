#!/usr/bin/env node
/* Cut a motion file to a time range: node scripts/trim-motion.mjs in.json out.json <startSeconds> <endSeconds> */
import { readFileSync, writeFileSync } from "node:fs";
const [inp, out, a, b] = process.argv.slice(2);
if (!inp || !out) { console.error("usage: trim-motion in.json out.json <start> <end>"); process.exit(2); }
const m = JSON.parse(readFileSync(inp, "utf8")), start = Number(a || 0), end = Number(b || Infinity);
m.records = m.records.filter((r) => r.t >= start && r.t <= end).map((r) => ({ ...r, t: +(r.t - start).toFixed(3) }));
m.frames = m.records.length; writeFileSync(out, JSON.stringify(m));
console.log(`${m.frames} frames, ${(m.records.at(-1)?.t ?? 0).toFixed(1)} s`);
