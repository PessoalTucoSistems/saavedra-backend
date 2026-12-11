import mammoth from "mammoth";
import sanitizeHtml from "sanitize-html";

const LIMPEZA = {
  allowedTags: ["p", "h1", "h2", "h3", "h4", "h5", "h6", "strong", "b", "em", "i", "u", "s", "ul", "ol", "li", "table", "thead", "tbody", "tr", "td", "th", "br", "sup", "sub", "a", "blockquote"],
  allowedAttributes: { a: ["href"], td: ["colspan", "rowspan"], th: ["colspan", "rowspan"] },
  allowedSchemes: ["http", "https", "mailto"],
  transformTags: { a: sanitizeHtml.simpleTransform("a", { rel: "noopener noreferrer", target: "_blank" }) },
};

// Extrai do .docx o texto (para o histórico de cláusulas) e uma prévia em HTML
// segura (para ler a minuta no navegador sem baixar). .doc antigo não tem
// extração: fica guardado, mas sem prévia nem comparação.
export const extrairDocumento = async (buffer, tipo) => {
  if (tipo !== "docx") return { texto: null, previaHtml: null };
  try {
    const [bruto, html] = await Promise.all([
      mammoth.extractRawText({ buffer }),
      mammoth.convertToHtml({ buffer }, { convertImage: mammoth.images.imgElement(() => ({ src: "" })) }),
    ]);
    return { texto: bruto.value.trim(), previaHtml: sanitizeHtml(html.value, LIMPEZA) };
  } catch (erro) {
    console.error("[documento] não foi possível ler o .docx:", erro.message);
    return { texto: null, previaHtml: null };
  }
};
