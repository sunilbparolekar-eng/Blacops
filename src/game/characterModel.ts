import * as THREE from 'three';
import type { WeaponId } from '../shared/types.ts';
import { buildWeaponModel, type WeaponModelHandle } from './weaponModels.ts';

export type OperatorTheme = 'crimson' | 'cobalt';

export interface OperatorAvatar {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  weaponMount: THREE.Group;
  shieldMesh: THREE.Mesh;
  setWeapon: (weaponId: WeaponId) => void;
  setLabel: (name: string, hpRatio: number) => void;
  setLabelVisible: (visible: boolean) => void;
  flashHit: () => void;
  update: (
    dt: number,
    state: {
      x: number;
      y: number;
      z: number;
      yaw: number;
      pitch: number;
      crouching: boolean;
      moving: boolean;
      alive: boolean;
      spawnProtected: boolean;
      hp: number;
      maxHp: number;
      name: string;
      weaponId: WeaponId;
    },
  ) => void;
  dispose: () => void;
}

const _up = new THREE.Vector3(0, 1, 0);
const _segDir = new THREE.Vector3();
const _segMid = new THREE.Vector3();

/**
 * Creates a tapered capsule/cylinder limb strictly oriented between two 3D joints.
 * Eliminates Euler rotation guesswork so shoulders, elbows, hips, and knees meet cleanly.
 */
function createLimbSegment(
  a: THREE.Vector3,
  b: THREE.Vector3,
  rTop: number,
  rBot: number,
  mat: THREE.Material,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  radialSegments = 12,
): THREE.Mesh {
  _segDir.subVectors(b, a);
  const length = Math.max(0.01, _segDir.length());
  _segMid.addVectors(a, b).multiplyScalar(0.5);

  const geo = trackGeo(new THREE.CylinderGeometry(rTop, rBot, length, radialSegments, 1));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(_segMid);
  mesh.quaternion.setFromUnitVectors(_up, _segDir.normalize());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function makeNameplateTexture(name: string, hpRatio: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  drawNameplate(ctx, name, hpRatio);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function drawNameplate(ctx: CanvasRenderingContext2D, name: string, hpRatio: number): void {
  ctx.clearRect(0, 0, 256, 64);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
  ctx.fillRect(18, 6, 220, 50);
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.72)';
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 6, 220, 50);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(name.slice(0, 16), 128, 30);
  ctx.fillStyle = 'rgba(30, 41, 59, 0.95)';
  ctx.fillRect(32, 39, 192, 10);
  const clamped = Math.max(0, Math.min(1, hpRatio));
  ctx.fillStyle = clamped > 0.5 ? '#22c55e' : clamped > 0.25 ? '#f59e0b' : '#ef4444';
  ctx.fillRect(32, 39, 192 * clamped, 10);
}

function buildLegAssembly(
  side: -1 | 1,
  suitMat: THREE.Material,
  armorMat: THREE.Material,
  darkMat: THREE.Material,
  bootMat: THREE.Material,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): { hipPivot: THREE.Group; kneePivot: THREE.Group } {
  const hipPivot = new THREE.Group();
  hipPivot.position.set(side * 0.145, 0.86, 0);

  // Hip joint sphere for seamless connection to pelvis
  const hipJoint = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.105, 12, 10)), suitMat);
  hipPivot.add(hipJoint);

  // Sculpted thigh segment (tapering toward knee)
  const thigh = createLimbSegment(
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, -0.41, -0.01),
    0.104,
    0.082,
    suitMat,
    trackGeo,
  );
  hipPivot.add(thigh);

  // Thigh strap & drop-leg holster (right) / ammo pouch (left)
  const strap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.102, 0.097, 0.055, 12)), darkMat);
  strap.position.set(0, -0.19, -0.005);
  hipPivot.add(strap);

  const thighGear = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.068, 0.17, 0.095)), side === 1 ? darkMat : armorMat);
  thighGear.position.set(side * 0.102, -0.2, 0.005);
  thighGear.castShadow = true;
  hipPivot.add(thighGear);

  // Knee pivot
  const kneePivot = new THREE.Group();
  kneePivot.position.set(0, -0.41, -0.01);
  hipPivot.add(kneePivot);

  const kneeJoint = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.08, 10, 8)), suitMat);
  kneePivot.add(kneeJoint);

  // Contoured hard knee pad facing -Z
  const kneePad = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.072, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6)),
    darkMat,
  );
  kneePad.rotation.x = -Math.PI / 2;
  kneePad.scale.set(1.05, 0.65, 1.15);
  kneePad.position.set(0, -0.01, -0.052);
  kneePivot.add(kneePad);

  // Shin segment tapering into ankle
  const shin = createLimbSegment(
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, -0.35, 0.01),
    0.082,
    0.066,
    suitMat,
    trackGeo,
  );
  kneePivot.add(shin);

  // Curved shin guard (shares armorMat so hit flashes illuminate it cleanly)
  const shinGuard = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.074, 0.062, 0.21, 10, 1, true, Math.PI * 0.65, Math.PI * 0.7)),
    armorMat,
  );
  shinGuard.position.set(0, -0.17, -0.018);
  kneePivot.add(shinGuard);

  // Combat boot (sole touches y = 0 when leg is straight)
  const bootShaft = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.072, 0.078, 0.13, 12)), bootMat);
  bootShaft.position.set(0, -0.34, 0.01);
  bootShaft.castShadow = true;
  kneePivot.add(bootShaft);

  const bootBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.145, 0.09, 0.22)), bootMat);
  bootBody.position.set(0, -0.395, -0.045);
  bootBody.castShadow = true;
  kneePivot.add(bootBody);

  // Rounded boot toe cap
  const toeCap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.072, 10, 8)), bootMat);
  toeCap.scale.set(1.0, 0.64, 1.1);
  toeCap.position.set(0, -0.396, -0.148);
  kneePivot.add(toeCap);

  const sole = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.155, 0.026, 0.285)), darkMat);
  sole.position.set(0, -0.437, -0.065);
  kneePivot.add(sole);

  return { hipPivot, kneePivot };
}

/**
 * Builds an articulated, lifelike 3D humanoid tactical soldier with vector-aligned
 * limbs, contoured chest/helmet armor, curved visor goggles, visible brow/face,
 * comms headset, tactical gloves holding the weapon, and smooth stride/aim/recoil animations.
 */
export function createOperatorAvatar(
  initialName: string,
  initialWeapon: WeaponId,
  theme: OperatorTheme = 'crimson',
): OperatorAvatar {
  const group = new THREE.Group();
  const bodyGroup = new THREE.Group();
  const headGroup = new THREE.Group();
  group.add(bodyGroup);

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const palette =
    theme === 'cobalt'
      ? {
          suit: 0x334155,
          armor: 0x1d4ed8,
          trim: 0x1e3a8a,
          visor: 0x38bdf8,
          visorEmissive: 0x0284c7,
        }
      : {
          suit: 0x334155,
          armor: 0xb91c1c,
          trim: 0x7f1d1d,
          visor: 0xf59e0b,
          visorEmissive: 0xd97706,
        };

  const suitMat = trackMat(new THREE.MeshStandardMaterial({ color: palette.suit, roughness: 0.84, metalness: 0.06 }));
  const armorMat = trackMat(
    new THREE.MeshStandardMaterial({ color: palette.armor, roughness: 0.38, metalness: 0.42, side: THREE.DoubleSide }),
  );
  const armorTrimMat = trackMat(new THREE.MeshStandardMaterial({ color: palette.trim, roughness: 0.5, metalness: 0.32 }));
  const darkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.64, metalness: 0.24 }));
  const bootMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.72, metalness: 0.14 }));
  const skinMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd4a07d, roughness: 0.76, metalness: 0.02 }));
  const gloveMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.86, metalness: 0.08 }));
  const visorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: palette.visor,
      roughness: 0.1,
      metalness: 0.9,
      emissive: new THREE.Color(palette.visorEmissive),
      emissiveIntensity: 0.68,
      side: THREE.DoubleSide,
    }),
  );
  const visorFrameMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.64, metalness: 0.24, side: THREE.DoubleSide }),
  );

  // Articulated Left & Right Legs
  const leftLeg = buildLegAssembly(-1, suitMat, armorMat, darkMat, bootMat, trackGeo);
  const rightLeg = buildLegAssembly(1, suitMat, armorMat, darkMat, bootMat, trackGeo);
  group.add(leftLeg.hipPivot, rightLeg.hipPivot);

  // Contoured Pelvis & Tactical Belt
  const pelvis = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.185, 0.195, 0.16, 14)), suitMat);
  pelvis.scale.set(1.12, 1, 0.72);
  pelvis.position.set(0, 0.86, 0);
  pelvis.castShadow = true;
  bodyGroup.add(pelvis);

  const belt = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.205, 0.205, 0.08, 14)), darkMat);
  belt.scale.set(1.12, 1, 0.74);
  belt.position.set(0, 0.91, 0);
  bodyGroup.add(belt);

  const groinGuard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.14, 0.06)), armorMat);
  groinGuard.position.set(0, 0.81, -0.145);
  groinGuard.rotation.x = 0.12;
  bodyGroup.add(groinGuard);

  for (const px of [-0.15, 0.15]) {
    const pouch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.082, 0.11, 0.062)), armorTrimMat);
    pouch.position.set(px, 0.91, -0.145);
    bodyGroup.add(pouch);
  }
  const buckle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.072, 0.068, 0.03)), visorMat);
  buckle.position.set(0, 0.91, -0.155);
  bodyGroup.add(buckle);

  // Contoured Humanoid Torso (tapered waist -> broad chest -> plate carrier)
  const abdomen = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.195, 0.172, 0.26, 14)), suitMat);
  abdomen.scale.set(1.12, 1, 0.72);
  abdomen.position.set(0, 1.03, 0);
  abdomen.castShadow = true;
  bodyGroup.add(abdomen);

  const chestCore = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.248, 0.195, 0.36, 16)), suitMat);
  chestCore.scale.set(1.14, 1, 0.74);
  chestCore.position.set(0, 1.27, 0);
  chestCore.castShadow = true;
  bodyGroup.add(chestCore);

  // Curved front & back ballistic plates
  const plateFront = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.36, 0.33, 0.09)), armorMat);
  plateFront.position.set(0, 1.25, -0.135);
  plateFront.rotation.x = -0.06;
  plateFront.castShadow = true;

  const chestFacet = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.12, 0.05)), armorTrimMat);
  chestFacet.position.set(0, 1.33, -0.172);
  chestFacet.rotation.x = -0.18;

  const plateBack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.35, 0.32, 0.085)), armorMat);
  plateBack.position.set(0, 1.25, 0.125);
  plateBack.castShadow = true;
  bodyGroup.add(plateFront, chestFacet, plateBack);

  // Chest mag pouches + radio + shoulder straps
  for (const mx of [-0.1, 0, 0.1]) {
    const mag = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.068, 0.115, 0.048)), darkMat);
    mag.position.set(mx, 1.15, -0.19);
    bodyGroup.add(mag);
  }
  const radioPouch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.068, 0.12, 0.052)), darkMat);
  radioPouch.position.set(0.16, 1.28, -0.14);
  bodyGroup.add(radioPouch);
  for (const sx of [-0.145, 0.145]) {
    const strap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.065, 0.075, 0.3)), darkMat);
    strap.position.set(sx, 1.44, 0);
    bodyGroup.add(strap);
  }

  // Tactical backpack + radio antenna
  const pack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.31, 0.37, 0.14)), darkMat);
  pack.position.set(0, 1.24, 0.215);
  pack.castShadow = true;
  const packAccent = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.14, 0.04)), armorTrimMat);
  packAccent.position.set(0, 1.16, 0.285);
  bodyGroup.add(pack, packAccent);
  const antenna = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.008, 0.012, 0.44, 6)), darkMat);
  antenna.position.set(-0.12, 1.56, 0.235);
  bodyGroup.add(antenna);

  // Collar / Neck guard
  const collar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.115, 0.138, 0.08, 12)), darkMat);
  collar.position.set(0, 1.45, 0);
  bodyGroup.add(collar);

  // Humanoid Head Group (neck + sculpted skull + brow + face + balaclava + curved helmet + wraparound visor)
  headGroup.position.set(0, 1.59, 0);

  const neck = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.072, 0.085, 0.13, 12)), skinMat);
  neck.position.set(0, -0.095, 0);
  headGroup.add(neck);

  // Sculpted head with slight jawline taper
  const skull = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.148, 18, 16)), skinMat);
  skull.scale.set(0.92, 1.12, 1.0);
  skull.castShadow = true;
  headGroup.add(skull);

  // Subtle nose bridge under visor edge for unmistakable human profile
  const nose = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.036, 0.052, 0.042)), skinMat);
  nose.position.set(0, -0.005, -0.146);
  nose.rotation.x = 0.25;
  headGroup.add(nose);

  // Lower face tactical gaiter / balaclava mask
  const mask = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.136, 0.106, 0.125, 16)), darkMat);
  mask.scale.set(0.95, 1, 1.02);
  mask.position.set(0, -0.068, -0.015);
  headGroup.add(mask);

  // Curved Kevlar ballistic helmet dome + side trim
  const helmetDome = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.172, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.56)),
    armorMat,
  );
  helmetDome.scale.set(0.96, 1.06, 1.08);
  helmetDome.position.set(0, 0.042, 0.008);
  helmetDome.castShadow = true;
  headGroup.add(helmetDome);

  const helmetRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.162, 0.016, 8, 22)), darkMat);
  helmetRim.rotation.x = Math.PI / 2 - 0.1;
  helmetRim.scale.set(0.96, 1.08, 1);
  helmetRim.position.set(0, 0.032, 0.008);
  headGroup.add(helmetRim);

  // Front NVG mount shroud
  const nvgMount = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.068, 0.062, 0.042)), darkMat);
  nvgMount.position.set(0, 0.13, -0.165);
  nvgMount.rotation.x = -0.25;
  headGroup.add(nvgMount);

  // Curved wrap-around tactical visor goggles (facing -Z)
  const visorBand = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.16, 0.16, 0.088, 18, 1, true, Math.PI * 0.7, Math.PI * 0.6)),
    visorFrameMat,
  );
  visorBand.position.set(0, 0.025, -0.01);
  headGroup.add(visorBand);

  const visorGlass = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.168, 0.168, 0.064, 18, 1, true, Math.PI * 0.73, Math.PI * 0.54)),
    visorMat,
  );
  visorGlass.position.set(0, 0.025, -0.01);
  headGroup.add(visorGlass);

  // Ear comms headset cups + mic boom
  for (const ex of [-0.158, 0.158]) {
    const cup = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.052, 0.052, 0.046, 12)), darkMat);
    cup.rotation.z = Math.PI / 2;
    cup.position.set(ex, 0.012, 0.012);
    headGroup.add(cup);
  }
  const mic = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.007, 0.007, 0.13, 6)), darkMat);
  mic.position.set(-0.088, -0.052, -0.135);
  mic.rotation.set(0.3, 0, Math.PI / 2 - 0.35);
  headGroup.add(mic);

  bodyGroup.add(headGroup);

  // Weapon Pivot & Vector-Aligned Two-Handed Articulated Arms
  const weaponPivotAim = new THREE.Group();
  weaponPivotAim.position.set(0, 1.28, -0.02);
  bodyGroup.add(weaponPivotAim);

  const weaponMount = new THREE.Group();
  weaponMount.position.set(0.17, 0.0, -0.42);
  weaponPivotAim.add(weaponMount);

  // Exact joint coordinates in weaponPivotAim space (facing -Z)
  const lShoulderPos = new THREE.Vector3(-0.29, 0.12, 0.0);
  const lElbowPos = new THREE.Vector3(-0.24, -0.1, -0.25);
  const lHandPos = new THREE.Vector3(0.13, -0.025, -0.52); // supports weapon handguard

  const rShoulderPos = new THREE.Vector3(0.29, 0.12, 0.0);
  const rElbowPos = new THREE.Vector3(0.3, -0.1, -0.18);
  const rHandPos = new THREE.Vector3(0.17, -0.075, -0.34); // right trigger grip

  const addJointArm = (
    shoulder: THREE.Vector3,
    elbow: THREE.Vector3,
    hand: THREE.Vector3,
    side: -1 | 1,
  ) => {
    const armGroup = new THREE.Group();

    // Rounded shoulder pauldron armor
    const pauldron = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.106, 14, 10)), armorMat);
    pauldron.scale.set(1.0, 0.92, 1.16);
    pauldron.position.copy(shoulder);
    pauldron.castShadow = true;
    armGroup.add(pauldron);

    // Upper arm sleeve
    armGroup.add(createLimbSegment(shoulder, elbow, 0.072, 0.06, suitMat, trackGeo));

    // Elbow joint + pad
    const elbowBall = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.06, 10, 8)), darkMat);
    elbowBall.position.copy(elbow);
    armGroup.add(elbowBall);

    // Forearm sleeve
    armGroup.add(createLimbSegment(elbow, hand, 0.058, 0.048, suitMat, trackGeo));

    // Tactical wristband / glove cuff
    const cuffPos = hand.clone().lerp(elbow, 0.18);
    const cuff = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.052, 0.05, 0.04, 10)), darkMat);
    cuff.position.copy(cuffPos);
    cuff.quaternion.setFromUnitVectors(_up, _segDir.subVectors(hand, elbow).normalize());
    armGroup.add(cuff);

    // Gloved hand gripping weapon
    const glove = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.078, 0.072, 0.088)), gloveMat);
    glove.position.copy(hand);
    glove.rotation.y = side === -1 ? 0.35 : -0.1;
    armGroup.add(glove);

    weaponPivotAim.add(armGroup);
  };

  addJointArm(lShoulderPos, lElbowPos, lHandPos, -1);
  addJointArm(rShoulderPos, rElbowPos, rHandPos, 1);

  // Spawn-protection translucent shell
  const shieldMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.32,
    }),
  );
  const shieldMesh = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(1.06, 14, 12)), shieldMat);
  shieldMesh.position.set(0, 0.96, 0);
  shieldMesh.visible = false;
  group.add(shieldMesh);

  // Floating nameplate sprite
  const labelTex = makeNameplateTexture(initialName, 1);
  const labelMat = trackMat(new THREE.SpriteMaterial({ map: labelTex, depthTest: false, transparent: true }));
  const labelSprite = new THREE.Sprite(labelMat);
  labelSprite.scale.set(1.65, 0.42, 1);
  labelSprite.position.set(0, 2.22, 0);
  group.add(labelSprite);

  // Ground contact shadow
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    }),
  );
  const shadowDisk = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.58, 22)), shadowMat);
  shadowDisk.rotation.x = -Math.PI / 2;
  shadowDisk.position.y = 0.03;
  group.add(shadowDisk);

  let currentWeaponId: WeaponId = initialWeapon;
  let currentWeapon: WeaponModelHandle = buildWeaponModel(initialWeapon);
  currentWeapon.group.scale.setScalar(0.92);
  weaponMount.add(currentWeapon.group);

  let walkPhase = 0;
  let idleTime = 0;
  let hitFlashTimer = 0;
  let lastLabelKey = '';

  const setWeapon = (weaponId: WeaponId) => {
    if (weaponId === currentWeaponId) return;
    currentWeaponId = weaponId;
    weaponMount.remove(currentWeapon.group);
    currentWeapon.dispose();
    currentWeapon = buildWeaponModel(weaponId);
    currentWeapon.group.scale.setScalar(0.92);
    weaponMount.add(currentWeapon.group);
  };

  const setLabel = (name: string, hpRatio: number) => {
    const key = `${name}:${Math.round(hpRatio * 100)}`;
    if (key === lastLabelKey) return;
    lastLabelKey = key;
    const canvas = labelTex.image as HTMLCanvasElement;
    const ctx = canvas.getContext('2d')!;
    drawNameplate(ctx, name, hpRatio);
    labelTex.needsUpdate = true;
  };

  const setLabelVisible = (visible: boolean) => {
    labelSprite.visible = visible;
  };

  const flashHit = () => {
    hitFlashTimer = 0.14;
    armorMat.emissive.setHex(0xffffff);
    armorMat.emissiveIntensity = 0.85;
    suitMat.emissive.setHex(0xef4444);
    suitMat.emissiveIntensity = 0.45;
  };

  return {
    group,
    bodyGroup,
    headGroup,
    weaponMount,
    shieldMesh,
    setWeapon,
    setLabel,
    setLabelVisible,
    flashHit,
    update: (dt, state) => {
      group.visible = state.alive;
      if (!state.alive) return;

      idleTime += dt;
      const alpha = 1 - Math.exp(-16 * dt);
      group.position.x += (state.x - group.position.x) * alpha;
      group.position.y += (state.y - group.position.y) * alpha;
      group.position.z += (state.z - group.position.z) * alpha;

      // Shortest-angle yaw interpolation
      let dyaw = state.yaw - group.rotation.y;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      group.rotation.y += dyaw * alpha;

      // Natural breathing bob, crouch compression, stride sway, and hit flinch
      const breathBob = state.moving ? 0 : Math.sin(idleTime * 2.5) * 0.016;
      const strideBob = state.moving ? Math.abs(Math.sin(walkPhase)) * 0.045 : 0;
      const hitFlinch = hitFlashTimer > 0 ? -0.16 : 0;
      const targetBodyY = (state.crouching ? -0.34 : 0) + breathBob + strideBob;
      bodyGroup.position.y += (targetBodyY - bodyGroup.position.y) * alpha;
      bodyGroup.rotation.x = THREE.MathUtils.damp(
        bodyGroup.rotation.x,
        (state.crouching ? 0.14 : state.moving ? 0.06 : 0) + hitFlinch,
        12,
        dt,
      );

      headGroup.rotation.x = THREE.MathUtils.clamp(state.pitch * 0.65, -0.7, 0.7);
      weaponPivotAim.rotation.x = THREE.MathUtils.clamp(state.pitch * 0.65, -0.65, 0.65);

      // Subtle weapon sway when walking
      weaponPivotAim.rotation.z = state.moving ? Math.sin(walkPhase) * 0.035 : Math.sin(idleTime * 1.4) * 0.008;

      // Articulated hip + knee stride cycle
      if (state.moving) {
        walkPhase += dt * 11.5;
        const lSwing = Math.sin(walkPhase);
        const rSwing = -lSwing;
        leftLeg.hipPivot.rotation.x = lSwing * 0.62;
        rightLeg.hipPivot.rotation.x = rSwing * 0.62;
        leftLeg.kneePivot.rotation.x = Math.max(0, -lSwing) * 0.74 + (state.crouching ? 0.45 : 0);
        rightLeg.kneePivot.rotation.x = Math.max(0, -rSwing) * 0.74 + (state.crouching ? 0.45 : 0);
      } else if (state.crouching) {
        leftLeg.hipPivot.rotation.x = THREE.MathUtils.damp(leftLeg.hipPivot.rotation.x, -0.68, 12, dt);
        rightLeg.hipPivot.rotation.x = THREE.MathUtils.damp(rightLeg.hipPivot.rotation.x, -0.68, 12, dt);
        leftLeg.kneePivot.rotation.x = THREE.MathUtils.damp(leftLeg.kneePivot.rotation.x, 1.15, 12, dt);
        rightLeg.kneePivot.rotation.x = THREE.MathUtils.damp(rightLeg.kneePivot.rotation.x, 1.15, 12, dt);
      } else {
        leftLeg.hipPivot.rotation.x = THREE.MathUtils.damp(leftLeg.hipPivot.rotation.x, 0, 12, dt);
        rightLeg.hipPivot.rotation.x = THREE.MathUtils.damp(rightLeg.hipPivot.rotation.x, 0, 12, dt);
        leftLeg.kneePivot.rotation.x = THREE.MathUtils.damp(leftLeg.kneePivot.rotation.x, 0, 12, dt);
        rightLeg.kneePivot.rotation.x = THREE.MathUtils.damp(rightLeg.kneePivot.rotation.x, 0, 12, dt);
      }

      shieldMesh.visible = state.spawnProtected;
      if (state.spawnProtected) {
        shieldMesh.rotation.y += dt * 1.4;
      }

      if (hitFlashTimer > 0) {
        hitFlashTimer -= dt;
        if (hitFlashTimer <= 0) {
          armorMat.emissive.setHex(0x000000);
          armorMat.emissiveIntensity = 0;
          suitMat.emissive.setHex(0x000000);
          suitMat.emissiveIntensity = 0;
        }
      }

      setWeapon(state.weaponId);
      setLabel(state.name, state.hp / Math.max(1, state.maxHp));
      labelSprite.position.y = state.crouching ? 1.85 : 2.22;
    },
    dispose: () => {
      currentWeapon.dispose();
      labelTex.dispose();
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}

/**
 * First-person humanoid tactical forearms & gloved hands built with exact joint-to-joint
 * vectors so both arms cleanly grip the weapon in front of the player camera (zero flipped Eulers).
 */
export function buildFirstPersonArms(): {
  group: THREE.Group;
  setWeaponPose: (weaponId: WeaponId) => void;
  dispose: () => void;
} {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const sleeveMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.84, metalness: 0.06 }));
  const armorTrimMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.42, metalness: 0.38 }));
  const cuffMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.62, metalness: 0.25 }));
  const gloveMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x181f2a, roughness: 0.86, metalness: 0.08 }));
  const skinMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd4a07d, roughness: 0.78, metalness: 0.02 }));

  const armsContainer = new THREE.Group();
  group.add(armsContainer);

  let poseGeos: THREE.BufferGeometry[] = [];
  const trackPoseGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    poseGeos.push(g);
    return g;
  };

  const rebuildForWeapon = (weaponId: WeaponId) => {
    while (armsContainer.children.length > 0) {
      armsContainer.remove(armsContainer.children[0]);
    }
    poseGeos.forEach((g) => g.dispose());
    poseGeos = [];

    const isPistol = weaponId === 'pistol';
    const isSmg = weaponId === 'smg';
    const rShoulder = new THREE.Vector3(0.22, -0.22, 0.36);
    const rHand = isPistol
      ? new THREE.Vector3(0.0, -0.075, 0.06)
      : new THREE.Vector3(0.0, -0.088, 0.09);

    const lShoulder = new THREE.Vector3(-0.36, -0.22, 0.32);
    const lHand = isPistol
      ? new THREE.Vector3(-0.028, -0.085, 0.045)
      : isSmg
        ? new THREE.Vector3(-0.025, -0.055, -0.14)
        : new THREE.Vector3(-0.025, -0.055, -0.24);

    // Right arm (sleeve + forearm cuff + wrist + gloved trigger hand)
    armsContainer.add(createLimbSegment(rShoulder, rHand, 0.048, 0.036, sleeveMat, trackPoseGeo, 10));
    const rPatch = new THREE.Mesh(trackPoseGeo(new THREE.BoxGeometry(0.032, 0.05, 0.08)), armorTrimMat);
    rPatch.position.copy(rShoulder.clone().lerp(rHand, 0.32));
    armsContainer.add(rPatch);

    const rWrist = rHand.clone().lerp(rShoulder, 0.14);
    const rCuff = createLimbSegment(rHand.clone().lerp(rShoulder, 0.24), rWrist, 0.041, 0.037, cuffMat, trackPoseGeo, 10);
    armsContainer.add(rCuff);

    const rHandMesh = new THREE.Mesh(trackPoseGeo(new THREE.BoxGeometry(0.066, 0.064, 0.082)), gloveMat);
    rHandMesh.position.copy(rHand);
    armsContainer.add(rHandMesh);

    // Left support arm (sleeve + watch/cuff + skin wrist + gloved support hand)
    armsContainer.add(createLimbSegment(lShoulder, lHand, 0.048, 0.034, sleeveMat, trackPoseGeo, 10));
    const lWrist = lHand.clone().lerp(lShoulder, 0.12);
    armsContainer.add(createLimbSegment(lHand.clone().lerp(lShoulder, 0.22), lWrist, 0.039, 0.035, cuffMat, trackPoseGeo, 10));
    armsContainer.add(createLimbSegment(lWrist, lHand.clone().lerp(lShoulder, 0.04), 0.032, 0.03, skinMat, trackPoseGeo, 10));

    const lHandMesh = new THREE.Mesh(trackPoseGeo(new THREE.BoxGeometry(0.068, 0.058, 0.082)), gloveMat);
    lHandMesh.position.copy(lHand);
    lHandMesh.rotation.y = 0.28;
    armsContainer.add(lHandMesh);

    // Wrapped fingers under the handguard / grip
    for (let i = 0; i < 3; i++) {
      const finger = new THREE.Mesh(trackPoseGeo(new THREE.BoxGeometry(0.015, 0.036, 0.02)), gloveMat);
      finger.position.set(lHand.x + 0.034, lHand.y + 0.022, lHand.z - 0.02 + i * 0.022);
      armsContainer.add(finger);
    }
  };

  let currentId: WeaponId = 'pistol';
  rebuildForWeapon('pistol');

  return {
    group,
    setWeaponPose: (weaponId: WeaponId) => {
      if (weaponId === currentId) return;
      currentId = weaponId;
      rebuildForWeapon(weaponId);
    },
    dispose: () => {
      poseGeos.forEach((g) => g.dispose());
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}

export interface TargetDroneVisual {
  group: THREE.Group;
  flashHit: () => void;
  update: (dt: number) => void;
  dispose: () => void;
}

/**
 * Unmistakable humanoid combat practice mannequin / holo-droid standing on a
 * weighted floor base (clearly labeled Practice Target, never pretending to be human).
 */
export function createPracticeTargetVisual(): TargetDroneVisual {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const baseMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.8 }));
  const bodyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: new THREE.Color(0x0284c7),
      emissiveIntensity: 0.55,
      roughness: 0.28,
      metalness: 0.45,
    }),
  );
  const jointMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.6 }));
  const accentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: new THREE.Color(0xd97706),
      emissiveIntensity: 0.85,
      roughness: 0.22,
    }),
  );

  // Weighted base disc flush on ground
  const base = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.42, 0.48, 0.08, 18)), baseMat);
  base.position.y = 0.04;
  group.add(base);

  const upperBody = new THREE.Group();
  group.add(upperBody);

  // Sculpted humanoid legs on base
  for (const sx of [-0.145, 0.145]) {
    upperBody.add(
      createLimbSegment(new THREE.Vector3(sx, 0.08, 0), new THREE.Vector3(sx, 0.46, 0), 0.068, 0.064, jointMat, trackGeo, 10),
    );
    const knee = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.068, 10, 8)), bodyMat);
    knee.position.set(sx, 0.46, 0);
    upperBody.add(knee);
    upperBody.add(
      createLimbSegment(new THREE.Vector3(sx, 0.46, 0), new THREE.Vector3(sx, 0.84, 0), 0.082, 0.068, jointMat, trackGeo, 10),
    );
  }

  // Pelvis & sculpted humanoid torso
  const pelvis = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.18, 0.17, 0.15, 12)), jointMat);
  pelvis.scale.set(1.1, 1, 0.72);
  pelvis.position.set(0, 0.85, 0);
  upperBody.add(pelvis);

  const torso = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.245, 0.175, 0.56, 14)), bodyMat);
  torso.scale.set(1.12, 1, 0.72);
  torso.position.set(0, 1.18, 0);
  torso.castShadow = true;
  upperBody.add(torso);

  // Bullseye rings on front & back of chest
  const ringGeo = trackGeo(new THREE.TorusGeometry(0.175, 0.024, 8, 22));
  const bullFront = new THREE.Mesh(ringGeo, accentMat);
  bullFront.position.set(0, 1.2, 0.175);
  const bullBack = bullFront.clone();
  bullBack.position.z = -0.175;
  upperBody.add(bullFront, bullBack);

  // Shoulders & articulated bent arms
  for (const sx of [-1, 1] as const) {
    const sh = new THREE.Vector3(sx * 0.295, 1.38, 0);
    const el = new THREE.Vector3(sx * 0.34, 1.12, 0.02);
    const ha = new THREE.Vector3(sx * 0.28, 0.86, 0.08);
    const shBall = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.082, 10, 8)), jointMat);
    shBall.position.copy(sh);
    upperBody.add(shBall);
    upperBody.add(createLimbSegment(sh, el, 0.06, 0.052, bodyMat, trackGeo, 10));
    upperBody.add(createLimbSegment(el, ha, 0.05, 0.044, jointMat, trackGeo, 10));
  }

  // Neck, humanoid head & glowing visor strip
  const neck = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.066, 0.075, 0.12, 10)), jointMat);
  neck.position.set(0, 1.5, 0);
  const head = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.155, 14, 12)), bodyMat);
  head.scale.set(0.92, 1.1, 0.98);
  head.position.set(0, 1.66, 0);
  head.castShadow = true;
  const visor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.225, 0.055, 0.055)), accentMat);
  visor.position.set(0, 1.68, 0.132);
  const visorBack = visor.clone();
  visorBack.position.z = -0.132;
  upperBody.add(neck, head, visor, visorBack);

  let flashTimer = 0;

  return {
    group,
    flashHit: () => {
      flashTimer = 0.12;
      bodyMat.emissive.setHex(0xffffff);
      bodyMat.emissiveIntensity = 1.4;
      upperBody.rotation.x = -0.18;
    },
    update: (dt: number) => {
      upperBody.rotation.x = THREE.MathUtils.damp(upperBody.rotation.x, 0, 14, dt);
      if (flashTimer > 0) {
        flashTimer -= dt;
        if (flashTimer <= 0) {
          bodyMat.emissive.setHex(0x0284c7);
          bodyMat.emissiveIntensity = 0.55;
        }
      }
    },
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
