import * as x from './expedition-local.js?v=086';
import {assertTurn, resolveOverflow} from './fishing-local.js?v=086';
import {finishTurn} from './turn-local.js';
import {fishSite} from './expedition-local.js?v=086';
import {requestCast,waitFishingTurn,fishScore} from './fishing-local.js?v=086';

const withRegion = fn => (s,id,p) => fn(s,id,x.resolveRegion(s,p.region),p);
const methods = {
  travel:[['region','method','die'],withRegion((s,id,r,p)=>x.travel(s,id,r,p.method,p.die))],
  continue:[[],x.continueJob],
  recover:[['kind'],(s,id,p)=>x.recover(s,id,p.kind)],
  train:[[],x.train],
  training:[['die'],(s,id,p)=>x.trainingResult(s,id,p.die)],
  bank:[['kind','amount'],(s,id,p)=>x.bank(s,id,p.kind,p.amount)],
  permit:[['region','days'],withRegion((s,id,r,p)=>x.buyLicense(s,id,r,p.days))],
  deploy:[['region','itemId'],withRegion((s,id,r,p)=>x.deploy(s,id,p.itemId,r))],
  watch:[['netId'],(s,id,p)=>x.watch(s,id,p.netId)],
  retrieve:[['netId','catchDie','fishDie','weightDie'],(s,id,p)=>x.retrieve(s,id,p.netId,p)],
  strike:[['region','itemId','distance','die'],withRegion((s,id,r,p)=>x.strike(s,id,p.itemId,r,p.distance,p.die))],
  overload:[['itemId','die'],(s,id,p)=>x.overload(s,id,p.itemId,p.die)],
  pickup:[['itemId','kind'],(s,id,p)=>{
    if(!['store','hold'].includes(p.kind))throw Error('Destino da captura inválido.');
    x.groundPickup(s,id,p.itemId,p.kind==='store');return 'Captura recolhida.';
  }],
  overflow:[['itemId','kind'],(s,id,p)=>{
    assertTurn(s,id);
    if(s.items.find(i=>i.id===p.itemId&&i.owner===id)?.ground)throw Error('Recolha a captura na região onde foi deixada.');
    resolveOverflow(s,id,p.itemId,p.kind);return 'Captura atualizada.';
  }],
  accept:[['questId'],(s,id,p)=>x.acceptQuest(s,id,p.questId)],
  claim:[['questId'],(s,id,p)=>x.claimQuest(s,id,p.questId)],
  dive:[['region','die'],withRegion((s,id,r,p)=>x.dive(s,id,r,p.die))],
  property:[['region','kind'],withRegion((s,id,r,p)=>x.property(s,id,r,p.kind))],
  meal:[['region'],withRegion((s,id,r)=>x.meal(s,id,r))],
  point:[['kind'],(s,id,p)=>x.spendAttribute(s,id,p.kind)],
  'fish-roll':[['die'],(s,id,p)=>x.submitPlayerRoll(s,id,p.die)],
  'fish-start':[['region'],withRegion((s,id,r)=>{fishSite(s,id,r);const rods=s.catalog?.rods??['Stick','Inicial','Sorte','Firme','Mista'].map(name=>({name}));requestCast(s,id,r,rods);finishTurn(s);return 'Pedido de pescaria recebido. O mestre vai rolar o D4 de espera.';})],
  'fish-wait':[[],(s,id)=>{const message=waitFishingTurn(s,id);finishTurn(s);return message;}],
  'fish-recast':[[],(s,id)=>{const f=s.fishing?.[id];if(!f||!['wait','wait-roll'].includes(f.phase))throw Error('Só é possível tentar de novo durante a espera.');const region=f.region;delete s.fishing[id];fishSite(s,id,region);const rods=s.catalog?.rods??['Stick','Inicial','Sorte','Firme','Mista'].map(name=>({name}));requestCast(s,id,region,rods);finishTurn(s);return 'Nova tentativa iniciada. O mestre vai rolar outro D4 de espera.';}],
  'fish-cancel':[[],(s,id)=>{const f=s.fishing?.[id];if(!f||f.phase==='break')throw Error('Não há uma pescaria que possa ser cancelada agora.');delete s.fishing[id];finishTurn(s);return 'Pescaria cancelada. Turno encerrado.';}],
  'fish-score':[['outcome'],(s,id,p)=>{const result=fishScore(s,id,p.outcome,()=>crypto.randomUUID());finishTurn(s);return result==='capture'?'Peixe capturado! XP e inventário atualizados.':result==='break'?'O peixe venceu a disputa. O mestre precisa conferir a linha.':'Resultado anotado. A disputa continua.';}],
  pass:[[],(s,id)=>{if(s.fishing?.[id]?.scoreMode&&s.fishing[id].phase!=='break'){finishTurn(s);return 'Turno encerrado. A pescaria continua.';}x.ready(s,id);finishTurn(s);return 'Turno encerrado.';}]
};
export const adventureTypes=Object.keys(methods);
export const freeActions=[];
export function validateAdventure(type,p) {
  const keys=Object.hasOwn(methods,type)?methods[type][0]:null;
  const isInteger=new Set(['die','amount','days','distance','catchDie','fishDie','weightDie']);
  if(!keys||!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).length!==keys.length||keys.some(k=>{
    if(!Object.hasOwn(p,k))return true;
    if(isInteger.has(k))return !(k==='die'&&type==='travel'&&p[k]===null)&&(!Number.isSafeInteger(p[k])||p[k]<1);
    return typeof p[k]!=='string'||!p[k]||p[k].length>(k==='region'?380:128);
  })) throw Error('Ação inválida.');
  return p;
}
export function playAdventure(s,id,type,p) {
  return methods[type][1](s,id,validateAdventure(type,p));
}
