' Starts the local roadmap server without a window. To start it when you sign in to Windows, put a shortcut to this
' file in your Startup folder (Win+R, type shell:startup, Enter). Needs Node.js on the PATH and "npm run build" done.
' Starting it twice is harmless: the second copy sees that the port is taken and exits.
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
' this file is <project>\scripts\windows\start-roadmaps.vbs
shell.CurrentDirectory = fso.GetParentFolderName(fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName)))
shell.Run "node scripts\serve.mjs", 0, False
