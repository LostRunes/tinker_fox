import type { Project } from '../types';
import { invoke, isTauri } from './platform';

const FILTERS = [{ name: 'Tinker Fox project', extensions: ['tfox'] }];

/** Saves a project. Returns the path/name used, or null if cancelled. */
export async function saveProject(project: Project, current: string | null, saveAs = false): Promise<string | null> {
  const json = JSON.stringify(project, null, 2);
  if (isTauri) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const path = current && !saveAs ? current : await save({ filters: FILTERS, defaultPath: 'circuit.tfox' });
    if (!path) return null;
    await invoke('write_text_file', { path, contents: json });
    return path;
  }
  const name = current ?? 'circuit.tfox';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
  return name;
}

export async function openProject(): Promise<{ project: Project; name: string } | null> {
  let text: string;
  let name: string;
  if (isTauri) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const path = await open({ filters: FILTERS, multiple: false });
    if (!path) return null;
    text = await invoke<string>('read_text_file', { path });
    name = path;
  } else {
    const file = await new Promise<File | null>((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.tfox,.json';
      input.onchange = () => resolve(input.files?.[0] ?? null);
      input.click();
    });
    if (!file) return null;
    text = await file.text();
    name = file.name;
  }
  const project = JSON.parse(text) as Project;
  if (project.version !== 1 || !Array.isArray(project.parts)) throw new Error('Not a Tinker Fox project file.');
  return { project, name };
}
