// 3D 아바타 (KayKit 캐릭터, CC0) — 사진 찍기(snapshot)와 움직이는 화면(mount)
// look = { cls, tier, shape(무기 모양), weapon(무기 빛), dye, cape, head, anim, t, crop }
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const BASE = new URL('./', import.meta.url).href;
const loader = new GLTFLoader();
const models = {};
const load = (cls) => (models[cls] = models[cls] || loader.loadAsync(BASE + cls + '.glb'));
let weaponsGltf = null; // 다른 캐릭터 무기 모음 (무기 모양을 고른 경우에만 받음)
const loadWeapons = () => (weaponsGltf = weaponsGltf || loader.loadAsync(BASE + 'weapons.glb'));

// 캐릭터별 부품 이름
const PARTS = {
  knight: { weapons: ['1H_Sword', '2H_Sword', '1H_Sword_Offhand', 'Round_Shield', 'Badge_Shield', 'Rectangle_Shield', 'Spike_Shield'],
    tiers: [['1H_Sword'], ['1H_Sword', 'Round_Shield'], ['2H_Sword', 'Badge_Shield'], ['2H_Sword', 'Spike_Shield']], main: ['1H_Sword', '2H_Sword'], idle: '2H_Melee_Idle', handR: '1H_Sword', handL: 'Round_Shield', rRot: [0, Math.PI, 0],
    scale: { '1H_Sword': 1.4, '2H_Sword': 1.15, Round_Shield: 1.25, Badge_Shield: 1.25, Spike_Shield: 1.25 }, up: true,
    cape: 'Knight_Cape', capeDefault: false, head: 'Knight_Head', gear: 'Knight_Helmet', dye: ['Knight_Body', 'Knight_ArmLeft', 'Knight_ArmRight', 'Knight_LegLeft', 'Knight_LegRight', 'Knight_Helmet'] },
  wizard: { weapons: ['1H_Wand', '2H_Staff', 'Spellbook', 'Spellbook_open'],
    tiers: [['2H_Staff'], ['2H_Staff', 'Spellbook'], ['2H_Staff', 'Spellbook_open'], ['2H_Staff', 'Spellbook_open']], main: ['2H_Staff'], orb: '2H_Staff', idle: '2H_Melee_Idle', handR: '2H_Staff', handL: 'Spellbook', rRot: [0, Math.PI, 0],
    scale: { '2H_Staff': 1.15, Spellbook: 1.3, Spellbook_open: 1.3 }, up: true,
    cape: 'Mage_Cape', capeDefault: false, head: 'Mage_Head', gear: 'Mage_Hat', dye: ['Mage_Body', 'Mage_ArmLeft', 'Mage_ArmRight', 'Mage_LegLeft', 'Mage_LegRight'] },
  archer: { weapons: ['Knife', 'Knife_Offhand', '1H_Crossbow', '2H_Crossbow', 'Throwable'],
    tiers: [['1H_Crossbow'], ['2H_Crossbow'], ['2H_Crossbow', 'Knife_Offhand'], ['2H_Crossbow', 'Knife_Offhand']], main: ['1H_Crossbow', '2H_Crossbow'], handR: '1H_Crossbow', handL: 'Knife_Offhand', rRot: [0, Math.PI, 0], grip: { '1H_Crossbow': [0, Math.PI, 0], '2H_Crossbow': [0, Math.PI, 0] },
    scale: { '1H_Crossbow': 1.4, '2H_Crossbow': 1.2, Knife_Offhand: 1.5 },
    cape: 'Rogue_Cape', capeDefault: false, head: 'Rogue_Head_Hooded', gear: null, dye: ['Rogue_Body', 'Rogue_ArmLeft', 'Rogue_ArmRight', 'Rogue_LegLeft', 'Rogue_LegRight'] },
  monster: { weapons: ['Skeleton_Axe', 'Skeleton_Shield_Large_A'], tiers: [['Skeleton_Axe'], ['Skeleton_Axe'], ['Skeleton_Axe', 'Skeleton_Shield_Large_A'], ['Skeleton_Axe', 'Skeleton_Shield_Large_A']], main: ['Skeleton_Axe'], idle: '2H_Melee_Idle', handR: 'Skeleton_Axe', handL: 'Skeleton_Shield_Large_A',
    scale: { Skeleton_Axe: 1.2, Skeleton_Shield_Large_A: 1.1 }, up: true,
    cape: 'Skeleton_Warrior_Cloak', capeDefault: true, head: 'Skeleton_Warrior_Head', gear: 'Skeleton_Warrior_Helmet', dye: ['Skeleton_Warrior_Body', 'Skeleton_Warrior_LegLeft', 'Skeleton_Warrior_LegRight', 'Skeleton_Warrior_Helmet'] },
  // 로봇 영웅: 기사와 같은 뼈대·움직임에 광선포·광선검·육각 방어막 (Blender로 만듦, blender/heroes_lp.blend의 H_mech)
  mech: { weapons: ['Mech_Blaster', 'Mech_Saber', 'Mech_Shield'],
    tiers: [['Mech_Blaster'], ['Mech_Blaster', 'Mech_Shield'], ['Mech_Saber', 'Mech_Shield'], ['Mech_Saber', 'Mech_Shield']], main: ['Mech_Blaster', 'Mech_Saber'], idle: '2H_Melee_Idle', handR: 'Mech_Blaster', handL: 'Mech_Shield', rRot: [0, Math.PI, 0],
    scale: { Mech_Blaster: 1.5, Mech_Saber: 0.92, Mech_Shield: 1.2 }, up: true, noUp: ['Mech_Blaster'],
    cape: 'Mech_Cape', capeDefault: false, head: 'Mech_Head', gear: 'Mech_Helmet', dye: ['Mech_Body', 'Mech_ArmLeft', 'Mech_ArmRight', 'Mech_LegLeft', 'Mech_LegRight', 'Mech_Helmet'] },
  enemy_minion: { weapons: ['Skeleton_Blade'], tiers: [['Skeleton_Blade'], ['Skeleton_Blade'], ['Skeleton_Blade'], ['Skeleton_Blade']], main: [], cape: null, head: 'Skeleton_Minion_Head', gear: null, dye: [], idle: 'Idle_Combat' },
  enemy_rogue: { weapons: ['Skeleton_Crossbow'], tiers: [['Skeleton_Crossbow'], ['Skeleton_Crossbow'], ['Skeleton_Crossbow'], ['Skeleton_Crossbow']], main: [], cape: null, head: 'Skeleton_Rogue_Head', gear: null, dye: [], idle: 'Idle_Combat' },
  enemy_mage: { weapons: ['Skeleton_Staff'], tiers: [['Skeleton_Staff'], ['Skeleton_Staff'], ['Skeleton_Staff'], ['Skeleton_Staff']], main: [], cape: null, head: 'Skeleton_Mage_Hat', gear: null, dye: [], idle: 'Idle_Combat' },
};
const TIER = [{ c: 0xb07a4a }, { c: 0xffffff }, { c: 0xffc94a, e: 0x6a4200, ei: 0.35, glow: 0xffc94a, gi: 0.25 }, { c: 0xffd76a, e: 0xffa000, ei: 0.9, glow: 0xffb000, gi: 0.55, light: true }];
const SKIN = { weapon_flame: { c: 0xff7a5a, e: 0xff3300, ei: 0.9, glow: 0xff5a20, gi: 0.5, light: true }, weapon_frost: { c: 0xb8dcff, e: 0x3a8cff, ei: 0.8, glow: 0x6fb4ff, gi: 0.5, light: true }, weapon_shadow: { c: 0x8a78ff, e: 0x3b1fb8, ei: 0.9, glow: 0x7a5cff, gi: 0.5, light: true }, weapon_star: { c: 0xffffff, e: 0xffe08a, ei: 1.1, glow: 0xfff2b0, gi: 0.6, light: true } };
// 캐릭터마다 어떤 색을 물들일지 (h 0~360, s·l 0~1, c = 색이 얼마나 진한지). 피부·금장식·나무는 그대로 둠
const DYE_PICK = {
  knight: (h, s, l, c) => c < 0.15 && l > 0.3, wizard: (h, s) => h > 220 && h < 300 && s > 0.12, archer: (h, s) => h > 75 && h < 175 && s > 0.12,
  monster: (h, s, l, c) => ((h > 325 || h < 8) && s > 0.3 && l > 0.4) || (c < 0.15 && l > 0.25), mech: (h, s, l, c) => c < 0.15 && l > 0.5 };
const DYE_PARTS = { knight: /^Knight_(Body|Arm|Leg|Helmet)/, wizard: /^Mage_(Body|Arm|Leg|Hat|Cape)/, archer: /^Rogue_(Body|Arm|Leg|Head|Cape)/, monster: /^Skeleton_Warrior_(Helmet|Cloak)/, mech: /^Mech_(Body|Arm|Leg|Helmet|Head)/ };
const DYE_HUE = { dye_shadow: [250, 0.16, 0.42], dye_flame: [6, 0.78, 0.72], dye_frost: [205, 0.75, 0.86], dye_forest: [128, 0.5, 0.62], dye_gold: [42, 0.88, 0.8] };
const dyedGeo = new Map();
function dyeMesh(cls, o, dye) {
  const D = DYE_HUE[dye], pick = DYE_PICK[cls]; if (!D || !pick || !o.geometry.attributes.color) return;
  const key = cls + '|' + o.name + '|' + o.geometry.uuid + '|' + dye;
  if (!dyedGeo.has(key)) {
    const g = o.geometry.clone(), src = g.attributes.color, n = src.count, out = new Float32Array(n * 3), c = new THREE.Color(), q = {};
    for (let i = 0; i < n; i++) {
      c.setRGB(src.getX(i), src.getY(i), src.getZ(i)); c.getHSL(q, THREE.SRGBColorSpace);
      if (pick(q.h * 360, q.s, q.l, q.s * (1 - Math.abs(2 * q.l - 1)))) c.setHSL(D[0] / 360, D[1], Math.max(0.1, Math.min(0.9, (0.18 + q.l * 0.62) * D[2])), THREE.SRGBColorSpace);
      out[i * 3] = c.r; out[i * 3 + 1] = c.g; out[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(out, 3)); dyedGeo.set(key, g);
  }
  o.geometry = dyedGeo.get(key);
}
const CAPE = { cape_crimson: 0xd24a4a, cape_royal: 0x3d7be0, cape_emerald: 0x2fb08a, cape_violet: 0x7f6be8, cape_shadow: 0x4a4a55, cape_gold: 0xffc23a };
const HAT = { head_w_hat: 0x3a3a8c, head_w_starhat: 0x3d78e0 };

function mat(o) { // 재질이 여러 개인 부품(몸통+빛나는 부분)은 묶음(Group)이라 안쪽 메시의 재질을 모음
  if (!o.material) { const r = []; o.traverse((c) => { if (c.isMesh) r.push(...(Array.isArray(c.material) ? c.material : [c.material])); }); return r; }
  return Array.isArray(o.material) ? o.material : [o.material];
}
function tint(o, c, e, ei) {
  mat(o).forEach((m) => { if (/^LP_Glow/.test(m.name)) return; /* 빛나는 부분(눈·광선)은 색을 바꾸지 않음 */ m.color.setHex(c); if (e !== undefined) { m.emissive = new THREE.Color(e); m.emissiveIntensity = ei || 0.5; } });
}

// 무기 모양 (상점 아이템). r = 오른손, l = 왼손. m = weapons.glb 모델, p = 직접 만든 모양, own = 캐릭터에 원래 있는 부품
const SHAPES = {
  wpn_k_axe: { r: { m: 'axe_1handed', s: 1.4 }, l: { m: 'shield_square', s: 1.25, pos: [0, 0.02, 0.16] } },
  wpn_k_hammer: { r: { p: 'hammer', s: 1.05 }, l: { own: 'Round_Shield' } },
  wpn_k_lance: { r: { p: 'lance', s: 0.95 }, l: { m: 'shield_round_barbarian', s: 1.25, pos: [0, 0.02, 0.16] } },
  wpn_k_greataxe: { r: { m: 'axe_2handed', s: 1.05 } },
  wpn_w_wand: { r: { p: 'starWand', s: 1.15 }, l: { own: 'Spellbook_open' } },
  wpn_w_bone: { r: { m: 'Skeleton_Staff', s: 1.35 } },
  wpn_w_orb: { r: { p: 'orbStaff', s: 1.05 } },
  wpn_w_moon: { r: { p: 'moonStaff', s: 1.05 } },
  wpn_a_bow: { r: { p: 'bow', s: 1.08, rot: [0, Math.PI, Math.PI / 2] } },
  wpn_a_daggers: { r: { m: 'dagger', s: 1.4 }, l: { m: 'dagger', s: 1.4 } },
  wpn_a_axes: { r: { m: 'axe_1handed', s: 1.1 }, l: { m: 'axe_1handed', s: 1.1 } },
  wpn_a_spear: { r: { p: 'spear', s: 1.05, up: true } },
  wpn_m_blade: { r: { m: 'Skeleton_Blade', s: 1.25 }, l: { m: 'Skeleton_Shield_Small_A', s: 1.4, pos: [0, 0, 0.05] } },
  wpn_m_staff: { r: { m: 'Skeleton_Staff', s: 1.1 } },
  wpn_m_greataxe: { r: { m: 'axe_2handed', s: 1.05 } },
  wpn_m_scythe: { r: { p: 'scythe', s: 1.05 } },
  wpn_r_twin: { r: { p: 'blaster', s: 1.15, up: false }, l: { p: 'blaster', s: 1.15 } },
  wpn_r_hammer: { r: { p: 'hammer', s: 1.05 }, l: { own: 'Mech_Shield' } },
  wpn_r_lance: { r: { p: 'lance', s: 0.95 }, l: { own: 'Mech_Shield' } },
  wpn_r_cannon: { r: { p: 'cannon', s: 1.05 } },
};
// 직접 만든 무기: 손잡이가 원점, 위로 +Y, 앞으로 +Z. userData.metal 부품만 단계 색을 입힘
const PROC = (() => {
  const M = (c, o = {}) => { const m = new THREE.MeshStandardMaterial({ color: c, roughness: o.r ?? 0.55, metalness: o.mt ?? 0.15, flatShading: true, emissive: o.e || 0, emissiveIntensity: o.ei || 0 }); return m; };
  const part = (geo, mat, metal, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); if (metal) m.userData.metal = true; return m; };
  const wood = () => M(0x7a4a2a), steel = () => M(0xc9d1db, { mt: 0.4, r: 0.4 }), gold = () => M(0xffc94a, { mt: 0.4, r: 0.35 });
  return {
    hammer() {
      const g = new THREE.Group();
      g.add(part(new THREE.CylinderGeometry(0.05, 0.055, 1.35, 8), wood(), false, 0, 0.45));
      g.add(part(new THREE.BoxGeometry(0.62, 0.32, 0.32), steel(), true, 0, 1.1));
      g.add(part(new THREE.BoxGeometry(0.66, 0.08, 0.36), gold(), false, 0, 1.1));
      const sp = part(new THREE.ConeGeometry(0.09, 0.3, 6), steel(), true, -0.45, 1.1); sp.rotation.z = Math.PI / 2; g.add(sp);
      g.add(part(new THREE.ConeGeometry(0.07, 0.25, 6), steel(), true, 0, 1.38));
      g.add(part(new THREE.CylinderGeometry(0.07, 0.07, 0.08, 8), gold(), false, 0, -0.2));
      return g;
    },
    lance() {
      const g = new THREE.Group();
      g.add(part(new THREE.CylinderGeometry(0.04, 0.06, 2.0, 8), M(0xf1ebe0), false, 0, 0.5));
      const v = part(new THREE.ConeGeometry(0.2, 0.42, 10), steel(), true, 0, 0.12); v.rotation.x = Math.PI; g.add(v);
      g.add(part(new THREE.ConeGeometry(0.1, 0.5, 6), steel(), true, 0, 1.75));
      [0.7, 1.1].forEach((y) => g.add(part(new THREE.CylinderGeometry(0.055, 0.055, 0.06, 8), M(0x3d7be0), false, 0, y)));
      return g;
    },
    bow() {
      const g = new THREE.Group(); const inner = new THREE.Group();
      const R = 0.78, a = 0.42 * Math.PI;
      const arc = part(new THREE.TorusGeometry(R, 0.05, 6, 28, 2 * a), M(0x8a5a33), true, -R, 0); arc.rotation.z = -a; inner.add(arc);
      const tx = R * Math.cos(a) - R, ty = R * Math.sin(a);
      inner.add(part(new THREE.CylinderGeometry(0.008, 0.008, 2 * ty, 4), M(0xf5f5f5), false, tx, 0));
      inner.add(part(new THREE.CylinderGeometry(0.065, 0.065, 0.22, 8), M(0x3b2a20), false, 0, 0));
      [-1, 1].forEach((d) => inner.add(part(new THREE.ConeGeometry(0.06, 0.16, 6), gold(), false, tx + 0.02, d * ty)));
      inner.rotation.y = -Math.PI / 2; g.add(inner);
      return g;
    },
    orbStaff() {
      const g = new THREE.Group();
      g.add(part(new THREE.CylinderGeometry(0.05, 0.065, 1.9, 8), wood(), false, 0, 0.35));
      g.add(part(new THREE.CylinderGeometry(0.1, 0.07, 0.12, 8), gold(), true, 0, 1.32));
      for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; const c = part(new THREE.ConeGeometry(0.04, 0.34, 5), gold(), true, Math.sin(a) * 0.13, 1.5, Math.cos(a) * 0.13); c.rotation.set(Math.cos(a) * 0.45, 0, -Math.sin(a) * 0.45); g.add(c); }
      g.add(part(new THREE.IcosahedronGeometry(0.2, 1), M(0x8fe3ff, { e: 0x2a9dff, ei: 1.1, r: 0.2 }), false, 0, 1.58));
      return g;
    },
    moonStaff() {
      const g = new THREE.Group();
      g.add(part(new THREE.CylinderGeometry(0.05, 0.065, 1.9, 8), M(0x2f3a6b), false, 0, 0.35));
      const moon = part(new THREE.TorusGeometry(0.3, 0.06, 6, 24, Math.PI * 1.35), gold(), true, 0, 1.6); moon.rotation.z = -Math.PI * 0.175 - Math.PI / 2; g.add(moon);
      g.add(part(new THREE.OctahedronGeometry(0.11), M(0xfff2b0, { e: 0xffc000, ei: 1.2 }), false, 0, 1.6));
      g.add(part(new THREE.CylinderGeometry(0.09, 0.07, 0.1, 8), gold(), true, 0, 1.3));
      return g;
    },
    starWand() {
      const g = new THREE.Group();
      g.add(part(new THREE.CylinderGeometry(0.035, 0.05, 1.05, 8), M(0xf3e6ff), false, 0, 0.32));
      [0.05, 0.3, 0.55].forEach((y) => { const r = part(new THREE.TorusGeometry(0.052, 0.018, 6, 14), M(0xff8ac4), false, 0, y); r.rotation.x = Math.PI / 2 + 0.35; g.add(r); });
      const sh = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.13 : 0.3; i ? sh.lineTo(Math.cos(a) * r, Math.sin(a) * r) : sh.moveTo(Math.cos(a) * r, Math.sin(a) * r); } sh.closePath();
      const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.07, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.025, bevelSegments: 1 }); geo.translate(0, 0, -0.035);
      g.add(part(geo, M(0xffd76a, { mt: 0.3, r: 0.3, e: 0xffa000, ei: 0.55 }), true, 0, 1.08));
      [-1, 1].forEach((d) => { const w = part(new THREE.SphereGeometry(0.13, 8, 6), M(0xffffff, { e: 0xffd0ee, ei: 0.35 }), false, d * 0.17, 0.8); w.scale.set(1.25, 0.7, 0.25); w.rotation.z = d * 0.6; g.add(w); });
      return g;
    },
    spear() {
      const g = new THREE.Group();
      g.add(part(new THREE.CylinderGeometry(0.04, 0.05, 1.9, 8), M(0x8a5a33), false, 0, 0.45));
      const tip = part(new THREE.OctahedronGeometry(0.16), steel(), true, 0, 1.55); tip.scale.set(0.8, 2.2, 0.35); g.add(tip);
      [1.32, 1.24].forEach((y) => g.add(part(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 8), M(0x2fb08a), false, 0, y)));
      const f = part(new THREE.ConeGeometry(0.06, 0.3, 4), M(0xe24b4a), false, 0.07, 1.2); f.rotation.z = 2.6; g.add(f);
      return g;
    },
    blaster() { // 손에 드는 작은 광선총
      const g = new THREE.Group();
      g.add(part(new THREE.BoxGeometry(0.12, 0.32, 0.14), M(0x3a4352), false, 0, 0.1));
      g.add(part(new THREE.BoxGeometry(0.2, 0.22, 0.62), M(0xeef1f5, { mt: 0.3, r: 0.4 }), true, 0, 0.3, 0.16));
      g.add(part(new THREE.BoxGeometry(0.06, 0.06, 0.5), M(0x16a3a0), false, 0, 0.42, 0.16));
      const br = part(new THREE.CylinderGeometry(0.06, 0.06, 0.28, 8), M(0xb9c3ce, { mt: 0.5, r: 0.3 }), true, 0, 0.3, 0.58); br.rotation.x = Math.PI / 2; g.add(br);
      const mz = part(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 8), M(0x5ff4ff, { e: 0x2adfff, ei: 1.4 }), false, 0, 0.3, 0.73); mz.rotation.x = Math.PI / 2; g.add(mz);
      return g;
    },
    cannon() { // 어깨에 메는 큰 광선포 (손잡이는 아래, 포신은 위로)
      const g = new THREE.Group();
      g.add(part(new THREE.CylinderGeometry(0.06, 0.06, 0.4, 8), M(0x3a4352), false, 0, 0.1));
      g.add(part(new THREE.CylinderGeometry(0.22, 0.25, 1.1, 10), M(0xeef1f5, { mt: 0.35, r: 0.4 }), true, 0, 0.8));
      [0.45, 0.8, 1.15].forEach((y) => g.add(part(new THREE.CylinderGeometry(0.26, 0.26, 0.07, 10), M(0x16a3a0), false, 0, y)));
      g.add(part(new THREE.CylinderGeometry(0.17, 0.2, 0.12, 10), M(0x5ff4ff, { e: 0x2adfff, ei: 1.4 }), false, 0, 1.4));
      g.add(part(new THREE.BoxGeometry(0.1, 0.3, 0.2), M(0xb9c3ce), true, 0, 0.75, 0.28));
      return g;
    },
    scythe() {
      const g = new THREE.Group();
      g.add(part(new THREE.CylinderGeometry(0.05, 0.06, 2.1, 8), M(0x4a3a30), false, 0, 0.45));
      const sh = new THREE.Shape(); sh.moveTo(0.04, 0.05); sh.quadraticCurveTo(-0.55, 0.42, -1.05, -0.1); sh.quadraticCurveTo(-0.55, 0.1, 0.04, -0.17); sh.closePath();
      const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: false }); geo.translate(0, 0, -0.025);
      const blade = part(geo, M(0xd5dbe3, { mt: 0.5, r: 0.3 }), true, 0, 1.42); blade.rotation.y = Math.PI / 2; g.add(blade);
      g.add(part(new THREE.CylinderGeometry(0.075, 0.075, 0.1, 8), M(0x8f9aa8), true, 0, 1.4));
      return g;
    },
  };
})();

// 머리 장식 (기본 도형으로 만들어 머리뼈에 붙임)
// 휘어진 뿔: 점들을 따라 점점 가늘어지는 통
function hornMesh(pts, r0, mtl) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))); const g = new THREE.TubeGeometry(curve, 14, 1, 8, false);
  const pos = g.attributes.position, c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i <= 14; i++) { curve.getPointAt(i / 14, c); const r = r0 * (1 - Math.pow(i / 14, 1.4) * 0.96); for (let j = 0; j <= 8; j++) { const k = i * 9 + j; v.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r).add(c); pos.setXYZ(k, v.x, v.y, v.z); } }
  g.computeVertexNormals(); return new THREE.Mesh(g, mtl);
}
// 진짜 머리 크기를 아는 캐릭터용. R = 머리 반지름, 원점 = 머리 한가운데, top = 모자까지 포함한 꼭대기 높이
function headWear(id, R, top) {
  const g = new THREE.Group();
  const M = (c, e, ei, mt = 0.2) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.4, metalness: mt, flatShading: true, emissive: e || 0, emissiveIntensity: ei || 0 });
  const gold = M(0xffc23a, 0x6a4200, 0.35, 0.5), ivory = M(0xf6ead0), add = (geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); g.add(o); return o; };
  const ball = (h) => Math.sqrt(Math.max(0.05, 1 - h * h)) * R; // 높이 h 에서 머리 둘레 반지름
  const crown = (gem, e, r = 0.66, y0 = 0.72) => {
    const rr = r * R * 1.08, y = y0 * R; const band = add(new THREE.CylinderGeometry(rr * 1.04, rr, 0.24 * R, 24, 1, true), gold, 0, y + 0.06 * R); band.material = gold.clone(); band.material.side = THREE.DoubleSide;
    add(new THREE.TorusGeometry(rr, 0.045 * R, 6, 28), gold, 0, y - 0.05 * R).rotation.x = Math.PI / 2;
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, big = i % 2 === 0; add(new THREE.ConeGeometry(0.13 * R, (big ? 0.46 : 0.3) * R, 5), gold, Math.sin(a) * rr, y + (big ? 0.38 : 0.3) * R, Math.cos(a) * rr); if (big) add(new THREE.IcosahedronGeometry(0.06 * R), gold, Math.sin(a) * rr, y + 0.63 * R, Math.cos(a) * rr); add(new THREE.OctahedronGeometry((big ? 0.09 : 0.055) * R), M(big ? gem : 0xffffff, big ? e : 0x88aaff, 0.7), Math.sin(a) * rr * 1.05, y + 0.06 * R, Math.cos(a) * rr * 1.05); }
  };
  const horns = (r0, pts, col) => [-1, 1].forEach((d) => { g.add(hornMesh(pts.map(([x, y, z]) => [d * x * R, y * R, z * R]), r0 * R, col)); const b = add(new THREE.TorusGeometry(r0 * R * 0.98, r0 * R * 0.28, 6, 14), gold, d * pts[0][0] * R * 1.06, pts[0][1] * R * 1.03, pts[0][2] * R); b.lookAt(d * pts[1][0] * R, pts[1][1] * R, pts[1][2] * R); });
  switch (id) {
    case 'head_k_crown': crown(0xe23b4a, 0x901020); break;
    case 'head_m_crown': crown(0x9b5cff, 0x4a10b0); break;
    case 'head_r_crown': crown(0x2fe6d0, 0x10b0a0, 0.62, 0.78); break;
    case 'head_k_horns': horns(0.19, [[0.9, 0.3, 0], [1.3, 0.42, 0.05], [1.52, 0.82, 0.1], [1.42, 1.3, 0.16]], ivory); break;
    case 'head_m_bighorns': horns(0.24, [[0.55, 0.78, 0.1], [0.95, 1.3, 0.05], [1.0, 1.85, -0.1], [0.55, 2.25, 0]], M(0x5a4a5e)); break;
    case 'head_k_wings': [-1, 1].forEach((d) => { for (let i = 0; i < 5; i++) {
      const L = (1.15 - i * 0.16) * R, f = add(new THREE.ConeGeometry(0.15 * R, L, 5), M(i % 2 ? 0xe6eefc : 0xffffff, 0x88aaff, 0.12), d * (1.0 + i * 0.05) * R, (0.42 - i * 0.13) * R, (-0.06 - i * 0.05) * R);
      f.geometry.translate(0, L / 2, 0); f.scale.z = 0.35; f.rotation.set(-0.35, 0, -d * (0.35 + i * 0.27)); }
      add(new THREE.SphereGeometry(0.17 * R, 10, 8), gold, d * 0.98 * R, 0.3 * R, 0); }); break;
    case 'head_w_hat': case 'head_w_starhat': { // 모자는 원래 모델에 색을 입히고, 별을 모자 둘레에 붙임
      const n = id === 'head_w_starhat' ? 9 : 4, hh = top - 0.55 * R;
      for (let i = 0; i < n; i++) { const t = 0.16 + (i / n) * 0.62, a = i * 2.4 + 0.3, r = (1 - t) * R * 0.86; add(new THREE.OctahedronGeometry((id === 'head_w_starhat' ? 0.12 : 0.085) * R * (1.1 - t * 0.5)), M(0xffe07a, 0xffb000, 1), Math.sin(a) * r, 0.55 * R + t * hh, Math.cos(a) * r).scale.set(0.8, 1.25, 0.8); }
      if (id === 'head_w_starhat') { const o = add(new THREE.IcosahedronGeometry(0.17 * R), M(0xfff2b0, 0xffc000, 1.2), 0, top + 0.06 * R, 0); o.name = 'tip'; } break; }
    case 'head_w_halo': { const t = add(new THREE.TorusGeometry(0.62 * R, 0.07 * R, 8, 36), M(0xffe08a, 0xffb000, 1.3), 0, top + 0.28 * R, 0); t.rotation.x = Math.PI / 2 - 0.12; for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; add(new THREE.OctahedronGeometry(0.08 * R), M(0xffffff, 0xffe08a, 1.2), Math.sin(a) * 0.86 * R, top + 0.28 * R, Math.cos(a) * 0.86 * R); } break; }
    case 'head_m_flame': for (let i = 0; i < 9; i++) { const a = i / 8 * Math.PI * 2, mid = i === 8, r = mid ? 0 : 0.42 * R, L = (mid ? 1.35 : 0.75 + (i % 2) * 0.28) * R; const f = add(new THREE.ConeGeometry((mid ? 0.34 : 0.24) * R, L, 6), M(mid ? 0xffd040 : i % 2 ? 0xff7a1a : 0xf0402a, mid ? 0xffa000 : 0xff3000, 0.9), Math.sin(a) * r, ball(0.42) * 0 + 0.78 * R + L / 2 - 0.1 * R, Math.cos(a) * r); f.rotation.set(Math.cos(a) * r * 0.35 / R, 0, -Math.sin(a) * r * 0.35 / R); } break;
    case 'head_a_feather': [[0xe23b4a, 1.55, 0], [0xffa030, 1.2, 0.22], [0xffe07a, 0.9, 0.42]].forEach(([c, L, off]) => { const q = hornMesh([[0.62, 0.62 - off * 0.3, 0.35 - off * 0.4], [0.95, 1.0 - off * 0.2, 0.1 - off * 0.4], [1.12, 1.0 + L * 0.35, -0.3 - off * 0.3], [0.95 + off * 0.3, 0.9 + L * 0.6, -0.75]].map((p) => p.map((v) => v * R)), 0.17 * R, M(c)); g.add(q); }); add(new THREE.IcosahedronGeometry(0.14 * R), gold, 0.66 * R, 0.62 * R, 0.4 * R); break;
    case 'head_a_leaves': for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, r = ball(0.45) * 1.06; const l = add(new THREE.OctahedronGeometry(0.2 * R), M([0x6fbf3a, 0x9bdc5a, 0x3f9a3a][i % 3], 0x204a10, 0.25), Math.sin(a) * r, (0.47 + (i % 2) * 0.1) * R, Math.cos(a) * r); l.scale.set(0.55, 1.15, 0.35); l.rotation.set(0.3, a, i % 2 ? 0.7 : -0.7); if (i % 4 === 0) add(new THREE.SphereGeometry(0.1 * R, 8, 6), M(0xf0405a, 0x801020, 0.4), Math.sin(a + 0.2) * r * 1.06, 0.5 * R, Math.cos(a + 0.2) * r * 1.06); } break;
    case 'head_a_circlet': { const r = ball(0.42) * 1.07; add(new THREE.TorusGeometry(r, 0.07 * R, 8, 40), gold, 0, 0.42 * R, 0).rotation.x = Math.PI / 2; add(new THREE.OctahedronGeometry(0.2 * R), M(0x35e0a0, 0x10a070, 0.8), 0, 0.5 * R, r * 1.03).scale.set(0.8, 1.3, 0.5); [-1, 1].forEach((d) => { add(new THREE.OctahedronGeometry(0.1 * R), M(0xffffff, 0x88ffcc, 0.6), d * r * 0.42, 0.44 * R, r * 0.95); const w = add(new THREE.ConeGeometry(0.11 * R, 0.55 * R, 4), gold, d * r * 0.98, 0.66 * R, 0.1 * R); w.scale.z = 0.4; w.rotation.z = -d * 0.35; }); break; }
    case 'head_r_antenna': { add(new THREE.CylinderGeometry(0.045 * R, 0.09 * R, 0.8 * R, 8), M(0xc4ccd6, 0, 0, 0.6), 0, 1.35 * R, 0); add(new THREE.CylinderGeometry(0.22 * R, 0.3 * R, 0.16 * R, 10), M(0xe23b3b), 0, 0.98 * R, 0); add(new THREE.IcosahedronGeometry(0.2 * R, 1), M(0xff5a5a, 0xff1a1a, 1.4), 0, 1.86 * R, 0); [1.3, 1.52].forEach((y, i) => { add(new THREE.TorusGeometry((0.26 - i * 0.07) * R, 0.035 * R, 6, 20), M(0xffd0d0, 0xff5a5a, 0.9), 0, y * R, 0).rotation.x = Math.PI / 2; }); break; }
    case 'head_r_halo': [[1.42, 0.78, 0.28], [1.42, 0.62, -0.42]].forEach(([y, r, tilt]) => { const t = add(new THREE.TorusGeometry(r * R, 0.055 * R, 8, 40), M(0x5ff4ff, 0x2adfff, 1.4), 0, y * R, 0); t.rotation.set(Math.PI / 2 + tilt, tilt * 0.5, 0); }); add(new THREE.IcosahedronGeometry(0.13 * R), M(0xffffff, 0x5ff4ff, 1.4), 0, 1.42 * R, 0); break;
    default: return null;
  }
  return g;
}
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
    case 'head_k_crown': case 'head_m_crown': case 'head_r_crown': crown(0.02 * s); break;
    case 'head_r_antenna': { // 가운데 높은 안테나와 빛나는 공
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.025 * s, 0.04 * s, 0.6 * s, 6), M(0xb9c3ce)); rod.position.y = 0.3 * s; g.add(rod);
      const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.09 * s, 1), M(0xff5a5a, 0xff2020, 1.3)); ball.position.y = 0.64 * s; g.add(ball);
      [0.15, 0.32].forEach((y) => { const r = new THREE.Mesh(new THREE.TorusGeometry(0.07 * s, 0.015 * s, 6, 16), M(0x16a3a0)); r.rotation.x = Math.PI / 2; r.position.y = y * s; g.add(r); });
      break;
    }
    case 'head_r_halo': { // 머리 위를 도는 빛 고리 두 개
      [[0.3, 0.3, 0], [0.42, 0.24, 0.5]].forEach(([y, r, tilt]) => { const t = new THREE.Mesh(new THREE.TorusGeometry(r * s, 0.03 * s, 8, 36), M(0x5ff4ff, 0x2adfff, 1.3)); t.rotation.x = Math.PI / 2 + tilt; t.position.y = y * s; g.add(t); });
      break;
    }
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
    case 'head_ice': for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2; const h = (i % 2 ? 0.28 : 0.42) * s;
      const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.08 * s), M(0xd9f2ff, 0x3a8cff, 0.7)); c.scale.set(0.7, h / (0.08 * s) * 0.55, 0.7);
      c.position.set(Math.sin(a) * 0.3 * s, h * 0.35, Math.cos(a) * 0.3 * s); c.rotation.z = Math.sin(a) * 0.3; c.rotation.x = -Math.cos(a) * 0.3; g.add(c);
    } break;
    case 'head_a_circlet': { const t = new THREE.Mesh(new THREE.TorusGeometry(0.52 * s, 0.04 * s, 8, 40), gold); t.rotation.x = Math.PI / 2; t.position.y = -0.18 * s; g.add(t);
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.08 * s), M(0x5dcaa5, 0x0f6e56, 0.6)); gem.position.set(0, -0.18 * s, 0.53 * s); g.add(gem); break; }
    default: return null;
  }
  return g;
}

// 몬스터 변종 (도감): 몸 색과 머리 장식
const VARIANT = {
  fire: { c: 0xff9a7a, e: 0x7a1800, ei: 0.4, head: 'head_m_flame' },
  ice: { c: 0xa8d8ff, e: 0x0f3a70, ei: 0.35, head: 'head_ice' },
  gold: { c: 0xffd56a, e: 0x6a4200, ei: 0.45, head: 'head_m_crown', light: 0xffc94a },
  shadow: { c: 0x8a7fd0, e: 0x1a0f40, ei: 0.5, head: 'head_m_bighorns', light: 0x7f6be8 },
  poison: { c: 0xa6e08a, e: 0x1f5a10, ei: 0.45, head: 'head_a_leaves' },
};

// 망토: 모양마다 다른 큰 망토를 등 뒤 가슴뼈에 붙임
const CAPE_SHAPE = {
  cape_crimson: { c: 0xc63d3d, len: 1.0, top: 0.95, bot: 1.45, hem: 'round', flare: 0.35 },
  cape_royal: { c: 0x2f5fc4, len: 1.0, top: 1.0, bot: 1.55, hem: 'round', flare: 0.3, fur: true },
  cape_emerald: { c: 0x23996f, len: 0.95, top: 0.95, bot: 1.4, hem: 'leaf', flare: 0.3 },
  cape_violet: { c: 0x6b55d8, len: 1.0, top: 0.95, bot: 1.5, hem: 'star', flare: 0.35, stars: true },
  cape_shadow: { c: 0x2c2b36, len: 1.05, top: 0.9, bot: 1.55, hem: 'torn', flare: 0.45 },
  cape_gold: { c: 0xffc23a, e: 0x6a4200, ei: 0.35, len: 0.9, top: 1.0, bot: 2.3, hem: 'wing', flare: 0.25, glow: true },
};
function capeMesh(st, W, L, D) {
  const cols = 16, rows = 14, pos = [], idx = [];
  const hemAt = (u) => { // 0..1 줄어드는 비율
    const a = Math.abs(u);
    switch (st.hem) {
      case 'leaf': return 1 - 0.14 * Math.abs(Math.sin(u * Math.PI * 3.5));
      case 'star': return 1 - 0.16 * (1 - Math.abs(((u * 3 + 10) % 1) * 2 - 1));
      case 'torn': return 1 - 0.22 * (0.5 + 0.5 * Math.sin(u * 23.7) * Math.sin(u * 7.3 + 1));
      case 'wing': return 0.62 + 0.38 * a - 0.08 * Math.abs(Math.sin(u * Math.PI * 4));
      default: return 1 - 0.06 * u * u;
    }
  };
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const u = (i / cols) * 2 - 1, v = (j / rows) * hemAt(u);
    const w = W * (st.top + (st.bot - st.top) * Math.pow(v, 0.8)) / 2;
    const x = u * w, y = -v * L;
    const z = -D * 0.35 * (1 - u * u) - v * v * L * st.flare * 0.5 + (st.hem === 'wing' ? -Math.abs(u) * v * L * 0.25 : 0);
    pos.push(x, y, z);
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1, d = c + 1; idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: st.c, side: THREE.DoubleSide, roughness: 0.75, flatShading: true, emissive: st.e || 0, emissiveIntensity: st.ei || 0 }));
  m.castShadow = true; m.frustumCulled = false;
  const grp = new THREE.Group(); grp.add(m);
  // 안감: 조금 어둡게
  const inner = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: new THREE.Color(st.c).multiplyScalar(0.55), side: THREE.FrontSide, roughness: 0.8, flatShading: true }));
  inner.frustumCulled = false; grp.add(inner);
  if (st.fur) { // 흰 털 깃 + 검은 점
    const fur = new THREE.Mesh(new THREE.TorusGeometry(W * 0.36, W * 0.075, 8, 18, Math.PI), new THREE.MeshStandardMaterial({ color: 0xf6f3ec, roughness: 1, flatShading: true }));
    fur.rotation.set(-Math.PI / 2 - 0.25, 0, 0); fur.position.set(0, 0.02, -D * 0.12); grp.add(fur);
    for (let k = 0; k < 5; k++) { const a = (k + 0.5) / 5 * Math.PI; const dot = new THREE.Mesh(new THREE.SphereGeometry(W * 0.03, 6, 4), new THREE.MeshStandardMaterial({ color: 0x222222 })); dot.position.set(Math.cos(a) * W * 0.36, 0.02 + W * 0.06, -D * 0.12 - Math.sin(a) * W * 0.36 * 0.97); grp.add(dot); }
  }
  // 앞의 금 걸쇠 두 개
  [-1, 1].forEach((d) => { const cl = new THREE.Mesh(new THREE.SphereGeometry(W * 0.07, 8, 6), new THREE.MeshStandardMaterial({ color: 0xffc94a, metalness: 0.5, roughness: 0.3, emissive: 0x5a3a00, emissiveIntensity: 0.3 })); cl.position.set(d * W * 0.45, -0.01, D * 0.05); grp.add(cl); });
  if (st.stars) for (let k = 0; k < 7; k++) {
    const u = ((k * 0.37) % 1) * 1.6 - 0.8, v = 0.25 + ((k * 0.61) % 1) * 0.6;
    const w = W * (st.top + (st.bot - st.top) * v) / 2;
    const sm = new THREE.Mesh(new THREE.OctahedronGeometry(W * 0.06), new THREE.MeshStandardMaterial({ color: 0xfff2b0, emissive: 0xffc000, emissiveIntensity: 1 }));
    sm.position.set(u * w, -v * L, -D * 0.35 * (1 - u * u) - v * v * L * st.flare * 0.5 - 0.02); grp.add(sm);
  }
  if (st.glow) grp.userData.glowCape = true;
  return grp;
}

// 펫: 기본 도형으로 만든 3D 동물. 높이 1 기준, +Z가 앞
const PET = (() => {
  const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: o.r ?? 0.6, metalness: o.mt ?? 0, flatShading: true, emissive: o.e || 0, emissiveIntensity: o.ei || 0, transparent: !!o.op, opacity: o.op || 1 });
  const add = (g, geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = true; g.add(m); return m; };
  const eyes = (g, y, z, sp, r, col = 0x1b1b1f, white = true) => [-1, 1].forEach((d) => {
    if (white) add(g, new THREE.SphereGeometry(r * 1.45, 10, 8), M(0xffffff, { r: 0.3 }), d * sp, y, z - r * 0.3);
    add(g, new THREE.SphereGeometry(r, 10, 8), M(col, { r: 0.2 }), d * sp, y, z + r * 0.15);
    add(g, new THREE.SphereGeometry(r * 0.35, 6, 4), M(0xffffff, { e: 0xffffff, ei: 0.6 }), d * sp + r * 0.3, y + r * 0.35, z + r * 0.75);
  });
  const wing = (c, span, o = {}) => {
    const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(span, span * 0.55); sh.lineTo(span * 0.85, span * 0.05); sh.lineTo(span * 0.62, span * 0.22); sh.lineTo(span * 0.5, -span * 0.12); sh.lineTo(span * 0.3, span * 0.05); sh.lineTo(span * 0.2, -span * 0.2); sh.closePath();
    const m = new THREE.Mesh(new THREE.ShapeGeometry(sh), M(c, { ...o, r: 0.7 })); m.material.side = THREE.DoubleSide; m.castShadow = true; return m;
  };
  const dragon = (body, belly, wingC, horn, o = {}) => () => {
    const g = new THREE.Group(); const B = M(body, o.bm || {});
    add(g, new THREE.SphereGeometry(0.28, 12, 10), B, 0, 0.42, 0, 1, 1.05, 1.15);
    add(g, new THREE.SphereGeometry(0.2, 10, 8), M(belly), 0, 0.38, 0.14, 0.9, 1, 0.6);
    const head = new THREE.Group(); head.position.set(0, 0.8, 0.12); g.add(head);
    add(head, new THREE.SphereGeometry(0.22, 12, 10), B, 0, 0, 0, 1, 0.95, 1);
    add(head, new THREE.BoxGeometry(0.22, 0.14, 0.2), B, 0, -0.05, 0.2);
    [-1, 1].forEach((d) => { const h = add(head, new THREE.ConeGeometry(0.05, 0.22, 6), M(horn), d * 0.1, 0.2, -0.06); h.rotation.set(-0.5, 0, -d * 0.25); });
    eyes(head, 0.04, 0.17, 0.1, 0.045, o.eye || 0x1b1b1f);
    [-1, 1].forEach((d) => add(head, new THREE.SphereGeometry(0.018, 4, 3), M(0x333333), d * 0.05, -0.02, 0.31));
    [-1, 1].forEach((d) => { const w = wing(wingC, 0.62, o.wm || {}); w.position.set(d * 0.15, 0.55, -0.12); w.rotation.set(0.2, d > 0 ? -0.5 : Math.PI + 0.5, 0); g.add(w); g.userData['wing' + d] = w; });
    let prev = g, tz = -0.25, ty = 0.3, r = 0.13;
    for (let k = 0; k < 4; k++) { add(g, new THREE.SphereGeometry(r, 8, 6), B, 0, ty, tz); tz -= r * 1.3; ty -= 0.04 - k * 0.04; r *= 0.75; }
    const tip = add(g, new THREE.ConeGeometry(0.07, 0.18, 4), M(o.tip || horn, o.tipm || {}), 0, ty + 0.06, tz); tip.rotation.x = -1.2;
    [-1, 1].forEach((d) => { add(g, new THREE.CylinderGeometry(0.06, 0.05, 0.2, 6), B, d * 0.15, 0.12, 0.08); });
    for (let k = 0; k < 3; k++) add(g, new THREE.ConeGeometry(0.04, 0.1, 4), M(horn), 0, 0.68 - k * 0.12, -0.16 - k * 0.1);
    if (o.extra) o.extra(g, add, M);
    return g;
  };
  return {
    pet_slime: () => { const g = new THREE.Group();
      add(g, new THREE.SphereGeometry(0.42, 16, 12), M(0x5dcaa5, { op: 0.85, r: 0.2, e: 0x0f6e56, ei: 0.15 }), 0, 0.3, 0, 1.2, 0.78, 1.1);
      add(g, new THREE.SphereGeometry(0.1, 8, 6), M(0xe1f5ee, { op: 0.8 }), -0.18, 0.5, 0.18);
      add(g, new THREE.ConeGeometry(0.12, 0.25, 8), M(0x5dcaa5, { op: 0.85 }), 0, 0.68, 0);
      eyes(g, 0.36, 0.42, 0.14, 0.055); add(g, new THREE.TorusGeometry(0.06, 0.015, 6, 10, Math.PI), M(0x04342c), 0, 0.27, 0.45, 1, 1, 1).rotation.z = Math.PI;
      g.userData.ground = true; g.userData.squish = true; return g; },
    pet_owl: () => { const g = new THREE.Group();
      add(g, new THREE.SphereGeometry(0.34, 12, 10), M(0x8a5a1f), 0, 0.42, 0, 1, 1.15, 0.95);
      add(g, new THREE.SphereGeometry(0.24, 10, 8), M(0xf2d29a), 0, 0.36, 0.14, 1, 1.05, 0.6);
      [-1, 1].forEach((d) => { add(g, new THREE.CylinderGeometry(0.12, 0.12, 0.04, 14), M(0xfff4dc), d * 0.13, 0.62, 0.28).rotation.x = Math.PI / 2; add(g, new THREE.SphereGeometry(0.06, 10, 8), M(0x1b1b1f), d * 0.13, 0.62, 0.31); add(g, new THREE.SphereGeometry(0.02, 4, 3), M(0xffffff, { e: 0xffffff, ei: 0.6 }), d * 0.13 + 0.02, 0.645, 0.36);
        const t = add(g, new THREE.ConeGeometry(0.06, 0.2, 4), M(0x5a3610), d * 0.22, 0.86, 0); t.rotation.z = -d * 0.4;
        const w = add(g, new THREE.SphereGeometry(0.16, 8, 6), M(0x6e4514), d * 0.33, 0.42, -0.02, 0.45, 1.1, 0.9); g.userData['wing' + d] = w; });
      add(g, new THREE.ConeGeometry(0.05, 0.12, 4), M(0xef9f27), 0, 0.53, 0.33).rotation.x = Math.PI / 2 + 0.6;
      [-1, 1].forEach((d) => add(g, new THREE.ConeGeometry(0.04, 0.1, 4), M(0xef9f27), d * 0.1, 0.03, 0.12));
      g.userData.fly = true; return g; },
    pet_ghost: () => { const g = new THREE.Group(); const mat = M(0xf4f1ff, { op: 0.82, e: 0x9fa8ff, ei: 0.25, r: 0.4 });
      add(g, new THREE.SphereGeometry(0.3, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat, 0, 0.55, 0);
      add(g, new THREE.CylinderGeometry(0.3, 0.36, 0.38, 14, 1, true), mat, 0, 0.36, 0).material.side = THREE.DoubleSide;
      for (let k = 0; k < 7; k++) { const a = k / 7 * Math.PI * 2; add(g, new THREE.ConeGeometry(0.08, 0.18, 5), mat, Math.sin(a) * 0.3, 0.1, Math.cos(a) * 0.3).rotation.x = Math.PI; }
      [-1, 1].forEach((d) => { add(g, new THREE.SphereGeometry(0.05, 8, 6), M(0x1b1b1f), d * 0.1, 0.58, 0.26, 1, 1.4, 0.6); add(g, new THREE.SphereGeometry(0.08, 8, 6), mat, d * 0.34, 0.38, 0.05, 0.6, 1, 0.6); });
      add(g, new THREE.SphereGeometry(0.045, 8, 6), M(0x1b1b1f), 0, 0.46, 0.28, 1, 0.8, 0.5);
      g.userData.fly = true; return g; },
    pet_wolf: () => { const g = new THREE.Group(); const fur = M(0x8e8d88), dark = M(0x5f5e5a), light = M(0xe8e6df);
      add(g, new THREE.SphereGeometry(0.26, 12, 8), fur, 0, 0.38, -0.05, 0.9, 0.85, 1.35);
      add(g, new THREE.SphereGeometry(0.17, 8, 6), light, 0, 0.36, 0.2, 0.9, 0.85, 0.6);
      const head = new THREE.Group(); head.position.set(0, 0.7, 0.25); g.add(head);
      add(head, new THREE.SphereGeometry(0.2, 12, 10), fur, 0, 0, 0, 1, 0.95, 1);
      add(head, new THREE.ConeGeometry(0.11, 0.24, 6), light, 0, -0.06, 0.2).rotation.x = Math.PI / 2;
      add(head, new THREE.SphereGeometry(0.035, 6, 4), M(0x1b1b1f), 0, -0.04, 0.33);
      [-1, 1].forEach((d) => { const e = add(head, new THREE.ConeGeometry(0.07, 0.2, 4), dark, d * 0.11, 0.2, -0.03); e.rotation.z = -d * 0.25; });
      eyes(head, 0.05, 0.15, 0.08, 0.04, 0xe0a020);
      [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(([dx, dz]) => add(g, new THREE.CylinderGeometry(0.055, 0.05, 0.28, 6), fur, dx * 0.13, 0.14, dz * 0.17 - 0.03));
      const tail = add(g, new THREE.ConeGeometry(0.09, 0.42, 6), fur, 0, 0.55, -0.4); tail.rotation.x = -0.6; g.userData.tail = tail;
      g.userData.ground = true; return g; },
    pet_firedragon: dragon(0xd85a30, 0xfac775, 0xa83a1a, 0xf1efe8, { tip: 0xffb020, tipm: { e: 0xff5a00, ei: 1.2 }, extra: (g, add, M) => { const f = add(g, new THREE.ConeGeometry(0.09, 0.26, 6), M(0xffd04a, { e: 0xff7a00, ei: 1.4, op: 0.9 }), 0, 0.72, 0.52); f.rotation.x = Math.PI / 2; g.userData.flame = f; } }),
    pet_icedragon: dragon(0x378add, 0xe6f1fb, 0x8cc8ff, 0xe6f1fb, { wm: { op: 0.8, e: 0x3a8cff, ei: 0.3 }, tip: 0xbfe6ff, tipm: { e: 0x6fb4ff, ei: 1 }, extra: (g, add, M) => { for (let k = 0; k < 4; k++) add(g, new THREE.OctahedronGeometry(0.05), M(0xdff3ff, { e: 0x6fb4ff, ei: 0.8 }), (k % 2 ? 1 : -1) * 0.16, 0.5 + k * 0.05, -0.05 - k * 0.06).scale.set(0.6, 1.6, 0.6); } }),
    pet_stardragon: dragon(0x4b40b0, 0x9f97ff, 0x2b2580, 0xffd76a, { eye: 0x3a2a7a, wm: { e: 0x3b2fb0, ei: 0.4 }, tip: 0xfff2b0, tipm: { e: 0xffc000, ei: 1.3 }, extra: (g, add, M) => { for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; add(g, new THREE.OctahedronGeometry(0.035), M(0xfff2b0, { e: 0xffc000, ei: 1.3 }), Math.sin(a) * 0.5, 0.6 + Math.cos(a * 2) * 0.15, Math.cos(a) * 0.4); } } }),
    pet_golem: () => { const g = new THREE.Group(); const rock = M(0x8f8d86), dark = M(0x66645e), moss = M(0x6fae4a);
      add(g, new THREE.BoxGeometry(0.62, 0.48, 0.42), rock, 0, 0.5, 0).rotation.y = 0.05;
      add(g, new THREE.BoxGeometry(0.36, 0.3, 0.32), M(0xb4b2a9), 0, 0.9, 0.04);
      [-1, 1].forEach((d) => { add(g, new THREE.BoxGeometry(0.2, 0.46, 0.22), dark, d * 0.43, 0.4, 0.02).rotation.z = d * 0.1; add(g, new THREE.BoxGeometry(0.22, 0.24, 0.24), rock, d * 0.17, 0.12, 0); add(g, new THREE.BoxGeometry(0.08, 0.05, 0.02), M(0x7fffe0, { e: 0x2fffd0, ei: 1.4 }), d * 0.08, 0.93, 0.21); });
      add(g, new THREE.BoxGeometry(0.3, 0.08, 0.3), moss, 0.08, 1.07, 0.02); add(g, new THREE.BoxGeometry(0.2, 0.12, 0.05), moss, -0.15, 0.62, 0.21);
      add(g, new THREE.OctahedronGeometry(0.07), M(0x7fffe0, { e: 0x2fffd0, ei: 1.2 }), 0, 0.55, 0.22);
      g.userData.ground = true; return g; },
    pet_phoenix: () => { const g = new THREE.Group(); const red = M(0xe24b4a, { e: 0x801010, ei: 0.3 }), orange = M(0xef9f27, { e: 0xa04000, ei: 0.5 }), gold = M(0xfac775, { e: 0xffa000, ei: 0.8 });
      add(g, new THREE.SphereGeometry(0.24, 12, 10), red, 0, 0.45, 0, 0.95, 1, 1.25);
      add(g, new THREE.SphereGeometry(0.16, 10, 8), red, 0, 0.75, 0.16);
      add(g, new THREE.ConeGeometry(0.05, 0.14, 4), gold, 0, 0.72, 0.33).rotation.x = Math.PI / 2;
      eyes(g, 0.79, 0.27, 0.07, 0.03);
      for (let k = 0; k < 3; k++) { const c = add(g, new THREE.ConeGeometry(0.035, 0.22, 4), k === 1 ? gold : orange, (k - 1) * 0.06, 0.95, 0.1 - k * 0.04); c.rotation.x = -0.4 - k * 0.15; }
      for (let k = 0; k < 5; k++) { const c = add(g, new THREE.ConeGeometry(0.06, 0.6, 4), k % 2 ? gold : orange, (k - 2) * 0.08, 0.3, -0.45); c.rotation.set(-1.9, 0, (k - 2) * 0.18); }
      [-1, 1].forEach((d) => { const w = wing(0xef9f27, 0.7, { e: 0xff5a00, ei: 0.6 }); w.position.set(d * 0.15, 0.55, -0.05); w.rotation.set(0.1, d > 0 ? -0.4 : Math.PI + 0.4, 0); g.add(w); g.userData['wing' + d] = w; });
      g.userData.fly = true; g.userData.light = 0xff8a30; return g; },
  };
})();
const PET_SIZE = { pet_golem: 0.5, pet_wolf: 0.52, pet_slime: 0.44, pet_ghost: 0.48, pet_owl: 0.44, pet_phoenix: 0.52, pet_firedragon: 0.56, pet_icedragon: 0.56, pet_stardragon: 0.6 };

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
  const shape = SHAPES[look.shape] && P.handR ? SHAPES[look.shape] : null;
  const show = new Set(shape ? [] : P.tiers[tier]);
  const handR = byName[P.handR] && byName[P.handR].parent, handL = byName[P.handL] && byName[P.handL].parent;
  P.weapons.forEach((w) => { if (byName[w]) byName[w].visible = show.has(w); });
  const skin = SKIN[look.weapon]; const T = skin || TIER[tier];
  // 무기를 크게 (손잡이 기준으로 키움)
  Object.entries(P.scale || {}).forEach(([n, k]) => { if (byName[n]) byName[n].scale.multiplyScalar(k); });
  Object.entries(P.grip || {}).forEach(([n, r]) => { if (byName[n]) byName[n].rotation.set(...r); }); // 손에 쥔 각도 고치기
  let offNode = null; let mains = P.main.map((w) => byName[w]).filter((n) => n && n.visible);
  if (shape) { // 고른 무기 모양을 손에 쥐여 줌
    const W = Object.values(shape).some((x) => x.m) ? await loadWeapons() : null;
    mains = [];
    [['r', handR], ['l', handL]].forEach(([side, hand]) => {
      const pt = shape[side]; if (!pt || !hand) return;
      if (pt.own) { if (byName[pt.own]) { byName[pt.own].visible = true; } return; }
      let obj = null;
      if (pt.p && PROC[pt.p]) obj = PROC[pt.p]();
      else if (pt.m && W) { const src = W.scene.getObjectByName(pt.m); if (src) { obj = src.clone(true); obj.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.castShadow = true; o.frustumCulled = false; } }); } }
      if (!obj) return;
      const rot = pt.rot || (side === 'r' && P.rRot) || [0, 0, 0];
      obj.position.set(...(pt.pos || [0, 0, 0])); obj.rotation.set(...rot); obj.scale.setScalar(pt.s || 1);
      obj.userData.proc = !!pt.p; hand.add(obj); if (side === 'r') mains.push(obj); else { obj.name = pt.m || pt.p; offNode = obj; }
    });
  }
  mains.forEach((node) => {
    node.traverse((o) => {
      if (!o.isMesh) return;
      if (node.userData.proc) { if (o.userData.metal) mat(o).forEach((m) => { m.color.multiply(new THREE.Color(T.c)); if (T.e !== undefined) { m.emissive = new THREE.Color(T.e); m.emissiveIntensity = T.ei || 0.5; } }); }
      else tint(o, T.c, T.e, T.ei);
    });
    if (T.glow) { // 빛나는 테두리
      const meshes = []; node.traverse((o) => { if (o.isMesh && !o.userData.glow) meshes.push(o); });
      meshes.forEach((o) => {
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); const c = o.geometry.boundingSphere.center, sz = o.geometry.boundingBox.getSize(new THREE.Vector3()), pad = o.geometry.boundingSphere.radius * 0.055; const k = new THREE.Vector3(1 + pad / Math.max(sz.x, pad), 1 + pad / Math.max(sz.y, pad), 1 + pad / Math.max(sz.z, pad));
        const shell = new THREE.Mesh(o.geometry, new THREE.MeshBasicMaterial({ color: T.glow, transparent: true, opacity: Math.min(0.8, T.gi * 1.2), side: THREE.BackSide, toneMapped: false, depthWrite: false }));
        shell.userData.glow = true; shell.scale.copy(k); shell.position.set(c.x * (1 - k.x), c.y * (1 - k.y), c.z * (1 - k.z)); o.add(shell);
      });
    }
  });
  root.updateMatrixWorld(true);
  // 지팡이 끝 수정 구슬, 높은 단계는 빛을 냄
  if (!shape && P.orb && byName[P.orb] && byName[P.orb].visible) {
    const st = byName[P.orb]; st.geometry.computeBoundingBox(); const bb = st.geometry.boundingBox; const top = new THREE.Vector3((bb.min.x + bb.max.x) / 2, bb.max.y - (bb.max.y - bb.min.y) * 0.075, (bb.min.z + bb.max.z) / 2);
    const sz = (bb.max.y - bb.min.y) * 0.085;
    const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(sz, 1), new THREE.MeshStandardMaterial({ color: T.glow || 0x7fc8ff, emissive: T.glow || 0x3a8cff, emissiveIntensity: tier >= 2 || skin ? 1.2 : 0.6, roughness: 0.2 }));
    orb.position.copy(top); orb.castShadow = true; st.add(orb);
  }
  if (T.light) {
    const w = mains[0];
    if (w) { const L = new THREE.PointLight(T.glow, 3, 2.5); w.add(L); }
  }
  if (byName[P.cape]) {
    const c = CAPE_SHAPE[look.cape] ? null : CAPE[look.cape];
    byName[P.cape].visible = P.capeDefault || !!c;
    if (c) tint(byName[P.cape], c);
  }
  if (DYE_HUE[look.dye] && DYE_PARTS[look.cls]) root.traverse((o) => {
    const part = o.isMesh && (DYE_PARTS[look.cls].test(o.name) ? o.name : o.parent && DYE_PARTS[look.cls].test(o.parent.name || '') ? o.parent.name : null);
    if (part && !mat(o).some((m) => /^LP_Glow/.test(m.name))) dyeMesh(look.cls, o, look.dye);
    if (part && look.dye === 'dye_gold') mat(o).forEach((m) => { if (!/^LP_Glow/.test(m.name)) { m.metalness = 0.45; m.roughness = 0.38; } });
  });
  if (HAT[look.head] && byName.Mage_Hat) tint(byName.Mage_Hat, HAT[look.head]);
  // 애니메이션 자세
  const mixer = new THREE.AnimationMixer(root);
  const pick = (n) => gltf.animations.find((a) => a.name === n);
  const sh0 = shape && shape.r; const upNode = mains[0];
  const upOk = !!(upNode && !look.anim && (sh0 ? (sh0.up ?? (P.up && !/cannon|blaster|bow/.test(sh0.p || ''))) : P.up && !(P.noUp || []).includes(upNode.name)));
  const clip = pick(look.anim || (upOk ? 'Idle' : P.idle) || 'Idle') || pick(P.idle || 'Idle') || pick('Idle');
  const action = clip ? mixer.clipAction(clip) : null;
  if (action) { action.play(); mixer.update(look.t ?? 0.5); }
  root.updateMatrixWorld(true);
  if (upOk) { // 날이 바깥쪽 위를 보게 (손잡이는 손 안에 그대로)
    const act = upNode.quaternion.clone(), wq = upNode.getWorldQuaternion(new THREE.Quaternion());
    const now = new THREE.Vector3(0, 1, 0).applyQuaternion(wq), want = new THREE.Vector3(look.cls === 'monster' ? -0.62 : -0.42, 0.9, 0.12).normalize();
    const turn = new THREE.Quaternion().setFromUnitVectors(now, want), face = new THREE.Quaternion().multiplyQuaternions(turn, wq);
    // 넓은 면이 앞을 보게 손잡이 둘레로 돌림
    const z = new THREE.Vector3(0, 0, 1).applyQuaternion(face), flat = new THREE.Vector3(0, 0, 1).addScaledVector(want, -want.z).normalize();
    const ang = Math.atan2(new THREE.Vector3().crossVectors(z, flat).dot(want), z.dot(flat)); face.premultiply(new THREE.Quaternion().setFromAxisAngle(want, ang));
    const rest = upNode.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(face);
    upNode.quaternion.copy(rest); root.userData.hold = [{ node: upNode, rest, act }];
    // 왼손의 방패·책: 앞면이 보이게
    const left = shape ? (shape.l ? (shape.l.own ? byName[shape.l.own] : offNode) : null) : P.weapons.filter((w) => show.has(w) && !P.main.includes(w)).map((w) => byName[w])[0];
    if (left && !/dagger|axe|blaster|Knife/i.test(left.name + (shape && shape.l ? (shape.l.m || shape.l.p || '') : ''))) {
      const a2 = left.quaternion.clone(); const book = /book/i.test(left.name);
      const world = new THREE.Quaternion().setFromEuler(new THREE.Euler(book ? -0.15 : 0, /open/.test(left.name) ? Math.PI + 0.2 : book ? -0.25 : 0.35, book ? -0.12 : 0));
      const r2 = left.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world); left.quaternion.copy(r2); root.userData.hold.push({ node: left, rest: r2, act: a2 });
    }
    root.updateMatrixWorld(true);
  }
  // 몬스터 변종 색
  const VAR = VARIANT[look.variant];
  if (VAR) root.traverse((o) => { if (o.isMesh && !o.userData.glow) mat(o).forEach((m) => { m.color.multiply(new THREE.Color(VAR.c)); m.emissive = new THREE.Color(VAR.e); m.emissiveIntensity = VAR.ei; }); });
  if (VAR && VAR.light) { const L3 = new THREE.PointLight(VAR.light, 2.5, 4); L3.position.set(0, 1.5, 1); root.add(L3); }
  const headId = look.head || (VAR && VAR.head);
  // 머리 장식: 머리(+투구/모자) 꼭대기에 붙이기
  if (headId) {
    const hb = new THREE.Box3();
    [P.head, P.gear].forEach((n) => { if (n && byName[n]) hb.expandByObject(byName[n]); });
    const s = Math.max(0.2, hb.max.y - hb.min.y);
    const own = byName[P.head] && !VAR && look.cls in DYE_PARTS ? new THREE.Box3().expandByObject(byName[P.head]) : null; // 모자·뿔을 뺀 머리
    const gear = own && /knight|mech/.test(look.cls) && byName[P.gear] ? new THREE.Box3().expandByObject(byName[P.gear]) : own; // 투구를 쓴 캐릭터는 투구 크기
    const wearR = own ? Math.min(gear.max.x - gear.min.x, gear.max.z - gear.min.z) / 2 * (look.cls === 'monster' ? 1.14 : 1.04) : 0;
    const wearY = own ? own.max.y - wearR * (gear === own ? 1 : 0.94) : 0;
    const wear = own ? headWear(headId, wearR, hb.max.y - wearY - (look.cls === 'wizard' ? wearR * 0.55 : 0)) : null;
    const ex = wear || headExtras(headId, s * 0.75);
    const bone = byName.head || byName.Head;
    if (ex && bone) {
      if (wear) ex.position.set((own.min.x + own.max.x) / 2, wearY, (own.min.z + own.max.z) / 2); else ex.position.set((hb.min.x + hb.max.x) / 2, hb.max.y - s * 0.1, (hb.min.z + hb.max.z) / 2);
      root.add(ex); ex.updateMatrixWorld(true); bone.attach(ex);
      ex.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    }
  }
  // 몸 크기 (무기 빼고)
  const body = new THREE.Box3(); // 몸통 (모자·투구 빼고)
  (P.dye || []).filter((n) => !/Helmet|Hat/.test(n)).forEach((n) => { if (byName[n]) body.expandByObject(byName[n]); });
  if (P.head && byName[P.head]) { const hb2 = new THREE.Box3().expandByObject(byName[P.head]); body.max.y = Math.max(body.max.y, hb2.max.y); }
  if (body.isEmpty()) body.setFromObject(root);
  const H = Math.max(0.5, body.max.y - Math.min(0, body.min.y));
  const ticks = [];
  root.userData.H = H; root.userData.box = body.clone();
  if (root.userData.hold) { const hold = root.userData.hold; ticks.push((t, dt) => hold.forEach(({ node, rest, act }) => node.quaternion.slerp(root.userData.acting ? act : rest, dt ? Math.min(1, dt * 14) : 1))); }
  // 레벨 장식: Lv30 황금 어깨 갑옷, Lv50 빛의 날개
  const deco = (look.cls in DYE_PARTS) && !look.variant;
  if (deco && tier >= 2) ['l', 'r'].forEach((sd) => {
    const b = byName['upperarm' + sd] || byName['upperarm.' + sd]; if (!b) return;
    const p = b.getWorldPosition(new THREE.Vector3()), k = H * 0.085, d = p.x >= (body.min.x + body.max.x) / 2 ? 1 : -1, g = new THREE.Group();
    const gm = new THREE.MeshStandardMaterial({ color: 0xffc23a, metalness: 0.6, roughness: 0.3, flatShading: true, emissive: 0x6a4200, emissiveIntensity: tier >= 3 ? 0.6 : 0.3 });
    const cap = new THREE.Mesh(new THREE.SphereGeometry(k, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), gm); cap.scale.y = 0.85; g.add(cap);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(k, k * 0.14, 6, 18), gm); rim.rotation.x = Math.PI / 2; g.add(rim);
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(k * 0.34), new THREE.MeshStandardMaterial({ color: CLASS_FX[look.cls], emissive: CLASS_FX[look.cls], emissiveIntensity: 0.9, roughness: 0.2 })); gem.position.set(0, k * 0.55, k * 0.72); g.add(gem);
    if (tier >= 3) for (let i = 0; i < 3; i++) { const sp = new THREE.Mesh(new THREE.ConeGeometry(k * 0.22, k * (1.1 - i * 0.2), 5), gm); sp.position.set(k * (0.15 + i * 0.36), k * (0.95 - i * 0.28), -k * 0.1); sp.rotation.z = -(0.25 + i * 0.4); g.add(sp); }
    if (d < 0) g.scale.x = -1;
    g.position.set(p.x + d * k * 0.18, p.y + k * 0.05, p.z); g.rotation.z = -d * 0.35; root.add(g); g.updateMatrixWorld(true); b.attach(g);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  });
  if (deco && tier >= 3 && !look.crop) {
    const wc = new THREE.Color((skin && skin.glow) || CLASS_FX[look.cls]).lerp(new THREE.Color(0xffffff), 0.45);
    [-1, 1].forEach((d) => {
      const w = new THREE.Group(); w.userData.glow = true; w.position.set((body.min.x + body.max.x) / 2 + d * H * 0.05, H * 0.44, body.min.z - H * 0.03);
      for (let i = 0; i < 6; i++) {
        const L = H * (0.92 - i * 0.09), W2 = H * 0.075, s2 = new THREE.Shape(); s2.moveTo(0, 0); s2.quadraticCurveTo(W2 * 1.5, L * 0.45, 0, L); s2.quadraticCurveTo(-W2 * 1.1, L * 0.5, 0, 0);
        [[1, wc, 0.8], [0.72, new THREE.Color(0xffffff), 0.7]].forEach(([k2, c2, op], q) => { const f = new THREE.Mesh(new THREE.ShapeGeometry(s2, 8), new THREE.MeshBasicMaterial({ color: c2, transparent: true, opacity: op, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })); f.userData.glow = true; f.scale.set(k2 * 0.8 + 0.1, k2, 1); f.position.z = -i * H * 0.004 + q * H * 0.002; f.rotation.z = -d * (0.55 + i * 0.29); f.renderOrder = 1; w.add(f); });
      }
      root.add(w); ticks.push((t) => { w.rotation.y = d * (0.28 + Math.sin(t * 1.8) * 0.16); });
      w.rotation.y = d * 0.3;
    });
  }
  // 망토
  const CS = CAPE_SHAPE[look.cape];
  const chest = byName.chest || byName.spine;
  if (CS && chest) {
    if (byName[P.cape]) byName[P.cape].visible = false;
    const cw = new THREE.Vector3(); chest.getWorldPosition(cw);
    const hw = new THREE.Vector3(); (byName.head || chest).getWorldPosition(hw);
    const topY = Math.max(cw.y + H * 0.05, hw.y - H * 0.04); // 어깨 높이
    const W = (body.max.x - body.min.x) * 0.95, D = body.max.z - body.min.z;
    const L = topY * 0.93 * CS.len;
    const cape = capeMesh(CS, W, L, D);
    cape.position.set((body.min.x + body.max.x) / 2, topY, body.min.z + D * 0.12);
    root.add(cape); cape.updateMatrixWorld(true); chest.attach(cape);
    if (CS.glow) { const L2 = new THREE.PointLight(0xffc94a, 1.5, H * 1.2); L2.position.set(0, -L * 0.4, -D * 0.6); cape.add(L2); }
  }
  // 펫
  if (PET[look.pet] && !look.crop) {
    const pet = PET[look.pet](); const k = H * (PET_SIZE[look.pet] || 0.42);
    pet.scale.setScalar(k);
    const fly = !!pet.userData.fly;
    const baseY = fly ? H * 0.42 : 0;
    const side = upOk ? 1 : -1; pet.position.set(side > 0 ? body.max.x + k * 0.22 : body.min.x - k * 0.6, baseY, H * 0.26); pet.rotation.y = side > 0 ? -0.65 : 0.5;
    pet.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
    if (pet.userData.light) { const pl = new THREE.PointLight(pet.userData.light, 2, H); pl.position.set(0, 0.5, 0.3); pet.add(pl); }
    root.add(pet); root.userData.pet = true;
    ticks.push((t) => {
      if (fly) pet.position.y = baseY + Math.sin(t * 2.2) * H * 0.03;
      if (pet.userData.squish) { const q = 1 + Math.sin(t * 3) * 0.06; pet.scale.set(k * (2 - q), k * q, k * (2 - q)); }
      [-1, 1].forEach((d) => { const w = pet.userData['wing' + d]; if (w) w.rotation.z = Math.sin(t * 5) * 0.35 * d; });
      if (pet.userData.tail) pet.userData.tail.rotation.z = Math.sin(t * 6) * 0.3;
    });
    ticks.forEach((f) => f(0.6));
  }
  // 화려한 효과: 마법진·오라·반짝이 (내 캐릭터만, 얼굴 사진·적 몬스터는 빼고)
  if ((look.cls in PARTS) && !look.variant && !look.crop && look.fx !== false) addFx(root, ticks, H, tier, (skin && skin.glow) || CLASS_FX[look.cls] || 0x7fc8ff);
  if (FXI[look.fxi] && !look.crop && !look.variant) FXI[look.fxi](root, ticks, H);
  root.userData.tick = (t, dt) => ticks.slice().forEach((f) => f(t, dt));
  return { root, mixer, action, gltf };
}

// ── 화려한 효과 ────────────────────────────────────────────────
// 레벨 단계(tier 0~3)가 오를수록 더 화려하게: 0 마법진 / 1 +반짝이·오라 / 2 +두 겹 마법진 / 3 +빛기둥·금빛 반짝이
// 배경이 투명한 캔버스라 더하기 섞기 대신 보통 섞기 + 부드러운 그림(알파)으로 빛나 보이게 함
const CLASS_FX = { knight: 0x5ab4ff, wizard: 0xb07cff, archer: 0x5fe08a, monster: 0xff5a7a, mech: 0x5ff4ff };
const TEX = {};
function canvasTex(key, size, draw) {
  if (TEX[key]) return TEX[key];
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; TEX[key] = t; return t;
}
// 마법진: 두 원 + 룬 무늬 + 별 모양 (흰색으로 그리고 재질 색으로 물들임)
const ringTex = () => canvasTex('ring', 512, (g, n) => {
  const c = n / 2; g.translate(c, c); g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.shadowColor = '#fff'; g.shadowBlur = 14;
  const circle = (r, w) => { g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke(); };
  circle(c * 0.92, 7); circle(c * 0.8, 3); circle(c * 0.5, 4);
  g.lineWidth = 3; g.beginPath(); // 별 (6각)
  for (let i = 0; i <= 6; i++) { const a = (i * 2 * Math.PI) / 6 * 2 - Math.PI / 2; const x = Math.cos(a) * c * 0.8, y = Math.sin(a) * c * 0.8; i ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.stroke();
  for (let i = 0; i < 24; i++) { // 룬 (짧은 막대·점)
    const a = (i / 24) * Math.PI * 2; g.save(); g.rotate(a); g.translate(0, -c * 0.86);
    if (i % 3 === 0) { g.beginPath(); g.arc(0, 0, 6, 0, Math.PI * 2); g.fill(); } else { g.fillRect(-2, -9, 4, 18); g.fillRect(-7, -2, 14, 4); }
    g.restore();
  }
  const grd = g.createRadialGradient(0, 0, 0, 0, 0, c * 0.5); grd.addColorStop(0, 'rgba(255,255,255,0.35)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.shadowBlur = 0; g.fillStyle = grd; g.beginPath(); g.arc(0, 0, c * 0.5, 0, Math.PI * 2); g.fill();
});
// 부드러운 빛 점 (반짝이·오라)
const dotTex = () => canvasTex('dot', 128, (g, n) => {
  const c = n / 2; const grd = g.createRadialGradient(c, c, 0, c, c, c);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.25, 'rgba(255,255,255,0.8)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, n, n);
});
// 반짝이 별 (십자 빛)
const starTex = () => canvasTex('star', 128, (g, n) => {
  const c = n / 2; g.translate(c, c);
  const grd = g.createRadialGradient(0, 0, 0, 0, 0, c * 0.5); grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(-c, -c, n, n);
  g.fillStyle = '#fff'; [0, Math.PI / 2].forEach((a) => { g.save(); g.rotate(a); g.beginPath(); g.moveTo(0, -c * 0.95); g.quadraticCurveTo(c * 0.08, 0, 0, c * 0.95); g.quadraticCurveTo(-c * 0.08, 0, 0, -c * 0.95); g.fill(); g.restore(); });
});
// 빛기둥 (아래가 진하고 위로 갈수록 사라짐)
const beamTex = () => canvasTex('beam', 128, (g, n) => {
  const grd = g.createLinearGradient(0, n, 0, 0); grd.addColorStop(0, 'rgba(255,255,255,0.9)'); grd.addColorStop(0.35, 'rgba(255,255,255,0.35)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, n, n);
});
function fxMat(map, color, opacity, side = THREE.DoubleSide) {
  return new THREE.MeshBasicMaterial({ map, color, transparent: true, opacity, depthWrite: false, side, toneMapped: false });
}
// 상점 효과 아이템 (캐릭터 둘레를 도는 3D 효과)
const FXI = (() => {
  const begin = (root) => { const g = new THREE.Group(); g.userData.glow = true; root.add(g); return g; };
  const basic = (c, op) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: op, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const points = (g, n, color, size, map) => { const pos = new Float32Array(n * 3), geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); const p = new THREE.Points(geo, new THREE.PointsMaterial({ map, color, size, transparent: true, depthWrite: false, toneMapped: false })); p.frustumCulled = false; p.renderOrder = 4; g.add(p); return { pos, geo }; };
  const run = (ticks, f) => { ticks.push(f); f(1.3); };
  return {
    fx_sparkle(root, ticks, H) {
      const g = begin(root); const n = 26, A = points(g, n, 0xffe38a, H * 0.2, starTex()), B = points(g, n, 0xffffff, H * 0.1, starTex());
      run(ticks, (t) => { [A, B].forEach((q, k) => { for (let i = 0; i < n; i++) { const a = i * 2.4 + t * (0.5 + k * 0.3), y = ((i * 0.137 + k * 0.07 + t * 0.09) % 1); const r = H * (0.62 - Math.abs(y - 0.5) * 0.45); q.pos[i * 3] = Math.cos(a) * r; q.pos[i * 3 + 1] = y * H * 1.35; q.pos[i * 3 + 2] = Math.sin(a) * r; } q.geo.attributes.position.needsUpdate = true; }); });
    },
    fx_flame(root, ticks, H) {
      const g = begin(root), fl = []; const L = new THREE.PointLight(0xff6a20, 4, H * 2); L.position.set(0, H * 0.25, H * 0.35); g.add(L);
      for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, r = H * 0.54, k = 0.75 + ((i * 7) % 5) / 8, o = new THREE.Group(); o.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
        [[1, 0xff4a1a, 0.7], [0.72, 0xffa020, 0.85], [0.42, 0xffee9a, 0.95]].forEach(([s, c, op]) => { const geo = new THREE.ConeGeometry(H * 0.085 * s, H * 0.36 * s * k, 7); geo.translate(0, H * 0.18 * s * k, 0); const m = new THREE.Mesh(geo, basic(c, op)); m.userData.glow = true; m.renderOrder = s === 1 ? 2 : s > 0.5 ? 3 : 4; o.add(m); }); g.add(o); fl.push(o); }
      const E2 = points(g, 18, 0xffb040, H * 0.07, dotTex());
      run(ticks, (t) => { fl.forEach((o, i) => { o.scale.set(1, 0.8 + 0.28 * Math.sin(t * 9 + i * 1.7) + 0.12 * Math.sin(t * 17 + i), 1); o.rotation.z = Math.sin(t * 6 + i * 2) * 0.12; }); for (let i = 0; i < 18; i++) { const y = (i * 0.21 + t * 0.45) % 1, a = i * 2.1 + t * 0.6; E2.pos[i * 3] = Math.cos(a) * H * 0.5; E2.pos[i * 3 + 1] = y * H * 1.1; E2.pos[i * 3 + 2] = Math.sin(a) * H * 0.5; } E2.geo.attributes.position.needsUpdate = true; L.intensity = 4 + Math.sin(t * 11) * 0.8; });
    },
    fx_lightning(root, ticks, H) {
      const g = begin(root), N = 5, SEG = 9, bolts = []; const L = new THREE.PointLight(0x9fd0ff, 3, H * 2.2); L.position.set(0, H * 0.8, H * 0.4); g.add(L);
      for (let b = 0; b < N; b++) [[0.032, 0x6fb0ff, 0.6], [0.012, 0xffffff, 1]].forEach(([w, c, op]) => { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEG + 1) * 6), 3)); const idx = []; for (let i = 0; i < SEG; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); geo.setIndex(idx); const m = new THREE.Mesh(geo, basic(c, op)); m.frustumCulled = false; m.renderOrder = 4; m.userData.glow = true; g.add(m); bolts.push({ m, b, w: w * H }); });
      const rnd = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); }; let last = -1;
      run(ticks, (t) => { const st = Math.floor(t * 9); L.intensity = 2 + rnd(st) * 4; if (st === last) return; last = st;
        bolts.forEach(({ m, b, w }) => { const p = m.geometry.attributes.position; const a0 = Math.PI * (1.02 + 0.96 * ((b + 0.5) / N + (rnd(Math.floor(st / 3) + b) - 0.5) * 0.18)); // 얼굴을 가리지 않게 뒤쪽 반원에서만 m.visible = rnd(st * 3 + b) > 0.22;
          for (let i = 0; i <= SEG; i++) { const y = H * (1.3 - 1.28 * i / SEG), j = i && i < SEG ? 1 : 0.2, a = a0 + (rnd(st * 31 + b * 7 + i) - 0.5) * 0.55 * j, r = H * (0.6 + (rnd(st * 17 + b * 5 + i) - 0.5) * 0.16 * j), x = Math.cos(a) * r, z = Math.sin(a) * r, ww = w * (i === SEG ? 0.3 : 1); p.setXYZ(i * 2, x - ww, y, z); p.setXYZ(i * 2 + 1, x + ww, y, z); } p.needsUpdate = true; }); });
    },
    fx_frost(root, ticks, H) {
      const g = begin(root), ring = new THREE.Group(); g.add(ring);
      for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2, L = H * (0.16 + ((i * 5) % 4) * 0.05); const c = new THREE.Mesh(new THREE.ConeGeometry(H * 0.045, L, 5), new THREE.MeshStandardMaterial({ color: 0xc4ecff, emissive: 0x3a9cff, emissiveIntensity: 0.55, roughness: 0.12, flatShading: true, transparent: true, opacity: 0.88 })); c.userData.glow = true; c.position.set(Math.cos(a) * H * 0.56, L * 0.42, Math.sin(a) * H * 0.56); c.rotation.set(Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4); g.add(c); }
      for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2, c = new THREE.Mesh(new THREE.OctahedronGeometry(H * 0.055), new THREE.MeshStandardMaterial({ color: 0xe6f8ff, emissive: 0x5ab4ff, emissiveIntensity: 0.8, roughness: 0.1, flatShading: true })); c.userData.glow = true; c.scale.set(0.6, 1.5, 0.6); c.position.set(Math.cos(a) * H * 0.62, H * (0.6 + (i % 3) * 0.16), Math.sin(a) * H * 0.62); ring.add(c); }
      const S = points(g, 30, 0xffffff, H * 0.055, dotTex());
      run(ticks, (t) => { ring.rotation.y = t * 0.5; ring.children.forEach((c, i) => { c.rotation.y = t * 1.5 + i; }); for (let i = 0; i < 30; i++) { const y = 1 - ((i * 0.173 + t * 0.16) % 1), a = i * 2.4 + Math.sin(t + i) * 0.2, r = H * (0.25 + ((i * 0.31) % 1) * 0.45); S.pos[i * 3] = Math.cos(a) * r; S.pos[i * 3 + 1] = y * H * 1.4; S.pos[i * 3 + 2] = Math.sin(a) * r; } S.geo.attributes.position.needsUpdate = true; });
    },
    fx_aura(root, ticks, H) {
      const g = begin(root), back = new THREE.Group(); back.position.set(0, H * 0.72, -H * 0.42); g.add(back);
      const ray = (n, r0, r1, w, c, op) => { const q = new THREE.Group(); for (let i = 0; i < n; i++) { const s = new THREE.Shape(); s.moveTo(-w, r0); s.lineTo(0, r1 * (i % 2 ? 0.86 : 1)); s.lineTo(w, r0); const m = new THREE.Mesh(new THREE.ShapeGeometry(s), basic(c, op)); m.userData.glow = true; m.rotation.z = i / n * Math.PI * 2; q.add(m); } back.add(q); return q; };
      const A = ray(16, H * 0.5, H * 0.74, H * 0.035, 0xffd24a, 0.85), B = ray(16, H * 0.47, H * 0.62, H * 0.02, 0xffffff, 0.7);
      [[0.5, 0.014, 0xffc23a], [0.44, 0.007, 0xfff2b0]].forEach(([r, w, c]) => { const m = new THREE.Mesh(new THREE.TorusGeometry(H * r, H * w, 6, 64), basic(c, 0.95)); m.userData.glow = true; back.add(m); });
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(H * 1.5, H * 1.5), fxMat(dotTex(), new THREE.Color(0xffc94a), 0.4)); glow.userData.glow = true; glow.position.z = -H * 0.02; back.add(glow);
      const orb = points(g, 12, 0xffe38a, H * 0.16, starTex());
      run(ticks, (t) => { A.rotation.z = t * 0.25; B.rotation.z = -t * 0.35; back.scale.setScalar(1 + Math.sin(t * 2) * 0.025); for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 + t * 0.7; orb.pos[i * 3] = Math.cos(a) * H * 0.6; orb.pos[i * 3 + 1] = H * (0.5 + Math.sin(a * 2 + t) * 0.28); orb.pos[i * 3 + 2] = Math.sin(a) * H * 0.6; } orb.geo.attributes.position.needsUpdate = true; });
    },
  };
})();
function addFx(root, ticks, H, tier, color) {
  const col = new THREE.Color(color);
  const light = col.clone().lerp(new THREE.Color(0xffffff), 0.55);
  const fx = new THREE.Group(); fx.userData.glow = true; root.add(fx); // glow = 크기 재기(framing)에서 빼기
  // 마법진
  const R = H * 0.62;
  const RO = [0.8, 0.9, 0.95, 1][tier];
  const ring = new THREE.Mesh(new THREE.PlaneGeometry(R * 2, R * 2), fxMat(ringTex(), col.clone().multiplyScalar(1.15), RO));
  ring.rotation.x = -Math.PI / 2; ring.position.y = H * 0.004; ring.renderOrder = 1; fx.add(ring);
  const ringHi = new THREE.Mesh(new THREE.PlaneGeometry(R * 1.96, R * 1.96), fxMat(ringTex(), new THREE.Color(0xffffff), 0.55));
  ringHi.rotation.x = -Math.PI / 2; ringHi.position.y = H * 0.006; ringHi.renderOrder = 1; fx.add(ringHi);
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(R * 2.3, R * 2.3), fxMat(dotTex(), col, 0.35));
  pool.rotation.x = -Math.PI / 2; pool.position.y = H * 0.002; pool.renderOrder = 0; fx.add(pool);
  let ring2 = null;
  if (tier >= 2) {
    ring2 = new THREE.Mesh(new THREE.PlaneGeometry(R * 1.35, R * 1.35), fxMat(ringTex(), tier >= 3 ? new THREE.Color(0xffe08a) : light, 0.7));
    ring2.rotation.x = -Math.PI / 2; ring2.position.y = H * 0.008; ring2.renderOrder = 2; fx.add(ring2);
  }
  // 발밑 빛 (캐릭터 아래쪽을 물들임)
  const glowL = new THREE.PointLight(col, [1.2, 2, 2.8, 3.6][tier], H * 1.6); glowL.position.set(0, H * 0.12, H * 0.25); fx.add(glowL);
  // 오라 (등 뒤 은은한 빛)
  let aura = null;
  if (tier >= 1) {
    aura = new THREE.Mesh(new THREE.PlaneGeometry(H * 1.5, H * 1.75), fxMat(dotTex(), light, 0.22));
    aura.position.set(0, H * 0.62, -H * 0.3); aura.renderOrder = 0; fx.add(aura);
  }
  // 빛기둥
  let beam = null;
  if (tier >= 3) {
    beam = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.78, R * 0.9, H * 1.9, 32, 1, true), fxMat(beamTex(), new THREE.Color(0xffe08a), 0.2, THREE.BackSide)); // 뒤쪽 면만: 캐릭터를 가리지 않게
    beam.position.y = H * 0.95; beam.renderOrder = 3; fx.add(beam);
  }
  // 반짝이: 몸 둘레에서 천천히 떠오름
  const N = [6, 14, 22, 34][tier];
  const pos = new Float32Array(N * 3); const seed = [];
  for (let i = 0; i < N; i++) seed.push({ a: Math.random() * Math.PI * 2, r: R * (0.55 + Math.random() * 0.45), y: Math.random(), v: 0.12 + Math.random() * 0.18 });
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pm = new THREE.PointsMaterial({ map: starTex(), color: tier >= 3 ? 0xfff0b0 : light, size: H * [0.12, 0.13, 0.15, 0.17][tier], transparent: true, depthWrite: false, opacity: 0.95, toneMapped: false });
  const sparks = new THREE.Points(geo, pm); sparks.frustumCulled = false; sparks.renderOrder = 4; fx.add(sparks);
  const place = (t) => {
    seed.forEach((p, i) => {
      const y = (p.y + t * p.v) % 1; const a = p.a + t * 0.4;
      pos[i * 3] = Math.cos(a) * p.r; pos[i * 3 + 1] = y * H * 1.35; pos[i * 3 + 2] = Math.sin(a) * p.r;
    });
    geo.attributes.position.needsUpdate = true;
  };
  ticks.push((t) => {
    ring.rotation.z = ringHi.rotation.z = t * 0.35; if (ring2) ring2.rotation.z = -t * 0.6;
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.4);
    ring.material.opacity = RO * (0.8 + 0.2 * pulse); ringHi.material.opacity = 0.35 + 0.3 * pulse;
    if (aura) { aura.material.opacity = 0.16 + 0.1 * pulse; aura.lookAt(aura.position.x, aura.position.y, 100); }
    if (beam) { beam.rotation.y = t * 0.5; beam.material.opacity = 0.16 + 0.08 * pulse; }
    glowL.intensity = [1.2, 2, 2.8, 3.6][tier] * (0.85 + 0.15 * pulse);
    place(t);
  });
  place(1.3);
  // 환호할 때 빛 터뜨리기
  root.userData.burst = () => {
    const M = 40; const bp = new Float32Array(M * 3); const vel = [];
    for (let i = 0; i < M; i++) { const a = Math.random() * Math.PI * 2, up = 0.6 + Math.random() * 0.8, sp = 0.5 + Math.random() * 0.7; vel.push([Math.cos(a) * sp, up * 1.4, Math.sin(a) * sp]); bp[i * 3 + 1] = H * 0.6; }
    const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(bp, 3));
    const bm = new THREE.PointsMaterial({ map: starTex(), color: 0xfff3c0, size: H * 0.13, transparent: true, depthWrite: false, toneMapped: false });
    const b = new THREE.Points(bg, bm); b.frustumCulled = false; b.renderOrder = 5; fx.add(b);
    const wave = new THREE.Mesh(new THREE.PlaneGeometry(R * 2, R * 2), fxMat(ringTex(), new THREE.Color(0xfff3c0), 0.9));
    wave.rotation.x = -Math.PI / 2; wave.position.y = H * 0.01; fx.add(wave);
    let life = 0;
    const f = (t, dt) => {
      life += dt || 0.016; const k = life / 1.4;
      for (let i = 0; i < M; i++) { bp[i * 3] += vel[i][0] * H * (dt || 0.016); bp[i * 3 + 1] += (vel[i][1] - life * 1.6) * H * (dt || 0.016); bp[i * 3 + 2] += vel[i][2] * H * (dt || 0.016); }
      bg.attributes.position.needsUpdate = true; bm.opacity = Math.max(0, 1 - k);
      wave.scale.setScalar(1 + k * 1.2); wave.material.opacity = Math.max(0, 0.9 * (1 - k));
      if (k >= 1) { fx.remove(b); fx.remove(wave); bg.dispose(); bm.dispose(); wave.geometry.dispose(); wave.material.dispose(); const j = ticks.indexOf(f); if (j >= 0) ticks.splice(j, 1); }
    };
    ticks.push(f);
  };
}
// 반사광 환경 (갑옷·무기가 반짝이게) — 렌더러마다 한 번만 만듦
const ENV = new WeakMap();
function envFor(r) {
  if (!ENV.has(r)) { const pm = new THREE.PMREMGenerator(r); ENV.set(r, pm.fromScene(new RoomEnvironment(), 0.04).texture); pm.dispose(); }
  return ENV.get(r);
}

function stage(w, h) {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a2a50, 0.85));
  const key = new THREE.DirectionalLight(0xfff3e0, 2.35); key.position.set(2.5, 5, 4); key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 4; key.shadow.camera.left = key.shadow.camera.bottom = -2; key.shadow.camera.right = key.shadow.camera.top = 2; scene.add(key);
  const rim = new THREE.DirectionalLight(0x8fb8ff, 3); rim.position.set(-3, 3, -4); scene.add(rim);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(1.2, 40), new THREE.ShadowMaterial({ opacity: 0.35 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const cam = new THREE.PerspectiveCamera(30, w / h, 0.1, 50);
  return { scene, cam };
}
// 보이는 부품만으로 크기 재기 (숨긴 무기는 빼고)
function visibleBox(root) {
  const box = new THREE.Box3(); root.updateMatrixWorld(true);
  const walk = (o) => {
    if (!o.visible || o.userData.glow) return;
    if (o.isMesh) { const g = o.geometry; if (!g.boundingBox) g.computeBoundingBox(); box.union(g.boundingBox.clone().applyMatrix4(o.matrixWorld)); }
    o.children.forEach(walk);
  };
  walk(root);
  return box.isEmpty() ? new THREE.Box3().setFromObject(root) : box;
}
function frame(cam, root, crop) {
  const box = visibleBox(root); const H = root.userData.H;
  if (H) {
    if (crop) { const cy = H * 0.8; cam.position.set(0, cy + H * 0.02, H * 1.8); cam.lookAt(0, cy, 0); return; }
    const tanV = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)), base = H * 2.95;
    const halfW = Math.max(Math.abs(box.min.x), Math.abs(box.max.x)) * 1.04, depth = Math.max(Math.abs(box.min.z), Math.abs(box.max.z)) * 0.6;
    const need = Math.max(halfW / (tanV * cam.aspect) + depth, (box.max.y * 1.03) / (1.72 * tanV)); // 머리 장식·무기 끝이 들어올 만큼만 조금 물러남
    const d = Math.min(Math.max(base, need), base * (root.userData.pet ? 1.24 : 1.16)); const ty = 0.76 * d * tanV;
    cam.position.set(0, ty + H * 0.1, d); cam.lookAt(0, ty, 0); return;
  }
  const h = box.max.y - box.min.y;
  if (crop) { // 얼굴·어깨
    const cy = box.min.y + h * 0.72; cam.position.set(0, cy + h * 0.02, h * 1.35); cam.lookAt(0, cy, 0);
  } else { // 발끝이 아래쪽 90% 근처에 오도록. 무기가 옆으로 길면 가로도 화면 안에 들어오게
    const halfW = Math.max(Math.abs(box.min.x), Math.abs(box.max.x)) * 1.08;
    const tanH = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.aspect;
    const depth = Math.max(Math.abs(box.min.z), Math.abs(box.max.z));
    const d = Math.max(h * 2.55, halfW / tanH + depth);
    const tanV = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const ty = box.min.y + 0.78 * d * tanV; // 발끝이 늘 화면 같은 높이(바닥 그림 위)에 오게
    cam.position.set(0, ty + h * 0.1, d); cam.lookAt(0, ty, 0);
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
    scene.environment = envFor(snapR); scene.environmentIntensity = 0.42;
    const fighter = look.cls in FIGHTERS;
    const c = fighter ? await fighterPose(look) : await build(look);
    c.root.rotation.y = look.ry ?? (look.crop ? 0.3 : 0.45);
    scene.add(c.root); if (fighter) frameFighter(cam, c.root); else frame(cam, c.root, look.crop);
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
  cv.addEventListener('pointerdown', (e) => { live.drag = { x: e.clientX, y: e.clientY, r: live.rot, at: performance.now() }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', (e) => { if (live.drag) live.rot = live.drag.r + (e.clientX - live.drag.x) * 0.012; });
  // 짧게 톡 누르면(거의 안 움직이고 0.35초 안에 뗌) 'av3tap' 알림 → 화면 쪽에서 보여 줄 동작을 고름
  cv.addEventListener('pointerup', (e) => {
    const d = live.drag; live.drag = null;
    if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 10 && performance.now() - d.at < 350) cv.dispatchEvent(new CustomEvent('av3tap'));
  });
  cv.addEventListener('pointercancel', () => { live.drag = null; });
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
    if (!live.scene) { const st = stage(w, h); live.scene = st.scene; live.cam = st.cam; live.scene.environment = envFor(live.r); live.scene.environmentIntensity = 0.42; }
    if (live.c) { live.scene.remove(live.c.root); dispose(live.c.root); }
    live.c = c; live.scene.add(c.root); frame(live.cam, c.root, false);
    live.cam.aspect = w / h; live.cam.updateProjectionMatrix();
  }
  if (!live.raf) loop();
}
// 동작 한 번 보여 주고 가만히로 돌아감 (누를 때마다 처음부터). 그 동작이 없으면 false
export function liveAction(name, { burst = true } = {}) {
  const c = live.c; if (!c) return false;
  const clip = c.gltf.animations.find((a) => a.name === name); if (!clip) return false;
  const a = c.mixer.clipAction(clip); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true;
  const cur = c.cur || c.action;
  a.reset(); a.setEffectiveWeight(1); a.play();
  if (cur && cur !== a) cur.crossFadeTo(a, 0.15, false);
  c.cur = a; c.root.userData.acting = true;
  if (burst && c.root.userData.burst) c.root.userData.burst();
  clearTimeout(c.back);
  c.back = setTimeout(() => {
    if (live.c !== c || c.cur !== a || !c.action) return;
    c.root.userData.acting = false; c.action.reset().play(); a.crossFadeTo(c.action, 0.3, false); c.cur = c.action;
  }, Math.max(300, clip.duration * 1000 - 250));
  if (!live.raf && live.canvas && live.canvas.isConnected) { live.last = 0; loop(); }
  return true;
}
export function liveCheer() { liveAction('Cheer'); }
function loop() {
  live.raf = requestAnimationFrame(loop);
  if (!live.canvas.isConnected || document.visibilityState !== 'visible') { cancelAnimationFrame(live.raf); live.raf = 0; return; }
  const now = performance.now(); const dt = live.last ? Math.min(0.05, (now - live.last) / 1000) : 0; live.last = now;
  if (live.c) { live.c.mixer.update(dt); live.c.root.rotation.y = live.rot; if (live.c.root.userData.tick) live.c.root.userData.tick(now / 1000, dt); }
  live.r.render(live.scene, live.cam);
}
export function liveWake() { if (live.canvas && live.canvas.isConnected && !live.raf) { live.last = 0; loop(); } }

// ── 움직이는 적 (Blender로 만든 로우폴리 모델): 가만히(반복) · 맞기(한 번 뒤 가만히) · 잡히기(한 번, 쓰러진 채) ──
// 원본: blender/monsters_lp.blend (씬 MinionLP·RogueLP·MageLP, 같은 뼈대와 동작 Idle / Hit / Death)
// top·s = 변종 머리 장식(왕관·불꽃 등)을 붙일 높이와 크기
const FIGHTERS = { enemy_minion: { f: 'minion_lp', top: 1.41, s: 0.6 }, enemy_rogue: { f: 'rogue_lp', top: 1.5, s: 0.62 }, enemy_mage: { f: 'mage_lp', top: 1.92, s: 0.42 } };
export function hasFighter(cls) { return cls in FIGHTERS; }
const fg = { canvas: null, r: null, scene: null, cam: null, c: null, key: '', state: '', raf: 0, last: 0 };
export function fighterCanvas() {
  if (!fg.canvas) { fg.canvas = document.createElement('canvas'); fg.canvas.className = 'gm-fighter'; }
  return fg.canvas;
}
async function buildFighter(look) {
  const F = FIGHTERS[look.cls]; const gltf = await load(F.f);
  const root = SkeletonUtils.clone(gltf.scene);
  const byName = {};
  root.traverse((o) => {
    if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; o.material = mat(o).map((m) => m.clone()); if (o.material.length === 1) o.material = o.material[0]; }
    if (o.name) byName[o.name] = o;
  });
  const VAR = VARIANT[look.variant];
  if (VAR) {
    root.traverse((o) => { if (o.isMesh) mat(o).forEach((m) => {
      if (m.name === 'LP_Eye') { m.emissive = new THREE.Color(VAR.c); return; } // 눈은 변종 색으로 계속 빛나게
      m.color.multiply(new THREE.Color(VAR.c)); m.emissive = new THREE.Color(VAR.e); m.emissiveIntensity = VAR.ei;
    }); });
    if (VAR.light) { const L = new THREE.PointLight(VAR.light, 2.5, 4); L.position.set(0, 1.5, 1); root.add(L); }
    const head = byName.head;
    const ex = VAR.head && head && headExtras(VAR.head, F.s);
    if (ex) { ex.position.set(0, F.top, 0); root.add(ex); root.updateMatrixWorld(true); head.attach(ex); ex.traverse((o) => { if (o.isMesh) o.castShadow = true; }); }
  }
  const mixer = new THREE.AnimationMixer(root);
  const clip = (n) => gltf.animations.find((a) => a.name === n);
  const acts = {};
  ['Idle', 'Hit', 'Death', 'Attack'].forEach((n) => { const c = clip(n); if (c) acts[n] = mixer.clipAction(c); });
  [acts.Hit, acts.Attack].forEach((a) => { if (a) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } });
  if (acts.Death) { acts.Death.setLoop(THREE.LoopOnce, 1); acts.Death.clampWhenFinished = true; }
  if (acts.Idle) { acts.Idle.play(); mixer.update(0); }
  mixer.addEventListener('finished', (e) => { if (fg.c && fg.c.mixer === mixer && ((e.action === acts.Hit && fg.state === 'hit') || (e.action === acts.Attack && fg.state === 'attack'))) fighterPlay('idle', true); });
  root.rotation.y = look.ry ?? -0.55;
  return { root, mixer, acts };
}
// frame()과 같지만 1.2배 뒤에서 찍음: 주인공 사진(큰 무기까지 넣어 찍음)과 크기를 맞춤
function frameFighter(cam, root) {
  const box = visibleBox(root); const hh = box.max.y - box.min.y; const tanV = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
  const d = hh * 2.55 * 1.2; const ty = box.min.y + 0.78 * d * tanV; cam.position.set(0, ty + hh * 0.1, d); cam.lookAt(0, ty, 0);
}
// 사진 한 장용 자세: 예전 KayKit 동작 이름을 새 동작으로 (Idle_Combat→Idle, Hit_A→Hit, Death_A→Death, 그 밖의 공격→Attack)
const FIGHT_ANIM = { Idle_Combat: 'Idle', Idle: 'Idle', Hit_A: 'Hit', Death_A: 'Death' };
async function fighterPose(look) {
  const c = await buildFighter(look);
  const name = FIGHT_ANIM[look.anim] || (look.anim ? 'Attack' : 'Idle');
  const a = c.acts[name] || c.acts.Idle;
  Object.values(c.acts).forEach((x) => x.stop());
  if (a) { a.reset(); a.play(); c.mixer.update(name === 'Attack' ? 0.42 : name === 'Death' ? 1.8 : look.t ?? 0.3); }
  c.root.updateMatrixWorld(true);
  return c;
}
// look = { cls, variant, ry }. 같은 모습이면 캔버스와 모델을 그대로 씀
export async function fighterShow(look, w, h) {
  const cv = fighterCanvas();
  if (!fg.r) fg.r = mkRenderer(cv);
  fg.r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); fg.r.setSize(w, h, false);
  cv.style.width = w + 'px'; cv.style.height = h + 'px';
  const key = JSON.stringify(look);
  if (key !== fg.key) {
    fg.key = key;
    const c = await buildFighter(look);
    if (key !== fg.key) { dispose(c.root); return; }
    if (!fg.scene) { const st = stage(w, h); fg.scene = st.scene; fg.cam = st.cam; fg.scene.environment = envFor(fg.r); fg.scene.environmentIntensity = 0.42; }
    if (fg.c) { fg.scene.remove(fg.c.root); dispose(fg.c.root); }
    fg.c = c; fg.state = 'idle'; fg.scene.add(c.root);
    fg.cam.aspect = w / h; fg.cam.updateProjectionMatrix(); frameFighter(fg.cam, c.root);
  }
  if (!fg.raf) { fg.last = 0; fgLoop(); }
}
// 'idle'은 맞기·반격 동작을 끊지 않음(끝나면 저절로 가만히로) · 'hit'·'attack'은 매번 처음부터 · 'death'는 무엇보다 먼저
export function fighterPlay(state, force) {
  const c = fg.c; if (!c) return;
  const A = c.acts; const pick = (st) => ({ idle: A.Idle, hit: A.Hit, death: A.Death, attack: A.Attack }[st]);
  const to = pick(state); if (!to) return;
  if (state === 'idle' && !force && (fg.state === 'hit' || fg.state === 'attack')) return;
  if (fg.state === 'death' && state === 'attack') return;
  if (state === fg.state && state !== 'hit' && state !== 'attack') return;
  const from = pick(fg.state);
  fg.state = state;
  to.reset(); to.play();
  if (from && from !== to) from.crossFadeTo(to, state === 'death' ? 0.08 : 0.12, false);
  else if (from === to) to.setEffectiveWeight(1);
  if (!fg.raf && fg.canvas && fg.canvas.isConnected) { fg.last = 0; fgLoop(); }
}
function fgLoop() {
  fg.raf = requestAnimationFrame(fgLoop);
  if (!fg.canvas.isConnected || document.visibilityState !== 'visible') { cancelAnimationFrame(fg.raf); fg.raf = 0; return; }
  const now = performance.now(); const dt = fg.last ? Math.min(0.05, (now - fg.last) / 1000) : 0; fg.last = now;
  if (fg.c) fg.c.mixer.update(dt);
  fg.r.render(fg.scene, fg.cam);
}
export function supported() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; }
}
