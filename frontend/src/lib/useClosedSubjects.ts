import { useLocalStorage } from '@mantine/hooks';
import { useCallback } from 'react';

import {
  isSidebarOpen,
  parseClosed,
  SIDEBAR_CLOSED_KEY,
  SIDEBAR_OPENED_KEY,
} from './subjectGroups';

/** Remembered open/closed state of the Vak folders; Vakken are open unless closed. */
export function useClosedSubjects(storageKey: string) {
  const [closed, setClosed] = useLocalStorage<string[]>({
    key: storageKey,
    defaultValue: [],
    getInitialValueInEffect: false,
    deserialize: parseClosed,
  });

  const isOpen = useCallback((key: string) => !closed.includes(key), [closed]);

  const toggle = useCallback(
    (key: string) =>
      setClosed((current) =>
        current.includes(key) ? current.filter((k) => k !== key) : [...current, key],
      ),
    [setClosed],
  );

  const setAll = useCallback(
    (keys: string[], open: boolean) =>
      setClosed((current) =>
        open
          ? current.filter((k) => !keys.includes(k))
          : [...new Set([...current, ...keys])],
      ),
    [setClosed],
  );

  return { isOpen, toggle, setAll };
}

/** The sidebar opens the current Vak by itself and remembers what the teacher opened or closed. */
export function useSidebarSubjects(current: string | undefined) {
  const [closed, setClosed] = useLocalStorage<string[]>({
    key: SIDEBAR_CLOSED_KEY,
    defaultValue: [],
    getInitialValueInEffect: false,
    deserialize: parseClosed,
  });
  const [opened, setOpened] = useLocalStorage<string[]>({
    key: SIDEBAR_OPENED_KEY,
    defaultValue: [],
    getInitialValueInEffect: false,
    deserialize: parseClosed,
  });
  const isOpen = (key: string) => isSidebarOpen(key, current, opened, closed);
  const toggle = (key: string) => {
    const open = isOpen(key);
    const without = (keys: string[]) => keys.filter((k) => k !== key);
    setClosed(open ? [...without(closed), key] : without(closed));
    setOpened(open ? without(opened) : [...without(opened), key]);
  };
  return { isOpen, toggle };
}
