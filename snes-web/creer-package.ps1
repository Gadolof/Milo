<#
.SYNOPSIS
  Crée dist\SNES-Web-portable.zip : SNES Web prêt à copier sur un autre PC Windows.

.DESCRIPTION
  Le zip contient l'appli, l'émulateur (EmulatorJS + cœur snes9x) et le serveur
  PowerShell. Rien à installer sur l'autre PC : dézipper puis double-cliquer sur
  « Lancer SNES Web.bat ». Les jeux ne sont pas inclus, sauf avec -AvecJeux.

.PARAMETER AvecJeux
  Ajoute les jeux du dossier roms\ (uniquement pour tes propres PC).
#>
param([switch]$AvecJeux)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem

$Root = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\')
$Dist = Join-Path $Root 'dist'
$ZipPath = Join-Path $Dist 'SNES-Web-portable.zip'
$Folder = 'SNES Web'
$RomExtensions = @('.sfc', '.smc', '.swc', '.fig', '.zip', '.7z')

# L'émulateur doit être complet (un emulator.min.js vide bloque tout).
$required = @(
  'emulatorjs\data\loader.js',
  'emulatorjs\data\emulator.min.js',
  'emulatorjs\data\emulator.min.css',
  'emulatorjs\data\cores\snes9x-wasm.data',
  'emulatorjs\data\cores\reports\snes9x.json'
)
foreach ($rel in $required) {
  $path = Join-Path $Root $rel
  if (-not (Test-Path -LiteralPath $path) -or (Get-Item -LiteralPath $path).Length -eq 0) {
    throw "Fichier manquant ou vide : $rel"
  }
}

$files = New-Object System.Collections.Generic.List[string]
foreach ($rel in 'index.html', 'player.html', 'serve.ps1', 'Lancer SNES Web.bat', 'README.md', 'roms\LISEZ-MOI.txt', 'emulatorjs\LICENSE') {
  $files.Add($rel)
}
foreach ($item in Get-ChildItem -LiteralPath (Join-Path $Root 'app') -File) { $files.Add('app\' + $item.Name) }
foreach ($item in Get-ChildItem -LiteralPath (Join-Path $Root 'emulatorjs\data') -File -Recurse) {
  $files.Add($item.FullName.Substring($Root.Length + 1))
}
$games = 0
if ($AvecJeux) {
  foreach ($item in Get-ChildItem -LiteralPath (Join-Path $Root 'roms') -File) {
    if ($RomExtensions -contains $item.Extension.ToLowerInvariant()) { $files.Add('roms\' + $item.Name); $games++ }
  }
}

$version = (Get-Content -Raw -LiteralPath (Join-Path $Root 'emulatorjs\data\version.json') | ConvertFrom-Json).version

$instructions = @"
SNES Web - installation sur un autre PC
=======================================

1. Si ce zip vient d'Internet ou d'un e-mail : clic droit sur le zip > Propriétés >
   cocher « Débloquer » > OK. Sinon Windows affichera un avertissement au lancement.
2. Extraire le zip où tu veux (Bureau, Documents, clé USB...).
3. Ouvrir le dossier « SNES Web » et double-cliquer sur « Lancer SNES Web.bat ».
   Le navigateur s'ouvre sur http://localhost:8080/ (garder la fenêtre noire ouverte).
4. Mettre ses jeux dans le dossier « roms », puis cliquer sur « Actualiser ».

Rien à installer : Windows 10 ou 11 et un navigateur récent (Edge, Chrome, Firefox) suffisent.

Les sauvegardes restent dans le navigateur de chaque PC. Pour en emporter une :
bouton « Exporter » sur le premier PC, puis « Importer… » sur le nouveau.

Détails : README.md
"@

$source = @"
EmulatorJS $version - https://github.com/EmulatorJS/EmulatorJS (tag v$version), licence GPL-3.0 (voir LICENSE).
Cœur snes9x : paquet npm @emulatorjs/core-snes9x $version.
"@

function Add-TextEntry($Zip, [string]$Name, [string]$Text) {
  $entry = $Zip.CreateEntry($Name)
  $writer = New-Object IO.StreamWriter($entry.Open(), (New-Object Text.UTF8Encoding $true))
  try { $writer.Write($Text.Replace("`r`n", "`n").Replace("`n", "`r`n")) } finally { $writer.Dispose() }
}

if (-not (Test-Path -LiteralPath $Dist)) { [void](New-Item -ItemType Directory -Path $Dist) }
if (Test-Path -LiteralPath $ZipPath) { Remove-Item -LiteralPath $ZipPath }

$zip = [IO.Compression.ZipFile]::Open($ZipPath, [IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($rel in $files) {
    $entryName = $Folder + '/' + $rel.Replace('\', '/')
    [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
      $zip, (Join-Path $Root $rel), $entryName, [IO.Compression.CompressionLevel]::Optimal)
  }
  Add-TextEntry $zip "$Folder/A LIRE - installation.txt" $instructions
  Add-TextEntry $zip "$Folder/emulatorjs/SOURCE.txt" $source
} finally {
  $zip.Dispose()
}

$sizeMB = [math]::Round((Get-Item -LiteralPath $ZipPath).Length / 1MB, 1)
Write-Host "Package créé : $ZipPath ($sizeMB Mo, $($files.Count + 2) fichiers)" -ForegroundColor Green
if ($AvecJeux) { Write-Host "Jeux inclus : $games" } else { Write-Host 'Jeux non inclus (ajoute -AvecJeux pour les inclure).' }
