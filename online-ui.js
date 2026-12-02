import {adventurePanel} from './adventure-ui.js?v=086';
import {starterCampaign,linkPlayer} from './starter.js?v=086';
import {URL as PROJECT_URL, KEY as PROJECT_KEY} from './config.js';
import {createMasterSync} from './master-sync.js';
import {makeSync,makeActions,rpc,readLegacy} from './online-sync.js';
import {importCampaign,exportCampaign,bindPlayerAccount} from './campaign-local.js';
import {applyAction,decideTrade} from './actions-online.js?v=086';
import {lines} from './fishing-local.js?v=086';
import {regionKey} from './expedition-local.js?v=086';
import {playSfx} from './sfx.js?v=086';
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
 const definitions=[['resumo','🏠 Resumo'],['acoes','🧭 Ações'],['compras','🛒 Compras'],['inventario','🎒 Inventário'],['bestiario','🐟 Bestiário'],['avisos','🔔 Avisos'],['moradores','👥 Moradores'],['manual','📖 Manual'],['jornais','📰 Jornais']];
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
  const actionHint=el('p',r.world.yourTurn?'É sua vez. Escolha uma opção abaixo; sua pescaria em andamento continua de onde parou.':'Quando chegar sua vez, escolha o que fazer. Se começou uma pescaria, ela continua entre os turnos.',summary);actionHint.className='player-help';
  const hub=el('div',null,summary);hub.className='turn-action-hub';
  const options=[['fishing','🎣','Pescar',r.fishing?'Continuar sua pescaria':'Lançar a linha','acoes'],['shop','🛒','Comprar ou vender','Escolher loja, produto e quantidade','compras'],['travel','🧭','Explorar','Viajar, visitar e fazer atividades','acoes'],['bag','🎒','Mochila','Conferir peixes, itens e equipamentos','inventario']];
  for(const [kind,icon,title,description,tab] of options){const b=el('button',null,hub);b.type='button';b.className='turn-option turn-option--'+kind;el('span',icon,b);const copy=el('span',null,b);el('strong',title,copy);el('small',description,copy);b.onclick=()=>buttons.get(tab).click();}

  const actionPane=panes.get('acoes');el('h3','Ações da campanha',actionPane);el('p','As opções disponíveis dependem da sua vez, da região e de uma pescaria em andamento.',actionPane);playerActions(actionPane,r,extras.get(r.campaignId));

  playerCommerce(panes.get('compras'),r,extras.get(r.campaignId));

  const inventory=panes.get('inventario');el('h3','Mochila e capturas',inventory);
  if(!r.items.length)el('p','Seu inventário está vazio.',inventory);
  else {const list=el('div',null,inventory);list.className='player-card-grid';for(const i of r.items){const card=el('article',null,list);card.className='player-list-card';const fish=i.kind==='peixe';el('h4',`${fish?'🐟':'🎒'} ${i.name} × ${i.quantity}`,card);el('p',fish?`${i.weight} kg por peixe${i.mutation&&i.mutation!=='Normal'?' · '+i.mutation:''}${i.perfect?' · Perfeito':''}${i.equipped?' · Equipado':''}`:`${i.size} espaço(s)${i.equipped?' · Equipado':''}${Number.isFinite(Number(i.durability))?' · '+i.durability+'% de durabilidade':''}`,card);}}

  const bestiary=panes.get('bestiario');el('h3','Bestiário',bestiary);el('p',`${r.species.length} de ${r.bestiaryTotal} espécies descobertas`,bestiary);
  if(!r.species.length)el('p','Você ainda não descobriu espécies. Pesque para revelar os peixes.',bestiary);
  else {const list=el('div',null,bestiary);list.className='player-card-grid';for(const f of r.species){const card=el('article',null,list);card.className='player-list-card player-fish-card';safeImage(card,f.image,f.name);el('h4',f.name,card);el('p',`${f.rarity} · ${displayMoney(f.price)}/kg · ${f.xp??0} XP por captura`,card);if(f.details)el('p',f.details,card);}}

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
  else if(prev&&row.player.money>prev.money)playSfx('money');
  else if(prev&&row.items.some(i=>i.kind==='peixe'&&!prev.fish.has(i.id)))playFeedback('capture');
  seen.set(row.campaignId,{level:row.player.level,money:row.player.money,fish:new Set(row.items.filter(i=>i.kind==='peixe').map(i=>i.id))});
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

function masterActions(parent){const panel=el('section',null,parent);el('h2','Fila online e comércio',panel);el('p','Ações recebidas são processadas assim que chegam. Compras e vendas ficam pendentes até sua decisão. Verificação automática de segurança a cada 60 segundos.',panel);const body=el('div',null,panel);let processing=true;const label=el('p','Processamento automático ativo.',panel);button(panel,'Pausar / retomar fila',()=>{processing=!processing;label.textContent=processing?'Processamento automático ativo.':'Processamento pausado.';});const gen=sessionGeneration;let last='';const refresh=async()=>{let snapshot=await sync.read();if(gen!==sessionGeneration)return;if(!snapshot){body.textContent='Publique uma campanha de teste primeiro.';return;}const errors=[];if(processing){const queue=await actions.list();for(const a of queue.slice(0,20)){if(gen!==sessionGeneration)return;let next,reason;try{next=applyAction(snapshot.campaign,a);}catch(e){reason=e.message;errors.push(a.type+': '+reason);}await actions.finish(a.id,snapshot.revision,next,!!next,reason);snapshot=await sync.read();if(!snapshot||gen!==sessionGeneration)return;}}const req=(snapshot.campaign.commerce?.requests||[]).filter(r=>r.status==='pending');const key=JSON.stringify([snapshot.revision,req,errors]);if(key===last)return;last=key;body.replaceChildren();el('p','Revisão atual: '+snapshot.revision,body);for(const err of errors)el('p','Ação recusada: '+err,body);for(const r of req){const card=el('article',null,body);card.className='tile';el('h3',r.label,card);const store=r.shopId==='bcp'?{name:'BCP'}:(snapshot.campaign.commerce?.shops||[]).find(shop=>shop.id===r.shopId);el('p',`${snapshot.campaign.players.find(p=>p.id===r.owner)?.name||'Jogador'} · ${store?.name||'Loja'}${store?.island?` · ${store.island}${store.region?' / '+store.region:''}`:''} · ${displayMoney(r.quoted)}`,card);const lab=el('label',null,card),check=el('input',null,lab);check.type='checkbox';lab.append(' Confirmo presença na loja');const decision=async approve=>{const current=await sync.read();const next=decideTrade(current.campaign,r.id,approve,check.checked);await sync.write(exportCampaign(next));last='';await refresh();};button(card,'Aprovar',()=>decision(true));button(card,'Recusar',()=>decision(false));}if(!req.length)el('p','Nenhuma compra ou venda pendente.',body);button(body,'Baixar revisão atual para o modo local',()=>download(exportCampaign(snapshot.campaign),'fisch-revisao-'+snapshot.revision+'.json'));};button(panel,'Processar e atualizar agora',refresh);watchCampaigns([currentUserId],()=>{if(gen===sessionGeneration&&processing)run(refresh);},'master-queue');timer=setInterval(()=>{if(!processing||panel.contains(document.activeElement)&&document.activeElement.matches('input'))return;run(refresh);},60000);}
function playerActions(section,r,x){
 if(!x)return;
 const group=(title,open=false)=>{const d=el('details',null,section);d.className='player-action-group';d.open=open;el('summary',title,d);return d;};
 const send=async(type,payload)=>{if(type!=='equip'&&!r.world.yourTurn)throw Error('Essa ação só pode ser enviada no seu turno.');if(type==='equip'&&r.fishing)throw Error('Encerre a pescaria antes de trocar a vara e a linha.');await actions.submit(r.campaignId,crypto.randomUUID(),type,payload,r.revision);playSfx(type==='fish-score'?(payload.outcome==='player'?'win':'lose'):type==='fish-start'?'cast':'action');say(type==='buy'||type==='sell'?'Pedido enviado ao mestre. Você verá a resposta em Solicitações.':'Ação enviada. Aguarde a sincronização.');};
 const fishingCard=group(r.fishing?'🎣 Pescaria em andamento':'🎣 Pescar',!!r.fishing),f=r.fishing,loc=r.adventure?.location;
 if(!f){el('p',loc?`Local: ${loc.island} / ${loc.name}. Ao começar, o mestre recebe o pedido para rolar o D4 de espera.`:'O mestre precisa definir onde você está antes da primeira pescaria.',fishingCard);const start=button(fishingCard,'Começar a pescar',()=>send('fish-start',{region:loc?regionKey(loc):''}));start.disabled=!r.world.yourTurn||!loc;if(!r.world.yourTurn)el('small','Disponível no seu turno.',fishingCard);}
 else if(f.phase==='wait-roll')el('p','Pescaria iniciada. O mestre precisa rolar o D4 e preparar a primeira mordida.',fishingCard);
 else if(f.phase==='wait'){el('p',`A linha está na água. Ainda faltam ${f.remaining} turno(s) de espera.`,fishingCard);const wait=button(fishingCard,'⏳ Esperar um turno',()=>send('fish-wait',{}));wait.disabled=!r.world.yourTurn;const recast=button(fishingCard,'🎣 Tentar outra vez',()=>send('fish-recast',{}));recast.className='secondary';recast.disabled=!r.world.yourTurn;if(!r.world.yourTurn)el('small','Quando chegar sua vez, você pode esperar, tentar outra vez ou recolher a vara.',fishingCard);}
 else if(f.phase==='fight'&&f.scoreMode){el('p',`${f.name||'O peixe'} · ${f.weight??'—'} kg. Vocês rolam D20; depois de comparar, toque no vencedor. Empate: rolem de novo.`,fishingCard);const progress=el('div',null,fishingCard);progress.className='fish-scoreboard';el('p',`Suas vitórias: ${f.playerWins||0} / ${f.pulls||1}`,progress);el('p',`Vitórias do peixe: ${f.fishWins||0} / ${f.resilience||1}`,progress);const scores=el('div',null,fishingCard);scores.className='fish-score-buttons';const win=button(scores,`🎣 Eu venci · ${f.playerWins||0}/${f.pulls||1}`,()=>send('fish-score',{outcome:'player'})),loss=button(scores,`🐟 O peixe venceu · ${f.fishWins||0}/${f.resilience||1}`,()=>send('fish-score',{outcome:'fish'}));win.classList.add('fish-score-player');loss.classList.add('fish-score-fish');win.disabled=loss.disabled=!r.world.yourTurn;if(!r.world.yourTurn)el('small','A pescaria continua salva. Aguarde seu próximo turno para registrar a puxada.',fishingCard);}
 else if(f.phase==='break')el('p','O peixe venceu vezes suficientes. O mestre está verificando se a linha arrebenta.',fishingCard);
 else el('p','O mestre está rolando os dados para escolher o peixe e preparar a disputa.',fishingCard);
 if(f&&f.phase!=='break'){const cancel=button(fishingCard,'Recolher a vara e cancelar a pescaria',()=>send('fish-cancel',{}));cancel.className='secondary';cancel.disabled=!r.world.yourTurn;}
 const map=group('🧭 Mapa, viagens e atividades',true);adventurePanel(map,r,(type,payload)=>run(()=>send(type,payload)));
 if(r.player.points>0){const stats=group('⭐ Distribuir pontos de atributo');const attr=el('select',null,stats);attr.setAttribute('aria-label','Atributo');for(const k of ['velocidade','resistencia','sorte','carisma'])if(r.player[k]<20)el('option',k,attr);if(attr.options.length){const b=button(stats,'Investir 1 ponto',()=>send('point',{kind:attr.value}));b.disabled=!r.world.yourTurn;if(!r.world.yourTurn)el('small','Disponível no seu turno.',stats);}}
 const equip=group('🧰 Equipamentos');
 if(!r.fishing){const items=r.items.filter(i=>i.kind==='item'&&i.quantity===1);const select=(label,rows)=>{el('label',label,equip);const s=el('select',null,equip);for(const i of rows){const o=el('option',i.name,s);o.value=i.id;o.selected=!!i.equipped;}return s;};const rod=select('Vara (do inventário)',items.filter(i=>(x.rodNames||[]).includes(i.name)));const line=select('Linha',items.filter(i=>lines.some(l=>l.name===i.name)));if(rod.options.length&&line.options.length)button(equip,'Equipar vara e linha',()=>send('equip',{rodId:rod.value,lineId:line.value}));else el('p','É preciso possuir uma vara e uma linha individuais.',equip);if(!r.world.yourTurn)el('small','Trocar vara e linha não gasta turno.',equip);}else el('p','Encerre a pescaria antes de trocar vara e linha.',equip);
 const gear=group('🪣 Baldes, itens e receitas');el('p','Fabricar ou usar um item encerra o turno; equipar um balde não.',gear);
 if(r.world.yourTurn&&!r.fishing){const owned=r.items.filter(i=>i.kind==='item'&&i.quantity===1&&(x.bucketNames||[]).includes(i.name));for(const i of owned)button(gear,'Equipar '+i.name,()=>send('bucket',{itemId:i.id}));const defs=x.itemDefinitions||[];const count=d=>r.items.filter(i=>i.kind==='item'&&!i.equipped&&(i.catalog_id?i.catalog_id===d.id:i.name===d.name)).reduce((n,i)=>n+i.quantity,0);for(const d of defs){const recipe=Object.entries(d.recipe||[]),have=count(d);if(!have&&!recipe.length)continue;const card=el('article',null,gear);card.className='player-list-card';el('h4',`${d.name} × ${have}`,card);if(recipe.length){el('p',recipe.map(([id,q])=>q+' × '+(defs.find(y=>y.id===id)?.name||'Ingrediente')).join(' + '),card);const b=button(card,'Fabricar',()=>send('craft',{itemId:d.id}));b.disabled=!recipe.every(([id,q])=>{const ingredient=defs.find(y=>y.id===id);return ingredient&&count(ingredient)>=q;});}if(have&&[d.vida,d.energia,d.saciedade].some(Number))button(card,'Usar',()=>send('use',{itemId:d.id}));}}else el('p','Fabricar ou usar itens fica disponível no seu turno, fora da pescaria.',gear);
 const history=group('📨 Solicitações e histórico');const requestStatus={pending:'Aguardando o mestre',approved:'Aprovada',declined:'Recusada',cancelled:'Cancelada'};for(const q of x.requests||[]){const card=el('article',null,history);card.className='player-list-card';el('h4',q.label,card);el('p',`${displayMoney(q.quoted)} · ${requestStatus[q.status]??q.status}`,card);if(q.status==='pending'){const cancel=button(card,'Cancelar solicitação',()=>send('cancel',{requestId:q.id}));cancel.disabled=!r.world.yourTurn;}}if(!(x.requests||[]).length)el('p','Nenhuma solicitação.',history);el('h4','Ações online',history);const labels={pending:'Aguardando o mestre',applied:'Validada',rejected:'Recusada'},types={buy:'Compra',sell:'Venda',equip:'Equipamento',cancel:'Cancelamento',craft:'Fabricação',use:'Uso de item',bucket:'Balde'};for(const a of x.actions||[]){const row=el('p',`${types[a.type]??'Ação de campanha'} · ${labels[a.status]??a.status}${a.reason?' · '+a.reason:''}`,history);row.className='player-history-row';}
}

function playerCommerce(section,r,x){
 el('h3','Compras e vendas',section);
 el('p','Escolha onde comprar e o item. O mestre recebe o pedido e, ao aprovar, o jogo atualiza seu saldo, estoque e inventário automaticamente.',section);
 if(!x){el('p','Não foi possível carregar as lojas da campanha.',section);return;}
 const pendingBuy=(x.requests||[]).some(q=>q.type==='buy'&&q.status==='pending');
 const shops=(x.shops||[]).filter(s=>s.island?.trim()&&s.region?.trim()&&(x.offers||[]).some(o=>o.shopId===s.id));
 if(!shops.length)el('p','Ainda não há lojas com ilha, região e ofertas cadastradas. O mestre pode configurar isso em Comércio beta.',section);
 let island='',region='',shopId='',offerId='',quantity=1;
 const buyArea=el('section',null,section);buyArea.className='shop-wizard';el('h4','Pedir uma compra',buyArea);
 const hint=el('p',r.world.yourTurn?'Pedido feito no seu turno. O mestre confirma a compra.':'Você pode escolher e consultar lojas agora; para enviar o pedido, aguarde seu turno.',buyArea);hint.className='shop-wizard-hint';
 const form=el('div',null,buyArea);form.className='shop-wizard-grid';
 const pick=(title,items,value,onchange)=>{const lab=el('label',title,form),sel=el('select',null,lab);const first=el('option','Escolha…',sel);first.value='';for(const item of items){const opt=el('option',item.label,sel);opt.value=item.value;}sel.value=value;sel.onchange=()=>onchange(sel.value);return sel;};
 const render=()=>{
  form.replaceChildren();
  const islands=[...new Set(shops.map(s=>s.island))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
  if(!islands.length){el('p','Quando houver lojas cadastradas, elas aparecerão aqui.',form);return;}
  pick('1. Ilha',islands.map(v=>({value:v,label:v})),island,v=>{island=v;region='';shopId='';offerId='';render();});
  if(!island)return;
  const regions=[...new Set(shops.filter(s=>s.island===island).map(s=>s.region))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
  pick('2. Região',regions.map(v=>({value:v,label:v})),region,v=>{region=v;shopId='';offerId='';render();});
  if(!region)return;
  const localShops=shops.filter(s=>s.island===island&&s.region===region);
  pick('3. Loja',localShops.map(s=>({value:s.id,label:s.name})),shopId,v=>{shopId=v;offerId='';render();});
  if(!shopId)return;
  const shop=localShops.find(s=>s.id===shopId);if(!shop)return;
  const day=new Date(r.world.day+'T00:00:00Z').getUTCDay(),round=r.world.round,open=!(shop.closed||[]).includes(day)&&(shop.start<=shop.end?round>=shop.start&&round<=shop.end:round>=shop.start||round<=shop.end);
  const atShop=r.adventure?.location?.island===shop.island&&r.adventure?.location?.name===shop.region;
  const storeState=el('p',`${shop.name} · ${island} / ${region} · Rodadas ${shop.start}–${shop.end} · ${open?'Aberta':'Fechada'}`,form);storeState.className='shop-wizard-hint';
  if(!atShop)el('p','Você precisa estar nessa região para concluir a compra. Use Ações → Regiões e deslocamento para chegar até lá.',form);
  const offers=(x.offers||[]).filter(o=>o.shopId===shop.id);
  pick('4. O que quer comprar?',offers.map(o=>({value:o.id,label:`${o.name} · ${displayMoney(o.price)} · estoque ${o.stock}`})),offerId,v=>{offerId=v;render();});
  if(!offerId)return;
  const offer=offers.find(o=>o.id===offerId);if(!offer)return;
  const amount=el('label','Quantidade',form),input=el('input',null,amount);input.type='number';input.min=1;input.max=Math.min(1000,offer.stock);input.step=1;input.value=quantity;input.oninput=()=>{quantity=Number(input.value)||1;total.textContent='Total previsto: '+displayMoney(offer.price*quantity);refreshButton();};
  const total=el('p','Total previsto: '+displayMoney(offer.price*quantity),form);total.className='shop-wizard-total';
  let requestButton;
  const canRequest=()=>r.world.yourTurn&&!r.fishing&&atShop&&open&&offer.stock>0&&quantity>=1&&quantity<=Math.min(1000,offer.stock)&&offer.price*quantity<=r.player.money&&!pendingBuy;
  const refreshButton=()=>{if(requestButton)requestButton.disabled=!canRequest();};
  requestButton=button(form,pendingBuy?'Compra já aguardando o mestre':'Enviar pedido de compra',()=>actions.submit(r.campaignId,crypto.randomUUID(),'buy',{shopId:shop.id,offerId:offer.id,quantity},r.revision).then(()=>say('Pedido de compra enviado ao mestre.')));
  refreshButton();
  if(pendingBuy)el('p','Você já tem uma compra aguardando resposta do mestre.',form);
  else if(!r.world.yourTurn)el('p','O pedido só pode ser enviado no seu turno.',form);
  else if(r.fishing)el('p','Encerre a pescaria antes de enviar um pedido.',form);
  else if(!open)el('p','A loja está fechada nesta rodada ou neste dia.',form);
  else if(offer.stock<1)el('p','Esse produto está sem estoque.',form);
  else if(offer.price*quantity>r.player.money)el('p','Saldo insuficiente para essa quantidade.',form);
 };
 render();
 const sales=el('section',null,section);sales.className='shop-wizard';el('h4','Vender capturas ao BCP',sales);el('p','O pedido de venda também precisa do seu turno e é concluído pelo mestre.',sales);
 const fish=r.items.filter(i=>i.kind==='peixe'&&!i.ground),checks=[];
 if(!fish.length)el('p','Você não tem capturas disponíveis para vender.',sales);
 else {for(const item of fish){const lab=el('label',null,sales),check=el('input',null,lab);check.type='checkbox';lab.append(` ${item.name} × ${item.quantity}`);checks.push([check,item.id]);}
  const pendingSell=(x.requests||[]).some(q=>q.type==='sell'&&q.status==='pending');
  const open=r.world.round>=8&&r.world.round<=40;
  const sell=button(sales,pendingSell?'Venda já aguardando o mestre':'Enviar pedido de venda',()=>actions.submit(r.campaignId,crypto.randomUUID(),'sell',{itemIds:checks.filter(([c])=>c.checked).map(([,id])=>id)},r.revision).then(()=>say('Pedido de venda enviado ao mestre.')));
  const updateSell=()=>{sell.disabled=!r.world.yourTurn||!!r.fishing||!open||pendingSell||!checks.some(([c])=>c.checked);};
  for(const [check] of checks)check.onchange=updateSell;updateSell();
  if(!r.world.yourTurn)el('small','Disponível no seu turno.',sales);else if(!open)el('small','O BCP abre entre as rodadas 8 e 40.',sales);
 }
 const history=el('section',null,section);history.className='shop-wizard';el('h4','Pedidos e respostas',history);
 const requests=(x.requests||[]).slice().reverse();if(!requests.length)el('p','Nenhum pedido enviado ainda.',history);
 for(const q of requests){const card=el('article',null,history);card.className='player-list-card';el('strong',q.type==='buy'?'Compra':'Venda',card);el('p',q.label,card);const status={pending:'Aguardando o mestre',approved:'Aprovado',declined:'Recusado',cancelled:'Cancelado'};el('p',`${displayMoney(q.quoted)} · ${status[q.status]||q.status}`,card);}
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
 const orders=el('section',null,panel);orders.className='master-orders';
 const frame=el('iframe',null,panel);frame.title='Painel integrado do mestre';frame.className='master-frame';
 function label(){const v=controller.view();statusLine.textContent=v.blocked?'Sincronização interrompida: '+v.blocked+' · Exporte a cópia antes de sair.':inCycle?'Sincronizando…':v.issue?'Falha temporária: '+v.issue+' · suas alterações foram preservadas. Tentaremos de novo.':v.dirty?'Alterações aguardando envio · revisão '+v.revision:'Sincronizado · revisão '+v.revision;}
 function guardUnload(e){if(controller.view().dirty||controller.view().blocked||inCycle){e.preventDefault();e.returnValue='';}}
 window.addEventListener('beforeunload',guardUnload);
 function setLock(lock){frame.inert=lock;const body=frame.contentDocument?.body;if(body)body.inert=lock;}
 let pendingRealtime=false,realtimeTimer=null;
 function requestRealtimeSync(){if(!active)return;clearTimeout(realtimeTimer);realtimeTimer=setTimeout(()=>{if(inCycle){pendingRealtime=true;return;}tick();},180);}
 function renderOrders(){
  const campaign=controller.read(),pending=(campaign.commerce?.requests||[]).filter(q=>q.status==='pending');
  orders.replaceChildren();el('h3',pending.length?`Pedidos dos jogadores · ${pending.length}`:'Pedidos dos jogadores',orders);
  if(pending.length)el('p','O jogador envia o pedido; ao aprovar, o jogo atualiza dinheiro, estoque e inventário.',orders);
  else el('p','Nenhuma compra ou venda aguardando aprovação.',orders);
  for(const q of pending){const card=el('article',null,orders);card.className='player-list-card';el('h4',`${q.type==='buy'?'Compra':'Venda'} · ${q.label}`,card);const player=campaign.players.find(p=>p.id===q.owner),store=q.shopId==='bcp'?{name:'BCP'}:(campaign.commerce?.shops||[]).find(s=>s.id===q.shopId);el('p',`${player?.name||'Jogador'} · ${store?.name||'Loja'}${store?.island?` · ${store.island}${store.region?' / '+store.region:''}`:''}`,card);el('p',`Valor: ${displayMoney(q.quoted)} · aguardando sua decisão`,card);}
  const waiting=campaign.players.map(p=>({p,f:campaign.fishing?.[p.id]})).filter(x=>x.f&&['wait-roll','bite','species','empty','mutation','mutation-choice','weight','break','fight'].includes(x.f.phase));
  if(waiting.length){el('h3','Pescarias em andamento',orders);const steps={'fight':'Disputa ativa; o jogador registra o vencedor','wait-roll':'Role o D4 de espera','bite':'Role o D20 para escolher a raridade','species':'Selecione a espécie com o dado','empty':'Confira o resultado sem peixe e recolha a linha','mutation':'Role o D20 de mutação','mutation-choice':'Role para escolher a mutação','weight':'Role o D10 para definir o peso','break':'Role o D20 para conferir a linha'};for(const {p,f} of waiting){const card=el('article',null,orders);card.className='player-list-card master-fishing-card';el('strong',`🎣 ${p.name}`,card);el('p',steps[f.phase]||'Continue no assistente de pesca.',card);button(card,'Abrir a pesca deste jogador',()=>frame.contentWindow?.fischEmbedded?.selectFishPlayer(p.id));}}
  button(orders,'Abrir a fila para aprovar ou recusar',leaveIntegrated);
 }
 async function tick(force=false){if(!active||!loaded||inCycle||controller.view().blocked)return;if(!frame.contentWindow?.fischEmbedded?.ready()){statusLine.textContent='Edição em andamento · sincronização pausada.';if(force)throw Error('Salve o formulário ou mude de aba antes de sincronizar.');return;}
 inCycle=true;setLock(true);label();try{const v=await controller.cycle();if(!active)return;renderOrders();if(v.blocked){label();return;}const json=JSON.stringify(controller.read());if(json!==last&&frame.contentWindow?.fischEmbedded?.ready()){await frame.contentWindow.fischEmbedded.refresh();last=json;}}catch(e){say(e.message||String(e));}finally{inCycle=false;if(active){setLock(!!controller.view().blocked);label();if(pendingRealtime){pendingRealtime=false;requestRealtimeSync();}}}
 }
 watchCampaigns([currentUserId],requestRealtimeSync,'master-campaign');
 window.fischMasterBridge={read:()=>controller.read(),write:value=>{controller.change(value);last=JSON.stringify(value);label();clearTimeout(soon);soon=setTimeout(()=>tick(),200);},ready:()=>{loaded=true;label();}};
 button(controls,'Sincronizar agora',()=>tick(true));
 button(controls,'Baixar cópia de segurança',()=>download(controller.backup(),'fisch-painel-revisao-'+controller.view().revision+'.json'));
 async function leaveIntegrated(){if(inCycle)throw Error('Sincronização em andamento.');if(controller.view().dirty&&!controller.view().blocked)await tick(true);if(controller.view().dirty||controller.view().blocked){download(controller.backup(),'fisch-recuperacao.json');if(!confirm('Foi exportada uma cópia de recuperação. Sair sem publicar as alterações pendentes?'))return;}active=false;clearInterval(timer);clearTimeout(soon);clearTimeout(realtimeTimer);stopRealtime();window.removeEventListener('beforeunload',guardUnload);delete window.fischMasterBridge;panel.remove();account.replaceChildren();button(account,'Sair',async()=>{try{await db.auth.signOut()}finally{reset();say('Sessão encerrada.');}});showMaster();}
 button(controls,'Voltar à conexão',leaveIntegrated);
 frame.src='index.html?master=stage&v=085';renderOrders();timer=setInterval(()=>tick(),60000);
}
