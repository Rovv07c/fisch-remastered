import {chapters} from './manual.js';
import {nets,spears,regionKey} from './expedition-local.js?v=086';
import {lines,xpDefaults} from './fishing-local.js?v=086';
import {buckets} from './buckets-local.js';
import {defaultRods} from './actions-online.js?v=086';
const home={id:'1',island:'Lago Maroto',name:'Cais',depth:3};
const lake={id:'2',island:'Lago Maroto',name:'Lago das Palmeiras',depth:4};
const reef={id:'3',island:'Ilha da Brisa',name:'Porto dos Corais',depth:8};
export function newPlayer(id,name) {
  return {id,name,role:'player',money:5000,level:1,xp:0,points:0,vida:100,energia:100,saciedade:100,
    forca:0,honra:50,velocidade:0,resistencia:0,sorte:0,carisma:0,capacity:10,fish_capacity:10};
}
export function linkPlayer(s,id,name,kit=true) {
  if(s.players.some(p=>p.id===id))throw Error('Jogador já vinculado.');
  const p=newPlayer(id,name);
  s.players.push(p);
  s.world.turn_count=s.players.length;
  if(kit){
    for(const [gear,size] of [['Stick',1],['Linha 4 m',.5],['Balde Velho',2]])s.items.push({
      id:crypto.randomUUID(),owner:id,kind:'item',name:gear,quantity:1,size,durability:100,equipped:true
    });
    const r=s.catalog?.regions?.find(r=>r.island===home.island&&r.name===home.name);
    if(r){s.expedition??={};(s.expedition.locations??={})[id]={island:r.island,name:r.name};}
  }
}
export function starterCampaign() {
  const store='loja-artigos', w={id:1,day:'1980-01-01',round:1,turn:1,weather:'Ensolarado'};
  const offers=[
    ...defaultRods.map((x,i)=>({...x,price:[0,2500,7500,7500,15000][i],size:1})),
    ...buckets({}).map((x,i)=>({...x,price:[500,1200,2500,5000][i],size:2})),
    ...lines.map((x,i)=>({...x,price:[600,1200,1800,2500][i],size:.5})),
    ...nets,...spears,{name:'Minhoca',price:20,size:.25},{name:'Marmita',price:120,size:.5}];
  const catalog={
    regions:[home,lake,reef],
    'fish-rules':{s1:{pulls:2,difficulty:0},s2:{pulls:3,difficulty:1},s3:{pulls:4,difficulty:3,island:reef.island}},
    'custom-items':[
      {id:'bait-worm',name:'Minhoca',description:'Isca pequena para pesca com vara.',size:.25,category:'Iscas',vida:0,energia:0,saciedade:0},
      {id:'meal-basic',name:'Marmita',description:'Uma refeição para o caminho.',size:.5,category:'Comida',vida:0,energia:8,saciedade:30}
    ]
  };
  const seed={world:w,players:[],items:[],discoveries:[],npcs:[],shops:[],npc_relations:[],
    manual:chapters.map(([title,body],i)=>({id:'chapter-'+i,title,body,position:i+1})),
    xp_rules:Object.entries(xpDefaults).map(([rarity,amount],i)=>({id:'xp-'+i,rarity,amount})),
    species:[
      {id:'s1',name:'Lambari',rarity:'Comum',xp:5,details:'Cardumes pequenos perto da margem.',price:100,min_weight:.1,max_weight:.4},
      {id:'s2',name:'Carpa',rarity:'Incomum',xp:10,details:'Prefere águas calmas e mais fundas.',price:200,min_weight:.8,max_weight:3},
      {id:'s3',name:'Corvino de Coral',rarity:'Inusitado',xp:15,details:'Peixe do recife da Ilha da Brisa.',price:350,min_weight:2,max_weight:5}
    ],catalog,
    expedition:{sites:{
      [regionKey(home)]:{port:true,bank:true,mealPrice:180,housePrice:7000,fare:1000},
      [regionKey(lake)]:{nets:true,license:true,licensePrice:120,tier:1},
      [regionKey(reef)]:{port:true,nets:true,dive:true,fare:1000,tier:2}
    },quests:[{id:'primeira-pesca',name:'Do cais para o balde',description:'Capture um lambari para a sua primeira expedição.',kind:'catch',target:'s1',goal:1,reward:150}]},
    worldSystems:{islands:Object.fromEntries([home,reef].map(r=>[r.island,{weights:[8,5,4,2,1],weather:'Ensolarado',period:w.day+'/0'}])),market:{},events:[]},
    commerce:{shops:[{id:store,name:'Artigos de pesca',location:'Cais',island:home.island,region:home.name,start:9,end:34,closed:[0,6]}],
      offers:offers.map(({name,price,size},i)=>({id:'oferta-inicial-'+i,shopId:store,name,price,size,stock:10,
        ...(i===offers.length-2?{catalog_id:'bait-worm'}:i===offers.length-1?{catalog_id:'meal-basic'}:{})})),requests:[],notices:[]}};
  return seed;
}
