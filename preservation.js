// Conservation is cumulative: moving a catch changes only its future aging rate.
const tick=w=>Date.parse(w.day+'T00:00:00Z')/86400000*48+Number(w.round||1)-1;
export function agingRatio(item,world,days=1){
 if(!item.captured_day)return 0;
 const now=tick(world),start=tick({day:item.captured_day,round:item.captured_round});
 const last=Number.isFinite(item.aging_tick)?item.aging_tick:start;
 const accrued=Number.isFinite(item.aging_ratio)?Math.max(0,item.aging_ratio):0;
 return accrued+Math.max(0,now-last)/(48*Math.max(1/48,Number(days)||1));
}
export function checkpoint(item,world,days){if(!item.captured_day)return;const now=tick(world);if(!Number.isFinite(now)||Number.isFinite(item.aging_tick)&&now<item.aging_tick)return;item.aging_ratio=agingRatio(item,world,days);item.aging_tick=now;}
