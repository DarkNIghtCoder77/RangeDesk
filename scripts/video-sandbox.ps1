# Explicit network integration test. The test registers a native host only in a temporary Windows Sandbox.
param([string]$ChromeFolder="$env:LOCALAPPDATA\ms-playwright\chromium-1208\chrome-win64")
$ErrorActionPreference='Stop'
New-Item -Force -ItemType Directory -Path .scratch,artifacts/video-tests,.tools | Out-Null
$id=[guid]::NewGuid().ToString()
$test=New-Item -Type Directory -Path (Join-Path $PWD ".scratch\$id")
$inputDir=New-Item -Type Directory -Path (Join-Path $test.FullName "input")
$outputDir=New-Item -Type Directory -Path (Join-Path $test.FullName "output")
Write-Output "Browser test results $outputDir"
$driver=python -c "from pathlib import Path; import playwright; print(Path(playwright.__file__).parent/'driver')"
if($LASTEXITCODE){throw 'Install Python Playwright first'}
Copy-Item -LiteralPath "$driver\node.exe",scripts/video-guest.cjs -Destination $inputDir.FullName
python scripts/private-fixture.py (Join-Path $inputDir.FullName "private.mp4")
if($LASTEXITCODE){throw 'Check OpenCV and numpy'}
$tar=Join-Path $env:SystemRoot 'System32\tar.exe'
& $tar -cf (Join-Path $inputDir.FullName "chrome-test.tar") -C $ChromeFolder .
if($LASTEXITCODE){throw 'Check Chrome for Testing folder'}
& $tar -cf (Join-Path $inputDir.FullName "playwright.tar") -C $driver package
if($LASTEXITCODE){throw 'Check Playwright installation'}
foreach($f in 'rangedesk.exe','rangedesk-host.exe','WebView2Loader.dll'){
 Copy-Item -LiteralPath "target/debug/$f" -Destination $inputDir.FullName
}
Copy-Item -LiteralPath "apps/extension/dist/chrome" -Destination (Join-Path $inputDir.FullName "chrome-extension") -Recurse
wsb.exe start --id $id --config '<Configuration><ClipboardRedirection>Disable</ClipboardRedirection><MemoryInMB>4608</MemoryInMB></Configuration>' --raw
if($LASTEXITCODE -ne 0){throw 'Sandbox unavailable'}
try{
 Start-Process -WindowStyle Hidden -FilePath wsb.exe -ArgumentList @('connect','--id',$id)
 Start-Sleep -Seconds 7
 wsb.exe share --id $id -f $inputDir.FullName -s C:\TestInput
 wsb.exe share --id $id -f $outputDir.FullName -s C:\TestOutput --allow-write
 wsb.exe exec --id $id -r ExistingLogin -c 'C:\TestInput\node.exe C:\TestInput\video-guest.cjs' --raw
 $report=Get-Content -LiteralPath (Join-Path $outputDir.FullName 'result.log') -Raw
 Write-Output $report
 if($report -notmatch "PASS full desktop transfer"){throw "Incomplete transfer"}
 foreach($f in Get-ChildItem -LiteralPath $outputDir.FullName -File){
 if($f.Extension -in '.png','.mp4','.json'){Copy-Item -LiteralPath $f.FullName -Destination artifacts/video-tests}
 }
 python scripts/check-videos.py $outputDir.FullName
 if($LASTEXITCODE){throw 'Video verification failed'}
}finally{wsb.exe stop --id $id --raw}
