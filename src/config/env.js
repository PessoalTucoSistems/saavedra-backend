import dotenv from "dotenv";

dotenv.config();

// Todas as variáveis de ambiente passam por aqui: o resto do código nunca lê
// process.env direto. Segredo obrigatório ausente em produção derruba o boot.
const producao = process.env.NODE_ENV === "production";

const obrigatoria = (nome, padraoDev) => {
  const valor = process.env[nome];
  if (valor) return valor;
  if (producao) throw new Error(`Variável de ambiente ${nome} não definida.`);
  return padraoDev;
};

export const env = {
  producao,
  porta: Number(process.env.PORT || 3333),
  timezone: process.env.TZ || "America/Sao_Paulo",

  databaseUrl: process.env.DATABASE_URL || "",
  dbSsl: process.env.DB_SSL !== "false",
  db: {
    nome: process.env.DB_NAME || "saavedra_db",
    usuario: process.env.DB_USER || "postgres",
    senha: process.env.DB_PASSWORD || "postgres",
    host: process.env.DB_HOST || "localhost",
    porta: Number(process.env.DB_PORT || 5432),
  },

  jwtSecret: obrigatoria("JWT_SECRET", "dev-inseguro-troque-em-producao"),
  jwtExpiraEm: process.env.JWT_EXPIRES_IN || "12h",

  // Sem barra no final e em minúsculas: "https://x.vercel.app/" vira "https://x.vercel.app".
  frontendUrls: (process.env.FRONTEND_URL || "http://localhost:5173")
    .split(",")
    .map((u) => u.trim().replace(/\/+$/, "").toLowerCase())
    .filter(Boolean),

  // Tamanho máximo de cada arquivo enviado (MB).
  uploadMaxMb: Number(process.env.UPLOAD_MAX_MB || 20),

  // E-mail é opcional: sem SMTP_HOST os avisos ficam só no sistema (sino).
  smtp: {
    host: process.env.SMTP_HOST || "",
    porta: Number(process.env.SMTP_PORT || 587),
    usuario: process.env.SMTP_USER || "",
    senha: process.env.SMTP_PASS || "",
    seguro: process.env.SMTP_SECURE === "true",
    remetente: process.env.MAIL_FROM || "Saavedra Advogados <nao-responda@saavedraadvogados.com.br>",
  },

  // Assistente de IA (OpenAI). Sem OPENAI_API_KEY o assistente fica desligado.
  ia: {
    chave: process.env.OPENAI_API_KEY || "",
    modelo: process.env.OPENAI_MODEL || "gpt-4.1-mini",
    url: (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, ""),
    maxTokens: Number(process.env.OPENAI_MAX_TOKENS || 4000),
  },

  admin: {
    nome: process.env.ADMIN_NAME || "Administradora",
    email: process.env.ADMIN_EMAIL || "",
    senha: process.env.ADMIN_PASSWORD || "",
  },
};
