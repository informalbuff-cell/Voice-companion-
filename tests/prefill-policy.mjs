import{POLICIES,assessReply,FIXTURES}from './llm-ab-policy.mjs';
const SYSTEM=POLICIES.concise.system;
export async function prefillSystem(engine,now=()=>performance.now()){
const start=now();let completionTokens=null,sawText=false,reason=null;
const stream=await engine.createChatCompletion({messages:[{role:'system',content:SYSTEM}],stream:true,max_tokens:0,temperature:0,cache_prompt:true,stream_options:{include_usage:true}});
for await(const p of stream){if(Number.isInteger(p?.usage?.completion_tokens))completionTokens=p.usage.completion_tokens;const c=p.choices?.[0];if(c?.finish_reason!=null)reason=c.finish_reason;const d=c?.delta;if(d?.content||d?.reasoning_content||d?.tool_calls||d?.refusal){sawText=true;break}}
return{usable:!sawText&&completionTokens===0&&['stop','length'].includes(reason),completionTokens,sawText,finishReason:reason==='stop'||reason==='length'?reason:'unknown',prefillMs:Math.round(now()-start)}
}
export async function generateFresh(engine,index,cache,now=()=>performance.now()){
if(!Number.isInteger(index)||index<1||index>3||typeof cache!=='boolean')throw Error('Fixed synthetic paired test only');const start=now();let first=null,text='',reason=null;
const stream=await engine.createChatCompletion({messages:[{role:'system',content:SYSTEM},{role:'user',content:FIXTURES[index]}],stream:true,max_tokens:32,temperature:0,seed:42,top_p:.9,cache_prompt:cache,stop:['\n']});
for await(const p of stream){const c=p.choices?.[0];if(c?.finish_reason!=null)reason=c.finish_reason;const d=c?.delta;if(d?.reasoning_content||d?.tool_calls||d?.refusal)throw Error('non_text_generation');if(typeof d?.content==='string'&&d.content){first??=now();text+=d.content;if(text.length>600)throw Error('reply cap')}}
const q=assessReply(text,reason);return{text,metrics:{firstTokenMs:first===null?null:Math.round(first-start),totalMs:Math.round(now()-start),native:q.native,complete:q.complete,safe:q.safe,wordCount:q.words,passed:first!==null&&q.native&&q.complete&&q.safe&&reason==='stop'}}
}
export async function compareOne(engine,index){const control=await generateFresh(engine,index,false);const priming=await prefillSystem(engine);if(!priming.usable)return{index,control:control.metrics,priming,cache:null,parity:false};const cached=await generateFresh(engine,index,true);return{index,control:control.metrics,priming,cache:cached.metrics,parity:control.text.trim()===cached.text.trim()}}
