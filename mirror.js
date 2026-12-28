import * as THREE from "three";

// Renders the scene as seen in the flooded road. The mirror plane follows the slope under the rider.
export function createMirror(renderer, scene) {
  const target = new THREE.WebGLRenderTarget(640, 360, { type: THREE.HalfFloatType });
  target.texture.wrapS = target.texture.wrapT = THREE.MirroredRepeatWrapping;
  const eye = new THREE.PerspectiveCamera();
  const matrix = new THREE.Matrix4();
  const plane = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4();
  const view = new THREE.Vector3(), aim = new THREE.Vector3(), origin = new THREE.Vector3(), turn = new THREE.Matrix4();
  const hidden = [];
  const mirror = { texture: target.texture, matrix, rider: new THREE.Vector3(), wake: new THREE.Vector3(), scale: .5 };

  mirror.hide = (...objects) => hidden.push(...objects);
  mirror.resize = (width, height) => target.setSize(Math.max(64, Math.round(width * mirror.scale)), Math.max(64, Math.round(height * mirror.scale)));
  mirror.render = (camera, point, normal) => {
    camera.updateMatrixWorld();
    origin.setFromMatrixPosition(camera.matrixWorld);
    view.subVectors(point, origin);
    if (view.dot(normal) > 0) return;
    view.reflect(normal).negate().add(point);
    turn.extractRotation(camera.matrixWorld);
    aim.set(0, 0, -1).applyMatrix4(turn).add(origin);
    aim.subVectors(point, aim).reflect(normal).negate().add(point);
    eye.position.copy(view);
    eye.up.set(0, 1, 0).applyMatrix4(turn).reflect(normal);
    eye.lookAt(aim);
    eye.near = camera.near; eye.far = camera.far;
    eye.updateMatrixWorld();
    eye.projectionMatrix.copy(camera.projectionMatrix);
    matrix.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);
    // Cut away everything under the water with a slanted near plane.
    plane.setFromNormalAndCoplanarPoint(normal, point).applyMatrix4(eye.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const p = eye.projectionMatrix.elements;
    q.set((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    p[2] = clip.x; p[6] = clip.y; p[10] = clip.z + 1; p[14] = clip.w;
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();

    const before = hidden.map((object) => object.visible);
    hidden.forEach((object) => { object.visible = false; });
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, eye);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = shadows;
    hidden.forEach((object, index) => { object.visible = before[index]; });
  };
  return mirror;
}
