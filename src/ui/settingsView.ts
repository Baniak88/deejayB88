import { h } from './dom';
import { openModal } from './modal';
import { t, getLangPref, setLangPref, type LangPref } from '../i18n';
import { getSettings, updateSettings } from './settingsStore';

export interface SettingsSection {
  /** Buduje dodatkową sekcję ustawień (np. audio, MIDI, Spotify). */
  render(): Node;
}

const sections: SettingsSection[] = [];
export function addSettingsSection(s: SettingsSection): void {
  sections.push(s);
}

export function openSettings(): void {
  const langSel = h(
    'select',
    {
      class: 'input',
      onchange: (e: Event) => setLangPref((e.target as HTMLSelectElement).value as LangPref),
    },
    h('option', { value: 'auto' }, t('settings.langAuto')),
    h('option', { value: 'pl' }, t('settings.langPl')),
    h('option', { value: 'en' }, t('settings.langEn')),
  );
  langSel.value = getLangPref();

  const wfSel = h(
    'select',
    {
      class: 'input',
      onchange: (e: Event) => updateSettings({ waveformColours: (e.target as HTMLSelectElement).value as 'rgb' | 'blue' }),
    },
    h('option', { value: 'rgb' }, t('settings.wfRgb')),
    h('option', { value: 'blue' }, t('settings.wfBlue')),
  );
  wfSel.value = getSettings().waveformColours;

  const body = h(
    'div',
    { class: 'stack' },
    h('div', { class: 'field' }, h('label', null, t('settings.language')), langSel),
    h('div', { class: 'field' }, h('label', null, t('settings.waveformColours')), wfSel),
    ...sections.map((s) => h('div', { class: 'settings-section stack' }, s.render())),
    h(
      'div',
      { class: 'settings-section stack' },
      h('h3', null, t('settings.about')),
      h('p', { class: 'muted small' }, `deejayB88 · ${t('settings.version')} ${__APP_VERSION__}${import.meta.env.VITE_BUILD ? ` (build ${import.meta.env.VITE_BUILD})` : ''}`),
      h('p', { class: 'muted small' }, t('spotify.limitations')),
    ),
  );
  openModal(t('settings.title'), body, { wide: true });
}
