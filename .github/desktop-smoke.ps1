# Verify the embedded installer payload without modifying Start or the account installation.
param([switch]$Signed)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$setup = (Resolve-Path 'dist/OpenCanvasSetup.exe').Path
& "$PSScriptRoot/signpath/verify.ps1" -Path $setup -Signed:$Signed
& "$PSScriptRoot/signpath/verify.ps1" -Path 'dist/Open Canvas/Open Canvas.exe' -Signed:$Signed
$assembly = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($setup))
$archive = $assembly.GetManifestResourceStream('canvas.zip')
$sha = [Security.Cryptography.SHA256]::Create()
try {
    $hash = [BitConverter]::ToString($sha.ComputeHash($archive)).Replace('-','')
    if ($hash -ne (Get-FileHash -LiteralPath 'dist/canvas.zip').Hash) { throw 'Portable ZIP differs from the embedded package' }
} finally { $sha.Dispose() }
$archive.Position = 0
$zip = [IO.Compression.ZipArchive]::new($archive)
$folder = Join-Path ([IO.Path]::GetTempPath()) ('oc-install-' + [guid]::NewGuid())
$install = New-Item -ItemType Directory -Path $folder
$manifest = Get-Content -Raw package.json | ConvertFrom-Json
$expected = @($manifest.files) + @('LICENSE','package.json','Open Canvas.exe','node.exe','NODE-LICENSE.txt')
try {
    $portable = (Resolve-Path 'dist/Open Canvas').Path
    $files = Get-ChildItem -LiteralPath $portable -File -Recurse | ForEach-Object { $_.FullName.Substring($portable.Length + 1).Replace('\','/') }
    if (Compare-Object $files $expected) { throw 'Unexpected portable files' }
    if (Compare-Object $zip.Entries.FullName $expected) { throw 'Unexpected installer payload' }
    $null = New-Item -ItemType Directory -Path (Join-Path $folder 'src')
    foreach ($entry in $zip.Entries) {
        if ($entry.FullName -notin @($entry.Name, "src/$($entry.Name)")) { throw 'Unexpected archive path' }
        $file = Join-Path $install.FullName $entry.FullName
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$file)
        $reference = Join-Path 'dist/Open Canvas' $entry.FullName
        if ((Get-FileHash -LiteralPath $file).Hash -ne (Get-FileHash -LiteralPath $reference).Hash) { throw "Mismatch in $file" }
    }
    $info = [Diagnostics.ProcessStartInfo]::new()
    $info.FileName = Join-Path $install.FullName 'node.exe'
    $info.WorkingDirectory = $install.FullName
    $info.Arguments = 'server.js --desktop --project "Smoke project"'
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardInput = $true
    $info.RedirectStandardOutput = $true
    $info.EnvironmentVariables['OPEN_CANVAS_PORT'] = '0'
    $null = New-Item -ItemType Directory -Path (Join-Path $install.FullName 'Smoke project')
    $child = [Diagnostics.Process]::Start($info)
    try {
        $line = $child.StandardOutput.ReadLineAsync()
        if (!$line.Wait(5000) -or $line.Result -notmatch '(http://127\.0\.0\.1:\d+/open-canvas/\w+/)') { throw 'Launch failed' }
        $url = $Matches[1]
        foreach ($route in @('','studio.js','studio.css','welcome.svg','annotations.js','geometry.js','context.js', 'notes.js', 'portability.js', 'clipboard.js', 'history.js', 'workspace.js','rendering.js','inspect.js','svg-export.js','zip.js')) {
            if ((Invoke-WebRequest -UseBasicParsing -Uri ($url+$route) -TimeoutSec 5).StatusCode -ne 200) { throw "Missing $route" }
        }
        $child.StandardInput.Close()
        if (!$child.WaitForExit(3000) -or $child.ExitCode -ne 0) { throw 'Shutdown failed' }
        Write-Output "Verified $($zip.Entries.Count) installer files and desktop server lifecycle"
    } finally {
        if (!$child.HasExited) { $child.Kill(); $child.WaitForExit() }
        $child.Dispose()
    }
} finally {
    $zip.Dispose()
    $path = (Resolve-Path -LiteralPath $folder).Path
    if ($path -eq $install.FullName -and (Split-Path -Leaf $path) -match '^oc-install-[a-f0-9-]{36}$') {
        Remove-Item -LiteralPath $path -Recurse -Force
    }
}
