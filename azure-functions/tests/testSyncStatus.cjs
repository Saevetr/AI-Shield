const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

let passed = 0;

async function test(name, fn) {
  await fn();
  passed++;
  console.log("PASS：" + name);
}

function loadMock(relativePath, dependencies) {
  const filename = path.resolve(
    __dirname, "..", relativePath
  );

  const module = { exports: {} };

  const fakeRequire = name => {
    if (
      Object.prototype.hasOwnProperty.call(
        dependencies, name
      )
    ) {
      return dependencies[name];
    }

    throw new Error(
      "禁止載入未模擬的依賴：" + name
    );
  };

  const wrapper = vm.runInThisContext(
    "(function(require,module,exports,process){" +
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
        FRAUD_SYNC_WRITE_ENABLED: "true",
        FRAUD_SYNC_FULL_ENABLED: "true"
      },
      memoryUsage: () => ({ rss: 0 }),
      resourceUsage: () => ({ maxRSS: 0 })
    }
  );

  return module.exports;
}

const { runProductionTransaction } = loadMock(
  "src/etl/productionTransaction.js",
  {
    mssql: {
      ISOLATION_LEVEL: {
        SERIALIZABLE: 4
      }
    }
  }
);

class MockTransaction extends EventEmitter {
  constructor(options = {}) {
    super();
    this.options = options;
    this.commits = 0;
    this.rollbacks = 0;
  }

  async begin() {}

  async commit() {
    this.commits++;

    if (this.options.commitFailure) {
      throw new Error("模擬提交失敗");
    }
  }

  async rollback() {
    this.rollbacks++;

    if (this.options.rollbackFailure) {
      throw new Error("模擬回滾失敗");
    }

    this.emit("rollback");
  }
}

const lock = async () => {};

const writeResult = async () => ({
  inserted: 1,
  updated: 0,
  deleted: 0
});

const writeFailure = async () => {
  throw new Error("模擬寫入失敗");
};

function makeResult(count = 0) {
  return {
    success: true,
    governmentRecords: 96780,
    existingUrls: 98246,
    plannedInserts: count,
    plannedUpdates: 0,
    actualInserts: count,
    actualUpdates: 0,
    actualDeletes: 0,
    committed: count > 0,
    finalVerificationPassed: true
  };
}

function makeError(code, progress) {
  const error = new Error("模擬異常");
  error.code = code;

  if (progress) {
    error.syncProgress = progress;
  }

  return error;
}

async function runTimer(options = {}) {
  let handler;
  let calls = 0;
  let etlCalls = 0;

  const saved = [];
  const logs = [];

  loadMock(
    "src/functions/fraudSync.js",
    {
      "@azure/functions": {
        app: {
          timer(name, config) {
            handler = config.handler;
          }
        }
      },

      "node:assert/strict": assert,

      "node:crypto": {
        randomUUID: () => "mock-run-id"
      },

      "../services/syncStatus": {
        async saveSyncStatus(status) {
          calls++;

          if (
            options.blobFailure &&
            calls === 2
          ) {
            throw makeError("BLOB_FAILURE");
          }

          saved.push({ ...status });
        }
      },

      "../etl/runSync": {
        async runSync() {
          etlCalls++;

          if (options.error) {
            throw options.error;
          }

          return options.result || makeResult();
        }
      }
    }
  );

  assert.equal(typeof handler, "function");

  let rejected = false;

  try {
    await handler({}, {
      log: (...args) => logs.push(args),
      warn: (...args) => logs.push(args),
      error: (...args) => logs.push(args)
    });
  } catch {
    rejected = true;
  }

  assert.equal(etlCalls, 1);

  return {
    saved,
    logs,
    rejected,
    calls,
    last: saved.at(-1)
  };
}

async function main() {
  await test("1. SQL正常提交", async () => {
    const tx = new MockTransaction();

    const result = await runProductionTransaction(
      tx, lock, writeResult
    );

    assert.equal(result.committed, true);
    assert.equal(tx.commits, 1);
    assert.equal(tx.rollbacks, 0);
  });

  await test("2. SQL失敗後回滾", async () => {
    const tx = new MockTransaction();

    await assert.rejects(
      runProductionTransaction(
        tx, lock, writeFailure
      )
    );

    assert.equal(tx.commits, 0);
    assert.equal(tx.rollbacks, 1);
  });

  await test("3. SQL提交結果不明", async () => {
    const tx = new MockTransaction({
      commitFailure: true
    });

    await assert.rejects(
      runProductionTransaction(
        tx, lock, writeResult
      ),
      error =>
        error.code === "COMMIT_UNKNOWN" &&
        error.committed === null
    );
  });

  await test("4. SQL回滾結果不明", async () => {
    const tx = new MockTransaction({
      rollbackFailure: true
    });

    await assert.rejects(
      runProductionTransaction(
        tx, lock, writeFailure
      ),
      error =>
        error.code === "ROLLBACK_UNKNOWN" &&
        error.committed === null
    );
  });

  await test("5. 無異動同步", async () => {
    const r = await runTimer();

    assert.equal(r.rejected, false);
    assert.equal(r.last.status, "success");
    assert.equal(r.last.committed, false);
    assert.equal(r.last.actualInserts, 0);
  });

  await test("6. 有異動同步", async () => {
    const r = await runTimer({
      result: makeResult(3)
    });

    assert.equal(r.rejected, false);
    assert.equal(r.last.status, "success");
    assert.equal(r.last.committed, true);
    assert.equal(r.last.actualInserts, 3);
  });

  await test("7. ETL執行失敗", async () => {
    const r = await runTimer({
      error: makeError("FETCH_FAILED")
    });

    assert.equal(r.rejected, true);
    assert.equal(r.last.status, "failed");
    assert.equal(r.last.committed, false);
  });

  await test("8. 提交後驗證失敗", async () => {
    const r = await runTimer({
      error: makeError("VERIFY_FAILED", {
        phase: "verifying",
        committed: true,
        actualInserts: 3,
        actualUpdates: 2,
        actualDeletes: 0,
        finalVerificationPassed: false
      })
    });

    assert.equal(r.rejected, true);
    assert.equal(
      r.last.status, "verification_failed"
    );
    assert.equal(r.last.committed, true);
    assert.equal(r.last.actualInserts, 3);
    assert.equal(r.last.actualUpdates, 2);
  });

  for (const [number, code, status] of [
    [9, "COMMIT_UNKNOWN", "commit_unknown"],
    [10, "ROLLBACK_UNKNOWN", "rollback_unknown"]
  ]) {
    await test(
      number + ". " + code,
      async () => {
        const r = await runTimer({
          error: makeError(code, {
            phase: "writing",
            committed: null,
            actualInserts: null,
            actualUpdates: null,
            actualDeletes: 0
          })
        });

        assert.equal(r.rejected, true);
        assert.equal(r.last.status, status);
        assert.equal(r.last.committed, null);
        assert.equal(r.last.actualInserts, null);
        assert.equal(r.last.actualUpdates, null);
      }
    );
  }

  await test("11. 資料庫連線關閉失敗", async () => {
    const r = await runTimer({
      error: makeError("CLOSE_FAILED", {
        phase: "closing",
        committed: true,
        actualInserts: 3,
        actualUpdates: 0,
        actualDeletes: 0,
        finalVerificationPassed: true
      })
    });

    assert.equal(r.rejected, true);
    assert.equal(
      r.last.status, "cleanup_failed"
    );
    assert.equal(r.last.committed, true);
    assert.equal(
      r.last.finalVerificationPassed, true
    );
  });

  await test("12. Blob最終紀錄失敗", async () => {
    const r = await runTimer({
      result: makeResult(3),
      blobFailure: true
    });

    assert.equal(r.rejected, true);
    assert.equal(r.calls, 2);
    assert.equal(r.saved.length, 1);

    const failureLog = r.logs.find(
      entry => entry[0] === "SYNC FAILED"
    );

    assert.ok(failureLog);

    const failure = JSON.parse(failureLog[1]);

    assert.equal(
      failure.status, "status_write_failed"
    );

    assert.equal(failure.committed, true);
    assert.equal(failure.actualInserts, 3);
  });

  await test("13. 最終驗證未通過", async () => {
    const r = await runTimer({
      result: {
        ...makeResult(3),
        finalVerificationPassed: false
      }
    });

    assert.equal(r.rejected, true);
    assert.equal(
      r.last.status, "verification_failed"
    );
    assert.equal(r.last.committed, true);
    assert.equal(r.last.actualInserts, 3);
    assert.equal(
      r.last.finalVerificationPassed, false
    );
  });

  console.log(
    "\n測試結果：" + passed + "/13 通過"
  );

  console.log("未連線正式Azure資料庫");
  console.log("未寫入正式Blob");
}

main().catch(error => {
  console.error("FAIL：", error);
  process.exitCode = 1;
});
