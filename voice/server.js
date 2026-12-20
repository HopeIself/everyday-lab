import express from "express";
import { fileURLToPath, pathToFileURL } from "node:url";
import { addTranscriptionRoute } from "./transcription.js";

export function configuration(env) {
  const model = env.CHAT_MODEL?.trim();
  const base = env.CHAT_BASE_URL?.trim();
  if (!model && !base && !env.CHAT_API_KEY) return null;
  if (!model || !base) throw Error("请同时设置 CHAT_MODEL 和 CHAT_BASE_URL");
  const url = new URL(base);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !(url.protocol === "https:" || (local && url.protocol === "http:"))
  ) {
    throw Error("服务只接受 HTTPS 或本机 HTTP，不得包含用户信息、查询串或片段");
  }
  url.pathname = url.pathname.replace(/\/+$/, "") + "/chat/completions";
  return { url, model, key: env.CHAT_API_KEY?.trim() };
}

export function createApp(config, dispatch = fetch) {
  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    const host = req.headers.host;
    if (!["127.0.0.1:" + req.socket.localPort, "localhost:" + req.socket.localPort].includes(host))
      return res.sendStatus(403);
    if (req.method === "POST" && req.headers.origin !== "http://" + host) return res.sendStatus(403);
    res.set({
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy":
        "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'none'; object-src 'none'; base-uri 'none'",
      "Permissions-Policy": "camera=(), microphone=(self)",
    });
    next();
  });
  app.use(express.static(fileURLToPath(new URL("./public/", import.meta.url))));
  app.get("/api/status", (_, res) =>
    res.json(config ? { host: config.url.host, model: config.model } : {}),
  );
  addTranscriptionRoute(app);
  app.post("/api/chat", express.json({ limit: "96kb" }), async (req, res) => {
    if (!config) return res.status(503).json({ error: "本机尚未配置对话服务。" });
    const { message, history = [] } = req.body || {};
    if (
      typeof message !== "string" ||
      !message.trim() ||
      message.length > 8000 ||
      !Array.isArray(history)
    )
      return res.status(400).json({ error: "请输入 1 到 8000 个字符。" });
    const messages = [
      { role: "system", content: "请用简短自然的语言回答，适合语音朗读。" },
      ...history
        .slice(-8)
        .filter((m) => ["assistant", "user"].includes(m?.role) && typeof m.content === "string")
        .map(({ role, content }) => ({ role, content: content.slice(0, 2000) })),
      { role: "user", content: message.trim() },
    ];
    const headers = { "Content-Type": "application/json" };
    if (config.key) headers.Authorization = "Bearer " + config.key;
    try {
      const response = await dispatch(config.url, {
        method: "POST",
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(60000),
        body: JSON.stringify({ model: config.model, messages }),
      });
      if (!response.ok) throw Error();
      const result = await response.json();
      const reply = result.choices?.[0]?.message?.content;
      if (typeof reply !== "string" || !reply.trim()) throw Error();
      res.json({ reply: reply.slice(0, 16000) });
    } catch {
      res.status(502).json({ error: "模型服务返回错误，请检查本机配置和连接。" });
    }
  });
  app.use((err, req, res, next) =>
    res.status(err.status === 413 ? 413 : 400).json({ error: "请求格式或大小不符合要求。" }),
  );
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 8313);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("无效端口");
  createApp(configuration(process.env)).listen(port, "127.0.0.1", () =>
    console.log("http://127.0.0.1:" + port + "/"),
  );
}
