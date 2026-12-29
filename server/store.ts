import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  DailyMission,
  PlayerProfile,
  UpgradeStatKey,
  WeaponId,
  WeaponUpgrades,
} from '../src/shared/types.ts';
import {
  getUpgradeCost,
  isValidWeaponId,
  MAX_UPGRADE_LEVEL,
  normalizeUpgrades,
  WEAPONS,
} from '../src/shared/weapons.ts';

interface StoredPlayerRecord {
  playerId: string;
  tokenHash: string;
  name: string;
  coins: number;
  unlockedWeapons: WeaponId[];
  equippedWeapon: WeaponId;
  upgrades: Partial<Record<WeaponId, WeaponUpgrades>>;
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
  };
  missionsDate: string;
  missions: DailyMission[];
  createdAt: string;
  updatedAt: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'players.json');

const playersById = new Map<string, StoredPlayerRecord>();
const playerIdByTokenHash = new Map<string, string>();
const wsTickets = new Map<string, { playerId: string; expiresAt: number }>();

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function getTodayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function getYesterdayUtc(): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function createDailyMissions(): DailyMission[] {
  return [
    {
      id: 'kills_5',
      title: 'Sharp Shooter',
      description: 'Score 5 eliminations in multiplayer matches',
      target: 5,
      progress: 0,
      rewardCoins: 350,
      claimed: false,
    },
    {
      id: 'win_1',
      title: 'Arena Champion',
      description: 'Win 1 online match against a real player',
      target: 1,
      progress: 0,
      rewardCoins: 450,
      claimed: false,
    },
    {
      id: 'dmg_400',
      title: 'Heavy Impact',
      description: 'Deal 400 total damage in multiplayer combat',
      target: 400,
      progress: 0,
      rewardCoins: 300,
      claimed: false,
    },
  ];
}

function ensureMissionsFresh(rec: StoredPlayerRecord): boolean {
  const today = getTodayUtc();
  if (rec.missionsDate !== today || !Array.isArray(rec.missions) || rec.missions.length === 0) {
    rec.missionsDate = today;
    rec.missions = createDailyMissions();
    return true;
  }
  return false;
}

export function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Player';
  const cleaned = raw.replace(/[^a-zA-Z0-9 _-]/g, '').trim().slice(0, 18);
  return cleaned.length >= 2 ? cleaned : 'Player';
}

export function loadStore(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(DB_PATH)) {
      saveStore();
      return;
    }
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw) as StoredPlayerRecord[];
    if (Array.isArray(parsed)) {
      for (const rec of parsed) {
        if (!rec || typeof rec.playerId !== 'string' || typeof rec.tokenHash !== 'string') continue;
        playersById.set(rec.playerId, rec);
        playerIdByTokenHash.set(rec.tokenHash, rec.playerId);
      }
    }
  } catch (err) {
    console.error('[store] Failed to load players.json:', err);
  }
}

let saveScheduled = false;
function saveStore(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const list = Array.from(playersById.values());
    const tmp = `${DB_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf8');
    fs.renameSync(tmp, DB_PATH);
  } catch (err) {
    console.error('[store] Failed to save players.json:', err);
  }
}

function scheduleSave(): void {
  if (saveScheduled) return;
  saveScheduled = true;
  setTimeout(() => {
    saveScheduled = false;
    saveStore();
  }, 150);
}

export function toPublicProfile(rec: StoredPlayerRecord): PlayerProfile {
  ensureMissionsFresh(rec);
  const today = getTodayUtc();
  const canClaim = rec.dailyLogin.lastClaimDate !== today;
  const nextStreak =
    rec.dailyLogin.lastClaimDate === getYesterdayUtc() ? (rec.dailyLogin.streak % 7) + 1 : 1;
  const effectiveStreak = canClaim ? nextStreak : rec.dailyLogin.streak;
  const nextReward = 150 + Math.min(effectiveStreak, 7) * 50;

  return {
    playerId: rec.playerId,
    name: rec.name,
    coins: rec.coins,
    unlockedWeapons: [...rec.unlockedWeapons],
    equippedWeapon: rec.equippedWeapon,
    upgrades: Object.fromEntries(
      Object.entries(rec.upgrades).map(([k, v]) => [k, { ...normalizeUpgrades(v) }]),
    ) as Partial<Record<WeaponId, Partial<WeaponUpgrades>>>,
    stats: { ...rec.stats },
    dailyLogin: {
      lastClaimDate: rec.dailyLogin.lastClaimDate,
      streak: rec.dailyLogin.streak,
      canClaim,
      nextReward,
    },
    missionsDate: rec.missionsDate,
    missions: rec.missions.map((m) => ({ ...m })),
  };
}

export function getPlayerByToken(token: string | null | undefined): StoredPlayerRecord | null {
  if (!token || typeof token !== 'string' || token.length < 16) return null;
  const id = playerIdByTokenHash.get(hashToken(token));
  if (!id) return null;
  return playersById.get(id) ?? null;
}

export function getPlayerById(playerId: string): StoredPlayerRecord | null {
  return playersById.get(playerId) ?? null;
}

export function createPlayer(nameRaw?: unknown): { record: StoredPlayerRecord; token: string } {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  const playerId = `plr_${crypto.randomBytes(8).toString('hex')}`;
  const now = new Date().toISOString();
  const record: StoredPlayerRecord = {
    playerId,
    tokenHash,
    name: sanitizeName(nameRaw || `Agent ${playerId.slice(-4).toUpperCase()}`),
    coins: 500, // Starter bonus so players can immediately buy upgrades or save for AR
    unlockedWeapons: ['pistol'],
    equippedWeapon: 'pistol',
    upgrades: {
      pistol: normalizeUpgrades(),
    },
    stats: {
      wins: 0,
      losses: 0,
      kills: 0,
      deaths: 0,
      matchesPlayed: 0,
      damageDealt: 0,
    },
    dailyLogin: {
      lastClaimDate: '',
      streak: 0,
    },
    missionsDate: getTodayUtc(),
    missions: createDailyMissions(),
    createdAt: now,
    updatedAt: now,
  };
  playersById.set(playerId, record);
  playerIdByTokenHash.set(tokenHash, playerId);
  scheduleSave();
  return { record, token };
}

export function issueWsTicket(playerId: string): string {
  // Clean expired tickets occasionally
  const now = Date.now();
  if (wsTickets.size > 500) {
    for (const [k, v] of wsTickets.entries()) {
      if (v.expiresAt < now) wsTickets.delete(k);
    }
  }
  const ticket = crypto.randomBytes(24).toString('base64url');
  wsTickets.set(ticket, { playerId, expiresAt: now + 60_000 });
  return ticket;
}

export function consumeWsTicket(ticket: string | undefined): string | null {
  if (!ticket || typeof ticket !== 'string') return null;
  const entry = wsTickets.get(ticket);
  if (!entry) return null;
  wsTickets.delete(ticket);
  if (entry.expiresAt < Date.now()) return null;
  return entry.playerId;
}

export function updatePlayerName(playerId: string, nameRaw: unknown): PlayerProfile | null {
  const rec = playersById.get(playerId);
  if (!rec) return null;
  rec.name = sanitizeName(nameRaw);
  rec.updatedAt = new Date().toISOString();
  scheduleSave();
  return toPublicProfile(rec);
}

export function claimDailyLogin(
  playerId: string,
): { ok: boolean; profile?: PlayerProfile; reward?: number; error?: string } {
  const rec = playersById.get(playerId);
  if (!rec) return { ok: false, error: 'Profile not found' };
  const today = getTodayUtc();
  if (rec.dailyLogin.lastClaimDate === today) {
    return { ok: false, error: 'Daily bonus already claimed today' };
  }
  const newStreak =
    rec.dailyLogin.lastClaimDate === getYesterdayUtc() ? (rec.dailyLogin.streak % 7) + 1 : 1;
  const reward = 150 + Math.min(newStreak, 7) * 50;
  rec.dailyLogin.lastClaimDate = today;
  rec.dailyLogin.streak = newStreak;
  rec.coins += reward;
  rec.updatedAt = new Date().toISOString();
  scheduleSave();
  return { ok: true, profile: toPublicProfile(rec), reward };
}

export function claimMissionReward(
  playerId: string,
  missionId: string,
): { ok: boolean; profile?: PlayerProfile; reward?: number; error?: string } {
  const rec = playersById.get(playerId);
  if (!rec) return { ok: false, error: 'Profile not found' };
  ensureMissionsFresh(rec);
  const mission = rec.missions.find((m) => m.id === missionId);
  if (!mission) return { ok: false, error: 'Mission not found' };
  if (mission.claimed) return { ok: false, error: 'Mission already claimed' };
  if (mission.progress < mission.target) return { ok: false, error: 'Mission not completed yet' };
  mission.claimed = true;
  rec.coins += mission.rewardCoins;
  rec.updatedAt = new Date().toISOString();
  scheduleSave();
  return { ok: true, profile: toPublicProfile(rec), reward: mission.rewardCoins };
}

export function buyWeapon(
  playerId: string,
  weaponIdRaw: string,
): { ok: boolean; profile?: PlayerProfile; error?: string } {
  const rec = playersById.get(playerId);
  if (!rec) return { ok: false, error: 'Profile not found' };
  if (!isValidWeaponId(weaponIdRaw)) return { ok: false, error: 'Invalid weapon' };
  const weapon = WEAPONS[weaponIdRaw];
  if (rec.unlockedWeapons.includes(weaponIdRaw)) {
    return { ok: false, error: 'Weapon already unlocked' };
  }
  if (rec.coins < weapon.price) {
    return { ok: false, error: 'Not enough coins' };
  }
  rec.coins -= weapon.price;
  rec.unlockedWeapons.push(weaponIdRaw);
  rec.upgrades[weaponIdRaw] = normalizeUpgrades(rec.upgrades[weaponIdRaw]);
  rec.equippedWeapon = weaponIdRaw;
  rec.updatedAt = new Date().toISOString();
  scheduleSave();
  return { ok: true, profile: toPublicProfile(rec) };
}

export function equipWeapon(
  playerId: string,
  weaponIdRaw: string,
): { ok: boolean; profile?: PlayerProfile; error?: string } {
  const rec = playersById.get(playerId);
  if (!rec) return { ok: false, error: 'Profile not found' };
  if (!isValidWeaponId(weaponIdRaw)) return { ok: false, error: 'Invalid weapon' };
  if (!rec.unlockedWeapons.includes(weaponIdRaw)) {
    return { ok: false, error: 'Weapon is locked' };
  }
  rec.equippedWeapon = weaponIdRaw;
  rec.updatedAt = new Date().toISOString();
  scheduleSave();
  return { ok: true, profile: toPublicProfile(rec) };
}

const VALID_UPGRADE_KEYS = new Set<UpgradeStatKey>([
  'damage',
  'magSize',
  'reloadSpeed',
  'accuracy',
  'recoil',
]);

export function upgradeWeapon(
  playerId: string,
  weaponIdRaw: string,
  statKeyRaw: string,
): { ok: boolean; profile?: PlayerProfile; error?: string } {
  const rec = playersById.get(playerId);
  if (!rec) return { ok: false, error: 'Profile not found' };
  if (!isValidWeaponId(weaponIdRaw)) return { ok: false, error: 'Invalid weapon' };
  if (!VALID_UPGRADE_KEYS.has(statKeyRaw as UpgradeStatKey)) {
    return { ok: false, error: 'Invalid upgrade stat' };
  }
  if (!rec.unlockedWeapons.includes(weaponIdRaw)) {
    return { ok: false, error: 'Unlock this weapon first' };
  }
  const statKey = statKeyRaw as UpgradeStatKey;
  const current = normalizeUpgrades(rec.upgrades[weaponIdRaw]);
  if (current[statKey] >= MAX_UPGRADE_LEVEL) {
    return { ok: false, error: 'Upgrade already at maximum level' };
  }
  const cost = getUpgradeCost(weaponIdRaw, current[statKey]);
  if (rec.coins < cost) {
    return { ok: false, error: 'Not enough coins' };
  }
  rec.coins -= cost;
  current[statKey] += 1;
  rec.upgrades[weaponIdRaw] = current;
  rec.updatedAt = new Date().toISOString();
  scheduleSave();
  return { ok: true, profile: toPublicProfile(rec) };
}

export function getPlayerWeaponUpgrades(playerId: string, weaponId: WeaponId): WeaponUpgrades {
  const rec = playersById.get(playerId);
  if (!rec) return normalizeUpgrades();
  return normalizeUpgrades(rec.upgrades[weaponId]);
}

export function canPlayerUseWeapon(playerId: string, weaponId: WeaponId): boolean {
  const rec = playersById.get(playerId);
  if (!rec) return weaponId === 'pistol';
  return rec.unlockedWeapons.includes(weaponId);
}

export function recordMatchOutcome(
  playerId: string,
  outcome: {
    won: boolean;
    isDraw: boolean;
    kills: number;
    deaths: number;
    damageDealt: number;
    isMultiplayer: boolean;
  },
): {
  coinsEarned: number;
  winBonus: number;
  killBonus: number;
  participationBonus: number;
  newBalance: number;
} {
  const rec = playersById.get(playerId);
  if (!rec) {
    return { coinsEarned: 0, winBonus: 0, killBonus: 0, participationBonus: 0, newBalance: 0 };
  }
  ensureMissionsFresh(rec);

  if (!outcome.isMultiplayer) {
    return {
      coinsEarned: 0,
      winBonus: 0,
      killBonus: 0,
      participationBonus: 0,
      newBalance: rec.coins,
    };
  }

  const winBonus = outcome.won ? 280 : outcome.isDraw ? 120 : 0;
  const killBonus = Math.min(outcome.kills, 50) * 45;
  const participationBonus = 80;
  const coinsEarned = winBonus + killBonus + participationBonus;

  rec.coins += coinsEarned;
  rec.stats.matchesPlayed += 1;
  rec.stats.kills += outcome.kills;
  rec.stats.deaths += outcome.deaths;
  rec.stats.damageDealt += Math.round(outcome.damageDealt);
  if (outcome.won) rec.stats.wins += 1;
  else if (!outcome.isDraw) rec.stats.losses += 1;

  for (const m of rec.missions) {
    if (m.claimed) continue;
    if (m.id === 'kills_5') m.progress = Math.min(m.target, m.progress + outcome.kills);
    if (m.id === 'win_1' && outcome.won) m.progress = Math.min(m.target, m.progress + 1);
    if (m.id === 'dmg_400') m.progress = Math.min(m.target, m.progress + Math.round(outcome.damageDealt));
  }

  rec.updatedAt = new Date().toISOString();
  scheduleSave();
  return {
    coinsEarned,
    winBonus,
    killBonus,
    participationBonus,
    newBalance: rec.coins,
  };
}
