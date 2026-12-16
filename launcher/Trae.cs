using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Json = System.Collections.Generic.Dictionary<string, object>;
using G = LearningOSLauncher.Gateway;

namespace LearningOSLauncher
{
    enum TraeErrorKind
    {
        None, PlanLimit, SoftRate, SessionDead, NotFound, Server, Client, InputTooLarge, ModelUnavailable
    }

    static class Trae
    {
        const string Provider = "trae";
        const string AgentHost = "trae-api-cn.mchost.guru";
        const string UgHost = "api.trae.cn";
        const string DefaultLoginHost = "https://api.trae.cn";
        const string ClientUserAgent = "Trae/0.1.69";
        const string PluginVersion = "1.0.0";
        const string IdeVersion = "0.1.69";
        const string IdeVersionCode = "20260917";
        const string AppId = "6eefa01c-1036-4c7e-9ca5-d891f63bfcd8";
        const string DeviceBrand = "83DG";
        const string OsVersion = "Windows 11 Pro";
        const string SoloClientId = "en1oxy7wnw8j9n";
        const string IdeClientId = "ono9krqynydwx5";
        const string Variant = "solo";
        const long RefreshLeadMs = 24L * 3600 * 1000;
        const long MaxIssueAgeMs = 15L * 24 * 3600 * 1000;
        const long CatalogTtlMs = 3600000;
        const string ExchangePath = "/trae/api/v3/oauth/ExchangeToken";
        const string RefreshPath = "/cloudide/api/v3/trae/oauth/ExchangeToken";
        const string UserInfoPath = "/cloudide/api/v3/trae/GetUserInfo";
        const string GuidancePath = "/cloudide/api/v3/trae/GetLoginGuidance";
        const string ChatPath = "/api/agent/v3/llm_utils_chat";
        const string BatchModelsPath = "/api/ide/v1/batch_get_detail_param";
        const string ModelsPath = "/api/ide/v1/get_detail_param";
        const string EntUsagePath = "/trae/api/v2/pay/ide_user_ent_usage";
        const string PayStatusPath = "/trae/api/v1/pay/ide_user_pay_status";
        const string CheckinStatusPath = "/trae/api/v2/ug/checkin_credits/status";
        const string CheckinClaimPath = "/trae/api/v2/ug/checkin_credits/claim";
        static readonly string[] ChatFunctions = new string[] {
            "chat_v3", "solo_work_lite", "solo_agent", "solo_agent_lite", "solo_coder", "solo_work_remote", "solo_agent_remote"
        };
        static readonly string[] InputTooLargeMarkers = new string[] {
            "too long", "too many tokens", "context length", "maximum context", "context window",
            "request entity too large", "input too large", "输入过长", "内容过长", "上下文过长", "上下文长度", "超出模型上限"
        };
        static readonly object Gate = new object();
        static Json accounts;
        static LoginFlow flow;
        static Json catalogFor;
        static long catalogAt;
        static Dictionary<string, List<ChatRoute>> routes;
        static List<object> catalogModels;

        static Json Accounts { get { return accounts ?? (accounts = G.Load()); } }
        static Json Account { get { return G.Obj(Accounts, Provider); } }

        sealed class ChatRoute
        {
            internal string ConfigName, Function, ModelName;
            internal long? MaxTokens;
            internal List<string> Reasoning = new List<string>();
        }

        sealed class LoginFlow
        {
            internal string Verifier, Challenge, DeviceId, MachineId, TraceId, CallbackUrl, LoginHost, AuthUrl;
            internal string PublicKey, PrivateKey;
            internal long Deadline;
            internal TcpListener Listener;
            internal volatile bool Cancelled;
            internal bool Resolved, Done, Failed;
            internal string Query, ErrorCode, ErrorMessage;
            internal int ErrorStatus;
        }

        sealed class Callback
        {
            internal string AuthCode = "", RefreshToken = "", LoginHost = "", UserTag = "", Error = "";
            internal bool ResolvesLogin() { return Error.Length > 0 || AuthCode.Length > 0 || RefreshToken.Length > 0; }
        }

        sealed class HttpResult
        {
            internal int Status;
            internal string Body;
        }

        sealed class CallbackIdentity
        {
            internal string Uid = "", Nickname = "";
        }

        // ---------- generic helpers ----------

        static string Text(Json obj, params string[] keys)
        {
            if (obj == null) return "";
            foreach (string key in keys)
            {
                object value;
                if (obj.TryGetValue(key, out value) && value != null && !(value is System.Collections.IEnumerable && !(value is string)))
                {
                    string text = value.ToString().Trim();
                    if (text.Length > 0) return text;
                }
            }
            return "";
        }
        static long Long(Json obj, string key, long fallback)
        {
            object value = G.Field(obj, key);
            if (value == null) return fallback;
            if (value is long) return (long)value;
            if (value is int) return (int)value;
            if (value is bool) return fallback;
            double number;
            if (Double.TryParse(value.ToString(), NumberStyles.Any, CultureInfo.InvariantCulture, out number)) return (long)number;
            return fallback;
        }
        static long? NullableLong(Json obj, string key)
        {
            if (obj == null || !obj.ContainsKey(key)) return null;
            object value = obj[key];
            if (value == null) return null;
            if (value is long) return (long)value;
            if (value is int) return (int)value;
            double number;
            if (value is string && Double.TryParse(((string)value).Trim(), NumberStyles.Any, CultureInfo.InvariantCulture, out number)) return (long)number;
            if (value is decimal && Double.TryParse(value.ToString(), NumberStyles.Any, CultureInfo.InvariantCulture, out number)) return (long)number;
            return null;
        }
        static double DoubleOf(Json obj, string key)
        {
            object value = G.Field(obj, key);
            if (value == null) return 0;
            double number;
            if (Double.TryParse(value.ToString(), NumberStyles.Any, CultureInfo.InvariantCulture, out number)) return number;
            return 0;
        }
        static bool Bool(Json obj, string key)
        {
            return obj != null && Object.Equals(G.Field(obj, key), true);
        }
        static bool Has(Json obj, string key) { return obj != null && obj.ContainsKey(key); }
        static Json Obj(Json obj, string key) { return G.Field(obj, key) as Json; }
        static System.Collections.IList List(Json obj, string key) { return G.Field(obj, key) as System.Collections.IList; }
        static string TrimTo(string text, int max)
        {
            if (text == null) return "";
            text = text.Trim();
            return text.Length <= max ? text : text.Substring(0, max) + "…";
        }
        static Json ParseObject(string text)
        {
            if (string.IsNullOrEmpty(text)) return null;
            try { return G.Parse(text); } catch { return null; }
        }
        static string EncodeBase64Url(byte[] bytes)
        {
            return Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        }
        static byte[] DecodeBase64Url(string text)
        {
            string value = text.Replace('-', '+').Replace('_', '/');
            switch (value.Length % 4) { case 2: value += "=="; break; case 3: value += "="; break; }
            return Convert.FromBase64String(value);
        }
        static string RandomUuid()
        {
            byte[] bytes = new byte[16];
            using (RNGCryptoServiceProvider rng = new RNGCryptoServiceProvider()) rng.GetBytes(bytes);
            bytes[6] = (byte)((bytes[6] & 0x0f) | 0x40);
            bytes[8] = (byte)((bytes[8] & 0x3f) | 0x80);
            string hex = BitConverter.ToString(bytes).Replace("-", "").ToLowerInvariant();
            return hex.Substring(0, 8) + "-" + hex.Substring(8, 4) + "-" + hex.Substring(12, 4) + "-" + hex.Substring(16, 4) + "-" + hex.Substring(20, 12);
        }
        static string RandomDigits(int length)
        {
            StringBuilder digits = new StringBuilder(length);
            byte[] buffer = new byte[32];
            using (RNGCryptoServiceProvider rng = new RNGCryptoServiceProvider())
            {
                while (digits.Length < length)
                {
                    rng.GetBytes(buffer);
                    foreach (byte value in buffer)
                    {
                        if (value < 250)
                        {
                            digits.Append((char)('0' + (value % 10)));
                            if (digits.Length == length) break;
                        }
                    }
                }
            }
            return digits.ToString();
        }
        static string UrlEncode(string value)
        {
            if (value == null) return "";
            StringBuilder outText = new StringBuilder();
            foreach (byte b in Encoding.UTF8.GetBytes(value))
            {
                if ((b >= 'A' && b <= 'Z') || (b >= 'a' && b <= 'z') || (b >= '0' && b <= '9') ||
                    b == '-' || b == '_' || b == '.' || b == '~') outText.Append((char)b);
                else if (b == ' ') outText.Append('+');
                else outText.Append('%').Append(b.ToString("X2", CultureInfo.InvariantCulture));
            }
            return outText.ToString();
        }
        static string PercentDecode(string value)
        {
            List<byte> bytes = new List<byte>();
            for (int i = 0; i < value.Length;)
            {
                char ch = value[i];
                if (ch == '+') { bytes.Add((byte)' '); i++; }
                else if (ch == '%' && i + 2 < value.Length)
                {
                    int hi = HexValue(value[i + 1]), lo = HexValue(value[i + 2]);
                    if (hi >= 0 && lo >= 0) { bytes.Add((byte)((hi << 4) | lo)); i += 3; }
                    else { bytes.Add((byte)'%'); i++; }
                }
                else
                {
                    int length = Char.IsHighSurrogate(ch) && i + 1 < value.Length ? 2 : 1;
                    bytes.AddRange(Encoding.UTF8.GetBytes(value.Substring(i, length)));
                    i += length;
                }
            }
            return Encoding.UTF8.GetString(bytes.ToArray());
        }
        static int HexValue(char ch)
        {
            if (ch >= '0' && ch <= '9') return ch - '0';
            if (ch >= 'a' && ch <= 'f') return ch - 'a' + 10;
            if (ch >= 'A' && ch <= 'F') return ch - 'A' + 10;
            return -1;
        }
        static List<KeyValuePair<string, string>> QueryPairs(string query)
        {
            List<KeyValuePair<string, string>> pairs = new List<KeyValuePair<string, string>>();
            if (string.IsNullOrEmpty(query)) return pairs;
            foreach (string pair in query.Split('&'))
            {
                if (pair.Length == 0) continue;
                int index = pair.IndexOf('=');
                string key = index < 0 ? pair : pair.Substring(0, index);
                string value = index < 0 ? "" : pair.Substring(index + 1);
                pairs.Add(new KeyValuePair<string, string>(PercentDecode(key), PercentDecode(value)));
            }
            return pairs;
        }
        static string Lookup(List<KeyValuePair<string, string>> pairs, string[] keys)
        {
            foreach (string key in keys)
                foreach (KeyValuePair<string, string> pair in pairs)
                    if (pair.Key == key && pair.Value.Length > 0) return pair.Value;
            return "";
        }
        static string Sha256Hex(string text)
        {
            using (SHA256 sha = SHA256.Create())
            {
                byte[] hash = sha.ComputeHash(Encoding.UTF8.GetBytes(text));
                StringBuilder hex = new StringBuilder(hash.Length * 2);
                foreach (byte b in hash) hex.Append(b.ToString("x2", CultureInfo.InvariantCulture));
                return hex.ToString();
            }
        }
        static byte[] Sha256(string text)
        {
            using (SHA256 sha = SHA256.Create()) return sha.ComputeHash(Encoding.UTF8.GetBytes(text));
        }
        static string StringList(object raw)
        {
            return raw == null ? "" : raw.ToString();
        }
        static string Clean(string text, Json owner)
        {
            string value = text ?? "";
            if (owner != null)
                foreach (string key in new string[] { "accessToken", "refreshToken", "devicePrivateKey" })
                {
                    string secret = Text(owner, key);
                    if (secret.Length > 8) value = value.Replace(secret, "***");
                }
            return TrimTo(value, 200);
        }
        static string Safe(string text, Json owner)
        {
            if (owner != null)
                foreach (string key in new string[] { "accessToken", "refreshToken", "devicePrivateKey" })
                {
                    string secret = Text(owner, key);
                    if (secret.Length > 0 && text != null && text.Contains(secret))
                        throw new GatewayError(502, "private_data", "平台回复包含敏感字段，已阻止显示");
                }
            return text ?? "";
        }

        // ---------- storage ----------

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

        static Json CredentialOf(Json data)
        {
            return new Json(data);
        }

        // ---------- network ----------

        static string FixtureBase()
        {
#if GATEWAY_TEST
            Uri fixture = new Uri(Environment.GetEnvironmentVariable("LO_TEST_UPSTREAM"));
            if (fixture.Host != "127.0.0.1") throw new InvalidOperationException();
            return fixture.GetLeftPart(UriPartial.Authority);
#else
            return "";
#endif
        }
        static string Url(string host, string path)
        {
#if GATEWAY_TEST
            return FixtureBase() + path;
#else
            return "https://" + host + path;
#endif
        }
        static string HostOf(string origin)
        {
            Uri uri;
            if (!Uri.TryCreate(origin, UriKind.Absolute, out uri)) return "";
            return uri.Host;
        }
        static bool AllowedLoginHost(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return false;
            Uri uri;
            if (!Uri.TryCreate(raw, UriKind.Absolute, out uri)) return false;
            if (uri.Scheme != "https" || uri.UserInfo.Length > 0 || !uri.IsDefaultPort) return false;
            string host = uri.Host.ToLowerInvariant();
            foreach (string domain in new string[] { "trae.cn", "trae.com.cn" })
                if (host == domain || host.EndsWith("." + domain)) return true;
            return false;
        }
        static string NormalizeLoginHost(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return "";
            raw = raw.Trim();
            if (!raw.StartsWith("http://", StringComparison.OrdinalIgnoreCase) && !raw.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                raw = "https://" + raw.TrimStart('/');
            if (!AllowedLoginHost(raw)) return "";
            Uri uri = new Uri(raw);
            return uri.GetLeftPart(UriPartial.Authority);
        }
        static HttpWebResponse SendRaw(string url, string method, byte[] body, Dictionary<string, string> headers, int timeout)
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
            req.Method = method;
            req.AllowAutoRedirect = false;
#if GATEWAY_TEST
            req.Proxy = null;
#endif
            req.Timeout = req.ReadWriteTimeout = timeout;
            req.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
            if (headers != null)
            {
                foreach (KeyValuePair<string, string> pair in headers)
                {
                    string key = pair.Key, value = pair.Value ?? "";
                    if (string.Equals(key, "User-Agent", StringComparison.OrdinalIgnoreCase)) { req.UserAgent = value; continue; }
                    if (string.Equals(key, "Accept", StringComparison.OrdinalIgnoreCase)) { req.Accept = value; continue; }
                    if (string.Equals(key, "Content-Type", StringComparison.OrdinalIgnoreCase)) { req.ContentType = value; continue; }
                    if (string.Equals(key, "Referer", StringComparison.OrdinalIgnoreCase)) { req.Referer = value; continue; }
                    if (value.Length == 0) continue;
                    req.Headers[key] = value;
                }
            }
            if (body != null)
            {
                req.ContentLength = body.Length;
                using (Stream output = req.GetRequestStream()) output.Write(body, 0, body.Length);
            }
            try { return (HttpWebResponse)req.GetResponse(); }
            catch (WebException ex)
            {
                if (ex.Response != null) return (HttpWebResponse)ex.Response;
                throw new GatewayError(502, "network", "连接 Trae 失败，请检查网络");
            }
        }
        static HttpResult PostJson(string url, object body, Dictionary<string, string> headers, int timeout)
        {
            byte[] bytes = Encoding.UTF8.GetBytes(G.Encode(body ?? new Json()));
            using (HttpWebResponse res = SendRaw(url, "POST", bytes, headers, timeout))
            {
                string text = "";
                try
                {
                    using (StreamReader reader = new StreamReader(res.GetResponseStream(), Encoding.UTF8))
                        text = reader.ReadToEnd();
                }
                catch { }
                return new HttpResult { Status = (int)res.StatusCode, Body = text };
            }
        }
        static string BodyText(HttpWebResponse res)
        {
            try
            {
                using (StreamReader reader = new StreamReader(res.GetResponseStream(), Encoding.UTF8))
                    return reader.ReadToEnd();
            }
            catch { return ""; }
        }

        // ---------- error mapping ----------

        static bool MsgIndicatesInputTooLarge(string message)
        {
            string lower = (message ?? "").ToLowerInvariant();
            foreach (string marker in InputTooLargeMarkers)
                if (lower.Contains(marker)) return true;
            return false;
        }
        static void ErrorEventFields(Json data, out long code, out string message)
        {
            code = 0; message = "";
            if (data == null) return;
            Json detail = Obj(data, "error") ?? data;
            object rawCode = G.Field(detail, "code");
            if (rawCode != null)
            {
                if (rawCode is long) code = (long)rawCode;
                else if (rawCode is int) code = (int)rawCode;
                else
                {
                    long parsed;
                    if (Int64.TryParse(rawCode.ToString().Trim(), out parsed)) code = parsed;
                }
            }
            message = Text(detail, "message", "msg");
        }
        static TraeErrorKind StreamErrorKind(long code, string message)
        {
            if (code == 1005 || code == 4008) return TraeErrorKind.PlanLimit;
            if (MsgIndicatesInputTooLarge(message)) return TraeErrorKind.InputTooLarge;
            if (code == 4001 || code == 4023) return TraeErrorKind.ModelUnavailable;
            if (code == 1001 || code == 401 || code == 20101) return TraeErrorKind.SessionDead;
            if (code == 4011) return TraeErrorKind.SoftRate;
            return TraeErrorKind.Client;
        }
        static TraeErrorKind Classify(int status, string body)
        {
            string lower = (body ?? "").ToLowerInvariant();
            if (status == 413) return TraeErrorKind.InputTooLarge;
            if (body != null && (body.Contains("\"code\":1005") || (body.Contains("1005") && lower.Contains("plan")))) return TraeErrorKind.PlanLimit;
            if (body != null && body.Contains("\"code\":4008")) return TraeErrorKind.PlanLimit;
            if (status >= 400 && status < 500 && MsgIndicatesInputTooLarge(body)) return TraeErrorKind.InputTooLarge;
            if (status == 401) return TraeErrorKind.SessionDead;
            if (status == 429) return TraeErrorKind.SoftRate;
            if (status == 404) return TraeErrorKind.NotFound;
            if (status >= 500) return TraeErrorKind.Server;
            if (status >= 400 && status < 500 && body != null && body.Contains("\"code\":4001")) return TraeErrorKind.ModelUnavailable;
            Json parsed = ParseObject(body);
            if (parsed != null)
            {
                long code; string message;
                ErrorEventFields(parsed, out code, out message);
                if (code == 1001 || code == 401 || code == 20101) return TraeErrorKind.SessionDead;
                if (code != 0)
                {
                    TraeErrorKind kind = StreamErrorKind(code, message);
                    if (kind != TraeErrorKind.Client) return kind;
                }
            }
            return status >= 400 ? TraeErrorKind.Client : TraeErrorKind.None;
        }
        static GatewayError FromKind(TraeErrorKind kind, int status, long code, string message, Json owner)
        {
            string clean = Clean(message, owner);
            switch (kind)
            {
                case TraeErrorKind.SessionDead:
                    return new GatewayError(401, "login_required", "Trae 登录已失效，请重新登录");
                case TraeErrorKind.PlanLimit:
                    return new GatewayError(429, "insufficient_quota", "Trae 账号额度或套餐不足，请稍后再试" +
                        (code != 0 ? "（" + code + "）" : "") + (clean.Length > 0 ? "：" + clean : ""));
                case TraeErrorKind.SoftRate:
                    return new GatewayError(429, "rate_limited", "Trae 平台暂时限流，请稍后再试" +
                        (code != 0 ? "（" + code + "）" : "") + (clean.Length > 0 ? "：" + clean : ""));
                case TraeErrorKind.InputTooLarge:
                    return new GatewayError(413, "input_too_large", "输入内容过长，超出模型上下文上限");
                case TraeErrorKind.ModelUnavailable:
                    return new GatewayError(404, "model_unavailable", "当前模型通道不可用，请重试或更换模型");
                case TraeErrorKind.NotFound:
                    return new GatewayError(404, "not_found", "Trae 接口或模型不存在");
                case TraeErrorKind.Server:
                    return new GatewayError(502, "upstream", "Trae 上游服务暂时不可用");
                default:
                    return new GatewayError(status == 403 ? 403 : 502, status == 403 ? "forbidden" : "upstream",
                        "Trae 请求未成功" + (clean.Length > 0 ? "：" + clean : "") + (code != 0 ? "（" + code + "）" : ""));
            }
        }
        static GatewayError HttpFailure(int status, string body, Json owner)
        {
            Json parsed = ParseObject(body);
            long code = 0; string detail = "";
            if (parsed != null) ErrorEventFields(parsed, out code, out detail);
            TraeErrorKind kind;
            if (status == 401) kind = TraeErrorKind.SessionDead;
            else if (status == 429) kind = TraeErrorKind.SoftRate;
            else if (status == 403) kind = TraeErrorKind.Client;
            else if (code != 0) kind = StreamErrorKind(code, detail);
            else kind = Classify(status, body);
            if (kind == TraeErrorKind.Client && status == 403)
                return new GatewayError(403, "forbidden", "Trae 平台未授予此操作权限");
            return FromKind(kind, status, code, detail.Length > 0 ? detail : body, owner);
        }
        static bool RetryRoute(int status, long code, string message)
        {
            return !(status == 401 || status == 403 || status == 429) &&
                (code == 4001 || code == 4023 || code == 1005) && !MsgIndicatesInputTooLarge(message);
        }

        // ---------- JWT / expiry ----------

        static long? JwtClaim(string token, string claim)
        {
            if (string.IsNullOrEmpty(token)) return null;
            string[] parts = token.Trim().Split('.');
            if (parts.Length < 2) return null;
            try
            {
                Json payload = ParseObject(Encoding.UTF8.GetString(DecodeBase64Url(parts[1])));
                if (payload == null) return null;
                object value = G.Field(payload, claim);
                if (value == null) return null;
                double number;
                if (value is string)
                {
                    if (!Double.TryParse(((string)value).Trim(), NumberStyles.Any, CultureInfo.InvariantCulture, out number)) return null;
                }
                else if (!Double.TryParse(value.ToString(), NumberStyles.Any, CultureInfo.InvariantCulture, out number)) return null;
                return (long)number;
            }
            catch { return null; }
        }
        static long NormalizeExpiry(long value)
        {
            if (value <= 0) return 0;
            return value < 100000000000L ? value * 1000 : value;
        }
        static long EffectiveExpiryMs(Json a)
        {
            long? claim = JwtClaim(Text(a, "accessToken"), "exp");
            if (!claim.HasValue) claim = JwtClaim(Text(a, "accessToken"), "TokenExpireAt");
            if (!claim.HasValue) claim = JwtClaim(Text(a, "accessToken"), "tokenExpireAt");
            if (claim.HasValue && claim.Value > 0) return NormalizeExpiry(claim.Value);
            return NormalizeExpiry(Long(a, "expiresAt", 0));
        }
        static bool NeedsRefresh(Json a)
        {
            long now = G.Now;
            long expiry = EffectiveExpiryMs(a);
            if (expiry > 0 && expiry - now <= RefreshLeadMs) return true;
            long? issued = JwtClaim(Text(a, "accessToken"), "iat");
            if (issued.HasValue && issued.Value > 0 && now - issued.Value * 1000 >= MaxIssueAgeMs) return true;
            return false;
        }

        // ---------- token responses ----------

        sealed class TokenResult
        {
            internal string AccessToken = "", RefreshToken = "", ClientId = "";
            internal long ExpiresAt;
        }
        static TokenResult ParseTokenResponse(string body)
        {
            Json parsed = ParseObject(body);
            if (parsed == null) return null;
            foreach (string key in new string[] { "Result", "result" })
            {
                Json obj = Obj(parsed, key);
                if (obj == null) continue;
                string token = Text(obj, "Token", "token", "AccessToken", "accessToken");
                if (token.Length == 0) continue;
                string refresh = Text(obj, "RefreshToken", "refreshToken", "refresh_token");
                long expires = 0;
                foreach (string field in new string[] { "TokenExpireAt", "tokenExpireAt", "ExpiresAt", "expiresAt" })
                {
                    object raw = G.Field(obj, field);
                    if (raw == null) continue;
                    double number;
                    if (Double.TryParse(raw.ToString(), NumberStyles.Any, CultureInfo.InvariantCulture, out number))
                    {
                        expires = NormalizeExpiry((long)number);
                        break;
                    }
                }
                string clientId = Text(obj, "ClientID", "clientId", "client_id");
                return new TokenResult { AccessToken = token, RefreshToken = refresh, ExpiresAt = expires, ClientId = clientId };
            }
            return null;
        }
        static string ClientIdFor(string variant)
        {
            return variant == "solo" || variant == "solo-intl" ? SoloClientId : IdeClientId;
        }
        static string OtherClientId(string clientId)
        {
            if (clientId == SoloClientId) return IdeClientId;
            if (clientId == IdeClientId) return SoloClientId;
            return "";
        }

        // ---------- refresh ----------

        static List<string> CandidateHosts(string apiHost)
        {
            List<string> hosts = new List<string>();
            foreach (string raw in new string[] { apiHost ?? "", "https://api.trae.cn", "https://api.trae.com.cn" })
            {
                string host = raw.Trim().TrimEnd('/');
                if (host.Length == 0) continue;
                if (!host.StartsWith("http://", StringComparison.OrdinalIgnoreCase) && !host.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                    host = "https://" + host;
                if (!AllowedLoginHost(host)) continue;
                Uri uri = new Uri(host);
                host = uri.GetLeftPart(UriPartial.Authority);
                if (!hosts.Contains(host)) hosts.Add(host);
            }
            return hosts;
        }
        static List<string> RefreshClientIds(Json credential)
        {
            List<string> ids = new List<string>();
            string variant = Text(credential, "variant");
            if (variant.Length == 0) variant = Variant;
            string variantId = ClientIdFor(variant);
            string recorded = Text(credential, "authClientId");
            foreach (string raw in new string[] { recorded, variantId, OtherClientId(variantId) })
            {
                string id = raw.Trim();
                if (id.Length > 0 && !ids.Contains(id)) ids.Add(id);
            }
            return ids;
        }
        static Json RefreshOnce(Json credential, string refreshToken)
        {
            string hostValue = Text(credential, "apiHost");
            List<string> hosts = CandidateHosts(hostValue);
            Dictionary<string, string> headers = new Dictionary<string, string>();
            headers["User-Agent"] = ClientUserAgent;
            List<string> errors = new List<string>();
            foreach (string clientId in RefreshClientIds(credential))
            {
                bool wrongAttribution = false;
                foreach (string origin in hosts)
                {
                    Dictionary<string, object> body = new Dictionary<string, object> {
                        {"ClientID", clientId}, {"RefreshToken", refreshToken}, {"ClientSecret", "-"}, {"UserID", ""}
                    };
                    string url = Url(HostOf(origin), RefreshPath);
                    HttpResult result;
                    try { result = PostJson(url, body, headers, 30000); }
                    catch (GatewayError e) { errors.Add(origin + " => " + e.Message); continue; }
                    if (result.Status >= 400)
                    {
                        string lower = result.Body.ToLowerInvariant();
                        if (result.Status == 400 && (lower.Contains("10101") || lower.Contains("not matched to the client"))) wrongAttribution = true;
                        errors.Add(origin + " HTTP " + result.Status);
                        continue;
                    }
                    TokenResult token = ParseTokenResponse(result.Body);
                    if (token == null) { errors.Add(origin + " 响应缺少令牌"); continue; }
                    Json next = new Json(credential);
                    next["accessToken"] = token.AccessToken;
                    if (token.RefreshToken.Length > 0) next["refreshToken"] = token.RefreshToken;
                    next["expiresAt"] = token.ExpiresAt;
                    next["authClientId"] = token.ClientId.Length > 0 ? token.ClientId : clientId;
                    return next;
                }
                if (!wrongAttribution) break;
            }
            bool unauthorized = false;
            foreach (string error in errors)
                if (error.Contains("HTTP 401")) unauthorized = true;
            throw new GatewayError(unauthorized ? 401 : 502, unauthorized ? "login_required" : "refresh",
                unauthorized ? "Trae 登录已失效，请重新登录" : "Trae 凭据续期失败，请检查网络后重试");
        }
        static Json Active(string rejectedToken)
        {
            lock (Gate)
            {
                Json a = Account;
                string token = Text(a, "accessToken");
                if (token.Length == 0) throw new GatewayError(401, "login_required", "尚未登录 Trae");
                if (Bool(a, "restricted")) throw new GatewayError(403, "restricted", "账号受到平台限制");
                if (rejectedToken != null)
                {
                    if (token != rejectedToken) return a;
                }
                else if (!NeedsRefresh(a)) return a;
                string refresh = Text(a, "refreshToken");
                if (refresh.Length == 0)
                {
                    if (rejectedToken == null && EffectiveExpiryMs(a) > G.Now) return a;
                    throw new GatewayError(401, "login_required", "Trae 登录已失效，请重新登录");
                }
                Json fresh = RefreshOnce(a, refresh);
                Save(fresh);
                return fresh;
            }
        }

        // ---------- headers ----------

        static Dictionary<string, string> SoloHeaders(Json a, bool stream)
        {
            string token = Text(a, "accessToken").Trim();
            Dictionary<string, string> headers = new Dictionary<string, string>();
            headers["Accept"] = stream ? "text/event-stream" : "application/json";
            headers["Content-Type"] = "application/json";
            headers["User-Agent"] = ClientUserAgent;
            headers["Authorization"] = "Cloud-IDE-JWT " + token;
            headers["X-Cloudide-Token"] = token;
            headers["X-Ide-Token"] = token;
            string uid = Text(a, "uid"), machineId = Text(a, "machineId"), deviceId = Text(a, "deviceId");
            if (uid.Length > 0) headers["X-Uid"] = uid;
            if (machineId.Length > 0) headers["X-Machine-Id"] = machineId;
            if (deviceId.Length > 0) headers["X-Device-Id"] = deviceId;
            headers["X-App-Id"] = AppId;
            headers["X-App-Version"] = IdeVersion;
            headers["X-Ide-Version"] = IdeVersion;
            headers["X-Ide-Version-Code"] = IdeVersionCode;
            headers["X-App-Version-Code"] = IdeVersionCode;
            headers["X-Ide-Version-Type"] = "stable";
            headers["X-Device-Type"] = "windows";
            headers["X-OS-Version"] = OsVersion;
            headers["X-Device-Brand"] = DeviceBrand;
            string requestId = Guid.NewGuid().ToString();
            headers["X-Request-Id"] = requestId;
            headers["X-Trae-Request-Id"] = requestId;
            headers["X-Plugin-Channel"] = "icube-ai";
            headers["Request-Traffic-Type"] = "prod";
            return headers;
        }
        static string RandomHex(int bytes)
        {
            byte[] data = new byte[bytes];
            using (RNGCryptoServiceProvider rng = new RNGCryptoServiceProvider()) rng.GetBytes(data);
            StringBuilder text = new StringBuilder(bytes * 2);
            foreach (byte b in data) text.Append(b.ToString("x2", CultureInfo.InvariantCulture));
            return text.ToString();
        }
        static Dictionary<string, string> UgHeaders(Json a, string deviceId, string scheme, string auth)
        {
            string token = Text(a, "accessToken").Trim();
            string variant = Text(a, "variant"); if (variant.Length == 0) variant = Variant;
            string platform = variant == "solo" ? "TRAE SOLO CN" : variant == "cn" ? "TRAE CN" : variant == "intl" ? "TRAE" : variant == "solo-intl" ? "TRAE SOLO" : "TRAE CN";
            string package = variant == "intl" || variant == "solo-intl" ? "stable" : "stable_cn";
            string requestId = Guid.NewGuid().ToString();
            string compact = requestId.Replace("-", "");
            string trace = "00-" + RandomHex(16) + "-" + compact.Substring(0, Math.Min(16, compact.Length)) + "-01";
            Dictionary<string, string> headers = new Dictionary<string, string>();
            headers["Content-Type"] = "application/json";
            headers["Accept"] = "*/*";
            headers["User-Agent"] = "VSCode 1.107.1 (" + platform + ")";
            headers["X-User-Region"] = "CN";
            headers["Accept-Language"] = "zh-CN";
            headers["Package-Type"] = package;
            headers["X-Lgw-Req-Sdk-Type"] = "3";
            headers["X-Market-Client-Id"] = "VSCode 1.107.1";
            headers["X-Device-Brand"] = DeviceBrand;
            headers["X-Device-Type"] = "windows";
            headers["X-OS-Version"] = OsVersion;
            headers["App-Version"] = IdeVersion;
            headers["X-Request-Id"] = requestId;
            headers["X-TT-Trace-Id"] = trace;
            headers["Sec-Fetch-Dest"] = "empty";
            headers["Sec-Fetch-Mode"] = "no-cors";
            headers["Sec-Fetch-Site"] = "none";
            headers["Authorization"] = (scheme == "bearer" ? "Bearer " : "Cloud-IDE-JWT ") + (auth ?? token);
            if (deviceId != null && deviceId.Length > 0) headers["X-Device-Id"] = deviceId;
            return headers;
        }

        // ---------- device key (EC P-256) ----------

        sealed class DeviceKey
        {
            internal string PublicPem, PrivatePem;
        }
        static byte[] DerTlv(byte tag, byte[] content)
        {
            List<byte> output = new List<byte>();
            output.Add(tag);
            if (content.Length < 128) output.Add((byte)content.Length);
            else
            {
                byte[] length = BitConverter.GetBytes(content.Length);
                Array.Reverse(length);
                int start = 0;
                while (start < length.Length - 1 && length[start] == 0) start++;
                output.Add((byte)(0x80 | (length.Length - start)));
                for (int i = start; i < length.Length; i++) output.Add(length[i]);
            }
            output.AddRange(content);
            return output.ToArray();
        }
        static string PemWrap(string label, byte[] der)
        {
            string encoded = Convert.ToBase64String(der);
            StringBuilder text = new StringBuilder();
            text.Append("-----BEGIN ").Append(label).Append("-----\n");
            for (int i = 0; i < encoded.Length; i += 64)
                text.Append(encoded.Substring(i, Math.Min(64, encoded.Length - i))).Append('\n');
            text.Append("-----END ").Append(label).Append("-----\n");
            return text.ToString();
        }
        static DeviceKey GenerateDeviceKey()
        {
            try
            {
                CngKeyCreationParameters parameters = new CngKeyCreationParameters();
                parameters.ExportPolicy = CngExportPolicies.AllowPlaintextExport;
                parameters.Provider = CngProvider.MicrosoftSoftwareKeyStorageProvider;
                using (CngKey key = CngKey.Create(CngAlgorithm.ECDsaP256, null, parameters))
                {
                    byte[] publicBlob = key.Export(CngKeyBlobFormat.EccPublicBlob);
                    byte[] privateBlob = key.Export(CngKeyBlobFormat.EccPrivateBlob);
                    int cbKey = BitConverter.ToInt32(publicBlob, 4);
                    if (cbKey <= 0 || cbKey > 64 || publicBlob.Length < 8 + cbKey * 2 || privateBlob.Length < 8 + cbKey * 3)
                        throw new CryptographicException();
                    byte[] x = new byte[cbKey], y = new byte[cbKey], d = new byte[cbKey];
                    Buffer.BlockCopy(publicBlob, 8, x, 0, cbKey);
                    Buffer.BlockCopy(publicBlob, 8 + cbKey, y, 0, cbKey);
                    Buffer.BlockCopy(privateBlob, 8 + cbKey * 2, d, 0, cbKey);
                    byte[] point = new byte[1 + cbKey * 2];
                    point[0] = 0x04;
                    Buffer.BlockCopy(x, 0, point, 1, cbKey);
                    Buffer.BlockCopy(y, 0, point, 1 + cbKey, cbKey);
                    byte[] oidPublic = new byte[] { 0x06, 0x07, 0x2A, 0x86, 0x48, 0xCE, 0x3D, 0x02, 0x01 };
                    byte[] oidCurve = new byte[] { 0x06, 0x08, 0x2A, 0x86, 0x48, 0xCE, 0x3D, 0x03, 0x01, 0x07 };
                    byte[] algorithm = DerTlv(0x30, Concat(oidPublic, oidCurve));
                    byte[] bitStringContent = new byte[point.Length + 1];
                    bitStringContent[0] = 0x00;
                    Buffer.BlockCopy(point, 0, bitStringContent, 1, point.Length);
                    byte[] bitString = DerTlv(0x03, bitStringContent);
                    byte[] spki = DerTlv(0x30, Concat(algorithm, bitString));

                    byte[] version = new byte[] { 0x02, 0x01, 0x01 };
                    byte[] privateOctet = DerTlv(0x04, d);
                    byte[] curveInner = DerTlv(0x06, new byte[] { 0x2A, 0x86, 0x48, 0xCE, 0x3D, 0x03, 0x01, 0x07 });
                    byte[] curveTag = DerTlv(0xA0, curveInner);
                    byte[] pubTag = DerTlv(0xA1, bitString);
                    byte[] ecPrivate = DerTlv(0x30, Concat(Concat(version, privateOctet), Concat(curveTag, pubTag)));
                    byte[] pkcs8Inner = DerTlv(0x04, ecPrivate);
                    byte[] zero = new byte[] { 0x02, 0x01, 0x00 };
                    byte[] pkcs8 = DerTlv(0x30, Concat(Concat(zero, algorithm), pkcs8Inner));
                    return new DeviceKey { PublicPem = PemWrap("PUBLIC KEY", spki), PrivatePem = PemWrap("PRIVATE KEY", pkcs8) };
                }
            }
            catch (Exception)
            {
                throw new GatewayError(502, "device_key", "生成 Trae 设备密钥失败");
            }
        }
        static byte[] Concat(byte[] a, byte[] b)
        {
            byte[] result = new byte[a.Length + b.Length];
            Buffer.BlockCopy(a, 0, result, 0, a.Length);
            Buffer.BlockCopy(b, 0, result, a.Length, b.Length);
            return result;
        }

        // ---------- login ----------

        static string RequestLoginGuidance()
        {
            Dictionary<string, object> body = new Dictionary<string, object> { { "loginTraceID", "" }, { "login_trace_id", "" } };
            Dictionary<string, string> headers = new Dictionary<string, string>();
            headers["User-Agent"] = "Trae/" + PluginVersion + " antigravity-cockpit-tools";
            string[] hosts = new string[] { "api.trae.cn", "api.trae.com.cn", "www.trae.cn" };
            foreach (string host in hosts)
            {
                try
                {
                    HttpResult result = PostJson(Url(host, GuidancePath), body, headers, 5000);
                    if (result.Status >= 400) continue;
                    Json parsed = ParseObject(result.Body);
                    if (parsed == null) continue;
                    foreach (string layerKey in new string[] { "", "Result", "result", "data" })
                    {
                        Json layer = layerKey.Length == 0 ? parsed : Obj(parsed, layerKey);
                        if (layer == null) continue;
                        string found = NormalizeLoginHost(Text(layer, "LoginHost", "loginHost", "LoginURL", "loginUrl", "login_url"));
                        if (found.Length > 0) return found;
                        foreach (string nestedKey in new string[] { "Result", "result" })
                        {
                            Json nested = Obj(layer, nestedKey);
                            if (nested == null) continue;
                            found = NormalizeLoginHost(Text(nested, "LoginHost", "loginHost", "LoginURL", "loginUrl", "login_url"));
                            if (found.Length > 0) return found;
                        }
                    }
                }
                catch { }
            }
            return DefaultLoginHost;
        }
        static string BuildAuthUrl(LoginFlow f)
        {
            string host = f.LoginHost.TrimEnd('/');
            StringBuilder query = new StringBuilder();
            Action<string, string, bool> push = delegate(string key, string value, bool encode)
            {
                if (query.Length > 0) query.Append('&');
                query.Append(key).Append('=').Append(encode ? UrlEncode(value) : value);
            };
            push("login_version", "1", false);
            push("auth_from", "solo", false);
            push("login_channel", "native_ide", false);
            push("plugin_version", PluginVersion, true);
            push("auth_type", "local", false);
            push("client_id", SoloClientId, false);
            push("redirect", "0", false);
            push("login_trace_id", f.TraceId, true);
            push("auth_callback_url", f.CallbackUrl, false);
            push("machine_id", f.MachineId, true);
            push("device_id", f.DeviceId, true);
            push("x_device_id", f.DeviceId, true);
            push("x_machine_id", f.MachineId, true);
            push("x_device_brand", DeviceBrand, true);
            push("x_device_type", "windows", true);
            push("x_os_version", OsVersion, true);
            push("x_env", "prod", true);
            push("x_app_version", IdeVersion, true);
            push("x_app_type", "trae", true);
            push("code_challenge", f.Challenge, true);
            push("code_challenge_method", "S256", false);
            push("hide_saas_login", "true", false);
            return host + "/authorization?" + query;
        }
        static void StopFlow()
        {
            LoginFlow current = flow;
            flow = null;
            if (current == null) return;
            current.Cancelled = true;
            try { if (current.Listener != null) current.Listener.Stop(); } catch { }
        }
        static void RespondHtml(NetworkStream stream, int status, string title, string message)
        {
            string safe = (message ?? "").Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;");
            string body = "<!doctype html><meta charset=\"utf-8\"><title>" + title + "</title>" +
                "<div style=\"font:16px/1.6 system-ui;padding:40px;text-align:center\"><h2>" + title + "</h2><p>" + safe + "</p></div>";
            byte[] bytes = Encoding.UTF8.GetBytes(body);
            string reason = status == 200 ? "OK" : status == 404 ? "Not Found" : status == 410 ? "Gone" : "OK";
            string head = "HTTP/1.1 " + status + " " + reason + "\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: " +
                bytes.Length + "\r\nConnection: close\r\n\r\n";
            try
            {
                byte[] headBytes = Encoding.UTF8.GetBytes(head);
                stream.Write(headBytes, 0, headBytes.Length);
                stream.Write(bytes, 0, bytes.Length);
                stream.Flush();
            }
            catch { }
        }
        static Callback ParseCallback(string query)
        {
            List<KeyValuePair<string, string>> pairs = QueryPairs(query);
            Callback cb = new Callback();
            foreach (KeyValuePair<string, string> pair in pairs)
            {
                if ((pair.Key == "error" || pair.Key == "error_code" || pair.Key == "err" || pair.Key == "errorCode") && pair.Value.Length > 0)
                {
                    cb.Error = "oauth callback error: " + pair.Key + "=" + pair.Value;
                    return cb;
                }
            }
            if (Lookup(pairs, new string[] { "isRedirect" }) == "false")
            {
                cb.Error = "oauth callback: isRedirect=false";
                return cb;
            }
            cb.LoginHost = Lookup(pairs, new string[] { "loginHost", "login_host", "LoginHost", "host", "consoleHost" });
            cb.UserTag = Lookup(pairs, new string[] { "userTag", "user_tag", "UserTag" });
            cb.RefreshToken = Lookup(pairs, new string[] { "refreshToken", "refresh_token", "RefreshToken", "refresh-token" });
            cb.AuthCode = Lookup(pairs, new string[] { "authCode", "auth_code", "AuthCode", "authorization_code", "code" });
            if (cb.AuthCode.Length == 0)
            {
                foreach (string key in new string[] { "authCodeInfo", "auth_code_info", "AuthCodeInfo" })
                {
                    string raw = Lookup(pairs, new string[] { key });
                    if (raw.Length == 0) continue;
                    string code = ExtractAuthCode(raw);
                    if (code.Length > 0) { cb.AuthCode = code; break; }
                }
            }
            return cb;
        }
        static string ExtractAuthCode(string raw)
        {
            Json parsed = ParseObject(raw);
            if (parsed == null) return "";
            return FindKeyDeep(parsed, new string[] { "authCode", "auth_code", "AuthCode", "AuthCodeToken", "code" });
        }
        static string FindKeyDeep(object node, string[] keys)
        {
            Json obj = node as Json;
            if (obj != null)
            {
                foreach (string key in keys)
                {
                    string value = Text(obj, key);
                    if (value.Length > 0) return value;
                }
                foreach (KeyValuePair<string, object> pair in obj)
                {
                    if (pair.Value is Json || pair.Value is System.Collections.IList)
                    {
                        string found = FindKeyDeep(pair.Value, keys);
                        if (found.Length > 0) return found;
                    }
                }
            }
            System.Collections.IList list = node as System.Collections.IList;
            if (list != null)
                foreach (object item in list)
                {
                    string found = FindKeyDeep(item, keys);
                    if (found.Length > 0) return found;
                }
            return "";
        }
        static void ServeCallback(LoginFlow f, TcpClient client)
        {
            try
            {
                using (client)
                {
                    NetworkStream stream = client.GetStream();
                    stream.ReadTimeout = 5000;
                    stream.WriteTimeout = 5000;
                    byte[] buffer = new byte[1024];
                    StringBuilder head = new StringBuilder();
                    int total = 0;
                    while (total < 8192)
                    {
                        int read;
                        try { read = stream.Read(buffer, 0, buffer.Length); } catch { break; }
                        if (read <= 0) break;
                        head.Append(Encoding.UTF8.GetString(buffer, 0, read));
                        total += read;
                        if (head.ToString().Contains("\r\n\r\n")) break;
                    }
                    string requestLine = head.ToString().Split('\n')[0].Trim();
                    string[] parts = requestLine.Split(' ');
                    string target = parts.Length >= 2 ? parts[1] : "";
                    string path = target, query = "";
                    int q = target.IndexOf('?');
                    if (q >= 0) { path = target.Substring(0, q); query = target.Substring(q + 1); }
                    if (path != "/authorize") { RespondHtml(stream, 404, "Not Found", "Not Found"); return; }
                    Callback cb = ParseCallback(query);
                    if (!cb.ResolvesLogin()) { RespondHtml(stream, 404, "Not Found", "Not Found"); return; }
                    bool accepted = false;
                    lock (Gate)
                    {
                        if (flow == f && !f.Cancelled && !f.Resolved)
                        {
                            f.Query = query;
                            f.Resolved = true;
                            accepted = true;
                        }
                    }
                    if (!accepted) { RespondHtml(stream, 410, "Login expired", "这一轮登录已经结束，请回到面板重新发起。"); return; }
                    if (cb.Error.Length == 0) RespondHtml(stream, 200, "Login successful", "You can close this window now.");
                    else RespondHtml(stream, 200, "Login failed", cb.Error);
                    try { f.Listener.Stop(); } catch { }
                }
            }
            catch { }
        }
        static void CompleteLogin(LoginFlow f)
        {
            try
            {
                Json account = FinishLogin(f);
                lock (Gate)
                {
                    if (flow == f && !f.Cancelled)
                    {
                        Save(account);
                        f.Done = true;
                    }
                }
            }
            catch (GatewayError e)
            {
                lock (Gate)
                {
                    if (flow == f && !f.Cancelled)
                    {
                        f.Failed = true;
                        f.ErrorStatus = e.Status;
                        f.ErrorCode = e.Code;
                        f.ErrorMessage = e.Message;
                    }
                }
            }
            catch (Exception)
            {
                lock (Gate)
                {
                    if (flow == f && !f.Cancelled)
                    {
                        f.Failed = true;
                        f.ErrorStatus = 502;
                        f.ErrorCode = "login";
                        f.ErrorMessage = "Trae 登录未完成，请重试";
                    }
                }
            }
        }
        static void LoginWorker(LoginFlow f)
        {
            try
            {
                TcpListener listener = f.Listener;
                while (!f.Cancelled && !f.Resolved)
                {
                    TcpClient client;
                    try { client = listener.AcceptTcpClient(); }
                    catch { if (f.Cancelled) return; continue; }
                    ThreadPool.QueueUserWorkItem(delegate(object state) { ServeCallback(f, (TcpClient)state); }, client);
                }
                try { listener.Stop(); } catch { }
                if (!f.Cancelled && f.Resolved) CompleteLogin(f);
            }
            catch { }
        }
        static List<string> CandidateExchangeUrls(string loginHost)
        {
            List<string> origins = new List<string>();
            Action<string> add = delegate(string origin)
            {
                if (origin.Length == 0) return;
                Uri uri;
                if (!Uri.TryCreate(origin, UriKind.Absolute, out uri) || !AllowedLoginHost(origin)) return;
                string value = uri.GetLeftPart(UriPartial.Authority);
                if (!origins.Contains(value)) origins.Add(value);
            };
            add(DefaultLoginHost);
            add("https://api.trae.com.cn");
            string normalized = NormalizeLoginHost(loginHost);
            if (normalized.Length > 0)
            {
                add(normalized);
                Uri uri = new Uri(normalized);
                if (uri.Host.StartsWith("www.", StringComparison.OrdinalIgnoreCase))
                    add("https://api." + uri.Host.Substring(4));
            }
            add("https://www.trae.cn");
            List<string> urls = new List<string>();
            foreach (string origin in origins) urls.Add(origin + ExchangePath);
            return urls;
        }
        sealed class Exchanged
        {
            internal string AccessToken = "", RefreshToken = "", ClientId = "";
            internal long ExpiresAt;
            internal string Raw = "";
        }
        static Exchanged ExchangeAuthCode(LoginFlow f, string authCode, string loginHost)
        {
            Dictionary<string, object> deviceInfo = new Dictionary<string, object> {
                {"DeviceID", f.DeviceId}, {"MachineID", f.MachineId}, {"PlatformCode", "SOLO_PC"},
                {"DeviceType", "PC"}, {"DeviceName", "DESKTOP-CPASOLO"}, {"DeviceModel", DeviceBrand},
                {"ClientVersion", IdeVersion}, {"DevicePublicKey", f.PublicKey}, {"DeviceBrand", "Microsoft"},
                {"DeviceCPU", ""}, {"OSInfo", "windows"}, {"OSVersion", OsVersion}
            };
            Dictionary<string, object> body = new Dictionary<string, object> {
                {"ClientID", SoloClientId}, {"AuthCode", authCode}, {"CodeVerifier", f.Verifier},
                {"IDEVersion", IdeVersion}, {"DeviceInfo", deviceInfo}
            };
            Dictionary<string, string> headers = new Dictionary<string, string>();
            headers["User-Agent"] = "Trae/" + PluginVersion + " antigravity-cockpit-tools";
            List<string> urls = new List<string>();
            foreach (string rawUrl in CandidateExchangeUrls(loginHost))
            {
                Uri parsed = new Uri(rawUrl);
                urls.Add(Url(parsed.Host, parsed.AbsolutePath));
            }
            List<string> errors = new List<string>();
            foreach (string url in urls)
            {
                HttpResult result;
                try { result = PostJson(url, body, headers, 30000); }
                catch (GatewayError e) { errors.Add(e.Message); continue; }
                if (result.Status >= 400)
                {
                    Json errObj = ParseObject(result.Body);
                    long code = 0; string detail = "";
                    if (errObj != null) ErrorEventFields(errObj, out code, out detail);
                    errors.Add("HTTP " + result.Status + (detail.Length > 0 ? " " + TrimTo(detail, 80) : ""));
                    continue;
                }
                TokenResult token = ParseTokenResponse(result.Body);
                if (token == null) { errors.Add("换证响应里没有令牌"); continue; }
                Exchanged exchanged = new Exchanged {
                    AccessToken = token.AccessToken, RefreshToken = token.RefreshToken,
                    ExpiresAt = token.ExpiresAt, ClientId = token.ClientId, Raw = result.Body
                };
                if (exchanged.AccessToken.Length == 0 && exchanged.RefreshToken.Length == 0) { errors.Add("换证响应里没有令牌"); continue; }
                if (exchanged.AccessToken.Length == 0) exchanged.AccessToken = exchanged.RefreshToken;
                return exchanged;
            }
            throw new GatewayError(502, "exchange", "Trae 换证失败" + (errors.Count > 0 ? "：" + errors[0] : ""));
        }
        static Json GetUserInfo(Json credential)
        {
            Dictionary<string, object> body = new Dictionary<string, object> {
                {"ReqSource", "IDE"}, {"IDEVersion", IdeVersion}
            };
            Dictionary<string, string> headers = new Dictionary<string, string>();
            headers["X-Cloudide-Token"] = Text(credential, "accessToken");
            headers["User-Agent"] = ClientUserAgent;
            foreach (string origin in CandidateHosts(Text(credential, "apiHost")))
            {
                HttpResult result;
                try { result = PostJson(Url(HostOf(origin), UserInfoPath), body, headers, 15000); }
                catch { continue; }
                if (result.Status >= 400) continue;
                Json parsed = ParseObject(result.Body);
                if (parsed == null) continue;
                Json source = Obj(parsed, "Result") ?? Obj(parsed, "result") ?? parsed;
                Json info = new Json();
                info["uid"] = Text(source, "UserID", "userId", "uid", "UID", "user_id");
                info["nickname"] = Text(source, "ScreenName", "screenName", "Nickname", "nickname", "Name", "name", "displayName");
                info["enterpriseId"] = Text(source, "EnterpriseID", "enterpriseId", "TenantID", "tenantId");
                return info;
            }
            return null;
        }
        static CallbackIdentity CallbackIdentityOf(string query, int depth)
        {
            CallbackIdentity empty = new CallbackIdentity();
            if (depth > 2 || string.IsNullOrEmpty(query)) return empty;
            List<KeyValuePair<string, string>> pairs = QueryPairs(query);
            foreach (string key in new string[] { "userInfo", "user_info", "UserInfo", "userinfo" })
            {
                string raw = Lookup(pairs, new string[] { key });
                if (raw.Length == 0) continue;
                string trimmed = raw.Trim();
                if (trimmed.StartsWith("\"") && trimmed.EndsWith("\"") && trimmed.Length >= 2)
                {
                    try { trimmed = G.Serializer.DeserializeObject(trimmed) as string ?? ""; } catch { trimmed = ""; }
                    CallbackIdentity nested = CallbackIdentityOf(trimmed, depth + 1);
                    if (nested.Uid.Length > 0 || nested.Nickname.Length > 0) return nested;
                    continue;
                }
                Json parsed = ParseObject(trimmed);
                if (parsed == null) continue;
                CallbackIdentity identity = new CallbackIdentity {
                    Uid = Text(parsed, "UserID", "userId", "uid", "UID", "user_id"),
                    Nickname = Text(parsed, "ScreenName", "screenName", "Nickname", "nickname", "Name", "name", "displayName")
                };
                if (identity.Uid.Length > 0 || identity.Nickname.Length > 0) return identity;
            }
            return empty;
        }
        static Json FinishLogin(LoginFlow f)
        {
            Callback cb = ParseCallback(f.Query ?? "");
            if (cb.Error.Length > 0) throw new GatewayError(400, "callback", cb.Error);
            if (cb.AuthCode.Length == 0 && cb.RefreshToken.Length == 0)
                throw new GatewayError(400, "callback", "Trae 回调里没有授权码也没有续期串");
            string callbackHost = NormalizeLoginHost(cb.LoginHost);
            string loginHost = callbackHost.Length > 0 ? callbackHost : f.LoginHost;
            string accessToken = "", refreshToken = "", clientId = "";
            long expiresAt = 0;
            if (cb.RefreshToken.Length > 0)
            {
                Json seed = new Json {
                    {"refreshToken", cb.RefreshToken}, {"apiHost", DefaultLoginHost}, {"variant", Variant},
                    {"machineId", f.MachineId}, {"deviceId", f.DeviceId}, {"devicePublicKey", f.PublicKey},
                    {"devicePrivateKey", f.PrivateKey}
                };
                try
                {
                    Json next = RefreshOnce(seed, cb.RefreshToken);
                    accessToken = Text(next, "accessToken");
                    refreshToken = Text(next, "refreshToken");
                    expiresAt = Long(next, "expiresAt", 0);
                    clientId = Text(next, "authClientId");
                }
                catch
                {
                    accessToken = cb.RefreshToken;
                    refreshToken = cb.RefreshToken;
                }
            }
            else
            {
                Exchanged exchanged = ExchangeAuthCode(f, cb.AuthCode, loginHost);
                accessToken = exchanged.AccessToken;
                refreshToken = exchanged.RefreshToken;
                expiresAt = exchanged.ExpiresAt;
                clientId = exchanged.ClientId;
            }
            if (accessToken.Length == 0 && refreshToken.Length == 0)
                throw new GatewayError(502, "exchange", "Trae 换证成功但响应里没有任何令牌，请重试");
            if (accessToken.Length == 0) accessToken = refreshToken;
            Json credential = new Json {
                {"accessToken", accessToken}, {"refreshToken", refreshToken}, {"expiresAt", expiresAt},
                {"uid", ""}, {"nickname", ""}, {"enterpriseId", ""}, {"domain", "trae.cn"},
                {"apiHost", DefaultLoginHost}, {"machineId", f.MachineId}, {"deviceId", f.DeviceId},
                {"variant", Variant}, {"devicePublicKey", f.PublicKey}, {"devicePrivateKey", f.PrivateKey},
                {"authClientId", clientId}
            };
            Json authoritative = null;
            try { authoritative = GetUserInfo(credential); } catch { }
            CallbackIdentity fromCallback = CallbackIdentityOf(f.Query ?? "", 0);
            string uid = authoritative != null ? Text(authoritative, "uid") : "";
            if (uid.Length == 0) uid = fromCallback.Uid;
            if (uid.Length == 0) uid = "solo-unknown";
            string nickname = authoritative != null ? Text(authoritative, "nickname") : "";
            if (nickname.Length == 0) nickname = fromCallback.Nickname;
            credential["uid"] = uid;
            credential["nickname"] = nickname;
            credential["enterpriseId"] = authoritative != null ? Text(authoritative, "enterpriseId") : "";
            return credential;
        }
        static object Info()
        {
            Json a = Account;
            string token = Text(a, "accessToken");
            bool valid = token.Length > 0 && !Bool(a, "restricted") &&
                (EffectiveExpiryMs(a) > G.Now || Text(a, "refreshToken").Length > 0);
            long expiresAt = valid ? EffectiveExpiryMs(a) : 0;
            return new {
                loggedIn = valid,
                nickname = valid ? Safe(Text(a, "nickname"), a) : "",
                enterprise = valid && Text(a, "enterpriseId").Length > 0,
                expiresAt
            };
        }
        static object Login(string route)
        {
            lock (Gate)
            {
                if (route == "GET account") return Info();
                if (route == "POST logout")
                {
                    StopFlow();
                    Save(null);
                    catalogFor = null; routes = null; catalogModels = null; catalogAt = 0;
                    return new { ok = true };
                }
                if (route == "POST login/start")
                {
                    StopFlow();
                    TcpListener listener = new TcpListener(IPAddress.Loopback, 0);
                    listener.Start();
                    int port = ((IPEndPoint)listener.LocalEndpoint).Port;
                    DeviceKey key = GenerateDeviceKey();
                    byte[] verifierBytes = new byte[48];
                    using (RNGCryptoServiceProvider rng = new RNGCryptoServiceProvider()) rng.GetBytes(verifierBytes);
                    string verifier = EncodeBase64Url(verifierBytes);
                    string challenge = EncodeBase64Url(Sha256(verifier));
                    LoginFlow next = new LoginFlow {
                        Verifier = verifier, Challenge = challenge, DeviceId = RandomDigits(16),
                        MachineId = RandomUuid(), TraceId = RandomUuid(),
                        CallbackUrl = "http://127.0.0.1:" + port + "/authorize",
                        Listener = listener, PublicKey = key.PublicPem, PrivateKey = key.PrivatePem,
                        Deadline = G.Now + 600000
                    };
                    next.LoginHost = RequestLoginGuidance();
                    next.AuthUrl = BuildAuthUrl(next);
                    flow = next;
                    Thread thread = new Thread(delegate() { LoginWorker(next); });
                    thread.IsBackground = true;
                    thread.Start();
                    return new { authUrl = next.AuthUrl };
                }
                LoginFlow current = flow;
                if (current == null) return Info();
                if (current.Done)
                {
                    flow = null;
                    return Info();
                }
                if (current.Failed)
                {
                    flow = null;
                    int status = current.ErrorStatus > 0 ? current.ErrorStatus : 502;
                    string code = current.ErrorCode ?? "login";
                    string message = current.ErrorMessage ?? "Trae 登录失败";
                    throw new GatewayError(status, code, message);
                }
                if (G.Now >= current.Deadline)
                {
                    StopFlow();
                    throw new GatewayError(410, "expired", "授权已超时，请重新发起登录");
                }
                return new { pending = true };
            }
        }

        // ---------- catalog ----------

        static Json Embedded(Json obj, string key)
        {
            object value = G.Field(obj, key);
            if (value is Json) return (Json)value;
            string text = value as string;
            if (text == null) return new Json();
            Json parsed = ParseObject(text);
            return parsed ?? new Json();
        }
        static string DisplayName(Json entry)
        {
            Json display = Embedded(entry, "display_config");
            foreach (string name in new string[] {
                Text(display, "display_name"), Text(entry, "display_name"),
                Text(entry, "display_model_name"), Text(entry, "config_name") })
                if (name.Length > 0) return name;
            return "";
        }
        static Json DevDetail(Json entry)
        {
            System.Collections.IList details = List(entry, "model_detail_list");
            if (details == null) return null;
            foreach (object raw in details)
            {
                Json detail = raw as Json;
                if (detail == null) continue;
                string modelName = Text(detail, "model_name");
                int index = modelName.LastIndexOf("__", StringComparison.Ordinal);
                if (index >= 0 && modelName.Substring(index + 2) == "dev") return detail;
            }
            return null;
        }
        static long? Positive(Json obj, string key)
        {
            long? value = NullableLong(obj, key);
            return value.HasValue && value.Value > 0 ? value : null;
        }
        static long? ContextWindow(Json entry, string tier)
        {
            Json window = Obj(entry, "context_window_tokens");
            if (window == null) return null;
            return Positive(window, tier);
        }
        static long? OutputLimit(Json entry)
        {
            Json detail = DevDetail(entry);
            if (detail != null)
            {
                long? value = Positive(detail, "max_tokens");
                if (value.HasValue) return value;
            }
            System.Collections.IList details = List(entry, "model_detail_list");
            if (details == null) return null;
            long min = 0;
            foreach (object raw in details)
            {
                Json item = raw as Json;
                if (item == null) continue;
                string modelName = Text(item, "model_name");
                int index = modelName.LastIndexOf("__", StringComparison.Ordinal);
                if (index >= 0 && modelName.Substring(index + 2) == "max") continue;
                long? value = Positive(item, "max_tokens");
                if (!value.HasValue) continue;
                if (min == 0 || value.Value < min) min = value.Value;
            }
            return min > 0 ? (long?)min : null;
        }
        static List<string> ReasoningLevels(Json entry)
        {
            List<string> levels = new List<string>();
            Json display = Embedded(entry, "display_config");
            Json detail = DevDetail(entry);
            if (Bool(entry, "support_thinking") && false) return levels;
            object entryFlag = G.Field(entry, "support_thinking");
            object displayFlag = G.Field(display, "support_thinking");
            if (entryFlag is bool && (bool)entryFlag == false) return levels;
            if (displayFlag is bool && (bool)displayFlag == false) return levels;
            Json config = Embedded(entry, "reasoning_effort_config");
            if (config.Count == 0) config = Embedded(display, "reasoning_effort_config");
            if (config.Count == 0 && detail != null) config = Embedded(detail, "reasoning_effort_config");
            object configFlag = G.Field(config, "support_thinking");
            if (configFlag is bool && (bool)configFlag == false) return levels;
            System.Collections.IList options = List(config, "options");
            if (options == null) options = List(entry, "reasoning_effort_options");
            if (options == null && detail != null) options = List(detail, "reasoning_effort_options");
            if (options == null) return levels;
            foreach (object raw in options)
            {
                string value = raw as string;
                if (value != null && value.Trim().Length > 0 && !levels.Contains(value.Trim())) levels.Add(value.Trim());
            }
            return levels;
        }
        static bool IsSelectable(Json entry)
        {
            string id = Text(entry, "config_name").ToLowerInvariant();
            if (id.Length == 0 || id.StartsWith("custom_model") || id.StartsWith("search_agent") || id.StartsWith("fast_apply") ||
                id == "file_search_agent" || id == "summary" || id == "title_generation" || id == "input_optimization" || id == "laziness_detection")
                return false;
            Json display = Embedded(entry, "display_config");
            if (Bool(entry, "hidden") || Bool(entry, "disabled") || Bool(entry, "is_invisible_to_user") ||
                Bool(entry, "is_custom_model") || Bool(display, "is_custom_model")) return false;
            object switchFlag = G.Field(entry, "config_switch");
            if (switchFlag is bool && (bool)switchFlag == false) return false;
            string usage = Text(entry, "usage");
            return usage.Length == 0 || usage == "chat_completion";
        }
        sealed class Reading
        {
            internal string Function;
            internal Json Entry;
            internal int Order;
        }
        sealed class ConfigGroup
        {
            internal string ConfigName;
            internal List<Reading> Readings = new List<Reading>();
        }
        static void BuildCatalog(Json owner, bool throwNetwork)
        {
            Dictionary<string, object> batchBody = new Dictionary<string, object> {
                {"functions", ChatFunctions}, {"agent_type", ""},
                {"current_config_info", new Dictionary<string, object> { {"config_name", ""}, {"is_custom_model", false} }},
                {"mode_type", 0}, {"access_type", 0}, {"ab_force_vids", ""},
                {"ab_autotest_advanced_mode", 0}, {"show_custom_model", true}
            };
            HttpResult batch = PostAuthorized(owner, ChatPathOf(BatchModelsPath), batchBody, false, out owner);
            List<Json> groups = new List<Json>();
            HashSet<string> seenFunctions = new HashSet<string>();
            if (batch.Status >= 200 && batch.Status < 300)
            {
                Json parsed = ParseObject(batch.Body);
                if (parsed != null)
                {
                    long code; string message;
                    ErrorEventFields(parsed, out code, out message);
                    if (code == 1001 || code == 401 || code == 20101) throw new GatewayError(401, "login_required", "Trae 登录已失效，请重新登录");
                    object rawGroups = G.Field(parsed, "function_configs");
                    if (rawGroups == null)
                    {
                        Json data = Obj(parsed, "data");
                        if (data != null) rawGroups = G.Field(data, "function_configs");
                    }
                    System.Collections.IList list = rawGroups as System.Collections.IList;
                    if (list != null)
                    {
                        foreach (object raw in list)
                        {
                            Json group = raw as Json;
                            if (group == null) continue;
                            string function = Text(group, "function");
                            bool known = false;
                            foreach (string name in ChatFunctions) if (name == function) { known = true; break; }
                            if (!known || !(G.Field(group, "config_info_list") is System.Collections.IList)) continue;
                            groups.Add(group);
                            seenFunctions.Add(function);
                        }
                    }
                }
            }
            else
            {
                if (batch.Status == 401) throw new GatewayError(401, "login_required", "Trae 登录已失效，请重新登录");
                throw HttpFailure(batch.Status, batch.Body, owner);
            }
            foreach (string function in ChatFunctions)
            {
                if (seenFunctions.Contains(function)) continue;
                Dictionary<string, object> body = new Dictionary<string, object> {
                    {"function", function}, {"config_names", null}, {"need_prompt", false},
                    {"current_config_info", null}, {"poly_prompt", true}, {"mode_type", null}, {"agent_type", null}
                };
                HttpResult result;
                try { result = PostAuthorized(owner, ChatPathOf(ModelsPath), body, false, out owner); }
                catch (GatewayError) { continue; }
                if (result.Status < 200 || result.Status >= 300) continue;
                Json parsed = ParseObject(result.Body);
                if (parsed == null) continue;
                object rawEntries = G.Field(parsed, "config_info_list");
                if (rawEntries == null)
                {
                    Json data = Obj(parsed, "data");
                    if (data != null) rawEntries = G.Field(data, "config_info_list");
                }
                System.Collections.IList entries = rawEntries as System.Collections.IList;
                if (entries == null) continue;
                Json group = new Json { {"function", function}, {"config_info_list", entries} };
                groups.Add(group);
            }
            List<Reading> readings = new List<Reading>();
            foreach (string function in ChatFunctions)
            {
                foreach (Json group in groups)
                {
                    if (Text(group, "function") != function) continue;
                    System.Collections.IList entries = G.Field(group, "config_info_list") as System.Collections.IList;
                    if (entries == null) continue;
                    foreach (object raw in entries)
                    {
                        Json entry = raw as Json;
                        if (entry == null || Text(entry, "config_name").Length == 0) continue;
                        readings.Add(new Reading { Function = function, Entry = entry, Order = readings.Count });
                    }
                }
            }
            List<ConfigGroup> grouped = new List<ConfigGroup>();
            Dictionary<string, int> at = new Dictionary<string, int>();
            foreach (Reading reading in readings)
            {
                string key = Text(reading.Entry, "config_name").ToLowerInvariant();
                int index;
                if (at.TryGetValue(key, out index)) grouped[index].Readings.Add(reading);
                else
                {
                    at[key] = grouped.Count;
                    ConfigGroup g = new ConfigGroup { ConfigName = Text(reading.Entry, "config_name") };
                    g.Readings.Add(reading);
                    grouped.Add(g);
                }
            }
            Dictionary<string, List<ChatRoute>> nextRoutes = new Dictionary<string, List<ChatRoute>>();
            List<object> nextModels = new List<object>();
            foreach (ConfigGroup group in grouped)
            {
                List<Reading> choices = new List<Reading>();
                foreach (Reading reading in group.Readings) if (IsSelectable(reading.Entry)) choices.Add(reading);
                if (choices.Count == 0) continue;
                choices.Sort(delegate(Reading a, Reading b)
                {
                    int sa = CatalogScore(a), sb = CatalogScore(b);
                    if (sa != sb) return Math.Sign(sb - sa);
                    return a.Order.CompareTo(b.Order);
                });
                List<ChatRoute> routesForModel = new List<ChatRoute>();
                foreach (Reading reading in choices)
                {
                    Json detail = DevDetail(reading.Entry);
                    long? output = OutputLimit(reading.Entry);
                    if (detail != null && Positive(detail, "max_tokens").HasValue) output = Positive(detail, "max_tokens");
                    ChatRoute route = new ChatRoute {
                        ConfigName = group.ConfigName, Function = reading.Function,
                        ModelName = detail != null ? Text(detail, "model_name") : "",
                        MaxTokens = output, Reasoning = ReasoningLevels(reading.Entry)
                    };
                    bool duplicate = false;
                    foreach (ChatRoute existing in routesForModel)
                        if (existing.Function == route.Function) { duplicate = true; break; }
                    if (!duplicate) routesForModel.Add(route);
                }
                Reading best = choices[0];
                nextModels.Add(new Dictionary<string, object> { {"id", group.ConfigName}, {"name", DisplayName(best.Entry)} });
                nextRoutes[group.ConfigName.ToLowerInvariant()] = routesForModel;
            }
            catalogFor = new Json(owner);
            catalogAt = G.Now;
            routes = nextRoutes;
            catalogModels = nextModels;
        }
        static int CatalogScore(Reading reading)
        {
            int score = 0;
            if (DevDetail(reading.Entry) != null) score += 8;
            if (ReasoningLevels(reading.Entry).Count > 0) score += 2;
            return score;
        }
        static string ChatPathOf(string path) { return Url(AgentHost, path); }
        static HttpResult PostAuthorized(Json owner, string url, object body, bool stream, out Json current)
        {
            current = owner;
            Dictionary<string, string> headers = SoloHeaders(current, stream);
            HttpResult result = PostJson(url, body, headers, 30000);
            if (result.Status == 401)
            {
                current = Active(Text(current, "accessToken"));
                headers = SoloHeaders(current, stream);
                result = PostJson(url, body, headers, 30000);
            }
            return result;
        }
        static bool EnsureCatalog(Json owner, bool force)
        {
            string key = Text(owner, "uid") + "|" + Text(owner, "machineId") + "|" + Text(owner, "deviceId");
            string currentKey = catalogFor == null ? "" : Text(catalogFor, "uid") + "|" + Text(catalogFor, "machineId") + "|" + Text(catalogFor, "deviceId");
            if (currentKey != key) { catalogFor = null; routes = null; catalogModels = null; catalogAt = 0; }
            if (!force && routes != null && currentKey == key && G.Now - catalogAt < CatalogTtlMs) return true;
            try { BuildCatalog(owner, true); return true; }
            catch (GatewayError e) { if (e.Status == 401) throw; return false; }
            catch { return false; }
        }
        static object Models()
        {
            try
            {
                Json owner = Active(null);
                EnsureCatalog(owner, false);
                if (catalogModels != null && catalogModels.Count > 0) return new { data = catalogModels, fallback = false };
            }
            catch (GatewayError e)
            {
                if (e.Status == 401 || e.Status == 403) throw;
            }
            List<object> fallback = new List<object>();
            foreach (string id in new string[] { "glm-5.2", "deepseek-v4.1-flash", "deepseek-v4-pro", "kimi-k2.6" })
                fallback.Add(new Dictionary<string, object> { {"id", id}, {"name", id} });
            return new { data = fallback, fallback = true };
        }
        static List<ChatRoute> RoutesFor(string model, Json owner)
        {
            try { EnsureCatalog(owner, false); } catch (GatewayError e) { if (e.Status == 401) throw; }
            string key = (model ?? "").Trim().ToLowerInvariant();
            List<ChatRoute> found = null;
            if (routes != null && key.Length > 0 && routes.TryGetValue(key, out found)) return new List<ChatRoute>(found);
            string baseName = key;
            if (key.EndsWith("-solo-max", StringComparison.Ordinal)) baseName = key.Substring(0, key.Length - 9);
            else if (key.EndsWith("-solo", StringComparison.Ordinal)) baseName = key.Substring(0, key.Length - 5);
            if (baseName != key && routes != null && routes.TryGetValue(baseName, out found)) return new List<ChatRoute>(found);
            string config = SanitizeModelName(model);
            if (config.Length == 0) config = "glm-5.2";
            ChatRoute route = new ChatRoute { ConfigName = config, Function = "solo_work_lite" };
            return new List<ChatRoute> { route };
        }
        static string SanitizeModelName(string model)
        {
            string name = (model ?? "").Trim();
            if (name.EndsWith("-solo-max", StringComparison.OrdinalIgnoreCase)) name = name.Substring(0, name.Length - 9);
            else if (name.EndsWith("-solo", StringComparison.OrdinalIgnoreCase)) name = name.Substring(0, name.Length - 5);
            return name;
        }

        // ---------- chat ----------

        sealed class StreamState
        {
            internal string Requested, Id;
            internal long Created;
            internal Json PendingUsage, LastUsage;
            internal string Reasoning = "", LastReasoning = "";
            internal bool HadError, SawOutput, SawDone, Completed;
            internal string FinishReason = "stop";
        }
        static string SessionId(Json body, string accountKey)
        {
            string seed = "";
            System.Collections.IList messages = G.Field(body, "messages") as System.Collections.IList;
            if (messages != null)
            {
                foreach (object raw in messages)
                {
                    Json message = raw as Json;
                    if (message == null || Text(message, "role") != "user") continue;
                    object content = G.Field(message, "content");
                    if (content == null) continue;
                    seed = content is string ? (string)content : G.Encode(content);
                    seed = "message:" + seed;
                    break;
                }
            }
            if (seed.Length == 0) return RandomUuid();
            byte[] hash = Sha256("trae:" + accountKey + ":" + seed);
            StringBuilder hex = new StringBuilder();
            foreach (byte b in hash) hex.Append(b.ToString("x2", CultureInfo.InvariantCulture));
            string digest = hex.ToString();
            return digest.Substring(0, 8) + "-" + digest.Substring(8, 4) + "-" + digest.Substring(12, 4) + "-" +
                digest.Substring(16, 4) + "-" + digest.Substring(20, 12);
        }
        static bool IsNumber(object value)
        {
            return value is int || value is long || value is double || value is float || value is decimal || value is short;
        }
        static string NormalizeToolChoice(Json obj)
        {
            object raw = G.Field(obj, "tool_choice");
            if (raw == null) return null;
            string choice = null;
            if (raw is string)
            {
                string text = (string)raw;
                if (string.Equals(text.Trim(), "none", StringComparison.OrdinalIgnoreCase))
                {
                    obj.Remove("tool_choice");
                    obj.Remove("tools");
                    obj.Remove("functions");
                    return null;
                }
                if (string.Equals(text.Trim(), "auto", StringComparison.OrdinalIgnoreCase)) choice = "auto";
                else if (string.Equals(text.Trim(), "required", StringComparison.OrdinalIgnoreCase)) choice = "required";
                else if (text.Trim().Length > 0) choice = text.Trim();
            }
            else
            {
                Json wrapper = raw as Json;
                if (wrapper == null) { obj.Remove("tool_choice"); return null; }
                string kind = Text(wrapper, "type").ToLowerInvariant();
                if (kind == "none")
                {
                    obj.Remove("tool_choice");
                    obj.Remove("tools");
                    obj.Remove("functions");
                    return null;
                }
                if (kind == "auto" || kind == "required") choice = kind;
                else if (kind == "function")
                {
                    Json function = Obj(wrapper, "function");
                    string name = function != null ? Text(function, "name") : Text(wrapper, "name");
                    choice = name.Length > 0 ? name : "auto";
                }
                else { obj.Remove("tool_choice"); return null; }
            }
            if (choice != null) obj["tool_choice"] = choice;
            return choice;
        }
        static void NormalizeTools(Json obj)
        {
            System.Collections.IList list = G.Field(obj, "tools") as System.Collections.IList;
            if (list == null) return;
            if (list.Count == 0) return;
            List<object> kept = new List<object>();
            foreach (object raw in list)
            {
                Json tool = raw as Json;
                if (tool == null) continue;
                Json function = Obj(tool, "function");
                if (function == null) continue;
                string name = Text(function, "name");
                if (name.Length == 0) continue;
                Json copy = new Json(function);
                object parameters = G.Field(copy, "parameters");
                if (parameters is Json || parameters is string)
                {
                    if (parameters is Json) copy["parameters"] = G.Encode(parameters);
                }
                else if (parameters == null) copy["parameters"] = G.Encode(new Dictionary<string, object> {
                    {"type", "object"}, {"properties", new Dictionary<string, object>()}
                });
                else continue;
                Json nextTool = new Json(tool);
                nextTool["function"] = copy;
                kept.Add(nextTool);
            }
            if (kept.Count == 0) obj.Remove("tools");
            else obj["tools"] = kept;
        }
        static void NormalizeMessages(Json obj)
        {
            System.Collections.IList rawMessages = G.Field(obj, "messages") as System.Collections.IList;
            if (rawMessages == null) return;
            List<object> messages = new List<object>();
            foreach (object raw in rawMessages)
            {
                Json entry = raw as Json;
                if (entry == null) continue;
                Json message = new Json(entry);
                string role = Text(message, "role");
                if (role == "developer") { message["role"] = "system"; role = "system"; }
                bool drop = false;
                if (role == "assistant")
                {
                    System.Collections.IList calls = G.Field(message, "tool_calls") as System.Collections.IList;
                    if (calls != null)
                    {
                        List<object> kept = new List<object>();
                        foreach (object callRaw in calls)
                        {
                            Json call = callRaw as Json;
                            if (call == null) continue;
                            Json nextCall = new Json(call);
                            object function = G.Field(nextCall, "function");
                            if (function != null)
                            {
                                nextCall["function_call"] = function;
                                nextCall.Remove("function");
                            }
                            Json functionCall = Obj(nextCall, "function_call");
                            string name = functionCall != null ? Text(functionCall, "name") : "";
                            if (name.Length > 0) kept.Add(nextCall);
                        }
                        if (kept.Count == 0)
                        {
                            message.Remove("tool_calls");
                            object contentCheck = G.Field(message, "content");
                            if (!message.ContainsKey("content") || contentCheck == null) drop = true;
                        }
                        else message["tool_calls"] = kept;
                    }
                }
                object content = G.Field(message, "content");
                if (content is string)
                {
                    List<object> blocks = new List<object>();
                    blocks.Add(new Dictionary<string, object> { {"type", "text"}, {"text", (string)content} });
                    message["content"] = blocks;
                }
                if (!drop) messages.Add(message);
            }
            // Remove orphan tool results.
            HashSet<string> known = new HashSet<string>();
            foreach (object raw in messages)
            {
                Json message = raw as Json;
                if (message == null || Text(message, "role") != "assistant") continue;
                System.Collections.IList calls = G.Field(message, "tool_calls") as System.Collections.IList;
                if (calls == null) continue;
                foreach (object callRaw in calls)
                {
                    Json call = callRaw as Json;
                    string id = call != null ? Text(call, "id") : "";
                    if (id.Length > 0) known.Add(id);
                }
            }
            List<object> filtered = new List<object>();
            foreach (object raw in messages)
            {
                Json message = raw as Json;
                if (message == null) continue;
                if (Text(message, "role") == "tool")
                {
                    string id = Text(message, "tool_call_id");
                    if (!known.Contains(id)) continue;
                }
                filtered.Add(message);
            }
            obj["messages"] = filtered;
        }
        static Json BuildPayloadBody(Json body, ChatRoute route, string session, Json owner)
        {
            Json source = new Json(body);
            object choice = NormalizeToolChoice(source);
            NormalizeTools(source);
            NormalizeMessages(source);
            System.Collections.IList messages = G.Field(source, "messages") as System.Collections.IList;
            if (messages == null || messages.Count == 0)
                throw new GatewayError(400, "invalid_request", "请提供对话消息");
            Json output = new Json();
            output["messages"] = messages;
            output["function"] = route.Function;
            output["stream"] = true;
            output["config_name"] = route.ConfigName;
            output["model"] = route.ConfigName;
            if (!string.IsNullOrEmpty(route.ModelName)) output["model_name"] = route.ModelName;
            output["session_id"] = session;
            output["request_id"] = Guid.NewGuid().ToString();
            if (source.ContainsKey("tools") && G.Field(source, "tools") != null)
            {
                output["tools"] = G.Field(source, "tools");
                if (choice != null) output["tool_choice"] = choice;
                object parallel = G.Field(source, "parallel_tool_calls");
                if (parallel is bool) output["parallel_tool_calls"] = parallel;
            }
            foreach (string key in new string[] { "temperature", "top_p", "presence_penalty", "frequency_penalty", "seed", "n" })
            {
                object value = G.Field(source, key);
                if (IsNumber(value)) output[key] = value;
            }
            long? asked = null;
            foreach (string key in new string[] { "max_completion_tokens", "max_tokens" })
            {
                long? number = NullableLong(source, key);
                if (number.HasValue && number.Value > 0) { asked = number; break; }
            }
            long? maxTokens = null;
            if (asked.HasValue && route.MaxTokens.HasValue) maxTokens = Math.Min(asked.Value, route.MaxTokens.Value);
            else if (asked.HasValue) maxTokens = asked;
            if (maxTokens.HasValue) output["max_tokens"] = maxTokens.Value;
            string effort = Text(source, "reasoning_effort");
            if (effort.Length == 0)
            {
                Json reasoning = Obj(source, "reasoning");
                if (reasoning != null) effort = Text(reasoning, "effort");
            }
            if (effort.Length > 0 && route.Reasoning.Count > 0)
            {
                string requested = effort.Trim().ToLowerInvariant();
                string alias = requested == "low" ? "light" : requested == "light" ? "low" :
                    requested == "xhigh" ? "extra_high" : requested == "extra_high" ? "xhigh" : requested;
                string matched = null;
                foreach (string level in route.Reasoning)
                    if (level.ToLowerInvariant() == requested) { matched = level; break; }
                if (matched == null)
                    foreach (string level in route.Reasoning)
                        if (level.ToLowerInvariant() == alias) { matched = level; break; }
                if (matched != null) output["reasoning_effort"] = matched;
            }
            object stop = G.Field(source, "stop");
            if (stop is string || stop is System.Collections.IList) output["stop"] = stop;
            return output;
        }
        static Json NormalizeUsage(object raw)
        {
            Json usage = raw as Json;
            if (usage == null) return null;
            Json inner = Obj(usage, "usage");
            if (inner != null) usage = inner;
            long prompt = Long(usage, "prompt_tokens", Long(usage, "input_tokens", 0));
            long completion = Long(usage, "completion_tokens", Long(usage, "output_tokens", 0));
            long total = Long(usage, "total_tokens", prompt + completion);
            if (prompt == 0 && completion == 0 && total == 0) return null;
            return new Json { {"prompt_tokens", prompt}, {"completion_tokens", completion}, {"total_tokens", total} };
        }
        sealed class SoloEvent
        {
            internal string Kind = "other"; // output, usage, done, error
            internal string Response = "", Reasoning = "";
            internal long Code;
            internal string Message = "", FinishReason = "stop";
            internal object ToolCalls;
            internal Json Usage;
        }
        static string FirstText(params object[] values)
        {
            foreach (object value in values)
            {
                string text = value as string;
                if (!string.IsNullOrEmpty(text)) return text;
            }
            return "";
        }
        static SoloEvent ParseEvent(string eventName, string data)
        {
            string trimmed = (data ?? "").Trim();
            if (trimmed.Length == 0 || trimmed == "[DONE]")
            {
                if (eventName == "done" || eventName == "response_done" || eventName == "stream_done" || trimmed == "[DONE]")
                    return new SoloEvent { Kind = "done", FinishReason = "stop" };
                return new SoloEvent { Kind = "other" };
            }
            Json parsed = null;
            if (trimmed.StartsWith("\"") && trimmed.EndsWith("\""))
            {
                try
                {
                    string decoded = G.Serializer.DeserializeObject(trimmed) as string;
                    if (decoded != null) parsed = ParseObject(decoded);
                }
                catch { }
            }
            if (parsed == null) parsed = ParseObject(trimmed);
            if (parsed == null) return new SoloEvent { Kind = "other" };
            string ev = eventName;
            if (ev.Length == 0) ev = Text(parsed, "event", "type");
            long code; string message;
            ErrorEventFields(parsed, out code, out message);
            object errorField = G.Field(parsed, "error");
            bool hasError = ev == "error" || (errorField != null && !(errorField is string && ((string)errorField).Length == 0)) ||
                (code != 0 && message.Length > 0 && !(G.Field(parsed, "response") is string));
            if (hasError)
                return new SoloEvent { Kind = "error", Code = code, Message = message };
            switch (ev)
            {
                case "":
                case "output":
                case "message":
                case "delta":
                case "content":
                case "text":
                case "answer":
                case "chunk":
                case "output_delta":
                case "message_delta":
                {
                    Json delta = Obj(parsed, "delta") ?? new Json();
                    string response = FirstText(G.Field(parsed, "response"), G.Field(parsed, "content"),
                        G.Field(delta, "content"), G.Field(parsed, "delta"), G.Field(parsed, "text"), G.Field(parsed, "message"));
                    string reasoning = FirstText(G.Field(parsed, "reasoning_content"), G.Field(parsed, "reasoning"),
                        G.Field(delta, "reasoning_content"), G.Field(delta, "reasoning"));
                    object toolCalls = G.Field(parsed, "tool_calls") ?? G.Field(delta, "tool_calls");
                    return new SoloEvent { Kind = "output", Response = response, Reasoning = reasoning, ToolCalls = toolCalls };
                }
                case "token_usage":
                {
                    object rawUsage = G.Field(parsed, "usage");
                    Json usage = NormalizeUsage(rawUsage ?? parsed);
                    return new SoloEvent { Kind = "usage", Usage = usage };
                }
                case "done":
                case "response_done":
                case "stream_done":
                {
                    string reason = Text(parsed, "finish_reason", "stop_reason", "finishReason");
                    if (reason.Length == 0) reason = "stop";
                    if (reason == "max_tokens" || reason == "max_output_tokens" || reason == "max_length") reason = "length";
                    else if (reason == "sensitive") reason = "content_filter";
                    return new SoloEvent { Kind = "done", FinishReason = reason };
                }
                default:
                    return new SoloEvent { Kind = "other" };
            }
        }
        static void EmitStreamChunk(G.Reply reply, StreamState state, Json delta, string finishReason, bool includeUsage)
        {
            Dictionary<string, object> chunk = new Dictionary<string, object>();
            chunk["id"] = state.Id;
            chunk["object"] = "chat.completion.chunk";
            chunk["created"] = state.Created;
            chunk["model"] = state.Requested;
            List<object> choices = new List<object>();
            Dictionary<string, object> choice = new Dictionary<string, object>();
            choice["index"] = 0;
            choice["delta"] = delta;
            choice["finish_reason"] = finishReason;
            choices.Add(choice);
            chunk["choices"] = choices;
            if (includeUsage && state.PendingUsage != null)
            {
                chunk["usage"] = state.PendingUsage;
                state.PendingUsage = null;
            }
            reply.Chunk(chunk);
        }
        static string ReasoningDelta(StreamState state, string incoming)
        {
            if (incoming.Length == 0) return "";
            int count = incoming.Length;
            bool duplicate = (incoming == state.LastReasoning && count >= 8) ||
                (state.Reasoning.Length >= 16 && count >= 16 && state.Reasoning.EndsWith(incoming, StringComparison.Ordinal));
            state.LastReasoning = incoming;
            if (duplicate) return "";
            string delta;
            if (state.Reasoning.Length >= 16 && incoming.StartsWith(state.Reasoning, StringComparison.Ordinal))
                delta = incoming.Substring(state.Reasoning.Length);
            else delta = incoming;
            state.Reasoning += delta;
            return delta;
        }
        static void Chat(Json body, G.Reply reply)
        {
            bool stream = Bool(body, "stream");
            string requested = Text(body, "model");
            System.Collections.IList messages = G.Field(body, "messages") as System.Collections.IList;
            if (requested.Length == 0 || messages == null || messages.Count == 0)
                throw new GatewayError(400, "invalid_request", "请指定模型并提供对话消息");
            Json owner = Active(null);
            List<ChatRoute> candidates = RoutesFor(requested, owner);
            StreamState state = new StreamState {
                Requested = requested, Id = "chatcmpl-" + (G.Now * 1000 % 1000000000000000L).ToString(CultureInfo.InvariantCulture),
                Created = G.Now / 1000
            };
            string accountKey = Text(owner, "uid").Length > 0 ? Text(owner, "uid") : Text(owner, "machineId");
            string session = SessionId(body, accountKey);
            GatewayError lastError = null;
            for (int routeIndex = 0; routeIndex < candidates.Count; routeIndex++)
            {
                ChatRoute route = candidates[routeIndex];
                Json payload = BuildPayloadBody(body, route, session, owner);
                bool renewed = false;
                bool restartRoute = false;
                for (int attempt = 0; attempt < 2 && !restartRoute; attempt++)
                {
                    owner = Active(null);
                    string tokenUsed = Text(owner, "accessToken");
                    Dictionary<string, string> headers = SoloHeaders(owner, true);
                    string url = Url(AgentHost, ChatPath);
                    HttpWebRequest request = (HttpWebRequest)WebRequest.Create(url);
                    request.Method = "POST";
                    request.AllowAutoRedirect = false;
#if GATEWAY_TEST
                    request.Proxy = null;
#endif
                    request.Timeout = 30000;
                    request.ReadWriteTimeout = 120000;
                    request.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
                    foreach (KeyValuePair<string, string> pair in headers)
                    {
                        if (string.Equals(pair.Key, "User-Agent", StringComparison.OrdinalIgnoreCase)) request.UserAgent = pair.Value;
                        else if (string.Equals(pair.Key, "Accept", StringComparison.OrdinalIgnoreCase)) request.Accept = pair.Value;
                        else if (string.Equals(pair.Key, "Content-Type", StringComparison.OrdinalIgnoreCase)) request.ContentType = pair.Value;
                        else request.Headers[pair.Key] = pair.Value;
                    }
                    byte[] bytes = Encoding.UTF8.GetBytes(G.Encode(payload));
                    request.ContentLength = bytes.Length;
                    HttpWebResponse response = null;
                    try
                    {
                        using (Stream output = request.GetRequestStream()) output.Write(bytes, 0, bytes.Length);
                        response = (HttpWebResponse)request.GetResponse();
                    }
                    catch (WebException ex)
                    {
                        response = ex.Response as HttpWebResponse;
                        if (response == null) throw new GatewayError(502, "network", "连接 Trae 失败，请检查网络");
                    }
                    int status = (int)response.StatusCode;
                    string contentType = response.ContentType ?? "";
                    if (status == 401 && !renewed)
                    {
                        response.Close();
                        Active(tokenUsed);
                        renewed = true;
                        attempt--;
                        continue;
                    }
                    if (status >= 300 || contentType.ToLowerInvariant().Contains("application/json"))
                    {
                        string errorBody = BodyText(response);
                        response.Close();
                        Json parsedError = ParseObject(errorBody);
                        long errorCode = 0; string detail = "";
                        if (parsedError != null) ErrorEventFields(parsedError, out errorCode, out detail);
                        GatewayError httpError = HttpFailure(status, errorBody, owner);
                        if (!MsgIndicatesInputTooLarge(detail) &&
                            (errorCode == 4001 || errorCode == 4023 || errorCode == 1005) &&
                            routeIndex + 1 < candidates.Count)
                        {
                            lastError = httpError;
                            restartRoute = true;
                            break;
                        }
                        throw httpError;
                    }
                    try
                    {
                        DriveChatStream(response, owner, state, reply, stream, route);
                        return;
                    }
                    catch (RetryChatException ex)
                    {
                        if (ex.Refresh && !renewed)
                        {
                            response.Close();
                            owner = Active(tokenUsed);
                            renewed = true;
                            attempt--;
                            continue;
                        }
                        if (ex.NextRoute && routeIndex + 1 < candidates.Count)
                        {
                            lastError = ex.Error;
                            restartRoute = true;
                            break;
                        }
                        throw ex.Error;
                    }
                    finally
                    {
                        try { response.Close(); } catch { }
                    }
                }
            }
            if (lastError != null) throw lastError;
            throw new GatewayError(404, "model_unavailable", "Trae 没有可用的模型通道");
        }
        sealed class RetryChatException : Exception
        {
            internal GatewayError Error;
            internal bool Refresh, NextRoute;
            internal RetryChatException(GatewayError error, bool refresh, bool nextRoute) : base(error.Message)
            { Error = error; Refresh = refresh; NextRoute = nextRoute; }
        }
        static void DriveChatStream(HttpWebResponse response, Json owner, StreamState state, G.Reply reply, bool stream, ChatRoute route)
        {
            StringBuilder content = new StringBuilder();
            using (StreamReader reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8))
            {
                string eventName = "";
                StringBuilder data = new StringBuilder();
                bool running = true;
                while (running)
                {
                    string line = reader.ReadLine();
                    if (line == null)
                    {
                        if (eventName.Length > 0 || data.Length > 0)
                            HandleEvent(eventName, data.ToString(), state, reply, stream, owner, content);
                        break;
                    }
                    if (line.EndsWith("\r", StringComparison.Ordinal)) line = line.Substring(0, line.Length - 1);
                    if (line.Length == 0)
                    {
                        if (eventName.Length == 0 && data.Length == 0) continue;
                        string name = eventName; string text = data.ToString();
                        eventName = ""; data.Length = 0;
                        running = HandleEvent(name, text, state, reply, stream, owner, content);
                        continue;
                    }
                    if (line.StartsWith("event:", StringComparison.Ordinal)) eventName = line.Substring(6).Trim();
                    else if (line.StartsWith("data:", StringComparison.Ordinal)) data.Append(line.Substring(5));
                }
            }
            if (state.HadError)
            {
                reply.LogResponse(content.ToString(), state.Reasoning);
                reply.LogUsage(state.LastUsage);
                return;
            }
            if (!state.SawOutput)
                throw new GatewayError(502, "upstream", "Trae 上游在返回内容前结束，未收到有效回答");
            reply.LogResponse(content.ToString(), state.Reasoning);
            reply.LogUsage(state.LastUsage);
            if (stream)
            {
                Json finalDelta = new Json();
                EmitStreamChunk(reply, state, finalDelta, state.FinishReason ?? "stop", true);
                if (!state.SawDone)
                {
                    reply.Chunk(new Dictionary<string, object> {
                        {"error", new Dictionary<string, object> {
                            {"message", "Trae 上游未给出完成事件即结束，本轮回答可能被截断"}, {"type", "upstream_error"} } }
                    });
                }
                reply.Finish();
            }
            else
            {
                if (!state.SawDone)
                    throw new GatewayError(502, "upstream", "Trae 上游未给出完成事件即结束，本轮回答可能被截断");
                Dictionary<string, object> message = new Dictionary<string, object> {
                    {"role", "assistant"}, {"content", content.ToString()}
                };
                if (state.Reasoning.Length > 0) message["reasoning_content"] = state.Reasoning;
                List<object> choices = new List<object>();
                choices.Add(new Dictionary<string, object> {
                    {"index", 0}, {"message", message}, {"finish_reason", state.FinishReason ?? "stop"}
                });
                Dictionary<string, object> completion = new Dictionary<string, object> {
                    {"id", state.Id}, {"object", "chat.completion"}, {"created", state.Created},
                    {"model", state.Requested}, {"choices", choices}
                };
                if (state.PendingUsage != null) completion["usage"] = state.PendingUsage;
                reply.Send(completion);
            }
        }
        static bool HandleEvent(string eventName, string data, StreamState state, G.Reply reply, bool stream, Json owner, StringBuilder content)
        {
            SoloEvent ev = ParseEvent(eventName, data);
            if (ev.Kind == "other") return true;
            if (ev.Kind == "usage")
            {
                if (ev.Usage != null) { state.PendingUsage = ev.Usage; state.LastUsage = ev.Usage; }
                return true;
            }
            if (ev.Kind == "error")
            {
                TraeErrorKind kind = StreamErrorKind(ev.Code, ev.Message);
                GatewayError error = FromKind(kind, 502, ev.Code, ev.Message, owner);
                if (!state.SawOutput)
                {
                    if (kind == TraeErrorKind.SessionDead) throw new RetryChatException(error, true, false);
                    if ((ev.Code == 4001 || ev.Code == 4023 || ev.Code == 1005) && !MsgIndicatesInputTooLarge(ev.Message))
                        throw new RetryChatException(error, false, true);
                    throw error;
                }
                state.HadError = true;
                if (stream)
                {
                    reply.LogError(502, "solo error code=" + ev.Code + " msg=" + ev.Message);
                    reply.Chunk(new Dictionary<string, object> {
                        {"error", new Dictionary<string, object> {
                            {"message", "solo error code=" + ev.Code + " msg=" + ev.Message}, {"type", "upstream_error"} } }
                    });
                    state.Completed = true;
                    reply.Finish();
                }
                else throw error;
                return false;
            }
            if (ev.Kind == "done")
            {
                state.SawDone = true;
                state.FinishReason = ev.FinishReason;
                state.Completed = true;
                return false;
            }
            if (ev.Kind == "output")
            {
                string responseText = Safe(ev.Response ?? "", owner);
                string reasoning = ReasoningDelta(state, Safe(ev.Reasoning ?? "", owner));
                if (responseText.Length == 0 && reasoning.Length == 0) return true;
                state.SawOutput = true;
                reply.LogFirstToken();
                content.Append(responseText);
                if (content.Length > G.MaxBytes) throw new GatewayError(502, "upstream", "Trae 回复内容过大");
                if (stream)
                {
                    Json delta = new Json();
                    if (responseText.Length > 0) delta["content"] = responseText;
                    if (reasoning.Length > 0) delta["reasoning_content"] = reasoning;
                    EmitStreamChunk(reply, state, delta, null, true);
                }
                return true;
            }
            return true;
        }
        // ---------- credits ----------

        sealed class PackQuota
        {
            internal long? BasicLimit, BonusLimit, FastLimit, CreditsLimit, SoloParallel;
            internal bool SoloEnabled;
            internal bool HasAny()
            {
                return BasicLimit.HasValue || BonusLimit.HasValue || FastLimit.HasValue || CreditsLimit.HasValue;
            }
        }
        sealed class PackUsage
        {
            internal long? BasicAmount, BonusAmount, FastAmount;
            internal double? CreditsAmount;
        }
        sealed class Pack
        {
            internal long ProductType;
            internal long EndTime, StartTime, ExpireTime;
            internal bool IsHide;
            internal long? Status;
            internal PackQuota BaseQuota = new PackQuota(), SubscriptionQuota = new PackQuota(), PackageQuota = new PackQuota();
            internal PackUsage Usage = new PackUsage();
            internal string DisplayDesc = "";
        }
        static PackQuota QuotaOf(Json value)
        {
            PackQuota quota = new PackQuota();
            if (value == null) return quota;
            quota.BasicLimit = NullableLong(value, "basic_usage_limit");
            quota.BonusLimit = NullableLong(value, "bonus_usage_limit");
            quota.FastLimit = NullableLong(value, "premium_model_fast_request_limit");
            quota.CreditsLimit = NullableLong(value, "credits_limit");
            quota.SoloParallel = Positive(value, "solo_agent_parallel_limit");
            foreach (string key in new string[] { "enable_solo_agent", "enable_solo_builder", "enable_solo_coder", "enable_solo_lite", "enable_solo_web" })
                if (Bool(value, key)) quota.SoloEnabled = true;
            return quota;
        }
        static PackUsage UsageOf(Json value)
        {
            PackUsage usage = new PackUsage();
            if (value == null) return usage;
            usage.BasicAmount = NullableLong(value, "basic_usage_amount");
            usage.BonusAmount = NullableLong(value, "bonus_usage_amount");
            usage.FastAmount = NullableLong(value, "premium_model_fast_amount");
            if (Has(value, "credits_amount") && G.Field(value, "credits_amount") != null)
                usage.CreditsAmount = DoubleOf(value, "credits_amount");
            return usage;
        }
        static List<Pack> ParsePacks(Json payload)
        {
            List<Pack> packs = new List<Pack>();
            System.Collections.IList entries = List(payload, "user_entitlement_pack_list");
            if (entries == null) return packs;
            foreach (object raw in entries)
            {
                Json entry = raw as Json;
                if (entry == null) continue;
                Json baseInfo = Obj(entry, "entitlement_base_info") ?? new Json();
                Json extra = Obj(baseInfo, "product_extra") ?? new Json();
                Json subExtra = Obj(extra, "subscription_extra");
                Json pkgExtra = Obj(extra, "package_extra");
                Pack pack = new Pack {
                    ProductType = Long(baseInfo, "product_type", 0),
                    EndTime = Long(baseInfo, "end_time", 0),
                    StartTime = Long(baseInfo, "start_time", 0),
                    ExpireTime = Long(entry, "expire_time", 0),
                    IsHide = Bool(baseInfo, "is_hide"),
                    Status = NullableLong(baseInfo, "status"),
                    BaseQuota = QuotaOf(Obj(baseInfo, "quota")),
                    SubscriptionQuota = QuotaOf(subExtra != null ? Obj(subExtra, "quota") : null),
                    PackageQuota = QuotaOf(pkgExtra != null ? Obj(pkgExtra, "quota") : null),
                    Usage = UsageOf(Obj(entry, "usage")),
                    DisplayDesc = Text(entry, "display_desc")
                };
                packs.Add(pack);
            }
            return packs;
        }
        static PackQuota EffectiveQuota(Pack pack)
        {
            if (pack.BaseQuota.HasAny()) return pack.BaseQuota;
            if (pack.SubscriptionQuota.HasAny()) return pack.SubscriptionQuota;
            return pack.PackageQuota;
        }
        static bool ActivePack(Pack pack) { return pack.ProductType != 3 && !pack.IsHide && pack.Status != 3; }
        static List<Pack> ActivePacks(List<Pack> packs)
        {
            List<Pack> active = new List<Pack>();
            foreach (Pack pack in packs) if (ActivePack(pack)) active.Add(pack);
            return active;
        }
        static long? PackRemain(Pack pack)
        {
            PackQuota quota = EffectiveQuota(pack);
            if (!quota.BasicLimit.HasValue) return null;
            long left = quota.BasicLimit.Value - (pack.Usage.BasicAmount ?? 0);
            if (quota.BonusLimit.HasValue)
            {
                long bonusLeft = quota.BonusLimit.Value - (pack.Usage.BonusAmount ?? 0);
                if (bonusLeft > 0) left += bonusLeft;
            }
            return Math.Max(0, left);
        }
        sealed class FastUsageInfo { internal long Available, Limit, Used; internal bool Unlimited; }
        static FastUsageInfo FastRequestUsage(List<Pack> packs)
        {
            List<Pack> active = ActivePacks(packs);
            if (active.Count == 0) return null;
            bool evidence = false, unlimited = false;
            long limit = 0, used = 0;
            foreach (Pack pack in active)
            {
                PackQuota quota = EffectiveQuota(pack);
                if (quota.FastLimit.HasValue)
                {
                    evidence = true;
                    if (quota.FastLimit.Value == -1) unlimited = true;
                    else limit += quota.FastLimit.Value;
                }
                if (pack.Usage.FastAmount.HasValue) { evidence = true; used += pack.Usage.FastAmount.Value; }
            }
            if (!evidence) return null;
            if (unlimited) return new FastUsageInfo { Available = -1, Limit = -1, Used = used, Unlimited = true };
            return new FastUsageInfo { Available = Math.Max(0, limit - used), Limit = limit, Used = used };
        }
        sealed class CreditsPool { internal long Remain; internal bool Known, Unlimited; }
        static CreditsPool CreditsPoolUsage(List<Pack> packs, bool isCreditsBilling)
        {
            List<Pack> active = ActivePacks(packs);
            bool hasField = false;
            foreach (Pack pack in active) if (EffectiveQuota(pack).CreditsLimit.HasValue) { hasField = true; break; }
            if (!isCreditsBilling && !hasField) return new CreditsPool { Known = false };
            if (active.Count == 0) return new CreditsPool { Known = isCreditsBilling };
            bool unlimited = false;
            long total = 0, limitTotal = 0;
            foreach (Pack pack in active)
            {
                long? limit = EffectiveQuota(pack).CreditsLimit;
                if (!limit.HasValue) continue;
                limitTotal += limit.Value;
                if (limit.Value == -1) { unlimited = true; continue; }
                double used = pack.Usage.CreditsAmount ?? 0;
                double left = Math.Max(0, limit.Value - used);
                total += (long)(left + 0.5);
            }
            if (unlimited) return new CreditsPool { Remain = -1, Known = true, Unlimited = true };
            return new CreditsPool { Remain = total, Known = true };
        }
        sealed class SummaryInfo
        {
            internal string Model = "unknown";
            internal long Remain, FastLimit, FastUsed, Used, Total, EndTime;
            internal bool RemainKnown;
        }
        static Pack SelectActivePack(List<Pack> packs)
        {
            List<Pack> active = ActivePacks(packs);
            if (active.Count == 0) return null;
            foreach (long type in new long[] { 100, 6, 5, 4, 1, 9, 8, 0 })
                foreach (Pack pack in active) if (pack.ProductType == type) return pack;
            return active[0];
        }
        static SummaryInfo Summarize(List<Pack> packs)
        {
            SummaryInfo summary = new SummaryInfo();
            FastUsageInfo fast = FastRequestUsage(packs);
            if (fast != null)
            {
                summary.Model = "fast";
                summary.Remain = fast.Available;
                summary.RemainKnown = true;
                summary.FastLimit = fast.Limit;
                summary.FastUsed = fast.Used;
                return summary;
            }
            Pack selected = SelectActivePack(packs);
            if (selected != null)
            {
                long? remain = PackRemain(selected);
                if (remain.HasValue)
                {
                    summary.Model = "basic";
                    summary.Remain = remain.Value;
                    summary.RemainKnown = true;
                    summary.Used = selected.Usage.BasicAmount ?? 0;
                    summary.Total = EffectiveQuota(selected).BasicLimit ?? 0;
                    summary.EndTime = selected.EndTime;
                    return summary;
                }
            }
            if (selected != null) summary.EndTime = selected.EndTime;
            return summary;
        }
        static string PlanName(List<Pack> packs)
        {
            Pack selected = SelectActivePack(packs);
            if (selected == null) return "Unknown";
            if (selected.DisplayDesc.Length > 0) return selected.DisplayDesc;
            switch (selected.ProductType)
            {
                case 100: return "CNExpress";
                case 6: return "Ultra";
                case 5: return "Pro+";
                case 4: return "Pro+";
                case 1:
                case 9: return "Pro";
                case 8: return "Lite";
                case 0: return "Free";
                default: return "Unknown";
            }
        }
        static string PlanIdentity(Json payload)
        {
            return payload != null ? Text(payload, "user_pay_identity_str") : "";
        }
        static bool IsFreePlan(string plan, string planType)
        {
            string p = (plan ?? "").Trim().ToLowerInvariant();
            string t = (planType ?? "").Trim().ToLowerInvariant();
            return p.Contains("free") || p.Contains("免费") || t.Contains("free") || t.Contains("免费");
        }
        static bool PayCodeOk(Json pay)
        {
            if (pay == null) return false;
            return Long(pay, "code", 0) == 0;
        }
        static long? PickInt(Json payload, bool quotaLayer, string[] keys)
        {
            if (payload == null) return null;
            List<Json> layers = new List<Json>();
            if (quotaLayer)
            {
                Json q = Obj(payload, "quota"); if (q != null) layers.Add(q);
                Json info = Obj(payload, "entitlementInfo");
                if (info != null) { q = Obj(info, "quota"); if (q != null) layers.Add(q); }
            }
            else
            {
                Json d = Obj(payload, "detail"); if (d != null) layers.Add(d);
                Json info = Obj(payload, "entitlementInfo");
                if (info != null) { d = Obj(info, "detail"); if (d != null) layers.Add(d); }
                Json origin = Obj(payload, "originPayStatusData");
                if (origin != null) { d = Obj(origin, "detail"); if (d != null) layers.Add(d); }
            }
            foreach (Json layer in layers)
                foreach (string key in keys)
                {
                    long? value = NullableLong(layer, key);
                    if (value.HasValue) return value;
                }
            return null;
        }
        static bool HasSoloPackage(Json pay)
        {
            if (pay == null) return false;
            List<Json> layers = new List<Json>();
            Json q = Obj(pay, "quota"); if (q != null) layers.Add(q);
            Json info = Obj(pay, "entitlementInfo");
            if (info != null) { q = Obj(info, "quota"); if (q != null) layers.Add(q); }
            foreach (string key in new string[] { "enable_solo_agent", "enable_solo_builder", "enable_solo_coder", "enable_solo_lite", "enable_solo_web" })
                foreach (Json layer in layers)
                    if (Bool(layer, key)) return true;
            return false;
        }
        static Json UgRequest(Json owner, string path, string deviceId, out int status)
        {
            string token = Text(owner, "accessToken");
            Dictionary<string, string> headers = UgHeaders(owner, deviceId, "jwt", token);
            HttpResult result = PostJson(Url(UgHost, path), new Json(), headers, 20000);
            status = result.Status;
            if (status == 401)
            {
                owner = Active(token);
                headers = UgHeaders(owner, deviceId, "jwt", Text(owner, "accessToken"));
                result = PostJson(Url(UgHost, path), new Json(), headers, 20000);
                status = result.Status;
            }
            if (status >= 400) throw HttpFailure(status, result.Body, owner);
            return ParseObject(result.Body) ?? new Json();
        }
        static object Credits()
        {
            Json owner = Active(null);
            int status;
            Json entUsage = UgRequest(owner, EntUsagePath, "", out status);
            owner = Active(null);
            long code; string message;
            ErrorEventFields(entUsage, out code, out message);
            if (code == 1001 || code == 401 || code == 20101)
                throw new GatewayError(401, "login_required", "Trae 登录已失效，请重新登录");
            List<Pack> packs = ParsePacks(entUsage);
            bool isCreditsBilling = Bool(entUsage, "is_credits_billing");
            CreditsPool pool = CreditsPoolUsage(packs, isCreditsBilling);
            SummaryInfo summary = Summarize(packs);
            if (summary.EndTime == 0)
            {
                Pack selected = SelectActivePack(packs);
                if (selected != null) summary.EndTime = selected.EndTime;
            }
            string plan = PlanName(packs);
            Json payStatus = null;
            try
            {
                Dictionary<string, string> payHeaders = UgHeaders(owner, "", "jwt", Text(owner, "accessToken"));
                HttpResult payResult = PostJson(Url(UgHost, PayStatusPath), new Json(), payHeaders, 20000);
                if (payResult.Status < 400)
                {
                    Json parsed = ParseObject(payResult.Body);
                    if (parsed != null && PayCodeOk(parsed)) payStatus = parsed;
                }
            }
            catch { }
            List<object> wallets = new List<object>();
            long? available = null;
            bool unlimited = false;
            string unit = "积分";
            if (pool.Known && pool.Unlimited)
            {
                unlimited = true;
                available = null;
            }
            else if (pool.Known)
            {
                available = pool.Remain;
                unit = "积分";
                long limitTotal = 0;
                foreach (Pack pack in ActivePacks(packs))
                {
                    PackQuota quota = EffectiveQuota(pack);
                    if (quota.CreditsLimit.HasValue && quota.CreditsLimit.Value > 0) limitTotal += quota.CreditsLimit.Value;
                }
                long total = Math.Max(limitTotal, pool.Remain);
                wallets.Add(new Dictionary<string, object> {
                    {"name", "积分池"}, {"remain", pool.Remain}, {"total", total}, {"unit", "积分"}
                });
            }
            else if (summary.Model == "fast" && summary.Remain >= 0)
            {
                available = summary.Remain;
                unit = "次";
                wallets.Add(new Dictionary<string, object> {
                    {"name", "速通次数"}, {"remain", summary.Remain}, {"total", summary.FastLimit}, {"unit", "次"}
                });
            }
            else if (summary.Model == "basic" && summary.RemainKnown)
            {
                available = summary.Remain;
                unit = "额度";
                wallets.Add(new Dictionary<string, object> {
                    {"name", "套餐余量"}, {"remain", summary.Remain}, {"total", summary.Total}, {"unit", "额度"}
                });
            }
            string payType = PlanIdentity(payStatus);
            string subscription = plan + (IsFreePlan(plan, payType) ? " · 免费" : "");
            return new { available, unlimited, unit, wallets, subscription };
        }

        // ---------- checkin ----------

        sealed class CheckinStatus
        {
            internal bool CheckedIn, DidCheckedIn, Enable;
            internal long Credits, ExtraCredits, Code;
            internal string Message = "";
            internal bool DoneToday { get { return CheckedIn || DidCheckedIn; } }
            internal long Awarded { get { return Credits > 0 ? Credits : ExtraCredits; } }
        }
        static CheckinStatus StatusOf(Json payload)
        {
            CheckinStatus status = new CheckinStatus();
            if (payload == null) return status;
            status.CheckedIn = Bool(payload, "checked_in");
            status.DidCheckedIn = Bool(payload, "did_checked_in");
            status.Enable = Bool(payload, "enable");
            status.Credits = Long(payload, "credits", 0);
            status.ExtraCredits = Long(payload, "extra_credits", 0);
            status.Code = Long(payload, "code", 0);
            status.Message = Text(payload, "message", "msg");
            return status;
        }
        static Json UgCheckinPost(Json owner, string path, string deviceId, string scheme)
        {
            Dictionary<string, string> headers = UgHeaders(owner, deviceId, scheme, Text(owner, "accessToken"));
            HttpResult result = PostJson(Url(UgHost, path), new Json(), headers, 20000);
            if (result.Status >= 400) throw HttpFailure(result.Status, result.Body, owner);
            return ParseObject(result.Body) ?? new Json();
        }
        static Json RoundTrip(Json owner, string path, string deviceId)
        {
            string scheme = "jwt";
            for (int tries = 0; tries < 2; tries++)
            {
                Json payload = UgCheckinPost(owner, path, deviceId, scheme);
                long code = Long(payload, "code", 0);
                if (code == 0 || code == 9074 || code == 1001) return payload;
                if (scheme == "bearer") return payload;
                scheme = "bearer";
            }
            return new Json();
        }
        sealed class CheckinRow
        {
            internal bool Success, Already, NeedsReauth;
            internal long Points;
            internal string Message = "";
        }
        static bool NeedsReauth(CheckinStatus status)
        {
            if (status.Code == 1001) return true;
            string msg = status.Message ?? "";
            return msg.Contains("not able to authenticate") || msg.Contains("unable to authenticate");
        }
        static CheckinRow Round(Json owner)
        {
            CheckinRow row = new CheckinRow();
            string variant = Text(owner, "variant"); if (variant.Length == 0) variant = Variant;
            if (variant == "intl" || variant == "solo-intl")
            {
                row.Message = "Trae 国际版没有签到通道（上游无此活动）";
                return row;
            }
            if (Text(owner, "deviceId").Length == 0)
            {
                row.Message = "该账号没有设备标识，请重新登录后再签到";
                return row;
            }
            string deviceId = RandomDigits(16);
            Json beforePayload = RoundTrip(owner, CheckinStatusPath, deviceId);
            CheckinStatus before = StatusOf(beforePayload);
            if (before.Code != 0)
            {
                row.NeedsReauth = NeedsReauth(before);
                row.Message = RejectMessage(before.Code, before.Message);
                return row;
            }
            if (!before.Enable)
            {
                row.Message = "当前没有可领取的签到活动（上游未对该账号开放）";
                return row;
            }
            if (before.DoneToday)
            {
                row.Already = true;
                row.Points = 0;
                row.Message = before.Awarded > 0 ? "今日已签到（当日奖励 " + before.Awarded + " 积分）" : "今日已签到";
                return row;
            }
            Json claimPayload;
            try { claimPayload = RoundTrip(owner, CheckinClaimPath, deviceId); }
            catch (GatewayError e)
            {
                if (e.Status == 401) throw;
                row.Message = "签到请求失败：" + e.Message;
                return row;
            }
            CheckinStatus claim = StatusOf(claimPayload);
            if (claim.Code != 0)
            {
                row.NeedsReauth = NeedsReauth(claim);
                row.Message = RejectMessage(claim.Code, claim.Message);
                return row;
            }
            CheckinStatus after = null;
            try { after = StatusOf(RoundTrip(owner, CheckinStatusPath, deviceId)); }
            catch (GatewayError) { after = null; }
            if (after != null && after.DoneToday)
            {
                long credits, extra;
                if (claim.Credits > 0 || claim.ExtraCredits > 0) { credits = claim.Credits; extra = claim.ExtraCredits; }
                else { credits = after.Credits; extra = after.ExtraCredits; }
                long awarded = credits > 0 ? credits : extra;
                row.Success = true;
                row.Points = awarded;
                row.Message = "签到成功";
                return row;
            }
            if (after != null && NeedsReauth(after))
            {
                row.NeedsReauth = true;
                row.Message = RejectMessage(after.Code, after.Message);
                return row;
            }
            row.Message = "签到返回成功但同设备号回查未确认（服务端静默拒签），请稍后再试";
            return row;
        }
        static string RejectMessage(long code, string message)
        {
            string reason = string.IsNullOrEmpty(message) ? "上游未给文案" : message;
            if (code == 9074)
                return "官方拒绝本次签到（9074）：" + reason + "；本轮不会自动重试，可稍后再点一次签到";
            if (code == 1001)
                return "官方拒绝本次签到（1001）：" + reason + "；需要重新登录";
            return "官方拒绝本次签到（" + code + "）：" + reason;
        }
        static object Checkin()
        {
            lock (Gate)
            {
                Json owner = Active(null);
                CheckinRow row = Round(owner);
                if (row.NeedsReauth && Text(owner, "refreshToken").Length > 0)
                {
                    Json renewed;
                    try { renewed = Active(Text(owner, "accessToken")); }
                    catch (GatewayError)
                    {
                        return new { ok = false, already = false, points = 0L,
                            message = row.Message + "；换发新令牌也失败，请在设置中重新登录 Trae" };
                    }
                    try { row = Round(renewed); }
                    catch (GatewayError e)
                    {
                        if (e.Status == 401) throw new GatewayError(401, "login_required", "Trae 登录已失效，请重新登录");
                        throw;
                    }
                }
                return new { ok = row.Success, already = row.Already, points = row.Points, message = row.Message };
            }
        }
        static object Rewards(string route, Json body)
        {
            if (route == "GET rewards") return new { tasks = new object[0] };
            throw new GatewayError(404, "route", "Trae 账号暂不支持此权益操作");
        }

        // ---------- routing ----------

        internal static void Route(string route, Json body, G.Reply reply)
        {
            try
            {
                object result;
                switch (route)
                {
                    case "GET account":
                    case "POST login/start":
                    case "GET login/poll":
                    case "POST logout":
                        result = Login(route); break;
                    case "GET v1/models": result = Models(); break;
                    case "GET credits": result = Credits(); break;
                    case "POST checkin": result = Checkin(); break;
                    case "GET rewards":
                    case "POST rewards/accept":
                    case "POST rewards/claim":
                        result = Rewards(route, body); break;
                    case "POST v1/chat/completions": Chat(body, reply); return;
                    default: throw new GatewayError(404, "route", "接口不存在");
                }
                if (route != "POST login/start")
                {
                    Json owner = Account;
                    string text = G.Encode(result);
                    // Never return raw credentials or device private keys.
                    Safe(text, owner);
                    reply.Send(result);
                }
                else reply.Send(result);
            }
            catch (GatewayError) { throw; }
            catch (Exception)
            {
                throw new GatewayError(502, "unavailable", "Trae 网关请求失败，请检查网络和账号状态");
            }
        }
    }
}
