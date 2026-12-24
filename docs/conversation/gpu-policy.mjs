// Capability and evidence gate only. Never assume GPU from navigator.gpu.
export const GPU_LAYERS=4;
export function deadline(promise,ms,late=()=>{}){return new Promise((resolve,reject)=>{let finished=false;const timer=globalThis.setTimeout(()=>{finished=true;reject(Error('gpu_probe_timeout'))},ms);Promise.resolve(promise).then(value=>{if(finished){try{late(value)}catch{}return}finished=true;globalThis.clearTimeout(timer);resolve(value)},error=>{if(finished)return;finished=true;globalThis.clearTimeout(timer);reject(error)})})}
export async function probeGpu(gpu=globalThis.navigator?.gpu,{timeoutMs=5000,usage=globalThis.GPUBufferUsage}={}){
 if(!gpu?.requestAdapter)return{ok:false,code:'gpu_api_unavailable'};
 let adapter,device,buffer,active=true,lost=false;
 try{adapter=await deadline(gpu.requestAdapter({powerPreference:'high-performance'}),timeoutMs);if(!adapter)return{ok:false,code:'gpu_adapter_unavailable'};
 const fallback=typeof adapter.info?.isFallbackAdapter==='boolean'?adapter.info.isFallbackAdapter:typeof adapter.isFallbackAdapter==='boolean'?adapter.isFallbackAdapter:null;
 if(fallback!==false)return{ok:false,code:fallback?'gpu_software_adapter':'gpu_adapter_unverified'};
 if(!adapter.features?.has('shader-f16'))return{ok:false,code:'gpu_f16_unavailable'};
 if(!(adapter.limits?.maxBufferSize>=268435456&&adapter.limits?.maxStorageBufferBindingSize>=134217728))return{ok:false,code:'gpu_limits_below_test_screen'};
 if(!usage||!Number.isInteger(usage.STORAGE)||!Number.isInteger(usage.COPY_DST))return{ok:false,code:'gpu_buffer_api_unavailable'};
 device=await deadline(adapter.requestDevice({requiredFeatures:['shader-f16']}),timeoutMs,d=>d?.destroy());if(!device||!device.lost?.then)return{ok:false,code:'gpu_device_unverified'};
 device.lost.then(()=>{if(active)lost=true},()=>{if(active)lost=true});
 buffer=device.createBuffer({size:16,usage:usage.STORAGE|usage.COPY_DST});device.queue.writeBuffer(buffer,0,new Uint32Array([1,2,3,4]));await deadline(device.queue.onSubmittedWorkDone(),timeoutMs);
 if(lost)return{ok:false,code:'gpu_device_lost'};
 return{ok:true,code:'gpu_capability_pass',f16:true,nonFallback:true};
 }catch(e){return{ok:false,code:e?.message==='gpu_probe_timeout'?'gpu_probe_timeout':'gpu_device_unavailable'}}finally{active=false;try{buffer?.destroy()}catch{}try{device?.destroy()}catch{}}
}
export class GpuEvidence {
 constructor(){this.webgpu=false;this.offloaded=null;this.total=null;this.fault=null;this.loading=true}
 observe(...values){for(const value of values){if(typeof value!=='string')continue;for(const line of value.split('\n')){if(/ggml_webgpu:\s+adapter_info:/i.test(line))this.webgpu=true;if(/ggml_webgpu:\s+Device lost!/i.test(line))this.fault='gpu_device_lost';if(/ggml_webgpu:\s+Failed to get a device/i.test(line)||/WebGPU not available on this browser/i.test(line))this.fault='gpu_device_unavailable';if(this.loading){const m=line.match(/(?:^|:\s+)offloaded\s+(\d+)\/(\d+)\s+layers to GPU\s*$/i);if(m){this.offloaded=Number(m[1]);this.total=Number(m[2])}}}}}
 finish(){this.loading=false;if(this.fault)throw Error(this.fault);if(!this.webgpu||this.offloaded!==GPU_LAYERS||!Number.isInteger(this.total)||this.total<GPU_LAYERS||this.total>128)throw Error('gpu_offload_unverified');return{offloadedLayers:this.offloaded,totalLayers:this.total}}
}
