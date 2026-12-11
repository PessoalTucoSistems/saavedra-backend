import multer from "multer";
import { env } from "../config/env.js";

// Arquivos ficam em memória até irem para o banco (nunca tocam o disco do servidor).
const enviar = multer({ storage: multer.memoryStorage(), limits: { fileSize: env.uploadMaxMb * 1024 * 1024, files: 1, fields: 10, fieldSize: 200 * 1024 } });

export const umArquivo = (campo = "arquivo") => (req, res, next) =>
  enviar.single(campo)(req, res, (erro) => {
    if (!erro) {
      // Nome do arquivo chega em latin1 no multipart; converte para UTF-8 (acentos).
      if (req.file) req.file.originalname = Buffer.from(req.file.originalname, "latin1").toString("utf8");
      return next();
    }
    if (erro.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: `Arquivo maior que ${env.uploadMaxMb} MB.` });
    return res.status(400).json({ error: "Não foi possível receber o arquivo." });
  });
