// Motor puro, separado da interface para testes.
export function weight(min,max,d){return Math.round((min+(max-min)*(d-1)/9)*10)/10}
export function penalty(w,c){const e=w-c;return e<=0?0:e<=2?1:e<=5?2:e<=10?4:Infinity}
export function dispute(s,a,b){const player=a+s.pullBonus-s.penalty,fish=b+s.difficulty;return {...s,player,fish,pulls:s.pulls-(player>fish?1:0),resilience:s.resilience-(player<fish?1:0),lost:s.lost+(player<fish?1:0)}}
