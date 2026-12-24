# Trial build: ITACHI ka asal C# code copy karke usi ka apna package.ps1 chalata hai.
# Kuch badla nahi jata. MIT licence aur NOTICE installer ke andar package.ps1 khud rakhta hai.
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$work = Join-Path $here 'itachi-build'
if (Test-Path $work) { Remove-Item -Recurse -Force $work }
New-Item -ItemType Directory -Force $work | Out-Null

# Asal repo copy
$zip = Join-Path $work 'itachi.zip'
Invoke-WebRequest 'https://github.com/techgptoffical/ITACHI/archive/refs/heads/main.zip' -OutFile $zip
tar -xf $zip -C $work
if ($LASTEXITCODE) { throw 'itachi extract failed' }
$root = Get-ChildItem $work -Directory | Select-Object -First 1
$root = $root.FullName
Write-Host "ITACHI copy: $root"

# .NET 10 SDK (package.ps1 ko chahiye)
$dotnet = (Get-Command dotnet -ErrorAction SilentlyContinue).Source
$has10 = $false
if ($dotnet) { $has10 = [bool](dotnet --list-sdks | Select-String '^10\.') }
if (-not $has10) {
  $inst = Join-Path $work 'dotnet-install.ps1'
  Invoke-WebRequest 'https://dot.net/v1/dotnet-install.ps1' -OutFile $inst
  & $inst -Channel 10.0 -InstallDir (Join-Path $work 'dotnet')
  $env:PATH = "$(Join-Path $work 'dotnet');$env:PATH"
}
dotnet --list-sdks

# Chhotay voice models (scripts/get-models.sh small wala hissa, wohi official links)
$audio = Join-Path $root 'models\audio'
New-Item -ItemType Directory -Force $audio | Out-Null
$S = 'https://github.com/k2-fsa/sherpa-onnx/releases/download'
Invoke-WebRequest "$S/asr-models/silero_vad.onnx" -OutFile (Join-Path $audio 'silero_vad.onnx')
Invoke-WebRequest "$S/speech-enhancement-models/gtcrn_simple.onnx" -OutFile (Join-Path $audio 'gtcrn_simple.onnx')
$kwsZip = Join-Path $work 'kws.tar.bz2'
Invoke-WebRequest "$S/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01.tar.bz2" -OutFile $kwsZip
tar -xjf $kwsZip -C $audio
if ($LASTEXITCODE) { throw 'kws extract failed' }

# Asal packaging. Sirf ek lafz badla hai: SmallestSize is PowerShell version mein
# nahi hai, is liye Optimal. Baqi asal code waisa hi hai.
$pkg = Join-Path $root 'scripts\package.ps1'
[IO.File]::WriteAllText($pkg, [IO.File]::ReadAllText($pkg).Replace('SmallestSize', 'Optimal'))
& $pkg
if ($LASTEXITCODE) { throw 'package.ps1 failed' }

$exe = Get-ChildItem (Join-Path $root 'dist\release\*.exe') | Select-Object -First 1
if (-not $exe) { throw 'installer not found' }
$dest = Join-Path $here 'src-tauri\target\release\bundle\nsis'
New-Item -ItemType Directory -Force $dest | Out-Null
Copy-Item $exe.FullName (Join-Path $dest 'PC.Agent.UI.Trial_0.4.0_x64-setup.exe') -Force
Copy-Item (Join-Path $root 'LICENSE') (Join-Path $dest 'ITACHI-LICENSE.txt') -Force
Write-Host "installer tayyar: $($exe.Name) $($exe.Length) bytes"
