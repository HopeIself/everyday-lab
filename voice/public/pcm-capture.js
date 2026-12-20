// Collect mono PCM in the audio thread. The node's output stays silent.
class PcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Int16Array(1024);
    this.used = 0;
    this.energy = 0;
    this.finished = false;
    this.port.onmessage = () => {
      this.finished = true;
      this.flush();
      this.port.postMessage({ finished: true });
    };
  }

  flush() {
    if (!this.used) return;
    const samples = this.samples.subarray(0, this.used);
    const rms = Math.sqrt(this.energy / this.used);
    this.port.postMessage({ samples, rms }, [samples.buffer]);
    this.samples = new Int16Array(1024);
    this.used = 0;
    this.energy = 0;
  }

  process(inputs) {
    if (this.finished) return false;
    const channel = inputs[0]?.[0];
    if (channel) {
      for (const value of channel) {
        this.samples[this.used++] = Math.round(Math.max(-1, Math.min(1, value)) * 32767);
        this.energy += value * value;
        if (this.used === this.samples.length) this.flush();
      }
    }
    return true;
  }
}

registerProcessor("pcm-capture", PcmCapture);
