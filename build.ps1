param([switch]$Test, [switch]$GetSdk)
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    $env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
    $env:DOTNET_NOLOGO = '1'
    $env:DOTNET_CLI_HOME = Join-Path $PSScriptRoot '.build\home'
    $env:NUGET_PACKAGES = Join-Path $PSScriptRoot '.build\packages'
    $sdk = Join-Path $PSScriptRoot '.build\dotnet\dotnet.exe'
    if ($GetSdk -and -not (Test-Path -LiteralPath $sdk)) {
        New-Item -ItemType Directory -Path .build/dotnet -Force | Out-Null
        $sha512 = '0F6F74B00A3A610520F722AE54EF00FDD5039DF797EAE23F42ED705A0D7D156759CA4AEDBF888F5039D60D75E9A547E330E03E3F73A567A06C519FB09237C282'
        curl.exe -fsSL --retry 2 'https://dotnetcli.blob.core.windows.net/dotnet/Sdk/10.0.405/dotnet-sdk-10.0.405-win-x64.zip' -o '.build/sdk.zip'
        if ($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath '.build/sdk.zip' -Algorithm SHA512).Hash -ne $sha512) {
            throw 'SDK download or verification failed'
        }
        tar.exe -xf '.build/sdk.zip' -C '.build/dotnet'
        if ($LASTEXITCODE -ne 0) { throw 'SDK extraction failed' }
    }
    if (Test-Path -LiteralPath $sdk) {
        $env:DOTNET_ROOT = Split-Path -Parent $sdk
    } else {
        $sdk = (Get-Command dotnet.exe -ErrorAction Stop).Source
    }
    & $sdk publish sources/Board.csproj -c Release -r win-x64 --self-contained true -o .build/out --nologo
    if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
    $file = Get-ChildItem -LiteralPath '.build/out' -Filter '*.exe' -File | Where-Object { $_.BaseName -eq '연구회보드' }
    if (-not $file) { throw 'No output executable' }
    if ($Test) {
        $p = Start-Process -FilePath $file.FullName -ArgumentList '--self-test' -WindowStyle Hidden -Wait -PassThru
        Get-Content -LiteralPath 'board-test.log' -Encoding UTF8
        if ($p.ExitCode -ne 0) { throw 'Self test failed' }
    }
    New-Item -ItemType Directory -Path release -Force | Out-Null
    $version = [Version]$file.VersionInfo.ProductVersion
    $target = Join-Path 'release' ($file.BaseName + '_' + $version.ToString(2) + '.exe')
    Copy-Item -LiteralPath $file.FullName -Destination $target
    Get-FileHash -LiteralPath $target -Algorithm SHA256
} finally {
    Pop-Location
}
