# Run after pnpm package and cargo build -p rangedesk-engine --example installed
param([string]$WebViewInstaller)
$ErrorActionPreference="Stop"
$id=[guid]::NewGuid().ToString()
$test=New-Item -Type Directory -Path (Join-Path $PWD ".scratch\$id")
$inputDir=New-Item -Type Directory -Path (Join-Path $test.FullName "input")
$outputDir=New-Item -Type Directory -Path (Join-Path $test.FullName "output")
Copy-Item -LiteralPath target/debug/examples/installed.exe -Destination (Join-Path $inputDir.FullName "installed.exe")
$config=Get-Content -LiteralPath apps/desktop/src-tauri/tauri.conf.json -Raw | ConvertFrom-Json
$setup=Get-Item -LiteralPath "artifacts/$($config.productName)-$($config.version)-windows-x64-unsigned-setup.exe"
if($setup.Count -ne 1){throw "Expected one local installer"}
Copy-Item -LiteralPath $setup.FullName -Destination (Join-Path $inputDir.FullName "setup.exe")
if($WebViewInstaller){
 $signature=Get-AuthenticodeSignature -LiteralPath $WebViewInstaller
 if($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notlike '*Microsoft Corporation*'){throw 'Invalid Microsoft signature'}
 Copy-Item -LiteralPath $WebViewInstaller -Destination (Join-Path $inputDir.FullName 'webview.exe')
}
Write-Output "Sandbox $id. Output directory $outputDir"
wsb.exe start --id $id --config '<Configuration><Networking>Disable</Networking><ClipboardRedirection>Disable</ClipboardRedirection><MemoryInMB>4096</MemoryInMB></Configuration>' --raw
if($LASTEXITCODE -ne 0){throw "Sandbox startup failed"}
try{
 Start-Process -WindowStyle Hidden -FilePath wsb.exe -ArgumentList @('connect','--id',$id)
 Start-Sleep -Seconds 7
 wsb.exe share --id $id -f $inputDir.FullName -s C:\TestInput
 wsb.exe share --id $id -f $outputDir.FullName -s C:\TestOutput --allow-write
 if($WebViewInstaller){
 wsb.exe exec --id $id -r ExistingLogin -c 'C:\TestInput\webview.exe /silent /install' --raw
 }
 wsb.exe exec --id $id -r ExistingLogin -c 'C:\TestInput\installed.exe' --raw
 $result=Get-Content -LiteralPath (Join-Path $outputDir.FullName 'installed.txt') -Raw
 Write-Output $result
 if($result -notmatch 'PASS uninstall'){throw "Installed application check failed"}
}finally{
 wsb.exe stop --id $id --raw
 $scratch=(Resolve-Path -LiteralPath .scratch).Path
 $staging=(Resolve-Path -LiteralPath $inputDir.FullName).Path
 if($staging -eq (Join-Path $scratch "$id\input") -and !($inputDir.Attributes -band [IO.FileAttributes]::ReparsePoint)){
   Remove-Item -LiteralPath $staging -Recurse -Force
 }
}
