// Afinador por instrumento (violino Sol-Ré-Lá-Mi; viola e violoncelo
// Dó-Sol-Ré-Lá; geral com Lá de referência) com ponteiro de cents, e o
// metrônomo avulso, sem hino e sem instrumento.
import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Pause, Play, Volume2 } from "lucide-react";
import { audioCtx, clique, tomReferencia } from "./audio";
import { freqDoMidi, FORMULAS } from "./dados";
import { GlifoSustenido } from "./glifos";

interface Corda {
  nome: string;
  midi: number;
}
const CORDAS: Record<string, { rotulo: string; cordas: Corda[] }> = {
  violino: {
    rotulo: "Violino",
    cordas: [
      { nome: "Sol", midi: 55 },
      { nome: "Ré", midi: 62 },
      { nome: "Lá", midi: 69 },
      { nome: "Mi", midi: 76 },
    ],
  },
  viola: {
    rotulo: "Viola",
    cordas: [
      { nome: "Dó", midi: 48 },
      { nome: "Sol", midi: 55 },
      { nome: "Ré", midi: 62 },
      { nome: "Lá", midi: 69 },
    ],
  },
  violoncelo: {
    rotulo: "Violoncelo",
    cordas: [
      { nome: "Dó", midi: 36 },
      { nome: "Sol", midi: 43 },
      { nome: "Ré", midi: 50 },
      { nome: "Lá", midi: 57 },
    ],
  },
  geral: {
    rotulo: "Geral",
    cordas: [{ nome: "Lá", midi: 69 }],
  },
};

// nome da nota + sustenido como glifo Bravura (material da
// transcrição), nunca caractere de fonte do celular
const NOMES_NOTA: { nome: string; sustenido?: boolean }[] = [
  { nome: "Dó" },
  { nome: "Dó", sustenido: true },
  { nome: "Ré" },
  { nome: "Ré", sustenido: true },
  { nome: "Mi" },
  { nome: "Fá" },
  { nome: "Fá", sustenido: true },
  { nome: "Sol" },
  { nome: "Sol", sustenido: true },
  { nome: "Lá" },
  { nome: "Lá", sustenido: true },
  { nome: "Si" },
];

function detectarPitch(buffer: Float32Array, sampleRate: number): number {
  // autocorrelação com interpolação parabólica
  const tamanho = buffer.length;
  let rms = 0;
  for (let i = 0; i < tamanho; i++) rms += (buffer[i] ?? 0) ** 2;
  rms = Math.sqrt(rms / tamanho);
  if (rms < 0.012) return -1;
  let r1 = 0;
  let r2 = tamanho - 1;
  const limiar = 0.2;
  for (let i = 0; i < tamanho / 2; i++) {
    if (Math.abs(buffer[i] ?? 0) < limiar) {
      r1 = i;
      break;
    }
  }
  for (let i = 1; i < tamanho / 2; i++) {
    if (Math.abs(buffer[tamanho - i] ?? 0) < limiar) {
      r2 = tamanho - i;
      break;
    }
  }
  const recorte = buffer.slice(r1, r2);
  const n = recorte.length;
  const correlacao = new Float32Array(n);
  for (let atraso = 0; atraso < n; atraso++) {
    let soma = 0;
    for (let i = 0; i < n - atraso; i++) {
      soma += (recorte[i] ?? 0) * (recorte[i + atraso] ?? 0);
    }
    correlacao[atraso] = soma;
  }
  let d = 0;
  while (d < n - 1 && (correlacao[d] ?? 0) > (correlacao[d + 1] ?? 0)) d++;
  let maxValor = -1;
  let maxPos = -1;
  for (let i = d; i < n; i++) {
    if ((correlacao[i] ?? 0) > maxValor) {
      maxValor = correlacao[i] ?? 0;
      maxPos = i;
    }
  }
  if (maxPos <= 0) return -1;
  const y1 = correlacao[maxPos - 1] ?? 0;
  const y2 = correlacao[maxPos] ?? 0;
  const y3 = correlacao[maxPos + 1] ?? 0;
  const ajuste = (y3 - y1) / (2 * (2 * y2 - y1 - y3) || 1);
  return sampleRate / (maxPos + ajuste);
}

interface ErroMic {
  titulo: string;
  detalhe: string;
}

function erroNomeado(nome: string, mensagem: string): Error {
  const erro = new Error(mensagem);
  erro.name = nome;
  return erro;
}

/** Pede o microfone: primeiro sem os processamentos que achatam o som
 *  da corda (eco/ruído/ganho automático), como preferência — nunca
 *  como exigência, porque aparelho que não aceita a configuração
 *  recusava a ativação inteira (OverconstrainedError). Se mesmo assim
 *  recusar, tenta o pedido simples { audio: true }. Permissão negada
 *  não tenta de novo: só o usuário libera. */
async function pedirMicrofone(): Promise<MediaStream> {
  const tentativas: MediaStreamConstraints[] = [
    {
      audio: {
        echoCancellation: { ideal: false },
        noiseSuppression: { ideal: false },
        autoGainControl: { ideal: false },
        channelCount: { ideal: 1 },
      },
    },
    { audio: true },
  ];
  let ultimoErro: unknown = null;
  for (const restricoes of tentativas) {
    try {
      return await navigator.mediaDevices.getUserMedia(restricoes);
    } catch (e) {
      ultimoErro = e;
      const nome = e instanceof Error ? e.name : "";
      if (
        nome !== "OverconstrainedError" &&
        nome !== "NotReadableError" &&
        nome !== "TypeError"
      ) {
        throw e;
      }
    }
  }
  throw ultimoErro;
}

/** Traduz a recusa do aparelho em recado claro, com o que fazer.
 *  O nome do erro vai junto para o usuário poder reportar exato. */
function mensagemErroMic(e: unknown): ErroMic {
  const nome = e instanceof Error ? e.name : "";
  const codigo = nome && nome !== "Error" ? ` (${nome})` : "";
  const deOuvido =
    "Enquanto isso, dá para ouvir o som de cada corda nos botões abaixo e afinar de ouvido.";
  switch (nome) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return {
        titulo: `Permissão do microfone negada ou bloqueada${codigo}`,
        detalhe: `Toque em "Tentar de novo" e escolha Permitir quando o aparelho perguntar. Se ele não perguntar mais, libere o microfone nos ajustes do navegador para este site (cadeado ou ⋮ → Permissões → Microfone) e volte aqui. Se você está dentro de um app que não libera o microfone para a página, abra o Hinário pelo navegador (Chrome ou Safari). ${deOuvido}`,
      };
    case "ContextoInseguro":
      return {
        titulo: "Este contexto não libera o microfone",
        detalhe: `O microfone só funciona em página segura (HTTPS) aberta no navegador. Abra o Hinário pelo endereço https no Chrome ou Safari atualizado e tente de novo. ${deOuvido}`,
      };
    case "SemSuporte":
      return {
        titulo: "Este navegador não oferece microfone à página",
        detalhe: `Atualize o navegador ou abra o Hinário no Chrome ou Safari atualizado e tente de novo. ${deOuvido}`,
      };
    case "NotFoundError":
    case "DevicesNotFoundError":
      return {
        titulo: `Nenhum microfone encontrado${codigo}`,
        detalhe: `O aparelho não apresentou microfone disponível. Confira se ele não está desativado nos ajustes e tente de novo. ${deOuvido}`,
      };
    case "NotReadableError":
    case "TrackStartError":
      return {
        titulo: `Microfone ocupado ou inacessível${codigo}`,
        detalhe: `Outro app ou uma chamada pode estar usando o microfone. Feche o que estiver usando, aguarde uns segundos e tente de novo. ${deOuvido}`,
      };
    case "OverconstrainedError":
    case "ConstraintNotSatisfiedError":
      return {
        titulo: `O aparelho recusou a configuração do microfone${codigo}`,
        detalhe: `Tente de novo; se repetir, abra o Hinário em outro navegador do aparelho. ${deOuvido}`,
      };
    case "AbortError":
      return {
        titulo: `A ativação foi interrompida${codigo}`,
        detalhe: `Toque em "Tentar de novo" e aguarde o pedido de permissão aparecer. ${deOuvido}`,
      };
    default:
      return {
        titulo: `Não consegui ativar o microfone${codigo}`,
        detalhe: `Toque em "Tentar de novo". Se repetir, anote o código acima e me conte. ${deOuvido}`,
      };
  }
}

export function TelaAfinador({
  instrumentoInicial,
  laRef,
}: {
  instrumentoInicial: string;
  laRef: number;
}) {
  const [modo, setModo] = useState(
    CORDAS[instrumentoInicial] ? instrumentoInicial : "violino",
  );
  const [cordaSel, setCordaSel] = useState(2);
  const [ouvindo, setOuvindo] = useState(false);
  const [ativando, setAtivando] = useState(false);
  const [erroMic, setErroMic] = useState<ErroMic | null>(null);
  const [freq, setFreq] = useState<number | null>(null);
  const [tomTocando, setTomTocando] = useState<number | null>(null);
  const pararTom = useRef<(() => void) | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fonteRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const suavizada = useRef<number | null>(null);

  const config = CORDAS[modo] ?? CORDAS.violino!;
  const corda = config.cordas[Math.min(cordaSel, config.cordas.length - 1)]!;
  const freqAlvo = freqDoMidi(corda.midi, laRef);

  const pararMic = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    fonteRef.current?.disconnect();
    fonteRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setOuvindo(false);
    setFreq(null);
    suavizada.current = null;
  };

  useEffect(
    () => () => {
      pararTom.current?.();
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      fonteRef.current?.disconnect();
      streamRef.current?.getTracks().forEach((t) => t.stop());
    },
    [],
  );

  const ouvir = async () => {
    if (ouvindo) {
      pararMic();
      return;
    }
    if (ativando) return;
    setErroMic(null);
    setAtivando(true);
    let stream: MediaStream | null = null;
    try {
      if (!window.isSecureContext) {
        throw erroNomeado(
          "ContextoInseguro",
          "microfone exige contexto seguro (HTTPS)",
        );
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        throw erroNomeado(
          "SemSuporte",
          "navigator.mediaDevices indisponível neste navegador/contexto",
        );
      }
      // O AudioContext nasce ainda dentro do toque do usuário, antes
      // de esperar a permissão: criado depois do await, o iOS o
      // deixava suspenso e o analisador só recebia silêncio.
      const ac = audioCtx();
      stream = await pedirMicrofone();
      streamRef.current = stream;
      if (ac.state !== "running") await ac.resume();
      const fonte = ac.createMediaStreamSource(stream);
      fonteRef.current = fonte;
      const analisador = ac.createAnalyser();
      analisador.fftSize = 4096;
      fonte.connect(analisador);
      // se o aparelho desligar o microfone no meio (chamada, outro
      // app), avisa em vez de deixar o ponteiro morto sem explicação
      stream.getAudioTracks()[0]?.addEventListener("ended", () => {
        pararMic();
        setErroMic({
          titulo: "O microfone foi desligado",
          detalhe:
            'O aparelho encerrou a captura (chamada ou outro app pode ter tomado o microfone). Toque em "Tentar de novo" para ativar outra vez.',
        });
      });
      const buffer = new Float32Array(analisador.fftSize);
      setOuvindo(true);
      let ultimo = 0;
      const loop = (t: number) => {
        rafRef.current = requestAnimationFrame(loop);
        if (t - ultimo < 70) return;
        ultimo = t;
        analisador.getFloatTimeDomainData(buffer);
        const f = detectarPitch(buffer, ac.sampleRate);
        if (f > 30 && f < 1400) {
          suavizada.current =
            suavizada.current === null
              ? f
              : suavizada.current * 0.55 + f * 0.45;
          setFreq(suavizada.current);
        } else {
          setFreq(null);
          suavizada.current = null;
        }
      };
      rafRef.current = requestAnimationFrame(loop);
    } catch (e) {
      // não deixa captura aberta se algo falhou depois da permissão
      stream?.getTracks().forEach((t) => t.stop());
      if (streamRef.current === stream) streamRef.current = null;
      fonteRef.current?.disconnect();
      fonteRef.current = null;
      setOuvindo(false);
      setErroMic(mensagemErroMic(e));
    } finally {
      setAtivando(false);
    }
  };

  const alternarTom = (midi: number) => {
    if (tomTocando === midi) {
      pararTom.current?.();
      pararTom.current = null;
      setTomTocando(null);
      return;
    }
    pararTom.current?.();
    pararTom.current = tomReferencia(freqDoMidi(midi, laRef));
    setTomTocando(midi);
  };

  // leitura: cents em relação à corda selecionada (ou nota mais próxima no geral)
  let cents: number | null = null;
  let notaBase = "—";
  let notaSustenido = false;
  let notaOitava = "";
  if (freq) {
    if (modo === "geral") {
      const midiFloat = 69 + 12 * Math.log2(freq / laRef);
      const midiPerto = Math.round(midiFloat);
      cents = (midiFloat - midiPerto) * 100;
      const nota = NOMES_NOTA[((midiPerto % 12) + 12) % 12];
      notaBase = nota?.nome ?? "—";
      notaSustenido = nota?.sustenido ?? false;
      notaOitava = String(Math.floor(midiPerto / 12) - 1);
    } else {
      cents = 1200 * Math.log2(freq / freqAlvo);
      notaBase = corda.nome;
    }
  }
  const centsLimitado =
    cents === null ? 0 : Math.max(-50, Math.min(50, cents));
  const angulo = (centsLimitado / 50) * 52; // graus do ponteiro
  const afinado = cents !== null && Math.abs(cents) <= 5;
  const recado =
    cents === null
      ? ativando
        ? "Ativando o microfone… permita quando o aparelho perguntar."
        : ouvindo
          ? "Toque a corda solta…"
          : "Ligue o microfone e toque a corda solta."
      : afinado
        ? "Afinado!"
        : cents < -25
          ? "Bem baixo — aperte a cravelha."
          : cents < 0
            ? "Um pouco baixo."
            : cents > 25
              ? "Bem alto — afrouxe a cravelha."
              : "Um pouco alto.";

  return (
    <div className="mx-auto w-full max-w-xl px-4 py-4">
      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-label="Instrumento do afinador"
      >
        {Object.entries(CORDAS).map(([chave, cfg]) => (
          <button
            key={chave}
            type="button"
            aria-pressed={modo === chave}
            onClick={() => {
              setModo(chave);
              setCordaSel(chave === "geral" ? 0 : 2);
            }}
            className={`rounded-full px-4 py-2 text-sm ${
              modo === chave
                ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]"
                : "bg-[var(--surface-alt)]"
            }`}
          >
            {cfg.rotulo}
            {chave === "geral" ? ` · Lá ${laRef} Hz` : ""}
          </button>
        ))}
      </div>

      {/* mostrador */}
      <div className="mt-5 rounded-3xl bg-[var(--surface)] p-5 shadow-sm">
        <div className="text-center">
          <div
            className={`font-serif text-7xl leading-none ${
              afinado ? "text-green-600 dark:text-green-400" : ""
            }`}
            aria-live="polite"
          >
            {freq ? (
              <>
                <span aria-hidden>
                  {notaBase}
                  {notaSustenido && <GlifoSustenido />}
                  {notaOitava}
                </span>
                <span className="sr-only">
                  {notaBase}
                  {notaSustenido ? " sustenido" : ""}
                  {notaOitava ? ` ${notaOitava}` : ""}
                </span>
              </>
            ) : (
              corda.nome
            )}
          </div>
          <p className="mt-2 text-sm text-[var(--dim)]">
            {freq
              ? `${freq.toFixed(1)} Hz · alvo ${freqAlvo.toFixed(1)} Hz`
              : `Corda ${corda.nome} · ${freqAlvo.toFixed(1)} Hz`}
          </p>
        </div>

        <svg
          viewBox="0 0 320 170"
          className="mx-auto mt-2 w-full max-w-sm"
          role="img"
          aria-label={
            cents === null
              ? "Ponteiro do afinador parado"
              : `Desvio de ${Math.round(cents)} cents`
          }
        >
          {/* arco */}
          <path
            d="M 36 150 A 132 132 0 0 1 284 150"
            fill="none"
            stroke="var(--border)"
            strokeWidth={10}
            strokeLinecap="round"
          />
          {/* zona afinada */}
          <path
            d="M 146.5 21.5 A 132 132 0 0 1 173.5 21.5"
            fill="none"
            stroke="#22c55e"
            strokeWidth={10}
            strokeLinecap="round"
            opacity={0.85}
          />
          {[-50, -25, 0, 25, 50].map((c) => {
            const a = ((c / 50) * 52 - 90) * (Math.PI / 180);
            const x1 = 160 + 112 * Math.cos(a);
            const y1 = 150 + 112 * Math.sin(a);
            const x2 = 160 + 126 * Math.cos(a);
            const y2 = 150 + 126 * Math.sin(a);
            return (
              <g key={c}>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="var(--dim)"
                  strokeWidth={2}
                />
                <text
                  x={160 + 98 * Math.cos(a)}
                  y={150 + 98 * Math.sin(a) + 4}
                  textAnchor="middle"
                  fontSize={12}
                  fill="var(--dim)"
                >
                  {c > 0 ? `+${c}` : c}
                </text>
              </g>
            );
          })}
          <text x={44} y={168} fontSize={13} fill="var(--dim)">
            baixo
          </text>
          <text x={248} y={168} fontSize={13} fill="var(--dim)">
            alto
          </text>
          {/* ponteiro */}
          <g
            style={{
              transform: `rotate(${angulo}deg)`,
              transformOrigin: "160px 150px",
              transition: "transform 90ms linear",
              opacity: freq ? 1 : 0.25,
            }}
          >
            <line
              x1={160}
              y1={150}
              x2={160}
              y2={42}
              stroke={afinado ? "#22c55e" : "var(--accent)"}
              strokeWidth={4}
              strokeLinecap="round"
            />
          </g>
          <circle cx={160} cy={150} r={9} fill="var(--accent)" />
        </svg>

        <p className="text-center text-base font-medium" aria-live="polite">
          {recado}
          {cents !== null && !afinado
            ? ` (${cents > 0 ? "+" : ""}${Math.round(cents)} cents)`
            : ""}
        </p>

        <button
          type="button"
          onClick={ouvir}
          aria-pressed={ouvindo}
          aria-busy={ativando}
          disabled={ativando}
          className={`mx-auto mt-4 flex items-center gap-2 rounded-full px-5 py-3 font-medium disabled:opacity-60 ${
            ouvindo
              ? "bg-red-700 text-white"
              : "bg-[var(--accent)] text-[var(--on-accent)]"
          }`}
        >
          {ouvindo ? <MicOff size={19} /> : <Mic size={19} />}
          {ativando
            ? "Ativando microfone…"
            : ouvindo
              ? "Parar de ouvir"
              : "Ouvir pelo microfone"}
        </button>
        {erroMic && (
          <div
            role="alert"
            className="mx-auto mt-4 max-w-md rounded-2xl bg-red-50 p-4 text-left dark:bg-red-950/40"
          >
            <p className="text-sm font-semibold text-red-700 dark:text-red-300">
              {erroMic.titulo}
            </p>
            <p className="mt-1 text-sm text-red-700/90 dark:text-red-200/90">
              {erroMic.detalhe}
            </p>
            <button
              type="button"
              onClick={ouvir}
              disabled={ativando}
              className="mt-3 rounded-full bg-red-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
            >
              {ativando ? "Ativando microfone…" : "Tentar de novo"}
            </button>
          </div>
        )}
      </div>

      {/* cordas */}
      <div
        className={`mt-5 grid gap-2 ${
          config.cordas.length > 1 ? "grid-cols-4" : "grid-cols-1"
        }`}
        role="group"
        aria-label="Cordas"
      >
        {config.cordas.map((c, i) => {
          const selecionada = i === Math.min(cordaSel, config.cordas.length - 1);
          return (
            <div
              key={c.midi}
              className={`rounded-2xl p-3 text-center ${
                selecionada
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "bg-[var(--surface)]"
              }`}
            >
              <button
                type="button"
                aria-pressed={selecionada}
                aria-label={`Afina a corda ${c.nome}`}
                onClick={() => setCordaSel(i)}
                className="w-full"
              >
                <span className="block font-serif text-2xl">{c.nome}</span>
                <span
                  className={`block text-xs ${
                    selecionada ? "" : "text-[var(--dim)]"
                  }`}
                >
                  {freqDoMidi(c.midi, laRef).toFixed(1)} Hz
                </span>
              </button>
              <button
                type="button"
                aria-label={`Ouvir o som da corda ${c.nome}`}
                aria-pressed={tomTocando === c.midi}
                onClick={() => alternarTom(c.midi)}
                className={`mx-auto mt-2 flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium ${
                  tomTocando === c.midi
                    ? "bg-red-700 text-white"
                    : selecionada
                      ? "bg-black/20"
                      : "bg-[var(--surface-alt)]"
                }`}
              >
                <Volume2 size={14} />
                {tomTocando === c.midi ? "Parar" : "Ouvir"}
              </button>
            </div>
          );
        })}
      </div>
      <p className="mt-4 text-center text-sm text-[var(--dim)]">
        {modo === "geral"
          ? `Modo geral: o ponteiro mostra a nota mais próxima do som, com o Lá em ${laRef} Hz.`
          : "Escolha a corda, toque solta e ajuste até o ponteiro ficar no verde."}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Metrônomo avulso
// ---------------------------------------------------------------------------

export function TelaMetronomo() {
  const [bpm, setBpm] = useState(72);
  const [formula, setFormula] = useState("4/4");
  const [subdivisao, setSubdivisao] = useState(false);
  const [tocando, setTocando] = useState(false);
  const [tempoAtual, setTempoAtual] = useState(-1);
  const timer = useRef<number | null>(null);
  const toques = useRef<number[]>([]);

  const [num, den] = formula.split("/").map(Number);
  const tempos =
    (num === 6 || num === 9 || num === 12) && den !== 2 ? (num ?? 4) / 3 : (num ?? 4);
  // bpm conta semínimas; o tempo do compasso pode ser outra unidade
  // (composto: unidade pontuada = três unidades, ex. 6/8 tempo de
  // semínima pontuada)
  const tickPorTempo =
    ((480 * 4) / (den ?? 4)) *
    ((num === 6 || num === 9 || num === 12) && den !== 2 ? 3 : 1);
  const segPorTempo = (60 / bpm) * (tickPorTempo / 480);

  const parar = () => {
    if (timer.current) window.clearInterval(timer.current);
    timer.current = null;
    setTocando(false);
    setTempoAtual(-1);
  };

  useEffect(() => parar, []);
  useEffect(() => {
    if (tocando) {
      parar();
      // reinicia com os novos parâmetros no próximo toque do usuário
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bpm, formula, subdivisao]);

  const iniciar = () => {
    if (tocando) {
      parar();
      return;
    }
    const ac = audioCtx();
    let proximo = ac.currentTime + 0.06;
    let tempo = 0;
    let sub = 0;
    setTocando(true);
    const agendar = () => {
      while (proximo < ac.currentTime + 0.15) {
        const ehTempo = sub === 0;
        clique(proximo, ehTempo && tempo === 0, ehTempo ? 0.55 : 0.22);
        const tempoAgendado = tempo;
        const atraso = Math.max(0, (proximo - ac.currentTime) * 1000);
        if (ehTempo) {
          window.setTimeout(() => setTempoAtual(tempoAgendado), atraso);
        }
        if (subdivisao && sub === 0) {
          sub = 1;
          proximo += segPorTempo / 2;
        } else {
          sub = 0;
          tempo = (tempo + 1) % tempos;
          proximo += subdivisao ? segPorTempo / 2 : segPorTempo;
        }
      }
    };
    agendar();
    timer.current = window.setInterval(agendar, 40);
  };

  const baterTempo = () => {
    const agora = performance.now();
    toques.current = [...toques.current.filter((t) => agora - t < 2200), agora];
    if (toques.current.length >= 2) {
      const intervalos: number[] = [];
      for (let i = 1; i < toques.current.length; i++) {
        intervalos.push((toques.current[i] ?? 0) - (toques.current[i - 1] ?? 0));
      }
      const media =
        intervalos.reduce((a, b) => a + b, 0) / intervalos.length;
      // converte o intervalo batido (por tempo) para semínimas/min
      const bpmTempo = 60000 / media;
      setBpm(
        Math.max(30, Math.min(220, Math.round(bpmTempo * (tickPorTempo / 480)))),
      );
    }
  };

  return (
    <div className="mx-auto w-full max-w-xl px-4 py-4">
      <p className="text-center text-sm text-[var(--dim)]">
        Só o clique, sem hino: para escala, estudo técnico e ensaio.
      </p>
      <div className="mt-4 rounded-3xl bg-[var(--surface)] p-6 text-center shadow-sm">
        <div
          className="flex items-center justify-center gap-2.5"
          aria-label="Tempos do compasso"
        >
          {Array.from({ length: tempos }, (_, i) => (
            <span
              key={i}
              className={`rounded-full transition-all ${
                i === 0 ? "h-5 w-5" : "h-4 w-4"
              } ${
                tocando && tempoAtual === i
                  ? "pulso bg-[var(--accent)]"
                  : "bg-[var(--border)]"
              }`}
            />
          ))}
        </div>
        <div className="mt-4 flex items-end justify-center gap-2">
          <button
            type="button"
            aria-label="Diminuir andamento"
            onClick={() => setBpm((b) => Math.max(30, b - 1))}
            className="mb-3 rounded-full bg-[var(--surface-alt)] px-3 py-2 text-lg"
          >
            −
          </button>
          <input
            aria-label="Andamento em batidas por minuto"
            type="number"
            min={30}
            max={220}
            value={bpm}
            onChange={(e) =>
              setBpm(Math.max(30, Math.min(220, Number(e.target.value) || 30)))
            }
            className="w-32 bg-transparent text-center font-serif text-7xl leading-none outline-none"
          />
          <button
            type="button"
            aria-label="Aumentar andamento"
            onClick={() => setBpm((b) => Math.min(220, b + 1))}
            className="mb-3 rounded-full bg-[var(--surface-alt)] px-3 py-2 text-lg"
          >
            +
          </button>
        </div>
        <p className="text-sm text-[var(--dim)]">semínimas por minuto</p>
        <input
          aria-label="Andamento"
          type="range"
          min={30}
          max={200}
          value={bpm}
          onChange={(e) => setBpm(Number(e.target.value))}
          className="mt-4 w-full accent-[var(--accent)]"
        />
        <div className="mt-5 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={iniciar}
            aria-pressed={tocando}
            className="flex items-center gap-2 rounded-full bg-[var(--accent)] px-6 py-3 font-medium text-[var(--on-accent)]"
          >
            {tocando ? <Pause size={19} /> : <Play size={19} />}
            {tocando ? "Parar" : "Começar"}
          </button>
          <button
            type="button"
            onClick={baterTempo}
            className="rounded-full bg-[var(--surface-alt)] px-5 py-3 font-medium"
          >
            Bater o tempo
          </button>
        </div>
      </div>

      <h2 className="mt-6 font-serif text-lg">Fórmula de compasso</h2>
      <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Fórmula de compasso">
        {FORMULAS.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={formula === f}
            onClick={() => setFormula(f)}
            className={`rounded-full px-4 py-2 font-serif text-base ${
              formula === f
                ? "bg-[var(--accent)] font-bold text-[var(--on-accent)]"
                : "bg-[var(--surface)]"
            }`}
          >
            {f}
          </button>
        ))}
      </div>
      <label className="mt-5 flex items-center gap-2 text-sm">
        <input
          aria-label="Subdividir cada tempo em duas colcheias"
          type="checkbox"
          checked={subdivisao}
          onChange={(e) => setSubdivisao(e.target.checked)}
          className="h-4 w-4 accent-[var(--accent)]"
        />
        Subdividir cada tempo em duas colcheias
      </label>
    </div>
  );
}
