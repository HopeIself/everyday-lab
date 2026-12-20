import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createApp, configuration } from "../voice/server.js";

const endpoint = { CHAT_MODEL: "mock", CHAT_BASE_URL: "https://example.org/api/v1" };
test("local-only default, explicit endpoint, no plaintext remote service", () => {
  assert.equal(configuration({}), null);
  assert.throws(() => configuration({ ...endpoint, CHAT_BASE_URL: "http://example.org" }));
  assert.throws(() => configuration({ ...endpoint, CHAT_BASE_URL: "https://example.org/?x=2" }));
  assert.equal(configuration(endpoint).url.pathname, "/api/v1/chat/completions");
});
test("only the selected service receives confirmed chat, not arbitrary history", async (t) => {
  let calls = 0;
  const server = createApp(configuration(endpoint), async (url, options) => {
    const { messages } = JSON.parse(options.body);
    assert.equal(messages.length, 3);
    assert.equal(messages[1].role, "user");
    assert.equal(messages[2].content, "hello");
    calls++;
    return Response.json({ choices: [{ message: { content: "world" } }] });
  }).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const post = (source, body) =>
    fetch(origin + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: source },
      body: JSON.stringify(body),
    });
  assert.equal((await post("https://example.org", { message: "quit" })).status, 403);
  assert.equal((await post(origin, {})).status, 400);
  assert.equal(calls, 0);
  const res = await post(origin, {
    message: "hello",
    history: [null, { role: "user", content: "earlier" }, { role: "system", content: "untrusted" }],
  });
  assert.deepEqual(await res.json(), { reply: "world" });
  assert.equal(calls, 1);
});
test("offline mode rejects chat and detects empty audio", async (t) => {
  const server = createApp(null).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const send = (path, type, body) =>
    fetch(origin + path, { method: "POST", headers: { Origin: origin, "Content-Type": type }, body });
  assert.equal((await send("/api/chat", "application/json", "{}")).status, 503);
  assert.equal(
    (await send("/api/transcribe?rate=16000", "application/octet-stream", new Uint8Array(12000))).status,
    422,
  );
  assert.equal((await fetch(origin + "/.env")).status, 404);
});
