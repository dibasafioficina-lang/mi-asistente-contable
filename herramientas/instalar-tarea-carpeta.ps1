# ==== Mi Asistente Contable: instalar la tarea que pasa los ZIP a la carpeta ====
# Pega TODO este bloque en PowerShell (no hace falta abrirlo como administrador).
$dir = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Mi Asistente contable'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$ps1 = Join-Path $dir '_extraer-zips.ps1'
Set-Content -LiteralPath $ps1 -Encoding UTF8 -Value @'
# Mi Asistente Contable: pasa a la carpeta los ZIP que se bajan con "Bajar a la PC".
# Busca en Descargas y en el Escritorio (y su carpeta "Mi Asistente contable") los ZIP de la app, los extrae en la carpeta (con sus subcarpetas por empresa)
# y mueve cada ZIP ya extraido a "_zips procesados". Lo corre el Programador de tareas cada 10 minutos.
$Destino = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Mi Asistente contable'
$Descargas = $null
try { $Descargas = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders' -ErrorAction Stop).'{374DE290-123F-4565-9164-39C4925E467B}' } catch { }
if ($Descargas) { $Descargas = [Environment]::ExpandEnvironmentVariables($Descargas) }
if (-not $Descargas -or -not (Test-Path -LiteralPath $Descargas)) { $Descargas = Join-Path $env:USERPROFILE 'Downloads' }
$procesados = Join-Path $Destino '_zips procesados'
New-Item -ItemType Directory -Force -Path $procesados | Out-Null
$log = Join-Path $Destino '_registro.txt'
$patrones = 'MI ASISTENTE CONTABLE*.zip', 'ESTADOS DE CUENTA*.zip', 'REGISTRO DE PLANTILLA DE PAGOS*.zip'
$Escritorio = [Environment]::GetFolderPath('Desktop')
$buscar = @($Descargas, $Escritorio, (Join-Path $Escritorio 'Mi Asistente contable')) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -Unique
$zips = foreach ($c in $buscar) { foreach ($p in $patrones) { Get-ChildItem -LiteralPath $c -Filter $p -File -ErrorAction SilentlyContinue } }
foreach ($z in ($zips | Sort-Object LastWriteTime)) {
  # Un ZIP que el navegador todavia esta escribiendo no se toca: tiene que llevar un minuto sin cambiar.
  if ($z.LastWriteTime -gt (Get-Date).AddMinutes(-1)) { continue }
  try {
    Expand-Archive -LiteralPath $z.FullName -DestinationPath $Destino -Force -ErrorAction Stop
    Move-Item -LiteralPath $z.FullName -Destination (Join-Path $procesados $z.Name) -Force -ErrorAction Stop
    Add-Content -LiteralPath $log -Value ("{0}  extraido: {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm'), $z.Name)
  } catch {
    Add-Content -LiteralPath $log -Value ("{0}  ERROR con {1}: {2}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm'), $z.Name, $_.Exception.Message)
  }
}
'@
$accion  = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "{0}"' -f $ps1)
$disparo = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 10) -RepetitionDuration (New-TimeSpan -Days 3650)
Register-ScheduledTask -TaskName 'Mi Asistente Contable - pasar ZIP a la carpeta' -Action $accion -Trigger $disparo -Description 'Extrae en Documentos\Mi Asistente contable los ZIP que se bajan con Bajar a la PC.' -Force | Out-Null
Write-Host ""
Write-Host "Listo. Cada 10 minutos los ZIP de Descargas y del Escritorio pasan a: $dir" -ForegroundColor Green
