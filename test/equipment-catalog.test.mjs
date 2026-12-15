import assert from 'node:assert/strict';
import test from 'node:test';
import {bindEquipmentCatalog} from '../skills/asset-3d-pipeline/scripts/equipment-catalog.mjs';

function setup(change=()=>{},missing='') {
  const data={heroTypes:{a:'pair'},types:{pair:{left:'arm',right:'palm'}},
    models:{plate:{side:'left'},item:{side:'right'}},entries:[
      {id:'both',type:'pair',hands:{right:'item',left:'plate'},profile:'carry'},
      {id:'one',type:'pair',hands:{right:'item'}},
      {id:'none',type:'pair',hands:{}},
      {id:'foreign',type:'other',hands:{}}]};
  change(data);
  const calls=[];
  const api=bindEquipmentCatalog(data,'a',{arm:'left',palm:'right'},id=>id===missing?null:{id},
    {replaceLoadout:set=>calls.push(set)});
  return {api,calls};
}
test('catalog resolves per hero and clears omitted hands in one swap',()=>{
  const {api,calls}=setup();
  assert.deepEqual(api.options.map(o=>o.id),['both','one','none']);
  assert.equal(api.equip('both'),'carry');
  api.equip('one');api.equip('none');
  assert.deepEqual(calls,[{left:{id:'plate',scale:1},right:{id:'item',scale:1}},{right:{id:'item',scale:1}},{}]);
  assert.throws(()=>api.equip('foreign'));assert.equal(calls.length,3);
});
test('missing second model prevents partial changes',()=>{
  const {api,calls}=setup(undefined,'plate');
  api.equip('one');assert.throws(()=>api.equip('both'),/Missing/);assert.equal(calls.length,1);
});
test('invalid catalog data cannot swap sides or shadow IDs',()=>{
  assert.throws(()=>setup(d=>d.types.pair.right='arm'),/socket/);
  assert.throws(()=>setup(d=>d.entries[0].hands.left='item'),/model/);
  assert.throws(()=>setup(d=>d.entries[2].id='both'),/duplicate/);
  assert.throws(()=>setup(d=>d.models.item.scale=NaN),/scale/);
});
