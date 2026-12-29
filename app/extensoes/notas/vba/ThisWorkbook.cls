Attribute VB_Name = "ThisWorkbook"
Attribute VB_Base = "0{00020819-0000-0000-C000-000000000046}"
Attribute VB_GlobalNameSpace = False
Attribute VB_Creatable = False
Attribute VB_PredeclaredId = True
Attribute VB_Exposed = True
Attribute VB_TemplateDerived = False
Attribute VB_Customizable = True
Option Explicit

Private Sub Workbook_Open()
    SIAGE.Aviso False
    SIAGE.AoAtivar ActiveSheet
    ThisWorkbook.Saved = True
End Sub

Private Sub Workbook_BeforeSave(ByVal SaveAsUI As Boolean, Cancel As Boolean)
    SIAGE.Aviso True
End Sub

Private Sub Workbook_AfterSave(ByVal Success As Boolean)
    SIAGE.Aviso False
    ThisWorkbook.Saved = True
End Sub

Private Sub Workbook_SheetActivate(ByVal Sh As Object)
    SIAGE.AoAtivar Sh
End Sub

Private Sub Workbook_SheetFollowHyperlink(ByVal Sh As Object, ByVal Target As Hyperlink)
    SIAGE.AoClicar Sh, Target
End Sub

Private Sub Workbook_SheetChange(ByVal Sh As Object, ByVal Target As Range)
    SIAGE.AoMudar Sh, Target
End Sub
