import { CloseButton, Drawer, Group, Tabs } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useEffect, useState, type ReactNode } from 'react';

export type PanelTab = 'instellingen' | 'suggesties' | 'voorbeeld';
export const PANEL_ID = 'editor-zijpaneel';
const STORAGE_KEY = 'editor-zijpaneel';
const labels: Record<PanelTab, string> = {
  instellingen: 'Instellingen',
  suggesties: 'Suggesties',
  voorbeeld: 'Voorbeeld',
};

export interface SidePanelState {
  open: boolean;
  tab: PanelTab;
  /** Too narrow to sit beside the text: the panel covers it as a drawer. */
  drawer: boolean;
  show: (tab: PanelTab) => void;
  close: () => void;
  /** For a toolbar button: a second click on the open tab closes the panel. */
  toggle: (tab: PanelTab) => void;
}

function stored(): { open: boolean; tab: PanelTab } {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '');
    if (value?.tab in labels)
      return { open: value.open === true, tab: value.tab };
  } catch {
    /* No storage, or nothing stored yet. */
  }
  return { open: false, tab: 'instellingen' };
}

export function useSidePanel(): SidePanelState {
  const drawer = !!useMediaQuery('(max-width: 62em)', false, {
    getInitialValueInEffect: false,
  });
  // A drawer covers the lesson, so it never opens by itself.
  const [state, setState] = useState(() => {
    const saved = stored();
    return { ...saved, open: saved.open && !drawer };
  });
  useEffect(() => {
    if (drawer) setState((previous) => ({ ...previous, open: false }));
  }, [drawer]);
  function change(next: { open: boolean; tab: PanelTab }) {
    setState(next);
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(drawer ? { ...stored(), tab: next.tab } : next),
      );
    } catch {
      /* The panel works without remembering. */
    }
  }
  return {
    ...state,
    drawer,
    show: (tab) => change({ open: true, tab }),
    close: () => change({ ...state, open: false }),
    toggle: (tab) => change({ open: !(state.open && state.tab === tab), tab }),
  };
}

/** A slot without content has no tab. */
export function EditorSidePanel({
  panel,
  settings,
  settingsMark,
  suggestions,
  suggestionsMark,
  preview,
}: {
  panel: SidePanelState;
  settings?: ReactNode;
  settingsMark?: ReactNode;
  suggestions?: ReactNode;
  suggestionsMark?: ReactNode;
  preview?: ReactNode;
}) {
  const tabs = (
    [
      ['instellingen', settings, settingsMark],
      ['suggesties', suggestions, suggestionsMark],
      ['voorbeeld', preview, undefined],
    ] as [PanelTab, ReactNode, ReactNode][]
  ).filter(([, content]) => content);
  if (!tabs.length) return null;
  const active = tabs.some(([tab]) => tab === panel.tab)
    ? panel.tab
    : tabs[0][0];
  const body = (
    <Tabs
      value={active}
      onChange={(tab) => tab && panel.show(tab as PanelTab)}
      keepMounted={false}
      className="editor-panel-tabs"
    >
      <Group gap={0} wrap="nowrap" className="editor-panel-head">
        <Tabs.List grow>
          {tabs.map(([tab, , mark]) => (
            <Tabs.Tab key={tab} value={tab} rightSection={mark}>
              {labels[tab]}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        <CloseButton
          mx={6}
          aria-label="Zijpaneel sluiten"
          onClick={panel.close}
        />
      </Group>
      {tabs.map(([tab, content]) => (
        <Tabs.Panel key={tab} value={tab} className="editor-panel-body">
          {content}
        </Tabs.Panel>
      ))}
    </Tabs>
  );
  if (panel.drawer)
    return (
      <Drawer.Root
        opened={panel.open}
        onClose={panel.close}
        position="right"
        size="min(100%, 48em)"
        transitionProps={{ duration: 0 }}
      >
        <Drawer.Overlay />
        <Drawer.Content id={PANEL_ID} aria-label="Zijpaneel">
          {body}
        </Drawer.Content>
      </Drawer.Root>
    );
  if (!panel.open) return null;
  return (
    <aside id={PANEL_ID} className="editor-panel" aria-label="Zijpaneel">
      {body}
    </aside>
  );
}
