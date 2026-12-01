import {exportCampaign,validateCampaign} from './campaign-local.js';
import {applyAction} from './actions-online.js';
// A single coordinator owns the revision. Never read a new revision over an unsaved draft.
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value;
export function createMasterSync(sync,actions,initial){
 let draft=structuredClone(validateCampaign(initial.campaign)), revision=initial.revision, dirty=false, busy=false, blocked=null, issue=null;
 const view=()=>({revision,dirty,busy,blocked,issue});
 function change(next){if(blocked)throw Error('Sincronização bloqueada. Preserve a cópia antes de continuar.');if(busy)throw Error('Sincronização em andamento. Aguarde um instante e tente novamente.');draft=structuredClone(validateCampaign(next));dirty=true;}
 async function cycle(){if(busy||blocked)return view();busy=true;issue=null;try{
  if(dirty){
   const expected=revision,backup=exportCampaign(draft);
   try{revision=await sync.write(backup);dirty=false;}
   catch(writeError){
    const remote=await sync.read().catch(()=>null);
    if(!remote){blocked=writeError.message||String(writeError);return view();}
    const same=JSON.stringify(canonical(exportCampaign(remote.campaign)))===JSON.stringify(canonical(backup));
    if(same){draft=structuredClone(remote.campaign);revision=remote.revision;dirty=false;}
    else if(remote.revision===expected){revision=remote.revision;issue=writeError.message||String(writeError);return view();}
    else{revision=remote.revision;blocked=(writeError.message||'Conflito de revisão')+' · o servidor tem uma revisão diferente.';return view();}
   }
  }
  let remote=await sync.read();if(!remote)throw Error('A campanha de teste não existe mais.');
  draft=structuredClone(remote.campaign);revision=remote.revision;
  const queue=await actions.list();
  for(const a of queue.slice(0,20)){
   let next,reason;try{next=applyAction(draft,a);}catch(e){reason=e.message;}
   await actions.finish(a.id,revision,next,!!next,reason);
   remote=await sync.read();if(!remote)throw Error('Campanha indisponível.');draft=structuredClone(remote.campaign);revision=remote.revision;
  }
 }catch(e){const message=e.message||String(e);if(e.code==='40001'||/conflito.*revisão|revisão.*conflito/i.test(message))blocked=message;else issue=message;}finally{busy=false;}return view();}
 return {view,change,cycle,read:()=>structuredClone(draft),backup:()=>exportCampaign(draft)};
}
