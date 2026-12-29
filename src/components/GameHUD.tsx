import { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  LogOut,
  RotateCw,
  ArrowUp,
  Layers,
  Repeat2,
  Eye,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import type { ClientSettings, RoomSnapshot, WeaponId } from '../shared/types.ts';
import { WEAPONS } from '../shared/weapons.ts';

interface KillBanner {
  id: number;
  killerName: string;
  victimName: string;
  weaponId: WeaponId;
  headshot: boolean;
}

interface GameHUDProps {
  room: RoomSnapshot;
  myPlayerId: string;
  settings: ClientSettings;
  wsConnected: boolean;
  pingMs: number;
  pointerLocked: boolean;
  hudDynamic: {
    autoTargetLocked: boolean;
    crouching: boolean;
    sprinting: boolean;
    ads: boolean;
    spreadPx: number;
  };
  hitmarker: { active: boolean; headshot: boolean };
  damageFlash: number;
  killBanners: KillBanner[];
  disconnectedNotice: string | null;
  onLeaveMatch: () => void;
  onRequestLock: () => void;
  onTouchMove: (nx: number, ny: number) => void;
  onTouchLook: (dx: number, dy: number) => void;
  onTouchFire: (held: boolean) => void;
  onJump: () => void;
  onToggleCrouch: () => void;
  onToggleAds: () => void;
  onReload: () => void;
  onCycleWeapon: () => void;
}

function formatTimer(sec: number): string {
  if (sec <= 0) return '∞';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function GameHUD({
  room,
  myPlayerId,
  settings,
  wsConnected,
  pingMs,
  pointerLocked,
  hudDynamic,
  hitmarker,
  damageFlash,
  killBanners,
  disconnectedNotice,
  onLeaveMatch,
  onRequestLock,
  onTouchMove,
  onTouchLook,
  onTouchFire,
  onJump,
  onToggleCrouch,
  onToggleAds,
  onReload,
  onCycleWeapon,
}: GameHUDProps) {
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const joyBaseRef = useRef<HTMLDivElement | null>(null);
  const joyKnobRef = useRef<HTMLDivElement | null>(null);
  const joyTouchId = useRef<number | null>(null);
  const lookTouchRef = useRef<{ id: number; lastX: number; lastY: number } | null>(null);

  useEffect(() => {
    setIsTouchDevice(
      'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth <= 900,
    );
  }, []);

  const showMobileControls =
    settings.mobileControls === 'always' ||
    (settings.mobileControls === 'auto' && isTouchDevice);

  const me = room.players.find((p) => p.playerId === myPlayerId);
  const opp = room.players.find((p) => p.playerId !== myPlayerId);
  const weaponDef = WEAPONS[me?.weaponId ?? 'pistol'];

  // Left Virtual Joystick Handlers
  const updateJoystick = (clientX: number, clientY: number) => {
    const base = joyBaseRef.current;
    const knob = joyKnobRef.current;
    if (!base || !knob) return;
    const rect = base.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.42;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    onTouchMove(dx / maxR, -dy / maxR);
  };

  const resetJoystick = () => {
    joyTouchId.current = null;
    if (joyKnobRef.current) {
      joyKnobRef.current.style.transform = 'translate(0px, 0px)';
    }
    onTouchMove(0, 0);
  };

  const handleJoyStart = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (joyTouchId.current !== null) return;
    const t = e.changedTouches[0];
    joyTouchId.current = t.identifier;
    updateJoystick(t.clientX, t.clientY);
  };

  const handleJoyMove = (e: React.TouchEvent) => {
    e.stopPropagation();
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === joyTouchId.current) {
        updateJoystick(t.clientX, t.clientY);
      }
    }
  };

  const handleJoyEnd = (e: React.TouchEvent) => {
    e.stopPropagation();
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === joyTouchId.current) {
        resetJoystick();
      }
    }
  };

  // Right Swipe-to-Look Surface Handlers
  const handleLookStart = (e: React.TouchEvent) => {
    if (lookTouchRef.current !== null) return;
    const t = e.changedTouches[0];
    lookTouchRef.current = { id: t.identifier, lastX: t.clientX, lastY: t.clientY };
  };

  const handleLookMove = (e: React.TouchEvent) => {
    const active = lookTouchRef.current;
    if (!active) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === active.id) {
        const dx = t.clientX - active.lastX;
        const dy = t.clientY - active.lastY;
        active.lastX = t.clientX;
        active.lastY = t.clientY;
        onTouchLook(dx, dy);
      }
    }
  };

  const handleLookEnd = (e: React.TouchEvent) => {
    const active = lookTouchRef.current;
    if (!active) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === active.id) {
        lookTouchRef.current = null;
      }
    }
  };

  const spread = hudDynamic.spreadPx;
  const crosshairColor = hudDynamic.autoTargetLocked
    ? '#f59e0b'
    : hitmarker.active
      ? '#ef4444'
      : '#f8fafc';

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none overflow-hidden">
      {/* Right-side invisible touch swipe pad for mobile look-around */}
      {showMobileControls && (
        <div
          className="absolute inset-y-0 right-0 w-[62%] pointer-events-auto game-touch-surface"
          onTouchStart={handleLookStart}
          onTouchMove={handleLookMove}
          onTouchEnd={handleLookEnd}
          onTouchCancel={handleLookEnd}
        />
      )}

      {/* Damage red edge flash */}
      {damageFlash > 0.02 && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            boxShadow: `inset 0 0 110px rgba(220, 38, 38, ${Math.min(0.75, damageFlash)})`,
          }}
        />
      )}

      {/* Sniper ADS Scope vignette */}
      {hudDynamic.ads && me?.weaponId === 'sniper' && (
        <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
          <div className="w-[74vmin] h-[74vmin] rounded-full border-4 border-slate-950 shadow-[0_0_0_200vmax_rgba(2,6,23,0.92)] relative">
            <div className="absolute inset-x-0 top-1/2 h-px bg-amber-400/70" />
            <div className="absolute inset-y-0 left-1/2 w-px bg-amber-400/70" />
          </div>
        </div>
      )}

      {/* TOP SCOREBOARD BAR */}
      <div className="safe-top px-3 sm:px-5 flex items-start justify-between gap-2">
        {/* Player 1 & Player 2 Health + Kills */}
        <div className="flex items-center gap-2 sm:gap-3 bg-slate-950/82 border border-slate-700/80 rounded-xl px-3 py-2 pointer-events-auto" data-ui-interactive>
          {/* You */}
          <div className="min-w-[84px] sm:min-w-[120px]">
            <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs font-semibold">
              <span className="text-amber-300 truncate max-w-[74px] sm:max-w-[96px]">
                {me?.name ?? 'You'}
              </span>
              <span className="font-mono-tabular text-white">{me?.kills ?? 0}</span>
            </div>
            <div className="h-2 rounded-sm bg-slate-800 overflow-hidden mt-1">
              <div
                className="h-full bg-emerald-500 transition-all duration-100"
                style={{ width: `${Math.max(0, Math.min(100, me?.hp ?? 0))}%` }}
              />
            </div>
          </div>

          {/* Match Timer */}
          <div className="px-2 sm:px-3 border-x border-slate-700 text-center">
            <div className="font-mono-tabular text-sm sm:text-base font-bold text-white leading-none">
              {formatTimer(room.timeRemaining)}
            </div>
            <div className="text-[10px] text-slate-400 leading-tight mt-0.5 whitespace-nowrap">
              {room.mode === 'practice'
                ? 'Practice'
                : room.killLimit > 0
                  ? `First ${room.killLimit}`
                  : '5 Min'}
            </div>
          </div>

          {/* Opponent or Practice label */}
          {opp ? (
            <div className="min-w-[84px] sm:min-w-[120px]">
              <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs font-semibold">
                <span className="font-mono-tabular text-white">{opp.kills}</span>
                <span className="text-rose-300 truncate max-w-[74px] sm:max-w-[96px]">
                  {opp.name}
                </span>
              </div>
              <div className="h-2 rounded-sm bg-slate-800 overflow-hidden mt-1">
                <div
                  className="h-full bg-rose-500 ml-auto transition-all duration-100"
                  style={{ width: `${Math.max(0, Math.min(100, opp.hp))}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="text-xs text-sky-300 font-medium whitespace-nowrap px-1">
              {room.mode === 'practice' ? 'Targets Active' : 'Waiting...'}
            </div>
          )}
        </div>

        {/* Right Controls: Auto-Shoot Toggle, Ping, Leave */}
        <div className="flex items-center gap-1.5 sm:gap-2 pointer-events-auto" data-ui-interactive>
          <div
            title="Auto-Shoot is always enabled"
            className="px-2.5 sm:px-3 py-2 rounded-lg text-[11px] sm:text-xs font-bold border flex items-center gap-1.5 whitespace-nowrap bg-amber-500 text-slate-950 border-amber-400"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>AUTO-SHOOT ON</span>
          </div>

          <div className="hidden sm:flex items-center gap-1 px-2.5 py-2 rounded-lg bg-slate-950/82 border border-slate-700/80 text-xs font-mono-tabular text-slate-200">
            {wsConnected ? (
              <Wifi className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-rose-400" />
            )}
            <span>{wsConnected ? `${pingMs}ms` : 'Reconn'}</span>
          </div>

          <button
            onClick={onLeaveMatch}
            aria-label="Leave Match"
            className="px-2.5 sm:px-3 py-2 rounded-lg bg-slate-950/82 hover:bg-rose-950 border border-slate-700 hover:border-rose-500/60 text-slate-200 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Leave</span>
          </button>
        </div>
      </div>

      {/* Kill Feed & Disconnection Warning */}
      <div className="px-4 mt-2 flex flex-col items-end gap-1">
        {disconnectedNotice && (
          <div className="px-3 py-1.5 rounded-lg bg-amber-950/90 border border-amber-500/60 text-amber-200 text-xs font-semibold">
            {disconnectedNotice}
          </div>
        )}
        {killBanners.map((k) => (
          <div
            key={k.id}
            className="px-3 py-1 rounded-md bg-slate-950/85 border border-slate-700 text-xs font-semibold text-white flex items-center gap-1.5"
          >
            <span className="text-amber-300">{k.killerName}</span>
            <span className="text-slate-400">{k.headshot ? 'HS' : 'eliminated'}</span>
            <span className="text-rose-300">{k.victimName}</span>
            <span className="text-slate-500">· {WEAPONS[k.weaponId].name}</span>
          </div>
        ))}
      </div>

      {/* CENTER DYNAMIC CROSSHAIR */}
      {room.status === 'playing' && me?.alive && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="relative w-1 h-1">
            {/* Top tick */}
            <div
              className="absolute left-1/2 -translate-x-1/2 w-[2px] h-2.5"
              style={{ bottom: `${spread}px`, backgroundColor: crosshairColor }}
            />
            {/* Bottom tick */}
            <div
              className="absolute left-1/2 -translate-x-1/2 w-[2px] h-2.5"
              style={{ top: `${spread}px`, backgroundColor: crosshairColor }}
            />
            {/* Left tick */}
            <div
              className="absolute top-1/2 -translate-y-1/2 h-[2px] w-2.5"
              style={{ right: `${spread}px`, backgroundColor: crosshairColor }}
            />
            {/* Right tick */}
            <div
              className="absolute top-1/2 -translate-y-1/2 h-[2px] w-2.5"
              style={{ left: `${spread}px`, backgroundColor: crosshairColor }}
            />
            {/* Center dot */}
            <div
              className="w-1 h-1 rounded-full absolute -top-0.5 -left-0.5"
              style={{ backgroundColor: crosshairColor }}
            />
            {/* Auto-shoot target lock frame */}
            {hudDynamic.autoTargetLocked && (
              <div className="absolute -inset-4 border-2 border-amber-400/90 rotate-45 pointer-events-none" />
            )}
            {/* Hitmarker X */}
            {hitmarker.active && (
              <Crosshair
                className={`w-7 h-7 absolute -top-3.5 -left-3.5 rotate-45 ${
                  hitmarker.headshot ? 'text-amber-400' : 'text-rose-500'
                }`}
              />
            )}
          </div>
        </div>
      )}

      {/* COUNTDOWN OVERLAY */}
      {room.status === 'countdown' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <div className="font-display text-7xl sm:text-8xl font-extrabold text-amber-400 drop-shadow-[0_6px_18px_rgba(0,0,0,0.8)]">
            {room.countdown > 0 ? room.countdown : 'GO'}
          </div>
          <div className="text-sm font-semibold text-white bg-slate-950/80 px-4 py-1.5 rounded-lg border border-slate-700 mt-2">
            Get Ready — First Duel Starts
          </div>
        </div>
      )}

      {/* RESPAWN OVERLAY */}
      {room.status === 'playing' && me && !me.alive && (
        <div className="absolute inset-0 bg-slate-950/55 flex flex-col items-center justify-center pointer-events-none">
          <div className="font-display text-3xl sm:text-4xl font-bold text-rose-400">
            Eliminated
          </div>
          <div className="font-mono-tabular text-lg text-white mt-2">
            Respawning in {me.respawnIn.toFixed(1)}s
          </div>
        </div>
      )}

      {/* DESKTOP CLICK-TO-AIM PROMPT */}
      {!showMobileControls && !pointerLocked && room.status === 'playing' && me?.alive && (
        <div className="absolute bottom-28 left-1/2 -translate-x-1/2 pointer-events-auto" data-ui-interactive>
          <button
            onClick={onRequestLock}
            className="px-4 py-2 rounded-lg bg-slate-950/88 hover:bg-slate-900 border border-amber-400/70 text-amber-200 text-xs font-semibold cursor-pointer"
          >
            Click here to lock mouse & aim
          </button>
        </div>
      )}

      {/* BOTTOM LEFT: Weapon / Ammo / HP readout (pushed above joystick on mobile) */}
      <div
        className={`absolute safe-left safe-bottom ${
          showMobileControls ? 'bottom-44 left-3' : 'bottom-4 left-5'
        } pointer-events-none`}
      >
        <div className="bg-slate-950/82 border border-slate-700/80 rounded-xl px-3.5 py-2.5 min-w-[160px]">
          <div className="flex items-center justify-between gap-3">
            <span className="font-display text-xs sm:text-sm font-bold text-amber-300 truncate">
              {weaponDef.name}
            </span>
            <span className="text-[11px] text-slate-400 font-semibold">
              {hudDynamic.crouching ? 'Crouch' : hudDynamic.sprinting ? 'Sprint' : 'Stand'}
            </span>
          </div>
          <div className="flex items-baseline gap-1.5 mt-0.5">
            <span className="font-mono-tabular text-2xl sm:text-3xl font-bold text-white leading-none">
              {me?.ammo ?? weaponDef.magSize}
            </span>
            <span className="font-mono-tabular text-sm text-slate-400">
              / {me?.magSize ?? weaponDef.magSize}
            </span>
            <span className="ml-auto font-mono-tabular text-xs font-bold text-emerald-400">
              {me?.hp ?? 100} HP
            </span>
          </div>
          {me?.reloading && (
            <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden mt-1.5">
              <div
                className="h-full bg-amber-400 transition-all duration-75"
                style={{ width: `${Math.round((me.reloadProgress || 0) * 100)}%` }}
              />
            </div>
          )}
        </div>
      </div>

      {/* DESKTOP COMPACT CONTROLS HINT */}
      {!showMobileControls && (
        <div className="absolute bottom-4 right-5 text-[11px] text-slate-200 bg-slate-950/75 border border-slate-800 rounded-lg px-3 py-2 pointer-events-none">
          WASD Move · Space Jump · C Crouch · R Reload · Q Switch · Right-Click Aim
        </div>
      )}

      {/* MOBILE FPS TOUCH CONTROLS (Android Chrome & iPhone Safari) */}
      {showMobileControls && (
        <>
          {/* Left Virtual Joystick */}
          <div
            ref={joyBaseRef}
            onTouchStart={handleJoyStart}
            onTouchMove={handleJoyMove}
            onTouchEnd={handleJoyEnd}
            onTouchCancel={handleJoyEnd}
            className="absolute bottom-6 left-5 safe-left safe-bottom w-32 h-32 rounded-full bg-slate-950/55 border-2 border-slate-400/45 flex items-center justify-center pointer-events-auto game-touch-surface"
            data-ui-interactive
          >
            <div
              ref={joyKnobRef}
              className="w-12 h-12 rounded-full bg-amber-500/85 border-2 border-white/80 pointer-events-none"
            />
          </div>

          {/* Right Ergonomic Action Buttons */}
          <div
            className="absolute bottom-5 right-4 safe-right safe-bottom pointer-events-auto flex flex-col items-end gap-3"
            data-ui-interactive
          >
            {/* Upper Utility Row */}
            <div className="flex items-center gap-2.5">
              <button
                onTouchStart={(e) => {
                  e.preventDefault();
                  onCycleWeapon();
                }}
                onClick={onCycleWeapon}
                aria-label="Switch Weapon"
                className="w-12 h-12 rounded-full bg-slate-950/78 border border-slate-500/70 text-white flex items-center justify-center active:bg-slate-800"
              >
                <Repeat2 className="w-5 h-5" />
              </button>
              <button
                onTouchStart={(e) => {
                  e.preventDefault();
                  onReload();
                }}
                onClick={onReload}
                aria-label="Reload"
                className="w-12 h-12 rounded-full bg-slate-950/78 border border-slate-500/70 text-white flex items-center justify-center active:bg-slate-800"
              >
                <RotateCw className="w-5 h-5" />
              </button>
              <button
                onTouchStart={(e) => {
                  e.preventDefault();
                  onToggleAds();
                }}
                onClick={onToggleAds}
                aria-label="Aim Scope"
                className={`w-12 h-12 rounded-full border flex items-center justify-center ${
                  hudDynamic.ads
                    ? 'bg-amber-500 text-slate-950 border-amber-300'
                    : 'bg-slate-950/78 border-slate-500/70 text-white'
                }`}
              >
                <Eye className="w-5 h-5" />
              </button>
            </div>

            {/* Lower Combat Cluster */}
            <div className="flex items-end gap-3">
              <div className="flex flex-col gap-2.5">
                <button
                  onTouchStart={(e) => {
                    e.preventDefault();
                    onJump();
                  }}
                  onClick={onJump}
                  aria-label="Jump"
                  className="w-14 h-14 rounded-full bg-slate-950/78 border border-slate-400/70 text-white flex items-center justify-center active:bg-slate-800"
                >
                  <ArrowUp className="w-6 h-6" />
                </button>
                <button
                  onTouchStart={(e) => {
                    e.preventDefault();
                    onToggleCrouch();
                  }}
                  onClick={onToggleCrouch}
                  aria-label="Crouch"
                  className={`w-14 h-14 rounded-full border flex items-center justify-center ${
                    hudDynamic.crouching
                      ? 'bg-amber-500 text-slate-950 border-amber-300'
                      : 'bg-slate-950/78 border-slate-400/70 text-white'
                  }`}
                >
                  <Layers className="w-5 h-5" />
                </button>
              </div>

              {/* Large Primary Fire Button */}
              <button
                onTouchStart={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onTouchFire(true);
                }}
                onTouchEnd={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onTouchFire(false);
                }}
                onTouchCancel={() => onTouchFire(false)}
                onMouseDown={() => onTouchFire(true)}
                onMouseUp={() => onTouchFire(false)}
                aria-label="Fire"
                className="w-20 h-20 rounded-full bg-amber-500/90 active:bg-amber-400 border-4 border-white/80 text-slate-950 font-display font-extrabold text-sm flex items-center justify-center shadow-lg game-touch-surface"
              >
                FIRE
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
