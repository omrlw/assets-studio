using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;

sealed class Canvas : Form {
    readonly Color ink = Color.FromArgb(24, 26, 33), muted = Color.FromArgb(103, 109, 121);
    readonly Color blue = Color.FromArgb(17, 102, 239);
    readonly string history = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                           "Open Canvas", "recent.txt");
    readonly List<string> recent = new List<string>();
    readonly ToolTip hints = new ToolTip();
    readonly Label project, status;
    readonly TextBox address;
    readonly Button pick, copy, launch, stop;
    readonly Button[] rows = new Button[5];
    Process server;
    int session;

    [STAThread]
    static void Main() {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new Canvas());
    }

    Canvas() {
        Text = "Open Canvas";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        Font = new Font("Segoe UI", 10);
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(484, 504);
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        BackColor = Color.FromArgb(249, 250, 251);
        ForeColor = ink;
        AddLabel("Open Canvas", 22, 22, 250, 18, true);
        pick = ActionButton("Open folder…", 319, 22, 140, true);
        pick.Click += async delegate {
            using (var dialog = new FolderBrowserDialog { Description = "Choose a project or an existing assets folder" }) {
                if (dialog.ShowDialog(this) == DialogResult.OK) await Open(dialog.SelectedPath);
            }
        };
        project = AddLabel("Choose a project folder", 23, 84, 365, 11, true);
        stop = ActionButton("Stop", 393, 80, 66, false);
        stop.Click += delegate { Stop(); };
        address = new TextBox { Left = 26, Top = 128, Width = 432, ReadOnly = true, BackColor = Color.White,
                                ForeColor = muted, BorderStyle = BorderStyle.FixedSingle };
        Controls.Add(address);
        copy = ActionButton("Copy link", 25, 166, 136, true);
        copy.Click += delegate {
            try { Clipboard.SetText(address.Text); status.Text = "Link copied. Paste it into your browser."; }
            catch { address.SelectAll(); address.Focus(); status.Text = "Press Ctrl+C to copy the selected link."; }
        };
        launch = ActionButton("Open in browser", 171, 166, 170, false);
        launch.Click += delegate {
            try { Process.Start(new ProcessStartInfo(address.Text) { UseShellExecute = true }); }
            catch { status.Text = "Could not open the browser. Use Copy link instead."; }
        };
        status = AddLabel("Minimize this window to keep the canvas running.", 23, 207, 438, 9, false);
        AddLabel("Recent folders", 23, 254, 400, 10, true);
        for (int i = 0; i < rows.Length; i++) {
            var row = rows[i] = ActionButton("", 25, 293 + i * 37, 434, false);
            row.TextAlign = ContentAlignment.MiddleLeft;
            row.AutoEllipsis = true;
            row.UseMnemonic = false;
            row.Click += async delegate { await Open(row.Text); };
        }
        try { if (File.Exists(history)) recent.AddRange(File.ReadLines(history).Take(rows.Length)); }
        catch (IOException) { status.Text = "Recent folders unavailable."; }
        catch (UnauthorizedAccessException) { status.Text = "Recent folders unavailable."; }
        ShowRecent();
        Ready(false);
        FormClosing += delegate { Stop(); };
    }

    Label AddLabel(string text, int x, int y, int width, int size, bool bold) {
        var label = new Label { Text = text, Left = x, Top = y, Width = width, Height = 36,
            AutoEllipsis = true, UseMnemonic = false, TextAlign = ContentAlignment.MiddleLeft,
            ForeColor = bold ? ink : muted, Font = new Font("Segoe UI", size, bold ? FontStyle.Bold : FontStyle.Regular) };
        Controls.Add(label);
        return label;
    }

    Button ActionButton(string text, int x, int y, int width, bool primary) {
        var button = new Button { Text = text, Left = x, Top = y, Width = width, Height = 35,
            FlatStyle = FlatStyle.Flat, BackColor = primary ? blue : Color.White,
            ForeColor = primary ? Color.White : ink, Cursor = Cursors.Hand };
        button.FlatAppearance.BorderSize = 0;
        button.FlatAppearance.MouseOverBackColor = primary ? Color.FromArgb(7, 94, 222) : Color.FromArgb(241, 243, 246);
        Controls.Add(button);
        return button;
    }

    void ShowRecent() {
        for (int i = 0; i < rows.Length; i++) {
            rows[i].Visible = i < recent.Count;
            if (i < recent.Count) rows[i].Text = recent[i];
        }
    }

    void Ready(bool ready) {
        copy.Enabled = launch.Enabled = ready;
        stop.Enabled = server != null;
        if (!ready) address.Clear();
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
        Ready(false);
        project.Text = "Choose a project folder";
        hints.SetToolTip(project, null);
        status.Text = "Server stopped.";
    }

    async Task Open(string path) {
        if (!Directory.Exists(path)) { status.Text = "Folder unavailable. Choose another folder."; return; }
        Stop();
        int current = session;
        project.Text = path;
        hints.SetToolTip(project, path);
        status.Text = "Opening project…";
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
            Ready(false);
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
            Ready(true);
            status.Text = "Live. Open the same folder in your coding agent. Minimize to keep running.";
            recent.RemoveAll(p => string.Equals(path, p, StringComparison.OrdinalIgnoreCase));
            recent.Insert(0, path);
            if (recent.Count > rows.Length) recent.RemoveRange(rows.Length, recent.Count - rows.Length);
            ShowRecent();
            try {
                Directory.CreateDirectory(Path.GetDirectoryName(history));
                var temp = history + "." + Guid.NewGuid().ToString("N") + ".tmp";
                try {
                    File.WriteAllLines(temp, recent.Take(rows.Length));
                    if (File.Exists(history)) File.Replace(temp, history, null);
                    else File.Move(temp, history);
                } finally { if (File.Exists(temp)) File.Delete(temp); }
            } catch (IOException) { status.Text = "Live. Could not save recent folders."; }
              catch (UnauthorizedAccessException) { status.Text = "Live. Could not save recent folders."; }
            await child.StandardOutput.ReadToEndAsync();
            if (server == child) throw new IOException("Server stopped.");
        } catch (Exception ex) {
            if (session != current || IsDisposed) return;
            if (server == child) Stop();
            else child.Dispose();
            if (!IsDisposed) status.Text = error ?? ex.Message;
        }
    }
}
