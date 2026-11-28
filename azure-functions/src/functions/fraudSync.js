const { app } = require("@azure/functions");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const {
  saveSyncStatus
} = require("../services/syncStatus");

let running = false;

app.timer("fraudSyncDaily", {
  schedule: "0 0 19 * * *",
  runOnStartup: false,
  useMonitor: true,

  handler: async (timer, context) => {
    if (running) {
      context.warn("已有同步工作執行中");
      return;
    }

    running = true;

    const started = Date.now();

    const mode =
      process.env.FRAUD_SYNC_WRITE_ENABLED === "true" &&
      process.env.FRAUD_SYNC_FULL_ENABLED === "true"
        ? "sync"
        : "preview";

    const base = {
      runId: randomUUID(),
      mode,
      startedAt: new Date(started).toISOString()
    };

    function memoryStats() {
      return {
        rssMB: Math.round(
          process.memoryUsage().rss / 1024 / 1024
        ),
        peakRssMB: Math.round(
          process.resourceUsage().maxRSS / 1024
        )
      };
    }

    let result;
    let summary;
    let phase = "initial_status";

    try {
      await saveSyncStatus({
        ...base,
        status: "running",
        ...memoryStats()
      });

      context.log("Fraud ETL started", mode);

      const { runSync } = require("../etl/runSync");

      phase = "etl";
      result = await runSync(mode);

      phase = "validating";

      assert.equal(result.success, true);
      assert.equal(result.actualDeletes, 0);

      if (mode === "preview") {
        assert.equal(result.actualInserts, 0);
        assert.equal(result.actualUpdates, 0);
        assert.equal(result.committed, false);
      } else {
        assert.equal(
          result.actualInserts,
          result.plannedInserts
        );

        assert.equal(
          result.actualUpdates,
          result.plannedUpdates
        );

        const total =
          result.actualInserts + result.actualUpdates;

        assert.ok(total >= 0 && total <= 1000);

        assert.equal(
          result.finalVerificationPassed,
          true,
          "最終資料驗證未通過"
        );

        assert.equal(
          result.committed,
          total > 0
        );
      }

      summary = {
        ...base,
        status: "success",
        success: true,
        finishedAt: new Date().toISOString(),
        governmentRecords: result.governmentRecords,
        existingUrls: result.existingUrls,
        plannedInserts: result.plannedInserts,
        plannedUpdates: result.plannedUpdates,
        actualInserts: result.actualInserts,
        actualUpdates: result.actualUpdates,
        actualDeletes: result.actualDeletes,
        committed: result.committed,
        finalVerificationPassed:
          result.finalVerificationPassed ?? null,
        durationMs: Date.now() - started,
        ...memoryStats()
      };

      phase = "final_status";

      await saveSyncStatus(summary);

      phase = "completed";

      context.log(
        "SYNC RESULT",
        JSON.stringify(summary)
      );

    } catch (error) {
      const progress =
        error.syncProgress || result || {};

      let status = "failed";

      if (phase === "final_status") {
        status = "status_write_failed";
      } else if (error.code === "COMMIT_UNKNOWN") {
        status = "commit_unknown";
      } else if (error.code === "ROLLBACK_UNKNOWN") {
        status = "rollback_unknown";
      } else if (progress.phase === "closing") {
        status = "cleanup_failed";
      } else if (
        progress.committed === true ||
        progress.phase === "verifying" ||
        phase === "validating"
      ) {
        status = "verification_failed";
      }

      const failure = {
        ...base,
        status,
        success: false,
        phase: progress.phase || phase,
        finishedAt: new Date().toISOString(),
        committed: progress.committed === null
          ? null
          : progress.committed ?? false,
        actualInserts: progress.actualInserts === null
          ? null
          : progress.actualInserts ?? 0,
        actualUpdates: progress.actualUpdates === null
          ? null
          : progress.actualUpdates ?? 0,
        actualDeletes: progress.actualDeletes ?? 0,
        finalVerificationPassed:
          progress.finalVerificationPassed ?? null,
        errorCode: error.code || error.name,
        durationMs: Date.now() - started,
        ...memoryStats()
      };

      context.error(
        "SYNC FAILED",
        JSON.stringify(failure)
      );

      if (phase !== "final_status" &&
          phase !== "completed") {
        try {
          await saveSyncStatus(failure);
        } catch (storageError) {
          context.error(
            "Status storage failed",
            storageError.code || storageError.name
          );
        }
      }

      throw new Error("Fraud Sync failed");

    } finally {
      running = false;
    }
  }
});
