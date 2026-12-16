using System;
using System.Collections.Generic;
using System.Net;
using Json = System.Collections.Generic.Dictionary<string, object>;
using G = LearningOSLauncher.Gateway;

namespace LearningOSLauncher
{
    static class WorkBuddyCommon
    {
        internal const string SystemPrompt = "你是一个得力助手";
        internal const string CnUserAgent = "WorkBuddy/5.9.3 WorkBuddy/5.9.3 CLI/2.165.0";
        internal const string IntlGeneralUserAgent = "workbuddy-ai/5.8.4 WorkBuddy/5.8.4 CLI/2.161.0";
        internal const string IntlChatUserAgent = "WorkBuddy/5.8.4 workbuddy-ai/5.8.4 CLI/2.161.0";

        static string Id32() { return Guid.NewGuid().ToString("N"); }
        static string Id16() { return Guid.NewGuid().ToString("N").Substring(0, 16); }

        internal static void ApplyLoginHeaders(HttpWebRequest req, bool intl, string authority, bool state)
        {
            req.UserAgent = intl ? IntlGeneralUserAgent : CnUserAgent;
            req.Accept = "application/json, text/plain, */*";
            req.Headers["X-Requested-With"] = "XMLHttpRequest";
            req.Headers["X-Request-ID"] = Id32();
            req.Headers["X-Product"] = "SaaS";
            req.Headers["X-No-Authorization"] = "true";
            req.Headers["X-No-User-Id"] = "true";
            req.Headers["X-No-Enterprise-Id"] = "true";
            req.Headers["X-No-Department-Info"] = "true";
            if (state && authority.Length > 0)
            {
                req.Headers["X-Domain"] = authority;
                req.Headers["X-Custom-Channel-Id"] = "unknown";
            }
        }

        internal static void ApplyChatHeaders(HttpWebRequest req, bool intl)
        {
            req.UserAgent = intl ? IntlChatUserAgent : CnUserAgent;
            req.Headers["X-IDE-Type"] = "WorkBuddy";
            req.Headers["X-IDE-Name"] = "WorkBuddy";
            req.Headers["X-IDE-Version"] = intl ? "5.8.4" : "5.9.3";
            req.Headers["X-Product"] = "SaaS";
            req.Headers["X-Agent-Intent"] = "craft";
            req.Headers["X-Agent-Purpose"] = "conversation";
            req.Headers["X-Agent-Type"] = "main";
            req.Headers["X-Private-Data"] = "true";
            string conversation = Id32(), requestId = Id32(), messageId = Id32(), traceId = Id32(), spanId = Id16();
            req.Headers["X-Conversation-ID"] = conversation;
            req.Headers["X-Conversation-Request-ID"] = requestId;
            req.Headers["X-Root-Request-ID"] = requestId;
            req.Headers["X-Conversation-Message-ID"] = messageId;
            req.Headers["X-Request-ID"] = messageId;
            req.Headers["X-Trace-ID"] = traceId;
            req.Headers["traceparent"] = "00-" + traceId + "-" + spanId + "-01";
            req.Headers["b3"] = traceId + "-" + spanId + "-1";
            req.Headers["X-B3-TraceId"] = traceId;
            req.Headers["X-B3-SpanId"] = spanId;
            req.Headers["X-B3-Sampled"] = "1";
            req.Headers["X-Requested-With"] = "XMLHttpRequest";
            if (intl) req.Headers["X-Domain"] = "www.workbuddy.ai";
            else req.Headers["X-Agent-Runtime"] = "local-agent";
        }

        internal static Json PrepareChatInput(Json input)
        {
            Json next = new Json(input);
            System.Collections.IList messages = G.Field(input, "messages") as System.Collections.IList;
            if (messages == null || messages.Count == 0) return next;
            Json first = messages[0] as Json;
            string role = first != null ? G.Str(first, "role") : "";
            if (string.Equals(role, "system", StringComparison.OrdinalIgnoreCase)) return next;
            List<object> withSystem = new List<object>();
            withSystem.Add(new Json { {"role", "system"}, {"content", SystemPrompt} });
            foreach (object item in messages) withSystem.Add(item);
            next["messages"] = withSystem;
            return next;
        }

        static double? NumberValue(object raw)
        {
            if (raw == null || raw is bool) return null;
            double number;
            if (!Double.TryParse(raw.ToString().Trim(), System.Globalization.NumberStyles.Any,
                System.Globalization.CultureInfo.InvariantCulture, out number)) return null;
            if (Double.IsNaN(number) || Double.IsInfinity(number) || number < 0) return null;
            return number;
        }
        internal static void CapacityOf(Json item, out double? total, out double? left)
        {
            Json detail = null;
            if (G.Num(item, "CapacityType", 0) == 4)
            {
                System.Collections.IList details = G.Field(item, "SlicePeriodUsageDetails") as System.Collections.IList;
                if (details != null && details.Count > 0) detail = details[0] as Json;
            }
            if (detail != null)
            {
                total = NumberValue(G.Field(detail, "SlicePeriodCapacitySizePrecise"));
                left = NumberValue(G.Field(detail, "SlicePeriodCapacityRemainPrecise"));
            }
            else
            {
                total = NumberValue(G.Field(item, "CycleCapacitySizePrecise"));
                left = NumberValue(G.Field(item, "CycleCapacityRemainPrecise"));
                if (!total.HasValue) total = NumberValue(G.Field(item, "CapacitySizePrecise"));
                if (!left.HasValue) left = NumberValue(G.Field(item, "CapacityRemainPrecise"));
            }
            if (left.HasValue && total.HasValue) left = Math.Min(left.Value, total.Value);
        }
        internal static Json UnwrapResponseData(Json data)
        {
            if (data == null) return null;
            Json response = G.Field(data, "Response") as Json;
            if (response != null)
            {
                Json inner = G.Field(response, "Data") as Json;
                return inner ?? response;
            }
            Json nested = G.Field(data, "data") as Json;
            return nested ?? data;
        }
        internal static object ParseUsageAccounts(Json data)
        {
            Json root = UnwrapResponseData(data);
            if (root == null) return null;
            System.Collections.IList accounts = G.Field(root, "Accounts") as System.Collections.IList;
            if (accounts == null) return null;
            List<object> wallets = new List<object>();
            double sum = 0;
            bool known = false, unlimited = false;
            string plan = "";
            foreach (object raw in accounts)
            {
                Json account = raw as Json;
                if (account == null) continue;
                System.Collections.IList packages = G.Field(account, "packages") as System.Collections.IList;
                if (packages != null)
                {
                    foreach (object packRaw in packages)
                    {
                        Json pack = packRaw as Json;
                        if (pack == null) continue;
                        long remain = G.Num(pack, "remain", -1);
                        if (remain >= 0) { sum += remain; known = true; }
                        unlimited |= Object.Equals(G.Field(pack, "unlimited"), true) ||
                            remain == -1 && G.Field(pack, "remain") != null;
                        string name = G.Str(pack, "name");
                        if (name.Length == 0) name = G.Str(pack, "PackageName");
                        if (plan.Length == 0 && name.Length > 0) plan = name;
                        wallets.Add(new Dictionary<string, object> {
                            {"name", name}, {"remain", remain}, {"total", G.Num(pack, "total", 0)}, {"unit", G.Str(pack, "unit")}
                        });
                    }
                    continue;
                }
                double? total, left;
                CapacityOf(account, out total, out left);
                string resourceName = G.Str(account, "PackageName").Trim();
                if (resourceName.Length == 0) resourceName = G.Str(account, "PackageCode");
                if (resourceName.Length == 0) resourceName = "积分包";
                if (resourceName.IndexOf("Plan", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    resourceName.IndexOf("Subscription", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    resourceName.IndexOf("套餐", StringComparison.Ordinal) >= 0 || plan.Length == 0) plan = resourceName;
                if (left.HasValue) { sum += left.Value; known = true; }
                double remainValue = left ?? 0;
                double totalValue = Math.Max(total ?? remainValue, remainValue);
                wallets.Add(new Dictionary<string, object> {
                    {"name", resourceName}, {"remain", Math.Round(remainValue, 2)},
                    {"total", Math.Round(totalValue, 2)}, {"unit", "积分"}
                });
            }
            if (wallets.Count == 0) return null;
            return new Dictionary<string, object> {
                {"available", known ? (object)Math.Round(sum, 2) : null}, {"unlimited", unlimited},
                {"unit", "积分"}, {"wallets", wallets}, {"subscription", plan.Length > 0 ? plan : "个人版"}
            };
        }
    }
}
