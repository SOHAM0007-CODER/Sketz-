import * as THREE from "three";
import { outline, toon } from "./surfaces.js";

const up = new THREE.Vector3(0, 1, 0);
const mix = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp;
const ball = new THREE.SphereGeometry(1, 20, 14);

// Finds the elbow or knee between two points for fixed bone lengths.
function joint(a, c, first, second, pole, out) {
  const span = new THREE.Vector3().subVectors(c, a);
  const reach = Math.min(span.length(), (first + second) * .999);
  span.normalize();
  const along = (first * first - second * second + reach * reach) / (2 * reach);
  const side = pole.clone().addScaledVector(span, -pole.dot(span)).normalize();
  c.copy(a).addScaledVector(span, reach);
  return out.copy(a).addScaledVector(span, along).addScaledVector(side, Math.sqrt(Math.max(0, first * first - along * along)));
}

const lathe = (points) => new THREE.LatheGeometry(points.map((p) => new THREE.Vector2(...p)), 22);

export function createRider(scene, look) {
  const paint = Object.fromEntries(Object.entries(look).filter(([, v]) => typeof v === "string" && v[0] === "#").map(([k, v]) => [k, toon(v)]));
  // Skin glows a little, so the face stays readable against the sun.
  paint.skin.emissive.set(look.skin).multiplyScalar(.42);
  const dark = toon("#1c2440"), white = toon("#ffffff", { emissive: "#444444" }), metal = toon("#b9c4d8"), blush = toon("#f39a86");
  const rig = new THREE.Group(), board = new THREE.Group(), body = new THREE.Group(), torso = new THREE.Group(), head = new THREE.Group(), hips = new THREE.Group();
  scene.add(rig);
  rig.add(board, body);
  body.add(torso, hips);
  torso.add(head);
  function part(parent, geometry, surface, position = [0, 0, 0], scale = [1, 1, 1], line = true) {
    const m = new THREE.Mesh(geometry, surface);
    m.position.set(...position);
    m.scale.set(...scale);
    m.castShadow = true;
    if (line) m.add(new THREE.Mesh(geometry, outline));
    parent.add(m);
    return m;
  }

  const outlineShape = new THREE.Shape();
  outlineShape.absellipse(0, 0, .125, .47, 0, Math.PI * 2);
  const deck = new THREE.ExtrudeGeometry(outlineShape, { depth: .018, bevelSize: .012, bevelThickness: .008, bevelSegments: 2, curveSegments: 28 }).rotateX(-Math.PI / 2);
  const bent = deck.getAttribute("position");
  for (let i = 0; i < bent.count; i++) bent.setY(i, bent.getY(i) + Math.max(0, Math.abs(bent.getZ(i)) - .3) ** 2 * 1.5);
  deck.computeVertexNormals();
  part(board, deck, paint.deck, [0, .105, 0], [1.05, 1, 1]);
  part(board, deck, dark, [0, .125, 0], [.96, .5, .97], false);
  const wheels = [];
  const wheel = new THREE.CylinderGeometry(.047, .047, .055, 16).rotateZ(Math.PI / 2);
  for (const z of [-.3, .3]) {
    part(board, new THREE.BoxGeometry(.24, .032, .05), metal, [0, .07, z], [1, 1, 1], false);
    for (const x of [-.135, .135]) wheels.push(part(board, wheel, paint.wheel, [x, .048, z]));
  }

  // Jacket, hood and pack. The chest faces local -z.
  part(torso, lathe([[.001, -.06], [.155, -.06], [.178, -.02], [.172, .05], [.178, .18], [.198, .30], [.182, .385], [.11, .445], [.055, .47], [.001, .47]]), paint.coat, [0, 0, 0], [1, 1, .74]);
  part(torso, new THREE.TorusGeometry(.163, .026, 10, 26).rotateX(Math.PI / 2), paint.trim, [0, -.045, 0], [1, 1, .76]);
  part(torso, new THREE.TorusGeometry(.098, .042, 10, 22).rotateX(Math.PI / 2 - .25), paint.coat, [0, .435, .012], [1, 1, .95]);
  part(torso, ball, paint.coat, [0, .39, .115], [.112, .10, .062]);
  if (look.pack) {
    part(torso, new THREE.CapsuleGeometry(.105, .13, 6, 16), paint.pack, [0, .19, .155], [1.12, 1, .68]);
    part(torso, new THREE.CapsuleGeometry(.07, .05, 6, 12), paint.trim, [0, .12, .222], [1.05, .8, .5]);
    for (const x of [-.115, .115]) part(torso, new THREE.CapsuleGeometry(.017, .25, 4, 8), paint.pack, [x, .26, -.128], [1, 1, .6], false);
  }
  part(hips, lathe([[.001, -.15], [.10, -.145], [.158, -.08], [.166, .02], [.15, .09], [.001, .1]]), paint.pants, [0, 0, 0], [1, 1, .84]);

  // Head: skin, big eyes, hair and helmet.
  head.position.set(0, .56, -.012);
  part(torso, new THREE.CylinderGeometry(.045, .052, .12, 12), paint.skin, [0, .475, -.005], [1, 1, 1], false);
  part(head, ball, paint.skin, [0, .055, 0], [.103, .118, .106]);
  part(head, ball, paint.skin, [0, -.02, -.045], [.055, .045, .055], false);
  const eyes = [-1, 1].map((side) => {
    const eye = new THREE.Group();
    eye.position.set(side * .043, .045, -.096);
    eye.rotation.y = side * -.36;
    head.add(eye);
    part(eye, ball, white, [0, 0, 0], [.021, .027, .007], false);
    part(eye, ball, paint.iris, [0, -.002, -.005], [.015, .022, .005], false);
    part(eye, ball, dark, [0, -.003, -.008], [.008, .013, .004], false);
    part(eye, ball, white, [.006, .008, -.012], [.005, .006, .002], false);
    part(eye, ball, dark, [0, .026, -.003], [.024, .0055, .008], false).rotation.z = side * .12;
    part(head, ball, blush, [side * .064, .013, -.082], [.015, .008, .004], false);
    return eye;
  });
  const mouth = part(head, ball, toon("#9c2f3a"), [0, -.007, -.101], [.017, .008, .006], false);
  for (let i = 0; i < 9; i++) {
    const a = (i / 8 - .5) * 2.5;
    const lock = part(head, new THREE.ConeGeometry(.034, .10, 7), paint.hair, [Math.sin(a) * .098, .098, -Math.cos(a) * .099], [1, 1, .5]);
    lock.rotation.set(Math.PI - .2, 0, Math.sin(a) * .25, "YXZ");
    lock.rotation.y = -a;
  }
  part(head, ball, paint.hair, [0, .062, .03], [.116, .122, .104]);
  part(head, new THREE.SphereGeometry(1, 24, 12, 0, 7, 0, 1.62), paint.helmet, [0, .092, .008], [.133, .125, .146]);
  part(head, new THREE.TorusGeometry(.129, .012, 8, 26).rotateX(Math.PI / 2), dark, [0, .09, .008], [1, 1, 1.1], false);
  for (const x of [-.045, 0, .045]) part(head, ball, dark, [x, .211 - Math.abs(x) * .15, .02], [.011, .013, .05], false);

  const links = [-1, 1].map((side) => {
    const thigh = part(body, new THREE.CylinderGeometry(.088, .072, 1, 16), paint.pants);
    const shin = part(body, new THREE.CylinderGeometry(.080, .070, 1, 16), paint.pants);
    const knee = part(body, ball, paint.pants, [0, 0, 0], [.083, .083, .083]);
    const ankle = part(body, new THREE.CylinderGeometry(.034, .034, .09, 10), paint.skin, [0, 0, 0], [1, 1, 1], false);
    const foot = new THREE.Group();
    body.add(foot);
    part(foot, ball, paint.shoe, [.035, .035, 0], [.115, .052, .052]);
    part(foot, ball, paint.shoe, [-.025, .062, 0], [.058, .06, .049]);
    part(foot, new THREE.CapsuleGeometry(.05, .13, 4, 12).rotateZ(Math.PI / 2), white, [.02, .004, 0], [1, .3, 1]);
    const upper = part(body, new THREE.CylinderGeometry(.056, .067, 1, 14), paint.coat);
    const lower = part(body, new THREE.CylinderGeometry(.05, .061, 1, 14), paint.coat);
    const elbow = part(body, ball, paint.coat, [0, 0, 0], [.0605, .0605, .0605]);
    const cap = part(body, ball, paint.coat, [0, 0, 0], [.074, .074, .074]);
    const cuff = part(body, new THREE.CylinderGeometry(.047, .047, 1, 12), paint.trim);
    const hand = part(body, ball, paint.skin, [0, 0, 0], [.04, .052, .032]);
    return { side, thigh, shin, knee, ankle, foot, upper, lower, elbow, cap, cuff, hand };
  });
  const d = new THREE.Vector3();
  function stretch(link, from, to) {
    d.subVectors(to, from);
    const length = d.length();
    link.position.copy(from).addScaledVector(d, .5);
    link.scale.y = length;
    link.quaternion.setFromUnitVectors(up, d.multiplyScalar(1 / length));
  }

  // The scarf is a small cloth strip pulled by the wind.
  const knots = 9, scarfPoints = Array.from({ length: knots }, () => new THREE.Vector3()), scarfOld = scarfPoints.map((p) => p.clone());
  const strip = new THREE.BufferGeometry();
  const stripPosition = new THREE.BufferAttribute(new Float32Array(knots * 6), 3).setUsage(THREE.DynamicDrawUsage);
  strip.setAttribute("position", stripPosition);
  strip.setIndex(Array.from({ length: knots - 1 }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2]).flat());
  strip.computeVertexNormals();
  const scarf = new THREE.Mesh(strip, toon(look.scarf, { side: THREE.DoubleSide, emissive: new THREE.Color(look.scarf).multiplyScalar(.18) }));
  scarf.frustumCulled = false;
  scarf.castShadow = true;
  scene.add(scarf);
  part(torso, new THREE.TorusGeometry(.083, .034, 8, 20).rotateX(Math.PI / 2 - .15), paint.scarf, [0, .478, -.006]);
  let fresh = true;
  const anchor = new THREE.Vector3(), wind = new THREE.Vector3(), keep = new THREE.Vector3(), base = new THREE.Vector3();
  function flutter(delta, speed, yaw, time) {
    if (delta <= 0 && !fresh) return;
    const step = Math.max(delta, .001);
    const shift = keep.copy(rig.position).sub(base);
    base.copy(rig.position);
    anchor.set(.03, .47, .07).applyMatrix4(torso.matrixWorld);
    const pull = 7 + speed * 2.1;
    wind.set(Math.sin(yaw) * pull, -5 + speed * .16, Math.cos(yaw) * pull);
    for (let i = 0; i < knots; i++) {
      const p = scarfPoints[i], old = scarfOld[i];
      if (fresh || shift.lengthSq() > 25) { p.copy(anchor).addScaledVector(wind, i * .008); old.copy(p); continue; }
      // Carry the cloth along with the rider, then let air move it.
      p.add(shift); old.add(shift);
      const vx = (p.x - old.x) * .93, vy = (p.y - old.y) * .93, vz = (p.z - old.z) * .93;
      old.copy(p);
      const ripple = Math.sin(time * 15 - i * 1.15), lift = Math.sin(time * 11 - i * .9 + 1);
      const s2 = step * step;
      p.x += vx + (wind.x + Math.cos(yaw) * ripple * pull * .55) * s2;
      p.y += vy + (wind.y + lift * pull * .42) * s2;
      p.z += vz + (wind.z - Math.sin(yaw) * ripple * pull * .55) * s2;
    }
    fresh = false;
    for (let pass = 0; pass < 5; pass++) {
      scarfPoints[0].copy(anchor);
      for (let i = 1; i < knots; i++) {
        d.subVectors(scarfPoints[i], scarfPoints[i - 1]);
        const length = d.length() || 1;
        d.multiplyScalar(.092 / length);
        scarfPoints[i].copy(scarfPoints[i - 1]).add(d);
      }
    }
    for (let i = 0; i < knots; i++) {
      const p = scarfPoints[i], half = .038 + i * .006, sway = Math.sin(time * 9 - i) * .4;
      stripPosition.setXYZ(i * 2, p.x - Math.cos(yaw) * half * sway, p.y + half, p.z);
      stripPosition.setXYZ(i * 2 + 1, p.x + Math.cos(yaw) * half * sway, p.y - half, p.z);
    }
    stripPosition.needsUpdate = true;
    strip.computeVertexNormals();
  }

  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), pole = new THREE.Vector3();
  const now = { crouch: .4, slide: 0, air: 0, cheer: 0, push: 0 };
  function pose({ x, y, z, pitch = 0, yaw = 0, bank = 0, steer = 0, tuck = 0, slide = 0, air = 0, cheer = 0, push = 0, speed = 0, time = 0, delta = 0, tumble = 0, turn = 0 }) {
    const ease = 1 - Math.exp(-11 * delta);
    now.slide = mix(now.slide, slide, ease);
    now.air = mix(now.air, air, ease);
    now.cheer = mix(now.cheer, cheer, ease);
    now.push = mix(now.push, push, ease);
    const s = now.slide, j = now.air, k = now.cheer;
    now.crouch = mix(now.crouch, clamp(.40 + tuck * .55 + s * .45 + j * .25 - k * .5 + Math.sin(time * 7) * .015, 0, 1), ease);
    const low = now.crouch;
    rig.position.set(x, y, z);
    rig.rotation.set(pitch, yaw - s * steer * .62 + turn, bank, "YXZ");
    rig.rotateX(-tumble);
    // The whole body leans into the turn over the wheels.
    body.rotation.set(0, 0, -steer * (.30 + s * .26));
    board.rotation.set(j * .16, 0, -steer * .22 + j * Math.sin(time * 9) * .05);
    board.position.y = j * .05;
    for (const w of wheels) w.rotation.x -= speed * delta / .047;

    const hip = mix(.90, .55, low);
    const over = .03 + low * .02;
    hips.position.set(-over - low * .09, hip, 0);
    hips.rotation.set(-low * .25, mix(-1.15, 0, k), 0, "YXZ");
    torso.position.set(hips.position.x + .015, hip + .09, 0);
    torso.rotation.set(-(.10 + low * .62 - k * .2), mix(-.72 - s * .25 * steer, 0, k), steer * .12, "YXZ");
    head.rotation.set(low * .42 - k * .05, mix(.52 + steer * -.22, 0, k), -steer * .12 + k * Math.sin(time * 5) * .08, "YXZ");
    body.updateMatrixWorld(true);
    torso.updateMatrix(); hips.updateMatrix();

    for (const link of links) {
      const { side } = link;
      // side -1 is the front foot.
      const foot = b.set(0, .142 + j * .05, side * .245);
      let toe = side < 0 ? .45 : -.06;
      if (side > 0 && now.push > .02) {
        const beat = Math.sin(time * 6.2);
        foot.lerp(c.set(.27, .05 + Math.max(0, Math.cos(time * 6.2)) * .16, .12 + beat * .38), now.push);
        toe = mix(toe, 1.5, now.push);
      }
      link.foot.position.copy(foot);
      link.foot.rotation.set(0, mix(toe, 1.4, k * .8), 0);
      a.set(side * -.02, -.075, side * .085).applyMatrix4(hips.matrix);
      a.z = side * .085;
      const end = c.copy(foot).add(d.set(-.02, .085, 0));
      const shinEnd = end.clone();
      joint(a, shinEnd, .40, .40, pole.set(1, .1, side * (.42 + low * .2)), b);
      link.knee.position.copy(b);
      stretch(link.thigh, a, b);
      stretch(link.shin, b, shinEnd);
      link.ankle.position.copy(end).y -= .02;

      a.set(side * .172, .355, 0).applyMatrix4(torso.matrix);
      link.cap.position.copy(a);
      // Hands, in torso space: loose for cruising, tucked back for speed, wide for slides and air.
      const wobble = Math.sin(time * 6 + side) * .02;
      const wide = clamp(.45 + s * .6 + j * .75 - tuck * .5, 0, 1);
      c.set(side * mix(.27, .60, wide), mix(.04, .36, wide) + side * -steer * .13 + wobble, mix(.20 * tuck - .13, -.02, wide));
      c.lerp(d.set(side * .30, .92 + Math.sin(time * 9 + side) * .03, -.02), k);
      c.applyMatrix4(torso.matrix);
      pole.set(side * .5, -.7, .6).applyQuaternion(torso.quaternion);
      joint(a, c, .27, .26, pole, b);
      link.elbow.position.copy(b);
      stretch(link.upper, a, b);
      stretch(link.lower, b, c);
      d.subVectors(c, b).normalize();
      link.cuff.position.copy(c).addScaledVector(d, -.012);
      link.cuff.quaternion.copy(link.lower.quaternion);
      link.cuff.scale.y = .045;
      link.hand.position.copy(c).addScaledVector(d, .045);
      link.hand.quaternion.copy(link.lower.quaternion);
    }
    const blink = Math.sin(time * 1.3) > .992 || k > .6 ? .16 : 1;
    for (const eye of eyes) eye.scale.y = blink;
    mouth.scale.set(.017 + k * .009, .006 + k * .016, .006);
    rig.updateMatrixWorld(true);
    flutter(delta, speed, yaw, time);
  }
  return { pose, rig, reset() { fresh = true; } };
}
