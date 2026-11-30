import { onBeforeUnmount, ref } from 'vue'
import iidx from './assets/iidx.mp3?inline'

// Button Sounds' iidx sprite has four press samples at 1, 2, 3, and 4 seconds.
const pressOffsets = [1, 2, 3, 4]
const buttonVolume = 0.35

export function useButtonSound() {
  const soundEnabled = ref(true)
  let context: AudioContext | undefined
  let clip: Promise<AudioBuffer> | undefined
  let volume: GainNode | undefined
  let latestClick = 0

  function toggleSound() {
    soundEnabled.value = !soundEnabled.value
    latestClick++
    if (volume) volume.gain.value = soundEnabled.value ? buttonVolume : 0
  }

  async function playButtonSound() {
    if (!soundEnabled.value || typeof AudioContext === 'undefined') return
    const click = ++latestClick
    try {
      const audio = (context ??= new AudioContext())
      const resumed = audio.state === 'running' ? undefined : audio.resume()
      if (!clip) {
        const bytes = atob(iidx.slice(iidx.indexOf(',') + 1))
        clip = audio.decodeAudioData(Uint8Array.from(bytes, (byte) => byte.charCodeAt(0)).buffer)
      }
      const [buffer] = await Promise.all([clip, resumed])
      if (click !== latestClick || audio.state !== 'running') return

      if (!volume) {
        volume = audio.createGain()
        volume.gain.value = buttonVolume
        volume.connect(audio.destination)
      }
      const source = audio.createBufferSource()
      source.buffer = buffer
      source.connect(volume)
      const offset = pressOffsets[Math.floor(Math.random() * pressOffsets.length)]!
      source.start(0, offset, 0.2)
    } catch {
      // A host may restrict audio. Continue handling the button action.
    }
  }

  onBeforeUnmount(() => {
    latestClick++
    void context?.close().catch(() => {})
  })

  return { soundEnabled, toggleSound, playButtonSound }
}
