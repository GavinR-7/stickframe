/* Browser smoke test. Needs Chrome and a short test clip:
   STICKFRAME_TEST_VIDEO=/path/to/person.mp4 npm test                      */
import puppeteer from "puppeteer-core";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
const clip = process.env.STICKFRAME_TEST_VIDEO;
if (!clip || !existsSync(clip)) { console.error("Set STICKFRAME_TEST_VIDEO to a short clip of a person."); process.exit(2); }
const chrome = process.env.CHROME_PATH || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => existsSync(p));
const server = spawn("node", ["scripts/serve.mjs", "7791"], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const fail = []; const check = (name, ok) => { console.log((ok ? "pass " : "FAIL ") + name); if (!ok) fail.push(name); };
const b = await puppeteer.launch({ executablePath: chrome, headless: "new", protocolTimeout: 300000,
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
try {
  const p = await b.newPage(); const errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  await p.goto("http://127.0.0.1:7791/");
  await p.waitForFunction(() => document.getElementById("status").textContent.startsWith("Ready"), { timeout: 120000 });
  check("model loads", true);
  await (await p.$("#file")).uploadFile(clip);
  await p.waitForFunction(() => document.getElementById("cBody").classList.contains("on"), { timeout: 120000 });
  check("body found in uploaded video", true);
  await p.evaluate(() => { window.__dl = []; const o = URL.createObjectURL; URL.createObjectURL = (x) => { window.__dl.push({ size: x.size, type: x.type }); return o(x); }; });
  await p.click("#recBtn"); await new Promise((r) => setTimeout(r, 4000)); await p.click("#recBtn"); await new Promise((r) => setTimeout(r, 1500));
  await p.click("#jsonBtn"); await p.click("#snapBtn"); await new Promise((r) => setTimeout(r, 3000));
  const dl = await p.evaluate(() => window.__dl);
  check("recording saved with data", dl.some((d) => d.type.startsWith("video/") && d.size > 10000));
  check("keypoints exported", dl.some((d) => d.type === "application/json" && d.size > 1000));
  check("image saved", dl.some((d) => d.type === "image/png"));
  await p.click("#camBtn");
  await p.waitForFunction(() => document.getElementById("camBtn").textContent === "Stop camera", { timeout: 60000 });
  check("camera starts", true);
  check("no page errors", errs.length === 0);
} catch (e) { check("completed: " + e.message, false); }
await b.close(); server.kill();
process.exit(fail.length ? 1 : 0);
