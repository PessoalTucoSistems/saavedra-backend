import nodemailer from "nodemailer";
import { env } from "../config/env.js";

let transporte = null;
const obterTransporte = () => {
  if (!env.smtp.host) return null;
  if (!transporte) {
    transporte = nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.porta,
      secure: env.smtp.seguro,
      auth: env.smtp.usuario ? { user: env.smtp.usuario, pass: env.smtp.senha } : undefined,
    });
  }
  return transporte;
};

export const emailConfigurado = () => Boolean(env.smtp.host);

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const modelo = ({ titulo, texto, link, botao }) => `<!doctype html><html><body style="margin:0;background:#f4f1ea;font-family:Georgia,'Times New Roman',serif;color:#1b1f27">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e6dfd0">
<tr><td style="background:#121722;padding:22px 32px;color:#d9bf8c;font-size:13px;letter-spacing:4px;text-transform:uppercase">Saavedra Advogados</td></tr>
<tr><td style="padding:32px">
<h1 style="margin:0 0 12px;font-size:22px;font-weight:normal;color:#121722">${esc(titulo)}</h1>
<p style="margin:0 0 24px;font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#4a4f5a">${esc(texto)}</p>
${link ? `<a href="${esc(link)}" style="display:inline-block;background:#121722;color:#f4f1ea;text-decoration:none;font-family:Arial,sans-serif;font-size:13px;padding:12px 22px;letter-spacing:1px">${esc(botao || "Abrir no sistema")}</a>` : ""}
</td></tr>
<tr><td style="padding:16px 32px;border-top:1px solid #efe9dc;font-family:Arial,sans-serif;font-size:11px;color:#8a8f99">Mensagem automática do sistema de contratos. Não responda este e-mail.</td></tr>
</table></td></tr></table></body></html>`;

// Falha de e-mail nunca derruba a operação: o aviso no sistema já foi gravado.
export const enviarEmail = async ({ para, assunto, titulo, texto, link, botao }) => {
  const t = obterTransporte();
  if (!t || !para) return false;
  try {
    await t.sendMail({ from: env.smtp.remetente, to: para, subject: assunto, text: `${titulo}\n\n${texto}${link ? `\n\n${link}` : ""}`, html: modelo({ titulo, texto, link, botao }) });
    return true;
  } catch (erro) {
    console.error("[email] falhou:", erro.message);
    return false;
  }
};
