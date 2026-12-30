# Explicit network integration test. The test registers a native host only in a temporary Windows Sandbox.
param([string]$ChromeFolder="$env:LOCALAPPDATA\ms-playwright\chromium-1208\chrome-win64",[switch]$Uhd,[switch]$Setup,[switch]$Mixed,[switch]$Quick,[switch]$LiveAudio,[switch]$LiveWeb,[switch]$Streams)
$ErrorActionPreference='Stop'
New-Item -Force -ItemType Directory -Path .scratch,artifacts/social-tests,.tools | Out-Null
$id=[guid]::NewGuid().ToString()
$test=New-Item -Type Directory -Path (Join-Path $PWD ".scratch\$id")
$inputDir=New-Item -Type Directory -Path (Join-Path $test.FullName "input")
$outputDir=New-Item -Type Directory -Path (Join-Path $test.FullName "output")
Write-Output "Browser test results $outputDir"
$driver=python -c "from pathlib import Path; import playwright; print(Path(playwright.__file__).parent/'driver')"
if($LASTEXITCODE){throw 'Install Python Playwright first'}
Copy-Item -LiteralPath "$driver\node.exe",scripts/social-guest.cjs -Destination $inputDir.FullName
if($LiveAudio -or $LiveWeb -or $Streams){
 if($Streams){Copy-Item -LiteralPath scripts/stream-guest.cjs -Destination $inputDir.FullName}
 $ffmpeg=python -c "import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())"
 Copy-Item -LiteralPath $ffmpeg -Destination (Join-Path $inputDir.FullName "ffmpeg.exe")
 Copy-Item -LiteralPath scripts/live-guest.cjs -Destination $inputDir.FullName
 if($LiveWeb){Copy-Item -LiteralPath scripts/web-guest.cjs -Destination $inputDir.FullName}
}elseif($Quick){
 New-Item -Force -ItemType Directory -Path artifacts/quick-tests | Out-Null
 $ffmpeg=python -c "import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())"
 Copy-Item -LiteralPath $ffmpeg -Destination (Join-Path $inputDir.FullName "ffmpeg.exe")
 Copy-Item -LiteralPath scripts/quick-add-guest.cjs -Destination $inputDir.FullName
}elseif($Setup -or $Mixed){
 New-Item -Force -ItemType Directory -Path artifacts/setup-tests | Out-Null
 $ffmpeg=python -c "import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())"
 Copy-Item -LiteralPath $ffmpeg -Destination (Join-Path $inputDir.FullName "ffmpeg.exe")
 Copy-Item -LiteralPath scripts/setup-guest.cjs -Destination $inputDir.FullName
 Copy-Item -LiteralPath .tools/package-host/Chrome-setup.html -Destination $inputDir.FullName
}elseif($Uhd){
 New-Item -Force -ItemType Directory -Path artifacts/uhd-tests | Out-Null
 $ffmpeg=python -c "import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())"
 Copy-Item -LiteralPath $ffmpeg -Destination (Join-Path $inputDir.FullName "ffmpeg.exe")
 Copy-Item -LiteralPath scripts/uhd-record.cjs -Destination $inputDir.FullName
 Copy-Item -LiteralPath "$env:LOCALAPPDATA\ms-playwright\ffmpeg-1011" -Destination (Join-Path $inputDir.FullName "ffmpeg-1011") -Recurse
}
python scripts/stage-video.py
if($LASTEXITCODE){throw 'Video helper not staged'}
Copy-Item -LiteralPath .tools/video-helper -Destination (Join-Path $inputDir.FullName 'video-helper') -Recurse
if(!$Mixed){
 $tar=Join-Path $env:SystemRoot 'System32\tar.exe'
 if($Streams -and !(Test-Path -LiteralPath $ChromeFolder) -and (Test-Path -LiteralPath '.tools/chrome-test.tar')){
   Copy-Item -LiteralPath '.tools/chrome-test.tar' -Destination $inputDir.FullName
 }else{
   & $tar -cf (Join-Path $inputDir.FullName "chrome-test.tar") -C $ChromeFolder .
   if($LASTEXITCODE){throw 'Check Chrome for Testing folder'}
 }
 & $tar -cf (Join-Path $inputDir.FullName "playwright.tar") -C $driver package
 if($LASTEXITCODE){throw 'Check Playwright installation'}
}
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
 if($Mixed){
   wsb.exe exec --id $id -r ExistingLogin -c 'C:\TestInput\node.exe C:\TestInput\setup-guest.cjs --mixed' --raw
   $result=Get-Content -LiteralPath (Join-Path $outputDir.FullName 'result.log') -Raw
   Write-Output $result
   if($result -notmatch 'PASS mixed'){throw 'Mixed video batch check failed'}
   powershell.exe -NoProfile -STA -File scripts/native-playback.ps1 -Root $outputDir.FullName
   if($LASTEXITCODE){throw 'Native playback check failed'}
   $dest=New-Item -Type Directory -Path "artifacts/mixed-tests/$id" -Force
   foreach($f in Get-ChildItem -LiteralPath $outputDir.FullName -File){
     if($f.Extension -in '.png','.json'){Copy-Item -LiteralPath $f.FullName -Destination $dest.FullName}
   }
   return
 }
 if($Setup){
   wsb.exe exec --id $id -r ExistingLogin -c 'C:\TestInput\node.exe C:\TestInput\setup-guest.cjs' --raw
   $result=Get-Content -LiteralPath (Join-Path $outputDir.FullName 'result.log') -Raw
   Write-Output $result
   if($result -notmatch 'PASS batch'){throw 'Batch check failed'}
   foreach($f in Get-ChildItem -LiteralPath $outputDir.FullName -File){
     if($f.Extension -in '.png','.json'){Copy-Item -LiteralPath $f.FullName -Destination artifacts/setup-tests}
   }
   return
 }
 wsb.exe exec --id $id -r ExistingLogin -c 'C:\TestInput\node.exe C:\TestInput\social-guest.cjs' --raw
 $report=Get-Content -LiteralPath (Join-Path $outputDir.FullName 'result.log') -Raw
 Write-Output $report
 if($Streams){
   if($report -notmatch "PASS stream player"){throw "Incomplete stream test"}
   $dest=New-Item -ItemType Directory -Force -Path artifacts/stream-tests
   Get-ChildItem -LiteralPath $outputDir.FullName -File -Filter '*.png' | Copy-Item -Destination $dest.FullName
   return
 }
 if($LiveAudio -or $LiveWeb){
   $label=if($LiveWeb){"web"}else{"audio"}
   if($LiveAudio -and (Get-ChildItem -LiteralPath $outputDir.FullName -File -Filter "*.mp3")){
     powershell.exe -NoProfile -STA -File scripts/native-playback.ps1 -Root $outputDir.FullName -Audio
     if($LASTEXITCODE){throw 'Native MP3 playback failed'}
   }
   if($report -notmatch "PASS live $label"){throw "Incomplete $label checks"}
   $dest=New-Item -Type Directory -Path "artifacts/live-$label" -Force
   foreach($f in Get-ChildItem -LiteralPath $outputDir.FullName -File){
     if($f.Extension -in '.png','.json'){Copy-Item -LiteralPath $f.FullName -Destination $dest.FullName}
   }
   return
 }
 if($Quick){
   if($report -notmatch 'PASS quick'){throw 'Quick-add check failed'}
   foreach($f in Get-ChildItem -LiteralPath $outputDir.FullName -File){
     if($f.Extension -in '.png','.json'){Copy-Item -LiteralPath $f.FullName -Destination artifacts/quick-tests}
   }
   return
 }
 if($Uhd){
   if($report -notmatch 'PASS resumed 4K'){throw '4K transfer or restart verification failed'}
   python scripts/check-playback.py --guest-output $outputDir.FullName
   if($LASTEXITCODE){throw '4K playback verification failed'}
   foreach($f in Get-ChildItem -LiteralPath $outputDir.FullName -File){
     if($f.Extension -in '.png','.json' -or $f.Name -in 'menu.webm','player.webm','speed.mkv'){Copy-Item -LiteralPath $f.FullName -Destination artifacts/uhd-tests}
   }
   return
 }
 if($report -notmatch "PASS three direct downloads"){throw "Incomplete transfer"}
 python scripts/check-social.py $outputDir.FullName
 if($LASTEXITCODE){throw 'Video verification failed'}
 foreach($f in Get-ChildItem -LiteralPath $outputDir.FullName -File){
 if($f.Extension -in '.png','.json'){Copy-Item -LiteralPath $f.FullName -Destination artifacts/social-tests}
 }
}finally{
 wsb.exe stop --id $id --raw
 $scratch=(Resolve-Path -LiteralPath .scratch).Path
 $results=(Resolve-Path -LiteralPath $outputDir.FullName).Path
 if($results -eq (Join-Path $scratch "$id\output") -and !($outputDir.Attributes -band [IO.FileAttributes]::ReparsePoint)){
   Get-ChildItem -LiteralPath $results -File -Force | Where-Object {$_.Extension -in '.webm','.mp4','.mkv','.part','.mp3'} | ForEach-Object {Remove-Item -LiteralPath $_.FullName -Force}
 }
 $staging=(Resolve-Path -LiteralPath $inputDir.FullName).Path
 if($staging -eq (Join-Path $scratch "$id\input") -and !($inputDir.Attributes -band [IO.FileAttributes]::ReparsePoint)){
   Remove-Item -LiteralPath $staging -Recurse -Force
 }
}
