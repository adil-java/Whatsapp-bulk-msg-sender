; Version 1.0.0 was shipped with a broken uninstaller: it stops with "Installer
; integrity check has failed". This installer would run it to remove 1.0.0 and
; then fail too. Forget that uninstaller instead, so this version installs over
; 1.0.0 in the same folder and puts a working uninstaller in its place.
!macro customInit
  ReadRegStr $0 HKCU "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
  ${if} $0 == "1.0.0"
    DeleteRegValue HKCU "${UNINSTALL_REGISTRY_KEY}" "UninstallString"
    DeleteRegValue HKCU "${UNINSTALL_REGISTRY_KEY}" "QuietUninstallString"
    !ifdef UNINSTALL_REGISTRY_KEY_2
      DeleteRegValue HKCU "${UNINSTALL_REGISTRY_KEY_2}" "UninstallString"
      DeleteRegValue HKCU "${UNINSTALL_REGISTRY_KEY_2}" "QuietUninstallString"
    !endif
  ${endif}
!macroend
