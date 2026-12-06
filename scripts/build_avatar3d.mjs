// 3D 아바타 모델 만들기 (KayKit Adventurers·Skeletons, CC0)
// 준비: git clone KayKit-Character-Pack-Adventures-1.0, KayKit-Character-Pack-Skeletons-1.0 후
//   npm i @gltf-transform/core@4 @gltf-transform/functions@4 @gltf-transform/extensions@4
//   ADV=<adventures 폴더> SKEL=<skeletons 폴더> node scripts/build_avatar3d.mjs
// 3D 아바타 모델 다듬기: 쓰는 동작만 남기고, 해골 전사에게 도끼를 쥐여 주고, 파일을 줄임
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, resample, mergeDocuments, unpartition } from '@gltf-transform/functions';
import fs from 'fs';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const A = process.env.ADV + '/addons/kaykit_character_pack_adventures/Characters/gltf/';
const S = process.env.SKEL + '/addons/kaykit_character_pack_skeletons/';
const OUT = new URL('../web/avatar3d/', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });
const KEEP = ['Idle', 'Cheer', '2H_Melee_Idle'];
const jobs = [['knight', A + 'Knight.glb'], ['wizard', A + 'Mage.glb'], ['archer', A + 'Rogue_Hooded.glb'], ['monster', S + 'Characters/gltf/Skeleton_Warrior.glb']];
for (const [id, f] of jobs) {
  const doc = await io.read(f); const root = doc.getRoot();
  root.listAnimations().forEach((a) => { if (!KEEP.includes(a.getName())) a.dispose(); });
  if (id === 'monster') {
    const axe = await io.read(S + 'Assets/gltf/Skeleton_Axe.gltf');
    mergeDocuments(doc, axe);
    const scenes = root.listScenes(); const main = scenes[0];
    const hand = root.listNodes().find((n) => n.getName() === 'handslot.r');
    for (const sc of scenes.slice(1)) { for (const n of sc.listChildren()) { n.setName('Skeleton_Axe'); sc.removeChild(n); hand.addChild(n); } sc.dispose(); }
    root.setDefaultScene(main);
  }
  await doc.transform(resample(), dedup());
  // 쓰지 않는 데이터 지우기 (동작을 지운 뒤 남은 것)
  for (const a of root.listAccessors()) if (!a.listParents().some((x) => x.propertyType !== 'Root')) a.dispose();
  await doc.transform(prune(), unpartition());
  for (const a of root.listAccessors()) if (a.listParents().every((x) => x.propertyType === 'Root')) a.dispose();
  const out = OUT + id + '.glb';
  await io.write(out, doc);
  console.log(id, (fs.statSync(out).size / 1024).toFixed(0) + 'KB', root.listAnimations().map((a) => a.getName()).join(','));
}
// 한 번 더 읽어서 남은 찌꺼기 정리
for (const [id] of jobs) {
  const f = OUT + id + '.glb'; const d = await io.read(f); const r = d.getRoot();
  for (const a of r.listAccessors()) if (a.listParents().every((x) => x.propertyType === 'Root')) a.dispose();
  await io.write(f, d); console.log('final', id, (fs.statSync(f).size / 1024).toFixed(0) + 'KB');
}
