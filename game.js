import * as THREE from "three";
import { cliffEdge, isWet, roadBend, roadSlope, roadTangent, roadX, roadY, routeLength, seededRandom, wetPatches, worldX } from "./route.js";
import { clock, createPetals, createSky, sunDirection } from "./surfaces.js";
import { createMirror } from "./mirror.js";
import { addCones, addLandscape, addRoad, addSignals, addTraffic, ground } from "./world.js";
import { createRider } from "./rider.js";
import { createRideSpray } from "./spray.js";
import { createSound } from "./sound.js";

const $ = (id) => document.getElementById(id);
const game = $("game");
const ui = Object.fromEntries(
  ["hud", "pause", "mute", "time", "gap", "speed", "score", "combo", "signals", "trick", "trickName", "trickPoints", "cue", "cover", "kicker", "title", "lead",
    "results", "start", "restart", "controls", "failure", "mapEdge", "mapRoad", "mapYou", "mapRival", "touch"].map((id) => [id, $(id)]),
);
const clamp = THREE.MathUtils.clamp, mix = THREE.MathUtils.lerp;
const smooth = (value, target, rate, delta) => mix(value, target, 1 - Math.exp(-rate * delta));
const rivalName = "Kai";

function formatTime(seconds) {
  const tenths = Math.floor((seconds % 60) * 10);
  return Math.floor(seconds / 60) + ":" + String(Math.floor(tenths / 10)).padStart(2, "0") + "." + (tenths % 10);
}
const store = {
  get best() { try { return Number(localStorage.getItem("switchback-best")) || 0; } catch { return 0; } },
  set best(value) { try { localStorage.setItem("switchback-best", String(value)); } catch { /* private window */ } },
};

function drawMap() {
  const points = [];
  for (let d = 0; d <= routeLength; d += 20) points.push([roadX(d) * .32 + 24, 146 - d / routeLength * 140]);
  for (const line of [ui.mapEdge, ui.mapRoad]) line.setAttribute("points", points.map((p) => p.map((n) => n.toFixed(1)).join()).join(" "));
}
function moveDot(dot, d) {
  dot.setAttribute("cx", (roadX(d) * .32 + 24).toFixed(1));
  dot.setAttribute("cy", (146 - clamp(d / routeLength, 0, 1) * 140).toFixed(1));
}

function speedLines() {
  const surface = new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, uniforms: { clock, power: { value: 0 }, aspect: { value: 1 } },
    vertexShader: "varying vec2 at; void main() { at = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: `uniform float clock, power, aspect; varying vec2 at;
      float hash(float n) { return fract(sin(n * 91.7) * 4375.5); }
      void main() {
        vec2 p = (at - vec2(0.0, .08)) * vec2(aspect, 1.0);
        float a = atan(p.y, p.x) * 26.0, r = length(p), cell = floor(a), beat = floor(clock * 14.0);
        float on = step(.80, hash(cell + beat * 7.0));
        float thin = smoothstep(.5, .1, abs(fract(a) - .5) * (1.0 + 3.0 * hash(cell)));
        float start = .92 + hash(cell * 3.0 + beat) * .5;
        gl_FragColor = vec4(1.0, 1.0, 1.0, on * thin * smoothstep(start, start + .7, r) * power);
      }`,
  });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), surface);
  plate.frustumCulled = false;
  plate.renderOrder = 999;
  return plate;
}

function launch() {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  } catch {
    ui.cover.hidden = true;
    ui.failure.hidden = false;
    return;
  }
  game.prepend(renderer.domElement);
  const sharpest = Math.min(window.devicePixelRatio || 1, 1.6);
  let sharpness = Math.min(sharpest, 1.25);
  renderer.setPixelRatio(sharpness);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2("#9ed6f6", .00082);
  scene.add(new THREE.HemisphereLight("#a9d0ff", "#5f86a8", 1.75));
  const sun = new THREE.DirectionalLight("#fff3da", 2.45);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -42, right: 42, top: 42, bottom: -42, near: 1, far: 190 });
  sun.shadow.bias = -.0006;
  sun.shadow.normalBias = .035;
  sun.shadow.radius = 2.4;
  scene.add(sun, sun.target);

  const sky = createSky(renderer, seededRandom(5150));
  scene.add(sky);
  const mirror = createMirror(renderer, scene);
  const { swallow, thin } = addLandscape(scene);
  const { road, flooded } = addRoad(scene, mirror);
  const { gates, amber, reached, missed } = addSignals(scene);
  const cones = addCones(scene);
  const traffic = addTraffic(scene);
  const spray = createRideSpray(scene, seededRandom(62782));
  const lines = speedLines();
  const petals = createPetals(seededRandom(99));
  scene.add(lines, petals);
  const player = createRider(scene, { coat: "#2f8f86", trim: "#f6e6c3", pants: "#39426b", shoe: "#e8503a", skin: "#f0b48f", hair: "#4a2b2a", helmet: "#f6e2b4", iris: "#2f8f86", deck: "#f08a24", wheel: "#e8344a", pack: "#e0a74e", scarf: "#ff8a2b" });
  const rival = createRider(scene, { coat: "#7a5bd0", trim: "#ffffff", pants: "#2a2f45", shoe: "#ffffff", skin: "#c98862", hair: "#e9e6f2", helmet: "#2b2f52", iris: "#7a5bd0", deck: "#38b6e8", wheel: "#ffd23f", pack: "", scarf: "#e8344a" });
  mirror.hide(road, flooded, lines, petals, ...swallow);

  const camera = new THREE.PerspectiveCamera(64, 1, .15, 2600);
  const aim = new THREE.Vector3(), wanted = new THREE.Vector3(), wantedAim = new THREE.Vector3();
  const point = new THREE.Vector3(), normal = new THREE.Vector3(), forward = new THREE.Vector3(), across = new THREE.Vector3();
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  const sound = createSound();
  const keys = new Set();
  const keyMap = { ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right", ArrowUp: "tuck", KeyW: "tuck", ArrowDown: "brake", KeyS: "brake", Space: "slide" };

  let mode = "intro", snap = true, glide = 0, introTime = 0, shake = 0, roll = 0, stateTime = 0, hudAt = -1, trickUntil = 0;
  let s, foe;
  function fresh() {
    s = { distance: 4, lateral: -1.4, sideSpeed: 0, speed: 5.6, elapsed: 0, steer: 0, tuck: 0, jump: 0, lift: 0, jumpQueued: false, gate: 0, signals: 0, score: 0,
      combo: 1, comboUntil: 0, tricks: 0, falls: 0, slide: 0, air: 0, sprayAt: 0, drop: null, ahead: false, safeUntil: 0 };
    foe = { distance: 13, lateral: 1.3, speed: 7, jump: 0, lift: 0, steer: 0, finished: 0 };
    gates.forEach(({ target, flags }) => { for (const m of [target, ...flags]) m.material = amber; target.visible = true; });
    cones.forEach((row) => { row.done = false; row.cones.forEach((cone) => { cone.position.copy(cone.home3); cone.rotation.set(0, 0, 0); cone.spin = null; }); });
    traffic.forEach((car) => { car.passed = false; });
    spray.reset(); player.reset(); rival.reset();
    snap = true; hudAt = -1; trickUntil = 0; roll = 0; stateTime = 0;
    ui.trick.hidden = true;
  }
  fresh();

  function resize() {
    const width = game.clientWidth, height = Math.max(1, game.clientHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    mirror.resize(width * renderer.getPixelRatio(), height * renderer.getPixelRatio());
    spray.resize(height * renderer.getPixelRatio());
    petals.material.uniforms.tall.value = height * renderer.getPixelRatio();
    lines.material.uniforms.aspect.value = camera.aspect;
  }
  window.addEventListener("resize", resize);
  resize();
  drawMap();

  function setCover(visible) {
    ui.cover.hidden = !visible;
    ui.hud.hidden = visible;
    ui.touch.hidden = visible;
  }
  function begin() {
    const flyIn = mode === "intro";
    fresh();
    // From the title, the camera glides in behind the rider.
    if (flyIn) { snap = false; glide = 1; }
    keys.clear();
    mode = "ride";
    setCover(false);
    ui.start.blur();
    sound.start();
  }
  function card(kicker, title, lead, start, results = "") {
    ui.kicker.textContent = kicker; ui.title.textContent = title; ui.lead.textContent = lead; ui.start.textContent = start;
    ui.results.replaceChildren(...(results || []).map(([value, label]) => {
      const box = document.createElement("div"), big = document.createElement("b"), small = document.createElement("span");
      big.textContent = value; small.textContent = label;
      box.append(big, small);
      return box;
    }));
    ui.results.hidden = !results;
    ui.controls.hidden = Boolean(results);
    setCover(true);
    ui.start.focus({ preventScroll: true });
  }
  function pause() {
    if (mode !== "ride") return;
    mode = "pause";
    keys.clear();
    sound.hush();
    ui.restart.hidden = false;
    card("Cinder Bay", "Ride paused", "Resume this run or restart from the top.", "Resume ride");
  }
  function go() {
    if (mode !== "pause") { begin(); return; }
    mode = "ride";
    keys.clear();
    setCover(false);
    ui.start.blur();
    sound.start();
  }
  function finish() {
    mode = "finished";
    stateTime = 0;
    s.jump = s.lift = s.slide = 0;
    keys.clear();
    ui.cue.hidden = ui.trick.hidden = true;
    sound.hush();
    const won = !foe.finished;
    const best = store.best, record = !best || s.elapsed < best;
    if (record) store.best = s.elapsed;
    const bonus = Math.max(0, Math.round((80 - s.elapsed) * 60)) + (won ? 1000 : 0);
    s.score += bonus;
    if (won) sound.chime(3, 7, 10, 15); else sound.chime(3, 0);
    ui.restart.hidden = true;
    ui.cover.classList.add("finish");
    card("Cinder Bay", won ? "You beat " + rivalName + "!" : rivalName + " wins this one", won ? "" : "Tuck on the straights and slide through the bends to close the gap.", "Ride again", [
      [formatTime(s.elapsed), record ? "new best time" : "best " + formatTime(best)],
      [s.score.toLocaleString("en-IN"), "points, " + bonus.toLocaleString("en-IN") + " at the finish"],
      [s.signals + " / " + gates.length, "signals"],
      [String(s.tricks), "tricks"],
    ]);
  }

  ui.start.addEventListener("click", go);
  ui.restart.addEventListener("click", begin);
  ui.pause.addEventListener("click", pause);
  const mute = () => { const off = sound.toggle(); ui.mute.setAttribute("aria-pressed", String(off)); ui.mute.textContent = off ? "Sound off" : "Sound on"; ui.mute.blur(); };
  ui.mute.addEventListener("click", mute);
  window.addEventListener("blur", () => keys.clear());
  document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
  window.addEventListener("keyup", (event) => { if (event.code in keyMap) keys.delete(keyMap[event.code]); });
  window.addEventListener("keydown", (event) => {
    if (event.code === "Escape") {
      if (mode === "pause") go(); else pause();
    } else if (event.code === "KeyR" && mode !== "intro" && !event.repeat) begin();
    else if (event.code === "KeyM" && !event.repeat) mute();
    else if (event.code === "KeyJ" && mode === "ride" && !event.repeat) s.jumpQueued = true;
    else if (event.code in keyMap && mode === "ride") {
      event.preventDefault();
      keys.add(keyMap[event.code]);
    }
  });
  for (const button of ui.touch.querySelectorAll("button")) {
    const act = button.dataset.act;
    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      if (act === "jump") s.jumpQueued = true; else keys.add(act);
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) button.addEventListener(type, () => keys.delete(act));
    button.addEventListener("contextmenu", (event) => event.preventDefault());
  }

  function award(name, points, note = 5) {
    s.combo = s.elapsed < s.comboUntil ? Math.min(5, s.combo + 1) : 1;
    s.comboUntil = s.elapsed + 4.2;
    s.score += points * s.combo;
    s.tricks++;
    announce(name, "+" + points + (s.combo > 1 ? " ×" + s.combo : ""), s.combo > 1);
    sound.chime(note + s.combo * 2, note + 7 + s.combo * 2);
  }
  function announce(name, points = "", hot = false) {
    ui.trickName.textContent = name;
    ui.trickPoints.textContent = points;
    ui.trick.classList.toggle("hot", hot);
    ui.trick.hidden = false;
    ui.trick.style.animation = "none";
    void ui.trick.offsetWidth;
    ui.trick.style.animation = "";
    trickUntil = s.elapsed + 1.3;
    hudAt = -1;
  }
  function splash(count, wet, power, d = s.distance, lateral = s.lateral, y = roadY(d), speed = s.speed) {
    const t = roadTangent(d), k = Math.sqrt(1 + t * t);
    spray.burst(worldX(d, lateral), y + .03, -d + .15, count, wet, power, [t / k * speed * .72, 0, -speed * .72 / k]);
  }

  function crash(kind) {
    s.falls++;
    s.combo = 1; s.comboUntil = 0; s.slide = 0; s.air = 0;
    shake = .5;
    sound.thump(1.3);
    s.drop = { kind, checkpoint: s.distance, y: roadY(s.distance) + s.jump, age: 0, side: kind === "cliff" ? Math.max(4.3, s.sideSpeed) : -2.4, lift: kind === "cliff" ? s.lift : 3.1, forward: s.speed * (kind === "cliff" ? 1 : .35), landed: null };
    s.jump = s.lift = 0;
    s.jumpQueued = false;
    announce(kind === "cliff" ? "Off the ridge" : "Wipeout");
    splash(24, false, 1.4);
  }
  function updateDrop(delta) {
    const f = s.drop;
    f.age += delta;
    s.distance = Math.min(routeLength - .01, s.distance + f.forward * delta);
    s.lateral = Math.max(-9, s.lateral + f.side * delta);
    f.side *= Math.exp(-(f.landed !== null ? 5 : .4) * delta);
    f.forward *= Math.exp(-(f.landed !== null ? 3.6 : 1.4) * delta);
    s.speed = f.forward;
    const surface = Math.max(ground(s.distance, s.lateral), Math.abs(s.lateral) < 4.1 ? roadY(s.distance) : -999) + .06;
    if (f.landed !== null) f.y = smooth(f.y, surface, 13, delta);
    else {
      f.lift -= 10.4 * delta;
      f.y += f.lift * delta;
      if (f.age > .18 && f.y <= surface) { f.y = surface; f.landed = f.age; splash(30, false, 1.5, s.distance, s.lateral, surface); sound.thump(1); }
    }
    if ((f.landed !== null && f.age - f.landed > .7) || f.age > 2.6) {
      s.distance = f.checkpoint;
      s.lateral = -1.4; s.sideSpeed = s.steer = s.tuck = 0; s.speed = 7;
      s.drop = null; s.safeUntil = s.elapsed + 2;
      snap = true;
      player.reset();
    }
  }

  function updateRival(delta) {
    if (foe.finished) { foe.speed = smooth(foe.speed, 0, 1.2, delta); foe.distance += foe.speed * delta; return; }
    const gap = foe.distance - s.distance;
    // Kai keeps the race close without ever teleporting.
    const pace = 24.1 + Math.sin(foe.distance / 90) * 1.3 - clamp(gap / 12, -4, 4.5);
    foe.speed = smooth(foe.speed, pace, .55, delta);
    foe.distance += foe.speed * delta;
    const line = -1.55 + 1.15 * Math.sin(foe.distance / 38);
    const before = foe.lateral;
    foe.lateral = smooth(foe.lateral, line, 1.6, delta);
    if (delta) foe.steer = smooth(foe.steer, clamp((foe.lateral - before) / delta * .5 + roadBend(foe.distance) * 38, -1, 1), 5, delta);
    if (foe.jump === 0 && foe.lift === 0 && cones.some((row) => row.distance - foe.distance > 0 && row.distance - foe.distance < foe.speed * .4)) foe.lift = 4.4;
    if (foe.jump > 0 || foe.lift > 0) {
      foe.lift -= 10.5 * delta;
      foe.jump = Math.max(0, foe.jump + foe.lift * delta);
      if (foe.jump === 0) foe.lift = 0;
    }
    if (foe.jump === 0 && isWet(foe.distance, foe.lateral) && Math.random() < delta * 30) splash(5, true, .95, foe.distance, foe.lateral, roadY(foe.distance), foe.speed);
    if (foe.distance >= routeLength) foe.finished = s.elapsed;
  }

  function updateRide(delta) {
    s.elapsed += delta;
    updateRival(delta);
    if (s.drop) { updateDrop(delta); sound.ride(0, false, false, false); updateHud(); return; }

    const command = Number(keys.has("right")) - Number(keys.has("left"));
    const grounded = s.jump === 0 && s.lift === 0;
    const sliding = keys.has("slide") && grounded;
    s.steer = smooth(s.steer, command, sliding ? 6.8 : 7.4, delta);
    s.tuck = smooth(s.tuck, Number(keys.has("tuck") && !sliding), 4.5, delta);
    // Bends push the board outward. Sliding digs in and cancels most of it.
    const drift = -roadBend(s.distance) * s.speed * s.speed * (sliding ? .06 : .30);
    s.sideSpeed = smooth(s.sideSpeed, s.steer * (sliding ? 7.6 : 5.6 - s.tuck * 1.3) + drift, sliding ? 4.8 : 6.4, delta);
    s.lateral += s.sideSpeed * delta;
    if (s.lateral < -4.0) {
      s.lateral = -4.0;
      s.speed = Math.max(5, s.speed - 7 * delta);
      s.sideSpeed *= .6;
    }

    const wet = isWet(s.distance, s.lateral);
    if (s.jumpQueued && grounded) { s.lift = 4.5; sound.thump(.5); if (wet) splash(26, true, 1.2); }
    s.jumpQueued = false;
    if (s.jump > 0 || s.lift > 0) {
      s.air += delta;
      s.lift -= 10.5 * delta;
      s.jump = Math.max(0, s.jump + s.lift * delta);
      if (s.jump === 0) {
        s.lift = 0; s.air = 0;
        shake = Math.max(shake, .12);
        sound.thump(.8, wet);
        splash(wet ? 60 : 10, wet, wet ? 1.7 : 1.1);
      }
    }
    if (s.lateral > cliffEdge && s.jump < .4) { crash("cliff"); updateHud(); return; }

    let push = 1.15 - roadSlope(s.distance) * 9 + s.tuck * 2.1 - s.speed * .092 - Math.abs(s.steer) * .35;
    if (s.speed < 11) push += 2.2;
    if (sliding) push -= 1.9;
    if (keys.has("brake")) push -= 7.5;
    s.speed = clamp(s.speed + push * delta, 5, 27.5);
    const before = s.distance;
    s.distance = Math.min(routeLength, s.distance + s.speed * delta);

    if (sliding && Math.abs(s.steer) > .45 && s.speed > 10) s.slide += delta;
    else if (s.slide > 0) {
      if (s.slide > .45) award(s.slide > 1.4 ? "Long slide" : "Slide", Math.round(s.slide * 14) * 10, 3);
      s.slide = 0;
    }

    if (s.elapsed >= s.sprayAt && s.jump === 0 && (wet || sliding || Math.abs(s.lateral) > 3.86)) {
      splash(wet ? (sliding ? 16 : 9) : sliding ? 4 : 2, wet, wet ? .55 + s.speed / 24 + (sliding ? .35 : 0) : .7);
      s.sprayAt = s.elapsed + .026;
    }

    const gate = gates[s.gate];
    if (gate && s.distance >= gate.distance) {
      const hit = Math.abs(s.lateral - gate.side * 1.95) <= 1.15;
      for (const flag of gate.flags) flag.material = hit ? reached : missed;
      gate.target.visible = !hit;
      gate.target.material = missed;
      if (hit) { s.signals++; award("Signal", 250, 8); } else announce("Signal missed");
      s.gate++;
    }
    for (const row of cones) {
      if (row.done || s.distance < row.distance) continue;
      row.done = true;
      if (before > row.distance + 1 || Math.abs(s.lateral - row.lateral) > 1.75) continue;
      if (s.jump > .3) award("Over the cones", 240);
      else {
        s.speed *= .68; shake = .3; sound.thump(1); s.combo = 1; s.comboUntil = 0;
        announce("Cones!");
        for (const cone of row.cones) if (Math.abs(cone.home - s.lateral) < .75) cone.spin = [(cone.home - s.lateral) * 5, 3.5 + Math.random() * 2, -s.speed * .9, Math.random() * 9];
      }
    }
    for (const car of traffic) {
      const reach = Math.abs(car.at - s.distance), side = Math.abs(s.lateral - car.lateral);
      if (reach < 2.3 && side < 1.12 && s.jump < 1.5 && s.elapsed > s.safeUntil) { crash("car"); return; }
      if (!car.passed && s.distance > car.meet) {
        car.passed = true;
        if (side < 2.05) award("Close call", 300, 6);
      }
    }
    const ahead = s.distance > foe.distance + 1;
    if (ahead && !s.ahead && s.elapsed > 3) award("Past " + rivalName, 250, 6);
    if (ahead !== s.ahead && Math.abs(s.distance - foe.distance) > 1) s.ahead = ahead;

    sound.ride(s.speed, s.jump === 0, wet, sliding);
    updateHud();
    if (s.distance >= routeLength) finish();
  }

  function updateHud() {
    if (trickUntil && s.elapsed > trickUntil) { ui.trick.hidden = true; trickUntil = 0; }
    if (s.elapsed < hudAt) return;
    hudAt = s.elapsed + .08;
    ui.time.textContent = formatTime(s.elapsed);
    ui.speed.textContent = String(Math.round(s.speed * 3.6));
    ui.score.textContent = s.score.toLocaleString("en-IN");
    const hot = s.combo > 1 && s.elapsed < s.comboUntil;
    ui.combo.hidden = !hot;
    if (hot) ui.combo.textContent = "×" + s.combo;
    ui.signals.textContent = s.signals + " / " + gates.length + " signals";
    const gap = Math.round(foe.distance - s.distance);
    ui.gap.textContent = foe.finished ? rivalName + " has finished" : gap === 0 ? rivalName + " alongside" : rivalName + " " + Math.abs(gap) + " m " + (gap > 0 ? "ahead" : "behind");
    moveDot(ui.mapYou, s.distance);
    moveDot(ui.mapRival, foe.distance);
    const next = gates[s.gate];
    const row = cones.find((r) => !r.done && r.distance - s.distance < 55 && r.distance > s.distance && Math.abs(r.lateral - s.lateral) < 2.2);
    const message = s.drop ? "" : s.lateral > 3.7 ? "Cliff edge" : row ? "Cones · jump" : next && next.distance - s.distance < 75 ? "Signal · " + (next.side < 0 ? "left" : "right") : "";
    ui.cue.hidden = !message;
    if (message && message !== ui.cue.textContent) ui.cue.textContent = message;
  }

  const poseAt = (d, lateral, jump) => ({ x: worldX(d, lateral), y: roadY(d) + .015 + jump, z: -d, pitch: Math.atan(roadSlope(d)) });
  function render(delta) {
    const time = clock.value;
    const { distance: d, lateral, speed } = s;
    const t = roadTangent(d), yaw = -Math.atan(t);
    const idle = mode === "intro";
    const done = mode === "finished";
    const wet = isWet(d, lateral);
    const place = poseAt(d, lateral, s.jump);
    if (s.drop) place.y = s.drop.y;
    player.pose({
      ...place, yaw: yaw - clamp(s.sideSpeed / Math.max(8, speed), -.5, .5) * .8, bank: s.drop ? Math.min(1.2, s.drop.age * 1.6) : 0,
      steer: clamp(s.steer + roadBend(d) * speed * .8, -1.2, 1.2), tuck: s.tuck, slide: keys.has("slide") && s.jump === 0 ? 1 : 0, air: s.jump > .02 ? 1 : 0,
      cheer: done && !foe.finished ? 1 : 0, push: !done && !s.drop && !idle && speed < 10.5 && s.jump === 0 ? 1 : 0, speed: idle ? 3 : speed, time, delta, turn: done ? Math.min(1, stateTime * 1.4) * Math.PI * .93 : 0,
      tumble: s.drop ? Math.min(1.1, s.drop.age * 1.9) : 0,
    });
    rival.pose({ ...poseAt(foe.distance, foe.lateral, foe.jump), yaw: -Math.atan(roadTangent(foe.distance)), steer: foe.steer, tuck: .35, air: foe.jump > .02 ? 1 : 0, speed: foe.speed, time: time + 1.7, delta });
    for (const car of traffic) car.place(d);
    for (const row of cones) for (const cone of row.cones) cone.visible = row.distance > d - 15 && row.distance < d + 210;
    for (const gate of gates) gate.target.parent.visible = gate.distance > d - 15 && gate.distance < d + 260;
    rival.rig.visible = Math.abs(foe.distance - d) < 160;
    for (const gate of gates) {
      if (gate.target.visible) { gate.target.rotation.y = time * 2.2; gate.target.position.y = 1.15 + Math.sin(time * 3) * .06; }
      gate.flags.forEach((flag, i) => { flag.rotation.y = Math.sin(time * 6 + i) * .28; });
    }
    if (delta) for (const row of cones) for (const cone of row.cones) {
      if (!cone.spin) continue;
      cone.spin[1] -= 11 * delta;
      cone.position.x += cone.spin[0] * delta; cone.position.y += cone.spin[1] * delta; cone.position.z += cone.spin[2] * delta;
      cone.rotation.x += cone.spin[3] * delta; cone.rotation.z += 6 * delta;
      if (cone.position.y < roadY(-cone.position.z) - 6) cone.spin = null;
    }

    // Camera: low and close, swinging and rolling with the turn.
    const x = place.x, y = s.drop ? Math.max(place.y, ground(d, lateral)) : roadY(d) + s.jump * .55;
    const k = Math.sqrt(1 + t * t);
    forward.set(t / k, 0, -1 / k);
    across.set(1 / k, 0, t / k);
    if (idle) {
      // Pullback: open close on the rider, then arc back until the whole bay is in view.
      introTime += delta;
      const p = calm.matches ? 1 : THREE.MathUtils.smootherstep(introTime, .5, 9.5);
      const angle = mix(.55, -2.88, p) + Math.sin(time * .13) * .05 * p, reach = mix(1.75, 7.6, p), side = camera.aspect > 1 ? 1 : 0;
      wanted.set(x, y + mix(1.32, 3.1, p), -d).addScaledVector(forward, reach * Math.cos(angle)).addScaledVector(across, reach * Math.sin(angle));
      wanted.y = Math.max(wanted.y, ground(-wanted.z, (wanted.x - roadX(-wanted.z)) / Math.sqrt(1 + roadTangent(-wanted.z) ** 2)) + 1);
      // Keep the rider on the right of the frame, clear of the title.
      wantedAim.set(x, y + mix(1.24, 1.55, p), -d);
      point.subVectors(wantedAim, wanted).cross(camera.up.set(0, 1, 0)).normalize();
      wantedAim.addScaledVector(point, -side * mix(.52, 2.5, p));
      snap = true;
    } else if (done) {
      const pull = calm.matches ? 0 : THREE.MathUtils.smootherstep(stateTime, 3, 13);
      wanted.set(x, y + 1.0, -d).addScaledVector(forward, -mix(3.3, 10, pull)).addScaledVector(across, mix(.9, -2.4, pull));
      wanted.y += pull * 2.6;
      wantedAim.set(x, y + mix(1.1, 1.9, pull), -d).addScaledVector(across, camera.aspect > 1 ? mix(-1.0, -2.6, pull) : 0);
    } else {
      const back = 3.75 + speed * .022;
      wanted.set(x, 0, -d).addScaledVector(forward, -back).addScaledVector(across, -s.steer * .55);
      const under = d - back;
      wanted.y = Math.max(roadY(under) + 1.42, s.drop ? ground(under, lateral) + 1.4 : -999) + (y - roadY(d)) * .8 + .1 * s.tuck * -1;
      const far = d + 9 + speed * .28;
      wantedAim.set(mix(x + forward.x * 10, worldX(far, lateral * .3), .55), mix(y, roadY(far), .45) + 1.22, -mix(d + 10, far, .55));
    }
    if (snap) { camera.position.copy(wanted); aim.copy(wantedAim); snap = false; }
    // Follow the travel exactly and only smooth the swing, so the rider never slips away at speed.
    const travel = mode === "ride" && !s.drop ? speed * delta : 0;
    camera.position.addScaledVector(forward, travel); camera.position.y += travel * roadSlope(d);
    aim.addScaledVector(forward, travel); aim.y += travel * roadSlope(d);
    glide = Math.max(0, glide - delta * .7);
    camera.position.lerp(wanted, 1 - Math.exp(-(done ? 2.4 : mix(8.5, 2.2, glide)) * delta));
    aim.lerp(wantedAim, 1 - Math.exp(-(done ? 3 : mix(6.5, 2.6, glide)) * delta));
    shake = Math.max(0, shake - delta * 1.1);
    const lean = calm.matches || idle || done ? 0 : s.steer * (.12 + (keys.has("slide") ? .07 : 0)) + roadBend(d) * speed * .55;
    roll = smooth(roll, lean, 4.2, delta);
    camera.up.set(Math.sin(roll) * across.x, Math.cos(roll), Math.sin(roll) * across.z);
    camera.lookAt(aim);
    if (!calm.matches && shake > 0) {
      camera.position.x += Math.sin(time * 71) * shake * .12;
      camera.position.y += Math.sin(time * 83) * shake * .12;
    }
    const wide = idle ? mix(36, 56, clamp((introTime - .5) / 9, 0, 1)) : done ? 46 : calm.matches ? 66 : 62 + speed * .68 + s.tuck * 2;
    const portrait = camera.aspect < 1 ? 10 : 0;
    const fov = smooth(camera.fov, wide + portrait, 4, delta);
    if (Math.abs(camera.fov - fov) > .01) { camera.fov = fov; camera.updateProjectionMatrix(); }
    lines.material.uniforms.power.value = calm.matches || mode !== "ride" ? 0 : clamp((speed - 20) / 9, 0, 1) * .5;
    lines.visible = lines.material.uniforms.power.value > 0;
    sky.position.copy(camera.position);

    // Shadows cover a square ahead of the rider, stepped so edges do not crawl.
    point.set(x, y, -d).addScaledVector(forward, 24);
    point.set(Math.round(point.x * 2) / 2, Math.round(point.y * 2) / 2, Math.round(point.z * 2) / 2);
    sun.target.position.copy(point);
    sun.position.copy(point).addScaledVector(sunDirection, 95);

    mirror.rider.set(x, place.y, -d);
    mirror.wake.set(wet && s.jump === 0 && !s.drop && !done ? clamp(speed / 16, .2, 1) : 0, forward.x, forward.z);
    renderer.info.reset();
    thin(camera.position);
    const flooding = wetPatches.some((p) => p.at + p.length / 2 > d - 8 && p.at - p.length / 2 < d + 190);
    if (flooding) {
      const slope = (roadY(d + 16) - roadY(d - 4)) / 20;
      normal.set(-t * slope / (k * k), 1, slope / (k * k)).normalize();
      point.set(worldX(d, lateral), roadY(d) + .012, -d);
      mirror.render(camera, point, normal);
    }
    renderer.render(scene, camera);
  }

  // Lower the resolution on slow machines, and raise it again when there is room.
  let frames = 0, spent = 0;
  function tune(milliseconds) {
    if (mode !== "ride" || milliseconds > 200) return;
    frames++; spent += milliseconds;
    if (frames < 75) return;
    const average = spent / frames;
    frames = spent = 0;
    const next = average > 24 ? Math.max(.6, sharpness - .2) : average < 17.4 ? Math.min(sharpest, sharpness + .1) : sharpness;
    if (next === sharpness || (next > sharpness && tune.dropped)) return;
    tune.dropped ||= next < sharpness;
    sharpness = next;
    mirror.scale = sharpness < .85 ? .36 : .5;
    renderer.setPixelRatio(sharpness);
    resize();
  }

  function step(delta) {
    clock.value = (clock.value + delta) % 3600;
    if (mode === "ride") updateRide(delta);
    if (mode === "finished") {
      stateTime += delta;
      // Roll out past the arch; Kai pulls up behind.
      s.speed = smooth(s.speed, 0, 1.5, delta);
      s.steer = smooth(s.steer, 0, 5, delta);
      s.distance += s.speed * delta;
      s.lateral = smooth(s.lateral, -.6, 1.5, delta);
      foe.speed = Math.min(foe.speed, Math.max(0, (s.distance - 5 - foe.distance) * 1.2));
      foe.distance += foe.speed * delta;
      foe.lateral = smooth(foe.lateral, 2.3, 1.2, delta);
      foe.lift -= 10.5 * delta;
      foe.jump = Math.max(0, foe.jump + foe.lift * delta);
      foe.steer = smooth(foe.steer, 0, 5, delta);
    }
    spray.update(mode === "pause" ? 0 : delta);
    render(mode === "pause" ? 0 : delta);
  }
  if (location.hash === "#debug") {
    // Used for testing: step the game by hand from the console.
    window.switchback = { step, get state() { return s; }, get rival() { return foe; }, get mode() { return mode; }, keys, info: renderer.info, snap() { snap = true; }, set intro(v) { introTime = v; }, begin, camera, updateRide };
    return;
  }
  let previous = performance.now();
  renderer.setAnimationLoop((now) => {
    const elapsed = now - previous;
    previous = now;
    tune(elapsed);
    step(clamp(elapsed / 1000, 0, .045));
  });
}

// Let the title card paint before the sky and hills are built.
requestAnimationFrame(() => setTimeout(() => { launch(); document.body.classList.add("ready"); }, 30));
