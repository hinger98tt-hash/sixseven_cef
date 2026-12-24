@echo off
title SixSeven RP — CEF UI Local HTTP Server (port 8080)
cd /d "%~dp0"
echo Starting local CEF UI server on http://127.0.0.1:8080/index.html ...
echo Press Ctrl+C to stop.
python -m http.server 8080 --bind 127.0.0.1
pause
