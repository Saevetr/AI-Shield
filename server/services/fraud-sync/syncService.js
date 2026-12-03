const sql = require("mssql");

const {
  acquireImportLock,
  runRollbackTransaction
} = require("./transaction");

const { applyInserts } = require("./applyInserts");
const { applyUpdates } = require("./applyUpdates");

const {
  validateInsertRows
} = require("./writer");

const {
  validateUpdateRows
} = require("./updateWriter");

const MAX_TEST_ROWS = 100;

function validatePlan(plan) {
  if (
    !plan ||
    !Array.isArray(plan.inserts) ||
    !Array.isArray(plan.updates)
  ) {
    throw new Error("匯入規劃格式錯誤");
  }

  const total =
    plan.inserts.length +
    plan.updates.length;

  if (total > MAX_TEST_ROWS) {
    throw new Error("單次測試上限為100筆");
  }

  if (plan.inserts.length) {
    validateInsertRows(plan.inserts);
  }

  if (plan.updates.length) {
    validateUpdateRows(plan.updates);
  }

  const domains = new Set(
    plan.inserts.map(row => row.fraud_value)
  );

  for (const row of plan.updates) {
    if (domains.has(row.fraud_value)) {
      throw new Error("新增與更新網域重複");
    }
  }

  return total;
}

async function executePlan(
  transaction,
  plan,
  insertFn = applyInserts,
  updateFn = applyUpdates
) {
  validatePlan(plan);

  const inserted = await insertFn(
    transaction,
    plan.inserts
  );

  const updated = await updateFn(
    transaction,
    plan.updates
  );

  if (
    inserted !== plan.inserts.length ||
    updated !== plan.updates.length
  ) {
    throw new Error("實際執行筆數與規劃不一致");
  }

  return {
    inserted,
    updated,
    deleted: 0
  };
}

async function runSyncTest(pool, plan) {
  const total = validatePlan(plan);

  if (total === 0) {
    return {
      result: {
        inserted: 0,
        updated: 0,
        deleted: 0
      },
      committed: false,
      rolledBack: false,
      skipped: true
    };
  }

  const transaction = new sql.Transaction(pool);

  return runRollbackTransaction(
    transaction,
    acquireImportLock,
    tx => executePlan(tx, plan)
  );
}

module.exports = {
  MAX_TEST_ROWS,
  validatePlan,
  executePlan,
  runSyncTest
};
