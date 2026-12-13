import type { SearchResult } from "@speicherstadt/pdf";
import type { PageText, Word } from "@speicherstadt/pdf/text-layer";
import { createPdfViewer, type PdfViewer, type PdfViewerSource } from "@speicherstadt/pdf/viewer";
import "@speicherstadt/pdf/viewer.css";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { ANSICHT_TEXTE, ansichtFehler, ansichtFehlerText, fundMarke, geduldig, seitenInfo } from "../lib/belegansicht.ts";
import { BILDBREITEN, geklicktesWort, SEITEN_HOECHSTENS, SUCHE_HOECHSTENS } from "../lib/belegseiten.ts";
import { getBelegSeiten, getBelegSeitentext } from "../server/functions/belegseiten.ts";
import { ansichtAnmelden, FundListe, FundSchalter, useFundstellen } from "./Fundstellen.tsx";
import { Icon } from "./Icon.tsx";

/** Klick auf ein Wort der Textebene: das Wort mit seiner Lage auf der Seite in Punkt, und die Seite (ab 1) */
export type WortKlick = (wort: Word, seite: number) => void;

/** Was die Ansicht zeigt: die Seiten eines PDF-Belegs (Bilder, Text und Suche vom Server) oder ein Bild als eine Seite */
export type Belegquelle = { art: "pdf"; belegId: string } | { art: "bild"; src: string /** Alternativtext des Bildes */; alt: string };

type Groesse = { width: number; height: number };

/** Ein Bild als Dokument mit einer Seite: Seine Größe kennt erst der Browser */
async function bildInfo(src: string): Promise<{ pages: number; sizes: Groesse[] }> {
  const bild = new Image();
  bild.src = src;
  try {
    await bild.decode();
  } catch {
    throw ansichtFehler("bild");
  }
  // Ein Bild ohne eigene Größe (manches SVG) steht hochkant wie A4
  const sizes = bild.naturalWidth > 0 && bild.naturalHeight > 0 ? [{ width: bild.naturalWidth, height: bild.naturalHeight }] : [{ width: 595, height: 842 }];
  return { pages: 1, sizes };
}

async function suchen(belegId: string, text: string): Promise<SearchResult> {
  const antwort = await fetch(`/api/belegsuche/${belegId}?q=${encodeURIComponent(text.slice(0, SUCHE_HOECHSTENS))}`);
  if (!antwort.ok) throw new Error(`Suche im Beleg: ${antwort.status}`);
  return antwort.json();
}

/**
 * Woher der Viewer Seiten, Text und Treffer holt. `gemessen` bekommt die Seitenzahl und Größen, sobald sie da sind: für
 * die Fundstellen in Punkt und den Hinweis auf weitere Seiten
 */
function quelleFuer(quelle: Belegquelle, gemessen: (info: { pages: number; sizes: Groesse[] }) => void, ende: AbortSignal): PdfViewerSource {
  if (quelle.art === "bild") {
    return {
      info: async () => {
        const info = await bildInfo(quelle.src);
        gemessen(info);
        return info;
      },
      imageUrl: () => quelle.src,
      imageWidths: BILDBREITEN.slice(-1),
    };
  }
  const { belegId } = quelle;
  const groessen: Groesse[] = [];
  return {
    info: async () => {
      const info = seitenInfo(await getBelegSeiten({ data: belegId }).catch(() => ({ ok: false as const, grund: "stoerung" as const })));
      groessen.splice(0, groessen.length, ...info.sizes);
      gemessen(info);
      return info;
    },
    imageUrl: (seite, breite) => `/api/belegseite/${belegId}/${seite}?breite=${breite}`,
    imageWidths: BILDBREITEN,
    // Eine Seite, die sich nicht lesen lässt, hat keine Wörter; ihr Bild zeigt der Viewer trotzdem
    text: async (seite): Promise<PageText> => {
      const text = await geduldig(() => getBelegSeitentext({ data: { id: belegId, seite } }), ende);
      return text ?? { ...(groessen[seite - 1] ?? { width: 595, height: 842 }), lines: [], truncated: false };
    },
    search: (text) => suchen(belegId, text),
  };
}

/** Der Viewer im Element; lebt so lange wie Beleg und Element. `onWort` und `zeigen` dürfen sich ändern, ohne ihn neu zu bauen */
function useViewer(quelle: Belegquelle, datei: { url: string; filename: string }, onWort: WortKlick | undefined) {
  const flaeche = useRef<HTMLDivElement>(null);
  const [viewer, setViewer] = useState<PdfViewer | null>(null);
  const [info, setInfo] = useState<{ pages: number; sizes: Groesse[] } | null>(null);
  const rueckruf = useRef(onWort);
  rueckruf.current = onWort;
  const schluessel = quelle.art === "pdf" ? `pdf:${quelle.belegId}` : `bild:${quelle.src}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `schluessel` steht für die Quelle; neu gebaut wird nur für einen anderen Beleg
  useEffect(() => {
    const element = flaeche.current;
    if (!element) return;
    const ende = new AbortController();
    const neu = createPdfViewer(element, {
      source: quelleFuer(quelle, setInfo, ende.signal),
      labels: quelle.art === "bild" ? { ...ANSICHT_TEXTE, pageImage: () => quelle.alt } : ANSICHT_TEXTE,
      download: { url: `${datei.url}?download`, filename: datei.filename },
      maxPages: SEITEN_HOECHSTENS,
      describeError: ansichtFehlerText,
      onError: (fehler) => console.warn("Belegansicht:", fehler),
      onWordClick: (wort, seite) => {
        const gemeint = geklicktesWort(wort, window.getSelection());
        if (gemeint) rueckruf.current?.(gemeint, seite);
      },
    });
    setViewer(neu);
    return () => {
      ende.abort();
      neu.destroy();
      setViewer(null);
      setInfo(null);
    };
  }, [schluessel, datei.url, datei.filename]);
  return { flaeche, viewer, info };
}

/** Markierungen der Fundstellen im Viewer, solange sie eingeblendet sind; Fokus im Formular und Liste rollen dorthin */
function useFundMarken(element: HTMLElement | null, viewer: PdfViewer | null, groessen: readonly Groesse[] | undefined) {
  const stand = useFundstellen();
  const gefunden = stand?.daten.gefunden;
  const sichtbar = Boolean(stand?.sichtbar);
  useEffect(() => {
    if (!viewer) return;
    viewer.setMarks(sichtbar && gefunden && groessen ? gefunden.map((fund) => fundMarke(fund, groessen)) : []);
  }, [viewer, gefunden, groessen, sichtbar]);
  useEffect(() => {
    if (!element || !viewer || !gefunden || !groessen) return;
    return ansichtAnmelden(element, (nr) => {
      const fund = gefunden.find((f) => f.nr === nr);
      if (fund) viewer.show(fundMarke(fund, groessen));
    });
  }, [element, viewer, gefunden, groessen]);
}

/**
 * Vorschau eines Belegs mit dem Viewer aus @speicherstadt/pdf (#2155): Seiten als Bilder vom Server mit unsichtbarem Text
 * zum Markieren, Kopieren und Anklicken (`onWort`), Seite, Zoom (auch mit Gesten), ganze Seite, Drehen, Suche im Text,
 * Herunterladen und Drucken. Ein Bildbeleg ist ein Dokument mit einer Seite, ohne Text. Darüber stehen, was der Viewer
 * nicht kennt: der Schalter der Fundstellen, „Öffnen“ im eigenen Tab und `wahl` (DESIGN.md, „Seitenansicht des Belegs“).
 */
export function Belegansicht({
  quelle,
  datei,
  onWort,
  wahl,
}: {
  quelle: Belegquelle;
  /** Originaldatei: Adresse und Name für den Download */
  datei: { url: string; filename: string };
  onWort?: WortKlick;
  /** Zeile über den Seiten, etwa die Wahl des Feldes für ein angeklicktes Wort */
  wahl?: ReactNode;
}) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const { flaeche, viewer, info } = useViewer(quelle, datei, onWort);
  useFundMarken(element, viewer, info?.sizes);
  const mehr = info && info.pages > SEITEN_HOECHSTENS ? info.pages : null;
  return (
    <div className="beleg-ansicht" ref={setElement}>
      <div className="beleg-ansicht-kopf">
        <FundSchalter />
        <a className="btn btn-sm btn-ghost" href={datei.url} target="_blank" rel="noreferrer">
          <Icon name="external" size={16} />
          Öffnen
        </a>
      </div>
      {wahl && <div className="beleg-ansicht-wahl">{wahl}</div>}
      <div ref={flaeche} className="beleg-ansicht-flaeche" />
      {mehr && (
        <p className="beleg-ansicht-mehr small muted">
          Die Vorschau zeigt die ersten {SEITEN_HOECHSTENS} von {mehr} Seiten.{" "}
          <a href={datei.url} target="_blank" rel="noreferrer">
            Ganze Datei öffnen
          </a>
        </p>
      )}
      <FundListe />
    </div>
  );
}
