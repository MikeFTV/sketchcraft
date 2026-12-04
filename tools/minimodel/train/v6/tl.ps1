param($f)
Get-Date
(Get-Content $f -Raw) -split "[`r`n]+" | Select-Object -Last 6
