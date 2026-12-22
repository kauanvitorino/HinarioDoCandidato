// Versão GitHub Pages: sem servidor. Perfil, favoritos e rabiscos
// ficam no localStorage do aparelho; a coleção (486) vem embutida e a
// folha é desenhada no navegador pelo Verovio (WASM), carregado só ao
// abrir um hino.
import type { HinoNotas } from "./base-hino";

export interface Perfil {
  nome: string;
  email: string;
  instrumento: "violino" | "viola" | "violoncelo";
  nivel: "iniciante" | "intermediario" | "avancado" | "experiente";
  logado: boolean;
  laReferencia: number;
  corRabisco: string;
  ultimoHino: string | null;
}

interface EstadoLocal {
  profile: Perfil | null;
  favoritos: string[];
  rabiscos: Record<string, { tracos: string; atualizadoEm: string }>;
}

const CHAVE = "hinario-do-candidato:v1";

function ler(): EstadoLocal {
  try {
    const bruto = localStorage.getItem(CHAVE);
    if (bruto) return JSON.parse(bruto) as EstadoLocal;
  } catch { /* aparelho sem storage: segue vazio */ }
  return { profile: null, favoritos: [], rabiscos: {} };
}
function gravar(e: EstadoLocal) {
  try { localStorage.setItem(CHAVE, JSON.stringify(e)); } catch { /* idem */ }
}

let notasPromise: Promise<Record<string, HinoNotas>> | null = null;
function carregarNotas() {
  notasPromise ??= import("./assets/notas.json").then(
    (m) => m.default as unknown as Record<string, HinoNotas>,
  );
  return notasPromise;
}

export const api = {
  async getState(_args: Record<string, never>) {
    const e = ler();
    return {
      profile: e.profile,
      favoritos: e.favoritos,
      rabiscados: Object.entries(e.rabiscos)
        .filter(([, r]) => r.tracos !== "[]")
        .map(([hino, r]) => ({ hino, atualizadoEm: r.atualizadoEm })),
    };
  },
  async getHymnNotes(args: { numero: string }) {
    const notas = await carregarNotas();
    return { hino: notas[args.numero] ?? null };
  },
  async renderHymnSheet(args: {
    numero: string;
    dinamicaAutomatica?: {
      inicial: "ppp" | "pp" | "p" | "mp" | "mf" | "f" | "ff" | "fff";
      climax: "ppp" | "pp" | "p" | "mp" | "mf" | "f" | "ff" | "fff" | null;
    } | null;
  }) {
    const [notas, desenho] = await Promise.all([
      carregarNotas(),
      import("./desenho"),
    ]);
    const hino = notas[args.numero];
    if (!hino) throw new Error("Hino não encontrado na coleção.");
    return { paginas: await desenho.desenharFolha(args.numero, hino, args.dinamicaAutomatica ?? null) };
  },
  async saveProfile(args: {
    nome: string; email: string;
    instrumento: Perfil["instrumento"]; nivel: Perfil["nivel"];
  }) {
    const e = ler();
    e.profile = {
      ...args, logado: true,
      laReferencia: e.profile?.laReferencia ?? 440,
      corRabisco: e.profile?.corRabisco ?? "#d43a2f",
      ultimoHino: e.profile?.ultimoHino ?? null,
    };
    gravar(e);
    return { profile: e.profile };
  },
  async setLoggedIn(args: { logado: boolean }) {
    const e = ler();
    if (e.profile) { e.profile.logado = args.logado; gravar(e); }
    return { ok: true as const };
  },
  async updateSettings(args: Partial<Pick<Perfil,
    "instrumento" | "nivel" | "laReferencia" | "corRabisco">>) {
    const e = ler();
    if (e.profile) { Object.assign(e.profile, args); gravar(e); }
    return { ok: true as const };
  },
  async setLastHymn(args: { hino: string }) {
    const e = ler();
    if (e.profile) { e.profile.ultimoHino = args.hino; gravar(e); }
    return { ok: true as const };
  },
  async toggleFavorite(args: { hino: string; favorito: boolean }) {
    const e = ler();
    e.favoritos = args.favorito
      ? [...new Set([args.hino, ...e.favoritos])]
      : e.favoritos.filter((f) => f !== args.hino);
    gravar(e);
    return { ok: true as const };
  },
  async getScribbles(args: { hino: string }) {
    return { tracos: ler().rabiscos[args.hino]?.tracos ?? "[]" };
  },
  async saveScribbles(args: { hino: string; tracos: string }) {
    const e = ler();
    e.rabiscos[args.hino] = {
      tracos: args.tracos, atualizadoEm: new Date().toISOString(),
    };
    gravar(e);
    return { ok: true as const };
  },
};

export type ApiResponse<
  _T, K extends keyof typeof api,
> = Awaited<ReturnType<(typeof api)[K]>>;
