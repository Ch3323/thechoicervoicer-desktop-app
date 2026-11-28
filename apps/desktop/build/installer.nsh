; Match the desktop palette while keeping the NSIS wizard and its native controls.
!addplugindir /x86-unicode "${__FILEDIR__}"
; Use the desktop app's Windows UI font for the wizard and its controls.
SetFont "Segoe UI" 9

!define STUDIO_HEADER_BACKGROUND 090F10
!define STUDIO_SURFACE 111B1C
!define STUDIO_FOREGROUND F3F5EF
!define STUDIO_MUTED 95A7A7
; Control roles exported by StudioInstallerControls.
!define STUDIO_PRIMARY_BUTTON 1
!define STUDIO_SECONDARY_BUTTON 2
!define STUDIO_OPTION 3
!define MUI_BGCOLOR ${STUDIO_SURFACE}
!define MUI_TEXTCOLOR ${STUDIO_FOREGROUND}
!define MUI_INSTFILESPAGE_COLORS "${STUDIO_FOREGROUND} ${STUDIO_SURFACE}"
!define MUI_CUSTOMFUNCTION_GUIINIT StudioThemeWindow

!macro customUnWelcomePage
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW un.StudioThemeWelcomeArtwork
  !insertmacro MUI_UNPAGE_WELCOME
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW un.StudioThemeInstallMode
!macroend

!macro customUninstallPage
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW un.StudioThemeFinish
!macroend

!ifdef BUILD_UNINSTALLER
  !define MUI_CUSTOMFUNCTION_UNGUIINIT un.StudioThemeWindow
!else
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW StudioThemeInstallMode
!endif

!macro customPageAfterChangeDir
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW StudioThemeProgress
!macroend

!macro customFinishPage
  !ifndef HIDE_RUN_AFTER_FINISH
    ; This is the default electron-builder Finish action, with a custom draw hook.
    Function StudioStartApp
      ${If} ${isUpdated}
        StrCpy $1 "--updated"
      ${Else}
        StrCpy $1 ""
      ${EndIf}
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
    FunctionEnd
    !define MUI_FINISHPAGE_RUN
    !define MUI_FINISHPAGE_RUN_FUNCTION StudioStartApp
  !endif
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW StudioThemeFinish
  !insertmacro MUI_PAGE_FINISH
!macroend

!macro StudioThemeWindowFunction PREFIX
Function ${PREFIX}StudioThemeWindow
  SetCtlColors $HWNDPARENT "" ${STUDIO_SURFACE}
  SetCtlColors $mui.Header.Background "" ${STUDIO_HEADER_BACKGROUND}
  SetCtlColors $mui.Header.Text ${STUDIO_FOREGROUND} ${STUDIO_HEADER_BACKGROUND}
  SetCtlColors $mui.Header.SubText ${STUDIO_FOREGROUND} ${STUDIO_HEADER_BACKGROUND}
  Push $0
  GetDlgItem $0 $HWNDPARENT 1036 ; Line below the header
  ShowWindow $0 ${SW_HIDE}
  Pop $0
  StudioInstallerControls::StyleDivider /NOUNLOAD $mui.Line.Standard
  ; The visible NSIS branding label is disabled by default, which embosses the text.
  SendMessage $mui.Branding.Text ${WM_SETTEXT} 0 "STR:"
  EnableWindow $mui.Branding.Background 1
  SetCtlColors $mui.Branding.Background ${STUDIO_MUTED} ${STUDIO_SURFACE}
  StudioInstallerControls::ApplyArtwork /NOUNLOAD $mui.Header.Image "$PLUGINSDIR\modern-header.bmp"
  StudioInstallerControls::SpaceNavigation /NOUNLOAD $mui.Button.Back $mui.Button.Next $mui.Button.Cancel
  StudioInstallerControls::Apply /NOUNLOAD $mui.Button.Next ${STUDIO_PRIMARY_BUTTON}
  StudioInstallerControls::Apply /NOUNLOAD $mui.Button.Back ${STUDIO_SECONDARY_BUTTON}
  StudioInstallerControls::Apply /NOUNLOAD $mui.Button.Cancel ${STUDIO_SECONDARY_BUTTON}
  !if "${PREFIX}" == "un."
    StudioInstallerControls::WatchUninstallProgress /NOUNLOAD $HWNDPARENT
  !endif
  ; DWMWA_USE_IMMERSIVE_DARK_MODE. Older Windows versions keep their system caption.
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 20, *i 1, i 4)'
FunctionEnd
!macroend

!macro StudioThemeInstallModeFunction PREFIX
Function ${PREFIX}StudioThemeInstallMode
  SetCtlColors $MultiUser.InstallModePage "" ${STUDIO_SURFACE}
  SetCtlColors $MultiUser.InstallModePage.Text ${STUDIO_FOREGROUND} ${STUDIO_SURFACE}
  SetCtlColors $RadioButtonLabel1 ${STUDIO_MUTED} ${STUDIO_SURFACE}
  StudioInstallerControls::Apply /NOUNLOAD $MultiUser.InstallModePage.AllUsers ${STUDIO_OPTION}
  StudioInstallerControls::Apply /NOUNLOAD $MultiUser.InstallModePage.CurrentUser ${STUDIO_OPTION}
FunctionEnd
!macroend

!macro customHeader
  !insertmacro StudioThemeWindowFunction ""
  !ifndef INSTALL_MODE_PER_ALL_USERS
    !ifdef BUILD_UNINSTALLER
      !insertmacro StudioThemeInstallModeFunction "un."
    !else
      !insertmacro StudioThemeInstallModeFunction ""
    !endif
  !endif
  !ifdef BUILD_UNINSTALLER
    !insertmacro StudioThemeWindowFunction "un."
    Function un.StudioThemeWelcomeArtwork
      ShowWindow $mui.Line.FullWindow ${SW_HIDE}
      StudioInstallerControls::ApplyArtwork /NOUNLOAD $mui.WelcomePage.Image "$PLUGINSDIR\modern-wizard.bmp"
    FunctionEnd
    Function un.StudioThemeFinish
      ShowWindow $mui.Line.FullWindow ${SW_HIDE}
      StudioInstallerControls::ApplyArtwork /NOUNLOAD $mui.FinishPage.Image "$PLUGINSDIR\modern-wizard.bmp"
    FunctionEnd
  !else
    Function StudioThemeProgress
      StudioInstallerControls::ApplyProgress /NOUNLOAD $mui.InstFilesPage
      ; electron-builder suppresses file-operation detail output during installation.
      SendMessage $mui.InstFilesPage.Text ${WM_SETTEXT} 0 "STR:$(installing)"
    FunctionEnd
    Function StudioThemeFinish
      ShowWindow $mui.Line.FullWindow ${SW_HIDE}
      StudioInstallerControls::ApplyArtwork /NOUNLOAD $mui.FinishPage.Image "$PLUGINSDIR\modern-wizard.bmp"
      !ifndef HIDE_RUN_AFTER_FINISH
        StudioInstallerControls::Apply /NOUNLOAD $mui.FinishPage.Run ${STUDIO_OPTION}
      !endif
    FunctionEnd
  !endif
!macroend
