/** Mantine only gives a closed fold no height, so its links would still take the keyboard focus. */
export const closedStyles = (open: boolean) =>
  open ? undefined : { collapse: { visibility: 'hidden' as const } };
