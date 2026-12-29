import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeColorTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.max(1, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

function pseudoNoise(ctx: CanvasRenderingContext2D, w: number, h: number, count: number, alpha: number, light = false) {
  for (let i = 0; i < count; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const sz = 1 + Math.random() * 3.5;
    const shade = light ? 200 + Math.random() * 55 : Math.random() * 45;
    ctx.fillStyle = `rgba(${shade},${shade},${shade},${alpha})`;
    ctx.fillRect(x, y, sz, sz);
  }
}

export interface ArenaMaterials {
  ground: THREE.MeshStandardMaterial;
  building: THREE.MeshStandardMaterial;
  roof: THREE.MeshStandardMaterial;
  parapet: THREE.MeshStandardMaterial;
  wall: THREE.MeshStandardMaterial;
  barrier: THREE.MeshStandardMaterial;
  pillar: THREE.MeshStandardMaterial;
  monument: THREE.MeshStandardMaterial;
  crate: THREE.MeshStandardMaterial;
  ramp: THREE.MeshStandardMaterial;
  underpassRoof: THREE.MeshStandardMaterial;
  containerRed: THREE.MeshStandardMaterial;
  containerTeal: THREE.MeshStandardMaterial;
  containerAmber: THREE.MeshStandardMaterial;
  containerSlate: THREE.MeshStandardMaterial;
  skyline: THREE.MeshStandardMaterial;
  dispose: () => void;
}

function createAsphaltTexture(aniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#3b414c';
  ctx.fillRect(0, 0, 512, 512);
  // Subtle slab joints
  ctx.strokeStyle = 'rgba(20,24,30,0.45)';
  ctx.lineWidth = 3;
  for (let p = 0; p <= 512; p += 128) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(512, p);
    ctx.stroke();
  }
  // Fine grit & wear patches
  pseudoNoise(ctx, 512, 512, 3200, 0.14, false);
  pseudoNoise(ctx, 512, 512, 1800, 0.08, true);
  // Weather cracks
  ctx.strokeStyle = 'rgba(18,22,28,0.5)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 6; i++) {
    let cx = Math.random() * 512;
    let cy = Math.random() * 512;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < 5; s++) {
      cx += (Math.random() - 0.5) * 44;
      cy += (Math.random() - 0.5) * 44;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }
  return finalizeColorTexture(c, aniso, 14, 14);
}

function createConcreteTexture(
  aniso: number,
  baseHex: string,
  withHazardStripe = false,
  repeat = 1,
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);
  // Formwork panel lines
  ctx.strokeStyle = 'rgba(15,20,28,0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(2, 2, 252, 124);
  ctx.strokeRect(2, 128, 252, 126);
  // Subtle tie holes
  ctx.fillStyle = 'rgba(15,20,28,0.35)';
  for (const x of [36, 128, 220]) {
    for (const y of [32, 96, 160, 224]) {
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Grime & dust gradient near bottom
  const grad = ctx.createLinearGradient(0, 170, 0, 256);
  grad.addColorStop(0, 'rgba(30,28,24,0)');
  grad.addColorStop(1, 'rgba(26,25,22,0.35)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 170, 256, 86);
  pseudoNoise(ctx, 256, 256, 1200, 0.1, false);
  pseudoNoise(ctx, 256, 256, 700, 0.06, true);

  if (withHazardStripe) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 212, 256, 44);
    ctx.clip();
    ctx.fillStyle = '#eab308';
    ctx.fillRect(0, 212, 256, 44);
    ctx.fillStyle = '#1f2937';
    for (let x = -40; x < 300; x += 34) {
      ctx.beginPath();
      ctx.moveTo(x, 256);
      ctx.lineTo(x + 17, 256);
      ctx.lineTo(x + 41, 212);
      ctx.lineTo(x + 24, 212);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  return finalizeColorTexture(c, aniso, repeat, repeat);
}

function createContainerTexture(aniso: number, baseHex: string, darkHex: string, label: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);
  // Corrugation ribs
  for (let x = 0; x < 256; x += 16) {
    ctx.fillStyle = darkHex;
    ctx.fillRect(x, 12, 5, 232);
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    ctx.fillRect(x + 5, 12, 3, 232);
  }
  // Structural top/bottom rails
  ctx.fillStyle = darkHex;
  ctx.fillRect(0, 0, 256, 14);
  ctx.fillRect(0, 242, 256, 14);
  ctx.fillRect(0, 0, 12, 256);
  ctx.fillRect(244, 0, 12, 256);
  // Rust streaks
  ctx.fillStyle = 'rgba(92,45,22,0.22)';
  for (let i = 0; i < 8; i++) {
    ctx.fillRect(16 + Math.random() * 210, 12, 3 + Math.random() * 7, 25 + Math.random() * 90);
  }
  // Stencil mark
  ctx.fillStyle = 'rgba(241,245,249,0.72)';
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText(label, 28, 72);
  ctx.fillRect(28, 82, 68, 4);
  pseudoNoise(ctx, 256, 256, 900, 0.08, false);
  return finalizeColorTexture(c, aniso, 1, 1);
}

function createCrateTexture(aniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#8b653c';
  ctx.fillRect(0, 0, 256, 256);
  // Horizontal planks
  ctx.strokeStyle = 'rgba(42,26,12,0.65)';
  ctx.lineWidth = 3;
  for (let y = 0; y < 256; y += 32) {
    ctx.fillStyle = y % 64 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(0, y, 256, 32);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  // Outer frame & diagonal brace
  ctx.strokeStyle = '#624526';
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, 234, 234);
  ctx.beginPath();
  ctx.moveTo(16, 16);
  ctx.lineTo(240, 240);
  ctx.stroke();
  // Corner nails
  ctx.fillStyle = '#1f2937';
  for (const x of [16, 240]) {
    for (const y of [16, 240]) {
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  pseudoNoise(ctx, 256, 256, 600, 0.08, false);
  return finalizeColorTexture(c, aniso, 1, 1);
}

function createBuildingFacadeTexture(aniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#535c68';
  ctx.fillRect(0, 0, 256, 256);
  // Concrete panel horizontal bands
  for (let row = 0; row < 4; row++) {
    const y = row * 64;
    ctx.fillStyle = '#47505c';
    ctx.fillRect(0, y, 256, 10);
    for (let col = 0; col < 4; col++) {
      const x = col * 64;
      const broken = Math.sin(row * 7 + col * 13) > 0.55;
      ctx.fillStyle = broken ? '#1e2530' : '#2f4558';
      ctx.fillRect(x + 10, y + 18, 44, 34);
      // Window reflection highlight
      if (!broken) {
        ctx.fillStyle = 'rgba(200,224,244,0.18)';
        ctx.fillRect(x + 12, y + 20, 14, 30);
      }
      ctx.strokeStyle = '#333b45';
      ctx.lineWidth = 3;
      ctx.strokeRect(x + 10, y + 18, 44, 34);
    }
  }
  pseudoNoise(ctx, 256, 256, 1100, 0.08, false);
  return finalizeColorTexture(c, aniso, 1, 1);
}

function createRampTexture(aniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#4b5563';
  ctx.fillRect(0, 0, 256, 256);
  // Grip diamond ridges
  ctx.fillStyle = 'rgba(255,255,255,0.09)';
  for (let y = 8; y < 256; y += 20) {
    ctx.fillRect(10, y, 236, 4);
  }
  // Yellow edge stripes
  ctx.fillStyle = '#d97706';
  ctx.fillRect(0, 0, 14, 256);
  ctx.fillRect(242, 0, 14, 256);
  pseudoNoise(ctx, 256, 256, 700, 0.08, false);
  return finalizeColorTexture(c, aniso, 1, 2);
}

export function createArenaMaterials(renderer: THREE.WebGLRenderer): ArenaMaterials {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];

  const trackTex = (t: THREE.CanvasTexture) => {
    textures.push(t);
    return t;
  };
  const trackMat = (m: THREE.MeshStandardMaterial) => {
    materials.push(m);
    return m;
  };

  const asphalt = trackTex(createAsphaltTexture(aniso));
  const concrete = trackTex(createConcreteTexture(aniso, '#8d939b', false, 1));
  const wallConcrete = trackTex(createConcreteTexture(aniso, '#6b7280', true, 1));
  const barrierConcrete = trackTex(createConcreteTexture(aniso, '#9ca3af', true, 1));
  const buildingTex = trackTex(createBuildingFacadeTexture(aniso));
  const crateTex = trackTex(createCrateTexture(aniso));
  const rampTex = trackTex(createRampTexture(aniso));
  const cRed = trackTex(createContainerTexture(aniso, '#9b2c2c', '#63171b', 'BA-01'));
  const cTeal = trackTex(createContainerTexture(aniso, '#0f5e6e', '#0a3a44', 'FF-04'));
  const cAmber = trackTex(createContainerTexture(aniso, '#b45309', '#78350f', 'DX-07'));
  const cSlate = trackTex(createContainerTexture(aniso, '#3b4a5e', '#1e293b', 'CR-09'));

  const out: ArenaMaterials = {
    ground: trackMat(new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.92, metalness: 0.04 })),
    building: trackMat(new THREE.MeshStandardMaterial({ map: buildingTex, roughness: 0.8, metalness: 0.14 })),
    roof: trackMat(new THREE.MeshStandardMaterial({ map: concrete, color: 0x7b828a, roughness: 0.88, metalness: 0.05 })),
    parapet: trackMat(new THREE.MeshStandardMaterial({ map: concrete, color: 0x9aa0a8, roughness: 0.85, metalness: 0.06 })),
    wall: trackMat(new THREE.MeshStandardMaterial({ map: wallConcrete, roughness: 0.9, metalness: 0.05 })),
    barrier: trackMat(new THREE.MeshStandardMaterial({ map: barrierConcrete, roughness: 0.86, metalness: 0.06 })),
    pillar: trackMat(new THREE.MeshStandardMaterial({ map: concrete, color: 0x737982, roughness: 0.88, metalness: 0.08 })),
    monument: trackMat(new THREE.MeshStandardMaterial({ map: concrete, color: 0x5c6470, roughness: 0.72, metalness: 0.18 })),
    crate: trackMat(new THREE.MeshStandardMaterial({ map: crateTex, roughness: 0.88, metalness: 0.02 })),
    ramp: trackMat(new THREE.MeshStandardMaterial({ map: rampTex, roughness: 0.65, metalness: 0.35 })),
    underpassRoof: trackMat(new THREE.MeshStandardMaterial({ map: concrete, color: 0x4b5563, roughness: 0.85, metalness: 0.12 })),
    containerRed: trackMat(new THREE.MeshStandardMaterial({ map: cRed, roughness: 0.56, metalness: 0.42 })),
    containerTeal: trackMat(new THREE.MeshStandardMaterial({ map: cTeal, roughness: 0.54, metalness: 0.42 })),
    containerAmber: trackMat(new THREE.MeshStandardMaterial({ map: cAmber, roughness: 0.56, metalness: 0.42 })),
    containerSlate: trackMat(new THREE.MeshStandardMaterial({ map: cSlate, roughness: 0.58, metalness: 0.45 })),
    skyline: trackMat(new THREE.MeshStandardMaterial({ map: buildingTex, color: 0x3f4a59, roughness: 0.72, metalness: 0.25 })),
    dispose: () => {
      textures.forEach((t) => t.dispose());
      materials.forEach((m) => m.dispose());
    },
  };

  return out;
}
