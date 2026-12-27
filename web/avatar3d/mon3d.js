// 몬스터 사냥의 몬스터 (드래곤 · 바위 골렘 · 마왕) — 도감 크게 보기와 전투가 함께 씀
// 모양은 블렌더로 만든 mon_*.glb (scripts/build_monsters3d.py), 색·속성 장식·움직임은 여기서 입힘
// monster(look, tex, gltf) → { root, size, len, pose(state, u, T, rage) }
//   state: enter(등장) · idle · hit · attack · death,  u = 그 동작을 시작한 뒤 지난 초,  T = 전체 시간, rage 0~1 = 분노
import * as THREE from 'three';

export const MON = { enemy_minion: 'dragon', enemy_rogue: 'golem', enemy_mage: 'demon' };
// 재질 A 몸 · B 어두운 부분 · C 밝은 부분(배·뿔·뼈) · M 날개막·망토 · G 빛 순서
const PAL = {
  dragon: { normal: ['#1f9c8a', '#0d4f55', '#ffe6b0', '#ff8a3a', '#ffd23a'], fire: ['#d8322a', '#6a1016', '#ffc766', '#ff7a1a', '#ffb52a'], ice: ['#4aa8f0', '#1f4fa8', '#eafaff', '#9be4ff', '#8ff4ff'], shadow: ['#4b3a86', '#1c1438', '#b7a4f0', '#7a3fd0', '#d07bff'], poison: ['#62b032', '#25501f', '#e6f59a', '#a34fd0', '#c8ff3a'], gold: ['#f5b82e', '#a05c10', '#fff3c0', '#ffe27a', '#fff6b8'] },
  golem: { normal: ['#8a93a6', '#464e63', '#c3cbd9', '#5f9a4a', '#4ff0d0'], fire: ['#5a4646', '#2a1c20', '#8a6a60', '#e0451a', '#ff8a1a'], ice: ['#7fc0ee', '#3a72b8', '#e4f7ff', '#b8ecff', '#9ff8ff'], shadow: ['#4a4270', '#211b3c', '#7f74b4', '#5a35a8', '#c56bff'], poison: ['#6f8a48', '#33451f', '#b4c97a', '#9a45c8', '#b8ff3a'], gold: ['#eeb030', '#8f5210', '#ffe08a', '#fff0b0', '#fff4a8'] },
  demon: { normal: ['#3a3f7a', '#1a1c40', '#e9dcc0', '#b0264a', '#ff4f8a'], fire: ['#8a1f22', '#3a0c12', '#ffce7a', '#e8541a', '#ffa02a'], ice: ['#2f6fc0', '#163a78', '#effbff', '#7fd8ff', '#8ff6ff'], shadow: ['#2b2150', '#100b24', '#a897e0', '#5b2fa0', '#cf74ff'], poison: ['#35602c', '#152c16', '#e2f0a0', '#7d35a8', '#baff36'], gold: ['#d99a1e', '#7a430c', '#fff2c0', '#fff0a0', '#fff3a0'] },
};
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;
const ss = (a, b, t) => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };
const env = (t, a, b, c, d) => ss(a, b, t) * (1 - ss(c, d, t)); // a~b에 차오르고 c~d에 빠짐
const rnd = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/* ── 뼈대와 속성 장식: 마디(joint)마다 조각을 모았다가 한 덩어리로 합침 (그리는 횟수를 줄이려고) ── */
class Rig {
  constructor(metal) {
    this.root = new THREE.Group(); this.J = {}; this.rest = {}; this.parts = {};
    this.body = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: metal ? 0.32 : 0.62, metalness: metal ? 0.55 : 0.08, side: THREE.DoubleSide, emissive: 0xffffff, emissiveIntensity: 0 });
    this.glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide });
  }
  joint(name, parent, x, y, z) {
    const g = new THREE.Group(); g.position.set(x, y, z); (parent ? this.J[parent] : this.root).add(g);
    this.J[name] = g; this.rest[name] = g.position.clone(); this.parts[name] = { body: [], glow: [] }; return g;
  }
  // 조각 하나: 위치 p, 회전 r, 크기 s, 색 c (g = 빛나는 부분), c2가 있으면 아래에서 위로 색이 바뀜
  add(j, geo, c, { p = [0, 0, 0], r = [0, 0, 0], s = 1, glow = false, c2 = null, shade = 0.16 } = {}) {
    const m = new THREE.Matrix4().compose(V3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), Array.isArray(s) ? V3(...s) : V3(s, s, s));
    const q = geo.index ? geo.toNonIndexed() : geo.clone(); q.computeBoundingBox(); const y0 = q.boundingBox.min.y, yh = Math.max(1e-6, q.boundingBox.max.y - y0);
    const P = q.attributes.position, n = P.count, col = new Float32Array(n * 3), A = new THREE.Color(c), B = c2 ? new THREE.Color(c2) : null, k = new THREE.Color();
    for (let i = 0; i < n; i += 3) {
      const h = ((P.getY(i) + P.getY(i + 1) + P.getY(i + 2)) / 3 - y0) / yh; k.copy(A); if (B) k.lerp(B, h);
      const v = glow ? 1 : 1 - shade + shade * 2 * rnd(i * 0.37 + n) * 0.6 + (B ? 0 : (h - 0.5) * shade); // 면마다 밝기를 조금씩 다르게
      for (let t = 0; t < 3; t++) { col[(i + t) * 3] = k.r * v; col[(i + t) * 3 + 1] = k.g * v; col[(i + t) * 3 + 2] = k.b * v; }
    }
    q.applyMatrix4(m); q.setAttribute('color', new THREE.BufferAttribute(col, 3)); this.parts[j][glow ? 'glow' : 'body'].push(q);
  }
  bake() {
    for (const j in this.parts) for (const kind of ['body', 'glow']) {
      const L = this.parts[j][kind]; if (!L.length) continue;
      const n = L.reduce((a, q) => a + q.attributes.position.count, 0), pos = new Float32Array(n * 3), col = new Float32Array(n * 3); let o = 0;
      L.forEach((q) => { pos.set(q.attributes.position.array, o); col.set(q.attributes.color.array, o); o += q.attributes.position.count * 3; q.dispose(); });
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.computeVertexNormals();
      const me = new THREE.Mesh(geo, this[kind]); me.castShadow = kind === 'body'; me.frustumCulled = false; this.J[j].add(me);
    }
    this.parts = null;
  }
}
// 굵기가 변하는 관: pts = [x, y, z, 가로 반지름, 세로 반지름]
function loft(pts, seg = 8) {
  const C = pts.map((p) => V3(p[0], p[1], p[2])), rings = [];
  let side = null;
  C.forEach((c, i) => {
    const t = C[Math.min(i + 1, C.length - 1)].clone().sub(C[Math.max(i - 1, 0)]).normalize();
    if (!side) side = Math.abs(t.x) > 0.8 ? V3(0, 0, 1) : V3(1, 0, 0);
    side = side.clone().sub(t.clone().multiplyScalar(side.dot(t))).normalize(); const up = t.clone().cross(side).normalize();
    const ra = pts[i][3], rb = pts[i][4] ?? ra;
    rings.push(Array.from({ length: seg }, (_, k) => { const a = (k + 0.5) / seg * TAU; return c.clone().addScaledVector(side, Math.cos(a) * ra).addScaledVector(up, Math.sin(a) * rb); }));
  });
  const v = [], tri = (a, b, c) => v.push(...a.toArray(), ...b.toArray(), ...c.toArray());
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < seg; k++) { const n = (k + 1) % seg; tri(rings[i][k], rings[i][n], rings[i + 1][k]); tri(rings[i][n], rings[i + 1][n], rings[i + 1][k]); }
  for (let k = 0; k < seg; k++) { tri(C[0], rings[0][(k + 1) % seg], rings[0][k]); const L = rings.length - 1; tri(C[L], rings[L][k], rings[L][(k + 1) % seg]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); return g;
}
// 휘어진 뿔·발톱
function horn(pts, r, seg = 6, n = 7) {
  const cv = new THREE.CatmullRomCurve3(pts.map((p) => V3(...p)));
  return loft(Array.from({ length: n + 1 }, (_, i) => { const p = cv.getPointAt(i / n); return [p.x, p.y, p.z, r * (1 - Math.pow(i / n, 1.3) * 0.97)]; }), seg);
}
const cone = (r, h, n = 5) => new THREE.ConeGeometry(r, h, n);
const gem = (r) => new THREE.OctahedronGeometry(r);
const INFO = {
  dragon: { size: { w: 1.95, wide: 2.75, h: 2.72, cy: 1.25 }, mouth: ['head', 0, -0.04, 0.66], floor: 0.95 },
  golem: { size: { w: 1.85, wide: 2.25, h: 2.3, cy: 1.05 }, mouth: ['core', 0, 0, 0.14], floor: 1.0 },
  demon: { size: { w: 1.8, wide: 2.2, h: 2.95, cy: 1.42 }, mouth: ['chest', 0, 0.15, 0.78], floor: 0.8 },
};
const TINT = { K: '#2a0d16', T: '#d8485e' }; // 입속·혀는 속성과 상관없이 같은 색
// 모델 얹기: 뼈 자리만 빌려 와 우리 마디(회전 없는 상태가 기본)로 새 뼈대를 만듦
function skin(R, gltf, pal, v) {
  const src = []; let sk = null; gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => { if (o.isSkinnedMesh) { src.push(o); sk = sk || o.skeleton; } });
  const at = {}; sk.bones.forEach((b) => { at[b.name] = b.getWorldPosition(new THREE.Vector3()); });
  const left = sk.bones.slice(); while (left.length) { const b = left.shift(), p = b.parent && at[b.parent.name] ? b.parent.name : null; if (p && !R.J[p]) { left.push(b); continue; } const d = p ? at[b.name].clone().sub(at[p]) : at[b.name]; R.joint(b.name, p, d.x, d.y, d.z); }
  R.root.updateMatrixWorld(true);
  const bones = sk.bones.map((b) => R.J[b.name]), skeleton = new THREE.Skeleton(bones, bones.map((b) => b.matrixWorld.clone().invert()));
  const mats = {};
  src.forEach((o) => {
    const k = o.material.name.slice(0, 1), hex = TINT[k] || pal['ABCMG'.indexOf(k)], gold = v === 'gold' && !TINT[k];
    const m = k === 'G' ? new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: 1.1, roughness: 0.25, normalMap: o.material.normalMap })
      : new THREE.MeshStandardMaterial({ color: hex, map: o.material.map, normalMap: o.material.normalMap, emissiveMap: o.material.emissiveMap, emissive: TINT[k] ? 0 : pal[4], emissiveIntensity: 1, roughness: gold ? 0.3 : { A: 0.55, B: 0.6, C: 0.42, M: 0.7, K: 0.5, T: 0.35 }[k], metalness: gold ? 0.7 : 0.05, side: k === 'M' || k === 'B' ? THREE.DoubleSide : THREE.FrontSide });
    m.userData = { k, base: m.color.clone() }; mats[k] = m;
    const me = new THREE.SkinnedMesh(o.geometry, m); me.bind(skeleton, new THREE.Matrix4()); me.castShadow = true; me.frustumCulled = false; R.root.add(me);
  });
  return Object.values(mats);
}

/* ── 속성 장식 ── */
const HEADTOP = { dragon: [0, 0.29, -0.06, 0.22], golem: [0, 0.27, 0.02, 0.26], demon: [0, 0.33, 0, 0.2] };
// 불꽃: 부드러운 빛 덩어리가 노랑 → 주황 → 빨강으로 식으며 피어오름
const FLAME = [new THREE.Color(0xfff0a0), new THREE.Color(0xff9a20), new THREE.Color(0xe02a10)];
const glowDot = (map, color, size, op = 1) => { const q = new THREE.Sprite(new THREE.SpriteMaterial({ map, color, transparent: true, opacity: op, depthWrite: false, toneMapped: false })); q.scale.setScalar(size); q.userData.glow = true; return q; };
function flame(R, j, x, y, z, s, list) {
  const n = 'fl' + list.length; const g = R.joint(n, j, x, y, z); g.userData.glow = true; g.userData.s = s; list.push(g);
}
function dress(R, kind, v, pal, fl) {
  const [x, y, z, r] = HEADTOP[kind], g = pal[4], c = pal[2];
  if (v === 'fire') {
    const at = { dragon: [['tail3', 0, 0.02, -0.4, 1.3], ['head', 0, 0.26, -0.16, 1.1], ['neck', 0, 0.22, -0.14, 0.9], ['chest', 0, 0.3, -0.28, 1]], golem: [['head', 0, 0.28, 0, 1.4], ['armL', -0.05, 0.3, 0.05, 1.3], ['armR', 0.05, 0.3, 0.05, 1.3], ['chest', 0, 0.8, -0.1, 1.2]], demon: [['head', 0, 0.3, -0.04, 1.5], ['handL', 0, 0.08, 0.14, 1], ['handR', 0, 0.08, 0.14, 1], ['chest', -0.42, 0.52, -0.06, 0.8], ['chest', 0.42, 0.52, -0.06, 0.8]] }[kind];
    at.forEach((p) => flame(R, ...p, fl));
  }
  const ice = (j, L) => L.forEach(([p, h, rr]) => R.add(j, gem(0.1), '#e6fbff', { p, s: [0.6, h, 0.6], r: rr, c2: g, shade: 0.06 }));
  if (v === 'ice') { for (let i = 0; i < 6; i++) { const t = i / 6 * TAU; ice('head', [[[x + Math.sin(t) * r * 0.7, y + 0.06, z + Math.cos(t) * r * 0.55], 1.7 + (i % 2) * 0.9, [Math.cos(t) * 0.45, 0, -Math.sin(t) * 0.45]]]); } [-1, 1].forEach((d) => ice(kind === 'demon' ? 'chest' : kind === 'golem' ? (d < 0 ? 'fistL' : 'fistR') : 'chest', kind === 'golem' ? [[[d * 0.2, 0.2, -0.05], 2.4, [0, 0, -d * 0.6]], [[d * 0.05, 0.25, -0.12], 2, [0, 0, 0]]] : [[[d * 0.38, 0.4, -0.08], 2.6, [0, 0, -d * 0.5]], [[d * 0.28, 0.46, -0.16], 2, [0, 0, -d * 0.15]]])); }
  if (v === 'shadow') [-1, 1].forEach((d) => { R.add('head', horn([[d * r * 0.6, y - 0.08, z], [d * (r + 0.12), y + 0.24, z + 0.05], [d * (r - 0.02), y + 0.56, z + 0.2]], 0.07, 6, 9), '#1a1230', { c2: g }); R.add('chest', horn([[d * 0.3, 0.42, -0.1], [d * 0.56, 0.66, -0.2], [d * 0.62, 0.98, -0.12]], 0.075, 6, 8), '#1a1230', { c2: g }); });
  if (v === 'poison') { const bub = (j, L) => L.forEach(([p, s]) => { R.add(j, new THREE.IcosahedronGeometry(s, 1), '#a94fd8', { p, shade: 0.1 }); R.add(j, new THREE.IcosahedronGeometry(s * 0.34, 0), g, { p: [p[0], p[1] + s * 0.45, p[2] + s * 0.75], glow: true }); }); bub('chest', [[[-0.33, 0.4, 0.1], 0.13], [[0.3, 0.46, 0.05], 0.1], [[0.4, 0.3, 0.12], 0.08], [[-0.18, 0.52, -0.1], 0.09]]); bub('head', [[[-r * 0.55, y - 0.03, z], 0.09], [[r * 0.35, y + 0.02, z - 0.04], 0.12], [[r * 0.8, y - 0.1, z + 0.02], 0.065]]); bub('hips', [[[0.24, 0.05, 0.16], 0.08]]); }
  if (v === 'gold') { // 왕관
    const cy = y + 0.05; R.add('head', new THREE.CylinderGeometry(r * 0.92, r * 0.82, 0.13, 12, 1, true), '#ffcf3a', { p: [x, cy, z], shade: 0.08 });
    for (let i = 0; i < 6; i++) { const t = i / 6 * TAU, px = x + Math.sin(t) * r * 0.9, pz = z + Math.cos(t) * r * 0.9; R.add('head', cone(0.055, 0.24, 4), '#ffcf3a', { p: [px, cy + 0.16, pz] }); R.add('head', gem(0.035), i % 2 ? '#4fe0ff' : '#ff4a6a', { p: [px, cy + 0.3, pz], glow: true }); }
    R.add('head', gem(0.06), '#ff3a5a', { p: [x, cy, z + r * 0.92], s: [0.9, 1.1, 0.5], glow: true });
  }
}
const AURA = { normal: 0, fire: 1, ice: 2, shadow: 3, poison: 4, gold: 5 };

export const MON_LEN = { enter: 1.35, hit: 0.7, attack: 1.35, death: 1.7 };
export const monFile = (cls) => 'mon_' + MON[cls];
export function monster(look, tex, gltf) {
  const kind = MON[look.cls], v = look.variant || 'normal', pal = PAL[kind][v] || PAL[kind].normal;
  const R = new Rig(v === 'gold'), fl = []; const info = INFO[kind], skinM = skin(R, gltf, pal, v); dress(R, kind, v, pal, fl);
  if (kind === 'golem') { R.add('core', gem(0.17), pal[4], { s: [1, 1.15, 0.6], c2: '#ffffff' }); R.J.core.add(glowDot(tex.dot(), new THREE.Color(pal[4]), 0.85, 0.75), glowDot(tex.dot(), new THREE.Color(0xffffff), 0.3)); R.J.core.children.forEach((o) => { o.position.z = 0.14; }); }
  if (kind === 'demon') { R.joint('orbs', null, 0, 1.3, 0); for (let i = 0; i < 3; i++) { R.joint('orb' + i, 'orbs', 0, 0, 0); R.add('orb' + i, new THREE.IcosahedronGeometry(0.09, 1), pal[4], { glow: true }); R.add('orb' + i, new THREE.TorusGeometry(0.15, 0.012, 4, 18), '#ffffff', { r: [1.1, 0.4 * i, 0], glow: true }); R.J['orb' + i].add(glowDot(tex.dot(), new THREE.Color(pal[4]), 0.6, 0.7), glowDot(tex.dot(), new THREE.Color(0xffffff), 0.16)); } }
  const charge = R.joint('charge', info.mouth[0], ...info.mouth.slice(1)); charge.add(glowDot(tex.dot(), new THREE.Color(pal[4]), 0.95, 0.9), glowDot(tex.dot(), new THREE.Color(0xffffff), 0.42)); fl.forEach((o) => { for (let i = 0; i < 8; i++) o.add(glowDot(tex.dot(), new THREE.Color(), 0.1)); });
  R.bake(); charge.traverse((o) => { o.userData.glow = true; });
  const root = R.root, J = R.J, rest = R.rest, col = new THREE.Color(pal[4]), red = new THREE.Color(0xff3020);
  /* 바닥 마법진, 둘레에 떠다니는 빛 알갱이, 뒤쪽 빛 */
  const fx = new THREE.Group(); fx.userData.glow = true; root.add(fx);
  const flat = (map, s, op, y) => { const q = new THREE.Mesh(new THREE.PlaneGeometry(s, s), new THREE.MeshBasicMaterial({ map, color: col.clone(), transparent: true, opacity: op, depthWrite: false, toneMapped: false })); q.rotation.x = -Math.PI / 2; q.position.y = y; fx.add(q); return q; };
  const pool = flat(tex.dot(), info.floor * 3, 0.4, 0.004), ring = flat(tex.ring(), info.floor * 2.15, 0.75, 0.008);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.dot(), color: col.clone(), transparent: true, opacity: 0.22, depthWrite: false, toneMapped: false })); halo.scale.setScalar(info.size.h * 1.25); halo.position.set(0, info.size.cy, -0.7); halo.renderOrder = -1; fx.add(halo);
  const N = v === 'normal' ? 14 : 30, pos = new Float32Array(N * 3), pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(pg, new THREE.PointsMaterial({ map: v === 'gold' || v === 'ice' ? tex.star() : tex.dot(), color: v === 'shadow' ? 0x8a4ae0 : v === 'poison' ? 0xb0ff50 : col.clone(), size: v === 'gold' ? 0.24 : v === 'shadow' ? 0.22 : 0.13, transparent: true, depthWrite: false, toneMapped: false })); pts.frustumCulled = false; fx.add(pts);
  const lamp = new THREE.PointLight(pal[4], 3, 4.5); lamp.position.set(0.2, 1.1, 1.1); root.add(lamp);
  const soul = new THREE.Mesh(new THREE.OctahedronGeometry(0.24), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.7, roughness: 0.15, flatShading: true })); soul.visible = false; soul.scale.y = 1.4; root.add(soul); soul.userData.glow = true; // 물리치면 남는 보석
  const joints = Object.keys(J).filter((n) => !/^(orbs|charge|fl\d+)$/.test(n));
  const set = (n, x, y, z) => { if (J[n]) J[n].rotation.set(x, y, z); };
  const off = (n, x, y, z) => { const p = rest[n]; J[n].position.set(p.x + x, p.y + y, p.z + z); };

  function pose(state, u, T, rage = 0) {
    const sp = 1 + rage * 0.7, b = Math.sin(T * 2.2 * sp), b2 = Math.sin(T * 2.2 * sp - 0.8);
    const L = MON_LEN[state] || 1;
    const hit = state === 'hit' ? env(u, 0, 0.07, 0.18, L) : 0, dead = state === 'death' ? Math.min(1, u / L) : 0;
    const wind = state === 'attack' ? env(u, 0, 0.34, 0.42, 0.54) : 0, go = state === 'attack' ? env(u, 0.42, 0.54, 0.9, L) : 0;
    const roar = state === 'enter' ? env(u, 0.45, 0.62, 1.05, L) : state === 'rage' ? 1 : 0, drop = state === 'enter' ? 1 - ss(0, 0.42, u) : 0;
    const land = state === 'enter' ? env(u, 0.38, 0.45, 0.47, 0.7) : 0, shake = roar * Math.sin(T * 46) * 0.03 + rage * Math.sin(T * 38) * 0.004;
    joints.forEach((n) => off(n, 0, 0, 0));
    let X = shake, Y = drop * 2.6, Z = -hit * 0.3 + go * 0.4 - wind * 0.18; let sq = 1 - land * 0.18 + hit * 0.05, tilt = -hit * 0.28;
    charge.scale.setScalar(Math.max(0.001, wind * (kind === 'demon' ? 1.7 : 1.15) * (1 + Math.sin(T * 40) * 0.08) + go * (kind === 'golem' ? 0 : 0.7)));
    if (kind === 'dragon') {
      const flap = drop > 0 ? Math.sin(T * 16) * 0.7 : wind * -0.75 + go * 0.55 - roar * 0.7 + b * 0.13 * (1 + rage) + hit * 0.5;
      set('wingL', 0, 0.42 + flap * 0.45, flap * 0.6); set('wingR', 0, -0.42 - flap * 0.45, -flap * 0.6);
      set('hips', -wind * 0.3 + go * 0.3 - roar * 0.16 + tilt, 0, b2 * 0.02); off('hips', 0, b * 0.018 - land * 0.16 - wind * 0.05, 0);
      set('chest', b * 0.025 - wind * 0.12 + go * 0.12, 0, 0); set('neck', -0.05 + b2 * 0.04 - wind * 0.45 + go * 0.5 - roar * 0.35, Math.sin(T * 0.9) * 0.08, 0);
      set('head', 0.1 - b2 * 0.04 + wind * 0.35 - go * 0.5 + roar * 0.02 + hit * 0.35, Math.sin(T * 0.9 + 0.5) * 0.14 * (1 - go), hit * 0.3); set('jaw', 0.1 + (b + 1) * 0.03 + wind * 0.12 + go * 0.62 + roar * 0.7 + hit * 0.35, 0, 0);
      [-1, 1].forEach((d) => { set(d < 0 ? 'armL' : 'armR', -0.15 + b * 0.07 - wind * 0.7 + go * 0.4 - roar * 0.5, 0, d * (0.05 + roar * 0.5 + wind * 0.3)); set(d < 0 ? 'legL' : 'legR', drop * 0.5, d * 0.1, 0); off(d < 0 ? 'legL' : 'legR', 0, -drop * 0.05, (d < 0 ? 1 : -1) * 0.04); });
      for (let i = 0; i < 4; i++) set('tail' + i, (i === 0 ? -0.22 : 0.16) + Math.sin(T * 1.8 * sp - i * 0.7) * 0.05 + roar * 0.12, Math.sin(T * 1.7 * sp - i * 0.8) * (0.16 + i * 0.05) + go * 0.3 + 0.22, 0);
    } else if (kind === 'golem') {
      const jump = state === 'attack' ? env(u, 0.22, 0.4, 0.42, 0.55) : 0, slam = state === 'attack' ? env(u, 0.46, 0.56, 0.95, L) : 0; Y += jump * 0.42; sq -= slam * 0.06; Z = -hit * 0.2 + slam * 0.3;
      set('hips', b * 0.01 + slam * 0.18 + tilt * 0.6, 0, 0); off('hips', 0, b * 0.014 - land * 0.12 - slam * 0.14, 0); set('chest', slam * 0.28 - wind * 0.22 - roar * 0.2 + b * 0.02, Math.sin(T * 1.1) * 0.05, 0);
      set('head', -slam * 0.3 + wind * 0.1 - roar * 0.15 + hit * 0.25, Math.sin(T * 0.8) * 0.16, hit * 0.2); off('head', 0, b2 * 0.02 + roar * 0.05, 0); set('jaw', roar * 0.5 + slam * 0.3 + hit * 0.25, 0, 0); off('jaw', 0, -roar * 0.06 - slam * 0.04, 0);
      const up = Math.max(wind, jump), beat = roar * Math.sin(T * 22) * 0.35;
      [-1, 1].forEach((d) => { const A = d < 0 ? 'armL' : 'armR', F = d < 0 ? 'fistL' : 'fistR'; set(A, -up * 2.7 - slam * 0.75 - roar * 0.9 + d * beat + b * 0.05 - rage * 0.15, 0, d * (0.12 + up * -0.3 + roar * 0.45 + hit * 0.4)); off(A, d * (hit * 0.14 + b2 * 0.012), b2 * 0.02, 0); set(F, -roar * 0.5 + slam * 0.3, 0, 0); off(F, 0, Math.sin(T * 2.2 * sp + d) * 0.02 - hit * 0.1, slam * 0.1); set(d < 0 ? 'legL' : 'legR', jump * 0.5, 0, 0); });
      J.core.rotation.z = T * 0.8; J.core.scale.setScalar(1 + Math.max(0, Math.sin(T * 4 * sp)) * 0.18 + wind * 0.7 + roar * 0.4);
    } else {
      Y += 0.1 + b * 0.05; set('hips', tilt - wind * 0.2 + go * 0.32 - roar * 0.15, Math.sin(T * 0.7) * 0.07, b2 * 0.03); set('chest', -wind * 0.15 + go * 0.12 + b * 0.02, 0, 0);
      set('head', 0.06 + b2 * 0.05 - wind * 0.25 + go * 0.12 - roar * 0.35 + hit * 0.3, Math.sin(T * 0.9) * 0.14 * (1 - go), hit * 0.25); set('jaw', 0.05 + roar * 0.55 + go * 0.4 + wind * 0.15 + hit * 0.3, 0, 0);
      set('cape', 0.1 + b2 * 0.07 + go * 0.55 + drop * 0.8 + roar * 0.35, 0, Math.sin(T * 1.5) * 0.04);
      [-1, 1].forEach((d) => { const A = d < 0 ? 'armL' : 'armR', H = d < 0 ? 'handL' : 'handR'; set(A, 0.05 + b * 0.08 - wind * 0.35 - go * 0.15 - roar * 0.55, d * (-wind * 0.35 + go * 0.12), d * (0.1 + wind * 0.1 + go * 0.18 + roar * 0.95)); off(H, 0, Math.sin(T * 2.2 + d) * 0.03, go * 0.2); set(H, -0.35 - roar * 0.5 - go * 0.5, d * -0.2, 0); });
      J.orbs.rotation.y = T * 1.3 * sp + go * 2; for (let i = 0; i < 3; i++) { const t = i / 3 * TAU, r = 1.0 * (1 - wind * 0.45) + roar * 0.12; J['orb' + i].position.set(Math.cos(t) * r, Math.sin(T * 1.9 + i * 2) * 0.16, Math.sin(t) * r * 0.7); J['orb' + i].scale.setScalar(1 + rage * 0.35 + wind * 0.4); }
    }
    const hot = 1 + rage * 0.4 + roar * 0.5 + wind * 0.3; fl.forEach((o, i) => { o.scale.setScalar(1); o.children.forEach((q, k) => { const f = (k / 8 + T * 1.25 + i * 0.37) % 1, s = o.userData.s * hot; q.position.set(Math.sin(T * 7 + k * 2.1 + i) * 0.045 * s * (0.3 + f), f * 0.5 * s, Math.cos(T * 6 + k * 1.7) * 0.03 * s); q.scale.setScalar(s * (0.34 * (1 - f) + 0.07)); const m = q.material; m.color.copy(FLAME[0]).lerp(FLAME[1], Math.min(1, f * 2.2)).lerp(FLAME[2], Math.max(0, f * 2 - 0.9)); m.opacity = Math.min(1, f * 8) * (1 - f) * 0.95 * (1 - dead); }); });
    // 쓰러짐: 하얗게 빛나다가 조각조각 떠올라 사라지고 보석이 남음
    const burst = ss(0.28, 1, dead); joints.forEach((n, i) => { if (!burst) { J[n].scale.setScalar(n === 'core' ? J.core.scale.x : /^orb\d/.test(n) ? J[n].scale.x : 1); return; } const t = i * 2.4; J[n].position.x += Math.cos(t) * burst * 0.38; J[n].position.y += (0.15 + rnd(i) * 0.45) * burst; J[n].position.z += Math.sin(t) * burst * 0.3; J[n].rotation.x += burst * (rnd(i + 3) - 0.5) * 3; J[n].rotation.z += burst * (rnd(i + 7) - 0.5) * 3; J[n].scale.setScalar(Math.max(0.001, 1 - burst)); });
    if (dead && !burst) { sq -= dead * 0.2; tilt -= dead * 0.5; }
    root.userData.gone = burst >= 1; soul.visible = dead > 0.55; if (soul.visible) { const k = ss(0.55, 1, dead); soul.scale.set(k, k * 1.4, k); soul.position.set(0, 0.62 + Math.sin(T * 2.4) * 0.06, 0); soul.rotation.y = T * 1.8; }
    body.position.set(X, Y, Z); body.scale.set(2 - sq, sq, 2 - sq);
    // 빛: 맞으면 번쩍, 화나면 붉게
    const pulse = 0.9 + 0.12 * Math.sin(T * 4 * sp) + roar * 0.35 + wind * 0.3; R.glow.color.setRGB(1, 1, 1).lerp(red, rage * 0.45).multiplyScalar(pulse);
    R.body.emissive.copy(hit > 0.02 || dead ? white : rage ? red : white); R.body.emissiveIntensity = hit * 0.55 + (dead ? env(dead, 0, 0.25, 0.4, 0.9) * 0.9 : 0) + (hit || dead ? 0 : rage * (0.13 + 0.07 * Math.sin(T * 7)));
    const fl2 = hit * 1.6 + (dead ? env(dead, 0, 0.25, 0.4, 0.9) * 2.5 : 0), gk = 0.75 + 0.35 * Math.sin(T * 2.6 * sp) + rage * 1.1 + (roar + wind + go) * 1.6;
    skinM.forEach((m) => { const { k, base } = m.userData; m.color.copy(base).lerp(red, k === 'G' ? 0 : rage * 0.1); if (fl2) m.color.lerp(white, Math.min(0.75, fl2 * 0.4)).multiplyScalar(1 + fl2 * 0.5); if (!TINT[k]) { m.emissive.copy(col).lerp(red, rage * 0.5); m.emissiveIntensity = k === 'G' ? 0.3 + gk * 0.32 : gk; } });
    lamp.color.copy(col).lerp(red, rage * 0.6); lamp.intensity = (2.4 + rage * 2.5 + (roar + wind + go) * 5) * (1 - burst);
    halo.material.color.copy(col).lerp(red, rage * 0.6); halo.material.opacity = (0.2 + rage * 0.16 + roar * 0.2 + wind * 0.15) * (1 - drop); ring.material.color.copy(halo.material.color); pool.material.color.copy(halo.material.color);
    ring.rotation.z = T * (0.35 + rage * 0.8); ring.scale.setScalar((1 + land * 0.5 + roar * 0.12 + go * 0.08) * (1 - drop * 0.7)); ring.material.opacity = 0.75 * (1 - drop) * (1 - burst * 0.4);
    aura(T, sp, 1 + burst * 0.7);
  }
  const white = new THREE.Color(0xffffff), E = AURA[v];
  function aura(T, sp, k) {
    const W = info.size.w * 0.52 * k, H = info.size.h;
    for (let i = 0; i < N; i++) {
      const f = rnd(i + 1), down = E === 2, y = ((f + T * (E === 5 ? 0.08 : 0.16) * sp * (0.6 + rnd(i + 40) * 0.8)) % 1), a = i * 2.4 + T * (E === 3 ? 0.9 : 0.3) * (i % 2 ? 1 : -1), r = W * (0.75 + rnd(i + 20) * 0.45);
      pos[i * 3] = Math.cos(a) * r; pos[i * 3 + 1] = (down ? 1 - y : y) * H; pos[i * 3 + 2] = Math.sin(a) * r * 0.8;
    }
    pg.attributes.position.needsUpdate = true;
  }
  // 몸 전체를 한 묶음으로 (바닥 효과는 빼고 움직이게)
  const body = new THREE.Group(); root.children.slice().forEach((o) => { if (o.isSkinnedMesh) body.add(o); }); ['hips', 'legL', 'legR', 'orbs'].forEach((n) => { if (J[n]) body.add(J[n]); }); root.add(body);
  pose('idle', 0, 0.3, 0);
  return { root, size: info.size, pose };
}
