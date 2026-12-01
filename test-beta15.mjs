import assert from 'node:assert/strict';
import {saveDefinition,transact,craft,useItem,count} from './items-local.js';
import {saveOffer,saveShop,request,decide} from './commerce-local.js';
const s={players:[{id:'p',capacity:4,money:1000,vida:90,energia:50,saciedade:10}],items:[],world:{day:'1980-01-01',round:12},catalog:{'fish-rules':{f:{bait:'Graveto'}}}};
const d=(id,name,size,extra={})=>({id,name,size,vida:0,energia:0,saciedade:0,...extra});let i=0;const uid=()=>`i${++i}`;
saveDefinition(s,d('g','Graveto',.5));saveDefinition(s,d('s','Sopa',1,{saciedade:35,recipe:{g:2}}));transact(s,'p',{g:2},{},uid);assert.equal(s.items[0].catalog_id,'g');assert.equal(s.items[0].size,.5);
saveShop(s,{id:'l',name:'Loja',start:1,end:48,closed:[]});saveOffer(s,{id:'o',shopId:'l',name:'Graveto',price:10,stock:2,size:1});assert.equal(s.commerce.offers[0].catalog_id,'g');assert.equal(s.commerce.offers[0].size,.5);
saveDefinition(s,d('g','Galho',.5));assert.equal(s.items[0].name,'Galho');assert.equal(s.commerce.offers[0].name,'Galho');assert.equal(s.catalog['fish-rules'].f.bait,'Galho');assert.equal(s.catalog['custom-items'].find(x=>x.id==='s').recipe.g,2);
request(s,{id:'a',owner:'p',type:'buy',shopId:'l',offerId:'o',quantity:1});decide(s,'a',true,true,1,10);assert.equal(count(s,'p',d('g','Galho',.5)),3);assert.equal(s.items.at(-1).catalog_id,'g');
// explicit IDs make the test independent of runtime crypto support
if(!globalThis.crypto){const {webcrypto}=await import('node:crypto');globalThis.crypto=webcrypto;}
craft(s,'p','s');assert.equal(count(s,'p',d('g','Galho',.5)),1);useItem(s,'p','s');assert.equal(s.players[0].saciedade,45);const before=structuredClone(s);assert.throws(()=>craft(s,'p','s'),/insuficientes/);assert.deepEqual(s,before);assert.throws(()=>transact(s,'p',{g:100},{},uid),/espaço/);assert.deepEqual(s,before);assert.throws(()=>useItem(s,'p','g'),/não possui efeito/);assert.deepEqual(s,before);assert.throws(()=>saveDefinition(s,d('new','GALHO',1)),/repetido/);
console.log('Beta 15: vínculos de catálogo, renomeação, tamanho, loja, fabricação e consumo atômico OK.');
