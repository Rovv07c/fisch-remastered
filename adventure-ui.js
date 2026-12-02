import * as x from './expedition-local.js?v=086';
import {tick,climate,eventStatus} from './world-local.js';

function element(parent,tag,text) {
  const n=document.createElement(tag);
  if(text!=null)n.textContent=text;
  parent.append(n);return n;
}
const itemRows=(items,models)=>items.filter(i=>i.kind==='item'&&!i.equipped&&models.some(m=>m.name===i.name)).map(i=>[i.id,i.name+' × '+i.quantity]);
const amount=(name,label,max=10000000)=>({name,label,max,numeric:true});
const choice=(name,label,options)=>({name,label,options});
const keyPair=r=>[x.regionKey(r),r.island+' / '+r.name];
function addForm(parent,label,fields,action,options={}) {
  const form=element(parent,'form');
  form.className='action-form';
  for(const f of fields) {
    const lab=element(form,'label',f.label), input=element(lab,f.options?'select':'input');
    input.name=f.name;input.required=!f.optional;
    if(f.options)for(const [value,name] of f.options){const o=element(input,'option',name);o.value=value;}
    else if(f.numeric){input.type='number';input.min=f.min??1;input.max=f.max;input.step='1';}
    if(f.value!=null)input.value=f.value;
  }
  const b=element(form,'button',label);
  b.disabled=options.disabled||fields.some(f=>f.options&&!f.options.length);
  form.onsubmit=e=>{
    e.preventDefault();
    const payload=Object.fromEntries(new FormData(form));
    for(const f of fields) if(f.numeric)payload[f.name]=payload[f.name]===''?null:Number(payload[f.name]);
    action(payload);
  };
  return form;
}
function details(parent,title,open=false) {
  const section=element(parent,'details');section.open=open;
  element(section,'summary',title);return section;
}
function listEvents(section,events,world) {
  for(const e of events) {
    const entry=element(section,'article');entry.className='tile';
    element(entry,'h4',e.name+' · '+eventStatus(e,world));
    element(entry,'p',e.type+' · '+(e.island??'')+(e.region?' / '+e.region:''));
    element(entry,'p',e.description??'').className='preserve';
  }
}
export function buildAdventureView(s,id) {
  const loc=x.location(s,id),d=s.expedition??{};
  const p=s.players.find(y=>y.id===id);
  const rows=x.regions(s).map(r=>({...r,...x.regionConfig(s,r),weather:climate(s,r.island)}));
  const nets=(d.nets??[]).filter(n=>n.owner===id).map(({item,...n})=>({...n,population:netPopulation(s,n)}));
  return {location:loc,regions:rows,nets,journey:d.journeys?.[id],training:d.training?.[id],quests:d.quests??[],
    log:(d.log??[]).filter(q=>q.owner===id),properties:(d.properties??[]).filter(h=>h.owner===id),
    licenses:(d.licenses??[]).filter(l=>l.owner===id&&l.until>=tick(s.world)),honor:loc&&x.honor(p,loc.island),
    events:(s.worldSystems?.events??[]).filter(e=>e.public&&eventStatus(e,s.world)!=='Encerrado')};
}
function netPopulation(s,n) {
  if(tick(s.world)<n.placed+n.interval||tick(s.world)>=n.expires+2*n.interval)return 0;
  try{return x.netCandidates(s,n).length;}catch{return 0;}
}
export function adventurePanel(section,r,send) {
  const v=r.adventure??{}, p=r.player,loc=v.location,rows=v.regions??[],site=rows.find(y=>x.at(y,loc));
  const here=loc?x.regionKey(loc):'';
  const yours=r.world.yourTurn, free=yours&&!r.fishing&&!v.journey;
  const go=(parent,title,type,fields=[],build=payload=>payload,disabled=false)=>addForm(parent,title,fields,payload=>send(type,build(payload)),{disabled});
  const current=element(section,'div');current.className='port-hero';
  element(current,'h2','Carta náutica');
  element(current,'p',loc?loc.island+' / '+loc.name:'Posição inicial a definir com o mestre.');
  if(site)element(current,'p',`${site.depth} m · ${site.weather?.pending?'Clima aguardando atualização':site.weather?.weather??'Clima indefinido'} · Honra ${v.honor??50}/100`);
  if(v.journey) {
    element(current,'p',`${({travel:'Viagem',training:'Academia',hospital:'Hospital'})[v.journey.kind]} · ${v.journey.remaining} turno(s) restantes`);
    go(current,'Continuar ação','continue',[],undefined,!yours);
  } else if(free) {
    go(current,p.vida<=0?'Internar no hospital':'Descansar','recover',[],()=>({kind:p.vida<=0?'hospital':'rest'}));
    go(current,'Passar turno','pass');
  }
  if(r.fishing?.phase==='fight'&&!r.fishing.scoreMode&&yours&&!r.fishing.playerDie)go(current,'Enviar puxada','fish-roll',[amount('die','D20 físico do jogador',20)]);
  if(r.fishing?.playerDie)element(current,'p','D20 aguardando o dado do mestre.');

  const map=details(section,'Regiões e deslocamento',true);
  const cards=element(map,'div');cards.className='grid';
  for(const region of rows) {
    const card=element(cards,'article');card.className='tile';
    element(card,'h3',region.name);
    const services=[region.port&&'Porto',region.nets&&'Rede',region.bank&&'Banco',region.license&&'Licença',region.dive&&'Mergulho',region.tier&&'Academia',region.mealPrice&&'Restaurante',region.housePrice&&'Imóveis'].filter(Boolean);
    element(card,'p',region.island+' · '+region.depth+' m'+(services.length?' · '+services.join(' · '):''));
    if(!loc||!free)continue;
    const same=loc.island===region.island;
    if(!same&&(!site?.port||!region.port))continue;
    const die=same?[{...amount('die',x.at(loc,region)?'D4 a pé · opcional':'D8 a pé · opcional',x.at(loc,region)?4:8),optional:true}]:[];
    go(card,same?'Caminhar':'Viajar de barco','travel',die,d=>({region:x.regionKey(region),method:same?'walk':'boat',die:d.die??null}));
  }
  if(!rows.length)element(map,'p','Nenhuma região cadastrada.');
  if(site){
    const ops=details(section,'Ações nesta região');
    if(site.licensePrice)go(ops,'Comprar licença','permit',[amount('days','Dias de licença · '+site.licensePrice+' PC/dia',30)],d=>({...d,region:here}),!free);
    for(const l of v.licenses??[])element(ops,'p','Licença ativa · '+l.island+(l.region?' / '+l.region:''));
    if(site.bank){
      element(ops,'p','Saldo no banco · '+(p.bankBalance??0)+' PC');
      go(ops,'Confirmar movimentação','bank',[choice('kind','Operação',[['deposit','Depositar'],['withdraw','Sacar']]),amount('amount','Valor em PC')],undefined,!free);
    }
    if(site.tier){
      element(ops,'p','Academia · '+(v.training?.days??0)+'/7 dias · limite '+(5*site.tier)+' de Força Bruta');
      if(v.training?.days>=7)go(ops,'Resolver treino','training',[amount('die','D20 físico da semana',20)],undefined,!free);
      else go(ops,'Treinar por oito rodadas','train',[],undefined,!free);
    }
    if(site.mealPrice)go(ops,'Refeição · '+site.mealPrice+' PC','meal',[],()=>({region:here}),!free);
    if(site.housePrice){
      const owns=v.properties?.some(h=>h.region===here);
      go(ops,owns?'Descansar em casa':'Comprar imóvel · '+site.housePrice+' PC','property',[],()=>({region:here,kind:owns?'sleep':'buy'}),!free);
    }
    if(site.dive)go(ops,'Mergulhar','dive',[amount('die','D20 físico de mergulho',20)],d=>({...d,region:here}),!free);
    if(site.nets)go(ops,'Lançar rede','deploy',[choice('itemId','Rede',itemRows(r.items,x.nets))],d=>({...d,region:here}),!free);
    const tools=itemRows(r.items,x.spears);
    if(tools.length)go(ops,'Arremessar','strike',[choice('itemId','Lança ou arpão',tools),amount('distance','Distância do alvo (m)',10),amount('die','D20 físico de mira',20)],d=>({...d,region:here}),!free);
  }
  const fishing=details(section,'Redes e capturas fora do balde');
  for(const n of v.nets??[]){
    const card=element(fishing,'article');card.className='tile';
    const time=n.placed+n.interval-tick(r.world);
    element(card,'h3',n.model+' · '+n.island+' / '+n.name);
    element(card,'p',time>0?'Verifique em '+time+' rodada(s).':n.watched?'Com vigia.':'Sem vigia.');
    if(!x.at(loc,n))continue;
    if(!n.watched)go(card,'Vigiar rede','watch',[],()=>({netId:n.id}),!free);
    const dice=n.population?[amount('catchDie','D20 físico da quantidade',20),amount('fishDie','Dado físico de espécie (1–'+n.population+')',n.population),amount('weightDie','D10 físico de peso',10)]:[];
    go(card,'Recolher rede','retrieve',dice,d=>({netId:n.id,catchDie:1,fishDie:1,weightDie:1,...d}),!free);
  }
  for(const i of r.items.filter(i=>i.kind==='peixe'&&i.overflow)){
    const card=element(fishing,'article');card.className='tile';
    element(card,'h3',i.name+' · '+i.weight+' kg');
    if(i.ground)element(card,'p','No chão · '+i.ground.island+' / '+i.ground.name);
    if(i.ground&&!x.at(i.ground,loc))continue;
    go(card,'Aplicar',i.ground?'pickup':'overflow',
      [choice('kind','Destino',[['store','Balde'],['hold','Mãos'],...(i.ground?[]:[['ground','Chão'],['release','Soltar']])])],
      d=>({...d,itemId:i.id}),!yours);
    if(!i.ground&&p.fish_capacity>0)go(card,'Forçar no balde','overload',[amount('die','D20 físico · excesso máximo de 25%',20)],d=>({...d,itemId:i.id}),!yours);
  }
  const board=details(section,'Quadro de missões',true);
  for(const q of v.quests??[]){
    const own=v.log?.find(l=>l.id===q.id), shown=own??q, card=element(board,'article');card.className='tile';
    element(card,'h3',shown.name+' · '+shown.reward+' PC');
    element(card,'p',shown.description);
    if(own)element(card,'p',own.claimed?'Concluída':own.kind==='catch'?`${own.progress}/${own.goal} capturas`:'Em andamento');
    if(!own?.claimed)go(card,own?'Reivindicar recompensa':'Aceitar missão',own?'claim':'accept',[],()=>({questId:q.id}),!free);
  }
  if(!v.quests?.length)element(board,'p','Nenhuma missão publicada.');
  const calendar=details(section,'Calendário público');
  listEvents(calendar,v.events??[],r.world);
  if(!v.events?.length)element(calendar,'p','Nenhum evento anunciado.');
}
export function masterAdventure(section,s,p,commit,notify) {
  const rows=x.regions(s),loc=x.location(s,p.id);
  const admin=details(section,'Preparar a região e o jogador',true);
  const run=(fn)=>commit(n=>{const message=fn(n);if(message)notify(message);});
  const select=choice('region','Região',rows.map(keyPair));
  addForm(admin,'Posicionar jogador',[select],d=>run(n=>x.setLocation(n,p.id,x.resolveRegion(n,d.region))));
  const settings=details(admin,'Serviços da região');
  const flags=[['port','Porto'],['nets','Ponto de rede'],['license','Pesca exige licença'],['bank','Banco'],['dive','Mergulho']];
  const numbers=[['fare','Passagem de barco (PC)',1000],['licensePrice','Licença por dia (PC)',0],['housePrice','Imóvel (PC)',0],['mealPrice','Refeição (PC)',0],['tier','Academia (0 a 3)',0]];
  const config=addForm(settings,'Salvar serviços',[select,...flags.map(([k,l])=>choice(k,l,[['0','Não'],['1','Sim']])),
    ...numbers.map(([k,l])=>({...amount(k,l,k==='tier'?3:10000000),min:0}))],d=>run(n=>{
      const r=x.resolveRegion(n,d.region);
      const cfg=Object.fromEntries([...flags.map(([k])=>[k,d[k]==='1']),...numbers.map(([k])=>[k,d[k]])]);x.configureSite(n,r,cfg);
    }));
  function reload(){
    const r=rows.find(r=>x.regionKey(r)===config.elements.region.value);
    if(!r)return;
    const cfg=x.regionConfig(s,r);
    for(const [k] of flags)config.elements[k].value=cfg[k]?'1':'0';
    for(const [k,,fallback] of numbers)config.elements[k].value=cfg[k]??fallback;
  }
  config.elements.region.onchange=reload;
  if(loc)config.elements.region.value=x.regionKey(loc);
  reload();
  addForm(admin,'Conceder licença',[select,amount('days','Prazo em dias',365),choice('scope','Escopo',[['region','Região'],['island','Ilha']])],d=>run(n=>x.grantPass(n,p.id,x.resolveRegion(n,d.region),d.days,d.scope==='island')));
  addForm(admin,'Ajustar honra',[select,{...amount('delta','Mudança de honra',100),min:-100}],d=>run(n=>x.changeHonor(n,p.id,x.resolveRegion(n,d.region).island,d.delta)));
  addForm(admin,'Resolver fiscalização',[select,amount('die','D20 físico · infração por licença',20)],d=>run(n=>x.enforce(n,p.id,x.resolveRegion(n,d.region),d.die)));

  const quests=details(section,'Publicar missões');
  const types=[['catch','Capturar espécie'],['visit','Viajar a uma região'],['deliver','Entregar item cadastrado']];
  const targets={catch:s.species.map(f=>[f.id,f.name]),visit:rows.map(keyPair),deliver:(s.catalog?.['custom-items']??[]).map(i=>[i.id,i.name])};
  const form=addForm(quests,'Publicar missão',[{name:'name',label:'Nome'},{name:'description',label:'Descrição'},choice('kind','Objetivo',types),
    choice('target','Alvo',targets.catch),{...amount('goal','Quantidade',1000),value:1},{...amount('reward','Recompensa (PC)'),min:0,value:0}],
  d=>run(n=>x.publishQuest(n,{...d,id:crypto.randomUUID()})));
  form.elements.kind.onchange=()=>{
    form.elements.target.replaceChildren();
    for(const [id,title] of targets[form.elements.kind.value])element(form.elements.target,'option',title).value=id;
    form.querySelector('button').disabled=!form.elements.target.options.length;
  };
  const events=details(section,'Apuração de competições');
  for(const e of (s.worldSystems?.events??[]).filter(e=>e.type==='Competição'&&e.prize)){
    const scores=[...(s.expedition?.scores?.[e.id]??[])].sort((a,b)=>b.weight-a.weight).slice(0,3);
    element(events,'h3',e.name+' · '+e.prize+' PC');
    for(const score of scores)element(events,'p',(s.players.find(y=>y.id===score.owner)?.name??'Ex-jogador')+' · '+score.weight+' kg');
    addForm(events,'Premiar vencedor',[],()=>run(n=>x.awardCompetition(n,e.id)),{disabled:(s.expedition?.awarded??[]).includes(e.id)||eventStatus(e,s.world)!=='Encerrado'});
  }
}
