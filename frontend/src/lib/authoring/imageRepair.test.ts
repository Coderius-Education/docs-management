import { describe, expect, it } from 'vitest';
import { findImageProblems } from './assets';
import { imageAlt, replaceImage } from './imageRepair';

function fix(source: string) {
  const [problem] = findImageProblems(source);
  return replaceImage(source, problem, './nieuw.png', 'Nieuwe tekst');
}

describe('image problems', () => {
  it('knows the place and the description of the image', () => {
    const source = 'Tekst\n\n![Schema](blob:abc) erna';
    const [problem] = findImageProblems(source);
    expect(source.slice(problem.from, problem.to)).toBe('![Schema](blob:abc)');
    expect(problem.url).toBe('blob:abc');
    expect(imageAlt(source, problem)).toBe('Schema');
  });
  it('replaces only the image', () => {
    expect(fix('Voor ![Schema](blob:abc) erna')).toBe(
      'Voor ![Nieuwe tekst](<./nieuw.png>) erna',
    );
  });
  it('keeps the other attributes of an img tag', () => {
    expect(fix('<img alt="Oud" width={200} src="blob:abc" />')).toBe(
      '<img alt={"Nieuwe tekst"} width={200} src={"./nieuw.png"} />',
    );
    expect(fix('<img src="data:image/png;base64,a" width={200} />')).toBe(
      '<img src={"./nieuw.png"} alt={"Nieuwe tekst"} width={200} />',
    );
  });
});
