# Sovereign OS / KTM 統合ランチャー (PowerShell版 - UTF-8完全対応・モード1発切替)
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$Host.UI.RawUI.WindowTitle = "Sovereign OS / KTM 統合ランチャー"

$RootDir = "D:\my_work"
$PythonExe = "$RootDir\.venv\Scripts\python.exe"
$PythonwExe = "$RootDir\.venv\Scripts\pythonw.exe"

function Get-RunningState {
    $procs = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue
    $hasHud = $false
    $hasEdge = $false
    $hasSup = $false
    $hasTrans = $false
    foreach ($p in $procs) {
        $cmd = [string]$p.CommandLine
        if (-not $cmd) { continue }
        if ($cmd -like "*run_webview_hud.py*" -or $cmd -like "*run_overlay.py*") { $hasHud = $true }
        if ($cmd -like "*edge_worker_daemon*" -or $cmd -like "*edge_worker_watchdog*") { $hasEdge = $true }
        if ($cmd -like "*sovereign_supervisor.py*") { $hasSup = $true }
        if ($cmd -like "*live_subtitle_translator*server.py*") { $hasTrans = $true }
    }
    return @{
        Hud = $hasHud
        Edge = $hasEdge
        Supervisor = $hasSup
        Translator = $hasTrans
    }
}

function Stop-HudOnly {
    & cmd.exe /c "`"$RootDir\03_SYSTEMS\stop_overlay.bat`"" | Out-Null
}

function Stop-BackgroundWorkers {
    & cmd.exe /c "`"$RootDir\stop_supervisor.bat`"" | Out-Null
    & cmd.exe /c "`"$RootDir\stop_edge_worker.bat`"" | Out-Null
    # 親の start_all.ps1 や edge_worker_watchdog が残ると自動復活するため親から確実に停止
    Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
        Where-Object {
            $_.CommandLine -like "*start_all.ps1*" -or
            $_.CommandLine -like "*edge_worker_watchdog*" -or
            $_.CommandLine -like "*edge_worker_daemon*" -or
            $_.CommandLine -like "*sovereign_supervisor.py*" -or
            $_.CommandLine -like "*replay_worker.py*" -or
            $_.CommandLine -like "*match_watcher_daemon*"
        } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

function Stop-AllServices {
    Stop-BackgroundWorkers
    Stop-HudOnly
}

function Switch-ToGameMode {
    Write-Host ""
    Write-Host "🎮 ゲーム集中モードへ切り替えています（動画解析を停止 → HUD v3.0 のみ起動）..." -ForegroundColor Cyan
    Stop-BackgroundWorkers
    Start-Sleep -Milliseconds 700
    # HUD v3.0 は最新設定で1つだけ起動し直す（二重起動・古い認証画面を防止）
    Stop-HudOnly
    Start-Sleep -Milliseconds 400
    Start-Process -FilePath $PythonwExe -ArgumentList "`"$RootDir\03_SYSTEMS\v2_CORE\_LOL\overlay\run_webview_hud.py`""
    Write-Host "✅ ゲーム集中モードに切り替えました（F8:表示 / F9:操作 / F10:極細切替）" -ForegroundColor Green
    Start-Sleep -Seconds 2
}

function Switch-ToFullMode {
    Write-Host ""
    Write-Host "🚀 フル稼働モードへ切り替えています（動画解析 ＋ 試合監視 ＋ HUD v3.0 ステルス常駐）..." -ForegroundColor Cyan
    # 既存の残骸・単体HUDがあれば二重起動・ログ競合防止のため一度閉じる
    Stop-BackgroundWorkers
    Stop-HudOnly
    Start-Sleep -Milliseconds 600

    $supScript = "$RootDir\scripts\sovereign_supervisor.py"
    $started = $false
    try {
        $res = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
            CommandLine = "`"$PythonwExe`" `"$supScript`""
            CurrentDirectory = $RootDir
        } -ErrorAction Stop
        if ($res.ReturnValue -eq 0) {
            $started = $true
        }
    } catch {
        # CIM が使えない環境のみ Start-Process へフォールバック
    }

    if (-not $started) {
        Start-Process -FilePath $PythonwExe -ArgumentList "`"$supScript`"" -WorkingDirectory $RootDir
    }

    Start-Sleep -Seconds 2
    $after = Get-RunningState
    if ($after.Supervisor -or $after.Edge) {
        Write-Host "✅ フル稼働モードを起動しました（ピック画面・試合中のみHUD自動表示）" -ForegroundColor Green
    } else {
        Write-Host "❌ 起動を確認できませんでした（logs\supervisor.log を確認してください）" -ForegroundColor Red
    }
    Start-Sleep -Seconds 2
}

while ($true) {
    Clear-Host
    $st = Get-RunningState

    if ($st.Supervisor -or ($st.Edge -and $st.Hud)) {
        $modeLabel = "🔵 フル稼働モード（動画解析 ＋ 監視 ＋ HUD）"
        $modeColor = "Cyan"
    } elseif ($st.Hud -and -not $st.Edge) {
        $modeLabel = "🟢 ゲーム集中モード（HUD v3.0 のみ・最軽量）"
        $modeColor = "Green"
    } elseif ($st.Edge) {
        $modeLabel = "🟡 動画解析のみ稼働中"
        $modeColor = "Yellow"
    } else {
        $modeLabel = "⚪ 停止中"
        $modeColor = "DarkGray"
    }

    $transLabel = if ($st.Translator) { "🟢 稼働中" } else { "⚪ 停止中" }

    Write-Host "============================================================" -ForegroundColor DarkCyan
    Write-Host "  👑 Sovereign OS / KTM 統合ランチャー" -ForegroundColor Yellow
    Write-Host "============================================================" -ForegroundColor DarkCyan
    Write-Host -NoNewline "  現在のモード: "
    Write-Host $modeLabel -ForegroundColor $modeColor
    Write-Host "  音声翻訳ツール: $transLabel"
    Write-Host "------------------------------------------------------------" -ForegroundColor DarkGray
    Write-Host ""
    Write-Host "  【⚡ ワンクリック モード切替】" -ForegroundColor White
    Write-Host "    [1] 🎮 ゲーム集中モードへ切替 (動画解析OFF ＆ HUD v3.0 のみ・最軽量)"
    Write-Host "    [2] 🚀 フル稼働モードへ切替   (動画解析 ＋ 試合監視 ＋ HUDステルス)"
    Write-Host "    [3] 🛑 全システム一括停止"
    Write-Host ""
    Write-Host "  【🎙️ 海外配信 ライブ音声翻訳ツール (Twitch / YouTube)】" -ForegroundColor White
    Write-Host "    [T] ライブ音声翻訳ツールを起動"
    Write-Host "    [R] 音声翻訳サーバーのみ再起動"
    Write-Host ""
    Write-Host "  【🔧 個別操作・メンテ】" -ForegroundColor White
    Write-Host "    [6] HUD v3.0 単体起動 / [7] HUDのみ停止"
    Write-Host "    [M] リプレイ道筋を手動取り込み"
    Write-Host "    [S] デーモン稼働状況・PID・ログ詳細確認"
    Write-Host "    [L] Edge Worker ログを開く"
    Write-Host ""
    Write-Host "    [0] 終了"
    Write-Host "============================================================" -ForegroundColor DarkCyan

    $choice = (Read-Host "番号を入力してください").Trim().ToUpper()

    switch ($choice) {
        "1" { Switch-ToGameMode }
        "2" { Switch-ToFullMode }
        "3" {
            Write-Host "`n🛑 全システムを一括停止しています..." -ForegroundColor Yellow
            Stop-AllServices
            Write-Host "✅ 全デーモンを停止しました。" -ForegroundColor Green
            Start-Sleep -Seconds 2
        }
        "6" {
            Write-Host "`n🎮 HUD v3.0 を単体起動中..." -ForegroundColor Cyan
            Start-Process -FilePath $PythonwExe -ArgumentList "`"$RootDir\03_SYSTEMS\v2_CORE\_LOL\overlay\run_webview_hud.py`""
            Write-Host "✅ HUD v3.0 を起動しました。" -ForegroundColor Green
            Start-Sleep -Seconds 2
        }
        "7" {
            Write-Host "`n🛑 HUDオーバーレイを停止中..." -ForegroundColor Yellow
            Stop-HudOnly
            Write-Host "✅ HUDを停止しました。" -ForegroundColor Green
            Start-Sleep -Seconds 2
        }
        "T" {
            Write-Host "`n🎙️ ライブ音声翻訳ツールを起動中..." -ForegroundColor Cyan
            Start-Process -FilePath "cmd.exe" -ArgumentList "/c `"cd /d $RootDir\03_SYSTEMS\live_subtitle_translator && call 起動する.bat`""
            Start-Sleep -Seconds 2
        }
        "R" {
            Write-Host "`n🔄 音声翻訳サーバーを再起動中..." -ForegroundColor Cyan
            Start-Process -FilePath "cmd.exe" -ArgumentList "/c `"cd /d $RootDir\03_SYSTEMS\live_subtitle_translator && call restart_server.bat`""
            Start-Sleep -Seconds 2
        }
        "M" {
            Clear-Host
            Write-Host "=== 🗺️ KTM リプレイ道筋 自動取り込み ===" -ForegroundColor Cyan
            $matchId = (Read-Host "試合IDを入力（例: JP1_608209265 / 空で戻る）").Trim()
            if ($matchId) {
                $rangeChoice = (Read-Host "撮影範囲 (1:全編 / 2:序盤10分) [既定:1]").Trim()
                $argsList = @("$RootDir\scripts\replay_paths.py", $matchId, "--upload")
                if ($rangeChoice -eq "2") { $argsList += @("--minutes", "10") }
                & $PythonExe @argsList
                Read-Host "`nEnterキーでメニューへ戻ります"
            }
        }
        "S" {
            Clear-Host
            & $PythonExe "$RootDir\scripts\check_daemons.py"
            Read-Host "`nEnterキーでメニューへ戻ります"
        }
        "L" {
            Start-Process -FilePath "notepad.exe" -ArgumentList "`"$RootDir\03_SYSTEMS\logs\edge_worker.log`""
        }
        "0" {
            exit 0
        }
        default {
            Write-Host "`n⚠️ 無効な番号です。" -ForegroundColor Red
            Start-Sleep -Seconds 1
        }
    }
}
