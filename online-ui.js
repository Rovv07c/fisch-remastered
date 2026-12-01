import {adventurePanel} from './adventure-ui.js';
import {starterCampaign,linkPlayer} from './starter.js';
import {URL as PROJECT_URL, KEY as PROJECT_KEY} from './config.js';
import {createMasterSync} from './master-sync.js';
import {makeSync,makeActions,rpc,readLegacy} from './online-sync.js';
import {importCampaign,exportCampaign,bindPlayerAccount} from './campaign-local.js';
import {applyAction,decideTrade} from './actions-online.js';
import {lines} from './fishing-local.js';
const $=id=>document.getElementById(id), status=$('status'), account=$('account'), form=$('connect');let db,sync,actions,busy=false,timer=null,sessionGeneration=0,currentUserId=null,realtimeStops=[];
if(PROJECT_URL)form.elements.url.value=PROJECT_URL;
if(PROJECT_KEY)form.elements.key.value=PROJECT_KEY;
form.querySelector("details").open=!PROJECT_URL||!PROJECT_KEY;
const say=t=>status.textContent=t;const el=(tag,text,parent)=>{const n=document.createElement(tag);if(text!=null)n.textContent=String(text);parent?.append(n);return n;};const button=(parent,label,fn)=>{const b=el('button',label,parent);b.type='button';b.onclick=()=>run(fn);return b;};
async function run(fn){if(busy)return;busy=true;try{await fn()}catch(e){say(e.message||String(e))}finally{busy=false;}}
function download(backup,name){const u=URL.createObjectURL(new Blob([JSON.stringify(backup,null,2)],{type:'application/json'}));const a=el('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
function stopRealtime(){for(const stop of realtimeStops.splice(0))stop();}
function watchCampaigns(owners,callback,label){
 const ids=[...new Set(owners.filter(Boolean).map(String))].sort();if(!db||!ids.length)return()=>{};
 const channel=db.channel('fisch-v08-'+label+'-'+crypto.randomUUID());
 for(const owner of ids)channel.on('postgres_changes',{event:'*',schema:'public',table:'fisch_v08_revision_events',filter:'owner=eq.'+owner},callback);
 channel.subscribe();let active=true;const stop=()=>{if(!active)return;active=false;realtimeStops=realtimeStops.filter(x=>x!==stop);db.removeChannel(channel);};realtimeStops.push(stop);return stop;
}
function reset(){clearInterval(timer);timer=null;stopRealtime();sessionGeneration++;sync?.reset(null);currentUserId=null;account.replaceChildren();account.hidden=true;form.hidden=false;}
function displayMoney(n){n=Number(n)||0;return `${n%100} PC · ${Math.floor(n/100)%100} PP · ${Math.floor(n/10000)%100} PO · ${Math.floor(n/1000000)} PL`;}
function showMaster(){account.hidden=false;const s=el('section',null,account);el('h2','Campanha do mestre',s);el('p','Crie uma campanha ou importe um backup. O painel integrado salva cada revisão e processa as ações dos jogadores.',s);button(s,'Abrir painel integrado do mestre',async()=>{const snapshot=await sync.read();if(!snapshot)throw Error('Crie uma campanha ou importe um backup primeiro.');openIntegrated(snapshot);});let loaded=null;
 button(s,'Criar campanha inicial',async()=>{
  if(await sync.read())throw Error('Já existe uma campanha. Abra o painel integrado.');
  const campaign=starterCampaign();
  const revision=await sync.write(exportCampaign(campaign));
  openIntegrated({campaign,revision});
 });
 const rosterBox=el('details',null,s);el('summary','Vincular jogadores à campanha',rosterBox);
 const rosterList=el('div',null,rosterBox);
 button(rosterBox,'Carregar contas confirmadas',async()=>{
  const snap=await sync.read();if(!snap)throw Error('Crie ou importe a campanha primeiro.');
  const roster=await rpc(db,'fisch_v08_roster');
  rosterList.replaceChildren();
  for(const player of roster.filter(p=>!snap.campaign.players.some(y=>y.id===p.id))){
   const row=el('div',null,rosterList);row.className='row';el('span',player.name,row);
   const target=el('select',null,row);target.setAttribute('aria-label','Ficha para '+player.name);
   el('option','Criar ficha inicial',target).value='';
   for(const old of snap.campaign.players.filter(p=>!roster.some(a=>a.id===p.id)))el('option','Usar ficha de '+old.name,target).value=old.id;
   button(row,'Vincular',async()=>{
    const latest=await sync.read();
    if(!latest)throw Error('Campanha indisponível.');
    if(target.value)bindPlayerAccount(latest.campaign,target.value,player.id);
    else linkPlayer(latest.campaign,player.id,player.name);
    const rev=await sync.write(exportCampaign(latest.campaign));
    row.remove();say('Jogador vinculado · revisão '+rev);
   });
  }
  if(!rosterList.children.length)el('p','Nenhuma conta confirmada disponível.',rosterList);
 });
 const info=el('p','Servidor ainda não consultado.',s);const file=el('input',null,s);file.type='file';file.accept='.json,application/json';const row=el('div',null,s);row.className='row';button(row,'Consultar revisão',async()=>{loaded=await sync.read();info.textContent=loaded?`Revisão ${loaded.revision} · ${loaded.updatedAt}`:'Nenhuma cópia publicada (revisão 0).';say('Consulta concluída.');});button(row,'Baixar cópia do servidor',()=>{if(!loaded)throw Error('Consulte uma cópia existente primeiro.');download(exportCampaign(loaded.campaign),'fisch-servidor.json');});button(row,'Publicar JSON selecionado',async()=>{const f=file.files[0];if(!f||f.size>10000000)throw Error('Escolha um JSON de até 10 MB.');const payload=exportCampaign(importCampaign(await f.text()));if(!loaded&&info.textContent==='Servidor ainda não consultado.')throw Error('Consulte a revisão primeiro.');const expected=loaded?.revision??0;const latest=await sync.read();if((latest?.revision??0)!==expected)throw Error('A revisão mudou. Baixe a cópia atual antes de publicar novamente.');if(!confirm(`Publicar ${payload.campaign.players.length} jogadores na revisão ${expected+1}? Substitui toda a cópia do teste. Use um JSON atualizado.`))return;const rev=await sync.write(payload);loaded={campaign:payload.campaign,revision:rev};info.textContent='Revisão '+rev+' publicada.';say('Cópia publicada.');});el('h3','Importar uma cópia da v0.7',s);el('p','Use apenas se o banco de teste contém a estrutura e os dados da v0.7. A leitura não altera as tabelas antigas. Pause alterações durante a cópia. Importe o JSON baixado no modo local.',s);button(s,'Baixar cópia da v0.7',async()=>{const backup=await readLegacy(db);download(backup,'fisch-copia-v07.json');say('Cópia da v0.7 exportada. Nenhuma tabela antiga foi modificada.');});masterActions(account);}
function playFeedback(which){
 if(localStorage.getItem('fisch-muted')==='1')return;
 const audio=new Audio(which==='level'?'levelUp.mp3':'pegouOPeixe.mp3');
 audio.volume=Number(localStorage.getItem('fisch-volume')??0.6);
 audio.play().catch(()=>{});
}
function safeImage(parent,src,alt){
 if(!src||!/^https:\/\//i.test(src))return;
 const img=el('img',null,parent);img.loading='lazy';img.className='fish-image';img.alt=alt;
 img.onerror=()=>img.remove();img.src=src;
}
function showPlayerRows(rows,parent,extras,activeTabs){
 parent.replaceChildren();
 if(!rows.length){const empty=el('section',null,parent);empty.className='player-empty';el('h2','Sua ficha ainda não está vinculada',empty);el('p','Peça ao mestre para vincular sua conta a uma ficha. Depois, atualize esta página.',empty);return;}
 const definitions=[['resumo','🏠 Resumo'],['acoes','🧭 Ações'],['inventario','🎒 Inventário'],['bestiario','🐟 Bestiário'],['avisos','🔔 Avisos'],['moradores','👥 Moradores'],['manual','📖 Manual'],['jornais','📰 Jornais']];
 for(const r of rows){
  const campaign=el('section',null,parent);campaign.className='player-campaign';
  const head=el('div',null,campaign);head.className='player-hero';
  const titleRow=el('div',null,head);titleRow.className='player-hero-title';
  const name=el('h2',r.player.name,titleRow);name.className='player-name';
  const turn=el('span',r.world.yourTurn?'Sua vez':'Aguarde sua vez',titleRow);turn.className='player-turn '+(r.world.yourTurn?'is-turn':'waiting-turn');
  const meta=el('div',null,head);meta.className='player-meta';
  el('span',`📅 ${r.world.day}`,meta);el('span',`Rodada ${r.world.round}`,meta);el('span',`Revisão ${r.revision}`,meta);
  const tabs=el('nav',null,campaign);tabs.className='player-tabs';tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','Seções da sua campanha');
  const content=el('div',null,campaign);content.className='player-tab-content';
  const key=String(r.campaignId),active=activeTabs.get(key)||'resumo',panes=new Map(),buttons=new Map();
  for(const [id,label] of definitions){
   const b=el('button',label,tabs);b.type='button';b.className='player-tab';b.setAttribute('role','tab');b.setAttribute('aria-controls',`player-${id}-${key}`);buttons.set(id,b);
   const pane=el('div',null,content);pane.className='player-pane';pane.id=`player-${id}-${key}`;pane.setAttribute('role','tabpanel');panes.set(id,pane);
  }
  const activate=id=>{activeTabs.set(key,id);for(const [tab,b] of buttons){const chosen=tab===id;b.setAttribute('aria-selected',String(chosen));b.tabIndex=chosen?0:-1;b.classList.toggle('active',chosen);}for(const [tab,pane] of panes)pane.hidden=tab!==id;};
  for(const [id,b] of buttons)b.onclick=()=>activate(id);
  activate(active);

  const summary=panes.get('resumo');
  const stats=el('div',null,summary);stats.className='player-stats-grid';
  const money=el('article',null,stats);money.className='player-stat-card money-card';el('span','💰 Saldo',money);el('strong',displayMoney(r.player.money),money);
  const level=el('article',null,stats);level.className='player-stat-card';el('span','⭐ Nível',level);el('strong',`${r.player.level} · ${r.player.xp} XP`,level);el('small',`${r.player.points} ponto(s) para distribuir`,level);
  for(const [key,label,emoji] of [['vida','Vida','❤️'],['energia','Energia','⚡'],['saciedade','Saciedade','🍲']]){const card=el('article',null,stats);card.className='player-stat-card';el('span',`${emoji} ${label}`,card);el('strong',`${r.player[key]}/100`,card);const bar=el('progress',null,card);bar.max=100;bar.value=Number(r.player[key]);}
  const attrs=el('section',null,summary);attrs.className='player-attributes';el('h3','Atributos',attrs);const grid=el('div',null,attrs);grid.className='player-attribute-grid';
  for(const [k,emoji] of [['velocidade','💨'],['resistencia','🛡️'],['sorte','🍀'],['carisma','✨'],['forca','💪'],['honra','🏅']]){const card=el('article',null,grid);card.className='player-attribute';el('span',emoji,card);el('small',k,card);el('strong',r.player[k],card);}
  if(r.fishing){const fishing=el('article',null,summary);fishing.className='player-alert';el('strong','🎣 Pescaria em andamento',fishing);el('p',r.fishing.phase==='fight'?`${r.fishing.pulls} puxada(s) · ${r.fishing.resilience} de resiliência. Abra Ações para continuar.`:'A pescaria está em andamento. Abra Ações para ver o próximo passo.',fishing);}
  const actionHint=el('p','Use a aba Ações para viajar, pescar, usar serviços, cuidar dos equipamentos e fazer pedidos às lojas.',summary);actionHint.className='player-help';

  const actionPane=panes.get('acoes');el('h3','Ações da campanha',actionPane);el('p','As opções disponíveis dependem da sua vez, da região e de uma pescaria em andamento.',actionPane);playerActions(actionPane,r,extras.get(r.campaignId));

  const inventory=panes.get('inventario');el('h3','Mochila e capturas',inventory);
  if(!r.items.length)el('p','Seu inventário está vazio.',inventory);
  else {const list=el('div',null,inventory);list.className='player-card-grid';for(const i of r.items){const card=el('article',null,list);card.className='player-list-card';const fish=i.kind==='peixe';el('h4',`${fish?'🐟':'🎒'} ${i.name} × ${i.quantity}`,card);el('p',fish?`${i.weight} kg por peixe${i.mutation&&i.mutation!=='Normal'?' · '+i.mutation:''}${i.perfect?' · Perfeito':''}${i.equipped?' · Equipado':''}`:`${i.size} espaço(s)${i.equipped?' · Equipado':''}${Number.isFinite(Number(i.durability))?' · '+i.durability+'% de durabilidade':''}`,card);}}

  const bestiary=panes.get('bestiario');el('h3','Bestiário',bestiary);el('p',`${r.species.length} de ${r.bestiaryTotal} espécies descobertas`,bestiary);
  if(!r.species.length)el('p','Você ainda não descobriu espécies. Pesque para revelar os peixes.',bestiary);
  else {const list=el('div',null,bestiary);list.className='player-card-grid';for(const f of r.species){const card=el('article',null,list);card.className='player-list-card player-fish-card';safeImage(card,f.image,f.name);el('h4',f.name,card);el('p',`${f.rarity} · ${displayMoney(f.price)}/kg`,card);if(f.details)el('p',f.details,card);}}

  const notices=panes.get('avisos');el('h3','Avisos e histórico',notices);
  if(!r.notices.length)el('p','Nenhum aviso por enquanto.',notices);
  for(const n of r.notices.slice().reverse()){const card=el('article',null,notices);card.className='player-list-card';el('small',`${n.day} · Rodada ${n.round}`,card);el('p',n.text,card);}

  const residents=panes.get('moradores');el('h3','Moradores',residents);
  if(!r.npcs?.length)el('p','Nenhum morador cadastrado.',residents);
  else {const list=el('div',null,residents);list.className='player-card-grid';for(const n of r.npcs){const card=el('article',null,list);card.className='player-list-card';el('h4',`👤 ${n.name}`,card);for(const value of [n.job,n.island,n.region,n.location,n.relationship].filter(Boolean))el('p',value,card);}}

  const manual=panes.get('manual');el('h3','Manual de bordo',manual);
  if(!r.manual?.length)el('p','O mestre ainda não publicou regras no manual.',manual);
  for(const m of r.manual??[]){const box=el('details',null,manual);box.className='player-reading-card';el('summary',m.title,box);el('p',m.body,box).className='preserve';}

  const papers=panes.get('jornais');el('h3','Jornais',papers);
  if(!r.newspapers.length)el('p','Você ainda não recebeu ou comprou jornais.',papers);
  for(const paper of r.newspapers){const box=el('details',null,papers);box.className='player-reading-card';el('summary',`${paper.name} · nº ${paper.number} · ${paper.headline}`,box);for(const page of paper.pages){el('h4',page.title,box);el('p',page.body,box).className='preserve';safeImage(box,page.image,page.title);}}
 }
}
async function showPlayer(){account.hidden=false;const tools=el('section',null,account);el('h2','Minha ficha online',tools);el('p','Atualização em tempo real. Uma checagem de segurança acontece a cada 60 segundos. O painel do mestre precisa estar aberto para processar suas ações.',tools);const display=el('div',null,account);let last=null;const openSections=new Set();const seen=new Map(),activeTabs=new Map();
 const gen=sessionGeneration;let watched='',stopWatch=()=>{};const refresh=async()=>{const rows=await sync.player();if(gen!==sessionGeneration)return;const ids=rows.map(r=>String(r.campaignId)).sort(),signature=ids.join(',');if(signature!==watched){watched=signature;stopWatch();stopWatch=watchCampaigns(ids,()=>{if(gen===sessionGeneration)run(refresh);},'player');}const extras=new Map(await Promise.all(rows.map(async r=>[r.campaignId,await actions.player(r.campaignId)])));if(gen!==sessionGeneration)return;const key=JSON.stringify([rows,[...extras]]);if(key!==last){if(display.contains(document.activeElement)&&document.activeElement.matches('input,select,textarea'))return;last=key;
 for(const d of display.querySelectorAll('details'))if(d.open)openSections.add(d.firstElementChild?.textContent);else openSections.delete(d.firstElementChild?.textContent);
 for(const row of rows){
  const prev=seen.get(row.campaignId);
  if(prev&&row.player.level>prev.level)playFeedback('level');
  else if(prev&&row.items.some(i=>i.kind==='peixe'&&!prev.fish.has(i.id)))playFeedback('capture');
  seen.set(row.campaignId,{level:row.player.level,fish:new Set(row.items.filter(i=>i.kind==='peixe').map(i=>i.id))});
 }
 showPlayerRows(rows,display,extras,activeTabs);
 for(const d of display.querySelectorAll('details'))if(openSections.has(d.firstElementChild?.textContent))d.open=true;}say('Ficha consultada.');};button(tools,'Atualizar agora',refresh);await refresh();timer=setInterval(()=>run(refresh),60000);}
function validKey(key){if(key.startsWith('sb_publishable_'))return true;try{const payload=JSON.parse(atob(key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));return payload.role==='anon';}catch{return false;}}
form.onsubmit=e=>{e.preventDefault();run(async()=>{const v=Object.fromEntries(new FormData(form));if(!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(v.url)||!validKey(v.key))throw Error('Use a URL HTTPS do projeto e somente a chave pública. Nunca use service_role ou secret.');say('Conectando…');const {createClient}=await import('./vendor/supabase.js');db=createClient(v.url,v.key,{auth:{persistSession:false,autoRefreshToken:true,detectSessionInUrl:false}});if(e.submitter?.value==='register'){
 if(!v.name?.trim()||v.password.length<8)throw Error('Informe nome e uma senha de pelo menos oito caracteres.');
 const {error}=await db.auth.signUp({email:v.email,password:v.password,options:{data:{name:v.name.trim()}}});
 form.elements.password.value='';
 if(error)throw error;
 say('Cadastro enviado. Se a confirmação estiver ativa, confira seu e-mail e depois entre.');return;
 }
 const {data,error}=await db.auth.signInWithPassword({email:v.email,password:v.password});form.elements.password.value='';if(error)throw error;currentUserId=data.user.id;sync=makeSync(db);actions=makeActions(db);sync.reset(data.user.id);try{const isMaster=await rpc(db,'fisch_v08_is_master');form.hidden=true;account.hidden=false;button(account,'Sair',async()=>{try{await db.auth.signOut()}finally{reset();say('Sessão encerrada.');}});if(isMaster===true)showMaster();else await showPlayer();}catch(e){await db.auth.signOut();reset();throw e;}});};

function masterActions(parent){const panel=el('section',null,parent);el('h2','Fila online e comércio',panel);el('p','Ações recebidas são processadas assim que chegam. Compras e vendas ficam pendentes até sua decisão. Verificação automática de segurança a cada 60 segundos.',panel);const body=el('div',null,panel);let processing=true;const label=el('p','Processamento automático ativo.',panel);button(panel,'Pausar / retomar fila',()=>{processing=!processing;label.textContent=processing?'Processamento automático ativo.':'Processamento pausado.';});const gen=sessionGeneration;let last='';const refresh=async()=>{let snapshot=await sync.read();if(gen!==sessionGeneration)return;if(!snapshot){body.textContent='Publique uma campanha de teste primeiro.';return;}const errors=[];if(processing){const queue=await actions.list();for(const a of queue.slice(0,20)){if(gen!==sessionGeneration)return;let next,reason;try{next=applyAction(snapshot.campaign,a);}catch(e){reason=e.message;errors.push(a.type+': '+reason);}await actions.finish(a.id,snapshot.revision,next,!!next,reason);snapshot=await sync.read();if(!snapshot||gen!==sessionGeneration)return;}}const req=(snapshot.campaign.commerce?.requests||[]).filter(r=>r.status==='pending');const key=JSON.stringify([snapshot.revision,req,errors]);if(key===last)return;last=key;body.replaceChildren();el('p','Revisão atual: '+snapshot.revision,body);for(const err of errors)el('p','Ação recusada: '+err,body);for(const r of req){const card=el('article',null,body);card.className='tile';el('h3',r.label,card);el('p',`${snapshot.campaign.players.find(p=>p.id===r.owner)?.name||'Jogador'} · ${displayMoney(r.quoted)}`,card);const lab=el('label',null,card),check=el('input',null,lab);check.type='checkbox';lab.append(' Confirmo presença na loja');const decision=async approve=>{const current=await sync.read();const next=decideTrade(current.campaign,r.id,approve,check.checked);await sync.write(exportCampaign(next));last='';await refresh();};button(card,'Aprovar',()=>decision(true));button(card,'Recusar',()=>decision(false));}if(!req.length)el('p','Nenhuma compra ou venda pendente.',body);button(body,'Baixar revisão atual para o modo local',()=>download(exportCampaign(snapshot.campaign),'fisch-revisao-'+snapshot.revision+'.json'));};button(panel,'Processar e atualizar agora',refresh);watchCampaigns([currentUserId],()=>{if(gen===sessionGeneration&&processing)run(refresh);},'master-queue');timer=setInterval(()=>{if(!processing||panel.contains(document.activeElement)&&document.activeElement.matches('input'))return;run(refresh);},60000);}
function playerActions(section,r,x){
 if(!x)return;
 const group=(title,open=false)=>{const d=el('details',null,section);d.className='player-action-group';d.open=open;el('summary',title,d);return d;};
 const send=async(type,payload)=>{await actions.submit(r.campaignId,crypto.randomUUID(),type,payload,r.revision);say('Ação enviada. Aguarde a validação do mestre.');};
 const map=group('🧭 Mapa, viagens e atividades',true);adventurePanel(map,r,(type,payload)=>run(()=>send(type,payload)));
 if(r.player.points>0){const stats=group('⭐ Distribuir pontos de atributo');const attr=el('select',null,stats);attr.setAttribute('aria-label','Atributo');for(const k of ['velocidade','resistencia','sorte','carisma'])if(r.player[k]<20)el('option',k,attr);if(attr.options.length)button(stats,'Investir 1 ponto',()=>send('point',{kind:attr.value}));}
 const equip=group('🧰 Equipamentos');
 if(r.world.yourTurn&&!r.fishing){const items=r.items.filter(i=>i.kind==='item'&&i.quantity===1);const select=(label,rows)=>{el('label',label,equip);const s=el('select',null,equip);for(const i of rows){const o=el('option',i.name,s);o.value=i.id;o.selected=!!i.equipped;}return s;};const rod=select('Vara (do inventário)',items.filter(i=>(x.rodNames||[]).includes(i.name)));const line=select('Linha',items.filter(i=>lines.some(l=>l.name===i.name)));if(rod.options.length&&line.options.length)button(equip,'Equipar vara e linha',()=>send('equip',{rodId:rod.value,lineId:line.value}));else el('p','É preciso possuir uma vara e uma linha individuais.',equip);}else el('p','Trocas de equipamento ficam disponíveis no seu turno, fora da pescaria.',equip);
 const gear=group('🪣 Baldes, itens e receitas');el('p','Fabricar ou usar um item encerra o turno; equipar um balde não.',gear);
 if(r.world.yourTurn&&!r.fishing){const owned=r.items.filter(i=>i.kind==='item'&&i.quantity===1&&(x.bucketNames||[]).includes(i.name));for(const i of owned)button(gear,'Equipar '+i.name,()=>send('bucket',{itemId:i.id}));const defs=x.itemDefinitions||[];const count=d=>r.items.filter(i=>i.kind==='item'&&!i.equipped&&(i.catalog_id?i.catalog_id===d.id:i.name===d.name)).reduce((n,i)=>n+i.quantity,0);for(const d of defs){const recipe=Object.entries(d.recipe||[]),have=count(d);if(!have&&!recipe.length)continue;const card=el('article',null,gear);card.className='player-list-card';el('h4',`${d.name} × ${have}`,card);if(recipe.length){el('p',recipe.map(([id,q])=>q+' × '+(defs.find(y=>y.id===id)?.name||'Ingrediente')).join(' + '),card);const b=button(card,'Fabricar',()=>send('craft',{itemId:d.id}));b.disabled=!recipe.every(([id,q])=>{const ingredient=defs.find(y=>y.id===id);return ingredient&&count(ingredient)>=q;});}if(have&&[d.vida,d.energia,d.saciedade].some(Number))button(card,'Usar',()=>send('use',{itemId:d.id}));}}else el('p','Fabricar ou usar itens fica disponível no seu turno, fora da pescaria.',gear);
 const shops=group('🛒 Lojas e compras');for(const shop of x.shops||[]){const card=el('article',null,shops);card.className='player-list-card';const weekday=new Date(r.world.day+'T00:00:00Z').getUTCDay(),round=r.world.round,open=!(shop.closed??[]).includes(weekday)&&(shop.start<=shop.end?round>=shop.start&&round<=shop.end:round>=shop.start||round<=shop.end);el('h4',`${shop.name} · ${open?'Aberta':'Fechada'}`,card);for(const o of x.offers.filter(o=>o.shopId===shop.id)){el('p',`${o.name} · ${displayMoney(o.price)} · ${o.stock} em estoque`,card);if(open&&o.stock>0){const qty=el('input',null,card);qty.type='number';qty.min=1;qty.max=Math.min(o.stock,1000);qty.value=1;qty.setAttribute('aria-label','Quantidade de '+o.name);const b=button(card,'Solicitar compra',()=>{if(!qty.reportValidity())throw Error('Quantidade inválida.');if(Number(qty.value)*o.price>r.player.money)throw Error('Saldo insuficiente.');return send('buy',{shopId:shop.id,offerId:o.id,quantity:Number(qty.value)});});}}}
 const sale=group('🐟 Vender capturas ao BCP');const checks=[];for(const i of r.items.filter(i=>i.kind==='peixe'&&!i.ground)){const lab=el('label',null,sale),c=el('input',null,lab);c.type='checkbox';lab.append(' '+i.name+' × '+i.quantity);checks.push([c,i.id]);}if(checks.length)button(sale,'Solicitar venda dos selecionados',()=>send('sell',{itemIds:checks.filter(([c])=>c.checked).map(([,id])=>id)}));else el('p','Nenhuma captura disponível para venda.',sale);
 const history=group('📨 Solicitações e histórico');const requestStatus={pending:'Aguardando o mestre',approved:'Aprovada',declined:'Recusada',cancelled:'Cancelada'};for(const q of x.requests||[]){const card=el('article',null,history);card.className='player-list-card';el('h4',q.label,card);el('p',`${displayMoney(q.quoted)} · ${requestStatus[q.status]??q.status}`,card);if(q.status==='pending')button(card,'Cancelar solicitação',()=>send('cancel',{requestId:q.id}));}if(!(x.requests||[]).length)el('p','Nenhuma solicitação.',history);el('h4','Ações online',history);const labels={pending:'Aguardando o mestre',applied:'Validada',rejected:'Recusada'},types={buy:'Compra',sell:'Venda',equip:'Equipamento',cancel:'Cancelamento',craft:'Fabricação',use:'Uso de item',bucket:'Balde'};for(const a of x.actions||[]){const row=el('p',`${types[a.type]??'Ação de campanha'} · ${labels[a.status]??a.status}${a.reason?' · '+a.reason:''}`,history);row.className='player-history-row';}
}

function openIntegrated(snapshot){
 clearInterval(timer);timer=null;stopRealtime();
 const hidden=[...account.children];for(const e of hidden)e.hidden=true;
 const controller=createMasterSync(sync,actions,snapshot), panel=el('section',null,account);
 el('h2','Campanha do mestre · sincronização',panel);
 el('p','As alterações salvas chegam aos jogadores em tempo real. A fila também é processada quando chega uma ação, com verificação automática de segurança a cada 60 segundos.',panel);
 const statusLine=el('p','Carregando painel…',panel);statusLine.setAttribute('role','status');
 const controls=el('div',null,panel);controls.className='row';
 let active=true,loaded=false,inCycle=false,soon=null,last=JSON.stringify(snapshot.campaign);
 const frame=el('iframe',null,panel);frame.title='Painel integrado do mestre';frame.className='master-frame';
 function label(){const v=controller.view();statusLine.textContent=v.blocked?'Sincronização interrompida: '+v.blocked+' · Exporte a cópia antes de sair.':inCycle?'Sincronizando…':v.issue?'Falha temporária: '+v.issue+' · suas alterações foram preservadas. Tentaremos de novo.':v.dirty?'Alterações aguardando envio · revisão '+v.revision:'Sincronizado · revisão '+v.revision;}
 function guardUnload(e){if(controller.view().dirty||controller.view().blocked||inCycle){e.preventDefault();e.returnValue='';}}
 window.addEventListener('beforeunload',guardUnload);
 function setLock(lock){frame.inert=lock;const body=frame.contentDocument?.body;if(body)body.inert=lock;}
 let pendingRealtime=false,realtimeTimer=null;
 function requestRealtimeSync(){if(!active)return;clearTimeout(realtimeTimer);realtimeTimer=setTimeout(()=>{if(inCycle){pendingRealtime=true;return;}tick();},180);}
 async function tick(force=false){if(!active||!loaded||inCycle||controller.view().blocked)return;if(!frame.contentWindow?.fischEmbedded?.ready()){statusLine.textContent='Edição em andamento · sincronização pausada.';if(force)throw Error('Salve o formulário ou mude de aba antes de sincronizar.');return;}
 inCycle=true;setLock(true);label();try{const v=await controller.cycle();if(!active)return;if(v.blocked){label();return;}const json=JSON.stringify(controller.read());if(json!==last&&frame.contentWindow?.fischEmbedded?.ready()){await frame.contentWindow.fischEmbedded.refresh();last=json;}}catch(e){say(e.message||String(e));}finally{inCycle=false;if(active){setLock(!!controller.view().blocked);label();if(pendingRealtime){pendingRealtime=false;requestRealtimeSync();}}}
 }
 watchCampaigns([currentUserId],requestRealtimeSync,'master-campaign');
 window.fischMasterBridge={read:()=>controller.read(),write:value=>{controller.change(value);last=JSON.stringify(value);label();clearTimeout(soon);soon=setTimeout(()=>tick(),200);},ready:()=>{loaded=true;label();}};
 button(controls,'Sincronizar agora',()=>tick(true));
 button(controls,'Baixar cópia de segurança',()=>download(controller.backup(),'fisch-painel-revisao-'+controller.view().revision+'.json'));
 button(controls,'Voltar à conexão',async()=>{if(inCycle)throw Error('Sincronização em andamento.');if(controller.view().dirty&&!controller.view().blocked)await tick(true);if(controller.view().dirty||controller.view().blocked){download(controller.backup(),'fisch-recuperacao.json');if(!confirm('Foi exportada uma cópia de recuperação. Sair sem publicar as alterações pendentes?'))return;}active=false;clearInterval(timer);clearTimeout(soon);clearTimeout(realtimeTimer);stopRealtime();window.removeEventListener('beforeunload',guardUnload);delete window.fischMasterBridge;panel.remove();account.replaceChildren();button(account,'Sair',async()=>{try{await db.auth.signOut()}finally{reset();say('Sessão encerrada.');}});showMaster();});
 frame.src='index.html?master=stage&v=083';timer=setInterval(()=>tick(),60000);
}
