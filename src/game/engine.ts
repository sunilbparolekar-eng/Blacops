import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  EYE_HEIGHT_CROUCH,
  EYE_HEIGHT_STAND,
  getGroundHeightAt,
  GRAVITY,
  JUMP_VELOCITY,
  MOVE_SPEED_CROUCH,
  MOVE_SPEED_SPRINT,
  MOVE_SPEED_WALK,
  PLAYER_HEIGHT_CROUCH,
  PLAYER_HEIGHT_STAND,
  raycastArenaWorld,
  raycastPlayerHitbox,
  rayIntersectsAABB,
  resolvePlayerCollisions,
} from '../shared/arena.ts';
import type {
  ClientSettings,
  RoomSnapshot,
  WeaponId,
} from '../shared/types.ts';
import { computeWeaponStats, WEAPONS } from '../shared/weapons.ts';
import { buildArena, type BuiltArena } from './arenaBuilder.ts';
import { soundEngine } from './audio.ts';
import {
  buildFirstPersonArms,
  createOperatorAvatar,
  createPracticeTargetVisual,
  type OperatorAvatar,
  type TargetDroneVisual,
} from './characterModel.ts';
import { buildWeaponModel, type WeaponModelHandle } from './weaponModels.ts';

// Module-scope reusable math helpers (zero GC inside render loop)
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecForward = new THREE.Vector3();
const _vecRight = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

interface TracerFx {
  line: THREE.Line;
  life: number;
  maxLife: number;
}

interface ParticleFx {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  gravity: number;
}

export interface EngineCallbacks {
  onSendState: (state: {
    seq: number;
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    crouching: boolean;
    moving: boolean;
    sprinting: boolean;
    grounded: boolean;
  }) => void;
  onShoot: (payload: {
    originX: number;
    originY: number;
    originZ: number;
    dirX: number;
    dirY: number;
    dirZ: number;
    weaponId: WeaponId;
    autoShot?: boolean;
  }) => void;
  onReload: () => void;
  onSwitchWeapon: (weaponId: WeaponId) => void;
  onPointerLockChange: (locked: boolean) => void;
  onHudTick: (info: {
    autoTargetLocked: boolean;
    crouching: boolean;
    sprinting: boolean;
    ads: boolean;
    spreadPx: number;
  }) => void;
}

export function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas').getContext('webgl2');
    if (!probe) return true;
    const ext = probe.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
    const gpu = String(probe.getParameter(param) || '');
    probe.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class FpsEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private arena: BuiltArena;
  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;

  // Mode
  private inMatch = false;
  private matchPlaying = false;
  private myPlayerId: string | null = null;
  private roomSnapshot: RoomSnapshot | null = null;
  private settings: ClientSettings;
  private myUpgrades: Partial<Record<WeaponId, Partial<Record<'damage' | 'magSize' | 'reloadSpeed' | 'accuracy' | 'recoil', number>>>> = {};
  private unlockedWeapons: WeaponId[] = ['pistol'];

  // Local player physics state
  private posX = 0;
  private posY = 0;
  private posZ = 31.5;
  private velY = 0;
  private yaw = 0;
  private pitch = 0;
  private grounded = true;
  private crouching = false;
  private sprinting = false;
  private currentEyeY = EYE_HEIGHT_STAND;
  private currentWeaponId: WeaponId = 'pistol';
  private weaponHandle: WeaponModelHandle | null = null;
  private fpArmsHandle: { group: THREE.Group; setWeaponPose: (weaponId: WeaponId) => void; dispose: () => void } | null = null;
  private showcaseGroup = new THREE.Group();
  private showcaseAvatars: OperatorAvatar[] = [];
  private weaponPivot = new THREE.Group();
  private muzzleLight = new THREE.PointLight(0xffcf70, 0, 9, 2);
  private muzzleFlashMesh: THREE.Mesh;
  private muzzleFlashTimer = 0;

  // Weapon kinematics
  private recoilKick = 0;
  private recoilPitch = 0;
  private slideKick = 0;
  private walkBobPhase = 0;
  private footstepTimer = 0;
  private lastShootTime = 0;
  private fireHeld = false;
  private adsHeld = false;
  private currentFov = 74;
  private seq = 0;
  private stateSendAccum = 0;
  private hudTickAccum = 0;
  private damageShake = 0;
  private autoTargetLocked = false;
  private pointerLocked = false;

  // Menu orbit state
  private menuOrbitAngle = 0.5;

  // Inputs
  private keys = new Set<string>();
  private touchMoveX = 0; // -1..1
  private touchMoveY = 0; // -1..1 (positive = forward)
  private touchFireHeld = false;
  private touchSprintHeld = false;

  // Remote players & practice targets
  private enemyAvatars = new Map<string, OperatorAvatar>();
  private targetVisuals = new Map<string, TargetDroneVisual>();

  // VFX pools
  private tracers: TracerFx[] = [];
  private particles: ParticleFx[] = [];
  private sparkGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);
  private smokeGeo = new THREE.SphereGeometry(0.14, 6, 5);
  private sparkMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
  private bloodMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  private smokeMat = new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.45 });

  constructor(container: HTMLElement, settings: ClientSettings, callbacks: EngineCallbacks) {
    this.container = container;
    this.settings = settings;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      74,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.08,
      360,
    );
    this.scene.add(this.camera);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    const cap = settings.graphicsQuality === 'low' ? 1 : settings.graphicsQuality === 'medium' ? 1.5 : 2;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, cap));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && settings.graphicsQuality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    const canvas = this.renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.tabIndex = 0;
    container.appendChild(canvas);

    // Mandatory studio environment map for brushed metals & glass optics
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Build shared abandoned modern city arena
    this.arena = buildArena(this.scene, this.renderer, this.isSoftwareGl);

    // Attach first-person weapon pivot to camera
    this.weaponPivot.position.set(0.24, -0.22, -0.38);
    this.camera.add(this.weaponPivot);
    this.muzzleFlashMesh = new THREE.Mesh(
      new THREE.ConeGeometry(0.09, 0.28, 7),
      new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.92 }),
    );
    this.muzzleFlashMesh.rotation.x = Math.PI / 2;
    this.muzzleFlashMesh.visible = false;
    this.weaponPivot.add(this.muzzleFlashMesh);
    this.weaponPivot.add(this.muzzleLight);
    this.fpArmsHandle = buildFirstPersonArms();
    this.weaponPivot.add(this.fpArmsHandle.group);
    this.weaponPivot.visible = false;

    // Showcase humanoid soldiers displayed on the live animated start screen only
    const blueShowcase = createOperatorAvatar('Alpha', 'assault_rifle', 'cobalt');
    blueShowcase.setLabelVisible(false);
    const redShowcase = createOperatorAvatar('Bravo', 'sniper', 'crimson');
    redShowcase.setLabelVisible(false);
    this.showcaseAvatars.push(blueShowcase, redShowcase);
    this.showcaseGroup.add(blueShowcase.group, redShowcase.group);
    this.scene.add(this.showcaseGroup);

    this.equipVisualWeapon('pistol');

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.clock.getDelta();
    this.tick();
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('contextmenu', this.handleContextMenu);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = Math.max(1, w) / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handlePointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.callbacks.onPointerLockChange(this.pointerLocked);
  };

  private handleContextMenu = (e: MouseEvent): void => {
    if (this.inMatch) e.preventDefault();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (!this.inMatch) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      e.preventDefault();
    }
    this.keys.add(e.code);
    if (e.code === 'KeyR') {
      this.callbacks.onReload();
    } else if (e.code === 'KeyC' || e.code === 'ControlLeft') {
      this.crouching = !this.crouching;
    } else if (e.code === 'Space' && this.grounded && this.matchPlaying) {
      this.velY = JUMP_VELOCITY;
      this.grounded = false;
      this.crouching = false;
    } else if (e.code === 'KeyQ') {
      this.cycleWeapon();
    } else if (e.code.startsWith('Digit')) {
      const idx = Number(e.code.slice(5)) - 1;
      if (idx >= 0 && idx < this.unlockedWeapons.length) {
        this.callbacks.onSwitchWeapon(this.unlockedWeapons[idx]);
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (!this.inMatch || !this.pointerLocked) return;
    const sens = 0.0022 * this.settings.mouseSensitivity;
    const ySign = this.settings.invertY ? -1 : 1;
    this.yaw -= e.movementX * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * sens * ySign, -1.44, 1.44);
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (!this.inMatch) return;
    if ((e.target as HTMLElement)?.closest('button, input, [data-ui-interactive]')) return;
    soundEngine.unlock();
    if (e.button === 0) {
      this.fireHeld = true;
      if (!this.pointerLocked && !('ontouchstart' in window)) {
        try {
          this.renderer.domElement.requestPointerLock();
        } catch {
          // ignore on unsupported browsers
        }
      }
      if (this.matchPlaying) {
        this.tryShoot(false);
      }
    } else if (e.button === 2) {
      this.adsHeld = true;
    }
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.fireHeld = false;
    if (e.button === 2) this.adsHeld = false;
  };

  public requestLock(): void {
    soundEngine.unlock();
    try {
      this.renderer.domElement.requestPointerLock?.();
    } catch {
      // ignore
    }
  }

  public releaseLock(): void {
    if (document.pointerLockElement) {
      try {
        document.exitPointerLock?.();
      } catch {
        // ignore
      }
    }
  }

  public updateSettings(settings: ClientSettings): void {
    this.settings = settings;
    soundEngine.setVolumes(settings.sfxVolume, settings.musicVolume);
    const cap = settings.graphicsQuality === 'low' ? 1 : settings.graphicsQuality === 'medium' ? 1.5 : 2;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, cap));
  }

  public setProfileWeapons(
    unlocked: WeaponId[],
    upgrades: Partial<Record<WeaponId, Partial<Record<'damage' | 'magSize' | 'reloadSpeed' | 'accuracy' | 'recoil', number>>>>,
  ): void {
    this.unlockedWeapons = unlocked.length > 0 ? unlocked : ['pistol'];
    this.myUpgrades = upgrades;
  }

  public enterMatch(myPlayerId: string, room: RoomSnapshot): void {
    this.inMatch = true;
    this.myPlayerId = myPlayerId;
    this.roomSnapshot = room;
    this.matchPlaying = room.status === 'playing';
    this.showcaseGroup.visible = false;
    this.weaponPivot.visible = true;
    const me = room.players.find((p) => p.playerId === myPlayerId);
    if (me) {
      this.posX = me.x;
      this.posY = me.y;
      this.posZ = me.z;
      this.yaw = me.yaw;
      this.pitch = me.pitch;
      this.equipVisualWeapon(me.weaponId);
    }
    this.syncRemoteEntities(room, 0.016);
  }

  public exitMatch(): void {
    this.inMatch = false;
    this.matchPlaying = false;
    this.roomSnapshot = null;
    this.showcaseGroup.visible = true;
    this.weaponPivot.visible = false;
    this.fireHeld = false;
    this.touchFireHeld = false;
    this.adsHeld = false;
    this.keys.clear();
    this.releaseLock();
    for (const av of this.enemyAvatars.values()) {
      this.scene.remove(av.group);
      av.dispose();
    }
    this.enemyAvatars.clear();
    for (const tv of this.targetVisuals.values()) {
      this.scene.remove(tv.group);
      tv.dispose();
    }
    this.targetVisuals.clear();
  }

  public applyRoomSnapshot(room: RoomSnapshot): void {
    this.roomSnapshot = room;
    this.matchPlaying = room.status === 'playing';
    const me = room.players.find((p) => p.playerId === this.myPlayerId);
    if (me) {
      if (me.weaponId !== this.currentWeaponId) {
        this.equipVisualWeapon(me.weaponId);
      }
      this.weaponPivot.visible = this.inMatch && me.alive;
    }
  }

  public applyPositionCorrection(x: number, y: number, z: number): void {
    this.posX = x;
    this.posY = y;
    this.posZ = z;
    this.velY = 0;
  }

  public applyDamageFeedback(): void {
    this.damageShake = Math.min(0.18, this.damageShake + 0.09);
  }

  public spawnShotEffects(
    shooterId: string,
    weaponId: WeaponId,
    origin: [number, number, number],
    impacts: Array<{
      point: [number, number, number];
      hitType: 'world' | 'player' | 'target' | 'none';
      headshot?: boolean;
      targetId?: string;
    }>,
  ): void {
    const isMine = shooterId === this.myPlayerId;
    const dist = Math.hypot(origin[0] - this.posX, origin[1] - (this.posY + 1.5), origin[2] - this.posZ);
    const atten = isMine ? 1 : Math.max(0.14, 1 - dist / 65);
    soundEngine.playGunshot(weaponId, atten);

    if (isMine && this.weaponHandle) {
      this.muzzleFlashTimer = 0.055;
      this.muzzleLight.intensity = 6;
      this.muzzleFlashMesh.visible = true;
      this.muzzleFlashMesh.position.copy(this.weaponHandle.muzzleOffset);
      this.muzzleFlashMesh.rotation.z = Math.random() * Math.PI * 2;
      const stats = computeWeaponStats(weaponId, this.myUpgrades[weaponId]);
      this.recoilKick = Math.min(0.14, this.recoilKick + stats.recoil * 1.9);
      this.recoilPitch += stats.recoil * 0.48;
      this.slideKick = 0.055;
    }

    const tracerColor = new THREE.Color(WEAPONS[weaponId].tracerColor);
    const start = new THREE.Vector3(origin[0], origin[1] - (isMine ? 0.14 : 0.06), origin[2]);

    for (const imp of impacts) {
      const end = new THREE.Vector3(imp.point[0], imp.point[1], imp.point[2]);
      const geo = new THREE.BufferGeometry().setFromPoints([start, end]);
      const mat = new THREE.LineBasicMaterial({
        color: tracerColor,
        transparent: true,
        opacity: 0.78,
      });
      const line = new THREE.Line(geo, mat);
      this.scene.add(line);
      this.tracers.push({ line, life: 0.09, maxLife: 0.09 });

      if (imp.hitType !== 'none') {
        const isHit = imp.hitType === 'player' || imp.hitType === 'target';
        this.spawnImpactParticles(end, isHit ? 6 : 4, isHit);
        if (imp.hitType === 'player' && imp.targetId) {
          this.enemyAvatars.get(imp.targetId)?.flashHit();
        } else if (imp.hitType === 'target' && imp.targetId) {
          this.targetVisuals.get(imp.targetId)?.flashHit();
        }
      }
    }
  }

  public spawnEliminationBurst(x: number, y: number, z: number): void {
    const center = new THREE.Vector3(x, y + 1.0, z);
    for (let i = 0; i < 18; i++) {
      const isSmoke = i % 3 === 0;
      const mesh = new THREE.Mesh(
        isSmoke ? this.smokeGeo : this.sparkGeo,
        isSmoke ? this.smokeMat : this.sparkMat,
      );
      mesh.position.copy(center);
      const speed = 2.5 + Math.random() * 6.5;
      const ang = Math.random() * Math.PI * 2;
      const elev = (Math.random() - 0.15) * 4.5;
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vx: Math.cos(ang) * speed,
        vy: elev + 2.5,
        vz: Math.sin(ang) * speed,
        life: isSmoke ? 0.65 : 0.42,
        maxLife: isSmoke ? 0.65 : 0.42,
        gravity: isSmoke ? -1.5 : 14,
      });
    }
  }

  private spawnImpactParticles(pos: THREE.Vector3, count: number, isFlesh: boolean): void {
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.sparkGeo, isFlesh ? this.bloodMat : this.sparkMat);
      mesh.position.copy(pos);
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vx: (Math.random() - 0.5) * 5.2,
        vy: 1 + Math.random() * 3.8,
        vz: (Math.random() - 0.5) * 5.2,
        life: 0.28,
        maxLife: 0.28,
        gravity: 13,
      });
    }
  }

  public equipVisualWeapon(weaponId: WeaponId): void {
    this.currentWeaponId = weaponId;
    if (this.weaponHandle) {
      this.weaponPivot.remove(this.weaponHandle.group);
      this.weaponHandle.dispose();
    }
    this.weaponHandle = buildWeaponModel(weaponId);
    this.weaponHandle.group.scale.setScalar(0.95);
    this.weaponPivot.add(this.weaponHandle.group);
    this.fpArmsHandle?.setWeaponPose(weaponId);
  }

  // --- Mobile Touch Control Hooks ---
  public setTouchMove(nx: number, ny: number): void {
    this.touchMoveX = THREE.MathUtils.clamp(nx, -1, 1);
    this.touchMoveY = THREE.MathUtils.clamp(ny, -1, 1);
    this.touchSprintHeld = Math.hypot(nx, ny) > 0.88;
  }

  public applyTouchLook(dx: number, dy: number): void {
    if (!this.inMatch) return;
    const sens = 0.0055 * this.settings.touchSensitivity;
    const ySign = this.settings.invertY ? -1 : 1;
    this.yaw -= dx * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * sens * ySign, -1.44, 1.44);
  }

  public setTouchFire(held: boolean): void {
    soundEngine.unlock();
    this.touchFireHeld = held;
    if (held && this.matchPlaying) {
      this.tryShoot(false);
    }
  }

  public triggerJump(): void {
    if (this.inMatch && this.matchPlaying && this.grounded) {
      this.velY = JUMP_VELOCITY;
      this.grounded = false;
      this.crouching = false;
    }
  }

  public toggleCrouch(): void {
    this.crouching = !this.crouching;
  }

  public toggleAds(): void {
    this.adsHeld = !this.adsHeld;
  }

  public cycleWeapon(): void {
    if (this.unlockedWeapons.length <= 1) return;
    const idx = this.unlockedWeapons.indexOf(this.currentWeaponId);
    const next = this.unlockedWeapons[(idx + 1) % this.unlockedWeapons.length];
    this.callbacks.onSwitchWeapon(next);
  }

  private tryShoot(autoShot: boolean): void {
    if (!this.matchPlaying || !this.roomSnapshot || !this.myPlayerId) return;
    const me = this.roomSnapshot.players.find((p) => p.playerId === this.myPlayerId);
    if (!me || !me.alive || me.reloading || me.ammo <= 0) return;

    const stats = computeWeaponStats(this.currentWeaponId, this.myUpgrades[this.currentWeaponId]);
    const now = performance.now();
    const minIntervalMs = 1000 / stats.fireRate;
    if (now - this.lastShootTime < minIntervalMs) return;
    this.lastShootTime = now;

    this.camera.getWorldPosition(_vecA);
    this.camera.getWorldDirection(_vecB);
    this.callbacks.onShoot({
      originX: _vecA.x,
      originY: _vecA.y,
      originZ: _vecA.z,
      dirX: _vecB.x,
      dirY: _vecB.y,
      dirZ: _vecB.z,
      weaponId: this.currentWeaponId,
      autoShot,
    });
  }

  private checkCrosshairEnemyLock(): boolean {
    if (!this.roomSnapshot || !this.myPlayerId) return false;
    this.camera.getWorldPosition(_vecA);
    this.camera.getWorldDirection(_vecB);

    const stats = computeWeaponStats(this.currentWeaponId, this.myUpgrades[this.currentWeaponId]);
    const worldHit = raycastArenaWorld(
      { x: _vecA.x, y: _vecA.y, z: _vecA.z },
      { x: _vecB.x, y: _vecB.y, z: _vecB.z },
      stats.range,
    );

    // Real enemy players
    for (const p of this.roomSnapshot.players) {
      if (p.playerId === this.myPlayerId || !p.alive) continue;
      const res = raycastPlayerHitbox(
        { x: _vecA.x, y: _vecA.y, z: _vecA.z },
        { x: _vecB.x, y: _vecB.y, z: _vecB.z },
        { x: p.x, y: p.y, z: p.z },
        p.crouching,
        worldHit.dist,
      );
      if (res.hit && res.dist < worldHit.dist) return true;
    }

    // Practice targets (strictly matches server hitbox so auto-shots connect cleanly)
    for (const t of this.roomSnapshot.practiceTargets) {
      if (!t.alive) continue;
      const d = rayIntersectsAABB(
        _vecA.x,
        _vecA.y,
        _vecA.z,
        _vecB.x,
        _vecB.y,
        _vecB.z,
        t.x - 0.45,
        t.y + 0.1,
        t.z - 0.45,
        t.x + 0.45,
        t.y + 1.85,
        t.z + 0.45,
        worldHit.dist,
      );
      if (d < worldHit.dist) return true;
    }

    return false;
  }

  private syncRemoteEntities(room: RoomSnapshot, dt: number): void {
    const activeEnemyIds = new Set<string>();
    for (const p of room.players) {
      if (p.playerId === this.myPlayerId) continue;
      activeEnemyIds.add(p.playerId);
      let av = this.enemyAvatars.get(p.playerId);
      if (!av) {
        av = createOperatorAvatar(p.name, p.weaponId);
        av.group.position.set(p.x, p.y, p.z);
        this.scene.add(av.group);
        this.enemyAvatars.set(p.playerId, av);
      }
      av.update(dt, p);
    }
    for (const [id, av] of this.enemyAvatars.entries()) {
      if (!activeEnemyIds.has(id)) {
        this.scene.remove(av.group);
        av.dispose();
        this.enemyAvatars.delete(id);
      }
    }

    const activeTargetIds = new Set<string>();
    for (const t of room.practiceTargets) {
      activeTargetIds.add(t.id);
      let tv = this.targetVisuals.get(t.id);
      if (!tv) {
        tv = createPracticeTargetVisual();
        this.scene.add(tv.group);
        this.targetVisuals.set(t.id, tv);
      }
      tv.group.visible = t.alive;
      tv.group.position.set(t.x, t.y, t.z);
      tv.update(dt);
    }
    for (const [id, tv] of this.targetVisuals.entries()) {
      if (!activeTargetIds.has(id)) {
        this.scene.remove(tv.group);
        tv.dispose();
        this.targetVisuals.delete(id);
      }
    }
  }

  private updateVfx(dt: number): void {
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      if (this.muzzleFlashTimer <= 0) {
        this.muzzleFlashMesh.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }

    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.scene.remove(t.line);
        t.line.geometry.dispose();
        (t.line.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      } else {
        (t.line.material as THREE.LineBasicMaterial).opacity = t.life / t.maxLife;
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.particles.splice(i, 1);
      } else {
        p.vy -= p.gravity * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        const s = Math.max(0.05, p.life / p.maxLife);
        p.mesh.scale.setScalar(s);
      }
    }
  }

  private updateLocalPlayer(dt: number): void {
    const me = this.roomSnapshot?.players.find((p) => p.playerId === this.myPlayerId);
    const stats = computeWeaponStats(this.currentWeaponId, this.myUpgrades[this.currentWeaponId]);

    // Movement input vector
    let inputX = this.touchMoveX;
    let inputZ = this.touchMoveY;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) inputX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) inputX += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) inputZ += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) inputZ -= 1;

    const len = Math.hypot(inputX, inputZ);
    if (len > 1) {
      inputX /= len;
      inputZ /= len;
    }

    const moving = len > 0.08 && this.matchPlaying && Boolean(me?.alive);
    this.sprinting =
      moving &&
      !this.crouching &&
      !this.adsHeld &&
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprintHeld) &&
      inputZ > 0.2;

    if (moving) {
      const speed =
        (this.crouching
          ? MOVE_SPEED_CROUCH
          : this.sprinting
            ? MOVE_SPEED_SPRINT
            : MOVE_SPEED_WALK) * stats.moveSpeedMult;

      _vecForward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      _vecRight.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

      const nextX = this.posX + (_vecForward.x * inputZ + _vecRight.x * inputX) * speed * dt;
      const nextZ = this.posZ + (_vecForward.z * inputZ + _vecRight.z * inputX) * speed * dt;
      const h = this.crouching ? PLAYER_HEIGHT_CROUCH : PLAYER_HEIGHT_STAND;
      const resolved = resolvePlayerCollisions(nextX, this.posY, nextZ, h);
      this.posX = resolved.x;
      this.posZ = resolved.z;
    }

    // Gravity & rooftop/ramp ground height
    const groundY = getGroundHeightAt(this.posX, this.posZ, this.posY);
    if (!this.grounded || this.posY > groundY + 0.04) {
      this.velY -= GRAVITY * dt;
      this.posY += this.velY * dt;
      if (this.posY <= groundY) {
        this.posY = groundY;
        this.velY = 0;
        this.grounded = true;
      } else {
        this.grounded = false;
      }
    } else {
      this.posY = groundY;
      this.velY = 0;
      this.grounded = true;
    }

    // Footstep sound sync
    if (moving && this.grounded) {
      this.walkBobPhase += dt * (this.sprinting ? 12.5 : this.crouching ? 5.5 : 8.5);
      this.footstepTimer -= dt;
      if (this.footstepTimer <= 0) {
        soundEngine.playFootstep(this.sprinting);
        this.footstepTimer = this.sprinting ? 0.3 : this.crouching ? 0.56 : 0.42;
      }
    } else {
      this.walkBobPhase *= Math.exp(-8 * dt);
    }

    // Smooth camera height, recoil recovery, damage shake, and ADS FOV
    const targetEye = this.crouching ? EYE_HEIGHT_CROUCH : EYE_HEIGHT_STAND;
    this.currentEyeY = THREE.MathUtils.damp(this.currentEyeY, targetEye, 12, dt);
    this.recoilKick = THREE.MathUtils.damp(this.recoilKick, 0, 14, dt);
    this.recoilPitch = THREE.MathUtils.damp(this.recoilPitch, 0, 12, dt);
    this.slideKick = THREE.MathUtils.damp(this.slideKick, 0, 18, dt);
    this.damageShake = THREE.MathUtils.damp(this.damageShake, 0, 11, dt);

    const bobY = moving && this.grounded ? Math.sin(this.walkBobPhase * 2) * 0.035 : 0;
    const bobX = moving && this.grounded ? Math.cos(this.walkBobPhase) * 0.025 : 0;
    const shakeX = this.damageShake > 0.005 ? (Math.random() - 0.5) * this.damageShake : 0;
    const shakeY = this.damageShake > 0.005 ? (Math.random() - 0.5) * this.damageShake : 0;

    this.camera.position.set(this.posX, this.posY + this.currentEyeY + bobY, this.posZ);
    _euler.set(this.pitch + this.recoilPitch * 0.55 + shakeY, this.yaw + shakeX, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(_euler);
    this.camera.updateMatrixWorld(true);

    const targetFov = this.adsHeld ? stats.zoomFov : this.sprinting ? 79 : 74;
    if (Math.abs(this.currentFov - targetFov) > 0.05) {
      this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 14, dt);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    // First-person weapon pose (smooth hip -> ADS + reload dip + recoil kick)
    const targetWx = this.adsHeld ? 0.0 : 0.24 + bobX * 0.5;
    const targetWy = me?.reloading ? -0.44 : (this.adsHeld ? -0.145 : -0.22 + bobY * 0.6);
    const targetWz = this.adsHeld ? -0.28 + this.recoilKick : -0.38 + this.recoilKick;
    this.weaponPivot.position.x = THREE.MathUtils.damp(this.weaponPivot.position.x, targetWx, 16, dt);
    this.weaponPivot.position.y = THREE.MathUtils.damp(this.weaponPivot.position.y, targetWy, 12, dt);
    this.weaponPivot.position.z = THREE.MathUtils.damp(this.weaponPivot.position.z, targetWz, 18, dt);
    this.weaponPivot.rotation.x = this.recoilKick * 1.45 - (me?.reloading ? 0.45 : 0);

    if (this.weaponHandle?.slideMesh) {
      this.weaponHandle.slideMesh.position.z =
        (this.currentWeaponId === 'shotgun' ? -0.28 : -0.03) + this.slideKick;
    }

    // Crosshair lock detection & ALWAYS-ON Auto-Shoot
    this.autoTargetLocked = this.matchPlaying && Boolean(me?.alive) && this.checkCrosshairEnemyLock();

    const wantManualFire = (this.fireHeld || this.touchFireHeld) && stats.auto;
    const wantAutoFire = this.autoTargetLocked;
    if (wantManualFire || wantAutoFire) {
      this.tryShoot(wantAutoFire && !wantManualFire);
    }

    // Network state sync (~20Hz)
    this.stateSendAccum += dt;
    if (this.stateSendAccum >= 0.05) {
      this.stateSendAccum = 0;
      this.seq += 1;
      this.callbacks.onSendState({
        seq: this.seq,
        x: this.posX,
        y: this.posY,
        z: this.posZ,
        yaw: this.yaw,
        pitch: this.pitch,
        crouching: this.crouching,
        moving,
        sprinting: this.sprinting,
        grounded: this.grounded,
      });
    }

    // Lightweight HUD callback (~15Hz so React stays ultra-snappy on phones)
    this.hudTickAccum += dt;
    if (this.hudTickAccum >= 0.066) {
      this.hudTickAccum = 0;
      const spreadPx = Math.round(
        8 + stats.spread * 240 + (moving ? 8 : 0) + this.recoilKick * 140 - (this.adsHeld ? 6 : 0),
      );
      this.callbacks.onHudTick({
        autoTargetLocked: this.autoTargetLocked,
        crouching: this.crouching,
        sprinting: this.sprinting,
        ads: this.adsHeld,
        spreadPx: Math.max(4, Math.min(44, spreadPx)),
      });
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const dt = Math.min(0.05, Math.max(0.001, this.clock.getDelta()));

    if (this.inMatch) {
      this.updateLocalPlayer(dt);
      if (this.roomSnapshot) {
        this.syncRemoteEntities(this.roomSnapshot, dt);
      }
    } else {
      // Sweeping cinematic live camera framing the two humanoid operators in the central plaza
      this.menuOrbitAngle += dt * 0.14;
      const radius = 19;
      const cx = Math.cos(this.menuOrbitAngle) * radius;
      const cz = Math.sin(this.menuOrbitAngle) * radius;
      const cy = 6.2 + Math.sin(this.menuOrbitAngle * 1.9) * 1.2;
      this.camera.position.set(cx, cy, cz);
      this.camera.lookAt(0, 1.5, 0);

      if (this.showcaseAvatars[0]) {
        this.showcaseAvatars[0].update(dt, {
          x: -3.2,
          y: 0,
          z: 8.5,
          yaw: -0.32 + Math.sin(this.menuOrbitAngle * 1.5) * 0.08,
          pitch: 0.02,
          crouching: false,
          moving: false,
          alive: true,
          spawnProtected: false,
          hp: 100,
          maxHp: 100,
          name: 'Alpha',
          weaponId: 'assault_rifle',
        });
      }
      if (this.showcaseAvatars[1]) {
        this.showcaseAvatars[1].update(dt, {
          x: 3.2,
          y: 0,
          z: -8.5,
          yaw: Math.PI - 0.32 + Math.cos(this.menuOrbitAngle * 1.5) * 0.08,
          pitch: 0.02,
          crouching: false,
          moving: false,
          alive: true,
          spawnProtected: false,
          hp: 100,
          maxHp: 100,
          name: 'Bravo',
          weaponId: 'sniper',
        });
      }
    }

    this.updateVfx(dt);
    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('contextmenu', this.handleContextMenu);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);

    this.exitMatch();
    for (const av of this.showcaseAvatars) {
      this.showcaseGroup.remove(av.group);
      av.dispose();
    }
    this.showcaseAvatars = [];
    this.weaponHandle?.dispose();
    this.fpArmsHandle?.dispose();
    this.arena.dispose();
    this.sparkGeo.dispose();
    this.smokeGeo.dispose();
    this.sparkMat.dispose();
    this.bloodMat.dispose();
    this.smokeMat.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
