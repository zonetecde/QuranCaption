@echo off
setlocal
rem Match Ninja's UTF-8 build files when MSVC emits localized /showIncludes lines.
chcp 65001 >nul
if errorlevel 1 exit /b 1

for %%I in ("%~dp0..") do set "PROJECT_DIR=%%~fI"
set "QT_DIR=%LOCALAPPDATA%\QuranCaptionDev\Qt\6.10.3\msvc2022_64"
if not exist "%QT_DIR%\lib\cmake\Qt6\Qt6Config.cmake" (
    >&2 echo Qt 6.10.3 MSVC x64 introuvable dans "%QT_DIR%".
    exit /b 1
)

for /f "usebackq delims=" %%I in (`"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 Microsoft.VisualStudio.Component.VC.CMake.Project -property installationPath`) do set "VS_DIR=%%I"
if not defined VS_DIR (
    >&2 echo Visual Studio Build Tools avec MSVC x64 et CMake introuvable.
    exit /b 1
)
call "%VS_DIR%\VC\Auxiliary\Build\vcvars64.bat"
if errorlevel 1 exit /b 1

set "PATH=%QT_DIR%\bin;%PATH%"
set "CMAKE_DIR=%VS_DIR%\Common7\IDE\CommonExtensions\Microsoft\CMake"
set "BUILD_DIR=%PROJECT_DIR%\build\windows-debug"
if /I "%~1"=="--test" set "BUILD_DIR=%PROJECT_DIR%\build\windows-pre-commit"
rem A cache configured with another code page can contain objects with no recorded headers.
set "UTF8_CACHE=%BUILD_DIR%\CMakeFiles\qc-utf8-includes"
set "FRESH="
if exist "%BUILD_DIR%\CMakeCache.txt" if not exist "%UTF8_CACHE%" set "FRESH=--fresh"
"%CMAKE_DIR%\CMake\bin\cmake.exe" %FRESH% -S "%PROJECT_DIR%" -B "%BUILD_DIR%" -G Ninja "-DCMAKE_MAKE_PROGRAM=%CMAKE_DIR%\Ninja\ninja.exe" "-DCMAKE_PREFIX_PATH=%QT_DIR%" -DCMAKE_BUILD_TYPE=Debug -DBUILD_TESTING=ON -DCMAKE_EXPORT_COMPILE_COMMANDS=ON
if errorlevel 1 exit /b 1
if not exist "%UTF8_CACHE%" type nul > "%UTF8_CACHE%"
if /I "%~1"=="--test" goto tests

"%CMAKE_DIR%\CMake\bin\cmake.exe" --build "%BUILD_DIR%" --target qurancaption
exit /b %errorlevel%

:tests
"%CMAKE_DIR%\CMake\bin\cmake.exe" --build "%BUILD_DIR%"
if errorlevel 1 exit /b %errorlevel%

"%CMAKE_DIR%\CMake\bin\ctest.exe" --test-dir "%BUILD_DIR%" --output-on-failure --no-tests=error
exit /b %errorlevel%
