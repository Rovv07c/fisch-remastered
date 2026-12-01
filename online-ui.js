import {adventurePanel} from './adventure-ui.js';
import {starterCampaign,linkPlayer} from './starter.js';
import {URL as PROJECT_URL, KEY as PROJECT_KEY} from './config.js';
import {createMasterSync} from './master-sync.js';
import {makeSync,makeActions,rpc,readLegacy} from './online-sync.js';
import {importCampaign,exportCampaign,bindPlayerAccount} from './campaign-local.js';
import {applyAction,decideTrade} from './actions-online.js';
import {lines} from './fishing-local.js';
const $=id=>document.getElementById(id), status=$('status'), account=$('account'), form=$('connect');let db,sync,actions,busy=false,timer=null,sessionGeneration=0;
if(PROJECT_URL)form.elements.url.value=PROJECT_URL;
if(PROJECT_KEY)form.elements.key.value=PROJECT_KEY;
form.querySelector("details").open=!PROJECT_URL||!PROJECT_KEY;
const say=t=>status.textContent=t;const el=(tag,text,parent)=>{const n=document.createElement(tag);if(text!=null)n.textContent=String(text);parent?.append(n);return n;};const button=(parent,label,fn)=>{const b=el('button',label,parent);b.type='button';b.onclick=()=>run(fn);return b;};
async function run(fn){if(busy)return;busy=true;try{await fn()}catch(e){say(e.message||String(e))}finally{busy=false;}}
function download(backup,name){const u=URL.createObjectURL(new Blob([JSON.stringify(backup,null,2)],{type:'application/json'}));const a=el('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
function reset(){clearInterval(timer);timer=null;sessionGeneration++;sync?.reset(null);account.replaceChildren();account.hidden=true;form.hidden=false;}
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
function showPlayerRows(rows,parent,extras){parent.replaceChildren();if(!rows.length){el('p','Nenhuma campanha vinculada à sua conta. Peça ao mestre para vincular sua ficha pelo painel.',parent);return;}for(const r of rows){const section=el('section',null,parent);el('h2',r.player.name,section);el('p',`Revisão ${r.revision} · ${r.world.day} · Rodada ${r.world.round} · ${r.world.yourTurn?'Seu turno':'Aguarde seu turno'}`,section);el('h3',displayMoney(r.player.money),section);el('p',`Nível ${r.player.level} · ${r.player.xp} XP · ${r.player.points} pontos`,section);const grid=el('div',null,section);grid.className='grid';for(const key of ['vida','energia','saciedade','velocidade','resistencia','sorte','carisma','forca','honra']){const card=el('article',null,grid);card.className='tile';el('strong',key,card);el('p',r.player[key],card);if(['vida','energia','saciedade'].includes(key)){const bar=el('progress',null,card);bar.max=100;bar.value=Number(r.player[key]);}}if(r.fishing)el('p',r.fishing.phase==='fight'?`Pescaria: ${r.fishing.pulls} puxadas · ${r.fishing.resilience} resiliência`:'Pescaria em andamento.',section);for(const [title,values,format] of [['Inventário',r.items,i=>`${i.name} × ${i.quantity}${i.kind==='peixe'?' · '+i.weight+' kg':''}${i.equipped?' · Equipado':''}`],['Bestiário',r.species,i=>`${i.name} · ${i.rarity}\n${i.details||''}`],['Notificações',r.notices.slice().reverse(),i=>`${i.day} · ${i.text}`]]){el('h3',title,section);for(const item of values)el('p',format(item),section).className='preserve';if(!values.length)el('p','Nada por enquanto.',section);}
 if(r.bestiaryTotal>r.species.length)el('p',(r.bestiaryTotal-r.species.length)+' espécie(s) a descobrir.',section);
 for(const f of r.species)safeImage(section,f.image,f.name);
 if(r.npcs?.length){
  const people=el('details',null,section);el('summary','Moradores',people);
  for(const n of r.npcs)el('p',[n.name,n.job,n.island,n.region,n.location,n.relationship].filter(Boolean).join(' · '),people);
 }
 const manual=el('details',null,section);el('summary','Manual de bordo',manual);
 for(const m of r.manual??[]){const c=el('details',null,manual);el('summary',m.title,c);el('p',m.body,c).className='preserve';}el('h3','Jornais',section);for(const e of r.newspapers){const d=el('details',null,section);el('summary',`${e.name} · ${e.number} · ${e.headline}`,d);for(const p of e.pages){el('h4',p.title,d);el('p',p.body,d).className='preserve';safeImage(d,p.image,p.title);}}playerActions(section,r,extras.get(r.campaignId));}}
async function showPlayer(){account.hidden=false;const tools=el('section',null,account);el('h2','Minha ficha online',tools);el('p','Atualização a cada 30 segundos. Envie compras, vendas e trocas de equipamento; o painel online do mestre precisa estar aberto para processar a fila.',tools);const display=el('div',null,account);let last=null;const openSections=new Set();const seen=new Map();
 const gen=sessionGeneration;const refresh=async()=>{const rows=await sync.player();if(gen!==sessionGeneration)return;const extras=new Map(await Promise.all(rows.map(async r=>[r.campaignId,await actions.player(r.campaignId)])));if(gen!==sessionGeneration)return;const key=JSON.stringify([rows,[...extras]]);if(key!==last){if(display.contains(document.activeElement)&&document.activeElement.matches('input,select,textarea'))return;last=key;
 for(const d of display.querySelectorAll('details'))if(d.open)openSections.add(d.firstElementChild?.textContent);else openSections.delete(d.firstElementChild?.textContent);
 for(const row of rows){
  const prev=seen.get(row.campaignId);
  if(prev&&row.player.level>prev.level)playFeedback('level');
  else if(prev&&row.items.some(i=>i.kind==='peixe'&&!prev.fish.has(i.id)))playFeedback('capture');
  seen.set(row.campaignId,{level:row.player.level,fish:new Set(row.items.filter(i=>i.kind==='peixe').map(i=>i.id))});
 }
 showPlayerRows(rows,display,extras);
 for(const d of display.querySelectorAll('details'))if(openSections.has(d.firstElementChild?.textContent))d.open=true;}say('Ficha consultada.');};button(tools,'Atualizar agora',refresh);await refresh();timer=setInterval(()=>run(refresh),30000);}
function validKey(key){if(key.startsWith('sb_publishable_'))return true;try{const payload=JSON.parse(atob(key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));return payload.role==='anon';}catch{return false;}}
form.onsubmit=e=>{e.preventDefault();run(async()=>{const v=Object.fromEntries(new FormData(form));if(!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(v.url)||!validKey(v.key))throw Error('Use a URL HTTPS do projeto e somente a chave pública. Nunca use service_role ou secret.');say('Conectando…');const {createClient}=await import('./vendor/supabase.js');db=createClient(v.url,v.key,{auth:{persistSession:false,autoRefreshToken:true,detectSessionInUrl:false}});if(e.submitter?.value==='register'){
 if(!v.name?.trim()||v.password.length<8)throw Error('Informe nome e uma senha de pelo menos oito caracteres.');
 const {error}=await db.auth.signUp({email:v.email,password:v.password,options:{data:{name:v.name.trim()}}});
 form.elements.password.value='';
 if(error)throw error;
 say('Cadastro enviado. Se a confirmação estiver ativa, confira seu e-mail e depois entre.');return;
 }
 const {data,error}=await db.auth.signInWithPassword({email:v.email,password:v.password});form.elements.password.value='';if(error)throw error;sync=makeSync(db);actions=makeActions(db);sync.reset(data.user.id);try{const isMaster=await rpc(db,'fisch_v08_is_master');form.hidden=true;account.hidden=false;button(account,'Sair',async()=>{try{await db.auth.signOut()}finally{reset();say('Sessão encerrada.');}});if(isMaster===true)showMaster();else await showPlayer();}catch(e){await db.auth.signOut();reset();throw e;}});};

function masterActions(parent){const panel=el('section',null,parent);el('h2','Fila online e comércio',panel);el('p','Ações recebidas são validadas automaticamente a cada 30 segundos. Compras e vendas ficam pendentes até sua decisão. Trabalhe com a cópia mais recente do servidor: o modo local ainda não sincroniza automaticamente.',panel);const body=el('div',null,panel);let processing=true;const label=el('p','Processamento automático ativo.',panel);button(panel,'Pausar / retomar fila',()=>{processing=!processing;label.textContent=processing?'Processamento automático ativo.':'Processamento pausado.';});const gen=sessionGeneration;let last='';const refresh=async()=>{let snapshot=await sync.read();if(gen!==sessionGeneration)return;if(!snapshot){body.textContent='Publique uma campanha de teste primeiro.';return;}const errors=[];if(processing){const queue=await actions.list();for(const a of queue.slice(0,20)){if(gen!==sessionGeneration)return;let next,reason;try{next=applyAction(snapshot.campaign,a);}catch(e){reason=e.message;errors.push(a.type+': '+reason);}await actions.finish(a.id,snapshot.revision,next,!!next,reason);snapshot=await sync.read();if(!snapshot||gen!==sessionGeneration)return;}}const req=(snapshot.campaign.commerce?.requests||[]).filter(r=>r.status==='pending');const key=JSON.stringify([snapshot.revision,req,errors]);if(key===last)return;last=key;body.replaceChildren();el('p','Revisão atual: '+snapshot.revision,body);for(const err of errors)el('p','Ação recusada: '+err,body);for(const r of req){const card=el('article',null,body);card.className='tile';el('h3',r.label,card);el('p',`${snapshot.campaign.players.find(p=>p.id===r.owner)?.name||'Jogador'} · ${displayMoney(r.quoted)}`,card);const lab=el('label',null,card),check=el('input',null,lab);check.type='checkbox';lab.append(' Confirmo presença na loja');const decision=async approve=>{const current=await sync.read();const next=decideTrade(current.campaign,r.id,approve,check.checked);await sync.write(exportCampaign(next));last='';await refresh();};button(card,'Aprovar',()=>decision(true));button(card,'Recusar',()=>decision(false));}if(!req.length)el('p','Nenhuma compra ou venda pendente.',body);button(body,'Baixar revisão atual para o modo local',()=>download(exportCampaign(snapshot.campaign),'fisch-revisao-'+snapshot.revision+'.json'));};button(panel,'Processar e atualizar agora',refresh);timer=setInterval(()=>{if(!processing||panel.contains(document.activeElement)&&document.activeElement.matches('input'))return;run(refresh);},30000);}
function playerActions(section,r,x){if(!x)return;const send=async(type,payload)=>{await actions.submit(r.campaignId,crypto.randomUUID(),type,payload,r.revision);say('Ação enviada. Aguarde a validação do mestre.');};
 const map=el('details',null,section);el('summary','Mapa, dados e ações',map);
 adventurePanel(map,r,(type,payload)=>run(()=>send(type,payload)));
 if(r.player.points>0){
  const attr=el('select',null,section);attr.setAttribute('aria-label','Atributo');
  for(const k of ['velocidade','resistencia','sorte','carisma'])if(r.player[k]<20)el('option',k,attr);
  if(attr.options.length)button(section,'Investir 1 ponto',()=>send('point',{kind:attr.value}));
 }
 el('h3','Equipamentos',section);if(r.world.yourTurn&&!r.fishing){const items=r.items.filter(i=>i.kind==='item'&&i.quantity===1);const select=(label,rows)=>{el('label',label,section);const s=el('select',null,section);for(const i of rows){const o=el('option',i.name,s);o.value=i.id;o.selected=!!i.equipped;}return s;};const rod=select('Vara (do inventário)',items.filter(i=>(x.rodNames||[]).includes(i.name)));const line=select('Linha',items.filter(i=>lines.some(l=>l.name===i.name)));if(rod.options.length&&line.options.length)button(section,'Equipar',()=>send('equip',{rodId:rod.value,lineId:line.value}));else el('p','É preciso possuir uma vara e uma linha individuais.',section);}else el('p','Troca disponível somente no seu turno e fora da pescaria.',section);
 el('h3','Baldes e itens',section);el('p','Fabricar ou usar um item encerra o turno; equipar um balde não.',section);if(r.world.yourTurn&&!r.fishing){const owned=r.items.filter(i=>i.kind==='item'&&i.quantity===1&&(x.bucketNames||[]).includes(i.name));for(const i of owned)button(section,'Equipar '+i.name,()=>send('bucket',{itemId:i.id}));const defs=x.itemDefinitions||[];const count=d=>r.items.filter(i=>i.kind==='item'&&!i.equipped&&(i.catalog_id?i.catalog_id===d.id:i.name===d.name)).reduce((n,i)=>n+i.quantity,0);for(const d of defs){const recipe=Object.entries(d.recipe||{}),have=count(d);if(!have&&!recipe.length)continue;const card=el('article',null,section);card.className='tile';el('h4',d.name+' × '+have,card);if(recipe.length){el('p',recipe.map(([id,q])=>q+' × '+(defs.find(y=>y.id===id)?.name||'Ingrediente')).join(' + '),card);const b=button(card,'Fabricar',()=>send('craft',{itemId:d.id}));b.disabled=!recipe.every(([id,q])=>{const ingredient=defs.find(y=>y.id===id);return ingredient&&count(ingredient)>=q;});}if(have&&[d.vida,d.energia,d.saciedade].some(Number))button(card,'Usar',()=>send('use',{itemId:d.id}));}}else el('p','Disponível no seu turno, fora da pescaria.',section);
 el('h3','Lojas',section);for(const shop of x.shops||[]){const card=el('article',null,section);card.className='tile';const weekday=new Date(r.world.day+'T00:00:00Z').getUTCDay(),round=r.world.round,open=!(shop.closed??[]).includes(weekday)&&(shop.start<=shop.end?round>=shop.start&&round<=shop.end:round>=shop.start||round<=shop.end);el('h4',shop.name+' · '+(open?'Aberta':'Fechada'),card);for(const o of x.offers.filter(o=>o.shopId===shop.id)){el('p',`${o.name} · ${displayMoney(o.price)} · ${o.stock} em estoque`,card);if(open&&o.stock>0){const qty=el('input',null,card);qty.type='number';qty.min=1;qty.max=Math.min(o.stock,1000);qty.value=1;const b=button(card,'Solicitar compra',()=>{if(!qty.reportValidity())throw Error('Quantidade inválida.');if(Number(qty.value)*o.price>r.player.money)throw Error('Você nem tem dinheiro, cara.');return send('buy',{shopId:shop.id,offerId:o.id,quantity:Number(qty.value)});});}}}
 el('h3','Venda ao BCP',section);const checks=[];for(const i of r.items.filter(i=>i.kind==='peixe'&&!i.ground)){const lab=el('label',null,section),c=el('input',null,lab);c.type='checkbox';lab.append(' '+i.name+' × '+i.quantity);checks.push([c,i.id]);}if(checks.length)button(section,'Solicitar venda dos selecionados',()=>send('sell',{itemIds:checks.filter(([c])=>c.checked).map(([,id])=>id)}));else el('p','Nenhuma captura.',section);
 el('h3','Solicitações',section);for(const q of x.requests||[]){el('p',`${q.label} · ${displayMoney(q.quoted)} · ${q.status}`,section);if(q.status==='pending')button(section,'Cancelar solicitação',()=>send('cancel',{requestId:q.id}));}el('h3','Histórico de ações online',section);const labels={pending:'Aguardando validação',applied:'Validada',rejected:'Recusada'},types={buy:'Compra',sell:'Venda',equip:'Equipamento',cancel:'Cancelamento',craft:'Fabricação',use:'Uso de item',bucket:'Balde'};for(const a of x.actions||[])el('p',`${(types[a.type]??'Ação de campanha')} · ${labels[a.status]}${a.reason?' · '+a.reason:''}`,section);
}

function openIntegrated(snapshot){
 clearInterval(timer);timer=null;
 const hidden=[...account.children];for(const e of hidden)e.hidden=true;
 const controller=createMasterSync(sync,actions,snapshot), panel=el('section',null,account);
 el('h2','Campanha do mestre · sincronização',panel);
 el('p','O painel salva alterações e processa ações a cada 30 segundos. Durante uma edição, a sincronização espera o envio do formulário.',panel);
 const statusLine=el('p','Carregando painel…',panel);statusLine.setAttribute('role','status');
 const controls=el('div',null,panel);controls.className='row';
 let active=true,loaded=false,inCycle=false,soon=null,last=JSON.stringify(snapshot.campaign);
 const frame=el('iframe',null,panel);frame.title='Painel integrado do mestre';frame.className='master-frame';
 function label(){const v=controller.view();statusLine.textContent=v.blocked?'Sincronização interrompida: '+v.blocked+' · Exporte a cópia antes de sair.':inCycle?'Sincronizando…':v.dirty?'Alterações aguardando envio · revisão '+v.revision:'Sincronizado · revisão '+v.revision;}
 function guardUnload(e){if(controller.view().dirty||controller.view().blocked||inCycle){e.preventDefault();e.returnValue='';}}
 window.addEventListener('beforeunload',guardUnload);
 function setLock(lock){frame.inert=lock;const body=frame.contentDocument?.body;if(body)body.inert=lock;}
 async function tick(force=false){if(!active||!loaded||inCycle||controller.view().blocked)return;if(!frame.contentWindow?.fischEmbedded?.ready()){statusLine.textContent='Edição em andamento · sincronização pausada.';if(force)throw Error('Salve o formulário ou mude de aba antes de sincronizar.');return;}
 inCycle=true;label();try{const v=await controller.cycle();if(!active)return;if(v.blocked){label();return;}const json=JSON.stringify(controller.read());if(json!==last&&frame.contentWindow?.fischEmbedded?.ready()){setLock(true);try{await frame.contentWindow.fischEmbedded.refresh();last=json;}finally{setLock(!!controller.view().blocked);}}}catch(e){say(e.message||String(e));}finally{inCycle=false;if(active){setLock(!!controller.view().blocked);label();}}
 }
 window.fischMasterBridge={read:()=>controller.read(),write:value=>{controller.change(value);last=JSON.stringify(value);label();clearTimeout(soon);soon=setTimeout(()=>tick(),200);},ready:()=>{loaded=true;label();}};
 button(controls,'Sincronizar agora',()=>tick(true));
 button(controls,'Baixar cópia de segurança',()=>download(controller.backup(),'fisch-painel-revisao-'+controller.view().revision+'.json'));
 button(controls,'Voltar à conexão',async()=>{if(inCycle)throw Error('Sincronização em andamento.');if(controller.view().dirty&&!controller.view().blocked)await tick(true);if(controller.view().dirty||controller.view().blocked){download(controller.backup(),'fisch-recuperacao.json');if(!confirm('Foi exportada uma cópia de recuperação. Sair sem publicar as alterações pendentes?'))return;}active=false;clearInterval(timer);clearTimeout(soon);window.removeEventListener('beforeunload',guardUnload);delete window.fischMasterBridge;panel.remove();account.replaceChildren();button(account,'Sair',async()=>{try{await db.auth.signOut()}finally{reset();say('Sessão encerrada.');}});showMaster();});
 frame.src='index.html?master=stage&v=081';timer=setInterval(()=>tick(),30000);
}
