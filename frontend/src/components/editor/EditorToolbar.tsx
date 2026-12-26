import {
  ActionIcon,
  Anchor,
  Button,
  Group,
  Kbd,
  Loader,
  Menu,
  SegmentedControl,
  Text,
  Title,
} from '@mantine/core';
import {
  IconAdjustmentsHorizontal,
  IconArrowRight,
  IconCheck,
  IconDeviceFloppy,
  IconDots,
  IconExternalLink,
  IconMaximize,
  IconMinimize,
  IconPencil,
} from '@tabler/icons-react';
import type { ReactNode, Ref } from 'react';
import { Link } from 'react-router';
import { BlockMenu, type BlockKind } from './BlockMenu';
import { PANEL_ID } from './EditorSidePanel';

export interface SaveObstacle {
  /** Short, because it stands beside the button. */
  label: string;
  message?: string;
  onGo?: () => void;
}
export type SaveState = 'saved' | 'dirty' | 'saving';

/** Plakt bovenaan de editor: titel, weergave, invoegen en opslaan. */
export function EditorToolbar({
  title,
  location,
  concept,
  saveState,
  savedAt,
  obstacle,
  obstacleRef,
  saveDisabled,
  onSave,
  onSaveAs,
  mode,
  onModeChange,
  modeDisabled,
  blocks,
  settings,
  suggestions,
  previewOrigin,
  focus,
  onToggleFocus,
}: {
  title: string;
  location: string;
  concept: { title: string; number?: number };
  saveState: SaveState;
  savedAt?: Date;
  /** Why saving is impossible now, and the way to the place that fixes it. */
  obstacle?: SaveObstacle;
  obstacleRef?: Ref<HTMLButtonElement>;
  saveDisabled: boolean;
  onSave: () => void;
  onSaveAs: () => void;
  mode: string;
  onModeChange: (mode: string) => void;
  modeDisabled: boolean;
  /** Het menu 'Blok toevoegen'; weg als de pagina niet visueel te bewerken is. */
  blocks?: {
    site: string;
    disabled: boolean;
    onPick: (kind: BlockKind) => void;
  };
  settings?: { open: boolean; mark?: ReactNode; onToggle: () => void };
  /** Slot for the suggestions counter. */
  suggestions?: ReactNode;
  previewOrigin?: string;
  focus: boolean;
  onToggleFocus: () => void;
}) {
  return (
    <div className="editor-session-toolbar">
      <div className="editor-toolbar-row">
        <div className="editor-toolbar-title">
          <Title order={2} size="h4" title={title} lineClamp={1}>
            {title}
          </Title>
          <Group gap={6} wrap="nowrap" className="editor-toolbar-meta">
            <Group
              gap={4}
              wrap="nowrap"
              role="status"
              className="editor-save-state"
            >
              {saveState === 'saving' ? (
                <Loader size={12} aria-hidden />
              ) : saveState === 'dirty' ? (
                <IconPencil size={14} aria-hidden />
              ) : (
                <IconCheck size={14} aria-hidden />
              )}
              <Text size="xs" span>
                {saveState === 'saving'
                  ? 'Bezig met opslaan'
                  : saveState === 'dirty'
                    ? 'Niet opgeslagen'
                    : savedAt
                      ? `Opgeslagen om ${savedAt.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}`
                      : 'Opgeslagen'}
              </Text>
            </Group>
            {concept.number ? (
              <Anchor
                component={Link}
                to={`/concepten/${concept.number}`}
                size="xs"
                truncate
                title={concept.title}
                className="editor-concept"
              >
                {concept.title}
              </Anchor>
            ) : (
              <Text
                size="xs"
                c="dimmed"
                truncate
                span
                className="editor-concept"
              >
                {concept.title}
              </Text>
            )}
            <Text
              size="xs"
              c="dimmed"
              truncate
              span
              title={location}
              className="editor-path"
            >
              {location}
            </Text>
          </Group>
        </div>
        <div className="editor-toolbar-tools">
          <SegmentedControl
            size="xs"
            disabled={modeDisabled}
            aria-label="Editorweergave"
            value={mode}
            onChange={onModeChange}
            data={[
              { value: 'visual', label: 'Bewerken' },
              { value: 'preview', label: 'Voorbeeld' },
              { value: 'raw', label: 'Broncode' },
            ]}
          />
          {blocks && (
            <BlockMenu
              site={blocks.site}
              disabled={blocks.disabled}
              onPick={blocks.onPick}
            />
          )}
          {suggestions}
          {settings && (
            <Button
              size="xs"
              variant={settings.open ? 'light' : 'default'}
              aria-expanded={settings.open}
              aria-controls={settings.open ? PANEL_ID : undefined}
              className="editor-settings-button"
              leftSection={<IconAdjustmentsHorizontal size={14} aria-hidden />}
              rightSection={settings.mark}
              onClick={settings.onToggle}
            >
              <span className="editor-settings-label">Instellingen</span>
            </Button>
          )}
        </div>
        {obstacle && (
          <div className="editor-toolbar-obstacle">
            {obstacle.onGo ? (
              <Button
                ref={obstacleRef}
                size="compact-xs"
                variant="subtle"
                color="red"
                title={obstacle.message}
                rightSection={<IconArrowRight size={12} aria-hidden />}
                onClick={obstacle.onGo}
              >
                {obstacle.label}
              </Button>
            ) : (
              <Text size="xs" c="dimmed">
                {obstacle.label}
              </Text>
            )}
          </div>
        )}
        <Group gap={6} wrap="nowrap" className="editor-toolbar-save">
          {focus && (
            <ActionIcon
              variant="default"
              size={30}
              aria-label="Volledig scherm sluiten"
              title="Volledig scherm sluiten"
              onClick={onToggleFocus}
            >
              <IconMinimize size={16} />
            </ActionIcon>
          )}
          <Menu position="bottom-end" width={300}>
            <Menu.Target>
              <ActionIcon variant="default" size={30} aria-label="Meer acties">
                <IconDots size={16} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item
                disabled={saveDisabled}
                leftSection={<IconDeviceFloppy size={16} aria-hidden />}
                onClick={onSaveAs}
              >
                Opslaan met omschrijving of in ander concept…
              </Menu.Item>
              {previewOrigin && (
                <Menu.Item
                  leftSection={<IconExternalLink size={16} aria-hidden />}
                  component="a"
                  href={previewOrigin}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Cursusvoorbeeld
                </Menu.Item>
              )}
              {!focus && (
                <Menu.Item
                  leftSection={<IconMaximize size={16} aria-hidden />}
                  onClick={onToggleFocus}
                >
                  Volledig scherm
                </Menu.Item>
              )}
              <Menu.Divider />
              <Menu.Label>
                Selecteer tekst voor opmaak, typ <Kbd size="xs">/</Kbd> voor
                tekstblokken. Opslaan kan ook met <Kbd size="xs">Ctrl</Kbd> of{' '}
                <Kbd size="xs">⌘</Kbd> + <Kbd size="xs">S</Kbd>.
              </Menu.Label>
            </Menu.Dropdown>
          </Menu>
          <Button
            size="xs"
            disabled={saveDisabled}
            loading={saveState === 'saving'}
            onClick={onSave}
          >
            Opslaan
          </Button>
        </Group>
      </div>
    </div>
  );
}
