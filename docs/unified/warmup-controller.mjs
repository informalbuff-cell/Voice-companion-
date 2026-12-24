// Explicit fixed synthetic warmup lifecycle. No automatic inference or user content.
export function validWarmMetrics(r,{book=false}={}){return !!r&&r.nativeComplete===true&&(!book||r.specificCue===true)&&!Object.hasOwn(r,'text')&&[r.firstTokenMs,r.firstSentenceMs,r.llmTotalMs].every(v=>Number.isFinite(v)&&v>=0)&&r.firstTokenMs<=r.firstSentenceMs&&r.firstSentenceMs<=r.llmTotalMs&&Number.isInteger(r.sentences)&&r.sentences>=1&&r.sentences<=2}
export class ExplicitWarmup{
 constructor({eligible,client,onState=()=>{},onFault=()=>{}}){Object.assign(this,{eligible,client,onState,onFault});this.gen=0;this.busy=false;this.ready=false}
 reset(){this.gen++;this.busy=false;this.ready=false;this.onState({code:'idle',busy:false,ready:false})}
 async prepare(){return this.run(false)}
 async test(){return this.run(true)}
 async run(book){if(this.busy||!this.eligible()||(book&&!this.ready))return false;const generation=++this.gen;this.busy=true;this.ready=false;this.onState({code:book?'testing':'warming',busy:true,ready:false});try{const r=await(book?this.client.warmBook():this.client.warmup());if(generation!==this.gen)return false;if(!this.eligible()||!validWarmMetrics(r,{book}))throw Error('warmup_metrics_rejected');this.busy=false;this.ready=!book;this.onState({code:book?'complete':'prepared',busy:false,ready:this.ready,metrics:{firstTokenMs:r.firstTokenMs,firstSentenceMs:r.firstSentenceMs,llmTotalMs:r.llmTotalMs}});return true}catch{if(generation===this.gen){this.busy=false;this.ready=false;this.onFault();this.onState({code:'failed',busy:false,ready:false})}return false}}
}
