using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Text;
using Json = System.Collections.Generic.Dictionary<string, object>;
using G = LearningOSLauncher.Gateway;

namespace LearningOSLauncher
{
    // In-memory ring buffer of recent AI chat requests. Never persisted to disk.
    static class RequestLog
    {
        const int MaxEntries = 100;
        const int MaxMessagesChars = 16000;
        const int MaxResponseChars = 16000;
        static readonly object Gate = new object();
        static readonly List<Entry> Entries = new List<Entry>();
        static long NextId;

        internal sealed class Entry
        {
            internal long Id;
            internal string Provider = "", Model = "", Messages = "";
            internal bool Stream;
            internal long StartedAt, StartTicks, FirstTokenMs = -1, DurationMs;
            internal int Status = 200;
            internal string Error = "", Response = "", Reasoning = "";
            internal long PromptTokens, CompletionTokens, TotalTokens;
            internal bool Finished;

            long ElapsedMs()
            {
                long ticks = Stopwatch.GetTimestamp() - StartTicks;
                return (long)Math.Round(ticks * 1000.0 / Stopwatch.Frequency);
            }
            internal void MarkFirstToken()
            {
                lock (Gate)
                {
                    if (FirstTokenMs < 0) FirstTokenMs = ElapsedMs();
                }
            }
            internal void SetResponse(string content, string reasoning)
            {
                lock (Gate)
                {
                    Response = Truncate(content ?? "", MaxResponseChars);
                    Reasoning = Truncate(reasoning ?? "", MaxResponseChars);
                }
            }
            internal void SetUsage(Json usage)
            {
                if (usage == null) return;
                long prompt = Number(usage, "prompt_tokens", "input_tokens");
                long completion = Number(usage, "completion_tokens", "output_tokens");
                long total = Number(usage, "total_tokens", null);
                if (total == 0) total = prompt + completion;
                if (prompt == 0 && completion == 0 && total == 0) return;
                lock (Gate)
                {
                    PromptTokens = prompt;
                    CompletionTokens = completion;
                    TotalTokens = total;
                }
            }
            internal void Fail(int status, string message)
            {
                lock (Gate)
                {
                    Status = status;
                    Error = Truncate(message ?? "", 600);
                }
            }
            internal void Finish()
            {
                lock (Gate)
                {
                    if (Finished) return;
                    Finished = true;
                    DurationMs = ElapsedMs();
                }
            }
            internal Json Snapshot()
            {
                lock (Gate)
                {
                    double? speed = null;
                    if (CompletionTokens > 0 && DurationMs > 0)
                        speed = Math.Round(CompletionTokens * 1000.0 / DurationMs, 2);
                    Json item = new Json();
                    item["id"] = Id;
                    item["provider"] = Provider;
                    item["model"] = Model;
                    item["stream"] = Stream;
                    item["startedAt"] = StartedAt;
                    item["durationMs"] = DurationMs;
                    item["firstTokenMs"] = FirstTokenMs >= 0 ? (object)FirstTokenMs : null;
                    item["status"] = Status;
                    item["error"] = Error;
                    item["promptTokens"] = PromptTokens;
                    item["completionTokens"] = CompletionTokens;
                    item["totalTokens"] = TotalTokens;
                    item["tokensPerSecond"] = speed.HasValue ? (object)speed.Value : null;
                    item["requestMessages"] = Messages;
                    item["response"] = Response;
                    item["reasoning"] = Reasoning;
                    return item;
                }
            }
        }

        static long Number(Json obj, string key, string alt)
        {
            object value = G.Field(obj, key);
            if (value == null && alt != null) value = G.Field(obj, alt);
            if (value == null) return 0;
            if (value is long) return (long)value;
            if (value is int) return (int)value;
            double number;
            if (Double.TryParse(value.ToString(), NumberStyles.Any, CultureInfo.InvariantCulture, out number)) return (long)number;
            return 0;
        }
        static string Truncate(string text, int limit)
        {
            if (string.IsNullOrEmpty(text)) return "";
            return text.Length <= limit ? text : text.Substring(0, limit) + "…";
        }
        internal static Entry Begin(string provider, Json body)
        {
            Entry entry = new Entry();
            entry.Provider = provider ?? "";
            entry.Model = body != null ? G.Str(body, "model") : "";
            entry.Stream = body != null && Object.Equals(G.Field(body, "stream"), true);
            object messages = body != null ? G.Field(body, "messages") : null;
            if (messages != null)
            {
                string text = "";
                try { text = G.Encode(messages); } catch { text = ""; }
                entry.Messages = Truncate(text, MaxMessagesChars);
            }
            entry.StartedAt = G.Now;
            entry.StartTicks = Stopwatch.GetTimestamp();
            lock (Gate)
            {
                entry.Id = ++NextId;
                Entries.Add(entry);
                if (Entries.Count > MaxEntries) Entries.RemoveRange(0, Entries.Count - MaxEntries);
            }
            return entry;
        }
        internal static object Snapshot()
        {
            List<object> logs = new List<object>();
            lock (Gate)
            {
                for (int i = Entries.Count - 1; i >= 0; i--) logs.Add(Entries[i].Snapshot());
            }
            return new { logs };
        }
    }
}
