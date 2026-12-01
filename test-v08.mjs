import assert from 'node:assert/strict';
import {test} from 'node:test';
import {starterCampaign,linkPlayer} from './starter.js';
import * as e from './expedition-local.js';
import * as f from './fishing-local.js';
import * as c from './commerce-local.js';
import * as w from './world-local.js';
import {playAdventure} from './adventure-actions.js';
import {applyAction} from './actions-online.js';
import {exportCampaign,importCampaign} from './campaign-local.js';

function fixture() {
 const s=starterCampaign();linkPlayer(s,'p','Pescador');
 return {s,p:s.players[0],home:s.catalog.regions[0],lake:s.catalog.regions[1],reef:s.catalog.regions[2]};
}
const add=(s,id,name)=>s.items.push({id,owner:'p',kind:'item',name,size:2,quantity:1,durability:100});
const catchFish=(s,p,region,weight)=>f.awardCapture(s,p,s.species[0],{weight,origin:region},()=>crypto.randomUUID());

test('viagens, horários, licenças, honra e banco',()=>{
 const {s,p,home,lake,reef}=fixture();
 s.world.round=10;
 const original=structuredClone(s);
 assert.throws(()=>e.travel(s,p.id,reef,'boat'),/clima/);
 assert.deepEqual(s,original);
 w.setWeather(s,home.island,{weather:'Ensolarado'});w.setWeather(s,reef.island,{weather:'Neblina'});
 assert.equal(e.travel(s,p.id,reef,'boat'),'Em andamento.');
 assert.equal(e.location(s,p.id).name,home.name);
 assert.equal(p.money,4000);
 e.continueJob(s,p.id);e.continueJob(s,p.id);
 assert.equal(e.location(s,p.id).name,reef.name);
 e.setLocation(s,p.id,home);e.bank(s,p.id,'deposit',500);e.bank(s,p.id,'withdraw',250);
 assert.equal(p.bankBalance,250);assert.equal(p.money,3750);
 e.setLocation(s,p.id,lake);
 assert.throws(()=>e.fishSite(s,p.id,lake),/licença/);
 assert.equal(e.fishSite(s,p.id,lake,true),'Ensolarado');
 assert.equal(e.enforce(s,p.id,lake,12),'Multa aplicada.');
 assert.equal(e.honor(p,lake.island),42);
 assert.equal(e.honor(p,reef.island),50);
 e.buyLicense(s,p.id,lake,2);
 assert.equal(e.hasPass(s,p.id,lake),true);
 const decoded=importCampaign(JSON.stringify(exportCampaign(s)));
 assert.equal(e.hasPass(decoded,p.id,lake),true);
 assert.equal(decoded.players[0].bankBalance,250);
});

test('rede vigiada, desgaste, guarda de excedente e quebra do balde',()=>{
 const {s,p,lake}=fixture();
 e.setLocation(s,p.id,lake);e.grantPass(s,p.id,lake,2);
 add(s,'rede','Rede Rasg');e.deploy(s,p.id,'rede',lake);
 const net=s.expedition.nets[0];
 e.watch(s,p.id,net.id);
 s.world.round=25;w.setWeather(s,lake.island,{weather:'Ensolarado'});
 assert.match(e.retrieve(s,p.id,net.id,{catchDie:20,fishDie:1,weightDie:3}),/^2 peixe/);
 assert.equal(s.items.find(i=>i.name==='Rede Rasg').durability,75);
 assert.equal(p.xp,15);
 const big=catchFish(s,p,lake,9.5),extra=catchFish(s,p,lake,2);
 assert.equal(big.overflow,false);assert.equal(extra.overflow,true);
 assert.match(e.overload(s,p.id,extra.id,1),/quebrou/);
 assert.equal(p.fish_capacity,0);assert(s.items.filter(i=>i.kind==='peixe').every(i=>i.ground&&i.dirty));
 const stored=s.items.find(i=>i.id===extra.id);
 e.groundPickup(s,p.id,stored.id,false);
 assert.equal(stored.held,true);assert.equal(stored.ground,undefined);
});

test('arpão reaproveita disputa, dado do jogador e XP',()=>{
 const {s,p,home}=fixture();
 add(s,'arp','Arpão');assert.throws(()=>e.strike(s,p.id,'arp',home,11,20),/alcance/);
 assert.match(e.strike(s,p.id,'arp',home,3,20),/Atingido|atingido/);
 f.chooseSpecies(s,p.id,2,s.species,s.catalog['fish-rules'],'Madrugada','Ensolarado');f.speciesRoll(s,p.id,1);
 f.mutationRoll(s,p.id,2,[],'Madrugada','Ensolarado');f.hook(s,p.id,s.species[0],{pulls:1,difficulty:0},4);
 const action={actor:p.id,id:'dice',type:'fish-roll',payload:{die:20},day:s.world.day,round:1,turn:1};
 assert.throws(()=>applyAction(s,{...action,round:2}),/turno mudou/);
 const n=applyAction(s,action);
 assert.equal(n.fishing.p.playerDie,20);assert.equal(s.fishing.p.playerDie,undefined);
 assert.equal(f.pull(n,p.id,n.fishing.p.playerDie,1,5,()=>crypto.randomUUID()),'capture');
 assert.equal(n.players[0].xp,10);assert.equal(n.items.at(-1).origin.name,home.name);
});

test('eventos, cotação em promoção, negociação de venda e prêmio único',()=>{
 const {s,p,home}=fixture();
 s.world.round=10;
 const active={start:{day:s.world.day,round:9},end:{day:s.world.day,round:20}};
 w.addEvent(s,{id:'promo',name:'Feira',type:'Promoção',discount:50,island:home.island,region:home.name,...active});
 w.addEvent(s,{id:'cup',name:'Taça',type:'Competição',prize:500,island:home.island,region:home.name,...active});
 const offer=s.commerce.offers.find(i=>i.name==='Marmita');
 assert.equal(c.quote(s,{owner:p.id,type:'buy',shopId:offer.shopId,offerId:offer.id,quantity:1}).total,60);
 const item=catchFish(s,p,home,.4);
 c.request(s,{id:'sell',type:'sell',owner:p.id,shopId:'bcp',itemIds:[item.id]});
 assert.equal(c.negotiate(s,'sell',20,10).total,46);
 assert.throws(()=>c.negotiate(s,'sell',20,10),/indisponível/);
 assert.equal(c.decide(s,'sell',true,true,1,46),46);assert.equal(s.world.round,11);
 s.world.round=21;
 assert.match(e.awardCompetition(s,'cup'),/venceu/);assert.throws(()=>e.awardCompetition(s,'cup'),/premiada/);
});

test('hospital, academia, imóvel e missão têm efeitos de turno e recompensas',()=>{
 const {s,p,home,lake}=fixture();
 p.vida=0;assert.throws(()=>e.bank(s,p.id,'deposit',1),/hospital/);
 playAdventure(s,p.id,'recover',{kind:'hospital'});
 e.continueJob(s,p.id);e.continueJob(s,p.id);e.continueJob(s,p.id);assert.equal(p.vida,50);
 p.money=9000;
 e.property(s,p.id,home,'buy');e.property(s,p.id,home,'sleep');assert.equal(p.vida,60);
 e.setLocation(s,p.id,lake);
 for(let d=1;d<=7;d++){
  s.world.day='1980-01-0'+d;s.world.round=1;
  e.train(s,p.id);for(let i=0;i<7;i++)e.continueJob(s,p.id);
 }
 assert.match(e.trainingResult(s,p.id,19),/\+2/);assert.equal(p.forca,2);
 e.acceptQuest(s,p.id,'primeira-pesca');assert.throws(()=>e.claimQuest(s,p.id,'primeira-pesca'),/meta/);
 catchFish(s,p,lake,1);e.claimQuest(s,p.id,'primeira-pesca');assert.equal(p.money,2150);
 assert.throws(()=>e.claimQuest(s,p.id,'primeira-pesca'),/indisponível/);
});

test('vincular um backup mantém IDs de itens, progresso e histórico do jogador',async()=>{
 const {bindPlayerAccount}=await import('./campaign-local.js');
 const {s,p,home}=fixture();
 const item=catchFish(s,p,home,1);
 e.grantPass(s,p.id,home,2);
 e.acceptQuest(s,p.id,'primeira-pesca');
 s.fishing={p:{phase:'wait',remaining:2}};
 const id='4fdde552-d483-44ce-8198-21d1603818a0';
 bindPlayerAccount(s,'p',id);
 assert.equal(s.players[0].xp,10);
 assert.equal(s.items.find(i=>i.id===item.id).owner,id);
 assert.deepEqual(s.fishing[id],{phase:'wait',remaining:2});
 assert.equal(e.location(s,id).name,home.name);
 assert.equal(e.hasPass(s,id,home),true);
 assert.equal(s.expedition.log[0].owner,id);
 assert.equal(s.discoveries[0].owner,id);
 assert.doesNotThrow(()=>exportCampaign(s));
});
