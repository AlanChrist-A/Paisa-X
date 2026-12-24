// WHAT: small pieces that every screen shares: icons, folded details, a row of choices, and the state label.
// SAFE TO CHANGE: the drawings in ICONS (24 x 24, one line weight).
import type { ReactNode } from "react";
import { STATE } from "./api";

const ICONS: Record<string, string> = { // One line drawing per screen.
  guide: "M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5Zm0 0V19.5",
  live: "M4 12h4m0 0c5 0 4-6 9-6h3M8 12c5 0 4 6 9 6h3M8 12h12",
  pay: "M3.5 7.5h17v10h-17zM3.5 11h17M7 14.5h3",
  payments: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  break: "M13 3 6 13.5h5L10 21l8-11h-5.5z",
  money: "M12 4v16M8 20h8M5 7h14M5 7l-2.5 7h5zM19 7l-2.5 7h5z",
  experiments: "M4 20h16M7 16v-4M12 16V5M17 16V9",
  home: "M7 4v16M7 7h9l-2 3 2 3H7",
  more: "M5 7h14M5 12h14M5 17h14",
  side: "M9 6l6 6-6 6",
  play: "M8 5.5v13l10.5-6.5z", pause: "M8.5 6v12M15.5 6v12",
};
export const Icon = ({ name }: { name: string }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>;

export const Head = ({ title, children }: { title: string; children: ReactNode }) => <header className="head"><h1>{title}</h1><p>{children}</p></header>;

export const Tag = ({ state }: { state: string }) => <span className={`tag ${state}`}>{STATE[state] ?? state}</span>;

export const Fold = ({ title, children, open }: { title: string; children: ReactNode; open?: boolean }) => <details className="fold" open={open}><summary>{title}</summary>{children}</details>; // Details that most visitors do not need at once.

// A row of buttons where exactly one is chosen.
export function Choices<T extends string | number>({ label, items, value, onPick }: { label: string; items: [T, string][]; value: T; onPick: (value: T) => void }) {
  return (
    <fieldset className="choices">
      <legend>{label}</legend>
      <div>{items.map(([key, name]) => <button type="button" key={key} aria-pressed={key === value} onClick={() => onPick(key)}>{name}</button>)}</div>
    </fieldset>
  );
}
