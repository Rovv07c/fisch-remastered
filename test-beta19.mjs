import assert from 'node:assert/strict';
import {starterCampaign,linkPlayer} from './starter.js';
import * as fishing from './fishing-local.js';
import {defaultRods,applyAction} from './actions-online.js';

const setup=()=>{const s=starterCampaign();linkPlayer(s,'p','Pescador');const p=s.players[0],home=s.catalog.regions[0],rod=s.items.find(i=>i.owner==='p'&&i.name==='Stick');rod.name='Inicial';return {s,p,home};};
const prepare=({s,p,home})=>{fishing.requestCast(s,p.id,home,defaultRods);assert.equal(s.fishing[p.id].phase,'wait-roll');fishing.resolveWaitRoll(s,p.id,1,{allowOffTurn:true});assert.equal(s.fishing[p.id].phase,'bite');fishing.chooseSpecies(s,p.id,7,s.species,s.catalog['fish-rules'],'Madrugada','Ensolarado',{allowOffTurn:true});assert.equal(s.fishing[p.id].phase,'species');fishing.speciesRoll(s,p.id,1,{allowOffTurn:true});fishing.mutationRoll(s,p.id,1,[],'Madrugada','Ensolarado',{allowOffTurn:true});fishing.hook(s,p.id,s.species.find(x=>x.id==='s1'),s.catalog['fish-rules'].s1,1,{allowOffTurn:true});assert.equal(s.fishing[p.id].phase,'fight');assert.equal(s.fishing[p.id].scoreMode,true);};
{
 const q=setup(),{s,p,home}=q;prepare(q);assert.equal(s.fishing.p.maxPulls,2);assert.equal(s.fishing.p.maxRes,3);assert.equal(fishing.fishScore(s,p.id,'player',()=>crypto.randomUUID()),'continue');assert.equal(s.fishing.p.playerWins,1);assert.equal(fishing.fishScore(s,p.id,'player',()=>crypto.randomUUID()),'capture');assert.equal(p.xp,10,'first capture grants double the species-specific 5 XP');assert.equal(p.level,1);assert.equal(s.items.at(-1).species_id,'s1');assert.equal(s.fishing.p,undefined);
}
{
 const q=setup(),{s,p}=q;prepare(q);for(let i=0;i<2;i++)assert.equal(fishing.fishScore(s,p.id,'fish',()=>crypto.randomUUID()),'continue');assert.equal(fishing.fishScore(s,p.id,'fish',()=>crypto.randomUUID()),'break');assert.equal(s.fishing.p.phase,'break');const line=s.items.find(i=>i.owner==='p'&&i.name==='Linha 4 m');assert.equal(fishing.resolveBreak(s,p.id,1,{allowOffTurn:true}),true);assert(!s.items.some(i=>i.id===line.id));
}
{
 const q=setup(),{s,p,home}=q;const region=JSON.stringify([home.island,home.name]);const action={id:'start-fishing',actor:p.id,type:'fish-start',payload:{region},day:s.world.day,round:s.world.round,turn:s.world.turn};const next=applyAction(s,action);assert.equal(next.fishing.p.phase,'wait-roll');assert.notEqual(next,s);assert.equal(s.fishing,undefined);assert.equal(next.world.round,2,'starting the fishing activity spends the turn');fishing.resolveWaitRoll(next,p.id,3,{allowOffTurn:true});const wait=applyAction(next,{id:'wait-fishing',actor:p.id,type:'fish-wait',payload:{},day:next.world.day,round:next.world.round,turn:next.world.turn});assert.equal(wait.fishing.p.remaining,2);assert.equal(wait.world.round,3);const retry=applyAction(wait,{id:'recast-fishing',actor:p.id,type:'fish-recast',payload:{},day:wait.world.day,round:wait.world.round,turn:wait.world.turn});assert.equal(retry.fishing.p.phase,'wait-roll');assert.equal(retry.world.round,4);const cancel=applyAction(retry,{id:'cancel-fishing',actor:p.id,type:'fish-cancel',payload:{},day:retry.world.day,round:retry.world.round,turn:retry.world.turn});assert.equal(cancel.fishing.p,undefined);assert.equal(cancel.world.round,5);
}
console.log('Beta 19: XP por espécie, contadores de vitória, espera online, cancelamento de turno e quebra de linha OK.');
