using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("MrRender")]
[assembly: AssemblyProduct("MrRender")]
[assembly: AssemblyVersion("1.5.6.0")]

static class Program
{
    [DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();

    internal static Stream Resource(string name)
    {
        return typeof(Program).Assembly.GetManifestResourceStream(name);
    }

    internal static byte[] Bytes(string name)
    {
        using (var stream = Resource(name))
        using (var reader = new BinaryReader(stream))
            return reader.ReadBytes((int)stream.Length);
    }

    [STAThread]
    static void Main()
    {
        AppDomain.CurrentDomain.AssemblyResolve += (sender, args) => {
            string name = new AssemblyName(args.Name).Name;
            if (name != "Microsoft.Web.WebView2.Core" && name != "Microsoft.Web.WebView2.WinForms")
                return null;
            return Assembly.Load(Bytes(name + ".dll"));
        };
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        Application.Run(new MrRenderWindow());
    }
}

sealed class MrRenderWindow : Form
{
    const string Home = "https://mrrender.invalid/";
    readonly WebView2 view = new WebView2 { Dock = DockStyle.Fill };

    public MrRenderWindow()
    {
        Text = "MrRender 1.5.6";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        WindowState = FormWindowState.Maximized;
        ClientSize = new Size(1200, 800);
        Controls.Add(view);
        Shown += Start;
    }

    async void Start(object sender, EventArgs args)
    {
        try {
            var root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MrRender");
            var bin = Directory.CreateDirectory(Path.Combine(root, "1.0.4402.50")).FullName;
            // Only the native loader needs a real file. Keep the profile stable across updates.
            var loader = Path.Combine(bin, "WebView2Loader.dll");
            var bytes = Program.Bytes("WebView2Loader.dll");
            if (!File.Exists(loader) || !File.ReadAllBytes(loader).SequenceEqual(bytes))
                File.WriteAllBytes(loader, bytes);
            CoreWebView2Environment.SetLoaderDllFolderPath(bin);
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(root, "Profile"));
            if (IsDisposed) return;
            await view.EnsureCoreWebView2Async(env);
            if (IsDisposed) return;
            var core = view.CoreWebView2;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.NewWindowRequested += (s, e) => {
                e.Handled = true;
                const string profile = "https://github.com/ItsZihaoYang";
                if (!e.IsUserInitiated || e.Uri != profile) return;
                try {
                    System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(profile) { UseShellExecute = true });
                } catch (System.ComponentModel.Win32Exception) {
                    BeginInvoke(new Action(() => MessageBox.Show(this, "无法打开默认浏览器，请手动访问\n" + profile, Text)));
                }
            };
            core.NavigationStarting += (s, e) => e.Cancel = e.Uri != Home;
            core.AddWebResourceRequestedFilter(Home, CoreWebView2WebResourceContext.Document);
            core.WebResourceRequested += (s, e) => {
                e.Response = env.CreateWebResourceResponse(Program.Resource("MrRender.html"), 200, "OK",
                    "Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store");
            };
            core.DownloadStarting += SaveFile;
            core.Navigate(Home);
            view.Focus();
        } catch (Exception error) {
            if (IsDisposed) return;
            MessageBox.Show(this, "启动失败，请检查 WebView2 运行时及本机文件权限。\n" + error.Message,
                Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }

    void SaveFile(object sender, CoreWebView2DownloadStartingEventArgs e)
    {
        // Modal dialogs must run after WebView2 returns from the event callback.
        var deferral = e.GetDeferral();
        BeginInvoke(new Action(() => {
            using (deferral)
            using (var dialog = new SaveFileDialog()) {
                e.Handled = true;
                e.Cancel = true;
                var ext = Path.GetExtension(e.ResultFilePath).ToLowerInvariant();
                if (ext != ".mr" && ext != ".mrpreset" && ext != ".png" && ext != ".csv") return;
                dialog.FileName = Path.GetFileName(e.ResultFilePath);
                dialog.Filter = "MrRender (*" + ext + ")|*" + ext;
                dialog.RestoreDirectory = true;
                if (dialog.ShowDialog(this) == DialogResult.OK) {
                    e.ResultFilePath = dialog.FileName;
                    e.Cancel = false;
                } else if (ext == ".mr") {
                    view.CoreWebView2.ExecuteScriptAsync("dirty = true");
                }
            }
        }));
    }
}
