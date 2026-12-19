param(
    [string]$OutputDirectory = (Join-Path $env:USERPROFILE "ISMAGLOBAL-Backups")
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($env:DATABASE_URL)) {
    throw "Définis DATABASE_URL dans cette session PowerShell avec l'URL EXTERNE PostgreSQL Render. Ne la partage pas et ne l'enregistre pas dans Git."
}

foreach ($tool in @("pg_dump", "pg_restore")) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "$tool est introuvable. Installe les outils en ligne de commande PostgreSQL puis rouvre PowerShell."
    }
}

New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
$stamp = (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssZ")
$file = Join-Path $OutputDirectory "ismaglobal-$stamp.dump"
$previousSslMode = $env:PGSSLMODE
$tmp = "$file.partial"

try {
    $env:PGSSLMODE = "require"
    & pg_dump --format=custom --no-owner --no-acl "--dbname=$env:DATABASE_URL" "--file=$tmp"
    if ($LASTEXITCODE -ne 0) {
        throw "pg_dump a échoué (code $LASTEXITCODE). Le fichier temporaire ne sera pas conservé."
    }

    if (-not (Test-Path $tmp) -or (Get-Item $tmp).Length -eq 0) {
        throw "Le dump est absent ou vide."
    }

    & pg_restore --list $tmp | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "pg_restore n'a pas pu lire l'archive ; sauvegarde rejetée."
    }

    Move-Item -LiteralPath $tmp -Destination $file
    $hash = Get-FileHash -LiteralPath $file -Algorithm SHA256
    $hashFile = "$file.sha256"
    "$($hash.Hash.ToLower())  $(Split-Path $file -Leaf)" | Set-Content -LiteralPath $hashFile -Encoding ascii

    Write-Host "Sauvegarde vérifiée : $file"
    Write-Host "Empreinte SHA-256 : $hashFile"
    Write-Warning "Archive non chiffrée : conserve-la uniquement sur un disque chiffré et dans un emplacement privé. Copie-la ensuite vers un second stockage indépendant."
}
finally {
    if (Test-Path $tmp) {
        Remove-Item -LiteralPath $tmp -Force
    }
    if ($null -eq $previousSslMode) {
        Remove-Item Env:PGSSLMODE -ErrorAction SilentlyContinue
    } else {
        $env:PGSSLMODE = $previousSslMode
    }
}
