import type { PdfViewerLabels } from "@speicherstadt/pdf/viewer";
import { ladeVorschaudaten, SEITEN_MELDUNG, type SeitenAngaben, type SeitenGrund } from "./belegseiten.ts";
import type { Fundstelle } from "./fundstellen.ts";

/*
 * Was die Belegansicht (Viewer aus @speicherstadt/pdf, #2155) von Haben bekommt, ohne DOM: die Wörter der Leiste, die
 * Gründe, warum ein Beleg sich nicht zeigen lässt, und die Fundstellen als Markierungen in Punkt.
 */

/**
 * Die Knöpfe heißen „Heranzoomen“ und „Herauszoomen“: „Vergrößern“ heißt über dem Beleg schon der Knopf, der ihn im Blatt
 * öffnet. Die Leiste ist die Gruppe „Ansicht“, der Rollbereich der Bereich „Seitenansicht“ (DESIGN.md)
 */
export const ANSICHT_TEXTE: PdfViewerLabels = {
  toolbar: "Ansicht",
  pages: "Seitenansicht",
  previousPage: "Vorige Seite",
  nextPage: "Nächste Seite",
  pageNumber: "Seite",
  pageCount: (seiten) => `von ${seiten}`,
  zoomOut: "Herauszoomen",
  zoomIn: "Heranzoomen",
  fitWidth: "auf Breite einpassen",
  zoomValue: (prozent) => `${prozent} %`,
  fitPage: "Ganze Seite zeigen",
  rotate: "Drehen",
  search: "Im Beleg suchen",
  previousMatch: "Vorige Fundstelle",
  nextMatch: "Nächste Fundstelle",
  matchStatus: (aktuell, gesamt, mehr) => `${aktuell} von ${gesamt}${mehr ? "+" : ""}`,
  noMatches: "Nichts gefunden",
  searching: "Sucht …",
  download: "Herunterladen",
  print: "Drucken",
  loading: "Lädt …",
  pageImage: (seite) => `Seite ${seite}`,
  pageError: (seite) => `Seite ${seite} lässt sich nicht darstellen.`,
  retry: "Erneut versuchen",
  documentError: SEITEN_MELDUNG.stoerung,
  downloadInstead: "Datei herunterladen",
};

/** Warum der Viewer nichts zeigt: die Gründe des Servers, dazu ein Bild, das der Browser nicht lesen kann */
export type AnsichtGrund = SeitenGrund | "bild";

const ANSICHT_MELDUNG: Record<AnsichtGrund, string> = { ...SEITEN_MELDUNG, bild: "Das Bild lässt sich nicht darstellen." };

/** Fehler für `source.info`: Der Grund reist im Fehler bis `describeError` */
export const ansichtFehler = (grund: AnsichtGrund): Error => Object.assign(new Error(grund), { grund });

const grundVon = (fehler: unknown): AnsichtGrund =>
  fehler instanceof Error && "grund" in fehler && typeof fehler.grund === "string" && Object.hasOwn(ANSICHT_MELDUNG, fehler.grund)
    ? (fehler.grund as AnsichtGrund)
    : "stoerung";

/** Für `describeError`: der Grund in Worten; bei Störung oder Auslastung hilft ein neuer Versuch, sonst die Datei selbst */
export function ansichtFehlerText(fehler: unknown): { message: string; retry: boolean; download: boolean } {
  const grund = grundVon(fehler);
  return { message: ANSICHT_MELDUNG[grund], retry: grund === "stoerung" || grund === "ausgelastet", download: true };
}

/** Seitenzahl und Größen in der Form des Lesers; ohne Vorschau wirft es den Grund */
export function seitenInfo(angaben: SeitenAngaben): { pages: number; sizes: { width: number; height: number }[] } {
  if (!angaben.ok) throw ansichtFehler(angaben.grund);
  return { pages: angaben.seiten, sizes: angaben.groessen.map((g) => ({ width: g.breite, height: g.hoehe })) };
}

/**
 * Wartet auf Text, der wegen Auslastung später kommt (`ladeVorschaudaten`), als Promise für den Viewer. Nach `abbrechen`
 * (der Beleg ist weg) bleibt es offen: Niemand wartet mehr darauf
 */
export function geduldig<T extends object>(laden: () => Promise<T | null | "ausgelastet">, abbrechen: AbortSignal): Promise<T | null> {
  return new Promise((fertig) => {
    const stopp = ladeVorschaudaten(laden, fertig);
    abbrechen.addEventListener("abort", stopp, { once: true });
  });
}

type Groesse = { width: number; height: number };

/** Eine Fundstelle als Markierung des Viewers: Ihre Box ist ein Anteil der Seite, der Viewer rechnet in Punkt */
export function fundMarke(fund: Fundstelle, groessen: readonly Groesse[]): { page: number; boxes: { x: number; y: number; width: number; height: number }[] } {
  const groesse = groessen[fund.seite - 1];
  if (!groesse) return { page: fund.seite, boxes: [] };
  const { box } = fund;
  return {
    page: fund.seite,
    boxes: [{ x: box.x * groesse.width, y: box.y * groesse.height, width: box.breite * groesse.width, height: box.hoehe * groesse.height }],
  };
}
