#requires -Version 7.4
[CmdletBinding()]
param([switch]$Fetch)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$project = Split-Path -Parent $PSScriptRoot
$previousCeiling = $env:GIT_CEILING_DIRECTORIES
Push-Location -LiteralPath $project
try {
    $cache = '.work/windows-store'
    $output = 'release/store'
    New-Item -ItemType Directory -Force -Path $cache,$output | Out-Null
    $version = '45.8.2'
    $revision = '9db86ce5b5b454dfc96c435f9f0723012980c37f'
    $base = "ffmpeg-$revision.tar.gz"
    $binaryHash = '267CB4E0F138E1461555F44030EE9A175FDE05638ED9E106CA912BC3E4DE4AD1'
    if ((Get-Content -Raw package.json | ConvertFrom-Json).devDependencies.electron -ne $version) {
        throw 'Review Electron, Chromium and FFmpeg versions before creating the source archive.'
    }
    if ((Get-FileHash -LiteralPath 'node_modules/electron/dist/ffmpeg.dll').Hash -ne $binaryHash) {
        throw 'The installed Electron FFmpeg DLL differs from the pinned Windows x64 release.'
    }
    $upstream = [ordered]@{
        'electron-source.tar.gz' = @(
            "https://codeload.github.com/electron/electron/tar.gz/refs/tags/v$version",
            '5006729563DDB05B667695801119C1BD5F8C460FC827C51E8F1EBC6EADDCA5D3'
        )
        'chromium-DEPS' = @(
            'https://raw.githubusercontent.com/chromium/chromium/156.0.8078.159/DEPS',
            'F07972707043C6FCB78A924AE1BC71CE6EE058C946454019E7FE819066AEE342'
        )
        $base = @(
            "https://chromium.googlesource.com/chromium/third_party/ffmpeg/+archive/$revision.tar.gz",
            'D7CE010195FF6C2D1B666151BF615C04615C7D838819F0FCC41C95BA0A25ABC2'
        )
    }
    foreach ($item in $upstream.GetEnumerator()) {
        $path = "$cache/$($item.Key)"
        if ($Fetch -and !(Test-Path -LiteralPath $path)) {
            curl.exe -fsSL --proto '=https' --max-time 300 --retry 2 $item.Value[0] -o $path
        }
        if (!(Test-Path -LiteralPath $path)) { throw "Missing $path. Use -Fetch to populate the source cache." }
        if ((Get-FileHash -LiteralPath $path).Hash -ne $item.Value[1]) {
            throw "Review upstream content and expected SHA-256 for $path."
        }
    }
    $job = "$cache/sources-$([guid]::NewGuid().ToString('N'))"
    $electron = "$job/electron-$version"
    New-Item -ItemType Directory -Path "$job/ffmpeg" -Force | Out-Null
    tar.exe -xf "$cache/$base" -C "$job/ffmpeg"
    tar.exe -xf "$cache/electron-source.tar.gz" -C $job "electron-$version/DEPS" "electron-$version/LICENSE" "electron-$version/build/args" "electron-$version/patches/config.json" "electron-$version/patches/ffmpeg" "electron-$version/script/apply_all_patches.py"
    Copy-Item -LiteralPath "$cache/chromium-DEPS" -Destination "$job/chromium-DEPS"
    $patchDir = "$electron/patches/ffmpeg"
    # Run git apply as a standalone patch utility in the freshly extracted
    # tree, even if this project lives inside a larger Git working tree.
    $env:GIT_CEILING_DIRECTORIES = (Resolve-Path -LiteralPath $job).Path
    $patches = @(Get-Content -LiteralPath "$patchDir/.patches" | Where-Object { $_.Trim() })
    if ($patches.Count -ne 9 -or !(Select-String -SimpleMatch $revision -Path "$job/chromium-DEPS" -Quiet)) {
        throw 'Unexpected patch list or upstream FFmpeg version.'
    }
    foreach ($patch in $patches) {
        if ($patch -notmatch '^[a-z0-9_-]+\.patch$') { throw 'Invalid patch name.' }
        git.exe -C "$job/ffmpeg" -c core.autocrlf=false apply --whitespace=nowarn "$project/$patchDir/$patch"
        $expected = ''
        foreach ($line in Get-Content -LiteralPath "$patchDir/$patch") {
            if ($line -match '^index [0-9a-f]{40}\.\.([0-9a-f]{40}) ') {
                $expected = $Matches[1]
            }
            if ($line -match '^\+\+\+ b/([a-zA-Z0-9_/.-]+)$') {
                $path = $Matches[1]
                if (!$expected -or (git.exe hash-object --no-filters "$job/ffmpeg/$path") -ne $expected) {
                    throw "Patched content differs from Electron: $patch ($path)"
                }
                $expected = ''
            }
        }
        if ($expected) { throw "Unverified patch target in $patch" }
    }
    $config = Get-Content -Raw -LiteralPath "$job/ffmpeg/chromium/config/Chrome/win/x64/config.h"
    if ($config -notmatch '#define CONFIG_GPL 0' -or $config -notmatch '#define CONFIG_NONFREE 0') {
        throw 'Review licensing and the Chrome Windows configuration.'
    }
    Copy-Item -LiteralPath "$job/ffmpeg/COPYING.LGPLv2.1" -Destination $job
    $upstream | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath "$job/upstream.json" -Encoding utf8
    @"
FFmpeg for Electron $version, Windows x64
========================================

DinkScope uses the shared library ffmpeg.dll shipped by Electron. FFmpeg is
licensed under the GNU Lesser General Public License, version 2.1 or later.
See COPYING.LGPLv2.1 and the license and copyright notices in ffmpeg/.
DinkScope did not change this library. The upstream binary SHA-256 is
$binaryHash

The ffmpeg/ directory contains Chromium's FFmpeg at
$revision with Electron's $($patches.Count) patches applied
in the order shown in electron-$version/patches/ffmpeg/.patches.
Both upstream DEPS files, URLs, SHA-256 checksums for the original downloads,
patch files, build args and Chromium's generated FFmpeg configuration are
included. The original source URLs are listed in upstream.json.

Rebuilding the shared library
------------------------------
Use the Electron build environment and dependencies documented at
https://www.electronjs.org/docs/latest/development/build-instructions-gn
and the release tag https://github.com/electron/electron/tree/v$version .
In an Electron v$version source checkout under src/electron, run gclient
sync as directed upstream to obtain Chromium 156.0.8078.159 and its toolchain.
Electron applies its patches during sync. The included ffmpeg/ tree can be
used as src/third_party/ffmpeg after sync. Do not reapply the patches to it.
For a 64-bit Windows build from src, use the release GN arguments:

  gn gen out/Release --args="import(\"//electron/build/args/release.gn\") target_cpu=\"x64\""
  autoninja -C out/Release third_party/ffmpeg:ffmpeg

The release settings import all.gn and select is_component_ffmpeg=true,
ffmpeg_branding="Chrome" and proprietary_codecs=true. See ffmpeg/BUILD.gn,
ffmpeg/chromium/config/Chrome/win/x64/config.h and the embedded configure
comment in that file. This is the Chrome variant from the standard Electron
distribution, not the alternate Chromium-only ffmpeg.gn configuration.
This archive provides source and release settings. It does not include a
complete Chromium checkout or proprietary build tools. A byte-for-byte
rebuild of the upstream binary has not been performed.
"@ | Set-Content -LiteralPath "$job/README.txt" -Encoding utf8
    $zip = "FFmpeg-Electron-$version-source.zip"
    tar.exe -a -cf "$cache/$zip" -C $job ffmpeg "electron-$version" chromium-DEPS COPYING.LGPLv2.1 README.txt upstream.json
    $archive = [IO.Compression.ZipFile]::OpenRead("$project/$cache/$zip")
    try {
        foreach ($f in @('ffmpeg/BUILD.gn','ffmpeg/libavformat/mov.c','ffmpeg/chromium/config/Chrome/win/x64/config.h',"electron-$version/patches/ffmpeg/.patches",'COPYING.LGPLv2.1','README.txt')) {
            if (!$archive.GetEntry($f)) { throw "Missing $f in the output archive." }
        }
        Write-Host "Verified $($archive.Entries.Count) archive entries including $($patches.Count) applied patches."
    } finally {
        $archive.Dispose()
    }
    Copy-Item -LiteralPath "$cache/$zip" -Destination "$output/$zip" -Force
    (Get-FileHash -LiteralPath "$output/$zip").Hash + '  ' + $zip | Set-Content -LiteralPath "$output/$zip.sha256" -Encoding ascii
    Get-Content "$output/$zip.sha256"
} finally {
    $env:GIT_CEILING_DIRECTORIES = $previousCeiling
    Pop-Location
}
