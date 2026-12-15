// A catalog contains IDs and rig aliases only. Mesh ownership and replacement
// remain with createWeaponAttachments. No animation action is stopped here.
const sides = ['right','left'];
const known = (map,id) => typeof id==='string' && id.length>0 && map && Object.hasOwn(map,id);

export function bindEquipmentCatalog(data, hero, rig, model, mounts) {
  if (!known(data.heroTypes,hero)) throw Error('Unknown hero');
  const type=data.heroTypes[hero];
  if (!known(data.types,type)) throw Error('Unknown equipment type');
  const slots=data.types[type];
  for (const side of Object.keys(slots)) {
    if (!sides.includes(side) || !known(rig,slots[side]) || rig[slots[side]]!==side)
      throw Error('Unmapped or reversed socket for '+side);
  }
  const catalog=new Map(), ids=new Set();
  for (const row of data.entries) {
    if (!row || typeof row.id!=='string' || !row.id.trim() || ids.has(row.id))
      throw Error('Invalid or duplicate equipment ID');
    ids.add(row.id);
    if (row.type!==type) continue;
    if (!row.hands || Array.isArray(row.hands) || typeof row.hands!=='object')
      throw Error('Expected equipment hands');
    const plan={};
    for (const [side,key] of Object.entries(row.hands)) {
      if (!sides.includes(side) || !Object.hasOwn(slots,side)) throw Error('Invalid hand '+side);
      if (key===null) continue;
      if (!known(data.models,key) || data.models[key].side!==side) throw Error('Wrong model for '+side);
      const item=data.models[key];
      if (item.scale!==undefined && (!Number.isFinite(item.scale)||item.scale<=0)) throw Error('Invalid scale');
      plan[side]={key,scale:item.scale??1};
    }
    catalog.set(row.id,{id:row.id,label:row.label||row.id,profile:row.profile,plan});
  }
  return {
    options:[...catalog.values()].map(({id,label})=>({id,label})),
    equip(id) {
      if (!catalog.has(id)) throw Error('Unavailable equipment '+id);
      const {plan,profile}=catalog.get(id), resolved={};
      for (const [side,{key,scale}] of Object.entries(plan)) {
        const template=model(key);
        if (!template) throw Error('Missing equipment model '+key);
        resolved[side]={...template,scale};
      }
      // Validate both hands before the atomic swap. Omitted slots are cleared.
      mounts.replaceLoadout(resolved);
      return profile;
    }
  };
}
