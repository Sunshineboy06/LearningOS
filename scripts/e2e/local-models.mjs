// Explicit opt-in only. Runs a minimal application on an ephemeral loopback port, never App.svelte.
import { execFileSync,spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { build } from 'vite';
import { mkdtempSync, writeFileSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { launch, until } from './full-browser.mjs';
import { startService } from '../../server/index.mjs';

const pack = process.argv[2];
// --quality seeds a course and runs just the 10-minute case. --sample limits audio to one window.
const quality=process.argv.includes('--quality');
const durations=process.argv.includes('--sample') ? [0.5] : quality || pack==='asr-small' ? [10] : [10,45];
if (!['embedding','asr-base','asr-small'].includes(pack) || process.argv[3]!=='--install') {
  throw Error('请明确指定 embedding、asr-base 或 asr-small 并提供 --install 以下载到临时目录');
}
const dir=mkdtempSync(join(tmpdir(),'lo-v3-bench-'));
const app=join(dir,'app'),data=join(dir,'data');
const errors=[];
let server,browser,p;
try {
  const entry=join(dir,'entry.js');
  const lib=resolve('src/lib').replaceAll('\\','/');
  writeFileSync(entry,`import * as local from '${lib}/local-ai.ts';
import {db} from '${lib}/db.ts';
import {globalSearch} from '${lib}/search.ts';
import {retrieveCompanionEvidence} from '${lib}/evidence.ts';
Object.assign(window,{local,db,globalSearch,retrieveCompanionEvidence});`);
  await build({configFile:false,publicDir:false,logLevel:'error',build:{outDir:app,
    rollupOptions:{input:entry,output:{entryFileNames:'entry.js'}}}});
  cpSync('dist/ort',join(app,'ort'),{recursive:true});
  writeFileSync(join(app,'index.html'),'<head></head><body><script type="module" src="/entry.js"></script>');
  server=await startService({data,app,port:0,gatewayPort:0});
  const origin='http://127.0.0.1:'+server.port;
  console.log('隔离环境',origin,dir);
  browser=await launch(process.env.LO_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',join(dir,'profile'));
  p=await browser.page(await browser.context(),{appOrigin:origin},errors);
  await p.send('Network.setBlockedURLs',{urls:['*/gw/*','https://*']});
  await p.navigate(origin+'/');
  await until(()=>p.js('!!window.local'),'加载测试模块',10000);
  await p.eval(pack=>{
    let events=0;
    local.installLocalModel(pack,{onProgress:()=>events++})
      .then(status=>window.install={status,events})
      .catch(e=>window.install={error:String(e)});
  },pack);
  const install=await until(()=>p.js('window.install'),'本地安装完成',1800000);
  console.log('安装',install);
  if (install.status?.state!=='installed' || !install.events) throw Error('测试包安装失败');
  console.log(await p.js('local.listLocalModels()'));
  if (pack==='asr-base' || pack==='asr-small') {
    execFileSync('powershell.exe',['-NoProfile','-Command',`
      Add-Type -AssemblyName System.Speech
      $s=New-Object System.Speech.Synthesis.SpeechSynthesizer
      $s.SelectVoice('Microsoft Huihui Desktop')
      $f=New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000,16,1)
      $s.SetOutputToWaveFile('${join(app,'sample.wav')}',$f)
      $s.Speak('同学们，今天我们学习函数的变化率。请在纸上画出曲线，观察切线的方向。先把自变量的增量记为一个很小的数，再计算对应的函数值之差。我们把这个比值的极限叫做导数。课后请大家用这个方法推导平方函数的求导公式。')
      $s.Dispose()
    `],{windowsHide:true});
    if (quality) await p.eval(async()=>{
      await db.spaces.put({id:'example',name:'高等数学',status:'active'});
      await db.lessons.put({id:'previous',spaceId:'example',title:'极限',articleIds:[],status:'organized',
        notesMarkdown:'## 函数的极限\n**自变量**的增量与函数增量的**比值**。',updatedAt:1});
      for (const [id,name] of ['函数','导数','变化率','自变量','增量','求导公式'].entries()) {
        await db.knowledgePoints.put({id:String(id),name,spaceId:'example',updatedAt:id+1});
      }
    });
    for (const minutes of durations) {
      await p.eval(async (minutes,quality)=>{
        const sample=new Uint8Array(await (await fetch('/sample.wav')).arrayBuffer());
        const view=new DataView(sample.buffer);
        let at=12;
        while (at<sample.length && view.getUint32(at)!==0x64617461) at+=8+view.getUint32(at+4,true);
        const speech=sample.slice(at+8);
        const data=new Uint8Array(44+minutes*60*32000);
        data.set(sample.slice(0,36));
        const v=new DataView(data.buffer);
        v.setUint32(4,data.length-8,true);
        v.setUint32(16,16,true);
        v.setUint32(36,0x64617461);
        v.setUint32(40,data.length-44,true);
        for(let i=44;i<data.length;i+=speech.length) data.set(speech.subarray(0,data.length-i),i);
        await db.lessons.put({id:'lesson',spaceId:'example',title:quality?'导数与函数的变化率':'测试',articleIds:[],status:'live'});
        await db.objects.put({sha256:'sample',blob:data.buffer,size:data.length,mime:'audio/wav',refCount:1});
        await db.lessonAssets.put({id:'audio'+minutes,spaceId:'example',lessonId:'lesson',kind:'audio',name:'课堂.wav',
          sha256:'sample',mime:'audio/wav',size:data.length,verified:false,processState:'none'});
        window.result=null;
        window.progress=null;
      },minutes,quality);
      const ids=join(dir,'pids');
      const update=async()=>writeFileSync(ids,(await browser.control.send('SystemInfo.getProcessInfo')).processInfo.map(p=>p.id).join(','));
      await update();
      const monitor=spawn('powershell.exe',['-NoProfile','-Command',`
        while ($true) {
          $ids=Get-Content -LiteralPath '${ids}'
          if ($ids) { (Get-Process -Id ([int[]]$ids.Split(',')) -ErrorAction SilentlyContinue | Measure-Object WorkingSet64 -Sum).Sum }
          Start-Sleep -Milliseconds 500
        }`],{windowsHide:true});
      let peak=0, samples=0;
      monitor.stdout.on('data',data=>{ for(const line of data.toString().trim().split(/\s+/)) if (+line>0) {peak=Math.max(peak,+line);samples++;} });
      try {
        await sleep(900);
        await p.eval(minutes=>{
          const start=performance.now();
          local.transcribeLessonAudio('audio'+minutes,{onProgress:value=>window.progress=value})
            .then(a=>window.result={ms:performance.now()-start,lines:a.text.split('\n').length,first:a.text.split('\n')[0],second:a.text.split('\n')[1],last:a.text.split('\n').at(-1)})
            .catch(e=>window.result={error:String(e)});
        },minutes);
        let last=0;
        const deadline=Date.now()+7200000;
        for (;;) {
          if (Date.now()>deadline) throw Error('转写测试超时');
          await sleep(1000);
          await update();
          const {progress,result}=await p.js('({progress:window.progress,result:window.result})');
          if (result) {
            console.log({minutes,result,peak,samples});
            if(result.error) throw Error(result.error);
            break;
          }
          if (progress?.done-last>=120) {last=progress.done; console.log(minutes,progress,peak);}
        }
      } finally { monitor.kill(); }
    }
  }
  if (pack==='embedding') {
    await p.eval(async()=>{
      await local.getSemanticIndexStatus();
      const corpus=[
        'Photosynthesis enables plants to convert sunlight into chemical energy stored in sugars.',
        '当气温跌至冰点以下，水会凝固成冰。',
        'The derivative is the instantaneous rate of change of a function with respect to its input.',
        ...Array.from({length:97},(_,i)=>'Chapter '+(i+1)+'. Students reviewed '+[
          'classical music from the Baroque period','the ancient Silk Road and the history of trade',
          'the structure of a nerve cell','machine learning methods for computer vision',
          'graph algorithms for finding shortest paths','the role of central banks in the economy',
          'lunar exploration and the history of space travel'
        ][i%7]+' during their weekly seminar.')
      ];
      const start=performance.now();
      await db.transaction('rw',db.articles,db.articleSummaries,async()=>{
        for (const [i,text] of corpus.entries()) {
          const id='doc'+i;
          await db.articleSummaries.add({id,title:'资料 '+i,createdAt:i,updatedAt:i});
          await db.articles.add({id,blocks:[{type:'p',text}]});
        }
      });
      window.started=start;
    });
    const state=await until(()=>p.eval(async()=>{
      const state=await local.getSemanticIndexStatus();
      return (state.error || (state.indexed===100 && !state.running)) && {...state,ms:performance.now()-window.started};
    }),'100 段入库',600000);
    console.log('索引',state);
    if (state.error) throw Error(state.error);
    await p.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    for (const query of ['植物怎样利用阳光制造养分','低温下液体水为何变成固体','函数瞬时变化率怎么求']) {
      console.log(query,await p.eval(async query=>{
        const start=performance.now();
        const result=await globalSearch({query,mode:'semantic',types:['article'],topK:3});
        return {engine:result.semanticEngine,ms:performance.now()-start,hits:result.hits.map(h=>[h.id,h.score,h.snippet])};
      },query));
    }
    await p.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    console.log('移除后',await p.eval(async()=>{
      await local.removeLocalModel('embedding');
      return local.getSemanticIndexStatus();
    }));
  }
} finally {
  if (errors.length) console.log('浏览器错误',errors);
  p?.close();
  await browser?.shutdown();
  await server?.close();
  rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:250});
}
