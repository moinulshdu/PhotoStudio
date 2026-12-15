@echo off
rem Photo Studio launcher for Windows - double-click to start.
cd /d "%~dp0"
where pyw >nul 2>nul && (start "" pyw -3 "%~dp0photo_studio.py" & exit /b)
where pythonw >nul 2>nul && (start "" pythonw "%~dp0photo_studio.py" & exit /b)
where py >nul 2>nul && (py -3 "%~dp0photo_studio.py" & exit /b)
where python >nul 2>nul && (python "%~dp0photo_studio.py" & exit /b)
echo.
echo Python 3 is not installed.
echo Please install it from https://www.python.org/downloads/
echo (tick "Add python.exe to PATH" during installation), then double-click this file again.
echo.
pause
