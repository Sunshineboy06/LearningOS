import type { TranscribeOptions } from '../types';

export const RATE = 16000;
const LIMIT = 7200;
export function checkDuration(seconds:number) {
  if (seconds>LIMIT) throw new Error('录音超过 2 小时，请先分割录音再转写。');
  if (!Number.isFinite(seconds) || seconds<=0) throw new Error('无法读取录音时长。');
}

export type AudioSource = {seconds:number; read:(start:number,end:number)=>Promise<Float32Array>};

// PCM is read in bounded windows, so even a two-hour WAV needs only one segment in memory.
export async function wavSource(blob:Blob):Promise<AudioSource|undefined> {
  const bytes=new DataView(await blob.slice(0,65536).arrayBuffer());
  const tag=(i:number)=>String.fromCharCode(...[0,1,2,3].map(j=>bytes.getUint8(i+j)));
  if (bytes.byteLength<44 || tag(0)!=='RIFF' || tag(8)!=='WAVE') return;
  let rate=0,channels=0,bits=0,format=0;
  for (let i=12;i+8<=bytes.byteLength;) {
    const n=bytes.getUint32(i+4,true);
    if (tag(i)==='fmt ' && n>=16 && i+24<=bytes.byteLength) {
      format=bytes.getUint16(i+8,true);
      channels=bytes.getUint16(i+10,true);
      rate=bytes.getUint32(i+12,true);
      bits=bytes.getUint16(i+22,true);
    }
    if (tag(i)==='data' && channels && rate) {
      const offset=i+8;
      if (!(format===1 && bits===16) && !(format===3 && bits===32)) return;
      const stride=channels*bits/8;
      const seconds=n/(stride*rate);
      checkDuration(seconds);
      if (n>blob.size-offset || n%stride) throw new Error('录音文件不完整。');
      return {seconds,async read(start,end) {
        const data=await blob.slice(offset+start*rate*stride,offset+Math.round(end*rate)*stride).arrayBuffer();
        const pcm=format===1?new Int16Array(data):new Float32Array(data);
        const result=new Float32Array(Math.round((end-start)*RATE));
        const ratio=rate/RATE;
        for (let j=0;j<result.length;j++) {
          const first=Math.floor(j*ratio);
          const last=Math.min(pcm.length/channels,Math.max(first+1,Math.floor((j+1)*ratio)));
          let value=0;
          for (let k=first*channels;k<last*channels;k++) value+=pcm[k];
          if (last>first) result[j]=value/((last-first)*channels*(format===1?32768:1));
        }
        return result;
      }};
    }
    i+=8+n+(n%2);
  }
}

export async function nativeDecode(blob:Blob):Promise<Float32Array[]> {
  const ctx=new OfflineAudioContext(1,1,RATE);
  const audio=await ctx.decodeAudioData(await blob.arrayBuffer());
  checkDuration(audio.duration);
  return Array.from({length:audio.numberOfChannels},(_,i)=>audio.getChannelData(i));
}

export function decodedSource(channels:Float32Array[]):AudioSource {
  const seconds=channels[0].length/RATE;
  checkDuration(seconds);
  return {seconds, async read(start,end) {
    const data=channels[0].slice(start*RATE,Math.round(end*RATE));
    if (channels.length>1) {
      for (let i=0;i<data.length;i++) {
        for (let j=1;j<channels.length;j++) data[i]+=channels[j][start*RATE+i];
        data[i]/=channels.length;
      }
    }
    return data;
  }};
}

// Ignore punctuation, case and whitespace when matching the short overlap at a seam.
function trimOverlap(last:string,current:string) {
  const chars=(text:string)=>Array.from(text.matchAll(/[\p{L}\p{N}]/gu));
  const a=chars(last).slice(-48).map(m=>m[0]).join('').toLowerCase();
  const b=chars(current).slice(0,48);
  for (let n=Math.min(a.length,b.length);n>=2;n--) {
    const prefix=b.slice(0,n).map(m=>m[0]).join('').toLowerCase();
    if (a.endsWith(prefix) && (n>=4 || /[\u3400-\u9fff]/.test(prefix))) {
      return current.slice(b[n-1].index!+b[n-1][0].length).replace(/^[\s\p{P}]+/u,'');
    }
  }
  return current;
}

type Recognize=(samples:Float32Array,opts:{language?:string;task:'transcribe'},previous:string)=>Promise<string>;
export async function transcribe(source:AudioSource,language:TranscribeOptions['language']='zh',
    recognize:Recognize,report:(done:number,total:number)=>void) {
  const lines:string[]=[];
  let last='';
  report(0,source.seconds);
  for (let start=0;start<source.seconds;start+=28) {
    const end=Math.min(source.seconds,start+30);
    const audio=await source.read(start,end);
    const text=audio.some(x=>Math.abs(x)>0.0001) ?
      (await recognize(audio,{task:'transcribe',...(language==='auto'?{}:{language})},last)).replace(/\s+/g,' ').trim() : '';
    const part=trimOverlap(last,text);
    if (part) {
      const time=[Math.floor(start/60),start%60].map(v=>String(v).padStart(2,'0')).join(':');
      lines.push(`[${time}] ${part}`);
    }
    last=text;
    report(end,source.seconds);
    if (end===source.seconds) break;
  }
  if (!lines.length) throw new Error('没有识别到可转写的语音。');
  return lines.join('\n');
}
