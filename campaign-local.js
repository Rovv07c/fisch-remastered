export const catalogKeys=['conservation-days','custom-items','fish-rules','food-settings','mutations','regions','rods'];
export function migrateCatalog(s,read){const catalog={...(s.catalog||{})};for(const k of catalogKeys){if(Object.hasOwn(catalog,k))continue;const v=read(k);if(v!==undefined&&v!==null)catalog[k]=v;}return {...s,catalog};}
export function validateCampaign(s){if(!s||typeof s!=='object'||Array.isArray(s))throw Error('Campanha inválida.');for(const k of ['players','items','discoveries','species','manual'])if(!Array.isArray(s[k]))throw Error('Campo inválido: '+k);const w=s.world;if(!w||!/^\d{4}-\d{2}-\d{2}$/.test(w.day)||!Number.isFinite(Date.parse(w.day))||!Number.isInteger(w.round)||w.round<1||w.round>48)throw Error('Relógio inválido.');for(const k of ['players','items','species']){const ids=new Set();for(const x of s[k]){if(!x||typeof x.id!=='string'||!x.id||ids.has(x.id))throw Error('Identificador inválido ou repetido: '+k);ids.add(x.id);}}const players=new Set(s.players.map(p=>p.id));for(const i of s.items)if(!players.has(i.owner)||!Number.isSafeInteger(i.quantity)||i.quantity<1)throw Error('Item sem dono ou quantidade inválida.');if(s.catalog&& (typeof s.catalog!=='object'||Array.isArray(s.catalog)))throw Error('Catálogo inválido.');return s;}
export function exportCampaign(s){validateCampaign(s);return {format:'fisch-remastered-campaign',version:1,exportedAt:new Date().toISOString(),campaign:structuredClone(s)};}
export function importCampaign(raw){const b=typeof raw==='string'?JSON.parse(raw):raw;if(b?.format!=='fisch-remastered-campaign'||b.version!==1)throw Error('Formato de backup não reconhecido.');return structuredClone(validateCampaign(b.campaign));}
export function recipeFromRows(result,rows,definitions){const ids=new Set(definitions.map(d=>d.id)), recipe=Object.create(null);if(!ids.has(result))throw Error('Resultado inválido.');for(const {id,quantity} of rows){if(!ids.has(id)||id===result||!Number.isSafeInteger(quantity)||quantity<1)throw Error('Ingrediente inválido.');recipe[id]=(recipe[id]||0)+quantity;if(!Number.isSafeInteger(recipe[id]))throw Error('Quantidade excessiva.');}if(!Object.keys(recipe).length)throw Error('Adicione pelo menos um ingrediente.');return recipe;}

export function bindPlayerAccount(s,previousId,accountId){
 if(typeof accountId!=='string'||!accountId||s.players.some(p=>p.id===accountId))throw Error('A conta já está vinculada ou é inválida.');
 const p=s.players.find(p=>p.id===previousId);
 if(!p)throw Error('Ficha original indisponível.');
 p.id=accountId;
 for(const row of [...s.items,...s.discoveries,...(s.commerce?.requests??[]),...(s.commerce?.notices??[]),
  ...(s.expedition?.licenses??[]),...(s.expedition?.nets??[]),...(s.expedition?.log??[]),...(s.expedition?.properties??[]),
  ...Object.values(s.expedition?.scores??{}).flat()]){
  if(row.owner===previousId){row.owner=accountId;if(row.item?.owner===previousId)row.item.owner=accountId;}
 }
 for(const row of s.npc_relations??[])if(row.player_id===previousId)row.player_id=accountId;
 for(const map of [s.fishing,s.expedition?.locations,s.expedition?.journeys,s.expedition?.training,s.expedition?.dives]){
  if(!map||!Object.hasOwn(map,previousId))continue;
  Object.defineProperty(map,accountId,{value:map[previousId],enumerable:true,configurable:true,writable:true});
  delete map[previousId];
 }
 return p;
}
