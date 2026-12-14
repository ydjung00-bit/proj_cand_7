$ErrorActionPreference = "Continue"

$ProjectRoot = "e:\project\proj_cand_7"
Set-Location $ProjectRoot

$LogDir = Join-Path $ProjectRoot "logs"
if (-not (Test-Path $LogDir)) {
    New-Item -ItemType Directory -Path $LogDir | Out-Null
}

$TodayStr = Get-Date -Format "yyyyMMdd"
$LogFile = Join-Path $LogDir "backfill_$TodayStr.log"
$SentinelFile = Join-Path $LogDir ".backfill_completed"
$ReportFile = Join-Path $LogDir "backfill_completion_report.txt"
$PythonExe = Join-Path $ProjectRoot "backend_django\.venv\Scripts\python.exe"
$ManagePy = Join-Path $ProjectRoot "backend_django\manage.py"
$TaskName = "AgriSeaTable-Backfill"

function Write-Log {
    param([string]$Message)
    $ts = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    "[$ts] $Message" | Out-File -FilePath $LogFile -Append -Encoding utf8
}

Write-Log "=== AgriSeaTable Backfill Scheduled Run Started ==="

if (Test-Path $SentinelFile) {
    Write-Log "Sentinel file found ($SentinelFile). Backfill already completed; skipping API calls."
    try { Disable-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue | Out-Null } catch {}
    exit 0
}

# 1) Check remaining checkpoints in DB before calling APIs
$CheckScript = @"
import os, sys, django
sys.path.insert(0, r'$ProjectRoot\backend_django')
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'agrisea_config.settings')
django.setup()
from datetime import date
from table_core.models import BackfillCheckpoint
start, end = date(2025, 1, 1), date(2026, 12, 13)
total = (end - start).days + 1
done_statuses = [BackfillCheckpoint.STATUS_SUCCESS, BackfillCheckpoint.STATUS_EMPTY_HOLIDAY]
mof_done = BackfillCheckpoint.objects.filter(source='MOF', target_date__gte=start, target_date__lte=end, status__in=done_statuses).count()
at_done = BackfillCheckpoint.objects.filter(source='AT', target_date__gte=start, target_date__lte=end, status__in=done_statuses).count()
print(f'CHECKPOINT_STATUS:{mof_done}:{at_done}:{total}')
"@

$PreOut = & $PythonExe -c $CheckScript 2>&1
$PreOut | Out-File -FilePath $LogFile -Append -Encoding utf8
$StatusLine = ($PreOut | Where-Object { $_ -match "^CHECKPOINT_STATUS:" } | Select-Object -Last 1)
if ($StatusLine -match "^CHECKPOINT_STATUS:(\d+):(\d+):(\d+)$") {
    $MofDone = [int]$Matches[1]
    $AtDone = [int]$Matches[2]
    $TotalDays = [int]$Matches[3]
    if ($MofDone -ge $TotalDays -and $AtDone -ge $TotalDays) {
        Write-Log "All checkpoints complete (MOF=$MofDone/$TotalDays, AT=$AtDone/$TotalDays). Disabling task without API calls."
        New-Item -ItemType File -Path $SentinelFile -Force | Out-Null
        try { Disable-ScheduledTask -TaskName $TaskName -ErrorAction Stop | Out-Null; Write-Log "Scheduled task '$TaskName' disabled." } catch { Write-Log "Could not disable task automatically: $_" }
        exit 0
    }
}

# 2) Run backfill_auctions resume command
Write-Log "Executing: $PythonExe -u $ManagePy backfill_auctions --source ALL --start-date 2025-01-01 --end-date 2026-12-13"
& $PythonExe -u $ManagePy backfill_auctions --source ALL --start-date 2025-01-01 --end-date 2026-12-13 2>&1 | Out-File -FilePath $LogFile -Append -Encoding utf8
$ExitCode = $LASTEXITCODE
Write-Log "backfill_auctions exited with code $ExitCode"

# 3) Post-run checkpoint check -> if 100% complete, run flag_db_outliers + verification report + disable task
$PostOut = & $PythonExe -c $CheckScript 2>&1
$PostOut | Out-File -FilePath $LogFile -Append -Encoding utf8
$PostLine = ($PostOut | Where-Object { $_ -match "^CHECKPOINT_STATUS:" } | Select-Object -Last 1)
if ($PostLine -match "^CHECKPOINT_STATUS:(\d+):(\d+):(\d+)$") {
    $MofDoneAfter = [int]$Matches[1]
    $AtDoneAfter = [int]$Matches[2]
    $TotalDaysAfter = [int]$Matches[3]
    Write-Log "Post-run progress: MOF=$MofDoneAfter/$TotalDaysAfter, AT=$AtDoneAfter/$TotalDaysAfter"

    if ($MofDoneAfter -ge $TotalDaysAfter -and $AtDoneAfter -ge $TotalDaysAfter) {
        Write-Log "Full backfill completed! Running flag_db_outliers() and generating completion report..."
        $FinalizeScript = @"
import os, sys, django
sys.path.insert(0, r'$ProjectRoot\backend_django')
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'agrisea_config.settings')
django.setup()
from datetime import date
from django.db.models import Count
from django.db.models.functions import TruncMonth
from table_core.models import AuctionRecord
from table_core.services.public_data_sync import flag_db_outliers

res = flag_db_outliers()
print('=== flag_db_outliers Result ===')
print(res)

print('=== Monthly AuctionRecord Counts (is_outlier=False) ===')
monthly = (
    AuctionRecord.objects.filter(is_outlier=False)
    .annotate(m=TruncMonth('auction_date'))
    .values('m')
    .annotate(cnt=Count('id'))
    .order_by('m')
)
for row in monthly:
    print(f"{row['m'].strftime('%Y-%m')}: {row['cnt']}")

print('=== Oyster Sample Verification (2026-10) ===')
sample_dates = [date(2026, 10, d) for d in (22, 23, 26, 28, 30)]
guls = AuctionRecord.objects.filter(
    auction_date__in=sample_dates,
    item_name__icontains='굴',
    market__short_name__icontains='통영',
).values('auction_date', 'volume_kg', 'avg_price_per_kg', 'is_outlier').order_by('auction_date')
for g in guls:
    print(dict(g))

docheon = AuctionRecord.objects.filter(
    auction_date__in=[date(2026, 10, 7), date(2026, 10, 9), date(2026, 10, 21)],
    avg_price_per_kg__lt=500,
).values('auction_date', 'item_name', 'avg_price_per_kg', 'is_outlier')
print('Docheon low-price records:', list(docheon))
"@
        $FinalOut = & $PythonExe -c $FinalizeScript 2>&1
        $FinalOut | Out-File -FilePath $LogFile -Append -Encoding utf8
        $FinalOut | Out-File -FilePath $ReportFile -Encoding utf8
        New-Item -ItemType File -Path $SentinelFile -Force | Out-Null

        try {
            Disable-ScheduledTask -TaskName $TaskName -ErrorAction Stop | Out-Null
            Write-Log "Scheduled task '$TaskName' automatically disabled after completion."
        } catch {
            Write-Log "Warning: Failed to disable scheduled task '$TaskName' ($_). Sentinel file created to prevent future API calls."
        }
    }
}

Write-Log "=== AgriSeaTable Backfill Scheduled Run Finished ==="
