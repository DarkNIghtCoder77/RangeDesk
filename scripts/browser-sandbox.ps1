param(
 [string]$ChromeFolder="$env:LOCALAPPDATA\ms-playwright\chromium-1208\chrome-win64",
 [string]$FirefoxFolder="$env:LOCALAPPDATA\ms-playwright\firefox-1495\firefox"
)
$ErrorActionPreference='Stop'
$id=[guid]::NewGuid().ToString()
$test=New-Item -Type Directory -Path (Join-Path $PWD ".scratch\$id")
$inputDir=New-Item -Type Directory -Path (Join-Path $test.FullName "input")
$outputDir=New-Item -Type Directory -Path (Join-Path $test.FullName "output")
Write-Output "Browser test results $outputDir"
Copy-Item -LiteralPath (Get-Command node.exe).Source -Destination (Join-Path $inputDir.FullName "node.exe")
Copy-Item -LiteralPath scripts/test-browsers.mjs -Destination $inputDir.FullName
foreach($f in 'rangedesk.exe','rangedesk-host.exe','WebView2Loader.dll','fixture.exe'){
 Copy-Item -LiteralPath "target/debug/$f" -Destination $inputDir.FullName
}
foreach($b in 'chrome','edge','firefox'){
 Copy-Item -LiteralPath "apps/extension/dist/$b" -Destination $inputDir.FullName -Recurse
}
if(!(Test-Path .tools/chrome-test.tar)){tar.exe -cf .tools/chrome-test.tar -C $ChromeFolder .}
if(!(Test-Path .tools/firefox-test.tar)){tar.exe -cf .tools/firefox-test.tar -C $FirefoxFolder .}
if(!(Test-Path .tools/webext-test.tar)){tar.exe -cf .tools/webext-test.tar -C .tools/web-ext-runner node_modules}
Copy-Item -LiteralPath .tools/chrome-test.tar,.tools/firefox-test.tar,.tools/webext-test.tar -Destination $inputDir.FullName
wsb.exe start --id $id --config '<Configuration><Networking>Disable</Networking><ClipboardRedirection>Disable</ClipboardRedirection><MemoryInMB>4608</MemoryInMB></Configuration>' --raw
if($LASTEXITCODE -ne 0){throw 'Sandbox unavailable'}
try{
 Start-Process -WindowStyle Hidden -FilePath wsb.exe -ArgumentList @('connect','--id',$id)
 Start-Sleep -Seconds 7
 wsb.exe share --id $id -f $inputDir.FullName -s C:\TestInput
 wsb.exe share --id $id -f $outputDir.FullName -s C:\TestOutput --allow-write
 wsb.exe exec --id $id -r ExistingLogin -c 'C:\TestInput\node.exe C:\TestInput\test-browsers.mjs' --raw
 $report=Get-Content -LiteralPath (Join-Path $outputDir.FullName 'browser.log') -Raw
 Write-Output $report
 foreach($browser in 'chrome','edge','firefox'){
 if($report -notmatch "PASS $browser one approved download"){throw "Incomplete handoff for $browser"}
 }
}finally{
 wsb.exe stop --id $id --raw
 $scratch=(Resolve-Path -LiteralPath .scratch).Path
 $staging=(Resolve-Path -LiteralPath $inputDir.FullName).Path
 if($staging -eq (Join-Path $scratch "$id\input") -and !($inputDir.Attributes -band [IO.FileAttributes]::ReparsePoint)){
   Remove-Item -LiteralPath $staging -Recurse -Force
 }
}
