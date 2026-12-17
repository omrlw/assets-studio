using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows;

sealed class Setup : Shell {
    [STAThread]
    static void Main() { new Setup().Run(); }

    Setup() {
        string target = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                     "Programs", "Open Canvas");
        window.Title = "Install Open Canvas";
        Label("Intro").Text = "Only for your Windows account.";
        Label("PickLabel").Text = "Install and open";
        Show("PickIcon", false);
        Label("Headline").Text = "Install Open Canvas";
        Button("Pick").ToolTip = target;
        Show("Cancel", true);
        Button("Cancel").Click += delegate { window.Close(); };
        Button("Pick").Click += async delegate {
            Button("Pick").IsEnabled = Button("Cancel").IsEnabled = false;
            Label("PickLabel").Text = "Installing…";
            try {
                await System.Threading.Tasks.Task.Run(() => Install(target));
                Button("Pick").IsEnabled = true;
                window.Close();
            } catch (Exception ex) {
                Status(ex.Message);
                Label("PickLabel").Text = "Try again";
                Button("Pick").IsEnabled = Button("Cancel").IsEnabled = true;
            }
        };
        window.Closing += (s, e) => { e.Cancel = !Button("Pick").IsEnabled; };
    }

    static void Install(string target) {
        System.Threading.EventWaitHandle running;
        if (System.Threading.EventWaitHandle.TryOpenExisting(@"Local\OpenCanvas.Show", out running)) {
            running.Dispose();
            throw new IOException("Quit Open Canvas from the system tray before updating.");
        }
        Directory.CreateDirectory(Path.Combine(target, "src"));
        using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("canvas.zip"))
        using (var bundle = new ZipArchive(stream)) {
            foreach (var file in bundle.Entries) {
                if (file.FullName != file.Name && file.FullName != "src/" + file.Name) throw new InvalidDataException();
                file.ExtractToFile(Path.Combine(target, file.FullName), true);
            }
        }
        string app = Path.Combine(target, "Open Canvas.exe");
        string link = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Open Canvas.lnk");
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic shortcut = shell.CreateShortcut(link);
        shortcut.TargetPath = app;
        shortcut.WorkingDirectory = target;
        shortcut.Save();
        Process.Start(app);
    }
}
