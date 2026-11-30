"use strict";

const {
    calculateHybridRisk
} = require("./engine");

function calculateHybridRiskV2(input = {}) {
    const original = calculateHybridRisk(input);

    const scores = Object.fromEntries(
        original.evidence.map(item => [
            item.factor,
            item.score
        ])
    );

    const textEvidenceComplete =
        Number.isFinite(scores.ai) &&
        Number.isFinite(scores.psychology) &&
        Number.isFinite(scores.keyword) &&
        Number.isFinite(scores.url);

    const allObservedLow =
        original.evidence.every(
            item => item.score < 50
        );

    let riskLevel = original.riskLevel;
    let decisionReason = "ORIGINAL_DECISION";

    if (
        original.riskLevel === "unknown" &&
        original.overrides.length === 0 &&
        textEvidenceComplete &&
        allObservedLow
    ) {
        riskLevel = "low";
        decisionReason =
            "LOW_OBSERVED_TEXT_RISK";
    }

    return {
        ...original,
        riskLevel,
        originalRiskLevel: original.riskLevel,
        decisionReason,
        algorithmVersion: "hybrid-v2.0",
        advice: riskLevel === "low"
            ? [
                "目前已分析的訊息未發現明顯高風險證據",
                "低風險不代表安全，仍需查證對方身分"
            ]
            : original.advice
    };
}

module.exports = {
    calculateHybridRiskV2
};
