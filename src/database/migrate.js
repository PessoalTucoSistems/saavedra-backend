import { fileURLToPath } from "url";
import bcrypt from "bcryptjs";
import { env } from "../config/env.js";
import { sequelize, Usuario } from "../models/index.js";
import { semearCampos } from "../services/campoService.js";

// alter: cria tabelas e colunas novas sem apagar dados.
export const migrar = async () => {
  await sequelize.authenticate();
  await sequelize.sync({ alter: true });
  await semearCampos();

  // Administradora inicial só quando não existe nenhuma (credenciais do .env).
  const { nome, email, senha } = env.admin;
  if (email && senha && !(await Usuario.count({ where: { papel: "ADMIN" } }))) {
    await Usuario.create({ nome, email, senhaHash: await bcrypt.hash(senha, 12), papel: "ADMIN", cargo: "Advogada titular", precisaTrocarSenha: false });
    console.log(`[migrate] administradora inicial criada: ${email}`);
  }
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  migrar()
    .then(() => {
      console.log("[migrate] banco atualizado.");
      return sequelize.close();
    })
    .catch((erro) => {
      console.error("[migrate] falhou:", erro);
      process.exit(1);
    });
}
