// 블렌더가 내보낸 mon_*.glb 를 폰에서 받기 가볍게: 법선·UV·뼈 무게를 작은 숫자로 (모양은 그대로)
//   node scripts/slim_monsters.mjs <입력 폴더> web/avatar3d
import fs from 'fs'; import path from 'path';
const [src, out] = process.argv.slice(2);
for (const f of fs.readdirSync(src).filter((x) => /^mon_\w+\.glb$/.test(x))) {
  const b = fs.readFileSync(path.join(src, f)), jl = b.readUInt32LE(12), j = JSON.parse(b.slice(20, 20 + jl)), bin = b.slice(28 + jl);
  const bv = j.bufferViews, acc = j.accessors, chunks = [], views = []; let off = 0;
  const push = (buf, extra = {}) => { const pad = (4 - (buf.length % 4)) % 4; views.push({ buffer: 0, byteOffset: off, byteLength: buf.length, ...extra }); chunks.push(buf, Buffer.alloc(pad)); off += buf.length + pad; return views.length - 1; };
  const use = {}; j.meshes.forEach((m) => m.primitives.forEach((p) => { Object.entries(p.attributes).forEach(([k, a]) => { use[a] = k; }); use[p.indices] = 'INDEX'; }));
  const N = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }, SZ = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  const RD = { 5121: (o) => bin.readUInt8(o), 5123: (o) => bin.readUInt16LE(o), 5125: (o) => bin.readUInt32LE(o), 5126: (o) => bin.readFloatLE(o) };
  acc.forEach((a, i) => {
    const n = N[a.type], v = bv[a.bufferView], s0 = (v.byteOffset || 0) + (a.byteOffset || 0), st = v.byteStride || n * SZ[a.componentType], get = (e, c) => RD[a.componentType](s0 + e * st + c * SZ[a.componentType]), k = use[i];
    delete a.byteOffset;
    if (k === 'NORMAL') { const q = Buffer.alloc(a.count * 4); for (let e = 0; e < a.count; e++) for (let c = 0; c < 3; c++) q.writeInt8(Math.round(get(e, c) * 127), e * 4 + c); a.componentType = 5120; a.normalized = true; a.bufferView = push(q, { byteStride: 4, target: 34962 }); }
    else if (k === 'TEXCOORD_0') { const q = Buffer.alloc(a.count * 4); for (let e = 0; e < a.count; e++) for (let c = 0; c < 2; c++) q.writeUInt16LE(Math.round(Math.min(1, Math.max(0, get(e, c))) * 65535), e * 4 + c * 2); a.componentType = 5123; a.normalized = true; a.bufferView = push(q, { byteStride: 4, target: 34962 }); }
    else if (k === 'WEIGHTS_0') { const q = Buffer.alloc(a.count * 4); for (let e = 0; e < a.count; e++) { const w = [0, 1, 2, 3].map((c) => Math.round(get(e, c) * 255)); w[w.indexOf(Math.max(...w))] += 255 - w.reduce((x, y) => x + y); w.forEach((x, c) => q.writeUInt8(x, e * 4 + c)); } a.componentType = 5121; a.normalized = true; a.bufferView = push(q, { byteStride: 4, target: 34962 }); }
    else { const w = n * SZ[a.componentType], q = Buffer.alloc(a.count * w); for (let e = 0; e < a.count; e++) bin.copy(q, e * w, s0 + e * st, s0 + e * st + w); a.bufferView = push(q, k === 'INDEX' ? { target: 34963 } : k ? { target: 34962 } : {}); }
    if (k !== 'POSITION') { delete a.min; delete a.max; }
  });
  (j.images || []).forEach((im) => { const v = bv[im.bufferView]; const d = Buffer.from(bin.slice(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength)); im.bufferView = push(d); console.log(' ', im.name, Math.round(d.length / 1024) + 'KB'); });
  j.bufferViews = views; j.buffers = [{ byteLength: off }]; ['extensionsUsed', 'extensionsRequired'].forEach((k) => { j[k] = [...new Set([...(j[k] || []), 'KHR_mesh_quantization'])]; });
  let js = Buffer.from(JSON.stringify(j)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]); const data = Buffer.concat(chunks), h = Buffer.alloc(20), h2 = Buffer.alloc(8);
  h.write('glTF', 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + js.length + data.length, 8); h.writeUInt32LE(js.length, 12); h.write('JSON', 16); h2.writeUInt32LE(data.length, 0); h2.write('BIN\0', 4);
  fs.writeFileSync(path.join(out, f), Buffer.concat([h, js, h2, data])); console.log(f, Math.round(b.length / 1024) + 'KB →', Math.round((28 + js.length + data.length) / 1024) + 'KB');
}
