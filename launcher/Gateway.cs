using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Web.Script.Serialization;
using System.Security.Cryptography;
using Json = System.Collections.Generic.Dictionary<string, object>;

namespace LearningOSLauncher
{
    sealed class GatewayError : Exception
    {
        internal int Status;
        internal string Code;
        internal GatewayError(int status, string code, string message) : base(message)
        { Status = status; Code = code; }
    }

    static class Gateway
    {
        internal const int MaxBytes = 16 * 1024 * 1024;
        internal static readonly object AccountLock = new object();
        internal static JavaScriptSerializer Serializer { get { return new JavaScriptSerializer { MaxJsonLength = MaxBytes, RecursionLimit = 48 }; } }
        internal static string Encode(object value) { return Serializer.Serialize(value); }
        internal static Json Parse(string text) { return Serializer.Deserialize<Json>(text) ?? new Json(); }
        internal static object Field(Json obj, string key)
        {
            object value;
            return obj != null && obj.TryGetValue(key, out value) ? value : null;
        }
        internal static Json Obj(Json obj, string key) { return Field(obj, key) as Json ?? new Json(); }
        internal static string Str(Json obj, params string[] names)
        {
            foreach (string name in names)
            {
                object value = Field(obj, name);
                if (value != null && !(value is System.Collections.IEnumerable && !(value is string)) &&
                    value.ToString().Length > 0) return value.ToString();
            }
            return "";
        }
        internal static long Num(Json obj, string name, long fallback)
        {
            long number;
            return Int64.TryParse(Str(obj, name), out number) ? number : fallback;
        }
        internal static System.Collections.IEnumerable Items(Json obj, string key)
        {
            return Field(obj, key) as System.Collections.IList ?? new object[0];
        }
        internal static long Now { get { return (DateTime.UtcNow.Ticks - 621355968000000000L) / 10000L; } }
        static string AccountFile
        {
            get
            {
#if GATEWAY_TEST
                return Path.Combine(Environment.GetEnvironmentVariable("LO_TEST_DIR"), "accounts.json");
#else
                string accountDir = Environment.GetEnvironmentVariable("LO_ACCOUNT_DIR");
                if (!String.IsNullOrEmpty(accountDir))
                {
                    return Path.Combine(accountDir, "accounts.json");
                }
                return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "LearningOS", "accounts.json");
#endif
            }
        }
        // Save a DPAPI envelope outside the served app. Never fall back to plaintext.
        internal static Json Load()
        {
            string path = AccountFile;
            if (!File.Exists(path)) return new Json();
            Json data = Parse(File.ReadAllText(path));
            byte[] cipher = Convert.FromBase64String(Str(data,"protected"));
            return Parse(Encoding.UTF8.GetString(ProtectedData.Unprotect(cipher,null,DataProtectionScope.CurrentUser)));
        }
        internal static void Save(Json accounts)
        {
            string path = AccountFile;
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            string temp = path + "." + Guid.NewGuid().ToString("N");
            byte[] cipher = ProtectedData.Protect(Encoding.UTF8.GetBytes(Encode(accounts)),null,DataProtectionScope.CurrentUser);
            try
            {
                byte[] bytes = Encoding.UTF8.GetBytes(Encode(new { version = 1, @protected = Convert.ToBase64String(cipher) }));
                using (FileStream file = new FileStream(temp, FileMode.CreateNew,FileAccess.Write,FileShare.None))
                {
                    file.Write(bytes,0,bytes.Length);
                    file.Flush(true);
                }
                if (File.Exists(path)) File.Replace(temp,path,null);
                else File.Move(temp,path);
            }
            finally { if (File.Exists(temp)) File.Delete(temp); }
        }

        internal sealed class Reply
        {
            NetworkStream stream;
            internal bool Started;
            internal RequestLog.Entry Log;
            internal Reply(NetworkStream target) { stream = target; }
            internal void LogFirstToken() { RequestLog.Entry entry = Log; if (entry != null) entry.MarkFirstToken(); }
            internal void LogResponse(string content, string reasoning) { RequestLog.Entry entry = Log; if (entry != null) entry.SetResponse(content, reasoning); }
            internal void LogUsage(Json usage) { RequestLog.Entry entry = Log; if (entry != null) entry.SetUsage(usage); }
            internal void LogError(int status, string message) { RequestLog.Entry entry = Log; if (entry != null) entry.Fail(status, message); }
            void Write(string text)
            {
                byte[] bytes = Encoding.UTF8.GetBytes(text);
                stream.Write(bytes,0,bytes.Length);
            }
            void Begin(int status, string type)
            {
                Started = true;
                Write("HTTP/1.1 " + status + (status == 200 ? " OK" : " Error") + "\r\nContent-Type: " + type +
                    "; charset=utf-8\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nCross-Origin-Resource-Policy: same-origin\r\n\r\n");
            }
            internal void Forward(HttpWebResponse source)
            {
                string type = source.ContentType.Split(';')[0].Trim().ToLowerInvariant();
                if (type != "application/json" && type != "text/event-stream")
                    throw new GatewayError(502,"not_api","本机服务未返回对话数据，请确认端口和接口路径");
                Begin((int)source.StatusCode,type);
                using (Stream input = source.GetResponseStream()) input.CopyTo(stream);
            }
            internal void Send(object data) { Begin(200,"application/json"); Write(Encode(data)); }
            internal void Chunk(object data)
            {
                if (!Started) Begin(200,"text/event-stream");
                Write("data: " + Encode(data) + "\n\n");
            }
            internal void Finish() { Write("data: [DONE]\n\n"); }
            internal void Error(int status,string code,string message)
            {
                object body = new { error = new { code, message } };
                if (Started) { Chunk(body); Finish(); }
                else { Begin(status,"application/json"); Write(Encode(body)); }
            }
        }

        static Json ReadBody(NetworkStream stream, byte[] buffer, int start, int total, string length)
        {
            int count;
            if (!Int32.TryParse(length, out count) || count < 0 || count > MaxBytes)
                throw new GatewayError(413,"invalid_size","请求过大或缺少有效长度");
            if (count == 0) return new Json();
            byte[] body = new byte[count];
            int cursor = Math.Min(total-start,count);
            Buffer.BlockCopy(buffer,start,body,0,cursor);
            while (cursor < count)
            {
                int n = stream.Read(body,cursor,count-cursor);
                if (n <= 0) throw new EndOfStreamException();
                cursor += n;
            }
            try { return Parse(new UTF8Encoding(false,true).GetString(body)); }
            catch { throw new GatewayError(400,"invalid_json","请求内容不是有效的 JSON"); }
        }
        // BYOK is independent of the gateway account vault. Pass only the supplied API key.
        static void LocalAi(Reply reply, string path, int serverPort, Json headers, Json body)
        {
            var match = System.Text.RegularExpressions.Regex.Match(path,
                @"^/local-ai/([0-9]{2,5})((?:/[A-Za-z0-9_-]+)*/chat/completions)$");
            int port;
            string bearer = Str(headers,"Authorization");
            if (!match.Success || !Int32.TryParse(match.Groups[1].Value,out port) || port < 1 ||
                port > 65535 || port == serverPort || !bearer.StartsWith("Bearer ") || bearer.Length < 8)
                throw new GatewayError(400,"local_endpoint","请检查本机模型的地址、端口和 API Key");
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:"+port+match.Groups[2].Value);
            req.Method = "POST";
            req.Proxy = null;
            req.AllowAutoRedirect = false;
            req.Timeout = req.ReadWriteTimeout = 60000;
            req.ContentType = "application/json";
            req.Accept = "application/json, text/event-stream";
            req.Headers["Authorization"] = bearer;
            byte[] bytes = Encoding.UTF8.GetBytes(Encode(body));
            req.ContentLength = bytes.Length;
            using (Stream output = req.GetRequestStream()) output.Write(bytes,0,bytes.Length);
            HttpWebResponse response;
            try { response = (HttpWebResponse)req.GetResponse(); }
            catch (WebException ex)
            {
                response = ex.Response as HttpWebResponse;
                if (response == null) throw new GatewayError(502,"local_offline","未能连接本机模型服务，请检查服务是否已启动");
            }
            using (response) reply.Forward(response);
        }

        internal static void Handle(NetworkStream stream,int port,string method,string path,string text,byte[] buffer,int total)
        {
            Reply reply = new Reply(stream);
            RequestLog.Entry log = null;
            try
            {
                int end = text.IndexOf("\r\n\r\n",StringComparison.Ordinal);
                if (end < 0) throw new GatewayError(400,"headers","请求头过长");
                Json headers = new Json(StringComparer.OrdinalIgnoreCase);
                foreach (string line in text.Substring(0,end).Split(new string[]{"\r\n"},StringSplitOptions.None))
                {
                    int pos = line.IndexOf(':');
                    if (pos > 0) headers.Add(line.Substring(0,pos).Trim(),line.Substring(pos+1).Trim());
                }
                string host = Str(headers,"Host"), origin = Str(headers,"Origin");
                if ((host != "localhost:"+port && host != "127.0.0.1:"+port) ||
                    (origin != "" && origin != "http://"+host) || (method == "POST" && origin == "") ||
                    headers.ContainsKey("Transfer-Encoding") || Str(headers,"Sec-Fetch-Site") == "cross-site")
                    throw new GatewayError(403,"origin","请从本机 Learning OS 页面访问");
                if (method == "GET" && path == "/gw/health")
                {
                    reply.Send(new { ok = true, version = "1.0", providers = new string[]{"workbuddy", "workbuddy-intl", "trae", "codearts"} });
                    return;
                }
                if (method == "POST" && path.StartsWith("/local-ai/",StringComparison.Ordinal))
                {
                    LocalAi(reply,path,port,headers,ReadBody(stream,buffer,end+4,total,Str(headers,"Content-Length")));
                    return;
                }
                if (Str(headers,"X-LO-Gateway") != "1")
                    throw new GatewayError(403,"client","需要本机应用请求头");
                Json body = method == "POST" ? ReadBody(stream,buffer,end+4,total,Str(headers,"Content-Length")) : new Json();
                if (method == "GET" && path == "/gw/logs")
                {
                    reply.Send(RequestLog.Snapshot());
                    return;
                }
                if (method == "POST" && path.StartsWith("/gw/",StringComparison.Ordinal) && path.EndsWith("/v1/chat/completions",StringComparison.Ordinal))
                {
                    string[] parts = path.Split('/');
                    if (parts.Length == 6 && parts[2].Length > 0)
                    {
                        log = RequestLog.Begin(parts[2], body);
                        reply.Log = log;
                    }
                }
                if (path.StartsWith("/gw/workbuddy-intl/",StringComparison.Ordinal))
                    WorkBuddyIntl.Route(method+" "+path.Substring("/gw/workbuddy-intl/".Length),body,reply);
                else if (path.StartsWith("/gw/workbuddy/",StringComparison.Ordinal))
                    WorkBuddy.Route(method+" "+path.Substring("/gw/workbuddy/".Length),body,reply);
                else if (path.StartsWith("/gw/trae/",StringComparison.Ordinal))
                    Trae.Route(method+" "+path.Substring("/gw/trae/".Length),body,reply);
                else if (path.StartsWith("/gw/codearts/",StringComparison.Ordinal))
                    CodeArts.Route(method+" "+path.Substring("/gw/codearts/".Length),body,reply);
                else
                    throw new GatewayError(501,"unsupported","此版本尚未接入该平台");
            }
            catch (GatewayError e) { if (log != null) log.Fail(e.Status, e.Message); reply.Error(e.Status,e.Code,e.Message); }
            catch (CryptographicException) { if (log != null) log.Fail(500, "当前 Windows 用户无法解密账号文件"); reply.Error(500,"storage","当前 Windows 用户无法解密账号文件"); }
            catch (Exception) { if (log != null) log.Fail(502, "网关请求失败，请检查网络、账号文件和服务状态"); reply.Error(502,"unavailable","网关请求失败，请检查网络、账号文件和服务状态"); }
            finally { if (log != null) log.Finish(); }
        }
    }
}
