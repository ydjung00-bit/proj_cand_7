export function getBaselineLabel(baselineType) {
  if (baselineType === "YOY_SAME_MONTH") return "전년 동월 대비";
  if (baselineType === "RECENT_90D") return "최근 90일 대비";
  return "평월 대비";
}

export function getBaselineAvgLabel(baselineType) {
  if (baselineType === "YOY_SAME_MONTH") return "전년 동월 일평균";
  if (baselineType === "RECENT_90D") return "최근 90일 일평균";
  return "평월 일평균";
}
