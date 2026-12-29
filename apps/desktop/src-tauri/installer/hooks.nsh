; 扉页（Feiye）Windows NSIS 安装器 hooks（R3-8，2026-12-22，Rust Host/Platform）
;
; 由 `tauri.conf.json` 的 `bundle.windows.nsis.installerHooks = "installer/hooks.nsh"` 引入
; （tauri-cli `build.rs` 先把 cwd 切到 `src-tauri`，bundler 再 canonicalize 该相对路径 → 即本文件）。
; 模板在定义 MANUFACTURER/PRODUCTNAME 之前 `!include` 本文件，所以这里只放 `!define` 与 `!macro`，
; 宏在安装段/卸载段的插入点展开（可用 `$INSTDIR`/`${UNINSTKEY}`/`${VERSION}` 等模板定义）。
;
; 对齐旧仓 `scripts/win-install/HEHYMD-setup.nsi`（1.12.2）的文件关联补全：
; - Tauri 2.11.1 的 `FileAssociation.nsh` `APP_ASSOCIATE` 只写 `.md` 默认值（备份旧值到
;   `.md\HEHYMD.md_backup`）+ ProgID `HEHYMD.md` 的 Description/DefaultIcon/shell/open/command；
;   **不写** Applications\Feiye.exe（打开方式显示名）、OpenWithProgids、Content Type 备份/还原、
;   MuiCache 清理、SHChangeNotify，且无条件把 `.md` 默认改成自己（旧口径：只在没人占或本来就是
;   我们时才写默认）。
; - 本 hooks 在 POSTINSTALL（自动关联之后）补：还原被抢的默认值（旧值非空且非本 ProgID → 写回旧值）、
;   OpenWithProgids、Applications\Feiye.exe（FriendlyAppName 扉页）、MuiCache 清理、Content Type
;   `text/markdown`（备份旧值到 `.md\HEHYMD.ContentTypePrev*`，卸载还原）、`Software\HEHYMD`
;   （InstallDir/Version）、`QuietUninstallString`、旧名 HEHYMD 入口清理、SHChangeNotify。
; - 在 POSTUNINSTALL（Tauri APP_UNASSOCIATE 已还原默认值并删 ProgID 键之后）补：空默认值删值、
;   备份值清理、Content Type 还原、OpenWithProgids 摘自己那条、Applications\Feiye.exe 整键删、
;   `Software\HEHYMD` 整键删、SHChangeNotify。
;
; 口径：per-user（installMode=currentUser）只写 HKCU；不写系统级注册表；不注册开机自启。
; 未覆盖（见 README §9 差距表）：默认安装目录/卸载器文件名/Uninstall 键名/开始菜单卸载快捷方式/
; 卸载「删除应用数据」勾选框 —— 需自定义 NSIS 模板（`bundle.windows.nsis.template`）或后续票。
; 本文件在 Pod 无法用 makensis 编译；第 7 次 run 的 Windows 出包构建验证（失败即红，不伪造）。

!define R38_PROG_ID "HEHYMD.md"
!define R38_ASSOC_EXT ".md"
!define R38_APP_NAME "扉页"
!define R38_APP_EXE "Feiye.exe"
!define R38_LEGACY_APP_NAME "HEHYMD"
!define R38_LEGACY_APP_EXE "HEHYMD.exe"
!define R38_LEGACY_UNINST_EXE "uninstall-HEHYMD.exe"
!define R38_APP_KEY "Software\HEHYMD"
!define R38_CLASSES_KEY "Software\Classes"
; 旧 M1-207 Content Type 备份哨兵（非空字面，见旧 NSIS 注释）
!define R38_CT_NONE "!md-none"
!define R38_CT_PREV "HEHYMD.ContentTypePrev"
!define R38_CT_PREV_SET "HEHYMD.ContentTypePrevSet"
; SHCNE_ASSOCCHANGED = 0x08000000 = 134217728（十进制，System::Call 的 i 参数最稳）
!define R38_SHCNE_ASSOCCHANGED 134217728

!macro NSIS_HOOK_POSTINSTALL
  ; 1) 不抢默认程序：自动关联已把 `.md` 默认写成本应用、旧值备份在 `HEHYMD.md_backup`；
  ;    旧值非空且不是本 ProgID → 还原旧默认（卸载时 APP_UNASSOCIATE 会把备份写回）。
  ReadRegStr $R0 HKCU "${R38_CLASSES_KEY}\${R38_ASSOC_EXT}" "${R38_PROG_ID}_backup"
  StrCmp $R0 "" r38_keep_default
  StrCmp $R0 "${R38_PROG_ID}" r38_keep_default
    WriteRegStr HKCU "${R38_CLASSES_KEY}\${R38_ASSOC_EXT}" "" "$R0"
  r38_keep_default:

  ; 2) 「打开方式」列表：`.md\OpenWithProgids` 登记本 ProgID（旧 N7 口径）
  WriteRegStr HKCU "${R38_CLASSES_KEY}\${R38_ASSOC_EXT}\OpenWithProgids" "${R38_PROG_ID}" ""

  ; 3) m1-292：「打开方式」显示名走 Applications\<exe>\FriendlyAppName＝扉页（否则退到 PE 的 ASCII Feiye）
  WriteRegStr HKCU "${R38_CLASSES_KEY}\Applications\${R38_APP_EXE}" "FriendlyAppName" "${R38_APP_NAME}"
  WriteRegStr HKCU "${R38_CLASSES_KEY}\Applications\${R38_APP_EXE}" "DefaultIcon" "$INSTDIR\${R38_APP_EXE},0"
  WriteRegStr HKCU "${R38_CLASSES_KEY}\Applications\${R38_APP_EXE}\shell\open\command" "" '"$INSTDIR\${R38_APP_EXE}" "%1"'
  WriteRegStr HKCU "${R38_CLASSES_KEY}\Applications\${R38_APP_EXE}\SupportedTypes" "${R38_ASSOC_EXT}" ""

  ; 4) MuiCache 清理（旧名与新名路径都清；升级时让外壳重读 FriendlyAppName）
  DeleteRegValue HKCU "${R38_CLASSES_KEY}\Local Settings\Software\Microsoft\Windows\Shell\MuiCache" "$INSTDIR\${R38_APP_EXE}.FriendlyAppName"
  DeleteRegValue HKCU "${R38_CLASSES_KEY}\Local Settings\Software\Microsoft\Windows\Shell\MuiCache" "$INSTDIR\${R38_APP_EXE}.ApplicationCompany"
  DeleteRegValue HKCU "${R38_CLASSES_KEY}\Local Settings\Software\Microsoft\Windows\Shell\MuiCache" "$INSTDIR\${R38_LEGACY_APP_EXE}.FriendlyAppName"
  DeleteRegValue HKCU "${R38_CLASSES_KEY}\Local Settings\Software\Microsoft\Windows\Shell\MuiCache" "$INSTDIR\${R38_LEGACY_APP_EXE}.ApplicationCompany"

  ; 5) M1-207：写 `.md` 的 Content Type 前先备份旧值（只记一次；重装/升级不覆盖备份）
  ReadRegStr $R8 HKCU "${R38_CLASSES_KEY}\${R38_ASSOC_EXT}" "${R38_CT_PREV_SET}"
  StrCmp $R8 "1" r38_ct_done
    ReadRegStr $R9 HKCU "${R38_CLASSES_KEY}\${R38_ASSOC_EXT}" "Content Type"
    StrCmp $R9 "" r38_ct_none
    StrCmp $R9 "text/markdown" r38_ct_none
      Goto r38_ct_store
    r38_ct_none:
      StrCpy $R9 "${R38_CT_NONE}"
    r38_ct_store:
    WriteRegStr HKCU "${R38_CLASSES_KEY}\${R38_ASSOC_EXT}" "${R38_CT_PREV}" "$R9"
    WriteRegStr HKCU "${R38_CLASSES_KEY}\${R38_ASSOC_EXT}" "${R38_CT_PREV_SET}" "1"
  r38_ct_done:
  WriteRegStr HKCU "${R38_CLASSES_KEY}\${R38_ASSOC_EXT}" "Content Type" "text/markdown"

  ; 6) 旧口径键：Software\HEHYMD（InstallDir/Version，升级链读它）+ QuietUninstallString
  WriteRegStr HKCU "${R38_APP_KEY}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${R38_APP_KEY}" "Version" "${VERSION}"
  WriteRegStr HKCU "${UNINSTKEY}" "QuietUninstallString" '"$INSTDIR\uninstall-HEHYMD.exe" /S'

  ; 7) 旧名 HEHYMD（1.9.1 及更早）入口清理（只删确指路径）
  Delete "$DESKTOP\${R38_LEGACY_APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${R38_LEGACY_APP_NAME}\${R38_LEGACY_APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${R38_LEGACY_APP_NAME}\卸载 ${R38_LEGACY_APP_NAME}.lnk"
  RMDir "$SMPROGRAMS\${R38_LEGACY_APP_NAME}"
  Delete "$INSTDIR\${R38_LEGACY_APP_EXE}"
  ; R4-3：新卸载器名＝uninstall-HEHYMD.exe（与旧名同），这里不再删旧卸载器（会删掉刚写的新卸载器）

  ; 8) 快捷方式：桌面入口由模板 Finish 页「$(createDesktop)」勾选（CreateOrUpdateDesktopShortcut，
  ;    静默/被动安装由模板自动建）；**这里不再无条件建桌面入口**——2.0.7 锋哥：安装完成页不勾选
  ;    「桌面创建快捷方式」照样建快捷方式（hooks 第 8 条根因）。开始菜单「卸载 扉页」照旧补齐
  ;    （开始菜单文件夹由 bundle.windows.nsis.startMenuFolder="扉页" 提供，主入口由 Tauri 建）。
  CreateDirectory "$SMPROGRAMS\${R38_APP_NAME}"
  CreateShortCut "$SMPROGRAMS\${R38_APP_NAME}\卸载 ${R38_APP_NAME}.lnk" "$INSTDIR\uninstall-HEHYMD.exe"

  ; 9) 通知外壳立刻重读关联
  System::Call 'shell32::SHChangeNotify(i ${R38_SHCNE_ASSOCCHANGED}, i 0, i 0, i 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ; Tauri 的 APP_UNASSOCIATE 已执行（默认值写回备份值、ProgID 键已删）；下面补旧口径清账。
  ; 1) 空/本 ProgID 的默认值删值（旧口径：本来没有默认就不留空值）；备份值清理
  ReadRegStr $R0 HKCU "${R38_CLASSES_KEY}\${R38_ASSOC_EXT}" "${R38_PROG_ID}_backup"
  StrCmp $R0 "" r38_un_maybe_del
  StrCmp $R0 "${R38_PROG_ID}" r38_un_maybe_del
    Goto r38_un_default_cleanup
  r38_un_maybe_del:
    ReadRegStr $R9 HKCU "${R38_CLASSES_KEY}\${R38_ASSOC_EXT}" ""
    StrCmp $R9 "" r38_un_del_default
    StrCmp $R9 "${R38_PROG_ID}" r38_un_del_default
      Goto r38_un_default_cleanup
    r38_un_del_default:
      DeleteRegValue HKCU "${R38_CLASSES_KEY}\${R38_ASSOC_EXT}" ""
  r38_un_default_cleanup:
  DeleteRegValue HKCU "${R38_CLASSES_KEY}\${R38_ASSOC_EXT}" "${R38_PROG_ID}_backup"

  ; 2) Content Type 还原（只在我们写的 text/markdown 时；用户后来手改成别家值不动）
  ReadRegStr $R9 HKCU "${R38_CLASSES_KEY}\${R38_ASSOC_EXT}" "Content Type"
  StrCmp $R9 "text/markdown" 0 r38_un_ct_done
    ReadRegStr $R8 HKCU "${R38_CLASSES_KEY}\${R38_ASSOC_EXT}" "${R38_CT_PREV_SET}"
    StrCmp $R8 "1" 0 r38_un_ct_delete
      ReadRegStr $R8 HKCU "${R38_CLASSES_KEY}\${R38_ASSOC_EXT}" "${R38_CT_PREV}"
      StrCmp $R8 "${R38_CT_NONE}" r38_un_ct_delete
      StrCmp $R8 "" r38_un_ct_delete
        WriteRegStr HKCU "${R38_CLASSES_KEY}\${R38_ASSOC_EXT}" "Content Type" "$R8"
        Goto r38_un_ct_done
    r38_un_ct_delete:
      DeleteRegValue HKCU "${R38_CLASSES_KEY}\${R38_ASSOC_EXT}" "Content Type"
  r38_un_ct_done:
  DeleteRegValue HKCU "${R38_CLASSES_KEY}\${R38_ASSOC_EXT}" "${R38_CT_PREV}"
  DeleteRegValue HKCU "${R38_CLASSES_KEY}\${R38_ASSOC_EXT}" "${R38_CT_PREV_SET}"

  ; 3) 「打开方式」摘自己那条 + Applications\Feiye.exe 整键删（是我们建的子树）
  DeleteRegValue HKCU "${R38_CLASSES_KEY}\${R38_ASSOC_EXT}\OpenWithProgids" "${R38_PROG_ID}"
  DeleteRegKey HKCU "${R38_CLASSES_KEY}\Applications\${R38_APP_EXE}"

  ; 4) 旧口径键 Software\HEHYMD 整键删（与旧 NSIS 卸载段一致）
  DeleteRegKey HKCU "${R38_APP_KEY}"

  ; 5) 卸载快捷方式（Tauri 清主入口；「卸载 扉页.lnk」由本 hook 建，卸载时清）
  Delete "$SMPROGRAMS\${R38_APP_NAME}\卸载 ${R38_APP_NAME}.lnk"
  RMDir "$SMPROGRAMS\${R38_APP_NAME}"
  ; 5b) R7-1 2.0.7：模板 DELETE 段只删 ${PRODUCTNAME}.lnk（目标匹配）；本 hook 旧口径建的
  ;     「扉页.lnk」与 PRODUCTNAME 同名（扉页）→ 模板会删；这里再兜底删一次桌面入口，防止
  ;     旧版本/自定义残留（仅删确指文件名，不删用户别的快捷方式）。
  Delete "$DESKTOP\${R38_APP_NAME}.lnk"

  ; 6) R4-23（锋哥 R8-3：勾选「删除应用数据」后 %APPDATA%\HEHYMD 还在）：兜底再删一次；
  ;    只在勾选且非升级时（与模板同一判据）；模板里已删过一次，这里重复无害。
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    SetShellVarContext current
    RmDir /r "$APPDATA\HEHYMD"
    RmDir /r "$LOCALAPPDATA\HEHYMD"
    RmDir /r "$APPDATA\${BUNDLEID}"
    RmDir /r "$LOCALAPPDATA\${BUNDLEID}"
  ${EndIf}

  ; 7) 通知外壳重读关联
  System::Call 'shell32::SHChangeNotify(i ${R38_SHCNE_ASSOCCHANGED}, i 0, i 0, i 0)'
!macroend
