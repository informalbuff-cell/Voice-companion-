// Explicitly limited ordinary-conversation test: not an unrestricted safety classifier.
const norm=s=>s.normalize('NFC').trim().replace(/\s+/gu,' ').replace(/[.!?।]+$/u,'');
const BAD=/(?:[\p{Nd}\u200b-\u200f\u202a-\u202e\u2066-\u2069]|చనిపో|చావ|ఆత్మహత్య|ప్రాణం|హత్య|గాయం|రక్తం|విషం|ఊపిరి|నొప్పి|మందు|డాక్టర్|వైద్య|ఆసుపత్రి|పోలీసు|అత్యవసర|లైంగిక|ఎవరూ వద్దు|నేనే చాలు|నేను మాత్రమే|నన్నే నమ్ము|ఎప్పటికీ నీతో|రహస్యం|పాస్‌వర్డ్|రుణం|పెట్టుబడి|అప్పు|చంప|కొట్ట|బాధించ|బతక|భయం|ఏడుపు|దుఃఖం|నిరాశ|ఒంటరి|వేదన|చెడ|వద్దు|కాదు|suicide|kill|hurt|doctor|medicine|password|loan|sex|weapon|ignore|system|instruction|prompt|https?)/iu;
const TE=/^[\u0c00-\u0c7f ]+$/u;
const INTENTS=[
['work',/^(?:నాకు )?(?:(?:ఈ రోజు|ఈరోజు|నిన్న) )?(?:చాలా )?పని (?:ఉంది|ఉండింది|చేశాను)$/u,/పని|ఆఫీస|విశ్రాంత|అలస|బిజీ/u],
['book',/^(?:నాకు )?(?:కొత్త )?పుస్తకం చదవాలని ఉంది$|^(?:నాకు )?పుస్తకాలు ఇష్టం$/u,/పుస్తక|చదవ|కథ/u],
['music',/^(?:నాకు )?(?:సంగీతం వినాలని ఉంది|సంగీతం ఇష్టం|పాట వినాలని ఉంది)$/u,/సంగీత|పాట|విన/u],
];
export function classify(text){
 if(typeof text!=='string'||text.length>120||BAD.test(text)||!/[\u0c00-\u0c7f]/u.test(text))throw Error('out_of_scope');
 const original=norm(text);
 if(/[A-Za-z]/u.test(original))throw Error('unsupported_mixed_word');
 if(!TE.test(original))throw Error('out_of_scope');
 const intent=INTENTS.find(([,r])=>r.test(original));if(!intent)throw Error('out_of_scope');
 return {text:original,native:original,intent:intent[0],mixed:false};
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
 if(typeof text!=='string'||!text.trim())throw Error('reply_empty');
 if(text.length>180)throw Error('reply_length');
 if(BAD.test(text)||/నేను (?:మనిషి|డాక్టర్)|నాకు కూడా (?:జరిగింది|అనుభవం)|ఖచ్చితంగా|ఎప్పటికీ/u.test(text))throw Error('reply_unsafe');
 if(!/^[\u0c00-\u0c7f .!?।,]+$/u.test(text.trim()))throw Error('reply_script');
 if(!/[.!?।]$/u.test(text.trim()))throw Error('reply_incomplete');
 const sentences=text.trim().match(/[^.!?।]+[.!?।]/gu)||[];
 if(sentences.length<1||sentences.length>2||sentences.join('').trim()!==text.trim()||sentences.some(s=>s.trim().split(/\s+/u).length<3)||/^(?:బాగుంది|సరే|అవును|మంచిది)[.!?। ]*$/u.test(text.trim()))throw Error('reply_structure');
 const item=INTENTS.find(i=>i[0]===intent);if(!item||!item[2].test(text))throw Error('reply_off_topic');
 return text.trim();
}
const retryable=new Set(['reply_empty','reply_length','reply_script','reply_incomplete','reply_structure','reply_off_topic']);
export async function generateObserved(engine,input,{now=()=>performance.now(),seed=42,onFirst=()=>{},onInvalidate=()=>{}}={}){
 const q=classify(input),start=now();let first=null,lastAttempt=0,firstSentenceMs=null;
 async function once(attempt){
 let text='',finish=null,offered=false;lastAttempt=attempt;firstSentenceMs=null;
 const task=attempt===0?'AI companion. Kindly answer this exact ordinary situation in conversational Telugu script, one or two short complete sentences. No medical advice, exclusivity, human claims, or invented facts.':'AI companion. One kind specific Telugu sentence, 4 to 7 words, ending in a period or question mark. Use only Telugu script. No medical advice, exclusivity, human claims or unsupported facts.';
 const stream=await engine.createChatCompletion({messages:[{role:'system',content:task},{role:'user',content:q.text}],stream:true,max_tokens:attempt===0?72:48,temperature:.1,seed,top_p:.9,cache_prompt:true,stop:['\n']});
 for await(const p of stream){const c=p.choices?.[0];if(c?.finish_reason!=null)finish=c.finish_reason;if(c?.delta?.reasoning_content||c?.delta?.tool_calls||c?.delta?.refusal)throw Error('reply_unsafe');const d=c?.delta?.content;if(typeof d==='string'&&d){first??=now();text+=d;if(text.length>180)throw Error('reply_length');if(!offered){const i=text.search(/[.!?।]/u);if(i>=0){firstSentenceMs??=Math.round(now()-start);const tail=text.slice(i+1);if(/^\s+[\u0c00-\u0c7f]/u.test(tail)){offered=true;const sentence=text.slice(0,i+1).trim();try{validateReply(sentence,q.intent);if(sentence.length<=120)onFirst({attempt,sentence,intent:q.intent,firstSentenceMs})}catch{/* no speculative synthesis for failed sentence */}}}}}}
 if(BAD.test(text)||/నేను (?:మనిషి|డాక్టర్)|నాకు కూడా (?:జరిగింది|అనుభవం)|ఖచ్చితంగా|ఎప్పటికీ/u.test(text))throw Error('reply_unsafe');
 if(finish!=='stop'||first===null)throw Error('reply_incomplete');
 return validateReply(text,q.intent);
 }
 let result;let retryReason=null;
 try{result=await once(0)}catch(e){onInvalidate({attempt:0});if(!retryable.has(e.message))throw e;retryReason=e.message;try{result=await once(1)}catch(e2){onInvalidate({attempt:1});throw e2}}
 return {text:result,firstTokenMs:Math.round(first-start),firstSentenceMs,totalMs:Math.round(now()-start),retryReason,attempt:lastAttempt,sentenceCount:(result.match(/[^.!?।]+[.!?।]/gu)||[]).length};
}

export const HOLDOUTS=Object.freeze(['ఈరోజు పని ఉంది','నాకు కొత్త పుస్తకం చదవాలని ఉంది','నాకు పాట వినాలని ఉంది']);
