# BilimAll offline lesson: a tiny web server for this folder, only on this computer (localhost).
# Keep this file ASCII-only (Windows PowerShell 5.1 reads scripts in the ANSI code page).
param([string]$Root = (Join-Path $PSScriptRoot 'app'), [switch]$NoBrowser)
$rootFull = [IO.Path]::GetFullPath($Root)
if (-not (Test-Path (Join-Path $rootFull 'index.html'))) {
  Write-Host 'Unpack the ZIP first (right click -> Extract All), then run open-lesson.bat from the unpacked folder.'
  Read-Host 'Press Enter'
  exit 1
}
$types = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.mjs' = 'text/javascript; charset=utf-8'
  '.css' = 'text/css; charset=utf-8'; '.json' = 'application/json; charset=utf-8'; '.wasm' = 'application/wasm'
  '.svg' = 'image/svg+xml'; '.png' = 'image/png'; '.ico' = 'image/x-icon'; '.zip' = 'application/zip'
  '.txt' = 'text/plain; charset=utf-8'; '.py' = 'text/plain; charset=utf-8'; '.woff2' = 'font/woff2'
}
$listener = $null
foreach ($p in 8765..8790) {
  $l = New-Object System.Net.HttpListener
  $l.Prefixes.Add("http://localhost:$p/")
  try { $l.Start(); $listener = $l; $port = $p; break } catch { $l.Close() }
}
if (-not $listener) { Write-Host 'No free port 8765-8790.'; Read-Host 'Press Enter'; exit 1 }
$url = "http://localhost:$port/pack"
Write-Host "BilimAll lesson: $url"
Write-Host 'Do not close this window until you have finished the lesson and saved the results.'
if (-not $NoBrowser) { Start-Process $url }
while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  $res = $ctx.Response
  try {
    $rel = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/').Replace('/', '\')
    $file = [IO.Path]::GetFullPath((Join-Path $rootFull $rel))
    if (-not $file.StartsWith($rootFull) -or -not (Test-Path -LiteralPath $file -PathType Leaf)) {
      $file = Join-Path $rootFull 'index.html'  # single-page app: every route is index.html
    }
    $ct = $types[[IO.Path]::GetExtension($file).ToLower()]
    if (-not $ct) { $ct = 'application/octet-stream' }
    $bytes = [IO.File]::ReadAllBytes($file)
    $res.ContentType = $ct
    $res.Headers.Add('Cache-Control', 'no-cache')
    $res.ContentLength64 = $bytes.Length
    $res.OutputStream.Write($bytes, 0, $bytes.Length)
  } catch {
    $res.StatusCode = 500
  } finally {
    $res.OutputStream.Close()
  }
}
