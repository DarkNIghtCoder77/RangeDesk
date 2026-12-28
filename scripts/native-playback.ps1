# Headless WPF MediaPlayer test using Windows playback codecs. No system volume changes.
param([Parameter(Mandatory=$true)][string]$Root,[switch]$Audio)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName PresentationCore,WindowsBase
function Wait-Playback([int]$milliseconds) {
  $stopwatch=[Diagnostics.Stopwatch]::StartNew()
  while($stopwatch.ElapsedMilliseconds -lt $milliseconds){
    [Windows.Threading.Dispatcher]::CurrentDispatcher.Invoke([Windows.Threading.DispatcherPriority]::Background,[action]{})
    Start-Sleep -Milliseconds 20
  }
}
$checks=@()
$pattern=if($Audio){'*.mp3'}else{'*.mp4'}
foreach($file in Get-ChildItem -LiteralPath $Root -File -Filter $pattern){
 $player=New-Object Windows.Media.MediaPlayer
 $script:failedMedia=$null
 $player.add_MediaFailed({param($sender,$eventArgs) $script:failedMedia=$eventArgs.ErrorException.Message})
 try{
  $player.IsMuted=$true
  $player.Open([Uri]$file.FullName)
  $player.Play()
  for($n=0;$n -lt 90 -and !$script:failedMedia -and (([bool]$Audio -eq $player.HasVideo) -or !$player.HasAudio -or $player.Position.TotalSeconds -lt .3);$n++){Wait-Playback 100}
  if($script:failedMedia -or ([bool]$Audio -eq $player.HasVideo) -or !$player.HasAudio -or !$player.NaturalDuration.HasTimeSpan){throw "Native player rejected $($file.Name) $script:failedMedia"}
  $length=$player.NaturalDuration.TimeSpan.TotalSeconds
  $samples=@()
  foreach($sec in 0.35,($length*0.5)){
    $player.Position=[TimeSpan]::FromSeconds($sec)
    $player.Play()
    $seek=[Diagnostics.Stopwatch]::StartNew()
    do {
      Wait-Playback 100
      if($script:failedMedia){throw $script:failedMedia}
    }while($player.Position.TotalSeconds -lt $sec + 0.3 -and $seek.ElapsedMilliseconds -lt 8000)
    $start=$player.Position.TotalSeconds
    $latency=$seek.ElapsedMilliseconds
    Wait-Playback 900
    $after=$player.Position.TotalSeconds
    Write-Output "Seek $sec s, first playback at $start after $latency ms, then $after"
    if($after -lt $start+0.2 -or $start -lt $sec -or $start -gt $sec+4){throw "Playback stalled after seeking $($file.Name)"}
    if ($Audio) {
      $samples+=@{start=$start;after=$after;seekMs=$latency}
      continue
    }
    $visual=New-Object Windows.Media.DrawingVisual
    $ctx=$visual.RenderOpen()
    $ctx.DrawVideo($player,[Windows.Rect]::new(0,0,160,90))
    $ctx.Close()
    $frame=[Windows.Media.Imaging.RenderTargetBitmap]::new(160,90,96,96,[Windows.Media.PixelFormats]::Pbgra32)
    $frame.Render($visual)
    $data=New-Object byte[] (160*90*4)
    $frame.CopyPixels($data,640,0)
    $bright=0
    for($i=1;$i -lt $data.Length;$i+=4){if($data[$i] -gt 24){$bright++}}
    if($bright -eq 0){throw "Windows returned a black frame at $after for $($file.Name)"}
    $samples+=@{start=$start;after=$after;litPixels=$bright;seekMs=$latency}
  }
  $checks+=@{name=$file.Name;duration=$length;width=$player.NaturalVideoWidth;height=$player.NaturalVideoHeight;audio=$player.HasAudio;video=$player.HasVideo;samples=$samples}
  if ($Audio){Write-Output "Windows MP3 playback and seek OK $($file.Name)";continue}
  Write-Output "Playback $($file.Name) $($player.NaturalVideoWidth)x$($player.NaturalVideoHeight) with audio, decoded pixels $($samples[0].litPixels), $($samples[1].litPixels)"
 }finally{$player.Close()}
}
if(!$checks.Count){throw "No playback samples"}
$checks | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $Root 'native.json') -Encoding UTF8
