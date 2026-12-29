import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ArrowLeft, Check, Coins, Lock, ShieldCheck, ArrowUp } from 'lucide-react';
import type { PlayerProfile, UpgradeStatKey, WeaponId } from '../shared/types.ts';
import {
  computeWeaponStats,
  getUpgradeCost,
  MAX_UPGRADE_LEVEL,
  normalizeUpgrades,
  UPGRADE_LABELS,
  WEAPON_ORDER,
  WEAPONS,
} from '../shared/weapons.ts';
import { detectSoftwareGl } from '../game/engine.ts';
import { buildWeaponModel, type WeaponModelHandle } from '../game/weaponModels.ts';

interface WeaponShopProps {
  profile: PlayerProfile;
  onClose: () => void;
  onBuy: (weaponId: WeaponId) => Promise<void>;
  onEquip: (weaponId: WeaponId) => Promise<void>;
  onUpgrade: (weaponId: WeaponId, stat: UpgradeStatKey) => Promise<void>;
}

function WeaponPreviewCanvas({ weaponId }: { weaponId: WeaponId }) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const weaponRef = useRef<WeaponModelHandle | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rotRef = useRef({ yaw: -0.65, pitch: 0.14, dragging: false, lastX: 0, lastY: 0 });
  const renderReqRef = useRef<() => void>(() => {});

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const isSoftwareGl = detectSoftwareGl();

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f172a);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      34,
      Math.max(1, el.clientWidth) / Math.max(1, el.clientHeight),
      0.05,
      20,
    );
    camera.position.set(0, 0.16, 1.52);

    const renderer = new THREE.WebGLRenderer({ antialias: !isSoftwareGl, powerPreference: 'high-performance' });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(el.clientWidth || 400, el.clientHeight || 260);
    el.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Studio 3-point lighting
    const hemi = new THREE.HemisphereLight(0xcbd5e1, 0x1e293b, 0.9);
    const key = new THREE.DirectionalLight(0xfff1d6, 2.6);
    key.position.set(2.4, 2.8, 2.5);
    const rim = new THREE.DirectionalLight(0x7dd3fc, 1.4);
    rim.position.set(-2.5, 1.4, -2.0);
    scene.add(hemi, key, rim);

    // Subtle pedestal disk
    const pedGeo = new THREE.CylinderGeometry(0.66, 0.72, 0.04, 40);
    const pedMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.75 });
    const ped = new THREE.Mesh(pedGeo, pedMat);
    ped.position.y = -0.26;
    scene.add(ped);

    const pivot = new THREE.Group();
    scene.add(pivot);

    let frameId = 0;
    let disposed = false;

    const renderFrame = () => {
      if (disposed) return;
      pivot.rotation.y = rotRef.current.yaw;
      pivot.rotation.x = rotRef.current.pitch;
      renderer.render(scene, camera);
    };

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) frameId = window.setTimeout(poll, 5);
        else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;
      if (!rotRef.current.dragging && !isSoftwareGl) {
        rotRef.current.yaw += 0.0065;
      }
      renderFrame();
      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    renderReqRef.current = () => {
      if (weaponRef.current) {
        pivot.remove(weaponRef.current.group);
        weaponRef.current.dispose();
        weaponRef.current = null;
      }
      const next = buildWeaponModel(weaponIdRef.current);
      // Center model bounding box for crisp framing
      const box = new THREE.Box3().setFromObject(next.group);
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);
      const maxDim = Math.max(size.x, size.y, size.z, 0.4);
      const scale = 1.05 / maxDim;
      next.group.scale.setScalar(scale);
      next.group.position.set(-center.x * scale, -center.y * scale + 0.02, -center.z * scale);
      pivot.add(next.group);
      weaponRef.current = next;
      renderFrame();
    };

    renderReqRef.current();
    tick();

    const onResize = () => {
      if (!el || disposed) return;
      const w = el.clientWidth || 300;
      const h = el.clientHeight || 220;
      camera.aspect = Math.max(1, w) / Math.max(1, h);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      weaponRef.current?.dispose();
      pedGeo.dispose();
      pedMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === el) el.removeChild(renderer.domElement);
    };
  }, []);

  const weaponIdRef = useRef<WeaponId>(weaponId);
  useEffect(() => {
    weaponIdRef.current = weaponId;
    rotRef.current.yaw = -0.65;
    renderReqRef.current();
  }, [weaponId]);

  const onPointerDown = (e: React.PointerEvent) => {
    rotRef.current.dragging = true;
    rotRef.current.lastX = e.clientX;
    rotRef.current.lastY = e.clientY;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!rotRef.current.dragging) return;
    const dx = e.clientX - rotRef.current.lastX;
    const dy = e.clientY - rotRef.current.lastY;
    rotRef.current.lastX = e.clientX;
    rotRef.current.lastY = e.clientY;
    rotRef.current.yaw += dx * 0.012;
    rotRef.current.pitch = Math.max(-0.45, Math.min(0.6, rotRef.current.pitch + dy * 0.008));
  };
  const onPointerUp = () => {
    rotRef.current.dragging = false;
  };

  return (
    <div
      ref={mountRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      className="relative w-full h-56 sm:h-72 lg:h-80 rounded-xl overflow-hidden bg-slate-900 border border-slate-800 cursor-grab active:cursor-grabbing game-touch-surface"
    />
  );
}

const UPGRADE_KEYS: UpgradeStatKey[] = ['damage', 'magSize', 'reloadSpeed', 'accuracy', 'recoil'];

export function WeaponShop({ profile, onClose, onBuy, onEquip, onUpgrade }: WeaponShopProps) {
  const [selectedId, setSelectedId] = useState<WeaponId>(profile.equippedWeapon);
  const [confirmBuyId, setConfirmBuyId] = useState<WeaponId | null>(null);
  const [busy, setBusy] = useState(false);

  const def = WEAPONS[selectedId];
  const unlocked = profile.unlockedWeapons.includes(selectedId);
  const equipped = profile.equippedWeapon === selectedId;
  const upgrades = normalizeUpgrades(profile.upgrades[selectedId]);
  const stats = computeWeaponStats(selectedId, upgrades);
  const baseStats = computeWeaponStats(selectedId);

  const handleConfirmBuy = async () => {
    if (!confirmBuyId) return;
    setBusy(true);
    try {
      await onBuy(confirmBuyId);
      setConfirmBuyId(null);
    } finally {
      setBusy(false);
    }
  };

  const handleEquip = async () => {
    setBusy(true);
    try {
      await onEquip(selectedId);
    } finally {
      setBusy(false);
    }
  };

  const handleUpgrade = async (stat: UpgradeStatKey) => {
    setBusy(true);
    try {
      await onUpgrade(selectedId, stat);
    } finally {
      setBusy(false);
    }
  };

  const statRows = [
    { label: 'Damage', val: stats.pellets > 1 ? `${stats.damage}×${stats.pellets}` : `${stats.damage}`, pct: Math.min(100, ((stats.damage * stats.pellets) / 85) * 100) },
    { label: 'Fire Rate', val: `${stats.fireRate.toFixed(1)}/s`, pct: Math.min(100, (stats.fireRate / 13) * 100) },
    { label: 'Magazine', val: `${stats.magSize}`, pct: Math.min(100, (stats.magSize / 75) * 100) },
    { label: 'Reload', val: `${stats.reloadTime.toFixed(2)}s`, pct: Math.min(100, ((3.6 - stats.reloadTime) / 2.6) * 100) },
    { label: 'Range', val: `${stats.range}m`, pct: Math.min(100, (stats.range / 160) * 100) },
  ];

  return (
    <div className="fixed inset-0 z-40 bg-slate-950/96 flex flex-col overflow-hidden" data-ui-interactive>
      {/* Top Bar */}
      <div className="safe-top px-4 sm:px-6 pb-3 flex items-center justify-between border-b border-slate-800 shrink-0">
        <button
          onClick={onClose}
          className="flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-100 text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>

        <h1 className="font-display text-lg sm:text-2xl font-bold tracking-wide text-white whitespace-nowrap">
          Weapon Shop
        </h1>

        <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-900 border border-amber-500/40 whitespace-nowrap shrink-0">
          <Coins className="w-4 h-4 text-amber-400" />
          <span className="font-mono-tabular text-sm sm:text-base font-bold text-amber-300">
            {profile.coins.toLocaleString()}
          </span>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto tactical-scroll p-4 sm:p-6">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Arsenal Selector */}
          <div className="lg:col-span-4 flex flex-col gap-2 order-2 lg:order-1">
            <div className="text-xs font-semibold text-slate-400 tracking-wide mb-1">
              Arsenal ({profile.unlockedWeapons.length}/{WEAPON_ORDER.length} unlocked)
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-1 gap-2">
              {WEAPON_ORDER.map((id) => {
                const w = WEAPONS[id];
                const isOwn = profile.unlockedWeapons.includes(id);
                const isEq = profile.equippedWeapon === id;
                const isSel = selectedId === id;
                return (
                  <button
                    key={id}
                    onClick={() => setSelectedId(id)}
                    className={`w-full text-left px-3 py-3 rounded-xl border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                      isSel
                        ? 'bg-slate-800 border-amber-400'
                        : 'bg-slate-900 border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-white truncate">{w.name}</div>
                      <div className="text-xs text-slate-400 flex items-center gap-1.5">
                        <span>{w.category}</span>
                        <span aria-hidden="true">·</span>
                        {isEq ? (
                          <span className="text-amber-400 font-semibold">Equipped</span>
                        ) : isOwn ? (
                          <span className="text-emerald-400">Owned</span>
                        ) : (
                          <span className="text-slate-300 font-mono-tabular">
                            {w.price.toLocaleString()} c
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0">
                      {isEq ? (
                        <Check className="w-4 h-4 text-amber-400" />
                      ) : !isOwn ? (
                        <Lock className="w-4 h-4 text-slate-500" />
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: 3D Preview, Stats, Buy/Equip & Upgrades */}
          <div className="lg:col-span-8 flex flex-col gap-4 order-1 lg:order-2">
            <div className="relative">
              <WeaponPreviewCanvas weaponId={selectedId} />
              <div className="absolute bottom-3 left-3 text-xs text-slate-400 pointer-events-none">
                Drag to rotate 360°
              </div>
              {!unlocked && (
                <div className="absolute top-3 right-3 flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-950/90 border border-slate-700 text-xs font-semibold text-slate-200 pointer-events-none">
                  <Lock className="w-3.5 h-3.5 text-amber-400" />
                  Locked
                </div>
              )}
            </div>

            {/* Header + Primary Buy/Equip CTA */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-900 border border-slate-800 rounded-xl p-4">
              <div>
                <div className="text-xs text-amber-400 font-semibold mb-0.5">{def.category}</div>
                <h2 className="font-display text-2xl font-bold text-white">{def.name}</h2>
                <p className="text-sm text-slate-300 mt-1 max-w-xl">{def.description}</p>
              </div>
              <div className="shrink-0">
                {equipped ? (
                  <div className="px-5 py-2.5 rounded-lg bg-slate-800 border border-amber-400/50 text-amber-300 text-sm font-bold flex items-center gap-2 whitespace-nowrap">
                    <ShieldCheck className="w-4 h-4" />
                    Equipped
                  </div>
                ) : unlocked ? (
                  <button
                    onClick={handleEquip}
                    disabled={busy}
                    className="w-full sm:w-auto px-6 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-bold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    Equip Weapon
                  </button>
                ) : (
                  <button
                    onClick={() => setConfirmBuyId(selectedId)}
                    disabled={busy || profile.coins < def.price}
                    className={`w-full sm:w-auto px-6 py-2.5 rounded-lg text-sm font-bold flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer ${
                      profile.coins >= def.price
                        ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                        : 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed'
                    }`}
                  >
                    <Coins className="w-4 h-4" />
                    Buy {def.price.toLocaleString()}
                  </button>
                )}
              </div>
            </div>

            {/* Stats & Fair Upgrade Tracks */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col gap-3">
                <div className="text-sm font-bold text-white">Performance Stats</div>
                {statRows.map((row) => (
                  <div key={row.label}>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-400">{row.label}</span>
                      <span className="font-mono-tabular font-semibold text-white">{row.val}</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-amber-400 transition-all duration-200"
                        style={{ width: `${row.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
                <div className="text-xs text-slate-400 pt-1">
                  Headshot multiplier: <span className="text-white font-mono-tabular">{baseStats.headshotMult.toFixed(2)}×</span>
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-white">Weapon Upgrades</span>
                  <span className="text-xs text-slate-400">Balanced cap Lv {MAX_UPGRADE_LEVEL}</span>
                </div>
                {UPGRADE_KEYS.map((key) => {
                  const lvl = upgrades[key];
                  const isMax = lvl >= MAX_UPGRADE_LEVEL;
                  const cost = isMax ? 0 : getUpgradeCost(selectedId, lvl);
                  const canAfford = unlocked && !isMax && profile.coins >= cost;
                  return (
                    <div
                      key={key}
                      className="flex items-center justify-between gap-2 py-1.5 border-b border-slate-800 last:border-b-0"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100 flex items-center gap-2">
                          <span>{UPGRADE_LABELS[key].name}</span>
                          <span className="font-mono-tabular text-amber-400">
                            Lv {lvl}/{MAX_UPGRADE_LEVEL}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400">{UPGRADE_LABELS[key].unit}</div>
                      </div>
                      {isMax ? (
                        <span className="text-xs font-semibold text-emerald-400 whitespace-nowrap">Maxed</span>
                      ) : (
                        <button
                          onClick={() => handleUpgrade(key)}
                          disabled={!canAfford || busy}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                            canAfford
                              ? 'bg-slate-800 hover:bg-amber-500 hover:text-slate-950 text-amber-300 border border-amber-500/40'
                              : 'bg-slate-800/60 text-slate-500 border border-slate-800 cursor-not-allowed'
                          }`}
                        >
                          <ArrowUp className="w-3 h-3" />
                          {cost.toLocaleString()}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Purchase Confirmation Dialog */}
      {confirmBuyId && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-xl p-5 flex flex-col gap-4">
            <h3 className="font-display text-xl font-bold text-white">Confirm Purchase</h3>
            <p className="text-sm text-slate-300">
              Unlock <span className="font-semibold text-white">{WEAPONS[confirmBuyId].name}</span> for{' '}
              <span className="font-mono-tabular font-bold text-amber-400">
                {WEAPONS[confirmBuyId].price.toLocaleString()} coins
              </span>
              ? It will remain permanently saved to your profile.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => setConfirmBuyId(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmBuy}
                disabled={busy}
                className="px-5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-bold cursor-pointer disabled:opacity-50"
              >
                {busy ? 'Unlocking...' : 'Unlock Now'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
