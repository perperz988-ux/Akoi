import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

const Y = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

/** Procedural firearm meshes (fictional). Forward is +Z. */
export function gunMesh(kind) {
  const g = new THREE.Group();
  const black = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.35, metalness: 0.7 });
  const grip = new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.8 });
  const add = (m, sx, sy, sz, x, y, z, rx = 0) => { const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m); b.position.set(x, y, z); b.rotation.x = rx; b.castShadow = true; g.add(b); };
  if (kind === 'rifle') {
    add(black, 0.06, 0.09, 0.55, 0, 0.02, 0.12); add(black, 0.025, 0.025, 0.35, 0, 0.04, 0.55);
    add(grip, 0.05, 0.13, 0.05, 0, -0.07, 0.0, 0.3); add(black, 0.04, 0.15, 0.06, 0, -0.08, 0.16, -0.2);
    add(grip, 0.05, 0.1, 0.24, 0, 0.0, -0.22); add(black, 0.035, 0.05, 0.16, 0, 0.1, 0.12);
  } else {
    add(black, 0.035, 0.05, 0.2, 0, 0.03, 0.06); add(grip, 0.035, 0.11, 0.045, 0, -0.04, -0.01, 0.25);
  }
  return g;
}

/**
 * Retarget the Mixamo clips of the Soldier rig onto the realistic avatar (same bone names without the
 * "mixamorig" prefix). The Soldier hips live under a -90°X / 180°Y import transform, so the hips
 * rotation track is re-based; root motion / scale tracks are dropped (animations play in place).
 */
export function retargetClips(clips) {
  const fix = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI)
    .multiply(new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2));
  const q = new THREE.Quaternion();
  return clips.map((clip) => {
    const tracks = [];
    for (const t of clip.tracks) {
      const [node, prop] = t.name.split('.');
      const bone = node.replace('mixamorig', '').replace(':', '');
      if (prop !== 'quaternion') continue;
      const tr = t.clone(); tr.name = bone + '.quaternion';
      if (bone === 'Hips') {
        const v = tr.values;
        for (let i = 0; i < v.length; i += 4) { q.set(v[i], v[i + 1], v[i + 2], v[i + 3]).premultiply(fix); v[i] = q.x; v[i + 1] = q.y; v[i + 2] = q.z; v[i + 3] = q.w; }
      }
      tracks.push(tr);
    }
    return new THREE.AnimationClip(clip.name, clip.duration, tracks);
  });
}

export class Character {
  /** @param gltf {scene, animations} avatar + retargeted clips  @param opts {top, bottom, skin, shoes, hair} */
  constructor(gltf, opts = {}) {
    this.group = new THREE.Group();
    this.model = SkeletonUtils.clone(gltf.scene);
    this.pivot = new THREE.Group(); this.pivot.add(this.model); this.group.add(this.pivot);
    const s = opts.scale ?? 1; this.model.scale.multiplyScalar(s);
    this.bones = {};
    this.model.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
        const mn = o.material?.name || '';
        const tint = mn.includes('Outfit_Top') ? opts.top : mn.includes('Outfit_Bottom') ? opts.bottom : mn.includes('Footwear') ? opts.shoes
          : (mn.includes('Skin') || mn.includes('Body')) ? opts.skin : (mn.includes('Beard') || mn.includes('Headwear') || mn.includes('Hair')) ? opts.hair : undefined;
        if (tint !== undefined) { o.material = o.material.clone(); o.material.color = new THREE.Color(tint); }
        if (o.material) o.material.envMapIntensity = 0.6;
      }
      if (o.isBone) { const n = o.name.replace('mixamorig', '').replace(':', ''); this.bones[n] = o; }
    });
    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    for (const clip of gltf.animations) this.actions[clip.name] = this.mixer.clipAction(clip);
    this.current = null; this.play('Idle', 0);
    this.pose = 'normal'; // normal | aim | sit | dead | swim
    this.aimDir = new THREE.Vector3(0, 0, 1);
    this.deadT = 0; this.weapon = null; this.weaponKind = null; this.speed = 0;
    this.flinch = 0;
  }
  play(name, fade = 0.25) {
    const a = this.actions[name]; if (!a || this.current === a) return;
    a.reset().setEffectiveWeight(1).fadeIn(fade).play();
    if (this.current) this.current.fadeOut(fade);
    this.current = a;
  }
  setWeapon(kind, scene) {
    if (this.weaponKind === kind) return;
    if (this.weapon) { this.weapon.removeFromParent(); this.weapon = null; }
    this.weaponKind = kind;
    if (kind && kind !== 'fists') { this.weapon = gunMesh(kind); scene.add(this.weapon); }
  }
  get headPos() { return _v.copy(this.group.position).add(new THREE.Vector3(0, 1.62, 0)); }
  muzzle(out = new THREE.Vector3()) {
    if (!this.weapon) return this.headPos.clone();
    const len = this.weaponKind === 'rifle' ? 0.72 : 0.18;
    return out.set(0, 0.04, len).applyMatrix4(this.weapon.matrixWorld);
  }
  /** Point a bone's +Y axis along a world direction. */
  pointBone(b, dir, blend = 1) {
    if (!b) return;
    b.parent.updateWorldMatrix(true, false);
    b.parent.getWorldQuaternion(_q);
    _q2.setFromUnitVectors(Y, _v2.copy(dir).normalize());
    _q.invert().multiply(_q2);
    if (blend >= 1) b.quaternion.copy(_q); else b.quaternion.slerp(_q, blend);
  }

  update(dt) {
    const sp = this.speed;
    if (this.pose === 'dead') {
      this.deadT = Math.min(1, this.deadT + dt * 2.2);
      const e = 1 - Math.pow(1 - this.deadT, 3);
      this.pivot.rotation.x = -Math.PI / 2 * e; this.pivot.position.y = 0.12 * e;
      this.mixer.update(0);
      if (this.weapon) this.weapon.visible = false;
      return;
    }
    this.pivot.rotation.x = 0; this.pivot.position.y = 0;
    if (this.pose === 'swim') { this.play('Walk', 0.3); this.current.timeScale = 0.6; this.pivot.rotation.x = 1.2; this.pivot.position.y = -0.55; }
    else if (this.pose === 'sit') { this.play('Idle', 0.2); }
    else if (sp > 3.2) { this.play('Run'); this.current.timeScale = Math.min(1.5, sp / 5.2); }
    else if (sp > 0.25) { this.play('Walk'); this.current.timeScale = Math.max(0.6, sp / 1.6); }
    else this.play('Idle');
    this.mixer.update(dt);
    this.group.updateMatrixWorld(true);
    const B = this.bones;
    const fwd = _v.set(0, 0, 1).applyQuaternion(this.group.getWorldQuaternion(_q)).clone();
    if (this.pose === 'sit') {
      const down = new THREE.Vector3(0, -1, 0);
      this.pointBone(B.LeftUpLeg, fwd.clone().multiplyScalar(1).add(new THREE.Vector3(0, -0.15, 0)));
      this.pointBone(B.RightUpLeg, fwd.clone().multiplyScalar(1).add(new THREE.Vector3(0, -0.15, 0)));
      this.pointBone(B.LeftLeg, down.clone().addScaledVector(fwd, 0.2)); this.pointBone(B.RightLeg, down.clone().addScaledVector(fwd, 0.2));
      const armD = fwd.clone().multiplyScalar(0.8).add(new THREE.Vector3(0, -0.55, 0));
      this.pointBone(B.RightArm, armD); this.pointBone(B.LeftArm, armD);
      this.pointBone(B.RightForeArm, fwd.clone().add(new THREE.Vector3(0, -0.1, 0))); this.pointBone(B.LeftForeArm, fwd.clone().add(new THREE.Vector3(0, -0.1, 0)));
    }
    if (this.pose === 'aim' && this.weapon) {
      const d = this.aimDir;
      if (B.Spine1) { const flat = new THREE.Vector3(d.x, 0, d.z).normalize(); void flat; }
      this.pointBone(B.RightArm, d); this.pointBone(B.RightForeArm, d);
      if (this.weaponKind === 'rifle' || this.weaponKind === 'pistol') {
        B.RightHand?.updateWorldMatrix(true, false);
        const hand = B.RightHand.getWorldPosition(new THREE.Vector3());
        const tgt = hand.clone().addScaledVector(d, this.weaponKind === 'rifle' ? 0.35 : 0.05);
        const ls = B.LeftArm.getWorldPosition(new THREE.Vector3());
        const toT = tgt.clone().sub(ls); const elbowDir = toT.clone().normalize().add(new THREE.Vector3(0, -0.5, 0));
        this.pointBone(B.LeftArm, elbowDir); B.LeftForeArm.updateWorldMatrix(true, false);
        const le = B.LeftForeArm.getWorldPosition(new THREE.Vector3());
        this.pointBone(B.LeftForeArm, tgt.clone().sub(le));
      }
    }
    if (this.flinch > 0) { this.flinch -= dt; if (B.Spine) B.Spine.rotation.x -= this.flinch * 0.8; }
    // weapon follows the right hand
    if (this.weapon) {
      this.weapon.visible = this.pose !== 'sit' && this.pose !== 'swim';
      B.RightHand.updateWorldMatrix(true, false);
      const hp = B.RightHand.getWorldPosition(new THREE.Vector3());
      this.weapon.position.copy(hp);
      let dir;
      if (this.pose === 'aim') dir = this.aimDir.clone();
      else { // hanging down along the forearm, angled forward
        const fp = B.RightForeArm.getWorldPosition(new THREE.Vector3());
        dir = hp.clone().sub(fp).normalize().addScaledVector(fwd, 0.9).normalize();
      }
      this.weapon.lookAt(hp.clone().add(dir));
      this.weapon.position.addScaledVector(dir, 0.04).add(new THREE.Vector3(0, 0.02, 0));
    }
  }
  die() { if (this.pose === 'dead') return; this.pose = 'dead'; this.deadT = 0; for (const a of Object.values(this.actions)) a.paused = true; }
  dispose() { this.group.removeFromParent(); this.weapon?.removeFromParent(); }
}
