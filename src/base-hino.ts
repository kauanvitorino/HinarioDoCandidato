// Base pura de um hino (tipos e ajudantes de compasso), compartilhada
// entre o cliente (player, cabeçalho) e o servidor (MusicXML e desenho
// da folha com o Verovio). Fica no servidor porque o tsconfig do
// servidor não aceita importar de client/src, e o cliente importa
// daqui por caminho relativo.

/** Nota compacta: [grau 0-6 (Dó..Si) ou -1 pausa, alteração, oitava, duração
 *  (480 = semínima), tipo, flags, deslocamento?]. Flags: 1 pausa,
 *  2 ligadura-início, 4 ligadura-fim, 8 fermata, 16 respiração (marca da
 *  fonte; o ponto certo da vírgula é `respiros`), 32 ponto, 64 acorde da
 *  própria voz, 128 tercina, 256 arcada para baixo, 512 arcada para cima,
 *  1024 arco de frase-início, 2048 arco de frase-fim, 4096 acidente de
 *  cortesia a desenhar, 8192 segunda voz (tenor dobrado no violoncelo,
 *  como nas 3 pautas do Cordas impresso — revisão de 2026-12-16). O
 *  deslocamento (ticks) só aparece em nota de segunda voz cujo ataque
 *  não coincide com a nota principal anterior.
 *  Tipo: 0 semibreve, 1 mínima, 2 semínima, 3 colcheia, 4 semicolcheia. */
export type Nota = [
  number,
  number,
  number,
  number,
  number,
  number,
  (number | undefined)?,
];

/** Vírgula de respiração revisada: [compasso (0-based), tick dentro do
 *  compasso (480 = semínima), maior 1 / menor 0]. O ponto é onde a frase
 *  solta: desenho e pausa/fadeout do player saem daqui, não da flag 16. */
export type Respiro = [number, number, number];

export interface Barra {
  dupla?: 1;
  fim?: 1;
  repIni?: 1;
  repFim?: number;
  casa?: string;
  formula?: [number, number];
}

/** Rótulo impresso sobre a pauta: [compasso (0-based), tick, texto]
 *  — ex. andamento, asterisco e "Coro" do hino 82. */
export type Rotulo = [number, number, string];

export interface HinoNotas {
  fifths: number;
  formula: [number, number];
  din: string;
  partes: Nota[][][]; // [parte][compasso][nota]
  barras: Barra[];
  respiros: Respiro[];
  rotulos?: Rotulo[];
}

/** Alterações da armadura: grau -> alteração (-1, 0, 1). */
export function armadura(fifths: number): Map<number, number> {
  const ordemSustenidos = [3, 0, 4, 1, 5, 2, 6]; // Fá Dó Sol Ré Lá Mi Si
  const ordemBemois = [6, 2, 5, 1, 4, 0, 3]; // Si Mi Lá Ré Sol Dó Fá
  const mapa = new Map<number, number>();
  if (fifths > 0)
    for (let i = 0; i < fifths; i++) mapa.set(ordemSustenidos[i] ?? 0, 1);
  if (fifths < 0)
    for (let i = 0; i < -fifths; i++) mapa.set(ordemBemois[i] ?? 0, -1);
  return mapa;
}

export const NOME_GRAU = ["Dó", "Ré", "Mi", "Fá", "Sol", "Lá", "Si"];

/** Unidade de tempo (em ticks de 480/semínima) e tempos por compasso. */
export function temposDoCompasso(formula: [number, number]): {
  tempos: number;
  tickPorTempo: number;
} {
  const [num, den] = formula;
  const tickPorUnidade = (480 * 4) / den;
  // Compostos (6/8, 9/8, 12/8, 6/4, 9/4): o tempo é a unidade
  // pontuada, que vale três unidades — 6/8, tempo = semínima pontuada
  // (720 ticks), dois tempos fechando os 1440 do compasso.
  if ((num === 6 || num === 9 || num === 12) && den !== 2) {
    return { tempos: num / 3, tickPorTempo: tickPorUnidade * 3 };
  }
  return { tempos: num, tickPorTempo: tickPorUnidade };
}

/** Duração de um compasso cheio da fórmula, em ticks (480 = semínima). */
export function ticksDaFormula(formula: [number, number]): number {
  return (formula[0] * 1920) / formula[1];
}

/** Fórmula vigente num compasso (trocas reais ficam em `barras`). */
export function formulaDoCompasso(
  hino: HinoNotas,
  compasso: number,
): [number, number] {
  let formula = hino.formula;
  for (let m = 1; m <= compasso; m++) {
    const troca = hino.barras[m]?.formula;
    if (troca) formula = troca;
  }
  return formula;
}

/** Soma dos valores de um compasso escrito (igual nas 4 partes). */
export function duracaoDoCompasso(hino: HinoNotas, compasso: number): number {
  return Math.max(
    0,
    ...[0, 1, 2, 3].map((p) =>
      (hino.partes[p]?.[compasso] ?? [])
        .filter((n) => !(n[5] & (64 | 8192)))
        .reduce((s, n) => s + n[3], 0),
    ),
  );
}

/**
 * Posição métrica inicial de cada compasso escrito, em ticks dentro do
 * compasso cheio da fórmula (0 = tempo 1).
 *
 * A divisão em compassos é a do Hinário de Cordas impresso e da base
 * conferida (n_compassos, fórmula e trocas batem nas 486 peças): a frase
 * fecha num compasso incompleto e a seguinte entra noutro incompleto —
 * ex. hino 82 em 2/4, c.21 com 1 tempo e c.22 com 1 tempo. Juntos eles
 * fecham o compasso da fórmula, então a contagem não pode reiniciar no
 * tempo 1 a cada fragmento: c.21 é o tempo 1 e c.22 é o tempo 2. Esta
 * posição é a grade contínua de tempos através dos fragmentos, da
 * anacruse inicial (que entra no tempo que falta para fechar), do
 * compasso final complementar, das casas (alternativas começam na
 * mesma posição) e das trocas de fórmula. Barra dupla fecha seção: o
 * compasso seguinte entra como anacruse da seção nova ou no tempo 1.
 * Compasso que excede a fórmula (entrada da frase seguinte colada no
 * fim) também ressincroniza o seguinte.
 */
export function posicoesDosCompassos(hino: HinoNotas): number[] {
  const total = hino.partes[0]?.length ?? 0;
  const posicoes: number[] = [];
  if (total === 0) return posicoes;

  // Blocos de casa consecutivos são alternativas: todos começam na
  // mesma posição métrica (a da primeira casa).
  const inicioCasa = new Map<number, number>(); // início do bloco -> fim
  for (let i = 0; i < total; i++) {
    if (!hino.barras[i]?.casa) continue;
    let fim = i;
    for (let j = i; j < total; j++) {
      fim = j;
      if (hino.barras[j]?.repFim || hino.barras[j]?.fim) break;
      if (j > i && hino.barras[j]?.casa) {
        fim = j - 1;
        break;
      }
    }
    inicioCasa.set(i, fim);
  }
  const posicaoGrupoCasa = new Map<number, number>();
  let ultimoFimCasa = -2;

  const posicaoDeEntrada = (compasso: number): number => {
    const formula = formulaDoCompasso(hino, compasso);
    const cheio = ticksDaFormula(formula);
    const duracao = duracaoDoCompasso(hino, compasso);
    return duracao < cheio ? cheio - duracao : 0;
  };

  let pos = posicaoDeEntrada(0);
  for (let i = 0; i < total; i++) {
    if (inicioCasa.has(i)) {
      if (i === ultimoFimCasa + 1 && posicaoGrupoCasa.has(ultimoFimCasa)) {
        pos = posicaoGrupoCasa.get(ultimoFimCasa) ?? pos;
      }
      posicaoGrupoCasa.set(inicioCasa.get(i) ?? i, pos);
      ultimoFimCasa = inicioCasa.get(i) ?? i;
    }
    const formula = formulaDoCompasso(hino, i);
    const cheio = ticksDaFormula(formula);
    const duracao = duracaoDoCompasso(hino, i);
    pos %= cheio;
    // Compasso cheio fora da grade é o tempo 1 da frase nova (a frase
    // anterior fechou curta, sem fragmento complementar).
    if (duracao === cheio && pos !== 0) pos = 0;
    posicoes[i] = pos;
    if (i + 1 >= total) break;
    if (duracao > cheio) {
      // O excesso é a entrada da frase seguinte colada no fim deste
      // compasso; o seguinte já abre no tempo 1.
      pos = 0;
    } else if (hino.barras[i]?.dupla) {
      pos = posicaoDeEntrada(i + 1);
    } else {
      pos = (pos + duracao) % cheio;
    }
  }
  return posicoes;
}
