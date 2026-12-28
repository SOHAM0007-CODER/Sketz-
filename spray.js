import * as THREE from "three";

export function createRideSpray(scene, random) {
  const count = 620;
  const particles = Array.from({ length: count }, () => ({
    age: 0, life: 0, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, wet: false,
  }));
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const opacity = new Float32Array(count);
  const tint = new Float32Array(count);
  const positionAttribute = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  const sizeAttribute = new THREE.BufferAttribute(sizes, 1).setUsage(THREE.DynamicDrawUsage);
  const opacityAttribute = new THREE.BufferAttribute(opacity, 1).setUsage(THREE.DynamicDrawUsage);
  const tintAttribute = new THREE.BufferAttribute(tint, 1).setUsage(THREE.DynamicDrawUsage);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", positionAttribute);
  geometry.setAttribute("size", sizeAttribute);
  geometry.setAttribute("opacity", opacityAttribute);
  geometry.setAttribute("wetness", tintAttribute);
  const height = { value: 600 };
  const cloud = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms: { height },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float height;
      attribute float size;
      attribute float opacity;
      attribute float wetness;
      varying float fade;
      varying float water;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = clamp(size * projectionMatrix[1][1] * height * .5 / max(1.0, -view.z), 1.0, 40.0);
        fade = opacity;
        water = wetness;
      }
    `,
    fragmentShader: `
      varying float fade;
      varying float water;
      void main() {
        float disc = 1.0 - smoothstep(mix(.02, .34, water), .5, length(gl_PointCoord - .5));
        vec3 tint = mix(vec3(.60, .55, .50), vec3(.86, .96, 1.0), water);
        gl_FragColor = vec4(tint, disc * fade);
        #include <colorspace_fragment>
      }
    `,
  }));
  cloud.frustumCulled = false;
  cloud.visible = false;
  scene.add(cloud);
  let cursor = 0;

  // push is the rider's own velocity, so spray hangs in the air beside the board.
  function burst(x, y, z, amount, wet, power, push = [0, 0, 0]) {
    for (let index = 0; index < amount; index++) {
      const particle = particles[cursor];
      cursor = (cursor + 1) % count;
      particle.x = x + (random() - .5) * .22;
      particle.y = y + random() * .14;
      particle.z = z + (random() - .5) * .44;
      const out = random() < .5 ? -1 : 1;
      particle.dx = push[0] + (wet ? out * (.5 + random() * 2.2) : (random() - .5) * 1.9) * power;
      particle.dy = (wet ? .5 + random() * 2.1 : .32 + random() * .92) * power;
      particle.dz = push[2] + (.16 + random() * 1.02) * power;
      particle.wet = wet;
      particle.age = 0;
      particle.life = wet ? .23 + random() * .45 : .31 + random() * .53;
    }
  }

  function update(delta) {
    let live = false;
    for (let index = 0; index < count; index++) {
      const particle = particles[index];
      particle.age += delta;
      if (particle.age >= particle.life) {
        opacity[index] = 0;
        continue;
      }
      live = true;
      const progress = particle.age / particle.life;
      particle.x += particle.dx * delta;
      particle.y += particle.dy * delta;
      particle.z += particle.dz * delta;
      particle.dy -= (particle.wet ? 7.5 : 1.3) * delta;
      const vertex = index * 3;
      positions[vertex] = particle.x;
      positions[vertex + 1] = particle.y;
      positions[vertex + 2] = particle.z;
      sizes[index] = particle.wet ? .028 + (index % 7 === 0 ? .05 : .014) * (1 + progress) : .1 + progress * .34;
      opacity[index] = (1 - progress) * (particle.wet ? .95 : .5);
      tint[index] = Number(particle.wet);
    }
    cloud.visible = live;
    positionAttribute.needsUpdate = sizeAttribute.needsUpdate = opacityAttribute.needsUpdate = tintAttribute.needsUpdate = live;
  }

  return {
    burst, update,
    resize(drawHeight) { height.value = drawHeight; },
    reset() {
      for (const particle of particles) particle.life = 0;
      cloud.visible = false;
    },
  };
}
