import * as THREE from "three";
import { routeGLSL } from "./route.js";

export const sunDirection = new THREE.Vector3(.56, .70, .44).normalize();
export const clock = { value: 0 };

export const noise = `
  float hash21(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * .1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float noise2(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1, 0)), u.x),
               mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = .5;
    for (int i = 0; i < 5; i++) { v += a * noise2(p); p = p * 2.03 + 17.1; a *= .5; }
    return v;
  }
  vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
`;

// Grass and terrain share this, so tufts melt into the hill they stand on.
const groundTone = `
  uniform float clock;
  float cloudShade(vec2 p) {
    return smoothstep(.46, .60, noise2(p * .0125 + vec2(clock * .012, 3.0)) * .72 + noise2(p * .043) * .28);
  }
  vec3 groundTone(vec2 p) {
    float broad = noise2(p * .034);
    float mid = noise2(p * .15 + 9.0);
    float dab = noise2(p * vec2(1.25, .46) + mid * 2.0);
    vec3 c = mix(lin(vec3(.24, .54, .20)), lin(vec3(.52, .76, .23)), smoothstep(.25, .75, broad * .65 + mid * .35));
    c = mix(c, lin(vec3(.70, .86, .32)), smoothstep(.62, .70, dab) * .55);
    c = mix(c, lin(vec3(.16, .43, .22)), smoothstep(.36, .28, dab) * .55);
    return c * mix(vec3(.50, .66, .80), vec3(1.0), cloudShade(p));
  }
`;

const ramp = (() => {
  const data = new Uint8Array(64);
  const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < 64; i++) data[i] = 255 * (.80 * step(.50, .57, i / 63) + .20 * step(.76, .84, i / 63));
  const texture = new THREE.DataTexture(data, 64, 1, THREE.RedFormat);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
})();

// A cel-shaded material with optional painted detail spliced into its shader.
export function toon(color, options = {}, patch = null) {
  const surface = new THREE.MeshToonMaterial({ color, gradientMap: ramp, ...options });
  if (patch) {
    surface.customProgramCacheKey = () => patch.name;
    surface.onBeforeCompile = (shader) => {
      shader.uniforms.clock = clock;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>
          varying vec3 spot; varying vec3 root; ${patch.vertexHead ?? ""}`)
        .replace("#include <project_vertex>", `${patch.bend ?? ""}
          #include <project_vertex>
          vec4 placed = vec4(transformed, 1.0), base = vec4(0, 0, 0, 1);
          #ifdef USE_INSTANCING
            placed = instanceMatrix * placed; base = instanceMatrix * base;
          #endif
          spot = (modelMatrix * placed).xyz; root = (modelMatrix * base).xyz; ${patch.vertex ?? ""}`);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>
          varying vec3 spot; varying vec3 root; ${noise} ${groundTone} ${patch.head ?? ""}`)
        .replace("#include <color_fragment>", `#include <color_fragment>
          ${patch.color ?? ""}`)
        .replace("#include <normal_fragment_begin>", `#include <normal_fragment_begin>
          ${patch.flatLight ? "normal = normalize(vNormal);" : ""}`)
        .replace("#include <opaque_fragment>", `${patch.light ?? ""}
          #include <opaque_fragment>`);
    };
  }
  return surface;
}

export const outline = new THREE.MeshBasicMaterial({ color: "#14203f", side: THREE.BackSide });
outline.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>
    vec3 outward = normalize(normalMatrix * normal);
    gl_Position.xy += outward.xy * vec2(projectionMatrix[0][0], projectionMatrix[1][1]) * min(.011, .0028 * gl_Position.w);`);
};

const sway = `
  #ifdef USE_INSTANCING
    vec3 stand = instanceMatrix[3].xyz;
  #else
    vec3 stand = vec3(0.0);
  #endif
`;

export const terrainMaterial = () => toon(0xffffff, {}, {
  name: "terrain",
  vertexHead: "attribute vec3 mask; varying vec3 zone;",
  vertex: "zone = mask;",
  head: "varying vec3 zone;",
  color: `
    float grit = noise2(spot.xz * 1.7), lump = noise2(spot.xz * .42);
    vec3 tone = groundTone(spot.xz);
    vec3 dirt = mix(lin(vec3(.52, .47, .43)), lin(vec3(.72, .63, .50)), grit) * mix(vec3(.55,.68,.80), vec3(1.0), cloudShade(spot.xz));
    float peb = noise2(spot.xz * 7.5);
    float nearby = 1.0 - smoothstep(14.0, 45.0, length(spot - cameraPosition));
    dirt *= 1.0 + nearby * (.42 * smoothstep(.68, .74, peb) - .28 * smoothstep(.30, .24, peb));
    float bare = smoothstep(.42, .56, zone.x + (lump - .5) * .7 + (grit - .5) * .3);
    tone = mix(tone, dirt, bare);
    vec3 sand = mix(lin(vec3(.93, .86, .67)), lin(vec3(.82, .72, .52)), lump);
    tone = mix(tone, sand, smoothstep(.45, .55, zone.y + (lump - .5) * .35));
    diffuseColor.rgb = tone;`,
});

export const grassMaterial = () => toon(0xffffff, { side: THREE.DoubleSide }, {
  name: "grass",
  flatLight: true,
  vertexHead: "uniform float clock; varying float tip;",
  bend: `${sway}
    float gust = sin(clock * 2.3 + stand.x * .21 + stand.z * .17) * .6 + sin(clock * 5.1 + stand.z * .6) * .25;
    transformed.x += gust * position.y * position.y * .42;`,
  vertex: "tip = position.y;",
  head: "varying float tip;",
  color: "diffuseColor.rgb = groundTone(root.xz) * mix(.72, 1.34, clamp(tip, 0.0, 1.0)) * diffuseColor.rgb;",
});

export const flowerMaterial = () => toon(0xffffff, { side: THREE.DoubleSide, emissive: "#554f55" }, {
  name: "flower",
  flatLight: true,
  vertexHead: "uniform float clock;",
  bend: `${sway}
    float gust = sin(clock * 2.3 + stand.x * .21 + stand.z * .17) * .6 + sin(clock * 5.1 + stand.z * .6 + position.x * 9.0) * .3;
    transformed.x += gust * position.y * .22;`,
});

// Loose petals drifting on the wind. They wrap around the camera, so the air is always full.
export function createPetals(random) {
  const count = 170, seeds = new Float32Array(count * 3);
  for (let i = 0; i < seeds.length; i++) seeds[i] = random();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(seeds, 3));
  const petals = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms: { clock, tall: { value: 600 } }, transparent: true, depthWrite: false,
    vertexShader: `uniform float clock, tall; varying float spin, tint;
      void main() {
        vec3 box = vec3(34.0, 13.0, 46.0);
        vec3 p = position * box + vec3(clock * 1.9, -clock * .55, clock * .7);
        p.y += sin(clock * 1.6 + position.x * 40.0) * .5; p.x += sin(clock * 1.1 + position.z * 50.0) * .8;
        vec3 centre = cameraPosition + vec3(0.0, 2.0, -16.0);
        p = centre + mod(p - centre, box) - box * .5;
        vec4 view = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = clamp(.11 * projectionMatrix[1][1] * tall * .5 / max(1.0, -view.z), 2.0, 22.0);
        spin = clock * (1.5 + position.y * 3.0) + position.x * 30.0; tint = position.z;
      }`,
    fragmentShader: `varying float spin, tint;
      void main() {
        vec2 p = gl_PointCoord - .5; float c = cos(spin), s = sin(spin);
        p = mat2(c, s, -s, c) * p; p.y *= 1.5 + 1.3 * abs(sin(spin * .7));
        if (length(p) > .46) discard;
        gl_FragColor = vec4(mix(vec3(1.0, .62, .72), vec3(1.0, .95, .93), tint), .95);
        #include <colorspace_fragment>
      }`,
  }));
  petals.frustumCulled = false;
  return petals;
}

export const leafMaterial = (map) => toon(0xffffff, { map, alphaTest: .5, side: THREE.DoubleSide, vertexColors: true }, {
  name: "leaf",
  flatLight: true,
  vertexHead: "uniform float clock;",
  bend: `${sway}
    transformed.x += sin(clock * 1.7 + stand.z * .3 + position.y * 1.4) * .035 * position.y;
    transformed.y += sin(clock * 2.9 + stand.x + position.x * 3.0) * .018;`,
  color: "diffuseColor.rgb *= mix(vec3(.62, .74, .86), vec3(1.0), cloudShade(root.xz));",
});

export const roadMaterial = () => toon(0xffffff, {}, {
  name: "road",
  vertexHead: "attribute vec2 lane; varying vec2 track;",
  vertex: "track = lane;",
  head: `varying vec2 track;
    float line(float x, float at, float half_) {
      float soft = max(fwidth(x), .004);
      return 1.0 - smoothstep(half_ - soft, half_ + soft, abs(x - at));
    }`,
  color: `
    float lat = track.x, far = track.y;
    float speck = noise2(track * vec2(24.0, 24.0));
    float brush = noise2(vec2(lat * 5.0, far * .10)) * .6 + noise2(vec2(lat * 13.0 + 5.0, far * .22)) * .4;
    vec3 tar = mix(lin(vec3(.31, .33, .40)), lin(vec3(.45, .46, .53)), smoothstep(.2, .8, brush));
    float tyre = exp(-pow((abs(abs(lat) - 1.95) - .72) * 3.2, 2.0));
    tar *= 1.0 - .20 * tyre * smoothstep(.3, .7, noise2(vec2(lat * 3.0, far * .05)));
    float crack = abs(noise2(track * vec2(.9, .33) + noise2(track * 1.7) * .7) - .5);
    float close = 1.0 - smoothstep(18.0, 60.0, length(spot - cameraPosition));
    tar *= 1.0 - .42 * close * (1.0 - smoothstep(.004, .016, crack));
    tar *= 1.0 + (speck - .5) * .34 * close;
    float worn = smoothstep(.16, .34, noise2(track * vec2(7.0, 1.6)) * .75 + speck * .25);
    vec3 yellow = lin(vec3(1.0, .74, .10)), chalk = lin(vec3(.95, .96, .95));
    tar = mix(tar, yellow, line(lat, 0.0, .105) * worn);
    tar = mix(tar, chalk, (line(lat, -3.62, .065) + line(lat, 3.62, .065)) * worn);
    diffuseColor.rgb = tar * mix(vec3(.62, .72, .84), vec3(1.0), cloudShade(spot.xz));`,
});

export function createSeaMaterial(fog) {
  return new THREE.ShaderMaterial({
    uniforms: { clock, mist: { value: fog.color }, density: { value: fog.density } },
    vertexShader: `
      varying vec3 world;
      void main() { world = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0); }`,
    fragmentShader: `
      uniform float clock, density; uniform vec3 mist; varying vec3 world;
      ${noise} ${routeGLSL}
      void main() {
        vec2 p = world.xz;
        float shore = shoreDistance(p);
        float reef = fbm(p * .0085 + 4.0);
        float deep = clamp(smoothstep(4.0, 150.0, shore + (reef - .5) * 210.0), 0.0, 1.0);
        vec3 c = mix(lin(vec3(.36, .86, .80)), lin(vec3(.08, .52, .78)), smoothstep(0.0, .55, deep));
        c = mix(c, lin(vec3(.05, .30, .66)), smoothstep(.55, 1.0, deep));
        float swell = noise2(p * vec2(.05, .16) + vec2(clock * .12, clock * .22));
        c = mix(c, c * 1.35 + .02, smoothstep(.60, .66, swell) * .5);
        float pulse = sin(clock * .7 + noise2(p * .06) * 5.0) * 2.4;
        float surf = smoothstep(3.4, 0.0, abs(shore - 3.0 - pulse)) + .7 * smoothstep(1.7, 0.0, abs(shore - 13.0 - pulse * 1.8));
        float bars = smoothstep(.012, .0, abs(reef - .5)) * smoothstep(20.0, 60.0, shore) * .5;
        float lace = noise2(p * .55 + clock * .25);
        c = mix(c, vec3(.93, 1.0, 1.0), clamp((surf + bars) * smoothstep(.25, .6, lace), 0.0, 1.0));
        float glint = smoothstep(.79, .84, noise2(p * vec2(.32, .9) + vec2(clock * .5, -clock * .6)));
        c += glint * .45;
        float range = length(world - cameraPosition) * density;
        c = mix(c, mist, 1.0 - exp(-range * range));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

// Flooded road. The mirror texture is a real second view of the scene, rendered from under the road.
export function createPuddleMaterial(fog, mirror) {
  return new THREE.ShaderMaterial({
    uniforms: {
      clock, mirror: { value: mirror.texture }, project: { value: mirror.matrix }, rider: { value: mirror.rider }, wake: { value: mirror.wake },
      mist: { value: fog.color }, density: { value: fog.density },
    },
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    vertexShader: `
      uniform mat4 project; varying vec3 world; varying vec2 sheet; varying vec4 bounce;
      void main() {
        world = (modelMatrix * vec4(position, 1.0)).xyz; sheet = uv;
        bounce = project * vec4(world, 1.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
      }`,
    fragmentShader: `
      uniform float clock, density; uniform vec3 mist, rider, wake; uniform sampler2D mirror;
      varying vec3 world; varying vec2 sheet; varying vec4 bounce;
      ${noise}
      void main() {
        vec2 p = world.xz;
        float ragged = length(sheet) + .34 * (noise2(p * .55) - .5) + .16 * (noise2(p * 1.9) - .5);
        float water = 1.0 - smoothstep(.80, .835, ragged);
        float damp = 1.0 - smoothstep(.84, 1.0, ragged);
        vec2 wave = vec2(noise2(p * 1.5 + clock * .7), noise2(p * 1.5 + 31.0 - clock * .6)) - .5;
        vec2 away = p - rider.xz;
        float reach = length(away);
        float ring = sin(reach * 9.0 - clock * 15.0) * exp(-reach * .75) * wake.x;
        // Trailing V behind the board.
        vec2 back = -normalize(wake.yz + 1e-4);
        float along = dot(away, back), side = abs(dot(away, vec2(-back.y, back.x)));
        float vee = exp(-pow((side - along * .24 - .1) * 5.0, 2.0)) * step(0.0, along) * exp(-along * .22) * wake.x;
        vec2 shift = wave * .010 + away / max(reach, .1) * (ring * .016 + vee * .03);
        vec2 at = bounce.xy / bounce.w + shift;
        vec3 seen = texture2D(mirror, at).rgb;
        vec2 beyond = abs(at - .5) - .5;
        seen = mix(seen, lin(vec3(.62, .82, .97)), smoothstep(0.0, .07, max(beyond.x, beyond.y)));
        vec3 eye = normalize(cameraPosition - world);
        float fresnel = mix(.82, 1.0, pow(1.0 - max(eye.y, 0.0), 3.0));
        vec3 c = mix(lin(vec3(.10, .17, .29)), seen * vec3(.90, .97, 1.06), fresnel);
        float foam = smoothstep(.55, .9, vee + max(ring, 0.0) * .5) * smoothstep(.35, .6, noise2(p * 9.0));
        c = mix(c, vec3(.92, .98, 1.0), foam * .8);
        c = mix(c, vec3(.85, .95, 1.0), smoothstep(.018, .0, abs(ragged - .80)) * .28);
        float range = length(world - cameraPosition) * density;
        c = mix(c, mist, 1.0 - exp(-range * range));
        float alpha = max(water * .90, damp * .46);
        c = mix(lin(vec3(.10, .13, .20)), c, water);
        gl_FragColor = vec4(c, alpha);
        #include <colorspace_fragment>
      }`,
  });
}

// Paints a full sky once at load: gradient, high wisps, thousands of cloud puffs, then blue mountains.
export function createSky(renderer, random) {
  const width = Math.min(6144, renderer.capabilities.maxTextureSize), height = width / 4;
  const target = new THREE.WebGLRenderTarget(width, height, { depthBuffer: false });
  target.texture.wrapS = THREE.RepeatWrapping;
  const flat = new THREE.OrthographicCamera(0, 360, 90, 0, -1, 1);
  const stage = new THREE.Scene();
  const cover = new THREE.PlaneGeometry(360, 90).translate(180, 45, 0);
  const pass = `varying vec2 at; void main() { at = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
  const plate = (fragmentShader, order) => {
    const m = new THREE.Mesh(cover, new THREE.ShaderMaterial({ vertexShader: pass, fragmentShader, transparent: true, depthTest: false, depthWrite: false }));
    m.renderOrder = order; m.frustumCulled = false;
    stage.add(m);
  };
  plate(`varying vec2 at; ${noise}
    void main() {
      float h = at.y / 90.0;
      vec3 c = mix(vec3(.55, .84, .98), vec3(.17, .55, .94), smoothstep(0.0, .22, h));
      c = mix(c, vec3(.045, .27, .76), smoothstep(.14, .52, h));
      c = mix(c, vec3(.02, .15, .56), smoothstep(.5, 1.0, h));
      float a = radians(at.x), e = radians(max(at.y, 6.0));
      vec2 q = vec2(sin(a), cos(a)) / tan(e);
      q = mat2(.8, .6, -.6, .8) * q;
      float wisp = fbm(q * vec2(1.3, 6.5) + fbm(q * 1.6) * 2.2);
      wisp *= smoothstep(.36, .62, fbm(q * .9 + 7.0));
      c = mix(c, vec3(.90, .96, 1.0), smoothstep(.25, .50, wisp) * .62 * smoothstep(.10, .3, h));
      gl_FragColor = vec4(c, 1.0);
    }`, 0);

  const puffs = [];
  const puff = (x, y, r, tone, haze) => {
    for (const wrap of [-360, 0, 360]) if (x + wrap > -30 && x + wrap < 390) puffs.push([x + wrap, y, r, random() * 90, tone, haze]);
  };
  function cloud(x, base, wide, tall, haze) {
    const balls = [];
    const towers = 3 + Math.floor(wide / 6);
    for (let t = 0; t < towers; t++) {
      const across = (t + .5 + (random() - .5) * .7) / towers * 2 - 1;
      const peak = tall * (1 - across * across * .72) * (.5 + random() * .6);
      const girth = wide / towers * (.8 + random() * .55);
      const steps = Math.ceil(peak / (girth * .22)) + 3;
      for (let s = 0; s < steps; s++) {
        const up = s / (steps - 1);
        const span = girth * (1.05 - up * .62);
        for (let k = 0; k < 3; k++) {
          const r = girth * (.60 - up * .20) * (.45 + random() * .75);
          balls.push([x + across * wide * .5 + (random() * 2 - 1) * span, base + up * peak + random() * r * .4, r, up * peak / tall]);
        }
      }
    }
    balls.sort((a, b) => (b[1] + b[2] * .7) - (a[1] + a[2] * .7) + (random() - .5) * .5);
    for (const [bx, by, r, tone] of balls) puff(bx, by, r, tone, haze);
  }
  for (let i = 0; i < 34; i++) cloud(i * 10.6 + random() * 6, .4 + random() * 1.5, 9 + random() * 10, 3 + random() * 6, .55);
  for (let i = 0; i < 15; i++) cloud(i * 24 + random() * 9, 1 + random() * 2, 17 + random() * 13, 12 + random() * 17, .16);
  for (let i = 0; i < 16; i++) cloud(random() * 360, 24 + random() * 22, 4 + random() * 7, 1.6 + random() * 2.6, 0);
  const quad = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(2, 2));
  quad.instanceCount = puffs.length;
  quad.setAttribute("ball", new THREE.InstancedBufferAttribute(new Float32Array(puffs.flatMap((p) => p.slice(0, 4))), 4));
  quad.setAttribute("tint", new THREE.InstancedBufferAttribute(new Float32Array(puffs.flatMap((p) => p.slice(4))), 2));
  const clouds = new THREE.Mesh(quad, new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false,
    vertexShader: `attribute vec4 ball; attribute vec2 tint; varying vec2 p; varying vec3 info; varying float up;
      void main() {
        p = position.xy * 1.5; info = vec3(ball.w, tint);
        vec2 q = ball.xy + p * ball.z * vec2(1.0 / cos(radians(clamp(ball.y, 0.0, 70.0))), 1.0);
        up = q.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 0.0, 1.0);
      }`,
    fragmentShader: `varying vec2 p; varying vec3 info; varying float up; ${noise}
      void main() {
        float lumps = fbm(p * 1.55 + info.x);
        float r = length(p) + (lumps - .48) * .72;
        float alpha = 1.0 - smoothstep(.86, .93, r);
        if (alpha < .01) discard;
        vec3 n = vec3(p + (vec2(fbm(p * 1.7 + info.x + 9.0), lumps) - .48) * .55, 0.0);
        n.z = sqrt(max(0.0, 1.0 - dot(n.xy, n.xy)));
        float light = dot(n, normalize(vec3(.52, .74, .42))) + (info.y - .40) * .85;
        vec3 c = mix(vec3(.55, .71, .92), vec3(.77, .88, .985), smoothstep(-.12, .02, light));
        c = mix(c, vec3(.945, .975, 1.0), smoothstep(.20, .32, light));
        c = mix(c, vec3(1.0), smoothstep(.55, .66, light));
        c = mix(c, vec3(.66, .87, .985), info.z + (1.0 - info.z) * .62 * smoothstep(9.0, 0.0, up));
        gl_FragColor = vec4(c, alpha);
      }`,
  }));
  clouds.frustumCulled = false;
  clouds.renderOrder = 1;
  stage.add(clouds);
  plate(`varying vec2 at; ${noise}
    float ridge(float x, float size, float seed) {
      float t = x / 360.0 * 6.28318;
      vec2 q = vec2(cos(t), sin(t)) * size + seed;
      return fbm(q) * .75 + fbm(q * 4.0) * .25;
    }
    void main() {
      vec4 c = vec4(0.0);
      for (int i = 0; i < 3; i++) {
        float f = float(i);
        float top = (ridge(at.x, 3.0 + f * 2.2, 11.0 * f + 2.0) - .20 - f * .05) * (10.5 - f * 2.9);
        float cover = smoothstep(0.0, .07, top - at.y);
        float face = fbm(vec2(at.x * 1.4, (at.y - top) * 1.8) + f * 8.0);
        vec3 tone = mix(vec3(.50, .76, .94), vec3(.27, .57, .76), f * .5);
        tone = mix(tone, tone * vec3(.84, .92, .97), smoothstep(.45, .55, face));
        tone = mix(vec3(.66, .88, .97), tone, smoothstep(0.0, 1.9, at.y));
        c = mix(c, vec4(tone, 1.0), cover);
      }
      gl_FragColor = c;
    }`, 2);
  renderer.setRenderTarget(target);
  renderer.render(stage, flat);
  renderer.setRenderTarget(null);
  quad.dispose();

  const dome = new THREE.Mesh(new THREE.SphereGeometry(2400, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { painting: { value: target.texture }, clock },
    vertexShader: `varying vec3 ray; void main() { ray = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D painting; uniform float clock; varying vec3 ray;
      void main() {
        vec3 r = normalize(ray);
        vec2 at = vec2(atan(r.x, -r.z) / 6.283185 + .5, max(asin(clamp(r.y, -1.0, 1.0)) / 1.570796, .001));
        gl_FragColor = vec4(pow(textureLod(painting, at, 0.0).rgb, vec3(2.2)), 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  dome.frustumCulled = false;
  dome.renderOrder = -100;
  return dome;
}

export function makeLeafTexture(random, needles) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d");
  for (let i = 0; i < (needles ? 230 : 150); i++) {
    const angle = random() * 6.283, reach = Math.sqrt(random()) * 92;
    ctx.save();
    ctx.translate(128 + Math.cos(angle) * reach, 128 + Math.sin(angle) * reach);
    ctx.rotate(angle + (random() - .5) * 1.5);
    const shade = Math.round(200 + random() * 55);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.beginPath();
    if (needles) ctx.ellipse(8, 0, 24, 3.4, 0, 0, 7);
    else ctx.ellipse(6, 0, 19, 9.5, 0, 0, 7);
    ctx.fill();
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
