import {definitions} from './items-local.js';
import {buckets} from './buckets-local.js';
import {lines} from './fishing-local.js';
import {nets,spears} from './expedition-local.js';
export function registry(s,rods){
 const rows=[...rods.map(x=>({...x,key:'rod:'+x.name,category:'Varas',size:1})),...lines.map(x=>({...x,key:'line:'+x.name,category:'Linhas',size:.5})),...buckets(s).map(x=>({...x,key:'bucket:'+x.name,category:'Baldes',size:2})),...nets.map(x=>({...x,key:'net:'+x.name,category:'Redes'})),...spears.map(x=>({...x,key:'spear:'+x.name,category:'Lanças e arpões'})),...definitions(s).map(x=>({...x,key:'item:'+x.id,category:x.category||'Outros',size:x.size??1,catalog_id:x.id}))];
 return rows.map(x=>({...x,individual:['Varas','Linhas','Baldes','Redes','Lanças e arpões'].includes(x.category)&&!x.catalog_id}));
}
export function grant(s,owner,key,quantity,rods,idFactory=()=>crypto.randomUUID()){
 const p=s.players.find(x=>x.id===owner),d=registry(s,rods).find(x=>x.key===key);
 if(!p||!d||!Number.isSafeInteger(quantity)||quantity<1||quantity>1000)throw Error('Item, jogador ou quantidade inválidos.');
 const used=s.items.filter(x=>x.owner===owner&&x.kind==='item'&&!x.equipped).reduce((a,x)=>a+x.size*x.quantity,0);
 if(used+d.size*quantity>p.capacity+1e-8)throw Error('Sem espaço na mochila.');
 const make=q=>({id:idFactory(),owner,kind:'item',name:d.name,size:d.size,quantity:q,durability:100,equipped:false,...(d.catalog_id?{catalog_id:d.catalog_id}:{})});
 if(d.individual){for(let n=0;n<quantity;n++)s.items.push(make(1));}else{s.items.push(make(quantity));}
 return d;
}
export function itemCategory(s,i,rods){if(i.kind==='peixe')return 'Capturas';const rows=registry(s,rods);return (i.catalog_id?rows.find(x=>x.catalog_id===i.catalog_id):rows.find(x=>x.name===i.name))?.category||'Outros';}
