import crypto from 'crypto';
import type http from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import {
  ARENA_HALF_SIZE,
  EYE_HEIGHT_CROUCH,
  EYE_HEIGHT_STAND,
  getGroundHeightAt,
  MOVE_SPEED_SPRINT,
  PLAYER_HEIGHT_CROUCH,
  PLAYER_HEIGHT_STAND,
  raycastArenaWorld,
  raycastPlayerHitbox,
  rayIntersectsAABB,
  SPAWN_POINTS,
} from '../src/shared/arena.ts';
import type {
  ClientToServerMessage,
  GameMode,
  PracticeTargetSnapshot,
  PublicPlayerSnapshot,
  RoomSnapshot,
  RoomStatus,
  ServerToClientMessage,
  WeaponId,
} from '../src/shared/types.ts';
import { computeWeaponStats, isValidWeaponId, WEAPONS } from '../src/shared/weapons.ts';
import {
  canPlayerUseWeapon,
  consumeWsTicket,
  getPlayerById,
  getPlayerByToken,
  getPlayerWeaponUpgrades,
  recordMatchOutcome,
} from './store.ts';

const ROOM_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TICK_MS = 50; // 20Hz authoritative simulation & broadcast
const RESPAWN_SECONDS = 3.2;
const SPAWN_PROTECTION_MS = 2200;
const RECONNECT_GRACE_MS = 25_000;
const MAX_ROOM_IDLE_MS = 10 * 60_000;

interface ServerPlayer {
  playerId: string;
  name: string;
  slot: 0 | 1;
  ws: WebSocket | null;
  connected: boolean;
  disconnectedAt: number;
  pingMs: number;
  ready: boolean;

  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  crouching: boolean;
  moving: boolean;
  sprinting: boolean;
  grounded: boolean;
  lastStateAt: number;

  hp: number;
  maxHp: number;
  alive: boolean;
  respawnAt: number;
  spawnProtectedUntil: number;

  weaponId: WeaponId;
  ammoByWeapon: Partial<Record<WeaponId, number>>;
  lastShotAt: number;
  reloading: boolean;
  reloadStartedAt: number;
  reloadEndsAt: number;

  kills: number;
  deaths: number;
  damageDealt: number;
  shotsFired: number;
  shotsHit: number;
}

interface PracticeTarget {
  id: string;
  label: string;
  baseX: number;
  baseY: number;
  baseZ: number;
  axis: 'x' | 'z';
  amplitude: number;
  speed: number;
  phase: number;
  x: number;
  y: number;
  z: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnAt: number;
}

interface GameRoom {
  code: string;
  hostId: string;
  mode: GameMode;
  isPrivate: boolean;
  pinHash: string | null;
  pinSalt: string | null;
  status: RoomStatus;
  countdownEndsAt: number;
  matchStartedAt: number;
  matchEndsAt: number; // 0 if no time limit
  killLimit: number; // 0 if unlimited
  players: Map<string, ServerPlayer>;
  practiceTargets: PracticeTarget[];
  winnerId: string | null;
  endReason: string | null;
  createdAt: number;
  lastActivityAt: number;
}

interface SocketMeta {
  playerId: string | null;
  roomCode: string | null;
  lastMsgAt: number;
  msgCountWindow: number;
  windowStart: number;
}

function hashPin(pin: string, salt?: string): { hash: string; salt: string } {
  const s = salt ?? crypto.randomBytes(12).toString('hex');
  const h = crypto.scryptSync(pin, s, 32).toString('hex');
  return { hash: h, salt: s };
}

function verifyPin(pin: string, salt: string, expectedHash: string): boolean {
  const { hash } = hashPin(pin, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function generateRoomCode(existing: Set<string>): string {
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += ROOM_CHARSET[bytes[i] % ROOM_CHARSET.length];
    }
    if (!existing.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

function getModeConfig(mode: GameMode): { killLimit: number; durationSec: number } {
  switch (mode) {
    case 'duel_1v1':
      return { killLimit: 7, durationSec: 240 };
    case 'first_to_10':
      return { killLimit: 10, durationSec: 600 };
    case 'timed_5m':
      return { killLimit: 0, durationSec: 300 };
    case 'practice':
      return { killLimit: 0, durationSec: 0 };
  }
}

function createPracticeTargets(): PracticeTarget[] {
  return [
    {
      id: 'pt_mid_1',
      label: 'Practice Target A',
      baseX: 0,
      baseY: 0,
      baseZ: -11,
      axis: 'x',
      amplitude: 5.5,
      speed: 1.25,
      phase: 0,
      x: 0,
      y: 0,
      z: -11,
      hp: 100,
      maxHp: 100,
      alive: true,
      respawnAt: 0,
    },
    {
      id: 'pt_west_rooftop',
      label: 'Practice Target B',
      baseX: -18,
      baseY: 4.0,
      baseZ: 0,
      axis: 'z',
      amplitude: 3.0,
      speed: 1.0,
      phase: 1.2,
      x: -18,
      y: 4.0,
      z: 0,
      hp: 100,
      maxHp: 100,
      alive: true,
      respawnAt: 0,
    },
    {
      id: 'pt_east_lane',
      label: 'Practice Target C',
      baseX: 14,
      baseY: 0,
      baseZ: -8,
      axis: 'z',
      amplitude: 5.5,
      speed: 1.5,
      phase: 2.5,
      x: 14,
      y: 0,
      z: -8,
      hp: 100,
      maxHp: 100,
      alive: true,
      respawnAt: 0,
    },
    {
      id: 'pt_north_far',
      label: 'Practice Target D',
      baseX: -6,
      baseY: 0,
      baseZ: -20,
      axis: 'x',
      amplitude: 4.5,
      speed: 0.9,
      phase: 0.7,
      x: -6,
      y: 0,
      z: -20,
      hp: 100,
      maxHp: 100,
      alive: true,
      respawnAt: 0,
    },
  ];
}

function isValidMode(mode: unknown): mode is GameMode {
  return mode === 'duel_1v1' || mode === 'first_to_10' || mode === 'timed_5m' || mode === 'practice';
}

export class GameServer {
  private wss: WebSocketServer;
  private rooms = new Map<string, GameRoom>();
  private socketMeta = new Map<WebSocket, SocketMeta>();
  private playerSockets = new Map<string, WebSocket>();
  private playerRoom = new Map<string, string>();
  private queues: Record<Exclude<GameMode, 'practice'>, string[]> = {
    duel_1v1: [],
    first_to_10: [],
    timed_5m: [],
  };
  private tickHandle: NodeJS.Timeout;

  constructor(httpServer: http.Server) {
    this.wss = new WebSocketServer({
      server: httpServer,
      path: '/ws',
      maxPayload: 8 * 1024,
    });

    this.wss.on('connection', (ws, req) => this.handleConnection(ws, req));
    this.tickHandle = setInterval(() => this.tick(), TICK_MS);
  }

  public dispose(): void {
    clearInterval(this.tickHandle);
    this.wss.close();
  }

  public getRoomSummary(codeRaw: string): {
    exists: boolean;
    code?: string;
    mode?: GameMode;
    isPrivate?: boolean;
    hasPin?: boolean;
    playerCount?: number;
    status?: RoomStatus;
  } {
    const code = codeRaw.toUpperCase().trim();
    const room = this.rooms.get(code);
    if (!room) return { exists: false };
    return {
      exists: true,
      code: room.code,
      mode: room.mode,
      isPrivate: room.isPrivate,
      hasPin: Boolean(room.pinHash),
      playerCount: room.players.size,
      status: room.status,
    };
  }

  public getOnlineCount(): number {
    return this.playerSockets.size;
  }

  private send(ws: WebSocket | null, msg: ServerToClientMessage): void {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Ignore send errors on closing sockets
    }
  }

  private broadcastRoom(room: GameRoom, msg: ServerToClientMessage): void {
    const raw = JSON.stringify(msg);
    for (const p of room.players.values()) {
      if (p.ws && p.ws.readyState === WebSocket.OPEN) {
        try {
          p.ws.send(raw);
        } catch {
          // Ignore send errors
        }
      }
    }
  }

  private buildRoomSnapshot(room: GameRoom): RoomSnapshot {
    const now = Date.now();
    const players: PublicPlayerSnapshot[] = [];
    for (const p of room.players.values()) {
      const stats = computeWeaponStats(p.weaponId, getPlayerWeaponUpgrades(p.playerId, p.weaponId));
      const reloadProgress = p.reloading
        ? Math.max(0, Math.min(1, (now - p.reloadStartedAt) / Math.max(1, p.reloadEndsAt - p.reloadStartedAt)))
        : 0;
      const ammo = p.ammoByWeapon[p.weaponId] ?? stats.magSize;
      players.push({
        playerId: p.playerId,
        name: p.name,
        slot: p.slot,
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: p.yaw,
        pitch: p.pitch,
        crouching: p.crouching,
        moving: p.moving,
        sprinting: p.sprinting,
        grounded: p.grounded,
        hp: p.hp,
        maxHp: p.maxHp,
        alive: p.alive,
        respawnIn: p.alive ? 0 : Math.max(0, (p.respawnAt - now) / 1000),
        spawnProtected: p.alive && now < p.spawnProtectedUntil,
        weaponId: p.weaponId,
        ammo,
        magSize: stats.magSize,
        reloading: p.reloading,
        reloadProgress,
        kills: p.kills,
        deaths: p.deaths,
        damageDealt: Math.round(p.damageDealt),
        shotsFired: p.shotsFired,
        shotsHit: p.shotsHit,
        connected: p.connected,
        pingMs: p.pingMs,
        ready: p.ready,
      });
    }
    players.sort((a, b) => a.slot - b.slot);

    const practiceTargets: PracticeTargetSnapshot[] = room.practiceTargets.map((t) => ({
      id: t.id,
      x: t.x,
      y: t.y,
      z: t.z,
      hp: t.hp,
      maxHp: t.maxHp,
      alive: t.alive,
      respawnIn: t.alive ? 0 : Math.max(0, (t.respawnAt - now) / 1000),
      label: t.label,
    }));

    return {
      code: room.code,
      mode: room.mode,
      isPrivate: room.isPrivate,
      hasPin: Boolean(room.pinHash),
      status: room.status,
      countdown:
        room.status === 'countdown' ? Math.max(0, Math.ceil((room.countdownEndsAt - now) / 1000)) : 0,
      timeRemaining:
        room.matchEndsAt > 0 && room.status === 'playing'
          ? Math.max(0, Math.ceil((room.matchEndsAt - now) / 1000))
          : room.matchEndsAt > 0 && room.status === 'countdown'
            ? getModeConfig(room.mode).durationSec
            : 0,
      killLimit: room.killLimit,
      players,
      practiceTargets,
      winnerId: room.winnerId,
      endReason: room.endReason,
      serverTime: now,
    };
  }

  private handleConnection(ws: WebSocket, req: http.IncomingMessage): void {
    const meta: SocketMeta = {
      playerId: null,
      roomCode: null,
      lastMsgAt: Date.now(),
      msgCountWindow: 0,
      windowStart: Date.now(),
    };
    this.socketMeta.set(ws, meta);

    // Attempt automatic cookie authentication on upgrade
    const cookies = parseCookies(req.headers.cookie);
    const cookiePlayer = getPlayerByToken(cookies['ba_session']);
    if (cookiePlayer) {
      this.bindPlayerSocket(ws, meta, cookiePlayer.playerId);
    }

    ws.on('message', (data) => {
      const now = Date.now();
      if (now - meta.windowStart > 1000) {
        meta.windowStart = now;
        meta.msgCountWindow = 0;
      }
      meta.msgCountWindow += 1;
      if (meta.msgCountWindow > 95) {
        // Basic rate-limit protection
        return;
      }
      meta.lastMsgAt = now;

      let msg: ClientToServerMessage;
      try {
        msg = JSON.parse(String(data)) as ClientToServerMessage;
      } catch {
        this.send(ws, { type: 'error', message: 'Malformed message' });
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;
      this.handleMessage(ws, meta, msg);
    });

    ws.on('close', () => this.handleDisconnect(ws));
    ws.on('error', () => this.handleDisconnect(ws));
  }

  private bindPlayerSocket(ws: WebSocket, meta: SocketMeta, playerId: string): void {
    const rec = getPlayerById(playerId);
    if (!rec) {
      this.send(ws, { type: 'error', message: 'Invalid session' });
      return;
    }

    // Close previous duplicate socket cleanly if still open
    const existing = this.playerSockets.get(playerId);
    if (existing && existing !== ws) {
      try {
        existing.close(4000, 'Superseded by new connection');
      } catch {
        // ignore
      }
    }

    meta.playerId = playerId;
    this.playerSockets.set(playerId, ws);
    this.send(ws, { type: 'authed', playerId, name: rec.name });

    // Reconnect seamlessly if player still has an active room slot
    const roomCode = this.playerRoom.get(playerId);
    if (roomCode) {
      const room = this.rooms.get(roomCode);
      const sp = room?.players.get(playerId);
      if (room && sp) {
        sp.ws = ws;
        sp.connected = true;
        sp.disconnectedAt = 0;
        sp.name = rec.name;
        meta.roomCode = room.code;
        this.send(ws, {
          type: 'room_joined',
          room: this.buildRoomSnapshot(room),
          yourPlayerId: playerId,
        });
        this.broadcastRoom(room, {
          type: 'player_connection',
          playerId,
          name: sp.name,
          connected: true,
        });
      } else {
        this.playerRoom.delete(playerId);
      }
    }
  }

  private handleMessage(ws: WebSocket, meta: SocketMeta, msg: ClientToServerMessage): void {
    if (msg.type === 'auth') {
      const ticketPlayerId = consumeWsTicket(msg.ticket);
      if (ticketPlayerId) {
        this.bindPlayerSocket(ws, meta, ticketPlayerId);
      } else if (!meta.playerId) {
        this.send(ws, { type: 'error', message: 'Authentication required' });
      }
      return;
    }

    if (msg.type === 'ping') {
      const ts = typeof msg.ts === 'number' ? msg.ts : Date.now();
      let pingMs = 0;
      if (meta.playerId) {
        const roomCode = this.playerRoom.get(meta.playerId);
        const sp = roomCode ? this.rooms.get(roomCode)?.players.get(meta.playerId) : undefined;
        if (sp && ts > 0 && Date.now() >= ts) {
          pingMs = Math.min(999, Math.max(1, Math.round(Date.now() - ts)));
          sp.pingMs = pingMs;
        }
      }
      this.send(ws, { type: 'pong', ts, pingMs });
      return;
    }

    if (!meta.playerId) {
      this.send(ws, { type: 'error', message: 'Please sign in first' });
      return;
    }

    const playerId = meta.playerId;

    switch (msg.type) {
      case 'create_room': {
        if (!isValidMode(msg.mode)) {
          this.send(ws, { type: 'error', message: 'Invalid game mode' });
          return;
        }
        const pin = typeof msg.pin === 'string' ? msg.pin.trim().slice(0, 8) : '';
        this.leaveCurrentRoom(playerId, true);
        this.removeFromQueues(playerId);
        const room = this.createRoom(playerId, msg.mode, Boolean(msg.isPrivate), pin);
        const sp = this.addPlayerToRoom(room, playerId, ws, 0);
        if (room.mode === 'practice') {
          this.startMatch(room);
        }
        meta.roomCode = room.code;
        this.send(ws, {
          type: 'room_joined',
          room: this.buildRoomSnapshot(room),
          yourPlayerId: sp.playerId,
        });
        break;
      }

      case 'join_room': {
        const code = typeof msg.code === 'string' ? msg.code.toUpperCase().trim() : '';
        if (!/^[A-Z0-9]{6}$/.test(code)) {
          this.send(ws, { type: 'error', message: 'Room code must be 6 letters or numbers.' });
          return;
        }
        const room = this.rooms.get(code);
        if (!room) {
          this.send(ws, { type: 'error', message: `Room ${code} was not found.` });
          return;
        }
        if (room.mode === 'practice') {
          this.send(ws, { type: 'error', message: 'Cannot join a solo practice room.' });
          return;
        }
        // Allow seamless reconnect if already in room
        if (room.players.has(playerId)) {
          const existing = room.players.get(playerId)!;
          existing.ws = ws;
          existing.connected = true;
          meta.roomCode = room.code;
          this.send(ws, {
            type: 'room_joined',
            room: this.buildRoomSnapshot(room),
            yourPlayerId: playerId,
          });
          return;
        }
        if (room.players.size >= 2) {
          this.send(ws, { type: 'error', message: 'That room is already full (2/2 players).' });
          return;
        }
        if (room.pinHash && room.pinSalt) {
          const pin = typeof msg.pin === 'string' ? msg.pin.trim() : '';
          if (!pin || !verifyPin(pin, room.pinSalt, room.pinHash)) {
            this.send(ws, {
              type: 'error',
              code: 'PIN_REQUIRED',
              message: pin ? 'Incorrect room PIN.' : 'This private room requires a PIN.',
            });
            return;
          }
        }
        this.leaveCurrentRoom(playerId, true);
        this.removeFromQueues(playerId);
        const usedSlot = Array.from(room.players.values())[0]?.slot;
        const slot: 0 | 1 = usedSlot === 0 ? 1 : 0;
        const sp = this.addPlayerToRoom(room, playerId, ws, slot);
        meta.roomCode = room.code;
        room.lastActivityAt = Date.now();
        this.send(ws, {
          type: 'room_joined',
          room: this.buildRoomSnapshot(room),
          yourPlayerId: sp.playerId,
        });
        this.broadcastRoom(room, { type: 'room_update', room: this.buildRoomSnapshot(room) });
        // Automatically launch countdown once both real players are in!
        if (room.players.size === 2 && room.status === 'waiting') {
          this.startCountdown(room);
        }
        break;
      }

      case 'queue_online': {
        if (!isValidMode(msg.mode) || msg.mode === 'practice') {
          this.send(ws, { type: 'error', message: 'Select a multiplayer mode.' });
          return;
        }
        this.leaveCurrentRoom(playerId, true);
        this.removeFromQueues(playerId);
        const q = this.queues[msg.mode];
        // Clean stale entries
        const filtered = q.filter((id) => id !== playerId && this.playerSockets.has(id));
        this.queues[msg.mode] = filtered;

        if (filtered.length > 0) {
          const opponentId = filtered.shift()!;
          const oppWs = this.playerSockets.get(opponentId);
          if (oppWs && oppWs.readyState === WebSocket.OPEN) {
            const room = this.createRoom(opponentId, msg.mode, false, '');
            const sp1 = this.addPlayerToRoom(room, opponentId, oppWs, 0);
            const sp2 = this.addPlayerToRoom(room, playerId, ws, 1);
            const oppMeta = this.socketMeta.get(oppWs);
            if (oppMeta) oppMeta.roomCode = room.code;
            meta.roomCode = room.code;
            this.send(oppWs, { type: 'queue_status', searching: false, mode: msg.mode, position: 0 });
            this.send(ws, { type: 'queue_status', searching: false, mode: msg.mode, position: 0 });
            this.send(oppWs, {
              type: 'room_joined',
              room: this.buildRoomSnapshot(room),
              yourPlayerId: sp1.playerId,
            });
            this.send(ws, {
              type: 'room_joined',
              room: this.buildRoomSnapshot(room),
              yourPlayerId: sp2.playerId,
            });
            this.startCountdown(room);
            return;
          }
        }
        this.queues[msg.mode].push(playerId);
        this.send(ws, {
          type: 'queue_status',
          searching: true,
          mode: msg.mode,
          position: this.queues[msg.mode].length,
        });
        break;
      }

      case 'cancel_queue': {
        this.removeFromQueues(playerId);
        this.send(ws, { type: 'queue_status', searching: false, mode: 'duel_1v1', position: 0 });
        break;
      }

      case 'leave_room': {
        this.leaveCurrentRoom(playerId, false);
        meta.roomCode = null;
        this.send(ws, { type: 'room_left' });
        break;
      }

      case 'toggle_ready': {
        const room = this.getRoomForPlayer(playerId);
        if (!room) return;
        const sp = room.players.get(playerId);
        if (!sp) return;
        sp.ready = Boolean(msg.ready);
        this.broadcastRoom(room, { type: 'room_update', room: this.buildRoomSnapshot(room) });
        if (room.players.size === 2 && room.status === 'waiting') {
          this.startCountdown(room);
        }
        break;
      }

      case 'start_rematch': {
        const room = this.getRoomForPlayer(playerId);
        if (!room || room.status !== 'finished') return;
        if (room.mode === 'practice') {
          this.resetRoomForMatch(room);
          this.startMatch(room);
        } else if (room.players.size === 2) {
          this.resetRoomForMatch(room);
          this.startCountdown(room);
        } else {
          this.send(ws, { type: 'error', message: 'Waiting for your opponent to return.' });
        }
        break;
      }

      case 'state': {
        const room = this.getRoomForPlayer(playerId);
        if (!room) return;
        const sp = room.players.get(playerId);
        if (!sp || !sp.alive) return;
        if (room.status !== 'playing' && room.status !== 'countdown') return;

        const now = Date.now();
        const dt = Math.min(0.45, Math.max(0.016, (now - sp.lastStateAt) / 1000));
        sp.lastStateAt = now;
        room.lastActivityAt = now;

        const nx = Number(msg.x);
        const ny = Number(msg.y);
        const nz = Number(msg.z);
        const yaw = Number(msg.yaw);
        const pitch = Number(msg.pitch);
        if (![nx, ny, nz, yaw, pitch].every(Number.isFinite)) return;

        // Server-authoritative speed & bounds validation (prevents teleport cheats)
        const clampedX = Math.max(-ARENA_HALF_SIZE + 0.5, Math.min(ARENA_HALF_SIZE - 0.5, nx));
        const clampedZ = Math.max(-ARENA_HALF_SIZE + 0.5, Math.min(ARENA_HALF_SIZE - 0.5, nz));
        const maxMoveDist = MOVE_SPEED_SPRINT * 1.45 * dt + 0.65;
        const dx = clampedX - sp.x;
        const dz = clampedZ - sp.z;
        const horizDist = Math.hypot(dx, dz);

        if (horizDist > maxMoveDist && room.status === 'playing') {
          // Reject impossible jump/teleport & gently correct client
          this.send(ws, { type: 'position_correction', x: sp.x, y: sp.y, z: sp.z });
          return;
        }

        const groundY = getGroundHeightAt(clampedX, clampedZ, Math.max(sp.y, ny));
        const safeY = Math.max(groundY, Math.min(10.5, ny));

        if (room.status === 'playing') {
          sp.x = clampedX;
          sp.y = safeY;
          sp.z = clampedZ;
        }
        sp.yaw = yaw;
        sp.pitch = Math.max(-1.48, Math.min(1.48, pitch));
        sp.crouching = Boolean(msg.crouching);
        sp.moving = Boolean(msg.moving) && horizDist > 0.01;
        sp.sprinting = Boolean(msg.sprinting) && !sp.crouching;
        sp.grounded = Boolean(msg.grounded);
        break;
      }

      case 'switch_weapon': {
        const room = this.getRoomForPlayer(playerId);
        if (!room) return;
        const sp = room.players.get(playerId);
        if (!sp) return;
        if (!isValidWeaponId(msg.weaponId)) return;
        if (!canPlayerUseWeapon(playerId, msg.weaponId)) {
          this.send(ws, { type: 'error', message: 'Weapon is locked. Unlock it in the Shop.' });
          return;
        }
        if (sp.weaponId === msg.weaponId) return;
        sp.weaponId = msg.weaponId;
        sp.reloading = false;
        const stats = computeWeaponStats(msg.weaponId, getPlayerWeaponUpgrades(playerId, msg.weaponId));
        if (sp.ammoByWeapon[msg.weaponId] === undefined) {
          sp.ammoByWeapon[msg.weaponId] = stats.magSize;
        }
        break;
      }

      case 'reload': {
        const room = this.getRoomForPlayer(playerId);
        if (!room || room.status !== 'playing') return;
        const sp = room.players.get(playerId);
        if (!sp || !sp.alive || sp.reloading) return;
        this.startReload(sp);
        break;
      }

      case 'shoot': {
        const room = this.getRoomForPlayer(playerId);
        if (!room || room.status !== 'playing') return;
        const sp = room.players.get(playerId);
        if (!sp || !sp.alive || sp.reloading) return;
        this.handleShot(room, sp, msg);
        break;
      }
    }
  }

  private createRoom(hostId: string, mode: GameMode, isPrivate: boolean, pin: string): GameRoom {
    const code = generateRoomCode(new Set(this.rooms.keys()));
    const cfg = getModeConfig(mode);
    const hasPin = isPrivate && pin.length > 0;
    const hashed = hasPin ? hashPin(pin) : null;
    const room: GameRoom = {
      code,
      hostId,
      mode,
      isPrivate,
      pinHash: hashed?.hash ?? null,
      pinSalt: hashed?.salt ?? null,
      status: 'waiting',
      countdownEndsAt: 0,
      matchStartedAt: 0,
      matchEndsAt: 0,
      killLimit: cfg.killLimit,
      players: new Map(),
      practiceTargets: mode === 'practice' ? createPracticeTargets() : [],
      winnerId: null,
      endReason: null,
      createdAt: Date.now(),
      lastActivityAt: Date.now(),
    };
    this.rooms.set(code, room);
    return room;
  }

  private addPlayerToRoom(room: GameRoom, playerId: string, ws: WebSocket, slot: 0 | 1): ServerPlayer {
    const rec = getPlayerById(playerId);
    const spawn = SPAWN_POINTS[slot] ?? SPAWN_POINTS[0];
    const weaponId: WeaponId = rec?.equippedWeapon ?? 'pistol';
    const safeWeapon: WeaponId = canPlayerUseWeapon(playerId, weaponId) ? weaponId : 'pistol';
    const stats = computeWeaponStats(safeWeapon, getPlayerWeaponUpgrades(playerId, safeWeapon));

    const sp: ServerPlayer = {
      playerId,
      name: rec?.name ?? 'Player',
      slot,
      ws,
      connected: true,
      disconnectedAt: 0,
      pingMs: 0,
      ready: true,
      x: spawn.x,
      y: spawn.y,
      z: spawn.z,
      yaw: spawn.yaw,
      pitch: 0,
      crouching: false,
      moving: false,
      sprinting: false,
      grounded: true,
      lastStateAt: Date.now(),
      hp: 100,
      maxHp: 100,
      alive: true,
      respawnAt: 0,
      spawnProtectedUntil: Date.now() + SPAWN_PROTECTION_MS,
      weaponId: safeWeapon,
      ammoByWeapon: { [safeWeapon]: stats.magSize },
      lastShotAt: 0,
      reloading: false,
      reloadStartedAt: 0,
      reloadEndsAt: 0,
      kills: 0,
      deaths: 0,
      damageDealt: 0,
      shotsFired: 0,
      shotsHit: 0,
    };

    room.players.set(playerId, sp);
    this.playerRoom.set(playerId, room.code);
    return sp;
  }

  private startReload(sp: ServerPlayer): void {
    const stats = computeWeaponStats(sp.weaponId, getPlayerWeaponUpgrades(sp.playerId, sp.weaponId));
    const ammo = sp.ammoByWeapon[sp.weaponId] ?? stats.magSize;
    if (ammo >= stats.magSize) return;
    const now = Date.now();
    sp.reloading = true;
    sp.reloadStartedAt = now;
    sp.reloadEndsAt = now + stats.reloadTime * 1000;
  }

  private handleShot(
    room: GameRoom,
    sp: ServerPlayer,
    msg: Extract<ClientToServerMessage, { type: 'shoot' }>,
  ): void {
    const now = Date.now();
    const weaponId = sp.weaponId;
    if (msg.weaponId !== weaponId) return;

    const stats = computeWeaponStats(weaponId, getPlayerWeaponUpgrades(sp.playerId, weaponId));
    const minIntervalMs = Math.max(45, Math.floor((1000 / stats.fireRate) * 0.85));
    if (now - sp.lastShotAt < minIntervalMs) return;

    const currentAmmo = sp.ammoByWeapon[weaponId] ?? stats.magSize;
    if (currentAmmo <= 0) {
      this.startReload(sp);
      return;
    }

    // Validate shot origin against server-known eye position (prevents shooting through walls across map)
    const eyeY = sp.y + (sp.crouching ? EYE_HEIGHT_CROUCH : EYE_HEIGHT_STAND);
    const ox = Number(msg.originX);
    const oy = Number(msg.originY);
    const oz = Number(msg.originZ);
    const originValid =
      [ox, oy, oz].every(Number.isFinite) &&
      Math.hypot(ox - sp.x, oy - eyeY, oz - sp.z) <= 1.65;
    const origin = originValid
      ? { x: ox, y: oy, z: oz }
      : { x: sp.x, y: eyeY, z: sp.z };

    const rawDx = Number(msg.dirX);
    const rawDy = Number(msg.dirY);
    const rawDz = Number(msg.dirZ);
    const len = Math.hypot(rawDx, rawDy, rawDz);
    if (!Number.isFinite(len) || len < 0.1) return;
    const baseDir = { x: rawDx / len, y: rawDy / len, z: rawDz / len };

    // Consume 1 ammo authoritatively
    sp.lastShotAt = now;
    sp.ammoByWeapon[weaponId] = currentAmmo - 1;
    sp.shotsFired += 1;
    if (sp.ammoByWeapon[weaponId] === 0) {
      this.startReload(sp);
    }

    const impacts: Array<{
      point: [number, number, number];
      hitType: 'world' | 'player' | 'target' | 'none';
      headshot?: boolean;
      targetId?: string;
      damage?: number;
    }> = [];

    let totalDamageThisShot = 0;
    let hitAnyPlayer = false;
    let hitAnyHeadshot = false;
    let victimPlayer: ServerPlayer | null = null;

    // Fire all pellets (1 for normal guns, 7 for shotgun)
    for (let pIdx = 0; pIdx < stats.pellets; pIdx++) {
      const spreadAmount = stats.spread * (sp.moving ? 1.25 : 1.0) * (sp.crouching ? 0.78 : 1.0);
      const sx = baseDir.x + (Math.random() - 0.5) * 2 * spreadAmount;
      const sy = baseDir.y + (Math.random() - 0.5) * 2 * spreadAmount;
      const sz = baseDir.z + (Math.random() - 0.5) * 2 * spreadAmount;
      const slen = Math.hypot(sx, sy, sz);
      const dir = { x: sx / slen, y: sy / slen, z: sz / slen };

      const worldHit = raycastArenaWorld(origin, dir, stats.range);
      let closestDist = worldHit.dist;
      let hitType: 'world' | 'player' | 'target' | 'none' =
        worldHit.dist < stats.range ? 'world' : 'none';
      let hitHeadshot = false;
      let hitTargetId: string | undefined;
      let hitPlayer: ServerPlayer | null = null;
      let hitPracticeTarget: PracticeTarget | null = null;

      // Check real enemy player hitbox
      for (const other of room.players.values()) {
        if (other.playerId === sp.playerId || !other.alive) continue;
        const res = raycastPlayerHitbox(
          origin,
          dir,
          { x: other.x, y: other.y, z: other.z },
          other.crouching,
          closestDist,
        );
        if (res.hit && res.dist < closestDist) {
          closestDist = res.dist;
          hitType = 'player';
          hitHeadshot = res.headshot;
          hitPlayer = other;
          hitPracticeTarget = null;
          hitTargetId = other.playerId;
        }
      }

      // Check practice targets in solo practice mode
      for (const t of room.practiceTargets) {
        if (!t.alive) continue;
        const tDist = rayIntersectsAABB(
          origin.x,
          origin.y,
          origin.z,
          dir.x,
          dir.y,
          dir.z,
          t.x - 0.45,
          t.y + 0.1,
          t.z - 0.45,
          t.x + 0.45,
          t.y + 1.85,
          t.z + 0.45,
          closestDist,
        );
        if (tDist < closestDist) {
          closestDist = tDist;
          hitType = 'target';
          hitHeadshot = origin.y + dir.y * tDist >= t.y + 1.38;
          hitPracticeTarget = t;
          hitPlayer = null;
          hitTargetId = t.id;
        }
      }

      const impactPoint: [number, number, number] = [
        origin.x + dir.x * closestDist,
        origin.y + dir.y * closestDist,
        origin.z + dir.z * closestDist,
      ];

      if (hitType === 'player' && hitPlayer) {
        const spawnProtected = now < hitPlayer.spawnProtectedUntil;
        const falloff =
          weaponId === 'shotgun'
            ? Math.max(0.25, 1 - closestDist / stats.range)
            : Math.max(0.65, 1 - closestDist / (stats.range * 1.8));
        const dmg = spawnProtected
          ? 0
          : Math.round(stats.damage * falloff * (hitHeadshot ? stats.headshotMult : 1));
        if (dmg > 0) {
          totalDamageThisShot += dmg;
          hitAnyPlayer = true;
          hitAnyHeadshot = hitAnyHeadshot || hitHeadshot;
          victimPlayer = hitPlayer;
        }
        impacts.push({ point: impactPoint, hitType: 'player', headshot: hitHeadshot, targetId: hitTargetId, damage: dmg });
      } else if (hitType === 'target' && hitPracticeTarget) {
        const dmg = Math.round(stats.damage * (hitHeadshot ? stats.headshotMult : 1));
        hitPracticeTarget.hp = Math.max(0, hitPracticeTarget.hp - dmg);
        sp.shotsHit += 1;
        sp.damageDealt += dmg;
        if (hitPracticeTarget.hp <= 0) {
          hitPracticeTarget.alive = false;
          hitPracticeTarget.respawnAt = now + 2600;
          sp.kills += 1;
        }
        impacts.push({ point: impactPoint, hitType: 'target', headshot: hitHeadshot, targetId: hitTargetId, damage: dmg });
      } else {
        impacts.push({ point: impactPoint, hitType });
      }
    }

    // Broadcast visual tracers & impacts
    this.broadcastRoom(room, {
      type: 'shot_event',
      shooterId: sp.playerId,
      weaponId,
      origin: [origin.x, origin.y, origin.z],
      impacts,
    });

    // Apply aggregated player damage (cleaner for shotgun pellets)
    if (hitAnyPlayer && victimPlayer && totalDamageThisShot > 0) {
      sp.shotsHit += 1;
      sp.damageDealt += totalDamageThisShot;
      victimPlayer.hp = Math.max(0, victimPlayer.hp - totalDamageThisShot);
      const killed = victimPlayer.hp <= 0;

      this.broadcastRoom(room, {
        type: 'damage_event',
        victimId: victimPlayer.playerId,
        attackerId: sp.playerId,
        amount: totalDamageThisShot,
        headshot: hitAnyHeadshot,
        attackerPos: [sp.x, sp.y + (sp.crouching ? EYE_HEIGHT_CROUCH : EYE_HEIGHT_STAND), sp.z],
        newHp: victimPlayer.hp,
        killed,
      });

      if (killed) {
        victimPlayer.alive = false;
        victimPlayer.deaths += 1;
        victimPlayer.reloading = false;
        victimPlayer.respawnAt = now + RESPAWN_SECONDS * 1000;
        sp.kills += 1;

        this.broadcastRoom(room, {
          type: 'kill_event',
          killerId: sp.playerId,
          killerName: sp.name,
          victimId: victimPlayer.playerId,
          victimName: victimPlayer.name,
          weaponId,
          headshot: hitAnyHeadshot,
        });

        if (room.killLimit > 0 && sp.kills >= room.killLimit) {
          this.finishMatch(room, sp.playerId, `First to ${room.killLimit} kills`);
        }
      }
    }
  }

  private startCountdown(room: GameRoom): void {
    room.status = 'countdown';
    room.countdownEndsAt = Date.now() + 3400;
    room.winnerId = null;
    room.endReason = null;
    // Place players at opposite bases
    for (const p of room.players.values()) {
      const spawn = SPAWN_POINTS[p.slot] ?? SPAWN_POINTS[0];
      p.x = spawn.x;
      p.y = spawn.y;
      p.z = spawn.z;
      p.yaw = spawn.yaw;
      p.pitch = 0;
      p.hp = 100;
      p.alive = true;
      p.reloading = false;
      p.crouching = false;
      p.moving = false;
      p.spawnProtectedUntil = Date.now() + 4500;
      const stats = computeWeaponStats(p.weaponId, getPlayerWeaponUpgrades(p.playerId, p.weaponId));
      p.ammoByWeapon[p.weaponId] = stats.magSize;
    }
    this.broadcastRoom(room, { type: 'room_update', room: this.buildRoomSnapshot(room) });
  }

  private startMatch(room: GameRoom): void {
    const now = Date.now();
    const cfg = getModeConfig(room.mode);
    room.status = 'playing';
    room.matchStartedAt = now;
    room.matchEndsAt = cfg.durationSec > 0 ? now + cfg.durationSec * 1000 : 0;
    for (const p of room.players.values()) {
      p.spawnProtectedUntil = now + SPAWN_PROTECTION_MS;
      p.lastStateAt = now;
    }
    this.broadcastRoom(room, { type: 'room_update', room: this.buildRoomSnapshot(room) });
  }

  private resetRoomForMatch(room: GameRoom): void {
    for (const p of room.players.values()) {
      p.kills = 0;
      p.deaths = 0;
      p.damageDealt = 0;
      p.shotsFired = 0;
      p.shotsHit = 0;
      p.hp = 100;
      p.alive = true;
      p.reloading = false;
      const stats = computeWeaponStats(p.weaponId, getPlayerWeaponUpgrades(p.playerId, p.weaponId));
      p.ammoByWeapon[p.weaponId] = stats.magSize;
    }
    room.winnerId = null;
    room.endReason = null;
    if (room.mode === 'practice') {
      room.practiceTargets = createPracticeTargets();
    }
  }

  private finishMatch(room: GameRoom, winnerId: string | null, reason: string): void {
    if (room.status === 'finished') return;
    room.status = 'finished';
    room.winnerId = winnerId;
    room.endReason = reason;

    const isMultiplayer = room.mode !== 'practice' && room.players.size >= 2;
    const isDraw = winnerId === null;
    const snap = this.buildRoomSnapshot(room);

    for (const p of room.players.values()) {
      const won = !isDraw && winnerId === p.playerId;
      const reward = recordMatchOutcome(p.playerId, {
        won,
        isDraw,
        kills: p.kills,
        deaths: p.deaths,
        damageDealt: p.damageDealt,
        isMultiplayer,
      });
      this.send(p.ws, {
        type: 'match_end',
        room: snap,
        reward: {
          ...reward,
          won,
          isDraw,
        },
      });
    }
  }

  private respawnPlayer(room: GameRoom, sp: ServerPlayer): void {
    // Choose spawn point furthest from enemy
    let enemy: ServerPlayer | null = null;
    for (const other of room.players.values()) {
      if (other.playerId !== sp.playerId) enemy = other;
    }
    let chosen = SPAWN_POINTS[sp.slot] ?? SPAWN_POINTS[0];
    if (enemy) {
      let bestDist = -1;
      for (const candidate of SPAWN_POINTS) {
        const d = Math.hypot(candidate.x - enemy.x, candidate.z - enemy.z);
        if (d > bestDist) {
          bestDist = d;
          chosen = candidate;
        }
      }
    }
    sp.x = chosen.x;
    sp.y = chosen.y;
    sp.z = chosen.z;
    sp.yaw = chosen.yaw;
    sp.pitch = 0;
    sp.hp = sp.maxHp;
    sp.alive = true;
    sp.reloading = false;
    sp.crouching = false;
    sp.spawnProtectedUntil = Date.now() + SPAWN_PROTECTION_MS;
    const stats = computeWeaponStats(sp.weaponId, getPlayerWeaponUpgrades(sp.playerId, sp.weaponId));
    sp.ammoByWeapon[sp.weaponId] = stats.magSize;
    this.send(sp.ws, { type: 'position_correction', x: sp.x, y: sp.y, z: sp.z });
  }

  private tick(): void {
    const now = Date.now();
    for (const [code, room] of this.rooms.entries()) {
      // Remove abandoned empty/idle rooms
      const connectedCount = Array.from(room.players.values()).filter((p) => p.connected).length;
      if (room.players.size === 0 || (connectedCount === 0 && now - room.lastActivityAt > RECONNECT_GRACE_MS + 2000)) {
        this.rooms.delete(code);
        continue;
      }
      if (now - room.lastActivityAt > MAX_ROOM_IDLE_MS && room.status !== 'playing') {
        this.rooms.delete(code);
        continue;
      }

      // Countdown transition
      if (room.status === 'countdown' && now >= room.countdownEndsAt) {
        this.startMatch(room);
      }

      // Handle disconnects past grace period
      for (const [pid, sp] of room.players.entries()) {
        if (!sp.connected && sp.disconnectedAt > 0 && now - sp.disconnectedAt > RECONNECT_GRACE_MS) {
          room.players.delete(pid);
          this.playerRoom.delete(pid);
          if (room.status === 'playing' && room.mode !== 'practice') {
            const remaining = Array.from(room.players.values())[0];
            this.finishMatch(room, remaining?.playerId ?? null, 'Opponent disconnected');
          }
        }
      }

      // Update reloads & respawns
      for (const sp of room.players.values()) {
        if (sp.reloading && now >= sp.reloadEndsAt) {
          const stats = computeWeaponStats(sp.weaponId, getPlayerWeaponUpgrades(sp.playerId, sp.weaponId));
          sp.reloading = false;
          sp.ammoByWeapon[sp.weaponId] = stats.magSize;
        }
        if (!sp.alive && room.status === 'playing' && now >= sp.respawnAt) {
          this.respawnPlayer(room, sp);
        }
      }

      // Move practice targets in solo practice range
      if (room.mode === 'practice' && room.status === 'playing') {
        const tSec = now / 1000;
        for (const t of room.practiceTargets) {
          if (!t.alive && now >= t.respawnAt) {
            t.alive = true;
            t.hp = t.maxHp;
          }
          const offset = Math.sin(tSec * t.speed + t.phase) * t.amplitude;
          t.x = t.axis === 'x' ? t.baseX + offset : t.baseX;
          t.z = t.axis === 'z' ? t.baseZ + offset : t.baseZ;
        }
      }

      // Check match timer end
      if (room.status === 'playing' && room.matchEndsAt > 0 && now >= room.matchEndsAt) {
        const list = Array.from(room.players.values());
        if (list.length === 2) {
          if (list[0].kills > list[1].kills) this.finishMatch(room, list[0].playerId, 'Time expired');
          else if (list[1].kills > list[0].kills) this.finishMatch(room, list[1].playerId, 'Time expired');
          else this.finishMatch(room, null, 'Match ended in a draw');
        } else {
          this.finishMatch(room, list[0]?.playerId ?? null, 'Time expired');
        }
      }

      // Broadcast snapshot at 20Hz
      if (connectedCount > 0) {
        this.broadcastRoom(room, { type: 'room_update', room: this.buildRoomSnapshot(room) });
      }
    }
  }

  private getRoomForPlayer(playerId: string): GameRoom | null {
    const code = this.playerRoom.get(playerId);
    if (!code) return null;
    return this.rooms.get(code) ?? null;
  }

  private removeFromQueues(playerId: string): void {
    this.queues.duel_1v1 = this.queues.duel_1v1.filter((id) => id !== playerId);
    this.queues.first_to_10 = this.queues.first_to_10.filter((id) => id !== playerId);
    this.queues.timed_5m = this.queues.timed_5m.filter((id) => id !== playerId);
  }

  private leaveCurrentRoom(playerId: string, silent: boolean): void {
    const code = this.playerRoom.get(playerId);
    if (!code) return;
    this.playerRoom.delete(playerId);
    const room = this.rooms.get(code);
    if (!room) return;
    room.players.delete(playerId);

    if (room.players.size === 0) {
      this.rooms.delete(code);
      return;
    }

    if (!silent && (room.status === 'playing' || room.status === 'countdown')) {
      const winner = Array.from(room.players.values())[0];
      if (room.mode !== 'practice') {
        this.finishMatch(room, winner?.playerId ?? null, 'Opponent left the match');
      }
    }
    this.broadcastRoom(room, { type: 'room_update', room: this.buildRoomSnapshot(room) });
  }

  private handleDisconnect(ws: WebSocket): void {
    const meta = this.socketMeta.get(ws);
    this.socketMeta.delete(ws);
    if (!meta || !meta.playerId) return;
    const playerId = meta.playerId;

    if (this.playerSockets.get(playerId) === ws) {
      this.playerSockets.delete(playerId);
    }
    this.removeFromQueues(playerId);

    const room = this.getRoomForPlayer(playerId);
    if (!room) return;
    const sp = room.players.get(playerId);
    if (!sp || sp.ws !== ws) return;

    sp.ws = null;
    sp.connected = false;
    sp.disconnectedAt = Date.now();
    this.broadcastRoom(room, {
      type: 'player_connection',
      playerId,
      name: sp.name,
      connected: false,
    });
  }
}

// Unused import guard for WEAPONS / heights exported to keep validation strict
export { PLAYER_HEIGHT_CROUCH, PLAYER_HEIGHT_STAND, WEAPONS };
