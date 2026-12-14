# Verify the embedded installer payload without modifying Start or the account installation.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$setup = (Resolve-Path 'dist/OpenCanvasSetup.exe').Path
$assembly = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($setup))
$zip = [IO.Compression.ZipArchive]::new($assembly.GetManifestResourceStream('canvas.zip'))
$folder = Join-Path ([IO.Path]::GetTempPath()) ('oc-install-' + [guid]::NewGuid())
$install = New-Item -ItemType Directory -Path $folder
$manifest = Get-Content -Raw package.json | ConvertFrom-Json
$expected = @($manifest.files) + @('LICENSE','package.json','Open Canvas.exe','node.exe','NODE-LICENSE.txt')
try {
    if (Compare-Object $zip.Entries.FullName $expected) { throw 'Unexpected installer payload' }
    foreach ($entry in $zip.Entries) {
        if ($entry.Name -ne $entry.FullName) { throw 'Unexpected archive path' }
        $file = Join-Path $install.FullName $entry.Name
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$file)
        $reference = Join-Path 'dist/Open Canvas' $entry.Name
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
        foreach ($route in @('','studio.js','studio.css','annotations.js','geometry.js')) {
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
