import {conservation,equippedBucket} from './buckets-local.js';
import {checkpoint} from './preservation.js';
import {assertTurn, roll, eligibleSpecies, awardCapture, fishStored} from './fishing-local.js?v=086';
import {finishTurn} from './turn-local.js';
import {checkFishing, climate, tick, periodNames} from './world-local.js';

export const nets = [
  {name:'Rede Rasg', limit:2, interval:24, lifetime:24, price:800, size:2},
  {name:'Rede Usada', limit:4, interval:48, lifetime:48, price:1500, size:2},
  {name:'Rede Nova', limit:6, interval:144, lifetime:144, price:2500, size:2},
  {name:'Rede Aroma', limit:8, interval:336, lifetime:336, price:3500, size:2}
];
export const spears = [
  {name:'Lança', range:3, aim:4, capacity:8, resilience:3, pull:2, money:1, price:1800, size:2},
  {name:'Arpão', range:10, aim:1, capacity:16, resilience:4, pull:3, money:1, price:3600, size:2}
];
export const toolModels = [...nets, ...spears];
const max = Number.MAX_SAFE_INTEGER;
const whole = (n, min=0, limit=max) => Number.isSafeInteger(n) && n>=min && n<=limit;
const bounded = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const unique = () => crypto.randomUUID();
const data = s => s.expedition ??= {};
export const regionKey = r => JSON.stringify([r.island,r.name]);
export const regions = s => s.catalog?.regions ?? [];
export const location = (s,id) => Object.hasOwn(s.expedition?.locations ?? {},id) ? s.expedition.locations[id] : undefined;
export const at = (a,b) => a?.island===b?.island && a?.name===b?.name;
export const honor = (p,island) => Object.hasOwn(p.islandHonor ?? {},island) ? p.islandHonor[island] : p.honra ?? 50;
export function resolveRegion(s,key) {
  const r=regions(s).find(r=>regionKey(r)===key);
  if(!r) throw Error('Escolha uma região cadastrada.');
  return r;
}
function getPlayer(s,id) {
  const p=s.players.find(p=>p.id===id);
  if(!p) throw Error('Jogador indisponível.');
  return p;
}
export function ready(s,id,{treatment=false}={}) {
  assertTurn(s,id);
  if(s.fishing?.[id]) throw Error('Encerre a pescaria primeiro.');
  if(s.expedition?.journeys?.[id]) throw Error('Termine a ação em andamento.');
  if(s.items.some(i=>i.owner===id&&i.overflow&&!i.ground&&!i.held&&!i.dirty)) throw Error('Resolva o excedente de pesca primeiro.');
  const p=getPlayer(s,id);
  if((p.vida??100)<=0&&!treatment)throw Error('A ficha precisa de tratamento no hospital.');
  return p;
}
function put(map,key,value) {
  Object.defineProperty(map,key,{value,enumerable:true,writable:true,configurable:true});
}
export function setLocation(s,id,r) {
  getPlayer(s,id);
  if(s.fishing?.[id]||s.expedition?.journeys?.[id]) throw Error('Encerre a ação em andamento.');
  put(data(s).locations??={},id,{island:r.island,name:r.name});
}
export function verifySite(s,id,r) {
  const loc=location(s,id);
  if(loc&&!at(loc,r)) throw Error('Viaje até esta região antes de agir nela.');
}
function requireSite(s,id,r) {
  if(!at(location(s,id),r)) throw Error('O mestre precisa posicionar você ou confirmar sua chegada a esta região.');
}
export function changeHonor(s,id,island,delta) {
  if(!island||!whole(delta,-100,100)) throw Error('Informe uma ilha e a mudança de honra.');
  const p=getPlayer(s,id);
  put(p.islandHonor??={},island,bounded(honor(p,island)+delta,0,100));
}
export function hasPass(s,id,r) {
  return (s.expedition?.licenses??[]).some(l=>l.owner===id&&l.island===r.island&&(!l.region||l.region===r.name)&&l.until>=tick(s.world));
}
export function grantPass(s,id,r,days,wholeIsland=false) {
  getPlayer(s,id);
  if(!whole(days,1,365)) throw Error('Prazo da licença inválido.');
  const d=data(s), region=wholeIsland?'':r.name;
  d.licenses=(d.licenses??[]).filter(l=>l.owner!==id||l.island!==r.island||l.region!==region);
  d.licenses.push({owner:id,island:r.island,region,until:tick(s.world)+days*48-1});
}
export function fishSite(s,id,r,legalOverride=false) {
  verifySite(s,id,r);
  const weather=checkFishing(s,r);
  const cfg=regionConfig(s,r);
  if(cfg.license&&!hasPass(s,id,r)&&!legalOverride) throw Error('Esta região exige licença. O mestre pode registrar uma exceção de pesca ilegal.');
  return weather;
}
export function enforce(s,id,r,die) {
  const d=roll(die,20),p=getPlayer(s,id);
  if (!regionConfig(s,r).license||hasPass(s,id,r)) throw Error('Não há infração de licença neste local.');
  const fine=d<=5?0:Math.min(p.money,d>=16?1500:500),lost=d>=16?15:d>5?8:3;
  p.money-=fine;changeHonor(s,id,r.island,-lost);
  if(d>=16) s.items=s.items.filter(i=>i.owner!==id||i.kind!=='peixe'||!at(i.origin,r));
  return d>=16?'Multa e confisco das capturas desta região.':fine?'Multa aplicada.':'Advertência registrada.';
}
export const regionConfig = (s,r) => s.expedition?.sites?.[regionKey(r)] ?? {};
export function configureSite(s,r,cfg) {
  if(!whole(cfg.fare)||!whole(cfg.licensePrice)||!whole(cfg.housePrice??0)||!whole(cfg.mealPrice??0)||!whole(cfg.tier,0,3)) throw Error('Configuração da região inválida.');
  put(data(s).sites??={},regionKey(r),cfg);
}
function start(s,id,job,turns) {
  put(data(s).journeys??={},id,{...job,remaining:turns});
  return continueJob(s,id);
}
export function travel(s,id,r,method,die) {
  if(!['walk','boat'].includes(method)) throw Error('Meio de transporte inválido.');
  const p=ready(s,id),from=location(s,id);
  if(!from) throw Error('O mestre precisa definir seu ponto inicial.');
  if(at(from,r)&&method!=='walk') throw Error('Você já está nessa região.');
  if(s.items.some(i=>i.owner===id&&i.held)) throw Error('Guarde, deixe no chão ou solte o peixe nas suas mãos.');
  const cross=from.island!==r.island;
  if(cross!==(method==='boat')) throw Error('Use barco entre ilhas e caminhada dentro da ilha.');
  let cost=3;
  if(cross) {
    if(!regionConfig(s,from).port||!regionConfig(s,r).port) throw Error('Embarque e desembarque exigem portos.');
    const conditions=[from,r].map(x=>climate(s,x.island));
    if(conditions.some(c=>c.pending||c.weather==='Tempestade')) throw Error('Barcos aguardam atualização ou melhora do clima.');
    if(s.world.round<9||s.world.round>20) throw Error('Barcos operam nas rodadas 9–20.');
    const fare=regionConfig(s,r).fare??1000;
    if(p.money<fare) throw Error('Saldo insuficiente para a passagem.');
    p.money-=fare;
  } else {
    const face=die==null ? (at(from,r)?2:4) : roll(die,at(from,r)?4:8);
    cost=Math.max(1,face-(p.velocidade??0));
  }
  return start(s,id,{kind:'travel',destination:{island:r.island,name:r.name}},cost);
}
export function continueJob(s,id) {
  assertTurn(s,id);
  const job=s.expedition?.journeys?.[id], p=getPlayer(s,id);
  if(!job) throw Error('Nenhuma ação em andamento.');
  if(--job.remaining>0){finishTurn(s);return 'Em andamento.';}
  delete s.expedition.journeys[id];
  if(job.kind==='travel') setLocation(s,id,job.destination);
  if(job.kind==='training') {
    const d=data(s), prev=d.training?.[id];
    const today=Date.parse(s.world.day)/86400000;
    const days=prev?.day===today-1&&prev.site===job.site?prev.days+1:1;
    put(d.training??={},id,{days,day:today,site:job.site});
  }
  if(job.kind==='hospital') {p.vida=50;p.energia=Math.max(30,p.energia);p.saciedade=Math.max(20,p.saciedade);}
  finishTurn(s);
  return job.kind==='training'?'Sessão de treino registrada.':job.kind==='hospital'?'Alta do hospital.':'Chegada registrada.';
}
export function recover(s,id,kind) {
  const p=ready(s,id,{treatment:kind==='hospital'});
  if(p.vida<=0&&kind!=='hospital') throw Error('A ficha precisa de tratamento no hospital.');
  if(kind==='hospital') {
    if(p.vida>0) throw Error('Internação só é necessária com vida zerada.');
    return start(s,id,{kind},4);
  }
  if(kind!=='rest') throw Error('Descanso inválido.');
  p.energia=bounded((p.energia??100)+12,0,100);
  finishTurn(s);return 'Energia recuperada.';
}
export function train(s,id) {
  const p=ready(s,id), r=location(s,id);
  if(!r||!regionConfig(s,r).tier) throw Error('É necessário estar em uma academia.');
  const limit=5*regionConfig(s,r).tier;
  const prev=s.expedition?.training?.[id];
  if(p.forca>=limit) throw Error('Limite desta academia atingido.');
  if(prev?.days>=7) throw Error('Resolva o D20 do treino antes de começar outra semana.');
  if(prev?.day===Date.parse(s.world.day)/86400000) throw Error('Você já treinou hoje.');
  if(s.world.round>41) throw Error('Comece com pelo menos oito rodadas restantes neste dia.');
  return start(s,id,{kind:'training',site:regionKey(r)},8);
}
export function trainingResult(s,id,die) {
  const p=ready(s,id), prev=s.expedition?.training?.[id],r=location(s,id);
  if(!r||prev?.site!==regionKey(r)||prev.days!==7) throw Error('Complete sete dias consecutivos nesta academia.');
  const d=roll(die,20),limit=5*regionConfig(s,r).tier;
  if(!limit) throw Error('Academia indisponível.');
  const gain=Math.max(0,Math.min(limit-p.forca,d===1?0:d>=19?2:1));
  p.forca+=gain;prev.days=0;
  return 'Força Bruta +'+gain+'.';
}
export function bank(s,id,kind,amount) {
  const p=ready(s,id),r=location(s,id);
  if(!r||!regionConfig(s,r).bank||s.world.round<8||s.world.round>40) throw Error('Use um banco aberto (rodadas 8–40).');
  const balance=p.bankBalance??0;
  if(!whole(amount,1)||!['deposit','withdraw'].includes(kind)) throw Error('Movimento inválido.');
  const delta=kind==='deposit'?amount:-amount;
  if(!whole(p.money-delta)||!whole(balance+delta)) throw Error('Saldo insuficiente ou valor acima do limite.');
  p.money-=delta;p.bankBalance=balance+delta;finishTurn(s);
  return 'Movimentação bancária concluída.';
}
export function buyLicense(s,id,r,days) {
  const p=ready(s,id);requireSite(s,id,r);
  const fee=regionConfig(s,r).licensePrice;
  if(!whole(fee,1)||!whole(days,1,30)||!whole(fee*days,1)||p.money<fee*days) throw Error('Licença indisponível ou saldo insuficiente.');
  if(s.world.round<10||s.world.round>28||new Date(s.world.day+'T00:00:00Z').getUTCDay()===0) throw Error('Prefeitura fechada.');
  grantPass(s,id,r,days);p.money-=fee*days;finishTurn(s);
  return 'Licença registrada.';
}
function gear(s,id,itemId,models) {
  const item=s.items.find(i=>i.id===itemId&&i.owner===id&&i.kind==='item'&&!i.equipped&&i.quantity>0);
  const model=item&&models.find(x=>x.name===item.name);
  if(!model) throw Error('Equipamento indisponível no inventário.');
  return {item,model};
}
export function deploy(s,id,itemId,r,idFactory=unique) {
  ready(s,id);requireSite(s,id,r);fishSite(s,id,r);
  if(!regionConfig(s,r).nets) throw Error('Não há ponto de rede nesta região.');
  const {item,model}=gear(s,id,itemId,nets);
  const d=data(s);
  if((d.nets??[]).some(n=>n.owner===id&&at(n,r))) throw Error('Você já tem uma rede neste ponto.');
  (d.nets??=[]).push({id:idFactory(),owner:id,island:r.island,name:r.name,model:model.name,placed:tick(s.world),capacity:model.limit,interval:model.interval,expires:tick(s.world)+model.lifetime,watched:false,item:{...item,id:idFactory(),quantity:1}});
  if(--item.quantity===0) s.items=s.items.filter(i=>i!==item);
  finishTurn(s);return 'Rede lançada.';
}
export function watch(s,id,netId) {
  ready(s,id);
  const net=(s.expedition?.nets??[]).find(n=>n.id===netId&&n.owner===id);
  if(!net) throw Error('Rede indisponível.');
  requireSite(s,id,net);net.watched=true;finishTurn(s);
  return 'Rede vigiada.';
}
export function netCandidates(s,r) {
  const weather=checkFishing(s,r),period=periodNames[Math.floor((s.world.round-1)/8)];
  return ['Comum','Incomum','Inusitado'].flatMap(rank=>eligibleSpecies(s.species,s.catalog?.['fish-rules']??{},r,rank,period,weather));
}
export function retrieve(s,id,netId,{catchDie,fishDie,weightDie}={},idFactory=unique) {
  const p=ready(s,id), d=data(s), net=(d.nets??[]).find(n=>n.id===netId&&n.owner===id);
  if(!net) throw Error('Rede indisponível.');
  requireSite(s,id,net);
  const now=tick(s.world), readyAt=net.placed+net.interval, overdue=Math.floor((now-net.expires)/net.interval);
  const durability=Math.max(0,(net.item.durability??100)-25*(1+Math.max(0,overdue)));
  const used=s.items.filter(i=>i.owner===id&&i.kind==='item'&&!i.equipped).reduce((a,i)=>a+i.size*i.quantity,0);
  if(durability>0&&used+net.item.size>p.capacity+1e-8) throw Error('Abra espaço na mochila para recolher a rede.');
  let population=[];
  if(now>=readyAt&&overdue<2){
    try{population=netCandidates(s,net);}catch{ /* Clima ou fechamento impede captura; a rede pode ser removida. */ }
  }
  let captures=0;
  if(population.length) {
    const amount=Math.ceil(net.capacity*roll(catchDie,20)/20);
    captures=Math.max(0,amount-(net.watched?0:Math.max(0,overdue+1)));
    if(captures) {
      const fish=population[roll(fishDie,population.length)-1];
      const weight=netWeight(fish,roll(weightDie,10));
      for(let n=0;n<captures;n++) awardCapture(s,p,fish,{weight,origin:net,perfect:false},idFactory);
    }
  }
  if(durability>0) s.items.push({...net.item,durability});
  d.nets=d.nets.filter(n=>n!==net);
  finishTurn(s);return captures+' peixe(s) na rede'+(durability===0?' · rede rasgada.':'.');
}
function netWeight(fish,die) {
  const min=Number(fish.min_weight??.1),max=Number(fish.max_weight??1);
  return Math.max(.001,Math.round((min+(max-min)*(die-1)/9)*10)/10);
}
export function strike(s,id,itemId,r,distance,die) {
  const p=ready(s,id);requireSite(s,id,r);fishSite(s,id,r);
  if(s.items.some(i=>i.owner===id&&i.held)) throw Error('Libere as mãos antes de usar a arma.');
  const {model}=gear(s,id,itemId,spears);
  if(!whole(distance,1,model.range)) throw Error('Alvo fora do alcance de '+model.name+'.');
  const score=roll(die,20)+model.aim+Math.floor((p.velocidade??0)/2);
  if(score<10+distance){finishTurn(s);return 'O arremesso errou o alvo.';}
  (s.fishing??={})[id]={phase:'bite',method:'spear',region:r,rod:{...model,find:0,thresholds:[1,12,16,20,24,28]},bait:''};
  return 'Alvo atingido. Abra a Pescaria para resolver raridade e disputa.';
}
export function groundPickup(s,id,itemId,store) {
  const p=ready(s,id),i=s.items.find(i=>i.id===itemId&&i.kind==='peixe'&&i.ground);
  if(!i||!at(location(s,id),i.ground)) throw Error('A captura não está nesta região.');
  if(store&&fishStored(s,id)+i.weight*i.quantity>p.fish_capacity+1e-8) throw Error('Não cabe no balde.');
  if(!store&&s.items.some(x=>x.owner===id&&x.held)) throw Error('Você já está carregando uma captura.');
  if(i.owner!==id) throw Error('A captura está reservada ao pescador original.');
  if(store)checkpoint(i,s.world,1);
  delete i.ground;i.overflow=!store;i.held=!store;
}
export function publishQuest(s,q) {
  if(!q.id||!q.name.trim()||!whole(q.goal,1,1000)||!whole(q.reward,0,10000000)||!['catch','visit','deliver'].includes(q.kind)||!q.target) throw Error('Missão inválida.');
  const d=data(s);d.quests=[...(d.quests??[]).filter(x=>x.id!==q.id),q];
}
export function acceptQuest(s,id,questId) {
  getPlayer(s,id);
  const q=(s.expedition?.quests??[]).find(q=>q.id===questId);
  if(!q) throw Error('Missão indisponível.');
  const d=data(s);
  if((d.log??[]).some(a=>a.owner===id&&a.id===q.id)) throw Error('Você já aceitou esta missão.');
  (d.log??=[]).push({owner:id,...q,progress:0,claimed:false});
  return 'Missão aceita.';
}
export function claimQuest(s,id,questId) {
  const p=ready(s,id),q=(s.expedition?.log??[]).find(q=>q.owner===id&&q.id===questId&&!q.claimed);
  if(!q||!whole(p.money+q.reward)) throw Error('Recompensa indisponível.');
  if(q.kind==='visit'&&(!location(s,id)||regionKey(location(s,id))!==q.target)) throw Error('Chegue ao destino da missão.');
  if(q.kind==='catch'&&q.progress<q.goal) throw Error('A meta de capturas ainda não foi atingida.');
  if(q.kind==='deliver'){
    const rows=s.items.filter(i=>i.owner===id&&i.kind==='item'&&!i.equipped&&(i.catalog_id===q.target||i.name===q.target));
    if(rows.reduce((n,i)=>n+i.quantity,0)<q.goal) throw Error('Você ainda não possui os itens.');
    let left=q.goal;for(const i of rows){const n=Math.min(left,i.quantity);i.quantity-=n;left-=n;}
    s.items=s.items.filter(i=>i.quantity>0);
  }
  p.money+=q.reward;q.claimed=true;finishTurn(s);return 'Missão concluída. Recompensa recebida.';
}
export function dive(s,id,r,die) {
  const p=ready(s,id);requireSite(s,id,r);
  if(!regionConfig(s,r).dive||climate(s,r.island).pending||climate(s,r.island).weather==='Tempestade') throw Error('Mergulho indisponível aqui ou neste clima.');
  if((p.energia??100)<15||p.vida<=0) throw Error('Você precisa se recuperar antes de mergulhar.');
  const d=roll(die,20),key=regionKey(r),stamp=s.expedition?.dives?.[id];
  if(stamp?.day===s.world.day) throw Error('Ponto explorado hoje.');
  const reward=d+(p.sorte??0)>=20?600:d>=10?100:0;
  if(!whole(p.money+reward)) throw Error('Saldo acima do limite.');
  put(data(s).dives??={},id,{day:s.world.day,region:key});p.energia-=15;
  if(d<=3) p.vida=Math.max(0,p.vida-10);
  p.money+=reward;finishTurn(s);
  return reward?'Tesouro recuperado: '+reward+' PC.':'Mergulho concluído.';
}

export function property(s,id,r,kind) {
  const p=ready(s,id);requireSite(s,id,r);
  const cfg=regionConfig(s,r),d=data(s),key=regionKey(r);
  const rows=d.properties??=[];
  if(kind==='buy') {
    if(!whole(cfg.housePrice,1)||p.money<cfg.housePrice||rows.some(h=>h.owner===id&&h.region===key)) throw Error('Imóvel indisponível ou saldo insuficiente.');
    p.money-=cfg.housePrice;rows.push({owner:id,region:key});
  } else if(kind==='sleep') {
    if(!rows.some(h=>h.owner===id&&h.region===key)) throw Error('Você não possui imóvel aqui.');
    p.energia=bounded((p.energia??100)+35,0,100);
    p.vida=bounded((p.vida??100)+10,0,100);
  } else throw Error('Ação de imóvel inválida.');
  finishTurn(s);return kind==='buy'?'Imóvel registrado.':'Descanso em casa concluído.';
}
export function meal(s,id,r) {
  const p=ready(s,id);requireSite(s,id,r);
  const fee=regionConfig(s,r).mealPrice;
  if(!whole(fee,1)||p.money<fee||s.world.round<13||s.world.round>42) throw Error('Restaurante fechado, indisponível ou saldo insuficiente.');
  p.money-=fee;p.saciedade=bounded((p.saciedade??100)+40,0,100);p.energia=bounded((p.energia??100)+10,0,100);
  finishTurn(s);return 'Refeição servida.';
}
export function awardCompetition(s,eventId) {
  const e=s.worldSystems?.events?.find(e=>e.id===eventId&&e.type==='Competição'), d=data(s);
  if(!e||!whole(e.prize,1)||tick(s.world)<=tick(e.end)||(d.awarded??[]).includes(eventId)) throw Error('Competição indisponível, em andamento ou já premiada.');
  const scores=(d.scores?.[eventId]??[]).filter(x=>s.players.some(p=>p.id===x.owner));
  const first=scores.sort((a,b)=>b.weight-a.weight)[0];
  if(!first) throw Error('A competição terminou sem capturas.');
  const p=getPlayer(s,first.owner);
  if(!whole(p.money+e.prize)) throw Error('Saldo do vencedor acima do limite.');
  p.money+=e.prize;(d.awarded??=[]).push(eventId);
  return p.name+' venceu com '+first.weight+' kg.';
}
export function submitPlayerRoll(s,id,die) {
  assertTurn(s,id);
  const f=s.fishing?.[id];
  if(f?.phase!=='fight'||f.playerDie!=null) throw Error('Não há puxada disponível.');
  f.playerDie=roll(die,20);
  return 'D20 recebido. O mestre resolve a disputa.';
}
export function spendAttribute(s,id,key) {
  const p=getPlayer(s,id);
  if(!['velocidade','resistencia','sorte','carisma'].includes(key)||p.points<1||p[key]>=20) throw Error('Atributo no limite ou sem pontos disponíveis.');
  p.points--;p[key]=(p[key]??0)+1;
  return 'Atributo atualizado.';
}

export function overload(s,id,itemId,die) {
  assertTurn(s,id);
  const p=getPlayer(s,id),d=roll(die,20),b=equippedBucket(s,id);
  const target=s.items.find(i=>i.id===itemId&&i.owner===id&&i.kind==='peixe'&&i.overflow&&!i.ground);
  const bucket=b&&s.items.find(i=>i.owner===id&&i.kind==='item'&&i.equipped&&i.name===b.name);
  if(!target||!bucket)throw Error('Equipe um balde e selecione uma captura excedente.');
  const total=fishStored(s,id)+target.weight*target.quantity, excess=total-b.capacity;
  if(excess<=0)throw Error('A captura cabe no balde. Escolha Guardar.');
  if(excess>b.capacity*.25+1e-8)throw Error('O excesso ultrapassa 25% da capacidade.');
  const remaining=Math.max(0,(bucket.durability??100)-20);
  if(d<=5+Math.ceil(excess/b.capacity*20)||!remaining){
    const loc=location(s,id);
    for(const fish of s.items.filter(i=>i.owner===id&&i.kind==='peixe'&&(!i.overflow||i===target))){
      checkpoint(fish,s.world,conservation(s,fish));
      fish.overflow=true;fish.perfect=false;fish.held=false;fish.dirty=true;
      if(loc||fish.origin)fish.ground={...(loc??fish.origin)};
    }
    s.items=s.items.filter(i=>i!==bucket);p.fish_capacity=0;
    return 'O balde quebrou. Recupere as capturas derramadas.';
  }
  checkpoint(target,s.world,1);target.overflow=false;delete target.held;
  bucket.durability=remaining;return 'Captura guardada. Balde com '+remaining+'% de durabilidade.';
}
