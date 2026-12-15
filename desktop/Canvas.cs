using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using Forms = System.Windows.Forms;

sealed class Canvas : Shell {
    readonly string history = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                           "Open Canvas", "recent.txt");
    readonly List<string> recent = new List<string>();
    readonly TextBox address;
    Process server;
    int session;

    [STAThread]
    static void Main() { new Canvas().Run(); }

    Canvas() {
        Forms.Application.EnableVisualStyles();
        address = Get<TextBox>("Address");
        Button("Pick").Click += Choose;
        Button("Change").Click += Choose;
        Button("Stop").Click += delegate { Stop(); };
        Button("Copy").Click += delegate {
            try { Clipboard.SetText(address.Text); Status("Link copied. Paste it into your agent’s browser."); }
            catch { address.SelectAll(); address.Focus(); Status("Press Ctrl+C to copy the selected link."); }
        };
        Button("Launch").Click += delegate {
            try { Process.Start(new ProcessStartInfo(address.Text) { UseShellExecute = true }); }
            catch { Status("Could not open the browser. Use Copy link instead."); }
        };
        window.AllowDrop = true;
        window.DragOver += (s, e) => {
            e.Effects = e.Data.GetDataPresent(DataFormats.FileDrop) ? DragDropEffects.Copy : DragDropEffects.None;
            e.Handled = true;
        };
        window.Drop += async (s, e) => {
            var paths = e.Data.GetData(DataFormats.FileDrop) as string[];
            if (paths == null || paths.Length != 1 || !Directory.Exists(paths[0])) {
                Status("Drop a single project folder here.");
                return;
            }
            await Open(paths[0]);
        };
        try { if (File.Exists(history)) recent.AddRange(File.ReadLines(history).Where(Path.IsPathRooted).Take(5)); }
        catch (IOException) { Status("Recent folders unavailable."); }
        catch (UnauthorizedAccessException) { Status("Recent folders unavailable."); }
        ShowRecent(null);
        window.Closing += delegate { Stop(); };
    }

    async void Choose(object sender, RoutedEventArgs args) {
        using (var dialog = new Forms.FolderBrowserDialog { Description = "Choose a project or an existing assets folder" }) {
            if (dialog.ShowDialog() == Forms.DialogResult.OK) await Open(dialog.SelectedPath);
        }
    }

    static string Name(string path) {
        var name = Path.GetFileName(path);
        return String.IsNullOrEmpty(name) ? path : name;
    }

    void ShowRecent(string current) {
        var rows = Get<StackPanel>("Rows").Children;
        rows.Clear();
        foreach (string path in recent.Where(p => !String.Equals(p, current, StringComparison.OrdinalIgnoreCase))) {
            var row = new Button {
                Content = new { Name = Name(path), Path = path }, ToolTip = path,
                ContentTemplate = (DataTemplate)window.FindResource("Project"),
                HorizontalContentAlignment = HorizontalAlignment.Stretch,
                BorderBrush = System.Windows.Media.Brushes.Transparent,
                Height = 54, Padding = new Thickness(10, 4, 10, 4)
            };
            System.Windows.Automation.AutomationProperties.SetName(row, "Open " + path);
            row.Click += async delegate { await Open(path); };
            rows.Add(row);
        }
        Show("Recents", rows.Count > 0);
    }

    void Project(string path) {
        Show("Welcome", path == null);
        Show("Local", path == null);
        Show("Running", path != null);
        Show("Change", path != null);
        Show("Links", false);
        if (path != null) {
            Label("Folder").Text = Name(path);
            Label("Location").Text = path;
            Label("Location").ToolTip = path;
            Label("State").Text = "Opening project…";
        }
        address.Clear();
        Status("");
        ShowRecent(path);
    }

    void Stop() {
        session++;
        var child = server;
        server = null;
        if (child != null) {
            try {
                if (!child.HasExited) child.StandardInput.Close();
                if (!child.WaitForExit(1200)) { child.Kill(); child.WaitForExit(800); }
            } catch (InvalidOperationException) { }
              catch (IOException) { if (!child.HasExited) child.Kill(); }
            finally { child.Dispose(); }
        }
        Project(null);
    }

    async Task Open(string path) {
        if (!Directory.Exists(path)) { Status("Folder unavailable. Choose another folder."); return; }
        Stop();
        int current = session;
        Project(path);
        string home = AppDomain.CurrentDomain.BaseDirectory;
        var child = new Process { StartInfo = new ProcessStartInfo {
            FileName = Path.Combine(home, "node.exe"), WorkingDirectory = home,
            Arguments = "server.js --desktop --project \"" + Path.Combine(path, ".") + "\"",
            CreateNoWindow = true, UseShellExecute = false, RedirectStandardInput = true,
            RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
        }};
        child.StartInfo.EnvironmentVariables.Remove("NODE_OPTIONS");
        string error = null;
        child.ErrorDataReceived += (s, e) => { if (e.Data != null) error = e.Data; };
        try {
            child.Start();
            server = child;
            child.BeginErrorReadLine();
            var ready = child.StandardOutput.ReadLineAsync();
            if (await Task.WhenAny(ready, Task.Delay(10000)) != ready)
                throw new IOException("Startup timed out. Try opening the project again.");
            string line = await ready;
            if (server != child) return;
            Uri url;
            if (line == null || !Uri.TryCreate(line.Split(' ').Last(), UriKind.Absolute, out url) ||
                url.Scheme != "http" || url.Host != "127.0.0.1") throw new IOException("Server failed to start.");
            address.Text = url.AbsoluteUri;
            Label("State").Text = "Live on this computer";
            Show("Links", true);
            Status("Minimize this window to keep the canvas running.");
            recent.RemoveAll(p => string.Equals(path, p, StringComparison.OrdinalIgnoreCase));
            recent.Insert(0, path);
            if (recent.Count > 5) recent.RemoveRange(5, recent.Count - 5);
            ShowRecent(path);
            try {
                Directory.CreateDirectory(Path.GetDirectoryName(history));
                var temp = history + "." + Guid.NewGuid().ToString("N") + ".tmp";
                try {
                    File.WriteAllLines(temp, recent);
                    if (File.Exists(history)) File.Replace(temp, history, null);
                    else File.Move(temp, history);
                } finally { if (File.Exists(temp)) File.Delete(temp); }
            } catch (IOException) { Status("Live. Could not save recent folders."); }
              catch (UnauthorizedAccessException) { Status("Live. Could not save recent folders."); }
            await child.StandardOutput.ReadToEndAsync();
            if (server == child) throw new IOException("Server stopped.");
        } catch (Exception ex) {
            if (session != current) return;
            if (server == child) Stop();
            else { child.Dispose(); Project(null); }
            Status(error ?? ex.Message);
        }
    }
}
