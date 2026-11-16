@echo off
title LeadFind by Vine B Digital
cd /d "%~dp0"
set NODE_ENV=production
echo Starting LeadFind from %~dp0...
node server.js
pause
