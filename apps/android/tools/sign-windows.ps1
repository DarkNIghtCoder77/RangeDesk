# Uses the current Windows account's DPAPI to protect a project-local password.
# Keep .local/signing private. Back it up securely before relying on future updates.
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$tools=Join-Path $env:ANDROID_HOME 'build-tools/36.0.0'
$keystore=Join-Path $PWD '.local/signing/RangeDesk.p12'
$secret=Join-Path $PWD '.local/signing/key.dpapi'
$version=(Get-Content -Raw -LiteralPath 'app/build.gradle' | Select-String "versionName '([0-9.]+)'").Matches[0].Groups[1].Value
$apk=Join-Path $PWD "output/RangeDesk-Android-$version.apk"
$unsigned=Join-Path $PWD 'app/build/outputs/apk/release/app-release-unsigned.apk'
if (!(Test-Path -LiteralPath $unsigned)) { throw 'Run assembleRelease before signing.' }
New-Item -Type Directory -Path .local/signing,output -Force|Out-Null
try {
    if (!(Test-Path -LiteralPath $keystore)) {
        $bytes=[byte[]]::new(32)
        $rng=[Security.Cryptography.RandomNumberGenerator]::Create()
        $rng.GetBytes($bytes)
        $rng.Dispose()
        $env:RD_SIGN=[Convert]::ToBase64String($bytes)
        ConvertTo-SecureString $env:RD_SIGN -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -LiteralPath $secret
        & "$env:JAVA_HOME/bin/keytool.exe" -genkeypair -alias rangedesk -keyalg RSA -keysize 3072 -validity 10000 -storetype PKCS12 -keystore $keystore -storepass:env RD_SIGN -keypass:env RD_SIGN -dname 'CN=RangeDesk Android Local Release'
        if($LASTEXITCODE -ne 0){throw 'Key generation failed'}
    }else{
        $protected=Get-Content -LiteralPath $secret|ConvertTo-SecureString
        $env:RD_SIGN=[System.Net.NetworkCredential]::new('', $protected).Password
    }
    & "$tools/apksigner.bat" sign --ks $keystore --ks-key-alias rangedesk --ks-pass env:RD_SIGN --out $apk $unsigned
    if($LASTEXITCODE -ne 0){throw 'APK signing failed'}
    & "$tools/apksigner.bat" verify --print-certs $apk
    if($LASTEXITCODE -ne 0){throw 'Signature verification failed'}
    & "$tools/zipalign.exe" -c -P 16 4 $apk
    if($LASTEXITCODE -ne 0){throw 'APK alignment check failed'}
    Get-FileHash -LiteralPath $apk | Format-List
}finally{
    $env:RD_SIGN=$null
}
