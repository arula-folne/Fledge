; Fledge Tauri NSIS hooks
; - Silent update: wait until the main exe is writable before files are copied
; - Wipe identity + INSTDIR on real uninstall (not /UPDATE)

; サイレント実行では上書きできないファイルが黙ってスキップされ、終了コード 0 のまま
; 旧版が残る（更新したのにバージョンが上がらない）。本体 exe が解放されるまで待つ。
; 対話インストールでは本体テンプレートの「実行中です」確認に任せる。
!macro NSIS_HOOK_PREINSTALL
  ${If} ${Silent}
  ${AndIf} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
    Push $R8
    Push $R9
    StrCpy $R9 0
    ${Do}
      ClearErrors
      FileOpen $R8 "$INSTDIR\${MAINBINARYNAME}.exe" a
      ${IfNot} ${Errors}
        FileClose $R8
        ${Break}
      ${EndIf}
      IntOp $R9 $R9 + 1
      ${If} $R9 > 60
        ${Break}
      ${EndIf}
      nsis_tauri_utils::KillProcessCurrentUser "${MAINBINARYNAME}.exe"
      Pop $R8
      Sleep 500
    ${Loop}
    Pop $R9
    Pop $R8
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    SetShellVarContext current
    ; Install tree（選択パスの ○○\Fledge と中の data / instances など）
    RMDir /r "$INSTDIR"
    ; Settings + MSA tokens (dirs::config_dir\fledge)
    RMDir /r "$APPDATA\fledge"
    RMDir /r "$APPDATA\Fledge"
    ; Updater staging (must stay outside INSTDIR)
    RMDir /r "$LOCALAPPDATA\fledge-updater"
    ; Tauri identifier / WebView2 profile
    RMDir /r "$APPDATA\net.folne.fledge"
    RMDir /r "$LOCALAPPDATA\net.folne.fledge"
    DeleteRegKey HKCU "Software\Fledge"
  ${EndIf}
!macroend
