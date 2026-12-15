$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$node = (Get-Command node.exe).Source
$version = & $node --version
$manifest = Get-Content -Raw package.json | ConvertFrom-Json
$destination = 'dist\Open Canvas'
New-Item -ItemType Directory -Force -Path $destination | Out-Null
$license = "dist\NODE-LICENSE-$version.txt"
if (!(Test-Path -LiteralPath $license)) {
    Invoke-WebRequest -UseBasicParsing "https://raw.githubusercontent.com/nodejs/node/$version/LICENSE" -OutFile $license
}
Copy-Item -LiteralPath $license -Destination "$destination\NODE-LICENSE.txt"
Copy-Item -LiteralPath $node -Destination "$destination\node.exe"
$files = @($manifest.files) + @('LICENSE', 'package.json')
foreach ($file in $files) { Copy-Item -LiteralPath $file -Destination $destination }
$flags = @('/nologo','/optimize+','/target:winexe','/win32icon:desktop\Canvas.ico','/codepage:65001','/win32manifest:desktop\app.manifest')
$wpf = Join-Path (Split-Path -Parent $compiler) 'WPF'
$flags += @("/lib:$wpf", '/r:WindowsBase.dll', '/r:PresentationCore.dll', '/r:PresentationFramework.dll', '/r:System.Xaml.dll',
            '/resource:desktop\Window.xaml,Window.xaml', '/resource:desktop\Welcome.png,Welcome.png')
& $compiler @flags "/out:$destination\Open Canvas.exe" desktop\Canvas.cs desktop\Shell.cs
if ($LASTEXITCODE) { throw 'Launcher compilation failed' }
# Only explicit distribution files go into the installer.
$payload = $files + @('Open Canvas.exe', 'node.exe', 'NODE-LICENSE.txt')
$paths = $payload | ForEach-Object { Join-Path $destination $_ }
Compress-Archive -LiteralPath $paths -DestinationPath dist\canvas.zip -Force
& $compiler @flags /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /resource:dist\canvas.zip,canvas.zip /out:dist\OpenCanvasSetup.exe desktop\Setup.cs desktop\Shell.cs
if ($LASTEXITCODE) { throw 'Installer compilation failed' }
Get-Item dist\OpenCanvasSetup.exe | Select-Object FullName, Length
