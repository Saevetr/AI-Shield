const {
  normalizeTarget
} = require("./normalize");

function parseReport(row) {
  if (
    !Number.isSafeInteger(row.user_id) ||
    row.user_id <= 0
  ) {
    return null;
  }

  if (
    typeof row.report_content !== "string" ||
    row.report_content.length > 20000
  ) {
    return null;
  }

  try {
    const content = JSON.parse(
      row.report_content
    );

    if (
      !content ||
      content.version !== 1
    ) {
      return null;
    }

    const target = normalizeTarget(
      content.type,
      content.target
    );

    if (!target) return null;

    return {
      ...target,
      userId: row.user_id
    };

  } catch {
    return null;
  }
}

function buildFraudIndex(rows) {
  const index = new Map();

  for (const row of rows) {
    const target = normalizeTarget(
      row.fraud_type,
      row.fraud_value
    );

    if (!target) continue;

    const current = index.get(target.key) || {
      matched: true,
      confirmed: false,
      records: 0
    };

    current.records++;

    current.confirmed =
      current.confirmed ||
      row.is_confirmed === true ||
      row.is_confirmed === 1;

    index.set(target.key, current);
  }

  return index;
}

function analyzeReports(
  reportRows,
  fraudRows
) {
  const index = buildFraudIndex(fraudRows);
  const groups = new Map();

  const stats = {
    totalReports: reportRows.length,
    validReports: 0,
    invalidReports: 0,
    duplicateReports: 0,
    uniqueReports: 0,
    uniqueTargets: 0,
    databaseMatches: 0,
    confirmedMatches: 0,
    unmatchedTargets: 0
  };

  for (const row of reportRows) {
    const report = parseReport(row);

    if (!report) {
      stats.invalidReports++;
      continue;
    }

    stats.validReports++;

    if (!groups.has(report.key)) {
      groups.set(report.key, {
        type: report.type,
        target: report.target,
        users: new Set()
      });
    }

    const group = groups.get(report.key);

    if (group.users.has(report.userId)) {
      stats.duplicateReports++;
      continue;
    }

    group.users.add(report.userId);
    stats.uniqueReports++;
  }

  const candidates = [];

  for (const [key, group] of groups) {
    const match = index.get(key);

    if (match) {
      stats.databaseMatches++;

      if (match.confirmed) {
        stats.confirmedMatches++;
      }
    } else {
      stats.unmatchedTargets++;
    }

    candidates.push({
      type: group.type,
      target: group.target,

      distinctUserIds: group.users.size,

      databaseMatched: Boolean(match),

      databaseConfirmed:
        match?.confirmed ?? false,

      matchedRecords:
        match?.records ?? 0,

      reviewStatus: "PENDING_REVIEW",

      autoConfirm: false,
      autoBlock: false,

      source: "USER_REPORT"
    });
  }

  stats.uniqueTargets = candidates.length;

  candidates.sort(
    (a, b) =>
      b.distinctUserIds - a.distinctUserIds
  );

  return {
    stats,
    candidates
  };
}

module.exports = {
  parseReport,
  buildFraudIndex,
  analyzeReports
};
