$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$compiler = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
$probe = Join-Path $PWD 'dist\Open Canvas\WindowTest.exe'
if (Test-Path -LiteralPath $probe) { throw "Existing file at $probe" }
try {
    & "$compiler\csc.exe" /nologo "/lib:$compiler\WPF" /r:WindowsBase.dll /r:PresentationCore.dll /r:PresentationFramework.dll /r:System.Xaml.dll "/out:$probe" .github\desktop-ui.cs
    if ($LASTEXITCODE) { throw 'UI test compilation failed' }
    Push-Location dist
    try {
        & $probe
        if ($LASTEXITCODE) { throw 'Window lifecycle failed' }
    } finally { Pop-Location }
} finally {
    if (Test-Path -LiteralPath $probe) { Remove-Item -LiteralPath $probe }
}
