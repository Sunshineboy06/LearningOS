export const EXTRACT_RESULT_KEY = '__loVideoExtract';

const BILIBILI_MD5 = `function md5(s){
  function add32(a,b){return (a+b)&0xFFFFFFFF;}
  function rl(n,c){return (n<<c)|(n>>>(32-c));}
  function cmn(q,a,b,x,s,t){return add32(rl(add32(add32(a,q),add32(x,t)),s),b);}
  function ff(a,b,c,d,x,s,t){return cmn((b&c)|(~b&d),a,b,x,s,t);}
  function gg(a,b,c,d,x,s,t){return cmn((b&d)|(c&~d),a,b,x,s,t);}
  function hh(a,b,c,d,x,s,t){return cmn(b^c^d,a,b,x,s,t);}
  function ii(a,b,c,d,x,s,t){return cmn(c^(b|~d),a,b,x,s,t);}
  function core(x){
    var a=1732584193,b=-271733879,c=-1732584194,d=271733878;
    for(var i=0;i<x.length;i+=16){
      var oa=a,ob=b,oc=c,od=d;
      a=ff(a,b,c,d,x[i],7,-680876936); d=ff(d,a,b,c,x[i+1],12,-389564586); c=ff(c,d,a,b,x[i+2],17,606105819); b=ff(b,c,d,a,x[i+3],22,-1044525330);
      a=ff(a,b,c,d,x[i+4],7,-176418897); d=ff(d,a,b,c,x[i+5],12,1200080426); c=ff(c,d,a,b,x[i+6],17,-1473231341); b=ff(b,c,d,a,x[i+7],22,-45705983);
      a=ff(a,b,c,d,x[i+8],7,1770035416); d=ff(d,a,b,c,x[i+9],12,-1958414417); c=ff(c,d,a,b,x[i+10],17,-42063); b=ff(b,c,d,a,x[i+11],22,-1990404162);
      a=ff(a,b,c,d,x[i+12],7,1804603682); d=ff(d,a,b,c,x[i+13],12,-40341101); c=ff(c,d,a,b,x[i+14],17,-1502002290); b=ff(b,c,d,a,x[i+15],22,1236535329);
      a=gg(a,b,c,d,x[i+1],5,-165796510); d=gg(d,a,b,c,x[i+6],9,-1069501632); c=gg(c,d,a,b,x[i+11],14,643717713); b=gg(b,c,d,a,x[i],20,-373897302);
      a=gg(a,b,c,d,x[i+5],5,-701558691); d=gg(d,a,b,c,x[i+10],9,38016083); c=gg(c,d,a,b,x[i+15],14,-660478335); b=gg(b,c,d,a,x[i+4],20,-405537848);
      a=gg(a,b,c,d,x[i+9],5,568446438); d=gg(d,a,b,c,x[i+14],9,-1019803690); c=gg(c,d,a,b,x[i+3],14,-187363961); b=gg(b,c,d,a,x[i+8],20,1163531501);
      a=gg(a,b,c,d,x[i+13],5,-1444681467); d=gg(d,a,b,c,x[i+2],9,-51403784); c=gg(c,d,a,b,x[i+7],14,1735328473); b=gg(b,c,d,a,x[i+12],20,-1926607734);
      a=hh(a,b,c,d,x[i+5],4,-378558); d=hh(d,a,b,c,x[i+8],11,-2022574463); c=hh(c,d,a,b,x[i+11],16,1839030562); b=hh(b,c,d,a,x[i+14],23,-35309556);
      a=hh(a,b,c,d,x[i+1],4,-1530992060); d=hh(d,a,b,c,x[i+4],11,1272893353); c=hh(c,d,a,b,x[i+7],16,-155497632); b=hh(b,c,d,a,x[i+10],23,-1094730640);
      a=hh(a,b,c,d,x[i+13],4,681279174); d=hh(d,a,b,c,x[i],11,-358537222); c=hh(c,d,a,b,x[i+3],16,-722521979); b=hh(b,c,d,a,x[i+6],23,76029189);
      a=hh(a,b,c,d,x[i+9],4,-640364487); d=hh(d,a,b,c,x[i+12],11,-421815835); c=hh(c,d,a,b,x[i+15],16,530742520); b=hh(b,c,d,a,x[i+2],23,-995338651);
      a=ii(a,b,c,d,x[i],6,-198630844); d=ii(d,a,b,c,x[i+7],10,1126891415); c=ii(c,d,a,b,x[i+14],15,-1416354905); b=ii(b,c,d,a,x[i+5],21,-57434055);
      a=ii(a,b,c,d,x[i+12],6,1700485571); d=ii(d,a,b,c,x[i+3],10,-1894986606); c=ii(c,d,a,b,x[i+10],15,-1051523); b=ii(b,c,d,a,x[i+1],21,-2054922799);
      a=ii(a,b,c,d,x[i+8],6,1873313359); d=ii(d,a,b,c,x[i+15],10,-30611744); c=ii(c,d,a,b,x[i+6],15,-1560198380); b=ii(b,c,d,a,x[i+13],21,1309151649);
      a=ii(a,b,c,d,x[i+4],6,-145523070); d=ii(d,a,b,c,x[i+11],10,-1120210379); c=ii(c,d,a,b,x[i+2],15,718787259); b=ii(b,c,d,a,x[i+9],21,-343485551);
      a=add32(a,oa); b=add32(b,ob); c=add32(c,oc); d=add32(d,od);
    }
    return [a,b,c,d];
  }
  function utf8(str){var o=[];for(var i=0;i<str.length;i++){var c=str.charCodeAt(i);if(c<128)o.push(c);else if(c<2048)o.push(192|(c>>6),128|(c&63));else o.push(224|(c>>12),128|((c>>6)&63),128|(c&63));}return o;}
  var bytes=utf8(s), orig=bytes.length; bytes.push(0x80); while(bytes.length%64!==56)bytes.push(0); var bl=orig*8; bytes.push(bl&255,(bl>>>8)&255,(bl>>>16)&255,(bl>>>24)&255,0,0,0,0);
  var x=[]; for(var i=0;i<bytes.length*8;i+=8){ x[i>>5]=(x[i>>5]||0)|((bytes[i>>3]&255)<<(i%32)); }
  var w=core(x), h=''; for(var j=0;j<4;j++){var v=w[j]>>>0; for(var k=0;k<4;k++) h+=('0'+((v>>>(k*8))&255).toString(16)).slice(-2);} return h;
}`;

export const BILIBILI_EXTRACT_SCRIPT = `(function(){
window.${EXTRACT_RESULT_KEY}={state:'pending'};
${BILIBILI_MD5}
var TAB=[46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52];
function mixinKey(img,sub){var s=(img||'')+(sub||'');var o='';for(var i=0;i<TAB.length;i++){if(s[TAB[i]])o+=s[TAB[i]];}return o.slice(0,32);}
function sign(query,wbi){var img=(wbi.img_url||'').split('/').pop().split('.')[0];var sub=(wbi.sub_url||'').split('/').pop().split('.')[0];var key=mixinKey(img,sub);var p=new URLSearchParams(query);p.set('wts',String(Math.round(Date.now()/1000)));var e=Array.from(p.entries()).sort(function(a,b){return a[0].localeCompare(b[0]);});var f=e.filter(function(kv){return !/[!'()*]/.test(kv[0]+kv[1]);});var q=f.map(function(kv){return encodeURIComponent(kv[0])+'='+encodeURIComponent(kv[1]);}).join('&');return q+'&w_rid='+md5(q+key);}
function fmt(t){var n=Math.max(0,Math.floor(t));var m=Math.floor(n/60);var s=n%60;return (m<10?'0':'')+m+':'+(s<10?'0':'')+s;}
(async function(){try{
var m=location.pathname.match(/\\/video\\/(BV[0-9A-Za-z]+)/);var bvid=m?m[1]:'';var init=window.__INITIAL_STATE__||{};var vd=init.videoData||{};var cid=vd.cid;var title=vd.title||document.title.replace(/_bilibili$/,'');
if(!bvid||!cid)throw new Error('当前页面不是可识别的 B 站视频页');
var wbi=init.wbi_img||null;if(!wbi){try{var nav=await fetch('https://api.bilibili.com/x/web-interface/nav',{credentials:'include'}).then(function(r){return r.json();});wbi=nav&&nav.data&&nav.data.wbi_img;}catch(e){}}
var query=sign('bvid='+encodeURIComponent(bvid)+'&cid='+encodeURIComponent(String(cid)),wbi||{});
var api=await fetch('https://api.bilibili.com/x/player/wbi/v2?'+query,{credentials:'include'}).then(function(r){return r.json();});
var subs=(api&&api.data&&api.data.subtitle&&api.data.subtitle.subtitles)||[];
if(!subs.length)throw new Error(api&&api.code&&api.code!==0?'读取字幕失败（'+api.code+'）：'+(api.message||'请稍后重试'):'这个视频没有可用字幕（可在 B 站打开 CC 或 AI 字幕后再试）');
var pick=subs.find(function(s){return /zh|ai-zh/i.test(s.lan||'');})||subs[0];var su=pick.subtitle_url||'';if(su.indexOf('//')===0)su='https:'+su;if(!su)throw new Error('字幕地址无效');
var body=await fetch(su,{credentials:'omit'}).then(function(r){return r.json();});var lines=(body&&body.body)||[];var text=lines.map(function(l){return '['+fmt(l.from||0)+'] '+String(l.content||'').trim();}).filter(function(l){return l.length>10;}).join('\\n');
if(!text.trim())throw new Error('字幕内容为空');window.${EXTRACT_RESULT_KEY}={state:'done',data:{site:'bilibili',title:String(title||''),url:location.href,text:text}};
}catch(e){window.${EXTRACT_RESULT_KEY}={state:'error',message:String((e&&e.message)||e)};}})();
return 'started';})()`;

export const YOUTUBE_EXTRACT_SCRIPT = `(function(){
window.${EXTRACT_RESULT_KEY}={state:'pending'};
function fmt(t){var n=Math.max(0,Math.floor(t));var m=Math.floor(n/60);var s=n%60;return (m<10?'0':'')+m+':'+(s<10?'0':'')+s;}
(async function(){try{
var pr=window.ytInitialPlayerResponse||{};var tracks=(pr.captions&&pr.captions.playerCaptionsTracklistRenderer&&pr.captions.playerCaptionsTracklistRenderer.captionTracks)||[];
if(!tracks.length)throw new Error('这个视频没有可用字幕（可在页面开启 CC 字幕后重试）');
var pick=tracks.find(function(t){return /^(zh|zh-Hans|zh-CN)/i.test(t.languageCode||'');})||tracks.find(function(t){return /^(en|en-US)/i.test(t.languageCode||'');})||tracks[0];
var u=pick.baseUrl;try{var uu=new URL(u,location.href);uu.searchParams.set('fmt','json3');u=uu.toString();}catch(e){u+=(u.indexOf('?')>=0?'&':'?')+'fmt=json3';}var data=await fetch(u,{credentials:'include'}).then(function(r){return r.json();});var events=(data&&data.events)||[];
var lines=events.map(function(ev){var segs=ev.segs||[];var content=segs.map(function(s){return s.utf8||'';}).join('').replace(/\\n/g,' ').trim();if(!content)return null;return '['+fmt((ev.tStartMs||0)/1000)+'] '+content;}).filter(Boolean);
var title=(pr.videoDetails&&pr.videoDetails.title)||document.title.replace(/ - YouTube$/,'');var text=lines.join('\\n');if(!text.trim())throw new Error('字幕内容为空');
window.${EXTRACT_RESULT_KEY}={state:'done',data:{site:'youtube',title:String(title||''),url:location.href,text:text}};
}catch(e){window.${EXTRACT_RESULT_KEY}={state:'error',message:String((e&&e.message)||e)};}})();
return 'started';})()`;
