using System;
using System.Reflection;
using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using System.Threading.Tasks;
using System.Net;
class Check {
 static Window w;
 static object app;
 static string dir=Directory.CreateDirectory(Path.Combine(Environment.CurrentDirectory,"window-test-"+Guid.NewGuid().ToString("N"))).FullName;
 static T Get<T>(string key){return (T)w.FindName(key);}
 static void Click(string name){Get<Button>(name).RaiseEvent(new RoutedEventArgs(Button.ClickEvent));}
 static void Capture(string file){
  var panel=(Grid)w.Content;
  panel.Background=System.Windows.Media.Brushes.White;
  panel.Width=(int)w.Width;panel.Height=double.NaN;
  panel.InvalidateMeasure();panel.Measure(new Size((int)w.Width,double.PositiveInfinity));panel.Height=panel.DesiredSize.Height;
  panel.Measure(new Size(w.Width,panel.Height));
  panel.Arrange(new Rect(panel.DesiredSize));panel.UpdateLayout();
  var bmp=new RenderTargetBitmap((int)w.Width,(int)panel.ActualHeight,96,96,System.Windows.Media.PixelFormats.Pbgra32);
  bmp.Render(panel);var png=new PngBitmapEncoder();png.Frames.Add(BitmapFrame.Create(bmp));using(var stream=File.Create(file+".png"))png.Save(stream);
 }
 static bool webAlive(string url){using(var web=new WebClient())return web.DownloadString(url).Length>0;}
 static async void Run(){
 try{
  var type=Assembly.LoadFrom(@"Open Canvas\Open Canvas.exe").GetType("Canvas");
  app=Activator.CreateInstance(type,true);
  var flags=BindingFlags.NonPublic|BindingFlags.Instance;
  w=(Window)type.BaseType.GetField("window",flags).GetValue(app);
  type.GetField("history",flags).SetValue(app,Path.Combine(dir,"recent-test.txt"));
  var recent=(System.Collections.Generic.List<string>)type.GetField("recent",flags).GetValue(app);
  recent.Clear();
  type.GetMethod("Stop",flags).Invoke(app,null);Capture("welcome");
  recent.Add(@"C:\Design\Coastal Studio");recent.Add(@"C:\Design\Music player");
  type.GetMethod("Stop",flags).Invoke(app,null);Capture("recent");
  string project=Directory.CreateDirectory(Path.Combine(dir,"Fieldwork")).FullName;
  var open=(Task)type.GetMethod("Open",flags).Invoke(app,new object[]{project});
  for(int j=0;j<2;j++){
   for(int i=0;i<100&&Get<TextBox>("Address").Text=="";i++)await Task.Delay(80);
   var url=Get<TextBox>("Address").Text;
   if(url=="")throw new Exception(Get<TextBlock>("Status").Text);
   using(var web=new WebClient())web.DownloadString(url);
   Console.WriteLine("HTTP active "+j);
   if(j==0){
    w.Show();
    await Task.Delay(100);
    Console.WriteLine("Notice "+Get<TextBlock>("Notice").Visibility+" height "+Get<TextBlock>("Notice").ActualHeight+" window "+w.ActualHeight);
    Capture("first-live");
    var panel = (Grid)w.Content;
    panel.Height = double.NaN;
    w.Close();
    if(w.IsVisible || !webAlive(url))throw new Exception("Hide failed");
    type.GetMethod("Restore",flags).Invoke(app,null);
    if(!w.IsVisible)throw new Exception("Show failed");
    await Task.Delay(100);
    Capture("active");
    var tray=(System.Windows.Forms.NotifyIcon)type.GetField("tray",flags).GetValue(app);
    tray.ContextMenuStrip.Items[4].PerformClick();
    Capture("paused");
    try{using(var web=new WebClient())web.DownloadString(url);throw new Exception("still serving");}catch(WebException){Console.WriteLine("paused OK");}
    tray.ContextMenuStrip.Items[4].PerformClick();
   }
  }
  var last=Get<TextBox>("Address").Text;
  ((System.Windows.Forms.NotifyIcon)type.GetField("tray",flags).GetValue(app)).ContextMenuStrip.Items[6].PerformClick();
  try{webAlive(last);throw new Exception("Quit failed");}catch(WebException){Console.WriteLine("quit OK");}
  var setup=Activator.CreateInstance(Assembly.LoadFrom(@"OpenCanvasSetup.exe").GetType("Setup"),true);
  w=(Window)setup.GetType().BaseType.GetField("window",flags).GetValue(setup);
  Capture("installer");
 }catch(Exception ex){Console.WriteLine(ex);Environment.ExitCode=1;}
 Dispatcher.CurrentDispatcher.InvokeShutdown();
 }
 [STAThread]static void Main(){SynchronizationContextSetup();}
 static void SynchronizationContextSetup(){System.Threading.SynchronizationContext.SetSynchronizationContext(new DispatcherSynchronizationContext());Dispatcher.CurrentDispatcher.BeginInvoke(new Action(Run));Dispatcher.Run();}
}
