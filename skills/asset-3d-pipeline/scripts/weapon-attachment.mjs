import { Group, Matrix4, Vector3 } from 'three';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

function nonempty(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${label} must be a nonempty string`);
  return value;
}

function finiteTuple(value, fallback, label) {
  const tuple = value === undefined ? fallback : value;
  if (!(Array.isArray(tuple) || ArrayBuffer.isView(tuple)) ||
      tuple.length !== fallback.length || !Array.from(tuple).every(Number.isFinite)) {
    throw new TypeError(`${label} must have ${fallback.length} finite components`);
  }
  return tuple;
}

function uniqueNode(root, name, label) {
  const matches = [];
  root.traverse(node => {
    if (node.name === name) matches.push(node);
  });
  if (matches.length !== 1) throw new Error(`${label} "${name}" matched ${matches.length} nodes`);
  return matches[0];
}

function inside(node, root) {
  for (let current = node; current; current = current.parent) if (current === root) return true;
  return false;
}

function boneFor(character, bone) {
  if (typeof bone === 'string') return uniqueNode(character, nonempty(bone, 'bone'), 'bone');
  if (!bone?.isObject3D || !inside(bone, character)) throw new Error('bone must belong to the character');
  return bone;
}

function makeSocket(slot, description) {
  const socket = new Group();
  socket.name = `WeaponSocket/${slot}`;
  socket.position.fromArray(finiteTuple(description.position, [0, 0, 0], 'position'));
  socket.quaternion.fromArray(finiteTuple(description.quaternion, [0, 0, 0, 1], 'quaternion'));
  const size = description.scale;
  const scale = finiteTuple(typeof size === 'number' ? [size, size, size] : size, [1, 1, 1], 'scale');
  const lengthSq = socket.quaternion.lengthSq();
  if (!Number.isFinite(lengthSq) || lengthSq < 1e-24 || Array.from(scale).some(x => x <= 0)) {
    throw new RangeError('socket rotation must be valid and scale must be positive');
  }
  socket.quaternion.normalize();
  socket.scale.fromArray(scale);
  socket.updateMatrix();
  return socket;
}

function alignWeapon(model, markerName, id, scale) {
  const grip = uniqueNode(model, markerName, 'grip');
  const root = new Group();
  root.name = `EquippedWeapon/${id}`;
  root.add(model);
  root.updateWorldMatrix(false, true); // Root is still detached, so this is the marker's template-space transform.
  const e = grip.matrixWorld.elements;
  const columnProduct = Math.hypot(e[0], e[1], e[2]) * Math.hypot(e[4], e[5], e[6]) * Math.hypot(e[8], e[9], e[10]);
  if (!e.every(Number.isFinite) || !Number.isFinite(columnProduct) || !columnProduct ||
      Math.abs(grip.matrixWorld.determinant()) <= 1e-12 * columnProduct) {
    throw new Error('grip transform must be finite and invertible');
  }
  // Align the inverse of the rigid grip frame. Asset units and inherited model
  // scale stay in the mesh. For shear, use authored +Z forward and projected +Y up.
  const forward = new Vector3().setFromMatrixColumn(grip.matrixWorld, 2).normalize();
  const up = new Vector3().setFromMatrixColumn(grip.matrixWorld, 1).normalize();
  const right = new Vector3().crossVectors(up, forward).normalize();
  up.crossVectors(forward, right).normalize();
  const frame = new Matrix4().makeBasis(right, up, forward).copyPosition(grip.matrixWorld);
  root.matrixAutoUpdate = false;
  root.matrix.makeScale(scale, scale, scale).multiply(frame.invert());
  if (!root.matrix.elements.every(Number.isFinite)) throw new RangeError('weapon transform exceeds the supported range');
  root.matrixWorldNeedsUpdate = true;
  return Object.freeze({ id, root, model, grip });
}

function releaseEntries(entries, ...errors) {
  for (const entry of entries) {
    try { entry?.release(); } catch (error) { errors.push(error); }
  }
  if (errors.length === 1) throw errors[0];
  if (errors.length) throw new AggregateError(errors, 'weapon attachment operations failed');
}

function stageWeapon(template, markerName, id, scale) {
  const sources = new Set();
  template.traverse(node => {
    if (!node.isSkinnedMesh) return;
    if (!node.skeleton?.bones.length || node.skeleton.bones.some(b => !inside(b, template))) {
      throw new Error('the template must contain its skinned weapon skeleton');
    }
    sources.add(node.skeleton);
  });
  const model = cloneSkeleton(template);
  const owned = new Set();
  model.traverse(node => {
    if (node.isSkinnedMesh && !sources.has(node.skeleton)) owned.add(node.skeleton);
  });
  function release() {
    if (!owned.size) return;
    // SkeletonUtils gives each clone its own Skeleton. Three creates the bone
    // texture lazily when rendering. Geometry, material and source textures are shared.
    const protectedTextures = new Set([...sources].map(skeleton => skeleton.boneTexture));
    const errors = [];
    for (const skeleton of owned) {
      const texture = skeleton.boneTexture;
      if (texture && !protectedTextures.has(texture)) {
        protectedTextures.add(texture);
        try { skeleton.dispose(); } catch (error) { errors.push(error); }
      }
      skeleton.boneTexture = null;
    }
    owned.clear();
    if (errors.length) throw new AggregateError(errors, 'weapon skeleton cleanup failed');
  }
  try {
    return { value: alignWeapon(model, markerName, id, scale), release };
  } catch (error) {
    releaseEntries([{release}], error);
  }
}

/**
 * Create independent sockets under character bones or named helper nodes.
 * Each description takes {bone, position?, quaternion?, scale?} in that bone's local space.
 * equip(slot,{id,template,grip,scale?}) clones the supplied Object3D and aligns its named,
 * static marker to the socket. Optional positive scale acts around the grip. Template
 * units and shared materials/geometry are preserved. Left and right use authored grips.
 * replaceLoadout({right:weapon,left:shield}) treats omitted or null slots as empty.
 * A replaced or removed instance is retired. Equip its template to render it again.
 * The controller releases only its clones' bone textures. Caller-owned assets stay valid.
 */
export function createWeaponAttachments(character, definitions) {
  if (!character?.isObject3D || !definitions || typeof definitions !== 'object' || Array.isArray(definitions)) {
    throw new TypeError('expected a character Object3D and a socket description map');
  }
  const slots = new Map();
  for (const [key, description] of Object.entries(definitions)) {
    nonempty(key, 'slot');
    if (!description || typeof description !== 'object') throw new TypeError('invalid socket description');
    slots.set(key, {
      bone: boneFor(character, description.bone),
      socket: makeSocket(key, description),
      equipped: null
    });
  }
  if (!slots.size) throw new Error('at least one socket is required');
  // Resolve every description before attaching anything to a shared game character.
  try {
    for (const {bone, socket} of slots.values()) bone.add(socket);
  } catch (error) {
    const errors = [error];
    for (const {socket} of slots.values()) {
      try { socket.removeFromParent(); } catch (cause) { errors.push(cause); }
    }
    if (errors.length > 1) throw new AggregateError(errors, 'weapon socket creation and rollback callbacks failed');
    throw error;
  }
  let disposed = false;
  let changing = false;

  function exclusive(operation) {
    if (changing) throw new Error('a weapon attachment change is already in progress');
    changing = true;
    try { return operation(); } finally { changing = false; }
  }

  function slotAt(name) {
    const slot = slots.get(name);
    if (!slot) throw new RangeError(`unknown weapon socket: ${String(name)}`);
    return slot;
  }

  function prepare(slot, description) {
    const id = nonempty(description?.id, 'id');
    const marker = nonempty(description.grip, 'grip');
    const scale = description.scale === undefined ? 1 : description.scale;
    if (!Number.isFinite(scale) || scale <= 0) throw new RangeError('weapon scale must be a positive number');
    const template = description.template;
    if (!template?.isObject3D || inside(slot.bone, template)) {
      throw new TypeError('expected a weapon template separate from this attachment bone');
    }
    const current = slot.equipped;
    if (current?.value.id === id) {
      if (current.template !== template || current.marker !== marker || current.scale !== scale) {
        throw new Error(`equipped ID "${id}" already identifies a different template, marker or scale`);
      }
      return current;
    }
    return { ...stageWeapon(template, marker, id, scale), template, marker, scale };
  }

  function commit(updates) {
    const changes = updates.filter(([slot, next]) => slot.equipped !== next);
    const previousEntries = changes.map(([slot]) => slot.equipped);
    try {
      for (const [slot, next] of changes) {
        if (next) slot.socket.add(next.value.root);
        if (slot.equipped) slot.equipped.value.root.removeFromParent();
        slot.socket.updateWorldMatrix(true, true);
      }
      for (const [slot, next] of changes) slot.equipped = next;
    } catch (error) {
      // Three dispatches synchronous child events after updating the graph. An
      // observer can throw on the last addition while both old slot records still exist.
      const rollbackErrors = [];
      for (const [slot, next] of changes.reverse()) {
        const previous = slot.equipped?.value.root;
        try {
          if (next?.value.root.parent === slot.socket) slot.socket.remove(next.value.root);
        } catch (cause) { rollbackErrors.push(cause); }
        try {
          if (previous && previous.parent !== slot.socket) slot.socket.add(previous);
        } catch (cause) { rollbackErrors.push(cause); }
      }
      const failure = rollbackErrors.length ? new AggregateError([error, ...rollbackErrors], 'weapon change and rollback callbacks failed') : error;
      releaseEntries(changes.map(([, next]) => next), failure);
    }
    // Disposal happens after every slot commits. No observer can roll back to a retired instance.
    releaseEntries(previousEntries);
  }

  function equip(name, description) {
    if (disposed) throw new Error('weapon attachment controller has been disposed');
    const slot = slotAt(name);
    const next = prepare(slot, description);
    commit([[slot, next]]);
    return next.value;
  }

  function unequip(name) {
    const slot = slotAt(name);
    const previous = slot.equipped?.value ?? null;
    commit([[slot, null]]);
    return previous;
  }

  function replaceLoadout(weapons) {
    if (disposed) throw new Error('weapon attachment controller has been disposed');
    if (!weapons || (Object.getPrototypeOf(weapons) !== Object.prototype && Object.getPrototypeOf(weapons) !== null)) {
      throw new TypeError('expected a map of socket names to weapons or null');
    }
    for (const name of Object.keys(weapons)) slotAt(name);
    const prepared = new Map();
    try {
      for (const [name, slot] of slots) {
        const weapon = Object.hasOwn(weapons, name) ? weapons[name] : null;
        prepared.set(name, weapon === null ? null : prepare(slot, weapon));
      }
    } catch (error) {
      const staged = [...prepared].filter(([name, next]) => next !== slotAt(name).equipped);
      releaseEntries(staged.map(([, next]) => next), error);
    }
    // No live character node was modified while validating/cloning these templates.
    commit([...prepared].map(([name, next]) => [slotAt(name), next]));
    return Object.freeze(Object.fromEntries([...prepared].map(([name, next]) => [name, next?.value ?? null])));
  }

  return Object.freeze({
    get: name => slotAt(name).equipped?.value ?? null,
    getSocket: name => disposed ? null : slotAt(name).socket,
    equip: (name, weapon) => exclusive(() => equip(name, weapon)),
    unequip: name => exclusive(() => unequip(name)),
    replaceLoadout: weapons => exclusive(() => replaceLoadout(weapons)),
    dispose() {
      if (disposed) return;
      exclusive(() => {
        const allSlots = [...slots.values()];
        const errors = [];
        try {
          commit(allSlots.map(slot => [slot, null]));
        } catch (error) {
          if (allSlots.some(slot => slot.equipped)) throw error;
          errors.push(error); // Slot changes committed, but a texture disposal listener threw.
        }
        disposed = true;
        for (const slot of allSlots) {
          try { slot.socket.removeFromParent(); } catch (error) { errors.push(error); }
        }
        if (errors.length === 1) throw errors[0];
        if (errors.length) throw new AggregateError(errors, 'weapon attachment teardown callbacks failed');
      });
    }
  });
}
