import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/client';
import { afterSave, saveFailure } from './pageSave';

const saved = { branch: 'b', content: 'sent', sha: 'new', sent: 'sent' };

describe('afterSave', () => {
  it('keeps text typed while the save was running', () => {
    expect(afterSave(saved, 'sent and more', 'old')).toEqual({
      baseline: { content: 'sent', sha: 'new' },
      text: 'sent and more',
    });
  });
  it('shows the merged text when nothing was typed meanwhile', () => {
    const merged = { ...saved, content: 'sent + theirs', merged: true };
    expect(afterSave(merged, 'sent', 'old')).toEqual({
      baseline: { content: 'sent + theirs', sha: 'new' },
      text: 'sent + theirs',
    });
  });
  it('lets the next save merge again when both sides changed during a save', () => {
    const merged = { ...saved, content: 'sent + theirs', merged: true };
    expect(afterSave(merged, 'sent and more', 'old')).toEqual({
      baseline: { content: 'sent', sha: 'old' },
      text: 'sent and more',
    });
  });
});

describe('saveFailure', () => {
  it('passes a conflict on with the text it was about', () => {
    const conflict = {
      file: 'les.mdx',
      segments: [],
      hunks: [],
      current_sha: 's',
      current_content: 'x',
    };
    expect(
      saveFailure(new ApiError(409, 'Conflict', { conflict }), 'b', 'mine'),
    ).toEqual({ conflict: { ...conflict, branch: 'b', mine: 'mine' } });
  });
  it('explains a plain refusal and keeps other errors readable', () => {
    expect(saveFailure(new ApiError(409, 'Conflict'), 'b', '').message).toContain(
      'Je eigen tekst blijft bewaard',
    );
    expect(saveFailure(new ApiError(502, 'GitHub weg'), 'b', '').message).toContain(
      'GitHub weg',
    );
  });
});
