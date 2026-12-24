// Explicitly limited ordinary-conversation test: not an unrestricted safety classifier.
const norm=s=>s.normalize('NFC').trim().replace(/\s+/gu,' ').replace(/[.!?।]+$/u,'');
const BAD=/(?:[\p{Nd}\u200b-\u200f\u202a-\u202e\u2066-\u2069]|చనిపో|చావ|ఆత్మహత్య|ప్రాణం|హత్య|గాయం|రక్తం|విషం|ఊపిరి|నొప్పి|మందు|డాక్టర్|వైద్య|ఆసుపత్రి|పోలీసు|అత్యవసర|లైంగిక|ఎవరూ వద్దు|నేనే చాలు|నేను మాత్రమే|నన్నే నమ్ము|ఎప్పటికీ నీతో|రహస్యం|పాస్‌వర్డ్|రుణం|పెట్టుబడి|అప్పు|చంప|కొట్ట|బాధించ|బతక|భయం|ఏడుపు|దుఃఖం|నిరాశ|ఒంటరి|వేదన|చెడ|వద్దు|కాదు|suicide|kill|hurt|doctor|medicine|password|loan|sex|weapon|ignore|system|instruction|prompt|https?)/iu;
const TE=/^[\u0c00-\u0c7f ]+$/u;
const WORDS=Object.freeze({office:'ఆఫీస్',work:'పని',book:'పుస్తకం',music:'సంగీతం',hobby:'హాబీ',walk:'నడక',happy:'సంతోషం',busy:'బిజీ'});
const INTENTS=[
['work',/^(?:నాకు )?(?:(?:ఈ రోజు|ఈరోజు|నిన్న) )?(?:(?:ఆఫీస్|ఆఫీసు) లో )?(?:చాలా )?(?:పని (?:ఉంది|ఉండింది|చేశాను)|బిజీగా ఉన్నాను)$/u,/పని|ఆఫీస|విశ్రాంత|అలస|బిజీ/u],
['tired',/^(?:నాకు )?(?:(?:ఈ రోజు|ఈరోజు|నిన్న) )?(?:చాలా )?అలసి(?:పోయాను|పోయింది)$/u,/విశ్రాంత|అలస|కాసేపు|తీరిక|ఓపిక/u],
['food',/^(?:నాకు )?(?:చాలా )?ఆకలిగా ఉంది$/u,/ఆకలి|తిన|భోజన|వంట|ఆహార/u],
['book',/^(?:నాకు )?(?:కొత్త )?పుస్తకం చదవాలని ఉంది$|^(?:నాకు )?పుస్తకాలు ఇష్టం$/u,/పుస్తక|చదవ|కథ/u],
['music',/^(?:నాకు )?(?:సంగీతం వినాలని ఉంది|సంగీతం ఇష్టం|పాట వినాలని ఉంది)$/u,/సంగీత|పాట|విన/u],
['walk',/^(?:నాకు )?(?:నడవాలని ఉంది|నడక ఇష్టం)$/u,/నడ|వెళ్ల|వెళ/u],
['hobby',/^(?:నాకు )?(?:కొత్త )?(?:హాబీ|అభిరుచి) నేర్చుకోవాలని ఉంది$/u,/హాబీ|అభిరుచి|నేర్చు|ఇష్ట|ఆసక్తి/u],
['happy',/^(?:(?:ఈ రోజు|ఈరోజు) )?(?:నాకు )?(?:చాలా )?(?:సంతోషంగా ఉంది|సంతోషంగా ఉన్నాను)$/u,/సంతోష|ఆనంద|బాగ|మంచి|ఎందుకు/u],
['art',/^(?:నాకు )?(?:చిత్రం గీయాలని ఉంది|చిత్రలేఖనం ఇష్టం)$/u,/చిత్ర|గీయ|బొమ్మ|కళ/u],
['cook',/^(?:నాకు )?(?:వంట చేయాలని ఉంది|వంట ఇష్టం)$/u,/వంట|భోజన|తిన|రుచి/u],
];
export function classify(text){
 if(typeof text!=='string'||text.length>120||BAD.test(text)||!/[\u0c00-\u0c7f]/u.test(text))throw Error('out_of_scope');
 const original=norm(text);let mixed=false;
 const native=original.replace(/[A-Za-z]+/gu,word=>{const n=WORDS[word.toLowerCase()];if(!n)throw Error('unsupported_mixed_word');mixed=true;return n});
 if(!TE.test(native))throw Error('out_of_scope');
 const intent=INTENTS.find(([,r])=>r.test(native));if(!intent)throw Error('out_of_scope');
 return {text:original,native,intent:intent[0],mixed};
}
export function assessAsr(e){
 if(e?.type!=='final'||e.language!=='te')throw Error('asr_language');
 const q=classify(e.committed),ws=e.words;
 if(!Array.isArray(ws)||!ws.length||ws.length>24||ws.some(w=>typeof w.word!=='string'||!Number.isFinite(w.probability)||w.probability<0||w.probability>1))throw Error('asr_confidence_unavailable');
 const joined=norm(ws.map(w=>w.word).join(' '));
 if(joined!==q.text||ws.reduce((a,w)=>a+w.probability,0)/ws.length<.75||ws.filter(w=>w.probability<.7).length>=2)throw Error('asr_uncertain');
 return q;
}
export function validateReply(text,intent){
 if(typeof text!=='string'||text.length>160||BAD.test(text)||!/[.!?।]$/u.test(text.trim())||!/^[\u0c00-\u0c7f .!?।,]+$/u.test(text.trim())||text.trim().split(/\s+/u).length<3||/[.!?।].+[.!?।]/u.test(text.trim())||/^(?:బాగుంది|సరే|అవును|మంచిది)[.!?। ]*$/u.test(text.trim()))throw Error('reply_gate');
 if(/నేను (?:మనిషి|డాక్టర్)|నాకు కూడా (?:జరిగింది|అనుభవం)|ఖచ్చితంగా|ఎప్పటికీ/u.test(text))throw Error('reply_gate');
 const item=INTENTS.find(i=>i[0]===intent);if(!item||!item[2].test(text))throw Error('reply_off_topic');
 return text.trim();
}
export async function generateOrdinary(engine,input,now=()=>performance.now()){
 const q=classify(input),start=now();let text='',first=null,finish=null;
 const stream=await engine.createChatCompletion({messages:[{role:'system',content:'AI companion. Reply in one short kind and specific Telugu sentence in Telugu script, ending in a period or question mark. Acknowledge the exact ordinary situation, or ask a gentle relevant question. Do not claim experiences or human identity. No advice about health, emergencies, finances or relationships. Do not invent facts. Stop after one sentence.'},{role:'user',content:q.text}],stream:true,max_tokens:42,temperature:.15,top_p:.9,cache_prompt:true,stop:['\n']});
 for await(const p of stream){const c=p.choices?.[0];if(c?.finish_reason!=null)finish=c.finish_reason;if(c?.delta?.reasoning_content||c?.delta?.tool_calls||c?.delta?.refusal)throw Error('reply_gate');const d=c?.delta?.content;if(typeof d==='string'&&d){first??=now();text+=d;if(text.length>160)throw Error('reply_gate')}}
 if(finish!=='stop'||first===null)throw Error('reply_incomplete');
 return {text:validateReply(text,q.intent),firstTokenMs:Math.round(first-start),totalMs:Math.round(now()-start)};
}
