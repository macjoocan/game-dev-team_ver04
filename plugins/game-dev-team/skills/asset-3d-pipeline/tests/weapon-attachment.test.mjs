// Run with node --test. Set GAME_DEV_THREE_ROOT to a project's installed three package
// when this repository is separate from the game. A missing dependency fails the run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

if (process.env.GAME_DEV_THREE_ROOT) {
  const at = file => pathToFileURL(path.resolve(process.env.GAME_DEV_THREE_ROOT, file)).href;
  const aliases = {
    three: at('build/three.module.js'),
    'three/addons/utils/SkeletonUtils.js': at('examples/jsm/utils/SkeletonUtils.js')
  };
  const hook = `const aliases=${JSON.stringify(aliases)};export function resolve(s,c,next){return Object.hasOwn(aliases,s)?{url:aliases[s],shortCircuit:true}:next(s,c)}`;
  register('data:text/javascript,' + encodeURIComponent(hook), import.meta.url);
}
const T = await import('three');
const { createWeaponAttachments } = await import('../scripts/weapon-attachment.mjs');

function close(a, b, tolerance = 1e-8) {
  assert.equal(a.length, b.length);
  for (let i = 0; i < a.length; i++) {
    assert.ok(Math.abs(a[i] - b[i]) <= tolerance, `component ${i}: ${a[i]} vs ${b[i]}`);
  }
}

function fixture() {
  const actor = new T.Group();
  actor.position.set(4, 2, -1);
  actor.rotation.set(.1, .7, -.3);
  actor.scale.setScalar(1.1865);
  const right = new T.Bone(), left = new T.Bone(), shieldAnchor = new T.Object3D();
  right.name = 'RightHand';
  left.name = 'lowerarm_l';
  shieldAnchor.name = 'shield_attach_l';
  right.position.set(.5, 1.2, .1);
  left.position.set(-.5, 1.05, .12);
  left.add(shieldAnchor);
  shieldAnchor.position.set(0, -.1, .25);
  actor.add(right, left);
  return {actor, right, left, shieldAnchor};
}

function weapon(id) {
  const template = new T.Group(), frame = new T.Group(), grip = new T.Object3D();
  template.scale.setScalar(.8);
  frame.position.set(.12, -.08, .22);
  frame.rotation.set(.5, .1, -.3);
  grip.name = 'GripMarker';
  grip.position.set(.05, .1, -.02);
  grip.rotation.set(.17, -.23, .3);
  const tip = new T.Mesh(new T.BoxGeometry(.01, .02, .35), new T.MeshBasicMaterial());
  tip.name = 'Tip';
  tip.position.z = .52;
  frame.add(grip, tip);
  template.add(frame);
  template.updateMatrixWorld(true);
  return {id, template, grip: grip.name};
}

function worldPoint(node) { return node.getWorldPosition(new T.Vector3()); }
function axes(node) {
  node.updateWorldMatrix(true, false);
  const z = new T.Vector3().setFromMatrixColumn(node.matrixWorld, 2).normalize();
  const y = new T.Vector3().setFromMatrixColumn(node.matrixWorld, 1);
  const x = y.cross(z).normalize();
  return [z, z.clone().cross(x).normalize()];
}
function aligned(entry, socket) {
  close(worldPoint(entry.grip).toArray(), worldPoint(socket).toArray());
  const goal = axes(socket), actual = axes(entry.grip);
  for (let i = 0; i < 2; i++) close(actual[i].toArray(), goal[i].toArray());
}
function pose(node) { return [...node.position.toArray(), ...node.quaternion.toArray(), ...node.scale.toArray()]; }

test('named/anatomical attachment follows a running animation and preserves its keys, hand pose and asset size', () => {
  assert.equal(T.REVISION, '186', 're-run this integration test with the project Three.js r186');
  const {actor, right, left, shieldAnchor} = fixture();
  const clip = new T.AnimationClip('Swing', 1, [new T.NumberKeyframeTrack('RightHand.position[y]', [0, 1], [1.2, 1.7])]);
  const mixer = new T.AnimationMixer(actor);
  mixer.clipAction(clip).play();
  const keys = Array.from(clip.tracks[0].values);
  const sockets = createWeaponAttachments(actor, {
    right:{bone:'RightHand', position:[.025, .07, -.03]}, left:{bone:shieldAnchor}
  });
  const item = weapon('sword'), authoredPose = pose(item.template);
  const nativeLength = worldPoint(item.template.getObjectByName('Tip')).distanceTo(worldPoint(item.template.getObjectByName(item.grip)));
  for (const t of [.1, .45, .9]) {
    mixer.setTime(t);
    actor.updateMatrixWorld(true);
    const before = [pose(right), pose(left)], clock = mixer.time;
    const entry = sockets.equip('right', {...item, scale:1.3});
    aligned(entry, sockets.getSocket('right'));
    const mountedLength = worldPoint(entry.model.getObjectByName('Tip')).distanceTo(worldPoint(entry.grip));
    close([mountedLength], [nativeLength * actor.scale.x * 1.3]);
    assert.deepEqual([pose(right), pose(left)], before);
    assert.deepEqual(Array.from(clip.tracks[0].values), keys);
    assert.equal(clock, mixer.time);
  }
  assert.deepEqual(pose(item.template), authoredPose);
  assert.equal(item.template.parent, null);
  assert.equal(sockets.getSocket('left').parent, shieldAnchor);
});

test('A/B/A, repeat ID, individual removal, and independent sockets on the same bone', () => {
  const {actor, right} = fixture();
  const sockets = createWeaponAttachments(actor, {near:{bone:right}, far:{bone:right,position:[.3, 0, 0]}});
  const sword = weapon('sword'), dagger = weapon('dagger');
  const a = sockets.equip('near', sword);
  assert.equal(sockets.equip('near', {...sword}), a);
  const other = sockets.equip('far', sword);
  assert.notEqual(a.root, other.root);
  assert.notEqual(a.model.getObjectByName('Tip'), other.model.getObjectByName('Tip'));
  assert.equal(a.model.getObjectByName('Tip').geometry, other.model.getObjectByName('Tip').geometry);
  const b = sockets.equip('near', dagger);
  assert.equal(a.root.parent, null);
  assert.equal(sockets.get('far'), other);
  assert.equal(sockets.getSocket('far').children.length, 1);
  const again = sockets.equip('near', sword);
  assert.notEqual(again.root, a.root);
  assert.equal(b.root.parent, null);
  assert.equal(sockets.getSocket('near').children.length, 1);
  aligned(again, sockets.getSocket('near'));
  aligned(other, sockets.getSocket('far'));
  assert.equal(sockets.unequip('near'), again);
  assert.equal(sockets.unequip('near'), null);
  assert.equal(sockets.get('far'), other);
});

test('snapshot loadout swaps sword and shield, one-sided variants and empty hands', () => {
  const {actor, right} = fixture(), oldChild = new T.Object3D();
  right.add(oldChild);
  const sockets = createWeaponAttachments(actor, {right:{bone:right}, left:{bone:'shield_attach_l'}});
  const sword = weapon('sword'), shield = weapon('shield'), heavy = weapon('heavy');
  const both = sockets.replaceLoadout({right:sword, left:shield});
  const r = sockets.replaceLoadout({right:{...heavy, scale:1.3}});
  assert.equal(r.left, null);
  assert.equal(both.right.root.parent, null);
  assert.equal(both.left.root.parent, null);
  assert.equal(sockets.get('right').id, 'heavy');
  const l = sockets.replaceLoadout({right:null, left:shield});
  assert.equal(l.right, null);
  aligned(l.left, sockets.getSocket('left'));
  assert.equal(r.right.root.parent, null);
  assert.equal(sockets.replaceLoadout({left:shield}).left, l.left);
  const full = sockets.replaceLoadout({right:sword, left:shield});
  assert.equal(full.left, l.left);
  assert.deepEqual(sockets.replaceLoadout({}), {right:null, left:null});
  sockets.dispose();
  sockets.dispose();
  assert.equal(sockets.get('right'), null);
  assert.equal(sockets.getSocket('left'), null);
  assert.deepEqual(right.children, [oldChild]);
  assert.throws(() => sockets.equip('right', heavy), /disposed/);
});

test('invalid second slot or conflicting ID leaves both equipped roots intact', () => {
  const {actor, right} = fixture();
  const sockets = createWeaponAttachments(actor, {right:{bone:right}, left:{bone:'shield_attach_l'}});
  const sword=weapon('sword'), shield=weapon('shield'), heavy=weapon('heavy');
  const loaded=sockets.replaceLoadout({right:sword,left:shield});
  const duplicate=weapon('duplicate');
  const marker=new T.Group(); marker.name=duplicate.grip; duplicate.template.add(marker);
  const singular=weapon('singular'); singular.template.scale.x=0;
  for (const bad of [{...shield, grip:'other'}, {...shield, scale:1.3}, {...shield, template:weapon('second').template},
      duplicate, singular, {...heavy,grip:'not present'}, {...heavy,scale:-1}, {...heavy,scale:Infinity}]) {
    assert.throws(() => sockets.replaceLoadout({right:heavy,left:bad}));
    assert.equal(sockets.get('right'), loaded.right); assert.equal(sockets.get('left'), loaded.left);
    assert.equal(sockets.getSocket('right').children[0], loaded.right.root);
    assert.equal(sockets.getSocket('left').children[0], loaded.left.root);
  }
  assert.throws(() => sockets.replaceLoadout({right:heavy,typo:null}), /unknown/);
  assert.throws(() => sockets.equip('right',{id:'x',template:actor,grip:'RightHand'}), /separate/);
  assert.throws(() => sockets.replaceLoadout([]));
  assert.equal(sockets.get('right'), loaded.right);
  assert.equal(sockets.get('left'), loaded.left);
});

test('all socket definitions validate before changing a bone, including named helper nodes', () => {
  const {actor, right} = fixture();
  for (const bad of [{bone:'missing'}, {bone:new T.Bone()}, {bone:right,scale:-1},
      {bone:right,position:[0,NaN,0]}, {bone:right,quaternion:[0,0,0,0]}]) {
    assert.throws(() => createWeaponAttachments(actor,{right:{bone:right},left:bad}));
    assert.equal(right.children.length,0);
  }
  const duplicate=new T.Bone();duplicate.name='RightHand';actor.add(duplicate);
  assert.throws(() => createWeaponAttachments(actor,{right:{bone:'RightHand'}}),/matched 2/);
});

test('a Three child listener rejecting the second install restores both old parents and IDs', () => {
  const {actor} = fixture();
  const sockets = createWeaponAttachments(actor,{right:{bone:'RightHand'},left:{bone:'shield_attach_l'}});
  const original = sockets.replaceLoadout({right:weapon('sword'),left:weapon('shield')});
  sockets.getSocket('left').addEventListener('childadded', e => {
    if (e.child.name === 'EquippedWeapon/rejected') throw new Error('observer rejected attachment');
  });
  assert.throws(() => sockets.replaceLoadout({right:weapon('dagger'),left:weapon('rejected')}), /observer rejected/);
  for (const slot of ['right','left']) {
    assert.equal(sockets.get(slot),original[slot]);
    assert.deepEqual(sockets.getSocket(slot).children,[original[slot].root]);
  }
});

test('left-authored grip aligns without reflection; nonuniform template scale keeps its shape', () => {
  const {actor} = fixture();
  const sockets=createWeaponAttachments(actor,{left:{bone:'shield_attach_l'}});
  const shield=weapon('shield');
  shield.template.scale.set(2,1,.5);
  const marker=new T.Group();marker.name='LeftGrip'; marker.rotation.set(.2,.4,Math.PI/2);
  marker.position.set(-.08,0,.17);
  shield.template.children[0].add(marker);
  shield.template.updateMatrixWorld(true);
  const before=worldPoint(shield.template.getObjectByName('Tip')).distanceTo(worldPoint(marker));
  const left=sockets.equip('left',{...shield,grip:marker.name});
  aligned(left,sockets.getSocket('left'));
  const after=worldPoint(left.model.getObjectByName('Tip')).distanceTo(worldPoint(left.grip));
  close([after],[before*actor.scale.x]);
  assert.ok(left.root.matrix.determinant()>0);
});

test('skinned weapon instances have private skeletons; an incomplete source skeleton is rejected', () => {
  const {actor,right}=fixture();
  const sockets=createWeaponAttachments(actor,{a:{bone:right},b:{bone:right}});
  const item=weapon('chain'), bone=new T.Bone(), skinned=new T.SkinnedMesh(new T.BufferGeometry(),new T.MeshBasicMaterial());
  skinned.name='Chain'; skinned.add(bone); skinned.bind(new T.Skeleton([bone]));item.template.add(skinned);
  const {a,b}=sockets.replaceLoadout({a:item,b:item});
  const skeletonA=a.model.getObjectByName('Chain').skeleton, skeletonB=b.model.getObjectByName('Chain').skeleton;
  assert.notEqual(skeletonA,skeletonB);assert.notEqual(skeletonA.bones[0],bone);assert.notEqual(skeletonA.bones[0],skeletonB.bones[0]);
  const bad=weapon('bad'), dangling=new T.SkinnedMesh(new T.BufferGeometry(),new T.MeshBasicMaterial());
  dangling.bind(new T.Skeleton([new T.Bone()]));bad.template.add(dangling);
  assert.throws(()=>sockets.equip('a',bad),/skeleton/);assert.equal(sockets.get('a'),a);
});

function countDisposals(resource) {
  const record = {count:0};
  resource.addEventListener('dispose', () => record.count++);
  return record;
}

function skinnedWeapon(id) {
  const spec = weapon(id);
  const skin = new T.SkinnedMesh(new T.BufferGeometry(), new T.MeshBasicMaterial());
  skin.name = 'Skin';
  const bone = new T.Bone();
  skin.add(bone);
  skin.bind(new T.Skeleton([bone]));
  spec.template.add(skin);
  skin.skeleton.computeBoneTexture();
  const shared = [skin.skeleton.boneTexture, skin.geometry, skin.material].map(countDisposals);
  const copies = [];
  const originalClone = skin.skeleton.clone;
  skin.skeleton.clone = function () {
    const clone = originalClone.call(this);
    // Allocate exactly the DataTexture the renderer would allocate on first use.
    // Doing it during staging also makes failed candidate cleanup observable.
    clone.computeBoneTexture();
    copies.push({skeleton:clone, texture:clone.boneTexture, disposal:countDisposals(clone.boneTexture)});
    return clone;
  };
  return {spec, skin, shared, copies};
}

test('committed swaps and teardown release each retired bone texture once and preserve shared assets', () => {
  const {actor, right} = fixture();
  const mounts = createWeaponAttachments(actor, {a:{bone:right}, b:{bone:right}});
  const first = skinnedWeapon('first'), second = skinnedWeapon('second');
  const pair = mounts.replaceLoadout({a:first.spec, b:first.spec});
  assert.equal(mounts.equip('a', first.spec), pair.a);
  assert.equal(first.copies.length, 2);
  assert.notEqual(first.copies[0].texture, first.copies[1].texture);
  mounts.equip('a', second.spec);
  assert.equal(first.copies[0].disposal.count, 1);
  assert.equal(first.copies[0].skeleton.boneTexture, null);
  assert.equal(first.copies[1].disposal.count, 0);
  assert.equal(mounts.unequip('a').id, second.spec.id);
  assert.equal(second.copies[0].disposal.count, 1);
  assert.equal(mounts.unequip('a'), null);
  mounts.dispose();
  mounts.dispose();
  assert.deepEqual(first.copies.map(copy => copy.disposal.count), [1, 1]);
  assert.deepEqual(second.copies.map(copy => copy.disposal.count), [1]);
  assert.ok([...first.shared, ...second.shared].every(record => record.count === 0));
});

test('failed staging and callback rollback release all prepared textures and keep live weapons rendered', () => {
  const {actor, right} = fixture();
  const mounts = createWeaponAttachments(actor, {a:{bone:right}, b:{bone:right}});
  const active = skinnedWeapon('active'), staged = skinnedWeapon('staged'), invalid = skinnedWeapon('invalid');
  const original = mounts.replaceLoadout({a:active.spec, b:active.spec});
  assert.throws(() => mounts.replaceLoadout({a:staged.spec, b:{...invalid.spec, grip:'absent'}}), /matched 0/);
  assert.deepEqual(staged.copies.map(copy => copy.disposal.count), [1]);
  assert.deepEqual(invalid.copies.map(copy => copy.disposal.count), [1]);
  assert.throws(() => mounts.replaceLoadout({a:active.spec, b:{...invalid.spec, grip:'absent'}}), /matched 0/);
  mounts.getSocket('b').addEventListener('childadded', event => {
    if (event.child.name === 'EquippedWeapon/invalid') throw new Error('reject staged item');
  });
  assert.throws(() => mounts.replaceLoadout({a:staged.spec, b:invalid.spec}), /reject staged item/);
  assert.deepEqual(staged.copies.map(copy => copy.disposal.count), [1, 1]);
  assert.deepEqual(invalid.copies.map(copy => copy.disposal.count), [1, 1, 1]);
  assert.deepEqual(active.copies.map(copy => copy.disposal.count), [0, 0]);
  for (const side of ['a', 'b']) {
    assert.equal(mounts.get(side), original[side]);
    assert.deepEqual(mounts.getSocket(side).children, [original[side].root]);
  }
  assert.ok([...active.shared, ...staged.shared, ...invalid.shared].every(record => record.count === 0));
  mounts.dispose();
  assert.deepEqual(active.copies.map(copy => copy.disposal.count), [1, 1]);
});

test('borrowed template bone texture stays alive if explicitly bound to an instance', () => {
  const {actor, right} = fixture();
  const mounts = createWeaponAttachments(actor, {right:{bone:right}});
  const item = skinnedWeapon('borrowed');
  const clone = mounts.equip('right', item.spec).model.getObjectByName('Skin').skeleton;
  clone.dispose();
  const borrowed = item.skin.skeleton.boneTexture;
  clone.boneTexture = borrowed;
  mounts.dispose();
  assert.equal(clone.boneTexture, null);
  assert.equal(item.skin.skeleton.boneTexture, borrowed);
  assert.ok(item.shared.every(record => record.count === 0));
  assert.equal(item.copies[0].disposal.count, 1);
});

test('socket installation rolls back child events and independent controllers can share an anchor', () => {
  const {actor, right, left} = fixture();
  const oldChildren = [...left.children];
  const reject = () => { throw new Error('reject socket'); };
  left.addEventListener('childadded', reject);
  assert.throws(() => createWeaponAttachments(actor, {a:{bone:right}, b:{bone:left}}), /reject socket/);
  assert.deepEqual(right.children, []);
  assert.deepEqual(left.children, oldChildren);
  left.removeEventListener('childadded', reject);
  const first = createWeaponAttachments(actor, {a:{bone:right}});
  const second = createWeaponAttachments(actor, {a:{bone:right}});
  const other = second.equip('a', weapon('other'));
  first.dispose();
  assert.deepEqual(right.children, [second.getSocket('a')]);
  assert.deepEqual(second.getSocket('a').children, [other.root]);
  second.dispose();
  assert.deepEqual(right.children, []);
});

test('teardown finishes all slots even if disposal and socket observers throw', () => {
  const {actor, right} = fixture();
  const mounts = createWeaponAttachments(actor, {a:{bone:right}, b:{bone:right}});
  const item = skinnedWeapon('item');
  mounts.replaceLoadout({a:item.spec, b:item.spec});
  item.copies[0].texture.addEventListener('dispose', () => { throw new Error('texture observer'); });
  right.addEventListener('childremoved', () => { throw new Error('socket observer'); });
  assert.throws(() => mounts.dispose(), AggregateError);
  assert.deepEqual(right.children, []);
  assert.equal(mounts.getSocket('a'), null);
  assert.equal(mounts.get('b'), null);
  assert.deepEqual(item.copies.map(copy => copy.disposal.count), [1, 1]);
  assert.ok(item.copies.every(copy => copy.skeleton.boneTexture === null));
  assert.ok(item.shared.every(record => record.count === 0));
  mounts.dispose();
});

test('reentrant scene listeners cannot allocate or replace weapons inside another swap', () => {
  const {actor, right} = fixture();
  const mounts = createWeaponAttachments(actor, {a:{bone:right}, b:{bone:right}});
  const first = skinnedWeapon('first'), nested = skinnedWeapon('nested');
  mounts.getSocket('a').addEventListener('childadded', () => mounts.equip('b', nested.spec));
  assert.throws(() => mounts.equip('a', first.spec), /already in progress/);
  assert.equal(nested.copies.length, 0);
  assert.deepEqual(first.copies.map(copy => copy.disposal.count), [1]);
  assert.equal(mounts.get('a'), null);
  assert.equal(mounts.get('b'), null);
  mounts.dispose();
});
