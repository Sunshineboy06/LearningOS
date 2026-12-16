using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;

namespace LearningOSLauncher
{
    static class Program
    {
        const int DefaultPort = 5180;
        static int gatewayPort = -1;
        const string Host = "localhost";

        sealed class ClientState
        {
            public TcpClient Client;
            public string Root;
            public ClientState(TcpClient client, string root)
            {
                Client = client;
                Root = root;
            }
        }

        static readonly Dictionary<string, string> MimeTypes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            { ".html", "text/html; charset=utf-8" },
            { ".htm", "text/html; charset=utf-8" },
            { ".js", "text/javascript; charset=utf-8" },
            { ".mjs", "text/javascript; charset=utf-8" },
            { ".css", "text/css; charset=utf-8" },
            { ".json", "application/json; charset=utf-8" },
            { ".webmanifest", "application/manifest+json; charset=utf-8" },
            { ".wasm", "application/wasm" },
            { ".data", "application/octet-stream" },
            { ".onnx", "application/octet-stream" },
            { ".png", "image/png" },
            { ".jpg", "image/jpeg" },
            { ".jpeg", "image/jpeg" },
            { ".svg", "image/svg+xml" },
            { ".ico", "image/x-icon" },
            { ".woff2", "font/woff2" },
            { ".woff", "font/woff" },
            { ".ttf", "font/ttf" },
            { ".pdf", "application/pdf" },
            { ".txt", "text/plain; charset=utf-8" }
        };

        [STAThread]
        static int Main(string[] args)
        {
            int port = DefaultPort;
            bool noBrowser = false;
            string serveRoot = null;
            for (int i = 0; i < args.Length; i++)
            {
                string arg = args[i];
                if (arg == "--port" || arg == "-p")
                {
                    int parsed;
                    if (i + 1 < args.Length && int.TryParse(args[i + 1], out parsed) && parsed > 0 && parsed < 65536)
                    {
                        port = parsed;
                    }
                    i++;
                }
                else if (arg == "--serve" && i + 1 < args.Length)
                {
                    serveRoot = args[i + 1];
                    i++;
                }
                else if (arg == "--gateway-port" && i + 1 < args.Length)
                {
                    if (!Int32.TryParse(args[++i], out gatewayPort) || gatewayPort < 0 || gatewayPort > 65535) return 2;
                }
                else if (arg == "--no-browser")
                {
                    noBrowser = true;
                }
            }

            if (serveRoot != null)
            {
                return RunServer(serveRoot, port);
            }

            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string appDir = Path.Combine(baseDir, "app");
            if (!Directory.Exists(appDir))
            {
                appDir = Path.Combine(baseDir, "dist");
            }
            if (!Directory.Exists(appDir))
            {
                appDir = baseDir;
            }
            if (appDir.Length > 3 && appDir.EndsWith("\\", StringComparison.Ordinal))
            {
                appDir = appDir.Substring(0, appDir.Length - 1);
            }

            if (!PortOpen(port))
            {
                string exe = Process.GetCurrentProcess().MainModule.FileName;
                ProcessStartInfo server = new ProcessStartInfo();
                server.FileName = exe;
                if (port != DefaultPort)
                {
                    server.Arguments = "--port " + port + " --serve \"" + appDir + "\"";
                }
                else
                {
                    server.Arguments = "--serve \"" + appDir + "\"";
                }
                if (gatewayPort >= 0) server.Arguments += " --gateway-port " + gatewayPort;
                server.UseShellExecute = false;
                server.CreateNoWindow = true;
                server.WindowStyle = ProcessWindowStyle.Hidden;
                server.WorkingDirectory = baseDir;
                try
                {
                    Process.Start(server);
                }
                catch
                {
                    // Fall through and try opening the URL anyway.
                }
                for (int i = 0; i < 60 && !PortOpen(port); i++)
                {
                    Thread.Sleep(100);
                }
            }

            string url = "http://" + Host + ":" + port + "/";
            if (!noBrowser)
            {
                LaunchBrowser(url);
            }
            return 0;
        }

        static bool PortOpen(int port)
        {
            try
            {
                using (TcpClient probe = new TcpClient())
                {
                    IAsyncResult result = probe.BeginConnect(IPAddress.Loopback, port, null, null);
                    bool connected = result.AsyncWaitHandle.WaitOne(250, false);
                    if (!connected)
                    {
                        return false;
                    }
                    probe.EndConnect(result);
                    return true;
                }
            }
            catch
            {
                return false;
            }
        }

        static void LaunchBrowser(string url)
        {
            string programFilesX86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);

            string[] candidates = new string[]
            {
                Path.Combine(programFilesX86, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(programFiles, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(localAppData, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(programFilesX86, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(programFiles, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(localAppData, @"Google\Chrome\Application\chrome.exe")
            };

            foreach (string exe in candidates)
            {
                if (!File.Exists(exe))
                {
                    continue;
                }
                try
                {
                    ProcessStartInfo psi = new ProcessStartInfo();
                    psi.FileName = exe;
                    psi.Arguments = "--profile-directory=Default --app=" + url;
                    psi.UseShellExecute = false;
                    psi.WorkingDirectory = Path.GetDirectoryName(exe);
                    Process.Start(psi);
                    return;
                }
                catch
                {
                    // Try the next installed browser.
                }
            }

            try
            {
                ProcessStartInfo fallback = new ProcessStartInfo();
                fallback.FileName = url;
                fallback.UseShellExecute = true;
                Process.Start(fallback);
            }
            catch
            {
                // Nothing else to do.
            }
        }

        static int RunServer(string root, int port)
        {
            if (!Directory.Exists(root))
            {
                return 1;
            }
            string fullRoot = Path.GetFullPath(root);
            // The framework compiler may otherwise negotiate only obsolete TLS versions.
            ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072;
            ServicePointManager.DefaultConnectionLimit = 12;

            TcpListener v4;
            try
            {
                v4 = new TcpListener(IPAddress.Loopback, port);
                v4.Start(64);
            }
            catch
            {
                // Another instance is already serving this port.
                return 0;
            }

            if (gatewayPort < 0) gatewayPort = port == DefaultPort ? 5181 : 0;
            if (gatewayPort > 0 && gatewayPort != port)
            {
                Thread gateway = new Thread(delegate()
                {
                    try
                    {
                        TcpListener api = new TcpListener(IPAddress.Loopback, gatewayPort);
                        api.Start(32);
                        while (true)
                            ThreadPool.QueueUserWorkItem(HandleClient, new ClientState(api.AcceptTcpClient(), null));
                    }
                    catch (SocketException) { /* The data service may already own this port. */ }
                });
                gateway.IsBackground = true;
                gateway.Start();
            }

            Thread v6Thread = new Thread(delegate()
            {
                try
                {
                    TcpListener v6 = new TcpListener(IPAddress.IPv6Loopback, port);
                    v6.Start(64);
                    while (true)
                    {
                        TcpClient client = v6.AcceptTcpClient();
                        ThreadPool.QueueUserWorkItem(HandleClient, new ClientState(client, fullRoot));
                    }
                }
                catch
                {
                    // IPv6 loopback is unavailable; IPv4 loopback remains active.
                }
            });
            v6Thread.IsBackground = true;
            v6Thread.Start();

            while (true)
            {
                try
                {
                    TcpClient client = v4.AcceptTcpClient();
                    ThreadPool.QueueUserWorkItem(HandleClient, new ClientState(client, fullRoot));
                }
                catch
                {
                    Thread.Sleep(40);
                }
            }
        }

        static void HandleClient(object state)
        {
            ClientState cs = (ClientState)state;
            TcpClient client = cs.Client;
            try
            {
                client.ReceiveTimeout = 8000;
                client.SendTimeout = 15000;
                using (NetworkStream stream = client.GetStream())
                {
                    byte[] buffer = new byte[8192];
                    int total = 0;
                    while (total < buffer.Length)
                    {
                        int read = stream.Read(buffer, total, buffer.Length - total);
                        if (read <= 0)
                        {
                            break;
                        }
                        total += read;
                        string seen = Encoding.ASCII.GetString(buffer, 0, total);
                        if (seen.IndexOf("\r\n\r\n", StringComparison.Ordinal) >= 0)
                        {
                            break;
                        }
                    }

                    string requestText = Encoding.ASCII.GetString(buffer, 0, total);
                    int lineEnd = requestText.IndexOf("\r\n", StringComparison.Ordinal);
                    string firstLine = lineEnd >= 0 ? requestText.Substring(0, lineEnd) : requestText;
                    string[] parts = firstLine.Split(' ');
                    if (parts.Length < 2)
                    {
                        return;
                    }
                    string method = parts[0].ToUpperInvariant();
                    string rawUrl = parts[1];
                    int query = rawUrl.IndexOf('?');
                    if (query >= 0)
                    {
                        rawUrl = rawUrl.Substring(0, query);
                    }
                    string path;
                    try
                    {
                        path = Uri.UnescapeDataString(rawUrl);
                    }
                    catch
                    {
                        path = rawUrl;
                    }
                    if (path.StartsWith("/gw/", StringComparison.Ordinal) ||
                        path.StartsWith("/local-ai/", StringComparison.Ordinal))
                    {
                        Gateway.Handle(stream, ((IPEndPoint)client.Client.LocalEndPoint).Port,
                            method, path, requestText, buffer, total);
                        return;
                    }
                    if (method != "GET" && method != "HEAD")
                    {
                        new Gateway.Reply(stream).Error(404,"route","没有对应的服务接口，请检查 API 地址和端口");
                        return;
                    }
                    if (cs.Root == null || path.IndexOf("accounts.json", StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        WriteSimple(stream, "404 Not Found", "Not found");
                        return;
                    }
                    if (path == "" || path == "/")
                    {
                        path = "/index.html";
                    }

                    string relative = path.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
                    string fullPath = Path.GetFullPath(Path.Combine(cs.Root, relative));
                    if (fullPath != cs.Root &&
                        !fullPath.StartsWith(cs.Root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                    {
                        WriteSimple(stream, "403 Forbidden", "Forbidden");
                        return;
                    }
                    if (!File.Exists(fullPath) && !Path.HasExtension(fullPath))
                    {
                        fullPath = Path.Combine(cs.Root, "index.html");
                    }
                    if (!File.Exists(fullPath))
                    {
                        WriteSimple(stream, "404 Not Found", "Not found");
                        return;
                    }

                    FileInfo info = new FileInfo(fullPath);
                    string ext = Path.GetExtension(fullPath);
                    string mime;
                    if (!MimeTypes.TryGetValue(ext, out mime))
                    {
                        mime = "application/octet-stream";
                    }
                    StringBuilder headers = new StringBuilder();
                    headers.Append("HTTP/1.1 200 OK\r\n");
                    headers.Append("Content-Type: ").Append(mime).Append("\r\n");
                    headers.Append("Content-Length: ").Append(info.Length).Append("\r\n");
                    headers.Append("Cache-Control: no-cache\r\n");
                    headers.Append("Connection: close\r\n\r\n");
                    byte[] headerBytes = Encoding.ASCII.GetBytes(headers.ToString());
                    stream.Write(headerBytes, 0, headerBytes.Length);
                    if (method != "HEAD")
                    {
                        using (FileStream file = File.OpenRead(fullPath))
                        {
                            byte[] chunk = new byte[65536];
                            int read;
                            while ((read = file.Read(chunk, 0, chunk.Length)) > 0)
                            {
                                stream.Write(chunk, 0, read);
                            }
                        }
                    }
                }
            }
            catch
            {
                // Client disconnected or request was malformed.
            }
            finally
            {
                try
                {
                    client.Close();
                }
                catch
                {
                    // ignore
                }
            }
        }

        static void WriteSimple(NetworkStream stream, string status, string text)
        {
            byte[] body = Encoding.UTF8.GetBytes(text);
            string headers = "HTTP/1.1 " + status + "\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: " + body.Length + "\r\nConnection: close\r\n\r\n";
            byte[] hb = Encoding.ASCII.GetBytes(headers);
            stream.Write(hb, 0, hb.Length);
            stream.Write(body, 0, body.Length);
        }
    }
}
