const TARGET_INPUT_SAMPLE_RATE = 16000;
const OUTPUT_SAMPLE_RATE = 24000;

function downsampleBuffer(
  buffer: Float32Array,
  inputRate: number,
  outputRate: number
): Float32Array {
  if (inputRate === outputRate) return buffer;
  const ratio = inputRate / outputRate;
  const newLength = Math.max(1, Math.round(buffer.length / ratio));
  const result = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = buffer[idx] ?? 0;
    const s1 = buffer[Math.min(idx + 1, buffer.length - 1)] ?? s0;
    result[i] = s0 + (s1 - s0) * frac;
  }
  return result;
}

export function float32ToPcm16Base64(floatData: Float32Array): string {
  const pcm16 = new Int16Array(floatData.length);
  for (let i = 0; i < floatData.length; i++) {
    const clamped = Math.max(-1, Math.min(1, floatData[i]));
    pcm16[i] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
  }
  const bytes = new Uint8Array(pcm16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function pcm16Base64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const byteLen = binary.length;
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(byteLen / 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

export interface LiveAudioController {
  enqueuePlayback: (base64Pcm24k: string) => void;
  interruptPlayback: () => void;
  setMuted: (muted: boolean) => void;
  stop: () => Promise<void>;
}

export async function startLiveAudioController(options: {
  onMicPcmBase64: (base64Pcm16k: string) => void;
  onMicLevel?: (level: number) => void;
}): Promise<LiveAudioController> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    },
  });

  const inputAudioCtx = new AudioContext({ sampleRate: TARGET_INPUT_SAMPLE_RATE });
  const outputAudioCtx = new AudioContext({ sampleRate: OUTPUT_SAMPLE_RATE });

  if (inputAudioCtx.state === 'suspended') {
    await inputAudioCtx.resume();
  }
  if (outputAudioCtx.state === 'suspended') {
    await outputAudioCtx.resume();
  }

  const source = inputAudioCtx.createMediaStreamSource(stream);
  const processor = inputAudioCtx.createScriptProcessor(4096, 1, 1);
  // Silent gain node keeps ScriptProcessorNode active without local mic echo
  const silentGain = inputAudioCtx.createGain();
  silentGain.gain.value = 0;

  source.connect(processor);
  processor.connect(silentGain);
  silentGain.connect(inputAudioCtx.destination);

  let isMuted = false;
  let isStopped = false;
  let nextStartTime = 0;
  const activeSources = new Set<AudioBufferSourceNode>();

  processor.onaudioprocess = (event: AudioProcessingEvent) => {
    if (isStopped) return;
    const rawChannel = event.inputBuffer.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < rawChannel.length; i += 8) {
      const v = Math.abs(rawChannel[i]);
      if (v > peak) peak = v;
    }
    options.onMicLevel?.(isMuted ? 0 : Math.min(1, peak * 2.5));

    if (isMuted) return;
    const pcm16k = downsampleBuffer(
      rawChannel,
      inputAudioCtx.sampleRate,
      TARGET_INPUT_SAMPLE_RATE
    );
    const base64 = float32ToPcm16Base64(pcm16k);
    options.onMicPcmBase64(base64);
  };

  const enqueuePlayback = (base64Pcm24k: string) => {
    if (isStopped || !base64Pcm24k) return;
    if (outputAudioCtx.state === 'suspended') {
      void outputAudioCtx.resume();
    }
    const samples = pcm16Base64ToFloat32(base64Pcm24k);
    if (samples.length === 0) return;

    const audioBuffer = outputAudioCtx.createBuffer(1, samples.length, OUTPUT_SAMPLE_RATE);
    audioBuffer.copyToChannel(new Float32Array(samples), 0);

    const node = outputAudioCtx.createBufferSource();
    node.buffer = audioBuffer;
    node.connect(outputAudioCtx.destination);

    const now = outputAudioCtx.currentTime;
    const startAt = Math.max(now + 0.015, nextStartTime);
    nextStartTime = startAt + audioBuffer.duration;

    activeSources.add(node);
    node.onended = () => {
      activeSources.delete(node);
    };
    node.start(startAt);
  };

  const interruptPlayback = () => {
    for (const node of activeSources) {
      try {
        node.stop();
      } catch {
        // Ignore already stopped nodes
      }
    }
    activeSources.clear();
    nextStartTime = outputAudioCtx.currentTime;
  };

  const setMuted = (muted: boolean) => {
    isMuted = muted;
  };

  const stop = async () => {
    if (isStopped) return;
    isStopped = true;
    interruptPlayback();
    try {
      processor.disconnect();
      source.disconnect();
      silentGain.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    for (const track of stream.getTracks()) {
      track.stop();
    }
    try {
      await inputAudioCtx.close();
    } catch {
      // Ignore close error
    }
    try {
      await outputAudioCtx.close();
    } catch {
      // Ignore close error
    }
  };

  return {
    enqueuePlayback,
    interruptPlayback,
    setMuted,
    stop,
  };
}
