param(
    [Parameter(Mandatory = $true)]
    [string]$ManifestPath,
    [string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = 'Stop'
$renderDirectory = Join-Path $ProjectRoot 'headless-renders'
$masterDirectory = Join-Path $ProjectRoot 'masters'
$worker = Join-Path $ProjectRoot 'native\build\waveform-headless_artefacts\Release\waveform-headless.exe'
$ffmpeg = Get-ChildItem (Join-Path $ProjectRoot '.tools') -Recurse -Filter ffmpeg.exe | Select-Object -First 1 -ExpandProperty FullName

function Write-Log([string]$Message) {
    Write-Output "$(Get-Date -Format s) $Message"
}

function Get-Sha256([string]$Path) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $stream = [System.IO.File]::OpenRead($Path)
        try { return ([System.BitConverter]::ToString($sha.ComputeHash($stream))).Replace('-', '').ToLowerInvariant() }
        finally { $stream.Dispose() }
    } finally { $sha.Dispose() }
}

function Wait-ForPublishedRender([string]$MixPath, [string]$PartialPath) {
    while (-not (Test-Path -LiteralPath $MixPath)) {
        if (-not (Get-Process waveform-headless -ErrorAction SilentlyContinue) -and (Test-Path -LiteralPath $PartialPath)) {
            throw "Render stopped before publishing: $PartialPath"
        }
        Start-Sleep -Seconds 5
    }
    if (Test-Path -LiteralPath $PartialPath) { throw "Temporary render remains after publish: $PartialPath" }
}

function Invoke-Master([string]$MixPath, [string]$WavPath, [string]$Mp3Path) {
    if (-not (Test-Path -LiteralPath $WavPath)) {
        $analysisPath = "$WavPath.loudnorm-analysis.log"
        Remove-Item -LiteralPath $analysisPath -Force -ErrorAction SilentlyContinue
        $savedPreference = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        & $ffmpeg -hide_banner -nostdin -i $MixPath -af 'loudnorm=I=-14:TP=-1.0:LRA=11:print_format=json' -f null NUL 2> $analysisPath
        $ErrorActionPreference = $savedPreference
        if ($LASTEXITCODE -ne 0) { throw "Loudness analysis failed for $MixPath" }
        $stats = ([regex]::Match((Get-Content -LiteralPath $analysisPath -Raw), '(?s)\{\s*"input_i".*?\}')).Value | ConvertFrom-Json
        Remove-Item -LiteralPath $analysisPath -Force
        if (-not $stats) { throw "Could not parse loudness analysis for $MixPath" }
        $filter = "loudnorm=I=-14:TP=-1.0:LRA=11:measured_I=$($stats.input_i):measured_TP=$($stats.input_tp):measured_LRA=$($stats.input_lra):measured_thresh=$($stats.input_thresh):offset=$($stats.target_offset):linear=true:print_format=summary"
        & $ffmpeg -hide_banner -nostdin -i $MixPath -af $filter -ar 44100 -c:a pcm_s24le $WavPath
        if ($LASTEXITCODE -ne 0) { throw "Master WAV creation failed for $MixPath" }
    }
    if (-not (Test-Path -LiteralPath $Mp3Path)) {
        & $ffmpeg -hide_banner -nostdin -i $WavPath -map_metadata -1 -c:a libmp3lame -b:a 320k $Mp3Path
        if ($LASTEXITCODE -ne 0) { throw "MP3 encoding failed for $WavPath" }
    }
}

if (-not (Test-Path -LiteralPath $ManifestPath)) { throw "Manifest does not exist: $ManifestPath" }
$manifest = Get-Content -LiteralPath $ManifestPath -Raw | ConvertFrom-Json
if (-not $manifest.projects -or $manifest.projects.Count -eq 0) { throw 'Manifest must contain at least one project.' }
if (-not (Test-Path -LiteralPath $worker)) { throw "Headless worker does not exist: $worker" }
if (-not $ffmpeg) { throw 'FFmpeg was not found beneath .tools.' }

New-Item -ItemType Directory -Force -Path $renderDirectory, $masterDirectory | Out-Null
foreach ($project in $manifest.projects) {
    if (-not $project.name -or -not $project.source -or -not $project.sha256) { throw 'Each project requires name, source, and sha256.' }
    $mixPath = Join-Path $renderDirectory "$($project.name)-mix.wav"
    $partialPath = Join-Path $renderDirectory "$($project.name)-mix.partial.wav"
    $wavPath = Join-Path $masterDirectory "$($project.name)-master.wav"
    $mp3Path = Join-Path $masterDirectory "$($project.name)-master.mp3"
    Write-Log "Starting $($project.name)."
    if (-not (Test-Path -LiteralPath $mixPath)) {
        if (Test-Path -LiteralPath $partialPath) { throw "Unexpected existing temporary render: $partialPath" }
        & $worker render $project.source $mixPath
        if ($LASTEXITCODE -ne 0) { throw "Waveform render launch failed for $($project.name)" }
        Wait-ForPublishedRender $mixPath $partialPath
    }
    Invoke-Master $mixPath $wavPath $mp3Path
    if ((Get-Sha256 $project.source) -ne $project.sha256.ToLowerInvariant()) { throw "Source changed for $($project.name)" }
    Write-Log "Completed $($project.name)."
}
Write-Log 'Batch completed successfully.'
