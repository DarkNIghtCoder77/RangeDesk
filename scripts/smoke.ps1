param([switch]$Dev,[switch]$InspectProgress)
$ErrorActionPreference="Stop"
$root=(Get-Location).Path
$env:RANGEDESK_SMOKE=New-Item -ItemType Directory -Path (Join-Path $root (".scratch\smoke-"+[guid]::NewGuid()))
$source=Start-Process -FilePath "$root\target\debug\fixture.exe" -PassThru -WindowStyle Hidden -RedirectStandardOutput "$env:RANGEDESK_SMOKE\server.txt"
try {
 Start-Sleep -Milliseconds 500
 $env:RANGEDESK_SOURCE=(Get-Content "$env:RANGEDESK_SMOKE\server.txt" -First 1)
 if(!$env:RANGEDESK_SOURCE){throw "No source"}
 if($InspectProgress){
 $env:RANGEDESK_SOURCE+='/inspect'
 $app=Start-Process -FilePath "$root\target\debug\rangedesk.exe" -PassThru -WindowStyle Hidden
 $app.WaitForExit()
 if($app.ExitCode -ne 0){throw 'Desktop exit error'}
 return
 }
 if($Dev){
 pnpm dev
 if($LASTEXITCODE -ne 0){throw 'Dev build failed'}
 $result=Get-Content "$env:RANGEDESK_SMOKE\result.json" -Raw | ConvertFrom-Json
 if($result.jobs[1].state -ne 'completed' -or $result.jobs[0].state -ne 'canceled'){throw 'Dev smoke failed'}
 Write-Output 'pnpm dev verified with embedded loopback check'
 return
 }
 foreach($pass in 1,2){
 $app=Start-Process -FilePath "$root\target\debug\rangedesk.exe" -PassThru -WindowStyle Hidden -RedirectStandardError "$env:RANGEDESK_SMOKE\stderr$pass.log"
 if(!$app.WaitForExit(45000)){ $app.Kill();throw 'Desktop timeout' }
 if($app.ExitCode -ne 0){Get-Content "$env:RANGEDESK_SMOKE\stderr$pass.log";throw 'App exit error'}
 $report=Get-Content "$env:RANGEDESK_SMOKE\result.json" -Raw | ConvertFrom-Json
 Rename-Item -LiteralPath "$env:RANGEDESK_SMOKE\result.json" -NewName "pass$pass.json"
 $report.view
 if($report.error -or $report.jobs.Count -ne 2 -or $report.jobs[0].state -ne 'canceled' -or $report.jobs[1].state -ne 'completed' -or $report.view -notmatch 'fixture.bin' -or $report.view -notmatch 'Maximum speed'){throw "Incorrect history $($report.error)"}
 $hash=(Get-FileHash "$env:RANGEDESK_SMOKE\fixture.bin").Hash
 if($hash -ne 'aa670d72978731485c77ffc77ff7d6a95564669f1063cf03a535d8b78a827375' -or (Test-Path "$env:RANGEDESK_SMOKE\slow.bin")){throw "Bad output"}
 Write-Output "Launch $pass verified $hash"
 }
 $testRoot=(Resolve-Path -LiteralPath (Join-Path $root '.scratch')).Path
 $job=(Resolve-Path -LiteralPath $env:RANGEDESK_SMOKE).Path
 if(([IO.Path]::GetDirectoryName($job) -eq $testRoot) -and ([IO.Path]::GetFileName($job) -match '^smoke-[\da-f-]{36}$')){
   Get-ChildItem -LiteralPath $job -File -Force | Where-Object {$_.Name -eq 'fixture.bin' -or $_.Name -match '^\.rangedesk-[\da-f-]{36}\.part$'} | ForEach-Object {Remove-Item -LiteralPath $_.FullName -Force}
 }
}finally{
 if(!$source.HasExited){$source.Kill()}
 Write-Output $env:RANGEDESK_SMOKE
 $env:RANGEDESK_SMOKE=$null
 $env:RANGEDESK_SOURCE=$null
}
