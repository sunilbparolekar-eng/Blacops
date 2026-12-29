export type WeaponId =
  | 'pistol'
  | 'assault_rifle'
  | 'smg'
  | 'shotgun'
  | 'sniper'
  | 'hmg'
  | 'laser_rifle'
  | 'golden_rifle';

export type UpgradeStatKey =
  | 'damage'
  | 'magSize'
  | 'reloadSpeed'
  | 'accuracy'
  | 'recoil';

export type WeaponUpgrades = Record<UpgradeStatKey, number>;

export type GameMode = 'duel_1v1' | 'first_to_10' | 'timed_5m' | 'practice';

export type RoomStatus =
  | 'waiting'
  | 'countdown'
  | 'playing'
  | 'finished';

export interface WeaponBaseDef {
  id: WeaponId;
  name: string;
  category: 'Sidearm' | 'Rifle' | 'SMG' | 'Shotgun' | 'Sniper' | 'LMG' | 'Energy' | 'Exotic';
  price: number;
  description: string;
  damage: number;
  fireRate: number; // rounds per second
  reloadTime: number; // seconds
  magSize: number;
  range: number; // meters
  spread: number; // radians base spread
  recoil: number; // visual/aim kick factor
  pellets: number;
  auto: boolean;
  headshotMult: number;
  moveSpeedMult: number;
  zoomFov: number;
  accentColor: string;
  tracerColor: string;
  upgradeCostBase: number;
}

export interface ComputedWeaponStats {
  damage: number;
  fireRate: number;
  reloadTime: number;
  magSize: number;
  range: number;
  spread: number;
  recoil: number;
  pellets: number;
  auto: boolean;
  headshotMult: number;
  moveSpeedMult: number;
  zoomFov: number;
}

export interface DailyMission {
  id: string;
  title: string;
  description: string;
  target: number;
  progress: number;
  rewardCoins: number;
  claimed: boolean;
}

export interface PlayerProfile {
  playerId: string;
  name: string;
  coins: number;
  unlockedWeapons: WeaponId[];
  equippedWeapon: WeaponId;
  upgrades: Partial<Record<WeaponId, Partial<WeaponUpgrades>>>;
  stats: {
    wins: number;
    losses: number;
    kills: number;
    deaths: number;
    matchesPlayed: number;
    damageDealt: number;
  };
  dailyLogin: {
    lastClaimDate: string;
    streak: number;
    canClaim: boolean;
    nextReward: number;
  };
  missionsDate: string;
  missions: DailyMission[];
}

export interface PublicPlayerSnapshot {
  playerId: string;
  name: string;
  slot: 0 | 1;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  crouching: boolean;
  moving: boolean;
  sprinting: boolean;
  grounded: boolean;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnIn: number;
  spawnProtected: boolean;
  weaponId: WeaponId;
  ammo: number;
  magSize: number;
  reloading: boolean;
  reloadProgress: number;
  kills: number;
  deaths: number;
  damageDealt: number;
  shotsFired: number;
  shotsHit: number;
  connected: boolean;
  pingMs: number;
  ready: boolean;
}

export interface PracticeTargetSnapshot {
  id: string;
  x: number;
  y: number;
  z: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnIn: number;
  label: string;
}

export interface RoomSnapshot {
  code: string;
  mode: GameMode;
  isPrivate: boolean;
  hasPin: boolean;
  status: RoomStatus;
  countdown: number;
  timeRemaining: number; // seconds, 0 if unlimited
  killLimit: number; // 0 if unlimited
  players: PublicPlayerSnapshot[];
  practiceTargets: PracticeTargetSnapshot[];
  winnerId: string | null;
  endReason: string | null;
  serverTime: number;
}

export interface MatchRewardSummary {
  coinsEarned: number;
  winBonus: number;
  killBonus: number;
  participationBonus: number;
  newBalance: number;
  won: boolean;
  isDraw: boolean;
}

export interface ClientSettings {
  mouseSensitivity: number; // 0.3 - 2.5
  touchSensitivity: number; // 0.3 - 2.5
  autoShoot: boolean;
  mobileControls: 'auto' | 'always' | 'off';
  sfxVolume: number; // 0 - 1
  musicVolume: number; // 0 - 1
  graphicsQuality: 'high' | 'medium' | 'low';
  invertY: boolean;
}

export type ClientToServerMessage =
  | { type: 'auth'; ticket?: string }
  | { type: 'ping'; ts: number }
  | { type: 'create_room'; mode: GameMode; isPrivate: boolean; pin?: string }
  | { type: 'join_room'; code: string; pin?: string }
  | { type: 'queue_online'; mode: GameMode }
  | { type: 'cancel_queue' }
  | { type: 'leave_room' }
  | { type: 'toggle_ready'; ready: boolean }
  | { type: 'start_rematch' }
  | {
      type: 'state';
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
    }
  | {
      type: 'shoot';
      originX: number;
      originY: number;
      originZ: number;
      dirX: number;
      dirY: number;
      dirZ: number;
      weaponId: WeaponId;
      autoShot?: boolean;
    }
  | { type: 'reload' }
  | { type: 'switch_weapon'; weaponId: WeaponId };

export type ServerToClientMessage =
  | { type: 'authed'; playerId: string; name: string }
  | { type: 'pong'; ts: number; pingMs: number }
  | { type: 'queue_status'; searching: boolean; mode: GameMode; position: number }
  | { type: 'room_joined'; room: RoomSnapshot; yourPlayerId: string }
  | { type: 'room_update'; room: RoomSnapshot }
  | { type: 'room_left'; reason?: string }
  | { type: 'error'; message: string; code?: string }
  | {
      type: 'shot_event';
      shooterId: string;
      weaponId: WeaponId;
      origin: [number, number, number];
      impacts: Array<{
        point: [number, number, number];
        hitType: 'world' | 'player' | 'target' | 'none';
        headshot?: boolean;
        targetId?: string;
        damage?: number;
      }>;
    }
  | {
      type: 'damage_event';
      victimId: string;
      attackerId: string;
      amount: number;
      headshot: boolean;
      attackerPos: [number, number, number];
      newHp: number;
      killed: boolean;
    }
  | {
      type: 'kill_event';
      killerId: string;
      killerName: string;
      victimId: string;
      victimName: string;
      weaponId: WeaponId;
      headshot: boolean;
    }
  | { type: 'match_end'; room: RoomSnapshot; reward: MatchRewardSummary }
  | { type: 'position_correction'; x: number; y: number; z: number }
  | { type: 'player_connection'; playerId: string; name: string; connected: boolean };
