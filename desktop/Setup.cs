using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;

static class Setup {
    [STAThread]
    static void Main() {
        Application.EnableVisualStyles();
        string target = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                     "Programs", "Open Canvas");
        if (MessageBox.Show("Install Open Canvas for this account?\n\n" + target +
            "\n\nClose any running copy before updating.", "Open Canvas", MessageBoxButtons.OKCancel,
            MessageBoxIcon.Information) != DialogResult.OK) return;
        try {
            Directory.CreateDirectory(target);
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("canvas.zip"))
            using (var bundle = new ZipArchive(stream)) {
                foreach (var file in bundle.Entries) {
                    if (file.Name != file.FullName) throw new InvalidDataException();
                    file.ExtractToFile(Path.Combine(target, file.Name), true);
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
        } catch (Exception ex) {
            MessageBox.Show(ex.Message, "Open Canvas setup", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
