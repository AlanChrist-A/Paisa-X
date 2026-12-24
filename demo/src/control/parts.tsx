// WHAT: small pieces that every screen shares: icons, folded details, a row of choices, and the state label.
// SAFE TO CHANGE: the drawings in ICONS (24 x 24, one line weight).
import type { ReactNode } from "react"; // A type only, so nothing extra is loaded.
import { STATE } from "./api"; // The plain words for each state.

const ICONS: Record<string, string> = { // One line drawing per screen.
  // Each text is a path: M = move the pen, L/H/V = straight lines, C = curves. Small letters count from the current place.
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
// Draws one icon by name.
export const Icon = ({ name }: { name: string }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
  {/* Look the drawing up and draw it. aria-hidden above keeps it away from screen readers, because the label says it already. */}
  <path d={ICONS[name]} />
</svg>;

// The title and one sentence at the top of a screen.
export const Head = ({ title, children }: { title: string; children: ReactNode }) => <header className="head">
  {/* One h1 per screen helps screen readers find the start. */}
  <h1>{title}</h1>
  {/* Whatever the screen puts between the tags. */}
  <p>{children}</p>
</header>;

// A small coloured label. The colour comes from style.css, by the state's name.
export const Tag = ({ state }: { state: string }) => <span className={`tag ${state}`}>{STATE[state] ?? state}</span>;

// Details that most visitors do not need at once.
// <details> is built into the browser: it opens and closes without any code of ours.
export const Fold = ({ title, children, open }: { title: string; children: ReactNode; open?: boolean }) => <details
  className="fold"
  // true = open from the start.
  open={open}>
  {/* The line you click. */}
  <summary>{title}</summary>
  {/* Hidden until it is opened. */}
  {children}
</details>;

// A row of buttons where exactly one is chosen.
export function Choices<T extends string | number>({ // T = the kind of value, text or number, so TypeScript checks the caller.
  label, // The question above the row.
  items, // Pairs of value and text.
  value, // The chosen value now.
  onPick }: { label: string; items: [T, string][]; value: T; onPick: (value: T) => void // Called with the new value after a click.
}) {
  return (
    // fieldset + legend tell screen readers that these buttons belong together.
    <fieldset className="choices">
      {/* The question. */}
      <legend>{label}</legend>
      <div>
        {items.map(([key, name]) => <button // One button per choice.
          type="button" // "button" stops it from sending a form by accident.
          key={key} // React uses the key to know which button is which.
          aria-pressed={key === value} // Tells screen readers which one is chosen. style.css also uses it for the colour.
          // Tell the screen what was picked.
          onClick={() => onPick(key)}>
          {/* The words on the button. */}
          {name}
        </button>)}
      </div>
    </fieldset>
  );
}
