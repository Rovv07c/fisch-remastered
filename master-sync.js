import {exportCampaign,validateCampaign} from './campaign-local.js';
import {applyAction} from './actions-online.js';
// A single coordinator owns the revision. Never read a new revision over an unsaved draft.
export function createMasterSync(sync,actions,initial){
 let draft=structuredClone(validateCampaign(initial.campaign)), revision=initial.revision, dirty=false, busy=false, blocked=null;
 const view=()=>({revision,dirty,busy,blocked});
 function change(next){if(blocked||busy)throw Error('Sincronização bloqueada. Preserve a cópia antes de continuar.');draft=structuredClone(validateCampaign(next));dirty=true;}
 async function cycle(){if(busy||blocked)return view();busy=true;try{
  if(dirty){revision=await sync.write(exportCampaign(draft));dirty=false;}
  let remote=await sync.read();if(!remote)throw Error('A campanha de teste não existe mais.');
  draft=structuredClone(remote.campaign);revision=remote.revision;
  const queue=await actions.list();
  for(const a of queue.slice(0,20)){
   let next,reason;try{next=applyAction(draft,a);}catch(e){reason=e.message;}
   await actions.finish(a.id,revision,next,!!next,reason);
   remote=await sync.read();if(!remote)throw Error('Campanha indisponível.');draft=structuredClone(remote.campaign);revision=remote.revision;
  }
 }catch(e){blocked=e.message||String(e);}finally{busy=false;}return view();}
 return {view,change,cycle,read:()=>structuredClone(draft),backup:()=>exportCampaign(draft)};
}
