import { createServer } from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

async function listen(server) {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return server.address().port;
}
export async function freePort() {
  const temp = createServer();
  const port = await listen(temp);
  await new Promise(resolve => temp.close(resolve));
  return port;
}
export async function fixture({ requireConsent = false, secondary = 0 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'lo-gateway-'));
  const app = path.resolve('dist');
  const requests = [];
  const state = {
    consent:!requireConsent, checked:false, refreshed:0, reject:false, evil:false,
    traeChecked:false, traeRefreshed:0, traeAccess:'test-trae-access', traeRefresh:'test-trae-refresh',
    codeArtsAk:'test-ak', codeArtsSk:'test-sk', codeArtsSts:'test-sts',
    codeArtsRefreshes:0, codeArtsVerifier:'', codeArtsRefresh:'', codeArtsChecked:false, codeArtsNewbie:false, codeArtsRejectAk:''
  };
  const b64url = value => Buffer.from(value).toString('base64url');
  const sha256hex = value => crypto.createHash('sha256').update(value).digest('hex');
  const makeCodeArtsRefreshToken = () => {
    const profile = JSON.stringify({account_id:'test-domain', principal_id:'test-principal', principal_urn:'iam::test-domain:user/CodeArts测试用户'});
    return b64url('{"alg":"none"}') + '.' + b64url(JSON.stringify({user_profile:b64url(profile)})) + '.' + b64url('sig');
  };
  const jsEncode = value => encodeURIComponent(value).replace(/[!'()*]/g, ch => '%' + ch.charCodeAt(0).toString(16).toUpperCase());
  const verifyDpop = (req, fullUrl) => {
    const parts = String(req.headers.dpop || '').split('.');
    if (parts.length !== 3) return false;
    try {
      const header = JSON.parse(Buffer.from(parts[0],'base64url').toString());
      const payload = JSON.parse(Buffer.from(parts[1],'base64url').toString());
      if (header.alg !== 'ES256' || header.typ !== 'dpop+jwt') return false;
      const jwk = header.jwk;
      if (!jwk || jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.x || !jwk.y || jwk.d) return false;
      const key = crypto.createPublicKey({key:jwk, format:'jwk'});
      if (!crypto.verify('sha256', Buffer.from(parts[0] + '.' + parts[1]), {key, dsaEncoding:'ieee-p1363'}, Buffer.from(parts[2],'base64url'))) return false;
      return payload.htm === 'POST' && payload.htu === fullUrl && typeof payload.iat === 'number' &&
        typeof payload.jti === 'string' && /^[0-9a-f]{64}$/.test(payload.jti);
    } catch { return false; }
  };
  const verifyCodeArtsSigned = (req, raw) => {
    const match = /^SDK-HMAC-SHA256 Access=([^,]+), SignedHeaders=([^,]+), Signature=([0-9a-f]+)$/.exec(String(req.headers.authorization || ''));
    if (!match) return false;
    const [, ak, signedNames, signature] = match;
    if (ak !== state.codeArtsAk) return false;
    const names = signedNames.split(';');
    const canonicalHeaders = names.map(name => name + ':' + String(req.headers[name] ?? '').trim() + '\n').join('');
    const queryAt = req.url.indexOf('?');
    const rawPath = queryAt >= 0 ? req.url.slice(0, queryAt) : req.url;
    const rawQuery = queryAt >= 0 ? req.url.slice(queryAt + 1) : '';
    let canonicalUri = rawPath.split('/').map(part => jsEncode(decodeURIComponent(part))).join('/');
    if (!canonicalUri.endsWith('/')) canonicalUri += '/';
    const decodeQuery = value => decodeURIComponent(value.replace(/\+/g, ' '));
    const pairs = rawQuery ? rawQuery.split('&').filter(part => part && !part.includes(';')).map(part => {
      const index = part.indexOf('=');
      const key = index >= 0 ? part.slice(0, index) : part;
      const value = index >= 0 ? part.slice(index + 1) : '';
      return [jsEncode(decodeQuery(key)), jsEncode(decodeQuery(value)), decodeQuery(value)];
    }) : [];
    pairs.sort((a,b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : Buffer.compare(Buffer.from(a[2]), Buffer.from(b[2])));
    const canonicalQuery = pairs.map(pair => pair[0] + '=' + pair[1]).join('&');
    const override = req.headers['x-sdk-content-sha256'];
    let payloadHash = sha256hex(raw);
    if (override) payloadHash = String(override).trim();
    else if (!['PUT','PATCH','POST'].includes(req.method)) payloadHash = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
    const canonical = [req.method, canonicalUri, canonicalQuery, canonicalHeaders, signedNames, payloadHash].join('\n');
    const stringToSign = 'SDK-HMAC-SHA256\n' + String(req.headers['x-sdk-date'] || '').trim() + '\n' + sha256hex(canonical);
    const expected = crypto.createHmac('sha256', state.codeArtsSk).update(stringToSign).digest('hex');
    return expected === signature;
  };
  const vendor = createServer(async (req,res) => {
    const buffers = [];
    for await (const part of req) buffers.push(part);
    const raw = Buffer.concat(buffers);
    const text = raw.toString('utf8');
    const contentType = String(req.headers['content-type'] || '');
    let body;
    let form = null;
    if (text) {
      if (contentType.includes('application/x-www-form-urlencoded')) form = new URLSearchParams(text);
      else body = JSON.parse(text);
    }
    const url = req.url.split('?')[0];
    requests.push({url,target:req.url,method:req.method,headers:req.headers,body,raw});
    res.setHeader('Content-Type','application/json');
    const send = (data, code = 0) => res.end(JSON.stringify({data,code}));
    const json = value => res.end(JSON.stringify(value));
    const requireSigned = () => {
      if (!verifyCodeArtsSigned(req, raw)) { res.statusCode = 401; json({error_code:'APIG.0301',error_msg:'SignatureDoesNotMatch'}); return false; }
      return true;
    };
    const fullUrl = () => 'http://' + req.headers.host + req.url;
    switch (url) {
      case '/v1/chat/completions': return res.end(JSON.stringify({choices:[{message:{content:'key ok'}}]}));
      case '/consent':
        state.consent = true;
        res.setHeader('Content-Type','text/html');
        return res.end('<p>Test authorization</p><script>window.close()</script>');
      case '/v2/plugin/auth/state': return send({state:'test-state',authUrl:state.evil ?
        'https://login.example.invalid/' : 'http://'+req.headers.host+'/consent'});
      case '/v2/plugin/auth/token': return state.consent ? send({accessToken:'test-key',refreshToken:'test-refresh',
        account:{uid:'local-id',nickname:'测试同学'},expiresIn:3600}) : send({},11217);
      case '/v2/plugin/auth/token/refresh':
        state.refreshed++;
        return send({accessToken:'test-new',refreshToken:'test-rotated',expiresIn:3600});
      case '/v3/config': return send({models:[
        {id:'test-chat',displayName:'测试对话',maxOutputTokens:20000,accessToken:'test-key'},
        {id:'completion-x',maxOutputTokens:20000},{id:'short',maxOutputTokens:2048}]});
      case '/v2/billing/meter/get-user-resource':
        return send({ Accounts:[{packages:[{name:'体验',total:100,used:2,remain:state.checked ? 48 : 42,unit:'积分'}]}] });
      case '/v2/billing/meter/checkin-activity-status': return send({active:true,today_checked_in:state.checked,daily_credit:6});
      case '/v2/billing/meter/daily-checkin': state.checked = true; return send({});
      case '/activity/growth/tasks': return send({tasks:[{title:'阅读',task_code:'study',claimable:true}]});
      case '/activity/growth/tasks/study/claim': return send({});
      case '/v2/chat/completions': {
        if (state.reject && req.headers.authorization === 'Bearer test-key') {
          res.statusCode = 401;
          return send({refresh_token:'test-refresh'},401);
        }
        if (body.model === 'quota') { res.statusCode = 402; return send({access_token:'test-key'},402); }
        res.setHeader('Content-Type','text/event-stream');
        const content = JSON.stringify(body.messages).includes('翻译') ? '{"translation":"这是一条网关译文。"}' : 'OK';
        for (const part of [content.slice(0,1),content.slice(1)]) {
          res.write('data: '+JSON.stringify({choices:[{delta:{content:part},finish_reason:null}],access_token:'test-key'})+'\n\n');
        }
        return res.end('data: {"choices":[],"usage":{"prompt_tokens":5,"completion_tokens":3}}\n\n');
      }
      // ----- Trae fake upstream -----
      case '/cloudide/api/v3/trae/GetLoginGuidance':
        return json({Result:{LoginHost:'api.trae.cn'}});
      case '/trae/api/v3/oauth/ExchangeToken': {
        if (body?.DeviceInfo?.DevicePublicKey?.includes('-----BEGIN PUBLIC KEY-----') !== true) {
          res.statusCode = 401; return json({code:20405,message:'device bind required'});
        }
        return json({Result:{Token:state.traeAccess,RefreshToken:state.traeRefresh,
          TokenExpireAt:Date.now()+30*86400000,ClientID:body.ClientID}});
      }
      case '/cloudide/api/v3/trae/oauth/ExchangeToken':
        state.traeRefreshed++;
        state.traeAccess = 'test-trae-access-new';
        state.traeRefresh = 'test-trae-refresh-2';
        return json({Result:{Token:state.traeAccess,RefreshToken:state.traeRefresh,
          TokenExpireAt:Date.now()+30*86400000,ClientID:body.ClientID}});
      case '/cloudide/api/v3/trae/GetUserInfo':
        return json({Result:{UserID:'trae-user-1',ScreenName:'Trae 测试同学'}});
      case '/api/ide/v1/batch_get_detail_param':
        return json({function_configs:[{function:'solo_work_lite',config_info_list:[
          {config_name:'test-chat',usage:'chat_completion',config_switch:true,
            context_window_tokens:{dev:32000},model_detail_list:[{model_name:'test-chat__dev',max_tokens:8192}],
            display_config:JSON.stringify({display_name:'测试对话',model_capability:'chat_model'}),
            extra_config:{native_function_call:true}},
          {config_name:'hidden-model',hidden:true,model_detail_list:[{model_name:'hidden__dev',max_tokens:8192}]},
          {config_name:'completion-x',usage:'completion',model_detail_list:[{model_name:'x__dev',max_tokens:8192}]}
        ]}]});
      case '/api/ide/v1/get_detail_param':
        return json({config_info_list:[]});
      case '/api/agent/v3/llm_utils_chat': {
        if (req.headers.authorization !== 'Cloud-IDE-JWT '+state.traeAccess) {
          res.statusCode = 401;
          return json({code:1001,message:'not able to authenticate'});
        }
        res.setHeader('Content-Type','text/event-stream');
        if (body.model === 'quota-model') {
          return res.end('event: error\ndata: {"code":1005,"message":"plan limit"}\n\n');
        }
        const content = JSON.stringify(body.messages).includes('翻译')
          ? '{"translation":"这是一条 Trae 网关译文。"}' : 'OK';
        res.write('event: output\ndata: '+JSON.stringify({response:content.slice(0,1),reasoning_content:'想'})+'\n\n');
        res.write('event: output\ndata: '+JSON.stringify({response:content.slice(1)})+'\n\n');
        res.write('event: token_usage\ndata: '+JSON.stringify({usage:{prompt_tokens:5,completion_tokens:3,total_tokens:8}})+'\n\n');
        res.write('event: done\ndata: {"finish_reason":"stop"}\n\n');
        return res.end();
      }
      case '/trae/api/v2/pay/ide_user_ent_usage':
        return json({is_credits_billing:true,user_entitlement_pack_list:[{
          entitlement_base_info:{product_type:1,end_time:1893456000,start_time:1760000000,
            quota:{credits_limit:100,solo_agent_parallel_limit:2}},
          expire_time:1893456000,usage:{credits_amount:58},display_desc:'Pro'
        }]});
      case '/trae/api/v1/pay/ide_user_pay_status':
        return json({code:0,detail:{fast_request_per:10},quota:{solo_agent_parallel_limit:2,enable_solo_agent:true}});
      case '/trae/api/v2/ug/checkin_credits/status':
        return json({code:0,enable:true,checked_in:state.traeChecked,did_checked_in:false,credits:6,extra_credits:6});
      case '/trae/api/v2/ug/checkin_credits/claim':
        state.traeChecked = true;
        return json({code:0,message:'ok',credits:6,extra_credits:6});
      // ----- CodeArts fake upstream -----
      case '/v1/oauth2/tokens': {
        if (req.method !== 'POST' || !verifyDpop(req, fullUrl()) || !form) {
          res.statusCode = 400; return json({error_code:'APIGW.0106',error_msg:'InvalidDPoPHeader'});
        }
        if (form.get('client_id') !== 'vscode-codebot') { res.statusCode = 400; return json({error_code:'STS5.1805',error_msg:'invalid client'}); }
        if (form.get('grant_type') === 'authorization_code') {
          if (form.get('code') !== 'test-code' || !String(form.get('redirect_uri') || '').startsWith('http://127.0.0.1:') ||
              !String(form.get('redirect_uri') || '').endsWith('/oauth/callback') || String(form.get('code_verifier') || '').length < 40) {
            res.statusCode = 400; return json({error_code:'STS5.1805',error_msg:'invalid grant'});
          }
          state.codeArtsVerifier = form.get('code_verifier');
          state.codeArtsRefresh = makeCodeArtsRefreshToken();
          return json({credentials:{
            access_key_id: state.codeArtsAk, secret_access_key: state.codeArtsSk, security_token: state.codeArtsSts,
            expiration: new Date(Date.now() + 3600000).toISOString(), refresh_token: state.codeArtsRefresh
          }});
        }
        if (form.get('grant_type') === 'refresh_token') {
          if (form.get('code_verifier') !== state.codeArtsVerifier || form.get('refresh_token') !== state.codeArtsRefresh) {
            res.statusCode = 400; return json({error_code:'STS5.1806',error_msg:'invalid refresh token'});
          }
          state.codeArtsRefreshes++;
          const n = state.codeArtsRefreshes;
          state.codeArtsAk = 'test-ak-' + n;
          state.codeArtsSk = 'test-sk-' + n;
          state.codeArtsSts = 'test-sts-' + n;
          state.codeArtsRejectAk = '';
          state.codeArtsRefresh = makeCodeArtsRefreshToken();
          return json({credentials:{
            access_key_id: state.codeArtsAk, secret_access_key: state.codeArtsSk, security_token: state.codeArtsSts,
            expiration: new Date(Date.now() + 3600000).toISOString(), refresh_token: state.codeArtsRefresh
          }});
        }
        res.statusCode = 400; return json({error_code:'STS5.1805',error_msg:'unsupported grant'});
      }
      case '/v5/caller-identity':
        if (!requireSigned()) return;
        return json({account_id:'test-domain',principal_id:'test-principal',principal_urn:'iam::test-domain:user/CodeArts测试用户'});
      case '/v1/agent-center/agents/useragents':
        if (!requireSigned()) return;
        return json({agents:[]});
      case '/v1/model/builtin':
        if (!requireSigned()) return;
        return json({builtinModels:[
          {enable:true,model_id:'deepseek-v4.1-flash-1017',model_name:'DeepSeek V4.1 Flash',model_desc:'测试模型',context_window:1048576,max_tokens:65536},
          {enable:false,model_id:'disabled-model',model_name:'关闭模型'}
        ]});
      case '/v1/benefit-gateway-config':
        if (!requireSigned()) return;
        return json({enabled:true});
      case '/api/v1/gateway/config':
        if (!requireSigned()) return;
        return json({error_code:'0000',result:{models:[
          {model_id:'test-benefit',model_name:'福利模型',sort:2,context_window:8192,max_tokens:4096}
        ]}});
      case '/snap-manager/v1/statistics/plugin':
        if (!requireSigned()) return;
        return json({metrics:[
          {name:'usageTokenChatMessages',value:0,usage_token_num:3541691,package_token_amount:0,show:true},
          {name:'usageTotalPackageCredit',value:5,package_credit_amount:10917.43,package_credit_remain:5172.57,show:true},
          {name:'usageBasicPackageCredit',value:65,package_credit_amount:493.0,package_credit_remain:172.57,show:true},
          {name:'usageOnDemandPackageCredit',value:0,package_credit_remain:0,show:true},
          {name:'usageBonusPackageCredit',value:0,package_credit_remain:5000.0,show:true}
        ],package:{spec_code:'Trial',package_name_en:'Trial'}});
      case '/snap-manager/v1/chat-session/heartbeat': {
        if (!verifyCodeArtsSigned(req, raw)) { res.statusCode = 401; return json({error:'bad signature'}); }
        return json({status:'ok'});
      }
      case '/api/v2/chat/completions': {
        if (!requireSigned()) return;
        const rejectMatch = /Access=([^,]+)/.exec(String(req.headers.authorization || ''));
        if (state.codeArtsRejectAk && rejectMatch && rejectMatch[1] === state.codeArtsRejectAk) {
          res.statusCode = 401; return json({error_code:'APM.0103',error_msg:'token expired'});
        }
        if (req.headers['model-id'] !== body.model || req.headers['model-name'] !== body.model || req.headers['x-model-id'] !== body.model ||
            !/^[0-9a-f]{32}$/.test(String(req.headers['user-session-id'] || ''))) {
          res.statusCode = 400; return json({error_code:'InferHub.001001005.400',error_msg:'The request param is invalid, Please check it'});
        }
        if (body.model === 'test-benefit' && req.headers.maas_type !== 'benefit') {
          res.statusCode = 400; return json({error_code:'InferHub.001001005.400',error_msg:'missing benefit header'});
        }
        res.setHeader('Content-Type','text/event-stream');
        if (body.model === 'quota-model') {
          return res.end('data: {"error_code":"InferHub.4291.200","error_msg":"insufficient quota"}\n\n');
        }
        const content = JSON.stringify(body.messages).includes('翻译') ? '{"translation":"这是一条 CodeArts 网关译文。"}' : 'OK';
        res.write('data: '+JSON.stringify({id:'ca-1',choices:[{index:0,delta:{role:'assistant'}}]})+'\n\n');
        res.write('data: '+JSON.stringify({id:'ca-1',choices:[{index:0,delta:{content:content.slice(0,1),reasoning_content:'想'}}]})+'\n\n');
        res.write('data: '+JSON.stringify({id:'ca-1',choices:[{index:0,delta:{content:content.slice(1)},finish_reason:'stop'}]})+'\n\n');
        res.write('data: '+JSON.stringify({id:'ca-1',choices:[],usage:{prompt_tokens:5,completion_tokens:3,total_tokens:8}})+'\n\n');
        return res.end('data: [DONE]\n\n');
      }
      case '/v1/ops/delivery':
        if (!requireSigned()) return;
        return json({code:0,data:{items:[
          {campaignId:'daily-login',type:'USER_LOGIN',title:'Daily Check-in',claimable:!state.codeArtsChecked,
            status:state.codeArtsChecked ? 'CONFIRMED' : 'ENTRY',benefitAmount:100,benefitUnit:'CREDIT'},
          {campaignId:1001,type:'NEW_USER_REGISTER',title:'新人注册礼',claimable:!state.codeArtsNewbie,
            status:state.codeArtsNewbie ? 'CONFIRMED' : 'ENTRY',benefitAmount:3000,benefitUnit:'CREDIT'},
          {campaignId:'invite-1',type:'INVITE_USER',title:'Invite',claimable:false,status:'ENTRY',benefitAmount:500,benefitUnit:'CREDIT'}
        ]}});
      case '/v1/ops/claim':
        if (!requireSigned()) return;
        if (!body || !String(body.idempotentKey || '').startsWith('claim_') || body.channel !== 'IDE') {
          res.statusCode = 400; return json({code:400,message:'bad claim'});
        }
        return json({code:0,data:{campaignId:body.campaignId}});
      case '/v1/ops/confirm':
        if (!requireSigned()) return;
        if (body.campaignId === 'daily-login') state.codeArtsChecked = true;
        if (body.campaignId === 1001) state.codeArtsNewbie = true;
        return json({code:0,data:{}});
      default: res.statusCode = 404; return send({},404);
    }
  });
  let child;
  async function close() {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exit = once(child,'exit');
      child.kill();
      await exit;
    }
    vendor.closeAllConnections();
    await new Promise(resolve => vendor.close(resolve));
    if (path.dirname(path.resolve(dir)) === path.resolve(os.tmpdir()) && /^lo-gateway-\w+$/.test(path.basename(dir)))
      fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
  try {
    const fake = await listen(vendor);
    const port = await freePort();
    const other = secondary || await freePort();
    const exe = path.join(dir,'LearningOS.exe');
    const csc = path.join(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
    execFileSync(csc,['/nologo','/target:winexe','/define:GATEWAY_TEST','/out:'+exe,
      '/r:System.dll','/r:System.Core.dll','/r:System.Security.dll','/r:System.Web.Extensions.dll',
      ...['LearningOS.cs','Gateway.cs','RequestLog.cs','WorkBuddyCommon.cs','WorkBuddy.cs','WorkBuddyIntl.cs','Trae.cs','CodeArts.cs'].map(f=>path.resolve('launcher',f))],{windowsHide:true});
    const base = 'http://127.0.0.1:'+port;
    child = spawn(exe,['--serve',fs.existsSync(app) ? app : dir,'--port',String(port),'--gateway-port',String(other)],
      {windowsHide:true,env:{...process.env,LO_TEST_DIR:dir,LO_TEST_UPSTREAM:'http://127.0.0.1:'+fake}});
    for (let i=0;i<80;i++) {
      if ((await fetch(base+'/gw/health').catch(()=>null))?.ok) break;
      await sleep(50);
    }
    const makeCall = provider => (route,body,headers={},origin=base) => fetch(origin+'/gw/'+provider+'/'+route,{
      headers:{'X-LO-Gateway':'1',origin,'content-type':'application/json',...headers},
      method:body===undefined?'GET':'POST',body:JSON.stringify(body)
    });
    const call = makeCall('workbuddy');
    const callIntl = makeCall('workbuddy-intl');
    const callTrae = makeCall('trae');
    const callCodeArts = makeCall('codearts');
    const getLogs = () => fetch(base+'/gw/logs',{headers:{'X-LO-Gateway':'1',origin:base}});
    return {base,fake,other:'http://127.0.0.1:'+other,state,dir,call,callIntl,callTrae,callCodeArts,getLogs,requests,close};
  } catch (error) { await close(); throw error; }
}
