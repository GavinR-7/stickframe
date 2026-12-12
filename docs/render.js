/* Stickframe renderer.
   Turns tracked body, hand and face points into (a) a line-and-dot skeleton at three levels of
   detail, or (b) a cartoon character wrapped around the same motion.
   Shared by the browser app and the command-line tool. No dependencies. */
(function (root) {
  "use strict";

  /* ------------------------------------------------------------------ skeleton tables */
  const BODY = {
    torso: [[11, 12], [11, 23], [12, 24], [23, 24]],
    armL: [[11, 13], [13, 15]], armR: [[12, 14], [14, 16]],
    legL: [[23, 25], [25, 27], [27, 29], [29, 31], [27, 31]],
    legR: [[24, 26], [26, 28], [28, 30], [30, 32], [28, 32]],
    stubL: [[15, 17], [15, 19], [15, 21], [17, 19]], stubR: [[16, 18], [16, 20], [16, 22], [18, 20]],
    head: [[0, 1], [1, 2], [2, 3], [3, 7], [0, 4], [4, 5], [5, 6], [6, 8], [9, 10]],
  };
  const HAND = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];
  const FINGERS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
  const BODY_DOTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
  const FACE_KEYS = [13, 14, 61, 291, 159, 145, 33, 133, 386, 374, 362, 263];
  /* Face outline, lips, eyes and brows as pairs of MediaPipe face-mesh indices (Apache-2.0), plus the iris rings. */
  const FACE_CONTOURS = [[61,146],[146,91],[91,181],[181,84],[84,17],[17,314],[314,405],[405,321],[321,375],[375,291],[61,185],[185,40],[40,39],[39,37],[37,0],[0,267],[267,269],[269,270],[270,409],[409,291],[78,95],[95,88],[88,178],[178,87],[87,14],[14,317],[317,402],[402,318],[318,324],[324,308],[78,191],[191,80],[80,81],[81,82],[82,13],[13,312],[312,311],[311,310],[310,415],[415,308],[263,249],[249,390],[390,373],[373,374],[374,380],[380,381],[381,382],[382,362],[263,466],[466,388],[388,387],[387,386],[386,385],[385,384],[384,398],[398,362],[276,283],[283,282],[282,295],[295,285],[300,293],[293,334],[334,296],[296,336],[33,7],[7,163],[163,144],[144,145],[145,153],[153,154],[154,155],[155,133],[33,246],[246,161],[161,160],[160,159],[159,158],[158,157],[157,173],[173,133],[46,53],[53,52],[52,65],[65,55],[70,63],[63,105],[105,66],[66,107],[10,338],[338,297],[297,332],[332,284],[284,251],[251,389],[389,356],[356,454],[454,323],[323,361],[361,288],[288,397],[397,365],[365,379],[379,378],[378,400],[400,377],[377,152],[152,148],[148,176],[176,149],[149,150],[150,136],[136,172],[172,58],[58,132],[132,93],[93,234],[234,127],[127,162],[162,21],[21,54],[54,103],[103,67],[67,109],[109,10]];
  const IRISES = [[[474,475],[475,476],[476,477],[477,474]], [[469,470],[470,471],[471,472],[472,469]]];

  const BONE_HUE = { torso: 0, armL: 40, armR: 90, legL: 150, legR: 210, stubL: 60, stubR: 110, handL: 280, handR: 320, head: 20, neck: 0 };
  const STYLES = {
    classic: { label: "Dots and lines", line: () => "#ffffff", dot: "#ffffff", glow: 0, face: "rgba(255,255,255,.75)" },
    neon: { label: "Neon", glow: 14, dot: "#ffffff", face: "#9af7ff",
      line: (g) => ({ torso: "#b6ff4a", armL: "#27e7ff", legL: "#27e7ff", stubL: "#27e7ff", handL: "#27e7ff",
        armR: "#ff4fd8", legR: "#ff4fd8", stubR: "#ff4fd8", handR: "#ff4fd8", head: "#ffe45c", neck: "#b6ff4a" }[g] || "#fff") },
    rainbow: { label: "Pose map", glow: 0, dot: "#ffffff", face: "#ffffff",
      line: (g, i, n) => `hsl(${Math.round((BONE_HUE[g] || 0) + (i / Math.max(1, n)) * 40)},100%,55%)` },
    ink: { label: "Ink on paper", line: () => "#111418", dot: "#111418", glow: 0, face: "rgba(17,20,24,.7)", paper: "#f4f1ea" },
  };
  const DETAILS = { rig: "Minimal rig", body: "Body and feet", full: "Full: hands and face" };

  const DEFAULTS = {
    style: "classic", detail: "full", character: "none", custom: null,
    background: "black", bgColor: "#101820", lineWidth: 4, dotSize: 5, minVisibility: 0.45,
    mirror: false, trails: 0, smoothing: 0, showSource: false,
  };

  /* ------------------------------------------------------------------ helpers */
  const vis = (p, min) => p && (p.visibility === undefined || p.visibility >= min);
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: ((a.z || 0) + (b.z || 0)) / 2, visibility: Math.min(a.visibility ?? 1, b.visibility ?? 1) });
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    if (f < 0) { r *= 1 + f; g *= 1 + f; b *= 1 + f; } else { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; }
    return `rgb(${r | 0},${g | 0},${b | 0})`;
  }

  function smooth(state, key, pts, amount) {
    if (!pts || !amount) { state[key] = pts ? pts.map((p) => ({ ...p })) : null; return pts; }
    const prev = state[key];
    if (!prev || prev.length !== pts.length) { state[key] = pts.map((p) => ({ ...p })); return pts; }
    const a = 1 - amount;
    const out = pts.map((p, i) => ({ x: prev[i].x + (p.x - prev[i].x) * a, y: prev[i].y + (p.y - prev[i].y) * a,
      z: (prev[i].z || 0) + ((p.z || 0) - (prev[i].z || 0)) * a, visibility: p.visibility }));
    state[key] = out; return out;
  }

  function backgroundColor(o, style) {
    if (o.character === "none" && style.paper && o.background === "black") return style.paper;
    return { white: "#ffffff", green: "#00b140", blue: "#0047bb", custom: o.bgColor, studio: "#1b2330", black: "#000000" }[o.background] || "#000000";
  }
  function paintBackground(ctx, w, h, o, style, source) {
    if (o.showSource && source) { ctx.drawImage(source, 0, 0, w, h); ctx.fillStyle = "rgba(0,0,0,.45)"; ctx.fillRect(0, 0, w, h); return; }
    if (o.background === "transparent") { ctx.clearRect(0, 0, w, h); return; }
    const color = backgroundColor(o, style);
    if (o.trails > 0 && o.character === "none") { ctx.globalAlpha = 1 - o.trails; ctx.fillStyle = color; ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1; return; }
    if (o.background === "studio") {
      const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, "#2a3446"); g.addColorStop(0.72, "#1b2330"); g.addColorStop(0.721, "#141a24"); g.addColorStop(1, "#0d1118");
      ctx.fillStyle = g;
    } else ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
  }

  /* Mouth and eye openness, from the full face mesh or from saved values. 0 = closed, 1 = wide. */
  function faceMetrics(results) {
    const f = results.faceLandmarks;
    if (f && f[13] && f[291]) {
      const mw = dist(f[61], f[291]) || 1e-6;
      return { has: true, mouth: clamp(dist(f[13], f[14]) / mw / 0.55, 0, 1), smile: clamp((mw / (dist(f[33], f[263]) || 1e-6) - 0.52) / 0.2, 0, 1),
        eyeL: clamp(dist(f[159], f[145]) / (dist(f[33], f[133]) || 1e-6) / 0.3, 0, 1), eyeR: clamp(dist(f[386], f[374]) / (dist(f[362], f[263]) || 1e-6) / 0.3, 0, 1) };
    }
    return { has: false, mouth: 0, smile: 0.3, eyeL: 1, eyeR: 1 };
  }

  /* ------------------------------------------------------------------ skeleton */
  function drawSkeleton(ctx, R, o, style, w, h) {
    const { pose, lh, rh } = R; const face = o.detail === "full" && style.face ? R.face : null;
    const unit = Math.min(w, h) / 720, lw = o.lineWidth * unit, min = o.minVisibility;
    const X = (p) => p.x * w, Y = (p) => p.y * h;
    ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.shadowBlur = style.glow ? style.glow * unit : 0;
    const seg = (a, b, color, width) => { ctx.strokeStyle = color; ctx.shadowColor = color; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(X(a), Y(a)); ctx.lineTo(X(b), Y(b)); ctx.stroke(); };
    const dot = (p, r, color) => { ctx.fillStyle = color; ctx.shadowColor = color; ctx.beginPath(); ctx.arc(X(p), Y(p), r, 0, Math.PI * 2); ctx.fill(); };
    const group = (name, pairs, pts, width) => pairs.forEach(([i, j], k) => { if (vis(pts[i], min) && vis(pts[j], min)) seg(pts[i], pts[j], style.line(name, k, pairs.length), width); });
    if (!pose) return;
    const ok = (i) => vis(pose[i], min);
    const sh = ok(11) && ok(12) ? mid(pose[11], pose[12]) : null;
    const hip = ok(23) && ok(24) ? mid(pose[23], pose[24]) : null;
    const ears = pose[7] && pose[8] ? mid(pose[7], pose[8]) : pose[0];

    if (o.detail === "rig") {
      /* The classic animation rig: head, neck, shoulders, elbows, wrists, hips, knees, ankles. */
      const big = Math.max(o.dotSize, 3) * unit * 1.5, thick = lw * 1.25;
      if (sh && ok(0)) seg(sh, ears, style.line("head", 0, 1), thick);
      if (sh) { seg(pose[11], sh, style.line("torso", 0, 4), thick); seg(pose[12], sh, style.line("torso", 1, 4), thick); }
      if (sh && hip) seg(sh, hip, style.line("torso", 2, 4), thick);
      if (hip) { seg(pose[23], hip, style.line("torso", 3, 4), thick); seg(pose[24], hip, style.line("torso", 3, 4), thick); }
      group("armL", BODY.armL, pose, thick); group("armR", BODY.armR, pose, thick);
      group("legL", [[23, 25], [25, 27]], pose, thick); group("legR", [[24, 26], [26, 28]], pose, thick);
      if (style.dot) {
        [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28].forEach((i) => ok(i) && dot(pose[i], big, style.dot));
        if (sh) dot(sh, big, style.dot); if (hip) dot(hip, big, style.dot); if (ok(0)) dot(ears, big * 1.25, style.dot);
      }
      return;
    }

    group("torso", BODY.torso, pose, lw);
    group("armL", BODY.armL, pose, lw); group("armR", BODY.armR, pose, lw);
    group("legL", BODY.legL, pose, lw); group("legR", BODY.legR, pose, lw);
    const hands = o.detail === "full";
    if (!hands || !lh) group("stubL", BODY.stubL, pose, lw * 0.7);
    if (!hands || !rh) group("stubR", BODY.stubR, pose, lw * 0.7);
    if (sh && hip) seg(sh, hip, style.line("torso", 0, 1), lw);
    if (sh && ears && ok(0)) seg(sh, ears, style.line("neck", 0, 1), lw);
    if (!face) {
      if (o.detail === "body" && ok(0)) {
        const r = Math.max(Math.hypot(X(pose[7]) - X(pose[8]), Y(pose[7]) - Y(pose[8])) * 0.72, 10 * unit);
        ctx.strokeStyle = style.line("head", 0, 1); ctx.shadowColor = ctx.strokeStyle; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(X(ears), Y(ears), r, 0, Math.PI * 2); ctx.stroke();
      } else group("head", BODY.head, pose, lw * 0.6);
    }
    if (hands && lh && ok(15)) seg(pose[15], lh[0], style.line("armL", 1, 2), lw);
    if (hands && rh && ok(16)) seg(pose[16], rh[0], style.line("armR", 1, 2), lw);
    if (style.dot) BODY_DOTS.forEach((i) => ok(i) && dot(pose[i], o.dotSize * unit, style.dot));
    const hand = (pts, name) => { if (!pts) return; HAND.forEach(([i, j], k) => seg(pts[i], pts[j], style.line(name, k, HAND.length), lw * 0.45)); if (style.dot) pts.forEach((p) => dot(p, o.dotSize * unit * 0.45, style.dot)); };
    if (hands) { hand(lh, "handL"); hand(rh, "handR"); }
    if (face) {
      ctx.shadowBlur = style.glow ? style.glow * unit * 0.5 : 0;
      FACE_CONTOURS.forEach(([i, j]) => { if (face[i] && face[j]) seg(face[i], face[j], style.face, Math.max(1, lw * 0.3)); });
      IRISES.forEach((pairs) => {
        if (!face[pairs[0][0]]) return; const ids = [...new Set(pairs.flat())];
        const c = ids.reduce((s, i) => ({ x: s.x + face[i].x / ids.length, y: s.y + face[i].y / ids.length }), { x: 0, y: 0 });
        dot(c, Math.max(1.5, o.dotSize * unit * 0.5), style.face);
      });
    }
  }

  /* ------------------------------------------------------------------ characters */
  const CHARACTERS = {
    none: { label: "None (skeleton)" },
    zombie: { label: "Zombie", kind: "humanoid", skin: "#8fb36a", top: "#5a4a6e", bottom: "#3a3f4b", shoe: "#2a2420", hair: "#2f3a24", hairStyle: "patchy", sleeves: "short", build: 1, head: 1.05, face: "zombie", outline: "#1c2414" },
    troll: { label: "Mountain troll", kind: "humanoid", skin: "#6f8fa8", top: null, bottom: "#6b4a2e", shoe: null, hair: "#2b3540", hairStyle: "none", sleeves: "none", build: 1.5, head: 1.25, face: "troll", accessory: "horns", belly: "#9db6c8", shorts: true, outline: "#1d2a35" },
    robot: { label: "Robot", kind: "robot", metal: "#aeb9c6", dark: "#4b5563", glow: "#38e8ff", accent: "#ff9f1c", outline: "#1b222c" },
    bones: { label: "Bones", kind: "bones", bone: "#f1ead6", dark: "#16130f", outline: "#16130f" },
    astronaut: { label: "Astronaut", kind: "humanoid", skin: "#eef1f5", top: "#eef1f5", bottom: "#eef1f5", shoe: "#8b95a3", hair: "#eef1f5", hairStyle: "none", sleeves: "long", build: 1.32, head: 1.3, face: "helmet", glove: "#8b95a3", accessory: "pack", chest: true, outline: "#232a35" },
    custom: { label: "Custom (build your own)", kind: "humanoid" },
  };
  const CUSTOM_DEFAULT = { skin: "#e8b08c", top: "#ff5a5a", bottom: "#27364d", shoe: "#f4f1ea", hair: "#3a2a1c", hairStyle: "short", sleeves: "short", build: 1, head: 1.1, face: "friendly", accessory: "none", shorts: false, outline: "#1b1b22" };

  function drawCharacter(ctx, R, o, w, h, state) {
    const cfg = o.character === "custom" ? Object.assign({ kind: "humanoid" }, CUSTOM_DEFAULT, o.custom || {}) : CHARACTERS[o.character];
    const pose = R.pose; if (!pose || !cfg) return;
    const min = Math.min(o.minVisibility, 0.3);
    const P = (i) => ({ x: pose[i].x * w, y: pose[i].y * h, z: pose[i].z || 0, v: pose[i].visibility ?? 1 });
    const ok = (i) => vis(pose[i], min);
    if (!(ok(11) && ok(12))) return;
    const sL = P(11), sR = P(12), neck = mid(sL, sR);
    const hipsSeen = ok(23) && ok(24);
    const hL = P(23), hR = P(24), hipC = mid(hL, hR);
    const shoulderW = dist(sL, sR);
    const u = Math.max(hipsSeen ? dist(neck, hipC) : 0, shoulderW * 1.25, 30);
    const B = cfg.build || 1, ol = Math.max(2, u * 0.022), OUT = cfg.outline || "#111";
    const eL = P(7), eR = P(8), nose = P(0);
    const headC = mid(eL, eR), headR = Math.max(dist(eL, eR) * 0.62, u * 0.2) * (cfg.head || 1);
    const backTurned = eL.x < eR.x - headR * 0.15;
    const roll = backTurned ? Math.atan2(eR.y - eL.y, eR.x - eL.x) : Math.atan2(eL.y - eR.y, eL.x - eR.x);
    const yaw = clamp((nose.x - headC.x) / (headR || 1), -1, 1);
    const fm = R.metrics; const t = (state.frame = (state.frame || 0) + 1);

    ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.shadowBlur = 0;
    /* Tapered limb with rounded ends: outline pass, then fill. */
    const capsule = (a, b, wa, wb, fill, outline = OUT) => {
      const ang = Math.atan2(b.y - a.y, b.x - a.x), nx = Math.sin(ang), ny = -Math.cos(ang);
      const path = (ea, eb) => { ctx.beginPath(); ctx.arc(a.x, a.y, ea, ang + Math.PI / 2, ang - Math.PI / 2); ctx.arc(b.x, b.y, eb, ang - Math.PI / 2, ang + Math.PI / 2); ctx.closePath(); };
      void nx; void ny;
      if (outline) { ctx.fillStyle = outline; path(wa / 2 + ol, wb / 2 + ol); ctx.fill(); }
      ctx.fillStyle = fill; path(wa / 2, wb / 2); ctx.fill();
    };
    const blob = (c, r, fill, outline = OUT) => { if (outline) { ctx.fillStyle = outline; ctx.beginPath(); ctx.arc(c.x, c.y, r + ol, 0, 7); ctx.fill(); } ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, 7); ctx.fill(); };
    const poly = (pts, fill, round, outline = OUT) => {
      const trace = () => { ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); };
      if (outline) { ctx.strokeStyle = outline; ctx.lineWidth = round + ol * 2; trace(); ctx.stroke(); }
      ctx.strokeStyle = fill; ctx.fillStyle = fill; ctx.lineWidth = round; trace(); ctx.stroke(); ctx.fill();
    };

    const sides = [
      { s: sL, e: P(13), wr: P(15), idx: P(19), hip: hL, k: P(25), an: P(27), heel: P(29), toe: P(31), hand: R.lh, ids: [13, 15, 25, 27, 31], sign: 1 },
      { s: sR, e: P(14), wr: P(16), idx: P(20), hip: hR, k: P(26), an: P(28), heel: P(30), toe: P(32), hand: R.rh, ids: [14, 16, 26, 28, 32], sign: -1 },
    ];
    sides.forEach((sd) => {
      sd.armOk = ok(sd.ids[0]); sd.foreOk = sd.armOk && ok(sd.ids[1]); sd.legOk = hipsSeen && ok(sd.ids[2]); sd.shinOk = sd.legOk && ok(sd.ids[3]);
      sd.palm = sd.hand ? mid({ x: sd.hand[0].x * w, y: sd.hand[0].y * h }, { x: sd.hand[9].x * w, y: sd.hand[9].y * h }) : lerp(sd.wr, sd.idx, 0.6);
      sd.depth = (sd.e.z + sd.wr.z) / 2 - neck.z;
    });

    /* ---------- part painters, per kind ---------- */
    const K = cfg.kind;
    const col = {
      upper: K === "robot" ? cfg.metal : K === "bones" ? cfg.bone : cfg.sleeves === "none" ? cfg.skin : cfg.top || cfg.skin,
      fore: K === "robot" ? cfg.metal : K === "bones" ? cfg.bone : cfg.sleeves === "long" ? cfg.top : cfg.skin,
      thigh: K === "robot" ? cfg.metal : K === "bones" ? cfg.bone : cfg.bottom || cfg.skin,
      shin: K === "robot" ? cfg.metal : K === "bones" ? cfg.bone : cfg.shorts ? cfg.skin : cfg.bottom || cfg.skin,
      hand: K === "robot" ? cfg.dark : K === "bones" ? cfg.bone : cfg.glove || cfg.skin,
      shoe: K === "robot" ? cfg.dark : K === "bones" ? cfg.bone : cfg.shoe || cfg.skin,
    };
    const thin = K === "bones" ? 0.32 : 1;
    const W = { upper: 0.21 * u * B * thin, fore: 0.16 * u * B * thin, wrist: 0.12 * u * B * thin, thigh: 0.27 * u * B * thin, knee: 0.2 * u * B * thin, ankle: 0.14 * u * B * thin };
    const joint = (c, r) => { if (K === "robot") { blob(c, r * 0.62, cfg.dark); blob(c, r * 0.22, cfg.accent, null); } else if (K === "bones") blob(c, r * 0.5, cfg.bone); };

    const drawLeg = (sd) => {
      if (!sd.legOk) return;
      capsule(sd.hip, sd.k, W.thigh, W.knee, col.thigh);
      if (sd.shinOk) {
        capsule(sd.k, sd.an, W.knee, W.ankle, col.shin);
        const toe = ok(sd.ids[4]) ? sd.toe : { x: sd.an.x + u * 0.16 * sd.sign, y: sd.an.y + u * 0.05 };
        const heel = ok(sd.ids[4]) ? sd.heel : sd.an;
        if (K === "bones") { capsule(sd.an, toe, W.ankle * 0.8, W.ankle * 0.5, col.shoe); }
        else capsule(lerp(heel, toe, -0.1), lerp(heel, toe, 1.1), W.ankle * 1.25, W.ankle * 1.05, col.shoe);
        joint(sd.an, W.ankle);
      }
      joint(sd.k, W.knee); joint(sd.hip, W.thigh * 0.8);
      if (cfg.shorts && K === "humanoid") capsule(sd.hip, lerp(sd.hip, sd.k, 0.55), W.thigh * 1.08, W.thigh * 1.0, cfg.bottom);
    };
    const drawArm = (sd) => {
      if (!sd.armOk) return;
      capsule(sd.s, sd.e, W.upper, W.fore, col.upper);
      if (cfg.sleeves === "short" && K === "humanoid") { capsule(sd.e, sd.wr, W.fore, W.wrist, cfg.skin); capsule(sd.s, lerp(sd.s, sd.e, 0.55), W.upper * 1.08, W.upper, cfg.top); }
      else if (sd.foreOk) capsule(sd.e, sd.wr, W.fore, W.wrist, col.fore);
      joint(sd.e, W.fore); joint(sd.s, W.upper);
      if (!sd.foreOk) return;
      const hr = 0.085 * u * Math.sqrt(B);
      if (sd.hand) {
        const H = sd.hand.map((p) => ({ x: p.x * w, y: p.y * h }));
        const fw = hr * (K === "bones" ? 0.3 : 0.55);
        FINGERS.forEach((f) => { for (let i = 0; i < 3; i++) capsule(H[f[i]], H[f[i + 1]], fw, fw * 0.85, col.hand); });
        if (K === "bones") HAND.filter(([i]) => i === 0).forEach(([i, j]) => capsule(H[i], H[j], fw, fw, col.hand));
        else poly([H[0], H[1], H[5], H[9], H[13], H[17]], col.hand, fw);
      } else blob(sd.palm, hr, col.hand);
    };

    const drawTorso = () => {
      const ex = (a, b, k) => ({ x: a.x + (a.x - b.x) * k, y: a.y + (a.y - b.y) * k });
      const hl = hipsSeen ? hL : { x: sL.x, y: sL.y + u }, hr2 = hipsSeen ? hR : { x: sR.x, y: sR.y + u };
      const A = ex(sL, sR, 0.08 * B), Bq = ex(sR, sL, 0.08 * B), C = ex(hr2, hl, 0.1 * B), D = ex(hl, hr2, 0.1 * B);
      if (cfg.accessory === "pack") { const m = mid(neck, mid(hl, hr2)); poly([ex(A, Bq, 0.22), ex(Bq, A, 0.22), ex(lerp(Bq, C, 0.75), lerp(A, D, 0.75), 0.2), ex(lerp(A, D, 0.75), lerp(Bq, C, 0.75), 0.2)], "#b8c0cc", u * 0.1); void m; }
      if (K === "bones") {
        const hc = mid(hl, hr2); capsule(neck, hc, u * 0.07, u * 0.07, cfg.bone);
        for (let i = 0; i < 5; i++) { const c = lerp(neck, hc, 0.12 + i * 0.13), half = shoulderW * (0.46 - i * 0.03); const ang = Math.atan2(sL.y - sR.y, sL.x - sR.x);
          ctx.strokeStyle = cfg.bone; ctx.lineWidth = u * 0.045; ctx.beginPath(); ctx.ellipse(c.x, c.y, Math.max(half, 4), u * 0.07, ang, 0.15, Math.PI - 0.15); ctx.stroke(); }
        capsule(sL, sR, u * 0.06, u * 0.06, cfg.bone); poly([hl, hr2, lerp(hc, neck, -0.12)], cfg.bone, u * 0.08); return;
      }
      if (K === "robot") {
        poly([A, Bq, C, D], cfg.metal, u * 0.1);
        const c = lerp(neck, mid(hl, hr2), 0.38), on = Math.floor(t / 12) % 3;
        blob(c, u * 0.13, cfg.dark); [-1, 0, 1].forEach((k, i) => blob({ x: c.x + k * u * 0.07, y: c.y }, u * 0.022, i === on ? cfg.glow : "#26303c", null));
        capsule(lerp(D, C, 0.1), lerp(D, C, 0.9), u * 0.08, u * 0.08, cfg.dark); return;
      }
      const upper = cfg.top || cfg.skin;
      poly([A, Bq, C, D], upper, u * 0.14);
      if (cfg.belly) { const c = lerp(neck, mid(hl, hr2), 0.55); ctx.fillStyle = cfg.belly; ctx.beginPath(); ctx.ellipse(c.x, c.y, shoulderW * 0.33 * B, u * 0.3, 0, 0, 7); ctx.fill(); }
      if (cfg.bottom) { const m1 = lerp(A, D, 0.8), m2 = lerp(Bq, C, 0.8); poly([m1, m2, ex(C, D, 0.02), ex(D, C, 0.02)], cfg.bottom, u * 0.14); }
      if (cfg.face === "zombie") { ctx.strokeStyle = shade(cfg.top, -0.45); ctx.lineWidth = u * 0.02; const a = lerp(A, D, 0.45), b = lerp(Bq, C, 0.6);
        ctx.beginPath(); ctx.moveTo(lerp(a, b, 0.2).x, lerp(a, b, 0.2).y); ctx.lineTo(lerp(a, b, 0.42).x, lerp(a, b, 0.42).y - u * 0.06); ctx.lineTo(lerp(a, b, 0.6).x, lerp(a, b, 0.6).y + u * 0.03); ctx.stroke();
        blob(lerp(lerp(A, Bq, 0.3), lerp(D, C, 0.3), 0.3), u * 0.05, cfg.skin, null); }
      if (cfg.chest) { const c = lerp(neck, mid(hl, hr2), 0.36); poly([{ x: c.x - u * 0.16, y: c.y - u * 0.08 }, { x: c.x + u * 0.16, y: c.y - u * 0.08 }, { x: c.x + u * 0.16, y: c.y + u * 0.08 }, { x: c.x - u * 0.16, y: c.y + u * 0.08 }], "#cfd6df", u * 0.03);
        ["#ff5a5a", "#38e8ff", "#b6ff4a"].forEach((cc, i) => blob({ x: c.x - u * 0.09 + i * u * 0.09, y: c.y }, u * 0.028, cc, null)); }
      capsule(neck, lerp(neck, headC, 0.6), u * 0.15 * B, u * 0.13 * B, cfg.sleeves === "long" && cfg.face === "helmet" ? cfg.top : cfg.skin);
    };

    const drawHead = () => {
      ctx.save(); ctx.translate(headC.x, headC.y); ctx.rotate(roll);
      const r = headR, fx = backTurned ? 0 : yaw * r * 0.3;
      const eyeOpen = (v) => (v < 0.35 ? 0.12 : 1);
      const oval = (cx, cy, rx, ry, fill, outline = OUT) => { if (outline) { ctx.fillStyle = outline; ctx.beginPath(); ctx.ellipse(cx, cy, rx + ol, ry + ol, 0, 0, 7); ctx.fill(); } ctx.fillStyle = fill; ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, 7); ctx.fill(); };
      const rrect = (x, y, ww, hh, rad, fill, outline = OUT) => { const p = () => { ctx.beginPath(); ctx.roundRect(x, y, ww, hh, rad); }; if (outline) { ctx.fillStyle = outline; ctx.beginPath(); ctx.roundRect(x - ol, y - ol, ww + ol * 2, hh + ol * 2, rad + ol); ctx.fill(); } ctx.fillStyle = fill; p(); ctx.fill(); };
      const mouthH = r * (0.05 + fm.mouth * 0.34);

      if (K === "bones") {
        oval(0, -r * 0.12, r, r * 1.02, cfg.bone); rrect(-r * 0.55, r * 0.45 + fm.mouth * r * 0.2, r * 1.1, r * 0.42, r * 0.16, cfg.bone);
        if (!backTurned) {
          oval(fx - r * 0.4, -r * 0.12, r * 0.26, r * 0.3 * eyeOpen(fm.eyeR), cfg.dark, null); oval(fx + r * 0.4, -r * 0.12, r * 0.26, r * 0.3 * eyeOpen(fm.eyeL), cfg.dark, null);
          ctx.fillStyle = cfg.dark; ctx.beginPath(); ctx.moveTo(fx, r * 0.18); ctx.lineTo(fx - r * 0.1, r * 0.4); ctx.lineTo(fx + r * 0.1, r * 0.4); ctx.fill();
          ctx.fillRect(-r * 0.5, r * 0.56, r, Math.max(2, fm.mouth * r * 0.22)); ctx.strokeStyle = cfg.dark; ctx.lineWidth = Math.max(1.5, r * 0.035);
          for (let i = -3; i <= 3; i++) { ctx.beginPath(); ctx.moveTo(fx * 0.5 + i * r * 0.14, r * 0.47); ctx.lineTo(fx * 0.5 + i * r * 0.14, r * 0.86 + fm.mouth * r * 0.2); ctx.stroke(); }
        }
      } else if (K === "robot") {
        ctx.strokeStyle = OUT; ctx.lineWidth = r * 0.09; ctx.beginPath(); ctx.moveTo(0, -r * 1.05); ctx.lineTo(0, -r * 1.5); ctx.stroke(); blob({ x: 0, y: -r * 1.55 }, r * 0.12, Math.floor(t / 15) % 2 ? cfg.accent : cfg.glow);
        rrect(-r * 1.05, -r * 1.05, r * 2.1, r * 2.0, r * 0.3, cfg.metal); rrect(-r * 1.2, -r * 0.3, r * 0.2, r * 0.6, r * 0.08, cfg.dark); rrect(r * 1.0, -r * 0.3, r * 0.2, r * 0.6, r * 0.08, cfg.dark);
        if (!backTurned) {
          rrect(fx - r * 0.82, -r * 0.6, r * 1.64, r * 0.62, r * 0.22, "#10151c", null);
          ctx.shadowColor = cfg.glow; ctx.shadowBlur = r * 0.35;
          oval(fx - r * 0.4, -r * 0.29, r * 0.2, r * 0.2 * eyeOpen(fm.eyeR), cfg.glow, null); oval(fx + r * 0.4, -r * 0.29, r * 0.2, r * 0.2 * eyeOpen(fm.eyeL), cfg.glow, null);
          for (let i = -3; i <= 3; i++) { const bh = r * (0.05 + fm.mouth * 0.3 * (1 - Math.abs(i) / 5) + (fm.mouth > 0.15 ? 0.04 * Math.sin(t * 0.9 + i) : 0)); ctx.fillStyle = cfg.accent; ctx.fillRect(fx * 0.6 + i * r * 0.17 - r * 0.055, r * 0.5 - bh, r * 0.11, bh * 2); }
          ctx.shadowBlur = 0;
        } else { rrect(-r * 0.6, -r * 0.5, r * 1.2, r * 0.9, r * 0.1, cfg.dark, null); }
      } else if (cfg.face === "helmet") {
        oval(0, -r * 0.05, r * 1.12, r * 1.12, "#f6f8fb");
        if (!backTurned) { oval(fx * 0.8, -r * 0.02, r * 0.82, r * 0.7, "#1b2a44", OUT); ctx.fillStyle = "rgba(120,200,255,.35)"; ctx.beginPath(); ctx.ellipse(fx * 0.8 - r * 0.3, -r * 0.25, r * 0.28, r * 0.14, -0.5, 0, 7); ctx.fill();
          ctx.fillStyle = "rgba(255,255,255,.85)"; ctx.beginPath(); ctx.ellipse(fx * 0.8 + r * 0.38, -r * 0.3, r * 0.09, r * 0.05, -0.5, 0, 7); ctx.fill();
          if (fm.has) { ctx.strokeStyle = "rgba(255,255,255,.5)"; ctx.lineWidth = r * 0.05; ctx.beginPath(); ctx.arc(fx * 0.8, r * 0.18, r * 0.2, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke(); if (fm.mouth > 0.2) oval(fx * 0.8, r * 0.3, r * 0.12, mouthH * 0.6, "rgba(255,255,255,.4)", null); } }
        ctx.strokeStyle = "#c7ced8"; ctx.lineWidth = r * 0.12; ctx.beginPath(); ctx.arc(0, -r * 0.05, r * 1.12, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke();
      } else {
        const skin = cfg.skin, hair = cfg.hair || "#333";
        if (cfg.accessory === "horns") { [-1, 1].forEach((s) => { ctx.fillStyle = OUT; ctx.beginPath(); ctx.moveTo(s * r * 0.5, -r * 0.75); ctx.quadraticCurveTo(s * r * 1.25, -r * 1.2, s * r * 1.05, -r * 1.85); ctx.quadraticCurveTo(s * r * 0.75, -r * 1.2, s * r * 0.18, -r * 0.9); ctx.fill();
          ctx.fillStyle = "#e9dfc6"; ctx.beginPath(); ctx.moveTo(s * r * 0.52, -r * 0.8); ctx.quadraticCurveTo(s * r * 1.15, -r * 1.2, s * r * 1.02, -r * 1.72); ctx.quadraticCurveTo(s * r * 0.76, -r * 1.2, s * r * 0.26, -r * 0.92); ctx.fill(); }); }
        if (cfg.face === "troll" || cfg.accessory === "ears") [-1, 1].forEach((s) => oval(s * r * 1.0, -r * 0.05, r * 0.22, r * 0.3, skin));
        if (cfg.hairStyle === "long") rrect(-r * 1.1, -r * 0.9, r * 2.2, r * 2.3, r * 0.6, hair);
        oval(0, 0, r, r * 1.12, skin);
        if (cfg.hairStyle === "short" || cfg.hairStyle === "long") { ctx.fillStyle = hair; ctx.beginPath(); ctx.ellipse(0, -r * 0.28, r * 1.04, r * 0.92, 0, Math.PI, 0); ctx.quadraticCurveTo(r * 0.3, -r * 0.62 + (backTurned ? r * 1.1 : 0), 0, -r * 0.5 + (backTurned ? r * 1.2 : 0)); ctx.quadraticCurveTo(-r * 0.5, -r * 0.6 + (backTurned ? r * 1.1 : 0), -r * 1.04, -r * 0.28); ctx.fill(); }
        if (cfg.hairStyle === "spiky") { ctx.fillStyle = hair; ctx.beginPath(); ctx.moveTo(-r * 1.02, -r * 0.3); for (let i = 0; i <= 6; i++) { ctx.lineTo(-r * 0.9 + i * r * 0.3 - r * 0.1, -r * (1.45 + (i % 2) * 0.2)); ctx.lineTo(-r * 0.9 + i * r * 0.3 + r * 0.1, -r * 0.85); } ctx.lineTo(r * 1.02, -r * 0.3); ctx.quadraticCurveTo(0, -r * 0.95, -r * 1.02, -r * 0.3); ctx.fill(); }
        if (cfg.hairStyle === "curly") { ctx.fillStyle = hair; for (let i = 0; i < 9; i++) { const a = Math.PI + (i / 8) * Math.PI; ctx.beginPath(); ctx.arc(Math.cos(a) * r * 0.85, -r * 0.3 + Math.sin(a) * r * 0.75, r * 0.36, 0, 7); ctx.fill(); } }
        if (cfg.hairStyle === "patchy") { ctx.fillStyle = hair; [[-0.5, -0.95, 0.3], [0.1, -1.05, 0.26], [0.6, -0.85, 0.22]].forEach(([x, y, s]) => { ctx.beginPath(); ctx.ellipse(x * r, y * r, s * r, s * r * 0.6, x, 0, 7); ctx.fill(); }); }
        if (cfg.accessory === "hat") { rrect(-r * 1.25, -r * 0.78, r * 2.5, r * 0.2, r * 0.1, "#2b2f3a"); rrect(-r * 0.78, -r * 1.55, r * 1.56, r * 0.85, r * 0.16, "#2b2f3a"); ctx.fillStyle = "#ff5a5a"; ctx.fillRect(-r * 0.78, -r * 0.95, r * 1.56, r * 0.14); }
        if (cfg.accessory === "antenna") { ctx.strokeStyle = OUT; ctx.lineWidth = r * 0.08; ctx.beginPath(); ctx.moveTo(0, -r * 1.1); ctx.lineTo(0, -r * 1.6); ctx.stroke(); blob({ x: 0, y: -r * 1.65 }, r * 0.13, "#38e8ff"); }
        if (!backTurned) {
          const ey = -r * 0.12, ex = r * 0.38;
          if (cfg.face === "zombie") {
            oval(fx - ex, ey, r * 0.3, r * 0.3, "#3d4a2c", null); oval(fx + ex, ey, r * 0.26, r * 0.26, "#3d4a2c", null);
            oval(fx - ex, ey, r * 0.22, r * 0.22 * eyeOpen(fm.eyeR), "#f3f0d8", null); oval(fx + ex, ey, r * 0.15, r * 0.15 * eyeOpen(fm.eyeL), "#f3f0d8", null);
            oval(fx - ex + r * 0.04, ey, r * 0.06, r * 0.06 * eyeOpen(fm.eyeR), "#111", null); oval(fx + ex - r * 0.03, ey + r * 0.02, r * 0.05, r * 0.05 * eyeOpen(fm.eyeL), "#111", null);
            oval(fx, r * 0.5, r * 0.36, mouthH + r * 0.03, "#2a1418", null);
            ctx.fillStyle = "#f3f0d8"; [-0.22, -0.05, 0.14].forEach((k) => ctx.fillRect(fx + k * r, r * 0.5 - mouthH - r * 0.01, r * 0.1, r * 0.1));
            ctx.strokeStyle = "#3d4a2c"; ctx.lineWidth = r * 0.04; ctx.beginPath(); ctx.moveTo(fx + r * 0.5, -r * 0.7); ctx.lineTo(fx + r * 0.3, -r * 0.45); ctx.lineTo(fx + r * 0.55, -r * 0.4); ctx.stroke();
          } else if (cfg.face === "troll") {
            ctx.fillStyle = shade(skin, -0.3); ctx.beginPath(); ctx.ellipse(fx, -r * 0.3, r * 0.85, r * 0.2, 0, Math.PI, 0); ctx.fill();
            oval(fx - ex, ey, r * 0.15, r * 0.13 * eyeOpen(fm.eyeR), "#ffe45c", null); oval(fx + ex, ey, r * 0.15, r * 0.13 * eyeOpen(fm.eyeL), "#ffe45c", null);
            oval(fx - ex, ey, r * 0.05, r * 0.09 * eyeOpen(fm.eyeR), "#111", null); oval(fx + ex, ey, r * 0.05, r * 0.09 * eyeOpen(fm.eyeL), "#111", null);
            oval(fx, r * 0.18, r * 0.24, r * 0.2, shade(skin, -0.18), null);
            oval(fx, r * 0.62, r * 0.5, mouthH + r * 0.04, "#2a1418", null);
            ctx.fillStyle = "#f4ecd6"; [-1, 1].forEach((s) => { ctx.beginPath(); ctx.moveTo(fx + s * r * 0.4, r * 0.66); ctx.lineTo(fx + s * r * 0.34, r * 0.28); ctx.lineTo(fx + s * r * 0.22, r * 0.66); ctx.fill(); });
          } else {
            oval(fx - ex, ey, r * 0.17, r * 0.2 * eyeOpen(fm.eyeR), "#ffffff", null); oval(fx + ex, ey, r * 0.17, r * 0.2 * eyeOpen(fm.eyeL), "#ffffff", null);
            oval(fx - ex + yaw * r * 0.05, ey, r * 0.08, r * 0.1 * eyeOpen(fm.eyeR), "#1b1b22", null); oval(fx + ex + yaw * r * 0.05, ey, r * 0.08, r * 0.1 * eyeOpen(fm.eyeL), "#1b1b22", null);
            ctx.strokeStyle = shade(hair, -0.1); ctx.lineWidth = r * 0.07; [-1, 1].forEach((s) => { ctx.beginPath(); ctx.moveTo(fx + s * (ex - r * 0.18), ey - r * 0.32); ctx.lineTo(fx + s * (ex + r * 0.18), ey - r * 0.36); ctx.stroke(); });
            if (fm.mouth > 0.18) oval(fx, r * 0.52, r * (0.2 + fm.smile * 0.12), mouthH, "#5a1f2a", null);
            else { ctx.strokeStyle = "#5a1f2a"; ctx.lineWidth = r * 0.07; ctx.beginPath(); ctx.arc(fx, r * 0.3, r * 0.34, (0.3 - fm.smile * 0.15) * Math.PI, (0.7 + fm.smile * 0.15) * Math.PI); ctx.stroke(); }
          }
        }
      }
      ctx.restore();
    };

    /* ---------- paint in depth order ---------- */
    const legs = sides.slice().sort((a, b) => (b.k.z + b.an.z) - (a.k.z + a.an.z));
    const behind = sides.filter((s) => s.depth > 0.18), front = sides.filter((s) => s.depth <= 0.18).sort((a, b) => b.depth - a.depth);
    behind.forEach(drawArm); legs.forEach(drawLeg); drawTorso(); drawHead(); front.forEach(drawArm);
  }

  /* ------------------------------------------------------------------ entry points */
  function draw(ctx, results, options, state, source) {
    const o = Object.assign({}, DEFAULTS, options || {});
    const style = STYLES[o.style] || STYLES.classic;
    const w = ctx.canvas.width, h = ctx.canvas.height; state = state || {};
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (o.mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
    paintBackground(ctx, w, h, o, style, source);
    const wantHands = o.character !== "none" || o.detail === "full";
    const R = {
      pose: smooth(state, "pose", results.poseLandmarks, o.smoothing),
      lh: wantHands ? smooth(state, "lh", results.leftHandLandmarks, o.smoothing) : null,
      rh: wantHands ? smooth(state, "rh", results.rightHandLandmarks, o.smoothing) : null,
      face: results.faceLandmarks || null,
      metrics: results.faceMetrics ? Object.assign({ has: true }, results.faceMetrics) : faceMetrics(results),
    };
    if (o.character && o.character !== "none") drawCharacter(ctx, R, o, w, h, state); else drawSkeleton(ctx, R, o, style, w, h);
    ctx.restore();
    return { pose: !!R.pose, leftHand: !!results.leftHandLandmarks, rightHand: !!results.rightHandLandmarks, face: !!(results.faceLandmarks || results.faceMetrics) };
  }

  /* Face points worth saving: the outline, lips, eyes, brows and irises (about 130 of 478). */
  let faceIds = null;
  function getFaceIds() {
    if (faceIds) return faceIds;
    const s = new Set(FACE_KEYS);
    [FACE_CONTOURS, ...IRISES].forEach((pairs) => pairs.forEach(([i, j]) => { s.add(i); s.add(j); }));
    faceIds = [...s].sort((a, b) => a - b); return faceIds;
  }

  /* One frame as plain numbers, for export. */
  function record(results, t) {
    const r = (pts, withVis) => pts ? pts.map((p) => withVis
      ? [+p.x.toFixed(4), +p.y.toFixed(4), +(p.z || 0).toFixed(4), +(p.visibility ?? 1).toFixed(2)]
      : [+p.x.toFixed(4), +p.y.toFixed(4), +(p.z || 0).toFixed(4)]) : null;
    const f = results.faceLandmarks, m = faceMetrics(results);
    return { t: +t.toFixed(3), pose: r(results.poseLandmarks, true), leftHand: r(results.leftHandLandmarks), rightHand: r(results.rightHandLandmarks),
      face: f ? getFaceIds().flatMap((i) => (f[i] ? [+f[i].x.toFixed(4), +f[i].y.toFixed(4)] : [0, 0])) : null,
      expr: f ? [+m.mouth.toFixed(2), +m.smile.toFixed(2), +m.eyeL.toFixed(2), +m.eyeR.toFixed(2)] : null };
  }

  /* The reverse: a saved frame back into the shape draw() expects. */
  function fromRecord(rec, ids) {
    const p = (pts, withVis) => pts ? pts.map((a) => ({ x: a[0], y: a[1], z: a[2], visibility: withVis ? a[3] : 1 })) : null;
    let face = null;
    if (rec.face && ids) { face = []; ids.forEach((id, k) => { face[id] = { x: rec.face[k * 2], y: rec.face[k * 2 + 1] }; }); }
    return { poseLandmarks: p(rec.pose, true), leftHandLandmarks: p(rec.leftHand), rightHandLandmarks: p(rec.rightHand), faceLandmarks: face,
      faceMetrics: rec.expr ? { mouth: rec.expr[0], smile: rec.expr[1], eyeL: rec.expr[2], eyeR: rec.expr[3] } : null };
  }

  root.Stickframe = { draw, record, fromRecord, getFaceIds, STYLES, DETAILS, CHARACTERS, CUSTOM_DEFAULT, DEFAULTS, FORMAT: "stickframe-motion/1" };
})(typeof window !== "undefined" ? window : globalThis);
