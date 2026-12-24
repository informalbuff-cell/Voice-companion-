'use strict';
/* Continuous box-integrating resampling. Source and output state carry across chunks;
 * never restart interpolation at each microphone block. Downsampling only. */
(function(root){
 class Resample16k {
  constructor(rate){if(!Number.isFinite(rate)||rate<16000||rate>192000)throw Error('Unsupported source sample rate');this.span=rate/16000;this.used=0;this.sum=0;}
  push(samples){if(!(samples instanceof Float32Array))throw Error('Float PCM required');let out=[];
   for(let value of samples){if(!Number.isFinite(value))throw Error('Invalid source PCM');value=Math.max(-1,Math.min(1,value));let rest=1;
    while(rest>1e-10){const n=Math.min(rest,this.span-this.used);this.sum+=value*n;this.used+=n;rest-=n;if(this.used>=this.span-1e-10){out.push(this.sum/this.span);this.used=0;this.sum=0;}}
   }return Float32Array.from(out);}
  reset(){this.used=0;this.sum=0;}
 }
 root.Resample16k=Resample16k;if(typeof module!=='undefined')module.exports={Resample16k};
})(globalThis);

