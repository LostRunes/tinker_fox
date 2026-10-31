import type { Project } from '../types';

const ACTIVE_BUZZER_HZ = 2300;

/** Square-wave tone per buzzer, driven by simulated pin activity. */
export class BuzzerAudio {
  private ctx: AudioContext | null = null;
  private voices = new Map<string, { osc: OscillatorNode; gain: GainNode }>();

  resume() {
    this.ctx ??= new AudioContext();
    void this.ctx.resume();
  }

  update(project: Project, states: Map<string, Record<string, number>>) {
    if (!this.ctx) return;
    const seen = new Set<string>();
    for (const part of project.parts) {
      if (part.type !== 'buzzer') continue;
      seen.add(part.id);
      const s = states.get(part.id) ?? {};
      let freq = 0;
      if ((s.voltageFreq ?? 0) > 20) freq = s.voltageFreq;
      else if (part.props.kind === 'active' && (s.voltage ?? 0) > 2) freq = ACTIVE_BUZZER_HZ;
      const voice = this.voice(part.id);
      const now = this.ctx.currentTime;
      if (freq) voice.osc.frequency.setTargetAtTime(Math.min(freq, 20000), now, 0.005);
      voice.gain.gain.setTargetAtTime(freq ? 0.06 : 0, now, 0.01);
    }
    for (const [id, v] of this.voices) {
      if (!seen.has(id)) {
        v.osc.stop();
        this.voices.delete(id);
      }
    }
  }

  stop() {
    for (const v of this.voices.values()) v.osc.stop();
    this.voices.clear();
  }

  private voice(id: string) {
    let v = this.voices.get(id);
    if (!v) {
      const ctx = this.ctx!;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      gain.gain.value = 0;
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      v = { osc, gain };
      this.voices.set(id, v);
    }
    return v;
  }
}
