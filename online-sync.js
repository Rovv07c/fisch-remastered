import {exportCampaign,importCampaign} from './campaign-local.js';
export async function rpc(client,name,args={}){const {data,error}=await client.rpc(name,args);if(error){const e=new Error(error.message||'Falha de comunicação.');e.code=error.code;throw e;}return data;}
export function makeSync(client){let revision=null,owner=null;return {
  reset(id){owner=id;revision=null;}, get revision(){return revision;},
  async read(){if(!owner)throw Error('Entre na conta primeiro.');const who=owner;const raw=await rpc(client,'fisch_v08_stage_read');if(who!==owner)throw Error('A conta mudou.');if(raw===null){revision=0;return null;}if(!Number.isSafeInteger(raw.revision)||raw.revision<1)throw Error('Revisão inválida.');const campaign=importCampaign(raw.payload);revision=raw.revision;return {campaign,revision,updatedAt:raw.updated_at};},
  async write(backup){if(!owner||revision===null)throw Error('Consulte o servidor antes de salvar.');const who=owner,expected=revision;const valid=exportCampaign(importCampaign(backup));try{const result=await rpc(client,'fisch_v08_stage_write',{expected_revision:expected,backup:valid});if(who!==owner)throw Error('A conta mudou.');if(!Number.isSafeInteger(result)||result!==expected+1)throw Error('Resposta de revisão inválida.');revision=result;return result;}catch(e){if(who===owner)revision=null;throw e;}},
  async player(){if(!owner)throw Error('Entre na conta primeiro.');const who=owner;const rows=await rpc(client,'fisch_v08_player_read');if(who!==owner)throw Error('A conta mudou.');if(!Array.isArray(rows))throw Error('Resposta inválida.');return rows;}
};}
export const legacyTables={players:'profiles',items:'inventory',discoveries:'discoveries',species:'species',world:'world',manual:'manual_chapters',npcs:'npcs',shops:'shops',npc_relations:'npc_relations',xp_rules:'xp_rules'};
export async function readLegacy(client){if(await rpc(client,'is_master')!==true)throw Error('Somente o mestre pode copiar a campanha antiga.');const entries=await Promise.all(Object.entries(legacyTables).map(async ([key,table])=>{const rows=[];for(let start=0;;start+=500){const {data,error}=await client.from(table).select('*').order('id').range(start,start+499);if(error)throw Error(table+': '+error.message);if(!Array.isArray(data))throw Error('Resposta inválida de '+table);rows.push(...data);if(data.length<500)break;if(start>=9500)throw Error('Limite de importação atingido em '+table);}return [key,rows];}));const s=Object.fromEntries(entries);s.players=s.players.filter(p=>p.role==='player');const ids=new Set(s.players.map(p=>p.id));s.items=s.items.filter(i=>ids.has(i.owner));s.discoveries=s.discoveries.filter(d=>ids.has(d.owner));s.npc_relations=s.npc_relations.filter(r=>ids.has(r.player_id));if(s.world.length!==1)throw Error('Relógio antigo não encontrado.');s.world=s.world[0];s.catalog={};return exportCampaign(s);}

export function makeActions(client){return {
 async submit(target,id,type,payload,revision){const {validateAction}=await import('./actions-online.js');validateAction(type,payload);const args={target,action_id:id,action_type:type,body:payload};
 if(revision!==undefined)return rpc(client,'fisch_v08_submit_checked',{...args,seen_revision:revision});
 return rpc(client,'fisch_v08_action_submit',args);},
 async list(){const x=await rpc(client,'fisch_v08_action_list');if(!Array.isArray(x))throw Error('Fila inválida.');return x;},
 async player(target){return rpc(client,'fisch_v08_player_actions',{target});},
 async finish(id,revision,campaign,accepted,reason){
 if(!accepted&&reason)return rpc(client,'fisch_v08_reject_action',{action_id:id,expected_revision:revision,detail:reason});
 return rpc(client,'fisch_v08_action_finish',{action_id:id,expected_revision:revision,backup:accepted?exportCampaign(campaign):null,accepted});}
};}
