import {agingRatio,checkpoint} from './preservation.js';
import {weight,penalty,dispute} from './beta.js';
export const lines=[{name:'Linha 4 m',length:4,breakAt:15},{name:'Linha 6 m',length:6,breakAt:10},{name:'Linha 8 m',length:8,breakAt:5},{name:'Linha 10 m',length:10,breakAt:2}];
export const currentPlayer=s=>s.players[(s.world.turn||1)-1];
export function assertTurn(s,id){if(currentPlayer(s)?.id!==id)throw Error('Ainda não é o turno deste jogador.');}
export function equipment(s,id,rods){const items=s.items.filter(i=>i.owner===id&&i.kind==='item'&&i.equipped&&i.quantity===1);return {rod:rods.find(r=>items.some(i=>i.name===r.name)),line:lines.find(r=>items.some(i=>i.name===r.name))};}
export function equip(s,id,rodId,lineId,rods,{allowOffTurn=false}={}){if(!allowOffTurn)assertTurn(s,id);if(s.fishing?.[id])throw Error('Encerre a pescaria antes de trocar equipamentos.');const r=s.items.find(i=>i.id===rodId&&i.owner===id&&i.kind==='item'&&i.quantity===1&&rods.some(x=>x.name===i.name)),l=s.items.find(i=>i.id===lineId&&i.owner===id&&i.kind==='item'&&i.quantity===1&&lines.some(x=>x.name===i.name));if(!r||!l)throw Error('É preciso possuir uma vara e uma linha individuais no inventário.');const names=new Set([...rods,...lines].map(x=>x.name));const p=s.players.find(x=>x.id===id);if(!p)throw Error('Jogador indisponível.');const used=s.items.filter(i=>i.owner===id&&i.kind==='item'&&(names.has(i.name)?i.id!==rodId&&i.id!==lineId:!i.equipped)).reduce((a,i)=>a+i.size*i.quantity,0);if(used>p.capacity+1e-8)throw Error('Sem espaço para guardar o equipamento anterior.');for(const i of s.items)if(i.owner===id&&i.kind==='item'&&names.has(i.name))i.equipped=i.id===rodId||i.id===lineId;}
export function roll(n,max){n=Number(n);if(!Number.isInteger(n)||n<1||n>max)throw Error('Resultado de dado inválido.');return n;}
const pUnavailable=s=>{const p=currentPlayer(s);return (p?.vida??100)<=0||(p?.energia??100)<=0;};
export function requestCast(s,id,region,rods){assertTurn(s,id);const {rod,line}=equipment(s,id,rods);if(!rod||!line)throw Error('Equipe uma vara e linha do inventário.');if(!region||line.length<region.depth)throw Error('A linha não alcança a região.');if(s.fishing?.[id])throw Error('Já está pescando.');if(s.expedition?.journeys?.[id])throw Error('Termine a ação em andamento.');if(pUnavailable(s))throw Error('Descanse ou procure o hospital antes de pescar.');if(s.items.some(i=>i.owner===id&&i.held))throw Error('Guarde ou solte o peixe que está nas mãos.');
 if(s.items.some(i=>i.owner===id&&i.overflow&&!i.dirty&&!i.held))throw Error('Resolva a captura excedente antes de pescar.');
 if(fishStored(s,id)>Number(currentPlayer(s).fish_capacity??0)+1e-8)throw Error('Alivie a sobrecarga do balde antes de pescar.');(s.fishing??={})[id]={phase:'wait-roll',region,rod,line,bait:'',scoreMode:true,playerWins:0,fishWins:0};return 'Pescaria iniciada. O mestre vai rolar o D4 de espera.';}
export function cast(s,id,region,wait,rods,bait=""){assertTurn(s,id);const {rod,line}=equipment(s,id,rods);if(!rod||!line)throw Error('Equipe uma vara e linha do inventário.');if(!region||line.length<region.depth)throw Error('A linha não alcança a região.');if(s.fishing?.[id])throw Error('Já está pescando.');if(s.expedition?.journeys?.[id])throw Error('Termine a ação em andamento.');if(pUnavailable(s))throw Error('Descanse ou procure o hospital antes de pescar.');if(s.items.some(i=>i.owner===id&&i.held))throw Error('Guarde ou solte o peixe que está nas mãos.');
 if(s.items.some(i=>i.owner===id&&i.overflow&&!i.dirty&&!i.held))throw Error('Resolva a captura excedente antes de pescar.');
 if(fishStored(s,id)>Number(currentPlayer(s).fish_capacity??0)+1e-8)throw Error('Alivie a sobrecarga do balde antes de pescar.');if(bait&&!s.items.some(i=>i.owner===id&&i.kind==='item'&&!i.equipped&&i.name===bait&&i.quantity>0))throw Error('Isca indisponível.');(s.fishing??={})[id]={phase:'wait',remaining:roll(wait,4),region,rod,line,bait};}
export function resolveWaitRoll(s,id,die,{allowOffTurn=false}={}){if(!allowOffTurn)assertTurn(s,id);const f=s.fishing?.[id];if(f?.phase!=='wait-roll')throw Error('O D4 de espera não está pendente.');f.remaining=roll(die,4);f.phase=f.remaining===1?'bite':'wait';return f.remaining===1?'A mordida veio imediatamente.':'A pescaria vai esperar '+f.remaining+' turnos.';}
export function waitFishingTurn(s,id){assertTurn(s,id);const f=s.fishing?.[id];if(f?.phase!=='wait')throw Error('Não há espera para avançar.');f.remaining=Math.max(0,f.remaining-1);if(!f.remaining)f.phase='bite';return f.phase==='bite'?'A mordida veio!':'A pescaria continua. '+f.remaining+' turno(s) de espera.';}
export function waitTurn(s,id,baitDie){
 assertTurn(s,id);
 const f=s.fishing?.[id];
 if(f?.phase!=='wait')throw Error('Não está esperando.');
 if(f.remaining===1&&f.bait){
  const d=roll(baitDie,10);
  if(d>2){
   const i=s.items.find(x=>x.owner===id&&x.kind==='item'&&!x.equipped&&x.name===f.bait&&x.quantity>0);
   if(!i)throw Error('Isca indisponível. Recolha a linha.');
   if(--i.quantity===0)s.items=s.items.filter(x=>x!==i);
  }
 }
 if(--f.remaining===0)f.phase='bite';
}
export function hook(s,id,species,rules,d10,{allowOffTurn=false}={}){if(!allowOffTurn)assertTurn(s,id);const f=s.fishing?.[id],p=s.players.find(x=>x.id===id);if(f?.phase!=='weight'||!species||f.chosen!==species.id||!rules)throw Error('Espécie ou regras indisponíveis.');const m=f.mutation||{},w=Math.max(.001,Math.round(weight(+(species.min_weight??0.1),+(species.max_weight??1),roll(d10,10))*(m.weight??1)*10)/10),pen=penalty(w,f.rod.capacity);if(!Number.isFinite(pen)){f.phase='break';return;}const res=f.rod.resilience+Math.floor((p.resistencia??0)/2)+(p.forca??0);Object.assign(f,{phase:'fight',species:species.id,name:species.name,rarity:species.rarity,weight:w,pulls:Math.max(1,rules.pulls+(m.pulls||0)),maxPulls:Math.max(1,rules.pulls+(m.pulls||0)),difficulty:rules.difficulty+(m.difficulty||0),resilience:res,maxRes:res,pullBonus:f.rod.pull,penalty:pen,lost:0,history:[]});}
export const xpDefaults={Comum:5,Incomum:10,Inusitado:15,Raro:25,'Épico':40,'Lendário':60,'Mítico':100,'Exótico':150,'Único':250,Secret:500};
export function xpForFish(s,fish){if(Number.isSafeInteger(fish?.xp)&&fish.xp>=0)return fish.xp;const legacy=(s.xp_rules??[]).find(x=>x.rarity===fish?.rarity)?.amount;return Number.isSafeInteger(legacy)&&legacy>=0?legacy:xpDefaults[fish?.rarity]??0;}
export function grantExperience(player,amount){player.level=Number(player.level??1);player.points=Number(player.points??0);player.xp=Number(player.xp??0)+amount;let levels=0;while(player.level<100&&player.xp>=100+25*(player.level-1)){player.xp-=100+25*(player.level-1);player.level++;player.points++;levels++;}return levels;}
export function awardCapture(s,p,fish,{weight,origin,perfect=false,mutation,rod=1,xp},idFactory){
 const first=!s.discoveries.some(d=>d.owner===p.id&&d.species_id===fish.id);
 const overflow=fishStored(s,p.id)+weight>Number(p.fish_capacity??0)+1e-8;
 const item={id:idFactory(),owner:p.id,kind:'peixe',name:fish.name,species_id:fish.id,quantity:1,weight,size:1,
  durability:100,mutation:mutation?.name||'Normal',mutation_multiplier:mutation?.price??1,perfect,equipped:false,
  rod_multiplier:rod,market_multiplier:1,captured_day:s.world.day,captured_round:s.world.round,overflow};
 if(origin)item.origin={island:origin.island,name:origin.name};
 s.items.push(item);
 if(first)s.discoveries.push({id:idFactory(),owner:p.id,species_id:fish.id});
 const gain=Number.isSafeInteger(fish.xp)&&fish.xp>=0?fish.xp:xp??xpForFish(s,fish);
 grantExperience(p,gain*(first?2:1));
 for(const q of s.expedition?.log??[])if(q.owner===p.id&&q.kind==='catch'&&q.target===fish.id&&!q.claimed)q.progress=Math.min(q.goal,q.progress+1);
 for(const e of s.worldSystems?.events??[]){
  if(e.type!=='Competição'||!e.prize||e.island&&e.island!==origin?.island||e.region&&e.region!==origin?.name)continue;
  const key=w=>w.day+'T'+String(w.round).padStart(2,'0');
  if(key(s.world)<key(e.start)||key(s.world)>key(e.end))continue;
  const results=(s.expedition??={}).scores??={};
  const list=results[e.id]??=[];
  list.push({owner:p.id,weight});
 }
 return item;
}
export function pull(s,id,a,b,xp,idFactory){
 assertTurn(s,id);
 const f=s.fishing?.[id];
 if(f?.phase!=='fight')throw Error('Não há disputa.');
 const n=dispute(f,roll(a,20),roll(b,20));
 delete n.playerDie;
 n.history=[...f.history,`${n.player} × ${n.fish}`].slice(-25);s.fishing[id]=n;
 if(n.player===n.fish)return 'tie';
 if(n.resilience<=0){n.phase='break';return 'break';}
 if(n.pulls>0)return 'continue';
 const fish=(s.species??[]).find(x=>x.id===n.species)||{id:n.species,name:n.name,rarity:n.rarity};
 awardCapture(s,currentPlayer(s),fish,{weight:n.weight,origin:n.region,perfect:n.lost===0,mutation:n.mutation,rod:n.rod.money,xp},idFactory);
 delete s.fishing[id];
 return 'capture';
}
export function fishScore(s,id,outcome,idFactory){assertTurn(s,id);const f=s.fishing?.[id];if(!f||f.phase!=='fight'||!f.scoreMode)throw Error('A disputa por vitórias ainda não está disponível.');if(!['player','fish'].includes(outcome))throw Error('Resultado de disputa inválido.');f.playerWins??=0;f.fishWins??=0;if(outcome==='player'){f.playerWins++;if(f.playerWins>=f.maxPulls){const fish=s.species.find(x=>x.id===f.species)||{id:f.species,name:f.name,rarity:f.rarity};awardCapture(s,currentPlayer(s),fish,{weight:f.weight,origin:f.region,perfect:f.fishWins===0,mutation:f.mutation,rod:f.rod.money},idFactory);delete s.fishing[id];return 'capture';}}else{f.fishWins++;if(f.fishWins>=f.maxRes){f.phase='break';return 'break';}}return 'continue';}
export function resolveBreak(s,id,d20,{allowOffTurn=false}={}){if(!allowOffTurn)assertTurn(s,id);const f=s.fishing?.[id];if(f?.phase!=='break')throw Error('Não há fuga pendente.');const broken=f.line?roll(d20,20)<=f.line.breakAt:false;if(broken){const i=s.items.findIndex(i=>i.owner===id&&i.kind==='item'&&i.equipped&&i.name===f.line.name);if(i>=0)s.items.splice(i,1);}delete s.fishing[id];return broken;}

export const rarities=['Comum','Incomum','Inusitado','Raro','Épico','Lendário','Mítico','Exótico','Único','Secret'];
export const rodThresholds={Stick:[10,19,20],Inicial:[8,14,19,21],Sorte:[6,12,19,22,23],Firme:[4,8,19,20,21],Mista:[4,8,15,19,22,23]};
export function rarityRoll(rod,luck,d20){const score=roll(d20,20)+Number(luck||0)+Number(rod.find||0),thresholds=rod.thresholds||rodThresholds[rod.name]||[1,15,20];let rank=-1;thresholds.forEach((v,i)=>{if(score>=v)rank=i});return {score,rarity:rarities[rank]??null};}
const weatherMatches=(filter,weather)=>!filter||filter===weather||filter==='Limpo'&&weather==='Ensolarado';
export function eligibleSpecies(species,rules,region,rarity,period,weather,bait=''){return species.filter(sp=>{const r=rules[sp.id];return r&&sp.rarity===rarity&&(!r.island||r.island===region.island)&&(!r.region||r.region===region.name)&&(!r.period||r.period===period)&&weatherMatches(r.weather,weather)&&(!r.bait||r.bait===bait);});}
export function chooseSpecies(s,id,d20,species,rules,period,weather,{allowOffTurn=false}={}){if(!allowOffTurn)assertTurn(s,id);const f=s.fishing?.[id];if(f?.phase!=='bite')throw Error('Não há mordida.');const r=rarityRoll(f.rod,s.players.find(x=>x.id===id)?.sorte,d20);const time=w=>w.day+'T'+String(w.round).padStart(2,'0');
 const arrivals=(s.worldSystems?.events??[]).filter(e=>e.type==='Migração'&&e.species&&time(e.start)<=time(s.world)&&time(s.world)<=time(e.end)&&(!e.island||e.island===f.region.island)&&(!e.region||e.region===f.region.name));
 const effective={...rules};
 for(const e of arrivals) effective[e.species]={pulls:3,difficulty:0,...rules[e.species],island:'',region:''};
 const candidates=eligibleSpecies(species,effective,f.region,r.rarity,period,weather,f.bait);Object.assign(f,r,{phase:candidates.length?'species':'empty',candidates:candidates.map(x=>x.id)});return candidates.length;}
export function speciesRoll(s,id,d,{allowOffTurn=false}={}){if(!allowOffTurn)assertTurn(s,id);const f=s.fishing?.[id];if(f?.phase!=='species')throw Error('Role a raridade primeiro.');f.chosen=f.candidates[roll(d,f.candidates.length)-1];f.phase='mutation';}
export function mutationRoll(s,id,d20,mutations,period,weather,{allowOffTurn=false}={}){if(!allowOffTurn)assertTurn(s,id);const f=s.fishing?.[id];if(f?.phase!=='mutation')throw Error('Selecione a espécie primeiro.');const valid=mutations.filter(m=>(!m.species||m.species===f.chosen)&&(!m.island||m.island===f.region.island)&&(!m.region||m.region===f.region.name)&&(!m.period||m.period===period)&&weatherMatches(m.weather,weather));f.mutations=roll(d20,20)+Number(s.players.find(x=>x.id===id)?.sorte||0)>=20?valid:[];f.phase=f.mutations.length?'mutation-choice':'weight';}
export function mutationChoice(s,id,d,{allowOffTurn=false}={}){if(!allowOffTurn)assertTurn(s,id);const f=s.fishing?.[id];if(f?.phase!=='mutation-choice')throw Error('Não há mutação pendente.');const total=f.mutations.reduce((a,m)=>a+m.chance,0);let n=roll(d,total);f.mutation=f.mutations.find(m=>(n-=m.chance)<=0);f.phase='weight';}
export function fishStored(s,id){return s.items.filter(i=>i.owner===id&&i.kind==='peixe'&&!i.overflow).reduce((a,i)=>a+i.weight*i.quantity,0);}
export function resolveOverflow(s,id,itemId,action){const p=s.players.find(p=>p.id===id),i=s.items.find(i=>i.id===itemId&&i.owner===id&&i.kind==='peixe'&&i.overflow);if(!p||!i)throw Error('Captura excedente não encontrada.');if(action==='store'){if(fishStored(s,id)+i.weight*i.quantity>p.fish_capacity+1e-8)throw Error('Não cabe no balde.');checkpoint(i,s.world,1);i.overflow=false;delete i.held;delete i.ground;}else if(action==='ground'){i.dirty=true;i.perfect=false;i.held=false;if(i.origin||s.expedition?.locations?.[id])i.ground={...(s.expedition?.locations?.[id]??i.origin)};}else if(action==='release'){s.items=s.items.filter(x=>x.id!==itemId);}else if(action==='hold'){if(s.items.some(x=>x.owner===id&&x.held&&x.id!==itemId))throw Error('Já está carregando um peixe nas mãos.');i.held=true;delete i.ground;}else throw Error('Ação desconhecida.');}
export function deterioration(item,world,days=1){if(!item.captured_day)return {label:'Sem data de captura',factor:1};const ratio=agingRatio(item,world,days);return ratio>=1?{label:'Estragado',factor:.1}:ratio>=.75?{label:'Quase estragado',factor:.5}:ratio>=.5?{label:'Envelhecido',factor:.8}:{label:'Fresco',factor:1};}
