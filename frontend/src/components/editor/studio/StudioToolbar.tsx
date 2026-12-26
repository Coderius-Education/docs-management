import './studio.css';
import {
  ActionIcon,
  Anchor,
  Button,
  Group,
  Menu,
  Text,
  Title,
  Tooltip,
  type ButtonProps,
} from '@mantine/core';
import {
  IconAlertCircle,
  IconDeviceDesktop,
  IconDeviceMobile,
  IconDotsVertical,
  IconExternalLink,
  IconMoon,
  IconSun,
} from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';

export interface ToolbarProblem {
  id: string;
  message: string;
  place: string;
}

const points = (count: number) => `${count} ${count === 1 ? 'punt' : 'punten'}`;

/** One bar for a page editor: what you edit, the tools, and saving with the reason it cannot. */
export function StudioToolbar<P extends ToolbarProblem>({
  title,
  parent,
  conceptTitle,
  tools,
  problems,
  onProblem,
  waiting,
  dirty,
  saveDisabled,
  onSave,
  previewUrl,
  note,
}: {
  title: string;
  parent?: { label: string; to: string };
  conceptTitle: string;
  tools?: ReactNode;
  problems: P[];
  onProblem?: (problem: P) => void;
  /** Why saving has to wait for something that is not a problem in the content. */
  waiting?: string;
  dirty: boolean;
  saveDisabled: boolean;
  onSave: () => void;
  previewUrl?: string;
  /** Extra line in the menu, e.g. where inherited values come from. */
  note?: ReactNode;
}) {
  return (
    <div className="studio-toolbar">
      <div className="studio-toolbar-title">
        <Title order={3} size="h4" lineClamp={1} title={title}>
          {title}
        </Title>
        <Text size="xs" c="dimmed" lineClamp={1} title={conceptTitle}>
          {parent && (
            <>
              <Anchor component={Link} to={parent.to} inherit>
                {parent.label}
              </Anchor>
              {' · '}
            </>
          )}
          {conceptTitle}
        </Text>
      </div>
      {tools && <div className="studio-toolbar-tools">{tools}</div>}
      <div className="studio-toolbar-save">
        {problems.length > 0 && (
          // The chosen problem gets the focus, so the menu must not take it back.
          <Menu position="bottom-end" withinPortal returnFocus={false} width={320}>
            <Menu.Target>
              <Button
                size="sm"
                px="xs"
                variant="light"
                color="orange"
                c="light-dark(#7a3300, #ffd8a8)"
                className="studio-toolbar-problems"
                id="studio-save-reason"
                leftSection={<IconAlertCircle size={16} />}
              >
                Eerst {points(problems.length)} oplossen
              </Button>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Label>Hierna kun je opslaan. Kies een punt om ernaartoe te gaan.</Menu.Label>
              {problems.map((problem) => (
                <Menu.Item key={problem.id} onClick={() => onProblem?.(problem)}>
                  <Text size="sm">{problem.message}</Text>
                  <Text size="xs" c="dimmed">
                    {problem.place}
                  </Text>
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
        )}
        <Text
          size="sm"
          role="status"
          id={problems.length ? undefined : 'studio-save-reason'}
          className="studio-toolbar-status"
        >
          {waiting ?? (dirty ? 'Niet opgeslagen' : 'Opgeslagen')}
        </Text>
        <Button disabled={saveDisabled} onClick={onSave} aria-describedby="studio-save-reason">
          Opslaan…
        </Button>
        {(previewUrl || note) && (
          <Menu position="bottom-end" withinPortal width={280}>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" size="lg" aria-label="Meer">
                <IconDotsVertical size={18} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              {previewUrl && (
                <Menu.Item
                  component="a"
                  href={previewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  leftSection={<IconExternalLink size={14} />}
                >
                  Voorbeeld in nieuw tabblad
                </Menu.Item>
              )}
              {note && <Menu.Label>{note}</Menu.Label>}
            </Menu.Dropdown>
          </Menu>
        )}
      </div>
    </div>
  );
}

/** A tool that shrinks to its icon when the bar gets narrow. */
export function ToolButton({
  label,
  text = label,
  icon,
  active = false,
  ...button
}: ButtonProps & {
  label: string;
  /** Shorter visible text; it must be part of the label. */
  text?: string;
  icon: ReactNode;
  active?: boolean;
  onClick?: () => void;
}) {
  return (
    <Tooltip label={label} openDelay={400}>
      <Button size="sm" px="xs" variant={active ? 'light' : 'default'} aria-label={label} {...button}>
        {icon}
        <span className="studio-tool-label">{text}</span>
      </Button>
    </Tooltip>
  );
}

export function CanvasView({
  device,
  onDevice,
  mode,
  onMode,
}: {
  device: 'desktop' | 'mobile';
  onDevice: (device: 'desktop' | 'mobile') => void;
  mode: 'light' | 'dark';
  onMode: (mode: 'light' | 'dark') => void;
}) {
  const other = mode === 'light' ? 'Donker voorbeeld' : 'Licht voorbeeld';
  return (
    <Group gap={2} wrap="nowrap" role="group" aria-label="Weergave van de pagina">
      {(
        [
          ['desktop', 'Desktopvoorbeeld', IconDeviceDesktop],
          ['mobile', 'Mobielvoorbeeld', IconDeviceMobile],
        ] as const
      ).map(([value, label, Icon]) => (
        <Tooltip key={value} label={label}>
          <ActionIcon
            size="lg"
            variant={device === value ? 'light' : 'subtle'}
            aria-label={label}
            aria-pressed={device === value}
            onClick={() => onDevice(value)}
          >
            <Icon size={18} />
          </ActionIcon>
        </Tooltip>
      ))}
      <Tooltip label={other}>
        <ActionIcon
          size="lg"
          variant="subtle"
          aria-label={other}
          onClick={() => onMode(mode === 'light' ? 'dark' : 'light')}
        >
          {mode === 'light' ? <IconMoon size={18} /> : <IconSun size={18} />}
        </ActionIcon>
      </Tooltip>
    </Group>
  );
}

/** Focuses the control of a field once its panel, fold or drawer is on screen. */
export function focusField(selector: string) {
  let tries = 0;
  const attempt = () => {
    const place = [...document.querySelectorAll<HTMLElement>(selector)].find(
      (element) => element.offsetParent !== null,
    );
    if (!place) {
      if (tries++ < 30) setTimeout(attempt, 50);
      return;
    }
    const control = place.matches('input, textarea, [tabindex]')
      ? place
      : (place.querySelector<HTMLElement>('input, textarea, [contenteditable="true"], button') ??
        place);
    place.scrollIntoView({ block: 'center' });
    control.focus({ preventScroll: true });
  };
  // A drawer moves the focus to its first control when it opens; come after that.
  setTimeout(attempt, 100);
}
