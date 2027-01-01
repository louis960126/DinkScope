#requires -Version 7.4
# Build a local x64 MSIX from an existing Electron unpacked build. No signing,
# installation, certificate creation, network access or publishing.
[CmdletBinding(DefaultParameterSetName='Store')]
param(
    [Parameter(Mandatory, ParameterSetName='Preview')][switch]$Preview,
    [Parameter(Mandatory, ParameterSetName='Store')][ValidatePattern('^[A-Za-z0-9.-]{3,50}$')][string]$IdentityName,
    [Parameter(Mandatory, ParameterSetName='Store')][ValidatePattern('^CN=.+')][string]$Publisher,
    [Parameter(Mandatory, ParameterSetName='Store')][ValidateNotNullOrWhiteSpace()][string]$PublisherDisplayName,
    [Parameter(Mandatory, ParameterSetName='Store')][ValidateNotNullOrWhiteSpace()][string]$DisplayName
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if (!$IsWindows -or ![Environment]::Is64BitProcess) { throw 'Use 64-bit PowerShell 7.4+ on Windows.' }
if ($Preview) {
    $IdentityName = 'DinkScope.LocalPreview'
    $Publisher = 'CN=DinkScope.LocalPreview'
    $PublisherDisplayName = '本機封裝測試'
    $DisplayName = 'DinkScope 本機預覽'
} elseif ($IdentityName -eq 'DinkScope.LocalPreview' -or $Publisher -eq 'CN=DinkScope.LocalPreview') {
    throw 'Use Partner Center identity values for a Store candidate.'
}
$project = Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath $project
try {
    $pkg = Get-Content -Raw -LiteralPath 'package.json' | ConvertFrom-Json
    $version = $pkg.version + '.0'
    if ($version -notmatch '^[1-9]\d{0,4}\.\d{1,5}\.\d{1,5}\.0$' -or ($version.Split('.') | Where-Object { [int]$_ -gt 65535 })) {
        throw "The Microsoft Store requires a four-part version ending in zero. Check package.json: $version"
    }
    if ($pkg.devDependencies.electron -ne '45.8.2') { throw 'Review the FFmpeg source revision for this version of Electron.' }
    $runtime = (Get-Item -LiteralPath 'node_modules/electron/dist').FullName
    $app = (Get-Item -LiteralPath 'release/win-unpacked').FullName
    $exe = Get-Item -LiteralPath "$app/DinkScope.exe"
    if ($exe.VersionInfo.ProductVersion -ne $version) { throw 'Rebuild the Windows executable for the current product version.' }
    if ((Get-FileHash -LiteralPath "$app/ffmpeg.dll").Hash -ne '267CB4E0F138E1461555F44030EE9A175FDE05638ED9E106CA912BC3E4DE4AD1') {
        throw 'Unexpected FFmpeg DLL. Check the Electron version and x64 target.'
    }
    $mode = if ($Preview) { 'preview' } else { 'store' }
    $work = "$project/.work/windows-store/$([guid]::NewGuid().ToString('N'))"
    $out = "$project/release/store"
    $stem = "DinkScope-$version-x64-$mode"
    if (!$Preview -and (Test-Path -LiteralPath "$out/$stem.msix")) {
        throw 'An existing Store candidate has this version. Retain it, then increment the application version before rebuilding.'
    }
    $zipName = 'FFmpeg-Electron-45.8.2-source.zip'
    if (!(Test-Path -LiteralPath "$out/$zipName.sha256")) {
        throw 'Use scripts/windows-store.sources.ps1 to prepare the FFmpeg source archive.'
    }
    $sourceHash = (Get-FileHash -LiteralPath "$out/$zipName").Hash
    if ((Get-Content -Raw -LiteralPath "$out/$zipName.sha256").Trim() -ne "$sourceHash  $zipName") {
        throw 'The FFmpeg source archive does not match its checksum.'
    }

    # Only map Electron runtime files and application files. The NSIS-only
    # elevation helper, debug artifacts and local tools are deliberately omitted.
    $payload = [Collections.Generic.SortedDictionary[string,string]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach ($source in Get-ChildItem -LiteralPath $runtime -File) {
        if ($source.Name -in 'version','electron.exe') { continue }
        $name = if ($source.Name -eq 'LICENSE') { 'LICENSE.electron.txt' } else { $source.Name }
        if ((Get-FileHash -LiteralPath $source.FullName).Hash -ne (Get-FileHash -LiteralPath "$app/$name").Hash) {
            throw "Unexpected Electron component: $name"
        }
        $payload.Add("app\$name", "$app\$name")
    }
    foreach ($resource in Get-ChildItem -LiteralPath "$runtime/locales" -File -Filter '*.pak') {
        $file = "locales\$($resource.Name)"
        if ((Get-FileHash -LiteralPath $resource.FullName).Hash -ne (Get-FileHash -LiteralPath "$app/$file").Hash) {
            throw "Unexpected locale resource: $file"
        }
        $payload.Add("app\$file", "$app\$file")
    }
    $payload.Add('app\DinkScope.exe', $exe.FullName)
    $payload.Add('app\resources\app.asar', "$app\resources\app.asar")
    $payload.Add("app\$zipName", "$out\$zipName")
    $payload.Add("app\$zipName.sha256", "$out\$zipName.sha256")
    foreach ($asset in 'StoreLogo','Square44x44Logo','Square71x71Logo','Square150x150Logo','Square310x310Logo','Wide310x150Logo') {
        $payload.Add("Assets\$asset.png", (Get-Item -LiteralPath "art/windows/$asset.png").FullName)
    }
    $verifyAsar = @'
const asar = require('@electron/asar')
const fs = require('node:fs')
const filename = 'release/win-unpacked/resources/app.asar'
const get = name => asar.extractFile(filename, require('node:path').normalize(name))
const p = JSON.parse(get('package.json'))
if (p.version !== require('./package.json').version || p.main !== 'desktop/main.cjs') throw Error('ASAR entry point or version mismatch')
for (const f of ['desktop/main.cjs', 'dist/index.html', 'dist/engine/pose.task', 'dist/engine/vision_wasm_internal.js','dist/engine/vision_wasm_internal.wasm', 'dist/notices.txt']) {
  if (!get(f).length) throw Error('Missing '+f)
}
const prompts = fs.readdirSync('public/coach').filter(name => name.endsWith('.wav'))
if (!prompts.length) throw Error('Missing coach prompts')
for (const name of prompts) {
  if (!get('dist/coach/'+name).equals(fs.readFileSync('public/coach/'+name))) throw Error('Stale coach prompt '+name)
}
if (process.argv[1] === 'store') {
  const paths = fs.readdirSync('dist', {recursive:true}).map(n => 'dist/'+n.replaceAll('\\','/')).filter(n => fs.statSync(n).isFile())
  for (const f of ['desktop/main.cjs',...paths]) {
    if (!get(f).equals(fs.readFileSync(f))) throw Error('Stale ASAR, please rebuild: '+f)
  }
  if (!get('dist/notices.txt').toString().includes('FFmpeg-Electron-45.8.2-source.zip')) throw Error('Missing FFmpeg notice')
}
'@
    node.exe -e $verifyAsar $mode

    New-Item -ItemType Directory -Force -Path $work | Out-Null
    $pub = [Security.SecurityElement]::Escape($Publisher)
    $vendor = [Security.SecurityElement]::Escape($PublisherDisplayName)
    $title = [Security.SecurityElement]::Escape($DisplayName)
    $description = [Security.SecurityElement]::Escape($pkg.description)
    $manifest = "$work/AppxManifest.xml"
    @"
<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
         xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
         xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
         IgnorableNamespaces="uap rescap">
  <Identity Name="$IdentityName" Publisher="$pub" Version="$version" ProcessorArchitecture="x64"/>
  <Properties>
    <DisplayName>$title</DisplayName>
    <PublisherDisplayName>$vendor</PublisherDisplayName>
    <Logo>Assets\StoreLogo.png</Logo>
  </Properties>
  <Dependencies>
    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.19041.0" MaxVersionTested="10.0.26100.0"/>
  </Dependencies>
  <Resources><Resource Language="zh-TW"/></Resources>
  <Applications>
    <Application Id="DinkScope" Executable="app\DinkScope.exe" EntryPoint="Windows.FullTrustApplication">
      <uap:VisualElements DisplayName="$title" Description="$description"
          BackgroundColor="#0B1014" Square150x150Logo="Assets\Square150x150Logo.png" Square44x44Logo="Assets\Square44x44Logo.png">
        <uap:DefaultTile Square71x71Logo="Assets\Square71x71Logo.png" Wide310x150Logo="Assets\Wide310x150Logo.png" Square310x310Logo="Assets\Square310x310Logo.png"/>
      </uap:VisualElements>
    </Application>
  </Applications>
  <Capabilities><rescap:Capability Name="runFullTrust"/></Capabilities>
</Package>
"@ | Set-Content -LiteralPath $manifest -Encoding utf8
    if (!('DinkScopeMsix' -as [type])) { Add-Type -Path "$PSScriptRoot/windows-store.cs" }
    $package = "$work/$stem.msix"
    [DinkScopeMsix]::Create($package, $manifest, $payload)
    [DinkScopeMsix]::Verify($package, $payload)

    # Verify the serialized bytes of every payload against the files on disk.
    $archive = [IO.Compression.ZipFile]::OpenRead($package)
    try {
        if ($archive.Entries.Count -ne $payload.Count + 3) { throw 'Unexpected package entry count.' }
        $reader = [IO.StreamReader]::new($archive.GetEntry('AppxBlockMap.xml').Open())
        try { [xml]$map = $reader.ReadToEnd() } finally { $reader.Dispose() }
        if ($map.BlockMap.HashMethod -ne 'http://www.w3.org/2001/04/xmlenc#sha256' -or
            $map.BlockMap.File.Count -ne $payload.Count + 1) { throw 'Unexpected block map.' }
        $blocks = 0
        $bytes = [byte[]]::new(65536)
        $hasher = [Security.Cryptography.SHA256]::Create()
        try {
            foreach ($file in $map.BlockMap.File) {
                $entry = $archive.GetEntry($file.Name.Replace('\','/'))
                if (!$entry -or [long]$file.Size -ne $entry.Length) { throw "Invalid file size in block map: $($file.Name)" }
                $stream = $entry.Open()
                try {
                    $remaining = $entry.Length
                    foreach ($block in $file.Block) {
                        $count = [int][Math]::Min($remaining, [long]$bytes.Length)
                        if ($count -eq 0) { throw "Unexpected block: $($file.Name)" }
                        $stream.ReadExactly($bytes, 0, $count)
                        if ([Convert]::ToBase64String($hasher.ComputeHash($bytes,0,$count)) -cne $block.Hash) {
                            throw "Block hash does not match: $($file.Name)"
                        }
                        $remaining -= $count
                        $blocks++
                    }
                    if ($remaining -ne 0) { throw "Incomplete block map: $($file.Name)" }
                } finally { $stream.Dispose() }
            }
        } finally { $hasher.Dispose() }
        foreach ($item in $payload.GetEnumerator()) {
            $entry = $archive.GetEntry($item.Key.Replace('\','/'))
            if (!$entry) { throw "Missing payload entry $($item.Key)" }
            $stream = $entry.Open()
            try { $digest = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($stream)) }
            finally { $stream.Dispose() }
            if ($digest -ne (Get-FileHash -LiteralPath $item.Value).Hash) {
                throw "Payload differs from the original $($item.Key)"
            }
        }
        $reader = [IO.StreamReader]::new($archive.GetEntry('AppxManifest.xml').Open())
        try { [xml]$actual = $reader.ReadToEnd() } finally { $reader.Dispose() }
        $identity = $actual.Package.Identity
        if ($identity.Name -cne $IdentityName -or $identity.Publisher -cne $Publisher -or
            $identity.Version -ne $version -or $identity.ProcessorArchitecture -ne 'x64' -or
            $actual.Package.Properties.PublisherDisplayName -cne $PublisherDisplayName -or
            $actual.Package.Properties.DisplayName -cne $DisplayName) {
            throw 'MSIX identity mismatch.'
        }
    } finally { $archive.Dispose() }
    Move-Item -LiteralPath $package -Destination "$out/$stem.msix" -Force:$Preview
    Copy-Item -LiteralPath $manifest -Destination "$out/$stem.AppxManifest.xml" -Force:$Preview
    (Get-FileHash -LiteralPath "$out/$stem.msix").Hash + '  ' + "$stem.msix" | Set-Content -LiteralPath "$out/$stem.msix.sha256" -Encoding ascii
    Write-Host "Validated $($payload.Count) payloads, package manifest, Windows package reader and $blocks block hashes."
    Get-Content -LiteralPath "$out/$stem.msix.sha256"
    Write-Host "Unsigned $mode MSIX in release/store. No installation or submission."
} finally {
    Pop-Location
}
