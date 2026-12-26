import { ApiError } from '../api/client';
import type { SaveConflict, SaveResult } from '../api/git';

export interface SavedPage {
  content: string;
  branch: string;
  sha: string;
  /** The server merged in someone else's save: `content` replaces the editor text. */
  merged?: boolean;
  /** The editor text this save started from; text typed since then is newer. */
  sent?: string;
}

export interface SaveFailure {
  message?: string;
  conflict?: SaveConflict & { branch: string; mine: string };
}

export const defaultSaveMessage = (path: string) =>
  `Lesmateriaal bijwerken: ${path}`;

export function savedContent(result: SaveResult, snapshot: string) {
  return {
    content:
      result.merged && result.content !== undefined ? result.content : snapshot,
    sha: result.content_sha,
    merged: !!result.merged,
  };
}

export function saveFailure(
  err: unknown,
  branch: string,
  mine: string,
): SaveFailure {
  if (!(err instanceof ApiError) || err.status !== 409)
    return { message: String(err) };
  const detail = err.detail as { conflict?: SaveConflict } | undefined;
  return detail?.conflict
    ? { conflict: { ...detail.conflict, branch, mine } }
    : {
        message:
          'Deze pagina is op de server gewijzigd. Je eigen tekst blijft bewaard. Vergelijk de nieuwste versie voordat je opnieuw opslaat.',
      };
}

/**
 * What the editor continues from after a save. When the server merged while the
 * teacher kept typing, the editor text does not contain that merge. Keeping the
 * old sha makes the next save collide on purpose, so the server merges the newer
 * text with `sent` as the common base.
 */
export function afterSave(
  result: SavedPage,
  editorText: string,
  previousSha: string | null,
): { baseline: { content: string; sha: string | null }; text: string } {
  const sent = result.sent ?? result.content;
  if (!result.merged || editorText === sent)
    return {
      baseline: { content: result.content, sha: result.sha },
      text: result.merged ? result.content : editorText,
    };
  return { baseline: { content: sent, sha: previousSha }, text: editorText };
}
