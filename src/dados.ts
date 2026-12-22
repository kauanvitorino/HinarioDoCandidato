// Dados da coleção: base real do Hinário 5 (486 peças) gerada em
// scripts/gerar-dados.py a partir dos MusicXML do próprio usuário.
// O índice fica no cliente; as notas de cada hino vêm da action
// getHymnNotes ao abrir a peça, e a folha desenhada vem da action
// renderHymnSheet: o Verovio (WASM) roda no servidor porque a CSP da
// página do Space (script-src 'unsafe-inline', sem
// 'wasm-unsafe-eval') barra WebAssembly.instantiate no aparelho —
// era o erro "Não consegui desenhar a folha (Aborted(CompileError:
// ...))" de 2026-12-21, com o player funcionando. Os tipos e os
// ajudantes puros da base vivem em server/src/base-hino.ts, que o
// cliente e o servidor compartilham.
import indiceJson from "./assets/indice.json";
import type { Nota } from "./base-hino";

export type {
  Nota,
  Respiro,
  Barra,
  Rotulo,
  HinoNotas,
} from "./base-hino";
export {
  armadura,
  NOME_GRAU,
  temposDoCompasso,
  ticksDaFormula,
  formulaDoCompasso,
  duracaoDoCompasso,
  posicoesDosCompassos,
} from "./base-hino";


export interface HinoInfo {
  n: string; // "1".."480", "C-1".."C-6"
  t: string; // nome da composição
  c: string; // compositor
  bpm: number;
  faixa: string;
  unidade?: number; // ticks da unidade do andamento impresso, quando
  // difere do denominador da fórmula (720 = semínima pontuada)
  tom: string; // tonalidade
  oc: string[]; // ocasiões
  ex: string; // expressão
  formula: string; // fórmula de compasso inicial, ex. "6/8"
  compassos: number;
  // marca de revisão da base única (mesma da coleção da
  // Transcrição): "divergencia" ⚠ / "incerteza" ◐, só conferir
  rev?: "divergencia" | "incerteza";
  revNota?: string;
}

/** Dinâmica sugerida pelos materiais do Guia Musical, uniforme por
 *  expressão — mesma tabela do check "Dinâmica automática" da
 *  Transcrição (dados_hinos.csv, dinamica_sugerida). */
export const DINAMICA_SUGERIDA: Record<
  string,
  { inicial: string; climax: string | null; texto: string }
> = {
  "Veneração": { inicial: "mp", climax: "mf", texto: "mp a mf — som suave e reverente" },
  Solene: { inicial: "mf", climax: "f", texto: "mf a f — som cheio e sustentado" },
  Humildade: { inicial: "p", climax: "mp", texto: "p a mp — som doce e contido" },
  "Júbilo": { inicial: "f", climax: null, texto: "f — som vibrante e alegre" },
  Majestoso: { inicial: "f", climax: null, texto: "f — som grandioso e firme" },
  "Submissão": { inicial: "mp", climax: null, texto: "mp — som sereno e contido" },
};

export const INDICE = indiceJson as unknown as HinoInfo[];
export const infoPorNumero = new Map(INDICE.map((h) => [h.n, h]));

export const FORMULAS = [
  "4/4", "6/8", "3/4", "6/4", "9/8", "2/4", "2/2", "12/8", "9/4", "3/2",
];
export const TONALIDADES = [
  "Dó maior", "Sol maior", "Ré maior", "Lá maior", "Mi maior",
  "Fá maior", "Si bemol maior", "Mi bemol maior", "Lá bemol maior",
  "Ré bemol maior",
];
export const OCASIOES = [
  "Abertura", "Oração", "Palavra", "Testemunho", "Batismo",
  "Santa Ceia", "Funeral", "Encerramento", "Jovens e menores",
];
export const EXPRESSOES = [
  "Solene", "Júbilo", "Majestoso", "Veneração", "Humildade", "Submissão",
];

/** Afeto curto da teoria dos afetos por tonalidade — mesma forma
 *  fechada no app de transcrição (2026-12-21), a partir de
 *  ~/workspace/hinologia/afetos_mapa.csv e afetos_externos.csv
 *  (Mattheson; Lá bemol e Ré bemol fora das tabelas dele, pelo
 *  material de apoio). A expressão de cada peça (`ex`) é a tabela
 *  do Kauan (expressoes-tabela-kauan-2026-12-21.csv, conferida
 *  486/486 contra o índice). */
export const AFETO_POR_TONALIDADE: Record<string, string> = {
  "Dó maior": "Vigoroso e ousado",
  "Ré maior": "Penetrante e firme",
  "Mi maior": "Angústia profunda",
  "Fá maior": "Belos sentimentos (generoso)",
  "Sol maior": "Insinuante e falante",
  "Lá maior": "Lamentosa (triste)",
  "Si bemol maior": "Divertido e exuberante",
  "Mi bemol maior": "Comovente (choroso)",
  "Lá bemol maior": "Sombria (do túmulo)",
  "Ré bemol maior": "Dor e êxtase (escura)",
};

/** Cabeçalho discreto do hino, na ordem do impresso: faixa de BPM
 *  primeiro, depois a expressão da tabela e o afeto da tonalidade.
 *  Ex. hino 1: "56–66 · Veneração · Comovente (choroso)". */
export function cabecalhoHino(info: HinoInfo): string {
  return [info.faixa, info.ex, AFETO_POR_TONALIDADE[info.tom]]
    .filter(Boolean)
    .join(" · ");
}

export function ehJovensEMenores(n: string): boolean {
  const num = Number(n);
  return Number.isInteger(num) && num >= 431 && num <= 480;
}

export const VOZES = ["Soprano", "Contralto", "Tenor", "Baixo"] as const;
export const PARTES = [
  "Violino 1", "Violino 2", "Viola", "Violoncelo",
] as const;

/** Voz em destaque padrão conforme o instrumento do cadastro. */
export function vozDoInstrumento(inst: string): number {
  if (inst === "viola") return 2;
  if (inst === "violoncelo") return 3;
  return 0;
}

const SEMITONS = [0, 2, 4, 5, 7, 9, 11]; // Dó Ré Mi Fá Sol Lá Si
export function midiDaNota(nota: Nota): number {
  const [grau, alt, oitava] = nota;
  return 12 * (oitava + 1) + (SEMITONS[grau] ?? 0) + alt;
}
export function freqDoMidi(midi: number, laRef = 440): number {
  return laRef * Math.pow(2, (midi - 69) / 12);
}
