@echo off
chcp 65001 >nul
title SIREKAP - JANGAN DITUTUP SELAMA PENGHITUNGAN
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js belum terpasang di laptop ini.
  echo  Pasang Node.js dari https://nodejs.org lalu jalankan file ini lagi.
  echo.
  pause
  exit /b 1
)
node server.js --open
echo.
echo  Aplikasi berhenti. Tekan tombol apa saja untuk menutup jendela ini.
pause >nul
