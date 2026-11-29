@echo off
title Star Swimming - Mar de Estrelas
cd /d "%~dp0"
echo Iniciando servidor local em http://localhost:8765 ...
start "" "http://localhost:8765"
python server.py
