import { Collapse, Group, Stack, Text, UnstyledButton } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconChevronDown, IconChevronRight } from '@tabler/icons-react';
import { useId, type ReactNode } from 'react';

/** Rarely used fields of a block, folded behind one line that shows their values. */
export function FoldedFields({
  label,
  summary,
  children,
}: {
  label: string;
  summary?: string;
  children: ReactNode;
}) {
  const [open, { toggle }] = useDisclosure(false);
  const id = useId();
  return (
    <div>
      <UnstyledButton
        onClick={toggle}
        aria-expanded={open}
        aria-controls={id}
        className="folded-fields-toggle"
      >
        <Group gap={4} wrap="nowrap">
          {open ? (
            <IconChevronDown size={14} aria-hidden />
          ) : (
            <IconChevronRight size={14} aria-hidden />
          )}
          <Text size="xs" span>
            {label}
          </Text>
          {summary && (
            <Text size="xs" c="dimmed" span truncate>
              {summary}
            </Text>
          )}
        </Group>
      </UnstyledButton>
      <Collapse in={open} id={id} transitionDuration={0}>
        <Stack gap="xs" pt="xs">
          {children}
        </Stack>
      </Collapse>
    </div>
  );
}
