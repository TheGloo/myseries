import { formatTitleId, parseTitleId, type PublicTitleId } from "../catalog/ids.js";

export interface TrackerCliArgs {
  /** Nur diesen Titel prüfen (`--title movie-603`), sonst alle. */
  title?: PublicTitleId;
}

export class TrackerCliArgsError extends Error {
  override readonly name = "TrackerCliArgsError";
}

export const TRACKER_CLI_USAGE =
  "Aufruf: pnpm --filter api tracker:run [--title <movie|tv>-<tmdbId>]";

/** Parst die Argumente von `tracker:run`; wirft TrackerCliArgsError bei ungültiger Eingabe. */
export function parseTrackerArgs(argv: readonly string[]): TrackerCliArgs {
  const args: TrackerCliArgs = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;
    if (arg === "--") {
      continue;
    }
    let value: string | undefined;
    if (arg === "--title") {
      value = argv[++i];
    } else if (arg.startsWith("--title=")) {
      value = arg.slice("--title=".length);
    } else {
      throw new TrackerCliArgsError(`Unbekanntes Argument: ${arg}`);
    }
    const parsed = value === undefined ? null : parseTitleId(value);
    if (!parsed) {
      throw new TrackerCliArgsError("--title erwartet eine ID wie movie-603 oder tv-1399");
    }
    args.title = formatTitleId(parsed.type, parsed.tmdbId);
  }
  return args;
}
