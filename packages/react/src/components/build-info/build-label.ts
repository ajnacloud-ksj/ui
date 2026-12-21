/** One build's stamp, as the AJNA_BUILD_* contract defines it. Unknown values are null, undefined or "". */
export interface BuildStamp {
  /** The full commit, with a "-dirty" suffix for a local build from a changed tree. */
  commit?: string | null;
  /** The branch name, without "refs/heads/". */
  ref?: string | null;
  /** UTC "YYYY-MM-DDTHH:MM:SSZ". */
  time?: string | null;
}

const DIRTY = "-dirty";
const SHORT_LENGTH = 7;

function known(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** "<ref> · <sha7>", "<sha7>" without a ref, or null when the commit is unknown. */
export function buildLabel({ commit, ref }: BuildStamp): string | null {
  const full = known(commit);
  if (!full) return null;
  const dirty = full.endsWith(DIRTY);
  const sha = (dirty ? full.slice(0, -DIRTY.length) : full).slice(
    0,
    SHORT_LENGTH,
  );
  const short = dirty ? `${sha}${DIRTY}` : sha;
  const branch = known(ref);
  return branch ? `${branch} · ${short}` : short;
}

/** True only when both commits are known and not the same. */
export function buildsDiffer(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const left = known(a);
  const right = known(b);
  return left !== null && right !== null && left !== right;
}
