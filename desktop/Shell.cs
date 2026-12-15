using System;
using System.Reflection;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Markup;
using System.Windows.Media.Imaging;

class Shell {
    protected readonly Window window;
    protected T Get<T>(string name) { return (T)window.FindName(name); }
    protected Button Button(string name) { return Get<Button>(name); }
    protected TextBlock Label(string name) { return Get<TextBlock>(name); }
    protected void Show(string name, bool visible) {
        Get<FrameworkElement>(name).Visibility = visible ? Visibility.Visible : Visibility.Collapsed;
    }
    protected void Status(string message) {
        Label("Status").Text = message;
        Show("Status", !String.IsNullOrEmpty(message));
    }

    protected Shell() {
        var assembly = Assembly.GetExecutingAssembly();
        using (var stream = assembly.GetManifestResourceStream("Window.xaml"))
            window = (Window)XamlReader.Load(stream);
        window.MaxHeight = SystemParameters.WorkArea.Height - 12;
        using (var stream = assembly.GetManifestResourceStream("Welcome.png")) {
            Get<Image>("Artwork").Source = BitmapFrame.Create(stream, BitmapCreateOptions.None, BitmapCacheOption.OnLoad);
        }
    }

    public void Run() { new Application().Run(window); }
}
