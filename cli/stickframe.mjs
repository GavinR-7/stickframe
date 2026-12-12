#!/usr/bin/env node
/* Stickframe CLI: video in, skeleton video out. Processes every frame (not real time),
   keeps the original audio, and can write the keypoints as JSON.

   node cli/stickframe.mjs input.mov output.mp4 [--style neon] [--bg black] [--side-by-side]
                                                [--overlay] [--no-face] [--no-hands] [--json out.json]
                                                [--complexity 0|1|2] [--chrome /path/to/chrome]      */
import { spawnSync, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, mkdtempSync, readdirSync, rmSync, existsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, extname, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(here, "../web");
const args = process.argv.slice(2);
const flag = (name, fallback) => { const i = args.indexOf("--" + name); return i === -1 ? fallback : (args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true); };
const positional = args.filter((a, i) => !a.startsWith("--") && !(args[i - 1] || "").match(/^--(style|bg|json|complexity|chrome|line|dot)$/));
const [input, output] = positional;
if (!input || !output) { console.error("usage: stickframe <input video> <output.mp4> [--style classic|neon|rainbow|stick|ink] [--bg black|white|green|blue|transparent] [--side-by-side] [--overlay] [--no-face] [--no-hands] [--json file]"); process.exit(2); }
if (!existsSync(join(webRoot, "vendor/holistic/holistic.js"))) { console.error("Model files missing. Run: npm run vendor"); process.exit(2); }

const opts = {
  style: flag("style", "classic"), background: flag("bg", "black"), hands: !args.includes("--no-hands"), face: !args.includes("--no-face"),
  showSource: args.includes("--overlay"), lineWidth: Number(flag("line", 4)), dotSize: Number(flag("dot", 5)), complexity: Number(flag("complexity", 1)),
};
const chromePath = flag("chrome", process.env.CHROME_PATH) || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
  "C:/Program Files/Google/Chrome/Application/chrome.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => existsSync(p));
if (!chromePath) { console.error("Chrome not found. Pass --chrome <path> or set CHROME_PATH."); process.exit(2); }

const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate,nb_frames", "-of", "json", input]).toString());
const [n, d] = probe.streams[0].r_frame_rate.split("/").map(Number); const fps = n / d;

const work = mkdtempSync(join(tmpdir(), "stickframe-"));
const run = (cmd, a) => { const r = spawnSync(cmd, a, { stdio: ["ignore", "ignore", "pipe"] }); if (r.status !== 0) { console.error(r.stderr.toString().slice(-800)); process.exit(1); } };
console.log("1/3 reading frames");
run("ffmpeg", ["-y", "-i", input, "-qscale:v", "3", join(work, "in_%06d.jpg")]);
const frames = readdirSync(work).filter((f) => f.startsWith("in_")).sort();

const types = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".css": "text/css" };
const server = createServer((req, res) => {
  const url = req.url.split("?")[0];
  const file = url === "/headless.html" ? join(here, "headless.html") : join(webRoot, url);
  if (!file.startsWith(webRoot) && file !== join(here, "headless.html")) { res.writeHead(403).end(); return; }
  if (!existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream" }); res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

const browser = await puppeteer.launch({ executablePath: chromePath, headless: "new", protocolTimeout: 600000,
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-dev-shm-usage"] });
const page = await browser.newPage();
page.on("pageerror", (e) => console.error("page error:", e.message));
await page.goto(`http://127.0.0.1:${port}/headless.html`);
await page.evaluate((o) => window.sfInit(o), opts);

console.log(`2/3 tracking ${frames.length} frames at ${fps.toFixed(2)} fps`);
const records = []; let seen = 0; const started = Date.now();
for (let i = 0; i < frames.length; i++) {
  const b64 = readFileSync(join(work, frames[i])).toString("base64");
  const out = await page.evaluate((u, t, o) => window.sfFrame(u, t, o), "data:image/jpeg;base64," + b64, i / fps, opts);
  writeFileSync(join(work, `out_${String(i + 1).padStart(6, "0")}.${opts.background === "transparent" ? "png" : "jpg"}`), Buffer.from(out.png.split(",")[1], "base64"));
  records.push(out.rec); if (out.found.pose) seen++;
  if (i % 30 === 0) process.stdout.write(`\r   frame ${i + 1}/${frames.length}`);
}
process.stdout.write("\n");
await browser.close(); server.close();

console.log("3/3 encoding");
const outPattern = join(work, `out_%06d.${opts.background === "transparent" ? "png" : "jpg"}`);
const enc = ["-y", "-framerate", String(fps), "-i", outPattern];
if (args.includes("--side-by-side")) enc.push("-framerate", String(fps), "-i", join(work, "in_%06d.jpg"), "-i", input, "-filter_complex", "[1:v][0:v]hstack=inputs=2[v]", "-map", "[v]", "-map", "2:a:0?");
else enc.push("-i", input, "-map", "0:v:0", "-map", "1:a:0?");
enc.push("-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-preset", "medium", "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", output);
run("ffmpeg", enc);

const jsonPath = flag("json", null);
if (jsonPath && jsonPath !== true) writeFileSync(jsonPath, JSON.stringify({ source: input, fps, frames: records.length, format: "x,y,z normalized 0-1; pose has 33 points with visibility; hands have 21 points", records }));
rmSync(work, { recursive: true, force: true });
console.log(`done: ${output}  (${seen}/${frames.length} frames with a body found, ${((Date.now() - started) / 1000).toFixed(0)} s)`);
