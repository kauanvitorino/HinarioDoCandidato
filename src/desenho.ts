// Desenho da partitura com o Verovio (MusicXML -> SVG), o mesmo
// desenhador do app de transcrição e nas mesmas opções de folha
// (escala e espaçamentos). Roda no servidor, não no aparelho: a CSP
// da página do Space é script-src 'unsafe-inline' sem
// 'wasm-unsafe-eval', então o WebAssembly do Verovio não instancia no
// navegador ("Aborted(CompileError: WebAssembly.instantiate(): ...
// violates the following Content Security policy directive ...)",
// relatado pelo Kauan em 2026-12-21, com o player funcionando). A
// folha chega pronta em SVG pela action renderHymnSheet; rabiscos,
// clique no compasso, destaque e zoom continuam no cliente, sobre as
// mesmas coordenadas de viewBox de antes.
//
// A altura da página é uma só, alta, para rolar como papel na
// estante — os rabiscos, o clique no compasso e o destaque
// acompanham essa folha única. O zoom é por largura (CSS), sem
// redesenhar: a diagramação fica fixa e o rabisco continua grudado
// na nota em qualquer zoom.
import { VerovioToolkit } from "verovio/esm";
import type { HinoNotas } from "./base-hino";
import { gerarMusicXml, type DinamicaAutomatica } from "./musicxml";

export interface PaginaDesenhada {
  svg: string;
  largura: number; // unidades do viewBox do Verovio
  altura: number;
}

type Toolkit = {
  setOptions: (opcoes: Record<string, unknown>) => boolean;
  loadData: (dados: string) => boolean;
  getPageCount: () => number;
  renderToSVG: (pagina: number) => string;
};


// O módulo WASM do Verovio (7,4 MB) vai em 8 partes de texto em
// vendor/ (o push recusa o arquivo único): junta e importa como blob.
async function carregarCriadorModulo(): Promise<() => Promise<unknown>> {
  if (typeof window === "undefined") {
    const m = await import("verovio/wasm");
    return m.default as () => Promise<unknown>;
  }
  const base = import.meta.env.BASE_URL || "./";
  const partes = await Promise.all(
    [1, 2, 3, 4, 5, 6, 7, 8].map(async (i) => {
      const r = await fetch(`${base}vendor/verovio-parte-${i}.txt`);
      if (!r.ok) throw new Error("Não consegui carregar o desenhador.");
      return r.text();
    }),
  );
  const url = URL.createObjectURL(
    new Blob([partes.join("")], { type: "text/javascript" }),
  );
  try {
    const m = await import(/* @vite-ignore */ url);
    return m.default as () => Promise<unknown>;
  } finally {
    URL.revokeObjectURL(url);
  }
}

let toolkitPromise: Promise<Toolkit> | null = null;

async function carregarToolkit(): Promise<Toolkit> {
  if (!toolkitPromise) {
    toolkitPromise = (async () => {
      const criarModulo = await carregarCriadorModulo();
      const modulo = await criarModulo();
      return new VerovioToolkit(modulo as never) as unknown as Toolkit;
    })().catch((e: unknown) => {
      // não guarda a falha: a próxima abertura tenta carregar de novo
      toolkitPromise = null;
      throw e;
    });
  }
  return toolkitPromise;
}

// O toolkit é um só e loadData troca a partitura dele: desenhos em
// fila, um de cada vez, para duas aberturas simultâneas não se
// misturarem. Folha já desenhada fica em memória da instância (a base
// é fixa), então reabrir o hino não redesenha.
const cache = new Map<string, PaginaDesenhada[]>();
let fila: Promise<unknown> = Promise.resolve();

export function desenharFolha(
  numero: string,
  hino: HinoNotas,
  dinamicaAutomatica?: DinamicaAutomatica | null,
): Promise<PaginaDesenhada[]> {
  const chave = dinamicaAutomatica
    ? `${numero}:din:${dinamicaAutomatica.inicial}-${dinamicaAutomatica.climax ?? ""}`
    : numero;
  const pronta = cache.get(chave);
  if (pronta) return Promise.resolve(pronta);
  const trabalho = fila.then(async () => {
    const deNovo = cache.get(chave);
    if (deNovo) return deNovo;
    const tk = await carregarToolkit();
    tk.setOptions({
      pageWidth: 1400,
      // folha única alta: o hino inteiro numa página só (o maior, com
      // 56 compassos, cabe com folga); adjustPageHeight apara o resto
      pageHeight: 60000,
      scale: 42,
      breaks: "auto",
      adjustPageHeight: true,
      header: "none",
      footer: "none",
      spacingLinear: 0.25,
      spacingNonLinear: 0.6,
    });
    const ok = tk.loadData(gerarMusicXml(hino, dinamicaAutomatica));
    if (!ok) throw new Error("O desenhador não aceitou esta partitura.");
    const totalPaginas = Math.max(1, tk.getPageCount());
    const paginas: PaginaDesenhada[] = [];
    for (let p = 1; p <= totalPaginas; p++) {
      const svg = tk.renderToSVG(p);
      const viewBox = /viewBox="([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)"/.exec(svg);
      paginas.push({
        svg,
        largura: viewBox ? Number(viewBox[3]) : 14000,
        altura: viewBox ? Number(viewBox[4]) : 20000,
      });
    }
    cache.set(chave, paginas);
    return paginas;
  });
  fila = trabalho.catch(() => undefined);
  return trabalho;
}
