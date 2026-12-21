$ErrorActionPreference = 'Stop'

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$distDirectory = Join-Path $projectRoot 'dist'
$projectName = 'buscador-ordenanzas-tartagal'
$stageDirectory = Join-Path $env:TEMP ('tartagal-pages-' + [guid]::NewGuid().ToString('N'))

Push-Location $projectRoot
try {
  & npm run build
  if ($LASTEXITCODE -ne 0) {
    throw 'Falló la compilación del sitio.'
  }

  New-Item -ItemType Directory -Path $stageDirectory | Out-Null
  Get-ChildItem -LiteralPath $distDirectory -Force |
    Where-Object { $_.Name -ne 'pdfs' } |
    ForEach-Object {
      Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $stageDirectory $_.Name) -Recurse -Force
    }

  & npx --yes wrangler pages deploy $stageDirectory --project-name $projectName --branch main
  if ($LASTEXITCODE -ne 0) {
    throw 'Falló el despliegue de Cloudflare Pages.'
  }
} finally {
  Pop-Location
  if (Test-Path -LiteralPath $stageDirectory) {
    Remove-Item -LiteralPath $stageDirectory -Recurse -Force
  }
}
