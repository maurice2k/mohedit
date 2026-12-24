# Installs the MOHAA editor for the current user. No administrator rights needed.
#   irm https://raw.githubusercontent.com/maurice2k/mohedit/main/install.ps1 | iex
& {
  $ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
  $repo = 'maurice2k/mohedit'; $file = 'mohedit-win-x64.zip'
  $base = if ($env:MOHEDIT_DOWNLOAD) { $env:MOHEDIT_DOWNLOAD } else { "https://github.com/$repo/releases/latest/download" }
  $root = Join-Path $env:LOCALAPPDATA 'Programs\mohedit'; $tmp = Join-Path ([IO.Path]::GetTempPath()) ('mohedit-' + [guid]::NewGuid())
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  function Get-File($url, $out) {
    for ($i = 1; ; $i++) {
      try { Invoke-WebRequest -UseBasicParsing $url -OutFile $out; return } catch {
        $answer = $_.Exception.Response
        if ($answer -and [int]$answer.StatusCode -eq 404) { throw "There is no release to download yet. See https://github.com/$repo/releases" }
        if ($i -ge 3) { throw "The download did not work: $($_.Exception.Message) Either there is no release yet (see https://github.com/$repo/releases), or a proxy, firewall or virus scanner is in the way. Nothing was installed." }
        Start-Sleep -Seconds 2
      }
    }
  }
  New-Item -ItemType Directory -Force $tmp, (Join-Path $root 'versions') | Out-Null
  try {
    Write-Host 'Downloading the MOHAA editor ...'
    $zip = Join-Path $tmp $file; $sums = Join-Path $tmp 'SHA256SUMS'
    Get-File "$base/SHA256SUMS" $sums
    Get-File "$base/$file" $zip
    $line = Get-Content $sums | Where-Object { $_ -match "^[0-9a-f]{64} [ *]$([regex]::Escape($file))$" } | Select-Object -First 1
    if (-not $line -or (Get-FileHash $zip -Algorithm SHA256).Hash -ne $line.Substring(0, 64)) { throw 'The download is damaged. Nothing was installed.' }
    Expand-Archive $zip (Join-Path $tmp 'x')
    $new = Join-Path $tmp 'x\mohedit'; $version = (Get-Content (Join-Path $new 'app.json') -Raw | ConvertFrom-Json).version
    $dir = Join-Path $root "versions\$version"
    if (-not (Test-Path (Join-Path $dir 'app.json'))) { Move-Item $new $dir }
    # Documents may have been moved, for example to OneDrive. Windows knows where it is.
    $data = Join-Path $env:LOCALAPPDATA 'mohedit-data'; $set = Join-Path $data 'settings.json'
    if (-not (Test-Path $set)) { New-Item -ItemType Directory -Force $data | Out-Null; $docs = [Environment]::GetFolderPath('MyDocuments'); [IO.File]::WriteAllText($set, (@{ maps = (Join-Path $docs 'MOH Editor') } | ConvertTo-Json)) }
    & (Join-Path $dir 'node.exe') --disable-warning=ExperimentalWarning (Join-Path $dir 'bin\mohedit.ts') activate
    if ($LASTEXITCODE -ne 0) { throw 'The editor could not be set up.' }
    $bin = Join-Path $root 'bin'
    # Read and write the raw value, so that entries such as %USERPROFILE%\bin stay as they are.
    $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true); $path = [string]$key.GetValue('Path', '', 'DoNotExpandEnvironmentNames')
    if (($path -split ';') -notcontains $bin) { $key.SetValue('Path', (($path.TrimEnd(';'), $bin | Where-Object { $_ }) -join ';'), 'ExpandString'); [Environment]::SetEnvironmentVariable('MOHEDIT_SETUP', $null, 'User') } # the last call tells running programs
    $key.Close()
    if (($env:Path -split ';') -notcontains $bin) { $env:Path += ";$bin" }
    $link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Programs')) 'MOH Editor.lnk')); $link.TargetPath = Join-Path $bin 'mohedit.cmd'; $link.WorkingDirectory = $root; $link.Save()
    Write-Host "Version $version is installed. Start it with 'mohedit' or from the Start menu. 'mohedit update' gets new versions."
  } finally { Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue }
}
