$ErrorActionPreference='Stop'
foreach($browser in @('chrome','edge','firefox')){
 $reg=@{Browser=$browser;ExtensionId='abcdefghijklmnopabcdefghijklmnop';HostPath="$PSScriptRoot\..\target\debug\rangedesk-host.exe";TestRegistration=$true}
 $key="HKCU:\Software\RangeDesk\TestRegistration\$browser\org.rangedesk.desktop"
 if(Test-Path -LiteralPath $key){throw 'Test key already exists'}
 try{
 & "$PSScriptRoot\browser-host.ps1" @reg
 $path=(Get-Item -LiteralPath $key).GetValue('')
 $cfg=Get-Content -LiteralPath $path -Raw|ConvertFrom-Json
 if($cfg.type -ne 'stdio'){throw 'Invalid manifest'}
 if($browser -ne 'firefox' -and $cfg.allowed_origins[0] -ne "chrome-extension://$($reg.ExtensionId)/"){throw 'Unexpected origin'}
 if($browser -eq 'firefox' -and $cfg.allowed_extensions[0] -ne 'links@rangedesk.org'){throw 'Unexpected extension'}
 } finally {& "$PSScriptRoot\browser-host.ps1" @reg -Uninstall}
 if((Test-Path -LiteralPath $key) -or (Test-Path -LiteralPath $path)){throw 'Uninstall failed'}
 Write-Output "Verified uninstall of $browser test registration"
}
