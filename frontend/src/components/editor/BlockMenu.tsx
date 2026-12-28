import { Button, Menu, Text } from '@mantine/core';
import {
  IconBulb,
  IconCode,
  IconEyeCheck,
  IconH2,
  IconInfoCircle,
  IconLink,
  IconListDetails,
  IconPhoto,
  IconPlus,
  IconSourceCode,
  IconTable,
  IconTextSize,
  IconFolders,
  type Icon,
} from '@tabler/icons-react';
import { componentRegistry } from '../../lib/authoring/components';

export type BlockKind =
  | 'text'
  | 'heading'
  | 'heading-id'
  | 'code'
  | 'tabs'
  | 'table'
  | 'tip'
  | 'info'
  | 'details-tip'
  | 'details-solution'
  | 'image'
  | { component: string };

type Item = [BlockKind, string, Icon];
const groups: [string, Item[]][] = [
  [
    'Tekst',
    [
      ['text', 'Tekst', IconTextSize],
      ['heading', 'Kop', IconH2],
      ['heading-id', 'Kop met vaste link', IconLink],
      ['table', 'Tabel', IconTable],
      ['tabs', 'Tabbladen', IconFolders],
    ],
  ],
  ['Code', [['code', 'Codevoorbeeld', IconCode]]],
  [
    'Uitleg en tips',
    [
      ['tip', 'Tip', IconBulb],
      ['info', 'Informatie', IconInfoCircle],
      ['details-tip', 'Uitklapbare tip', IconListDetails],
      ['details-solution', 'Uitklapbare oplossing', IconEyeCheck],
    ],
  ],
  ['Media', [['image', 'Afbeelding', IconPhoto]]],
];

export function BlockMenu({
  site,
  disabled,
  compact,
  onPick,
}: {
  site: string;
  disabled?: boolean;
  /** For the button inside a block, where the toolbar button is the main one. */
  compact?: boolean;
  onPick: (kind: BlockKind) => void;
}) {
  const exercises = componentRegistry
    .filter((component) => component.site === site)
    .map((component): Item => [
      { component: component.name },
      component.label,
      IconSourceCode,
    ]);
  const shown = exercises.length
    ? [...groups, ['Oefeningen', exercises] as [string, Item[]]]
    : groups;
  return (
    <Menu withinPortal position="bottom-start" width={240}>
      <Menu.Target>
        <Button
          size={compact ? 'compact-xs' : 'xs'}
          variant={compact ? 'subtle' : 'light'}
          disabled={disabled}
          aria-label="Blok toevoegen"
          className="block-menu-button"
          leftSection={<IconPlus size={14} aria-hidden />}
        >
          <span className="block-menu-label">Blok toevoegen</span>
        </Button>
      </Menu.Target>
      <Menu.Dropdown className="block-menu">
        {shown.map(([label, items]) => (
          <div role="group" aria-label={label} key={label}>
            <Menu.Label aria-hidden>{label}</Menu.Label>
            {items.map(([kind, name, ItemIcon]) => (
              <Menu.Item
                key={name}
                leftSection={<ItemIcon size={16} aria-hidden />}
                onClick={() => onPick(kind)}
              >
                <Text size="sm" span>
                  {name}
                </Text>
              </Menu.Item>
            ))}
          </div>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}
