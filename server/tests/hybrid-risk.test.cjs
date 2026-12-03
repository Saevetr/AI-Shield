"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    calculateHybridRisk
} = require("../services/hybrid-risk/engine");

const {
    RISK_GROUPS
} = require("../risk-scoring");

function emptyFeatures() {
    return Object.fromEntries(
        Object.entries(RISK_GROUPS).map(([key, group]) => [
            key,
            Object.fromEntries(
                Object.keys(group.weights).map(k => [k, 0])
            )
        ])
    );
}

test("01 無資料不能判定安全", () => {
    const r = calculateHybridRisk();
    assert.equal(r.riskLevel, "unknown");
    assert.equal(r.score, null);
});

test("02 資料不足維持未知", () => {
    const r = calculateHybridRisk({ database: 0 });
    assert.equal(r.riskLevel, "unknown");
    assert.equal(r.coverage, 35);
});

test("03 完整低風險證據", () => {
    const r = calculateHybridRisk({
        database: 0,
        ai: 0,
        psychology: 0,
        keyword: 0,
        url: 0
    });
    assert.equal(r.riskLevel, "low");
    assert.equal(r.score, 0);
});

test("04 確認詐騙資料優先警示", () => {
    const r = calculateHybridRisk({
        database: 90,
        confirmedDatabaseMatch: true
    });
    assert.equal(r.riskLevel, "high");
});

test("05 未確認資料不能直接觸發確認警示", () => {
    const r = calculateHybridRisk({ database: 90 });
    assert.equal(r.riskLevel, "medium");
    assert.equal(r.overrides.length, 0);
});

test("06 確認網址優先警示", () => {
    const r = calculateHybridRisk({
        url: 95,
        confirmedUrlMatch: true
    });
    assert.equal(r.riskLevel, "high");
});

test("07 政府歷史網址資料不直接判定高風險", () => {
    const r = calculateHybridRisk({ url: 60 });
    assert.equal(r.riskLevel, "medium");
});

test("08 AI 與心理分析不重複累加", () => {
    const r = calculateHybridRisk({
        ai: 100,
        psychology: 100
    });
    assert.equal(r.score, 25);
});

test("09 多因子高風險", () => {
    const r = calculateHybridRisk({
        database: 90,
        ai: 90,
        psychology: 90,
        keyword: 90,
        url: 90
    });
    assert.equal(r.riskLevel, "high");
});

test("10 拒絕超出範圍的分數", () => {
    assert.throws(() => calculateHybridRisk({ ai: 101 }));
    assert.throws(() => calculateHybridRisk({ ai: -1 }));
});

test("11 拒絕無效資料型態", () => {
    assert.throws(() => calculateHybridRisk({ ai: "90" }));
    assert.throws(() => calculateHybridRisk({ ai: NaN }));
});

test("12 保留心理分析強烈證據警示", () => {
    const features = emptyFeatures();
    features.financial.transfer = 4;

    const r = calculateHybridRisk({ features });
    assert.equal(r.riskLevel, "high");
    assert.ok(r.overrides.includes("HIGH_PSYCHOLOGICAL_RISK"));
});

test("13 回傳判斷依據及建議", () => {
    const r = calculateHybridRisk({ keyword: 80 });
    assert.equal(r.evidence[0].factor, "keyword");
    assert.ok(r.advice.length > 0);
    assert.equal(r.isProbability, false);
});

test("14 缺失與零分分開處理", () => {
    const r = calculateHybridRisk({
        database: 0,
        ai: null
    });
    assert.ok(r.missing.includes("ai"));
    assert.ok(!r.missing.includes("database"));
});

test("15 無分數的確認旗標不得觸發警示", () => {
    const r = calculateHybridRisk({
        confirmedDatabaseMatch: true
    });
    assert.equal(r.riskLevel, "unknown");
});

test("16 重複執行結果一致", () => {
    const input = { ai: 80, keyword: 70, url: 60 };
    assert.deepEqual(
        calculateHybridRisk(input),
        calculateHybridRisk(input)
    );
});
