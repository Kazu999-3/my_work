' Sovereign OS - Master Supervisor silent launcher (ASCII only for cp932 WSH compatibility)
Option Explicit
Dim WshShell, fso, scriptDir, baseDir, cmd
Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
baseDir = fso.GetParentFolderName(scriptDir)
WshShell.CurrentDirectory = baseDir

cmd = """" & baseDir & "\.venv\Scripts\pythonw.exe"" """ & baseDir & "\scripts\sovereign_supervisor.py"""
WshShell.Run cmd, 0, False
