/* Stickframe browser app.
   Sources: a bundled sample motion, the camera, a video file, or a saved motion file.
   Output: live skeleton or character on a canvas, with recording and exports. */
(() => {
  "use strict";
  const CDN = "https://cdn.jsdelivr.net/npm/@mediapipe/holistic@0.5.1675471629/";
  const SAMPLES = [{ id: "moves", label: "Sample: moves" }, { id: "dance", label: "Sample: dance" }, { id: "talk", label: "Sample: talking" }];
  const EXAMPLES = [["rig", "Minimal rig"], ["full", "Full detail"], ["neon", "Neon"], ["zombie", "Zombie"], ["robot", "Robot"], ["bones", "Bones"], ["troll", "Mountain troll"], ["astronaut", "Astronaut"]];

  const $ = (id) => document.getElementById(id);
  const src = $("src"), view = $("view"), ctx = view.getContext("2d"), stage = $("stage");
  const opts = Object.assign({}, Stickframe.DEFAULTS);
  const drawState = {};
  let base = "vendor/holistic/", engineScript = null, holistic = null, modelReady = null, busy = false;
  let mode = "sample", camStream = null, lastResults = null, lastVideoTime = -1, paused = false;
  let motion = null, motionStart = 0, motionPausedAt = 0;
  let recorder = null, chunks = [], converting = false;
  let log = [], logStart = 0, captions = [], recog = null, frames = 0, fpsStamp = performance.now();

  const status = (t) => { $("status").textContent = t; };
  const download = (blob, name) => { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
  const stamp = () => new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
  const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } } };

  /* ---------- controls ---------- */
  Object.entries(Stickframe.CHARACTERS).forEach(([k, c]) => $("character").add(new Option(c.label, k)));
  Object.entries(Stickframe.DETAILS).forEach(([k, l]) => $("detail").add(new Option(l, k)));
  Object.entries(Stickframe.STYLES).forEach(([k, s]) => $("style").add(new Option(s.label, k)));
  $("detail").value = opts.detail;
  const bind = (id, key, kind) => $(id).addEventListener("input", (e) => {
    opts[key] = kind === "check" ? e.target.checked : kind === "num" ? Number(e.target.value) : e.target.value;
    $("bgColorRow").hidden = opts.background !== "custom"; $("builder").hidden = opts.character !== "custom";
    if (id === "character" && opts.character !== "none" && opts.background === "black") { opts.background = "studio"; $("background").value = "studio"; }
    redraw();
  });
  bind("character", "character"); bind("detail", "detail"); bind("style", "style"); bind("background", "background"); bind("bgColor", "bgColor");
  bind("showSource", "showSource", "check"); bind("lineWidth", "lineWidth", "num"); bind("dotSize", "dotSize", "num"); bind("trails", "trails", "num");
  bind("mirror", "mirror", "check"); bind("smoothing", "smoothing", "num");
  $("pip").addEventListener("input", (e) => { src.className = e.target.checked && mode !== "sample" ? "pip" : "hidden"; });
  $("complexity").addEventListener("input", (e) => holistic && holistic.setOptions({ modelComplexity: Number(e.target.value) }));

  /* ---------- custom character builder ---------- */
  opts.custom = Object.assign({}, Stickframe.CUSTOM_DEFAULT, store.get("stickframe.custom") || {});
  const fields = [...document.querySelectorAll("[data-c]")];
  const syncBuilder = () => fields.forEach((el) => { const v = opts.custom[el.dataset.c]; if (el.type === "checkbox") el.checked = !!v; else el.value = v; });
  fields.forEach((el) => el.addEventListener("input", () => {
    opts.custom[el.dataset.c] = el.type === "checkbox" ? el.checked : el.type === "range" ? Number(el.value) : el.value;
    store.set("stickframe.custom", opts.custom); redraw();
  }));
  $("randBtn").addEventListener("click", () => {
    const pick = (a) => a[Math.floor(Math.random() * a.length)], hex = () => "#" + [0, 0, 0].map(() => (40 + Math.floor(Math.random() * 200)).toString(16).padStart(2, "0")).join("");
    Object.assign(opts.custom, { skin: pick(["#e8b08c", "#c68863", "#8d5a3b", "#f3d2b8", "#8fb36a", "#9db6ff", "#ffb3d1"]), top: hex(), bottom: hex(), shoe: hex(), hair: hex(),
      hairStyle: pick(["short", "curly", "spiky", "long", "none"]), face: pick(["friendly", "friendly", "zombie", "troll"]), accessory: pick(["none", "none", "hat", "horns", "antenna", "ears", "pack"]),
      sleeves: pick(["short", "long", "none"]), shorts: Math.random() < 0.3, build: +(0.8 + Math.random() * 0.7).toFixed(2), head: +(0.9 + Math.random() * 0.5).toFixed(2) });
    store.set("stickframe.custom", opts.custom); syncBuilder(); redraw();
  });
  $("saveChar").addEventListener("click", () => download(new Blob([JSON.stringify(opts.custom, null, 2)], { type: "application/json" }), "stickframe-character.json"));
  $("loadChar").addEventListener("change", async (e) => { try { Object.assign(opts.custom, JSON.parse(await e.target.files[0].text())); store.set("stickframe.custom", opts.custom); syncBuilder(); redraw(); } catch { status("That is not a character file."); } });
  syncBuilder();

  /* ---------- engine: local copy if present, otherwise the CDN ---------- */
  async function loadEngineScript() {
    if (engineScript) return engineScript;
    engineScript = (async () => {
      try { const r = await fetch(base + "holistic.binarypb", { method: "HEAD" }); if (!r.ok) throw new Error("no local copy"); } catch { base = CDN; }
      await new Promise((res, rej) => { const s = document.createElement("script"); s.src = base + "holistic.js"; s.crossOrigin = "anonymous"; s.onload = res; s.onerror = () => rej(new Error("could not load the tracking engine")); document.head.append(s); });
    })();
    return engineScript;
  }
  function loadModel() {
    if (modelReady) return modelReady;
    status("Loading the tracking model (about 25 MB, once)…");
    modelReady = (async () => {
      await loadEngineScript();
      holistic = new Holistic({ locateFile: (f) => base + f });
      holistic.setOptions({ modelComplexity: Number($("complexity").value), smoothLandmarks: true, enableSegmentation: false, refineFaceLandmarks: true, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
      holistic.onResults(onResults);
      await holistic.initialize();
    })();
    modelReady.catch((e) => { status("Could not load the tracking model: " + e.message); modelReady = null; });
    return modelReady;
  }

  function show(results, image) {
    const found = Stickframe.draw(ctx, results, opts, drawState, image);
    $("cBody").classList.toggle("on", found.pose); $("cHands").classList.toggle("on", found.leftHand || found.rightHand); $("cFace").classList.toggle("on", found.face);
    frames++; const now = performance.now();
    if (now - fpsStamp > 1000) { $("cFps").textContent = Math.round((frames * 1000) / (now - fpsStamp)) + " fps"; frames = 0; fpsStamp = now; }
  }
  function onResults(results) {
    lastResults = results;
    const w = results.image.width, h = results.image.height;
    if (view.width !== w || view.height !== h) { view.width = w; view.height = h; }
    show(results, results.image);
    if (log.length < 54000) log.push(Stickframe.record(results, (performance.now() - logStart) / 1000));
    $("jsonBtn").disabled = false;
  }
  function redraw() {
    if (mode === "sample") { if (paused) drawMotion(motionPausedAt); return; }
    if (lastResults && src.paused) Stickframe.draw(ctx, lastResults, Object.assign({}, opts, { trails: 0 }), drawState, lastResults.image);
  }

  /* ---------- sample and saved motion playback (no tracking needed) ---------- */
  function drawMotion(t) {
    if (!motion) return;
    const recs = motion.records, dur = recs[recs.length - 1].t || 1, tt = t % dur;
    let lo = 0, hi = recs.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (recs[m].t <= tt) lo = m; else hi = m - 1; }
    show(Stickframe.fromRecord(recs[lo], motion.faceIds), null); $("prog").value = tt / dur;
  }
  async function playMotion(data, label) {
    stopCamera(); src.pause(); src.removeAttribute("src"); src.srcObject = null; src.className = "hidden";
    motion = data; mode = "sample"; paused = false; motionStart = performance.now();
    view.width = data.width; view.height = data.height; $("tag").textContent = label; $("tag").hidden = false;
    $("camBtn").textContent = "Use my camera"; $("convertBtn").disabled = true; $("playBtn").textContent = "Pause"; $("mirror").checked = opts.mirror = false;
    loadEngineScript().catch(() => {});
  }
  async function loadSample(id, label) {
    try { const r = await fetch(`examples/${id}.json`); if (!r.ok) throw new Error(); await playMotion(await r.json(), label); status("Playing a sample. Change the look on the right, or bring your own video."); return true; }
    catch { return false; }
  }

  async function loop() {
    if (mode === "sample") { if (!paused) drawMotion((performance.now() - motionStart) / 1000); }
    else if (holistic && !busy && src.readyState >= 2 && !src.paused && !src.ended && (mode === "cam" || src.currentTime !== lastVideoTime)) {
      lastVideoTime = src.currentTime; busy = true;
      try { await holistic.send({ image: src }); } catch (e) { status("Tracking error: " + e.message); }
      busy = false;
    }
    if (mode === "file" && src.duration) $("prog").value = src.currentTime / src.duration;
    requestAnimationFrame(loop);
  }

  /* ---------- live sources ---------- */
  function begin(kind) {
    mode = kind; motion = null; log = []; logStart = performance.now(); captions = []; $("tag").hidden = true;
    $("convertBtn").disabled = kind !== "file"; $("playBtn").textContent = "Pause"; src.className = $("pip").checked ? "pip" : "hidden";
  }
  function stopCamera() { if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null; } }

  $("camBtn").addEventListener("click", async () => {
    if (mode === "cam") { stopCamera(); src.srcObject = null; loadSample(SAMPLES[0].id, SAMPLES[0].label); return; }
    try { camStream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: $("mic").checked }); }
    catch { try { camStream = await navigator.mediaDevices.getUserMedia({ video: true }); } catch (e2) { status("Camera unavailable: " + e2.message + ". The camera needs https or localhost, and permission."); return; } }
    await loadModel(); if (!holistic) return;
    src.removeAttribute("src"); src.srcObject = camStream; src.muted = true; await src.play();
    $("mirror").checked = opts.mirror = true; $("camBtn").textContent = "Stop camera"; begin("cam"); status("Camera on. Step back so your whole body is in view.");
  });

  async function openFile(file) {
    if (!file) return;
    if (file.name.endsWith(".json")) {
      try { const data = JSON.parse(await file.text()); if (!data.records || !data.width) throw new Error(); await playMotion(data, file.name); status("Playing your motion file."); }
      catch { status("That JSON is not a Stickframe motion file."); }
      return;
    }
    if (!file.type.startsWith("video/")) { status("That file is not a video."); return; }
    await loadModel(); if (!holistic) return;
    stopCamera(); src.srcObject = null; $("camBtn").textContent = "Use my camera";
    src.src = URL.createObjectURL(file); src.muted = false; src.loop = true; src.dataset.name = file.name.replace(/\.[^.]+$/, "");
    $("mirror").checked = opts.mirror = false;
    src.onloadeddata = () => { begin("file"); src.play(); status("Playing " + file.name + ". Convert whole video saves the result."); };
    src.onerror = () => status("This browser cannot play that video format. Convert it to MP4 (H.264) and try again.");
  }
  $("file").addEventListener("change", (e) => openFile(e.target.files[0]));
  ["dragenter", "dragover"].forEach((t) => stage.addEventListener(t, (e) => { e.preventDefault(); stage.classList.add("drop"); }));
  ["dragleave", "drop"].forEach((t) => stage.addEventListener(t, (e) => { e.preventDefault(); stage.classList.remove("drop"); }));
  stage.addEventListener("drop", (e) => openFile(e.dataTransfer.files[0]));

  $("playBtn").addEventListener("click", () => {
    if (mode === "sample") { paused = !paused; if (paused) motionPausedAt = (performance.now() - motionStart) / 1000; else motionStart = performance.now() - motionPausedAt * 1000; $("playBtn").textContent = paused ? "Play" : "Pause"; return; }
    if (src.paused) { src.play(); $("playBtn").textContent = "Pause"; } else { src.pause(); $("playBtn").textContent = "Play"; }
  });

  /* ---------- recording ---------- */
  function audioTracks() {
    if (mode === "cam") return camStream ? camStream.getAudioTracks() : [];
    if (mode !== "file") return [];
    const cap = src.captureStream ? src.captureStream() : src.mozCaptureStream ? src.mozCaptureStream() : null;
    return cap ? cap.getAudioTracks() : [];
  }
  function startRecording() {
    const stream = view.captureStream(30);
    audioTracks().forEach((t) => stream.addTrack(t));
    const type = ["video/mp4;codecs=avc1.640028,mp4a.40.2", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
    recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6_000_000 }); chunks = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => { download(new Blob(chunks, { type }), `${src.dataset.name || "stickframe"}-${opts.character !== "none" ? opts.character : opts.detail}-${stamp()}.${type.startsWith("video/mp4") ? "mp4" : "webm"}`); status("Saved the recording to your downloads folder."); };
    recorder.start(500); $("recBtn").classList.add("on"); $("recBtn").textContent = "Stop and save"; status("Recording…");
  }
  function stopRecording() { if (recorder && recorder.state !== "inactive") recorder.stop(); recorder = null; $("recBtn").classList.remove("on"); $("recBtn").textContent = "Record"; }
  $("recBtn").addEventListener("click", () => (recorder ? stopRecording() : startRecording()));
  $("convertBtn").addEventListener("click", async () => {
    if (converting || mode !== "file") return;
    converting = true; src.loop = false; src.pause(); src.currentTime = 0; log = []; logStart = performance.now();
    await new Promise((r) => { src.onseeked = r; });
    startRecording(); await src.play(); $("playBtn").textContent = "Pause"; status("Converting. Keep this tab in front until it finishes.");
    src.onended = () => { stopRecording(); converting = false; src.loop = true; src.onended = null; };
  });
  $("snapBtn").addEventListener("click", () => view.toBlob((b) => download(b, `stickframe-${stamp()}.png`), "image/png"));
  $("jsonBtn").addEventListener("click", () => {
    const dur = log.length ? log[log.length - 1].t - log[0].t : 0, t0 = log.length ? log[0].t : 0;
    download(new Blob([JSON.stringify({ format: Stickframe.FORMAT, fps: dur ? +(log.length / dur).toFixed(2) : 30, width: view.width, height: view.height, frames: log.length,
      layout: "pose: 33 points [x,y,z,visibility]; hands: 21 points [x,y,z]; face: flat [x,y] pairs in faceIds order; expr: [mouth,smile,eyeL,eyeR] 0-1; all coordinates 0-1 of the frame",
      faceIds: Stickframe.getFaceIds(), records: log.map((r) => Object.assign({}, r, { t: +(r.t - t0).toFixed(3) })) })], { type: "application/json" }), `stickframe-motion-${stamp()}.json`);
  });

  /* ---------- AI video kit: a clean skeleton clip plus a prompt for an AI video tool ---------- */
  function aiPrompt(who, seconds) {
    const subject = who.trim() || "[describe your character here]";
    return [
      "Use the attached skeleton video as the exact motion reference.",
      "",
      `Generate a ${Math.round(seconds)}-second video in which this character performs exactly the movements in the skeleton video: ${subject}`,
      "",
      "Rules:",
      "- Match the skeleton's timing and body positions throughout: arms, legs, hands, head, turns and steps.",
      "- When the skeleton turns away from the camera, the character turns away too.",
      "- One character only, full body in frame, in the same position and at the same size as the skeleton.",
      "- Locked-off camera. No cuts, zooms or camera movement. No extra movements the skeleton does not make.",
      "- If I attached a picture of the character, match its design exactly.",
      "- Keep the character's look consistent from the first frame to the last.",
      "",
      "Made with Stickframe: https://github.com/GavinR-7/stickframe",
    ].join("\n");
  }
  $("aiBtn").addEventListener("click", async () => {
    const recs = mode === "sample" && motion ? motion.records : log;
    if (!recs || recs.length < 10) { status("Play a sample or track a video first, then make the kit."); return; }
    const t0 = recs[0].t, dur = recs[recs.length - 1].t - t0, ids = mode === "sample" && motion ? motion.faceIds : Stickframe.getFaceIds();
    const c = document.createElement("canvas"); c.width = view.width; c.height = view.height; const cx = c.getContext("2d"), st = {};
    const look = { style: "classic", detail: "full", character: "none", background: "black", lineWidth: 5, dotSize: 5 };
    const type = ["video/mp4;codecs=avc1.640028", "video/webm;codecs=vp9", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(c.captureStream(30), { mimeType: type, videoBitsPerSecond: 5_000_000 }), parts = [];
    rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
    const done = new Promise((r) => { rec.onstop = r; });
    $("aiBtn").disabled = true; Stickframe.draw(cx, Stickframe.fromRecord(recs[0], ids), look, st, null); rec.start(250);
    const began = performance.now(); let i = 0;
    await new Promise((finish) => { const step = () => {
      const t = (performance.now() - began) / 1000;
      while (i < recs.length - 1 && recs[i + 1].t - t0 <= t) i++;
      Stickframe.draw(cx, Stickframe.fromRecord(recs[i], ids), look, st, null);
      status(`Making the skeleton clip… ${Math.min(100, Math.round((t / dur) * 100))}%`);
      if (t >= dur) finish(); else requestAnimationFrame(step);
    }; step(); });
    rec.stop(); await done;
    download(new Blob(parts, { type }), `stickframe-skeleton-for-ai.${type.startsWith("video/mp4") ? "mp4" : "webm"}`);
    setTimeout(() => download(new Blob([aiPrompt($("aiWho").value, dur)], { type: "text/plain" }), "stickframe-ai-prompt.txt"), 600);
    $("aiBtn").disabled = false; $("aiSteps").hidden = false; status("Kit saved: a skeleton video and a prompt. Follow the three steps under the button.");
  });

  /* ---------- live captions ---------- */
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Speech) { $("stt").disabled = true; $("sttNote").textContent = "This browser has no built-in speech recognition. Use Chrome or Edge for live captions."; }
  $("stt").addEventListener("input", (e) => {
    $("caption").hidden = !e.target.checked;
    if (!e.target.checked) { if (recog) { recog.onend = null; recog.stop(); recog = null; } return; }
    recog = new Speech(); recog.continuous = true; recog.interimResults = true; recog.lang = navigator.language || "en-US";
    recog.onresult = (ev) => {
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const text = ev.results[i][0].transcript.trim();
        if (ev.results[i].isFinal) { const t = (performance.now() - logStart) / 1000; captions.push({ start: Math.max(0, t - Math.max(1.5, text.split(" ").length * 0.4)), end: t, text }); $("srtBtn").disabled = false; }
        else interim += text + " ";
      }
      $("caption").innerHTML = ""; const b = document.createElement("b"); b.textContent = captions.slice(-2).map((c) => c.text).join(" ") + " "; $("caption").append(b, interim);
    };
    recog.onerror = (ev) => status("Captions: " + ev.error);
    recog.onend = () => { if ($("stt").checked && recog) recog.start(); };
    recog.start();
  });
  const srtTime = (s) => { const ms = Math.floor((s % 1) * 1000), t = Math.floor(s); return [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60].map((n) => String(n).padStart(2, "0")).join(":") + "," + String(ms).padStart(3, "0"); };
  $("srtBtn").addEventListener("click", () => download(new Blob([captions.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join("\n")], { type: "text/plain" }), `stickframe-captions-${stamp()}.srt`));

  /* ---------- start: samples and examples ---------- */
  (async () => {
    let first = true;
    for (const s of SAMPLES) {
      const head = await fetch(`examples/${s.id}.json`, { method: "HEAD" }).catch(() => null);
      if (!head || !head.ok) continue;
      const b = document.createElement("button"); b.className = "pick"; b.textContent = s.label; b.style.marginRight = "8px";
      b.addEventListener("click", () => loadSample(s.id, s.label)); $("samples").append(b);
      if (first) { first = false; await loadSample(s.id, s.label); }
    }
    if (first) { $("tag").hidden = true; status("Use your camera or open a video to begin."); ctx.fillStyle = "#000"; ctx.fillRect(0, 0, view.width, view.height); }
    for (const [id, label] of EXAMPLES) {
      const head = await fetch(`examples/${id}.mp4`, { method: "HEAD" }).catch(() => null);
      if (!head || !head.ok) continue;
      const fig = document.createElement("figure"), v = document.createElement("video"), cap = document.createElement("figcaption");
      v.src = `examples/${id}.mp4`; v.muted = true; v.loop = true; v.autoplay = true; v.playsInline = true; cap.textContent = label; fig.append(v, cap); $("examples").append(fig); $("examplesTitle").hidden = false;
    }
  })();
  requestAnimationFrame(loop);
})();
