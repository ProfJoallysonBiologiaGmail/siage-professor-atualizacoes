Attribute VB_Name = "SIAGE"
Option Explicit

' Mostra na aba da turma so o bimestre escolhido, logo ao lado dos nomes.
' Colunas: 1o bim = C, 2o = N, 3o = Y, 4o = AJ, final = AU..AY, medias = BA..BE

Private Const COL_INI As Long = 3
Private Const COL_MED As Long = 53

Private Function IniBloco(ByVal b As Long) As Long
    IniBloco = COL_INI + (b - 1) * 11
End Function

Private Function FimBloco(ByVal b As Long) As Long
    If b < 5 Then FimBloco = IniBloco(b) + 10 Else FimBloco = IniBloco(5) + 5
End Function

Private Function EhTurma(ByVal Sh As Object) As Boolean
    On Error Resume Next
    EhTurma = (TypeName(Sh) = "Worksheet") And (Sh.Name <> "INICIO") And (CStr(Sh.Range("B7").Value) = "Aluno")
End Function

Public Function BimAtual() As Long
    On Error Resume Next
    BimAtual = Val(Left$(CStr(ThisWorkbook.Worksheets("INICIO").Range("Z1").Value), 1))
    If BimAtual < 1 Or BimAtual > 4 Then BimAtual = 4
End Function

Public Sub Mostrar(ByVal Sh As Worksheet, ByVal b As Long)
    Dim su As Boolean, k As Long
    su = Application.ScreenUpdating
    Application.ScreenUpdating = False
    For k = 1 To 5
        Sh.Range(Sh.Cells(1, IniBloco(k)), Sh.Cells(1, FimBloco(k))).EntireColumn.Hidden = (k <> b)
    Next k
    If Not ActiveSheet Is Nothing Then
        If ActiveSheet.Name = Sh.Name Then
            ActiveWindow.ScrollColumn = COL_INI
            Sh.Cells(8, IniBloco(b) + 1).Select
        End If
    End If
    Application.ScreenUpdating = su
End Sub

Public Function Vista() As Long
    On Error Resume Next
    Vista = Val(CStr(ThisWorkbook.Worksheets("INICIO").Range("Z2").Value))
    If Vista < 1 Or Vista > 5 Then Vista = BimAtual()
End Function

Public Sub Aviso(ByVal mostrar As Boolean)
    On Error Resume Next
    ThisWorkbook.Worksheets("INICIO").Rows(4).Hidden = Not mostrar
End Sub

Public Sub AjustarInicio()
    ' cartoes das disciplinas semestrais ficam apagados pela formatacao condicional (nada a fazer aqui)
End Sub

Private Sub Escolher(ByVal b As Long)
    Application.EnableEvents = False
    ThisWorkbook.Worksheets("INICIO").Range("Z2").Value = b
    If b <= 4 Then ThisWorkbook.Worksheets("INICIO").Range("Z1").Value = b & "º BIMESTRE  " & ChrW(9660)
    Application.EnableEvents = True
    AjustarInicio
End Sub

Public Sub Pintar(ByVal Sh As Object)
    Dim k As Long, s As Object, v As Long
    v = Vista()
    On Error Resume Next
    For k = 1 To 5
        Set s = Nothing
        Set s = Sh.Shapes("Bot" & k)
        If Not s Is Nothing Then
            If k = v Then
                s.Fill.ForeColor.RGB = RGB(194, 65, 12)
                s.Line.ForeColor.RGB = RGB(194, 65, 12)
                s.TextFrame2.TextRange.Font.Fill.ForeColor.RGB = RGB(255, 255, 255)
            Else
                s.Fill.ForeColor.RGB = RGB(255, 255, 255)
                s.Line.ForeColor.RGB = RGB(230, 226, 217)
                s.TextFrame2.TextRange.Font.Fill.ForeColor.RGB = RGB(31, 35, 40)
            End If
        End If
    Next k
End Sub

Private Sub Clique(ByVal b As Long)
    Escolher b
    Pintar ActiveSheet
    If EhTurma(ActiveSheet) Then Mostrar ActiveSheet, b
End Sub

Public Sub BotaoBimestre1()
    Clique 1
End Sub
Public Sub BotaoBimestre2()
    Clique 2
End Sub
Public Sub BotaoBimestre3()
    Clique 3
End Sub
Public Sub BotaoBimestre4()
    Clique 4
End Sub
Public Sub BotaoBimestre5()
    Clique 5
End Sub

Public Sub AoAtivar(ByVal Sh As Object)
    If TypeName(Sh) = "Worksheet" Then Pintar Sh
    If Sh.Name = "INICIO" Then AjustarInicio
    If Not EhTurma(Sh) Then Exit Sub
    Mostrar Sh, Vista()
End Sub

Public Sub AoClicar(ByVal Sh As Object, ByVal Target As Hyperlink)
    Dim c As Long, b As Long
    On Error GoTo Sair
    If Sh.Name = "INICIO" Then
        If Target.Range.Row = 6 And Target.Range.Column >= 3 And Target.Range.Column <= 17 Then
            b = (Target.Range.Column - 3) \ 3 + 1
            Escolher b
            Sh.Range("A1").Select
        End If
        Exit Sub
    End If
    If Not EhTurma(Sh) Then Exit Sub
    If Target.Range.Row <> 7 Then Exit Sub
    c = Target.Range.Column
    If c < COL_MED Or c > COL_MED + 4 Then Exit Sub
    b = c - COL_MED + 1
    Escolher b
    Mostrar Sh, b
Sair:
    Application.EnableEvents = True
End Sub


' Digitar a media do bimestre no painel (colunas BA a BD) preenche as notas do bimestre
Public Sub AoMudar(ByVal Sh As Object, ByVal Target As Range)
    Dim c As Range, b As Long, c0 As Long, r As Long, x As Variant, k As Long, ad As String
    If TypeName(Sh) <> "Worksheet" Then Exit Sub
    If Not EhTurma(Sh) Then Exit Sub
    If Intersect(Target, Sh.Range("BA8:BD1000")) Is Nothing Then Exit Sub
    On Error GoTo fim
    Application.EnableEvents = False
    For Each c In Intersect(Target, Sh.Range("BA8:BD1000")).Cells
        r = c.Row: b = c.Column - COL_MED + 1: c0 = IniBloco(b)
        If Len(CStr(Sh.Cells(r, 2).Value)) > 0 And InStr(CStr(Sh.Cells(5, c0).Value), "não tem") = 0 Then
            x = c.Value
            For k = 1 To 7
                Sh.Cells(r, c0 + k).ClearContents
            Next k
            If Not IsEmpty(x) And IsNumeric(x) Then
                x = Application.WorksheetFunction.Round(CDbl(x), 1)
                If x > 10 Then x = 10
                If x < 0 Then x = 0
                Sh.Cells(r, c0 + 1).Value = x
                Sh.Cells(r, c0 + 3).Value = x
                Sh.Cells(r, c0 + 5).Value = x
            End If
            If IsEmpty(x) Or Not IsNumeric(x) Then
                Dim vi As String, tt As String
                vi = Sh.Cells(r, c0).Address(False, False): tt = Sh.Cells(4, c0 + 3).Address(True, True)
                Sh.Cells(r, c0 + 1).Formula = "=IF(OR(" & vi & "="""",N(" & tt & ")<=0),"""",MIN(10,ROUND(" & vi & "/" & tt & "*10,1)))"
            End If
            ad = Sh.Cells(r, c0 + 8).Address(False, False)
            c.Formula = "=IF(" & ad & "="""",""""," & ad & ")"
        ElseIf Len(CStr(Sh.Cells(r, 2).Value)) > 0 Then
            c.Value = ChrW(8212)
        End If
    Next c
fim:
    Application.EnableEvents = True
End Sub
