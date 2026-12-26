import { Group, Paper, Text } from '@mantine/core';
import { IconInfoCircle } from '@tabler/icons-react';
import type { ReactNode } from 'react';

/** A calm message in the place it is about, with the way out beside it. */
export function EditorNotice({
  children,
  actions,
  detail,
}: {
  children: ReactNode;
  actions?: ReactNode;
  detail?: string;
}) {
  return (
    <Paper withBorder px="sm" py={8} className="editor-notice" role="status">
      <Group gap="sm" justify="space-between">
        <Group
          gap="xs"
          wrap="nowrap"
          align="flex-start"
          className="editor-notice-text"
        >
          <IconInfoCircle size={18} aria-hidden />
          <Text size="sm" component="div">
            {children}
          </Text>
        </Group>
        {actions && <Group gap="xs">{actions}</Group>}
      </Group>
      {detail && (
        <details>
          <Text size="xs" c="dimmed" component="summary">
            Technische melding
          </Text>
          <Text size="xs" c="dimmed" style={{ overflowWrap: 'anywhere' }}>
            {detail}
          </Text>
        </details>
      )}
    </Paper>
  );
}
