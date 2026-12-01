import assert from 'node:assert/strict';
import * as w from './world-local.js';
import * as f from './fishing-local.js';
const s={world:{day:'1980-01-01',round:1,weather:'Limpo'},species:[{id:'p',name:'Peixe',rarity:'Comum'}]};
const a={island:'A',name:'Porto'},b={island:'B',name:'Porto'};
assert.throws(()=>w.checkFishing(s,a));
assert.throws(()=>w.configureIsland(s,'A',[8,5,4,2,2]));
w.configureIsland(s,'A',[0,0,20,0,0]);
assert.equal(w.setWeather(s,'A',{die:1}),'Chuvoso');
assert.equal(w.setWeather(s,'B',{die:20}),'Tempestade');
assert.equal(w.checkFishing(s,a),'Chuvoso');assert.equal(w.checkFishing(s,b),'Tempestade');
const rules={p:{weather:'Chuvoso',island:'A'}};
assert.equal(f.eligibleSpecies(s.species,rules,a,'Comum','Manhã',w.checkFishing(s,a)).length,1);
assert.equal(f.eligibleSpecies(s.species,rules,b,'Comum','Manhã',w.checkFishing(s,b)).length,0);
s.world.round=8;assert.equal(w.climate(s,'A').pending,false);s.world.round=9;assert.equal(w.climate(s,'A').pending,true);assert.throws(()=>w.checkFishing(s,a));w.setWeather(s,'A',{weather:'Neblina'});w.setWeather(s,'B',{weather:'Ensolarado'});assert.equal(w.checkFishing(s,a),'Neblina');
for(const [d,v] of [[1,10],[5,10],[6,25],[10,25],[11,50],[15,50],[16,75],[19,75],[20,100]]){assert.equal(w.marketPercent('up',d),v);assert.equal(w.marketPercent('down',d),d===20?-90:-v);}
assert.equal(w.setMarket(s,'p','down',1),-10);assert.equal(w.marketFactor(s,'p'),.9);assert.equal(Math.round(8*200*w.marketFactor(s,'p')),1440);s.world.day='1980-01-07';assert.equal(w.marketFactor(s,'p'),.9);s.world.day='1980-01-08';assert.equal(w.marketFactor(s,'p'),1);w.setMarket(s,'p','up',20);assert.equal(w.marketFactor(s,'p'),2);w.clearMarket(s,'p');assert.equal(w.marketFactor(s,'p'),1);
s.world.day='1980-01-01';s.world.round=9;const e={id:'e',name:'Fechado',type:'Fechamento',island:'A',region:'Porto',start:{day:s.world.day,round:10},end:{day:s.world.day,round:11}};w.addEvent(s,e);assert.equal(w.eventStatus(e,s.world),'Agendado');s.world.round=10;assert.throws(()=>w.checkFishing(s,a));assert.equal(w.checkFishing(s,b),'Ensolarado');s.world.round=11;assert.equal(w.eventStatus(e,s.world),'Ativo');s.world.round=12;assert.equal(w.eventStatus(e,s.world),'Encerrado');assert.equal(w.checkFishing(s,a),'Neblina');w.removeEvent(s,'e');assert.equal(s.worldSystems.events.length,0);assert.throws(()=>w.addEvent(s,{...e,end:{day:s.world.day,round:1}}));
const restored=JSON.parse(JSON.stringify(s));assert.equal(w.checkFishing(restored,a),'Neblina');console.log('Beta 8: clima, filtros, mercado, calendário e persistência OK.');
