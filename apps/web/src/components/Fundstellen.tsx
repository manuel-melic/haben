import { createContext, type FocusEvent, type PointerEvent, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ladeVorschaudaten } from "../lib/belegseiten.ts";
import type { Fundstelle, Fundstellen as FundstellenDaten } from "../lib/fundstellen.ts";
import { Icon } from "./Icon.tsx";

/*
 * Fundstellen der Werte im Beleg (#2028): Im Blatt markiert der Viewer jeden Wert des Formulars, den Haben im Text des
 * PDF findet (`setMarks`), am Feld steht seine Nummer. Zeigen, Klick oder Fokus auf Feld oder Eintrag heben die Nummer
 * hervor; ein Fokus im Feld rollt die Markierung ins Bild (`show`). Ein ausgelesener Wert, der nicht im Text steht, trägt
 * am Feld einen Hinweis in Warnfarbe. Ohne Anbieter (Bankseite, Belegliste) zeigt die Belegansicht nichts davon.
 */

interface FundstellenStand {
  daten: FundstellenDaten;
  nachFeld: Map<string, Fundstelle>;
  /** Hervorgehoben: der gezeigte Wert, sonst der zuletzt gewählte */
  aktiv: number | null;
  /** Zeiger darüber; null beim Verlassen, dann gilt wieder der gewählte */
  zeigen: (nr: number | null) => void;
  /** Klick oder Fokus: bleibt, bis ein anderer gewählt wird, auch wenn danach etwas anderes unter dem Zeiger wegrollt */
  waehlen: (nr: number | null) => void;
  sichtbar: boolean;
  setSichtbar: (sichtbar: boolean) => void;
}

const Kontext = createContext<FundstellenStand | null>(null);

export const useFundstellen = () => useContext(Kontext);

/**
 * `stand`: wechselt mit jedem Speichern und Auslesen, dann sucht der Server neu. `laden` ruft die Serverfunktion; die Seite
 * gibt sie mit, damit Felder mit `FundMarke` keinen Servercode mitbringen
 */
export function FundstellenAnbieter({
  belegId,
  pdf,
  stand,
  laden,
  children,
}: {
  belegId: string;
  pdf: boolean;
  stand: string;
  laden: (belegId: string) => Promise<FundstellenDaten | null | "ausgelastet">;
  children?: ReactNode;
}) {
  const [daten, setDaten] = useState<FundstellenDaten | null>(null);
  const [gezeigt, zeigen] = useState<number | null>(null);
  const [gewaehlt, waehlen] = useState<number | null>(null);
  const [sichtbar, setSichtbarJetzt] = useState(gemerktSichtbar);
  const setSichtbar = useCallback((neu: boolean) => {
    setSichtbarJetzt(neu);
    merkeSichtbar(neu);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `stand` löst die neue Suche aus, gelesen wird er nicht
  useEffect(() => {
    zeigen(null);
    waehlen(null);
    setDaten(null);
    if (!pdf) return;
    return ladeVorschaudaten(() => laden(belegId), setDaten);
  }, [belegId, pdf, stand, laden]);
  const wert = useMemo(
    () =>
      daten ? { daten, nachFeld: new Map(daten.gefunden.map((f) => [f.feld, f])), aktiv: gezeigt ?? gewaehlt, zeigen, waehlen, sichtbar, setSichtbar } : null,
    [daten, gezeigt, gewaehlt, sichtbar, setSichtbar],
  );
  return <Kontext.Provider value={wert}>{children}</Kontext.Provider>;
}

/**
 * Ausgeblendet bleibt es beim nächsten Beleg und nach dem Neuladen, je Gerät im Browser wie die Wahl der Vorschau.
 * Ohne localStorage (Server, gesperrte Websitedaten) gilt die Vorgabe: zu sehen
 */
const AUSGEBLENDET = "haben-fundstellen-aus";

function gemerktSichtbar() {
  try {
    return window.localStorage.getItem(AUSGEBLENDET) === null;
  } catch {
    return true;
  }
}

function merkeSichtbar(sichtbar: boolean) {
  try {
    if (sichtbar) window.localStorage.removeItem(AUSGEBLENDET);
    else window.localStorage.setItem(AUSGEBLENDET, "1");
  } catch {
    // Dann gilt die Wahl bis zum nächsten Beleg
  }
}

/** Je Belegansicht im Dokument: rollt ihren Viewer zur Fundstelle mit dieser Nummer (Belegansicht.tsx) */
const ANSICHTEN = new WeakMap<Element, (nr: number) => void>();

/** Meldet eine Belegansicht an; zurück kommt, was sie wieder abmeldet */
export function ansichtAnmelden(element: Element, zeigen: (nr: number) => void): () => void {
  ANSICHTEN.set(element, zeigen);
  return () => ANSICHTEN.delete(element);
}

/** Zur Markierung im Beleg neben dem Formular; der Viewer rollt nur sich selbst, nie die Seite */
function zurBox(nr: number) {
  const ansicht = document.querySelector(".preview-pane-file .beleg-ansicht");
  if (ansicht) ANSICHTEN.get(ansicht)?.(nr);
}

/** Schalter über der Belegansicht; ohne Fundstellen fehlt er */
export function FundSchalter() {
  const stand = useFundstellen();
  if (!stand || stand.daten.gefunden.length === 0) return null;
  return (
    <button
      type="button"
      className="btn btn-sm btn-ghost btn-icon"
      aria-label="Fundstellen zeigen"
      title={stand.sichtbar ? "Fundstellen ausblenden" : "Fundstellen zeigen"}
      aria-pressed={stand.sichtbar}
      onClick={() => stand.setSichtbar(!stand.sichtbar)}
    >
      <Icon name={stand.sichtbar ? "eye" : "eye-off"} size={16} />
    </button>
  );
}

/** Die Nummer am Feld, in seinem Namen; nicht gefunden der Hinweis in Warnfarbe, der mit vorgelesen wird */
export function FundMarke({ feld }: { feld: string }) {
  const stand = useFundstellen();
  if (!stand) return null;
  const fund = stand.nachFeld.get(feld);
  if (fund) {
    return (
      <span className={stand.aktiv === fund.nr ? "fund-marke aktiv" : "fund-marke"} data-fund-marke={fund.nr} aria-hidden="true">
        {fund.nr}
      </span>
    );
  }
  if (!stand.daten.nichtGefunden.some((f) => f.feld === feld)) return null;
  return (
    <span className="fund-marke fund-hinweis" title="So nicht im Beleg gefunden">
      <span aria-hidden="true">!</span>
      <span className="visually-hidden">so nicht im Beleg gefunden</span>
    </span>
  );
}

/**
 * Der Bereich um das Formular: Zeigen und Fokus auf einem Feld mit `data-fund` heben seine Box hervor, ein Fokus rollt
 * sie ins Bild. Ereignisse bubbeln, so braucht kein Feld eigene Rückrufe.
 */
export function FundFormular({ className, children }: { className?: string; children: ReactNode }) {
  const stand = useFundstellen();
  const fundVon = (ziel: EventTarget) => {
    const feld = (ziel as Element).closest?.("[data-fund]")?.getAttribute("data-fund");
    return feld ? stand?.nachFeld.get(feld) : undefined;
  };
  return (
    <div
      className={className}
      onPointerOver={(e: PointerEvent) => stand?.zeigen(fundVon(e.target)?.nr ?? null)}
      onPointerLeave={() => stand?.zeigen(null)}
      onFocus={(e: FocusEvent) => {
        const fund = fundVon(e.target);
        stand?.waehlen(fund?.nr ?? null);
        if (fund && stand?.sichtbar) zurBox(fund.nr);
      }}
    >
      {children}
    </div>
  );
}

/**
 * Die gefundenen Werte unter dem Beleg, nur in der Überblendung (am Handy und im vergrößerten Beleg): Dort steht kein
 * Formular daneben. Ein Eintrag rollt zu seiner Box.
 */
export function FundListe() {
  const stand = useFundstellen();
  if (!stand || (stand.daten.gefunden.length === 0 && stand.daten.nichtGefunden.length === 0)) return null;
  return (
    <section className="fund-liste" aria-label="Im Beleg gefunden">
      <h3 className="small muted">Im Beleg gefunden</h3>
      <ul>
        {stand.daten.gefunden.map((f) => (
          <li key={f.nr}>
            <button
              type="button"
              className={stand.aktiv === f.nr ? "fund-eintrag aktiv" : "fund-eintrag"}
              data-fund-eintrag={f.nr}
              onPointerMove={() => stand.zeigen(f.nr)}
              onPointerLeave={() => stand.zeigen(null)}
              onFocus={() => stand.waehlen(f.nr)}
              onClick={(e) => {
                stand.waehlen(f.nr);
                if (!stand.sichtbar) stand.setSichtbar(true);
                const ansicht = e.currentTarget.closest(".beleg-ansicht");
                if (ansicht) ANSICHTEN.get(ansicht)?.(f.nr);
              }}
            >
              <span className="fund-marke" aria-hidden="true">
                {f.nr}
              </span>
              <span className="fund-eintrag-text">
                <span className="small muted">{f.name}</span>
                <span>{f.wert}</span>
              </span>
            </button>
          </li>
        ))}
        {stand.daten.nichtGefunden.map((f) => (
          <li key={f.feld} className="fund-eintrag">
            <span className="fund-marke fund-hinweis" aria-hidden="true">
              !
            </span>
            <span className="fund-eintrag-text">
              <span className="small muted">{f.name}, so nicht im Beleg gefunden</span>
              <span>{f.wert}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
