/* Stickframe renderer: turns MediaPipe Holistic results into a line-and-dot figure.
   Shared by the browser app and the command-line tool. No dependencies. */
(function (root) {
  "use strict";

  const BODY = {
    torso: [[11, 12], [11, 23], [12, 24], [23, 24]],
    armL: [[11, 13], [13, 15]],
    armR: [[12, 14], [14, 16]],
    legL: [[23, 25], [25, 27], [27, 29], [29, 31], [27, 31]],
    legR: [[24, 26], [26, 28], [28, 30], [30, 32], [28, 32]],
    stubL: [[15, 17], [15, 19], [15, 21], [17, 19]],
    stubR: [[16, 18], [16, 20], [16, 22], [18, 20]],
    head: [[0, 1], [1, 2], [2, 3], [3, 7], [0, 4], [4, 5], [5, 6], [6, 8], [9, 10]],
  };
  const HAND = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];
  const BODY_DOTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];

  const STYLES = {
    classic: { label: "Dots and lines", line: () => "#ffffff", dot: "#ffffff", glow: 0, face: "rgba(255,255,255,.75)" },
    neon: {
      label: "Neon", glow: 14, dot: "#ffffff", face: "#9af7ff",
      line: (g) => ({ torso: "#b6ff4a", armL: "#27e7ff", legL: "#27e7ff", stubL: "#27e7ff", handL: "#27e7ff",
        armR: "#ff4fd8", legR: "#ff4fd8", stubR: "#ff4fd8", handR: "#ff4fd8", head: "#ffe45c", neck: "#b6ff4a" }[g] || "#fff"),
    },
    rainbow: {
      label: "Pose map", glow: 0, dot: "#ffffff", face: "#ffffff", perBone: true,
      line: (g, i, n) => `hsl(${Math.round((BONE_HUE[g] || 0) + (i / Math.max(1, n)) * 40)},100%,55%)`,
    },
    stick: { label: "Stick figure", line: () => "#ffffff", dot: null, glow: 0, face: null, thick: 2.4, headCircle: true },
    ink: { label: "Ink on paper", line: () => "#111418", dot: "#111418", glow: 0, face: "rgba(17,20,24,.7)", paper: "#f4f1ea" },
  };
  const BONE_HUE = { torso: 0, armL: 40, armR: 90, legL: 150, legR: 210, stubL: 60, stubR: 110, handL: 280, handR: 320, head: 20, neck: 0 };

  const DEFAULTS = {
    style: "classic", background: "black", bgColor: "#000000", hands: true, face: true, lineWidth: 4, dotSize: 5,
    minVisibility: 0.45, mirror: false, trails: 0, smoothing: 0, showSource: false,
  };

  function vis(p, min) { return p && (p.visibility === undefined || p.visibility >= min); }
  function mid(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: ((a.z || 0) + (b.z || 0)) / 2, visibility: Math.min(a.visibility ?? 1, b.visibility ?? 1) }; }

  /* Exponential smoothing on top of the model's own filter. alpha 0 = off, 0.9 = heavy. */
  function smooth(state, key, pts, amount) {
    if (!pts || !amount) { state[key] = pts ? pts.map((p) => ({ ...p })) : null; return pts; }
    const prev = state[key];
    if (!prev || prev.length !== pts.length) { state[key] = pts.map((p) => ({ ...p })); return pts; }
    const a = 1 - amount;
    const out = pts.map((p, i) => ({ x: prev[i].x + (p.x - prev[i].x) * a, y: prev[i].y + (p.y - prev[i].y) * a,
      z: (prev[i].z || 0) + ((p.z || 0) - (prev[i].z || 0)) * a, visibility: p.visibility }));
    state[key] = out;
    return out;
  }

  function paintBackground(ctx, w, h, o, style, source) {
    if (o.showSource && source) {
      ctx.globalAlpha = 1; ctx.drawImage(source, 0, 0, w, h);
      ctx.fillStyle = "rgba(0,0,0,.45)"; ctx.fillRect(0, 0, w, h); return;
    }
    const color = style.paper && o.background === "black" ? style.paper
      : o.background === "white" ? "#ffffff" : o.background === "green" ? "#00b140"
      : o.background === "blue" ? "#0047bb" : o.background === "custom" ? o.bgColor : "#000000";
    if (o.background === "transparent") { ctx.clearRect(0, 0, w, h); return; }
    if (o.trails > 0) { ctx.globalAlpha = 1 - o.trails; ctx.fillStyle = color; ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1; }
    else { ctx.fillStyle = color; ctx.fillRect(0, 0, w, h); }
  }

  function draw(ctx, results, options, state, source) {
    const o = Object.assign({}, DEFAULTS, options || {});
    const style = STYLES[o.style] || STYLES.classic;
    const w = ctx.canvas.width, h = ctx.canvas.height;
    const unit = Math.min(w, h) / 720;
    state = state || {};

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (o.mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
    paintBackground(ctx, w, h, o, style, source);

    let pose = smooth(state, "pose", results.poseLandmarks, o.smoothing);
    const lh = o.hands ? smooth(state, "lh", results.leftHandLandmarks, o.smoothing) : null;
    const rh = o.hands ? smooth(state, "rh", results.rightHandLandmarks, o.smoothing) : null;
    const face = o.face && style.face ? results.faceLandmarks : null;

    const X = (p) => p.x * w, Y = (p) => p.y * h;
    const lw = o.lineWidth * unit * (style.thick || 1);
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.shadowBlur = style.glow ? style.glow * unit : 0;

    const seg = (a, b, color, width) => {
      ctx.strokeStyle = color; ctx.shadowColor = color; ctx.lineWidth = width;
      ctx.beginPath(); ctx.moveTo(X(a), Y(a)); ctx.lineTo(X(b), Y(b)); ctx.stroke();
    };
    const dot = (p, r, color) => {
      ctx.fillStyle = color; ctx.shadowColor = color;
      ctx.beginPath(); ctx.arc(X(p), Y(p), r, 0, Math.PI * 2); ctx.fill();
    };
    const group = (name, pairs, pts, width) => {
      pairs.forEach(([i, j], k) => {
        if (vis(pts[i], o.minVisibility) && vis(pts[j], o.minVisibility)) seg(pts[i], pts[j], style.line(name, k, pairs.length), width);
      });
    };

    if (pose) {
      group("torso", BODY.torso, pose, lw);
      group("armL", BODY.armL, pose, lw); group("armR", BODY.armR, pose, lw);
      group("legL", BODY.legL, pose, lw); group("legR", BODY.legR, pose, lw);
      if (!lh) group("stubL", BODY.stubL, pose, lw * 0.7);
      if (!rh) group("stubR", BODY.stubR, pose, lw * 0.7);

      const sh = vis(pose[11], o.minVisibility) && vis(pose[12], o.minVisibility) ? mid(pose[11], pose[12]) : null;
      const hip = vis(pose[23], o.minVisibility) && vis(pose[24], o.minVisibility) ? mid(pose[23], pose[24]) : null;
      if (sh && hip) seg(sh, hip, style.line("torso", 0, 1), lw);
      const ears = pose[7] && pose[8] ? mid(pose[7], pose[8]) : pose[0];
      if (sh && ears && vis(pose[0], o.minVisibility)) seg(sh, ears, style.line("neck", 0, 1), lw);

      if (style.headCircle && vis(pose[0], o.minVisibility)) {
        const r = Math.max(Math.hypot(X(pose[7]) - X(pose[8]), Y(pose[7]) - Y(pose[8])) * 0.72, 10 * unit);
        ctx.strokeStyle = style.line("head", 0, 1); ctx.shadowColor = ctx.strokeStyle; ctx.lineWidth = lw;
        ctx.beginPath(); ctx.arc(X(ears), Y(ears), r, 0, Math.PI * 2); ctx.stroke();
      } else if (!face) {
        group("head", BODY.head, pose, lw * 0.6);
      }

      if (lh && vis(pose[15], o.minVisibility)) seg(pose[15], lh[0], style.line("armL", 1, 2), lw);
      if (rh && vis(pose[16], o.minVisibility)) seg(pose[16], rh[0], style.line("armR", 1, 2), lw);
      if (style.dot) BODY_DOTS.forEach((i) => { if (vis(pose[i], o.minVisibility)) dot(pose[i], o.dotSize * unit, style.dot); });
    }

    const hand = (pts, name) => {
      if (!pts) return;
      if (style.headCircle) { seg(pts[0], pts[9], style.line(name, 0, 1), lw); seg(pts[9], pts[12], style.line(name, 0, 1), lw * 0.8); return; }
      HAND.forEach(([i, j], k) => seg(pts[i], pts[j], style.line(name, k, HAND.length), lw * 0.45));
      if (style.dot) pts.forEach((p) => dot(p, o.dotSize * unit * 0.45, style.dot));
    };
    hand(lh, "handL"); hand(rh, "handR");

    if (face) {
      const sets = [root.FACEMESH_FACE_OVAL, root.FACEMESH_LIPS, root.FACEMESH_LEFT_EYE, root.FACEMESH_RIGHT_EYE,
        root.FACEMESH_LEFT_EYEBROW, root.FACEMESH_RIGHT_EYEBROW].filter(Boolean);
      ctx.shadowBlur = style.glow ? style.glow * unit * 0.5 : 0;
      sets.forEach((pairs) => pairs.forEach(([i, j]) => { if (face[i] && face[j]) seg(face[i], face[j], style.face, Math.max(1, lw * 0.3)); }));
      [root.FACEMESH_LEFT_IRIS, root.FACEMESH_RIGHT_IRIS].forEach((pairs) => {
        if (!pairs || !face[pairs[0][0]]) return;
        const ids = [...new Set(pairs.flat())]; const c = ids.reduce((s, i) => ({ x: s.x + face[i].x / ids.length, y: s.y + face[i].y / ids.length }), { x: 0, y: 0 });
        dot(c, Math.max(1.5, o.dotSize * unit * 0.5), style.face);
      });
    }
    ctx.restore();
    return { pose: !!pose, leftHand: !!lh, rightHand: !!rh, face: !!results.faceLandmarks };
  }

  /* Compact keypoint record for export: rounded, pixel-free, model-agnostic names. */
  function record(results, t) {
    const r = (pts, withVis) => pts ? pts.map((p) => withVis
      ? [+p.x.toFixed(4), +p.y.toFixed(4), +(p.z || 0).toFixed(4), +(p.visibility ?? 1).toFixed(2)]
      : [+p.x.toFixed(4), +p.y.toFixed(4), +(p.z || 0).toFixed(4)]) : null;
    return { t: +t.toFixed(3), pose: r(results.poseLandmarks, true), leftHand: r(results.leftHandLandmarks), rightHand: r(results.rightHandLandmarks) };
  }

  root.Stickframe = { draw, record, STYLES, DEFAULTS };
})(typeof window !== "undefined" ? window : globalThis);
