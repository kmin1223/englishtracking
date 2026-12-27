// 블렌더로 만든 영웅(hero_<직업>.glb)에 원래 캐릭터(KayKit, CC0)의 뼈대·움직임을 옮겨 붙이고 폰에서 받기 가볍게 줄이기
//   node scripts/merge_heroes.mjs <hero_*.glb 폴더> <원래 캐릭터 glb 폴더> web/avatar3d [직업...]
// 뼈 방향(회전)은 그대로 두고 길이만 새 몸에 맞춤. 발이 바닥에 닿도록 엉덩이 높이는 다시 계산.
import fs from 'fs'; import path from 'path';
const [src, rig, out, ...only] = process.argv.slice(2);
const qm = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const inv = (q) => [-q[0], -q[1], -q[2], q[3]], rot = (r, v) => qm(qm(r, [...v, 0]), inv(r)).slice(0, 3), add = (a, b) => a.map((x, i) => x + b[i]), sub = (a, b) => a.map((x, i) => x - b[i]), norm = (q) => { const l = Math.hypot(...q); return q.map((x) => x / l); };
const N = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }, SZ = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const read = (f) => { const b = fs.readFileSync(f), jl = b.readUInt32LE(12), j = JSON.parse(b.slice(20, 20 + jl)), bin = b.slice(28 + jl); return { j, bin, get(i) { const a = j.accessors[i], n = N[a.type], v = j.bufferViews[a.bufferView], o = (v.byteOffset || 0) + (a.byteOffset || 0), st = v.byteStride || n * SZ[a.componentType], R = { 5120: 'readInt8', 5121: 'readUInt8', 5122: 'readInt16LE', 5123: 'readUInt16LE', 5125: 'readUInt32LE', 5126: 'readFloatLE' }[a.componentType], k = a.normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType] : 1; return Array.from({ length: a.count }, (_, e) => Array.from({ length: n }, (_, c) => bin[R](o + e * st + c * SZ[a.componentType]) / k)); } }; };
// 새 몸의 뼈 자리 (build_heroes3d.py 의 BONES 와 같음)
const AT = { root: [0, 0, 0], hips: [0, .95, 0], spine: [0, 1.1, 0], chest: [0, 1.34, 0], head: [0, 1.8, 0] };
for (const [d, s] of [[1, 'l'], [-1, 'r']]) Object.assign(AT, { ['upperarm.' + s]: [d * .27, 1.66, 0], ['lowerarm.' + s]: [d * .57, 1.66, 0], ['wrist.' + s]: [d * .8, 1.66, 0], ['hand.' + s]: [d * .87, 1.66, 0], ['handslot.' + s]: [d * .965, 1.605, 0], ['upperleg.' + s]: [d * .14, .93, 0], ['lowerleg.' + s]: [d * .15, .53, 0], ['foot.' + s]: [d * .15, .14, -.01], ['toes.' + s]: [d * .15, .03, .12] });
const LEFT = /Shield|Spellbook|Offhand/;
for (const cls of only.length ? only : ['knight', 'wizard', 'archer', 'monster', 'mech', 'shop']) {
  const H = read(path.join(src, `hero_${cls}.glb`)), shop = cls === 'shop', O = read(path.join(rig, (shop ? 'knight' : cls) + '.glb')); // shop = 상점 무기 모음 (뼈대 없음)
  const par = {}; O.j.nodes.forEach((n, i) => (n.children || []).forEach((k) => { par[k] = i; }));
  const world = (i, pose = {}) => { const n = O.j.nodes[i], p = pose[i] || {}, t = p.t || n.translation || [0, 0, 0], r = p.r || n.rotation || [0, 0, 0, 1]; if (par[i] == null) return { t, r }; const Q = world(par[i], pose); return { t: add(Q.t, rot(Q.r, t)), r: qm(Q.r, r) }; };
  const idx = Object.fromEntries(O.j.nodes.map((n, i) => [n.name, i])), names = Object.keys(AT); names.forEach((n) => { if (idx[n] == null) throw new Error(cls + ' 뼈 없음 ' + n); });
  const chunks = [], views = [], acc = []; let off = 0;
  const push = (buf, x = {}) => { const pad = (4 - (buf.length % 4)) % 4; views.push({ buffer: 0, byteOffset: off, byteLength: buf.length, ...x }); chunks.push(buf, Buffer.alloc(pad)); off += buf.length + pad; return views.length - 1; };
  const F32 = (rows) => Buffer.from(new Float32Array(rows.flat()).buffer);
  const accessor = (rows, type, ct, norm_, target, mm) => { const w = N[type], size = { 5126: 4, 5123: 2, 5122: 2, 5121: 1, 5120: 1, 5125: 4 }[ct], st = Math.ceil(w * size / 4) * 4, scalar = type === 'SCALAR', b = Buffer.alloc(rows.length * (scalar ? size : st)), W = { 5120: 'writeInt8', 5121: 'writeUInt8', 5122: 'writeInt16LE', 5123: 'writeUInt16LE', 5125: 'writeUInt32LE', 5126: 'writeFloatLE' }[ct], k = norm_ ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[ct] : 1;
    rows.forEach((r, e) => r.forEach((v, c) => b[W](ct === 5126 ? v : Math.round(v * k), e * (scalar ? size : st) + c * size)));
    const a = { bufferView: push(b, { ...(target ? { target } : {}), ...(target === 34962 ? { byteStride: st } : {}) }), componentType: ct, count: rows.length, type, ...(norm_ ? { normalized: true } : {}) }; if (mm) { a.min = rows[0].map((_, c) => Math.min(...rows.map((r) => r[c]))); a.max = rows[0].map((_, c) => Math.max(...rows.map((r) => r[c]))); } acc.push(a); return acc.length - 1; };
  // 뼈대
  const nodes = [], id = {}, WR = {}; names.forEach((n) => { WR[n] = norm(world(idx[n]).r); id[n] = nodes.length; nodes.push({ name: n }); });
  const parent = Object.fromEntries(names.map((n) => [n, n === 'root' ? null : O.j.nodes[par[idx[n]]].name]));
  names.forEach((n) => { const p = parent[n], R = p ? inv(WR[p]) : [0, 0, 0, 1]; nodes[id[n]].rotation = norm(qm(R, WR[n])); nodes[id[n]].translation = rot(R, sub(AT[n], p ? AT[p] : [0, 0, 0])); if (p) (nodes[id[p]].children ??= []).push(id[n]); });
  const NW = (n, pose) => { const nd = nodes[id[n]], t = nd.translation, r = pose[n] || nd.rotation, p = parent[n]; if (!p) return { t, r }; const Q = NW(p, pose); return { t: add(Q.t, rot(Q.r, t)), r: qm(Q.r, r) }; };
  const ibm = names.map((n) => { const r = inv(WR[n]), c = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((v) => rot(r, v)), t = rot(r, AT[n].map((x) => -x)); return [...c[0], 0, ...c[1], 0, ...c[2], 0, ...t, 1]; });
  // 모델
  const skin = { joints: names.map((n) => id[n]), skeleton: id.root, inverseBindMatrices: accessor(ibm, 'MAT4', 5126) }, meshes = [], top = [];
  H.j.nodes.forEach((n) => { if (n.mesh == null) return; const M = H.j.meshes[n.mesh], sk = n.skin != null ? H.j.skins[n.skin].joints.map((k) => names.indexOf(H.j.nodes[k].name)) : null;
    const primitives = M.primitives.map((p) => { const A = p.attributes, a = { POSITION: accessor(H.get(A.POSITION), 'VEC3', 5126, false, 34962, true), NORMAL: accessor(H.get(A.NORMAL), 'VEC3', 5120, true, 34962), TEXCOORD_0: accessor(H.get(A.TEXCOORD_0).map((u) => u.map((x) => Math.min(1, Math.max(0, x)))), 'VEC2', 5123, true, 34962) };
      if (sk) { a.JOINTS_0 = accessor(H.get(A.JOINTS_0).map((r) => r.map((x) => Math.max(0, sk[x]))), 'VEC4', 5121, false, 34962); const w = H.get(A.WEIGHTS_0).map((r) => { const q = r.map((x) => Math.round(x * 255)); q[q.indexOf(Math.max(...q))] += 255 - q.reduce((x, y) => x + y); return q; }); a.WEIGHTS_0 = accessor(w, 'VEC4', 5121, false, 34962); acc[a.WEIGHTS_0].normalized = true; }
      const I = H.get(p.indices); return { attributes: a, indices: accessor(I, 'SCALAR', Math.max(...I.map((x) => x[0])) > 65535 ? 5125 : 5123, false, 34963), material: p.material }; });
    meshes.push({ name: n.name, primitives }); const nd = { name: n.name, mesh: meshes.length - 1 }; nodes.push(nd);
    if (shop) top.push(nodes.length - 1); else if (sk) { nd.skin = 0; top.push(nodes.length - 1); } else { const slot = LEFT.test(n.name) ? 'handslot.l' : 'handslot.r', o = O.j.nodes[idx[n.name]]; (nodes[id[slot]].children ??= []).push(nodes.length - 1); nd.rotation = o?.rotation || [0, 0, 0, 1]; nd.translation = o?.translation || [0, 0, 0]; if (!o) console.log('  원래 없던 무기', n.name); } });
  if (shop) nodes.splice(0, names.length); // 뼈 빼기
  nodes.push({ name: 'Rig', children: shop ? top.map((i) => i - names.length) : [id.root, ...top] });
  // 움직임
  const feet = ['foot.l', 'foot.r', 'toes.l', 'toes.r'], low = (P) => Math.min(...feet.map((f) => P(f)));
  const restOld = low((f) => world(idx[f]).t[1]), restNew = low((f) => AT[f][1]), LEG = 2.05;
  const animations = shop ? undefined : O.j.animations.map((an) => { const samplers = [], channels = [], T = {}, tk = {}; an.channels.forEach((c) => { const s = an.samplers[c.sampler]; (T[c.target.node] ??= {})[c.target.path] = { t: O.get(s.input).map((x) => x[0]), v: O.get(s.output), i: s.interpolation }; });
    const time = (t) => { const k = t.join(); return tk[k] ??= accessor(t.map((x) => [x]), 'SCALAR', 5126, false, 0, true); };
    const at = (tr, t) => { let i = tr.t.findIndex((x) => x >= t); if (i <= 0) return tr.v[i < 0 ? tr.v.length - 1 : 0]; const k = (t - tr.t[i - 1]) / (tr.t[i] - tr.t[i - 1]), a = tr.v[i - 1], b = tr.v[i], s = a.length === 4 && a.reduce((q, x, c) => q + x * b[c], 0) < 0 ? -1 : 1, r = a.map((x, c) => x * (1 - k) + s * b[c] * k); return a.length === 4 ? norm(r) : r; };
    names.forEach((n) => { const tr = T[idx[n]]; if (!tr?.rotation) return; channels.push({ sampler: samplers.length, target: { node: id[n], path: 'rotation' } }); samplers.push({ input: time(tr.rotation.t), output: accessor(tr.rotation.v.map(norm), 'VEC4', 5122, true), interpolation: tr.rotation.i || 'LINEAR' }); });
    const all = [...new Set(names.flatMap((n) => T[idx[n]] ? Object.values(T[idx[n]]).flatMap((x) => x.t) : []))].sort((a, b) => a - b), rest = O.j.nodes[idx.hips].translation;
    const hip = all.map((t) => { const po = {}, pn = {}; Object.entries(T).forEach(([i, tr]) => { po[i] = { t: tr.translation && at(tr.translation, t), r: tr.rotation && at(tr.rotation, t) }; const nm = O.j.nodes[i].name; if (id[nm] != null && po[i].r) pn[nm] = po[i].r; }); const d = sub((po[idx.hips]?.t) || rest, rest).map((x) => x * LEG), base = nodes[id.hips].translation;
      const want = restNew + (low((f) => world(idx[f], po).t[1]) - restOld) * LEG, now = low((f) => NW(f, pn).t[1]); return [base[0] + d[0], base[1] + want - now, base[2] + d[2]]; });
    channels.push({ sampler: samplers.length, target: { node: id.hips, path: 'translation' } }); samplers.push({ input: time(all), output: accessor(hip, 'VEC3', 5126), interpolation: 'LINEAR' }); if (/Idle/.test(an.name)) console.log('  ', an.name, '엉덩이', hip[0].map((x) => x.toFixed(2)).join());
    return { name: an.name, samplers, channels }; });
  const images = (H.j.images || []).map((im) => { const v = H.j.bufferViews[im.bufferView], d = Buffer.from(H.bin.slice(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength)); return { ...im, bufferView: push(d) }; });
  const j = { asset: { version: '2.0', generator: 'merge_heroes' }, scene: 0, scenes: [{ nodes: [nodes.length - 1] }], nodes, ...(shop ? {} : { skins: [skin] }), meshes, materials: H.j.materials, textures: H.j.textures, images, samplers: H.j.samplers, animations, accessors: acc, bufferViews: views, buffers: [{ byteLength: off }], extensionsUsed: [...new Set([...(H.j.extensionsUsed || []), 'KHR_mesh_quantization'])], extensionsRequired: [...new Set([...(H.j.extensionsRequired || []), 'KHR_mesh_quantization'])] };
  if (!j.samplers) delete j.samplers;
  let js = Buffer.from(JSON.stringify(j)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]); const data = Buffer.concat(chunks), h = Buffer.alloc(20), h2 = Buffer.alloc(8);
  h.write('glTF', 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + js.length + data.length, 8); h.writeUInt32LE(js.length, 12); h.write('JSON', 16); h2.writeUInt32LE(data.length, 0); h2.write('BIN\0', 4);
  fs.writeFileSync(path.join(out, `hero_${cls}.glb`), Buffer.concat([h, js, h2, data])); console.log(cls, Math.round((28 + js.length + data.length) / 1024) + 'KB', '그림', images.map((i) => i.name + ' ' + Math.round(views[i.bufferView].byteLength / 1024) + 'KB').join(', '), '무기', meshes.map((m) => m.name).join(' '));
}
