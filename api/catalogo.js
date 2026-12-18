// ============================================================
// Pré-visualização personalizada do link (Open Graph) — Material Escolar
// ============================================================
// O WhatsApp (e similares) não executa o JavaScript da página pra montar
// o card de pré-visualização do link — ele só lê o HTML puro que o
// servidor devolve na hora que alguém cola o link. Por isso essa função
// roda ANTES da página chegar no navegador: descobre o vendedor do link,
// busca o nome dele no Supabase, e troca o marcador __OG_TITLE__ pelo
// título pronto (ex: "Catálogo Material Escolar - Leonardo Nantes") dentro do
// HTML, antes de responder.
//
// Diferente do Havaianas/Nadir/Impala (que migraram de repositório-por-
// vendedor pra site único e por isso também olham um domínio antigo),
// o Material Escolar já nasceu como site único — o vendedor sempre vem
// só do parâmetro "v" na URL (?v=<slug>). Não existe tabela de domínio
// antigo pra consultar aqui.
//
// Link de UM produto (18/12/2026, igual ao Ofertas da Semana):
// ?v=<slug>&item=<código>. Aí a prévia mostra a foto do produto, o nome
// dele no título e o preço da área do vendedor na descrição. Com "&zero"
// (link sem preço) o preço não aparece. Se o produto não for achado (saiu
// do catálogo, está oculto...), cai na prévia normal — nunca trava a página.

const SUPABASE_URL = "https://eubbzefshftafjjcirna.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_GZ-duizLJSQSVcdYejzWGQ_wdNUu8vA";

const OG_DESC_PADRAO = "Facilite suas compras com o Catálogo de Material Escolar!";

const fs = require("fs");
const path = require("path");

async function consultarSupabase(caminho) {
  const resposta = await fetch(`${SUPABASE_URL}/rest/v1/${caminho}`, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    },
  });
  if (!resposta.ok) throw new Error(`Supabase respondeu ${resposta.status}`);
  return resposta.json();
}

async function buscarVendedor(slug) {
  const linhas = await consultarSupabase(
    "vendedores" +
      `?slug=eq.${encodeURIComponent(slug)}` +
      `&marca=eq.${encodeURIComponent("Material Escolar")}` +
      `&select=nome,area` +
      `&limit=1`
  );
  return linhas[0] || null;
}

// Mesmo critério do catálogo: só item ativo (não oculto) da área do vendedor.
async function buscarProduto(area, codigo) {
  const [linhas, fotos] = await Promise.all([
    consultarSupabase(
      "escolar_itens" +
        `?area=eq.${encodeURIComponent(area)}` +
        `&codigo=eq.${encodeURIComponent(codigo)}` +
        `&ativo=eq.true` +
        `&select=descricao,preco` +
        `&limit=1`
    ),
    consultarSupabase(
      "ofertas_fotos" +
        `?codigo=eq.${encodeURIComponent(codigo)}` +
        `&select=foto_url` +
        `&limit=1`
    ),
  ]);
  if (!linhas[0]) return null;
  return { ...linhas[0], foto_url: fotos[0]?.foto_url || null };
}

// 2343.4 -> "R$ 2.343,40" (sem depender do idioma do servidor)
function formatarPreco(valor) {
  const [inteiro, centavos] = Number(valor).toFixed(2).split(".");
  return `R$ ${inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${centavos}`;
}

function escaparHtml(texto) {
  return String(texto)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

module.exports = async (req, res) => {
  const htmlBase = fs.readFileSync(
    path.join(process.cwd(), "catalogo-base.html"),
    "utf-8"
  );

  let titulo = "Catálogo Material Escolar";
  let descricao = OG_DESC_PADRAO;
  // A imagem da capa precisa de endereço completo (com o domínio) pro
  // WhatsApp achar — monta a partir do próprio site, assim funciona com
  // qualquer nome que o Vercel der pro projeto.
  let imagem = `https://${req.headers.host}/assets/og-capa-material-escolar.jpg`;

  try {
    const url = new URL(req.url, `https://${req.headers.host}`);
    const slug = url.searchParams.get("v");
    const codigoItem = (url.searchParams.get("item") || "").trim();
    const semPreco = url.searchParams.has("zero");

    if (slug) {
      const vendedor = await buscarVendedor(slug);
      if (vendedor?.nome) titulo = `Catálogo Material Escolar - ${vendedor.nome}`;

      if (vendedor && codigoItem) {
        try {
          const produto = await buscarProduto(vendedor.area || "SC", codigoItem);
          if (produto) {
            const nomeCatalogo = titulo;
            titulo = produto.descricao;
            descricao = semPreco
              ? `Veja no catálogo: ${nomeCatalogo}`
              : `Por apenas: ${formatarPreco(produto.preco)} 💥 · ${nomeCatalogo}`;
            if (produto.foto_url) imagem = produto.foto_url;
          }
        } catch (erro) {
          console.error("[og:catalogo] Não consegui montar a prévia do produto:", erro);
        }
      }
    }
  } catch (erro) {
    // Qualquer falha (Supabase fora do ar, vendedor não encontrado, etc) —
    // não trava nada pro cliente, só devolve a página com o título padrão.
    console.error("[og:catalogo] Não consegui personalizar o título:", erro);
  }

  const html = htmlBase
    .replace(/__OG_TITLE__/g, escaparHtml(titulo))
    .replace(/__OG_DESC__/g, escaparHtml(descricao))
    .replace(/__OG_IMAGE__/g, escaparHtml(imagem));

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.status(200).send(html);
};
