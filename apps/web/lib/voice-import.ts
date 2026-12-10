/**
 * «Gesehenes nachtragen»: zerlegt einen gesprochenen oder getippten Satz in einzelne Titel mit
 * Staffel- und Folgenangaben und bewertet, wie gut ein Suchtreffer zu einem Titel passt.
 * Reine Funktionen ohne Netzwerk (getestet in voice-import.test.ts).
 */

/** Was zu einem erkannten Titel gesehen wurde. */
export type WatchedScope =
  | { kind: "all" }
  /** Ganze Staffeln (aufsteigend, ohne Duplikate). */
  | { kind: "seasons"; seasons: number[] }
  /**
   * Bis zu einer Folge: `fullSeasons` sind ganz gesehen, in `season` die Folgen 1 bis `episode`.
   */
  | { kind: "episodes"; fullSeasons: number[]; season: number; episode: number };

export interface ParsedEntry {
  /** Suchbegriff für den Titel (ohne Füllwörter und Staffelangaben). */
  query: string;
  scope: WatchedScope;
}

/** Höchstzahl Titel pro Durchgang (jede Zeile kostet eine Suche). */
export const MAX_VOICE_ENTRIES = 15;
/** Höchste Staffelnummer, die als Angabe akzeptiert wird. */
const MAX_SEASON = 60;
const MAX_EPISODE = 400;

const NUMBER_WORDS: Record<string, number> = {
  ein: 1,
  eine: 1,
  einer: 1,
  eins: 1,
  zwei: 2,
  zwo: 2,
  drei: 3,
  vier: 4,
  fünf: 5,
  sechs: 6,
  sieben: 7,
  acht: 8,
  neun: 9,
  zehn: 10,
  elf: 11,
  zwölf: 12,
};

const ORDINAL_WORDS: Record<string, number> = {
  erste: 1,
  zweite: 2,
  dritte: 3,
  vierte: 4,
  fünfte: 5,
  sechste: 6,
  siebte: 7,
  siebente: 7,
  achte: 8,
  neunte: 9,
  zehnte: 10,
  elfte: 11,
  zwölfte: 12,
};

/** Längere Wörter zuerst, damit «eins» nicht als «ein» erkannt wird. */
const byLength = (words: string[]) => [...words].sort((a, b) => b.length - a.length).join("|");
const NUM_WORD = byLength(Object.keys(NUMBER_WORDS));
const ORD_WORD = byLength(Object.keys(ORDINAL_WORDS));
/** Zahl als Ziffer oder Wort. */
const NUM = `(\\d{1,3}|(?:${NUM_WORD})(?![a-zäöü]))`;
/** Ordnungszahl: «3.», «3te», «dritte(n|r|s)». */
const ORD = `(\\d{1,3}(?:\\.|te[nrs]?)|(?:${ORD_WORD})[nrs]?(?![a-zäöü]))`;
const SEASON = "(?:staffeln|staffel|seasons|season)";
const EPISODE = "(?:folgen|folge|episoden|episode|ep\\.?)";
const RANGE = "\\s*(?:bis|-|–|zu)\\s*";

/** Liest eine Zahl aus Ziffern, Zahlwort oder Ordnungswort. */
function toNumber(raw: string): number | null {
  const value = raw.toLowerCase().replace(/\.$/, "");
  if (/^\d+/.test(value)) {
    return Number.parseInt(value, 10);
  }
  if (value in NUMBER_WORDS) {
    return NUMBER_WORDS[value] ?? null;
  }
  const ordinal = value.replace(/[nrs]$/, "");
  return ORDINAL_WORDS[ordinal] ?? ORDINAL_WORDS[value] ?? null;
}

function range(from: number, to: number): number[] {
  const [low, high] = from <= to ? [from, to] : [to, from];
  const result: number[] = [];
  for (let value = Math.max(1, low); value <= Math.min(high, MAX_SEASON); value++) {
    result.push(value);
  }
  return result;
}

/** Teilt den Text an Kommas, Satzzeichen und «und», ausser vor einer Zahl («Staffel 1 und 2»). */
const SPLIT = new RegExp(
  `\\s*(?:[,;!?\\n]|(?<!\\d)\\.(?=\\s|$)|\\b(?:und|sowie|ausserdem|außerdem|plus|dann)\\b)(?!\\s*(?:\\d|(?:${NUM_WORD}|folge|folgen|episode|episoden|bis)\\b))\\s*`,
  "i",
);

/** Füllwörter, die am Anfang oder Ende eines Abschnitts wegfallen. */
const FILLERS = new Set([
  "ich",
  "hab",
  "habe",
  "habs",
  "hab's",
  "hatte",
  "auch",
  "noch",
  "schon",
  "bereits",
  "mal",
  "gesehen",
  "gesehn",
  "geschaut",
  "angeschaut",
  "angesehen",
  "durchgeschaut",
  "fertig",
  "fertiggeschaut",
  "durch",
  "komplett",
  "ganz",
  "alles",
  "von",
  "vom",
  "bei",
  "mit",
  "also",
  "äh",
  "ähm",
  "ja",
  "und",
  "sowie",
  "ausserdem",
  "außerdem",
  "dann",
  "film",
  "serie",
  "gesamte",
  "komplette",
  "kompletten",
  "ganze",
  "ganzen",
  "folgendes",
  "folgende",
  "nämlich",
]);

function stripFillers(text: string): string {
  const words = text.split(/\s+/).filter(Boolean);
  for (;;) {
    if (words.length > 0 && FILLERS.has(words[0]!.toLowerCase())) {
      words.shift();
    } else if (
      words.length > 2 &&
      /^(den|der|die|das)$/i.test(words[0]!) &&
      /^(film|serie)$/i.test(words[1]!)
    ) {
      // «den Film Inception», «die Serie Dark»
      words.splice(0, 2);
    } else {
      break;
    }
  }
  while (words.length > 0 && FILLERS.has(words[words.length - 1]!.toLowerCase())) {
    words.pop();
  }
  // Artikel vor Staffelangaben bleiben sonst am Ende hängen («Dark die»).
  while (words.length > 1 && /^(die|der|das|den|zur|zum|bis)$/i.test(words[words.length - 1]!)) {
    words.pop();
  }
  return words.join(" ").replace(/^[\s"«»'„“-]+|[\s"«»'„“:-]+$/g, "");
}

interface ScopeMatch {
  scope: WatchedScope;
  rest: string;
}

/** Sucht Staffel- und Folgenangaben im Abschnitt und entfernt sie aus dem Text. */
function extractScope(segment: string): ScopeMatch {
  const patterns: { regex: RegExp; build: (match: RegExpExecArray) => WatchedScope | null }[] = [
    {
      // «bis Staffel 3 Folge 4», «Staffel 3 Folge 4», «Staffel 3 bis Folge 4»
      regex: new RegExp(
        `(bis\\s+(?:zur\\s+|zu\\s+)?)?${SEASON}\\s+${NUM}[\\s,]+(?:bis\\s+(?:zur\\s+|zu\\s+)?)?${EPISODE}\\s+${NUM}`,
        "i",
      ),
      build: (match) => {
        const season = toNumber(match[2]!);
        const episode = toNumber(match[3]!);
        if (!season || !episode || season > MAX_SEASON || episode > MAX_EPISODE) {
          return null;
        }
        return {
          kind: "episodes",
          fullSeasons: match[1] ? range(1, season - 1) : [],
          season,
          episode,
        };
      },
    },
    {
      // «Folge 4 der dritten Staffel», «Folge 4 von Staffel 3»
      regex: new RegExp(
        `(bis\\s+(?:zur\\s+|zu\\s+)?)?${EPISODE}\\s+${NUM}\\s+(?:der|von|aus)\\s+(?:${SEASON}\\s+${NUM}|${ORD}\\s+${SEASON})`,
        "i",
      ),
      build: (match) => {
        const episode = toNumber(match[2]!);
        const season = toNumber(match[3] ?? match[4]!);
        if (!season || !episode || season > MAX_SEASON || episode > MAX_EPISODE) {
          return null;
        }
        return {
          kind: "episodes",
          fullSeasons: match[1] ? range(1, season - 1) : [],
          season,
          episode,
        };
      },
    },
    {
      // «alle Staffeln»
      regex: new RegExp(`(?:alle|sämtliche)\\s+${SEASON}`, "i"),
      build: () => ({ kind: "all" }),
    },
    {
      // «die ersten zwei Staffeln», «die ersten 3 Staffeln»
      regex: new RegExp(`(?:die\\s+)?ersten\\s+${NUM}\\s+${SEASON}`, "i"),
      build: (match) => seasons(range(1, toNumber(match[1]!) ?? 0)),
    },
    {
      // «bis Staffel 3», «bis zur dritten Staffel», «bis und mit Staffel 3»
      regex: new RegExp(
        `bis\\s+(?:und\\s+mit\\s+|inklusive\\s+|zur\\s+|zu\\s+)?(?:${SEASON}\\s+${NUM}|${ORD}\\s+${SEASON})`,
        "i",
      ),
      build: (match) => seasons(range(1, toNumber(match[1] ?? match[2]!) ?? 0)),
    },
    {
      // «Staffel 1 bis 3», «Staffeln 1 und 2», «Staffel 1, 2 und 4», «Staffel 2»
      regex: new RegExp(
        `(?:die\\s+)?${SEASON}\\s+${NUM}((?:(?:${RANGE}|\\s*(?:,|und|&)\\s*)(?:\\d{1,3}|${NUM_WORD})\\b)*)`,
        "i",
      ),
      build: (match) => {
        const first = toNumber(match[1]!);
        if (!first) {
          return null;
        }
        const values = [first];
        const tail = match[2] ?? "";
        const parts = tail.matchAll(
          new RegExp(`(${RANGE}|\\s*(?:,|und|&)\\s*)(\\d{1,3}|${NUM_WORD})\\b`, "gi"),
        );
        for (const part of parts) {
          const value = toNumber(part[2]!);
          if (!value) {
            continue;
          }
          if (/bis|-|–|zu/i.test(part[1]!)) {
            values.push(...range(values[values.length - 1]!, value));
          } else {
            values.push(value);
          }
        }
        return seasons(values);
      },
    },
    {
      // «die erste Staffel», «3. Staffel», «zweite und dritte Staffel»
      regex: new RegExp(
        `(?:die\\s+|der\\s+)?${ORD}(?:\\s*(?:und|,|bis)\\s*${ORD})?\\s+${SEASON}`,
        "i",
      ),
      build: (match) => {
        const first = toNumber(match[1]!);
        const second = match[2] ? toNumber(match[2]) : null;
        if (!first) {
          return null;
        }
        if (second === null) {
          return seasons([first]);
        }
        return /bis/i.test(match[0]) ? seasons(range(first, second)) : seasons([first, second]);
      },
    },
  ];

  for (const { regex, build } of patterns) {
    const match = regex.exec(segment);
    if (!match) {
      continue;
    }
    const scope = build(match);
    if (!scope) {
      continue;
    }
    const rest = `${segment.slice(0, match.index)} ${segment.slice(match.index + match[0].length)}`;
    return { scope, rest };
  }
  return { scope: { kind: "all" }, rest: segment };
}

function seasons(values: number[]): WatchedScope | null {
  const unique = [...new Set(values.filter((value) => value >= 1 && value <= MAX_SEASON))].sort(
    (a, b) => a - b,
  );
  return unique.length > 0 ? { kind: "seasons", seasons: unique } : null;
}

/**
 * Zerlegt einen Satz wie «Breaking Bad, Dark Staffel 1 bis 2 und The Office bis Staffel 3 Folge 4»
 * in Einträge. Abschnitte ohne Titel (nur Füllwörter) fallen weg; höchstens
 * {@link MAX_VOICE_ENTRIES} Einträge, doppelte Suchbegriffe nur einmal.
 */
export function parseWatchedText(text: string): ParsedEntry[] {
  const entries: ParsedEntry[] = [];
  const seen = new Set<string>();
  for (const segment of text.split(SPLIT)) {
    if (!segment || !segment.trim()) {
      continue;
    }
    const { scope, rest } = extractScope(segment.trim());
    const query = stripFillers(rest.replace(/\s+/g, " ").trim());
    if (query.length < 2) {
      continue;
    }
    const key = normalizeTitle(query);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    entries.push({ query, scope });
    if (entries.length >= MAX_VOICE_ENTRIES) {
      break;
    }
  }
  return entries;
}

/** Kleinbuchstaben ohne Akzente und Satzzeichen, «&» als «und». */
export function normalizeTitle(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ß/g, "ss")
    .replace(/&/g, " und ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function levenshtein(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(current[j - 1]! + 1, previous[j]! + 1, previous[j - 1]! + cost);
    }
    previous = current;
  }
  return previous[b.length]!;
}

/**
 * Wie gut passt ein Titelname zum gesprochenen Suchbegriff (0 bis 1)? Führende Artikel zählen
 * nicht; enthält der Name den Begriff als ganze Wörter (oder umgekehrt), gibt es mindestens 0.8.
 */
export function matchScore(query: string, name: string): number {
  const strip = (value: string) => normalizeTitle(value).replace(/^(the|die|der|das|a|an) /, "");
  const a = strip(query);
  const b = strip(name);
  if (!a || !b) {
    return 0;
  }
  if (a === b) {
    return 1;
  }
  const ratio = 1 - levenshtein(a, b) / Math.max(a.length, b.length);
  const contains = ` ${b} `.includes(` ${a} `) || ` ${a} `.includes(` ${b} `);
  return contains ? Math.max(ratio, 0.8) : ratio;
}

/** Mindestwert, ab dem ein Treffer vorausgewählt wird. */
export const AUTO_SELECT_SCORE = 0.6;

/** Kurze Beschreibung des Umfangs für die Bestätigungsliste. */
export function describeScope(scope: WatchedScope): string {
  switch (scope.kind) {
    case "all":
      return "Ganz gesehen";
    case "seasons":
      return describeSeasons(scope.seasons);
    case "episodes": {
      const upTo = `Staffel ${scope.season} bis Folge ${scope.episode}`;
      return scope.fullSeasons.length > 0 ? `${describeSeasons(scope.fullSeasons)}, ${upTo}` : upTo;
    }
  }
}

function describeSeasons(values: number[]): string {
  if (values.length === 1) {
    return `Staffel ${values[0]}`;
  }
  const contiguous = values.every(
    (value, index) => index === 0 || value === values[index - 1]! + 1,
  );
  if (contiguous) {
    return `Staffeln ${values[0]}–${values[values.length - 1]}`;
  }
  return `Staffeln ${values.slice(0, -1).join(", ")} und ${values[values.length - 1]}`;
}
