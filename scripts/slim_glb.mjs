// 사용법: node scripts/slim_glb.mjs <Blender에서 내보낸.glb> web/avatar3d/<이름>.glb  (@gltf-transform 4 필요)
// 쓰지 않는 동작 채널(IK·조절용 뼈, 값이 변하지 않는 채널)을 지워 GLB를 줄임
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, resample, quantize, dedup } from '@gltf-transform/functions';
const [inp, out] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(inp); const root = doc.getRoot();
const useless = /IK|control|heel/;
let gone = 0, kept = 0;
const near = (a, b) => a.every((x, i) => Math.abs(x - b[i]) < 1e-4);
for (const anim of root.listAnimations()) {
  for (const ch of anim.listChannels()) {
    const node = ch.getTargetNode(); const path = ch.getTargetPath(); const s = ch.getSampler();
    if (!node || useless.test(node.getName())) { ch.dispose(); gone++; continue; }
    const o = s.getOutput(); const n = o.getCount(); const first = o.getElement(0, []);
    let constant = true;
    for (let i = 1; i < n && constant; i++) if (!near(o.getElement(i, []), first)) constant = false;
    const rest = path === 'translation' ? node.getTranslation() : path === 'rotation' ? node.getRotation() : path === 'scale' ? node.getScale() : null;
    // 값이 그대로이고 기본 자세와 같으면 빼도 됨 (다른 동작에서 돌아올 때 문제없도록 기본 자세와 같을 때만)
    if (constant && rest && near(first, rest)) { ch.dispose(); gone++; continue; }
    kept++;
  }
}
for (const s of root.listAnimations().flatMap((a) => a.listSamplers())) if (!s.listParents().some((p) => p.propertyType === 'AnimationChannel')) s.dispose();
await doc.transform(resample(), dedup(), quantize({ pattern: /^(?!POSITION)/ }) /* 위치는 그대로 둬서 무기 손잡이 기준점이 움직이지 않게 */, prune());
await io.write(out, doc);
console.log(out.split('/').pop(), 'channels removed', gone, 'kept', kept);
