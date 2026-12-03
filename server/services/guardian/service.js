"use strict";

const crypto = require("node:crypto");

function createGuardianService({
    now = Date.now
} = {}) {
    const codes = new Map();
    const pairs = new Map();
    const pairTokens = new Map();
    const pending = new Map();
    const cooldown = new Map();

    const TTL = 10 * 60 * 1000;
    const COOLDOWN = 5 * 60 * 1000;
    const LIMIT = 1000;

    function cleanup() {
        for (const [owner, item] of pending) {
            if (item.expiresAt <= now()) {
                pending.delete(owner);
            }
        }

        for (const [code, item] of codes) {
            if (item.expiresAt <= now()) {
                codes.delete(code);
            }
        }
    }

    function hasPending(userId) {
        return pending.has(userId) ||
            [...pending.values()].some(
                item => item.guardian === userId
            );
    }

    function getPairToken(userId) {
        return pairTokens.get(userId) || null;
    }

    function createCode(userId) {
        cleanup();

        if (hasPending(userId)) {
            return {
                ok: false,
                message: "已有待確認配對，請先完成或解除。"
            };
        }

        if (
            pairs.has(userId) ||
            [...pairs.values()].includes(userId)
        ) {
            return {
                ok: false,
                message: "您已有守護親友，請先解除守護。"
            };
        }

        const previousCodes = new Set();

        for (const [code, item] of codes) {
            if (item.owner === userId) {
                previousCodes.add(code);
                codes.delete(code);
            }
        }

        if (codes.size >= LIMIT) {
            return {
                ok: false,
                message: "目前配對服務忙碌，請稍後再試。"
            };
        }

        let code;

        do {
            code = String(
                crypto.randomInt(100000, 1000000)
            );
        } while (codes.has(code) || previousCodes.has(code));

        codes.set(code, {
            owner: userId,
            expiresAt: now() + TTL
        });

        return { ok: true, code };
    }

    function acceptCode(userId, code) {
        cleanup();

        const item = codes.get(code);

        if (!item) {
            return {
                ok: false,
                message: "配對碼無效或已過期。"
            };
        }

        if (item.owner === userId) {
            return {
                ok: false,
                message: "不能與自己配對。"
            };
        }

        if (
            pairs.has(item.owner) ||
            pairs.has(userId) ||
            [...pairs.values()].includes(userId) ||
            [...pairs.values()].includes(item.owner)
        ) {
            return {
                ok: false,
                message: "其中一方已有守護關係，請先解除。"
            };
        }

        if (pairs.size >= LIMIT) {
            return {
                ok: false,
                message: "守護服務已達容量上限。"
            };
        }

        if (pending.size >= LIMIT ||
            hasPending(item.owner) ||
            hasPending(userId)) {
            return {
                ok: false,
                message: "已有待確認配對，請先解除或稍後再試。"
            };
        }

        const confirmation = crypto.randomBytes(8)
            .toString("hex");

        pending.set(item.owner, {
            guardian: userId,
            confirmation,
            expiresAt: now() + TTL
        });
        codes.delete(code);

        for (const [key, value] of codes) {
            if (
                value.owner === userId ||
                value.owner === item.owner
            ) {
                codes.delete(key);
            }
        }

        return { ok: true, confirmation };
    }

    function confirmPair(userId, confirmation) {
        cleanup();

        const item = pending.get(userId);

        if (!item || item.confirmation !== confirmation) {
            return {
                ok: false,
                message: "確認碼錯誤或已過期。"
            };
        }

        const guardian = item.guardian;
        const occupied = id =>
            pairs.has(id) ||
            [...pairs.values()].includes(id);

        if (occupied(userId) ||
            occupied(guardian) ||
            pairs.size >= LIMIT) {
            pending.delete(userId);
            return {
                ok: false,
                message: "目前無法完成配對，請重新建立。"
            };
        }

        pairs.set(userId, guardian);
        pairTokens.set(
            userId,
            crypto.randomBytes(16).toString("hex")
        );
        pending.delete(userId);

        return { ok: true };
    }

    function status(userId) {
        cleanup();

        if (pending.has(userId) ||
            [...pending.values()].some(
                item => item.guardian === userId
            )) {
            return "配對等待確認中，尚未啟用通知。";
        }

        if (pairs.has(userId)) {
            return "已配對：您的文字、圖片、電話及 LINE 帳號高風險結果將通知親友。";
        }

        if ([...pairs.values()].includes(userId)) {
            return "已配對：您正在接收守護對象的高風險提醒。";
        }

        return "目前尚未建立守護關係。";
    }

    function unlink(userId) {
        for (const [owner, item] of pending) {
            if (owner === userId ||
                item.guardian === userId) {
                pending.delete(owner);
            }
        }

        let removed = false;

        for (const [owner, guardian] of pairs) {
            if (
                owner === userId ||
                guardian === userId
            ) {
                pairs.delete(owner);
                pairTokens.delete(owner);
                cooldown.delete(owner);
                removed = true;
            }
        }

        for (const [code, item] of codes) {
            if (item.owner === userId) {
                codes.delete(code);
            }
        }

        return removed;
    }

    async function notifyHighRisk(
        userId,
        report,
        send,
        expectedToken
    ) {
        if (
            !expectedToken ||
            expectedToken !== getPairToken(userId)
        ) {
            return { sent: false };
        }

        if (
            !(
                (report?.type === "imageAnalysis" &&
                 report.readable === true &&
                 report.riskLevel === "high") ||
                (report?.type === "textAnalysis" &&
                 report.readable === true &&
                 report.riskLevel === "high") ||
                (report?.type === "lookupResult" &&
                 ["電話查詢", "LINE ID 查詢"].includes(report.command) &&
                 report.level === "high")
            )
        ) {
            return { sent: false };
        }

        const guardian = pairs.get(userId);

        if (!guardian) {
            return { sent: false };
        }

        const last = cooldown.get(userId);

        if (
            last !== undefined &&
            now() - last < COOLDOWN
        ) {
            return { sent: false };
        }

        cooldown.set(userId, now());

        try {
            await send(
                guardian,
                "⚠️ 麥騙 AI Shield｜親友守護\n\n" +
                "您的守護對象進行的防詐查詢出現高風險提醒。\n\n" +
                "請主動聯繫家人，提醒暫停匯款及提供個人資料。\n\n" +
                "AI 判斷僅供參考，必要時請撥打165查證。"
            );

            return { sent: true };

        } catch {
            return {
                sent: false,
                failed: true
            };
        }
    }

    return {
        createCode,
        acceptCode,
        confirmPair,
        status,
        unlink,
        getPairToken,
        notifyHighRisk
    };
}

module.exports = {
    createGuardianService
};
