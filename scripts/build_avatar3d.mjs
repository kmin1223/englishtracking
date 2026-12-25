// 참고(2026-12): 지금 앱의 주인공 4종(knight·wizard·archer·monster.glb)은 blender/heroes_lp.blend에서, 몬스터(minion_lp·rogue_lp·mage_lp.glb)는
//   blender/monsters_lp.blend에서 내보낸 뒤 scripts/slim_glb.mjs로 줄인 것. 이 스크립트를 다시 돌리면 옛 KayKit 모양으로 덮어씀.
// 준비: git clone KayKit-Character-Pack-Adventures-1.0, KayKit-Character-Pack-Skeletons-1.0 후
//   npm i @gltf-transform/core@4 @gltf-transform/functions@4 @gltf-transform/extensions@4
//   ADV=<adventures 폴더> SKEL=<skeletons 폴더> OUT=web/avatar3d/ node scripts/build_avatar3d.mjs
// 3D 아바타·몬스터 모델 다듬기: 쓰는 동작만 남기고, 해골에게 무기를 쥐여 주고, 파일을 줄임
// 3D 아바타·몬스터 모델 다듬기: 쓰는 동작만 남기고, 해골에게 무기를 쥐여 주고, 파일을 줄임
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, resample, mergeDocuments, unpartition } from '@gltf-transform/functions';
import fs from 'fs';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const A = (process.env.ADV || '../adv') + '/addons/kaykit_character_pack_adventures/Characters/gltf/';
const S = (process.env.SKEL || '../skel') + '/addons/kaykit_character_pack_skeletons/';
const OUT = process.env.OUT || '/home/claude/englishtracking/web/avatar3d/';
fs.mkdirSync(OUT, { recursive: true });
const HERO = ['Idle', 'Cheer', '2H_Melee_Idle', 'Hit_A'];
const ENEMY = ['Idle_Combat', 'Hit_A', 'Death_A'];
// 몬스터 반격 동작
const EATK = { minion: '1H_Melee_Attack_Chop', rogue: '1H_Ranged_Shoot', mage: 'Spellcast_Shoot' };
// 몬스터 사냥 기술 동작 (캐릭터마다 4개)
const SKILL = {
  knight: ['1H_Melee_Attack_Slice_Diagonal', '2H_Melee_Attack_Chop', '2H_Melee_Attack_Spin', 'Spellcast_Raise'],
  wizard: ['Spellcast_Shoot', 'Spellcast_Long', 'Spellcast_Raise'],
  archer: ['2H_Ranged_Shoot', '2H_Ranged_Shooting', 'Throw', '2H_Ranged_Aiming'],
  monster: ['1H_Melee_Attack_Chop', '1H_Melee_Attack_Jump_Chop', '2H_Melee_Attack_Spinning', 'Spellcast_Summon'],
};
const jobs = [
  ['knight', A + 'Knight.glb', null, [...HERO, ...SKILL.knight]], ['wizard', A + 'Mage.glb', null, [...HERO, ...SKILL.wizard]], ['archer', A + 'Rogue_Hooded.glb', null, [...HERO, ...SKILL.archer]],
  ['monster', S + 'Characters/gltf/Skeleton_Warrior.glb', ['Skeleton_Axe', 'Skeleton_Shield_Large_A'], [...HERO, ...SKILL.monster]],
  ['enemy_minion', S + 'Characters/gltf/Skeleton_Minion.glb', 'Skeleton_Blade', [...ENEMY, EATK.minion]],
  ['enemy_rogue', S + 'Characters/gltf/Skeleton_Rogue.glb', 'Skeleton_Crossbow', [...ENEMY, EATK.rogue]],
  ['enemy_mage', S + 'Characters/gltf/Skeleton_Mage.glb', 'Skeleton_Staff', [...ENEMY, EATK.mage]],
];
const clean = (root) => { for (const a of root.listAccessors()) if (a.listParents().every((x) => x.propertyType === 'Root')) a.dispose(); };
for (const [id, f, weapon, keep] of jobs) {
  const doc = await io.read(f); const root = doc.getRoot();
  root.listAnimations().forEach((a) => { if (!keep.includes(a.getName())) a.dispose(); });
  // 무기: 첫째는 오른손, 둘째(방패)는 왼손
  for (const [k, wname] of (Array.isArray(weapon) ? weapon : weapon ? [weapon] : []).entries()) {
    const w = await io.read(S + 'Assets/gltf/' + wname + '.gltf');
    mergeDocuments(doc, w);
    const scenes = root.listScenes(); const main = scenes[0];
    const hand = root.listNodes().find((n) => n.getName() === (k === 0 ? 'handslot.r' : 'handslot.l'));
    for (const sc of scenes.slice(1)) { for (const n of sc.listChildren()) { n.setName(wname); sc.removeChild(n); hand.addChild(n); } sc.dispose(); }
    root.setDefaultScene(main);
  }
  await doc.transform(resample(), dedup());
  clean(root);
  await doc.transform(prune(), unpartition());
  const out = OUT + id + '.glb';
  await io.write(out, doc);
  const d2 = await io.read(out); clean(d2.getRoot()); await io.write(out, d2);
  console.log(id, (fs.statSync(out).size / 1024).toFixed(0) + 'KB', d2.getRoot().listAnimations().map((a) => a.getName()).join(','));
}
