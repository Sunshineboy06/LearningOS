// Worker only. The compact character pairs were generated offline with Windows
// SimplifiedChinese mapping (zh-CN), excluding unknown characters and ambiguous 著.
import pairs from './zh-pairs.txt?raw';

const simplified = new Map(pairs.match(/../gu)!.map(pair=>[pair[0],pair[1]]));
const marks: Record<string,string> = {',':'，','?':'？','!':'！',':':'：',';':'；'};
const han = /\p{Script=Han}/u;

export function chineseText(text:string) {
  return text.replace(/\p{Script=Han}/gu,c=>simplified.get(c) ?? c)
    .replace(/[,?!:;]+/g,(run:string,i:number,s:string)=>{
      const before = s.slice(0,i).trimEnd();
      const left = before.at(-1) ?? '';
      const right = s.slice(i+run.length).trimStart()[0] ?? '';
      // Do not change the internals of decimal groups, clock times or ratios.
      if (/\d/.test(left) && /\d/.test(right) && /^[,:]$/.test(run)) return run;
      if (/[A-Za-z]/.test(left) && /^[?!]+$/.test(run)) return run;
      const afterNumber = /\p{Script=Han}[\s\d.,:%°）)]+$/u.test(before);
      if (!han.test(left) && !han.test(right) && !afterNumber) return run;
      return Array.from(run,c=>marks[c]).join('');
    });
}

export const instruction = '以下是普通话课堂录音的简体中文转写。';
export const MAX_PREFIX = 110;
type Encode = (text:string)=>number[];

export function promptFor(encode:Encode, terms:string[], previous:string, chinese:boolean) {
  const head = chinese ? instruction : '';
  const tail = Array.from(previous).slice(-32);
  while (tail.length && encode(tail.join('')).length>26) tail.shift();
  const context = tail.join('');
  let body = '';
  const seen = new Set<string>();
  function compose(list:string) {
    return ' '+head+(list ? list+'。' : '')+context;
  }
  if (chinese) for (const raw of terms) {
    const term = chineseText(raw);
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const proposed = body ? body+'、'+term : term;
    if (encode(compose(proposed)).length+5<=MAX_PREFIX) body=proposed;
  }
  const prompt = compose(body);
  return {prompt,context,body,ids:prompt.trim() ? encode(prompt) : []};
}

const normalized = (text:string)=>text.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');

// Compare complete passages, not individual terms: a lecture is supposed to contain
// its own vocabulary. Allow a few transcription errors in a copied prompt.
function nearCopy(a:string,b:string) {
  if (b.length<8) return false;
  if (a.length>=2*b.length && a.split(b).join('').length<=a.length*0.1) return true;
  if (Math.abs(a.length-b.length)>b.length*0.18) return false;
  const row = Array.from({length:b.length+1},(_,i)=>i);
  for (let i=1;i<=a.length;i++) {
    let prev=row[0];
    row[0]=i;
    for (let j=1;j<=b.length;j++) {
      const old=row[j];
      row[j]=Math.min(row[j]+1,row[j-1]+1,prev+Number(a[i-1]!==b[j-1]));
      prev=old;
    }
  }
  return row[b.length]<=b.length*0.18;
}

export function promptEcho(text:string, hint:ReturnType<typeof promptFor>) {
  const value = normalized(text);
  const phrases = [hint.prompt,hint.body,hint.context,hint.body+hint.context];
  if (hint.prompt.includes(instruction)) phrases.push(instruction,instruction+hint.body);
  return phrases.some(part=>nearCopy(value,normalized(part)));
}
