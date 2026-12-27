param(
    [string]$AppDir = "D:\programs\TyporaMD",
    [switch]$OpenDefaultAppsUI
)

$ErrorActionPreference = "Stop"

$ExePath = Join-Path $AppDir "TyporaMD.exe"
if (-not (Test-Path $ExePath)) {
    throw "未找到可执行文件: $ExePath"
}

$IconPath = Join-Path $AppDir "markdown-doc.ico"

# 1. 使用 .NET System.Drawing 生成高清多尺寸 (16/32/48/256) Markdown 专属 .ico 图标
Add-Type -AssemblyName System.Drawing

function New-IconFramePngBytes([int]$Size) {
    $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $g.Clear([System.Drawing.Color]::Transparent)

    $pad = [float]($Size * 0.08)
    $w = [float]($Size - $pad * 2)
    $h = [float]($Size - $pad * 2)
    $r = [float]($Size * 0.16)

    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $r * 2
    $path.AddArc($pad, $pad, $d, $d, 180, 90)
    $path.AddArc($pad + $w - $d, $pad, $d, $d, 270, 90)
    $path.AddArc($pad + $w - $d, $pad + $h - $d, $d, $d, 0, 90)
    $path.AddArc($pad, $pad + $h - $d, $d, $d, 90, 90)
    $path.CloseFigure()

    $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        (New-Object System.Drawing.PointF(0, 0)),
        (New-Object System.Drawing.PointF(0, $Size)),
        [System.Drawing.Color]::FromArgb(255, 252, 253, 255),
        [System.Drawing.Color]::FromArgb(255, 238, 242, 248)
    )
    $g.FillPath($bgBrush, $path)

    $borderPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 195, 205, 218), [Math]::Max(1.0, $Size * 0.03))
    $g.DrawPath($borderPen, $path)

    # 中心绘制 Typora 极简衬线风格 "T"
    $fontSize = [float]($Size * 0.46)
    $font = New-Object System.Drawing.Font("Georgia", $fontSize, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $sf = New-Object System.Drawing.StringFormat
    $sf.Alignment = [System.Drawing.StringAlignment]::Center
    $sf.LineAlignment = [System.Drawing.StringAlignment]::Center
    $textBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 31, 35, 40))
    $rect = New-Object System.Drawing.RectangleF(0, [float](-$Size * 0.04), $Size, $Size)
    $g.DrawString("T", $font, $textBrush, $rect, $sf)

    # 底部蓝色强调徽条 "MD"
    if ($Size -ge 32) {
        $badgeH = [float]($Size * 0.22)
        $badgeW = [float]($Size * 0.54)
        $bx = [float](($Size - $badgeW) / 2)
        $by = [float]($Size - $pad - $badgeH - $Size * 0.05)
        $badgeBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 9, 105, 218))
        $g.FillRectangle($badgeBrush, $bx, $by, $badgeW, $badgeH)

        $mdFont = New-Object System.Drawing.Font("Segoe UI", [float]($badgeH * 0.72), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
        $whiteBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
        $mdRect = New-Object System.Drawing.RectangleF($bx, $by, $badgeW, $badgeH)
        $g.DrawString("MD", $mdFont, $whiteBrush, $mdRect, $sf)
        $mdFont.Dispose()
        $whiteBrush.Dispose()
        $badgeBrush.Dispose()
    }

    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $bytes = $ms.ToArray()

    $ms.Dispose()
    $font.Dispose()
    $textBrush.Dispose()
    $borderPen.Dispose()
    $bgBrush.Dispose()
    $path.Dispose()
    $g.Dispose()
    $bmp.Dispose()
    return ,$bytes
}

$sizes = @(16, 32, 48, 256)
$frames = @()
foreach ($s in $sizes) {
    $frames += ,(New-IconFramePngBytes -Size $s)
}

$fs = [System.IO.File]::Create($IconPath)
$bw = New-Object System.IO.BinaryWriter($fs)
# ICONDIR Header
$bw.Write([uint16]0)
$bw.Write([uint16]1)
$bw.Write([uint16]$sizes.Count)

$offset = 6 + (16 * $sizes.Count)
for ($i = 0; $i -lt $sizes.Count; $i++) {
    $s = $sizes[$i]
    $data = $frames[$i]
    $dimByte = if ($s -ge 256) { [byte]0 } else { [byte]$s }
    $bw.Write($dimByte)          # bWidth
    $bw.Write($dimByte)          # bHeight
    $bw.Write([byte]0)           # bColorCount
    $bw.Write([byte]0)           # bReserved
    $bw.Write([uint16]1)         # wPlanes
    $bw.Write([uint16]32)        # wBitCount
    $bw.Write([uint32]$data.Length)
    $bw.Write([uint32]$offset)
    $offset += $data.Length
}
for ($i = 0; $i -lt $sizes.Count; $i++) {
    $bw.Write($frames[$i])
}
$bw.Flush()
$bw.Close()
$fs.Close()

# 2. 注册 Windows 当前用户 ProgID、Applications 与 RegisteredApplications
# 覆盖原版 Typora 全部 9 种标准 Markdown 后缀 + 3 种主流扩展 Markdown 格式 (.mdx / .rmd / .qmd)
$ProgId = "TyporaMD.Markdown"
$OpenCmd = "`"$ExePath`" `"%1`""
$Extensions = @(
    ".md",
    ".markdown",
    ".mdown",
    ".mkdn",
    ".mkd",
    ".mdwn",
    ".mdtxt",
    ".mdtext",
    ".mmd",
    ".mdx",
    ".rmd",
    ".qmd"
)

function Set-RegDefault([string]$RegPath, [string]$Value) {
    if (-not (Test-Path $RegPath)) {
        New-Item -Path $RegPath -Force | Out-Null
    }
    Set-ItemProperty -Path $RegPath -Name "(default)" -Value $Value
}

# ProgID: TyporaMD.Markdown
Set-RegDefault "HKCU:\Software\Classes\$ProgId" "Markdown 文档"
Set-ItemProperty -Path "HKCU:\Software\Classes\$ProgId" -Name "FriendlyTypeName" -Value "Markdown 文档"
Set-RegDefault "HKCU:\Software\Classes\$ProgId\DefaultIcon" "$IconPath,0"
Set-RegDefault "HKCU:\Software\Classes\$ProgId\shell\open" "使用 TyporaMD 打开"
Set-ItemProperty -Path "HKCU:\Software\Classes\$ProgId\shell\open" -Name "FriendlyAppName" -Value "TyporaMD"
Set-ItemProperty -Path "HKCU:\Software\Classes\$ProgId\shell\open" -Name "Icon" -Value "$IconPath,0"
Set-RegDefault "HKCU:\Software\Classes\$ProgId\shell\open\command" $OpenCmd

# Applications\TyporaMD.exe
$AppClassKey = "HKCU:\Software\Classes\Applications\TyporaMD.exe"
if (-not (Test-Path $AppClassKey)) { New-Item -Path $AppClassKey -Force | Out-Null }
Set-ItemProperty -Path $AppClassKey -Name "FriendlyAppName" -Value "TyporaMD"
Set-RegDefault "$AppClassKey\DefaultIcon" "$IconPath,0"
Set-RegDefault "$AppClassKey\shell\open\command" $OpenCmd
if (-not (Test-Path "$AppClassKey\SupportedTypes")) { New-Item -Path "$AppClassKey\SupportedTypes" -Force | Out-Null }
foreach ($ext in $Extensions) {
    Set-ItemProperty -Path "$AppClassKey\SupportedTypes" -Name $ext -Value ""
}

# Capabilities & RegisteredApplications（支持 Windows 11 设置 -> 默认应用）
$CapKey = "HKCU:\Software\TyporaMD\Capabilities"
if (-not (Test-Path $CapKey)) { New-Item -Path $CapKey -Force | Out-Null }
Set-ItemProperty -Path $CapKey -Name "ApplicationName" -Value "TyporaMD"
Set-ItemProperty -Path $CapKey -Name "ApplicationDescription" -Value "Typora 风格 Markdown 阅读与所见即所得桌面编辑器"
Set-ItemProperty -Path $CapKey -Name "ApplicationIcon" -Value "$IconPath,0"

$CapAssocKey = "$CapKey\FileAssociations"
if (-not (Test-Path $CapAssocKey)) { New-Item -Path $CapAssocKey -Force | Out-Null }
foreach ($ext in $Extensions) {
    Set-ItemProperty -Path $CapAssocKey -Name $ext -Value $ProgId
}

if (-not (Test-Path "HKCU:\Software\RegisteredApplications")) {
    New-Item -Path "HKCU:\Software\RegisteredApplications" -Force | Out-Null
}
Set-ItemProperty -Path "HKCU:\Software\RegisteredApplications" -Name "TyporaMD" -Value "Software\TyporaMD\Capabilities"

# 扩展名映射与右键快捷打开菜单
foreach ($ext in $Extensions) {
    $extKey = "HKCU:\Software\Classes\$ext"
    Set-RegDefault $extKey $ProgId
    Set-ItemProperty -Path $extKey -Name "Content Type" -Value "text/markdown"
    Set-ItemProperty -Path $extKey -Name "PerceivedType" -Value "text"

    $owpKey = "$extKey\OpenWithProgids"
    if (-not (Test-Path $owpKey)) { New-Item -Path $owpKey -Force | Out-Null }
    Set-ItemProperty -Path $owpKey -Name $ProgId -Value ""

    # SystemFileAssociations 右键菜单直接附加 "使用 TyporaMD 打开"
    $sysMenuKey = "HKCU:\Software\Classes\SystemFileAssociations\$ext\shell\TyporaMD"
    Set-RegDefault $sysMenuKey "使用 TyporaMD 打开"
    Set-ItemProperty -Path $sysMenuKey -Name "Icon" -Value "$IconPath,0"
    Set-RegDefault "$sysMenuKey\command" $OpenCmd
}

# 3. 通知 Windows Explorer 刷新文件关联与图标缓存 (SHChangeNotify)
$code = @"
using System;
using System.Runtime.InteropServices;
public static class ShellAssocNotifier {
    [DllImport("shell32.dll")]
    public static extern void SHChangeNotify(uint wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);
    public static void Refresh() {
        SHChangeNotify(0x08000000, 0x0000, IntPtr.Zero, IntPtr.Zero);
    }
}
"@
Add-Type -TypeDefinition $code -ErrorAction SilentlyContinue
[ShellAssocNotifier]::Refresh()

Write-Output "FILE_ASSOC_REGISTERED_OK: $ExePath"
Write-Output "ICON_GENERATED_OK: $IconPath"

if ($OpenDefaultAppsUI) {
    Start-Process "ms-settings:defaultapps?registeredAppUser=TyporaMD"
}
