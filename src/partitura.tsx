// Folha do hino desenhada pelo Verovio (igual ao app de transcrição),
// com a camada de rabisco livre por cima — como papel na estante. O
// desenho acontece no servidor (action renderHymnSheet) e chega em
// SVG: a CSP da página barra o WASM do Verovio no aparelho. Os traços
// vivem nas coordenadas da folha do Verovio (viewBox), então grudam
// nas notas em qualquer zoom; traços antigos, do desenhador anterior
// (largura 760), são convertidos proporcionalmente ao exibir.
import { useEffect, useRef, useState } from "react";
import { api } from "./api";

interface PaginaDesenhada {
  svg: string;
  largura: number; // unidades do viewBox do Verovio
  altura: number;
}

export interface Traco {
  cor: string;
  largura: number;
  pontos: [number, number][];
}

/** Caixa de texto sobre a folha, nas mesmas coordenadas do rabisco. */
export interface CaixaTexto {
  tipo: "texto";
  cor: string;
  x: number;
  y: number;
  texto: string;
}

export type Anotacao = Traco | CaixaTexto;

export const ehTexto = (a: Anotacao): a is CaixaTexto =>
  (a as CaixaTexto).tipo === "texto";

export type Ferramenta = "mover" | "caneta" | "texto" | "borracha";

const FONTE_TEXTO = 460;

interface CaixaCompasso {
  // coordenadas da camada de rabisco (viewBox da folha empilhada),
  // medidas na tela a partir dos retângulos reais dos compassos
  x: number;
  y: number;
  largura: number;
  altura: number;
  elemento: SVGGElement;
}

function caminhoTraco(traco: Traco): string {
  const pts = traco.pontos;
  if (pts.length === 0) return "";
  if (pts.length === 1) {
    const p = pts[0] ?? [0, 0];
    return `M ${p[0]} ${p[1]} L ${p[0] + 1} ${p[1]}`;
  }
  let d = `M ${pts[0]?.[0]} ${pts[0]?.[1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i] ?? [0, 0];
    const q = pts[i + 1] ?? p;
    d += ` Q ${p[0]} ${p[1]} ${(p[0] + q[0]) / 2} ${(p[1] + q[1]) / 2}`;
  }
  const ultimo = pts[pts.length - 1] ?? [0, 0];
  d += ` L ${ultimo[0]} ${ultimo[1]}`;
  return d;
}

/** Traço do desenhador antigo (folha de largura 760, largura 3.4):
 *  escala proporcional para a folha do Verovio, mantendo o lugar
 *  aproximado sobre a partitura. Traço novo já nasce nestas
 *  coordenadas (largura ~60) e passa direto. */
function tracoNaFolha(traco: Traco, larguraFolha: number): Traco {
  if (traco.largura >= 20) return traco;
  const fator = larguraFolha / 760;
  return {
    cor: traco.cor,
    largura: traco.largura * fator,
    pontos: traco.pontos.map(
      ([x, y]) => [x * fator, y * fator] as [number, number],
    ),
  };
}

export function Partitura({
  numero,
  vozDestaque,
  vozesAtivas,
  compassoAtual,
  tracos,
  tracoAtual,
  ferramenta,
  onInicioTraco,
  onPontoTraco,
  onFimTraco,
  onApagarTraco,
  onNovoTexto,
  onEditarTexto,
  onMoverTexto,
  onClicarCompasso,
  zoom,
  dinamicaAutomatica,
}: {
  numero: string;
  vozDestaque: number;
  vozesAtivas?: boolean[];
  compassoAtual: number;
  tracos: Anotacao[];
  tracoAtual: Traco | null;
  ferramenta: Ferramenta;
  onInicioTraco: (p: [number, number]) => void;
  onPontoTraco: (p: [number, number]) => void;
  onFimTraco: () => void;
  onApagarTraco: (indice: number) => void;
  /** Toque na folha com a ferramenta Texto: nova caixa naquele ponto. */
  onNovoTexto: (p: [number, number]) => void;
  /** Toque numa caixa de texto (sem arrastar): editar o texto. */
  onEditarTexto: (indice: number) => void;
  /** Arrastar uma caixa de texto para outro lugar da folha. */
  onMoverTexto: (indice: number, p: [number, number]) => void;
  /** Toque curto num compasso (ferramenta Mover): tocar a partir dele. */
  onClicarCompasso?: (indice: number) => void;
  zoom: number;
  /** Camada Dinâmica automática (sugestão pela expressão, mesma da
   *  Transcrição); null = folha limpa da base. */
  dinamicaAutomatica?: {
    inicial: "ppp" | "pp" | "p" | "mp" | "mf" | "f" | "ff" | "fff";
    climax: "ppp" | "pp" | "p" | "mp" | "mf" | "f" | "ff" | "fff" | null;
  } | null;
}) {
  const [paginas, setPaginas] = useState<PaginaDesenhada[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const folhaRef = useRef<HTMLDivElement>(null);
  const camadaRef = useRef<SVGSVGElement>(null);
  const [caixas, setCaixas] = useState<CaixaCompasso[]>([]);
  const caixasRef = useRef<CaixaCompasso[]>([]);
  const desenhando = useRef(false);
  const arrastandoTexto = useRef<{
    indice: number;
    inicio: [number, number];
    origem: [number, number];
    moveu: boolean;
  } | null>(null);
  const toque = useRef<{ x: number; y: number; t: number } | null>(null);

  // A folha só redesenha quando a camada muda de verdade: a chave é
  // texto (inicial-clímax), não o objeto — objeto novo a cada render
  // do pai (no play, a cada tempo) refazia a busca e a folha piscava
  // com Dinâmica automática marcada.
  const chaveDinamica = dinamicaAutomatica
    ? `${dinamicaAutomatica.inicial}-${dinamicaAutomatica.climax ?? ""}`
    : "";
  const desenhoDe = useRef<string | null>(null);
  useEffect(() => {
    let cancelado = false;
    // Trocar a camada (marcar/desmarcar a dinâmica) mantém a folha
    // atual na tela até o desenho novo chegar: nada de apagar para
    // "Desenhando…" — marcador e rolagem ficam onde estão. Só troca
    // de hino limpa a folha.
    if (desenhoDe.current !== numero) setPaginas(null);
    setErro(null);
    const [inicial, climax] = chaveDinamica.split("-");
    api
      .renderHymnSheet({
        numero,
        dinamicaAutomatica: chaveDinamica
          ? {
              inicial: inicial as NonNullable<
                typeof dinamicaAutomatica
              >["inicial"],
              climax: (climax || null) as NonNullable<
                typeof dinamicaAutomatica
              >["climax"],
            }
          : null,
      })
      .then(({ paginas: desenho }) => {
        if (!cancelado) {
          desenhoDe.current = numero;
          setPaginas(desenho);
        }
      })
      .catch((e: unknown) => {
        if (!cancelado) {
          setErro(
            e instanceof Error
              ? e.message
              : "Não consegui desenhar a partitura neste aparelho.",
          );
        }
      });
    return () => {
      cancelado = true;
    };
  }, [numero, tentativa, chaveDinamica]);

  const larguraFolha = paginas?.[0]?.largura ?? 14000;
  const alturaFolha = paginas
    ? paginas.reduce((s, p) => s + p.altura, 0)
    : 20000;

  // Mede os compassos do SVG do Verovio (na ordem da partitura) para
  // o clique-para-pular e o destaque durante a reprodução. A medida é
  // feita pelos retângulos reais na tela, convertidos para as
  // coordenadas da camada de rabisco: o getBBox() do Verovio vem nas
  // coordenadas locais do compasso, sem a margem da página
  // (translate(500, 500)) nem a escala da folha — era esse
  // deslocamento que fazia o clique nunca cair num compasso depois
  // da troca pelo Verovio (2026-12-16, "a interação sumiu de novo").
  const medirCaixas = (): CaixaCompasso[] => {
    const folha = folhaRef.current;
    if (!folha || !paginas) return [];
    const folhaRect = folha.getBoundingClientRect();
    if (folhaRect.width === 0 || folhaRect.height === 0) return [];
    const escalaX = larguraFolha / folhaRect.width;
    const escalaY = alturaFolha / folhaRect.height;
    const medidas: CaixaCompasso[] = [];
    folha
      .querySelectorAll<SVGGElement>("g.measure")
      .forEach((elemento) => {
        const r = elemento.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return;
        medidas.push({
          x: (r.left - folhaRect.left) * escalaX,
          y: (r.top - folhaRect.top) * escalaY,
          largura: r.width * escalaX,
          altura: r.height * escalaY,
          elemento,
        });
      });
    caixasRef.current = medidas;
    return medidas;
  };

  useEffect(() => {
    if (!paginas) {
      caixasRef.current = [];
      setCaixas([]);
      return;
    }
    setCaixas(medirCaixas());
    // medirCaixas lê paginas/largura/altura do fechamento atual
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paginas]);

  // Voz em destaque: as outras pautas esmaecem, como no desenhador
  // antigo. As pautas de cada compasso vêm na ordem das partes.
  useEffect(() => {
    const folha = folhaRef.current;
    if (!folha || !paginas) return;
    folha.querySelectorAll("g.measure").forEach((compasso) => {
      const pautas = compasso.querySelectorAll<SVGGElement>(
        ":scope > g.staff",
      );
      pautas.forEach((pauta, indice) => {
        pauta.style.opacity =
          vozesAtivas && !vozesAtivas[indice]
            ? "0.16"
            : vozDestaque === -1 || indice === vozDestaque
              ? "1"
              : "0.45";
      });
    });
  }, [paginas, vozDestaque, vozesAtivas]);

  // Acompanhar a folha durante a reprodução (só no modo Mover, para
  // não puxar a folha de quem está rabiscando): o sistema que está
  // tocando fica no TOPO da área visível, com margem — antes a folha
  // só rolava quando o compasso saía da área, e o sistema ia
  // descendo até ficar cortado atrás do player (pedido do Kauan,
  // 2026-12-16). Rola quando o sistema muda (compassos do mesmo
  // sistema têm o mesmo topo e não puxam a folha de novo); o espaço
  // depois da folha, em hino.tsx, deixa até o último sistema subir
  // ao topo. O destaque em si é desenhado na camada de rabisco
  // (retângulo translúcido sobre o compasso).
  const sistemaNoTopo = useRef<string | null>(null);
  useEffect(() => {
    if (compassoAtual < 0) {
      sistemaNoTopo.current = null;
      return;
    }
    const folha = folhaRef.current;
    if (!folha || !paginas) return;
    if (ferramenta !== "mover") return;
    const caixa =
      caixasRef.current[compassoAtual] ?? medirCaixas()[compassoAtual];
    if (!caixa) return;
    const area = folha.closest<HTMLElement>("[data-folha]");
    if (!area) return;
    // identidade do sistema: topo da caixa nas coordenadas da folha,
    // agrupado (o topo exato varia um pouco entre compassos do mesmo
    // sistema por causa de arcadas/arcos acima da pauta) + zoom, que
    // muda a posição na tela sem mudar a caixa
    const sistema = `${Math.round(caixa.y / 2500)}:${zoom}`;
    if (sistemaNoTopo.current === sistema) return;
    sistemaNoTopo.current = sistema;
    const f = area.getBoundingClientRect();
    const margem = 10;
    // O elemento guardado na caixa pode estar solto do DOM quando a
    // folha redesenha (retângulo zerado — era isso que impedia a
    // rolagem: o alvo saía negativo e a folha ficava no topo).
    // Mede o compasso de novo, na hora; se ainda assim vier zerado,
    // calcula pela caixa nas coordenadas da folha.
    const elementoAtual =
      folha.querySelectorAll<SVGGElement>("g.measure")[compassoAtual];
    const r = elementoAtual?.getBoundingClientRect();
    let alvo: number;
    if (r && r.height > 0) {
      alvo = area.scrollTop + (r.top - f.top) - margem;
    } else {
      const folhaRect = folha.getBoundingClientRect();
      alvo =
        area.scrollTop +
        (folhaRect.top - f.top) +
        (caixa.y / alturaFolha) * folhaRect.height -
        margem;
    }
    if (Math.abs(alvo - area.scrollTop) < 24) return;
    // salto direto na troca de sistema, como virar a página: a
    // rolagem suave era reiniciada a cada compasso e o sistema
    // tocando nunca chegava ao topo, ficando atrás do player
    area.scrollTo({ top: alvo, behavior: "auto" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paginas, compassoAtual, ferramenta, zoom]);

  const paraCoordenada = (
    e: React.PointerEvent,
  ): [number, number] | null => {
    const camada = camadaRef.current;
    if (!camada) return null;
    const rect = camada.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    return [
      ((e.clientX - rect.left) / rect.width) * larguraFolha,
      ((e.clientY - rect.top) / rect.height) * alturaFolha,
    ];
  };

  const podeDesenhar = (e: React.PointerEvent) =>
    ferramenta === "caneta" || e.pointerType === "pen";

  const aoDescer = (e: React.PointerEvent) => {
    if (ferramenta === "texto") {
      const p = paraCoordenada(e);
      if (p) onNovoTexto(p);
      return;
    }
    if (ferramenta === "mover" && e.pointerType !== "pen") {
      toque.current = { x: e.clientX, y: e.clientY, t: performance.now() };
    }
    if (ferramenta === "borracha" && e.pointerType !== "pen") return;
    if (!podeDesenhar(e)) return;
    const p = paraCoordenada(e);
    if (!p) return;
    desenhando.current = true;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    onInicioTraco(p);
  };
  const aoMover = (e: React.PointerEvent) => {
    const arrasto = arrastandoTexto.current;
    if (arrasto) {
      const p = paraCoordenada(e);
      if (p) {
        const dx = p[0] - arrasto.inicio[0];
        const dy = p[1] - arrasto.inicio[1];
        if (Math.hypot(dx, dy) > 90) arrasto.moveu = true;
        if (arrasto.moveu) {
          onMoverTexto(arrasto.indice, [
            arrasto.origem[0] + dx,
            arrasto.origem[1] + dy,
          ]);
        }
      }
      return;
    }
    if (!desenhando.current) return;
    const p = paraCoordenada(e);
    if (p) onPontoTraco(p);
  };
  const aoSoltar = (e: React.PointerEvent) => {
    const arrasto = arrastandoTexto.current;
    if (arrasto) {
      arrastandoTexto.current = null;
      if (!arrasto.moveu) onEditarTexto(arrasto.indice);
      return;
    }
    // toque curto sem arrastar = clicar no compasso para tocar dali
    // (arrastar continua sendo rolar a folha; a rolagem cancela o toque)
    if (toque.current && ferramenta === "mover" && onClicarCompasso) {
      const dx = e.clientX - toque.current.x;
      const dy = e.clientY - toque.current.y;
      const dt = performance.now() - toque.current.t;
      if (Math.hypot(dx, dy) < 10 && dt < 500) {
        const p = paraCoordenada(e);
        if (p) {
          let melhor = -1;
          let melhorDistancia = Number.POSITIVE_INFINITY;
          const lista =
            caixasRef.current.length > 0
              ? caixasRef.current
              : medirCaixas();
          lista.forEach((caixa, indice) => {
            const dentroX =
              p[0] >= caixa.x - 60 && p[0] <= caixa.x + caixa.largura + 60;
            const dentroY =
              p[1] >= caixa.y - 220 &&
              p[1] <= caixa.y + caixa.altura + 220;
            if (!dentroX || !dentroY) return;
            const distancia = Math.hypot(
              p[0] - (caixa.x + caixa.largura / 2),
              p[1] - (caixa.y + caixa.altura / 2),
            );
            if (distancia < melhorDistancia) {
              melhorDistancia = distancia;
              melhor = indice;
            }
          });
          if (melhor >= 0) onClicarCompasso(melhor);
        }
      }
    }
    toque.current = null;
    if (!desenhando.current) return;
    desenhando.current = false;
    onFimTraco();
  };
  const aoCancelar = () => {
    arrastandoTexto.current = null;
    toque.current = null;
    if (!desenhando.current) return;
    desenhando.current = false;
    onFimTraco();
  };

  if (!paginas) {
    return (
      <div className="px-4 py-16 text-center" role="status">
        {erro ? (
          <>
            <p className="text-neutral-700">
              Não consegui desenhar a folha ({erro}). O player continua
              funcionando.
            </p>
            <button
              type="button"
              onClick={() => setTentativa((t) => t + 1)}
              className="mt-4 rounded-full bg-neutral-900 px-5 py-2.5 font-medium text-white"
            >
              Tentar de novo
            </button>
          </>
        ) : (
          <p className="text-neutral-600">Desenhando a partitura…</p>
        )}
      </div>
    );
  }

  const caixaAtual =
    compassoAtual >= 0 ? caixas[compassoAtual] : undefined;

  return (
    <div
      ref={folhaRef}
      className="folha-verovio relative mx-auto"
      style={{ width: `${zoom * 100}%`, maxWidth: "none" }}
      role="img"
      aria-label="Partitura do hino"
    >
      {erro && (
        <div
          role="alert"
          className="absolute top-2 left-1/2 z-10 flex -translate-x-1/2 items-center gap-3 rounded-full bg-neutral-900/90 px-4 py-2 text-sm whitespace-nowrap text-white shadow-md"
        >
          <span>Não consegui atualizar a folha ({erro}).</span>
          <button
            type="button"
            onClick={() => setTentativa((t) => t + 1)}
            className="font-medium underline"
          >
            Tentar de novo
          </button>
        </div>
      )}
      {paginas.map((pagina, i) => (
        <div
          key={i}
          data-pagina={i}
          className="pagina-verovio"
          dangerouslySetInnerHTML={{ __html: pagina.svg }}
        />
      ))}
      {/* camada de rabisco por cima da folha */}
      <svg
        ref={camadaRef}
        viewBox={`0 0 ${larguraFolha} ${alturaFolha}`}
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full"
        style={{
          touchAction: ferramenta === "mover" ? "pan-x pan-y" : "none",
          cursor:
            ferramenta === "caneta"
              ? "crosshair"
              : ferramenta === "texto"
                ? "text"
                : ferramenta === "borracha"
                  ? "pointer"
                  : undefined,
        }}
        aria-hidden
        onPointerDown={aoDescer}
        onPointerMove={aoMover}
        onPointerUp={aoSoltar}
        onPointerCancel={aoCancelar}
      >
        {/* destaque do compasso tocando, sobre a folha */}
        {caixaAtual && (
          <rect
            data-destaque-compasso={compassoAtual}
            x={caixaAtual.x - 70}
            y={caixaAtual.y - 130}
            width={caixaAtual.largura + 140}
            height={caixaAtual.altura + 260}
            rx={90}
            fill="#c9a227"
            opacity={0.17}
            style={{ pointerEvents: "none" }}
          />
        )}
        {tracos.map((anotacao, i) => {
          if (ehTexto(anotacao)) {
            const linhas = anotacao.texto.split("\n");
            const larguraCaixa =
              Math.max(...linhas.map((l) => l.length), 1) *
                FONTE_TEXTO *
                0.52 +
              220;
            const alturaCaixa = linhas.length * FONTE_TEXTO * 1.25 + 180;
            return (
              <g
                key={i}
                style={{
                  pointerEvents:
                    ferramenta === "texto" || ferramenta === "borracha"
                      ? "all"
                      : "none",
                  cursor:
                    ferramenta === "borracha" ? "pointer" : "move",
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  if (ferramenta === "borracha") {
                    onApagarTraco(i);
                    return;
                  }
                  const p = paraCoordenada(e);
                  if (!p) return;
                  arrastandoTexto.current = {
                    indice: i,
                    inicio: p,
                    origem: [anotacao.x, anotacao.y],
                    moveu: false,
                  };
                  (e.target as Element).setPointerCapture?.(e.pointerId);
                }}
              >
                <rect
                  x={anotacao.x - 110}
                  y={anotacao.y - 90}
                  width={larguraCaixa}
                  height={alturaCaixa}
                  rx={90}
                  fill="#fff8dc"
                  fillOpacity={0.88}
                  stroke={anotacao.cor}
                  strokeWidth={26}
                />
                <text
                  x={anotacao.x}
                  y={anotacao.y + FONTE_TEXTO * 0.82}
                  fontSize={FONTE_TEXTO}
                  fontFamily="Georgia, 'Times New Roman', serif"
                  fill={anotacao.cor}
                  style={{ pointerEvents: "none" }}
                >
                  {linhas.map((linha, j) => (
                    <tspan
                      key={j}
                      x={anotacao.x}
                      dy={j === 0 ? 0 : FONTE_TEXTO * 1.25}
                    >
                      {linha || " "}
                    </tspan>
                  ))}
                </text>
              </g>
            );
          }
          const traco = tracoNaFolha(anotacao, larguraFolha);
          return (
            <g key={i}>
              {ferramenta === "borracha" && (
                <path
                  d={caminhoTraco(traco)}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={traco.largura * 4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ pointerEvents: "stroke", cursor: "pointer" }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onApagarTraco(i);
                  }}
                />
              )}
              <path
                d={caminhoTraco(traco)}
                fill="none"
                stroke={traco.cor}
                strokeWidth={traco.largura}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={0.92}
                style={{ pointerEvents: "none" }}
              />
            </g>
          );
        })}
        {tracoAtual && (
          <path
            d={caminhoTraco(tracoAtual)}
            fill="none"
            stroke={tracoAtual.cor}
            strokeWidth={tracoAtual.largura}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0.92}
            style={{ pointerEvents: "none" }}
          />
        )}
      </svg>
    </div>
  );
}
