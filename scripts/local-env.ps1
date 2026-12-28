$env:RUSTUP_HOME="$PSScriptRoot\..\.tools\rustup"
$env:CARGO_HOME="$PSScriptRoot\..\.tools\cargo"
$env:Path="$env:CARGO_HOME\bin;$PSScriptRoot\..\.tools\w64devkit\bin;$env:Path"

$env:RC="$PSScriptRoot\..\.tools\llvm-mingw-20261215-ucrt-x86_64\bin\llvm-windres.exe"
$env:Path="$PSScriptRoot\..\.tools;$env:Path"
