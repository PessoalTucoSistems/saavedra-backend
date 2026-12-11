import express from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import { env } from "./config/env.js";
import { limitar } from "./middlewares/limite.js";
import authRoutes from "./routes/auth.routes.js";
import apiRoutes from "./routes/api.routes.js";
import { sequelize } from "./database/connection.js";

export const criarApp = () => {
  const app = express();
  app.set("trust proxy", 1); // Render fica atrás de proxy: req.ip = IP real.
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(compression({ threshold: 1024 }));
  app.use(
    cors({
      origin: (origem, cb) => {
        if (!origem || env.frontendUrls.includes(origem) || (!env.producao && /^http:\/\/localhost:\d+$/.test(origem))) return cb(null, true);
        return cb(null, false);
      },
      exposedHeaders: ["Content-Disposition"],
    }),
  );
  app.use(express.json({ limit: "1mb" }));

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
  app.use("/api", apiRoutes);

  app.use((_req, res) => res.status(404).json({ error: "Rota não encontrada." }));

  // eslint-disable-next-line no-unused-vars
  app.use((erro, req, res, _next) => {
    if (erro.type === "entity.parse.failed") return res.status(400).json({ error: "Requisição inválida." });
    if (erro.status && erro.status < 500) return res.status(erro.status).json({ error: erro.message, ...(erro.detalhes ? { detalhes: erro.detalhes } : {}) });
    if (erro.name === "SequelizeUniqueConstraintError") return res.status(409).json({ error: "Registro duplicado." });
    console.error(`[erro] ${req.method} ${req.originalUrl}:`, erro);
    return res.status(500).json({ error: "Erro interno. Tente novamente em instantes." });
  });

  return app;
};
