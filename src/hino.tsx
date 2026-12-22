// Tela do hino: partitura-papel para rabiscar + player com metrônomo.
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
Eraser,
Hand,
Minus,
Pause,
PenLine,
Play,
Plus,
Repeat,
SlidersHorizontal,
Star,
Trash2,
Type,
Undo2,
Volume2,
VolumeX,
} from "lucide-react";
import { api } from "./api";
import {
DINAMICA_SUGERIDA,
infoPorNumero,
temposDoCompasso,
VOZES,
PARTES,
type HinoNotas,
} from "./dados";
import { montarSequencia, Reprodutor } from "./audio";
import { UnidadeAndamento, type FiguraAndamento } from "./glifos";
import {
  Partitura,
  ehTexto,
  type Anotacao,
  type Ferramenta,
  type Traco,
} from "./partitura";

const CORES = ["#d43a2f", "#1d4ed8", "#15803d", "#7c2d12", "#111827"];

export function TelaHino({
  numero,
  vozInicial,
  corInicial,
  laRef,
}: {
  numero: string;
  vozInicial: number;
  corInicial: string;
  laRef: number;
}) {
  const info = infoPorNumero.get(numero);
  // notas vêm do servidor ao abrir (base no servidor, Verovio no
  // cliente — juntos no bundle estouravam o limite do arquivo)
  const notasQuery = useQuery({
    queryKey: ["hino-notas", numero],
    queryFn: () => api.getHymnNotes({ numero }),
    staleTime: Number.POSITIVE_INFINITY,
  });
  const hino = (notasQuery.data?.hino ?? null) as HinoNotas | null;
  const queryClient = useQueryClient();

  const [ferramenta, setFerramenta] = useState<Ferramenta>("mover");
  const [cor, setCor] = useState(corInicial);
  const [zoom, setZoom] = useState(1);
  const [tracos, setTracos] = useState<Anotacao[]>([]);
  // editor da caixa de texto: indice null = caixa nova no ponto tocado
  const [editandoTexto, setEditandoTexto] = useState<{
    indice: number | null;
    x: number;
    y: number;
    texto: string;
  } | null>(null);
  const [tracoAtual, setTracoAtual] = useState<Traco | null>(null);
  const [confirmarLimpar, setConfirmarLimpar] = useState(false);

  const [bpm, setBpm] = useState(info?.bpm ?? 72);
  // destaque (estrela) + vozes ligadas: tocar na voz tira ela do som
  const [destaque, setDestaque] = useState(vozInicial);
  const [ativas, setAtivas] = useState<boolean[]>([true, true, true, true]);
  const alternarVoz = (i: number) =>
    setAtivas((atual) => atual.map((a, j) => (j === i ? !a : a)));
  const [tocando, setTocando] = useState(false);
  const [metronomo, setMetronomo] = useState(true);
  const [contagem, setContagem] = useState(true);
  const [loop, setLoop] = useState(false);
  const [compassoAtual, setCompassoAtual] = useState(-1);
  const [tempoAtual, setTempoAtual] = useState(-1);
  const [opcoesAbertas, setOpcoesAbertas] = useState(false);
  // Dinâmica automática: mesma sugestão da coleção da Transcrição
  // (pela expressão); desmarcar só esconde a camada da folha
  const [dinamicaAutomatica, setDinamicaAutomatica] = useState(false);
  const sugestaoDinamica = info ? DINAMICA_SUGERIDA[info.ex] : undefined;
  // Objeto estável: montado inline no JSX, ele nascia novo a cada
  // render — e no play cada tempo/compasso re-renderiza, então a
  // folha era buscada e redesenhada de novo a cada tempo (a
  // partitura piscando com Dinâmica automática marcada).
  const camadaDinamica = useMemo(
    () =>
      dinamicaAutomatica && sugestaoDinamica
        ? {
            inicial: sugestaoDinamica.inicial as "mp",
            climax: sugestaoDinamica.climax as "mf" | null,
          }
        : null,
    [dinamicaAutomatica, sugestaoDinamica],
  );
  const [deCompasso, setDeCompasso] = useState(1);
  const [ateCompasso, setAteCompasso] = useState(0); // 0 = até o fim
  const reprodutor = useRef(new Reprodutor());
  const ordemRef = useRef<number[]>([]);
  // mudo/destaque valem na hora, mesmo tocando (canal por parte)
  useEffect(() => {
    reprodutor.current.atualizarVozes(destaque, ativas);
  }, [destaque, ativas]);

  const rabiscosQuery = useQuery({
    queryKey: ["rabiscos", numero],
    queryFn: () => api.getScribbles({ hino: numero }),
  });
  useEffect(() => {
    if (rabiscosQuery.data) {
      try {
        const parsed = JSON.parse(rabiscosQuery.data.tracos) as Anotacao[];
        setTracos(Array.isArray(parsed) ? parsed : []);
      } catch {
        setTracos([]);
      }
    }
  }, [rabiscosQuery.data]);

  const salvar = useMutation({
    mutationFn: (novos: Anotacao[]) =>
      api.saveScribbles({ hino: numero, tracos: JSON.stringify(novos) }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["estado"] }),
  });
  const salvarRef = useRef(salvar.mutate);
  salvarRef.current = salvar.mutate;
  const timerSalvar = useRef<number | null>(null);
  const agendarSalvar = (novos: Anotacao[]) => {
    if (timerSalvar.current) window.clearTimeout(timerSalvar.current);
    timerSalvar.current = window.setTimeout(
      () => salvarRef.current(novos),
      600,
    );
  };

  useEffect(() => {
    api.setLastHymn({ hino: numero }).catch(() => undefined);
    return () => reprodutor.current.parar(false);
  }, [numero]);

  const totalCompassos = hino?.partes[0]?.length ?? 0;
  const temposIniciais = useMemo(
    () => (hino ? temposDoCompasso(hino.formula).tempos : 4),
    [hino],
  );
  // Bolinhas seguem a contagem real: fragmento de frase que começa no
  // tempo 2 acende a segunda bolinha, e troca de fórmula muda a fileira.
  const [tempos, setTempos] = useState(temposIniciais);
  useEffect(() => {
    setTempos(temposIniciais);
  }, [temposIniciais]);

  if (!info) {
    return <p className="p-6 text-center">Hino não encontrado.</p>;
  }
  if (notasQuery.isPending) {
    return (
      <p className="p-6 text-center font-serif text-xl" role="status">
        Abrindo o hino…
      </p>
    );
  }
  if (notasQuery.isError || !hino) {
    return (
      <div className="flex flex-col items-center gap-3 p-6 text-center">
        <p>Não consegui carregar as notas deste hino.</p>
        <button
          type="button"
          onClick={() => notasQuery.refetch()}
          className="rounded-full bg-[var(--accent)] px-5 py-2.5 font-medium text-[var(--on-accent)]"
        >
          Tentar de novo
        </button>
      </div>
    );
  }

  const parar = () => {
    reprodutor.current.parar(false);
    setTocando(false);
    setCompassoAtual(-1);
    setTempoAtual(-1);
    setTempos(temposIniciais);
  };

  // O andamento impresso é na unidade do denominador da fórmula
  // (6/8: colcheia; 2/2: mínima), salvo quando o impresso marca outra
  // unidade (info.unidade em ticks; 720 = semínima pontuada, hinos
  // 63/65). O player trabalha em semínimas/min.
  const unidadeTicks = info?.unidade ?? 1920 / hino.formula[1];
  const bpmSeminima = (bpm * unidadeTicks) / 480;
  // glifo Bravura da unidade (material da transcrição), nunca
  // caractere de fonte do celular; a figura sai dos ticks da
  // unidade (960 mínima, 720 semínima pontuada, 480 semínima,
  // 240 colcheia) — cobre o 224, 2/2 com unidade de semínima
  const pontuada = unidadeTicks === 720;
  const figuraAndamento: FiguraAndamento =
    unidadeTicks >= 960
      ? "minima"
      : unidadeTicks <= 240
        ? "colcheia"
        : "seminima";

  const iniciar = (de: number, comContagem: boolean) => {
    const ate =
      ateCompasso > 0 && ateCompasso - 1 >= de
        ? ateCompasso - 1
        : Number.POSITIVE_INFINITY;
    const seq = montarSequencia(hino, de, ate, bpmSeminima);
    ordemRef.current = seq.ordem;
    setTocando(true);
    reprodutor.current.tocar(seq, {
      bpm: bpmSeminima,
      vozDestaque: destaque,
      vozesAtivas: ativas,
      metronomo,
      contagem: comContagem && contagem,
      loop,
      laRef,
      onProgresso: (ocorrencia, tempo, temposDoTrecho) => {
        setCompassoAtual(
          ocorrencia >= 0 ? (ordemRef.current[ocorrencia] ?? -1) : -1,
        );
        setTempoAtual(tempo);
        setTempos(temposDoTrecho);
      },
      onFim: () => {
        setTocando(false);
        setCompassoAtual(-1);
        setTempoAtual(-1);
        setTempos(temposIniciais);
      },
    });
  };

  const tocar = () => {
    if (tocando) {
      parar();
      return;
    }
    iniciar(Math.max(0, deCompasso - 1), true);
  };

  // clicar num compasso toca a partir dele — tocando, pula pra lá na hora
  const clicarCompasso = (indice: number) => {
    setDeCompasso(indice + 1);
    iniciar(indice, false);
  };

  // traços nas coordenadas da folha do Verovio (largura 14000):
  // largura ~60 e respiro de ~40 entre pontos equivalem ao traço do
  // desenhador antigo na tela
  const inicioTraco = (p: [number, number]) =>
    setTracoAtual({ cor, largura: 60, pontos: [p] });
  const pontoTraco = (p: [number, number]) =>
    setTracoAtual((atual) => {
      if (!atual) return atual;
      const ultimo = atual.pontos[atual.pontos.length - 1];
      if (
        ultimo &&
        Math.hypot(p[0] - ultimo[0], p[1] - ultimo[1]) < 40
      ) {
        return atual;
      }
      return { ...atual, pontos: [...atual.pontos, p] };
    });
  const fimTraco = () => {
    if (!tracoAtual) return;
    const novos = [...tracos, tracoAtual];
    setTracos(novos);
    setTracoAtual(null);
    agendarSalvar(novos);
  };
  const apagarTraco = (indice: number) => {
    const novos = tracos.filter((_, i) => i !== indice);
    setTracos(novos);
    agendarSalvar(novos);
  };
  const novoTexto = (p: [number, number]) =>
    setEditandoTexto({ indice: null, x: p[0], y: p[1], texto: "" });
  const editarTexto = (indice: number) => {
    const caixa = tracos[indice];
    if (caixa && ehTexto(caixa)) {
      setEditandoTexto({
        indice,
        x: caixa.x,
        y: caixa.y,
        texto: caixa.texto,
      });
    }
  };
  const moverTexto = (indice: number, p: [number, number]) => {
    const novos = tracos.map((a, i) =>
      i === indice && ehTexto(a) ? { ...a, x: p[0], y: p[1] } : a,
    );
    setTracos(novos);
    agendarSalvar(novos);
  };
  const salvarTexto = () => {
    if (!editandoTexto) return;
    const texto = editandoTexto.texto.trim();
    let novos: Anotacao[];
    if (!texto) {
      novos =
        editandoTexto.indice === null
          ? tracos
          : tracos.filter((_, i) => i !== editandoTexto.indice);
    } else if (editandoTexto.indice === null) {
      novos = [
        ...tracos,
        {
          tipo: "texto" as const,
          cor,
          x: editandoTexto.x,
          y: editandoTexto.y,
          texto,
        },
      ];
    } else {
      novos = tracos.map((a, i) =>
        i === editandoTexto.indice && ehTexto(a)
          ? { ...a, texto, cor }
          : a,
      );
    }
    setTracos(novos);
    setEditandoTexto(null);
    agendarSalvar(novos);
  };
  const apagarTextoEditando = () => {
    if (!editandoTexto || editandoTexto.indice === null) {
      setEditandoTexto(null);
      return;
    }
    const novos = tracos.filter((_, i) => i !== editandoTexto.indice);
    setTracos(novos);
    setEditandoTexto(null);
    agendarSalvar(novos);
  };
  const desfazer = () => {
    const novos = tracos.slice(0, -1);
    setTracos(novos);
    agendarSalvar(novos);
  };
  const limpar = () => {
    setTracos([]);
    setConfirmarLimpar(false);
    agendarSalvar([]);
  };

  const botaoFerramenta = (
    f: Ferramenta,
    rotulo: string,
    Icone: typeof Hand,
  ) => (
    <button
      type="button"
      aria-label={rotulo}
      title={rotulo}
      aria-pressed={ferramenta === f}
      onClick={() => setFerramenta(f)}
      className={`flex h-9 w-9 items-center justify-center rounded-full ${
        ferramenta === f
          ? "bg-[var(--accent)] text-[var(--on-accent)]"
          : ""
      }`}
    >
      <Icone size={17} />
    </button>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* partitura dominante: folha de ponta a ponta, ferramentas em
          trilho de ícones à esquerda, cores em bolinhas à direita */}
      <div className="relative min-h-0 flex-1">
        <div data-folha className="absolute inset-0 overflow-auto bg-white">
          <div className="folha mx-auto w-full">
            <Partitura
              numero={numero}
              vozDestaque={destaque}
              vozesAtivas={ativas}
              compassoAtual={compassoAtual}
              tracos={tracos}
              tracoAtual={tracoAtual}
              ferramenta={ferramenta}
              onInicioTraco={inicioTraco}
              onPontoTraco={pontoTraco}
              onFimTraco={fimTraco}
              onApagarTraco={apagarTraco}
              onNovoTexto={novoTexto}
              onEditarTexto={editarTexto}
              onMoverTexto={moverTexto}
              onClicarCompasso={clicarCompasso}
              zoom={zoom}
              dinamicaAutomatica={camadaDinamica}
            />
          </div>
          {/* respiro depois da folha: o último sistema sobe ao topo
              da área visível em vez de ficar atrás do player */}
          <div aria-hidden className="h-[55dvh] bg-[var(--bg)]" />
        </div>

        {/* trilho de ferramentas */}
        <div className="absolute top-2 left-2 z-10 flex flex-col items-center gap-1 rounded-full bg-[var(--surface)]/90 p-1 shadow-md backdrop-blur">
          {botaoFerramenta("mover", "Mover", Hand)}
          {botaoFerramenta("caneta", "Rabiscar", PenLine)}
          {botaoFerramenta("texto", "Escrever texto", Type)}
          {botaoFerramenta("borracha", "Borracha", Eraser)}
          <button
            type="button"
            aria-label="Desfazer última anotação"
            title="Desfazer última anotação"
            onClick={desfazer}
            disabled={tracos.length === 0}
            className="flex h-9 w-9 items-center justify-center rounded-full disabled:opacity-35"
          >
            <Undo2 size={17} />
          </button>
          <button
            type="button"
            aria-label="Apagar todas as anotações"
            title="Apagar todas as anotações"
            onClick={() => setConfirmarLimpar(true)}
            disabled={tracos.length === 0}
            className="flex h-9 w-9 items-center justify-center rounded-full disabled:opacity-35"
          >
            <Trash2 size={17} />
          </button>
          <span aria-hidden className="h-px w-5 bg-[var(--border)]" />
          <button
            type="button"
            aria-label="Aumentar a partitura"
            title="Aumentar a partitura"
            onClick={() => setZoom((z) => Math.min(2.4, z + 0.15))}
            className="flex h-9 w-9 items-center justify-center rounded-full"
          >
            <Plus size={17} />
          </button>
          <button
            type="button"
            aria-label="Diminuir a partitura"
            title="Diminuir a partitura"
            onClick={() => setZoom((z) => Math.max(0.7, z - 0.15))}
            className="flex h-9 w-9 items-center justify-center rounded-full"
          >
            <Minus size={17} />
          </button>
        </div>
        {confirmarLimpar && (
          <div className="absolute top-2 left-14 z-20 flex items-center gap-2 rounded-full bg-[var(--surface)] py-1.5 pr-1.5 pl-3.5 text-sm shadow-lg">
            Apagar todos?
            <button
              type="button"
              onClick={limpar}
              className="rounded-full bg-red-700 px-3 py-1.5 font-medium text-white"
            >
              Apagar
            </button>
            <button
              type="button"
              onClick={() => setConfirmarLimpar(false)}
              className="rounded-full bg-[var(--surface-alt)] px-3 py-1.5"
            >
              Não
            </button>
          </div>
        )}

        {/* editor da caixa de texto */}
        {editandoTexto && (
          <div className="absolute top-2 left-1/2 z-20 w-[min(92vw,24rem)] -translate-x-1/2 rounded-2xl bg-[var(--surface)] p-3 shadow-xl">
            <label
              htmlFor="texto-anotacao"
              className="mb-1.5 block text-sm font-medium"
            >
              {editandoTexto.indice === null
                ? "Nova caixa de texto"
                : "Editar texto"}
            </label>
            <textarea
              id="texto-anotacao"
              aria-label="Texto da anotação"
              autoFocus
              rows={3}
              maxLength={500}
              value={editandoTexto.texto}
              onChange={(e) =>
                setEditandoTexto({ ...editandoTexto, texto: e.target.value })
              }
              placeholder="Escreva a anotação…"
              className="w-full resize-none rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2"
              style={{ color: cor }}
            />
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={salvarTexto}
                className="rounded-full bg-[var(--accent)] px-4 py-2 font-medium text-[var(--on-accent)]"
              >
                Salvar
              </button>
              <button
                type="button"
                onClick={() => setEditandoTexto(null)}
                className="rounded-full bg-[var(--surface-alt)] px-4 py-2"
              >
                Cancelar
              </button>
              {editandoTexto.indice !== null && (
                <button
                  type="button"
                  onClick={apagarTextoEditando}
                  className="ml-auto rounded-full bg-red-700 px-4 py-2 font-medium text-white"
                >
                  Apagar
                </button>
              )}
            </div>
            <p className="mt-2 text-xs text-[var(--dim)]">
              Toque na caixa para editar; arraste para mudar de lugar. A
              borracha também apaga.
            </p>
          </div>
        )}

        {/* cores da anotação: bolinhas menores na lateral direita */}
        <div
          className="absolute top-2 right-2 z-10 flex flex-col items-center gap-1.5 rounded-full bg-[var(--surface)]/85 p-1.5 shadow-md backdrop-blur"
          role="group"
          aria-label="Cor da anotação"
        >
          {CORES.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Anotação na cor ${c}`}
              aria-pressed={cor === c}
              onClick={() => {
                setCor(c);
                if (ferramenta !== "texto") setFerramenta("caneta");
              }}
              className={`rounded-full border-2 ${
                cor === c ? "border-[var(--text)]" : "border-black/10"
              }`}
              style={{ background: c, width: 18, height: 18, minWidth: 18, minHeight: 18 }}
            />
          ))}
        </div>
      </div>

      {/* player reduzido */}
      <div
        className="border-t border-[var(--border)] bg-[var(--surface)] px-3 pt-2 pb-safe"
        data-vozes-ativas={ativas.map((a) => (a ? "1" : "0")).join(",")}
        data-voz-destaque={destaque}
      >
        <div className="mx-auto max-w-3xl">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={tocando ? "Parar" : "Tocar o hino"}
              onClick={tocar}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)] shadow-md"
            >
              {tocando ? (
                <Pause size={22} />
              ) : (
                <Play size={22} className="ml-0.5" />
              )}
            </button>
            <div className="shrink-0">
              <div
                className="flex items-center gap-1.5"
                aria-label="Tempos do metrônomo"
              >
                {Array.from({ length: tempos }, (_, i) => (
                  <span
                    key={i}
                    className={`h-2.5 w-2.5 rounded-full transition-colors ${
                      tocando && tempoAtual === i
                        ? "pulso bg-[var(--accent)]"
                        : "bg-[var(--border)]"
                    }`}
                  />
                ))}
              </div>
              <p className="mt-1 text-[11px] whitespace-nowrap text-[var(--dim)]">
                {tocando && compassoAtual >= 0
                  ? `Compasso ${compassoAtual + 1}/${totalCompassos}`
                  : `${totalCompassos} compassos`}
              </p>
            </div>
            <label
              htmlFor="bpm"
              className="flex shrink-0 items-center gap-1 text-sm"
              aria-label="Andamento"
            >
              <UnidadeAndamento
                figura={figuraAndamento}
                pontuada={pontuada}
              />
              <input
                aria-label="Andamento digitado"
                id="bpm"
                type="number"
                min={30}
                max={220}
                value={bpm}
                onChange={(e) =>
                  setBpm(
                    Math.max(30, Math.min(220, Number(e.target.value) || 30)),
                  )
                }
                className="w-14 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-1.5 py-1 text-center"
              />
            </label>
            <input
              aria-label="Andamento em batidas por minuto"
              type="range"
              min={30}
              max={200}
              value={bpm}
              onChange={(e) => setBpm(Number(e.target.value))}
              className="min-w-0 flex-1 accent-[var(--accent)]"
            />
            <button
              type="button"
              aria-label={opcoesAbertas ? "Menos opções" : "Mais opções"}
              aria-expanded={opcoesAbertas}
              onClick={() => setOpcoesAbertas((v) => !v)}
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                opcoesAbertas
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "bg-[var(--surface-alt)]"
              }`}
            >
              <SlidersHorizontal size={18} />
            </button>
          </div>

          {/* vozes: toque liga/desliga o som; estrela destaca */}
          <div className="mt-2 grid grid-cols-4 gap-1.5 pb-2">
            {PARTES.map((parte, i) => {
              const ativa = ativas[i] ?? true;
              const destacada = destaque === i;
              return (
                <div
                  key={parte}
                  className={`relative rounded-xl ${
                    destacada
                      ? "bg-[var(--accent)] text-[var(--on-accent)]"
                      : "bg-[var(--surface-alt)]"
                  } ${ativa ? "" : "opacity-45"}`}
                >
                  <button
                    type="button"
                    aria-label={
                      ativa
                        ? `Silenciar Voz ${i + 1} (${parte}, ${VOZES[i]})`
                        : `Ouvir Voz ${i + 1} (${parte}, ${VOZES[i]})`
                    }
                    aria-pressed={ativa}
                    onClick={() => alternarVoz(i)}
                    className="w-full px-1.5 py-1.5 text-left"
                  >
                    <span className="flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap">
                      {ativa ? (
                        <Volume2 size={13} aria-hidden />
                      ) : (
                        <VolumeX size={13} aria-hidden />
                      )}
                      <span className="truncate">{parte}</span>
                    </span>
                    <span className="block truncate pr-3 text-[8.5px] tracking-tight opacity-75">
                      Voz {i + 1} {VOZES[i]}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={
                      destacada
                        ? `Tirar destaque da Voz ${i + 1}`
                        : `Destacar Voz ${i + 1} (${parte}, ${VOZES[i]})`
                    }
                    aria-pressed={destacada}
                    onClick={() => setDestaque(destacada ? -1 : i)}
                    className="absolute right-0.5 bottom-0.5 rounded-full p-1"
                    style={{ minHeight: 24 }}
                  >
                    <Star
                      size={14}
                      className={destacada ? "fill-current" : "opacity-50"}
                    />
                  </button>
                </div>
              );
            })}
          </div>

          {opcoesAbertas && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pb-3 text-sm">
              {sugestaoDinamica && (
                <label className="flex items-center gap-2">
                  <input
                    aria-label="Dinâmica automática"
                    type="checkbox"
                    checked={dinamicaAutomatica}
                    onChange={(e) =>
                      setDinamicaAutomatica(e.target.checked)
                    }
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                  Dinâmica automática ({sugestaoDinamica.texto})
                </label>
              )}
              <label className="flex items-center gap-2">
                <input
                  aria-label="Metrônomo ligado"
                  type="checkbox"
                  checked={metronomo}
                  onChange={(e) => setMetronomo(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                Metrônomo
              </label>
              <label className="flex items-center gap-2">
                <input
                  aria-label="Contagem de entrada"
                  type="checkbox"
                  checked={contagem}
                  onChange={(e) => setContagem(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                Contagem de entrada
              </label>
              <button
                type="button"
                aria-pressed={loop}
                onClick={() => setLoop((v) => !v)}
                className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 ${
                  loop
                    ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]"
                    : "bg-[var(--surface-alt)]"
                }`}
              >
                <Repeat size={15} /> Repetir
              </button>
              <span className="flex items-center gap-1.5">
                Trecho: do
                <input
                  aria-label="Compasso inicial do trecho"
                  type="number"
                  min={1}
                  max={totalCompassos}
                  value={deCompasso}
                  onChange={(e) =>
                    setDeCompasso(
                      Math.max(
                        1,
                        Math.min(totalCompassos, Number(e.target.value) || 1),
                      ),
                    )
                  }
                  className="w-14 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-1.5 py-1 text-center"
                />
                ao
                <input
                  aria-label="Compasso final do trecho (0 = até o fim)"
                  type="number"
                  min={0}
                  max={totalCompassos}
                  value={ateCompasso}
                  onChange={(e) =>
                    setAteCompasso(
                      Math.max(
                        0,
                        Math.min(totalCompassos, Number(e.target.value) || 0),
                      ),
                    )
                  }
                  className="w-14 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-1.5 py-1 text-center"
                />
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
