// Browser-only audio graph applies unclipped gain and detects the mixed clips for ducking.
import { previewDuckGain } from "./sequence-preview-model";

type Channel = { source: MediaElementAudioSourceNode; gain: GainNode; analyser?: AnalyserNode; samples?: Float32Array<ArrayBuffer> };

export class SequencePreviewAudio {
  private context: AudioContext | undefined;
  private channels = new Map<HTMLMediaElement, Channel>();
  private duckGain = 1;

  resume() {
    this.context ??= new AudioContext();
    void this.context.resume().catch(() => {});
  }

  set(el: HTMLMediaElement, gain: number, main: boolean) {
    const context = this.context;
    if (!context) {
      el.volume = Math.min(1, gain);
      return;
    }
    let channel = this.channels.get(el);
    if (!channel) {
      const source = context.createMediaElementSource(el);
      const node = context.createGain();
      source.connect(node);
      node.connect(context.destination);
      channel = { source, gain: node };
      if (main) {
        channel.analyser = context.createAnalyser();
        channel.analyser.fftSize = 1024;
        channel.samples = new Float32Array(1024);
        node.connect(channel.analyser);
      }
      this.channels.set(el, channel);
    }
    el.volume = 1;
    channel.gain.gain.setValueAtTime(gain, context.currentTime);
  }

  duck(delta: number, reset: boolean) {
    let sum = 0;
    let count = 0;
    for (const channel of this.channels.values()) {
      if (!channel.analyser || !channel.samples) continue;
      channel.analyser.getFloatTimeDomainData(channel.samples);
      for (const value of channel.samples) sum += value * value;
      count = channel.samples.length;
    }
    const rms = count ? Math.sqrt(sum / count) : 0;
    this.duckGain = previewDuckGain(rms, reset ? 1 : this.duckGain, reset ? 0.02 : delta);
    return this.duckGain;
  }

  dispose() {
    for (const channel of this.channels.values()) {
      channel.source.disconnect();
      channel.gain.disconnect();
      channel.analyser?.disconnect();
    }
    this.channels.clear();
    void this.context?.close();
  }
}
