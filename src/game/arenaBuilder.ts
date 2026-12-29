import * as THREE from 'three';
import { ARENA_BOXES, ARENA_RAMPS, type BoxKind } from '../shared/arena.ts';
import { createArenaMaterials, type ArenaMaterials } from './textures.ts';

export interface BuiltArena {
  group: THREE.Group;
  materials: ArenaMaterials;
  dispose: () => void;
}

function materialForKind(mats: ArenaMaterials, kind: BoxKind): THREE.MeshStandardMaterial {
  switch (kind) {
    case 'building':
      return mats.building;
    case 'roof':
      return mats.roof;
    case 'parapet':
      return mats.parapet;
    case 'container_red':
      return mats.containerRed;
    case 'container_teal':
      return mats.containerTeal;
    case 'container_amber':
      return mats.containerAmber;
    case 'container_slate':
      return mats.containerSlate;
    case 'barrier':
      return mats.barrier;
    case 'crate':
      return mats.crate;
    case 'wall':
      return mats.wall;
    case 'pillar':
      return mats.pillar;
    case 'monument':
      return mats.monument;
    case 'underpass_wall':
      return mats.building;
    case 'underpass_roof':
      return mats.underpassRoof;
  }
}

function buildSkyDome(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(240, 24, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x284366) },
      midColor: { value: new THREE.Color(0x6d8aa8) },
      horizonColor: { value: new THREE.Color(0xe6be9a) },
      sunDir: { value: new THREE.Vector3(0.55, 0.34, -0.76).normalize() },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunDir;
      varying vec3 vWorldPos;
      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.32, h));
        col = mix(col, topColor, smoothstep(0.28, 0.9, h));
        float sunAmt = max(dot(dir, sunDir), 0.0);
        col += vec3(1.0, 0.84, 0.56) * pow(sunAmt, 42.0) * 0.9;
        col += vec3(1.0, 0.72, 0.42) * pow(sunAmt, 6.0) * 0.22;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
}

export function buildArena(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
): BuiltArena {
  const group = new THREE.Group();
  const materials = createArenaMaterials(renderer);
  const geos: THREE.BufferGeometry[] = [];
  const extraMats: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    extraMats.push(m);
    return m;
  };

  // Golden-hour atmosphere matching skybox horizon
  scene.background = new THREE.Color(0xcfb59d);
  scene.fog = new THREE.FogExp2(0xc9b49f, 0.0082);

  // Sky dome
  const skyDome = buildSkyDome();
  group.add(skyDome);
  trackGeo(skyDome.geometry);
  trackMat(skyDome.material as THREE.Material);

  // Extended asphalt ground plane (extends beyond playable wall so zero void)
  const groundGeo = trackGeo(new THREE.PlaneGeometry(340, 340));
  const ground = new THREE.Mesh(groundGeo, materials.ground);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  // Subtle tactical plaza center ring & painted cross-lanes (offset Y to avoid Z-fight)
  const ringMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd97706,
      roughness: 0.85,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const ringMesh = new THREE.Mesh(trackGeo(new THREE.RingGeometry(6.8, 7.25, 48)), ringMat);
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.y = 0.025;
  ringMesh.receiveShadow = true;
  group.add(ringMesh);

  // Build every solid obstacle 1:1 from shared ARENA_BOXES
  for (const b of ARENA_BOXES) {
    const geo = trackGeo(new THREE.BoxGeometry(b.sx, b.sy, b.sz));
    const mat = materialForKind(materials, b.kind);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(b.cx, b.cy, b.cz);
    mesh.castShadow = !isSoftwareGl && b.kind !== 'wall';
    mesh.receiveShadow = true;
    group.add(mesh);

    // Architectural trim accents on containers & central monument
    if (b.kind === 'monument') {
      const capGeo = trackGeo(new THREE.BoxGeometry(b.sx + 0.35, 0.32, b.sz + 0.35));
      const capMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.45, metalness: 0.35 }));
      const cap = new THREE.Mesh(capGeo, capMat);
      cap.position.set(b.cx, b.cy + b.sy * 0.5 + 0.14, b.cz);
      group.add(cap);
    }
  }

  // Build walkable rooftop ramps 1:1 from shared ARENA_RAMPS
  for (const r of ARENA_RAMPS) {
    const lenZ = r.maxZ - r.minZ;
    const widthX = r.maxX - r.minX;
    const rise = r.endY - r.startY;
    const slopeLen = Math.hypot(lenZ, rise);
    const angle = Math.atan2(rise, lenZ);
    const geo = trackGeo(new THREE.BoxGeometry(widthX, 0.35, slopeLen));
    const mesh = new THREE.Mesh(geo, materials.ramp);
    mesh.position.set(
      (r.minX + r.maxX) * 0.5,
      (r.startY + r.endY) * 0.5 - 0.14,
      (r.minZ + r.maxZ) * 0.5,
    );
    mesh.rotation.x = -angle;
    mesh.castShadow = !isSoftwareGl;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // Composite Streetlamps around plaza corners (warm sodium accents)
  const poleMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.8 }));
  const lampGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffedd5,
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: 1.8,
      roughness: 0.2,
    }),
  );
  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.15, 6.2, 8));
  const armGeo = trackGeo(new THREE.BoxGeometry(1.5, 0.12, 0.12));
  const headGeo = trackGeo(new THREE.BoxGeometry(0.6, 0.14, 0.3));
  const lampPositions: Array<[number, number, number]> = [
    [-12.5, 11.5, 0],
    [12.5, 11.5, Math.PI],
    [-12.5, -11.5, 0],
    [12.5, -11.5, Math.PI],
  ];
  for (const [lx, lz, rot] of lampPositions) {
    const lamp = new THREE.Group();
    lamp.position.set(lx, 0, lz);
    lamp.rotation.y = rot;
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.y = 3.1;
    pole.castShadow = !isSoftwareGl;
    lamp.add(pole);
    const arm = new THREE.Mesh(armGeo, poleMat);
    arm.position.set(0.7, 6.1, 0);
    lamp.add(arm);
    const head = new THREE.Mesh(headGeo, lampGlowMat);
    head.position.set(1.2, 5.98, 0);
    lamp.add(head);
    group.add(lamp);
  }

  // Extended abandoned city skyline around perimeter (creates rich depth & zero floating walls)
  const skylineGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
  const skylineCount = 34;
  const inst = new THREE.InstancedMesh(skylineGeo, materials.skyline, skylineCount);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  for (let i = 0; i < skylineCount; i++) {
    const angle = (i / skylineCount) * Math.PI * 2;
    const dist = 56 + ((i * 19) % 34);
    const w = 12 + ((i * 11) % 14);
    const d = 12 + ((i * 7) % 12);
    const h = 18 + ((i * 23) % 44);
    dummy.position.set(Math.cos(angle) * dist, h * 0.5 - 0.1, Math.sin(angle) * dist);
    dummy.rotation.y = ((i % 4) * Math.PI) / 8;
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
    const tint = 0.72 + ((i * 13) % 30) / 100;
    color.setRGB(tint * 0.94, tint * 0.97, tint * 1.04);
    inst.setColorAt(i, color);
  }
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.computeBoundingSphere();
  group.add(inst);

  // Subtle decorative barrel clusters next to corners (instanced)
  const barrelMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.65 }));
  const barrelGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.95, 10));
  const barrelPos: Array<[number, number]> = [
    [-14.2, 23.0],
    [-13.5, 23.6],
    [14.2, -23.0],
    [13.5, -23.6],
    [-29.5, 12.5],
    [29.5, -12.5],
    [-3.2, 23.0],
    [3.2, -23.0],
  ];
  const barrelInst = new THREE.InstancedMesh(barrelGeo, barrelMat, barrelPos.length);
  barrelPos.forEach(([bx, bz], i) => {
    dummy.position.set(bx, 0.475, bz);
    dummy.rotation.set(0, i * 0.7, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    barrelInst.setMatrixAt(i, dummy.matrix);
  });
  barrelInst.instanceMatrix.needsUpdate = true;
  barrelInst.computeBoundingSphere();
  group.add(barrelInst);

  // Balanced 3-point warm golden-hour key light + cool sky hemisphere fill
  const hemi = new THREE.HemisphereLight(0x93c5fd, 0x6b5b4a, 0.92);
  group.add(hemi);

  const sun = new THREE.DirectionalLight(0xffe6c2, 2.2);
  sun.position.set(34, 48, -28);
  sun.castShadow = !isSoftwareGl;
  if (sun.castShadow) {
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 135;
    sun.shadow.camera.left = -46;
    sun.shadow.camera.right = 46;
    sun.shadow.camera.top = 46;
    sun.shadow.camera.bottom = -46;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
  }
  group.add(sun);

  const rim = new THREE.DirectionalLight(0x7dd3fc, 0.65);
  rim.position.set(-30, 18, 32);
  group.add(rim);

  scene.add(group);

  return {
    group,
    materials,
    dispose: () => {
      scene.remove(group);
      geos.forEach((g) => g.dispose());
      extraMats.forEach((m) => m.dispose());
      materials.dispose();
    },
  };
}
