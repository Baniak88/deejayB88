import { parseMidi, eventKey, defaultMapping, learn, type MidiEvent } from './mapping';
import { getSettings, updateSettings } from '../ui/settingsStore';
import { Emitter } from '../util/emitter';

export interface MidiEvents extends Record<string, unknown> {
  devices: string[];
  mapping: Record<string, string>;
  learned: { key: string; action: string };
}

/** Obsługa kontrolerów przez Web MIDI API: mapowanie, tryb learn, dyspozycja akcji. */
export class MidiController extends Emitter<MidiEvents> {
  private access: MIDIAccess | null = null;
  private learning: string | null = null;
  mapping: Record<string, string>;
  devices: string[] = [];

  constructor(private dispatch: (action: string, e: MidiEvent) => void) {
    super();
    this.mapping = getSettings().midiMapping ?? defaultMapping();
  }

  static get supported(): boolean {
    return typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator;
  }

  get connected(): boolean {
    return !!this.access;
  }

  async connect(): Promise<void> {
    if (this.access || !MidiController.supported) return;
    this.access = await navigator.requestMIDIAccess({ sysex: false });
    localStorage.setItem('djb88.midi', '1');
    this.access.onstatechange = () => this.bindInputs();
    this.bindInputs();
  }

  /** Automatyczne połączenie, jeśli użytkownik wcześniej włączył MIDI. */
  async autoConnect(): Promise<void> {
    if (localStorage.getItem('djb88.midi') === '1') await this.connect().catch(() => undefined);
  }

  private bindInputs(): void {
    if (!this.access) return;
    const names: string[] = [];
    this.access.inputs.forEach((input) => {
      input.onmidimessage = (e) => e.data && this.onMessage(e.data);
      if (input.state === 'connected') names.push(input.name ?? input.id);
    });
    this.devices = names;
    this.emit('devices', names);
  }

  startLearn(action: string): void {
    this.learning = action;
  }

  cancelLearn(): void {
    this.learning = null;
  }

  get learningAction(): string | null {
    return this.learning;
  }

  setMapping(m: Record<string, string>): void {
    this.mapping = m;
    updateSettings({ midiMapping: m });
    this.emit('mapping', m);
  }

  clearAction(action: string): void {
    this.setMapping(Object.fromEntries(Object.entries(this.mapping).filter(([, a]) => a !== action)));
  }

  resetDefault(): void {
    this.setMapping(defaultMapping());
  }

  private onMessage(data: Uint8Array): void {
    const e = parseMidi(data);
    if (!e) return;
    const key = eventKey(e);
    if (this.learning) {
      // Ucz się tylko na „aktywnych” komunikatach (note on / ruch CC)
      if (e.kind === 'note' && !e.on) return;
      const action = this.learning;
      this.learning = null;
      this.setMapping(learn(this.mapping, key, action));
      this.emit('learned', { key, action });
      return;
    }
    const action = this.mapping[key];
    if (action) this.dispatch(action, e);
  }
}
