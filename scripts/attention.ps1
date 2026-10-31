# Speaks a message repeatedly until Ctrl+Space or Alt+Space is pressed (or the timeout passes).
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts/attention.ps1 "Message to say"
param(
  [Parameter(Mandatory = $true)][string]$Message,
  [int]$TimeoutMinutes = 480
)

Add-Type -AssemblyName System.Speech
Add-Type -AssemblyName System.Windows.Forms

$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voice.Rate = 0
$voice.Volume = 100

# Unmute and raise the system volume to maximum (VolumeUp key x50), so it can wake a sleeper.
$shell = New-Object -ComObject WScript.Shell
for ($v = 0; $v -lt 50; $v++) { $shell.SendKeys([char]175) }
$deadline = (Get-Date).AddMinutes($TimeoutMinutes)

Add-Type -Namespace TinkerFox -Name Keys -MemberDefinition @"
[DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
"@

# Dismiss with Ctrl+Space or Alt+Space.
function Test-Dismiss {
  $down = { param($vk) ([TinkerFox.Keys]::GetAsyncKeyState($vk) -band 0x8000) -ne 0 }
  return (& $down 0x20) -and ((& $down 0x11) -or (& $down 0x12))
}

while ((Get-Date) -lt $deadline) {
  for ($b = 0; $b -lt 3; $b++) { [console]::beep(880, 300); [console]::beep(1175, 300); [console]::beep(1568, 400) }
  $prompt = $voice.SpeakAsync("Tinker Fox needs you. $Message. Press control space or alt space to dismiss.")
  # Poll the keys while speaking and during a short pause afterwards.
  for ($i = 0; $i -lt 120; $i++) {
    if (Test-Dismiss) {
      $voice.SpeakAsyncCancelAll()
      Write-Output 'acknowledged'
      exit 0
    }
    Start-Sleep -Milliseconds 100
    if ($prompt.IsCompleted -and $i -gt 60) { break }
  }
}
Write-Output 'timed out'
