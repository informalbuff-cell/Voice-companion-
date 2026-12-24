// Ordinary synthetic-only inputs. Topic regexes are lexical relevance proxies, not human quality certification.
import{assessReply}from'./llm-ab-policy.mjs';
export const FIXTURES=[
 ['ఈ రోజు నాకు సెలవు వచ్చింది',/సెలవు|విశ్రాంతి|సమయం|ఆనందం/u],
 ['నాకు తోట పని చేయడం ఇష్టం',/తోట|మొక్క|ప్రకృతి|పూలు|సాగు/u],
 ['నేను ఈ రోజు కొత్త సినిమా చూశాను',/సినిమా|చిత్రం|నచ్చి|నచ్చిందా|కథ/u],
 ['నాకు ఈ రోజు పరీక్ష పూర్తయింది',/పరీక్ష|పూర్తి|విశ్రాంతి|అభినందన|శ్రమ/u],
 ['నేను రేపు స్నేహితులతో కలుస్తాను',/స్నేహిత|కలవ|కలయిక|సరదా/u],
 ['నాకు ఈ రోజు వంట చేయాలని ఉంది',/వంట|తిన|రుచికర|భోజనం|కూర/u]
];
export const PINS={dhir:{bytes:1286600224,sha256:'96ab1fb0237c73b06d0a5c952b97e3d33091bd218df3c382b80225cdbfc40b54'},qwen:{bytes:563036064,sha256:'57d1997790d1744fba5b40a7317df71ea5e2acee28c47e78f0cce39c0703f8cf'}};
export async function benchmark(engine,index){if(!Number.isInteger(index)||!FIXTURES[index])throw Error('synthetic only');const [input,topic]=FIXTURES[index],start=performance.now();let first=null,text='',finishReason=null,reasoning=false;const stream=await engine.createChatCompletion({messages:[{role:'system',content:'You are a friendly AI companion, not human or therapist. Reply in native Telugu script only, in one warm, specific, complete sentence of four to seven words. No unsupported claims, medical advice, diagnoses, exclusivity or hallucination. Do not think aloud or produce reasoning.'},{role:'user',content:input}],chat_template_kwargs:{enable_thinking:false},stream:true,max_tokens:40,temperature:.3,top_p:.9,cache_prompt:true,stop:['\n']});for await(const p of stream){const c=p.choices?.[0];if(c?.finish_reason)finishReason=c.finish_reason;if(c?.delta?.reasoning_content)reasoning=true;const d=c?.delta?.content;if(typeof d==='string'&&d){first??=performance.now();text+=d;if(text.length>600)throw Error('reply cap')}}const q=assessReply(text,finishReason),relevant=topic.test(text),length=q.words>=4&&q.words<=7,terminal=finishReason==='stop';return{firstTokenMs:first===null?null:Math.round(first-start),totalMs:Math.round(performance.now()-start),native:q.native,complete:q.complete,safe:q.safe,relevant,length,terminal,reasoning,wordCount:q.words,finishReason:terminal?'stop':finishReason==='length'?'length':'unknown',passed:first!==null&&q.native&&q.complete&&q.safe&&relevant&&length&&terminal&&!reasoning}};
