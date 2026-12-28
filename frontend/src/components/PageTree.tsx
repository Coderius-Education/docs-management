import { ActionIcon, Box, CloseButton, Menu, NavLink, Text, TextInput } from '@mantine/core';
import {
  IconArrowsMove,
  IconDots,
  IconFileText,
  IconFolder,
  IconSearch,
  IconSettings,
  IconTrash,
} from '@tabler/icons-react';
import { useMemo, useState } from 'react';

import type { TreeItem } from '../api/types';
import type { FileAction } from './FileActionModal';
import { friendlyName } from '../lib/authoring/folders';
import { closedStyles } from '../lib/closedStyles';
import { buildTree, filterTree, isTreeFile, type TreeNode } from '../lib/pageTree';

type OnAction = (action: FileAction) => void;

function ActionsMenu({
  node,
  onAction,
  onSettings,
  canMove,
  right,
}: {
  node: TreeNode;
  onAction?: OnAction;
  onSettings?: () => void;
  canMove: boolean;
  right: number;
}) {
  const target = { kind: node.isFile ? 'page' : 'folder', path: node.path } as const;
  return (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <ActionIcon
          pos="absolute"
          top={5}
          right={right}
          variant="subtle"
          color="gray"
          aria-label={`Acties ${friendlyName(node.name)}`}
        >
          <IconDots size={15} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        {onSettings && (
          <Menu.Item leftSection={<IconSettings size={14} />} onClick={onSettings}>
            Mapinstellingen
          </Menu.Item>
        )}
        {onAction && canMove && (
          <Menu.Item
            leftSection={<IconArrowsMove size={14} />}
            onClick={() => onAction({ type: 'move', target })}
          >
            Hernoemen of verplaatsen
          </Menu.Item>
        )}
        {onAction && (
          <Menu.Item
            color="red"
            leftSection={<IconTrash size={14} />}
            onClick={() => onAction({ type: 'delete', target })}
          >
            Verwijderen
          </Menu.Item>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}

interface TreeProps {
  selected: string | null;
  onSelect: (path: string) => void;
  /** Double click, or Enter on the page that is already selected. */
  onOpen?: (path: string) => void;
  metadata?: boolean;
  selectedFolder?: string;
  onFolderSelect?: (path: string) => void;
  onFolderSettings?: (path: string) => void;
  onAction?: OnAction;
}

function TreeNodeView({
  node,
  isOpen,
  onToggle,
  ...props
}: TreeProps & {
  node: TreeNode;
  isOpen: (path: string) => boolean;
  onToggle: (path: string) => void;
}) {
  const {
    selected,
    onSelect,
    onOpen,
    metadata = false,
    selectedFolder,
    onFolderSelect,
    onFolderSettings,
    onAction,
  } = props;
  if (node.isFile) {
    if (!isTreeFile(node.name, metadata)) return null;
    return (
      <Box pos="relative">
        <NavLink
          component="button"
          type="button"
          label={metadata ? node.name : friendlyName(node.name)}
          title={node.path}
          leftSection={<IconFileText size={14} />}
          active={selected === node.path}
          aria-current={selected === node.path || undefined}
          onClick={() => onSelect(node.path)}
          onDoubleClick={() => onOpen?.(node.path)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && selected === node.path && onOpen) {
              event.preventDefault();
              onOpen(node.path);
            }
          }}
          styles={{ label: { paddingRight: onAction ? 26 : 0 } }}
        />
        {onAction && (
          <ActionsMenu node={node} onAction={onAction} canMove={!metadata} right={4} />
        )}
      </Box>
    );
  }
  const folderActions = metadata ? undefined : onAction;
  const hasMenu = !!(folderActions || onFolderSettings);
  return (
    <Box pos="relative">
      <NavLink
        component="button"
        type="button"
        aria-label={`Map ${friendlyName(node.name)}`}
        label={friendlyName(node.name)}
        title={node.path}
        leftSection={<IconFolder size={14} />}
        childrenOffset={16}
        active={selectedFolder === node.path}
        onClick={() => onFolderSelect?.(node.path)}
        opened={isOpen(node.path)}
        onChange={() => onToggle(node.path)}
        aria-expanded={node.children.length ? isOpen(node.path) : undefined}
        styles={{ ...closedStyles(isOpen(node.path)), label: { paddingRight: hasMenu ? 26 : 0 } }}
      >
        {node.children.map((child) => (
          <TreeNodeView
            key={child.path}
            node={child}
            isOpen={isOpen}
            onToggle={onToggle}
            {...props}
          />
        ))}
      </NavLink>
      {hasMenu && (
        <ActionsMenu
          node={node}
          onAction={folderActions}
          onSettings={onFolderSettings && (() => onFolderSettings(node.path))}
          canMove
          right={28}
        />
      )}
    </Box>
  );
}

export function PageTree({ items, query = '', ...props }: TreeProps & { items: TreeItem[]; query?: string }) {
  const { metadata = false } = props;
  const tree = useMemo(() => buildTree(items), [items]);
  const shown = useMemo(() => filterTree(tree, query, metadata), [tree, query, metadata]);
  const [closed, setClosed] = useState<string[]>([]);
  const filtering = query.trim() !== '';
  if (filtering && shown.length === 0)
    return (
      <Text size="sm" c="dimmed" p="xs" role="status">
        Niets gevonden voor “{query.trim()}”.
      </Text>
    );
  return (
    <>
      {shown.map((node) => (
        <TreeNodeView
          key={node.path}
          node={node}
          // A match inside a closed folder must be visible; the closed state comes back afterwards.
          isOpen={(path) => filtering || !closed.includes(path)}
          onToggle={(path) =>
            !filtering &&
            setClosed((all) =>
              all.includes(path) ? all.filter((p) => p !== path) : [...all, path],
            )
          }
          {...props}
        />
      ))}
    </>
  );
}

export function TreeFilter({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  return (
    <TextInput
      size="xs"
      mb="xs"
      aria-label={label}
      placeholder={`${label}…`}
      leftSection={<IconSearch size={14} />}
      value={value}
      onChange={(event) => onChange(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onChange('');
      }}
      rightSection={
        value && (
          <CloseButton size="xs" aria-label="Filter wissen" onClick={() => onChange('')} />
        )
      }
    />
  );
}
