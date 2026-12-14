$ErrorActionPreference = "Continue"
$repoRoot = "E:\project\proj_cand_7"
$py = "$repoRoot\backend_django\.venv\Scripts\python.exe"
$manage = "$repoRoot\backend_django\manage.py"
$logDir = "$repoRoot\backend_django\logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$logFile = "$logDir\backfill_resume.log"

$ts = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
Add-Content -Path $logFile -Value "=== [$ts] Backfill Auto-Resume Start ==="

# 1. MOF CSV (any newly published monthly CSVs up to 2026-11-30)
& $py -u $manage backfill_auctions --source MOF_CSV --start-date 2025-01-01 --end-date 2026-11-30 2>&1 | Tee-Object -FilePath $logFile -Append

# 2. Remaining MOF API dates (2026-11-01 .. today)
& $py -u $manage backfill_auctions --source MOF --start-date 2026-11-01 --max-pages 300 2>&1 | Tee-Object -FilePath $logFile -Append

# 3. Remaining aT API dates (2025-01-01 .. today)
& $py -u $manage backfill_auctions --source AT --start-date 2025-01-01 --num-of-rows 1000 --max-pages 10 --retry-errors 2>&1 | Tee-Object -FilePath $logFile -Append

# 4. Log progress summary (completed dates / total target dates)
$progressCmd = "import os,sys,django; sys.path.insert(0,'backend_django'); os.environ['DJANGO_SETTINGS_MODULE']='agrisea_config.settings'; django.setup(); from datetime import date; from table_core.models import BackfillCheckpoint, AuctionRecord; total_days=(date(2026,12,13)-date(2025,1,1)).days+1; [print(f'{s}: {BackfillCheckpoint.objects.filter(source=s, status__in=[\"SUCCESS\",\"EMPTY_HOLIDAY\"]).count()}/{total_days} days') for s in ('MOF','AT')]; print('AuctionRecord:', AuctionRecord.objects.count())"
Push-Location $repoRoot
& $py -c $progressCmd 2>&1 | Tee-Object -FilePath $logFile -Append
Pop-Location

$tsEnd = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
Add-Content -Path $logFile -Value "=== [$tsEnd] Backfill Auto-Resume End ==="
