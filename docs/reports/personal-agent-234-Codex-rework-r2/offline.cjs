const fs = require('node:fs'), net = require('node:net')
for (const api of [fs, fs.promises]) for (const name of ['readFileSync','readFile','stat','statSync','open','openSync']) {
  const orig = api[name]
  if(orig) api[name] = function(path,...args) {
    if (/(^|[\\/])\.env($|\.)/.test(String(path))) {
      const err = Object.assign(new Error('env disabled'),{code:'ENOENT'})
      if(typeof args.at(-1)==='function') return args.at(-1)(err)
      if(api===fs.promises) return Promise.reject(err)
      throw err
    }
    return orig.call(this,path,...args)
  }
}
const connect = net.Socket.prototype.connect
net.Socket.prototype.connect = function(...args) {
  const opt = Array.isArray(args[0]) ? args[0][0] : args[0]
  if(process.env.COACH_WALK && opt.port && ![5510,5511,5512].includes(Number(opt.port))) throw Error('blocked port')
  const host = typeof opt==='object' ? opt.host : args[1]
  if(typeof host==='string' && !['127.0.0.1','::1','localhost'].includes(host)) throw Error('offline')
  return connect.apply(this,args)
}
require('node:module').syncBuiltinESMExports()

