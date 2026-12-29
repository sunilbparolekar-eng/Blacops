export const ARENA_HALF_SIZE = 38;
export const PLAYER_RADIUS = 0.48;
export const PLAYER_HEIGHT_STAND = 1.78;
export const PLAYER_HEIGHT_CROUCH = 1.18;
export const EYE_HEIGHT_STAND = 1.56;
export const EYE_HEIGHT_CROUCH = 0.98;
export const GRAVITY = 22.0;
export const JUMP_VELOCITY = 8.4;
export const MOVE_SPEED_WALK = 6.2;
export const MOVE_SPEED_SPRINT = 8.6;
export const MOVE_SPEED_CROUCH = 3.6;

export type BoxKind =
  | 'building'
  | 'roof'
  | 'parapet'
  | 'container_red'
  | 'container_teal'
  | 'container_amber'
  | 'container_slate'
  | 'barrier'
  | 'crate'
  | 'wall'
  | 'pillar'
  | 'monument'
  | 'underpass_wall'
  | 'underpass_roof';

export interface ArenaBox {
  id: string;
  cx: number;
  cy: number;
  cz: number;
  sx: number;
  sy: number;
  sz: number;
  kind: BoxKind;
  walkableTop?: boolean;
  /** If true, acts as visual cover/wall but blocks bullets too (all boxes block). */
}

export interface ArenaRamp {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Axis along which height rises */
  axis: 'x' | 'z';
  /** Height at min coordinate of axis */
  startY: number;
  /** Height at max coordinate of axis */
  endY: number;
}

export interface SpawnPoint {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export const SPAWN_POINTS: SpawnPoint[] = [
  { x: 0, y: 0, z: 31.5, yaw: 0 }, // South base facing North (-Z)
  { x: 0, y: 0, z: -31.5, yaw: Math.PI }, // North base facing South (+Z)
  { x: -24, y: 0, z: 22, yaw: -0.6 },
  { x: 24, y: 0, z: -22, yaw: Math.PI - 0.6 },
  { x: 24, y: 0, z: 22, yaw: 0.6 },
  { x: -24, y: 0, z: -22, yaw: Math.PI + 0.6 },
];

export const ARENA_RAMPS: ArenaRamp[] = [
  // West building rooftop ramp (rises from Z=12 up to Z=3, reaching Y=4.0)
  {
    id: 'ramp_west_south',
    minX: -27.2,
    maxX: -23.4,
    minZ: 4.0,
    maxZ: 14.0,
    axis: 'z',
    startY: 4.0,
    endY: 0.0,
  },
  // West building north ramp (rises from Z=-14 up to Z=-4)
  {
    id: 'ramp_west_north',
    minX: -27.2,
    maxX: -23.4,
    minZ: -14.0,
    maxZ: -4.0,
    axis: 'z',
    startY: 0.0,
    endY: 4.0,
  },
  // East building south ramp
  {
    id: 'ramp_east_south',
    minX: 23.4,
    maxX: 27.2,
    minZ: 4.0,
    maxZ: 14.0,
    axis: 'z',
    startY: 4.0,
    endY: 0.0,
  },
  // East building north ramp
  {
    id: 'ramp_east_north',
    minX: 23.4,
    maxX: 27.2,
    minZ: -14.0,
    maxZ: -4.0,
    axis: 'z',
    startY: 0.0,
    endY: 4.0,
  },
];

/**
 * Single source of truth for both Three.js arena visuals and server-authoritative
 * collision / raycast hit validation.
 */
export const ARENA_BOXES: ArenaBox[] = [
  // --- PERIMETER BLAST WALLS ---
  { id: 'wall_n', cx: 0, cy: 3.2, cz: -39.2, sx: 80, sy: 6.4, sz: 1.6, kind: 'wall' },
  { id: 'wall_s', cx: 0, cy: 3.2, cz: 39.2, sx: 80, sy: 6.4, sz: 1.6, kind: 'wall' },
  { id: 'wall_w', cx: -39.2, cy: 3.2, cz: 0, sx: 1.6, sy: 6.4, sz: 80, kind: 'wall' },
  { id: 'wall_e', cx: 39.2, cy: 3.2, cz: 0, sx: 1.6, sy: 6.4, sz: 80, kind: 'wall' },

  // --- WEST & EAST ABANDONED BUILDINGS (with hidden ground underpass & walkable roofs!) ---
  // West building core deck (top Y = 4.0)
  { id: 'bldg_w_deck', cx: -21.0, cy: 3.7, cz: 0, sx: 12.6, sy: 0.6, sz: 10.0, kind: 'roof', walkableTop: true },
  // West building side columns leaving an open center passage through X=-21, Z in [-2.6, 2.6]
  { id: 'bldg_w_col_nw', cx: -25.8, cy: 1.85, cz: -3.6, sx: 2.8, sy: 3.7, sz: 2.8, kind: 'building' },
  { id: 'bldg_w_col_sw', cx: -25.8, cy: 1.85, cz: 3.6, sx: 2.8, sy: 3.7, sz: 2.8, kind: 'building' },
  { id: 'bldg_w_col_ne', cx: -16.2, cy: 1.85, cz: -3.6, sx: 2.8, sy: 3.7, sz: 2.8, kind: 'building' },
  { id: 'bldg_w_col_se', cx: -16.2, cy: 1.85, cz: 3.6, sx: 2.8, sy: 3.7, sz: 2.8, kind: 'building' },
  // West parapet cover facing central plaza
  { id: 'bldg_w_para_e1', cx: -15.0, cy: 4.55, cz: -2.8, sx: 0.55, sy: 1.1, sz: 3.2, kind: 'parapet' },
  { id: 'bldg_w_para_e2', cx: -15.0, cy: 4.55, cz: 2.8, sx: 0.55, sy: 1.1, sz: 3.2, kind: 'parapet' },
  { id: 'bldg_w_para_w', cx: -27.0, cy: 4.45, cz: 0, sx: 0.55, sy: 0.9, sz: 9.2, kind: 'parapet' },
  // West rear office shell (creates a secret alley along X = -36..-32)
  { id: 'bldg_w_tower', cx: -32.2, cy: 4.8, cz: 0, sx: 4.0, sy: 9.6, sz: 12.0, kind: 'building' },

  // East building core deck (mirrored)
  { id: 'bldg_e_deck', cx: 21.0, cy: 3.7, cz: 0, sx: 12.6, sy: 0.6, sz: 10.0, kind: 'roof', walkableTop: true },
  { id: 'bldg_e_col_ne', cx: 25.8, cy: 1.85, cz: -3.6, sx: 2.8, sy: 3.7, sz: 2.8, kind: 'building' },
  { id: 'bldg_e_col_se', cx: 25.8, cy: 1.85, cz: 3.6, sx: 2.8, sy: 3.7, sz: 2.8, kind: 'building' },
  { id: 'bldg_e_col_nw', cx: 16.2, cy: 1.85, cz: -3.6, sx: 2.8, sy: 3.7, sz: 2.8, kind: 'building' },
  { id: 'bldg_e_col_sw', cx: 16.2, cy: 1.85, cz: 3.6, sx: 2.8, sy: 3.7, sz: 2.8, kind: 'building' },
  { id: 'bldg_e_para_w1', cx: 15.0, cy: 4.55, cz: -2.8, sx: 0.55, sy: 1.1, sz: 3.2, kind: 'parapet' },
  { id: 'bldg_e_para_w2', cx: 15.0, cy: 4.55, cz: 2.8, sx: 0.55, sy: 1.1, sz: 3.2, kind: 'parapet' },
  { id: 'bldg_e_para_e', cx: 27.0, cy: 4.45, cz: 0, sx: 0.55, sy: 0.9, sz: 9.2, kind: 'parapet' },
  { id: 'bldg_e_tower', cx: 32.2, cy: 4.8, cz: 0, sx: 4.0, sy: 9.6, sz: 12.0, kind: 'building' },

  // --- CENTRAL PLAZA MONUMENT & TACTICAL COVER ---
  { id: 'center_monument', cx: 0, cy: 1.5, cz: 0, sx: 3.4, sy: 3.0, sz: 3.4, kind: 'monument', walkableTop: true },
  { id: 'center_fin_n', cx: 0, cy: 0.65, cz: -5.2, sx: 4.4, sy: 1.3, sz: 0.85, kind: 'barrier' },
  { id: 'center_fin_s', cx: 0, cy: 0.65, cz: 5.2, sx: 4.4, sy: 1.3, sz: 0.85, kind: 'barrier' },
  { id: 'center_fin_w', cx: -5.6, cy: 0.65, cz: 0, sx: 0.85, sy: 1.3, sz: 4.2, kind: 'barrier' },
  { id: 'center_fin_e', cx: 5.6, cy: 0.65, cz: 0, sx: 0.85, sy: 1.3, sz: 4.2, kind: 'barrier' },

  // Diagonal plaza crates
  { id: 'crate_nw', cx: -7.5, cy: 0.75, cz: -7.5, sx: 1.5, sy: 1.5, sz: 1.5, kind: 'crate', walkableTop: true },
  { id: 'crate_nw2', cx: -6.2, cy: 0.5, cz: -8.8, sx: 1.0, sy: 1.0, sz: 1.0, kind: 'crate', walkableTop: true },
  { id: 'crate_se', cx: 7.5, cy: 0.75, cz: 7.5, sx: 1.5, sy: 1.5, sz: 1.5, kind: 'crate', walkableTop: true },
  { id: 'crate_se2', cx: 6.2, cy: 0.5, cz: 8.8, sx: 1.0, sy: 1.0, sz: 1.0, kind: 'crate', walkableTop: true },
  { id: 'crate_ne', cx: 7.6, cy: 0.75, cz: -7.6, sx: 1.6, sy: 1.5, sz: 1.6, kind: 'crate', walkableTop: true },
  { id: 'crate_sw', cx: -7.6, cy: 0.75, cz: 7.6, sx: 1.6, sy: 1.5, sz: 1.6, kind: 'crate', walkableTop: true },

  // --- SHIPPING CONTAINERS (balanced flanking lanes) ---
  // South courtyard
  { id: 'cont_s_left', cx: -11.5, cy: 1.45, cz: 19.0, sx: 2.8, sy: 2.9, sz: 7.6, kind: 'container_red', walkableTop: true },
  { id: 'cont_s_right', cx: 11.5, cy: 1.45, cz: 19.0, sx: 2.8, sy: 2.9, sz: 7.6, kind: 'container_teal', walkableTop: true },
  { id: 'cont_s_spawn_blk', cx: 0, cy: 1.25, cz: 25.0, sx: 7.8, sy: 2.5, sz: 2.4, kind: 'container_slate', walkableTop: true },
  { id: 'cont_s_corner_w', cx: -27.5, cy: 1.45, cz: 27.5, sx: 7.4, sy: 2.9, sz: 2.8, kind: 'container_amber', walkableTop: true },
  { id: 'cont_s_corner_e', cx: 27.5, cy: 1.45, cz: 27.5, sx: 7.4, sy: 2.9, sz: 2.8, kind: 'container_red', walkableTop: true },

  // North courtyard (mirrored)
  { id: 'cont_n_left', cx: -11.5, cy: 1.45, cz: -19.0, sx: 2.8, sy: 2.9, sz: 7.6, kind: 'container_teal', walkableTop: true },
  { id: 'cont_n_right', cx: 11.5, cy: 1.45, cz: -19.0, sx: 2.8, sy: 2.9, sz: 7.6, kind: 'container_amber', walkableTop: true },
  { id: 'cont_n_spawn_blk', cx: 0, cy: 1.25, cz: -25.0, sx: 7.8, sy: 2.5, sz: 2.4, kind: 'container_slate', walkableTop: true },
  { id: 'cont_n_corner_w', cx: -27.5, cy: 1.45, cz: -27.5, sx: 7.4, sy: 2.9, sz: 2.8, kind: 'container_red', walkableTop: true },
  { id: 'cont_n_corner_e', cx: 27.5, cy: 1.45, cz: -27.5, sx: 7.4, sy: 2.9, sz: 2.8, kind: 'container_teal', walkableTop: true },

  // Stacked upper accent containers for dramatic silhouette (non-blocking ground lanes)
  { id: 'cont_stack_sw', cx: -27.5, cy: 4.35, cz: 27.5, sx: 7.4, sy: 2.9, sz: 2.8, kind: 'container_slate' },
  { id: 'cont_stack_ne', cx: 27.5, cy: 4.35, cz: -27.5, sx: 7.4, sy: 2.9, sz: 2.8, kind: 'container_amber' },

  // --- CONCRETE JERSEY BARRIERS & LOW COVER ---
  { id: 'bar_s_1', cx: -5.5, cy: 0.6, cz: 15.5, sx: 3.4, sy: 1.2, sz: 0.85, kind: 'barrier' },
  { id: 'bar_s_2', cx: 5.5, cy: 0.6, cz: 15.5, sx: 3.4, sy: 1.2, sz: 0.85, kind: 'barrier' },
  { id: 'bar_n_1', cx: -5.5, cy: 0.6, cz: -15.5, sx: 3.4, sy: 1.2, sz: 0.85, kind: 'barrier' },
  { id: 'bar_n_2', cx: 5.5, cy: 0.6, cz: -15.5, sx: 3.4, sy: 1.2, sz: 0.85, kind: 'barrier' },
  { id: 'bar_spawn_s_w', cx: -8.5, cy: 0.6, cz: 31.0, sx: 3.2, sy: 1.2, sz: 0.85, kind: 'barrier' },
  { id: 'bar_spawn_s_e', cx: 8.5, cy: 0.6, cz: 31.0, sx: 3.2, sy: 1.2, sz: 0.85, kind: 'barrier' },
  { id: 'bar_spawn_n_w', cx: -8.5, cy: 0.6, cz: -31.0, sx: 3.2, sy: 1.2, sz: 0.85, kind: 'barrier' },
  { id: 'bar_spawn_n_e', cx: 8.5, cy: 0.6, cz: -31.0, sx: 3.2, sy: 1.2, sz: 0.85, kind: 'barrier' },

  // Hidden flank tunnel cover pillars
  { id: 'pillar_sw', cx: -18.5, cy: 1.6, cz: 16.5, sx: 1.4, sy: 3.2, sz: 1.4, kind: 'pillar' },
  { id: 'pillar_se', cx: 18.5, cy: 1.6, cz: 16.5, sx: 1.4, sy: 3.2, sz: 1.4, kind: 'pillar' },
  { id: 'pillar_nw', cx: -18.5, cy: 1.6, cz: -16.5, sx: 1.4, sy: 3.2, sz: 1.4, kind: 'pillar' },
  { id: 'pillar_ne', cx: 18.5, cy: 1.6, cz: -16.5, sx: 1.4, sy: 3.2, sz: 1.4, kind: 'pillar' },

  // Supply crates inside flanks
  { id: 'crate_flank_sw', cx: -21.2, cy: 0.65, cz: 21.8, sx: 1.3, sy: 1.3, sz: 1.3, kind: 'crate', walkableTop: true },
  { id: 'crate_flank_se', cx: 21.2, cy: 0.65, cz: 21.8, sx: 1.3, sy: 1.3, sz: 1.3, kind: 'crate', walkableTop: true },
  { id: 'crate_flank_nw', cx: -21.2, cy: 0.65, cz: -21.8, sx: 1.3, sy: 1.3, sz: 1.3, kind: 'crate', walkableTop: true },
  { id: 'crate_flank_ne', cx: 21.2, cy: 0.65, cz: -21.8, sx: 1.3, sy: 1.3, sz: 1.3, kind: 'crate', walkableTop: true },

  // Hidden side tunnel overhead archways (between tower & perimeter wall)
  { id: 'underpass_w_roof', cx: -36.5, cy: 3.1, cz: 0, sx: 4.6, sy: 0.5, sz: 11.2, kind: 'underpass_roof' },
  { id: 'underpass_e_roof', cx: 36.5, cy: 3.1, cz: 0, sx: 4.6, sy: 0.5, sz: 11.2, kind: 'underpass_roof' },
];

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/**
 * Returns the highest walkable surface beneath (x, z) that is at or below
 * feetY + stepTolerance.
 */
export function getGroundHeightAt(x: number, z: number, feetY: number, stepTolerance = 0.72): number {
  let highest = 0;

  // Check walkable ramps
  for (let i = 0; i < ARENA_RAMPS.length; i++) {
    const r = ARENA_RAMPS[i];
    if (x >= r.minX - 0.15 && x <= r.maxX + 0.15 && z >= r.minZ - 0.15 && z <= r.maxZ + 0.15) {
      const t =
        r.axis === 'z'
          ? Math.max(0, Math.min(1, (z - r.minZ) / (r.maxZ - r.minZ)))
          : Math.max(0, Math.min(1, (x - r.minX) / (r.maxX - r.minX)));
      const y = r.startY + (r.endY - r.startY) * t;
      if (y <= feetY + stepTolerance + 0.25 && y > highest) {
        highest = y;
      }
    }
  }

  // Check walkable box tops
  for (let i = 0; i < ARENA_BOXES.length; i++) {
    const b = ARENA_BOXES[i];
    if (!b.walkableTop) continue;
    const halfX = b.sx * 0.5 + PLAYER_RADIUS * 0.45;
    const halfZ = b.sz * 0.5 + PLAYER_RADIUS * 0.45;
    const topY = b.cy + b.sy * 0.5;
    if (
      Math.abs(x - b.cx) <= halfX &&
      Math.abs(z - b.cz) <= halfZ &&
      topY <= feetY + stepTolerance &&
      topY > highest
    ) {
      highest = topY;
    }
  }

  return highest;
}

/**
 * Resolves horizontal player circle collision against arena AABBs and clamps
 * within the playable city perimeter.
 */
export function resolvePlayerCollisions(
  x: number,
  y: number,
  z: number,
  height: number,
): { x: number; z: number } {
  let px = Math.max(-ARENA_HALF_SIZE + PLAYER_RADIUS, Math.min(ARENA_HALF_SIZE - PLAYER_RADIUS, x));
  let pz = Math.max(-ARENA_HALF_SIZE + PLAYER_RADIUS, Math.min(ARENA_HALF_SIZE - PLAYER_RADIUS, z));

  for (let iter = 0; iter < 2; iter++) {
    for (let i = 0; i < ARENA_BOXES.length; i++) {
      const b = ARENA_BOXES[i];
      const bMinY = b.cy - b.sy * 0.5;
      const bMaxY = b.cy + b.sy * 0.5;

      // Ignore boxes strictly below feet (with step allowance) or strictly above head
      if (bMaxY <= y + 0.36 || bMinY >= y + height - 0.05) continue;

      const minX = b.cx - b.sx * 0.5;
      const maxX = b.cx + b.sx * 0.5;
      const minZ = b.cz - b.sz * 0.5;
      const maxZ = b.cz + b.sz * 0.5;

      const closestX = Math.max(minX, Math.min(px, maxX));
      const closestZ = Math.max(minZ, Math.min(pz, maxZ));
      const dx = px - closestX;
      const dz = pz - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < PLAYER_RADIUS * PLAYER_RADIUS) {
        if (distSq > 0.00001) {
          const dist = Math.sqrt(distSq);
          const overlap = PLAYER_RADIUS - dist;
          px += (dx / dist) * overlap;
          pz += (dz / dist) * overlap;
        } else {
          // Inside box: push out along shallowest axis
          const penLeft = Math.abs(px - minX);
          const penRight = Math.abs(maxX - px);
          const penBack = Math.abs(pz - minZ);
          const penFront = Math.abs(maxZ - pz);
          const minPen = Math.min(penLeft, penRight, penBack, penFront);
          if (minPen === penLeft) px = minX - PLAYER_RADIUS;
          else if (minPen === penRight) px = maxX + PLAYER_RADIUS;
          else if (minPen === penBack) pz = minZ - PLAYER_RADIUS;
          else pz = maxZ + PLAYER_RADIUS;
        }
      }
    }
  }

  return { x: px, z: pz };
}

/**
 * Slab method ray vs AABB intersection. Returns hit distance t >= 0 or Infinity.
 */
export function rayIntersectsAABB(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
  maxDist: number,
): number {
  let tmin = 0;
  let tmax = maxDist;

  if (Math.abs(dx) < 1e-8) {
    if (ox < minX || ox > maxX) return Infinity;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - ox) * inv;
    let t2 = (maxX - ox) * inv;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return Infinity;
  }

  if (Math.abs(dy) < 1e-8) {
    if (oy < minY || oy > maxY) return Infinity;
  } else {
    const inv = 1 / dy;
    let t1 = (minY - oy) * inv;
    let t2 = (maxY - oy) * inv;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return Infinity;
  }

  if (Math.abs(dz) < 1e-8) {
    if (oz < minZ || oz > maxZ) return Infinity;
  } else {
    const inv = 1 / dz;
    let t1 = (minZ - oz) * inv;
    let t2 = (maxZ - oz) * inv;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return Infinity;
  }

  return tmin >= 0 && tmin <= maxDist ? tmin : Infinity;
}

/**
 * Finds nearest ray intersection with arena ground and solid AABB obstacles.
 */
export function raycastArenaWorld(
  origin: Vec3Like,
  dir: Vec3Like,
  maxDist: number,
): { dist: number; point: Vec3Like } {
  let closest = maxDist;

  // Ground plane y = 0
  if (dir.y < -1e-6) {
    const tGround = -origin.y / dir.y;
    if (tGround >= 0 && tGround < closest) {
      closest = tGround;
    }
  }

  // Arena boxes
  for (let i = 0; i < ARENA_BOXES.length; i++) {
    const b = ARENA_BOXES[i];
    const t = rayIntersectsAABB(
      origin.x,
      origin.y,
      origin.z,
      dir.x,
      dir.y,
      dir.z,
      b.cx - b.sx * 0.5,
      b.cy - b.sy * 0.5,
      b.cz - b.sz * 0.5,
      b.cx + b.sx * 0.5,
      b.cy + b.sy * 0.5,
      b.cz + b.sz * 0.5,
      closest,
    );
    if (t < closest) closest = t;
  }

  return {
    dist: closest,
    point: {
      x: origin.x + dir.x * closest,
      y: origin.y + dir.y * closest,
      z: origin.z + dir.z * closest,
    },
  };
}

/**
 * Checks ray against a standing or crouching player capsule approximated as
 * head sphere/box + torso box for crisp, fair FPS hit detection and headshots.
 */
export function raycastPlayerHitbox(
  origin: Vec3Like,
  dir: Vec3Like,
  targetPos: Vec3Like,
  crouching: boolean,
  maxDist: number,
): { hit: boolean; dist: number; headshot: boolean } {
  const height = crouching ? PLAYER_HEIGHT_CROUCH : PLAYER_HEIGHT_STAND;
  const headRadius = 0.25;
  const headCenterY = targetPos.y + height - 0.2;

  // Head box check first
  const headT = rayIntersectsAABB(
    origin.x,
    origin.y,
    origin.z,
    dir.x,
    dir.y,
    dir.z,
    targetPos.x - headRadius,
    headCenterY - headRadius,
    targetPos.z - headRadius,
    targetPos.x + headRadius,
    headCenterY + headRadius,
    targetPos.z + headRadius,
    maxDist,
  );
  if (headT < maxDist) {
    return { hit: true, dist: headT, headshot: true };
  }

  // Body box check
  const bodyHalf = 0.36;
  const bodyT = rayIntersectsAABB(
    origin.x,
    origin.y,
    origin.z,
    dir.x,
    dir.y,
    dir.z,
    targetPos.x - bodyHalf,
    targetPos.y,
    targetPos.z - bodyHalf,
    targetPos.x + bodyHalf,
    targetPos.y + height - 0.34,
    targetPos.z + bodyHalf,
    maxDist,
  );
  if (bodyT < maxDist) {
    return { hit: true, dist: bodyT, headshot: false };
  }

  return { hit: false, dist: Infinity, headshot: false };
}

export function isWalkableSurface(x: number, y: number, z: number): boolean {
  return getGroundHeightAt(x, z, y, 0.5) >= y - 0.45;
}
