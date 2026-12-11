import crypto from "crypto";
import { Arquivo, ArquivoConteudo } from "../models/index.js";
import { erroHttp } from "../utils/http.js";

// Tipos aceitos, reconhecidos pelo conteúdo (assinatura do arquivo), não só pela extensão.
const TIPOS = {
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", assinatura: [0x50, 0x4b, 0x03, 0x04] },
  doc: { mime: "application/msword", assinatura: [0xd0, 0xcf, 0x11, 0xe0] },
  pdf: { mime: "application/pdf", assinatura: [0x25, 0x50, 0x44, 0x46] },
};

const extensao = (nome) => String(nome || "").toLowerCase().split(".").pop();

export const nomeSeguro = (nome) =>
  String(nome || "arquivo")
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(-200) || "arquivo";

// Confere extensão + assinatura. Devolve o tipo ("docx" | "doc" | "pdf").
export const validarArquivo = (arquivo, permitidos) => {
  if (!arquivo?.buffer?.length) throw erroHttp(400, "Selecione um arquivo.");
  const ext = extensao(arquivo.originalname);
  if (!permitidos.includes(ext)) {
    const lista = permitidos.map((p) => `.${p}`).join(", ");
    throw erroHttp(400, `Formato não aceito. Envie ${lista}.`);
  }
  const ok = TIPOS[ext].assinatura.every((byte, i) => arquivo.buffer[i] === byte);
  if (!ok) throw erroHttp(400, "O arquivo parece estar corrompido ou não corresponde à extensão.");
  return ext;
};

export const salvarArquivo = async ({ arquivo, tipo, contratoId, usuarioId }, transaction) => {
  const registro = await Arquivo.create(
    {
      nome: nomeSeguro(arquivo.originalname),
      mime: TIPOS[tipo].mime,
      tamanho: arquivo.buffer.length,
      sha256: crypto.createHash("sha256").update(arquivo.buffer).digest("hex"),
      contratoId,
      enviadoPorId: usuarioId,
    },
    { transaction },
  );
  await ArquivoConteudo.create({ arquivoId: registro.id, dados: arquivo.buffer }, { transaction });
  return registro;
};

export const lerConteudo = async (arquivoId) => {
  const c = await ArquivoConteudo.findByPk(arquivoId);
  if (!c) throw erroHttp(404, "Arquivo não encontrado.");
  return c.dados;
};
