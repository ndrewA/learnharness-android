import puppeteer from "puppeteer-core";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const activity = readFileSync(new URL("./app/src/main/java/ai/learnharness/android/MainActivity.java", import.meta.url), "utf8");
const bridge = activity.split("const port=e.ports[0]; ")[1].split(" window.lhAndroidSaveText")[0];
const origin = "http://127.0.0.1:" + process.env.LH_TEST_PORT;
const browser = await puppeteer.launch({ channel: "chrome", args: ["--no-sandbox"] });
try {
	const page = await browser.newPage();
	await page.setViewport({ width: 360, height: 800, isMobile: true, hasTouch: true });
	await browser.setCookie({ name: "lh_android", value: process.env.LH_TEST_COOKIE, url: origin, httpOnly: true });
	await page.goto(origin, { waitUntil: "networkidle2" });
	const button = '[data-testid="attach-files"]';
	await page.waitForSelector(button, { visible: true });
	assert.equal(await page.$eval(button, el => el.getAttribute("aria-disabled")), "true");
	// Simulate only the native side. Run the actual injected port code after hydration.
	await page.evaluate(`(() => {
		const {port1:port, port2:native} = new MessageChannel();
		window.picks = 0;
		native.onmessage = event => {
			if (JSON.parse(event.data).action !== 'pick-files') return;
			window.picks++;
			native.postMessage(JSON.stringify({paths:window.picks === 1 ? [] : ['/data/user/0/ai.learnharness.android.personal/files/profile/Attachments/test/Anatomie 1.pdf']}));
		};
		${bridge}
	})()`);
	await page.waitForSelector(button + '[aria-disabled="false"]');
	await page.tap(button);
	await page.waitForFunction(() => window.picks === 1 && document.querySelector('[data-testid="attach-files"]').getAttribute("aria-disabled") === "false");
	assert.equal(await page.$('[data-file-path-input] [title$=".pdf"]'), null);
	await page.tap(button);
	await page.waitForSelector('[data-file-path-input] [title$="Anatomie 1.pdf"]', { visible: true });
	console.log("360px touch test passed: paperclip enabled, cancel, retry and PDF chip");
} finally {
	await browser.close();
}
