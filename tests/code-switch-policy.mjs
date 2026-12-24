// Synthetic diagnostic ONLY. Does not loosen deployed native-only recognition or TTS policy.
const item=(id,loan,latin,native,aliases,loanforms)=>Object.freeze({id,loan,latin,native,aliases:Object.freeze(aliases),loanforms:Object.freeze(loanforms)});
export const CASES=Object.freeze([
item('native_control',null,'నాకు పని ఉంది','నాకు పని ఉంది',[],[]),
item('office','office','ఈ రోజు office లో చాలా పని ఉంది','ఈ రోజు ఆఫీస్ లో చాలా పని ఉంది',['ఈ రోజు ఆఫీసు లో చాలా పని ఉంది','ఈ రోజు ఆఫీసులో చాలా పని ఉంది','ఈ రోజు ఆఫీస్‌లో చాలా పని ఉంది','ఈరోజు office లో చాలా పని ఉంది','ఈరోజు ఆఫీస్ లో చాలా పని ఉంది','ఈరోజు ఆఫీసులో చాలా పని ఉంది'],['office','ఆఫీస్','ఆఫీసు','ఆఫీసులో','ఆఫీస్‌లో']),
item('hobby','hobby','నాకు కొత్త hobby నేర్చుకోవాలని ఉంది','నాకు కొత్త హాబీ నేర్చుకోవాలని ఉంది',['నాకు కొత్త హాబి నేర్చుకోవాలని ఉంది'],['hobby','హాబీ','హాబి']),
item('meeting','meeting','రేపు meeting ఉంది','రేపు మీటింగ్ ఉంది',['రేపు మీటింగు ఉంది'],['meeting','మీటింగ్','మీటింగు']),
item('project','project','నా project పని అయిపోయింది','నా ప్రాజెక్ట్ పని అయిపోయింది',['నా ప్రాజెక్టు పని అయిపోయింది'],['project','ప్రాజెక్ట్','ప్రాజెక్టు']),
]);
export const norm=s=>typeof s==='string'?s.normalize('NFC').toLowerCase().trim().replace(/[.!?।]+$/u,'').replace(/\s+/gu,' '):'';
function distance(a,b){const x=[...norm(a)],y=[...norm(b)];let prev=Array.from({length:y.length+1},(_,i)=>i);for(let i=1;i<=x.length;i++){const row=[i];for(let j=1;j<=y.length;j++)row[j]=Math.min(row[j-1]+1,prev[j]+1,prev[j-1]+Number(x[i-1]!==y[j-1]));prev=row}return prev[y.length]}
export function gradeRecognition(event,id){
 const c=CASES.find(x=>x.id===id);if(!c)throw Error('unknown_case');const text=norm(event?.committed),native=norm(c.native),latin=norm(c.latin);const ws=event?.words;
 const valid=Array.isArray(ws)&&ws.length>0&&ws.length<=24&&ws.every(w=>typeof w.word==='string'&&Number.isFinite(w.probability)&&w.probability>=0&&w.probability<=1);
 const mean=valid?ws.reduce((a,w)=>a+w.probability,0)/ws.length:null;
 const confidence=valid&&event?.type==='final'&&event.language==='te'&&mean>=.75&&ws.filter(w=>w.probability<.7).length<2&&norm(ws.map(w=>w.word).join(' '))===text;
 const exactLatin=!!c.loan&&text===latin,exactNative=text===native;
 // Whole-utterance identity, with only enumerated known orthographic/loanword alternatives.
 // No fuzzy match or semantic model; a single preserved word without surrounding meaning does not pass.
 const aliasMeaning=text!==''&&[latin,native,...c.aliases.map(norm)].includes(text);
 const loanPreserved=!!c.loan&&c.loanforms.some(f=>text.split(' ').includes(norm(f)));
 const latinWord=!!c.loan&&text.split(' ').includes(c.loan);
 const d=distance(text,native);
 return {finalTe:event?.type==='final'&&event.language==='te',validConfidence:valid,confidenceGate:!!confidence,meanProbability:mean===null?null:Math.round(mean*1000)/1000,wordCount:valid?ws.length:null,exactLatin,exactNative,aliasMeaning,loanPreserved,latinWord,cerNative:Math.round(1000*d/Math.max(1,[...native].length))/1000,recognizedChars:[...text].length,approvedAliasProxy:!!confidence&&aliasMeaning};
}
