const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

let passed = 0;

async function test(name, fn) {
  await fn();
  passed++;
  console.log("PASS：" + name);
}

function makePlan(inserts = 0, updates = 0, total = 3) {
  return {
    inserts: Array.from(
      { length: inserts },
      (_, i) => ({ id: i })
    ),
    updates: Array.from(
      { length: updates },
      (_, i) => ({ id: i })
    ),
    stats: {
      inserted: inserts,
      updated: updates,
      skipped: total - inserts - updates
    }
  };
}

function setup(options = {}) {
  const stats = {
    reads: 0,
    writes: 0,
    transactions: 0,
    closes: 0,
    connections: 0
  };

  const total = options.total ?? 3;
  const records = Array.from(
    { length: total },
    (_, i) => ({ id: i })
  );

  const pool = {
    async close() {
      stats.closes++;

      if (options.closeFailure) {
        throw new Error("模擬連線關閉失敗");
      }
    }
  };

  const dependencies = {
    "node:assert/strict": assert,

    "./fetcher": {
      async fetchFraudData() {
        if (options.fetchFailure) {
          throw new Error("模擬來源讀取失敗");
        }

        return "mock-csv";
      }
    },

    "./cleaner": {
      cleanFraudData() {
        return {
          records,
          stats: { total }
        };
      }
    },

    "./sourceGuard": {
      validateSourceData() {
        return {
          passed: true,
          total,
          invalid: 0,
          invalidRatio: 0
        };
      }
    },

    "./database": {
      async connectDatabase() {
        stats.connections++;
        return pool;
      },

      async getExistingUrls() {
        stats.reads++;

        if (
          stats.reads > 1 &&
          options.emptyFinalRows
        ) {
          return [];
        }

        if (
          stats.reads > 1 &&
          options.verifyFailure
        ) {
          throw new Error("模擬最終驗證失敗");
        }

        return [{
          stage: stats.reads
        }];
      },

      async getExistingUrlsInTransaction() {
        return [{ stage: 1 }];
      }
    },

    "./planner": {
      planChanges(input, existing) {
        if (existing[0].stage > 1) {
          return makePlan(0, 0, total);
        }

        return makePlan(
          options.inserts ?? 0,
          options.updates ?? 0,
          total
        );
      }
    },

    "mssql": {
      Transaction: class {}
    },

    "./transaction": {
      acquireImportLock: async () => {}
    },

    "./productionTransaction": {
      async runProductionTransaction(
        tx, lock, execute
      ) {
        stats.transactions++;

        if (options.transactionError) {
          const error = new Error(
            "模擬交易異常"
          );

          error.code =
            options.transactionError;

          throw error;
        }

        const result = await execute(tx);

        return {
          result,
          committed: true,
          rolledBack: false
        };
      }
    },

    "./productionWriter": {
      createPilotPlan(plan) {
        return plan;
      },

      async executeProductionPlan(
        tx, plan
      ) {
        stats.writes++;

        return {
          inserted: plan.inserts.length,
          updated: plan.updates.length,
          deleted: 0
        };
      }
    }
  };

  const filename = path.resolve(
    __dirname,
    "../src/etl/runSync.js"
  );

  const module = { exports: {} };

  function fakeRequire(name) {
    if (
      Object.prototype.hasOwnProperty.call(
        dependencies, name
      )
    ) {
      return dependencies[name];
    }

    throw new Error(
      "禁止載入未模擬依賴：" + name
    );
  }

  const wrapper = vm.runInThisContext(
    "(function(require,module,exports," +
    "process,console,setTimeout){" +
    fs.readFileSync(filename, "utf8") +
    "\n})",
    { filename }
  );

  wrapper(
    fakeRequire,
    module,
    module.exports,
    {
      env: {
        FRAUD_SYNC_WRITE_ENABLED:
          options.authorized === false
            ? "false" : "true",

        FRAUD_SYNC_FULL_ENABLED:
          options.authorized === false
            ? "false" : "true"
      }
    },
    {
      log() {},
      table() {},
      error() {}
    },
    callback => callback()
  );

  return {
    runSync: module.exports.runSync,
    stats
  };
}

async function main() {
  await test("1. 預覽模式不寫入", async () => {
    const s = setup({ inserts: 2 });
    const r = await s.runSync("preview");

    assert.equal(r.plannedInserts, 2);
    assert.equal(r.actualInserts, 0);
    assert.equal(r.committed, false);
    assert.equal(s.stats.writes, 0);
    assert.equal(s.stats.transactions, 0);
  });

  await test("2. 無異動不提交", async () => {
    const s = setup();
    const r = await s.runSync("sync");

    assert.equal(r.success, true);
    assert.equal(r.committed, false);
    assert.equal(r.finalVerificationPassed, true);
    assert.equal(s.stats.transactions, 0);
  });

  await test("3. 正常新增及更新", async () => {
    const s = setup({
      inserts: 2,
      updates: 1
    });

    const r = await s.runSync("sync");

    assert.equal(r.actualInserts, 2);
    assert.equal(r.actualUpdates, 1);
    assert.equal(r.actualDeletes, 0);
    assert.equal(r.committed, true);
    assert.equal(r.finalVerificationPassed, true);
    assert.equal(s.stats.transactions, 1);
  });

  await test("4. 超過1000筆禁止寫入", async () => {
    const s = setup({
      total: 1001,
      inserts: 1001
    });

    await assert.rejects(
      s.runSync("sync"),
      error =>
        /超過自動同步上限/.test(error.message) &&
        error.syncProgress.committed === false
    );

    assert.equal(s.stats.writes, 0);
    assert.equal(s.stats.transactions, 0);
  });

  await test("5. 寫入前發生錯誤", async () => {
    const s = setup({
      fetchFailure: true
    });

    await assert.rejects(
      s.runSync("sync"),
      error =>
        error.syncProgress.committed === false &&
        error.syncProgress.actualInserts === 0
    );

    assert.equal(s.stats.connections, 0);
  });

  await test("6. 提交後驗證失敗", async () => {
    const s = setup({
      inserts: 2,
      updates: 1,
      verifyFailure: true
    });

    await assert.rejects(
      s.runSync("sync"),
      error => {
        const p = error.syncProgress;

        assert.equal(p.phase, "verifying");
        assert.equal(p.committed, true);
        assert.equal(p.actualInserts, 2);
        assert.equal(p.actualUpdates, 1);
        assert.equal(
          p.finalVerificationPassed, false
        );

        return true;
      }
    );

    assert.equal(s.stats.closes, 1);
  });

  for (const [number, code] of [
    [7, "COMMIT_UNKNOWN"],
    [8, "ROLLBACK_UNKNOWN"]
  ]) {
    await test(number + ". " + code, async () => {
      const s = setup({
        inserts: 1,
        transactionError: code
      });

      await assert.rejects(
        s.runSync("sync"),
        error => {
          assert.equal(error.code, code);
          assert.equal(
            error.syncProgress.committed, null
          );
          assert.equal(
            error.syncProgress.actualInserts, null
          );
          assert.equal(
            error.syncProgress.actualUpdates, null
          );

          return true;
        }
      );
    });
  }

  await test("9. 提交後關閉連線失敗", async () => {
    const s = setup({
      inserts: 2,
      closeFailure: true
    });

    await assert.rejects(
      s.runSync("sync"),
      error => {
        const p = error.syncProgress;

        assert.equal(p.phase, "closing");
        assert.equal(p.committed, true);
        assert.equal(p.actualInserts, 2);
        assert.equal(
          p.finalVerificationPassed, true
        );

        return true;
      }
    );
  });

  await test("10. 未授權禁止正式同步", async () => {
    const s = setup({
      authorized: false,
      inserts: 1
    });

    await assert.rejects(
      s.runSync("sync"),
      /尚未授權/
    );

    assert.equal(s.stats.connections, 0);
    assert.equal(s.stats.writes, 0);
  });

  await test("11. 最終資料異常為空", async () => {
    const s = setup({
      inserts: 2,
      emptyFinalRows: true
    });

    await assert.rejects(
      s.runSync("sync"),
      error => {
        assert.match(
          error.message,
          /最終Azure網址資料異常為空/
        );

        const p = error.syncProgress;

        assert.equal(p.committed, true);
        assert.equal(p.actualInserts, 2);
        assert.equal(
          p.finalVerificationPassed, false
        );

        return true;
      }
    );
  });

  console.log(
    "\nETL測試結果：" + passed + "/11 通過"
  );

  console.log("未連線正式Azure資料庫");
  console.log("未下載政府正式資料");
  console.log("未寫入正式Blob");
}

main().catch(error => {
  console.error("FAIL：", error);
  process.exitCode = 1;
});
