const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { once } = require("node:events");
const path = require("node:path");
const express = require("../voice/node_modules/express");
const wav = process.env.TEST_WAV;
async function check() {
  const { createApp, configuration } = await import("../voice/server.js");
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      ...(wav ? ["--use-file-for-fake-audio-capture=" + path.resolve(wav) + "%noloop"] : []),
    ],
  });
  let calls = 0;
  const config = configuration({ CHAT_BASE_URL: "https://example.org/v1", CHAT_MODEL: "mock" });
  const services = {
    voice: createApp(config, async () => {
      calls++;
      return Response.json({ choices: [{ message: { content: "收到" } }] });
    }),
  };
  for (const name of ["sorting", "foundry"]) {
    services[name] = express().use(express.static(path.resolve(__dirname, "..", name)));
  }
  try {
    for (const [name, app] of Object.entries(services)) {
      if (process.env.ONLY && !process.env.ONLY.split(",").includes(name)) continue;
      const server = app.listen(0, "127.0.0.1");
      await once(server, "listening");
      const origin = "http://127.0.0.1:" + server.address().port;
      const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
      const errors = [];
      page.setDefaultTimeout(9000);
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("response", (r) => {
        if (r.status() >= 400) errors.push(r.status() + " " + r.url());
      });
      await page.route("**/*", (route) =>
        route
          .request()
          .url()
          .startsWith(origin + "/")
          ? route.continue()
          : (errors.push("external request"), route.abort()),
      );
      const shot = async (label) => {
        if (process.env.SHOTS)
          await page.screenshot({ path: path.resolve(process.env.SHOTS, label + ".png") });
      };
      try {
        await page.goto(origin);
        await page.waitForTimeout(400);
        await shot(name);
        if (name === "voice") {
          if (wav) {
            await page.click("#voiceBtn");
            await page.waitForFunction(
              () => document.querySelector("#status").textContent.includes("已转写"),
              null,
              { timeout: 23000 },
            );
            assert.ok((await page.inputValue("#input")).length >= 2);
            console.log("Local transcript length", (await page.inputValue("#input")).length);
          } else await page.fill("#input", "hello");
          assert.equal(calls, 0);
          await page.click("#sendBtn");
          await page.waitForSelector(".message.assistant");
          assert.equal(calls, 1);
          await page.click("#clear");
          assert.equal(await page.locator(".message").count(), 0);
        } else if (name === "sorting") {
          for (const bin of "132132") {
            await page.keyboard.press("Space");
            await page.keyboard.press(bin);
            await page.waitForTimeout(300);
          }
          assert.equal(await page.innerText("#count"), "6");
          await page.click("#again");
          await page.click("#camera");
          await page.waitForFunction(
            () => document.querySelector("#camera").textContent.includes("摄像头模式"),
            null,
            { timeout: 18000 },
          );
          await page.waitForTimeout(1000);
          await page.click("#practice");
          assert.ok(await page.evaluate(() => !document.querySelector("#feed").srcObject));
        } else if (name === "foundry") {
          await page.click("#new");
          await page.fill("[name=title]", "Demo");
          await page.fill("[name=cost]", "320");
          await page.click("form .primary");
          await page.reload();
          assert.equal(await page.locator("article").count(), 2);
          await page.locator("article input").first().check();
          await page.locator("article input").last().check();
          await page.click("#compare");
          assert.ok((await page.innerText("table")).includes("Demo"));
          await page.click("#back");
          const file = {
            name: "trial.md",
            mimeType: "text/markdown",
            buffer: Buffer.from("# <img>\n> 主类型｜动作"),
          };
          await page.setInputFiles("#files", file);
          await page.getByText("<img>", { exact: true }).waitFor();
          assert.equal(await page.locator("article img").count(), 0);
          const event = page.waitForEvent("download");
          await page.click("#save");
          const backup = await event;
          await page.setInputFiles("#files", {
            name: "backup.json",
            mimeType: "application/json",
            buffer: require("node:fs").readFileSync(await backup.path()),
          });
          await page.getByText(/已新增 0 份/).waitFor();
          assert.equal(await page.locator("article").count(), 3);
        }
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(220);
        await shot(name + "-small");
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
        assert.deepEqual(errors, []);
        console.log(name, "OK");
      } catch (e) {
        console.log(name, errors, (await page.locator("body").innerText()).slice(-300));
        throw e;
      } finally {
        await page.close();
        server.close();
      }
    }
  } finally {
    await browser.close();
  }
}
check().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
