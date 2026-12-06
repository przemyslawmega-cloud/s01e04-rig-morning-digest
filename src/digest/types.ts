/** Only these status values are accepted when validating a log entry. */
export type DigestStatus = 'ok' | 'retry' | 'fail';

/** Counts of valid log entries, not jobs or their final statuses. */
export type DigestCounts = Record<DigestStatus, number>;

/** One job's valid entries, processed in their original file order. */
export type DigestRow = {
  job: string;
  /** Owner from the latest entry, including an explicit null. */
  owner: string | null;
  /** Total valid entries for this job, including retry and fail entries. */
  runs: number;
  /** Number of this job's entries whose status is retry. */
  retries: number;
  lastStatus: DigestStatus;
  /** Latest supplied error string; successful attempts do not clear it. */
  lastError: string | null;
  /** True if any entry failed, even when lastStatus has recovered to ok. */
  hasFail: boolean;
  /** Original timestamp of the first entry; its offset is preserved. */
  firstAt: string;
  /** Original timestamp of the latest entry; its offset is preserved. */
  lastAt: string;
};

/** A present file, including empty files and files with no valid entries. */
export type DigestNight = {
  night: string;
  /** One row per job, sorted ascending by job using code-unit string order. */
  rows: DigestRow[];
  /** Nonblank lines rejected by JSON parsing or entry validation. */
  malformedLines: number;
  /** Each valid entry increments exactly one status count. */
  counts: DigestCounts;
};

/**
 * Contract for the shared synchronous reader readNight(runsDir, night).
 *
 * Read runsDir/<night>.jsonl. Accept only YYYY-MM-DD night names (no path
 * components); return null for an invalid name or a missing file/directory
 * (ENOENT). Other filesystem errors propagate rather than becoming a 404.
 *
 * Ignore blank lines, including a trailing newline. A nonblank line must be a
 * JSON object with a nonempty string job, an ISO 8601 at timestamp with an
 * explicit timezone (Z or an offset), a status validated against DigestStatus,
 * and owner as a string or null. If present, error must be a string. Reject an
 * invalid timestamp or any invalid required field as one malformed line; do
 * not throw or partially count that entry. Extra fields are ignored.
 *
 * Aggregate valid entries in file order, not timestamp order: firstAt comes
 * from the first entry, while owner, lastStatus and lastAt come from the latest
 * entry. Never rewrite timestamp strings or normalize their offsets. Retain
 * the latest supplied error across later entries without error, including ok
 * entries; lastError is null only if no entry supplied an error. hasFail stays
 * true once any entry for that job has status fail.
 *
 * The reader, not its callers, sorts rows by job ascending using code-unit
 * string comparison (not locale-dependent sorting). counts includes every
 * valid entry once, regardless of a job's final status; counts.fail > 0 means
 * some failure occurred that night. The sum of counts equals the sum of runs.
 * An empty/blank-only file returns rows: [], malformedLines: 0 and all counts
 * zero, never null. A malformed-only file also has no rows and zero counts,
 * but retains its malformedLines count. No runtime reader is imported here.
 */
export type ReadNight = (runsDir: string, night: string) => DigestNight | null;
