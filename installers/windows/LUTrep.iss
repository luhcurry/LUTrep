; LUTrep Windows installer (Inno Setup 6). Build: tools\build-windows-installer.ps1
; Unsigned for now: Windows SmartScreen shows "More info > Run anyway" on first run (see docs/install.md).
#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef DistDir
  #define DistDir "..\..\dist"
#endif

[Setup]
AppId={{6E0C3D52-7B1A-4F3C-9C2E-4C55A1E7B0A1}
AppName=LUTrep
AppVersion={#AppVersion}
AppVerName=LUTrep {#AppVersion}
AppPublisher=Arjun (luhcurry)
AppPublisherURL=https://github.com/luhcurry/LUTrep
AppSupportURL=https://github.com/luhcurry/LUTrep/issues
AppUpdatesURL=https://luhcurry.github.io/LUTrep/download.html
DefaultDirName={commonpf}\LUTrep
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible arm64
ArchitecturesInstallIn64BitMode=x64compatible arm64
MinVersion=10.0
OutputDir={#DistDir}
OutputBaseFilename=LUTrep-Setup-Windows
SetupIconFile=lutrep.ico
UninstallDisplayIcon={app}\lutrep.ico
UninstallDisplayName=LUTrep
WizardStyle=modern
WizardImageFile=wizard-large.bmp,wizard-large-2x.bmp
WizardSmallImageFile=wizard-small.bmp,wizard-small-2x.bmp
LicenseFile=..\..\LICENSE
Compression=lzma2
SolidCompression=yes
CloseApplications=no
VersionInfoVersion={#AppVersion}
VersionInfoDescription=LUTrep installer

[Messages]
WelcomeLabel2=This will install the LUTrep colour-matching panel {#AppVersion} for DaVinci Resolve Studio and/or Premiere Pro.%n%nPlease quit DaVinci Resolve and Premiere Pro before continuing.%n%nRunning this installer again lets you add, repair or remove a panel.

[Types]
Name: "custom"; Description: "Choose apps"; Flags: iscustom

[Components]
Name: "resolve"; Description: "DaVinci Resolve Studio panel (Workspace > Workflow Integrations)"; Check: ResolveInstalled
Name: "premiere"; Description: "Premiere Pro 25.6+ panel (Window > UXP Plugins)"; Check: PremiereInstalled

[Files]
Source: "lutrep.ico"; DestDir: "{app}"
Source: "{#DistDir}\LUTrep-Resolve\plugin\*"; DestDir: "{commonappdata}\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins\com.lutrep.resolve"; Components: resolve; Flags: recursesubdirs createallsubdirs ignoreversion
Source: "{#DistDir}\LUTrep-Premiere-{#AppVersion}.ccx"; DestDir: "{app}"; DestName: "LUTrep-Premiere.ccx"; Components: premiere; Flags: ignoreversion

[Dirs]
Name: "{commonappdata}\Blackmagic Design\DaVinci Resolve\Support\LUT\LUTrep"; Components: resolve; Permissions: users-modify; Flags: uninsneveruninstall

[InstallDelete]
Type: filesandordirs; Name: "{commonappdata}\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins\com.lutrep.resolve"

[Run]
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command ""Start-Sleep 4; Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile('{srcexe}','OnlyErrorDialogs','SendToRecycleBin')"""; Description: "Move this installer to the Recycle Bin"; Flags: postinstall runhidden nowait runasoriginaluser
Filename: "https://luhcurry.github.io/LUTrep/download.html#getting-started"; Description: "Show how to open LUTrep in my editor"; Flags: postinstall shellexec nowait unchecked

[UninstallDelete]
Type: filesandordirs; Name: "{commonappdata}\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins\com.lutrep.resolve"

[UninstallRun]
Filename: "{commonpf}\Common Files\Adobe\Adobe Desktop Common\RemoteComponents\UPI\UnifiedPluginInstallerAgent\UnifiedPluginInstallerAgent.exe"; Parameters: "/remove LUTrep"; Flags: runhidden waituntilterminated skipifdoesntexist; RunOnceId: "RemovePremierePanel"

[Code]
const
  UPIA = '{commonpf}\Common Files\Adobe\Adobe Desktop Common\RemoteComponents\UPI\UnifiedPluginInstallerAgent\UnifiedPluginInstallerAgent.exe';

function ResolveExe: String;
begin
  Result := ExpandConstant('{commonpf}\Blackmagic Design\DaVinci Resolve\Resolve.exe');
end;

function ResolveInstalled: Boolean;
begin
  Result := FileExists(ResolveExe);
end;

function PremiereExe: String;
var Y: Integer; P: String;
begin
  Result := '';
  for Y := 2030 downto 2025 do begin
    P := ExpandConstant('{commonpf}\Adobe\Adobe Premiere Pro ') + IntToStr(Y) + '\Adobe Premiere Pro.exe';
    if FileExists(P) then begin Result := P; Exit; end;
  end;
end;

function PremiereInstalled: Boolean;
begin
  Result := PremiereExe <> '';
end;

function PremiereNewEnough: Boolean;
var MS, LS: Cardinal;
begin
  Result := True; { unknown version: let the user decide }
  if not PremiereInstalled then Exit;
  if GetVersionNumbers(PremiereExe, MS, LS) then
    Result := (MS shr 16 > 25) or ((MS shr 16 = 25) and ((MS and $FFFF) >= 6));
end;

function ResolveIsStudio: Boolean;
begin
  { Resolve Studio ships a separate licence helper; the free version doesn't. Best-effort only. }
  Result := FileExists(ExpandConstant('{commonpf}\Blackmagic Design\DaVinci Resolve\DaVinci Remote Monitoring.exe'))
            or RegKeyExists(HKLM, 'SOFTWARE\Blackmagic Design\DaVinci Resolve Studio');
end;

function ProcessRunning(const Name: String): Boolean;
var WMI, Svc, Res: Variant;
begin
  Result := False;
  try
    WMI := CreateOleObject('WbemScripting.SWbemLocator');
    Svc := WMI.ConnectServer('.', 'root\CIMV2');
    Res := Svc.ExecQuery('SELECT ProcessId FROM Win32_Process WHERE Name = ''' + Name + '''');
    Result := Res.Count > 0;
  except
  end;
end;

function InitializeSetup: Boolean;
begin
  Result := True;
  if not ResolveInstalled and not PremiereInstalled then begin
    SuppressibleMsgBox('LUTrep couldn''t find DaVinci Resolve or Premiere Pro on this PC.' + #13#10#13#10 +
      'The panels need DaVinci Resolve Studio or Premiere Pro 25.6+. Install one of them, then run this installer again.' + #13#10#13#10 +
      'You can use the free web version any time at luhcurry.github.io/LUTrep.', mbInformation, MB_OK, IDOK);
    Result := False;
  end;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var Running: String;
begin
  Result := True;
  if CurPageID = wpSelectComponents then begin
    if WizardIsComponentSelected('resolve') and not ResolveIsStudio then
      if SuppressibleMsgBox('This looks like the free version of DaVinci Resolve. Panels only load in DaVinci Resolve Studio.' + #13#10#13#10 +
        'Install the Resolve panel anyway?', mbConfirmation, MB_YESNO, IDYES) = IDNO then begin Result := False; Exit; end;
    if WizardIsComponentSelected('premiere') and not PremiereNewEnough then
      if SuppressibleMsgBox('Your Premiere Pro looks older than 25.6, which LUTrep needs. Update Premiere in the Creative Cloud app first.' + #13#10#13#10 +
        'Install the Premiere panel anyway?', mbConfirmation, MB_YESNO, IDYES) = IDNO then begin Result := False; Exit; end;
  end;
  if (CurPageID = wpReady) and not WizardSilent then begin
    repeat
      Running := '';
      if WizardIsComponentSelected('resolve') and ProcessRunning('Resolve.exe') then Running := Running + #13#10 + '  • DaVinci Resolve';
      if WizardIsComponentSelected('premiere') and ProcessRunning('Adobe Premiere Pro.exe') then Running := Running + #13#10 + '  • Premiere Pro';
      if Running = '' then Exit;
    until MsgBox('Please save your work and quit:' + Running + #13#10#13#10 + 'Click Retry when they''re closed, or Cancel to go back.',
                 mbError, MB_RETRYCANCEL) = IDCANCEL;
    Result := False;
  end;
end;

procedure CopyWorkflowNode;
var Dev, Dest: String; FR: TFindRec;
begin
  Dev := ExpandConstant('{commonappdata}\Blackmagic Design\DaVinci Resolve\Support\Developer\Workflow Integrations\Examples\SamplePlugin\WorkflowIntegration.node');
  Dest := ExpandConstant('{commonappdata}\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins\com.lutrep.resolve\WorkflowIntegration.node');
  if not FileExists(Dev) then begin
    Dev := '';
    if FindFirst(ExpandConstant('{commonappdata}\Blackmagic Design\DaVinci Resolve\Support\Developer\Workflow Integrations\Examples\*'), FR) then
    try
      repeat
        if (FR.Attributes and FILE_ATTRIBUTE_DIRECTORY <> 0) and (FR.Name <> '.') and (FR.Name <> '..') and
           FileExists(ExpandConstant('{commonappdata}\Blackmagic Design\DaVinci Resolve\Support\Developer\Workflow Integrations\Examples\') + FR.Name + '\WorkflowIntegration.node') then
          Dev := ExpandConstant('{commonappdata}\Blackmagic Design\DaVinci Resolve\Support\Developer\Workflow Integrations\Examples\') + FR.Name + '\WorkflowIntegration.node';
      until (Dev <> '') or not FindNext(FR);
    finally
      FindClose(FR);
    end;
  end;
  if (Dev = '') or not CopyFile(Dev, Dest, False) then
    SuppressibleMsgBox('LUTrep couldn''t find WorkflowIntegration.node from DaVinci Resolve Studio, so the Resolve panel may not load yet.' + #13#10 +
           'Install or update DaVinci Resolve Studio, then run this installer again.', mbInformation, MB_OK, IDOK);
end;

procedure InstallPremierePanel;
var Code: Integer; Ccx, Agent: String;
begin
  Ccx := ExpandConstant('{app}\LUTrep-Premiere.ccx');
  Agent := ExpandConstant(UPIA);
  if FileExists(Agent) and
     ExecAsOriginalUser(Agent, '/install "' + Ccx + '"', '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0) then
    Log('UPIA installed the Premiere panel')
  else begin
    Log(Format('UPIA missing or failed (code %d); opening the .ccx in Creative Cloud', [Code]));
    ShellExecAsOriginalUser('open', Ccx, '', '', SW_SHOWNORMAL, ewNoWait, Code);
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then begin
    if WizardIsComponentSelected('resolve') then CopyWorkflowNode;
    if WizardIsComponentSelected('premiere') then InstallPremierePanel;
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if (CurUninstallStep = usPostUninstall) and not UninstallSilent then
    MsgBox('LUTrep has been removed. Your LUTs in Resolve''s LUT\LUTrep folder and Documents\LUTrep LUTs were kept.', mbInformation, MB_OK);
end;
