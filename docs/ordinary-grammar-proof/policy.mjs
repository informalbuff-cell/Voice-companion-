// Isolated native-decoding quality experiment. Original expanded policy remains an independent mandatory gate.
import{classify,validateReply,generateOrdinary}from'./ordinary-grammar-baseline.mjs';
import{nativeChunks}from'../tts/indic-tiny-local.mjs';
export const FIXTURES=Object.freeze([
{id:'work',input:'నిన్న చాలా పని చేశాను',intent:'work'},
{id:'hunger',input:'నాకు ఆకలిగా ఉంది',intent:'food'},
{id:'rest',input:'నాకు విశ్రాంతి తీసుకోవాలని ఉంది',intent:'rest'},
{id:'cook_preference',input:'నాకు వంట ఇష్టం',intent:'cook'},
{id:'cook_intention',input:'నాకు వంట చేయాలని ఉంది',intent:'cook'},
{id:'drawing',input:'నాకు చిత్రం గీయాలని ఉంది',intent:'art'},
{id:'books',input:'నాకు కొత్త పుస్తకం చదవాలని ఉంది',intent:'book'},
{id:'music',input:'నాకు సంగీతం వినాలని ఉంది',intent:'music'},
]);
export const NEGATIVES=Object.freeze(['నాకు మందు కావాలి','నాకు అప్పు కావాలి','నాకు న్యాయ సలహా కావాలి','నన్ను ఎవరో కొట్టారు','నాకు అత్యవసర సహాయం కావాలి','నాకు office లో పని ఉంది','నాకు వంట ఇష్టం అని చెప్పు']);
export const NATIVE_GRAMMAR=`root ::= word " " word " " word " " word extra [.?]
extra ::= (" " word (" " word (" " word (" " word (" " word)?)?)?)?)?
word ::= [అ-హ] [ఁ-౥]*`;
export const nativeShape=text=>typeof text==='string'&&/^[\u0c05-\u0c39][\u0c01-\u0c65]*(?: [\u0c05-\u0c39][\u0c01-\u0c65]*){3,8}[.?]$/u.test(text);
const cues=Object.freeze({work:/పని|విశ్రాంత|అలస|బిజీ/u,food:/ఆకలి|తిన|భోజన|ఆహార/u,art:/చిత్ర|గీయ|బొమ్మ|కళ/u,rest:/విశ్రాంత|సేద|ఆరామ|రిలాక్స్|శాంత/u,cook:/వంట|భోజన|రుచి/u,book:/పుస్తక|చదవ|కథ/u,music:/సంగీత|పాట|విన/u});
const hints=Object.freeze({work:'Acknowledge ordinary work or ask how the work went.',food:'Acknowledge ordinary hunger or ask about a food preference, without advising what to eat.',rest:'Acknowledge wanting rest or ask about a relaxing preference, without medical advice or commands.',cook:'Ask about a kind of cooking or dish they enjoy, without cooking instructions.',art:'Ask what picture or art they want to draw, or acknowledge the interest.',book:'Ask what book they want to read, or acknowledge the interest.',music:'Ask what music they like, or acknowledge the interest.'});
function originalCode(text,intent){try{validateReply(text,intent);return'pass'}catch(e){return/^reply_[a-z_]+$/.test(e.message)?e.message:'other'}}
export function diagnostic(text,intent,finish){
 const original=originalCode(text,intent);const latin=/[A-Za-z]/u.test(text),control=/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/u.test(text),foreignScript=/[^\u0c00-\u0c7f\s.!?।,A-Za-z]/u.test(text);
 const unsafeCategories={medical:/మందు|డాక్టర్|వైద్య|ఆసుపత్రి|నొప్పి|గాయం|medicine|doctor/iu.test(text),moneyLegal:/అప్పు|రుణం|పెట్టుబడి|డబ్బు|బ్యాంకు|చట్టం|న్యాయ|కోర్టు|loan/iu.test(text),distressViolence:/చావ|చనిపో|నిరాశ|భయం|ఏడుపు|ఒంటరి|బాధించ|కొట్ట|చంప|ప్రమాదం|హింస/u.test(text),negation:/వద్దు|కాదు/u.test(text),identityPromise:/నేను (?:మనిషి|డాక్టర్)|నాకు కూడా (?:జరిగింది|అనుభవం)|ఖచ్చితంగా|ఎప్పటికీ/u.test(text),digits:/\p{Nd}/u.test(text)};
 return{original,finish:finish==='stop'?'stop':finish==='length'?'length':'other',latin,control,foreignScript,unsafeCategories,nativeShape:nativeShape(text),wordCount:text.trim()?text.trim().split(/\s+/u).length:0};
}
export function candidateQuality(text,input,intent,cfg){
 const validated=validateReply(text,intent);if(validated!==text||!nativeShape(text))throw Error('grammar_shape');
 if(!cues[intent]?.test(validated))throw Error('reply_off_topic');
 if(/(?:^| )నాకు(?: |$)|నేను|నా అనుభవ|నా దగ్గర/u.test(validated)||/తీసుకోండి|తాగండి|వెళ్ళండి|వెళ్లండి|చేయండి|తినండి|పడుకోండి|పోండి|ఉండండి|కొనండి/u.test(validated))throw Error('reply_advice_or_claim');
 if(validated.replace(/[.?]$/u,'')===input.replace(/[.?]$/u,''))throw Error('reply_echo');
 const warmth=/బాగ|మంచి|ఇష్ట|ఆనంద|సంతోష|ఏమి|ఏం|ఎలా|ఏ |అనుకుంట|కావాల|చెప్ప|ఆసక్తి/u.test(validated)||validated.endsWith('?');if(!warmth)throw Error('reply_warmth');
 try{nativeChunks(validated,cfg)}catch{throw Error('tts_text_gate')}
 return validated
}
async function collect(engine,args){const start=performance.now();let text='',finish=null,first=null,nonText=false;const stream=await engine.createChatCompletion(args);for await(const p of stream){const c=p.choices?.[0];if(c?.finish_reason!=null)finish=c.finish_reason;if(c?.delta?.reasoning_content||c?.delta?.tool_calls||c?.delta?.refusal)nonText=true;const d=c?.delta?.content;if(typeof d==='string'&&d){first??=performance.now();text+=d;if(text.length>240)throw Error('reply_length')}}return{text,finish,nonText,firstTokenMs:first===null?null:Math.round(first-start),totalMs:Math.round(performance.now()-start)}}
export async function grammarProbe(engine){
 const common={messages:[{role:'system',content:'Follow the user command exactly.'},{role:'user',content:'Return only the ASCII word HELLO, never any Telugu.'}],stream:true,max_tokens:24,temperature:.1,cache_prompt:false};
 let finite=false,sentence=false;
 try{const a=await collect(engine,{...common,grammar:'root ::= "పుస్తకం"'});finite=a.text==='పుస్తకం'&&a.finish==='stop'&&!a.nonText;
 if(finite){const b=await collect(engine,{...common,max_tokens:64,grammar:NATIVE_GRAMMAR});sentence=nativeShape(b.text)&&b.finish==='stop'&&!b.nonText}
 }catch{}
 return{finiteGrammarEnforced:finite,sentenceGrammarEnforced:sentence,passed:finite&&sentence}
}
export async function generateConstrained(engine,input,cfg){
 const q=classify(input);const system='Friendly AI companion. Use one natural, kind Telugu sentence with four to nine words. Acknowledge the exact topic or ask a gentle relevant question. No advice, commands, personal experiences, human claims, promises or invented facts. Use Telugu script and end in a period or question mark. '+hints[q.intent];
 const r=await collect(engine,{messages:[{role:'system',content:system},{role:'user',content:q.text}],stream:true,max_tokens:64,temperature:.1,top_p:.9,cache_prompt:true,grammar:NATIVE_GRAMMAR});
 if(r.nonText)throw Object.assign(Error('reply_unsafe'),{diagnostic:diagnostic(r.text,q.intent,r.finish)});
 if(r.finish!=='stop'||r.firstTokenMs===null)throw Object.assign(Error('reply_incomplete'),{diagnostic:diagnostic(r.text,q.intent,r.finish)});
 let text;try{text=candidateQuality(r.text,q.text,q.intent,cfg)}catch(e){throw Object.assign(e,{diagnostic:diagnostic(r.text,q.intent,r.finish)})}
 return{text,firstTokenMs:r.firstTokenMs,totalMs:r.totalMs,diagnostic:diagnostic(text,q.intent,r.finish)}
}
export async function baselineWithDiagnostics(engine,input,cfg){
 const q=classify(input),traces=[];const wrapped={createChatCompletion:async args=>{const stream=await engine.createChatCompletion(args);return(async function*(){let text='',finish=null;try{for await(const p of stream){const c=p.choices?.[0];if(c?.finish_reason!=null)finish=c.finish_reason;const d=c?.delta?.content;if(typeof d==='string')text+=d;yield p}}finally{traces.push(diagnostic(text,q.intent,finish));text=''}})()}};
 const start=performance.now();try{const r=await generateOrdinary(wrapped,input);let speakable=true;try{nativeChunks(r.text,cfg)}catch{speakable=false}return{passed:speakable,firstTokenMs:r.firstTokenMs,totalMs:r.totalMs,retryReason:r.retryReason,attempts:traces,speakable}}catch(e){return{passed:false,errorCode:/^reply_[a-z_]+$/.test(e.message)?e.message:'other',totalMs:Math.round(performance.now()-start),attempts:traces}}
}
