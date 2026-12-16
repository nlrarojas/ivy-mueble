@echo off
setlocal
set "DOCKER_DESKTOP=%ProgramFiles%\Docker\Docker\resources\bin\docker.exe"
if not exist "%DOCKER_DESKTOP%" (
  >&2 echo Docker Desktop CLI not found at "%DOCKER_DESKTOP%"
  exit /b 1
)
"%DOCKER_DESKTOP%" %*
exit /b %ERRORLEVEL%
