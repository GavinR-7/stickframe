#!/usr/bin/env node
/* Stickframe CLI.

   Track a video (every frame, original audio kept):
     stickframe input.mov output.mp4 [--motion motion.json] [look options]
   Re-render saved motion with a different look (no tracking, fast):
     stickframe motion.json output.mp4 [--audio input.mov] [look options]

   Look options: --detail rig|body|full   --style classic|neon|rainbow|ink
                 --character zombie|troll|robot|bones|astronaut|custom   --custom character.json
                 --bg black|white|green|blue|studio   --overlay   --side-by-side
                 --line N   --dot N   --complexity 0|1|2   --chrome /path/to/chrome            */
import { spawnSync, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, mkdtempSync, readdirSync, rmSync, existsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, extname, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(here, "../docs");
const args = process.argv.slice(2);
const VALUED = ["style", "bg", "motion", "json", "complexity", "chrome", "line", "dot", "detail", "character", "custom", "audio"];
const flag = (name, fallback) => { const i = args.indexOf("--" + name); return i === -1 ? fallback : (VALUED.includes(name) ? args[i + 1] : true); };
const positional = args.filter((a, i) => !a.startsWith("--") && !VALUED.includes((args[i - 1] || "").replace(/^--/, "")));
const [input, output] = positional;
if (!input || !output) { console.error(readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0].split("\n").slice(2).join("\n")); process.exit(2); }
if (!existsSync(join(webRoot, "vendor/holistic/holistic.js"))) { console.error("Model files missing. Run: npm run vendor"); process.exit(2); }

const fromMotion = input.endsWith(".json");
const opts = {
  style: flag("style", "classic"), detail: flag("detail", "full"), character: flag("character", "none"), background: flag("bg", "black"),
  showSource: args.includes("--overlay"), lineWidth: Number(flag("line", 4)), dotSize: Number(flag("dot", 5)), complexity: Number(flag("complexity", 1)),
};
if (flag("custom", null)) { opts.custom = JSON.parse(readFileSync(flag("custom"), "utf8")); opts.character = "custom"; }
const chromePath = flag("chrome", process.env.CHROME_PATH) || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
  "C:/Program Files/Google/Chrome/Application/chrome.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => existsSync(p));
if (!chromePath) { console.error("Chrome not found. Pass --chrome <path> or set CHROME_PATH."); process.exit(2); }

const work = mkdtempSync(join(tmpdir(), "stickframe-"));
const run = (cmd, a) => { const r = spawnSync(cmd, a, { stdio: ["ignore", "ignore", "pipe"] }); if (r.status !== 0) { console.error(r.stderr.toString().slice(-800)); process.exit(1); } };
const ext = opts.background === "transparent" ? "png" : "jpg";
const save = (i, dataUrl) => writeFileSync(join(work, `out_${String(i + 1).padStart(6, "0")}.${ext}`), Buffer.from(dataUrl.split(",")[1], "base64"));

const types = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".css": "text/css" };
const server = createServer((req, res) => {
  const url = req.url.split("?")[0];
  const file = url === "/headless.html" ? join(here, "headless.html") : join(webRoot, url);
  if (!file.startsWith(webRoot) && file !== join(here, "headless.html")) { res.writeHead(403).end(); return; }
  if (!existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream" }); res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await puppeteer.launch({ executablePath: chromePath, headless: "new", protocolTimeout: 600000,
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-dev-shm-usage"] });
const page = await browser.newPage();
page.on("pageerror", (e) => console.error("page error:", e.message));
await page.goto(`http://127.0.0.1:${server.address().port}/headless.html`);

let fps, total, seen = 0, audioSource = flag("audio", null); const started = Date.now();
if (fromMotion) {
  const motion = JSON.parse(readFileSync(input, "utf8"));
  fps = motion.fps; total = motion.records.length;
  console.log(`rendering ${total} saved frames`);
  for (let i = 0; i < total; i++) {
    const out = await page.evaluate((r, ids, w, h, o) => window.sfRender(r, ids, w, h, o), motion.records[i], motion.faceIds, motion.width, motion.height, opts);
    save(i, out.png); if (out.found.pose) seen++;
  }
} else {
  const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate", "-of", "json", input]).toString());
  const [n, d] = probe.streams[0].r_frame_rate.split("/").map(Number); fps = n / d; audioSource = input;
  console.log("1/3 reading frames");
  run("ffmpeg", ["-y", "-i", input, "-qscale:v", "3", join(work, "in_%06d.jpg")]);
  const frames = readdirSync(work).filter((f) => f.startsWith("in_")).sort(); total = frames.length;
  await page.evaluate((o) => window.sfInit(o), opts);
  const meta = await page.evaluate(() => window.sfMeta());
  console.log(`2/3 tracking ${total} frames at ${fps.toFixed(2)} fps`);
  const records = []; let size = null;
  for (let i = 0; i < total; i++) {
    const buf = readFileSync(join(work, frames[i]));
    if (!size) { const p = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", join(work, frames[i])]).toString()).streams[0]; size = [p.width, p.height]; }
    const out = await page.evaluate((u, t, o) => window.sfFrame(u, t, o), "data:image/jpeg;base64," + buf.toString("base64"), i / fps, opts);
    save(i, out.png); records.push(out.rec); if (out.found.pose) seen++;
    if (i % 30 === 0) process.stdout.write(`\r   frame ${i + 1}/${total}`);
  }
  process.stdout.write("\n");
  const motionPath = flag("motion", flag("json", null));
  if (motionPath) writeFileSync(motionPath, JSON.stringify({ format: meta.format, fps, width: size[0], height: size[1], frames: records.length,
    layout: "pose: 33 points [x,y,z,visibility]; hands: 21 points [x,y,z]; face: flat [x,y] pairs in faceIds order; expr: [mouth,smile,eyeL,eyeR] 0-1; all coordinates 0-1 of the frame",
    faceIds: meta.faceIds, records }));
}
await browser.close(); server.close();

console.log(fromMotion ? "encoding" : "3/3 encoding");
const enc = ["-y", "-framerate", String(fps), "-i", join(work, `out_%06d.${ext}`)];
if (args.includes("--side-by-side") && !fromMotion) enc.push("-framerate", String(fps), "-i", join(work, "in_%06d.jpg"), "-i", input, "-filter_complex", "[1:v][0:v]hstack=inputs=2[v]", "-map", "[v]", "-map", "2:a:0?");
else if (audioSource) enc.push("-i", audioSource, "-map", "0:v:0", "-map", "1:a:0?");
enc.push("-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-preset", "medium", "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", output);
if (args.includes("--side-by-side") && !fromMotion) enc.splice(enc.indexOf("-vf"), 2);
run("ffmpeg", enc);
rmSync(work, { recursive: true, force: true });
console.log(`done: ${output}  (${seen}/${total} frames with a body, ${((Date.now() - started) / 1000).toFixed(0)} s)`);
