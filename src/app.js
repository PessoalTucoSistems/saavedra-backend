import express from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import { env } from "./config/env.js";
import { limitar } from "./middlewares/limite.js";
import authRoutes from "./routes/auth.routes.js";
import apiRoutes from "./routes/api.routes.js";
import iaRoutes from "./routes/ia.routes.js";
import { sequelize } from "./database/connection.js";
import { ErroHttp } from "./utils/http.js";

// Domínio de produção na Vercel e as prévias de deploy do mesmo projeto.
const RX_VERCEL = /^https:\/\/saavedra-frontend(-[a-z0-9-]+)?\.vercel\.app$/;
const avisadas = new Set();

export const origemPermitida = (origem) => {
  if (!origem) return true; // curl, health check
  const o = origem.toLowerCase();
  if (env.frontendUrls.includes(o) || RX_VERCEL.test(o)) return true;
  if (!env.producao && /^http:\/\/localhost:\d+$/.test(o)) return true;
  if (!avisadas.has(o)) {
    avisadas.add(o);
    console.warn(`[cors] origem recusada: ${origem} (FRONTEND_URL=${env.frontendUrls.join(",")})`);
  }
  return false;
};

export const criarApp = () => {
  const app = express();
  app.set("trust proxy", 1); // Render fica atrás de proxy: req.ip = IP real.
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(compression({ threshold: 1024 }));
  app.use(
    cors({
      origin: (origem, cb) => cb(null, origemPermitida(origem)),
      exposedHeaders: ["Content-Disposition"],
    }),
  );
  // O chat da IA leva o texto do contrato junto: limite maior só nessa rota.
  app.use((req, res, next) => (req.path === "/api/ia/chat" ? next() : express.json({ limit: "1mb" })(req, res, next)));

  app.get("/health", async (_req, res) => {
    try {
      await sequelize.query("SELECT 1");
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  app.use("/api", limitar({ chave: "api", janelaMs: 60_000, maximo: 300 }));
  app.use("/api/auth", authRoutes);
  app.use("/api/ia", express.json({ limit: "2mb" }), iaRoutes);
  app.use("/api", apiRoutes);

  app.use((_req, res) => res.status(404).json({ error: "Rota não encontrada." }));

  // eslint-disable-next-line no-unused-vars
  app.use((erro, req, res, _next) => {
    if (erro.type === "entity.parse.failed") return res.status(400).json({ error: "Requisição inválida." });
    if (erro.status && (erro.status < 500 || erro instanceof ErroHttp)) return res.status(erro.status).json({ error: erro.message, ...(erro.detalhes ? { detalhes: erro.detalhes } : {}) });
    if (erro.name === "SequelizeUniqueConstraintError") return res.status(409).json({ error: "Registro duplicado." });
    console.error(`[erro] ${req.method} ${req.originalUrl}:`, erro);
    return res.status(500).json({ error: "Erro interno. Tente novamente em instantes." });
  });

  return app;
};
