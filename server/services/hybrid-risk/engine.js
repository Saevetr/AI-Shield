"use strict";

const { calculateRisk } = require("../../risk-scoring");

const WEIGHTS = Object.freeze({
    database: 35,
    ai: 25,
    psychology: 20,
    keyword: 10,
    url: 10
});

const LABELS = {
    database: "詐騙資料庫",
    ai: "AI 語意分析",
    psychology: "心理操控分析",
    keyword: "可疑關鍵字",
    url: "網址風險"
};

function validateScore(value, name) {
    if (value === undefined || value === null) {
        return null;
    }

    if (
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        value < 0 ||
        value > 100
    ) {
        throw new Error("Invalid score: " + name);
    }

    return value;
}

function calculateHybridRisk(input = {}) {
    const scores = {};

    for (const key of Object.keys(WEIGHTS)) {
        scores[key] = validateScore(input[key], key);
    }

    let psychologyResult = null;

    if (input.features != null) {
        psychologyResult = calculateRisk(input.features);
        scores.psychology = psychologyResult.overallScore;
    }

    const evidence = [];
    const missing = [];

    let weightedScore = 0;
    let coverage = 0;

    for (const [key, weight] of Object.entries(WEIGHTS)) {
        const score = scores[key];

        if (score === null) {
            missing.push(key);
            continue;
        }

        coverage += weight;

        evidence.push({
            factor: key,
            label: LABELS[key],
            score,
            weight
        });

        if (key !== "ai" && key !== "psychology") {
            weightedScore += score * weight / 100;
        }
    }

    // AI 語意及心理分析可能來自相同模型，
    // 採較高的加權貢獻，不直接累加。
    const aiContribution = (scores.ai ?? 0) * 0.25;
    const psychologyContribution =
        (scores.psychology ?? 0) * 0.20;

    weightedScore += Math.max(
        aiContribution,
        psychologyContribution
    );

    // AI 與心理分析視為同一證據來源。
    if (scores.ai !== null && scores.psychology !== null) {
        coverage -= 20;
    }

    // 有效權重上限為80，轉換成0至100覆蓋率。
    const effectiveCoverage = Math.round(coverage / 80 * 100);

    const overrides = [];

    if (
        input.confirmedDatabaseMatch === true &&
        scores.database !== null &&
        scores.database >= 85
    ) {
        overrides.push("CONFIRMED_DATABASE_MATCH");
    }

    if (
        input.confirmedUrlMatch === true &&
        scores.url !== null &&
        scores.url >= 85
    ) {
        overrides.push("CONFIRMED_URL_MATCH");
    }

    if (psychologyResult?.riskLevel === "high") {
        overrides.push("HIGH_PSYCHOLOGICAL_RISK");
    }

    const highest = Math.max(
        0,
        ...Object.values(scores).filter(v => v !== null)
    );

    let riskLevel = "unknown";

    if (overrides.length > 0) {
        riskLevel = "high";
    } else if (weightedScore >= 55) {
        riskLevel = "high";
    } else if (
        weightedScore >= 25 ||
        highest >= 50 ||
        psychologyResult?.riskLevel === "medium"
    ) {
        riskLevel = "medium";
    } else if (coverage >= 60) {
        riskLevel = "low";
    }

    const advice = {
        high: [
            "暫停匯款及提供個人資料",
            "透過官方管道獨立查證",
            "必要時聯繫165反詐騙諮詢專線"
        ],
        medium: [
            "不要急著依照對方指示操作",
            "確認對方身分及訊息來源"
        ],
        low: [
            "目前未發現明顯高風險證據",
            "低風險不代表絕對安全"
        ],
        unknown: [
            "目前資訊不足，無法可靠判定",
            "請提供更多訊息或透過官方管道查證"
        ]
    };

    return {
        score: coverage === 0
            ? null
            : Math.round(weightedScore),
        riskLevel,
        coverage,
        effectiveCoverage,
        scoreMaximum: 80,
        normalizedScore: coverage === 0
            ? null
            : Math.round(weightedScore / 80 * 100),
        evidence,
        missing,
        overrides,
        psychology: psychologyResult,
        advice: advice[riskLevel],
        algorithmVersion: "hybrid-v1.0",
        isProbability: false
    };
}

module.exports = {
    WEIGHTS,
    calculateHybridRisk
};
