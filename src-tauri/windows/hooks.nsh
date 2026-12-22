; Ensure Vesper always creates crisp Desktop and Start Menu shortcuts on install
; (including passive/silent auto-updates) and removes them cleanly on uninstall.

!macro NSIS_HOOK_POSTINSTALL
  SetOutPath "$INSTDIR"
  IfFileExists "$DESKTOP\Vesper.lnk" +2 0
    CreateShortcut "$DESKTOP\Vesper.lnk" "$INSTDIR\${MAINBINARYNAME}.exe" "" "$INSTDIR\${MAINBINARYNAME}.exe" 0
  IfFileExists "$SMPROGRAMS\Vesper.lnk" +2 0
    CreateShortcut "$SMPROGRAMS\Vesper.lnk" "$INSTDIR\${MAINBINARYNAME}.exe" "" "$INSTDIR\${MAINBINARYNAME}.exe" 0
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Delete "$DESKTOP\Vesper.lnk"
  Delete "$SMPROGRAMS\Vesper.lnk"
!macroend
