; SIAGE Professor - instalador com as telas do tema do aplicativo
; Janela própria (sem moldura cinza do Windows), fundo creme, imagens nítidas em 100/125/150/200% de escala.
; Imagens em build/instalador/*.bmp (geradas a partir de gen.html). Usado via build.nsis.include.

ManifestDPIAware true
!define /ifndef UNINSTALL_REGISTRY_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}"

!include nsDialogs.nsh
!include LogicLib.nsh
!include WinMessages.nsh
!include FileFunc.nsh

!define MUI_INSTFILESPAGE_PROGRESSBAR smooth
!ifndef BUILD_UNINSTALLER
  !define MUI_CUSTOMFUNCTION_GUIINIT SgGuiInit
!else
  !define MUI_CUSTOMFUNCTION_UNGUIINIT un.SgGuiInit
!endif
ShowInstDetails nevershow
ShowUninstDetails nevershow

!define SG_IMG "${BUILD_RESOURCES_DIR}\instalador"

Var SgS        ; escala (100, 125, 150, 200)
Var SgW
Var SgH
Var SgDlg

!ifndef BUILD_UNINSTALLER
  Var SgChk
  Var SgChkOn
  Var SgNoLaunch
  Var SgOldVer
  Var SemAtalho
  Var SgAtualizando ; 3.0.2: "1" quando quem abriu o instalador foi o "Atualizar agora" do aplicativo (--updated)
!endif

; ---------- utilidades (geradas para o instalador e para o desinstalador) ----------

; px = valor * escala / 100
!macro SG_PX OUT VAL
  IntOp ${OUT} ${VAL} * $SgS
  IntOp ${OUT} ${OUT} / 100
!macroend

; extrai NAME@escala.bmp para $PLUGINSDIR\NAME.bmp
!macro SG_FILE NAME
  ${If} $SgS == 100
    File "/oname=$PLUGINSDIR\${NAME}.bmp" "${SG_IMG}\${NAME}@100.bmp"
  ${ElseIf} $SgS == 125
    File "/oname=$PLUGINSDIR\${NAME}.bmp" "${SG_IMG}\${NAME}@125.bmp"
  ${ElseIf} $SgS == 150
    File "/oname=$PLUGINSDIR\${NAME}.bmp" "${SG_IMG}\${NAME}@150.bmp"
  ${Else}
    File "/oname=$PLUGINSDIR\${NAME}.bmp" "${SG_IMG}\${NAME}@200.bmp"
  ${EndIf}
!macroend

; imagem clicável (ou não) em pixels de 1x; deixa o controle em $0
!macro SG_IMAGE NAME X Y W H
  !insertmacro SG_PX $1 ${X}
  !insertmacro SG_PX $2 ${Y}
  !insertmacro SG_PX $3 ${W}
  !insertmacro SG_PX $4 ${H}
  ${NSD_CreateBitmap} $1 $2 $3 $4 ""
  Pop $0
  ${NSD_SetImage} $0 "$PLUGINSDIR\${NAME}.bmp" $5
!macroend

!macro SG_GUIINIT_BODY
  InitPluginsDir
  ; escala da tela
  System::Call 'user32::GetDC(p 0)p.r0'
  System::Call 'gdi32::GetDeviceCaps(p r0, i 88)i.r1'
  System::Call 'user32::ReleaseDC(p 0, p r0)'
  ${If} $1 < 109
    StrCpy $SgS 100
  ${ElseIf} $1 < 133
    StrCpy $SgS 125
  ${ElseIf} $1 < 168
    StrCpy $SgS 150
  ${Else}
    StrCpy $SgS 200
  ${EndIf}
  !insertmacro SG_PX $SgW 600
  !insertmacro SG_PX $SgH 420

  ; janela sem barra de título, com borda fina, sombra e cantos arredondados (Windows 11)
  System::Call 'user32::GetWindowLong(p $HWNDPARENT, i -16)i.r0'
  IntOp $0 $0 & 0xFF30FFFF    ; tira WS_CAPTION, WS_THICKFRAME, WS_SYSMENU... (mantém o resto)
  IntOp $0 $0 | 0x00800000    ; WS_BORDER
  System::Call 'user32::SetWindowLong(p $HWNDPARENT, i -16, i r0)'
  System::Call 'user32::GetClassLong(p $HWNDPARENT, i -26)i.r0'
  IntOp $0 $0 | 0x00020000    ; CS_DROPSHADOW
  System::Call 'user32::SetClassLong(p $HWNDPARENT, i -26, i r0)'
  System::Call '*(i 2)p.r1'
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 33, p r1, i 4)'
  System::Free $1

  ; tamanho e centro da tela (área útil)
  System::Call '*(i,i,i,i)p.r1'
  System::Call 'user32::SystemParametersInfo(i 0x30, i 0, p r1, i 0)'
  System::Call '*$1(i.r2,i.r3,i.r4,i.r5)'
  System::Free $1
  IntOp $6 $SgW + 2
  IntOp $7 $SgH + 2
  IntOp $8 $4 - $2
  IntOp $8 $8 - $6
  IntOp $8 $8 / 2
  IntOp $8 $8 + $2
  IntOp $9 $5 - $3
  IntOp $9 $9 - $7
  IntOp $9 $9 / 2
  IntOp $9 $9 + $3
  System::Call 'user32::SetWindowPos(p $HWNDPARENT, p 0, i r8, i r9, i r6, i r7, i 0x24)'

  ; esconde tudo o que é do Windows (botões, cabeçalho, linhas, marca do NSIS)
  !insertmacro SG_HIDE 1
  !insertmacro SG_HIDE 2
  !insertmacro SG_HIDE 3
  !insertmacro SG_HIDE 1028
  !insertmacro SG_HIDE 1256
  !insertmacro SG_HIDE 1034
  !insertmacro SG_HIDE 1035
  !insertmacro SG_HIDE 1036
  !insertmacro SG_HIDE 1037
  !insertmacro SG_HIDE 1038
  !insertmacro SG_HIDE 1039
  !insertmacro SG_HIDE 1045
  !insertmacro SG_HIDE 1046
  ; a área das páginas passa a ocupar a janela inteira
  GetDlgItem $0 $HWNDPARENT 1018
  System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i 0, i $SgW, i $SgH, i 0x14)'
  SetCtlColors $HWNDPARENT "" FAF9F6
!macroend

!macro SG_HIDE ID
  GetDlgItem $0 $HWNDPARENT ${ID}
  ShowWindow $0 ${SW_HIDE}
!macroend

; página nova ocupando a janela toda
!macro SG_PAGE_START
  !insertmacro SG_HIDE 1
  !insertmacro SG_HIDE 2
  !insertmacro SG_HIDE 3
  nsDialogs::Create 1018
  Pop $SgDlg
  SetCtlColors $SgDlg "" FAF9F6
!macroend

; botão ✕ no canto
!macro SG_CLOSE_BUTTON FN
  !insertmacro SG_IMAGE x 564 12 24 24
  ${NSD_OnClick} $0 ${FN}
!macroend

; estiliza a página de progresso (instalando / removendo)
!macro SG_STYLE_PROGRESS BG
  FindWindow $R0 "#32770" "" $HWNDPARENT
  System::Call 'user32::SetWindowPos(p R0, p 0, i 0, i 0, i $SgW, i $SgH, i 0x14)'
  SetCtlColors $R0 "" FAF9F6
  GetDlgItem $0 $R0 1016
  ShowWindow $0 ${SW_HIDE}
  GetDlgItem $0 $R0 1027
  ShowWindow $0 ${SW_HIDE}
  GetDlgItem $0 $R0 1006
  ShowWindow $0 ${SW_HIDE}
  ; barra fina grafite sobre trilho bege
  GetDlgItem $R1 $R0 1004
  System::Call 'uxtheme::SetWindowTheme(p R1, w " ", w " ")'
  System::Call 'user32::GetWindowLong(p R1, i -20)i.r0'
  IntOp $0 $0 & 0xFFFDFDFF
  System::Call 'user32::SetWindowLong(p R1, i -20, i r0)'
  System::Call 'user32::GetWindowLong(p R1, i -16)i.r0'
  IntOp $0 $0 & 0xFF7FFFFF
  System::Call 'user32::SetWindowLong(p R1, i -16, i r0)'
  SendMessage $R1 0x409 0 0x0028231F
  SendMessage $R1 0x2001 0 0x00D9E2E6
  !insertmacro SG_PX $1 130
  !insertmacro SG_PX $2 244
  !insertmacro SG_PX $3 340
  !insertmacro SG_PX $4 4
  System::Call 'user32::SetWindowPos(p R1, p 0, i r1, i r2, i r3, i r4, i 0x34)'
  ; fundo com logo e textos
  System::Call 'user32::CreateWindowEx(i 0, t "STATIC", t "", i 0x5400000E, i 0, i 0, i $SgW, i $SgH, p R0, p 0, p 0, p 0)p.r6'
  System::Call 'user32::LoadImage(p 0, t "$PLUGINSDIR\${BG}.bmp", i 0, i 0, i 0, i 0x10)p.r7'
  SendMessage $6 0x172 0 $7
  System::Call 'user32::SetWindowPos(p r6, p 1, i 0, i 0, i 0, i 0, i 0x13)'
!macroend

; ======================================================================
!ifndef BUILD_UNINSTALLER
; ============================ INSTALADOR ===============================

Function SgGuiInit
  ; 3.0.2: atualização pelo aplicativo = só a tela "Atualizando" com a barra, sem cliques, e o aplicativo abre no fim
  StrCpy $SgAtualizando "0"
  ${GetParameters} $R9
  ClearErrors
  ${GetOptions} $R9 "--updated" $R8
  ${IfNot} ${Errors}
    StrCpy $SgAtualizando "1"
  ${EndIf}
  !insertmacro SG_GUIINIT_BODY
  !insertmacro SG_FILE x
  !insertmacro SG_FILE bg-boas-vindas
  !insertmacro SG_FILE bg-atualizar
  !insertmacro SG_FILE bg-instalando
  !insertmacro SG_FILE bg-atualizando
  !insertmacro SG_FILE bg-concluido
  !insertmacro SG_FILE btn-instalar
  !insertmacro SG_FILE btn-atualizar
  !insertmacro SG_FILE btn-concluir
  !insertmacro SG_FILE chk-atalho-on
  !insertmacro SG_FILE chk-atalho-off
  !insertmacro SG_FILE chk-abrir-on
  !insertmacro SG_FILE chk-abrir-off
FunctionEnd

; Instala só para o professor (sem a pergunta "para todos os usuários")
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; Se o aplicativo estiver aberto, fecha sem perguntar (a tela de atualização já avisa)
!macro customCheckAppRunning
  !insertmacro FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
  ${If} $R0 == 0
    nsExec::Exec `"$SYSDIR\cmd.exe" /c taskkill /im "${APP_EXECUTABLE_FILENAME}" /fi "USERNAME eq %USERNAME%"`
    Sleep 1500
    !insertmacro FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
    ${If} $R0 == 0
      nsExec::Exec `"$SYSDIR\cmd.exe" /c taskkill /f /im "${APP_EXECUTABLE_FILENAME}" /fi "USERNAME eq %USERNAME%"`
      Sleep 1000
    ${EndIf}
  ${EndIf}
!macroend

; ---------- Tela 1: boas-vindas (ou "Nova versão disponível") ----------
!macro customWelcomePage
  Page custom SgWelcome SgWelcomeLeave
!macroend

Function SgWelcome
  ReadRegStr $SgOldVer HKCU "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
  StrCpy $SemAtalho "0"
  StrCpy $SgChkOn "1"
  ${If} $SgAtualizando == "1"
    Abort ; pula direto para "Atualizando"
  ${EndIf}
  !insertmacro SG_PAGE_START
  !insertmacro SG_CLOSE_BUTTON SgCancel
  ${If} $SgOldVer == ""
    !insertmacro SG_IMAGE btn-instalar 452 364 120 40
    ${NSD_OnClick} $0 SgNext
    !insertmacro SG_IMAGE chk-atalho-on 28 373 300 22
    StrCpy $SgChk $0
    ${NSD_OnClick} $0 SgToggleAtalho
    !insertmacro SG_IMAGE bg-boas-vindas 0 0 600 420
  ${Else}
    !insertmacro SG_IMAGE btn-atualizar 448 364 124 40
    ${NSD_OnClick} $0 SgNext
    ; "Versão instalada X → nova Y" dentro da pílula
    !insertmacro SG_PX $1 166
    !insertmacro SG_PX $2 256
    !insertmacro SG_PX $3 268
    !insertmacro SG_PX $4 18
    ${If} $SgOldVer == "${VERSION}"
      ${NSD_CreateLabel} $1 $2 $3 $4 "Versão ${VERSION} já instalada"
    ${Else}
      ${NSD_CreateLabel} $1 $2 $3 $4 "Versão instalada $SgOldVer   →   nova ${VERSION}"
    ${EndIf}
    Pop $0
    SetCtlColors $0 3D3A34 FFFFFF
    System::Call 'user32::GetWindowLong(p r0, i -16)i.r1'
    IntOp $1 $1 | 1   ; SS_CENTER
    System::Call 'user32::SetWindowLong(p r0, i -16, i r1)'
    !insertmacro SG_PX $1 13
    IntOp $1 0 - $1
    System::Call 'gdi32::CreateFont(i r1, i 0, i 0, i 0, i 400, i 0, i 0, i 0, i 1, i 0, i 0, i 5, i 0, t "Segoe UI")p.r2'
    SendMessage $0 ${WM_SETFONT} $2 1
    !insertmacro SG_IMAGE bg-atualizar 0 0 600 420
  ${EndIf}
  nsDialogs::Show
FunctionEnd

Function SgWelcomeLeave
  ${If} $SgChkOn == "0"
    StrCpy $SemAtalho "1"
  ${EndIf}
FunctionEnd

Function SgToggleAtalho
  ${If} $SgChkOn == "1"
    StrCpy $SgChkOn "0"
    ${NSD_SetImage} $SgChk "$PLUGINSDIR\chk-atalho-off.bmp" $0
  ${Else}
    StrCpy $SgChkOn "1"
    ${NSD_SetImage} $SgChk "$PLUGINSDIR\chk-atalho-on.bmp" $0
  ${EndIf}
FunctionEnd

Function SgNext
  SendMessage $HWNDPARENT ${WM_COMMAND} 1 0
FunctionEnd

Function SgCancel
  SendMessage $HWNDPARENT ${WM_COMMAND} 2 0
FunctionEnd

; ---------- Tela 2: instalando ----------
!macro customPageAfterChangeDir
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW SgInstShow
!macroend

Function SgInstShow
  !insertmacro SG_HIDE 3
  ${If} $SgAtualizando == "1"
    !insertmacro SG_STYLE_PROGRESS bg-atualizando
  ${Else}
    !insertmacro SG_STYLE_PROGRESS bg-instalando
  ${EndIf}
FunctionEnd

; Respeita a escolha do atalho (electron-builder cria o atalho por padrão)
!macro customInstall
  SetAutoClose true ; vai direto para a tela "Tudo pronto"
  ${If} $SemAtalho == "1"
    Delete "$DESKTOP\${SHORTCUT_NAME}.lnk"
  ${EndIf}
!macroend

; ---------- Tela 3: tudo pronto ----------
!macro customFinishPage
  Page custom SgFinish SgFinishLeave
!macroend

Function SgFinish
  StrCpy $SgChkOn "1"
  StrCpy $SgNoLaunch "0"
  ${If} $SgAtualizando == "1"
    Exec `"$INSTDIR\${PRODUCT_FILENAME}.exe"` ; abre o aplicativo atualizado e fecha o instalador
    Abort
  ${EndIf}
  !insertmacro SG_PAGE_START
  !insertmacro SG_CLOSE_BUTTON SgFinishClose
  !insertmacro SG_IMAGE btn-concluir 452 364 120 40
  ${NSD_OnClick} $0 SgNext
  !insertmacro SG_IMAGE chk-abrir-on 28 373 300 22
  StrCpy $SgChk $0
  ${NSD_OnClick} $0 SgToggleAbrir
  !insertmacro SG_IMAGE bg-concluido 0 0 600 420
  nsDialogs::Show
FunctionEnd

Function SgToggleAbrir
  ${If} $SgChkOn == "1"
    StrCpy $SgChkOn "0"
    ${NSD_SetImage} $SgChk "$PLUGINSDIR\chk-abrir-off.bmp" $0
  ${Else}
    StrCpy $SgChkOn "1"
    ${NSD_SetImage} $SgChk "$PLUGINSDIR\chk-abrir-on.bmp" $0
  ${EndIf}
FunctionEnd

Function SgFinishClose
  StrCpy $SgNoLaunch "1"
  SendMessage $HWNDPARENT ${WM_COMMAND} 1 0
FunctionEnd

Function SgFinishLeave
  ${If} $SgChkOn == "1"
  ${AndIf} $SgNoLaunch == "0"
    Exec `"$INSTDIR\${PRODUCT_FILENAME}.exe"`
  ${EndIf}
FunctionEnd

!else
; =========================== DESINSTALADOR =============================

Function un.SgGuiInit
  !insertmacro SG_GUIINIT_BODY
  !insertmacro SG_FILE x
  !insertmacro SG_FILE bg-remover
  !insertmacro SG_FILE bg-removendo
  !insertmacro SG_FILE bg-removido
  !insertmacro SG_FILE btn-remover
  !insertmacro SG_FILE btn-manter
  !insertmacro SG_FILE btn-fechar
FunctionEnd

;; As telas de remoção, de progresso e de "removido" vêm todas aqui, em sequência.
; (A página de "modo de instalação" do electron-builder, que fica entre a boas-vindas e o progresso,
;  consumiria o MUI_PAGE_CUSTOMFUNCTION_SHOW; por isso o progresso próprio é inserido aqui e as páginas
;  padrão que vêm depois nunca são alcançadas: o botão Fechar encerra o desinstalador.)
!macro customUnWelcomePage
  UninstPage custom un.SgRemove
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW un.SgUnInstShow
  !insertmacro MUI_UNPAGE_INSTFILES
  UninstPage custom un.SgRemoved un.SgRemovedLeave
!macroend

Function un.SgRemove
  !insertmacro SG_PAGE_START
  !insertmacro SG_CLOSE_BUTTON un.SgCancel
  !insertmacro SG_IMAGE btn-remover 460 364 112 40
  ${NSD_OnClick} $0 un.SgNext
  !insertmacro SG_IMAGE btn-manter 350 364 100 40
  ${NSD_OnClick} $0 un.SgCancel
  !insertmacro SG_IMAGE bg-remover 0 0 600 420
  nsDialogs::Show
FunctionEnd

!macro customUnInstall
  SetAutoClose true ; vai direto para a tela "Aplicativo removido"
!macroend

Function un.SgUnInstShow
  !insertmacro SG_HIDE 3
  !insertmacro SG_STYLE_PROGRESS bg-removendo
FunctionEnd

Function un.SgRemoved
  !insertmacro SG_PAGE_START
  !insertmacro SG_CLOSE_BUTTON un.SgNext
  !insertmacro SG_IMAGE btn-fechar 468 364 104 40
  ${NSD_OnClick} $0 un.SgNext
  !insertmacro SG_IMAGE bg-removido 0 0 600 420
  nsDialogs::Show
FunctionEnd


; sai aqui (as páginas padrão que vêm depois nunca aparecem)
Function un.SgRemovedLeave
  Quit
FunctionEnd

Function un.SgNext
  SendMessage $HWNDPARENT ${WM_COMMAND} 1 0
FunctionEnd

Function un.SgCancel
  SendMessage $HWNDPARENT ${WM_COMMAND} 2 0
FunctionEnd

!endif
