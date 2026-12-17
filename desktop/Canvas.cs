using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using System.Text;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;
using Forms = System.Windows.Forms;

sealed class Canvas : Shell {
    readonly string history = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                           "Open Canvas", "recent.txt");
    readonly List<string> recent = new List<string>();
    readonly TextBox address;
    readonly Geometry copyShape;
    readonly DispatcherTimer copied = new DispatcherTimer { Interval = TimeSpan.FromSeconds(2) };
    Process server;
    string pausedPath;
    bool recentExpanded;
    int session;

    [STAThread]
    static void Main() {
        bool first;
        using (var wake = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\OpenCanvas.Show", out first)) {
            if (!first) { wake.Set(); return; }
            var app = new Canvas();
            var listener = ThreadPool.RegisterWaitForSingleObject(wake, delegate {
                app.window.Dispatcher.BeginInvoke(new Action(app.Restore));
            }, null, Timeout.Infinite, false);
            try { app.Run(); }
            finally { listener.Unregister(null); app.DisposeTray(); app.StopServer(); }
        }
    }

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern bool DestroyIcon(IntPtr handle);

    static System.Drawing.Icon TrayIcon(bool paused) {
        using (var original = System.Drawing.Icon.ExtractAssociatedIcon(System.Reflection.Assembly.GetExecutingAssembly().Location)) {
            if (!paused) return (System.Drawing.Icon)original.Clone();
            using (var bitmap = original.ToBitmap()) {
                using (var graphics = System.Drawing.Graphics.FromImage(bitmap)) {
                    graphics.ScaleTransform(bitmap.Width / 32f, bitmap.Height / 32f);
                    graphics.FillEllipse(System.Drawing.Brushes.Orange, 12, 12, 20, 20);
                    graphics.FillRectangle(System.Drawing.Brushes.MidnightBlue, 17, 17, 4, 10);
                    graphics.FillRectangle(System.Drawing.Brushes.MidnightBlue, 24, 17, 4, 10);
                }
                var handle = bitmap.GetHicon();
                try { return (System.Drawing.Icon)System.Drawing.Icon.FromHandle(handle).Clone(); }
                finally { DestroyIcon(handle); }
            }
        }
    }

    Forms.NotifyIcon tray;
    bool quitting;
    string Notice { get { return Path.Combine(Path.GetDirectoryName(history), "tray-seen"); } }

    void Restore() {
        window.Show();
        window.WindowState = WindowState.Normal;
        window.Activate();
    }

    void Quit() {
        quitting = true;
        window.Close();
    }

    void DisposeTray() {
        if (tray == null) return;
        tray.Visible = false;
        tray.ContextMenuStrip.Dispose();
        if (tray.Icon != null) tray.Icon.Dispose();
        tray.Dispose();
        tray = null;
    }

    void UpdateTray(bool paused) {
        if (tray == null) {
            tray = new Forms.NotifyIcon {
                ContextMenuStrip = new Forms.ContextMenuStrip()
            };
            tray.MouseClick += (s,e) => { if (e.Button == Forms.MouseButtons.Left) Restore(); };
        }
        var previous = tray.Icon;
        tray.Icon = TrayIcon(paused);
        if (previous != null) previous.Dispose();
        tray.Text = "Open Canvas · " + (paused ? "Paused" : "Live");
        var items = tray.ContextMenuStrip.Items;
        while (items.Count > 0) items[0].Dispose();
        items.Add(tray.Text, null, delegate { Restore(); });
        items.Add(new Forms.ToolStripSeparator());
        items.Add("Open canvas", null, delegate { InvokeButton("Launch"); }).Enabled = !paused;
        items.Add("Copy link", null, delegate { InvokeButton("Copy"); }).Enabled = !paused;
        items.Add(paused ? "Resume" : "Pause", null, delegate { InvokeButton("Pause"); });
        items.Add(new Forms.ToolStripSeparator());
        items.Add("Quit Open Canvas", null, delegate { Quit(); });
        tray.Visible = true;
        Button("Close").ToolTip = "Hide in system tray";
        Show("Notice", !paused && !File.Exists(Notice));
    }

    void InvokeButton(string name) {
        Button(name).RaiseEvent(new RoutedEventArgs(System.Windows.Controls.Button.ClickEvent));
    }

    Canvas() {
        Forms.Application.EnableVisualStyles();
        address = Get<TextBox>("Address");
        copyShape = Get<System.Windows.Shapes.Path>("CopyIcon").Data;
        Button("Pick").Click += Choose;
        Button("More").Click += delegate { SetRecentExpanded(!recentExpanded); };
        Button("Projects").Click += delegate { ProjectMenu().IsOpen = true; };
        Button("Pause").Click += async delegate {
            if (pausedPath != null) {
                if (!Directory.Exists(pausedPath)) Restore();
                await Open(pausedPath);
                return;
            }
            pausedPath = Label("Location").Text;
            StopServer();
            ClearLink();
            Activity(true);
            Status("");
        };
        copied.Tick += delegate { ResetCopy(); };
        Button("Copy").Click += delegate {
            try {
                Clipboard.SetText(address.Text);
                Show("Address", false);
                Status("");
                Label("CopyLabel").Text = "Copied";
                Get<System.Windows.Shapes.Path>("CopyIcon").Data = Geometry.Parse("M1,7L6,12L15,2");
                copied.Stop();
                copied.Start();
            } catch {
                Show("Address", true);
                Restore();
                address.SelectAll();
                address.Focus();
                Status("Press Ctrl+C to copy the selected link.");
            }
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
        ShowRecent();
        window.Closing += (s,e) => {
            if (!quitting && tray != null && tray.Visible) {
                e.Cancel = true;
                window.Hide();
                if (!File.Exists(Notice)) {
                    try { File.WriteAllText(Notice, ""); } catch (IOException) {} catch (UnauthorizedAccessException) {}
                    Show("Notice", false);
                }
                return;
            }
            copied.Stop();
            DisposeTray();
            StopServer();
        };
    }

    void ResetCopy() {
        copied.Stop();
        Label("CopyLabel").Text = "Copy link";
        Get<System.Windows.Shapes.Path>("CopyIcon").Data = copyShape;
    }

    void ClearLink() {
        ResetCopy();
        Show("Links", false);
        Show("Address", false);
        address.Clear();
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

    ContextMenu ProjectMenu() {
        var menu = new ContextMenu { PlacementTarget = Button("Projects"),
            Placement = System.Windows.Controls.Primitives.PlacementMode.Bottom };
        var change = new MenuItem { Header = "Open folder…" };
        change.Click += Choose;
        menu.Items.Add(change);
        foreach (string path in recent.Where(p => !String.Equals(p, Label("Location").Text, StringComparison.OrdinalIgnoreCase))) {
            if (menu.Items.Count == 1) {
                menu.Items.Add(new Separator());
                menu.Items.Add(new MenuItem { Header = "Recent folders", IsEnabled = false });
            }
            var item = new MenuItem { Header = new TextBlock { Text = Name(path), MaxWidth = 260,
                TextTrimming = TextTrimming.CharacterEllipsis }, ToolTip = path };
            item.Click += async delegate { await Open(path); };
            menu.Items.Add(item);
        }
        menu.Items.Add(new Separator());
        var close = new MenuItem { Header = "Close project" };
        close.Click += delegate { Stop(); };
        menu.Items.Add(close);
        var quit = new MenuItem { Header = "Quit Open Canvas" };
        quit.Click += delegate { Quit(); };
        menu.Items.Add(quit);
        return menu;
    }

    void SetRecentExpanded(bool expand) {
        recentExpanded = expand;
        var rows = Get<StackPanel>("Rows").Children;
        for (int i = 3; i < rows.Count; i++)
            rows[i].Visibility = expand ? Visibility.Visible : Visibility.Collapsed;
        Button("More").Content = expand ? "Show less" : "Show all (" + rows.Count + ")";
    }

    void ShowRecent() {
        var rows = Get<StackPanel>("Rows").Children;
        rows.Clear();
        foreach (string path in recent) {
            var parent = Path.GetDirectoryName(path);
            var row = new Button {
                Content = new { Name = Name(path), Parent = String.IsNullOrEmpty(parent) ? "" : Name(parent) }, ToolTip = path,
                ContentTemplate = (DataTemplate)window.FindResource("Project"),
                HorizontalContentAlignment = HorizontalAlignment.Stretch,
                Background = Brushes.Transparent, BorderBrush = Brushes.Transparent,
                Height = 36, Padding = new Thickness(7, 2, 7, 2)
            };
            System.Windows.Automation.AutomationProperties.SetName(row, "Open " + path);
            row.Click += async delegate { await Open(path); };
            rows.Add(row);
        }
        Show("Recents", rows.Count > 0);
        Show("More", rows.Count > 3);
        SetRecentExpanded(false);
    }

    void Project(string path) {
        DisposeTray();
        Button("Close").ToolTip = "Close";
        Show("Notice", false);
        Show("Welcome", path == null);
        Show("Running", path != null);
        Show("Projects", path != null);
        Show("Badge", path != null);
        ClearLink();
        Show("Pause", false);
        Show("Hint", true);
        Label("Hint").Text = "";
        if (path != null) {
            Show("Recents", false);
            Label("Folder").Text = Name(path);
            Label("Folder").ToolTip = path;
            Label("Location").Text = path;
            Label("Location").ToolTip = path;
            Label("State").Text = "Opening…";
            SetAccent("#075EDE", "#EEF5FF");
        } else ShowRecent();
        Status("");
    }

    void SetAccent(string color, string background) {
        var colors = new BrushConverter();
        var brush = (Brush)colors.ConvertFromString(color);
        Label("State").Foreground = brush;
        Get<System.Windows.Shapes.Ellipse>("Signal").Fill = brush;
        Get<Border>("Badge").Background = (Brush)colors.ConvertFromString(background);
    }

    void Activity(bool paused) {
        if (paused) SetAccent("#914900", "#FFE7BE");
        else SetAccent("#08754F", "#D3F1E3");
        window.Title = (paused ? "Paused" : "Live") + " · " + Label("Folder").Text + " — Open Canvas";
        Label("State").Text = paused ? "Paused" : "Live";
        var icon = Get<System.Windows.Shapes.Path>("PauseIcon");
        icon.Data = Geometry.Parse(paused ? "M1,0L11,6L1,12Z" : "M2,1V11 M9,1V11");
        icon.StrokeThickness = paused ? 1.5 : 2.5;
        Button("Pause").Style = (Style)window.FindResource(paused ? (object)"Primary" : typeof(Button));
        Button("Pause").ToolTip = paused ? "Restart the local server" : "Stop serving files until you resume";
        Button("Pause").IsDefault = paused;
        Button("Launch").IsDefault = !paused;
        Label("PauseLabel").Text = paused ? "Resume" : "Pause";
        Label("Hint").Text = paused ? "Resume to see your latest changes." : "";
        Show("Hint", paused);
        Show("Pause", true);
        UpdateTray(paused);
    }

    void Stop() {
        StopServer();
        pausedPath = null;
        window.Title = "Open Canvas";
        Project(null);
    }

    void StopServer() {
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
    }

    async Task Open(string path) {
        if (!Directory.Exists(path)) { Status("Folder unavailable. Choose another folder."); return; }
        StopServer();
        pausedPath = null;
        window.Title = "Open Canvas";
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
            Activity(false);
            Show("Links", true);
            recent.RemoveAll(p => string.Equals(path, p, StringComparison.OrdinalIgnoreCase));
            recent.Insert(0, path);
            if (recent.Count > 5) recent.RemoveRange(5, recent.Count - 5);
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
            Restore();
            Status(error ?? ex.Message);
        }
    }
}
