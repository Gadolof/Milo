<#
.SYNOPSIS
  Serveur local de SNES Web. Rien à installer : PowerShell est fourni avec Windows.

.DESCRIPTION
  Sert le dossier du projet sur http://localhost:8080 (uniquement pour ce PC)
  et expose /api/roms : la liste des jeux du dossier roms\, avec les infos lues
  dans l'en-tête de chaque cartouche (puce Super FX, région...).

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File serve.ps1 -Port 8081 -NoBrowser
#>
param(
  [int]$Port = 8080,
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$Root = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\')
$RomsDir = Join-Path $Root 'roms'
$RomExtensions = @('.sfc', '.smc', '.swc', '.fig', '.zip', '.7z')

$MimeTypes = @{
  '.html'  = 'text/html; charset=utf-8'
  '.js'    = 'text/javascript; charset=utf-8'
  '.mjs'   = 'text/javascript; charset=utf-8'
  '.css'   = 'text/css; charset=utf-8'
  '.json'  = 'application/json; charset=utf-8'
  '.txt'   = 'text/plain; charset=utf-8'
  '.md'    = 'text/markdown; charset=utf-8'
  '.wasm'  = 'application/wasm'
  '.data'  = 'application/octet-stream'
  '.png'   = 'image/png'
  '.jpg'   = 'image/jpeg'
  '.jpeg'  = 'image/jpeg'
  '.gif'   = 'image/gif'
  '.webp'  = 'image/webp'
  '.svg'   = 'image/svg+xml'
  '.ico'   = 'image/x-icon'
  '.woff'  = 'font/woff'
  '.woff2' = 'font/woff2'
  '.zip'   = 'application/zip'
}

# --- Lecture de l'en-tête SNES (même logique que app/rom-info.js) -----------

$Chips = @{
  0x0 = 'DSP'; 0x1 = 'Super FX'; 0x2 = 'OBC1'; 0x3 = 'SA-1'
  0x4 = 'S-DD1'; 0x5 = 'S-RTC'; 0xE = 'Super Game Boy / Satellaview'
}
$CustomChips = @{ 0x00 = 'SPC7110'; 0x01 = 'ST010/ST011'; 0x02 = 'ST018'; 0x10 = 'CX4' }
$PalRegions = @(2..12) + @(0x11)

function Get-HeaderScore([byte[]]$Buf, [int]$Base, [int]$ExpectedMap) {
  if ($Base + 0x40 -gt $Buf.Length) { return -1 }
  $score = 0
  $checksum = ([int]$Buf[$Base + 0x1E]) -bor (([int]$Buf[$Base + 0x1F]) -shl 8)
  $complement = ([int]$Buf[$Base + 0x1C]) -bor (([int]$Buf[$Base + 0x1D]) -shl 8)
  if (($checksum -bxor $complement) -eq 0xFFFF) { $score += 4 }
  if ((([int]$Buf[$Base + 0x15]) -band 0xEF) -eq $ExpectedMap) { $score += 2 }
  $reset = ([int]$Buf[$Base + 0x3C]) -bor (([int]$Buf[$Base + 0x3D]) -shl 8)
  if ($reset -ge 0x8000) { $score += 1 }
  $printable = $true
  for ($i = 0; $i -lt 21; $i++) {
    $b = [int]$Buf[$Base + $i]
    if ($b -lt 0x20 -or $b -ge 0x7F) { $printable = $false; break }
  }
  if ($printable) { $score += 1 }
  return $score
}

function Read-RomHeader([IO.FileInfo]$File) {
  if ($File.Extension -in '.zip', '.7z') { return $null } # archive : analysée par le navigateur
  $offset = if ($File.Length % 1024 -eq 512) { 512 } else { 0 }
  $buf = New-Object byte[] 0x10000
  $stream = [IO.File]::OpenRead($File.FullName)
  try {
    [void]$stream.Seek($offset, [IO.SeekOrigin]::Begin)
    $read = 0
    while ($read -lt $buf.Length) {
      $n = $stream.Read($buf, $read, $buf.Length - $read)
      if ($n -le 0) { break }
      $read += $n
    }
  } finally {
    $stream.Dispose()
  }
  [Array]::Resize([ref]$buf, $read)

  $lo = Get-HeaderScore $buf 0x7FC0 0x20
  $hi = Get-HeaderScore $buf 0xFFC0 0x21
  if ($lo -lt 0 -and $hi -lt 0) { return $null }
  $base = if ($hi -gt $lo) { 0xFFC0 } else { 0x7FC0 }

  $romType = [int]$buf[$base + 0x16]
  $chip = $null
  if (($romType -band 0x0F) -ge 3) {
    $high = $romType -shr 4
    if ($high -eq 0xF) {
      $custom = [int]$buf[$base - 1]
      $chip = if ($CustomChips.ContainsKey($custom)) { $CustomChips[$custom] } else { 'Puce spéciale' }
    } elseif ($Chips.ContainsKey($high)) {
      $chip = $Chips[$high]
    }
  }
  $chars = for ($i = 0; $i -lt 21; $i++) {
    $b = [int]$buf[$base + $i]
    if ($b -ge 0x20 -and $b -lt 0x7F) { [char]$b } else { ' ' }
  }
  $region = [int]$buf[$base + 0x19]
  return [ordered]@{
    title   = (-join $chars).Trim()
    chip    = $chip
    superfx = ($chip -eq 'Super FX')
    pal     = ($PalRegions -contains $region)
  }
}

function Get-RomList {
  if (-not (Test-Path -LiteralPath $RomsDir -PathType Container)) { return }
  foreach ($file in Get-ChildItem -LiteralPath $RomsDir -File | Sort-Object Name) {
    if ($RomExtensions -notcontains $file.Extension.ToLowerInvariant()) { continue }
    $header = $null
    try { $header = Read-RomHeader $file } catch { $header = $null }
    [ordered]@{ file = $file.Name; url = 'roms/' + $file.Name; size = $file.Length; header = $header }
  }
}

# --- Serveur HTTP -------------------------------------------------------------

function Send-Text($Response, [string]$Text, [int]$Status, [string]$ContentType = 'text/plain; charset=utf-8') {
  $bytes = [Text.Encoding]::UTF8.GetBytes($Text)
  $Response.StatusCode = $Status
  $Response.ContentType = $ContentType
  $Response.ContentLength64 = $bytes.Length
  $Response.OutputStream.Write($bytes, 0, $bytes.Length)
}

function Resolve-RequestPath([string]$UrlPath) {
  $relative = [Uri]::UnescapeDataString($UrlPath).TrimStart('/').Replace('/', '\')
  # Pas de fichiers ou dossiers cachés (.git, .claude...).
  foreach ($part in $relative.Split('\')) { if ($part.StartsWith('.')) { return $null } }
  $full = [IO.Path]::GetFullPath([IO.Path]::Combine($Root, $relative))
  if ($full -ne $Root -and -not $full.StartsWith($Root + '\', [StringComparison]::OrdinalIgnoreCase)) {
    return $null # tentative de sortir du dossier du projet
  }
  if (Test-Path -LiteralPath $full -PathType Container) { $full = Join-Path $full 'index.html' }
  if (Test-Path -LiteralPath $full -PathType Leaf) { return $full }
  return $null
}

function Invoke-Request($Context) {
  $req = $Context.Request
  $res = $Context.Response
  try {
    if (-not $req.IsLocal) { Send-Text $res 'Accès réservé à ce PC.' 403; return }
    if ($req.HttpMethod -notin 'GET', 'HEAD') { Send-Text $res 'Méthode non autorisée.' 405; return }

    $path = $req.Url.AbsolutePath
    if ($path -eq '/api/roms') {
      $json = ConvertTo-Json -InputObject ([ordered]@{ games = @(Get-RomList) }) -Depth 5 -Compress
      $res.AddHeader('Cache-Control', 'no-store')
      Send-Text $res $json 200 'application/json; charset=utf-8'
      return
    }

    $file = $null
    try { $file = Resolve-RequestPath $path } catch { $file = $null }
    if (-not $file) {
      Send-Text $res 'Fichier introuvable.' 404
      if ($path -ne '/favicon.ico') { Write-Host "  ! 404 $path" -ForegroundColor DarkYellow }
      return
    }

    $ext = [IO.Path]::GetExtension($file).ToLowerInvariant()
    $res.ContentType = if ($MimeTypes.ContainsKey($ext)) { $MimeTypes[$ext] } else { 'application/octet-stream' }
    # Les fichiers de l'appli peuvent changer : pas de cache, sauf pour le cœur de l'émulateur.
    if (-not $path.StartsWith('/emulatorjs/data/cores/')) { $res.AddHeader('Cache-Control', 'no-cache') }
    $stream = [IO.File]::OpenRead($file)
    try {
      $res.ContentLength64 = $stream.Length
      if ($req.HttpMethod -eq 'GET') { $stream.CopyTo($res.OutputStream) }
    } finally {
      $stream.Dispose()
    }
  } catch {
    # Navigateur qui annule une requête, fichier verrouillé... on passe à la suivante.
    try { $res.StatusCode = 500 } catch { }
  } finally {
    try { $res.Close() } catch { }
  }
}

if (-not (Test-Path -LiteralPath $RomsDir)) { [void](New-Item -ItemType Directory -Path $RomsDir) }

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
try {
  $listener.Start()
} catch {
  Write-Host "Impossible d'utiliser le port $Port : il est sans doute déjà pris." -ForegroundColor Red
  Write-Host "Si SNES Web tourne déjà dans une autre fenêtre, ferme-la, ou lance : `"Lancer SNES Web.bat`" -Port 8081"
  exit 1
}

$url = "http://localhost:$Port/"
Write-Host "SNES Web tourne sur $url" -ForegroundColor Green
Write-Host "Pose tes jeux dans : $RomsDir"
Write-Host 'Ferme cette fenêtre (ou Ctrl+C) pour arrêter.'
if (-not $NoBrowser) { Start-Process $url }

try {
  while ($listener.IsListening) {
    $task = $listener.GetContextAsync()
    # Attente par petits pas pour que Ctrl+C reste possible.
    while (-not $task.AsyncWaitHandle.WaitOne(250)) { }
    Invoke-Request $task.GetAwaiter().GetResult()
  }
} finally {
  $listener.Stop()
  $listener.Close()
}
