import {spawn} from 'node:child_process'
import {mkdtempSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createServer} from 'vite'
import {setTimeout as wait} from 'node:timers/promises'
import {once} from 'node:events'
import net from 'node:net'
process.env.COACH_WALK='1'
const dir=import.meta.dirname
for (const port of [5510,5511,5512]) {
 const s=net.createServer().listen(port,'127.0.0.1')
 await once(s,'listening')
 s.close()
}
const tmp=mkdtempSync(join(tmpdir(),'coach-r2-'))
Object.assign(process.env,{LO_FAKE_AI_LOG:join(dir,'requests.jsonl'),LO_FAKE_AI_PORT:'5511',LO_CDP_PORT:'5512',LO_BASE_URL:'http://127.0.0.1:5510/'})
process.env.LO_GATEWAY_PORT='5519'
process.env.LO_DATA_PORT='5518'
const block={name:'offline-coach',enforce:'pre',configureServer(server){
 server.middlewares.use((req,res,next)=>{
  if (/^\/(gw|api|ai-proxy|local-ai)\//.test(req.url) && req.url!=='/local-ai/5511/v1/chat/completions') {
   res.writeHead(404);res.end('{}');return
  }
  next()
 })
}}
const vite=await createServer({envFile:false,plugins:[block],cacheDir:join(tmp,'vite'),server:{host:'127.0.0.1',port:5510,strictPort:true,hmr:false}})
await vite.listen()
const run=(file,...args)=>spawn(file,args,{windowsHide:true,stdio:'inherit'})
const fake=run(process.execPath,join(dir,'walk/fake-ai.mjs'))
const chrome=run('C:/Program Files/Google/Chrome/Application/chrome.exe','--headless=new','--disable-background-networking','--disable-sync','--no-first-run','--no-default-browser-check','--disable-component-update','--disable-quic','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--remote-debugging-port=5512','--user-data-dir='+join(tmp,'chrome'),'about:blank')
try {
 await wait(2500)
 if (fake.exitCode!==null||chrome.exitCode!==null) throw Error('local startup failed')
 const walk=run(process.execPath,join(dir,'walk/walk-coach.mjs'))
 const [code]=await once(walk,'exit')
 const results=JSON.parse(readFileSync(join(dir,'results-walk-coach.json')))
 if(code||results.length!==10||results.some(r=>!r.pass)) process.exitCode=1
} finally {
 chrome.kill()
 fake.kill()
 await vite.close()
}


