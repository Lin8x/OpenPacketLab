# Installs or updates OpenPacketLab for the current user on Windows. No admin needed.
#
#   irm https://github.com/Lin8x/OpenPacketLab/releases/latest/download/install.ps1 | iex
#   & ([scriptblock]::Create((irm .../install.ps1))) -Version 0.2.0
#   & ([scriptblock]::Create((irm .../install.ps1))) -Uninstall
#
# Installs the portable build into %LOCALAPPDATA%\Programs\OpenPacketLab with a Start menu
# shortcut. The download is checked against SHA256SUMS, and SHA256SUMS against the official release
# key with GnuPG (Git for Windows includes it; or: winget install GnuPG.GnuPG). Running it again
# updates the app; the app also updates itself.
param(
  [string]$Version = "",
  [switch]$Uninstall
)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$Repo = "Lin8x/OpenPacketLab"
# Filled in by the release workflow; read from the repository when running a copy from git.
$Fingerprint = "__RELEASE_FINGERPRINT__"

$Dir = Join-Path $env:LOCALAPPDATA "Programs\OpenPacketLab"
$Shortcut = Join-Path ([Environment]::GetFolderPath("Programs")) "OpenPacketLab.lnk"
function Ok($m) { Write-Host "✓ $m" -ForegroundColor Green }
function Fail($m) { Write-Host "✗ $m" -ForegroundColor Red; exit 1 }

if ($Uninstall) {
  Get-Process OpenPacketLab -ErrorAction SilentlyContinue | Stop-Process -Force
  Remove-Item -Recurse -Force $Dir, $Shortcut -ErrorAction SilentlyContinue
  $key = "HKCU:\Software\Classes\.opl"; Remove-Item -Recurse -Force $key, "HKCU:\Software\Classes\OpenPacketLab.Project" -ErrorAction SilentlyContinue
  Ok "OpenPacketLab removed. Your labs and settings were kept."
  return
}

$arch = if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") { "arm64" } else { "x64" }
$asset = "OpenPacketLab-Windows-$arch-portable.zip"
$base = if ($Version) { "https://github.com/$Repo/releases/download/v$($Version.TrimStart('v'))" } else { "https://github.com/$Repo/releases/latest/download" }
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("opl-" + [guid]::NewGuid())
New-Item -ItemType Directory $tmp | Out-Null
try {
  Write-Host "› Downloading $asset"
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  foreach ($f in @($asset, "SHA256SUMS", "SHA256SUMS.asc")) { Invoke-WebRequest "$base/$f" -OutFile (Join-Path $tmp $f) -UseBasicParsing }

  Write-Host "› Verifying"
  $gpg = (Get-Command gpg -ErrorAction SilentlyContinue).Source
  if (-not $gpg) {
    foreach ($p in @("$env:ProgramFiles\Git\usr\bin\gpg.exe", "${env:ProgramFiles(x86)}\GnuPG\bin\gpg.exe", "$env:ProgramFiles\GnuPG\bin\gpg.exe")) { if (Test-Path $p) { $gpg = $p; break } }
  }
  if (-not $gpg) { Fail "GnuPG is needed to check the release signature. Install it with: winget install GnuPG.GnuPG (or Git for Windows), then run this again." }
  if ($Fingerprint -notmatch '^[0-9A-F]{40}$') { $Fingerprint = (Invoke-RestMethod "https://raw.githubusercontent.com/$Repo/main/docs/release-key.fingerprint").Trim() }
  $env:GNUPGHOME = Join-Path $tmp "gnupg"; New-Item -ItemType Directory $env:GNUPGHOME | Out-Null
  Invoke-WebRequest "https://raw.githubusercontent.com/$Repo/main/docs/release-key.asc" -OutFile (Join-Path $tmp "key.asc") -UseBasicParsing
  & $gpg --quiet --import (Join-Path $tmp "key.asc") 2>$null
  $status = & $gpg --status-fd 1 --verify (Join-Path $tmp "SHA256SUMS.asc") (Join-Path $tmp "SHA256SUMS") 2>$null
  $signer = ($status | Select-String "VALIDSIG" | ForEach-Object { ($_ -split " ")[-1] } | Select-Object -First 1)
  if ($signer -ne $Fingerprint) { Fail "The release is not signed by the official key $Fingerprint. Nothing was installed." }
  $want = (Get-Content (Join-Path $tmp "SHA256SUMS") | Where-Object { ($_ -split '\s+')[1] -eq $asset } | ForEach-Object { ($_ -split '\s+')[0] })
  $have = (Get-FileHash (Join-Path $tmp $asset) -Algorithm SHA256).Hash.ToLower()
  if (-not $want -or $have -ne $want) { Fail "$asset doesn't match its signed checksum. Nothing was installed." }
  Ok "Signed by the official OpenPacketLab key and checksum matches"

  Write-Host "› Installing to $Dir"
  Get-Process OpenPacketLab -ErrorAction SilentlyContinue | Stop-Process -Force
  Expand-Archive (Join-Path $tmp $asset) -DestinationPath (Join-Path $tmp "x") -Force
  New-Item -ItemType Directory -Force $Dir | Out-Null
  Copy-Item -Recurse -Force (Join-Path $tmp "x\OpenPacketLab\*") $Dir
  $exe = Join-Path $Dir "OpenPacketLab.exe"

  $ws = New-Object -ComObject WScript.Shell
  $lnk = $ws.CreateShortcut($Shortcut); $lnk.TargetPath = $exe; $lnk.WorkingDirectory = $Dir; $lnk.Save()
  # Open .opl files with the app (per user).
  New-Item -Force "HKCU:\Software\Classes\.opl" -Value "OpenPacketLab.Project" | Out-Null
  New-Item -Force "HKCU:\Software\Classes\OpenPacketLab.Project\shell\open\command" -Value "`"$exe`" `"%1`"" | Out-Null
  Ok "Installed. Start OpenPacketLab from the Start menu."
} finally {
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
