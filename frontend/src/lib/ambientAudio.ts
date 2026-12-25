/**
 * Pure Web Audio API Ambient Sound Synthesizer (Zero external audio files).
 * Generates smooth looping Brown Noise and filtered Soft Rain / White Noise
 * with independent gain sliders and click-free ramps.
 */
export class AmbientSoundEngine {
  private ctx: AudioContext | null = null
  private brownGain: GainNode | null = null
  private rainGain: GainNode | null = null
  private brownSource: AudioBufferSourceNode | null = null
  private rainSource: AudioBufferSourceNode | null = null
  private lfoOsc: OscillatorNode | null = null

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      this.ctx = new AudioCtx()
      this.setupNodes(this.ctx)
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {
        // user gesture required
      })
    }
    return this.ctx
  }

  private setupNodes(ctx: AudioContext): void {
    const sampleRate = ctx.sampleRate
    const length = sampleRate * 5 // 5-second seamless buffers

    // 1. Warm Brown Noise (leaky integrator over white noise + gentle low-pass)
    const brownBuffer = ctx.createBuffer(2, length, sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const data = brownBuffer.getChannelData(ch)
      let lastOut = 0
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1
        lastOut = (lastOut + 0.02 * white) / 1.02
        data[i] = lastOut * 3.2
      }
      // Subtle crossfade last 512 samples for seamless loop
      for (let i = 0; i < 512; i++) {
        const t = i / 512
        data[length - 512 + i] = data[length - 512 + i] * (1 - t) + data[i] * t
      }
    }

    const brownSrc = ctx.createBufferSource()
    brownSrc.buffer = brownBuffer
    brownSrc.loop = true

    const brownFilter = ctx.createBiquadFilter()
    brownFilter.type = 'lowpass'
    brownFilter.frequency.value = 420

    const brownGain = ctx.createGain()
    brownGain.gain.value = 0

    brownSrc.connect(brownFilter)
    brownFilter.connect(brownGain)
    brownGain.connect(ctx.destination)
    brownSrc.start()

    this.brownSource = brownSrc
    this.brownGain = brownGain

    // 2. Soft White Noise / Rain Filter (pink-weighted noise + bandpass/lowpass + gentle breeze LFO)
    const rainBuffer = ctx.createBuffer(2, length, sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const data = rainBuffer.getChannelData(ch)
      let b0 = 0
      let b1 = 0
      let b2 = 0
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1
        b0 = 0.99765 * b0 + white * 0.099046
        b1 = 0.963 * b1 + white * 0.2965164
        b2 = 0.57 * b2 + white * 1.0526913
        data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.08
      }
      for (let i = 0; i < 512; i++) {
        const t = i / 512
        data[length - 512 + i] = data[length - 512 + i] * (1 - t) + data[i] * t
      }
    }

    const rainSrc = ctx.createBufferSource()
    rainSrc.buffer = rainBuffer
    rainSrc.loop = true

    const rainHighpass = ctx.createBiquadFilter()
    rainHighpass.type = 'highpass'
    rainHighpass.frequency.value = 260

    const rainLowpass = ctx.createBiquadFilter()
    rainLowpass.type = 'lowpass'
    rainLowpass.frequency.value = 1850

    // Slow gentle rain sway LFO modulating filter frequency
    const lfo = ctx.createOscillator()
    lfo.type = 'sine'
    lfo.frequency.value = 0.12
    const lfoDepth = ctx.createGain()
    lfoDepth.gain.value = 280
    lfo.connect(lfoDepth)
    lfoDepth.connect(rainLowpass.frequency)
    lfo.start()

    const rainGain = ctx.createGain()
    rainGain.gain.value = 0

    rainSrc.connect(rainHighpass)
    rainHighpass.connect(rainLowpass)
    rainLowpass.connect(rainGain)
    rainGain.connect(ctx.destination)
    rainSrc.start()

    this.rainSource = rainSrc
    this.rainGain = rainGain
    this.lfoOsc = lfo
  }

  public setBrownNoise(enabled: boolean, volume: number): void {
    const ctx = this.ensureContext()
    if (!this.brownGain) return
    const target = enabled ? Math.max(0, Math.min(1, volume)) * 0.45 : 0
    this.brownGain.gain.setTargetAtTime(target, ctx.currentTime, 0.08)
  }

  public setRainNoise(enabled: boolean, volume: number): void {
    const ctx = this.ensureContext()
    if (!this.rainGain) return
    const target = enabled ? Math.max(0, Math.min(1, volume)) * 0.5 : 0
    this.rainGain.gain.setTargetAtTime(target, ctx.currentTime, 0.08)
  }

  public dispose(): void {
    try {
      this.brownSource?.stop()
      this.rainSource?.stop()
      this.lfoOsc?.stop()
      this.ctx?.close()
    } catch {
      // ignore teardown errors
    }
    this.ctx = null
    this.brownGain = null
    this.rainGain = null
    this.brownSource = null
    this.rainSource = null
    this.lfoOsc = null
  }
}
