using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using Json = System.Collections.Generic.Dictionary<string, object>;
using G = LearningOSLauncher.Gateway;

namespace LearningOSLauncher
{
    static class WorkBuddy
    {
        const string Provider = "workbuddy";
        const string Client = "LearningOS/1.0";
        static readonly object Gate = new object();
        static string pending;
        static long deadline, nextPoll;
        static Json accounts;
        static Json Accounts { get { return accounts ?? (accounts = G.Load()); } }
        static Json Account { get { return G.Obj(Accounts, Provider); } }
        static string Token(Json a) { return G.Str(a,"accessToken"); }

        static string Endpoint(string path)
        {
#if GATEWAY_TEST
            Uri fixture = new Uri(Environment.GetEnvironmentVariable("LO_TEST_UPSTREAM"));
            if (fixture.Host != "127.0.0.1") throw new InvalidOperationException();
            return fixture.GetLeftPart(UriPartial.Authority) + path;
#else
            string host = path.StartsWith("/activity/") ? "www.workbuddy.cn" :
                path.StartsWith("/v2/billing/") ? "www.codebuddy.cn" : "copilot.tencent.com";
            return "https://" + host + path;
#endif
        }
        static bool AuthLink(string url)
        {
            Uri uri;
            if (!Uri.TryCreate(url,UriKind.Absolute,out uri) || uri.UserInfo.Length != 0) return false;
#if GATEWAY_TEST
            return uri.GetLeftPart(UriPartial.Authority) == Endpoint("");
#else
            if (uri.Scheme != "https" || !uri.IsDefaultPort) return false;
            foreach (string domain in new string[]{"copilot.tencent.com","workbuddy.cn","workbuddy.ai","codebuddy.cn","qq.com"})
                if (uri.Host == domain || uri.Host.EndsWith("."+domain,StringComparison.OrdinalIgnoreCase)) return true;
            return false;
#endif
        }
        static GatewayError Failure(int status,string code)
        {
            if (code == "11140") return new GatewayError(403,"restricted","账号受到平台限制，请在官方页面查看原因");
            if (status == 401 || code == "12153") return new GatewayError(401,"login_required","授权已失效，请重新登录");
            if (status == 402) return new GatewayError(402,"insufficient_quota","可用额度不足");
            if (status == 429 || code == "6004") return new GatewayError(429,"rate_limited","平台暂时限流，请稍后再试");
            if (status == 403) return new GatewayError(403,"forbidden","平台未授予此操作权限");
            if (status == 404 || status == 405) return new GatewayError(502,"endpoint","所用区域暂不支持此接口");
            return new GatewayError(status >= 400 && status < 600 ? status : 502,"upstream","平台未完成请求，请检查当前账号与模型权限");
        }
        static HttpWebResponse Request(string path,string method,object body,Json account,bool refresh)
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(Endpoint(path));
            req.Method = method;
            req.AllowAutoRedirect = false;
#if GATEWAY_TEST
            req.Proxy = null;
#endif
            req.Timeout = req.ReadWriteTimeout = 25000;
            req.UserAgent = Client;
            req.Accept = path == "/v2/chat/completions" ? "text/event-stream, application/json" : "application/json";
            req.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
            if (account != null)
            {
                if (refresh) req.Headers["X-Refresh-Token"] = G.Str(account,"refreshToken");
                else req.Headers["Authorization"] = "Bearer "+Token(account);
                string uid = G.Str(account,"uid"), enterprise = G.Str(account,"enterpriseId");
                if (uid.Length > 0) req.Headers["X-User-Id"] = uid;
                if (enterprise.Length > 0)
                {
                    req.Headers["X-Enterprise-Id"] = enterprise;
                    req.Headers["X-Tenant-Id"] = enterprise;
                }
                if (path == "/v2/chat/completions") WorkBuddyCommon.ApplyChatHeaders(req, false);
                else
                {
                    req.UserAgent = WorkBuddyCommon.CnUserAgent;
                    req.Headers["X-Request-ID"] = Guid.NewGuid().ToString("N");
                    if (refresh) req.Headers["X-Auth-Refresh-Source"] = "plugin";
                }
            }
            else if (path.StartsWith("/v2/plugin/auth/state", StringComparison.Ordinal))
                WorkBuddyCommon.ApplyLoginHeaders(req, false, "copilot.tencent.com", true);
            else if (path.StartsWith("/v2/plugin/auth/token", StringComparison.Ordinal) ||
                     path.StartsWith("/v2/plugin/login/account", StringComparison.Ordinal))
                WorkBuddyCommon.ApplyLoginHeaders(req, false, "copilot.tencent.com", false);
            if (body != null)
            {
                byte[] bytes = Encoding.UTF8.GetBytes(G.Encode(body));
                req.ContentType = "application/json";
                req.ContentLength = bytes.Length;
                using (Stream output = req.GetRequestStream()) output.Write(bytes,0,bytes.Length);
            }
            try { return (HttpWebResponse)req.GetResponse(); }
            catch (WebException ex)
            {
                if (ex.Response != null) return (HttpWebResponse)ex.Response;
                throw new GatewayError(502,"network","连接 WorkBuddy 失败，请检查网络");
            }
        }
        static Json Read(HttpWebResponse res,bool poll,bool checkin)
        {
            int status = (int)res.StatusCode;
            Json raw;
            try
            {
                using (StreamReader reader = new StreamReader(res.GetResponseStream(),Encoding.UTF8))
                    raw = G.Parse(reader.ReadToEnd());
            }
            catch { throw Failure(status,""); }
            string code = G.Str(raw,"code");
            if (poll && code == "11217") return null;
            if (checkin && (code == "10001" || code == "14001"))
                return new Json {{"already",true}};
            if (status < 200 || status >= 300 || (code != "" && code != "0" && code != "200") ||
                G.Field(raw,"error") != null || Object.Equals(G.Field(raw,"success"),false))
                throw Failure(status,code);
            return G.Field(raw,"data") as Json ?? raw;
        }

        static void Save(Json next)
        {
            lock (G.AccountLock)
            {
                Json copy = new Json(G.Load());
                if (next == null) copy.Remove(Provider);
                else copy[Provider] = next;
                G.Save(copy);
                accounts = copy;
            }
        }
        static Json Credentials(Json data,Json previous,Json profile)
        {
            string token = G.Str(data,"accessToken","access_token");
            if (token.Length == 0) throw Failure(401,"");
            string refresh = G.Str(data,"refreshToken","refresh_token");
            long expiry = G.Num(data,"expiresAt",0);
            if (expiry > 0 && expiry < 100000000000L) expiry *= 1000;
            if (expiry == 0) expiry = G.Now + G.Num(data,"expiresIn",G.Num(data,"expires_in",3600))*1000;
            Json user = G.Field(profile,"account") as Json ?? profile;
            string uid = G.Str(user,"uid","userId","user_id"), name = G.Str(user,"nickname","nickName","name");
            string enterprise = G.Str(data,"enterpriseId");
            if (enterprise == "") enterprise = G.Str(user,"enterpriseId");
            return new Json {
                {"accessToken",token},{"refreshToken",refresh != "" ? refresh : G.Str(previous,"refreshToken")},
                {"expiresAt",expiry},{"uid",uid != "" ? uid : G.Str(previous,"uid")},
                {"enterpriseId",enterprise != "" ? enterprise : G.Str(previous,"enterpriseId")},
                {"nickname",name != "" ? name : G.Str(previous,"nickname")}
            };
        }
        static Json Active(string rejectedToken)
        {
            lock (Gate)
            {
                Json a = Account;
                if (Token(a) == "") throw Failure(401,"");
                if (Object.Equals(G.Field(a,"restricted"),true)) throw Failure(403,"11140");
                long left = G.Num(a,"expiresAt",0)-G.Now;
                if ((rejectedToken == null && left > 300000) ||
                    (rejectedToken != null && Token(a) != rejectedToken)) return a;
                if (G.Str(a,"refreshToken") == "")
                {
                    if (left > 0 && rejectedToken == null) return a;
                    throw Failure(401,"");
                }
                using (HttpWebResponse res = Request("/v2/plugin/auth/token/refresh","POST",new Json(),a,true))
                {
                    Json data = Read(res,false,false);
                    Json fresh = Credentials(data,a,data);
                    Save(fresh);
                    return fresh;
                }
            }
        }
        static HttpWebResponse Authorized(string path,string method,object body,out Json owner)
        {
            owner = Active(null);
            HttpWebResponse res = Request(path,method,body,owner,false);
            if ((int)res.StatusCode != 401) return res;
            res.Close();
            owner = Active(Token(owner));
            return Request(path,method,body,owner,false);
        }
        static Json Call(string path,string method,object body)
        {
            Json owner;
            using (HttpWebResponse res = Authorized(path,method,body,out owner))
                return Read(res,false,path.EndsWith("/daily-checkin"));
        }
        static object Info()
        {
            Json a = Account;
            bool valid = Token(a) != "" && (G.Num(a,"expiresAt",0)>G.Now || G.Str(a,"refreshToken")!="") &&
                !Object.Equals(G.Field(a,"restricted"),true);
            return new { loggedIn = valid, nickname = valid ? Safe(G.Str(a,"nickname"),a) : "",
                enterprise = G.Str(a,"enterpriseId") != "", expiresAt = G.Num(a,"expiresAt",0) };
        }
        static object Login(string route)
        {
            lock (Gate)
            {
                if (route == "GET account") return Info();
                if (route == "POST logout")
                {
                    pending = null;
                    Save(null);
                    return new { ok = true };
                }
                if (route == "POST login/start")
                {
                    pending = null;
                    using (HttpWebResponse res = Request("/v2/plugin/auth/state?platform=workbuddy","POST",new Json(),null,false))
                    {
                        Json data = Read(res,false,false);
                        string url = G.Str(data,"authUrl"), state = G.Str(data,"state");
                        if (state == "" || !AuthLink(url)) throw new GatewayError(502,"login_url","平台没有返回可信的授权地址");
                        pending = state;
                        deadline = G.Now + 600000;
                        nextPoll = G.Now + 3000;
                        return new { authUrl = url };
                    }
                }
                if (pending == null) return Info();
                if (G.Now >= deadline)
                {
                    pending = null;
                    throw new GatewayError(410,"expired","授权已超时，请重新发起登录");
                }
                if (G.Now < nextPoll) return new { pending = true };
                nextPoll = G.Now + 3000;
                string query = "?state="+Uri.EscapeDataString(pending);
                Json result;
                using (HttpWebResponse res = Request("/v2/plugin/auth/token"+query,"GET",null,null,false))
                    result = Read(res,true,false);
                if (result == null) return new { pending = true };
                pending = null;
                Json identity = result;
                if (G.Field(result,"account") == null)
                {
                    Json interim = Credentials(result,null,result);
                    using (HttpWebResponse res = Request("/v2/plugin/login/account"+query,"GET",null,interim,false))
                        identity = Read(res,false,false);
                }
                Save(Credentials(result,null,identity));
                return Info();
            }
        }
        static string Safe(string text,Json a)
        {
            foreach (string name in new string[]{"accessToken","refreshToken"})
            {
                string secret = G.Str(a,name);
                if (secret.Length > 0 && text.Contains(secret)) throw new GatewayError(502,"private_data","平台回复包含敏感字段，已阻止显示");
            }
            return text;
        }
        static object Models()
        {
            Json data = null;
            try { data = Call("/v3/config","GET",null); }
            catch (GatewayError e) { if (e.Status != 502 && e.Status != 503) throw; }
            List<object> models = new List<object>();
            HashSet<string> seen = new HashSet<string>();
            foreach (object raw in G.Items(data,"models"))
            {
                Json item = raw as Json;
                string id = G.Str(item,"id","modelId","model","name");
                if (id == "" || G.Num(item,"maxOutputTokens",0) < 16000 ||
                    Regex.IsMatch(id,@"^(completion-|codewise-|hunyuan-image|deepseek-r1-0528|kimi-k2-instruct|default-1\.)") ||
                    !seen.Add(id)) continue;
                models.Add(new { id, name = G.Str(item,"displayName","name","id") });
            }
            bool fallback = models.Count == 0;
            if (fallback)
                foreach (string id in new string[]{"deepseek-v4.1-flash","auto","default","deepseek-v4-pro","glm-5.1","kimi-k2.6","hunyuan-2.0-instruct"})
                    models.Add(new { id, name = id });
            return new { data = models, fallback };
        }
        static bool Enterprise { get { return G.Str(Account,"enterpriseId") != ""; } }
        static object Credits()
        {
            if (Enterprise)
            {
                Json usage = Call("/v2/billing/meter/get-enterprise-user-usage","POST",new Json());
                long limit = G.Num(usage,"limitNum",-2), spent = G.Num(usage,"credit",-1);
                long? left = limit >= 0 && spent >= 0 ? (long?)Math.Max(0,limit-spent) : null;
                return new { available = left, unlimited = limit == -1, unit = "积分", subscription = "企业版", wallets = new object[0] };
            }
            Json data = Call("/v2/billing/meter/get-user-resource","POST",new Json());
            object parsed = WorkBuddyCommon.ParseUsageAccounts(data);
            if (parsed != null) return parsed;
            return new { available = (double?)null, unlimited = false, unit = "积分", wallets = new object[0], subscription = "个人版" };
        }
        static object Checkin()
        {
            if (Enterprise) throw new GatewayError(403,"enterprise","企业账号不支持签到");
            Json status = Call("/v2/billing/meter/checkin-activity-status","POST",new Json());
            bool already = Object.Equals(G.Field(status,"today_checked_in"),true);
            if (!already)
            {
                if (!Object.Equals(G.Field(status,"active"),true))
                    throw new GatewayError(409,"inactive","当前账号没有可用签到活动");
                Json result = Call("/v2/billing/meter/daily-checkin","POST",new Json());
                already = Object.Equals(G.Field(result,"already"),true);
            }
            return new { ok = true, already, points = already ? 0 : G.Num(status,"daily_credit",0),
                message = already ? "今天已签到" : "签到成功" };
        }
        static object Rewards(string route,Json body)
        {
            if (Enterprise) throw new GatewayError(403,"enterprise","企业账号不支持个人活动");
            string root = "/activity/growth/tasks";
            if (route == "GET rewards")
            {
                List<object> tasks = new List<object>();
                Json data = Call(root,"GET",null);
                foreach (object raw in G.Items(data,"tasks"))
                {
                    Json task = raw as Json;
                    string code = G.Str(task,"task_code","code");
                    if (Regex.IsMatch(code,@"^[a-zA-Z0-9_-]{1,96}$"))
                        tasks.Add(new { code, name = G.Str(task,"title","name","task_code"),
                            claimable = Object.Equals(G.Field(task,"claimable"),true) });
                }
                return new { tasks };
            }
            string id = G.Str(body,"code");
            if (!Regex.IsMatch(id,@"^[a-zA-Z0-9_-]{1,96}$")) throw new GatewayError(400,"task","无效的任务编号");
            if (route == "POST rewards/accept") Call(root+"/accept","POST",new { task_codes = new string[]{id} });
            else Call(root+"/"+id+"/claim","POST",null);
            return new { ok = true };
        }


        static void Chat(Json body,G.Reply reply)
        {
            bool stream = Object.Equals(G.Field(body,"stream"),true);
            string model = G.Str(body,"model");
            if (model.Length == 0 || !(G.Field(body,"messages") is System.Collections.IList))
                throw new GatewayError(400,"invalid_request","请指定模型并提供对话消息");
            Json input = new Json { {"model",model},{"stream",true},{"messages",body["messages"]} };
            foreach (string key in new string[]{"max_tokens","temperature","top_p","stop","thinking","reasoning_effort","response_format"})
                if (body.ContainsKey(key)) input[key] = body[key];
            input = WorkBuddyCommon.PrepareChatInput(input);
            Json owner;
            using (HttpWebResponse res = Authorized("/v2/chat/completions","POST",input,out owner))
            {
                if ((int)res.StatusCode != 200) { Read(res,false,false); throw Failure((int)res.StatusCode,""); }
                bool sse = res.ContentType.StartsWith("text/event-stream",StringComparison.OrdinalIgnoreCase);
                StringBuilder text = new StringBuilder(), thought = new StringBuilder();
                string finish = null;
                Json usage = new Json();
                bool seen = false;
                using (StreamReader reader = new StreamReader(res.GetResponseStream(),Encoding.UTF8))
                {
                    while (true)
                    {
                        string line = sse ? reader.ReadLine() : reader.ReadToEnd();
                        if (line == null || !sse && line == "") break;
                        if (sse)
                        {
                            if (line.StartsWith("event: error")) throw Failure(502,"");
                            if (!line.StartsWith("data:")) continue;
                            line = line.Substring(5).Trim();
                            if (line == "[DONE]") break;
                            if (line == "") continue;
                        }
                        Json chunk = G.Parse(line);
                        string code = G.Str(chunk,"code");
                        if (G.Field(chunk,"error") != null || code != "" && code != "0" && code != "200")
                            throw Failure(502,code != "" ? code : G.Str(G.Obj(chunk,"error"),"code"));
                        Json metrics = G.Obj(chunk,"usage");
                        foreach (string key in new string[]{"prompt_tokens","completion_tokens","total_tokens"})
                            if (metrics.ContainsKey(key)) usage[key] = G.Num(metrics,key,0);
                        foreach (object raw in G.Items(chunk,"choices"))
                        {
                            Json choice = raw as Json;
                            Json delta = G.Field(choice,"delta") as Json ?? G.Obj(choice,"message");
                            string part = Safe(G.Str(delta,"content"),owner);
                            string reasoning = Safe(G.Str(delta,"reasoning_content","reasoning"),owner);
                            string reason = G.Str(choice,"finish_reason");
                            if (reason != "") finish = Safe(reason,owner);
                            text.Append(part);
                            thought.Append(reasoning);
                            if (part.Length > 0 || reasoning.Length > 0) reply.LogFirstToken();
                            if (text.Length + thought.Length > G.MaxBytes) throw Failure(502,"");
                            seen = true;
                            if (stream)
                                reply.Chunk(new { choices = new object[]{new { index = 0,
                                    delta = new { content = part, reasoning_content = reasoning }, finish_reason = finish }} });
                        }
                        if (!sse) break;
                    }
                }
                if (!seen) throw Failure(502,"");
                reply.LogResponse(text.ToString(), thought.ToString());
                reply.LogUsage(usage);
                if (stream)
                {
                    if (usage.Count != 0) reply.Chunk(new { choices = new object[0], usage });
                    reply.Finish();
                }
                else
                    reply.Send(new { model, usage, choices = new object[]{new { index = 0,
                        message = new { role = "assistant", content = text.ToString(), reasoning_content = thought.ToString() },
                        finish_reason = finish ?? "stop" }} });
            }
        }
        internal static void Route(string route,Json body,G.Reply reply)
        {
            try
            {
                object result;
                switch (route)
                {
                    case "GET account": case "POST login/start": case "GET login/poll": case "POST logout":
                        result = Login(route); break;
                    case "GET v1/models": result = Models(); break;
                    case "GET credits": result = Credits(); break;
                    case "POST checkin": result = Checkin(); break;
                    case "GET rewards": case "POST rewards/accept": case "POST rewards/claim":
                        result = Rewards(route,body); break;
                    case "POST v1/chat/completions": Chat(body,reply); return;
                    default: throw new GatewayError(404,"route","接口不存在");
                }
                if (route != "POST login/start") lock (Gate) { Safe(G.Encode(result),Account); }
                reply.Send(result);
            }
            catch (GatewayError e)
            {
                if (e.Code == "restricted")
                {
                    lock (Gate)
                    {
                        Json disabled = new Json(Account);
                        disabled["restricted"] = true;
                        Save(disabled);
                    }
                }
                throw;
            }
        }
    }
}
