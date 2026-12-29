import * as THREE from 'three';
import type { WeaponId } from '../shared/types.ts';

export interface WeaponModelHandle {
  group: THREE.Group;
  muzzleOffset: THREE.Vector3;
  slideMesh?: THREE.Object3D;
  dispose: () => void;
}

function addPart(
  parent: THREE.Group,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

/**
 * Builds detailed multi-part composite procedural 3D weapon models facing -Z.
 * Reused identically for First-Person view, remote player hands, and the 3D Shop!
 */
export function buildWeaponModel(weaponId: WeaponId): WeaponModelHandle {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const box = (w: number, h: number, d: number) => {
    const g = new THREE.BoxGeometry(w, h, d);
    geos.push(g);
    return g;
  };
  const cyl = (rt: number, rb: number, h: number, seg = 14) => {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg);
    geos.push(g);
    return g;
  };

  const makeMat = (
    color: number,
    roughness: number,
    metalness: number,
    extra?: Partial<THREE.MeshPhysicalMaterialParameters>,
  ) => {
    const m = new THREE.MeshPhysicalMaterial({ color, roughness, metalness, ...extra });
    mats.push(m);
    return m;
  };

  const gunmetal = makeMat(0x2a313b, 0.34, 0.86);
  const darkPolymer = makeMat(0x181c22, 0.78, 0.08);
  const steel = makeMat(0x64748b, 0.24, 0.92);
  const tanPolymer = makeMat(0x8c7352, 0.72, 0.06);
  const opticGlass = makeMat(0x22d3ee, 0.08, 0.1, {
    transparent: true,
    opacity: 0.45,
    emissive: new THREE.Color(0x0ea5e9),
    emissiveIntensity: 0.7,
  });

  let muzzleOffset = new THREE.Vector3(0, 0.04, -0.55);
  let slideMesh: THREE.Object3D | undefined;

  switch (weaponId) {
    case 'pistol': {
      // Frame & grip
      addPart(group, box(0.042, 0.055, 0.22), darkPolymer, 0, 0.005, -0.02);
      addPart(group, box(0.04, 0.135, 0.058), darkPolymer, 0, -0.072, 0.058, 0.2);
      // Slide (animated recoil)
      const slide = addPart(group, box(0.044, 0.048, 0.24), steel, 0, 0.052, -0.03);
      slideMesh = slide;
      // Barrel & muzzle
      addPart(group, cyl(0.012, 0.012, 0.07, 10), gunmetal, 0, 0.05, -0.17, Math.PI / 2);
      // Front/rear iron sights + amber dot
      addPart(group, box(0.012, 0.018, 0.014), makeMat(0xf59e0b, 0.3, 0.2, { emissive: new THREE.Color(0xd97706), emissiveIntensity: 0.9 }), 0, 0.082, -0.135);
      addPart(group, box(0.036, 0.016, 0.018), gunmetal, 0, 0.08, 0.075);
      // Trigger guard & underrail
      addPart(group, box(0.024, 0.012, 0.065), gunmetal, 0, -0.028, -0.005);
      addPart(group, box(0.032, 0.016, 0.085), gunmetal, 0, -0.02, -0.095);
      muzzleOffset = new THREE.Vector3(0, 0.052, -0.22);
      break;
    }

    case 'assault_rifle': {
      // Upper & lower receiver
      addPart(group, box(0.064, 0.088, 0.34), gunmetal, 0, 0.02, 0);
      addPart(group, box(0.056, 0.062, 0.22), darkPolymer, 0, -0.035, 0.02);
      // Handguard & rail
      addPart(group, box(0.056, 0.062, 0.28), tanPolymer, 0, 0.018, -0.29);
      addPart(group, box(0.034, 0.016, 0.56), steel, 0, 0.072, -0.14);
      // Barrel & flash hider
      addPart(group, cyl(0.012, 0.014, 0.24, 12), gunmetal, 0, 0.025, -0.5, Math.PI / 2);
      addPart(group, cyl(0.019, 0.017, 0.055, 10), steel, 0, 0.025, -0.62, Math.PI / 2);
      // Curved magazine
      addPart(group, box(0.042, 0.165, 0.072), darkPolymer, 0, -0.125, -0.07, -0.18);
      // Pistol grip + angled foregrip
      addPart(group, box(0.042, 0.13, 0.056), darkPolymer, 0, -0.1, 0.11, 0.24);
      addPart(group, box(0.036, 0.068, 0.044), tanPolymer, 0, -0.048, -0.28, 0.3);
      // Buttstock
      addPart(group, box(0.046, 0.095, 0.22), tanPolymer, 0, 0.006, 0.27);
      addPart(group, box(0.052, 0.12, 0.032), darkPolymer, 0, -0.006, 0.385);
      // Holographic sight
      const sight = new THREE.Group();
      addPart(sight, box(0.048, 0.046, 0.068), gunmetal, 0, 0.102, 0.03);
      addPart(sight, box(0.036, 0.03, 0.01), opticGlass, 0, 0.104, 0.03);
      group.add(sight);
      slideMesh = addPart(group, box(0.016, 0.018, 0.04), steel, 0.038, 0.035, -0.02);
      muzzleOffset = new THREE.Vector3(0, 0.025, -0.66);
      break;
    }

    case 'smg': {
      // Compact boxy Vector chassis
      const accent = makeMat(0x0ea5e9, 0.38, 0.5);
      addPart(group, box(0.068, 0.115, 0.26), darkPolymer, 0, 0.01, -0.04);
      addPart(group, box(0.072, 0.024, 0.24), accent, 0, 0.055, -0.04);
      addPart(group, box(0.052, 0.048, 0.16), gunmetal, 0, 0.025, -0.24);
      // Suppressor stub
      addPart(group, cyl(0.022, 0.022, 0.14, 12), gunmetal, 0, 0.025, -0.37, Math.PI / 2);
      // Extended angled mag
      addPart(group, box(0.034, 0.18, 0.05), steel, 0, -0.115, -0.11, -0.28);
      // Grip & folding stock
      addPart(group, box(0.04, 0.115, 0.05), darkPolymer, 0, -0.088, 0.075, 0.22);
      addPart(group, box(0.028, 0.024, 0.21), gunmetal, 0, 0.038, 0.19);
      addPart(group, box(0.042, 0.11, 0.026), darkPolymer, 0, 0.0, 0.29);
      // Micro red dot
      addPart(group, box(0.038, 0.034, 0.044), gunmetal, 0, 0.088, -0.02);
      addPart(group, box(0.026, 0.02, 0.008), opticGlass, 0, 0.09, -0.02);
      muzzleOffset = new THREE.Vector3(0, 0.025, -0.46);
      break;
    }

    case 'shotgun': {
      const wood = makeMat(0x7c4a21, 0.72, 0.05);
      // Heavy receiver
      addPart(group, box(0.072, 0.088, 0.28), gunmetal, 0, 0.015, 0.01);
      // Thick top barrel + bottom mag tube
      addPart(group, cyl(0.022, 0.022, 0.56, 14), steel, 0, 0.042, -0.36, Math.PI / 2);
      addPart(group, cyl(0.019, 0.019, 0.44, 12), gunmetal, 0, -0.004, -0.31, Math.PI / 2);
      // Pump forend (moves on shot)
      slideMesh = addPart(group, box(0.076, 0.068, 0.19), wood, 0, -0.018, -0.28);
      // Heat shield collar
      addPart(group, box(0.068, 0.02, 0.05), darkPolymer, 0, 0.068, -0.22);
      // Side shell saddle
      for (let i = 0; i < 3; i++) {
        addPart(group, cyl(0.012, 0.012, 0.056, 10), makeMat(0xb91c1c, 0.48, 0.1), 0.044, 0.01, -0.03 + i * 0.032);
      }
      // Wooden stock & recoil pad
      addPart(group, box(0.052, 0.088, 0.3), wood, 0, -0.032, 0.28, -0.14);
      addPart(group, box(0.056, 0.118, 0.032), darkPolymer, 0, -0.052, 0.42);
      muzzleOffset = new THREE.Vector3(0, 0.042, -0.66);
      break;
    }

    case 'sniper': {
      const olive = makeMat(0x4b5842, 0.68, 0.12);
      // Long chassis
      addPart(group, box(0.062, 0.082, 0.46), olive, 0, 0.01, -0.04);
      // Heavy fluted barrel & muzzle brake
      addPart(group, cyl(0.014, 0.019, 0.68, 12), steel, 0, 0.036, -0.58, Math.PI / 2);
      addPart(group, box(0.048, 0.04, 0.075), gunmetal, 0, 0.036, -0.94);
      // Bolt handle
      slideMesh = addPart(group, box(0.055, 0.016, 0.018), steel, 0.045, 0.03, 0.06);
      // Precision high-power scope
      addPart(group, box(0.034, 0.042, 0.14), gunmetal, 0, 0.072, -0.02);
      addPart(group, cyl(0.024, 0.024, 0.28, 14), darkPolymer, 0, 0.112, -0.04, Math.PI / 2);
      addPart(group, cyl(0.032, 0.024, 0.08, 14), gunmetal, 0, 0.112, -0.21, Math.PI / 2);
      addPart(group, cyl(0.027, 0.027, 0.012, 14), opticGlass, 0, 0.112, -0.252, Math.PI / 2);
      // Mag, grip, cheek-rest stock & bipod
      addPart(group, box(0.038, 0.092, 0.078), darkPolymer, 0, -0.068, -0.08);
      addPart(group, box(0.04, 0.125, 0.055), darkPolymer, 0, -0.085, 0.14, 0.22);
      addPart(group, box(0.048, 0.105, 0.28), olive, 0, 0.005, 0.31);
      addPart(group, box(0.042, 0.032, 0.14), darkPolymer, 0, 0.068, 0.31);
      addPart(group, cyl(0.008, 0.008, 0.14, 8), steel, -0.036, -0.085, -0.44, 0.3, 0, 0.28);
      addPart(group, cyl(0.008, 0.008, 0.14, 8), steel, 0.036, -0.085, -0.44, 0.3, 0, -0.28);
      muzzleOffset = new THREE.Vector3(0, 0.036, -0.98);
      break;
    }

    case 'hmg': {
      // Heavy armored LMG body
      addPart(group, box(0.096, 0.115, 0.42), gunmetal, 0, 0.02, -0.02);
      addPart(group, box(0.086, 0.092, 0.28), darkPolymer, 0, 0.025, -0.34);
      // Perforated barrel shroud + heavy barrel
      addPart(group, cyl(0.032, 0.032, 0.34, 12), steel, 0, 0.03, -0.38, Math.PI / 2);
      addPart(group, cyl(0.018, 0.02, 0.26, 12), gunmetal, 0, 0.03, -0.62, Math.PI / 2);
      // Box drum magazine underneath
      addPart(group, box(0.118, 0.155, 0.14), makeMat(0x526149, 0.72, 0.22), 0, -0.105, -0.1);
      // Ammo belt brass accent
      addPart(group, box(0.022, 0.06, 0.075), makeMat(0xd97706, 0.28, 0.85), -0.056, -0.01, -0.08);
      // Top carry handle & feed cover
      addPart(group, box(0.06, 0.026, 0.18), steel, 0, 0.095, -0.02);
      slideMesh = addPart(group, box(0.028, 0.022, 0.05), steel, 0.062, 0.035, 0.01);
      // Heavy stock & grip
      addPart(group, box(0.046, 0.13, 0.058), darkPolymer, 0, -0.1, 0.14, 0.2);
      addPart(group, box(0.068, 0.118, 0.24), darkPolymer, 0, 0.008, 0.3);
      muzzleOffset = new THREE.Vector3(0, 0.03, -0.77);
      break;
    }

    case 'laser_rifle': {
      const whiteHull = makeMat(0xdce6f2, 0.28, 0.32, { clearcoat: 0.65, clearcoatRoughness: 0.15 });
      const plasma = makeMat(0x22d3ee, 0.12, 0.1, {
        emissive: new THREE.Color(0x06b6d4),
        emissiveIntensity: 1.8,
      });
      // Sleek sci-fi chassis
      addPart(group, box(0.066, 0.092, 0.42), whiteHull, 0, 0.018, -0.06);
      addPart(group, box(0.074, 0.036, 0.28), gunmetal, 0, -0.022, -0.08);
      // Split magnetic accelerator rails
      addPart(group, box(0.02, 0.024, 0.42), steel, -0.026, 0.038, -0.44);
      addPart(group, box(0.02, 0.024, 0.42), steel, 0.026, 0.038, -0.44);
      addPart(group, box(0.024, 0.022, 0.4), whiteHull, 0, -0.008, -0.42);
      // Glowing plasma core strip + capacitor cells
      addPart(group, box(0.016, 0.016, 0.48), plasma, 0, 0.038, -0.34);
      addPart(group, cyl(0.026, 0.026, 0.12, 12), plasma, 0, -0.085, -0.1, 0.25);
      // Holo ring sight
      addPart(group, box(0.05, 0.044, 0.07), gunmetal, 0, 0.09, 0.02);
      addPart(group, box(0.034, 0.028, 0.008), plasma, 0, 0.092, 0.02);
      // Grip & angular stock
      addPart(group, box(0.042, 0.125, 0.055), darkPolymer, 0, -0.09, 0.11, 0.22);
      addPart(group, box(0.048, 0.098, 0.24), whiteHull, 0, 0.008, 0.26);
      addPart(group, box(0.054, 0.12, 0.028), gunmetal, 0, 0, 0.39);
      muzzleOffset = new THREE.Vector3(0, 0.036, -0.68);
      break;
    }

    case 'golden_rifle': {
      // Championship brushed anisotropic gold carbine
      const gold = makeMat(0xf5c542, 0.18, 0.96, {
        anisotropy: 0.8,
        clearcoat: 0.45,
        clearcoatRoughness: 0.12,
      });
      const obsidian = makeMat(0x111827, 0.38, 0.48);
      const amberGlow = makeMat(0xfbbf24, 0.15, 0.2, {
        emissive: new THREE.Color(0xf59e0b),
        emissiveIntensity: 1.15,
      });
      addPart(group, box(0.068, 0.094, 0.36), gold, 0, 0.02, 0);
      addPart(group, box(0.06, 0.068, 0.3), obsidian, 0, 0.018, -0.31);
      // Gold inlaid rails & flutes
      addPart(group, box(0.036, 0.018, 0.6), gold, 0, 0.076, -0.14);
      addPart(group, box(0.072, 0.014, 0.24), amberGlow, 0, 0.02, -0.3);
      // Barrel & ornate compensator
      addPart(group, cyl(0.014, 0.016, 0.24, 14), gold, 0, 0.026, -0.52, Math.PI / 2);
      addPart(group, cyl(0.024, 0.019, 0.075, 10), obsidian, 0, 0.026, -0.65, Math.PI / 2);
      // Curved gold magazine
      addPart(group, box(0.044, 0.17, 0.076), gold, 0, -0.125, -0.075, -0.18);
      // Grip & crowned buttstock
      addPart(group, box(0.042, 0.132, 0.056), obsidian, 0, -0.1, 0.11, 0.24);
      addPart(group, box(0.048, 0.1, 0.24), obsidian, 0, 0.008, 0.28);
      addPart(group, box(0.054, 0.124, 0.034), gold, 0, -0.004, 0.405);
      // Reflex optic with warm amber lens
      addPart(group, box(0.05, 0.048, 0.072), gold, 0, 0.106, 0.03);
      addPart(group, box(0.036, 0.03, 0.01), amberGlow, 0, 0.108, 0.03);
      slideMesh = addPart(group, box(0.018, 0.02, 0.045), obsidian, 0.04, 0.036, -0.02);
      muzzleOffset = new THREE.Vector3(0, 0.026, -0.71);
      break;
    }
  }

  return {
    group,
    muzzleOffset,
    slideMesh,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
