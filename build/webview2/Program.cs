/* ROM Shelf — lightweight Windows shell built on the WebView2 runtime that
   ships with Windows 10/11. The web app is served from a virtual HTTPS host,
   so Service Worker, IndexedDB and File System Access keep working. */
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: System.Reflection.AssemblyTitle("ROM Shelf")]
[assembly: System.Reflection.AssemblyProduct("ROM Shelf")]
[assembly: System.Reflection.AssemblyCompany("ROM Shelf")]
[assembly: System.Reflection.AssemblyDescription("Local ROM library manager with offline box art and download catalogs")]
[assembly: System.Reflection.AssemblyVersion("6.3.2.0")]
[assembly: System.Reflection.AssemblyFileVersion("6.3.2.0")]

namespace RomShelf
{
    internal static class Program
    {
        [STAThread]
        private static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new MainForm());
        }
    }

    internal sealed class MainForm : Form
    {
        private readonly WebView2 view;
        private readonly string www;
        private readonly bool smoke;

        public MainForm()
        {
            Text = "ROM Shelf";
            Width = 1320;
            Height = 860;
            MinimumSize = new Size(880, 600);
            BackColor = Color.FromArgb(14, 17, 22);
            StartPosition = FormStartPosition.CenterScreen;

            www = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "www");
            smoke = Environment.GetEnvironmentVariable("ROM_SHELF_SMOKE") == "1";

            view = new WebView2();
            view.Dock = DockStyle.Fill;
            Controls.Add(view);

            Load += async delegate { await InitAsync(); };
        }

        private async Task InitAsync()
        {
            string userData = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "RomShelf",
                "WebView2");
            CoreWebView2Environment environment = await CoreWebView2Environment.CreateAsync(null, userData);
            await view.EnsureCoreWebView2Async(environment);

            CoreWebView2 core = view.CoreWebView2;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = true;
            core.SetVirtualHostNameToFolderMapping(
                "romshelf.local",
                www,
                CoreWebView2HostResourceAccessKind.Allow);

            core.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs e)
            {
                e.Handled = true;
                OpenExternal(e.Uri);
            };

            core.NavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs e)
            {
                if (e.Uri == null) return;
                if (e.Uri.StartsWith("https://romshelf.local", StringComparison.OrdinalIgnoreCase)) return;
                e.Cancel = true;
                OpenExternal(e.Uri);
            };

            if (smoke)
            {
                core.WebMessageReceived += delegate(object sender, CoreWebView2WebMessageReceivedEventArgs e)
                {
                    string message;
                    try
                    {
                        message = e.TryGetWebMessageAsString();
                    }
                    catch (Exception)
                    {
                        message = "{\"error\":\"web message was not text\"}";
                    }
                    File.WriteAllText(
                        Path.Combine(Path.GetTempPath(), "rom-shelf-webview2-smoke.json"),
                        message,
                        Encoding.UTF8);
                    Close();
                };

                core.NavigationCompleted += async delegate(object sender, CoreWebView2NavigationCompletedEventArgs e)
                {
                    await Task.Delay(2000);
                    string script =
                        "(async function(){" +
                        "location.hash='#/settings';" +
                        "for(var i=0;i<60;i++){" +
                        "  if(window.RomShelf&&window.RomShelf.state.ready)break;" +
                        "  await new Promise(function(r){setTimeout(r,150);});" +
                        "}" +
                        "await new Promise(function(r){setTimeout(r,600);});" +
                        "var regs=[];" +
                        "var keys=[];" +
                        "try{regs=await navigator.serviceWorker.getRegistrations();}catch(err){}" +
                        "try{keys=await caches.keys();}catch(err){}" +
                        "window.chrome.webview.postMessage(JSON.stringify({" +
                        "title:document.title," +
                        "ready:!!(window.RomShelf&&window.RomShelf.state.ready)," +
                        "view:window.RomShelf?window.RomShelf.state.view:null," +
                        "items:window.RomShelf?window.RomShelf.state.items.length:null," +
                        "nav:document.querySelectorAll('.side-link').length," +
                        "covers:document.querySelectorAll('.js-cover-art').length," +
                        "coverApi:typeof(window.Covers&&window.Covers.buildUrl)," +
                        "showDirectoryPicker:typeof window.showDirectoryPicker," +
                        "serviceWorker:('serviceWorker' in navigator)," +
                        "swRegistrations:regs.length," +
                        "caches:keys," +
                        "indexedDB:typeof indexedDB" +
                        "}));" +
                        "})()";
                    await core.ExecuteScriptAsync(script);
                };
            }

            view.Source = new Uri("https://romshelf.local/index.html?demo=1");
        }

        private static void OpenExternal(string uri)
        {
            if (uri == null) return;
            if (!uri.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
                !uri.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) return;
            try
            {
                Process.Start(uri);
            }
            catch (Exception)
            {
                // Ignore failures to hand the link to the default browser.
            }
        }
    }
}
