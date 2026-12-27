param([string]$Package = (Join-Path $env:TEMP 'MrRender.WebView2.1.0.4402.50.nupkg'))
$ErrorActionPreference = 'Stop'
$sdk = '1.0.4402.50'
if (!(Test-Path -LiteralPath $Package)) {
    Invoke-WebRequest -Uri "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$sdk/microsoft.web.webview2.$sdk.nupkg" -OutFile $Package
}
if ((Get-FileHash -LiteralPath $Package).Hash -ne 'CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B') {
    throw 'Unexpected WebView2 SDK checksum.'
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $Package).Path)
$temp = Join-Path $env:TEMP ([guid]::NewGuid().ToString())
[void][IO.Directory]::CreateDirectory($temp)
$exe = [IO.Path]::GetFullPath("$PSScriptRoot\..\..\MrRender.exe")
$html = "$PSScriptRoot\..\MrRender.html"
try {
    $flags = @('/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/codepage:65001',
        "/out:$exe", "/win32icon:$PSScriptRoot\MrRender.ico", "/resource:$html,MrRender.html",
        "/resource:$PSScriptRoot\..\vendor\NGL-LICENSE.txt,NGL-LICENSE.txt")
    foreach ($path in 'lib/net462/Microsoft.Web.WebView2.Core.dll', 'lib/net462/Microsoft.Web.WebView2.WinForms.dll',
                      'runtimes/win-x64/native/WebView2Loader.dll', 'LICENSE.txt', 'NOTICE.txt') {
        $name = [IO.Path]::GetFileName($path)
        $file = Join-Path $temp $name
        [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry($path), $file)
        if ($path.StartsWith('lib/')) { $flags += "/reference:$file" }
        $flags += "/resource:$file,$name"
    }
    & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" @flags "$PSScriptRoot\MrRender.cs"
    if ($LASTEXITCODE) { throw 'MrRender build failed.' }
    $app = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($exe))
    $embedded = $app.GetManifestResourceStream('MrRender.html')
    if ((Get-FileHash -InputStream $embedded).Hash -ne (Get-FileHash -LiteralPath $html).Hash) {
        throw 'Embedded MrRender page differs from the offline build.'
    }
    Get-Item -LiteralPath $exe | Select-Object FullName,Length
} finally {
    $zip.Dispose()
    Get-ChildItem -LiteralPath $temp -File | Remove-Item
    Remove-Item -LiteralPath $temp
}
