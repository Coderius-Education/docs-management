export const IMAGE_ACTION = 'coderius:afbeelding';
export interface ImageAction {
  url: string;
  action: 'replace' | 'remove';
}
export const IMAGE_PROBLEM_CLASS = 'image-problem';

/**
 * Stands in the text where an image cannot be kept. Plain DOM, because it lives
 * inside a ProseMirror node; the surrounding LessonEditor handles the event.
 */
export function imageNotice(url: string, alt: string): HTMLElement {
  const notice = document.createElement('span');
  notice.className = IMAGE_PROBLEM_CLASS;
  notice.contentEditable = 'false';
  notice.dataset.url = url;
  const text = document.createElement('span');
  text.textContent = `${alt ? `Afbeelding ‘${alt}’` : 'Deze afbeelding'} staat alleen op jouw computer of heeft een ongeldig adres. Vervang of verwijder hem om te kunnen opslaan.`;
  notice.append(text);
  for (const [action, label] of [
    ['replace', 'Afbeelding vervangen'],
    ['remove', 'Afbeelding verwijderen'],
  ] as const) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    // The text editor would take a click as a selection and Enter as a new line.
    for (const type of ['mousedown', 'keydown'])
      button.addEventListener(type, (event) => event.stopPropagation());
    button.addEventListener('click', () =>
      button.dispatchEvent(
        new CustomEvent<ImageAction>(IMAGE_ACTION, {
          bubbles: true,
          detail: { url, action },
        }),
      ),
    );
    notice.append(button);
  }
  return notice;
}
