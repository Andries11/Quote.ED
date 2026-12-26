; Extra steps for the Quote.ED installer (ticket #568). electron-builder adds this file to the installer script (package.json: build.nsis.include).
;
; Why: since #535 the installer is one-click and per-user. electron-builder removes an older install only from the same place as the new one
; (the current user's), so a PC whose OLDER copy was installed "for all users" (Program Files, Public Desktop, registry HKLM) kept that copy,
; and the new per-user copy was installed beside it: two programs, two icons, one of them dead. This takes the old all-users copy over.
;
; What: when the installer starts, if an all-users install of this app is registered, run ITS OWN uninstaller (it removes that copy's files,
; Start menu entry and desktop shortcuts). Windows asks for administrator permission once, because the old copy is in Program Files.
; User data is never touched: the uninstaller is told /KEEP_APP_DATA and --updated (the flags electron-builder itself uses when it replaces
; an older version), and nothing here deletes any other folder. If the removal is declined or fails, the new install carries on anyway.
; Untested on a real Windows PC until it has been run on one that has an older all-users install.
!macro customInit
  ${If} $installMode == "CurrentUser"
    ReadRegStr $R7 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${If} $R7 != ""
      FindFirst $R8 $R9 "$R7\Uninstall*.exe"
      FindClose $R8
      ${If} $R9 != ""
        DetailPrint "Removing the older all-users copy of ${PRODUCT_NAME} in $R7"
        InitPluginsDir
        ClearErrors
        CopyFiles /SILENT "$R7\$R9" "$PLUGINSDIR\old-uninstaller.exe"
        ${IfNot} ${Errors}
          ExecShellWait "runas" "$PLUGINSDIR\old-uninstaller.exe" "/S /KEEP_APP_DATA /allusers --updated _?=$R7" SW_HIDE
          ${If} ${Errors}
            DetailPrint "The older all-users copy could not be removed (permission was declined?). Installing anyway."
          ${Else}
            Delete "$R7\$R9"
            RMDir "$R7"
          ${EndIf}
        ${EndIf}
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend
