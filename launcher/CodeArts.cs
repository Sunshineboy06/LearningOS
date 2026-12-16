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
    static class CodeArts
    {
        const string Provider = "codearts";
        const string SnapHost = "snap-access.cn-north-4.myhuaweicloud.com";
        const string StsHost = "sts.cn-north-4.myhuaweicloud.com";
        const string BenefitHost = "opengw.developer.huaweicloud.com";
        const string LoginBase = "https://codearts.huaweicloud.com";
        const string ClientId = "vscode-codebot";
        const string PluginName = "snap_vscode";
        const string PluginVersion = "26.9.101";
        const string Language = "en-us";
        const string ClientVersion = "Vscode_26.9.101";
        const string TokenPath = "/v1/oauth2/tokens";
        const string IdentityPath = "/v5/caller-identity";
        const string CallbackPath = "/oauth/callback";
        const long RefreshLeadMs = 15L * 60 * 1000;
        const long MaxOutputTokens = 65536;
        const int DefaultSessionLimit = 3;
        const string EmptySha256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
        const long CatalogTtlMs = 3600000;
        const long LedgerVersion = 2;
        static readonly object Gate = new object();
        static Json accounts;
        static LoginFlow flow;
        static Json catalogFor;
        static long catalogAt;
        static List<object> catalogModels;
        static Dictionary<string, ModelMeta> modelMeta;
        static Dictionary<string, int> activeSessions = new Dictionary<string, int>();

        static Json Accounts { get { return accounts ?? (accounts = G.Load()); } }
        static Json Account { get { return G.Obj(Accounts, Provider); } }

        sealed class ModelMeta
        {
            internal string Id, Name;
            internal bool Benefit;
            internal long MaxOutput;
        }
        sealed class LoginFlow
        {
            internal string Verifier, Challenge, TicketId, CallbackUrl, AuthUrl, DpopBlob, DpopX, DpopY;
            internal long Deadline;
            internal TcpListener Listener;
            internal volatile bool Cancelled;
            internal bool Resolved, Done, Failed;
            internal string Query, Secret, ErrorCode, ErrorMessage;
            internal int ErrorStatus;
        }
        sealed class HttpResult
        {
            internal int Status;
            internal string Body;
        }
        sealed class Campaign
        {
            internal object RawId;
            internal string Key, Kind, Title, Status, BenefitUnit;
            internal bool Claimable;
            internal double BenefitAmount;
            internal bool IsConfirmed() { return !Claimable && (Status == "CONFIRMED" || Status == "CONSUMED"); }
            internal bool HasWork() { return Claimable || Status == "CLAIMED"; }
        }
        sealed class ChatLease
        {
            internal string Key, Id;
            internal Json Credential;
            internal Timer Timer;
            internal object Sync = new object();
            internal bool Stopping, Stopped, Sending;
        }

        // ---------- helpers ----------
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
        static double DoubleOf(Json obj, string key)
        {
            object value = G.Field(obj, key);
            if (value == null) return 0;
            double number;
            if (Double.TryParse(value.ToString(), NumberStyles.Any, CultureInfo.InvariantCulture, out number)) return number;
            return 0;
        }
        static bool Bool(Json obj, string key) { return obj != null && Object.Equals(G.Field(obj, key), true); }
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
        static string Base64Url(byte[] bytes) { return Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_'); }
        static string Base64Url(byte[] bytes, int offset, int count)
        {
            byte[] slice = new byte[count];
            Buffer.BlockCopy(bytes, offset, slice, 0, count);
            return Base64Url(slice);
        }
        static byte[] DecodeBase64Url(string value)
        {
            string text = value.Replace('-', '+').Replace('_', '/');
            switch (text.Length % 4) { case 2: text += "=="; break; case 3: text += "="; break; }
            return Convert.FromBase64String(text);
        }
        static string RandomHex(int bytes)
        {
            byte[] data = new byte[bytes];
            using (RNGCryptoServiceProvider rng = new RNGCryptoServiceProvider()) rng.GetBytes(data);
            StringBuilder text = new StringBuilder(bytes * 2);
            foreach (byte b in data) text.Append(b.ToString("x2", CultureInfo.InvariantCulture));
            return text.ToString();
        }
        static byte[] RandomBytes(int count)
        {
            byte[] data = new byte[count];
            using (RNGCryptoServiceProvider rng = new RNGCryptoServiceProvider()) rng.GetBytes(data);
            return data;
        }
        static byte[] Sha256Bytes(byte[] data)
        {
            using (SHA256 sha = SHA256.Create()) return sha.ComputeHash(data);
        }
        static string Sha256Hex(byte[] data)
        {
            byte[] hash = Sha256Bytes(data);
            StringBuilder hex = new StringBuilder(hash.Length * 2);
            foreach (byte b in hash) hex.Append(b.ToString("x2", CultureInfo.InvariantCulture));
            return hex.ToString();
        }
        static byte[] HmacSha256(byte[] key, byte[] data)
        {
            using (HMACSHA256 hmac = new HMACSHA256(key)) return hmac.ComputeHash(data);
        }
        static string HmacHex(byte[] key, string text)
        {
            byte[] hash = HmacSha256(key, Encoding.UTF8.GetBytes(text));
            StringBuilder hex = new StringBuilder(hash.Length * 2);
            foreach (byte b in hash) hex.Append(b.ToString("x2", CultureInfo.InvariantCulture));
            return hex.ToString();
        }
        static string TrimTo300(string text) { return TrimTo(text, 300); }
        static string Clean(string text, Json owner)
        {
            string value = text ?? "";
            if (owner != null)
                foreach (string key in new string[] { "accessKeyId", "secretAccessKey", "securityToken", "refreshToken", "codeVerifier", "dpopBlob" })
                {
                    string secret = Text(owner, key);
                    if (secret.Length > 6) value = value.Replace(secret, "***");
                }
            return TrimTo(value, 300);
        }
        static string Safe(string text, Json owner)
        {
            if (owner != null)
                foreach (string key in new string[] { "accessKeyId", "secretAccessKey", "securityToken", "refreshToken", "codeVerifier", "dpopBlob" })
                {
                    string secret = Text(owner, key);
                    if (secret.Length > 8 && text != null && text.Contains(secret))
                        throw new GatewayError(502, "private_data", "平台回复包含敏感字段，已阻止显示");
                }
            return text ?? "";
        }
        static string FormEncode(string value)
        {
            foreach (byte b in Encoding.UTF8.GetBytes(value ?? ""))
            {
                if ((b >= 'A' && b <= 'Z') || (b >= 'a' && b <= 'z') || (b >= '0' && b <= '9') ||
                    b == '-' || b == '_' || b == '.' || b == '~') continue;
            }
            StringBuilder outText = new StringBuilder();
            foreach (byte b in Encoding.UTF8.GetBytes(value ?? ""))
            {
                if ((b >= 'A' && b <= 'Z') || (b >= 'a' && b <= 'z') || (b >= '0' && b <= '9') ||
                    b == '-' || b == '_' || b == '.' || b == '~') outText.Append((char)b);
                else if (b == ' ') outText.Append('+');
                else outText.Append('%').Append(b.ToString("X2", CultureInfo.InvariantCulture));
            }
            return outText.ToString();
        }
        // JS encodeURIComponent unreserved set used by the CodeArts signer/authorize URL.
        static bool JsUnreserved(byte b)
        {
            return (b >= 'A' && b <= 'Z') || (b >= 'a' && b <= 'z') || (b >= '0' && b <= '9') ||
                b == '-' || b == '_' || b == '.' || b == '!' || b == '~' || b == '*' || b == '\'' || b == '(' || b == ')';
        }
        static string JsEncode(string value)
        {
            StringBuilder outText = new StringBuilder();
            foreach (byte b in Encoding.UTF8.GetBytes(value ?? ""))
            {
                if (JsUnreserved(b)) outText.Append((char)b);
                else outText.Append('%').Append(b.ToString("X2", CultureInfo.InvariantCulture));
            }
            return outText.ToString();
        }
        static string QueryUnescape(string value, bool plusIsSpace)
        {
            List<byte> bytes = new List<byte>();
            for (int i = 0; i < value.Length;)
            {
                char ch = value[i];
                if (ch == '%')
                {
                    if (i + 2 >= value.Length) return null;
                    int hi = HexValue(value[i + 1]), lo = HexValue(value[i + 2]);
                    if (hi < 0 || lo < 0) return null;
                    bytes.Add((byte)((hi << 4) | lo));
                    i += 3;
                }
                else if (ch == '+' && plusIsSpace) { bytes.Add((byte)' '); i++; }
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
        static string NormalizeRfc3339(string text, out long ms)
        {
            ms = 0;
            string value = (text ?? "").Trim();
            if (value.Length == 0) return "";
            DateTimeOffset parsed;
            if (!DateTimeOffset.TryParse(value, CultureInfo.InvariantCulture,
                DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out parsed)) return "";
            DateTime utc = parsed.UtcDateTime;
            ms = (long)((utc - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds);
            return value;
        }
        static long ExpiryMs(Json a)
        {
            string text = Text(a, "expiresAt");
            long ms;
            NormalizeRfc3339(text, out ms);
            return ms;
        }
        static bool NeedsRefresh(Json a, long leadMs)
        {
            if (Text(a, "securityToken").Length == 0 || Text(a, "accessKeyId").Length == 0 || Text(a, "secretAccessKey").Length == 0) return false;
            string expires = Text(a, "expiresAt");
            if (expires.Length == 0) return false;
            long ms;
            NormalizeRfc3339(expires, out ms);
            if (ms <= 0) return true;
            return ms <= G.Now + leadMs;
        }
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
        static string BaseUrl() { return Url(SnapHost, ""); }
        static string TokenUrl() { return Url(StsHost, TokenPath); }
        static string IdentityUrl() { return Url(StsHost, IdentityPath); }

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

        // ---------- DPoP (ES256) ----------
        static void GenerateDpopKey(out string blob, out string x, out string y)
        {
            try
            {
                CngKeyCreationParameters parameters = new CngKeyCreationParameters();
                parameters.ExportPolicy = CngExportPolicies.AllowPlaintextExport;
                parameters.Provider = CngProvider.MicrosoftSoftwareKeyStorageProvider;
                using (CngKey key = CngKey.Create(CngAlgorithm.ECDsaP256, null, parameters))
                {
                    byte[] privateBlob = key.Export(CngKeyBlobFormat.EccPrivateBlob);
                    byte[] publicBlob = key.Export(CngKeyBlobFormat.EccPublicBlob);
                    int cbKey = BitConverter.ToInt32(publicBlob, 4);
                    if (cbKey <= 0 || cbKey > 64 || publicBlob.Length < 8 + cbKey * 2) throw new CryptographicException();
                    blob = Convert.ToBase64String(privateBlob);
                    x = Base64Url(publicBlob, 8, cbKey);
                    y = Base64Url(publicBlob, 8 + cbKey, cbKey);
                }
            }
            catch (Exception)
            {
                throw new GatewayError(502, "device_key", "生成 CodeArts DPoP 密钥失败");
            }
        }
        static byte[] EcdsaSignRaw(string blobBase64, byte[] hash)
        {
            byte[] blob = Convert.FromBase64String(blobBase64);
            using (CngKey key = CngKey.Import(blob, CngKeyBlobFormat.EccPrivateBlob))
            using (ECDsaCng ecdsa = new ECDsaCng(key))
            {
                byte[] signature = ecdsa.SignHash(hash);
                if (signature.Length == 64) return signature;
                return DerSignatureToRaw(signature);
            }
        }
        static byte[] DerSignatureToRaw(byte[] der)
        {
            if (der.Length < 8 || der[0] != 0x30) throw new CryptographicException();
            int offset = 2;
            if ((der[1] & 0x80) != 0) offset = 2 + (der[1] & 0x7f);
            if (offset >= der.Length || der[offset] != 0x02) throw new CryptographicException();
            int rLen = der[offset + 1];
            byte[] r = new byte[rLen];
            Buffer.BlockCopy(der, offset + 2, r, 0, rLen);
            offset += 2 + rLen;
            if (offset >= der.Length || der[offset] != 0x02) throw new CryptographicException();
            int sLen = der[offset + 1];
            byte[] s = new byte[sLen];
            Buffer.BlockCopy(der, offset + 2, s, 0, sLen);
            byte[] raw = new byte[64];
            CopyPadded(r, raw, 0);
            CopyPadded(s, raw, 32);
            return raw;
        }
        static void CopyPadded(byte[] source, byte[] target, int offset)
        {
            int start = 0;
            while (start < source.Length - 1 && source[start] == 0) start++;
            int length = Math.Min(32, source.Length - start);
            Buffer.BlockCopy(source, source.Length - length, target, offset + 32 - length, length);
        }
        static string JsonEscape(string value)
        {
            StringBuilder sb = new StringBuilder();
            foreach (char ch in value ?? "")
            {
                if (ch == '\\') sb.Append("\\\\");
                else if (ch == '"') sb.Append("\\\"");
                else if (ch == '\n') sb.Append("\\n");
                else if (ch == '\r') sb.Append("\\r");
                else sb.Append(ch);
            }
            return sb.ToString();
        }
        static string DpopProof(Json account, string method, string url)
        {
            string blob = Text(account, "dpopBlob"), x = Text(account, "dpopX"), y = Text(account, "dpopY");
            if (blob.Length == 0 || x.Length == 0 || y.Length == 0)
                throw new GatewayError(401, "login_required", "CodeArts DPoP 密钥缺失，请重新登录");
            string header = "{\"alg\":\"ES256\",\"typ\":\"dpop+jwt\",\"jwk\":{\"kty\":\"EC\",\"crv\":\"P-256\",\"x\":\"" + x + "\",\"y\":\"" + y + "\"}}";
            string payload = "{\"htm\":\"" + method.ToUpperInvariant() + "\",\"htu\":\"" + JsonEscape(url) + "\",\"iat\":" +
                (G.Now / 1000).ToString(CultureInfo.InvariantCulture) + ",\"jti\":\"" + RandomHex(32) + "\"}";
            string input = Base64Url(Encoding.UTF8.GetBytes(header)) + "." + Base64Url(Encoding.UTF8.GetBytes(payload));
            byte[] hash = Sha256Bytes(Encoding.ASCII.GetBytes(input));
            return input + "." + Base64Url(EcdsaSignRaw(blob, hash));
        }

        // ---------- SDK-HMAC-SHA256 signing ----------
        sealed class HeaderBag
        {
            internal List<KeyValuePair<string, string>> Items = new List<KeyValuePair<string, string>>();
            internal void Set(string name, string value)
            {
                for (int i = 0; i < Items.Count; i++)
                    if (string.Equals(Items[i].Key, name, StringComparison.OrdinalIgnoreCase))
                    {
                        Items[i] = new KeyValuePair<string, string>(Items[i].Key, value ?? "");
                        return;
                    }
                Items.Add(new KeyValuePair<string, string>(name, value ?? ""));
            }
            internal bool Contains(string name)
            {
                foreach (KeyValuePair<string, string> item in Items)
                    if (string.Equals(item.Key, name, StringComparison.OrdinalIgnoreCase)) return true;
                return false;
            }
            internal string ValueOf(string name)
            {
                foreach (KeyValuePair<string, string> item in Items)
                    if (string.Equals(item.Key, name, StringComparison.OrdinalIgnoreCase)) return item.Value;
                return "";
            }
        }
        static byte[] PathUnescapeBytes(string raw)
        {
            List<byte> bytes = new List<byte>();
            for (int i = 0; i < raw.Length;)
            {
                char ch = raw[i];
                if (ch == '%')
                {
                    if (i + 2 >= raw.Length) throw new GatewayError(500, "sign", "签名地址路径转义非法");
                    int hi = HexValue(raw[i + 1]), lo = HexValue(raw[i + 2]);
                    if (hi < 0 || lo < 0) throw new GatewayError(500, "sign", "签名地址路径转义非法");
                    bytes.Add((byte)((hi << 4) | lo));
                    i += 3;
                }
                else
                {
                    int length = Char.IsHighSurrogate(ch) && i + 1 < raw.Length ? 2 : 1;
                    bytes.AddRange(Encoding.UTF8.GetBytes(raw.Substring(i, length)));
                    i += length;
                }
            }
            return bytes.ToArray();
        }
        static string EncodeBytes(byte[] bytes)
        {
            StringBuilder sb = new StringBuilder();
            foreach (byte b in bytes)
            {
                if (JsUnreserved(b)) sb.Append((char)b);
                else sb.Append('%').Append(b.ToString("X2", CultureInfo.InvariantCulture));
            }
            return sb.ToString();
        }
        static string CanonicalUri(byte[] path)
        {
            if (path.Length == 0) return "/";
            List<byte> segment = new List<byte>();
            List<string> segments = new List<string>();
            foreach (byte b in path)
            {
                if (b == '/')
                {
                    segments.Add(EncodeBytes(segment.ToArray()));
                    segment.Clear();
                }
                else segment.Add(b);
            }
            segments.Add(EncodeBytes(segment.ToArray()));
            string escaped = string.Join("/", segments.ToArray());
            if (!escaped.EndsWith("/", StringComparison.Ordinal)) escaped += "/";
            return escaped;
        }
        static int CompareBytes(byte[] a, byte[] b)
        {
            int length = Math.Min(a.Length, b.Length);
            for (int i = 0; i < length; i++)
                if (a[i] != b[i]) return a[i] < b[i] ? -1 : 1;
            return a.Length.CompareTo(b.Length);
        }
        static string CanonicalQuery(string rawQuery)
        {
            if (string.IsNullOrEmpty(rawQuery)) return "";
            List<KeyValuePair<string, KeyValuePair<byte[], byte[]>>> pairs = new List<KeyValuePair<string, KeyValuePair<byte[], byte[]>>>();
            foreach (string part in rawQuery.Split('&'))
            {
                if (part.Length == 0 || part.IndexOf(';') >= 0) continue;
                string keyRaw = part, valueRaw = "";
                int eq = part.IndexOf('=');
                if (eq >= 0) { keyRaw = part.Substring(0, eq); valueRaw = part.Substring(eq + 1); }
                string key = QueryUnescape(keyRaw, true), value = QueryUnescape(valueRaw, true);
                if (key == null || value == null) continue;
                byte[] keyBytes = Encoding.UTF8.GetBytes(key), valueBytes = Encoding.UTF8.GetBytes(value);
                string encKey = EncodeBytes(keyBytes);
                pairs.Add(new KeyValuePair<string, KeyValuePair<byte[], byte[]>>(encKey, new KeyValuePair<byte[], byte[]>(keyBytes, valueBytes)));
            }
            pairs.Sort(delegate(KeyValuePair<string, KeyValuePair<byte[], byte[]>> a, KeyValuePair<string, KeyValuePair<byte[], byte[]>> b)
            {
                int byKey = string.CompareOrdinal(a.Key, b.Key);
                if (byKey != 0) return byKey;
                return CompareBytes(a.Value.Value, b.Value.Value);
            });
            List<string> rendered = new List<string>();
            foreach (KeyValuePair<string, KeyValuePair<byte[], byte[]>> pair in pairs)
                rendered.Add(pair.Key + "=" + EncodeBytes(pair.Value.Value));
            return string.Join("&", rendered.ToArray());
        }
        static List<KeyValuePair<string, string>> SignRequest(string method, string url, List<KeyValuePair<string, string>> inputHeaders,
            byte[] body, Json credential, bool includeHost, bool domainless)
        {
            string ak = Text(credential, "accessKeyId"), sk = Text(credential, "secretAccessKey");
            string sts = Text(credential, "securityToken"), domainId = domainless ? "" : Text(credential, "domainId");
            if (ak.Length == 0 || sk.Length == 0) throw new GatewayError(501, "signed", "CodeArts 凭据不完整，无法签名");
            HeaderBag bag = new HeaderBag();
            if (inputHeaders != null)
                foreach (KeyValuePair<string, string> pair in inputHeaders) bag.Set(pair.Key, pair.Value);
            if (sts.Length > 0) bag.Set("X-Security-Token", sts);
            if (domainId.Length > 0) bag.Set("X-Domain-Id", domainId);
            if (!bag.Contains("X-Sdk-Date")) bag.Set("X-Sdk-Date", DateTime.UtcNow.ToString("yyyyMMdd'T'HHmmss'Z'", CultureInfo.InvariantCulture));
            string scheme, authority, rawPath, rawQuery;
            SplitUrl(url, out scheme, out authority, out rawPath, out rawQuery);
            if (includeHost && !bag.Contains("Host")) bag.Set("Host", authority);
            string date = bag.ValueOf("X-Sdk-Date").Trim();
            List<KeyValuePair<string, string>> canonical = new List<KeyValuePair<string, string>>();
            foreach (KeyValuePair<string, string> item in bag.Items)
                canonical.Add(new KeyValuePair<string, string>(item.Key.ToLowerInvariant(), (item.Value ?? "").Trim()));
            canonical.Sort(delegate(KeyValuePair<string, string> a, KeyValuePair<string, string> b) { return string.CompareOrdinal(a.Key, b.Key); });
            StringBuilder canonicalHeaders = new StringBuilder();
            List<string> signedNames = new List<string>();
            foreach (KeyValuePair<string, string> item in canonical)
            {
                canonicalHeaders.Append(item.Key).Append(':').Append(item.Value).Append('\n');
                signedNames.Add(item.Key);
            }
            string signedHeaders = string.Join(";", signedNames.ToArray());
            string payloadHash = Sha256Hex(body ?? new byte[0]);
            string overrideHash = bag.ValueOf("X-Sdk-Content-Sha256").Trim();
            if (overrideHash.Length > 0) payloadHash = overrideHash;
            else if (method != "PUT" && method != "PATCH" && method != "POST") payloadHash = EmptySha256;
            string canonicalRequest = method + "\n" + CanonicalUri(PathUnescapeBytes(rawPath)) + "\n" + CanonicalQuery(rawQuery) + "\n" +
                canonicalHeaders.ToString() + "\n" + signedHeaders + "\n" + payloadHash;
            string stringToSign = "SDK-HMAC-SHA256\n" + date + "\n" + Sha256Hex(Encoding.UTF8.GetBytes(canonicalRequest));
            string signature = HmacHex(Encoding.UTF8.GetBytes(sk), stringToSign);
            bag.Set("Authorization", "SDK-HMAC-SHA256 Access=" + ak + ", SignedHeaders=" + signedHeaders + ", Signature=" + signature);
            return bag.Items;
        }
        static void SplitUrl(string url, out string scheme, out string authority, out string rawPath, out string rawQuery)
        {
            int schemeIndex = url.IndexOf("://", StringComparison.Ordinal);
            if (schemeIndex <= 0) throw new GatewayError(500, "sign", "签名地址缺少协议");
            scheme = url.Substring(0, schemeIndex);
            string rest = url.Substring(schemeIndex + 3);
            int endAuthority = rest.Length;
            foreach (char ch in new char[] { '/', '?', '#' })
            {
                int idx = rest.IndexOf(ch);
                if (idx >= 0 && idx < endAuthority) endAuthority = idx;
            }
            authority = rest.Substring(0, endAuthority);
            if (authority.Length == 0) throw new GatewayError(500, "sign", "签名地址缺少主机");
            string tail = rest.Substring(endAuthority);
            int hash = tail.IndexOf('#');
            if (hash >= 0) tail = tail.Substring(0, hash);
            int q = tail.IndexOf('?');
            if (q >= 0) { rawPath = tail.Substring(0, q); rawQuery = tail.Substring(q + 1); }
            else { rawPath = tail; rawQuery = ""; }
        }

        // ---------- HTTP ----------
        static HttpWebResponse OpenResponse(string method, string url, List<KeyValuePair<string, string>> headers, byte[] body, int timeout, int readTimeout)
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
            req.Method = method;
            req.AllowAutoRedirect = false;
#if GATEWAY_TEST
            req.Proxy = null;
#endif
            req.Timeout = timeout;
            req.ReadWriteTimeout = readTimeout;
            try { req.ServicePoint.Expect100Continue = false; } catch { }
            if (headers != null)
            {
                foreach (KeyValuePair<string, string> pair in headers)
                {
                    string name = pair.Key, value = pair.Value ?? "";
                    if (string.Equals(name, "Accept", StringComparison.OrdinalIgnoreCase)) req.Accept = value;
                    else if (string.Equals(name, "Content-Type", StringComparison.OrdinalIgnoreCase)) req.ContentType = value;
                    else if (string.Equals(name, "User-Agent", StringComparison.OrdinalIgnoreCase)) req.UserAgent = value;
                    else if (string.Equals(name, "Referer", StringComparison.OrdinalIgnoreCase)) req.Referer = value;
                    else if (string.Equals(name, "Host", StringComparison.OrdinalIgnoreCase)) req.Host = value;
                    else if (value.Length > 0) req.Headers[name] = value;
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
                HttpWebResponse response = ex.Response as HttpWebResponse;
                if (response != null) return response;
                throw new GatewayError(502, "network", "连接 CodeArts 失败，请检查网络");
            }
        }
        static HttpResult SendHttp(string method, string url, List<KeyValuePair<string, string>> headers, byte[] body, int timeout)
        {
            using (HttpWebResponse res = OpenResponse(method, url, headers, body, timeout, timeout))
            {
                return new HttpResult { Status = (int)res.StatusCode, Body = ReadAll(res) };
            }
        }
        static string ReadAll(HttpWebResponse res)
        {
            try
            {
                using (StreamReader reader = new StreamReader(res.GetResponseStream(), Encoding.UTF8)) return reader.ReadToEnd();
            }
            catch { return ""; }
        }
        static byte[] FormBody(List<KeyValuePair<string, string>> form)
        {
            List<string> parts = new List<string>();
            foreach (KeyValuePair<string, string> pair in form) parts.Add(FormEncode(pair.Key) + "=" + FormEncode(pair.Value));
            return Encoding.UTF8.GetBytes(string.Join("&", parts.ToArray()));
        }

        // ---------- token exchange / refresh ----------
        static Json ParseTokenRecord(string body, string previousRefresh)
        {
            Json root = ParseObject(body);
            if (root == null) throw new GatewayError(502, "token", "CodeArts 令牌响应不是合法 JSON");
            Json creds = Obj(root, "credentials") ?? new Json();
            Func<string, string> read = delegate(string key)
            {
                string value = G.Str(creds, key);
                if (value.Length == 0) value = G.Str(root, key);
                return value.Trim();
            };
            string ak = read("access_key_id"), sk = read("secret_access_key"), sts = read("security_token"), refresh = read("refresh_token");
            if (ak.Length == 0 || sk.Length == 0) throw new GatewayError(502, "token", "CodeArts 令牌响应缺少 access_key_id / secret_access_key");
            if (sts.Length == 0) throw new GatewayError(502, "token", "CodeArts 令牌响应缺少 security_token");
            if (refresh.Length == 0) refresh = previousRefresh;
            if (refresh.Length == 0) throw new GatewayError(502, "token", "CodeArts 令牌响应没有 refresh token，无法续期，请重新登录");
            return new Json {
                {"accessKeyId", ak}, {"secretAccessKey", sk}, {"securityToken", sts},
                {"expiresAt", read("expiration")}, {"refreshToken", refresh}
            };
        }
        static string TokenErrorDetail(string body, string fallback)
        {
            Json parsed = ParseObject(body);
            if (parsed != null)
            {
                string detail = Text(parsed, "error_description", "error", "message", "error_msg");
                if (detail.Length > 0) return detail;
            }
            return TrimTo300(fallback);
        }
        static string RedactTokenDetail(string detail, List<KeyValuePair<string, string>> form, Json account)
        {
            string result = detail ?? "";
            if (form != null)
                foreach (KeyValuePair<string, string> pair in form)
                    if (!string.IsNullOrEmpty(pair.Value) && pair.Value.Length > 5) result = result.Replace(pair.Value, "***");
            if (account != null)
                foreach (string key in new string[] { "accessKeyId", "secretAccessKey", "securityToken", "refreshToken", "codeVerifier", "dpopBlob" })
                {
                    string secret = Text(account, key);
                    if (secret.Length > 6) result = result.Replace(secret, "***");
                }
            return TrimTo(result, 300);
        }
        static Json ExchangeCode(string code, LoginFlow pending)
        {
            List<KeyValuePair<string, string>> form = new List<KeyValuePair<string, string>> {
                new KeyValuePair<string, string>("client_id", ClientId),
                new KeyValuePair<string, string>("code", (code ?? "").Trim()),
                new KeyValuePair<string, string>("code_verifier", pending.Verifier),
                new KeyValuePair<string, string>("grant_type", "authorization_code"),
                new KeyValuePair<string, string>("redirect_uri", pending.CallbackUrl)
            };
            string url = TokenUrl();
            Json keyAccount = new Json { {"dpopBlob", pending.DpopBlob}, {"dpopX", pending.DpopX}, {"dpopY", pending.DpopY} };
            string proof;
            try { proof = DpopProof(keyAccount, "POST", url); }
            catch (GatewayError e) { throw new GatewayError(500, "dpop", e.Message); }
            List<KeyValuePair<string, string>> headers = new List<KeyValuePair<string, string>> {
                new KeyValuePair<string, string>("Content-Type", "application/x-www-form-urlencoded"),
                new KeyValuePair<string, string>("Accept", "application/json"),
                new KeyValuePair<string, string>("DPoP", proof)
            };
            HttpResult result = SendHttp("POST", url, headers, FormBody(form), 30000);
            if (result.Status < 200 || result.Status >= 300)
            {
                string detail = RedactTokenDetail(TokenErrorDetail(result.Body, result.Body), form, null);
                throw new GatewayError(result.Status >= 400 && result.Status < 500 ? result.Status : 502, "token",
                    "CodeArts 令牌请求被拒（HTTP " + result.Status + "）：" + detail);
            }
            Json token = ParseTokenRecord(result.Body, "");
            Json account = new Json {
                {"accessKeyId", Text(token, "accessKeyId")}, {"secretAccessKey", Text(token, "secretAccessKey")},
                {"securityToken", Text(token, "securityToken")}, {"expiresAt", Text(token, "expiresAt")},
                {"refreshToken", Text(token, "refreshToken")}, {"domainId", ""}, {"userId", ""}, {"userName", ""},
                {"loginType", "WEB"}, {"clientId", ClientId}, {"codeVerifier", pending.Verifier},
                {"codeChallenge", pending.Challenge}, {"codeChallengeMethod", "SHA-256"},
                {"dpopBlob", pending.DpopBlob}, {"dpopX", pending.DpopX}, {"dpopY", pending.DpopY}
            };
            string[] identity = IdentityFromRefreshToken(Text(account, "refreshToken"));
            if (identity != null)
            {
                account["domainId"] = identity[0]; account["userId"] = identity[1]; account["userName"] = identity[2];
            }
            else
            {
                string[] caller = FetchCallerIdentity(account);
                if (caller != null)
                {
                    account["domainId"] = caller[0]; account["userId"] = caller[1]; account["userName"] = caller[2];
                }
            }
            return account;
        }
        static Json RefreshOnce(Json account)
        {
            string refresh = Text(account, "refreshToken"), verifier = Text(account, "codeVerifier");
            if (refresh.Length == 0 || verifier.Length == 0)
                throw new GatewayError(400, "refresh_token_expired", "CodeArts 凭据缺少续期材料（refresh token / PKCE），请重新登录");
            string clientId = Text(account, "clientId");
            if (clientId.Length == 0) clientId = ClientId;
            List<KeyValuePair<string, string>> form = new List<KeyValuePair<string, string>> {
                new KeyValuePair<string, string>("client_id", clientId),
                new KeyValuePair<string, string>("code_verifier", verifier),
                new KeyValuePair<string, string>("grant_type", "refresh_token"),
                new KeyValuePair<string, string>("refresh_token", refresh.Trim())
            };
            string url = TokenUrl();
            string proof;
            try { proof = DpopProof(account, "POST", url); }
            catch (GatewayError e) { throw new GatewayError(500, "dpop", e.Message); }
            List<KeyValuePair<string, string>> headers = new List<KeyValuePair<string, string>> {
                new KeyValuePair<string, string>("Content-Type", "application/x-www-form-urlencoded"),
                new KeyValuePair<string, string>("Accept", "application/json"),
                new KeyValuePair<string, string>("DPoP", proof)
            };
            HttpResult result = SendHttp("POST", url, headers, FormBody(form), 30000);
            if (result.Status < 200 || result.Status >= 300)
            {
                Json errorObj = ParseObject(result.Body);
                if (result.Status == 400 && errorObj != null && Text(errorObj, "error_code") == "STS5.1806")
                {
                    string msg = Text(errorObj, "error_msg");
                    if (string.Equals(msg, "invalid refresh token: 'refresh code has expired'", StringComparison.OrdinalIgnoreCase))
                        throw new GatewayError(400, "refresh_token_expired", "CodeArts 登录授权已到期，请重新登录。");
                }
                string detail = RedactTokenDetail(TokenErrorDetail(result.Body, result.Body), form, account);
                throw new GatewayError(result.Status >= 400 && result.Status < 500 ? result.Status : 502, "token",
                    "CodeArts 令牌请求被拒（HTTP " + result.Status + "）：" + detail);
            }
            Json token = ParseTokenRecord(result.Body, refresh);
            Json fresh = new Json(account);
            fresh["accessKeyId"] = Text(token, "accessKeyId");
            fresh["secretAccessKey"] = Text(token, "secretAccessKey");
            fresh["securityToken"] = Text(token, "securityToken");
            fresh["expiresAt"] = Text(token, "expiresAt");
            fresh["refreshToken"] = Text(token, "refreshToken");
            string domain = Text(account, "domainId"), userId = Text(account, "userId"), userName = Text(account, "userName");
            if (domain.Length == 0) domain = Text(fresh, "domainId");
            if (userId.Length == 0) userId = Text(fresh, "userId");
            if (userName.Length == 0) userName = Text(fresh, "userName");
            fresh["domainId"] = domain; fresh["userId"] = userId; fresh["userName"] = userName;
            if (Text(fresh, "loginType").Length == 0) fresh["loginType"] = "WEB";
            fresh.Remove("needsRelogin");
            fresh.Remove("needsReloginReason");
            return fresh;
        }
        static string[] IdentityFromRefreshToken(string refreshToken)
        {
            if (string.IsNullOrEmpty(refreshToken)) return null;
            string[] parts = refreshToken.Split('.');
            if (parts.Length < 2) return null;
            try
            {
                Json claims = ParseObject(Encoding.UTF8.GetString(DecodeBase64Url(parts[1])));
                if (claims == null) return null;
                string profile = Text(claims, "user_profile");
                if (profile.Length == 0) return null;
                Json identity = ParseObject(Encoding.UTF8.GetString(DecodeBase64Url(profile)));
                if (identity == null) return null;
                string accountId = Text(identity, "account_id"), principalId = Text(identity, "principal_id"), urn = Text(identity, "principal_urn");
                if (accountId.Length == 0 || principalId.Length == 0 || urn.Length == 0) return null;
                return new string[] { accountId, principalId, LastUrnSegment(urn) };
            }
            catch { return null; }
        }
        static string LastUrnSegment(string urn)
        {
            string trimmed = (urn ?? "").TrimEnd(':', '/');
            int index = Math.Max(trimmed.LastIndexOf(':'), trimmed.LastIndexOf('/'));
            return index >= 0 && index + 1 < trimmed.Length ? trimmed.Substring(index + 1) : trimmed;
        }
        static string[] FetchCallerIdentity(Json account)
        {
            try
            {
                List<KeyValuePair<string, string>> headers = new List<KeyValuePair<string, string>> {
                    new KeyValuePair<string, string>("Accept", "application/json"),
                    new KeyValuePair<string, string>("Content-Type", "application/json")
                };
                List<KeyValuePair<string, string>> signed = SignRequest("GET", IdentityUrl(), headers, new byte[0], account, false, false);
                HttpResult result = SendHttp("GET", IdentityUrl(), signed, null, 30000);
                if (result.Status < 200 || result.Status >= 300) return null;
                Json parsed = ParseObject(result.Body);
                if (parsed == null) return null;
                string accountId = Text(parsed, "account_id"), principalId = Text(parsed, "principal_id"), urn = Text(parsed, "principal_urn");
                if (accountId.Length == 0 || principalId.Length == 0) return null;
                return new string[] { accountId, principalId, LastUrnSegment(urn) };
            }
            catch { return null; }
        }
        static Json Active(bool force, string rejectedAk)
        {
            lock (Gate)
            {
                Json a = Account;
                if (Text(a, "accessKeyId").Length == 0 || Text(a, "secretAccessKey").Length == 0 || Text(a, "securityToken").Length == 0)
                    throw new GatewayError(401, "login_required", "尚未登录 CodeArts");
                if (rejectedAk != null && Text(a, "accessKeyId") != rejectedAk) return a;
                bool relogin = Bool(a, "needsRelogin") || Text(a, "needsRelogin").Length > 0;
                bool expired = NeedsRefresh(a, 0);
                if (relogin)
                {
                    if (!force && !expired) return a;
                    string reason = Text(a, "needsReloginReason");
                    throw new GatewayError(400, "refresh_token_expired", reason.Length > 0 ? reason : "CodeArts 登录授权已到期，请重新登录。");
                }
                if (!force && !NeedsRefresh(a, RefreshLeadMs)) return a;
                if (Text(a, "refreshToken").Length == 0 || Text(a, "codeVerifier").Length == 0 || Text(a, "dpopBlob").Length == 0)
                {
                    if (force || expired) throw new GatewayError(401, "login_required", "CodeArts 登录已失效，请重新登录");
                    return a;
                }
                try
                {
                    Json fresh = RefreshOnce(a);
                    Save(fresh);
                    return fresh;
                }
                catch (GatewayError e)
                {
                    if (e.Code == "refresh_token_expired")
                    {
                        try
                        {
                            Json marked = new Json(Account);
                            marked["needsRelogin"] = true;
                            marked["needsReloginReason"] = e.Message;
                            Save(marked);
                        }
                        catch { }
                        throw e;
                    }
                    if (!force && !expired) return a;
                    throw e;
                }
            }
        }

        // ---------- login ----------
        static string BuildAuthUrl(LoginFlow f)
        {
            List<KeyValuePair<string, string>> pairs = new List<KeyValuePair<string, string>> {
                new KeyValuePair<string, string>("theme", "2"),
                new KeyValuePair<string, string>("locale", "zh-cn"),
                new KeyValuePair<string, string>("uri_scheme", ClientId),
                new KeyValuePair<string, string>("client_id", ClientId),
                new KeyValuePair<string, string>("port", PortOf(f.CallbackUrl)),
                new KeyValuePair<string, string>("code_challenge", f.Challenge),
                new KeyValuePair<string, string>("code_challenge_method", "SHA-256"),
                new KeyValuePair<string, string>("ticket_id", f.TicketId),
                new KeyValuePair<string, string>("auth_callback_url", f.CallbackUrl),
                new KeyValuePair<string, string>("plugin-name", PluginName),
                new KeyValuePair<string, string>("plugin-version", PluginVersion)
            };
            List<string> query = new List<string>();
            foreach (KeyValuePair<string, string> pair in pairs) query.Add(pair.Key + "=" + JsEncode(pair.Value));
            return LoginBase + "/portal/authorize?" + string.Join("&", query.ToArray());
        }
        static string PortOf(string callbackUrl)
        {
            Uri uri;
            if (Uri.TryCreate(callbackUrl, UriKind.Absolute, out uri)) return uri.Port.ToString(CultureInfo.InvariantCulture);
            return "";
        }
        static bool TrustedRedirect(string url)
        {
            Uri uri;
            if (!Uri.TryCreate(url, UriKind.Absolute, out uri)) return false;
            if (uri.Scheme != "https" && uri.Scheme != "http") return false;
            if (uri.UserInfo.Length > 0) return false;
            string host = uri.Host.ToLowerInvariant();
            return host == "huaweicloud.com" || host.EndsWith(".huaweicloud.com", StringComparison.Ordinal);
        }
        static void StopFlow()
        {
            LoginFlow current = flow;
            flow = null;
            if (current == null) return;
            current.Cancelled = true;
            try { if (current.Listener != null) current.Listener.Stop(); } catch { }
        }
        static void WriteRaw(NetworkStream stream, string text)
        {
            try
            {
                byte[] bytes = Encoding.UTF8.GetBytes(text);
                stream.Write(bytes, 0, bytes.Length);
                stream.Flush();
            }
            catch { }
        }
        static void RespondHtml(NetworkStream stream, int status, string title, string message)
        {
            string safe = (message ?? "").Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;");
            string body = "<!doctype html><meta charset=\"utf-8\"><title>" + title + "</title>" +
                "<div style=\"font:16px/1.6 system-ui;padding:40px;text-align:center\"><h2>" + title + "</h2><p>" + safe + "</p></div>";
            byte[] bytes = Encoding.UTF8.GetBytes(body);
            string reason = status == 200 ? "OK" : status == 400 ? "Bad Request" : status == 404 ? "Not Found" : status == 410 ? "Gone" : "OK";
            WriteRaw(stream, "HTTP/1.1 " + status + " " + reason + "\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: " +
                bytes.Length + "\r\nConnection: close\r\n\r\n" + body);
        }
        static string QueryParam(string query, string key)
        {
            if (string.IsNullOrEmpty(query)) return "";
            foreach (string part in query.Split('&'))
            {
                int eq = part.IndexOf('=');
                string name = eq >= 0 ? part.Substring(0, eq) : part;
                if (QueryUnescape(name, true) != key) continue;
                string value = eq >= 0 ? part.Substring(eq + 1) : "";
                return QueryUnescape(value, true) ?? "";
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
                    if (path != CallbackPath) { RespondHtml(stream, 404, "Not Found", "Not Found"); return; }
                    string code = QueryParam(query, "code").Trim();
                    string secret = QueryParam(query, "secret").Trim();
                    string redirect = QueryParam(query, "redirect").Trim();
                    if (code.Length == 0 && secret.Length == 0)
                    {
                        RespondHtml(stream, 404, "Not Found", "Not Found");
                        return;
                    }
                    if (code.Length == 0 && secret.Length > 0)
                    {
                        lock (Gate) { if (flow == f && !f.Cancelled) f.Secret = secret; }
                        if (redirect.Length > 0)
                        {
                            if (!TrustedRedirect(redirect))
                            {
                                RespondHtml(stream, 400, "Redirect refused", "回调要求跳转到的地址不是华为云站点，已拒绝。");
                                return;
                            }
                            WriteRaw(stream, "HTTP/1.1 307 Temporary Redirect\r\nLocation: " + redirect +
                                "\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                            return;
                        }
                        RespondHtml(stream, 200, "Login successful", "You can close this window now.");
                        return;
                    }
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
                    if (!accepted)
                    {
                        RespondHtml(stream, 410, "Login expired", "这一轮登录已经结束，请回到面板重新发起。");
                        return;
                    }
                    RespondHtml(stream, 200, "Login successful", "You can close this window now.");
                    try { f.Listener.Stop(); } catch { }
                }
            }
            catch { }
        }
        static void CompleteLogin(LoginFlow f)
        {
            try
            {
                string code = QueryParam(f.Query ?? "", "code").Trim();
                if (code.Length == 0) throw new GatewayError(400, "callback", "CodeArts 回调里没有授权码");
                Json account = ExchangeCode(code, f);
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
                        f.Failed = true; f.ErrorStatus = e.Status; f.ErrorCode = e.Code; f.ErrorMessage = e.Message;
                    }
                }
            }
            catch (Exception)
            {
                lock (Gate)
                {
                    if (flow == f && !f.Cancelled)
                    {
                        f.Failed = true; f.ErrorStatus = 502; f.ErrorCode = "login"; f.ErrorMessage = "CodeArts 登录未完成，请重试";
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
        static object Info()
        {
            Json a = Account;
            bool valid = Text(a, "accessKeyId").Length > 0 && Text(a, "secretAccessKey").Length > 0 &&
                Text(a, "securityToken").Length > 0 && !Bool(a, "needsRelogin") &&
                (ExpiryMs(a) > G.Now || Text(a, "refreshToken").Length > 0);
            string name = Text(a, "userName");
            if (name.Length == 0) name = Text(a, "userId");
            return new {
                loggedIn = valid,
                nickname = valid ? Safe(name, a) : "",
                enterprise = false,
                expiresAt = valid ? ExpiryMs(a) : 0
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
                    catalogFor = null; catalogModels = null; modelMeta = null; catalogAt = 0;
                    lock (Gate) activeSessions.Clear();
                    return new { ok = true };
                }
                if (route == "POST login/start")
                {
                    StopFlow();
                    TcpListener listener = new TcpListener(IPAddress.Loopback, 0);
                    listener.Start();
                    int port = ((IPEndPoint)listener.LocalEndpoint).Port;
                    string blob, x, y;
                    GenerateDpopKey(out blob, out x, out y);
                    byte[] seed = RandomBytes(32);
                    string verifier = Base64Url(seed);
                    string challenge = Base64Url(Sha256Bytes(Encoding.UTF8.GetBytes(verifier)));
                    LoginFlow next = new LoginFlow {
                        Verifier = verifier, Challenge = challenge, TicketId = RandomHex(16),
                        CallbackUrl = "http://127.0.0.1:" + port + CallbackPath,
                        DpopBlob = blob, DpopX = x, DpopY = y, Listener = listener,
                        Deadline = G.Now + 600000
                    };
                    next.AuthUrl = BuildAuthUrl(next);
                    flow = next;
                    Thread thread = new Thread(delegate() { LoginWorker(next); });
                    thread.IsBackground = true;
                    thread.Start();
                    return new { authUrl = next.AuthUrl };
                }
                LoginFlow current = flow;
                if (current == null) return Info();
                if (current.Done) { flow = null; return Info(); }
                if (current.Failed)
                {
                    flow = null;
                    throw new GatewayError(current.ErrorStatus > 0 ? current.ErrorStatus : 502, current.ErrorCode ?? "login", current.ErrorMessage ?? "CodeArts 登录失败");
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
        static Dictionary<string, string> CommonCatalogHeaders()
        {
            return new Dictionary<string, string> {
                {"Content-Type", "application/json"}, {"Accept", "application/json"}, {"X-Language", Language},
                {"plugin-name", PluginName}, {"plugin-version", PluginVersion}, {"client_version", ClientVersion},
                {"is_confidential", "false"}
            };
        }
        static HttpResult FetchSignedGet(string url, string agentType, Json credential, bool includeHost, bool domainless)
        {
            List<KeyValuePair<string, string>> headers = new List<KeyValuePair<string, string>>();
            foreach (KeyValuePair<string, string> pair in CommonCatalogHeaders()) headers.Add(pair);
            if (!string.IsNullOrEmpty(agentType)) headers.Add(new KeyValuePair<string, string>("Agent-Type", agentType));
            List<KeyValuePair<string, string>> signed = SignRequest("GET", url, headers, new byte[0], credential, includeHost, domainless);
            return SendHttp("GET", url, signed, null, 30000);
        }
        static void AddModel(Dictionary<string, ModelMeta> map, List<object> list, ModelMeta meta)
        {
            if (string.IsNullOrEmpty(meta.Id) || map.ContainsKey(meta.Id)) return;
            map[meta.Id] = meta;
            list.Add(new Dictionary<string, object> { {"id", meta.Id}, {"name", meta.Name.Length > 0 ? meta.Name : meta.Id} });
        }
        static void BuildCatalog(Json owner)
        {
            Dictionary<string, ModelMeta> nextMeta = new Dictionary<string, ModelMeta>();
            List<object> nextModels = new List<object>();
            // 1) Agent center (best effort)
            try
            {
                string listUrl = BaseUrl() + "/v1/agent-center/agents/useragents?offset=0&limit=100&is_primary_agent=true&supported_client=VSCODE&min_compatible_plugin_version=" + PluginVersion;
                HttpResult listResult = FetchSignedGet(listUrl, "AgentCenter", owner, false, false);
                if (listResult.Status >= 200 && listResult.Status < 300)
                {
                    Json listJson = ParseObject(listResult.Body);
                    System.Collections.IList agents = listJson != null ? List(listJson, "agents") : null;
                    List<string> ids = new List<string>();
                    if (agents != null)
                        foreach (object raw in agents)
                        {
                            Json agent = raw as Json;
                            if (agent == null) continue;
                            string id = Text(agent, "agent_id", "original_id");
                            if (id.Length > 0 && !ids.Contains(id)) ids.Add(id);
                        }
                    int processed = 0;
                    foreach (string id in ids)
                    {
                        if (processed++ >= 50) break;
                        string detailUrl = BaseUrl() + "/v1/agent-center/agents/detail?agent_id=" + FormEncode(id);
                        HttpResult detailResult = FetchSignedGet(detailUrl, "AgentCenter", owner, false, false);
                        if (detailResult.Status < 200 || detailResult.Status >= 300) continue;
                        Json detail = ParseObject(detailResult.Body);
                        Json gpts = detail != null ? Obj(detail, "gpts") : null;
                        System.Collections.IList items = gpts != null ? List(gpts, "models") : null;
                        if (items == null) continue;
                        foreach (object raw in items)
                        {
                            Json entry = raw as Json;
                            if (entry == null) continue;
                            Json parameters = Obj(entry, "model_parameters") ?? new Json();
                            if (Has(parameters, "enabled") && !Bool(parameters, "enabled")) continue;
                            string modelId = Text(parameters, "model_id");
                            if (modelId.Length == 0) modelId = Text(entry, "model_alias");
                            if (modelId.Length == 0) modelId = Text(entry, "model_id");
                            if (modelId.Length == 0) continue;
                            string modelName = Text(entry, "model_name");
                            AddModel(nextMeta, nextModels, new ModelMeta { Id = modelId, Name = modelName.Length > 0 ? modelName : modelId, Benefit = false, MaxOutput = Long(parameters, "max_tokens", 0) });
                        }
                    }
                }
            }
            catch { }
            // 2) Builtin catalog
            try
            {
                HttpResult result = FetchSignedGet(BaseUrl() + "/v1/model/builtin", "PromptCenter", owner, false, false);
                if (result.Status == 401) throw new GatewayError(401, "login_required", "CodeArts 登录已失效，请重新登录");
                if (result.Status >= 200 && result.Status < 300)
                {
                    Json parsed = ParseObject(result.Body);
                    System.Collections.IList models = parsed != null ? List(parsed, "builtinModels") : null;
                    if (models != null)
                        foreach (object raw in models)
                        {
                            Json entry = raw as Json;
                            if (entry == null) continue;
                            if (Has(entry, "enable") && !Bool(entry, "enable")) continue;
                            string id = Text(entry, "model_id");
                            if (id.Length == 0) id = Text(entry, "model_name");
                            if (id.Length == 0) continue;
                            string name = Text(entry, "model_name");
                            AddModel(nextMeta, nextModels, new ModelMeta { Id = id, Name = name.Length > 0 ? name : id, Benefit = false, MaxOutput = Long(entry, "max_tokens", 0) });
                        }
                }
            }
            catch (GatewayError e) { if (e.Status == 401) throw; }
            // 3) Benefit gateway
            try
            {
                HttpResult gateResult = FetchSignedGet(BaseUrl() + "/v1/benefit-gateway-config", "PromptCenter", owner, false, false);
                if (gateResult.Status >= 200 && gateResult.Status < 300)
                {
                    Json gate = ParseObject(gateResult.Body);
                    if (gate != null && Bool(gate, "enabled"))
                    {
                        HttpResult benefitResult = FetchSignedGet(Url(BenefitHost, "/api/v1/gateway/config"), "", owner, true, true);
                        if (benefitResult.Status >= 200 && benefitResult.Status < 300)
                        {
                            Json payload = ParseObject(benefitResult.Body);
                            if (payload != null && Text(payload, "error_code") == "0000")
                            {
                                Json resultObj = Obj(payload, "result");
                                System.Collections.IList items = resultObj != null ? List(resultObj, "models") : null;
                                if (items != null)
                                {
                                    List<KeyValuePair<long, Json>> sorted = new List<KeyValuePair<long, Json>>();
                                    int index = 0;
                                    foreach (object raw in items)
                                    {
                                        Json entry = raw as Json;
                                        if (entry == null) continue;
                                        sorted.Add(new KeyValuePair<long, Json>(Long(entry, "sort", index), entry));
                                        index++;
                                    }
                                    // stable sort by sort value
                                    List<KeyValuePair<long, Json>> ordered = new List<KeyValuePair<long, Json>>();
                                    for (int i = 0; i < sorted.Count; i++)
                                    {
                                        int insertAt = ordered.Count;
                                        for (int j = 0; j < ordered.Count; j++)
                                            if (sorted[i].Key < ordered[j].Key) { insertAt = j; break; }
                                        ordered.Insert(insertAt, sorted[i]);
                                    }
                                    foreach (KeyValuePair<long, Json> pair in ordered)
                                    {
                                        Json entry = pair.Value;
                                        string id = Text(entry, "model_id");
                                        if (id.Length == 0) continue;
                                        string name = Text(entry, "model_name");
                                        AddModel(nextMeta, nextModels, new ModelMeta { Id = id, Name = name.Length > 0 ? name : id, Benefit = true, MaxOutput = Long(entry, "max_tokens", 0) });
                                    }
                                }
                            }
                        }
                    }
                }
            }
            catch (GatewayError e) { if (e.Status == 401) throw; }
            if (nextModels.Count == 0) throw new GatewayError(502, "catalog", "CodeArts 目录没有返回可用模型");
            catalogFor = new Json(owner);
            catalogAt = G.Now;
            catalogModels = nextModels;
            modelMeta = nextMeta;
        }
        static bool EnsureCatalog(Json owner, bool force)
        {
            string key = Text(owner, "domainId") + "|" + Text(owner, "userId") + "|" + Text(owner, "accessKeyId");
            string currentKey = catalogFor == null ? "" : Text(catalogFor, "domainId") + "|" + Text(catalogFor, "userId") + "|" + Text(catalogFor, "accessKeyId");
            if (currentKey != key) { catalogFor = null; catalogModels = null; modelMeta = null; catalogAt = 0; }
            if (!force && catalogModels != null && currentKey == key && G.Now - catalogAt < CatalogTtlMs) return true;
            try { BuildCatalog(owner); return true; }
            catch (GatewayError e) { if (e.Status == 401) throw; return false; }
            catch { return false; }
        }
        static object Models()
        {
            try
            {
                Json owner = Active(false, null);
                EnsureCatalog(owner, false);
                if (catalogModels != null && catalogModels.Count > 0) return new { data = catalogModels, fallback = false };
            }
            catch (GatewayError e) { if (e.Status == 401) throw; }
            List<object> fallback = new List<object>();
            foreach (string id in new string[] { "deepseek-v4.1-flash-1017", "glm-5.2" })
                fallback.Add(new Dictionary<string, object> { {"id", id}, {"name", id} });
            return new { data = fallback, fallback = true };
        }
        static ModelMeta ResolveMeta(string requested, Json owner)
        {
            try { EnsureCatalog(owner, false); } catch (GatewayError e) { if (e.Status == 401) throw; }
            ModelMeta meta;
            if (modelMeta != null && modelMeta.TryGetValue(requested, out meta)) return meta;
            return new ModelMeta { Id = requested, Name = requested, Benefit = false, MaxOutput = 0 };
        }

        // ---------- session heartbeat / concurrency ----------
        static string SessionKey(Json cred)
        {
            string domain = Text(cred, "domainId"), user = Text(cred, "userId");
            if (domain.Length > 0 || user.Length > 0) return domain + "|" + user;
            string name = Text(cred, "userName");
            if (name.Length > 0) return name;
            return "account:codearts";
        }
        static void SendHeartbeat(ChatLease lease, string status)
        {
            string url = BaseUrl() + "/snap-manager/v1/chat-session/heartbeat?status=" + FormEncode(status);
            List<KeyValuePair<string, string>> headers = new List<KeyValuePair<string, string>> {
                new KeyValuePair<string, string>("Content-Type", "application/json"),
                new KeyValuePair<string, string>("Accept", "application/json"),
                new KeyValuePair<string, string>("X-Language", Language),
                new KeyValuePair<string, string>("x-client-type", "kernel"),
                new KeyValuePair<string, string>("user-session-id", lease.Id),
                new KeyValuePair<string, string>("x-snap-traceid", RandomHex(16))
            };
            Json signCred = new Json(lease.Credential);
            signCred.Remove("domainId");
            List<KeyValuePair<string, string>> signed = SignRequest("PUT", url, headers, Encoding.UTF8.GetBytes("{}"), signCred, true, true);
            HttpResult result = SendHttp("PUT", url, signed, Encoding.UTF8.GetBytes("{}"), 30000);
            if (result.Status != 200)
                throw new GatewayError(result.Status >= 400 && result.Status < 600 ? result.Status : 502, "session",
                    "CodeArts 会话心跳被拒（HTTP " + result.Status + "）：" + Clean(result.Body, lease.Credential));
            Json parsed = ParseObject(result.Body);
            if (parsed == null || Text(parsed, "status") != "ok")
                throw new GatewayError(502, "session", "CodeArts 会话心跳未确认 " + status + " 状态");
        }
        static void ReleaseSessionSlot(string key)
        {
            lock (Gate)
            {
                int count;
                if (activeSessions.TryGetValue(key, out count))
                {
                    if (count <= 1) activeSessions.Remove(key);
                    else activeSessions[key] = count - 1;
                }
            }
        }
        static ChatLease BeginLease(Json credential)
        {
            string key = SessionKey(credential);
            int limit = DefaultSessionLimit;
            long overrideLimit = Long(Account, "maxConcurrent", 0);
            if (overrideLimit > 0 && overrideLimit <= 64) limit = (int)overrideLimit;
            lock (Gate)
            {
                int count;
                activeSessions.TryGetValue(key, out count);
                if (count >= limit)
                    throw new GatewayError(409, "session_concurrency_limit", "CodeArts 该账号同时进行的对话已达 " + limit + " 路上限，请稍后再试");
                activeSessions[key] = count + 1;
            }
            ChatLease lease = new ChatLease { Key = key, Id = Guid.NewGuid().ToString("N"), Credential = credential };
            try
            {
                SendHeartbeat(lease, "busy");
            }
            catch (GatewayError e)
            {
                try { SendHeartbeat(lease, "idle"); } catch { }
                ReleaseSessionSlot(key);
                throw e;
            }
            lease.Timer = new Timer(delegate(object state) { LeaseTick(lease); }, null, 30000, 30000);
            return lease;
        }
        static void LeaseTick(ChatLease lease)
        {
            lock (lease.Sync)
            {
                if (lease.Stopping || lease.Stopped) return;
                lease.Sending = true;
            }
            try { SendHeartbeat(lease, "busy"); }
            catch { }
            finally
            {
                lock (lease.Sync) { lease.Sending = false; Monitor.PulseAll(lease.Sync); }
            }
        }
        static void StopLease(ChatLease lease)
        {
            if (lease == null) return;
            lock (lease.Sync)
            {
                if (lease.Stopped) return;
                lease.Stopping = true;
                if (lease.Timer != null) { try { lease.Timer.Dispose(); } catch { } }
                while (lease.Sending) Monitor.Wait(lease.Sync);
                lease.Stopped = true; // ensure one idle; mark before network to prevent reentry
            }
            try { SendHeartbeat(lease, "idle"); } catch { }
            finally { ReleaseSessionSlot(lease.Key); }
        }

        // ---------- chat ----------
        static bool IsInteger(object value)
        {
            return value is int || value is long || value is short;
        }
        static void StripThinkingOffAndReasoning(Json payload)
        {
            foreach (string key in new string[] { "reasoning_effort", "reasoningEffort", "effort" })
            {
                string value = Text(payload, key).ToLowerInvariant();
                if (value == "off" || value == "none") payload.Remove(key);
            }
            if (Has(payload, "enable_thinking") && Object.Equals(G.Field(payload, "enable_thinking"), false)) payload.Remove("enable_thinking");
            System.Collections.IList messages = List(payload, "messages");
            if (messages == null) return;
            foreach (object raw in messages)
            {
                Json message = raw as Json;
                if (message == null) continue;
                message.Remove("reasoning_content");
                message.Remove("reasoning");
            }
        }
        static void ClampOutputTokens(Json payload)
        {
            foreach (string key in new string[] { "max_tokens", "max_completion_tokens" })
            {
                object value = G.Field(payload, key);
                if (!IsInteger(value)) continue;
                long number = Convert.ToInt64(value, CultureInfo.InvariantCulture);
                if (number > MaxOutputTokens) payload[key] = MaxOutputTokens;
            }
        }
        static Json BuildPayload(Json body, string model, ModelMeta meta)
        {
            Json payload = ParseObject(G.Encode(body));
            if (payload == null) payload = new Json();
            if (List(payload, "messages") == null) throw new GatewayError(400, "invalid_request", "请求体缺少 messages 数组");
            payload["model"] = model;
            payload["stream"] = true;
            payload["stream_options"] = new Dictionary<string, object> { {"include_usage", true} };
            StripThinkingOffAndReasoning(payload);
            ClampOutputTokens(payload);
            return payload;
        }
        static List<KeyValuePair<string, string>> ChatHeaders(string model, string sessionId, bool benefit)
        {
            List<KeyValuePair<string, string>> headers = new List<KeyValuePair<string, string>> {
                new KeyValuePair<string, string>("Content-Type", "application/json"),
                new KeyValuePair<string, string>("Accept", "text/event-stream"),
                new KeyValuePair<string, string>("client_version", ClientVersion),
                new KeyValuePair<string, string>("Agent-Type", "ChatAgent"),
                new KeyValuePair<string, string>("X-Language", Language),
                new KeyValuePair<string, string>("is_confidential", "false"),
                new KeyValuePair<string, string>("plugin-name", PluginName),
                new KeyValuePair<string, string>("plugin-version", PluginVersion),
                new KeyValuePair<string, string>("model-id", model),
                new KeyValuePair<string, string>("model-name", model),
                new KeyValuePair<string, string>("x-model-id", model),
                new KeyValuePair<string, string>("User-Session-Id", sessionId)
            };
            if (benefit) headers.Add(new KeyValuePair<string, string>("maas_type", "benefit"));
            return headers;
        }
        sealed class StreamState
        {
            internal string Requested, Id;
            internal long Created;
            internal string FinishReason = "stop";
            internal bool SawOutput, SawDone, HadError;
        }
        static bool IsSuccessCode(string code)
        {
            string lower = (code ?? "").Trim().ToLowerInvariant();
            return lower == "0" || lower == "0000" || lower == "success";
        }
        static bool HasFrameAnswer(Json frame)
        {
            object text = G.Field(frame, "text");
            if (text is string && ((string)text).Trim().Length > 0 && !string.Equals(((string)text).Trim(), "[DONE]")) return true;
            Json delta = Obj(frame, "delta");
            if (delta != null && DeltaHasContent(delta)) return true;
            System.Collections.IList choices = List(frame, "choices");
            if (choices != null)
                foreach (object raw in choices)
                {
                    Json choice = raw as Json;
                    if (choice == null) continue;
                    Json d = Obj(choice, "delta");
                    if (d != null && DeltaHasContent(d)) return true;
                    Json m = Obj(choice, "message");
                    if (m != null && DeltaHasContent(m)) return true;
                    string t = Text(choice, "text");
                    if (t.Length > 0) return true;
                }
            return false;
        }
        static bool DeltaHasContent(Json delta)
        {
            if (delta == null) return false;
            object content = G.Field(delta, "content");
            if (content is string && ((string)content).Length > 0) return true;
            System.Collections.IList blocks = content as System.Collections.IList;
            if (blocks != null)
                foreach (object raw in blocks)
                {
                    Json block = raw as Json;
                    if (block != null && Text(block, "text").Length > 0) return true;
                }
            if (Text(delta, "reasoning_content").Length > 0) return true;
            System.Collections.IList calls = List(delta, "tool_calls");
            if (calls != null && calls.Count > 0) return true;
            return false;
        }
        sealed class StreamFault
        {
            internal string Code, Message;
            internal int Status;
        }
        static StreamFault FaultOf(Json frame)
        {
            if (frame == null) return null;
            string code = Text(frame, "error_code");
            if (code.Length == 0 || IsSuccessCode(code)) return null;
            if (HasFrameAnswer(frame)) return null;
            string message = "上游报告 " + code;
            string detail = Text(frame, "error_msg");
            if (detail.Length > 0) message += "：" + detail;
            System.Collections.IList details = List(frame, "details");
            if (details != null)
                foreach (object raw in details)
                {
                    Json item = raw as Json;
                    if (item == null) continue;
                    string extra = Text(item, "error_msg", "error_code");
                    if (extra.Length > 0 && !message.Contains(extra) && extra.IndexOf(':') < 0)
                    {
                        message += "（" + extra + "）";
                        break;
                    }
                }
            int status = 502;
            string lower = message.ToLowerInvariant();
            if (lower.Contains("insufficient quota")) status = 403;
            else if (code.Contains("429") || lower.Contains("rate limit") || lower.Contains("too many")) status = 429;
            return new StreamFault { Code = code, Message = message, Status = status };
        }
        static GatewayError FaultError(StreamFault fault, string model, Json owner)
        {
            string code = fault.Code ?? "";
            string message = fault.Message ?? "";
            string lower = message.ToLowerInvariant();
            if (lower.Contains("is not multimodal") || code.Contains("001001020"))
                return new GatewayError(502, "content_blocked", "当前模型 " + model + " 不支持图片输入：请去掉消息里的图片改用纯文本，或在模型列表里换一个支持图片的模型（上游原文：" + Clean(message, owner) + "）");
            if (code.Contains("002002009") || code.Contains("TM.00001001") || lower.Contains("model not found") || lower.Contains("not registered"))
                return new GatewayError(404, "model_unavailable", "CodeArts 当前模型不可用，请重新选择模型（" + Clean(message, owner) + "）");
            if (code.Contains("TM.00001041") || lower.Contains("concurrency") || lower.Contains("concurrent"))
                return new GatewayError(409, "session_concurrency_limit", "CodeArts 该账号同时进行的对话已达上限，请稍后再试（" + Clean(message, owner) + "）");
            if (fault.Status == 403) return new GatewayError(403, "insufficient_quota", "CodeArts 账号额度不足或套餐受限：" + Clean(message, owner));
            if (fault.Status == 429) return new GatewayError(429, "rate_limit_exceeded", "CodeArts 平台暂时限流，请稍后再试：" + Clean(message, owner));
            return new GatewayError(502, "upstream", "CodeArts 上游返回错误：" + Clean(message, owner));
        }
        static GatewayError MapHttpError(int status, string body, Json owner, string model)
        {
            Json parsed = ParseObject(body);
            string detail = "";
            string code = "";
            if (parsed != null)
            {
                code = Text(parsed, "error_code");
                detail = Text(parsed, "error_msg", "message", "error_description");
            }
            if (detail.Length == 0) detail = body ?? "";
            string lower = detail.ToLowerInvariant();
            string combined = (code + " " + detail).ToLowerInvariant();
            if (status == 401) return new GatewayError(401, "login_required", "CodeArts 登录已失效，请重新登录");
            if (combined.Contains("tm.00001041")) return new GatewayError(409, "session_concurrency_limit", "CodeArts 该账号同时进行的对话已达上限，请稍后再试");
            if (combined.Contains("001001020") || lower.Contains("is not multimodal"))
                return new GatewayError(502, "content_blocked", "当前模型 " + model + " 不支持图片输入：请去掉消息里的图片改用纯文本，或换一个支持图片的模型");
            if (combined.Contains("002002009") || combined.Contains("tm.00001001") || lower.Contains("model not found") || lower.Contains("not registered"))
                return new GatewayError(404, "model_unavailable", "CodeArts 当前模型不可用，请重新选择模型");
            if (lower.Contains("content_block") || lower.Contains("content policy") || lower.Contains("content_blocked"))
                return new GatewayError(400, "content_blocked", "内容被 CodeArts 平台内容策略拦截，请调整后重试");
            if (status == 403) return new GatewayError(403, "insufficient_quota", "CodeArts 账号额度不足或套餐受限");
            if (status == 429) return new GatewayError(429, "rate_limited", "CodeArts 平台暂时限流，请稍后再试");
            if (status == 413 || lower.Contains("too large") || lower.Contains("too many tokens") || lower.Contains("too long"))
                return new GatewayError(413, "input_too_large", "输入内容过长，已超出 CodeArts 模型上限");
            if (status >= 500) return new GatewayError(502, "upstream", "CodeArts 上游服务暂时不可用");
            return new GatewayError(status >= 400 && status < 500 ? status : 502, "upstream",
                "CodeArts 请求未成功（HTTP " + status + "）：" + Clean(detail, owner));
        }
        static Json SanitizeChunk(Json chunk, StreamState state, Json owner, string requested)
        {
            Json output = new Json(chunk);
            string id = Text(output, "id");
            output["id"] = id.Length > 0 ? id : state.Id;
            output["object"] = "chat.completion.chunk";
            if (!Has(output, "created")) output["created"] = state.Created;
            output["model"] = requested;
            System.Collections.IList choices = List(output, "choices");
            if (choices != null)
            {
                foreach (object raw in choices)
                {
                    Json choice = raw as Json;
                    if (choice == null) continue;
                    Json delta = Obj(choice, "delta");
                    if (delta == null) continue;
                    if (G.Field(delta, "content") is string) delta["content"] = Safe((string)G.Field(delta, "content"), owner);
                    if (G.Field(delta, "reasoning_content") is string) delta["reasoning_content"] = Safe((string)G.Field(delta, "reasoning_content"), owner);
                    else if (G.Field(delta, "reasoning") is string) delta["reasoning"] = Safe((string)G.Field(delta, "reasoning"), owner);
                }
            }
            if (Has(output, "usage"))
            {
                Json usage = Obj(output, "usage");
                if (usage != null)
                {
                    Json normalized = new Json();
                    long prompt = Long(usage, "prompt_tokens", Long(usage, "input_tokens", 0));
                    long completion = Long(usage, "completion_tokens", Long(usage, "output_tokens", 0));
                    long total = Long(usage, "total_tokens", prompt + completion);
                    normalized["prompt_tokens"] = prompt;
                    normalized["completion_tokens"] = completion;
                    normalized["total_tokens"] = total;
                    output["usage"] = normalized;
                }
            }
            return output;
        }
        static void EmitChunk(G.Reply reply, StreamState state, Json chunk)
        {
            reply.Chunk(chunk);
        }
        static void StreamChat(HttpWebResponse response, Json owner, StreamState state, G.Reply reply, bool stream, string requested)
        {
            List<Json> pending = new List<Json>();
            StringBuilder content = new StringBuilder(), reasoning = new StringBuilder();
            string finish = "stop";
            Json usage = null;
            bool usageSentAsChunk = false;
            List<KeyValuePair<int, Json>> toolCalls = new List<KeyValuePair<int, Json>>();
            using (StreamReader reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8))
            {
                while (true)
                {
                    string line = reader.ReadLine();
                    if (line == null) break;
                    if (line.EndsWith("\r", StringComparison.Ordinal)) line = line.Substring(0, line.Length - 1);
                    if (line.Length == 0 || line.StartsWith(":", StringComparison.Ordinal)) continue;
                    if (!line.StartsWith("data:", StringComparison.Ordinal)) continue;
                    string data = line.Substring(5).Trim();
                    if (data.Length == 0) continue;
                    if (data == "[DONE]") { state.SawDone = true; break; }
                    Json frame = ParseObject(data);
                    if (frame == null) continue;
                    StreamFault fault = FaultOf(frame);
                    if (fault != null)
                    {
                        GatewayError mapped = FaultError(fault, requested, owner);
                        if (!state.SawOutput) throw mapped;
                        state.HadError = true;
                        reply.LogResponse(content.ToString(), reasoning.ToString());
                        reply.LogUsage(usage);
                        reply.LogError(mapped.Status, mapped.Message);
                        if (stream)
                        {
                            reply.Chunk(new Dictionary<string, object> {
                                {"error", new Dictionary<string, object> {{"message", mapped.Message}, {"type", "upstream_error"}, {"code", mapped.Code}}}
                            });
                            reply.Finish();
                            return;
                        }
                        throw mapped;
                    }
                    bool answer;
                    MergeFrame(frame, content, reasoning, toolCalls, ref finish, ref usage, out answer);
                    if (answer) reply.LogFirstToken();
                    if (stream)
                    {
                        if (!state.SawOutput)
                        {
                            if (!answer)
                            {
                                pending.Add(frame);
                                continue;
                            }
                            state.SawOutput = true;
                            foreach (Json buffered in pending) EmitChunk(reply, state, SanitizeChunk(buffered, state, owner, requested));
                            pending.Clear();
                            if (Has(frame, "usage")) usageSentAsChunk = true;
                            EmitChunk(reply, state, SanitizeChunk(frame, state, owner, requested));
                        }
                        else
                        {
                            if (Has(frame, "usage")) usageSentAsChunk = true;
                            EmitChunk(reply, state, SanitizeChunk(frame, state, owner, requested));
                        }
                    }
                    else if (answer) state.SawOutput = true;
                }
            }
            if (!state.SawOutput)
                throw new GatewayError(502, "upstream_empty_response", "CodeArts 上游返回了空回答，请重试或更换模型");
            reply.LogResponse(content.ToString(), reasoning.ToString());
            reply.LogUsage(usage);
            if (stream)
            {
                if (usage != null && !usageSentAsChunk)
                {
                    Json finalChunk = new Json {
                        {"id", state.Id}, {"object", "chat.completion.chunk"}, {"created", state.Created},
                        {"model", requested}, {"choices", new List<object>()}, {"usage", usage}
                    };
                    EmitChunk(reply, state, finalChunk);
                }
                reply.Finish();
            }
            else
            {
                Json message = new Json { {"role", "assistant"}, {"content", content.ToString()} };
                if (reasoning.Length > 0) message["reasoning_content"] = reasoning.ToString();
                if (toolCalls.Count > 0)
                {
                    List<object> calls = new List<object>();
                    foreach (KeyValuePair<int, Json> pair in toolCalls) calls.Add(pair.Value);
                    message["tool_calls"] = calls;
                    if (finish == "stop") finish = "tool_calls";
                }
                List<object> choices = new List<object>();
                choices.Add(new Dictionary<string, object> {
                    {"index", 0}, {"message", message}, {"finish_reason", finish ?? "stop"}
                });
                Json completion = new Json {
                    {"id", state.Id}, {"object", "chat.completion"}, {"created", state.Created},
                    {"model", requested}, {"choices", choices}
                };
                if (usage != null) completion["usage"] = usage;
                Safe(G.Encode(completion), owner);
                reply.Send(completion);
            }
        }
        static void MergeFrame(Json frame, StringBuilder content, StringBuilder reasoning, List<KeyValuePair<int, Json>> toolCalls, ref string finish, ref Json usage, out bool answer)
        {
            answer = false;
            Json frameUsage = Obj(frame, "usage");
            if (frameUsage != null)
            {
                Json normalized = new Json();
                long prompt = Long(frameUsage, "prompt_tokens", Long(frameUsage, "input_tokens", 0));
                long completion = Long(frameUsage, "completion_tokens", Long(frameUsage, "output_tokens", 0));
                long total = Long(frameUsage, "total_tokens", prompt + completion);
                normalized["prompt_tokens"] = prompt; normalized["completion_tokens"] = completion; normalized["total_tokens"] = total;
                usage = normalized;
            }
            System.Collections.IList choices = List(frame, "choices");
            if (choices == null) return;
            foreach (object raw in choices)
            {
                Json choice = raw as Json;
                if (choice == null) continue;
                Json delta = Obj(choice, "delta") ?? Obj(choice, "message");
                if (delta != null)
                {
                    object contentValue = G.Field(delta, "content");
                    if (contentValue is string && ((string)contentValue).Length > 0)
                    {
                        content.Append((string)contentValue);
                        answer = true;
                    }
                    else if (contentValue is System.Collections.IList)
                    {
                        foreach (object partRaw in (System.Collections.IList)contentValue)
                        {
                            Json part = partRaw as Json;
                            if (part == null) continue;
                            string text = Text(part, "text");
                            if (text.Length > 0) { content.Append(text); answer = true; }
                        }
                    }
                    string thought = Text(delta, "reasoning_content", "reasoning");
                    if (thought.Length > 0) { reasoning.Append(thought); answer = true; }
                    System.Collections.IList calls = List(delta, "tool_calls");
                    if (calls != null && calls.Count > 0)
                    {
                        answer = true;
                        foreach (object callRaw in calls)
                        {
                            Json call = callRaw as Json;
                            if (call == null) continue;
                            int index = (int)Long(call, "index", 0);
                            Json existing = null;
                            for (int i = 0; i < toolCalls.Count; i++)
                                if (toolCalls[i].Key == index) { existing = toolCalls[i].Value; break; }
                            if (existing == null)
                            {
                                existing = new Json { {"index", index} };
                                toolCalls.Add(new KeyValuePair<int, Json>(index, existing));
                            }
                            if (Text(call, "id").Length > 0) existing["id"] = Text(call, "id");
                            if (Text(call, "type").Length > 0) existing["type"] = Text(call, "type");
                            Json fn = Obj(call, "function");
                            if (fn != null)
                            {
                                Json target = Obj(existing, "function");
                                if (target == null) { target = new Json(); existing["function"] = target; }
                                if (Text(fn, "name").Length > 0) target["name"] = Text(fn, "name");
                                if (G.Field(fn, "arguments") is string)
                                {
                                    string previous = Text(target, "arguments");
                                    target["arguments"] = previous + (string)G.Field(fn, "arguments");
                                }
                            }
                        }
                    }
                }
                string reason = Text(choice, "finish_reason");
                if (reason.Length > 0) finish = reason;
            }
        }
        static void Chat(Json body, G.Reply reply)
        {
            bool stream = Bool(body, "stream");
            string requested = Text(body, "model");
            System.Collections.IList messages = List(body, "messages");
            if (requested.Length == 0 || messages == null || messages.Count == 0)
                throw new GatewayError(400, "invalid_request", "请指定模型并提供对话消息");
            bool renewed = false;
            string rejectedAk = null;
            while (true)
            {
                Json owner = rejectedAk != null ? Active(true, rejectedAk) : Active(false, null);
                ModelMeta meta = ResolveMeta(requested, owner);
                Json payload = BuildPayload(body, requested, meta);
                byte[] payloadBytes = Encoding.UTF8.GetBytes(G.Encode(payload));
                ChatLease lease;
                try { lease = BeginLease(owner); }
                catch (GatewayError e)
                {
                    if (e.Status == 401 && !renewed)
                    {
                        rejectedAk = Text(owner, "accessKeyId");
                        renewed = true;
                        continue;
                    }
                    throw;
                }
                bool retry401 = false;
                try
                {
                    string endpoint = Url(SnapHost, "/api/v2/chat/completions");
                    List<KeyValuePair<string, string>> headers = ChatHeaders(requested, lease.Id, meta.Benefit);
                    List<KeyValuePair<string, string>> signed = SignRequest("POST", endpoint, headers, payloadBytes, owner, false, false);
                    HttpWebResponse response;
                    try { response = OpenResponse("POST", endpoint, signed, payloadBytes, 30000, 300000); }
                    catch (GatewayError) { throw; }
                    using (response)
                    {
                        int status = (int)response.StatusCode;
                        if (status == 401 && !renewed)
                        {
                            retry401 = true;
                            rejectedAk = Text(owner, "accessKeyId");
                            renewed = true;
                        }
                        else if (status < 200 || status >= 300)
                        {
                            string errorBody = ReadAll(response);
                            throw MapHttpError(status, errorBody, owner, requested);
                        }
                        else
                        {
                            StreamState state = new StreamState {
                                Requested = requested,
                                Id = "chatcmpl-" + (G.Now * 1000 % 1000000000000000L).ToString(CultureInfo.InvariantCulture),
                                Created = G.Now / 1000
                            };
                            StreamChat(response, owner, state, reply, stream, requested);
                            return;
                        }
                    }
                }
                finally
                {
                    StopLease(lease);
                }
                if (retry401) continue;
                break;
            }
        }

        // ---------- credits ----------
        static object Credits()
        {
            Json owner = Active(false, null);
            string url = BaseUrl() + "/snap-manager/v1/statistics/plugin";
            List<KeyValuePair<string, string>> headers = new List<KeyValuePair<string, string>> {
                new KeyValuePair<string, string>("Accept", "application/json"),
                new KeyValuePair<string, string>("X-Language", Language),
                new KeyValuePair<string, string>("plugin-name", PluginName),
                new KeyValuePair<string, string>("plugin-version", PluginVersion)
            };
            List<KeyValuePair<string, string>> signed = SignRequest("GET", url, headers, new byte[0], owner, false, false);
            HttpResult result = SendHttp("GET", url, signed, null, 20000);
            if (result.Status == 401)
            {
                owner = Active(true, Text(owner, "accessKeyId"));
                signed = SignRequest("GET", url, headers, new byte[0], owner, false, false);
                result = SendHttp("GET", url, signed, null, 20000);
            }
            if (result.Status != 200)
                throw new GatewayError(result.Status >= 400 && result.Status < 500 ? result.Status : 502, "credits",
                    "CodeArts 积分接口返回 HTTP " + result.Status + "：" + Clean(result.Body, owner));
            Json parsed = ParseObject(result.Body);
            if (parsed == null) throw new GatewayError(502, "credits", "CodeArts 积分响应不是合法 JSON");
            List<Json> meters = new List<Json>();
            System.Collections.IList metrics = List(parsed, "metrics");
            if (metrics != null)
                foreach (object raw in metrics)
                {
                    Json metric = raw as Json;
                    if (metric == null) continue;
                    string name = Text(metric, "name");
                    if (name.Length == 0 || !Bool(metric, "show")) continue;
                    if (Long(metric, "usage_token_num", 0) == 0 && Long(metric, "package_token_amount", 0) == 0 &&
                        !Has(metric, "package_credit_total") && !Has(metric, "package_credit_remain") &&
                        !Has(metric, "package_credit_amount") && !Has(metric, "package_credit_used")) continue;
                    meters.Add(metric);
                }
            double partsSum = 0;
            bool anyPart = false;
            foreach (Json meter in meters)
            {
                if (Text(meter, "name") == "usageTotalPackageCredit") continue;
                if (Has(meter, "package_credit_remain"))
                {
                    partsSum += DoubleOf(meter, "package_credit_remain");
                    anyPart = true;
                }
            }
            List<object> wallets = new List<object>();
            double creditLeft = 0;
            bool anyCredit = false;
            bool unlimited = false;
            foreach (Json meter in meters)
            {
                bool hasTotal = Has(meter, "package_credit_amount") || Has(meter, "package_credit_total");
                bool hasUsed = Has(meter, "package_credit_used");
                bool hasRemain = Has(meter, "package_credit_remain");
                if (!hasTotal && !hasUsed && !hasRemain) continue;
                string name = Text(meter, "name");
                string label = MeterLabel(name);
                double total = Has(meter, "package_credit_amount") ? DoubleOf(meter, "package_credit_amount") : DoubleOf(meter, "package_credit_total");
                double used = DoubleOf(meter, "package_credit_used");
                double remain = DoubleOf(meter, "package_credit_remain");
                if (hasRemain)
                {
                    bool duplicated = name == "usageTotalPackageCredit" && anyPart && Math.Abs(partsSum - remain) <= Math.Max(1e-9, Math.Abs(remain) * 1e-6);
                    if (!duplicated) { creditLeft += remain; anyCredit = true; }
                }
                double walletTotal = Math.Max(total, Math.Max(remain, 0));
                if (walletTotal <= 0 && hasTotal) walletTotal = Math.Max(0, used + remain);
                wallets.Add(new Dictionary<string, object> {
                    {"name", label}, {"remain", Math.Round(remain, 2)}, {"total", Math.Round(walletTotal, 2)}, {"unit", "积分"}
                });
            }
            Json package = Obj(parsed, "package");
            string planName = package != null ? Text(package, "package_name_en", "package_name_cn", "spec_code") : "";
            return new {
                available = anyCredit ? (double?)Math.Round(creditLeft, 2) : null,
                unlimited,
                unit = "积分",
                wallets,
                subscription = planName
            };
        }
        static string MeterLabel(string name)
        {
            switch (name)
            {
                case "usageDataCodeCompletions": return "代码补全额度";
                case "usageDataChatMessages": return "对话消息额度";
                case "usageTokenChatMessages": return "对话 token 额度";
                case "usageTotalPackageCredit": return "套餐积分";
                case "usageBasicPackageCredit": return "基础包积分";
                case "usageOnDemandPackageCredit": return "按需付费积分";
                case "usageBonusPackageCredit": return "赠送积分";
                default: return name;
            }
        }

        // ---------- welfare / checkin ----------
        static string WelfareDate(long nowMs)
        {
            DateTime utc = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddMilliseconds(nowMs).AddHours(8);
            return utc.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        }
        static Json WelfareRequest(Json owner, string method, string path, Json bodyObj)
        {
            string url = BaseUrl() + path;
            byte[] payload = bodyObj != null ? Encoding.UTF8.GetBytes(G.Encode(bodyObj)) : new byte[0];
            List<KeyValuePair<string, string>> headers = new List<KeyValuePair<string, string>> {
                new KeyValuePair<string, string>("Content-Type", "application/json"),
                new KeyValuePair<string, string>("Agent-Type", "PromptCenter"),
                new KeyValuePair<string, string>("X-Language", Language)
            };
            List<KeyValuePair<string, string>> signed = SignRequest(method, url, headers, payload, owner, false, false);
            HttpResult result = SendHttp(method, url, signed, method == "GET" ? null : payload, 20000);
            if (result.Status != 200)
                throw new GatewayError(result.Status >= 400 && result.Status < 500 ? result.Status : 502, "welfare",
                    "CodeArts 活动接口返回 HTTP " + result.Status + "：" + Clean(result.Body, owner));
            Json parsed = ParseObject(result.Body);
            if (parsed == null) throw new GatewayError(502, "welfare", "CodeArts 活动接口响应不是合法 JSON");
            bool hasCode = Has(parsed, "code");
            bool zero = false;
            if (hasCode)
            {
                object rawCode = G.Field(parsed, "code");
                if (rawCode is long) zero = (long)rawCode == 0;
                else if (rawCode is int) zero = (int)rawCode == 0;
                else zero = rawCode != null && rawCode.ToString().Trim() == "0";
            }
            if (!zero) throw new GatewayError(502, "welfare", "CodeArts 活动接口未确认成功（需要 code=0），未记录为已领取");
            return Obj(parsed, "data") ?? new Json();
        }
        static Campaign CampaignOf(Json item)
        {
            Campaign campaign = new Campaign();
            campaign.RawId = G.Field(item, "campaignId");
            campaign.Key = CampaignKey(campaign.RawId);
            campaign.Kind = Text(item, "type");
            campaign.Title = Text(item, "title");
            campaign.Claimable = Bool(item, "claimable");
            campaign.Status = Text(item, "status");
            campaign.BenefitAmount = DoubleOf(item, "benefitAmount");
            campaign.BenefitUnit = Text(item, "benefitUnit");
            return campaign;
        }
        static string CampaignKey(object raw)
        {
            if (raw == null) return "";
            if (raw is string) return ((string)raw).Trim();
            if (raw is int || raw is long || raw is double || raw is decimal) return raw.ToString();
            return "";
        }
        static List<Campaign> Delivery(Json owner)
        {
            Json data = WelfareRequest(owner, "GET", "/v1/ops/delivery?channel=IDE", null);
            System.Collections.IList items = List(data, "items");
            if (items == null) throw new GatewayError(502, "welfare", "CodeArts 活动列表响应缺少 items");
            List<Campaign> list = new List<Campaign>();
            foreach (object raw in items)
            {
                Json item = raw as Json;
                if (item != null) list.Add(CampaignOf(item));
            }
            return list;
        }
        static Json LoadLedger(Json account, long nowMs)
        {
            Json stored = Obj(account, "welfareLedger");
            string today = WelfareDate(nowMs);
            if (stored == null) return NewLedger(today);
            long version = Long(stored, "version", 0);
            if (version != LedgerVersion) throw new GatewayError(409, "welfare_ledger", "CodeArts 领取台账版本不可读，已停止写入，请重新登录后再试");
            string day = Text(stored, "day");
            long attempts = Long(stored, "attempts", -1);
            if (day.Length == 0 || attempts < 0 || attempts > 6)
                throw new GatewayError(409, "welfare_ledger", "CodeArts 领取台账不可读，已停止写入");
            if (String.CompareOrdinal(day, today) > 0)
                throw new GatewayError(409, "welfare_ledger", "系统日期（" + today + "）早于领取记录（" + day + "），请检查系统时间");
            if (day != today) return NewLedger(today);
            Json copy = ParseObject(G.Encode(stored));
            return copy ?? NewLedger(today);
        }
        static Json NewLedger(string day)
        {
            return new Json {
                {"version", LedgerVersion}, {"day", day}, {"attempts", 0L}, {"lastAttemptMs", 0L},
                {"accepted", false}, {"campaigns", new Json()}
            };
        }
        static void SaveLedger(Json ledger)
        {
            lock (Gate)
            {
                Json acc = Account;
                if (Text(acc, "accessKeyId").Length == 0) throw new GatewayError(401, "login_required", "尚未登录 CodeArts");
                Json copy = new Json(acc);
                copy["welfareLedger"] = ledger;
                Save(copy);
            }
        }
        static void PutCampaignProgress(Json ledger, string key, bool claimed, string idempotentKey)
        {
            Json campaigns = Obj(ledger, "campaigns");
            if (campaigns == null) { campaigns = new Json(); ledger["campaigns"] = campaigns; }
            Json progress = Obj(campaigns, key);
            if (progress == null) progress = new Json { {"idempotentKey", ""}, {"claimed", false}, {"confirmed", false} };
            if (idempotentKey != null) progress["idempotentKey"] = idempotentKey;
            if (claimed) progress["claimed"] = true;
            campaigns[key] = progress;
        }
        static Json GetCampaignProgress(Json ledger, string key)
        {
            Json campaigns = Obj(ledger, "campaigns");
            return campaigns != null ? Obj(campaigns, key) : null;
        }
        sealed class WelfareOutcome
        {
            internal string Kind; // confirmed, already, noteligible
            internal double Amount;
            internal List<Campaign> Before, After;
        }
        static WelfareOutcome ClaimRewards(Json owner, Func<Campaign, bool> selector)
        {
            long now = G.Now;
            List<Campaign> items = Delivery(owner);
            List<Campaign> picked = new List<Campaign>();
            foreach (Campaign c in items) if (selector(c)) picked.Add(c);
            WelfareOutcome outcome = new WelfareOutcome { Before = picked, After = new List<Campaign>() };
            if (picked.Count == 0) { outcome.Kind = "noteligible"; return outcome; }
            bool allConfirmed = true;
            foreach (Campaign c in picked) if (!c.IsConfirmed()) { allConfirmed = false; break; }
            if (allConfirmed)
            {
                outcome.Kind = "already";
                outcome.After = picked;
                return outcome;
            }
            bool anyWork = false;
            foreach (Campaign c in picked) if (c.HasWork()) { anyWork = true; break; }
            if (!anyWork) { outcome.Kind = "noteligible"; return outcome; }
            Json ledger;
            lock (Gate)
            {
                Json acc = Account;
                ledger = LoadLedger(acc, now);
            }
            ledger["attempts"] = Math.Min(6L, Long(ledger, "attempts", 0) + 1);
            ledger["lastAttemptMs"] = now;
            ledger["accepted"] = false;
            SaveLedger(ledger);
            foreach (Campaign item in picked)
            {
                if (item.IsConfirmed()) continue;
                Json progress = GetCampaignProgress(ledger, item.Key);
                bool claimed = progress != null ? Bool(progress, "claimed") : false;
                string idempotentKey = progress != null ? Text(progress, "idempotentKey") : "";
                if (item.Status == "CLAIMED") claimed = true;
                if (!claimed && item.Claimable)
                {
                    if (idempotentKey.Length == 0) idempotentKey = "claim_" + item.Key + "_" + now.ToString(CultureInfo.InvariantCulture);
                    PutCampaignProgress(ledger, item.Key, claimed, idempotentKey);
                    SaveLedger(ledger);
                    Json claimBody = new Json { {"campaignId", item.RawId}, {"idempotentKey", idempotentKey}, {"channel", "IDE"} };
                    Json claimData = WelfareRequest(owner, "POST", "/v1/ops/claim", claimBody);
                    string returned = CampaignKey(G.Field(claimData, "campaignId"));
                    if (returned.Length == 0 || returned != item.Key)
                        throw new GatewayError(502, "welfare", "CodeArts 领取响应活动 ID 不匹配（要 " + item.Key + "，回 " + returned + "），未进入确认阶段");
                    claimed = true;
                    PutCampaignProgress(ledger, item.Key, true, idempotentKey);
                    SaveLedger(ledger);
                }
                if (claimed)
                {
                    PutCampaignProgress(ledger, item.Key, true, idempotentKey);
                    Json confirmBody = new Json { {"campaignId", item.RawId} };
                    WelfareRequest(owner, "POST", "/v1/ops/confirm", confirmBody);
                }
            }
            List<Campaign> verified = Delivery(owner);
            outcome.After = verified;
            double amount = 0;
            Json campaigns = Obj(ledger, "campaigns");
            foreach (Campaign item in picked)
            {
                if (!item.HasWork()) continue;
                bool confirmed = false;
                foreach (Campaign seen in verified)
                    if (seen.Key == item.Key && seen.Kind == item.Kind && seen.IsConfirmed()) { confirmed = true; break; }
                if (!confirmed)
                    throw new GatewayError(502, "welfare_unconfirmed", "请求已提交，但官方活动列表尚未确认到账；将重试确认，不显示领取成功");
                if (campaigns != null)
                {
                    Json progress = GetCampaignProgress(ledger, item.Key);
                    if (progress != null) progress["confirmed"] = true;
                }
                amount += item.BenefitAmount;
            }
            outcome.Kind = "confirmed";
            outcome.Amount = amount;
            ledger["accepted"] = true;
            SaveLedger(ledger);
            return outcome;
        }
        static object Checkin()
        {
            Json owner = Active(false, null);
            WelfareOutcome outcome;
            try { outcome = ClaimRewards(owner, delegate(Campaign c) { return c.Kind == "USER_LOGIN" && c.BenefitUnit == "CREDIT" && c.Key.Length > 0; }); }
            catch (GatewayError e)
            {
                if (e.Status == 401) throw new GatewayError(401, "login_required", "CodeArts 登录已失效，请重新登录");
                throw;
            }
            if (outcome.Kind == "confirmed")
            {
                long points = (long)Math.Round(outcome.Amount);
                return new { ok = true, already = false, points, message = "签到成功" };
            }
            if (outcome.Kind == "already")
                return new { ok = true, already = true, points = 0L, message = "今日已签到并确认" };
            return new { ok = false, already = false, points = 0L, message = "当前没有可领取的每日福利" };
        }
        static object Rewards(string route, Json body)
        {
            if (route == "GET rewards")
            {
                Json owner = Active(false, null);
                List<Campaign> items = Delivery(owner);
                List<object> tasks = new List<object>();
                foreach (Campaign c in items)
                {
                    if (c.Kind != "NEW_USER_REGISTER" || c.Key.Length == 0 || c.IsConfirmed()) continue;
                    tasks.Add(new Dictionary<string, object> { {"code", c.Key}, {"name", "新用户注册礼"}, {"claimable", true} });
                }
                return new { tasks };
            }
            if (route == "POST rewards/accept" || route == "POST rewards/claim")
            {
                string code = Text(body, "code");
                if (code.Length == 0) throw new GatewayError(400, "task", "缺少福利活动编号");
                Json owner = Active(false, null);
                WelfareOutcome outcome = ClaimRewards(owner, delegate(Campaign c) { return c.Kind == "NEW_USER_REGISTER" && c.Key == code; });
                if (outcome.Kind == "noteligible") throw new GatewayError(404, "task", "未找到可领取的新用户注册礼");
                return new { ok = true };
            }
            throw new GatewayError(404, "route", "接口不存在");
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
                    Safe(text, owner);
                    reply.Send(result);
                }
                else reply.Send(result);
            }
            catch (GatewayError) { throw; }
            catch (Exception)
            {
                throw new GatewayError(502, "unavailable", "CodeArts 网关请求失败，请检查网络和账号状态");
            }
        }
    }
}
