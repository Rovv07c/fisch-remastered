export function finishTurn(s){
 const w=s.world,count=Math.max(1,s.players.length),turn=Math.min(count,Math.max(1,Number(w.turn)||1));
 const p=s.players[turn-1];const loss=Math.min(100,Math.max(0,Number(s.catalog?.['food-settings']?.loss??1)||0));
 if(p){
  p.saciedade=Math.max(0,Math.min(100,Number(p.saciedade??100))-loss);
  if(p.saciedade===0){p.energia=Math.max(0,Number(p.energia??100)-2);if(p.energia===0)p.vida=Math.max(0,Number(p.vida??100)-2);}
}
 let round=w.round,day=w.day;
 if(turn===count){round++;if(round>48){round=1;const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+1);day=d.toISOString().slice(0,10);}}
 s.world={...w,day,round,turn:turn===count?1:turn+1,turn_count:count};
}
