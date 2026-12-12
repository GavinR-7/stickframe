/* Browser smoke test. Needs Chrome, the vendored engine (npm run vendor) and a short clip of a person:
   STICKFRAME_TEST_VIDEO=/path/to/person.mp4 npm test                                                  */
import puppeteer from "puppeteer-core";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
const clip = process.env.STICKFRAME_TEST_VIDEO;
if (!clip || !existsSync(clip)) { console.error("Set STICKFRAME_TEST_VIDEO to a short clip of a person."); process.exit(2); }
const chrome = process.env.CHROME_PATH || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => existsSync(p));
const server = spawn("node", ["scripts/serve.mjs", "7791"], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const fail = []; const check = (name, ok) => { console.log((ok ? "pass " : "FAIL ") + name); if (!ok) fail.push(name); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: chrome, headless: "new", protocolTimeout: 300000,
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
try {
  const p = await b.newPage(); const errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  await p.goto("http://127.0.0.1:7791/");
  /* How many distinct colors are on the canvas: a drawn figure has several, a blank one has one. */
  const colors = () => p.evaluate(() => { const c = document.getElementById("view"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, s = new Set(); for (let i = 0; i < d.length; i += 4 * 97) s.add((d[i] >> 4) + "," + (d[i + 1] >> 4) + "," + (d[i + 2] >> 4)); return s.size; });
  await p.waitForFunction(() => document.getElementById("cBody").classList.contains("on"), { timeout: 20000 });
  check("sample motion plays on load without the tracking model", (await colors()) > 1);
  for (const who of ["zombie", "troll", "robot", "bones", "astronaut", "custom"]) { await p.select("#character", who); await wait(400); check(`character draws: ${who}`, (await colors()) > 4); }
  await p.select("#character", "none");
  await p.evaluate(() => { window.__kit = []; const o = URL.createObjectURL; URL.createObjectURL = (x) => { window.__kit.push({ size: x.size, type: x.type }); return o(x); }; });
  await p.type("#aiWho", "a robot"); await p.click("#aiBtn");
  await p.waitForFunction(() => window.__kit.length >= 2, { timeout: 90000 }).catch(() => {});
  const kit = await p.evaluate(() => window.__kit);
  check("AI kit: skeleton clip saved", kit.some((d) => d.type.startsWith("video/") && d.size > 20000));
  check("AI kit: prompt saved", kit.some((d) => d.type === "text/plain" && d.size > 300));
  for (const d of ["rig", "body", "full"]) { await p.select("#detail", d); await wait(300); check(`skeleton detail draws: ${d}`, (await colors()) > 1); }
  await (await p.$("#file")).uploadFile(clip);
  await p.waitForFunction(() => document.getElementById("status").textContent.startsWith("Playing ") && document.getElementById("view").width !== 0, { timeout: 180000 });
  await p.waitForFunction(() => !document.getElementById("jsonBtn").disabled, { timeout: 120000 });
  await p.waitForFunction(() => document.getElementById("cBody").classList.contains("on"), { timeout: 120000 });
  check("uploaded video is tracked", true);
  await p.evaluate(() => { window.__dl = []; const o = URL.createObjectURL; URL.createObjectURL = (x) => { window.__dl.push({ size: x.size, type: x.type }); return o(x); }; });
  await p.click("#recBtn"); await wait(4000); await p.click("#recBtn"); await wait(1500);
  await p.click("#jsonBtn"); await p.click("#snapBtn");
  await p.waitForFunction(() => window.__dl.some((d) => d.type === "image/png"), { timeout: 30000 }).catch(() => {});
  const dl = await p.evaluate(() => window.__dl);
  check("recording saved with data", dl.some((d) => d.type.startsWith("video/") && d.size > 10000));
  check("motion file exported", dl.some((d) => d.type === "application/json" && d.size > 1000));
  check("image saved", dl.some((d) => d.type === "image/png"));
  await p.click("#camBtn");
  await p.waitForFunction(() => document.getElementById("camBtn").textContent === "Stop camera", { timeout: 60000 });
  check("camera starts", true);
  check("no page errors", errs.length === 0); if (errs.length) console.log(errs.join("\n"));
} catch (e) { check("completed: " + e.message, false); }
await b.close(); server.kill();
process.exit(fail.length ? 1 : 0);
