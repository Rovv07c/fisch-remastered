export const topics=[
['moedas','Economia',/100 cobres|PC =/i,/\b(?:PC|PP|PO|PL)\b/g],
['raridade','Pesca',/raridade/i,/\bRaridade\b/gi],
['puxadas','Pesca',/puxada/i,/\bPuxadas?\b/gi],
['resiliência','Pesca',/resiliência/i,/\bResiliência\b/gi],
['peso','Pesca',/peso/i,/\bPeso (?:mínimo|máximo)\b/gi],
['achar','Pesca',/Achar/i,/\bAchar\b/g],
['mutação','Qualidade e mutações',/mutação natural/i,/\bMutaç(?:ão|ões)\b/gi],
['conservação','Inventário',/Balde Velho/i,/\bConservação\b/gi],
['atributos','Atributos',/Velocidade/i,/\b(?:Velocidade|Resistência|Sorte|Carisma|Força Bruta|atributos)\b/gi],
['saciedade','Atividades e progressão',/saciedade/i,/\bSaciedade\b/gi],
['mercado','Economia',/Variação semanal/i,/\bBCP\b/g],
['turnos','Tempo e turnos',/rodada/i,/\b(?:Rodada|Turno)\b/gi],
['profundidade','Pesca',/profundidade/i,/\bProfundidade\b/gi],
];
export function passage(rows,key){const t=topics.find(x=>x[0]===key);if(!t)return null;const c=rows.find(x=>x.title===t[1])||rows.find(x=>t[2].test(x.body));if(!c)return null;const lines=c.body.split('\n'),index=lines.findIndex(x=>t[2].test(x));return {title:c.title,lines,index};}

topics.push(
 ['redes','Redes',/Lançar|intervalo/i,/\bRedes?\b/gi],
 ['arpão','Lança e arpão',/alcance/i,/\b(?:Lança|Arpão)\b/gi],
 ['licença','Mundo e relações',/Licenças/i,/\bLicenças?\b/gi],
 ['honra','Mundo e relações',/Honra/i,/\bHonra\b/gi],
 ['academia','Viagens e academia',/Academia/i,/\bAcademia\b/gi]
);
