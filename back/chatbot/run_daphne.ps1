# Запуск Django через Daphne (ASGI) на порту 8002.
# powershell -File run_daphne.ps1
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$port = 8002
if ($env:DAPHNE_PORT) {
    $port = [int]$env:DAPHNE_PORT
}

Write-Host "[daphne] 0.0.0.0:$port"

if (Get-Command py -ErrorAction SilentlyContinue) {
    py -3 -m daphne -b 0.0.0.0 -p $port chatbot.asgi:application
} elseif (Get-Command python -ErrorAction SilentlyContinue) {
    python -m daphne -b 0.0.0.0 -p $port chatbot.asgi:application
} else {
    Write-Error 'Не найдены команды py или python в PATH.'
}
