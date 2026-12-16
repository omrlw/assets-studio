param([ValidateSet('All', 'Launcher', 'Installer')] [string]$Stage = 'All')
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$node = (Get-Command node.exe).Source
$version = & $node --version
$manifest = Get-Content -Raw package.json | ConvertFrom-Json
$destination = 'dist\Open Canvas'
New-Item -ItemType Directory -Force -Path $destination | Out-Null
$productVersion = "$($manifest.version).0"
if ($productVersion -notmatch '^\d+\.\d+\.\d+\.0$') { throw 'Expected a numeric release version' }
@"
[assembly: System.Reflection.AssemblyProduct("Open Canvas")]
[assembly: System.Reflection.AssemblyVersion("$productVersion")]
[assembly: System.Reflection.AssemblyFileVersion("$productVersion")]
[assembly: System.Reflection.AssemblyInformationalVersion("$productVersion")]
"@ | Set-Content -Encoding UTF8 dist\Version.cs
(Get-Content -Raw desktop\app.manifest).Replace('@VERSION@', $productVersion) |
    Set-Content -Encoding UTF8 dist\app.manifest
$flags = @('/nologo','/optimize+','/target:winexe','/win32icon:desktop\Canvas.ico','/codepage:65001','/win32manifest:dist\app.manifest')
$wpf = Join-Path (Split-Path -Parent $compiler) 'WPF'
$flags += @("/lib:$wpf", '/r:WindowsBase.dll', '/r:PresentationCore.dll', '/r:PresentationFramework.dll', '/r:System.Xaml.dll',
            '/resource:desktop\Window.xaml,Window.xaml', '/resource:desktop\Welcome.png,Welcome.png')
if ($Stage -ne 'Installer') {
    & $compiler @flags "/out:$destination\Open Canvas.exe" desktop\Canvas.cs desktop\Shell.cs dist\Version.cs
    if ($LASTEXITCODE) { throw 'Launcher compilation failed' }
    if ($Stage -eq 'Launcher') { return }
}

# The signing workflow replaces the launcher before building the installer.
$license = "dist\NODE-LICENSE-$version.txt"
if (!(Test-Path -LiteralPath $license)) {
    Invoke-WebRequest -UseBasicParsing "https://raw.githubusercontent.com/nodejs/node/$version/LICENSE" -OutFile $license
}
Copy-Item -LiteralPath $license -Destination "$destination\NODE-LICENSE.txt"
Copy-Item -LiteralPath $node -Destination "$destination\node.exe"
$files = @($manifest.files) + @('LICENSE', 'package.json')
New-Item -ItemType Directory -Force -Path "$destination\src" | Out-Null
foreach ($file in $files) { Copy-Item -LiteralPath $file -Destination (Join-Path $destination $file) }
# Preserve the manifest paths without picking up unrelated files in the build folder.
$payload = $files + @('Open Canvas.exe', 'node.exe', 'NODE-LICENSE.txt')
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$stream = [IO.File]::Create("$PWD\dist\canvas.zip")
try {
    $zip = [IO.Compression.ZipArchive]::new($stream, 'Create')
    foreach ($file in $payload) {
        $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, "$PWD\$destination\$file", $file)
    }
} finally {
    if ($zip) { $zip.Dispose() }
    $stream.Dispose()
}
& $compiler @flags /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /resource:dist\canvas.zip,canvas.zip /out:dist\OpenCanvasSetup.exe desktop\Setup.cs desktop\Shell.cs dist\Version.cs
if ($LASTEXITCODE) { throw 'Installer compilation failed' }
Get-Item dist\OpenCanvasSetup.exe | Select-Object FullName, Length
