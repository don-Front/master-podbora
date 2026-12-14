# Проверка локальных React (:3001) и Django (:8002).
$checks = @(
    @{ Label = 'Django /health/'; Url = 'http://127.0.0.1:8002/health/' },
    @{ Label = 'React UI'; Url = 'http://127.0.0.1:3001/' }
)

Write-Host "=== HTTP checks ==="
foreach ($c in $checks) {
    try {
        $r = Invoke-WebRequest -Uri $c.Url -TimeoutSec 8 -UseBasicParsing
        Write-Host ("[OK]   {0} -> {1}" -f $c.Label, $r.StatusCode)
    } catch {
        Write-Host ("[FAIL] {0}" -f $c.Label)
    }
}
