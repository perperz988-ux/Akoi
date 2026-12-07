// Real-time sun shadows: an orthographic depth pass centred on the player (layer 1 = casters),
// sampled with 3×3 PCF by every terrain/vegetation/ocean shader through U.uShadow*.
import * as THREE from 'three';
import { U } from './render';

export const SHADOW_LAYER = 1;

export class Shadows {
  rt: THREE.WebGLRenderTarget | null = null;
  cam = new THREE.OrthographicCamera(-40, 40, 40, -40, 1, 600);
  // depth only, real (unflattened) geometry: the shaders look shadows up at real world positions
  private mat = new THREE.ShaderMaterial({
    vertexShader: `void main(){ vec4 p = vec4(position, 1.0);
      #ifdef USE_INSTANCING
        p = instanceMatrix * p;
      #endif
      gl_Position = projectionMatrix * viewMatrix * modelMatrix * p; }`,
    fragmentShader: `void main(){ gl_FragColor = vec4(1.0); }`,
    side: THREE.DoubleSide, colorWrite: false,
  });
  private bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  size = 0; extent = 40;
  private frame = 0;

  configure(quality: number, enabled: boolean) {
    const size = !enabled || quality === 0 ? 0 : quality === 1 ? 1024 : 2048;
    this.extent = quality >= 2 ? 60 : 38;
    if (size === this.size) return;
    this.rt?.dispose(); this.rt = null; this.size = size;
    U.uShadowOn.value = 0;
    if (!size) return;
    const dt = new THREE.DepthTexture(size, size);
    dt.type = THREE.UnsignedIntType;
    this.rt = new THREE.WebGLRenderTarget(size, size, { depthTexture: dt, depthBuffer: true });
    this.rt.texture.generateMipmaps = false;
    dt.minFilter = dt.magFilter = THREE.NearestFilter;
    U.uShadow.value = dt;
    U.uShadowTexel.value = 1 / size;
    this.cam.layers.set(SHADOW_LAYER);
  }

  /** Renders the depth map. `center` is the player position, `sun` the unit sun direction. */
  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, center: THREE.Vector3, sun: THREE.Vector3, sunUp: number, lowFps: boolean) {
    if (!this.rt || sunUp < 0.02) { U.uShadowOn.value = 0; return; }
    this.frame++;
    if (lowFps && this.frame % 2) return; // every other frame on slow devices
    const e = this.extent, c = this.cam;
    c.left = -e; c.right = e; c.top = e; c.bottom = -e;
    // stable light-space basis + texel snapping to avoid shimmering
    const helper = Math.abs(sun.y) < 0.95 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const right = new THREE.Vector3().crossVectors(helper, sun).normalize();
    const upL = new THREE.Vector3().crossVectors(sun, right).normalize();
    const texel = (2 * e) / this.size;
    const cx = center.dot(right), cy = center.dot(upL);
    const snapped = center.clone().addScaledVector(right, Math.round(cx / texel) * texel - cx).addScaledVector(upL, Math.round(cy / texel) * texel - cy);
    c.position.copy(snapped).addScaledVector(sun, 250);
    c.up.copy(upL);
    c.lookAt(snapped);
    c.near = 50; c.far = 450;
    c.updateProjectionMatrix(); c.updateMatrixWorld();
    const prevOverride = scene.overrideMaterial, prevBg = scene.background;
    scene.overrideMaterial = this.mat;
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, c);
    renderer.setRenderTarget(null);
    scene.overrideMaterial = prevOverride; scene.background = prevBg;
    U.uShadowM.value.copy(this.bias).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    U.uShadowOn.value = 1;
  }
}

/** Marks an object tree as a shadow caster (keeps it visible to the main camera too). */
export function caster(o: THREE.Object3D) { o.traverse(ch => ch.layers.enable(SHADOW_LAYER)); }
