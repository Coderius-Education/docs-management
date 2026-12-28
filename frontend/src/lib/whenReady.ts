/** Runs `then` once `find` returns something, for targets that are still opening. */
export function whenReady<T>(
  find: () => T | null | undefined,
  then: (value: T) => void,
  timeout = 5000,
): () => void {
  const started = performance.now();
  let frame = requestAnimationFrame(function check() {
    const value = find();
    if (value) then(value);
    else if (performance.now() - started < timeout)
      frame = requestAnimationFrame(check);
  });
  return () => cancelAnimationFrame(frame);
}

/**
 * Like whenReady, for an element inside something that opens: waits until it
 * accepts focus and stands still. A drawer also moves focus itself just after
 * it opens, which these frames outlast.
 */
export function whenSettled(
  find: () => HTMLElement | null | undefined,
  then: (element: HTMLElement) => void,
): () => void {
  let place = '';
  let frames = 0;
  return whenReady(() => {
    const element = find();
    if (!element?.offsetParent || element.closest('[inert]')) return null;
    const { top, left, height } = element.getBoundingClientRect();
    const now = `${top},${left},${height}`;
    frames = now === place ? frames + 1 : 0;
    place = now;
    return frames >= 5 ? element : null;
  }, then);
}
