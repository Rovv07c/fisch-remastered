let context;
const patterns={
  action:[[660,.045]],
  money:[[740,.08],[988,.09],[1318,.16]],
  win:[[784,.09],[1046,.09],[1318,.16]],
  lose:[[440,.12],[330,.18]],
  cast:[[523,.07],[659,.08]]
};
export function playSfx(name){
 if(localStorage.getItem('fisch-muted')==='1'||!patterns[name])return;
 try{
  const Audio=globalThis.AudioContext||globalThis.webkitAudioContext;
  if(!Audio)return;
  context??=new Audio();
  if(context.state==='suspended')context.resume();
  const volume=Math.max(0,Math.min(1,Number(localStorage.getItem('fisch-volume')??.6)))*.14;
  let at=context.currentTime;
  for(const [frequency,duration] of patterns[name]){
   const osc=context.createOscillator(),gain=context.createGain();
   osc.type='sine';osc.frequency.setValueAtTime(frequency,at);
   gain.gain.setValueAtTime(.0001,at);gain.gain.exponentialRampToValueAtTime(Math.max(.001,volume),at+.012);gain.gain.exponentialRampToValueAtTime(.0001,at+duration);
   osc.connect(gain);gain.connect(context.destination);osc.start(at);osc.stop(at+duration+.01);at+=duration*.72;
  }
 }catch{}
}
