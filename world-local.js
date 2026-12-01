import {roll} from './fishing-local.js';
export const periodNames=['Madrugada','Manhã','Meio-dia','Tarde','Noitinha','Noite'];
export const weatherNames=['Ensolarado','Nublado','Chuvoso','Neblina','Tempestade'];
export const defaultWeatherWeights=[8,5,4,2,1];
export const periodKey=w=>`${w.day}/${Math.floor((w.round-1)/8)}`;
export const tick=w=>Date.parse(w.day+'T00:00:00Z')/86400000*48+Number(w.round)-1;
export const weekKey=w=>Math.floor((Date.parse(w.day+'T00:00:00Z')-Date.UTC(1980,0,1))/604800000);
function data(s){return s.worldSystems??={islands:{},market:{},events:[]};}
export function configureIsland(s,name,weights){name=String(name).trim();if(!name)throw Error('Informe a ilha.');if(weights.length!==5||weights.some(x=>!Number.isInteger(x)||x<0)||weights.reduce((a,b)=>a+b,0)!==20)throw Error('Distribua exatamente 20 faces inteiras entre os cinco climas.');const d=data(s);Object.defineProperty(d.islands,name,{value:{...(Object.hasOwn(d.islands,name)?d.islands[name]:{}),weights:[...weights]},enumerable:true,writable:true,configurable:true});}
export function climate(s,name){const r=Object.hasOwn(s.worldSystems?.islands||{},name)?s.worldSystems.islands[name]:null;return {weather:r?.weather||s.world.weather,weights:r?.weights||defaultWeatherWeights,pending:r?.period!==periodKey(s.world)};}
export function setWeather(s,name,{die,weather}){const c=climate(s,name);if(die!==undefined){let x=roll(die,20);weather=weatherNames.find((_,i)=>(x-=c.weights[i])<=0);}if(!weatherNames.includes(weather))throw Error('Clima inválido.');const d=data(s);Object.defineProperty(d.islands,name,{value:{weights:[...c.weights],weather,period:periodKey(s.world)},enumerable:true,writable:true,configurable:true});return weather;}
export function weatherForFishing(s,region){const c=climate(s,region.island);if(c.pending)throw Error('Atualize o clima desta ilha em Mundo beta antes de pescar.');return c.weather;}
export function marketPercent(sign,die){const d=roll(die,20);if(!['up','down'].includes(sign))throw Error('Informe o lado da moeda.');const v=d<=5?10:d<=10?25:d<=15?50:d<=19?75:sign==='up'?100:90;return sign==='up'?v:-v;}
export function setMarket(s,species,sign,die){if(!s.species.some(x=>x.id===species))throw Error('Espécie inexistente.');const percent=marketPercent(sign,die),d=data(s),key=weekKey(s.world);(d.market[key]??={})[species]=percent;return percent;}
export function clearMarket(s,species){const d=data(s);delete d.market[weekKey(s.world)]?.[species];}
export function marketFactor(s,species){return 1+(s.worldSystems?.market?.[weekKey(s.world)]?.[species]??0)/100;}
export function addEvent(s,e){if(!e.name.trim()||!Number.isFinite(tick(e.start))||!Number.isFinite(tick(e.end))||tick(e.end)<tick(e.start)||![e.start,e.end].every(w=>Number.isInteger(w.round)&&w.round>=1&&w.round<=48))throw Error('Evento ou intervalo inválido.');if(e.region&&!e.island)throw Error('Escolha uma ilha para restringir a região.');const d=data(s);d.events=[...d.events.filter(x=>x.id!==e.id),e];}
export function removeEvent(s,id){const d=data(s);d.events=d.events.filter(x=>x.id!==id);}
export function eventStatus(e,w){return tick(w)<tick(e.start)?'Agendado':tick(w)>tick(e.end)?'Encerrado':'Ativo';}
export function activeEvents(s,region){return (s.worldSystems?.events||[]).filter(e=>eventStatus(e,s.world)==='Ativo'&&(!e.island||e.island===region?.island)&&(!e.region||e.region===region?.name));}
export function checkFishing(s,region){if(!region)throw Error('Selecione uma região.');if(activeEvents(s,region).some(e=>e.type==='Fechamento'))throw Error('A pesca está fechada nesta região por um evento.');return weatherForFishing(s,region);}
