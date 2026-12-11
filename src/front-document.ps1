# Works out which document or web page is open in the window the user was using
# (the top-most normal window that is not LM Spotlight itself) and prints one JSON
# object describing it:
#
#   kind = "word"     a Word document; "text" holds its full text, "path" its file
#   kind = "browser"  a web page; "url" holds its address
#   kind = "file"     a file opened in some other app; "path" holds where it is
#   kind = "unknown"  none of the above could be established
#
# It reads window titles, the browser's address bar (through the accessibility
# interface) and, for Word, the document through Word itself. It presses no keys
# and changes nothing. LM Spotlight passes its own process id in LMS_OWN_PID.

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ownPid = 0
[void][int]::TryParse($env:LMS_OWN_PID, [ref]$ownPid)

Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;

public static class LmsFront {
  delegate bool Callback(IntPtr window, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumWindows(Callback callback, IntPtr data);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int max);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr window, int index);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);

  public static IntPtr Window = IntPtr.Zero;
  public static uint Pid = 0;
  public static string Title = "";

  // EnumWindows lists windows front to back, so the first acceptable one is the one in front.
  public static void Find(uint ownPid) {
    EnumWindows((window, data) => {
      if (!IsWindowVisible(window) || IsIconic(window)) return true;
      if ((GetWindowLong(window, -20) & 0x80) != 0) return true;                 // tool windows (overlays, tray pop-ups)
      int cloaked; DwmGetWindowAttribute(window, 14, out cloaked, 4);
      if (cloaked != 0) return true;                                             // hidden Store-app windows
      var text = new StringBuilder(1024);
      GetWindowText(window, text, 1024);
      if (text.Length == 0 || text.ToString() == "Program Manager") return true; // untitled windows, the desktop
      uint pid; GetWindowThreadProcessId(window, out pid);
      if (pid == ownPid) return true;
      Window = window; Pid = pid; Title = text.ToString();
      return false;
    }, IntPtr.Zero);
  }
}
'@

[LmsFront]::Find([uint32]$ownPid)
$result = @{ kind = 'unknown'; title = [LmsFront]::Title; app = '' }
if ([LmsFront]::Window -eq [IntPtr]::Zero) { $result | ConvertTo-Json -Compress; exit }

$process = Get-Process -Id ([LmsFront]::Pid) -ErrorAction SilentlyContinue
$app = if ($process) { $process.ProcessName.ToLower() } else { '' }
$result.app = $app
$title = [LmsFront]::Title

# ---------------------------------------------------------------- Word: ask Word itself
if ($app -eq 'winword') {
  try {
    $word = [System.Runtime.InteropServices.Marshal]::GetActiveObject('Word.Application')
    $doc = $word.ActiveDocument
    $text = $doc.Content.Text
    if ($text.Length -gt 600000) { $text = $text.Substring(0, 600000) }
    $result.kind = 'word'
    $result.title = $doc.Name
    $result.path = $doc.FullName
    $result.text = $text -replace "`r", "`n"
  } catch {
    $result.note = 'Word is in front, but its document could not be read: ' + $_.Exception.Message
  }
  $result | ConvertTo-Json -Compress
  exit
}

# ---------------------------------------------------------------- browsers: read the address bar
$browsers = 'chrome', 'msedge', 'firefox', 'brave', 'opera', 'vivaldi', 'arc', 'zen', 'librewolf', 'waterfox'
if ($browsers -contains $app) {
  try {
    Add-Type -AssemblyName UIAutomationClient
    Add-Type -AssemblyName UIAutomationTypes
    $root = [System.Windows.Automation.AutomationElement]::FromHandle([LmsFront]::Window)
    $isEdit = New-Object System.Windows.Automation.PropertyCondition(
      [System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)
    $bar = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $isEdit)
    if ($bar -ne $null) {
      $value = $bar.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value
      if ($value) {
        $value = $value.Trim()
        # Browsers hide the scheme: "example.com/page" is https, "C:/folder/file.pdf" is a local file.
        if ($value -match '^[a-zA-Z]:[\\/]') { $value = 'file:///' + $value }
        elseif ($value -notmatch '^[a-z][a-z0-9+.-]*:') { $value = 'https://' + $value }
        $result.kind = 'browser'
        $result.url = $value
      }
    }
  } catch {
    $result.note = 'The address bar could not be read: ' + $_.Exception.Message
  }
  if ($result.kind -eq 'browser' -and $result.url -match '^file:///') {
    # A local file shown in the browser (typically a PDF): treat it as a file.
    $local = [System.Uri]::UnescapeDataString(($result.url -replace '^file:///', '')) -replace '/', '\'
    if (Test-Path -LiteralPath $local -PathType Leaf) { $result.kind = 'file'; $result.path = $local; $result.Remove('url') }
  }
  $result | ConvertTo-Json -Compress
  exit
}

# ---------------------------------------------------------------- other apps: find the open file
# Window titles look like "report.pdf - Adobe Acrobat": pull out the part that names a file.
$extensions = 'pdf|docx?|rtf|odt|txt|md|log|csv|tsv|json|xml|ya?ml|ini|html?|xlsx?|pptx?|epub|py|js|ts|cs|java|sql|ps1'
$name = $null
# (This file is fed to PowerShell on standard input, which is not Unicode-safe: keep it plain ASCII.)
$separators = '[-|' + [char]0x2013 + [char]0x2014 + [char]0x2022 + ']'   # - | en dash, em dash, bullet
foreach ($part in ($title -split ('\s+' + $separators + '\s+'))) {
  $clean = $part.Trim().TrimStart([char]'*', [char]0x25CF, [char]' ')         # "unsaved" markers
  if ($clean -match "^(.*\.($extensions))\b" ) { $name = $Matches[1]; break }
}

$found = $null
if ($name) {
  # 1. The title sometimes is, or contains, the full path.
  if ((Test-Path -LiteralPath $name -PathType Leaf -ErrorAction SilentlyContinue)) { $found = (Resolve-Path -LiteralPath $name).Path }
  $leaf = Split-Path -Leaf $name

  # 2. The program was usually started with the file as its argument.
  if (-not $found) {
    $commandLine = (Get-CimInstance Win32_Process -Filter "ProcessId=$([LmsFront]::Pid)" -ErrorAction SilentlyContinue).CommandLine
    if ($commandLine) {
      foreach ($m in [regex]::Matches($commandLine, '"([^"]+)"|(\S+)')) {
        $candidate = if ($m.Groups[1].Success) { $m.Groups[1].Value } else { $m.Groups[2].Value }
        if ($candidate -like "*$leaf" -and (Test-Path -LiteralPath $candidate -PathType Leaf -ErrorAction SilentlyContinue)) { $found = $candidate; break }
      }
    }
  }

  # 3. Windows keeps a shortcut to every recently opened file.
  if (-not $found) {
    $recent = Join-Path $env:APPDATA 'Microsoft\Windows\Recent'
    $shortcut = Join-Path $recent ($leaf + '.lnk')
    if (Test-Path -LiteralPath $shortcut) {
      $target = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut).TargetPath
      if ($target -and (Test-Path -LiteralPath $target -PathType Leaf)) { $found = $target }
    }
  }
}

# 4. Last resort: look for a file with that name in the usual places (newest wins).
if (-not $found -and $name) {
  $leaf = Split-Path -Leaf $name
  $places = @(
    [Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('MyDocuments'),
    (Join-Path $env:USERPROFILE 'Downloads'), $env:OneDrive
  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -Unique
  $hits = foreach ($place in $places) {
    Get-ChildItem -LiteralPath $place -Filter $leaf -File -Recurse -Depth 3 -ErrorAction SilentlyContinue
  }
  $best = $hits | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if ($best) {
    $found = $best.FullName
    if (@($hits).Count -gt 1) { $result.note = 'Several files have this name; the most recently changed one was used.' }
  }
}

if ($found) {
  $result.kind = 'file'
  $result.path = $found
} elseif ($name) {
  $result.note = "The window shows a file called '$name', but where it is stored could not be worked out."
}
$result | ConvertTo-Json -Compress
