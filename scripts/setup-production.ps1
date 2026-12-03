# 운영 DB 준비 입력 창. 비밀값은 화면의 이 창에서만 다루고 터미널·파일 기록에 남기지 않는다.
param([Parameter(Mandatory)][string]$Ref, [Parameter(Mandatory)][string]$PoolerHost, [Parameter(Mandatory)][string]$AppUrl, [switch]$Preview, [switch]$MigrateOnly, [switch]$ResetAdmin)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$root = Split-Path -Parent $PSScriptRoot
$font = New-Object Drawing.Font('Malgun Gothic', 10)

$form = New-Object Windows.Forms.Form
$form.Text = '용진솔루션 운영 DB 준비'; $form.ClientSize = '520,470'; $form.StartPosition = 'CenterScreen'
$form.Font = $font; $form.FormBorderStyle = 'FixedDialog'; $form.MaximizeBox = $false; $form.TopMost = $true

function Add-Row([string]$label, [int]$y, [bool]$hidden) {
  $l = New-Object Windows.Forms.Label; $l.Text = $label; $l.Location = "20,$y"; $l.Size = '480,22'; $form.Controls.Add($l)
  $t = New-Object Windows.Forms.TextBox; $t.Location = "20,$($y + 24)"; $t.Size = '480,28'; $t.UseSystemPasswordChar = $hidden; $form.Controls.Add($t)
  return $t
}
$pw = Add-Row 'Supabase DB 비밀번호 (재설정한 값을 Ctrl+V)' 15 $true
$name = Add-Row '관리자 이름' 75 $false
$mail = Add-Row '관리자 이메일 (로그인 아이디)' 135 $false
if ($ResetAdmin) { $form.Text = '용진솔루션 관리자 임시 비밀번호 재발급'; $name.Enabled = $false; $name.Text = '-' }
if ($MigrateOnly) { $form.Text = '용진솔루션 운영 DB 마이그레이션'; $name.Enabled = $false; $mail.Enabled = $false; $name.Text = '-'; $mail.Text = '-' }

$run = New-Object Windows.Forms.Button; $run.Text = '시작'; $run.Location = '20,205'; $run.Size = '120,36'; $form.Controls.Add($run); $form.AcceptButton = $run
$status = New-Object Windows.Forms.TextBox; $status.Multiline = $true; $status.ReadOnly = $true; $status.ScrollBars = 'Vertical'
$status.Location = '20,250'; $status.Size = '480,110'; $status.Text = '세 칸을 채우고 시작을 누르세요.'; $form.Controls.Add($status)
$tl = New-Object Windows.Forms.Label; $tl.Text = '임시 비밀번호 (지금만 표시됩니다. 복사해 보관하세요)'; $tl.Location = '20,370'; $tl.Size = '480,22'; $tl.Visible = $false; $form.Controls.Add($tl)
$temp = New-Object Windows.Forms.TextBox; $temp.ReadOnly = $true; $temp.Location = '20,395'; $temp.Size = '360,28'; $temp.Visible = $false; $form.Controls.Add($temp)
$copy = New-Object Windows.Forms.Button; $copy.Text = '복사'; $copy.Location = '390,393'; $copy.Size = '110,32'; $copy.Visible = $false; $form.Controls.Add($copy)
$copy.Add_Click({ [Windows.Forms.Clipboard]::SetText($temp.Text); $copy.Text = '복사됨' })

function Add-Status([string]$line) { $status.AppendText([Environment]::NewLine + $line.Replace("`n", [Environment]::NewLine)) }

$script:proc = $null; $script:reader = $null; $script:finished = $false
$timer = New-Object Windows.Forms.Timer; $timer.Interval = 200
$timer.Add_Tick({
  while ($script:reader -and $script:reader.IsCompleted) {
    $line = $script:reader.Result
    if ($null -eq $line) {
      $timer.Stop(); $script:reader = $null; $run.Enabled = $true
      if (-not $script:finished) { Add-Status '중단되었습니다. 위 안내를 확인하고 다시 시작을 누르세요.' }
      break
    }
    try { $m = $line | ConvertFrom-Json } catch { $m = $null }
    if ($m) {
      if ($m.type -eq 'temp') { $temp.Text = $m.text; $tl.Visible = $true; $temp.Visible = $true; $copy.Visible = $true }
      elseif ($m.type -eq 'done') { $script:finished = $true; Add-Status '완료되었습니다. 이 창을 닫으세요. 임시 비밀번호가 보이면 먼저 보관하세요.' }
      else { Add-Status $m.text }
    }
    $script:reader = $script:proc.StandardOutput.ReadLineAsync()
  }
})

$run.Add_Click({
  if (-not $pw.Text -or -not $name.Text.Trim() -or -not $mail.Text.Trim()) { Add-Status '세 칸을 모두 채우세요.'; return }
  $run.Enabled = $false; $script:finished = $false
  $status.Text = "비밀번호 $($pw.Text.Trim().Length)글자. 진행 중입니다. 1~2분 걸릴 수 있습니다."
  $json = @{ ref = $Ref; host = $PoolerHost; appUrl = $AppUrl; password = $pw.Text; name = $name.Text.Trim(); email = $mail.Text.Trim(); migrateOnly = $(if ($MigrateOnly) { 'yes' } else { 'no' }); mode = $(if ($ResetAdmin) { 'reset-admin' } else { 'setup' }) } | ConvertTo-Json -Compress
  $psi = New-Object Diagnostics.ProcessStartInfo
  $psi.FileName = (Get-Command node).Source
  $psi.Arguments = 'node_modules/tsx/dist/cli.mjs scripts/setup-production.ts'
  $psi.WorkingDirectory = $root; $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
  $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true
  $psi.StandardOutputEncoding = [Text.Encoding]::UTF8
  $script:proc = [Diagnostics.Process]::Start($psi)
  $bytes = (New-Object Text.UTF8Encoding($false)).GetBytes($json)
  $script:proc.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length)
  $script:proc.StandardInput.Close()
  $script:reader = $script:proc.StandardOutput.ReadLineAsync()
  $timer.Start()
})

if ($Preview) { $pw.Text = 'x'; $name.Text = '홍길동'; $mail.Text = 'a@example.test'; $form.Add_Shown({ $run.PerformClick(); $q = New-Object Windows.Forms.Timer; $q.Interval = 15000; $q.Add_Tick({ Write-Output ''; [IO.File]::WriteAllText((Join-Path $env:TEMP 'yjs-preview.txt'), $status.Text); $form.Close() }); $q.Start() }) }
[void]$form.ShowDialog()
$pw.Text = ''; $temp.Text = ''
Write-Host $(if ($script:finished) { '완료: .env.vercel 이 만들어졌습니다.' } else { '완료되지 않은 채 창이 닫혔습니다.' })
