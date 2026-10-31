import { create } from 'zustand';

const KEY = 'tinkerfox.layout';

export type Theme = 'sticker' | 'nightlab';

interface LayoutValues {
  editorWidth: number;
  bottomHeight: number;
  libraryOpen: boolean;
  editorOpen: boolean;
  bottomOpen: boolean;
  showPinLabels: boolean;
  /** Colour for new wires; 'auto' picks by pin (red power, black ground, green signal). */
  wireColor: string;
  theme: Theme;
}

interface Layout extends LayoutValues {
  set(patch: Partial<LayoutValues>): void;
}

const DEFAULTS: LayoutValues = {
  editorWidth: 520,
  bottomHeight: 230,
  libraryOpen: true,
  editorOpen: true,
  bottomOpen: true,
  showPinLabels: true,
  wireColor: 'auto',
  theme: 'sticker',
};

function load(): Partial<LayoutValues> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
}

/** Panel sizes and view preferences, remembered per machine. */
export const useLayout = create<Layout>((set, get) => ({
  ...DEFAULTS,
  ...load(),
  set(patch) {
    set(patch);
    try {
      const { set: _set, ...values } = get();
      localStorage.setItem(KEY, JSON.stringify(values));
    } catch {
      /* storage unavailable */
    }
  },
}));
