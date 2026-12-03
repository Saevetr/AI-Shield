const { SOURCE_CODE } = require("../fraud-sync/mapper");

function isGovernmentRecord(row) {
  return row.source === SOURCE_CODE;
}

function isConfirmed(row) {
  return row.is_confirmed === true ||
         row.is_confirmed === 1;
}

function calculateUrlRisk(rows) {
  if (!Array.isArray(rows)) {
    throw new Error("網址風險資料格式錯誤");
  }

  let score = 0;

  const governmentRows = [];
  const confirmedRows = [];
  const suspectedRows = [];

  for (const row of rows) {
    const count = Math.max(
      0,
      Number(row.reported_count) || 0
    );

    const bonus = Math.min(14, count);

    if (isGovernmentRecord(row)) {
      governmentRows.push(row);
      score = Math.max(score, 60);
    } else if (isConfirmed(row)) {
      confirmedRows.push(row);
      score = Math.max(score, 85 + bonus);
    } else {
      suspectedRows.push(row);
      score = Math.max(score, 70 + bonus);
    }
  }

  const reasons = [];

  if (confirmedRows.length > 0) {
    reasons.push("命中已確認涉詐網址紀錄");
  }

  if (suspectedRows.length > 0) {
    reasons.push("命中疑似涉詐網址紀錄");
  }

  if (governmentRows.length > 0) {
    reasons.push(
      "命中政府歷史涉詐網站公告，不代表網站目前仍在運作"
    );
  }

  return {
    score: Math.min(99, score),
    governmentCount: governmentRows.length,
    confirmedCount: confirmedRows.length,
    suspectedCount: suspectedRows.length,
    hasGovernmentRecord: governmentRows.length > 0,
    reasons
  };
}

module.exports = {
  isGovernmentRecord,
  calculateUrlRisk
};
