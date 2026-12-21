$ErrorActionPreference = 'Stop'

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$pdfDirectory = Join-Path $projectRoot 'public\pdfs'
$bucketName = 'buscador-ordenanzas-pdfs'
$files = @(Get-ChildItem -LiteralPath $pdfDirectory -File -Filter '*.pdf')

if ($files.Count -eq 0) {
  throw "No se encontraron PDF en: $pdfDirectory"
}

Push-Location $projectRoot
try {
  $uploaded = 0
  $workerCount = 8
  $workerFiles = New-Object System.Collections.ArrayList
  for ($worker = 0; $worker -lt $workerCount; $worker++) {
    [void]$workerFiles.Add((New-Object System.Collections.ArrayList))
  }
  for ($index = 0; $index -lt $files.Count; $index++) {
    [void]$workerFiles[$index % $workerCount].Add($files[$index].FullName)
  }

  $jobs = @()
  for ($worker = 0; $worker -lt $workerCount; $worker++) {
    $jobFiles = ConvertTo-Json -InputObject @($workerFiles[$worker].ToArray()) -Compress
    $jobs += Start-Job -ArgumentList $projectRoot, $bucketName, $jobFiles -ScriptBlock {
      param($projectRoot, $bucketName, $jobFiles)
      $ErrorActionPreference = 'Stop'
      Push-Location $projectRoot
      try {
        foreach ($filePath in (ConvertFrom-Json -InputObject $jobFiles)) {
          $fileName = [System.IO.Path]::GetFileName($filePath)
          & npx --yes wrangler r2 object put "$bucketName/pdfs/$fileName" --file $filePath --remote --content-type 'application/pdf'
          if ($LASTEXITCODE -ne 0) {
            throw "Falló la carga de $fileName a R2."
          }
          Write-Output "Cargado: $fileName"
        }
      } finally {
        Pop-Location
      }
    }
  }

  $jobs | Wait-Job | Out-Null
  $failedJobs = @($jobs | Where-Object { $_.State -ne 'Completed' })
  $jobs | Receive-Job -ErrorAction Continue
  $jobs | Remove-Job
  if ($failedJobs.Count -gt 0) {
    throw "Fallaron $($failedJobs.Count) procesos de carga a R2."
  }
} finally {
  Pop-Location
}
