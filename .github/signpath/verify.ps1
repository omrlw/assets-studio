param(
    [Parameter(Mandatory)] [string]$Path,
    [switch]$Signed
)
$ErrorActionPreference = 'Stop'
$file = Get-Item -LiteralPath $Path
$version = (Get-Content -Raw "$PSScriptRoot/../../package.json" | ConvertFrom-Json).version + '.0'
$metadata = $file.VersionInfo
if ($file.Name -cnotin 'Open Canvas.exe','OpenCanvasSetup.exe' -or
    $metadata.OriginalFilename -cne $file.Name -or $metadata.ProductName -cne 'Open Canvas' -or
    $metadata.ProductVersion -cne $version -or $metadata.FileVersion -cne $version) {
    throw "Unexpected executable or product metadata in $Path"
}

if ($Signed) {
    $signature = Get-AuthenticodeSignature -LiteralPath $file.FullName
    if ($signature.Status -ne 'Valid' -or !$signature.TimeStamperCertificate -or
        $signature.SignerCertificate.GetNameInfo('SimpleName', $false) -cne 'SignPath Foundation') {
        throw "Expected a valid, timestamped SignPath Foundation signature on $Path"
    }
}
Write-Output "Verified $($file.Name) $version (signature required: $Signed)"
