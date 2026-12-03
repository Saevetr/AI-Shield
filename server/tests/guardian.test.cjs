"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    createGuardianService
} = require("../services/guardian/service");

const high = {
    type: "imageAnalysis",
    readable: true,
    riskLevel: "high"
};

function setup() {
    let time = 1000000;
    const g = createGuardianService({
        now: () => time
    });

    const sent = [];

    const send = async (to, text) =>
        sent.push({to, text});

    function pair(a = "A", b = "B") {
        const invite = g.createCode(a);
        assert.ok(invite.ok);

        const accepted =
            g.acceptCode(b, invite.code);

        assert.ok(accepted.ok);

        assert.ok(
            g.confirmPair(a, accepted.confirmation).ok
        );

        return g.getPairToken(a);
    }

    return {
        g, sent, send, pair,
        advance: ms => { time += ms; }
    };
}

test("未配對不得通知", async () => {
    const {g, send} = setup();

    assert.equal(
        (await g.notifyHighRisk(
            "A", high, send, null
        )).sent,
        false
    );
});

test("未完成雙重確認不得通知", async () => {
    const {g, send} = setup();

    const invite = g.createCode("A");

    assert.ok(
        g.acceptCode("B", invite.code).ok
    );

    assert.equal(g.getPairToken("A"), null);

    assert.equal(
        (await g.notifyHighRisk(
            "A", high, send, null
        )).sent,
        false
    );
});

test("完成配對後通知正確親友", async () => {
    const {g, pair, sent, send} = setup();
    const token = pair();

    assert.ok(
        (await g.notifyHighRisk(
            "A", high, send, token
        )).sent
    );

    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, "B");
});

test("分析期間解除守護不得通知", async () => {
    const {g, pair, send, sent} = setup();
    const token = pair();

    g.unlink("A");

    assert.equal(
        (await g.notifyHighRisk(
            "A", high, send, token
        )).sent,
        false
    );

    assert.equal(sent.length, 0);
});

test("新親友不得收到舊分析結果", async () => {
    const {g, pair, send, sent} = setup();
    const oldToken = pair();

    g.unlink("A");

    const newToken = pair("A", "C");

    assert.notEqual(oldToken, newToken);

    assert.equal(
        (await g.notifyHighRisk(
            "A", high, send, oldToken
        )).sent,
        false
    );

    assert.equal(sent.length, 0);

    assert.ok(
        (await g.notifyHighRisk(
            "A", high, send, newToken
        )).sent
    );

    assert.equal(sent[0].to, "C");
});

test("同一親友重新配對也不能接收舊結果", async () => {
    const {g, pair, send} = setup();

    const oldToken = pair();

    g.unlink("A");

    const newToken = pair();

    assert.notEqual(oldToken, newToken);

    assert.equal(
        (await g.notifyHighRisk(
            "A", high, send, oldToken
        )).sent,
        false
    );
});

test("待確認期間雙方不能建立新配對", () => {
    const {g} = setup();

    const invite = g.createCode("A");

    assert.ok(
        g.acceptCode("B", invite.code).ok
    );

    assert.equal(g.createCode("A").ok, false);
    assert.equal(g.createCode("B").ok, false);

    const another = g.createCode("C");

    assert.equal(
        g.acceptCode("B", another.code).ok,
        false
    );
});

test("重新建立配對碼使舊碼失效", () => {
    const {g} = setup();

    const first = g.createCode("A");
    const second = g.createCode("A");

    assert.notEqual(first.code, second.code);

    assert.equal(
        g.acceptCode("B", first.code).ok,
        false
    );
});

test("親友可以取消待確認配對", () => {
    const {g} = setup();

    const invite = g.createCode("A");

    const accepted =
        g.acceptCode("B", invite.code);

    g.unlink("B");

    assert.equal(
        g.confirmPair(
            "A", accepted.confirmation
        ).ok,
        false
    );
});

test("確認碼過期後不能完成配對", () => {
    const {g, advance} = setup();

    const invite = g.createCode("A");

    const accepted =
        g.acceptCode("B", invite.code);

    advance(11 * 60 * 1000);

    assert.equal(
        g.confirmPair(
            "A", accepted.confirmation
        ).ok,
        false
    );
});

test("低風險及無法辨識圖片不通知", async () => {
    const {g, pair, send, sent} = setup();
    const token = pair();

    for (const report of [
        {...high, riskLevel: "low"},
        {...high, riskLevel: "medium"},
        {...high, readable: false},
        {...high, type: "textAnalysis", riskLevel: "low"},
        {...high, type: "textAnalysis", riskLevel: "medium"},
        {...high, type: "textAnalysis", readable: false},
        {type: "lookupResult", command: "電話查詢", level: "low"},
        {type: "lookupResult", command: "LINE ID 查詢", level: "medium"},
        {...high, type: "unknown"},
        "分析失敗"
    ]) {
        assert.equal(
            (await g.notifyHighRisk(
                "A", report, send, token
            )).sent,
            false
        );
    }

    assert.equal(sent.length, 0);
});


test("高風險文字分析通知親友", async () => {
    const {g, pair, send, sent} = setup();
    const token = pair();

    const result = await g.notifyHighRisk(
        "A", {...high, type: "textAnalysis"}, send, token
    );

    assert.equal(result.sent, true);
    assert.equal(sent.length, 1);
});

for (const command of ["電話查詢", "LINE ID 查詢"]) {
    test(`高風險${command}通知親友`, async () => {
        const {g, pair, send, sent} = setup();
        const token = pair();

        const result = await g.notifyHighRisk(
            "A",
            {type: "lookupResult", command, level: "high"},
            send,
            token
        );

        assert.equal(result.sent, true);
        assert.equal(sent.length, 1);
    });
}

test("五分鐘冷卻避免重複通知", async () => {
    const {g, pair, send, advance} = setup();
    const token = pair();

    assert.ok(
        (await g.notifyHighRisk(
            "A", high, send, token
        )).sent
    );

    assert.equal(
        (await g.notifyHighRisk(
            "A", high, send, token
        )).sent,
        false
    );

    advance(5 * 60 * 1000);

    assert.ok(
        (await g.notifyHighRisk(
            "A", high, send, token
        )).sent
    );
});

test("LINE 推播失敗不得回報成功", async () => {
    const {g, pair} = setup();
    const token = pair();

    const result = await g.notifyHighRisk(
        "A",
        high,
        async () => { throw new Error("mock"); },
        token
    );

    assert.equal(result.sent, false);
    assert.equal(result.failed, true);
});
