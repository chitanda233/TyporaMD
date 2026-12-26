Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
baseDir = fso.GetParentFolderName(WScript.ScriptFullName)
dDriveExe = "D:\programs\TyporaMD\TyporaMD.exe"
packedExe = baseDir & "\dist\win-unpacked\TyporaMD.exe"
devElectron = baseDir & "\node_modules\electron\dist\electron.exe"

If fso.FileExists(dDriveExe) Then
  shell.Run """" & dDriveExe & """", 1, False
ElseIf fso.FileExists(packedExe) Then
  shell.Run """" & packedExe & """", 1, False
ElseIf fso.FileExists(devElectron) Then
  shell.CurrentDirectory = baseDir
  shell.Run """" & devElectron & """ .", 0, False
Else
  MsgBox "未找到 TyporaMD 运行环境，请先在目录中运行 npm install && npm start", 48, "TyporaMD"
End If
