param([switch]$FromClipboard)

$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    if ($env:ANRVS_NEON_DIRECT) { throw 'Remove ANRVS_NEON_DIRECT before setup.' }
    node -e "const [m,n]=process.versions.node.split('.').map(Number); if(m<24 || (m===24 && n<2)) process.exit(1)"
    if ($LASTEXITCODE -ne 0) { throw 'Use Node.js 24.2 or later.' }
    node .\scripts\setup-cloud.mjs --check-terminal
    if ($LASTEXITCODE -ne 0) { throw 'Terminal check failed. See the message above.' }

    Write-Host 'Use a dedicated empty Neon database or the same cloud workspace on repeat runs.'
    $secure = $null
    $raw = $null
    try {
        if ($FromClipboard) {
            Write-Host 'In Neon Connect, turn pooling OFF. Copy the direct connection string now.'
            $secure = Read-Host 'Return here and press ENTER only to read the clipboard once. Do not paste' -AsSecureString
            if ($secure -and $secure.Length -gt 0) { throw 'Run again and press Enter without typing.' }
            $raw = Get-Clipboard -Raw -ErrorAction Stop
            if (!$raw -or $raw.Length -gt 4096 -or $raw -notmatch 'postgres(ql)?://') {
                throw 'No PostgreSQL URL on clipboard. Copy the direct URL after this command starts.'
            }
            $env:ANRVS_NEON_DIRECT = $raw
        } else {
            $secure = Read-Host 'Paste the DIRECT Neon URL with pooling OFF (hidden)' -AsSecureString
            if (!$secure -or $secure.Length -lt 12) {
                throw 'URL missing or too short. Retry with .\scripts\setup-cloud.ps1 -FromClipboard'
            }
            $env:ANRVS_NEON_DIRECT = [System.Net.NetworkCredential]::new('', $secure).Password
        }
        node .\scripts\setup-cloud.mjs
        if ($LASTEXITCODE -ne 0) { throw 'Cloud setup stopped. See the message above.' }
    } finally {
        Remove-Item Env:ANRVS_NEON_DIRECT -ErrorAction SilentlyContinue
        if ($secure) { $secure.Dispose() }
        $raw = $null
        if ($FromClipboard) { Write-Host 'Clear your clipboard. Keep all credentials private.' }
    }
} finally { Pop-Location }
