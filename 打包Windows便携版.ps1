param([string]$NodeLicense)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$node = (Get-Command node.exe).Source
$version = & $node -p 'process.version'
if ((& $node -p 'process.arch') -ne 'x64') { throw '请使用 Windows x64 版 Node.js 构建。' }
if (!$NodeLicense) {
    $NodeLicense = Join-Path $root "build/node-$version-LICENSE"
    if (!(Test-Path -LiteralPath $NodeLicense)) {
        New-Item -ItemType Directory -Force (Split-Path $NodeLicense) | Out-Null
        Invoke-WebRequest "https://raw.githubusercontent.com/nodejs/node/$version/LICENSE" -OutFile $NodeLicense
    }
}
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$staging = Join-Path $root "build/package-$stamp"
$bundle = Join-Path $staging '学生成绩管理系统'
$app = Join-Path $bundle 'app'
$fixture = Join-Path $staging 'fixture'
$template = Join-Path $bundle 'demo-template'
New-Item -ItemType Directory -Path $app,$fixture,$template -Force | Out-Null

& (Join-Path $root '启动网页端.ps1') -BuildOnly -BuildDir (Join-Path $staging 'native')
$web = Join-Path $root 'web'
Copy-Item -LiteralPath $node -Destination (Join-Path $app 'node.exe')
Copy-Item -LiteralPath $NodeLicense -Destination (Join-Path $app 'LICENSE-Node.txt')
Copy-Item -LiteralPath (Join-Path $root 'native-web/LICENSE-cJSON') -Destination $app
Copy-Item -LiteralPath (Join-Path $staging 'native/sgms-worker.exe') -Destination $app
foreach ($name in 'server.mjs','assessments.mjs','grade-history.mjs','score-input.mjs') {
    Copy-Item -LiteralPath (Join-Path $web $name) -Destination $app -Recurse
}
# 只复制当前构建（Vite 不自动清空 dist，整目录复制会夹带历史构建的旧资源）。
$dist = Join-Path $app 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null
Copy-Item -LiteralPath (Join-Path $web 'dist/index.html') -Destination $dist
Copy-Item -LiteralPath (Join-Path $web 'dist/assets') -Destination $dist -Recurse
Push-Location $web
try {
    $modules = @(npm.cmd ls --omit=dev --all --parseable)
    if ($LASTEXITCODE) { throw '请先在 web 目录运行 npm ci。' }
    $prefix = (Join-Path $web 'node_modules') + [IO.Path]::DirectorySeparatorChar
    foreach ($module in $modules) {
        if (!$module.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { continue }
        $relative = $module.Substring($prefix.Length)
        if ($relative -match '[\\/]node_modules[\\/]') { continue }
        $destination = Join-Path (Join-Path $app 'node_modules') $relative
        New-Item -ItemType Directory -Force (Split-Path $destination) | Out-Null
        Copy-Item -LiteralPath $module -Destination $destination -Recurse
    }
} finally { Pop-Location }

$csc = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$icon = Join-Path $root 'desktop/学生成绩管理系统.ico'
& $csc /nologo /target:winexe /platform:x64 /codepage:65001 "/win32icon:$icon" "/out:$bundle/学生成绩管理系统.exe" (Join-Path $root 'desktop/Launcher.cs')
if ($LASTEXITCODE) { throw 'Windows 启动器编译失败。' }

$psi = [Diagnostics.ProcessStartInfo]::new((Join-Path $app 'node.exe'), 'server.mjs')
$psi.WorkingDirectory = $app
$psi.UseShellExecute = $false
$psi.CreateNoWindow = $true
$psi.RedirectStandardInput = $true
$psi.RedirectStandardOutput = $true
$psi.RedirectStandardError = $true
foreach ($key in 'NODE_OPTIONS','NODE_PATH') { $psi.EnvironmentVariables.Remove($key) }
@{ PORT='0'; HOST='127.0.0.1'; SGMS_DEMO='1'; SGMS_PORTABLE_MODE='demo';
   SGMS_DATA=$fixture; SGMS_WORKER=(Join-Path $app 'sgms-worker.exe') }.GetEnumerator() | ForEach-Object {
   $psi.EnvironmentVariables[$_.Key] = $_.Value
}
$service = [Diagnostics.Process]::Start($psi)
$errors = $service.StandardError.ReadToEndAsync()
try {
    $port = $null
    $deadline = [DateTime]::UtcNow.AddSeconds(20)
    while (!$port) {
        $line = $service.StandardOutput.ReadLineAsync()
        if (!$line.Wait($deadline - [DateTime]::UtcNow) -or $null -eq $line.Result) {
            throw '演示数据构建服务未能就绪。'
        }
        if ($line.Result -match '^SGMS_READY (\d+)$') { $port = $Matches[1] }
    }
    $seed = [Diagnostics.ProcessStartInfo]::new($node, ('"{0}"' -f (Join-Path $web 'load-middle-school-demo.mjs')))
    $seed.UseShellExecute = $false
    $seed.EnvironmentVariables['PORT'] = $port
    $seed.EnvironmentVariables['SGMS_PORTABLE_MODE'] = 'demo'
    $seed.EnvironmentVariables['SGMS_DEMO_TEACHER_PASSWORD'] = 'Demo1234'
    $generator = [Diagnostics.Process]::Start($seed)
    $generator.WaitForExit()
    if ($generator.ExitCode) { throw '演示数据生成失败。' }
} finally {
    if (!$service.HasExited) {
        $service.StandardInput.Close()
        if (!$service.WaitForExit(5000)) { $service.Kill(); $service.WaitForExit() }
    }
    if ($errors.Result) { Write-Host $errors.Result }
    $service.Dispose()
}
Copy-Item -LiteralPath (Join-Path $fixture '.sgms') -Destination $template -Recurse
Copy-Item -LiteralPath (Join-Path $root 'desktop/使用说明.txt') -Destination $bundle
$archive = Join-Path $root "build/学生成绩管理系统-Windows-x64-$stamp.zip"
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($bundle, $archive, [IO.Compression.CompressionLevel]::Optimal, $true)
Write-Output $archive
