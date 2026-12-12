#!/usr/bin/env node
/* Minimal static server for the web app: node scripts/serve.mjs [port] */
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname, dirname, resolve, normalize } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../docs");
const port = Number(process.argv[2] || process.env.PORT || 7790);
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".wasm": "application/wasm", ".css": "text/css", ".json": "application/json" };
createServer((req, res) => {
  let p = normalize(decodeURIComponent(req.url.split("?")[0])); if (p.endsWith("/") || p === "\\") p = "/index.html";
  const file = join(root, p);
  if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404).end("not found"); return; }
  res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream", "cache-control": "max-age=3600" });
  res.end(readFileSync(file));
}).listen(port, "127.0.0.1", () => console.log(`Stickframe running at http://localhost:${port}`));
