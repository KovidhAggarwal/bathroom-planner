@echo off
rem Start or continue detector training in this window (double-click it).
rem It resumes from D:\bp-train\runs\bp_nano_416\last.pth. Keep the window open until it says "training finished".
title BP training - do not close
cd /d "%~dp0..\.."
D:\bp-train\venv\Scripts\python.exe -I tools\train\train.py --model nano --size 416 --epochs 35 --resume >> D:\bp-train\train_stdout.txt 2>&1
