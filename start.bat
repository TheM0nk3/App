@echo off
rem My Cloud - start script for Windows
cd /d "%~dp0"
where python >nul 2>nul || (echo Python is required: https://www.python.org/downloads/ & pause & exit /b 1)
python -m pip install -r requirements.txt
python run.py
pause
