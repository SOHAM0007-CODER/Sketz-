import * as THREE from "three";
import {
  cliffEdge, conePositions, gatePositions, roadSlope, roadTangent, roadY, routeLength, seaLevel, seededRandom,
  shoreline, shoulder, terrainHeight, trafficPositions, wetPatches, worldX,
} from "./route.js";
import {
  createPuddleMaterial, createSeaMaterial, grassMaterial, flowerMaterial, leafMaterial, makeLeafTexture, outline, roadMaterial, terrainMaterial, toon,
} from "./surfaces.js";

const mix = THREE.MathUtils.lerp;

export function mesh(parent, geometry, surface, x = 0, y = 0, z = 0) {
  const object = new THREE.Mesh(geometry, surface);
  object.position.set(x, y, z);
  parent.add(object);
  return object;
}

function gridGeometry(rows, columns, sample, extra) {
  const positions = [], uvs = [], indices = [], more = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const point = sample(row, column);
      positions.push(point.x, point.y, point.z);
      uvs.push(point.u ?? 0, point.v ?? 0);
      if (extra) more.push(...point.extra);
      if (row + 1 < rows && column + 1 < columns) {
        const start = row * columns + column;
        indices.push(start, start + 1, start + columns, start + 1, start + columns + 1, start + columns);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  if (extra) geometry.setAttribute(extra.name, new THREE.Float32BufferAttribute(more, extra.size));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function merge(parts) {
  const names = Object.keys(parts[0].attributes);
  const out = new THREE.BufferGeometry();
  const flat = parts.map((part) => (part.index ? part.toNonIndexed() : part));
  for (const name of names) {
    const size = flat[0].attributes[name].itemSize;
    const data = new Float32Array(flat.reduce((sum, part) => sum + part.attributes[name].array.length, 0));
    let at = 0;
    for (const part of flat) { data.set(part.attributes[name].array, at); at += part.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  return out;
}

const offsets = [-430, -350, -285, -230, -185, -150, -122, -100, -82, -67, -55, -45, -37, -30, -24, -19, -15, -12, -9.5, -7.5, -6, -5, -4.4, -3.8,
  0, 3.8, 4.4, 5, 6, 7.5, 9.5, 12, 15, 19, 24, 30, 37, 45, 55, 66, 79, 94, 110, 128, 148, 170, 195, 225, 260, 300, 350];
const terrainStep = 4, terrainStart = -80, terrainRows = 500;

// Sample the same triangles the terrain draws, so nothing floats or sinks.
export function ground(distance, offset) {
  const row = Math.floor((distance - terrainStart) / terrainStep);
  const near = terrainStart + row * terrainStep, far = near + terrainStep;
  const travel = (distance - near) / terrainStep;
  const x = worldX(distance, offset);
  const edge = (index) => mix(worldX(near, offsets[index]), worldX(far, offsets[index]), travel);
  let column = offsets.findIndex((bound) => bound > offset) - 1;
  column = Math.max(0, Math.min(offsets.length - 2, column));
  while (column > 0 && edge(column) > x) column--;
  while (column < offsets.length - 2 && edge(column + 1) < x) column++;
  const left = offsets[column], right = offsets[column + 1];
  const across = (x - edge(column)) / (edge(column + 1) - edge(column));
  if (across + travel <= 1) {
    const base = terrainHeight(near, left);
    return base + across * (terrainHeight(near, right) - base) + travel * (terrainHeight(far, left) - base);
  }
  const base = terrainHeight(far, right);
  return base + (1 - across) * (terrainHeight(far, left) - base) + (1 - travel) * (terrainHeight(near, right) - base);
}

// A leafy ball: leaf cards scattered on a shell, all lit as if they were one smooth sphere.
function foliage(random, blobs, cards, grow = 1) {
  const position = [], normal = [], uv = [], color = [];
  const low = new THREE.Color("#1c5a35"), high = new THREE.Color("#8ccf3c"), tint = new THREE.Color();
  const n = new THREE.Vector3(), c = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), face = new THREE.Vector3(), v = new THREE.Vector3(), lit = new THREE.Vector3();
  const heights = blobs.map((b) => b[1]);
  const floor = Math.min(...heights), top = Math.max(...heights) + .001;
  for (const [x, y, z, rx, ry] of blobs) {
    for (let i = 0; i < cards; i++) {
      const h = 1 - 2 * (i + .5) / cards, a = i * 2.39996 + random();
      n.set(Math.cos(a) * Math.sqrt(1 - h * h), h, Math.sin(a) * Math.sqrt(1 - h * h));
      c.set(x + n.x * rx * .78, y + n.y * ry * .78, z + n.z * rx * .78);
      face.copy(n).add(v.set(random() - .5, random() - .5, random() - .5).multiplyScalar(1.3)).normalize();
      right.set(random() - .5, random() - .5, random() - .5).cross(face).normalize();
      up.crossVectors(face, right);
      const size = Math.min(rx, ry * 1.5) * (.62 + random() * .28) * grow;
      lit.copy(n).addScaledVector(v.set(0, 1, 0), .35).normalize();
      tint.copy(low).lerp(high, THREE.MathUtils.clamp(.5 + n.y * .42 + ((y - floor) / (top - floor) - .5) * .35 + (random() - .5) * .2, 0, 1));
      for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
        position.push(c.x + (right.x * s + up.x * t) * size, c.y + (right.y * s + up.y * t) * size, c.z + (right.z * s + up.z * t) * size);
        normal.push(lit.x, lit.y, lit.z);
        uv.push((s + 1) / 2, (t + 1) / 2);
        color.push(tint.r, tint.g, tint.b);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  return geometry;
}

function limb(from, to, r0, r1) {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to), d = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(r1, r0, d.length(), 7);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  return g.translate(...a.add(b).multiplyScalar(.5).toArray());
}

function makeTrees(random) {
  const pine = [];
  for (let i = 0; i < 9; i++) {
    const t = i / 8, a = i * 2.4, out = (1 - t) * 1.15 + .1, r = 1.25 - t * .55;
    pine.push([Math.cos(a) * out + t * .35, 2.5 + t * 3.1, Math.sin(a) * out, r, r * .46]);
  }
  const pineWood = merge([limb([0, -.6, 0], [.15, 2.2, 0], .25, .17), limb([.15, 2.2, 0], [.36, 5.4, 0], .17, .06),
    ...pine.slice(0, 7).map(([x, y, z]) => limb([.2, y - .6, 0], [x, y - .05, z], .07, .03))]);
  const oak = [];
  for (let i = 0; i < 9; i++) {
    const t = i / 8, a = i * 2.4, out = 1.35 * Math.sqrt(1 - t * t * .9);
    oak.push([Math.cos(a) * out, 2.35 + t * 2.0, Math.sin(a) * out, 1.2 - t * .2, 1.02 - t * .12]);
  }
  const oakWood = merge([limb([0, -.6, 0], [0, 2.4, 0], .30, .2), limb([0, 1.6, 0], [.9, 2.7, .3], .13, .06), limb([0, 1.8, 0], [-.8, 2.9, -.4], .13, .06)]);
  const bush = [[0, .55, 0, .95, .8], [.85, .4, .2, .72, .6], [-.75, .42, .3, .75, .62], [.1, .38, -.75, .72, .58], [.05, .95, .05, .65, .5]];
  return {
    pine: { leaves: foliage(random, pine, 24), far: foliage(random, pine, 7, 1.55), wood: pineWood, needles: true },
    oak: { leaves: foliage(random, oak, 26), far: foliage(random, oak, 7, 1.6), wood: oakWood },
    bush: { leaves: foliage(random, bush, 20), far: foliage(random, bush, 6, 1.5) },
  };
}

export function addLandscape(scene) {
  const random = seededRandom(12872);
  const land = gridGeometry(terrainRows, offsets.length, (row, column) => {
    const d = terrainStart + row * terrainStep, offset = offsets[column], width = Math.abs(offset);
    const y = terrainHeight(d, offset);
    const dirt = 1 - THREE.MathUtils.smoothstep(width, 4.7, offset < 0 ? 6.7 : 6.0);
    const beach = offset > 0 ? 1 - THREE.MathUtils.smoothstep(y, seaLevel + 1.5, seaLevel + 5) : 0;
    return { x: worldX(d, offset), y, z: -d, extra: [dirt, beach, 0] };
  }, { name: "mask", size: 3 });
  const terrain = mesh(scene, land, terrainMaterial());
  terrain.receiveShadow = true;

  const sea = mesh(scene, new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), createSeaMaterial(scene.fog), 1400, seaLevel, -800);
  addIslands(scene, random);

  const dummy = new THREE.Object3D(), tint = new THREE.Color();
  const swallow = [], detail = [];
  // Split long batches into stretches of road so the ones behind the camera are skipped.
  function scatter(geometry, surface, items, stretch, { cast = false, receive = false } = {}) {
    const bins = new Map();
    for (const item of items) {
      const key = Math.floor(item.d / stretch);
      if (!bins.has(key)) bins.set(key, []);
      bins.get(key).push(item);
    }
    return [...bins.values()].map((bin) => {
      const batch = new THREE.InstancedMesh(geometry, surface, bin.length);
      bin.forEach(({ d, offset, up = 0, size, tall = 1, spin, color }, index) => {
        dummy.position.set(worldX(d, offset), ground(d, offset) + up, -d);
        dummy.rotation.set(0, spin, 0);
        dummy.scale.set(size, size * tall, size);
        dummy.updateMatrix();
        batch.setMatrixAt(index, dummy.matrix);
        batch.setColorAt(index, tint.set(color));
      });
      batch.castShadow = cast;
      batch.receiveShadow = receive;
      batch.computeBoundingSphere();
      scene.add(batch);
      return batch;
    });
  }

  const greens = ["#ffffff", "#e4f3d6", "#cfe8d8", "#fff4cf", "#d6ecc0"];
  const placed = { pine: [], oak: [], bush: [] };
  for (let i = 0; i < 1500; i++) {
    const d = -30 + random() * 1780, left = random() < .62, roll = random();
    const kind = roll < .30 ? "pine" : roll < .52 ? "oak" : "bush";
    const nearest = kind === "bush" ? 7.6 : 11;
    const offset = (left ? -1 : 1) * (nearest + random() ** 1.9 * (left ? 180 : Math.max(10, shoreline(d) - 24)));
    // Leave meadows open between groves.
    const grove = Math.sin(d / 37 + offset / 40) + Math.sin(d / 91 - offset / 23);
    if (kind !== "bush" && grove < -.1 && Math.abs(offset) < 70) continue;
    placed[kind].push({ d, offset, up: -.1, size: kind === "bush" ? .7 + random() * 1.3 : .8 + random() * .95, tall: .85 + random() * .35, spin: random() * 6.28, color: greens[i % 5] });
  }
  const trees = makeTrees(random);
  const wood = toon("#6b4a3a");
  for (const [kind, { leaves, far, wood: trunk, needles }] of Object.entries(trees)) {
    const surface = leafMaterial(makeLeafTexture(random, needles));
    for (const batch of scatter(leaves, surface, placed[kind], 70, { cast: true })) detail.push({ batch, near: leaves, far });
    if (trunk) scatter(trunk, wood, placed[kind].map((item) => ({ ...item, color: "#ffffff" })), 220, { cast: true });
  }

  const blades = [];
  for (let i = 0; i < 8; i++) {
    const a = i * 2.4, lean = .22 + random() * .34, h = .5 + random() * .45, x = Math.cos(a) * .16, z = Math.sin(a) * .16, w = .055;
    blades.push(x - Math.sin(a) * w, 0, z + Math.cos(a) * w, x + Math.sin(a) * w, 0, z - Math.cos(a) * w, x + Math.cos(a) * lean, h, z + Math.sin(a) * lean);
  }
  const tuft = new THREE.BufferGeometry();
  tuft.setAttribute("position", new THREE.Float32BufferAttribute(blades, 3));
  tuft.setAttribute("normal", new THREE.Float32BufferAttribute(blades.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  const grass = [];
  for (let i = 0; i < 30000; i++) {
    const left = random() < .55, d = -20 + random() * 1620;
    grass.push({ d, offset: (left ? -1 : 1) * ((left ? 5.7 : 5.3) + random() ** 1.7 * 21), size: .38 + random() * .55, tall: .7 + random() * .6, spin: random() * 6.28, color: "#ffffff" });
  }
  swallow.push(...scatter(tuft, grassMaterial(), grass, 60, { receive: true }));

  const flower = merge([0, 1, 2, 3, 4].map((i) => new THREE.CircleGeometry(.075, 6).rotateX(-.55).rotateY(i * 1.3).translate(Math.cos(i * 2.4) * .2, .34 + (i % 3) * .11, Math.sin(i * 2.4) * .2)));
  const petals = ["#ffffff", "#ffd84d", "#ffffff", "#ff9fb8"];
  const flowers = [];
  for (let i = 0; i < 1900; i++) {
    const left = random() < .6, d = random() * 1560;
    if (Math.sin(d / 19) + Math.sin(d / 7.3) < .1) continue;
    flowers.push({ d, offset: (left ? -1 : 1) * (6.6 + random() ** 1.5 * 16), size: .8 + random() * .7, spin: random() * 6, color: petals[Math.floor(d / 24) % 4] });
  }
  swallow.push(...scatter(flower, flowerMaterial(), flowers, 120));

  const stone = new THREE.IcosahedronGeometry(1, 1);
  const p = stone.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const k = .82 + .2 * Math.sin(p.getX(i) * 5.1 + p.getY(i) * 3.7) * Math.cos(p.getZ(i) * 4.3);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * .7, p.getZ(i) * k);
  }
  stone.computeVertexNormals();
  const rocks = Array.from({ length: 330 }, () => {
    const left = random() < .5;
    return { d: random() * 1650, offset: (left ? -1 : 1) * (7 + random() ** 2 * 60), size: .25 + random() ** 3 * 2.1, spin: random() * 6, color: ["#8e94a3", "#a7a9ae", "#7c8598"][Math.floor(random() * 3)] };
  });
  scatter(stone, toon(0xffffff), rocks, 220, { cast: true, receive: true });
  addVillage(scene, random);
  // Distant groves switch to a lighter model.
  const thin = (eye) => {
    for (const { batch, near, far } of detail) {
      const ball = batch.boundingSphere;
      batch.geometry = eye.distanceTo(ball.center) - ball.radius < 45 ? near : far;
    }
  };
  return { sea, swallow, thin };
}

// Small painted models: every part carries its own colour, so each model is one draw.
function tinted(geometry, color) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry, c = new THREE.Color(color), n = g.getAttribute("position").count;
  g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat()), 3));
  return g;
}
const block = (w, h, d, x, y, z, color) => tinted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);

function houseModel(wall, roof) {
  const parts = [block(6.4, 4.4, 5, 0, 1.2, 0, wall), block(6.7, 1.6, 5.3, 0, -.6, 0, "#8d8f9c")];
  const gable = new THREE.Shape([[-3.3, 0], [3.3, 0], [0, 1.9]].map((p) => new THREE.Vector2(...p)));
  parts.push(tinted(new THREE.ExtrudeGeometry(gable, { depth: 6.2, bevelEnabled: false }).translate(0, 3.35, -3.1).rotateY(Math.PI / 2), wall));
  for (const side of [-1, 1]) {
    const slope = Math.atan2(1.9, 3.3);
    parts.push(tinted(new THREE.BoxGeometry(7.6, .2, 4.3).rotateX(side * slope).translate(0, 4.42, side * 1.72), roof));
    for (let i = 0; i < 12; i++) parts.push(tinted(new THREE.CylinderGeometry(.075, .075, 4.3, 5).rotateX(Math.PI / 2 + side * slope).translate(-3.6 + i * .655, 4.55, side * 1.76), roof));
    for (const x of [-1.9, 1.7]) {
      parts.push(block(1.7, 1.35, .12, x, 1.75, side * 2.53, "#f7f3e6"), block(1.5, 1.15, .14, x, 1.75, side * 2.55, "#28497c"), block(.07, 1.15, .18, x, 1.75, side * 2.55, "#f7f3e6"), block(1.9, .1, .3, x, 1.03, side * 2.6, "#7a5644"));
    }
  }
  parts.push(tinted(new THREE.CylinderGeometry(.17, .17, 7.8, 8).rotateZ(Math.PI / 2).translate(0, 5.4, 0), roof));
  parts.push(block(.12, 2.1, 1.1, 3.25, 1.05, .9, "#7a5644"), block(1.2, .12, 1.9, 3.7, 2.3, .9, roof), block(.12, 1.2, 1.5, 3.25, 1.8, -1.2, "#28497c"));
  return merge(parts);
}

function addVillage(scene, random) {
  const paint = toon(0xffffff, { vertexColors: true });
  const homes = [houseModel("#fbf2de", "#3f5f9a"), houseModel("#f3d9b4", "#c9553d"), houseModel("#e8f1f2", "#4b5670")];
  const place = (d, offset, turn, model) => {
    const y = Math.min(ground(d - 3, offset), ground(d + 3, offset), ground(d, offset + 3)) + .9;
    const home = mesh(scene, homes[model % 3], paint, worldX(d, offset), y, -d);
    home.rotation.y = turn;
    home.castShadow = home.receiveShadow = true;
    home.add(new THREE.Mesh(homes[model % 3], outline));
  };
  for (const [at, count] of [[78, 3], [405, 5], [735, 4], [1015, 5], [1440, 6]]) {
    for (let i = 0; i < count; i++) place(at + i * 14 + random() * 4, -17 - (i % 2) * 13 - random() * 5, -.35 + random() * .7, i + Math.floor(at / 100));
  }
  for (const d of [250, 262, 610, 625, 880, 1180, 1195, 1500, 1515]) place(d, 30 + random() * 24, random() * .8, Math.floor(d / 7));

  const hull = new THREE.Shape([[-3, .9], [-2.5, -.4], [2.2, -.4], [3.6, 1.1]].map((p) => new THREE.Vector2(...p)));
  const sail = (points) => tinted(new THREE.ExtrudeGeometry(new THREE.Shape(points.map((p) => new THREE.Vector2(...p))), { depth: .06, bevelEnabled: false }), "#ffffff");
  const boat = merge([tinted(new THREE.ExtrudeGeometry(hull, { depth: 1.9, bevelSize: .15, bevelThickness: .2, bevelSegments: 2 }).translate(0, 0, -.95), "#e2483a"),
    block(5.4, .12, 2.1, .1, 1.0, 0, "#c79a63"), block(1.6, .8, 1.3, -1, 1.4, 0, "#fbf2de"), block(.12, 8, .12, .4, 4.8, 0, "#6b4a3a"),
    sail([[.2, 1.9], [-2.9, 2.1], [.2, 8.4]]), sail([[.7, 1.9], [3.2, 1.8], [.7, 7.4]])]);
  for (const [x, d, size, turn] of [[190, 170, 1.5, .4], [250, 330, 1.7, 2.4], [330, 480, 2, .9], [215, 700, 1.6, 2.9], [260, 890, 1.8, .3], [170, 1130, 1.5, 2.2], [240, 1340, 1.8, 1], [150, 1600, 1.6, .2]]) {
    const b = mesh(scene, boat, paint, x, seaLevel + .1, -d);
    b.rotation.y = turn; b.scale.setScalar(size);
  }
  const tower = [];
  for (let i = 0; i < 6; i++) tower.push(tinted(new THREE.CylinderGeometry(3.1 - (i + 1) * .24, 3.1 - i * .24, 4, 20).translate(0, i * 4, 0), i % 2 ? "#e2483a" : "#ffffff"));
  tower.push(tinted(new THREE.CylinderGeometry(2.5, 2.5, .5, 20).translate(0, 22.2, 0), "#26345c"), tinted(new THREE.CylinderGeometry(1.2, 1.2, 2.6, 16).translate(0, 23.6, 0), "#ffe9a0"), tinted(new THREE.ConeGeometry(1.8, 1.7, 16).translate(0, 25.7, 0), "#e2483a"));
  const light = mesh(scene, merge(tower), paint, 470, seaLevel + 52, -980);
  light.scale.setScalar(1.7);
}

function addIslands(scene, random) {
  const surface = toon(0xffffff, { vertexColors: true });
  const lush = new THREE.Color("#4f9a45"), pale = new THREE.Color("#93c653"), rock = new THREE.Color("#8f8f97"), sand = new THREE.Color("#e8dcb0");
  const spots = [[330, 620, 70, 34], [470, 980, 105, 58], [300, 1230, 60, 30], [600, 1500, 150, 80], [390, 1800, 95, 46], [860, 1300, 190, 95], [240, 1980, 80, 44], [720, 2250, 210, 110], [980, 700, 160, 70], [-60, 2350, 150, 62]];
  for (const [x, d, r, h] of spots) {
    const seed = random() * 50;
    const g = new THREE.CircleGeometry(1, 40, 0, Math.PI * 2);
    const rings = 14, spokes = 46, positions = [], colors = [], index = [];
    for (let i = 0; i <= rings; i++) {
      for (let j = 0; j <= spokes; j++) {
        const a = (j % spokes) / spokes * 6.28318, t = i / rings;
        const coast = 1 + .22 * Math.sin(a * 3 + seed) + .11 * Math.sin(a * 7 + seed * 2);
        const y = Math.max(-2, h * ((1 - t * t) ** 1.25) * (1 + .22 * Math.sin(a * 4 + t * 5 + seed) + .1 * Math.sin(a * 11 + t * 9)) - (t > .96 ? 3 : 0)) + 1.2 * (1 - t);
        positions.push(Math.cos(a) * t * r * coast, y, Math.sin(a) * t * r * coast * 1.3);
        const c = (t > .92 ? sand : t > .85 ? rock : lush).clone();
        if (t <= .85) c.lerp(pale, .5 + .5 * Math.sin(a * 9 + t * 14 + seed));
        colors.push(c.r, c.g, c.b);
        if (i < rings && j < spokes) {
          const k = i * (spokes + 1) + j;
          index.push(k, k + 1, k + spokes + 1, k + 1, k + spokes + 2, k + spokes + 1);
        }
      }
    }
    g.dispose();
    const island = new THREE.BufferGeometry();
    island.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    island.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    island.setIndex(index);
    island.computeVertexNormals();
    mesh(scene, island, surface, x, seaLevel, -d);
  }
}

export function addRoad(scene, mirror) {
  const road = mesh(scene, gridGeometry(860, 9, (row, column) => {
    const d = -60 + row * 2, lateral = (column / 8 * 2 - 1) * shoulder;
    return { x: worldX(d, lateral), y: roadY(d), z: -d, extra: [lateral, d] };
  }, { name: "lane", size: 2 }), roadMaterial());
  road.receiveShadow = true;

  const flooded = new THREE.Group();
  scene.add(flooded);
  const wet = createPuddleMaterial(scene.fog, mirror);
  for (const { at, offset, length, width } of wetPatches) {
    const rows = Math.ceil(length / 2) + 1;
    mesh(flooded, gridGeometry(rows, 5, (row, column) => {
      const d = at + (row / (rows - 1) - .5) * length;
      const lateral = THREE.MathUtils.clamp(offset + (column / 2 - 1) * width, -shoulder, shoulder);
      return { x: worldX(d, lateral), y: roadY(d) + .012, z: -d, u: (lateral - offset) / width, v: (d - at) / (length * .5) };
    }), wet);
  }

  const posts = [], caps = [];
  const post = new THREE.CylinderGeometry(.055, .055, 1, 8), band = new THREE.CylinderGeometry(.06, .06, .16, 8);
  for (let d = 6; d < 1640; d += 14) {
    for (const side of [-1, 1]) posts.push([d, side * 4.42]);
  }
  const white = new THREE.InstancedMesh(post, toon("#eef3fb"), posts.length);
  const orange = new THREE.InstancedMesh(band, toon("#ff6a2b", { emissive: "#5a1c00" }), posts.length);
  const m = new THREE.Matrix4();
  posts.forEach(([d, offset], i) => {
    white.setMatrixAt(i, m.makeTranslation(worldX(d, offset), roadY(d) + .3, -d));
    orange.setMatrixAt(i, m.makeTranslation(worldX(d, offset), roadY(d) + .68, -d));
  });
  scene.add(white, orange);
  addPoles(scene);
  addChevrons(scene);
  return { road, flooded };
}

function addPoles(scene) {
  const parts = [new THREE.CylinderGeometry(.11, .17, 9.4, 9).translate(0, 4.2, 0), new THREE.BoxGeometry(2.3, .13, .13).translate(0, 8.2, 0),
    new THREE.BoxGeometry(1.7, .12, .12).translate(0, 7.4, 0), new THREE.CylinderGeometry(.24, .24, .75, 10).translate(.36, 6.5, 0)];
  for (const x of [-1, -.35, .35, 1]) parts.push(new THREE.CylinderGeometry(.05, .07, .2, 6).translate(x, 8.36, 0));
  const geometry = merge(parts);
  const spots = [];
  for (let d = -20; d < 1720; d += 42) spots.push(d);
  const poles = new THREE.InstancedMesh(geometry, toon("#39456b"), spots.length);
  const dummy = new THREE.Object3D(), tips = [], line = [];
  spots.forEach((d, i) => {
    dummy.position.set(worldX(d, -6.7), ground(d, -6.7), -d);
    dummy.rotation.set(0, -Math.atan(roadTangent(d)), .012 * Math.sin(i * 2.1));
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);
    tips.push([-1, -.35, .35, 1].map((x) => new THREE.Vector3(x, 8.46, 0).applyMatrix4(dummy.matrix)));
  });
  poles.castShadow = true;
  scene.add(poles);
  for (let i = 0; i + 1 < tips.length; i++) {
    for (let k = 0; k < 4; k++) {
      let last = tips[i][k];
      for (let s = 1; s <= 10; s++) {
        const t = s / 10, next = tips[i][k].clone().lerp(tips[i + 1][k], t);
        next.y -= 4 * 1.05 * t * (1 - t);
        line.push(...last.toArray(), ...next.toArray());
        last = next;
      }
    }
  }
  const wires = new THREE.BufferGeometry();
  wires.setAttribute("position", new THREE.Float32BufferAttribute(line, 3));
  scene.add(new THREE.LineSegments(wires, new THREE.LineBasicMaterial({ color: "#2a3560" })));
}

function canvasTexture(width, height, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  draw(canvas.getContext("2d"));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function addChevrons(scene) {
  const board = new THREE.PlaneGeometry(.95, .75), leg = new THREE.CylinderGeometry(.04, .04, 1.3, 6);
  const face = (right) => toon(0xffffff, { side: THREE.DoubleSide, map: canvasTexture(128, 100, (ctx) => {
    ctx.fillStyle = "#1d2440"; ctx.fillRect(0, 0, 128, 100);
    ctx.strokeStyle = "#ffc21f"; ctx.lineWidth = 17;
    for (const x of [22, 66]) {
      ctx.beginPath();
      if (right) { ctx.moveTo(x, 12); ctx.lineTo(x + 34, 50); ctx.lineTo(x, 88); } else { ctx.moveTo(x + 34, 12); ctx.lineTo(x, 50); ctx.lineTo(x + 34, 88); }
      ctx.stroke();
    }
  }) });
  const signs = { left: face(false), right: face(true) }, steel = toon("#8792ad");
  for (let d = 60; d < 1500; d += 17) {
    const bend = (roadTangent(d + 6) - roadTangent(d - 6)) / 12;
    if (Math.abs(bend) < .0072) continue;
    // Signs stand on the outside of the bend and point into it.
    const side = bend > 0 ? -1 : 1, offset = side * 5.3, y = ground(d, offset);
    mesh(scene, leg, steel, worldX(d, offset), y + .55, -d);
    const sign = mesh(scene, board, bend > 0 ? signs.right : signs.left, worldX(d, offset), y + 1.35, -d + .05);
    sign.rotation.y = -Math.atan(roadTangent(d)) * .7;
    sign.castShadow = true;
  }
}

function outlined(parent, geometry, surface, x, y, z) {
  const object = mesh(parent, geometry, surface, x, y, z);
  object.castShadow = true;
  object.add(new THREE.Mesh(geometry, outline));
  return object;
}

export function addSignals(scene) {
  const amber = toon("#ffb52e", { emissive: "#7a3d00", side: THREE.DoubleSide });
  const reached = toon("#4be0b0", { emissive: "#0a6b4a", side: THREE.DoubleSide });
  const missed = toon("#8d97ad", { side: THREE.DoubleSide });
  const pole = new THREE.CylinderGeometry(.04, .04, 2.2, 8), flag = new THREE.PlaneGeometry(.7, .42, 6, 2);
  const lamp = new THREE.OctahedronGeometry(.27);
  const dark = toon("#26345c");
  const gates = gatePositions.map(({ distance, side }) => {
    const frame = new THREE.Group();
    frame.position.set(worldX(distance, side * 1.95), roadY(distance), -distance);
    frame.rotation.y = -Math.atan(roadTangent(distance));
    scene.add(frame);
    const flags = [];
    for (const x of [-1.05, 1.05]) {
      outlined(frame, pole, dark, x, 1.1, 0);
      flags.push(mesh(frame, flag, amber, x + Math.sign(x) * .37, 1.9, 0));
    }
    const target = outlined(frame, lamp, amber, 0, 1.15, 0);
    return { distance, side, target, flags };
  });

  const arch = new THREE.Group();
  arch.position.set(worldX(routeLength, 0), roadY(routeLength), -routeLength);
  arch.rotation.y = -Math.atan(roadTangent(routeLength));
  scene.add(arch);
  const red = toon("#e2392f"), ink = toon("#232c4d");
  for (const x of [-4.9, 4.9]) {
    outlined(arch, new THREE.CylinderGeometry(.24, .32, 7, 14), red, x, 3.3, 0);
    outlined(arch, new THREE.CylinderGeometry(.42, .46, .7, 14), ink, x, .2, 0);
  }
  outlined(arch, new THREE.BoxGeometry(11.2, .42, .42), red, 0, 5.3, 0);
  outlined(arch, new THREE.BoxGeometry(13, .42, .62), red, 0, 6.7, 0);
  outlined(arch, new THREE.BoxGeometry(13.6, .2, .86), ink, 0, 7, 0);
  const banner = canvasTexture(1024, 150, (ctx) => {
    ctx.fillStyle = "#fff6df"; ctx.fillRect(0, 0, 1024, 150);
    for (let i = 0; i < 128; i++) { ctx.fillStyle = (i + (i >> 6)) % 2 ? "#232c4d" : "#fff6df"; ctx.fillRect((i % 64) * 16, i < 64 ? 0 : 134, 16, 16); }
    ctx.fillStyle = "#e2392f"; ctx.font = "900 86px Unbounded, 'Arial Black', sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("CINDER BAY", 512, 79);
  });
  mesh(arch, new THREE.PlaneGeometry(7.4, 1.08), toon(0xffffff, { map: banner, emissive: "#333333" }), 0, 6, .3);
  return { gates, amber, reached, missed };
}

export function addCones(scene) {
  const body = new THREE.ConeGeometry(.19, .62, 14), foot = new THREE.BoxGeometry(.44, .05, .44), ring = new THREE.CylinderGeometry(.095, .135, .13, 14);
  const orange = toon("#ff5a1f", { emissive: "#4a1000" }), white = toon("#ffffff");
  return conePositions.map(({ distance, lateral }) => {
    const cones = [-1.35, -.45, .45, 1.35].map((x) => {
      const cone = new THREE.Group();
      cone.home = lateral + x;
      cone.position.set(worldX(distance, cone.home), roadY(distance) + .03, -distance);
      cone.home3 = cone.position.clone();
      outlined(cone, body, orange, 0, .34, 0);
      outlined(cone, foot, orange, 0, .03, 0);
      mesh(cone, ring, white, 0, .36, 0);
      cone.spin = null;
      scene.add(cone);
      return cone;
    });
    return { distance, lateral, cones, done: false };
  });
}

function vehicle(kind) {
  const group = new THREE.Group();
  const wide = kind === "car" ? 1.62 : 1.72;
  const slab = (points, width, bevel = .07) => {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(points.map((p) => new THREE.Vector2(...p))), { depth: width - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 6 });
    return g.translate(0, 0, -width / 2 + bevel).rotateY(-Math.PI / 2);
  };
  const paint = toon({ car: "#e84a3c", van: "#f4f1e4", truck: "#4c86e8" }[kind]);
  const glass = toon("#1d3f73", { emissive: "#12335f" }), dark = toon("#222b45"), chrome = toon("#dfe7f2"), glow = toon("#fff4c4", { emissive: "#c9a94a" });
  // Side profiles; the nose points toward +z, at the rider.
  if (kind === "car") {
    outlined(group, slab([[-1.9, .3], [1.9, .3], [1.95, .74], [1.1, .86], [-1.8, .9], [-1.95, .7]], wide), paint);
    outlined(group, slab([[-1.55, .84], [1.05, .84], [.45, 1.4], [-1.1, 1.42]], wide - .2), glass);
    outlined(group, slab([[-1.12, 1.38], [.46, 1.38], [.4, 1.47], [-1.05, 1.48]], wide - .2, .03), paint);
  } else if (kind === "van") {
    outlined(group, slab([[-2, .32], [2, .32], [2.05, .95], [1.62, 1.95], [-1.95, 2], [-2.02, .9]], wide), paint);
    mesh(group, slab([[-1.7, 1.12], [1.62, 1.12], [1.4, 1.7], [-1.7, 1.7]], wide + .03, .02), glass);
    outlined(group, slab([[-2.03, .72], [2.06, .72], [2.06, .86], [-2.03, .86]], wide + .03, .02), toon("#ff9a2e"));
  } else {
    outlined(group, slab([[.45, .34], [1.75, .34], [1.8, .95], [1.5, 1.82], [.5, 1.86]], wide), paint);
    mesh(group, slab([[.72, 1.06], [1.62, 1.06], [1.42, 1.64], [.72, 1.64]], wide + .03, .02), glass);
    outlined(group, slab([[-2, .56], [.4, .56], [.4, .68], [-2, .68]], wide), chrome);
    outlined(group, slab([[-1.98, .7], [.36, .7], [.36, 1.02], [-1.98, 1.02]], wide), paint);
    for (const [x, y, z, r] of [[-.38, 1.1, -.5, .42], [.35, 1.12, -.9, .46], [-.2, 1.1, -1.45, .4]]) mesh(group, new THREE.IcosahedronGeometry(r, 2), toon("#f7a531"), x, y, z);
  }
  const nose = kind === "truck" ? 1.8 : 2;
  const screen = kind === "car" ? [1.28, .42, 1.13, .8, .82] : [1.42, .62, 1.42, kind === "van" ? 1.89 : 1.72, .33];
  const front = outlined(group, new THREE.PlaneGeometry(screen[0], screen[1]), glass, 0, screen[2], screen[3]);
  front.rotation.x = -screen[4];
  for (const x of [-.56, .56]) outlined(group, new THREE.SphereGeometry(.13, 12, 8), glow, x, .66, nose - .02).scale.z = .5;
  outlined(group, new THREE.BoxGeometry(wide + .02, .16, .14), dark, 0, .38, nose);
  mesh(group, new THREE.BoxGeometry(.5, .14, .02), chrome, 0, .56, nose + .05);
  const tyre = new THREE.CylinderGeometry(.31, .31, .2, 18).rotateZ(Math.PI / 2), hub = new THREE.CylinderGeometry(.16, .16, .22, 10).rotateZ(Math.PI / 2);
  const wheels = [];
  for (const x of [-wide / 2 + .06, wide / 2 - .06]) {
    for (const z of [-1.25, 1.22]) {
      const w = outlined(group, tyre, dark, x, .31, z);
      mesh(w, hub, chrome);
      wheels.push(w);
    }
  }
  return { group, wheels };
}

export function addTraffic(scene) {
  return trafficPositions.map(({ meet, kind, lateral }) => {
    const { group, wheels } = vehicle(kind);
    group.visible = false;
    scene.add(group);
    const car = { meet, lateral, group, passed: false, at: meet };
    // Each vehicle's place depends on the player's, so it always meets them at the same spot.
    car.place = (distance) => {
      car.at = meet + (meet - distance) * .55;
      group.visible = distance > meet - 230 && distance < meet + 40;
      if (!group.visible) return;
      group.position.set(worldX(car.at, lateral), roadY(car.at), -car.at);
      group.rotation.set(Math.atan(roadSlope(car.at)), -Math.atan(roadTangent(car.at)), 0, "YXZ");
      for (const wheel of wheels) wheel.rotation.x = -car.at / .31;
    };
    return car;
  });
}

export { cliffEdge };
