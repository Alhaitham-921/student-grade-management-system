using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed class Launcher : Form
{
    private readonly string package = AppDomain.CurrentDomain.BaseDirectory;
    private readonly string data = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "SGMS");
    private readonly string normalWorkspace;
    private readonly Button normal = new Button { Text = "打开正式工作区", AutoSize = true };
    private readonly Button demo = new Button { Text = "一键配置并打开演示", AutoSize = true };
    private readonly Label status = new Label { AutoSize = true, MaximumSize = new Size(480, 0) };
    private readonly LinkLabel address = new LinkLabel { AutoSize = true };
    private Process normalProcess;
    private Process demoProcess;
    private string normalUrl;
    private string demoUrl;
    private bool busy;

    [STAThread]
    private static void Main(string[] args)
    {
        const string title = "学生成绩管理系统";
        string workspace = null;
        if (args.Length != 0)
        {
            try
            {
                if (args.Length != 2 || args[0] != "--data-dir" || !Path.IsPathRooted(args[1]))
                    throw new ArgumentException("用法：学生成绩管理系统.exe --data-dir \"数据目录绝对路径\"");
                workspace = new DirectoryInfo(Path.GetFullPath(args[1])).FullName;
                if (!Directory.Exists(workspace))
                    throw new DirectoryNotFoundException("找不到数据目录：" + workspace);
            }
            catch (Exception error)
            {
                MessageBox.Show(error.Message, title, MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }
        }
        string instanceName = @"Local\SGMS-Desktop";
        if (workspace != null)
        {
            using (var sha = SHA256.Create())
                instanceName += "-" + BitConverter.ToString(sha.ComputeHash(
                    Encoding.UTF8.GetBytes(workspace.TrimEnd('\\').ToUpperInvariant())));
        }
        bool first;
        using (var reopen = new EventWaitHandle(false, EventResetMode.AutoReset, instanceName + "-Open"))
        using (var instance = new Mutex(true, instanceName, out first))
        {
            if (!first)
            {
                reopen.Set();
                return;
            }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using (var launcher = new Launcher(workspace))
            {
                // Create the window handle on the UI thread before enabling cross-process activation.
                var handle = launcher.Handle;
                var wait = ThreadPool.RegisterWaitForSingleObject(reopen, (state, timedOut) => {
                    try { launcher.BeginInvoke(new Action(launcher.ReopenWorkspace)); }
                    catch (InvalidOperationException) { }
                }, null, Timeout.Infinite, false);
                try { Application.Run(launcher); }
                finally { wait.Unregister(null); }
            }
        }
    }

    private Launcher(string workspace)
    {
        normalWorkspace = workspace;
        Text = "学生成绩管理系统";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        Font = new Font("Microsoft YaHei UI", 10);
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(540, 270);
        MinimumSize = Size;
        var panel = new FlowLayoutPanel {
            Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown,
            WrapContents = false, Padding = new Padding(20)
        };
        var buttons = new FlowLayoutPanel { AutoSize = true };
        buttons.Controls.AddRange(new Control[] { normal, demo });
        panel.Controls.AddRange(new Control[] {
            buttons,
            new Label { AutoSize = true, MaximumSize = new Size(480, 0), Text = workspace == null
                ? "管理员  admin / admin（正式工作区首次登录后须改密）"
                : "正式数据目录：" + workspace },
            new Label { AutoSize = true, Text = "演示教师  T2702 / Demo1234（数学）" },
            new Label { AutoSize = true, Text = "演示学生  26090101 / 26090101" },
            new Label { AutoSize = true, Text = "演示数据独立保存。使用网页时请保留此窗口。" },
            status, address
        });
        Controls.Add(panel);
        normal.Click += async (sender, args) => await OpenWorkspace(false);
        demo.Click += async (sender, args) => await OpenWorkspace(true);
        Shown += async (sender, args) => await OpenWorkspace(false);
        address.LinkClicked += (sender, args) => OpenBrowser();
    }

    private string GetWorkspace(bool isDemo)
    {
        if (!isDemo && normalWorkspace != null) return normalWorkspace;
        string workspace = Path.Combine(data, isDemo ? "demo" : "normal");
        if (isDemo && !Directory.Exists(workspace))
        {
            string staging = Path.Combine(data, "demo-staging-" + Guid.NewGuid().ToString("N"));
            try
            {
                CopyDirectory(Path.Combine(package, "demo-template"), staging);
                Directory.Move(staging, workspace);
            }
            finally
            {
                if (Directory.Exists(staging)) Directory.Delete(staging, true);
            }
        }
        Directory.CreateDirectory(workspace);
        return workspace;
    }

    private async void ReopenWorkspace()
    {
        if (!busy && !IsDisposed) await OpenWorkspace(false);
    }

    private static void CopyDirectory(string source, string destination)
    {
        Directory.CreateDirectory(destination);
        foreach (string file in Directory.GetFiles(source))
            File.Copy(file, Path.Combine(destination, Path.GetFileName(file)));
        foreach (string folder in Directory.GetDirectories(source))
            CopyDirectory(folder, Path.Combine(destination, Path.GetFileName(folder)));
    }

    private async Task OpenWorkspace(bool isDemo)
    {
        busy = true;
        normal.Enabled = demo.Enabled = false;
        status.Text = isDemo ? "正在打开演示工作区…" : "正在打开正式工作区…";
        address.Text = "";
        try
        {
            Process existing = isDemo ? demoProcess : normalProcess;
            string url = isDemo ? demoUrl : normalUrl;
            if (existing == null || existing.HasExited)
            {
                if (existing != null) existing.Dispose();
                string workspace = await Task.Run(() => GetWorkspace(isDemo));
                var service = await StartService(workspace, isDemo);
                url = service.Item2;
                if (isDemo) { demoProcess = service.Item1; demoUrl = url; }
                else { normalProcess = service.Item1; normalUrl = url; }
            }
            address.Text = url;
            status.Text = isDemo ? "演示工作区已就绪" : "正式工作区已就绪";
            OpenBrowser();
        }
        catch (Exception error) { status.Text = "启动失败：" + error.Message; }
        finally { busy = false; normal.Enabled = demo.Enabled = true; }
    }

    private async Task<Tuple<Process, string>> StartService(string workspace, bool isDemo)
    {
        string app = Path.Combine(package, "app");
        var start = new ProcessStartInfo(Path.Combine(app, "node.exe"), "server.mjs") {
            WorkingDirectory = app, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
        };
        start.EnvironmentVariables.Remove("NODE_OPTIONS");
        start.EnvironmentVariables.Remove("NODE_PATH");
        start.EnvironmentVariables["HOST"] = "127.0.0.1";
        start.EnvironmentVariables["PORT"] = "0";
        start.EnvironmentVariables["SGMS_DATA"] = workspace;
        start.EnvironmentVariables["SGMS_WORKER"] = Path.Combine(app, "sgms-worker.exe");
        start.EnvironmentVariables["SGMS_DEMO"] = "0";
        start.EnvironmentVariables["SGMS_PORTABLE_MODE"] = isDemo ? "demo" : "normal";
        var process = new Process { StartInfo = start, EnableRaisingEvents = true };
        var ready = new TaskCompletionSource<int>();
        var errors = new StringBuilder();
        process.OutputDataReceived += (sender, args) => {
            int port;
            if (args.Data != null && args.Data.StartsWith("SGMS_READY ", StringComparison.Ordinal)
                && int.TryParse(args.Data.Substring(11), out port))
                ready.TrySetResult(port);
        };
        process.ErrorDataReceived += (sender, args) => {
            if (args.Data != null)
                lock (errors) { if (errors.Length < 2000) errors.AppendLine(args.Data); }
        };
        process.Exited += (sender, args) => ready.TrySetResult(0);
        try
        {
            process.Start();
            process.BeginOutputReadLine();
            process.BeginErrorReadLine();
            if (await Task.WhenAny(ready.Task, Task.Delay(15000)) != ready.Task)
                throw new IOException("本地服务启动超时。");
            int port = await ready.Task;
            if (port == 0)
            {
                process.WaitForExit();
                lock (errors) throw new IOException(errors.Length == 0 ? "本地服务已退出。" : errors.ToString().Trim());
            }
            string url = "http://127.0.0.1:" + port + "/";
            using (var client = new WebClient { Proxy = null })
            {
                await client.DownloadStringTaskAsync(new Uri(url + "api/session"));
                await client.DownloadStringTaskAsync(new Uri(url));
            }
            return Tuple.Create(process, url);
        }
        catch { Stop(process); throw; }
    }

    private void OpenBrowser()
    {
        try { Process.Start(new ProcessStartInfo(address.Text) { UseShellExecute = true }); }
        catch (Exception error) { status.Text = "请复制下方地址到浏览器：" + error.Message; }
    }

    protected override void OnFormClosing(FormClosingEventArgs args)
    {
        if (busy) { args.Cancel = true; return; }
        Stop(normalProcess);
        Stop(demoProcess);
        base.OnFormClosing(args);
    }

    private static void Stop(Process process)
    {
        if (process == null) return;
        try
        {
            if (!process.HasExited)
            {
                process.StandardInput.Close();
                if (!process.WaitForExit(4000)) process.Kill();
            }
        }
        catch (InvalidOperationException) { }
        finally { process.Dispose(); }
    }
}
