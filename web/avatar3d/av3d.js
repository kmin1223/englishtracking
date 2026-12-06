// 3D 아바타 (KayKit 캐릭터, CC0) — 사진 찍기(snapshot)와 움직이는 화면(mount)
// look = { cls, tier, weapon, dye, cape, head, anim, t, crop }
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const BASE = new URL('./', import.meta.url).href;
const loader = new GLTFLoader();
const models = {};
const load = (cls) => (models[cls] = models[cls] || loader.loadAsync(BASE + cls + '.glb'));

// 캐릭터별 부품 이름
const PARTS = {
  knight: { weapons: ['1H_Sword', '2H_Sword', '1H_Sword_Offhand', 'Round_Shield', 'Badge_Shield', 'Rectangle_Shield', 'Spike_Shield'],
    tiers: [['1H_Sword'], ['1H_Sword', 'Round_Shield'], ['2H_Sword', 'Badge_Shield'], ['2H_Sword', 'Spike_Shield']], main: ['1H_Sword', '2H_Sword'], idle: '2H_Melee_Idle',
    scale: { '1H_Sword': 1.7, '2H_Sword': 1.45, Round_Shield: 1.35, Badge_Shield: 1.35, Spike_Shield: 1.35 },
    cape: 'Knight_Cape', capeDefault: false, head: 'Knight_Head', gear: 'Knight_Helmet', dye: ['Knight_Body', 'Knight_ArmLeft', 'Knight_ArmRight', 'Knight_LegLeft', 'Knight_LegRight', 'Knight_Helmet'] },
  wizard: { weapons: ['1H_Wand', '2H_Staff', 'Spellbook', 'Spellbook_open'],
    tiers: [['2H_Staff'], ['2H_Staff', 'Spellbook'], ['2H_Staff', 'Spellbook_open'], ['2H_Staff', 'Spellbook_open']], main: ['2H_Staff'], orb: '2H_Staff', idle: '2H_Melee_Idle',
    scale: { '2H_Staff': 1.4, Spellbook: 1.5, Spellbook_open: 1.5 },
    cape: 'Mage_Cape', capeDefault: false, head: 'Mage_Head', gear: 'Mage_Hat', dye: ['Mage_Body', 'Mage_ArmLeft', 'Mage_ArmRight', 'Mage_LegLeft', 'Mage_LegRight'] },
  archer: { weapons: ['Knife', 'Knife_Offhand', '1H_Crossbow', '2H_Crossbow', 'Throwable'],
    tiers: [['1H_Crossbow'], ['2H_Crossbow'], ['2H_Crossbow', 'Knife_Offhand'], ['2H_Crossbow', 'Knife_Offhand']], main: ['1H_Crossbow', '2H_Crossbow'],
    scale: { '1H_Crossbow': 1.8, '2H_Crossbow': 1.6, Knife_Offhand: 1.7 },
    cape: 'Rogue_Cape', capeDefault: false, head: 'Rogue_Head_Hooded', gear: null, dye: ['Rogue_Body', 'Rogue_ArmLeft', 'Rogue_ArmRight', 'Rogue_LegLeft', 'Rogue_LegRight'] },
  monster: { weapons: ['Skeleton_Axe', 'Skeleton_Shield_Large_A'], tiers: [['Skeleton_Axe'], ['Skeleton_Axe'], ['Skeleton_Axe', 'Skeleton_Shield_Large_A'], ['Skeleton_Axe', 'Skeleton_Shield_Large_A']], main: ['Skeleton_Axe'], idle: '2H_Melee_Idle',
    scale: { Skeleton_Axe: 1.5, Skeleton_Shield_Large_A: 1.2 },
    cape: 'Skeleton_Warrior_Cloak', capeDefault: true, head: 'Skeleton_Warrior_Head', gear: 'Skeleton_Warrior_Helmet', dye: ['Skeleton_Warrior_Body', 'Skeleton_Warrior_LegLeft', 'Skeleton_Warrior_LegRight', 'Skeleton_Warrior_Helmet'] },
  enemy_minion: { weapons: ['Skeleton_Blade'], tiers: [['Skeleton_Blade'], ['Skeleton_Blade'], ['Skeleton_Blade'], ['Skeleton_Blade']], main: [], cape: null, head: 'Skeleton_Minion_Head', gear: null, dye: [], idle: 'Idle_Combat' },
  enemy_rogue: { weapons: ['Skeleton_Crossbow'], tiers: [['Skeleton_Crossbow'], ['Skeleton_Crossbow'], ['Skeleton_Crossbow'], ['Skeleton_Crossbow']], main: [], cape: null, head: 'Skeleton_Rogue_Head', gear: null, dye: [], idle: 'Idle_Combat' },
  enemy_mage: { weapons: ['Skeleton_Staff'], tiers: [['Skeleton_Staff'], ['Skeleton_Staff'], ['Skeleton_Staff'], ['Skeleton_Staff']], main: [], cape: null, head: 'Skeleton_Mage_Hat', gear: null, dye: [], idle: 'Idle_Combat' },
};
const TIER = [{ c: 0xb07a4a }, { c: 0xffffff }, { c: 0xffc94a, e: 0x6a4200, ei: 0.35, glow: 0xffc94a, gi: 0.25 }, { c: 0xffd76a, e: 0xffa000, ei: 0.9, glow: 0xffb000, gi: 0.55, light: true }];
const SKIN = { weapon_flame: { c: 0xff7a5a, e: 0xff3300, ei: 0.9, glow: 0xff5a20, gi: 0.5, light: true }, weapon_frost: { c: 0xb8dcff, e: 0x3a8cff, ei: 0.8, glow: 0x6fb4ff, gi: 0.5, light: true }, weapon_shadow: { c: 0x8a78ff, e: 0x3b1fb8, ei: 0.9, glow: 0x7a5cff, gi: 0.5, light: true }, weapon_star: { c: 0xffffff, e: 0xffe08a, ei: 1.1, glow: 0xfff2b0, gi: 0.6, light: true } };
const DYE = { dye_shadow: 0x6e6e7e, dye_flame: 0xff9a8a, dye_frost: 0x9cc4ff, dye_forest: 0xa6e094, dye_gold: 0xffd98a };
const CAPE = { cape_crimson: 0xd24a4a, cape_royal: 0x3d7be0, cape_emerald: 0x2fb08a, cape_violet: 0x7f6be8, cape_shadow: 0x4a4a55, cape_gold: 0xffc23a };
const HAT = { head_w_hat: 0x3a3a8c, head_w_starhat: 0x3d78e0 };

function mat(o) { return Array.isArray(o.material) ? o.material : [o.material]; }
function tint(o, c, e, ei) {
  mat(o).forEach((m) => { m.color.setHex(c); if (e !== undefined) { m.emissive = new THREE.Color(e); m.emissiveIntensity = ei || 0.5; } });
}

// 머리 장식 (기본 도형으로 만들어 머리뼈에 붙임)
function headExtras(id, s) {
  const g = new THREE.Group();
  const M = (c, e, ei) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: 0.2, emissive: e || 0, emissiveIntensity: ei || 0 });
  const gold = M(0xffc94a, 0x6a4200, 0.3), ivory = M(0xf3ead7), white = M(0xffffff);
  const crown = (y) => {
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.34 * s, 0.36 * s, 0.14 * s, 20, 1, true), gold); ring.position.y = y; g.add(ring);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2; const sp = new THREE.Mesh(new THREE.ConeGeometry(0.07 * s, 0.22 * s, 6), gold);
      sp.position.set(Math.sin(a) * 0.34 * s, y + 0.16 * s, Math.cos(a) * 0.34 * s); g.add(sp);
    }
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.06 * s), M(0xe24b4a, 0x801010, 0.5)); gem.position.set(0, y, 0.37 * s); g.add(gem);
  };
  const horns = (r, h, spread, col) => {
    [-1, 1].forEach((d) => {
      const c = new THREE.Mesh(new THREE.ConeGeometry(r, h, 10), col);
      c.position.set(d * spread, -0.05 * s + h * 0.35, 0); c.rotation.z = -d * 0.75; g.add(c);
    });
  };
  switch (id) {
    case 'head_k_crown': case 'head_m_crown': crown(0.02 * s); break;
    case 'head_k_horns': horns(0.1 * s, 0.5 * s, 0.42 * s, ivory); break;
    case 'head_m_bighorns': horns(0.15 * s, 0.85 * s, 0.48 * s, ivory); break;
    case 'head_k_wings': [-1, 1].forEach((d) => {
      for (let i = 0; i < 3; i++) {
        const f = new THREE.Mesh(new THREE.BoxGeometry(0.06 * s, 0.42 * s - i * 0.08 * s, 0.14 * s), white);
        f.position.set(d * (0.48 * s + i * 0.07 * s), -0.15 * s + i * 0.04 * s, -0.05 * s - i * 0.06 * s); f.rotation.z = -d * (0.5 + i * 0.25); g.add(f);
      } }); break;
    case 'head_w_halo': { const t = new THREE.Mesh(new THREE.TorusGeometry(0.3 * s, 0.035 * s, 10, 40), M(0xffd76a, 0xffb000, 1.2)); t.rotation.x = Math.PI / 2; t.position.y = 0.32 * s; g.add(t); break; }
    case 'head_w_starhat': for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4; const st = new THREE.Mesh(new THREE.OctahedronGeometry(0.07 * s), M(0xffd76a, 0xffb000, 1));
      st.position.set(Math.sin(a) * 0.45 * s, 0.1 * s + (i % 2) * 0.15 * s, Math.cos(a) * 0.45 * s); g.add(st);
    } break;
    case 'head_m_flame': [[0, 0.55, 0.16, 0xe24b4a], [-0.16, 0.4, 0.12, 0xef8f27], [0.16, 0.42, 0.12, 0xef8f27], [0, 0.32, 0.1, 0xfac775]].forEach(([x, h, r, c]) => {
      const f = new THREE.Mesh(new THREE.ConeGeometry(r * s, h * s, 8), M(c, c, 0.8)); f.position.set(x * s, h * s * 0.45, 0); g.add(f); }); break;
    case 'head_a_feather': { const f = new THREE.Mesh(new THREE.ConeGeometry(0.09 * s, 0.85 * s, 8), M(0xe24b4a)); f.scale.z = 0.35; f.position.set(0.38 * s, 0.1 * s, -0.1 * s); f.rotation.z = -0.6; g.add(f); break; }
    case 'head_a_leaves': for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2; const l = new THREE.Mesh(new THREE.SphereGeometry(0.075 * s, 8, 6), M(i % 3 ? 0x7fbf4a : 0xe24b4a));
      l.scale.set(1.2, 0.7, 1.6); l.position.set(Math.sin(a) * 0.5 * s, -0.02 * s, Math.cos(a) * 0.5 * s); g.add(l);
    } break;
    case 'head_a_circlet': { const t = new THREE.Mesh(new THREE.TorusGeometry(0.52 * s, 0.04 * s, 8, 40), gold); t.rotation.x = Math.PI / 2; t.position.y = -0.18 * s; g.add(t);
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.08 * s), M(0x5dcaa5, 0x0f6e56, 0.6)); gem.position.set(0, -0.18 * s, 0.53 * s); g.add(gem); break; }
    default: return null;
  }
  return g;
}

async function build(look) {
  const P = PARTS[look.cls] || PARTS.knight;
  const gltf = await load(look.cls in PARTS ? look.cls : 'knight');
  const root = SkeletonUtils.clone(gltf.scene);
  const byName = {};
  root.traverse((o) => {
    if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; o.material = mat(o).length > 1 ? mat(o).map((m) => m.clone()) : mat(o)[0].clone(); }
    if (o.name) byName[o.name] = o;
  });
  const tier = Math.max(0, Math.min(3, look.tier || 0));
  const show = new Set(P.tiers[tier]);
  P.weapons.forEach((w) => { if (byName[w]) byName[w].visible = show.has(w); });
  const skin = SKIN[look.weapon]; const T = skin || TIER[tier];
  // 무기를 크게 (손잡이 기준으로 키움)
  Object.entries(P.scale || {}).forEach(([n, k]) => { if (byName[n]) byName[n].scale.multiplyScalar(k); });
  P.main.forEach((w) => {
    const node = byName[w]; if (!node || !node.visible) return;
    node.traverse((o) => { if (o.isMesh) tint(o, T.c, T.e, T.ei); });
    if (T.glow) { // 빛나는 테두리
      const meshes = []; node.traverse((o) => { if (o.isMesh && !o.userData.glow) meshes.push(o); });
      meshes.forEach((o) => {
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        const c = o.geometry.boundingSphere.center; const k = 1.12;
        const shell = new THREE.Mesh(o.geometry, new THREE.MeshBasicMaterial({ color: T.glow, transparent: true, opacity: T.gi, blending: THREE.AdditiveBlending, side: THREE.BackSide, depthWrite: false }));
        shell.userData.glow = true; shell.scale.setScalar(k); shell.position.copy(c).multiplyScalar(1 - k); o.add(shell);
      });
    }
  });
  root.updateMatrixWorld(true);
  // 지팡이 끝 수정 구슬, 높은 단계는 빛을 냄
  if (P.orb && byName[P.orb] && byName[P.orb].visible) {
    const st = byName[P.orb]; const bb = new THREE.Box3().setFromObject(st); const top = new THREE.Vector3((bb.min.x + bb.max.x) / 2, bb.max.y, (bb.min.z + bb.max.z) / 2);
    const sz = (bb.max.y - bb.min.y) * 0.09;
    const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(sz, 1), new THREE.MeshStandardMaterial({ color: T.glow || 0x7fc8ff, emissive: T.glow || 0x3a8cff, emissiveIntensity: tier >= 2 || skin ? 1.2 : 0.6, roughness: 0.2 }));
    orb.position.copy(top); root.add(orb); orb.updateMatrixWorld(true); st.attach(orb);
  }
  if (T.light) {
    const w = P.main.map((n) => byName[n]).find((n) => n && n.visible);
    if (w) { const L = new THREE.PointLight(T.glow, 3, 2.5); w.add(L); }
  }
  if (byName[P.cape]) {
    const c = CAPE[look.cape];
    byName[P.cape].visible = P.capeDefault || !!c;
    if (c) tint(byName[P.cape], c);
  }
  if (DYE[look.dye]) P.dye.forEach((n) => { if (byName[n]) tint(byName[n], DYE[look.dye]); });
  if (HAT[look.head] && byName.Mage_Hat) tint(byName.Mage_Hat, HAT[look.head]);
  // 애니메이션 자세
  const mixer = new THREE.AnimationMixer(root);
  const pick = (n) => gltf.animations.find((a) => a.name === n);
  const clip = pick(look.anim || P.idle || 'Idle') || pick(P.idle || 'Idle') || pick('Idle');
  const action = clip ? mixer.clipAction(clip) : null;
  if (action) { action.play(); mixer.update(look.t ?? 0.5); }
  root.updateMatrixWorld(true);
  // 머리 장식: 머리(+투구/모자) 꼭대기에 붙이기
  if (look.head) {
    const hb = new THREE.Box3();
    [P.head, P.gear].forEach((n) => { if (n && byName[n]) hb.expandByObject(byName[n]); });
    const s = Math.max(0.2, hb.max.y - hb.min.y);
    const ex = headExtras(look.head, s * 0.75);
    const bone = byName.head || byName.Head;
    if (ex && bone) {
      ex.position.set((hb.min.x + hb.max.x) / 2, hb.max.y - s * 0.1, (hb.min.z + hb.max.z) / 2);
      root.add(ex); ex.updateMatrixWorld(true); bone.attach(ex);
      ex.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    }
  }
  return { root, mixer, action, gltf };
}

function stage(w, h) {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xe6eeff, 0x3a2a40, 1.5));
  const key = new THREE.DirectionalLight(0xffffff, 2.6); key.position.set(2.5, 5, 4); key.castShadow = true;
  key.shadow.mapSize.set(512, 512); key.shadow.camera.left = key.shadow.camera.bottom = -2; key.shadow.camera.right = key.shadow.camera.top = 2; scene.add(key);
  const rim = new THREE.DirectionalLight(0x9fc4ff, 2.2); rim.position.set(-3, 3, -4); scene.add(rim);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(1.2, 40), new THREE.ShadowMaterial({ opacity: 0.35 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const cam = new THREE.PerspectiveCamera(30, w / h, 0.1, 50);
  return { scene, cam };
}
function frame(cam, root, crop) {
  const box = new THREE.Box3().setFromObject(root);
  const h = box.max.y - box.min.y;
  if (crop) { // 얼굴·어깨
    const cy = box.min.y + h * 0.72; cam.position.set(0, cy + h * 0.02, h * 1.35); cam.lookAt(0, cy, 0);
  } else { // 발끝이 아래쪽 90% 근처에 오도록
    const cy = box.min.y + h * 0.56; cam.position.set(0, cy + h * 0.1, h * 2.55); cam.lookAt(0, cy, 0);
  }
}
function mkRenderer(canvas) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: !!canvas.__snap });
  r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
  r.shadowMap.enabled = true; r.setClearColor(0x000000, 0);
  return r;
}
function dispose(root) { root.traverse((o) => { if (o.isMesh) { mat(o).forEach((m) => m.dispose()); if (!o.isSkinnedMesh && o.geometry && o.geometry.type !== 'BufferGeometry') o.geometry.dispose(); } }); }

// 사진 찍기: 투명 배경 PNG 주소
let snapR = null; const snapCanvas = document.createElement('canvas'); snapCanvas.__snap = true;
let chain = Promise.resolve();
export function snapshot(look, { w = 400, h = 480 } = {}) {
  const job = chain.then(async () => {
    if (!snapR) snapR = mkRenderer(snapCanvas);
    snapR.setPixelRatio(1); snapR.setSize(w, h, false);
    const { scene, cam } = stage(w, h);
    const c = await build(look);
    c.root.rotation.y = look.ry ?? (look.crop ? 0.3 : 0.45);
    scene.add(c.root); frame(cam, c.root, look.crop);
    snapR.render(scene, cam);
    const url = snapCanvas.toDataURL('image/png');
    scene.remove(c.root); dispose(c.root);
    return url;
  });
  chain = job.catch(() => {});
  return job;
}

// 움직이는 아바타: 숨 쉬기 + 손가락으로 돌려 보기
const live = { canvas: null, r: null, scene: null, cam: null, c: null, key: '', raf: 0, last: 0, rot: 0.45, drag: null, spin: 0 };
export function liveCanvas() {
  if (live.canvas) return live.canvas;
  const cv = document.createElement('canvas'); cv.className = 'av3-live';
  cv.addEventListener('pointerdown', (e) => { live.drag = { x: e.clientX, r: live.rot }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', (e) => { if (live.drag) live.rot = live.drag.r + (e.clientX - live.drag.x) * 0.012; });
  const end = () => { live.drag = null; }; cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  live.canvas = cv; return cv;
}
export async function liveShow(look, w, h) {
  const cv = liveCanvas();
  if (!live.r) { live.r = mkRenderer(cv); }
  live.r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); live.r.setSize(w, h, false);
  cv.style.width = w + 'px'; cv.style.height = h + 'px';
  const key = JSON.stringify(look);
  if (key !== live.key) {
    live.key = key;
    const c = await build({ ...look, t: 0 });
    if (key !== live.key) { dispose(c.root); return; }
    if (!live.scene) { const st = stage(w, h); live.scene = st.scene; live.cam = st.cam; }
    if (live.c) { live.scene.remove(live.c.root); dispose(live.c.root); }
    live.c = c; live.scene.add(c.root); frame(live.cam, c.root, false);
    live.cam.aspect = w / h; live.cam.updateProjectionMatrix();
  }
  if (!live.raf) loop();
}
export function liveCheer() {
  if (!live.c) return;
  const clip = live.c.gltf.animations.find((a) => a.name === 'Cheer'); if (!clip) return;
  const a = live.c.mixer.clipAction(clip); a.reset(); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = false;
  if (live.c.action) live.c.action.crossFadeTo(a, 0.2, false); a.play();
  setTimeout(() => { if (live.c && live.c.action) { live.c.action.reset().play(); a.crossFadeTo(live.c.action, 0.3, false); } }, 2200);
}
function loop() {
  live.raf = requestAnimationFrame(loop);
  if (!live.canvas.isConnected || document.visibilityState !== 'visible') { cancelAnimationFrame(live.raf); live.raf = 0; return; }
  const now = performance.now(); const dt = live.last ? Math.min(0.05, (now - live.last) / 1000) : 0; live.last = now;
  if (live.c) { live.c.mixer.update(dt); live.c.root.rotation.y = live.rot; }
  live.r.render(live.scene, live.cam);
}
export function liveWake() { if (live.canvas && live.canvas.isConnected && !live.raf) { live.last = 0; loop(); } }
export function supported() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; }
}
