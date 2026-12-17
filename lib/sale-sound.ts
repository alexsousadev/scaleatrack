/** Caixa registradora vem de um arquivo escolhido pelo dono; os outros sons sao gerados na hora. */
let context: AudioContext | null = null

/** Navegadores so liberam audio depois de um toque na pagina. */
export function unlockAudio() {
  try {
    context ??= new AudioContext()
    if (context.state === 'suspended') void context.resume()
  } catch {}
}
export const audioReady = () => context?.state === 'running'

let cash: Promise<AudioBuffer | null> | null = null
/** Baixado uma vez e guardado: a proxima venda toca na hora. */
function cashBuffer() {
  cash ??= fetch('/sounds/cash.mp3').then((r) => r.arrayBuffer()).then((b) => context!.decodeAudioData(b)).catch(() => { cash = null; return null })
  return cash
}

function tone(out: AudioNode, at: number, frequency: number, length: number, gain: number, type: OscillatorType = 'sine') {
  const osc = context!.createOscillator()
  const amp = context!.createGain()
  osc.type = type
  osc.frequency.value = frequency
  amp.gain.setValueAtTime(0.0001, at)
  amp.gain.exponentialRampToValueAtTime(gain, at + 0.005)
  amp.gain.exponentialRampToValueAtTime(0.0001, at + length)
  osc.connect(amp).connect(out)
  osc.start(at)
  osc.stop(at + length)
}

/** Estalo curto de ruido: a gaveta da caixa. */
function click(out: AudioNode, at: number, gain: number, frequency: number) {
  const size = Math.floor(context!.sampleRate * 0.05)
  const buffer = context!.createBuffer(1, size, context!.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < size; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / size) ** 3
  const source = context!.createBufferSource()
  const filter = context!.createBiquadFilter()
  const amp = context!.createGain()
  source.buffer = buffer
  filter.type = 'bandpass'
  filter.frequency.value = frequency
  amp.gain.value = gain
  source.connect(filter).connect(amp).connect(out)
  source.start(at)
}

export async function playSound(sound: string, volume: number) {
  if (sound === 'none' || volume <= 0) return
  unlockAudio()
  if (!context) return
  if (!audioReady()) await Promise.race([context.resume(), new Promise((r) => setTimeout(r, 300))])
  if (!audioReady()) return
  const out = context.createGain()
  out.gain.value = volume / 100
  out.connect(context.destination)
  const t = context.currentTime + 0.02
  if (sound === 'cash') {
    const buffer = await cashBuffer()
    if (buffer) {
      const source = context.createBufferSource()
      source.buffer = buffer
      source.connect(out)
      source.start()
    } else {
      // Sem o arquivo (rede caiu): o som antigo, gerado aqui mesmo.
      click(out, t, 0.9, 1800)
      click(out, t + 0.09, 1.1, 2600)
      for (const [f, g, l] of [[2093, 0.3, 1.1], [2637, 0.22, 0.95], [4186, 0.14, 0.7], [5588, 0.08, 0.5]]) tone(out, t + 0.17, f, l, g)
    }
  } else if (sound === 'coins') {
    ;[0, 0.07, 0.15, 0.22, 0.31, 0.42].forEach((d, i) => {
      const f = 3100 + ((i * 617) % 1400)
      tone(out, t + d, f, 0.22, 0.2, 'triangle')
      tone(out, t + d, f * 1.52, 0.16, 0.09)
    })
  } else {
    tone(out, t, 1047, 0.9, 0.35)
    tone(out, t + 0.14, 1568, 1.1, 0.28)
  }
}
