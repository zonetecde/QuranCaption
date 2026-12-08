@echo off
setlocal

for %%I in ("%~dp0..") do set "PROJECT_DIR=%%~fI"
set "QT_BIN=%LOCALAPPDATA%\QuranCaptionDev\Qt\6.10.3\msvc2022_64\bin"
set "APP=%PROJECT_DIR%\build\windows-debug\qurancaption.exe"

if not exist "%APP%" (
    >&2 echo Executable introuvable. Utiliser le profil Compiler et deboguer pour le premier lancement.
    exit /b 1
)
if not exist "%QT_BIN%\Qt6Cored.dll" (
    >&2 echo Qt 6.10.3 MSVC x64 introuvable dans "%QT_BIN%".
    exit /b 1
)

set "PATH=%QT_BIN%;%PATH%"
set "QURANCAPTION_QML_DIR=%PROJECT_DIR%\qml"
set "QT_FORCE_STDERR_LOGGING=1"
"%APP%"
set "status=%errorlevel%"
if not "%status%"=="0" >&2 echo Quran Caption a quitte avec le code %status%.
exit /b %status%
