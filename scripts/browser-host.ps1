[CmdletBinding()]
param(
 [Parameter(Mandatory)][ValidateSet('chrome','edge','firefox')][string]$Browser,
 [string]$ExtensionId,
 [string]$HostPath="$PSScriptRoot\..\target\release\rangedesk-host.exe",
 [switch]$Uninstall,
 [switch]$TestRegistration
)
$ErrorActionPreference='Stop'
$name='org.rangedesk.desktop'
$vendor=@{chrome='Google\Chrome';edge='Microsoft\Edge';firefox='Mozilla'}[$Browser]
$folder=Join-Path $env:LOCALAPPDATA "RangeDesk\NativeHost\$Browser"
$key="HKCU:\Software\$vendor\NativeMessagingHosts\$name"
if($TestRegistration){
 $folder=Join-Path $PSScriptRoot "..\.scratch\registration\$Browser"
 $key="HKCU:\Software\RangeDesk\TestRegistration\$Browser\$name"
}
$manifest=Join-Path ([IO.Path]::GetFullPath($folder)) 'host.json'
if($Uninstall){
 if(Test-Path -LiteralPath $key){
 if((Get-Item -LiteralPath $key).GetValue('') -ne $manifest){throw 'An unrelated registration exists.'}
 Remove-Item -LiteralPath $key
 }
 if(Test-Path -LiteralPath $manifest){Remove-Item -LiteralPath $manifest}
 return
}
$exe=(Resolve-Path -LiteralPath $HostPath).Path
if((Split-Path $exe -Leaf) -ne 'rangedesk-host.exe'){throw 'Choose rangedesk-host.exe'}
if((Test-Path -LiteralPath $key) -and (Get-Item -LiteralPath $key).GetValue('') -ne $manifest){throw 'An unrelated registration exists.'}
$config=@{name=$name;description='RangeDesk link proposals';path=$exe;type='stdio'}
if($Browser -eq 'firefox'){$config.allowed_extensions=@('links@rangedesk.org')}
else{
 if($ExtensionId -cnotmatch '^[a-p]{32}$'){throw 'Provide the exact installed Chromium extension ID.'}
 $config.allowed_origins=@("chrome-extension://$ExtensionId/")
}
New-Item -ItemType Directory -Path $folder -Force | Out-Null
[IO.File]::WriteAllText($manifest,($config|ConvertTo-Json),[Text.UTF8Encoding]::new($false))
New-Item -Path $key -Force | Out-Null
Set-Item -LiteralPath $key -Value $manifest
Write-Output "Registered $Browser host"
