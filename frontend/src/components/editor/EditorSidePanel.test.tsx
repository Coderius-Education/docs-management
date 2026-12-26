import { renderToStaticMarkup } from 'react-dom/server';
import { MantineProvider } from '@mantine/core';
import type { ComponentProps } from 'react';
import { describe, expect, it } from 'vitest';
import { EditorSidePanel, type SidePanelState } from './EditorSidePanel';

const panel: SidePanelState = {
  open: true,
  tab: 'suggesties',
  drawer: false,
  show: () => {},
  close: () => {},
  toggle: () => {},
};
const render = (props: Partial<ComponentProps<typeof EditorSidePanel>>) =>
  renderToStaticMarkup(
    <MantineProvider>
      <EditorSidePanel panel={panel} settings="Velden" preview="Zo" {...props} />
    </MantineProvider>,
  );

describe('EditorSidePanel', () => {
  it('has no tab for suggestions without content and falls back to the first tab', () => {
    const html = render({});
    expect(html).not.toContain('Suggesties');
    expect(html).toContain('Velden');
  });
  it('shows suggestions passed in through the slot, with their mark on the tab', () => {
    const html = render({ suggestions: 'Drie tips', suggestionsMark: '3' });
    expect(html).toContain('Suggesties');
    expect(html).toContain('Drie tips');
    expect(html).not.toContain('Velden');
  });
  it('renders nothing while it is closed', () => {
    expect(render({ panel: { ...panel, open: false } })).not.toContain('Velden');
  });
});
