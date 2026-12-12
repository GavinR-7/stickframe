/* Stickframe browser app: camera or video file in, live skeleton out, with recording and exports. */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const src = $("src"), view = $("view"), ctx = view.getContext("2d"), stage = $("stage");
  const opts = Object.assign({}, Stickframe.DEFAULTS);
  const drawState = {};
  let holistic, ready = false, busy = false, mode = null, camStream = null, lastResults = null, lastVideoTime = -1;
  let recorder = null, chunks = [], recStart = 0, converting = false;
  let log = [], logStart = 0, captions = [], recog = null;
  let frames = 0, fpsStamp = performance.now();

  const status = (t) => { $("status").textContent = t; };
  const download = (blob, name) => { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
  const stamp = () => new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);

  /* ---------- controls ---------- */
  Object.entries(Stickframe.STYLES).forEach(([k, s]) => $("style").add(new Option(s.label, k)));
  const bind = (id, key, kind) => $(id).addEventListener("input", (e) => {
    opts[key] = kind === "check" ? e.target.checked : kind === "num" ? Number(e.target.value) : e.target.value;
    if (id === "background") $("bgColorRow").hidden = opts.background !== "custom";
    redraw();
  });
  bind("style", "style"); bind("background", "background"); bind("bgColor", "bgColor"); bind("showSource", "showSource", "check");
  bind("lineWidth", "lineWidth", "num"); bind("dotSize", "dotSize", "num"); bind("trails", "trails", "num");
  bind("hands", "hands", "check"); bind("face", "face", "check"); bind("mirror", "mirror", "check"); bind("smoothing", "smoothing", "num");
  $("pip").addEventListener("input", (e) => { src.className = e.target.checked ? "pip" : "hidden"; });
  $("complexity").addEventListener("input", (e) => holistic && holistic.setOptions({ modelComplexity: Number(e.target.value) }));

  /* ---------- model ---------- */
  async function loadModel() {
    holistic = new Holistic({ locateFile: (f) => "vendor/holistic/" + f });
    holistic.setOptions({ modelComplexity: 1, smoothLandmarks: true, enableSegmentation: false, refineFaceLandmarks: true,
      minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
    holistic.onResults(onResults);
    await holistic.initialize();
    ready = true; status("Ready. Start the camera or open a video.");
  }

  function onResults(results) {
    lastResults = results;
    const w = results.image.width, h = results.image.height;
    if (view.width !== w || view.height !== h) { view.width = w; view.height = h; }
    const found = Stickframe.draw(ctx, results, opts, drawState, results.image);
    $("cBody").classList.toggle("on", found.pose);
    $("cHands").classList.toggle("on", found.leftHand || found.rightHand);
    $("cFace").classList.toggle("on", found.face);
    if (log.length < 54000) log.push(Stickframe.record(results, (performance.now() - logStart) / 1000));
    $("jsonBtn").disabled = false;
    frames++;
    const now = performance.now();
    if (now - fpsStamp > 1000) { $("cFps").textContent = Math.round((frames * 1000) / (now - fpsStamp)) + " fps"; frames = 0; fpsStamp = now; }
  }
  function redraw() { if (lastResults && (src.paused || !mode)) Stickframe.draw(ctx, lastResults, Object.assign({}, opts, { trails: 0 }), drawState, lastResults.image); }

  async function loop() {
    if (mode && ready && !busy && src.readyState >= 2 && !src.paused && !src.ended) {
      if (mode === "cam" || src.currentTime !== lastVideoTime) {
        lastVideoTime = src.currentTime; busy = true;
        try { await holistic.send({ image: src }); } catch (e) { status("Tracking error: " + e.message); }
        busy = false;
      }
    }
    if (mode === "file" && src.duration) $("prog").value = src.currentTime / src.duration;
    requestAnimationFrame(loop);
  }

  /* ---------- sources ---------- */
  function begin(kind) {
    mode = kind; $("empty").hidden = true; view.hidden = false; log = []; logStart = performance.now(); captions = [];
    ["playBtn", "recBtn", "snapBtn"].forEach((id) => { $(id).disabled = false; });
    $("convertBtn").disabled = kind !== "file"; $("prog").hidden = kind !== "file"; $("playBtn").textContent = "Pause";
  }
  function stopCamera() { if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null; } }

  $("camBtn").addEventListener("click", async () => {
    if (mode === "cam") { stopCamera(); src.srcObject = null; mode = null; $("camBtn").textContent = "Start camera"; return; }
    try {
      camStream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: $("mic").checked });
    } catch (e) {
      try { camStream = await navigator.mediaDevices.getUserMedia({ video: true }); }
      catch (e2) { status("Camera unavailable: " + e2.message + ". Open this page from http://localhost or https."); return; }
    }
    src.removeAttribute("src"); src.srcObject = camStream; src.muted = true; await src.play();
    $("mirror").checked = opts.mirror = true; $("camBtn").textContent = "Stop camera"; begin("cam"); status("Camera on.");
  });

  function openFile(file) {
    if (!file || !file.type.startsWith("video/")) { status("That file is not a video."); return; }
    stopCamera(); src.srcObject = null; $("camBtn").textContent = "Start camera";
    src.src = URL.createObjectURL(file); src.muted = false; src.loop = true; src.dataset.name = file.name.replace(/\.[^.]+$/, "");
    $("mirror").checked = opts.mirror = false;
    src.onloadeddata = () => { begin("file"); src.play(); status("Playing " + file.name); };
    src.onerror = () => status("This browser cannot play that video format. Convert it to MP4 (H.264) and try again.");
  }
  $("file").addEventListener("change", (e) => openFile(e.target.files[0]));
  ["dragenter", "dragover"].forEach((t) => stage.addEventListener(t, (e) => { e.preventDefault(); stage.classList.add("drop"); }));
  ["dragleave", "drop"].forEach((t) => stage.addEventListener(t, (e) => { e.preventDefault(); stage.classList.remove("drop"); }));
  stage.addEventListener("drop", (e) => openFile(e.dataTransfer.files[0]));

  $("playBtn").addEventListener("click", () => {
    if (src.paused) { src.play(); $("playBtn").textContent = "Pause"; } else { src.pause(); $("playBtn").textContent = "Play"; }
  });

  /* ---------- recording ---------- */
  function audioTracks() {
    if (mode === "cam") return camStream ? camStream.getAudioTracks() : [];
    const cap = src.captureStream ? src.captureStream() : src.mozCaptureStream ? src.mozCaptureStream() : null;
    return cap ? cap.getAudioTracks() : [];
  }
  function startRecording() {
    const stream = view.captureStream(30);
    audioTracks().forEach((t) => stream.addTrack(t));
    const type = ["video/mp4;codecs=avc1.640028,mp4a.40.2", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
    recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6_000_000 });
    chunks = []; recStart = performance.now();
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      const ext = type.startsWith("video/mp4") ? "mp4" : "webm";
      download(new Blob(chunks, { type }), `${src.dataset.name || "stickframe"}-skeleton-${stamp()}.${ext}`);
      status("Saved the recording to your downloads folder.");
    };
    recorder.start(500); $("recBtn").classList.add("on"); $("recBtn").textContent = "Stop and save"; status("Recording…");
  }
  function stopRecording() { if (recorder && recorder.state !== "inactive") recorder.stop(); recorder = null; $("recBtn").classList.remove("on"); $("recBtn").textContent = "Record"; }
  $("recBtn").addEventListener("click", () => (recorder ? stopRecording() : startRecording()));

  $("convertBtn").addEventListener("click", async () => {
    if (converting) return;
    converting = true; src.loop = false; src.pause(); src.currentTime = 0; log = []; logStart = performance.now();
    await new Promise((r) => { src.onseeked = r; });
    startRecording(); await src.play(); $("playBtn").textContent = "Pause"; status("Converting. Keep this tab in front until it finishes.");
    src.onended = () => { stopRecording(); converting = false; src.loop = true; src.onended = null; };
  });

  $("snapBtn").addEventListener("click", () => view.toBlob((b) => download(b, `stickframe-${stamp()}.png`), "image/png"));
  $("jsonBtn").addEventListener("click", () => download(new Blob([JSON.stringify({
    format: "x,y,z normalized 0-1; pose has 33 points with visibility; hands have 21 points", width: view.width, height: view.height, frames: log.length, records: log,
  })], { type: "application/json" }), `stickframe-keypoints-${stamp()}.json`));

  /* ---------- transcript ---------- */
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Speech) { $("stt").disabled = true; $("sttNote").textContent = "This browser has no built-in speech recognition. Use Chrome or Edge for live captions."; }
  $("stt").addEventListener("input", (e) => {
    if (!e.target.checked) { if (recog) { recog.onend = null; recog.stop(); recog = null; } return; }
    recog = new Speech(); recog.continuous = true; recog.interimResults = true; recog.lang = navigator.language || "en-US";
    recog.onresult = (ev) => {
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const text = ev.results[i][0].transcript.trim();
        if (ev.results[i].isFinal) { const t = (performance.now() - logStart) / 1000; captions.push({ start: Math.max(0, t - Math.max(1.5, text.split(" ").length * 0.4)), end: t, text }); $("srtBtn").disabled = false; }
        else interim += text + " ";
      }
      const last = captions.slice(-2).map((c) => c.text).join(" ");
      $("caption").innerHTML = ""; const b = document.createElement("b"); b.textContent = last + " "; $("caption").append(b, interim);
    };
    recog.onerror = (ev) => status("Transcript: " + ev.error);
    recog.onend = () => { if ($("stt").checked && recog) recog.start(); };
    recog.start();
  });
  const srtTime = (s) => { const ms = Math.floor((s % 1) * 1000), t = Math.floor(s); return [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60].map((n) => String(n).padStart(2, "0")).join(":") + "," + String(ms).padStart(3, "0"); };
  $("srtBtn").addEventListener("click", () => download(new Blob([captions.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join("\n")], { type: "text/plain" }), `stickframe-captions-${stamp()}.srt`));

  loadModel().catch((e) => status("Could not load the tracking model: " + e.message + ". Run `npm run vendor` and serve this folder over http."));
  requestAnimationFrame(loop);
})();
