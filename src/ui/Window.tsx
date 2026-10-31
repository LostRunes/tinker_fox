import type { ReactNode } from 'react';

export type Tone = 'mint' | 'pink' | 'lavender' | 'butter' | 'sky';

/** Retro "desktop window" panel: title bar with three dots; the first one minimises. */
export function Window({
  title,
  tone,
  onMinimize,
  actions,
  className = '',
  children,
}: {
  title: string;
  tone: Tone;
  onMinimize?: () => void;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`window tone-${tone} ${className}`}>
      <header className="window-title">
        <span className="window-name">{title}</span>
        {actions && <span className="window-actions">{actions}</span>}
        <span className="dots">
          <button className="dot dot-1" title={onMinimize ? 'Minimise' : undefined} onClick={onMinimize} disabled={!onMinimize} />
          <span className="dot dot-2" />
          <span className="dot dot-3" />
        </span>
      </header>
      <div className="window-body">{children}</div>
    </section>
  );
}

/** A minimised window: a slim bar that restores it when clicked. */
export function MinimizedWindow({ title, tone, onRestore, vertical }: { title: string; tone: Tone; onRestore(): void; vertical?: boolean }) {
  return (
    <button className={`window-min tone-${tone} ${vertical ? 'vertical' : ''}`} onClick={onRestore} title={`Show ${title}`}>
      <span className="dot dot-1" />
      <span className="window-name">{title}</span>
    </button>
  );
}
