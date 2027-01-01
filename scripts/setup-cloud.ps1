$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    if ($env:ANRVS_NEON_DIRECT) { throw 'Remove ANRVS_NEON_DIRECT before setup.' }
    $version = node -p "Number(process.versions.node.split('.')[0])"
    if ($LASTEXITCODE -ne 0 -or [int]$version -lt 24) { throw 'Use Node.js 24.' }
    Write-Host 'Use a dedicated empty Neon database or the same cloud workspace on repeat runs.'
    $secure = Read-Host 'Paste the DIRECT Neon URL with pooling OFF (hidden)' -AsSecureString
    try {
        $env:ANRVS_NEON_DIRECT = [System.Net.NetworkCredential]::new('', $secure).Password
        node .\scripts\setup-cloud.mjs
        if ($LASTEXITCODE -ne 0) { throw 'Cloud setup stopped.' }
    } finally {
        Remove-Item Env:ANRVS_NEON_DIRECT -ErrorAction SilentlyContinue
        $secure.Dispose()
    }
} finally { Pop-Location }
