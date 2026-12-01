import {toolModels,location,at,ready} from './expedition-local.js';
import {finishTurn} from './turn-local.js';
import {lines,roll} from './fishing-local.js';
import {buckets} from './buckets-local.js';
import {conservation} from './buckets-local.js';
import {definitions} from './items-local.js';
import {news,editionName,newspaperSize} from './news-local.js';
import {marketFactor,activeEvents} from './world-local.js';
import {deterioration} from './fishing-local.js';
const mutations={Shiny:1.1,Listrado:1.2,Albino:1.15,Musgoso:1.3,Dourado:2};
export const bcp={id:'bcp',name:'BCP',start:8,end:40,closed:[],location:'Lago Maroto'};
const data=s=>s.commerce??={shops:[],offers:[],requests:[],notices:[]};
export const commerce=s=>s.commerce||{shops:[],offers:[],requests:[],notices:[]};
const integer=(n,min=0)=>Number.isSafeInteger(n)&&n>=min;
const player=(s,id)=>{const p=s.players.find(x=>x.id===id);if(!p)throw Error('Jogador não encontrado.');return p;};
const shop=(s,id)=>{const x=id==='bcp'?bcp:commerce(s).shops.find(x=>x.id===id);if(!x)throw Error('Loja inexistente.');return x;};
export function isOpen(s,x){const day=new Date(s.world.day+'T00:00:00Z').getUTCDay(),r=s.world.round;return !(x.closed??[]).includes(day)&&(x.start<=x.end?r>=x.start&&r<=x.end:r>=x.start||r<=x.end);}
export function saveShop(s,x){if(!x.id||x.id==='bcp'||!x.name.trim()||!integer(x.start,1)||x.start>48||!integer(x.end,1)||x.end>48||!Array.isArray(x.closed)||x.closed.some(d=>!integer(d)||d>6))throw Error('Dados da loja inválidos.');const d=data(s);d.shops=[...d.shops.filter(y=>y.id!==x.id),x];}
export function saveOffer(s,x){shop(s,x.shopId);if(x.shopId==='bcp'||!x.id||!x.name.trim()||!integer(x.price)||!integer(x.stock)||![.25,.5,1,2,4].includes(x.size))throw Error('Oferta inválida.');if(x.editionId){const e=news(s).editions.find(e=>e.id===x.editionId&&e.status==='published');if(!e||x.name!==editionName(e)||x.size!==newspaperSize)throw Error('Oferta de jornal inválida.');}const def=!x.editionId&&definitions(s).find(d=>d.name===x.name);if(def){x={...x,catalog_id:def.id,size:def.size??1};}const d=data(s);d.offers=[...d.offers.filter(y=>y.id!==x.id),x];}
export function notify(s,owner,text,kind='info'){
 const notices=data(s).notices;
 notices.push({owner,text,kind,day:s.world.day,round:s.world.round});
}
export function fishValue(s,i,days=1){const sp=s.species.find(x=>x.id===i.species_id);if(!sp||i.kind!=='peixe')throw Error('Espécie indisponível para venda.');const v=Math.round(i.weight*i.quantity*sp.price*(i.mutation_multiplier??mutations[i.mutation]??1)*(i.dirty ? .25:i.perfect?1.5:1)*(i.rod_multiplier??1)*marketFactor(s,i.species_id)*deterioration(i,s.world,conservation(s,i,days)).factor);if(!integer(v))throw Error('Preço de venda inválido.');return v;}
export function quote(s,r,days=1){const p=player(s,r.owner),x=shop(s,r.shopId);if(!isOpen(s,x))throw Error('A loja está fechada.');if(r.type==='buy'){const o=commerce(s).offers.find(x=>x.id===r.offerId&&x.shopId===r.shopId);if(!o||!integer(r.quantity,1)||r.quantity>1000||r.quantity>o.stock)throw Error('Estoque insuficiente.');if(o.editionId&&(!news(s).editions.some(e=>e.id===o.editionId&&e.status==='published')||r.quantity!==1||s.items.some(i=>i.owner===p.id&&i.editionId===o.editionId)))throw Error('Compre apenas uma cópia de uma edição que você ainda não possui.');const discount=Math.max(0,...activeEvents(s,{island:x.island,name:x.region}).filter(e=>e.type==='Promoção').map(e=>Number(e.discount)||0));
 const total=Math.round(o.price*r.quantity*(1-Math.min(90,discount)/100));if(!integer(total))throw Error('Valor inválido.');if(p.money<total)throw Error('Você nem tem dinheiro, cara.');const used=s.items.filter(i=>i.owner===p.id&&i.kind==='item'&&!i.equipped).reduce((a,i)=>a+i.size*i.quantity,0);if(used+o.size*r.quantity>p.capacity+1e-8)throw Error('Sem espaço na mochila.');return {total,label:`${o.name} × ${r.quantity}`,offer:o};}if(r.type!=='sell'||r.shopId!=='bcp'||!Array.isArray(r.itemIds)||!r.itemIds.length||new Set(r.itemIds).size!==r.itemIds.length)throw Error('Venda inválida.');const items=r.itemIds.map(id=>s.items.find(i=>i.id===id&&i.owner===p.id&&i.kind==='peixe'&&!i.ground));if(items.some(i=>!i))throw Error('Uma captura já não está disponível.');const total=Math.round(items.reduce((a,i)=>a+fishValue(s,i,days),0)*(1+(r.negotiation?.percent??0)/100));if(!integer(total)||!integer(p.money+total))throw Error('Valor inválido.');return {total,label:items.map(i=>`${i.name} × ${i.quantity}`).join(', '),items};}
export function request(s,r,days=1){if(!r.id||commerce(s).requests.some(x=>x.id===r.id||x.owner===r.owner&&x.type===r.type&&x.status==='pending'))throw Error('Já existe uma solicitação pendente desse tipo.');const q=quote(s,r,days);const entry={...r,status:'pending',quoted:q.total,label:q.label,day:s.world.day,round:s.world.round};data(s).requests.push(entry);notify(s,'master',`${player(s,r.owner).name}: ${r.type==='buy'?'compra':'venda'} de ${q.label}.`,'request');notify(s,r.owner,'Deixa eu ver com seu mestre.','request');return entry;}
export function decide(s,id,approve,present,days=1,expected){const r=commerce(s).requests.find(x=>x.id===id);if(!r||r.status!=='pending')throw Error('Solicitação já resolvida ou inexistente.');if(!approve){r.status='declined';notify(s,r.owner,'Solicitação recusada. Nenhum valor foi movimentado.');return;}if(!present)throw Error('Confirme que o jogador está no estabelecimento.');const q=quote(s,r,days);if(q.total!==expected||q.total!==r.quoted)throw Error('O preço mudou. Recuse a solicitação e peça uma nova cotação.');const p=player(s,r.owner),loc=location(s,r.owner),tradeShop=shop(s,r.shopId);
 if(loc){ready(s,r.owner);if(tradeShop.island&&(loc.island!==tradeShop.island||tradeShop.region&&!at(loc,{island:tradeShop.island,name:tradeShop.region})))throw Error('O jogador precisa estar na região da loja.');}
 if(r.type==='buy'){p.money-=q.total;q.offer.stock-=r.quantity;const individual=!q.offer.editionId&&[...lines,...buckets(s),...toolModels,...(s.catalog?.rods??['Stick','Inicial','Sorte','Firme','Mista'].map(name=>({name})))].some(x=>x.name===q.offer.name);const make=(quantity,suffix='')=>({id:`purchase-${r.id}${suffix}`,owner:p.id,kind:'item',name:q.offer.name,quantity,size:q.offer.size,durability:100,equipped:false,...(q.offer.editionId?{editionId:q.offer.editionId}:q.offer.catalog_id?{catalog_id:q.offer.catalog_id}:{})});if(individual&&r.quantity>1){for(let n=0;n<r.quantity;n++)s.items.push(make(1,`-${n}`));}else s.items.push(make(r.quantity));}else{p.money+=q.total;const ids=new Set(r.itemIds);s.items=s.items.filter(i=>!ids.has(i.id));}r.status='approved';r.final=q.total;notify(s,r.owner,`${r.type==='buy'?'Compra':'Venda'} aprovada: ${q.label}.`);notify(s,'master',`Transação concluída: ${q.label}.`);if(loc)finishTurn(s);return q.total;}
export function cancel(s,id,owner){const r=commerce(s).requests.find(x=>x.id===id&&x.owner===owner&&x.status==='pending');if(!r)throw Error('Solicitação não disponível.');r.status='cancelled';notify(s,'master',`${player(s,owner).name} cancelou uma solicitação.`);}

export function negotiate(s,id,die,interpretation,days=1){
 const r=commerce(s).requests.find(x=>x.id===id&&x.type==='sell'&&x.status==='pending');
 if(!r||r.negotiation)throw Error('Negociação indisponível ou já realizada.');
 const attempted=data(s).negotiated??=[];
 if(r.itemIds.some(id=>attempted.includes(id)))throw Error('Uma dessas capturas já teve tentativa de negociação.');
 if(!integer(interpretation)||interpretation>10)throw Error('Avalie a interpretação de 0 a 10.');
 const score=roll(die,20)+(player(s,r.owner).carisma??0)+interpretation;
 const percent=score>=30?15:score>=22?10:score>=15?5:0;
 const old=quote(s,r,days);
 if(old.total!==r.quoted)throw Error('O preço mudou. Solicite nova cotação.');
 const negotiation={score,percent};
 const q=quote(s,{...r,negotiation},days);
 r.negotiation=negotiation;r.quoted=q.total;
 attempted.push(...r.itemIds);
 notify(s,r.owner,'Negociação: '+score+' no total, +'+percent+'%.');
 return {total:q.total,score,percent};
}
