// 준비는 build_avatar3d.mjs와 같음. ADV=<adventures 폴더> SKEL=<skeletons 폴더> OUT=web/avatar3d/ node scripts/build_weapons3d.mjs
// 여러 캐릭터 무기 모델을 한 파일(weapons.glb)로: 각 무기는 이름이 붙은 노드 하나, 손잡이가 원점, +Y 방향
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, mergeDocuments, unpartition } from '@gltf-transform/functions';
import fs from 'fs';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const AD = (process.env.ADV || '../adv') + '/addons/kaykit_character_pack_adventures/Assets/gltf/';
const SK = (process.env.SKEL || '../skel') + '/addons/kaykit_character_pack_skeletons/Assets/gltf/';
const OUT = process.env.OUT || '/home/claude/englishtracking/web/avatar3d/';
const LIST = [[AD, 'axe_1handed'], [AD, 'axe_2handed'], [AD, 'dagger'], [AD, 'wand'], [AD, 'shield_square'], [AD, 'shield_round_barbarian'],
  [SK, 'Skeleton_Blade'], [SK, 'Skeleton_Staff'], [SK, 'Skeleton_Crossbow'], [SK, 'Skeleton_Shield_Small_A']];
const doc = await io.read(LIST[0][0] + LIST[0][1] + '.gltf');
const root = doc.getRoot(); const main = root.listScenes()[0];
main.listChildren().forEach((n) => n.setName(LIST[0][1]));
for (const [d, n] of LIST.slice(1)) {
  mergeDocuments(doc, await io.read(d + n + '.gltf'));
  for (const sc of root.listScenes().slice(1)) { for (const c of sc.listChildren()) { c.setName(n); sc.removeChild(c); main.addChild(c); } sc.dispose(); }
}
root.setDefaultScene(main);
await doc.transform(dedup(), prune(), unpartition());
const out = OUT + 'weapons.glb'; await io.write(out, doc);
console.log('weapons.glb', (fs.statSync(out).size / 1024).toFixed(0) + 'KB', main.listChildren().map((c) => c.getName()).join(','));
