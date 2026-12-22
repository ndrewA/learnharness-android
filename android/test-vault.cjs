const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const crypto = require("node:crypto");
const path = require("node:path");
const os = require("node:os");
const { fileStore } = require("../electron/chatgpt.cjs");

(async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "lh-vault-"));
    try {
        const file = path.join(dir, "chatgpt-credentials.json");
        const state = { version: 1, hostId: "test-private-host", activeId: null, registrations: [] };
        process.env.LH_ANDROID_VAULT = "1";
        assert.throws(() => fileStore(file));
        const slot = Symbol.for("lh.android.chatgpt.key");
        process[slot] = crypto.createSecretKey(crypto.randomBytes(32));
        const store = fileStore(file);
        await store.write(state);
        const first = await fs.readFile(file, "utf8");
        assert.ok(first.startsWith("LH1.") && !first.includes(state.hostId));
        assert.deepEqual(await fileStore(file).read(), state);
        await store.write(state);
        assert.notEqual(await fs.readFile(file, "utf8"), first);
        process[slot] = crypto.createSecretKey(crypto.randomBytes(32));
        await assert.rejects(fileStore(file).read());
        await fs.writeFile(file, JSON.stringify(state));
        await assert.rejects(store.read());
        console.log("Android ChatGPT credential tests passed");
    } finally { await fs.rm(dir, { recursive: true, force: true }); }
})().catch(err => { console.error(err); process.exitCode = 1; });
