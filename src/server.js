import { env } from "./config/env.js";
import { criarApp } from "./app.js";
import { migrar } from "./database/migrate.js";
import { emailConfigurado } from "./services/emailService.js";

process.env.TZ = env.timezone;

const iniciar = async () => {
  await migrar();
  criarApp().listen(env.porta, () => console.log(`[api] Saavedra Advogados ouvindo na porta ${env.porta}`));
  if (!emailConfigurado()) console.log("[email] SMTP não configurado: avisos apenas no sistema.");
};

iniciar().catch((erro) => {
  console.error("[api] falha ao iniciar:", erro);
  process.exit(1);
});
