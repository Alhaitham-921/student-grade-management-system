export const scorePrecisionError = "成绩最多保留两位小数";

export function hasScorePrecision(value) {
  return Number.isFinite(value) && Math.abs(value * 100 - Math.round(value * 100)) < 1e-8;
}

export const decimalScore = /^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/;
export const extraScoreDecimals = /\.\d{3,}$/;
