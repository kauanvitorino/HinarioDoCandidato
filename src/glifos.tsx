// Símbolos musicais fora da partitura (unidade do andamento no
// cabeçalho/player e sustenido do afinador geral) desenhados com os
// MESMOS glifos da folha — Bravura do material da transcrição
// (glifos-bravura.ts), compostos como lá: cabeça + haste +
// bandeirola. Nada de caractere Unicode de fonte do celular, que
// sai torto ou como quadradinho conforme o aparelho.
//
// Coordenadas em unidades da fonte (espaço da pauta = 250), y para
// cima dentro da tela; o grupo interno vira para o SVG. O tamanho
// é em `em`, para o glifo acompanhar o texto ao redor.
import type { ReactNode } from "react";
import { GLIFOS_BRAVURA } from "./glifos-bravura";

type Caixa = [number, number, number, number];

function caminho(codigo: string, x = 0, y = 0) {
  const glifo = GLIFOS_BRAVURA[codigo];
  if (!glifo) return null;
  return <path d={glifo.d} transform={`translate(${x} ${y})`} />;
}

/** SVG inline dimensionado pela caixa, alinhado à linha do texto. */
function TelaInline({
  caixa,
  alturaEm,
  alinhamentoEm,
  children,
}: {
  caixa: Caixa;
  alturaEm: number;
  /** vertical-align em em (negativo desce abaixo da linha de base) */
  alinhamentoEm: number;
  children: ReactNode;
}) {
  const [minX, minY, maxX, maxY] = caixa;
  const larguraCaixa = Math.max(1, maxX - minX);
  const alturaCaixa = Math.max(1, maxY - minY);
  return (
    <svg
      aria-hidden
      viewBox={`${minX} ${-maxY} ${larguraCaixa} ${alturaCaixa}`}
      preserveAspectRatio="xMidYMid meet"
      className="inline-block shrink-0"
      style={{
        height: `${alturaEm}em`,
        width: `${(alturaEm * larguraCaixa) / alturaCaixa}em`,
        verticalAlign: `${alinhamentoEm}em`,
      }}
    >
      <g transform="scale(1,-1)" fill="currentColor">
        {children}
      </g>
    </svg>
  );
}

export type FiguraAndamento = "minima" | "seminima" | "colcheia";

const NOME_FIGURA: Record<FiguraAndamento, string> = {
  minima: "mínima",
  seminima: "semínima",
  colcheia: "colcheia",
};

// haste como na folha: 25 de largura, 875 de comprimento (3,5 espaços)
const HASTE_X = 283;
const HASTE_TOPO = 875;

/**
 * Unidade do andamento (mínima dos 2/2, semínima, colcheia dos
 * 6/8, semínima pontuada) composta dos glifos da folha: cabeça
 * E0A3/E0A4 + haste + bandeirola E240 + ponto de aumento.
 */
export function UnidadeAndamento({
  figura,
  pontuada = false,
}: {
  figura: FiguraAndamento;
  pontuada?: boolean;
}) {
  const cabeca = figura === "minima" ? "E0A3" : "E0A4";
  const comBandeirola = figura === "colcheia";
  const larguraFigura = comBandeirola ? 556 : 314;
  const caixa: Caixa = [
    -40,
    -190,
    larguraFigura + (pontuada ? 190 : 40),
    920,
  ];
  return (
    <>
      <TelaInline caixa={caixa} alturaEm={1.5} alinhamentoEm={-0.06}>
        {caminho(cabeca)}
        <rect x={HASTE_X} y={0} width={25} height={HASTE_TOPO} />
        {comBandeirola && caminho("E240", 280, HASTE_TOPO)}
        {pontuada && <circle cx={larguraFigura + 125} cy={0} r={50} />}
      </TelaInline>
      <span className="sr-only">
        {NOME_FIGURA[figura]}
        {pontuada ? " pontuada" : ""}
      </span>
    </>
  );
}

/** Sustenido (accidentalSharp E262) para o nome da nota no afinador. */
export function GlifoSustenido() {
  const glifo = GLIFOS_BRAVURA.E262;
  const caixa: Caixa = glifo?.caixa ?? [0, -339, 197, 355];
  return (
    <span
      className="inline-block"
      style={{ marginLeft: "0.02em", marginRight: "0.04em" }}
    >
      <TelaInline caixa={caixa} alturaEm={0.72} alinhamentoEm={-0.04}>
        {caminho("E262")}
      </TelaInline>
    </span>
  );
}
