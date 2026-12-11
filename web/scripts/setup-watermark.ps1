# One-command Windows setup for the Watermark removal host tools.
# Installs FFmpeg (via winget, if missing), Python packages (requirements-watermark.txt), and checks agy/Python/FFmpeg.
$ErrorActionPreference = "Stop"
Set-Location (Resolve-Path (Join-Path $PSScriptRoot ".."))

if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        Write-Host "Installing FFmpeg via winget..."
        winget install --id Gyan.FFmpeg -e --accept-source-agreements --accept-package-agreements
    } else {
        Write-Warning "FFmpeg not found and winget is unavailable. Install FFmpeg manually and add it to PATH."
    }
}

if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        Write-Host "Installing Python 3.12 via winget..."
        winget install --id Python.Python.3.12 -e --accept-source-agreements --accept-package-agreements
    } else {
        Write-Error "Python 3 not found. Install Python 3.12+ and re-run this script."
    }
}

Write-Host "Installing Python watermark packages and checking setup..."
npm run watermark:setup
