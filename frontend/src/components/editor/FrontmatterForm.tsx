import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Accordion,
  Button,
  CloseButton,
  Group,
  NumberInput,
  Select,
  Stack,
  TagsInput,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import { IconAlertCircle, IconSearch } from '@tabler/icons-react';
import YAML from 'yaml';
import { extractFrontmatterYaml } from '../../lib/frontmatter';
import {
  isPropertyObject,
  parsePropertyYaml,
  propertySchema,
  validateProperties,
  type PropertyField,
  type PropertyGroup,
  type PropertyKind,
} from '../../lib/authoring/properties';
import { whenSettled } from '../../lib/whenReady';

export type Frontmatter = Record<string, unknown>;
const commonKeys = [
  'title',
  'sidebar_label',
  'sidebar_position',
  'description',
];
const groups: [PropertyGroup, string][] = [
  ['basic', 'Adres van de pagina'],
  ['navigation', 'Menu en navigatie'],
  ['display', 'Weergave'],
  ['publication', 'Publicatie en SEO'],
  ['advanced', 'Geavanceerd'],
];
const yamlLabel = 'Alle eigenschappen als YAML';
const yamlHelp =
  'Ook eigen eigenschappen blijven behouden. Alleen bekende velden voor dit paginatype worden gevalideerd. Verwijder een sleutel om de standaard te herstellen.';

/** A new object asks again, also for the same field. */
export interface SettingFocus {
  key: string;
}
/** YAML the teacher typed that cannot be read yet, per field. */
export type YamlDrafts = Record<string, string>;

export function settingLabel(key: string, kind: PropertyKind): string {
  if (key === 'yaml') return yamlLabel;
  const field = key.split('.')[0];
  return (
    propertySchema(kind).find((entry) => entry.key === field)?.label ?? key
  );
}

export function settingErrors(
  value: Frontmatter,
  kind: PropertyKind,
  drafts: YamlDrafts = {},
): Record<string, string> {
  const errors = validateProperties(value, kind);
  for (const [key, draft] of Object.entries(drafts)) {
    try {
      parsePropertyYaml(draft);
    } catch (cause) {
      const line = (cause as { linePos?: { line: number }[] }).linePos?.[0]
        .line;
      errors[key] = line
        ? `Deze YAML is niet te lezen; kijk bij regel ${line}.`
        : cause instanceof Error
          ? cause.message
          : 'Deze YAML is niet te lezen.';
    }
  }
  return errors;
}

const searchable = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export function FrontmatterForm({
  value,
  onChange,
  kind = 'docs',
  onValidationChange,
  allowedKeys,
  rawFrontmatter,
  drafts: outerDrafts,
  onDraftsChange,
  focus,
  onFocused,
}: {
  value: Frontmatter;
  onChange: (fm: Frontmatter) => void;
  kind?: PropertyKind;
  onValidationChange?: (errors: Record<string, string>) => void;
  allowedKeys?: string[];
  rawFrontmatter?: string;
  /** Kept by the page when the form can be closed while a draft is unreadable. */
  drafts?: YamlDrafts;
  onDraftsChange?: (drafts: YamlDrafts) => void;
  focus?: SettingFocus;
  onFocused?: () => void;
}) {
  const [ownDrafts, setOwnDrafts] = useState<YamlDrafts>({});
  const drafts = outerDrafts ?? ownDrafts;
  const errors = useMemo(
    () => settingErrors(value, kind, drafts),
    [value, kind, drafts],
  );
  const root = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<string[]>([]);
  const errorKey = JSON.stringify(errors);
  useEffect(() => {
    onValidationChange?.(JSON.parse(errorKey) as Record<string, string>);
  }, [errorKey, onValidationChange]);
  const setDraft = (key: string, draft?: string) => {
    const next = { ...drafts };
    if (draft === undefined) delete next[key];
    else next[key] = draft;
    (onDraftsChange ?? setOwnDrafts)(next);
  };
  const entries = propertySchema(kind).filter(
    (entry) => !allowedKeys || allowedKeys.includes(entry.key),
  );
  const common = commonKeys.flatMap((key) =>
    entries.filter((entry) => entry.key === key),
  );
  const inGroup = (group: PropertyGroup) =>
    entries.filter(
      (entry) => entry.group === group && !commonKeys.includes(entry.key),
    );
  const groupName = (group: PropertyGroup) =>
    groups.find(([key]) => key === group)![1];
  useEffect(() => {
    if (!focus) return;
    setSearch('');
    const field = focus.key.split('.')[0];
    const group =
      field === 'yaml'
        ? 'advanced'
        : commonKeys.includes(field)
          ? undefined
          : propertySchema(kind).find((entry) => entry.key === field)?.group;
    if (group) setOpen((groups) => [...new Set([...groups, group])]);
    return whenSettled(
      () =>
        root.current?.querySelector<HTMLElement>(`[data-setting="${field}"]`),
      (element) => {
        element.scrollIntoView({ block: 'center' });
        (
          element.querySelector<HTMLElement>(
            'input[aria-invalid="true"], textarea[aria-invalid="true"]',
          ) ?? element.querySelector<HTMLElement>('input, textarea, button')
        )?.focus({ preventScroll: true });
        onFocused?.();
      },
    );
  }, [focus, kind, onFocused]);
  const set = (key: string, item: unknown) => {
    const next = { ...value };
    if (item === undefined) delete next[key];
    else next[key] = item;
    onChange(next);
  };
  const control = (entry: PropertyField) => {
    const item = value[entry.key];
    const common = {
      label: entry.label,
      description: entry.help,
      size: 'xs' as const,
      error: errors[entry.key],
    };
    const reset = item !== undefined && (
      <Button
        size="compact-xs"
        variant="subtle"
        ml={-8}
        style={{ alignSelf: 'flex-start' }}
        aria-label={`Overnemen: ${entry.label}`}
        onClick={() => set(entry.key, undefined)}
      >
        Overnemen
      </Button>
    );
    let input;
    switch (entry.type) {
      case 'boolean':
        input = (
          <Select
            {...common}
            value={
              item === undefined
                ? 'inherit'
                : item === true
                  ? 'true'
                  : item === false
                    ? 'false'
                    : null
            }
            placeholder="Ongeldige waarde — kies opnieuw"
            data={[
              { value: 'inherit', label: 'Overnemen (automatisch)' },
              { value: 'true', label: 'Ja' },
              { value: 'false', label: 'Nee' },
            ]}
            onChange={(selected) =>
              set(
                entry.key,
                selected === 'inherit' ? undefined : selected === 'true',
              )
            }
          />
        );
        break;
      case 'link':
        input = (
          <Stack gap="xs">
            <Select
              {...common}
              error={undefined}
              value={
                item === undefined
                  ? 'inherit'
                  : item === null
                    ? 'disabled'
                    : 'custom'
              }
              data={[
                { value: 'inherit', label: 'Automatisch' },
                { value: 'custom', label: 'Aangepast' },
                { value: 'disabled', label: 'Uitgeschakeld' },
              ]}
              onChange={(selected) =>
                set(
                  entry.key,
                  selected === 'inherit'
                    ? undefined
                    : selected === 'disabled'
                      ? null
                      : '',
                )
              }
            />
            {item !== undefined && item !== null && (
              <TextInput
                size="xs"
                label={`${entry.label}: waarde`}
                error={errors[entry.key]}
                value={typeof item === 'string' ? item : ''}
                onChange={(event) => set(entry.key, event.currentTarget.value)}
              />
            )}
          </Stack>
        );
        break;
      case 'number':
        input = (
          <NumberInput
            {...common}
            value={typeof item === 'number' ? item : ''}
            min={entry.heading ? 2 : undefined}
            max={entry.heading ? 6 : undefined}
            allowDecimal={!entry.heading}
            clampBehavior="none"
            onChange={(next) =>
              set(entry.key, next === '' ? undefined : Number(next))
            }
          />
        );
        break;
      case 'keywords':
        input = (
          <TagsInput
            {...common}
            value={
              Array.isArray(item)
                ? item.filter(
                    (word): word is string => typeof word === 'string',
                  )
                : []
            }
            onChange={(next) => set(entry.key, next)}
          />
        );
        break;
      case 'tags':
        input = (
          <Stack gap="xs">
            <Text size="xs" fw={500}>
              {entry.label}
            </Text>
            <Text size="xs" c="dimmed">
              {entry.help}
            </Text>
            {errors.tags && (
              <Text c="red" size="xs">
                {errors.tags}
              </Text>
            )}
            {Array.isArray(item) &&
              item.map((tag, index) => {
                const update = (next: unknown) =>
                  set(
                    'tags',
                    item.map((existing, i) => (i === index ? next : existing)),
                  );
                return (
                  <Group key={index} align="flex-end" grow>
                    {typeof tag === 'string' ? (
                      <TextInput
                        size="xs"
                        label={`Tag ${index + 1}`}
                        value={tag}
                        onChange={(event) => update(event.currentTarget.value)}
                      />
                    ) : isPropertyObject(tag) ? (
                      <Stack gap="xs">
                        <TextInput
                          size="xs"
                          label={`Tag ${index + 1}: label`}
                          value={typeof tag.label === 'string' ? tag.label : ''}
                          onChange={(event) =>
                            update({ ...tag, label: event.currentTarget.value })
                          }
                        />
                        <TextInput
                          size="xs"
                          label={`Tag ${index + 1}: permalink`}
                          value={
                            typeof tag.permalink === 'string'
                              ? tag.permalink
                              : ''
                          }
                          onChange={(event) =>
                            update({
                              ...tag,
                              permalink: event.currentTarget.value,
                            })
                          }
                        />
                      </Stack>
                    ) : (
                      <Text size="xs" c="red">
                        Ongeldige tag; herstel in YAML.
                      </Text>
                    )}
                    <Button
                      variant="subtle"
                      size="compact-xs"
                      onClick={() =>
                        set(
                          'tags',
                          item.filter((_, i) => i !== index),
                        )
                      }
                    >
                      Verwijderen
                    </Button>
                  </Group>
                );
              })}
            <Group>
              <Button
                size="compact-xs"
                variant="light"
                onClick={() =>
                  set('tags', [...(Array.isArray(item) ? item : []), ''])
                }
              >
                Tag toevoegen
              </Button>
              <Button
                size="compact-xs"
                variant="light"
                onClick={() =>
                  set('tags', [
                    ...(Array.isArray(item) ? item : []),
                    { label: '', permalink: '' },
                  ])
                }
              >
                Tag met link
              </Button>
            </Group>
          </Stack>
        );
        break;
      case 'object':
        input = (
          <YamlControl
            {...common}
            value={isPropertyObject(item) ? item : {}}
            onChange={(next) => set(entry.key, next)}
            draft={drafts[entry.key]}
            onDraft={(draft) => setDraft(entry.key, draft)}
          />
        );
        break;
      case 'last_update': {
        const current = isPropertyObject(item) ? item : {};
        const update = (key: string, next: string) => {
          const updated = { ...current };
          if (next === '') delete updated[key];
          else updated[key] = next;
          set('last_update', Object.keys(updated).length ? updated : undefined);
        };
        input = (
          <Stack gap="xs">
            <Text size="xs" fw={500}>
              {entry.label}
            </Text>
            <Text size="xs" c="dimmed">
              {entry.help}
            </Text>
            {errors.last_update && (
              <Text size="xs" c="red">
                {errors.last_update}
              </Text>
            )}
            <TextInput
              size="xs"
              label="Auteur laatste wijziging"
              value={typeof current.author === 'string' ? current.author : ''}
              error={errors['last_update.author']}
              onChange={(event) => update('author', event.currentTarget.value)}
            />
            <TextInput
              size="xs"
              label="Datum laatste wijziging"
              placeholder="2026-09-22"
              value={
                typeof current.date === 'string' ||
                typeof current.date === 'number'
                  ? String(current.date)
                  : ''
              }
              error={errors['last_update.date']}
              onChange={(event) => update('date', event.currentTarget.value)}
            />
          </Stack>
        );
        break;
      }
      default:
        input = (
          <TextInput
            {...common}
            value={typeof item === 'string' ? item : ''}
            placeholder="Automatisch"
            onChange={(event) =>
              set(
                entry.key,
                event.currentTarget.value === '' && !entry.allowEmpty
                  ? undefined
                  : event.currentTarget.value,
              )
            }
          />
        );
    }
    return (
      <Stack gap={2} key={entry.key} data-setting={entry.key}>
        {input}
        {entry.type !== 'boolean' && entry.type !== 'link' && reset}
      </Stack>
    );
  };
  const yaml = (
    <div data-setting="yaml" key="yaml">
      <YamlControl
        label={yamlLabel}
        rawYaml={
          rawFrontmatter === undefined
            ? undefined
            : extractFrontmatterYaml(rawFrontmatter)
        }
        description={yamlHelp}
        value={value}
        onChange={onChange}
        error={errors.yaml}
        draft={drafts.yaml}
        onDraft={(draft) => setDraft('yaml', draft)}
      />
    </div>
  );
  const words = searchable(search).split(/\s+/).filter(Boolean);
  const matches = (...texts: string[]) => {
    const text = searchable(texts.join(' '));
    return words.every((word) => text.includes(word));
  };
  const found = words.length
    ? entries.filter((entry) =>
        matches(entry.label, entry.help, entry.key, groupName(entry.group)),
      )
    : [];
  const yamlFound = words.length > 0 && matches(yamlLabel, yamlHelp);
  const foundCount = found.length + (yamlFound ? 1 : 0);
  return (
    <Stack gap="sm" ref={root}>
      {!allowedKeys && (
        <TextInput
          size="xs"
          aria-label="Zoek een instelling"
          placeholder="Zoek een instelling"
          leftSection={<IconSearch size={14} aria-hidden />}
          rightSection={
            search && (
              <CloseButton
                size="xs"
                aria-label="Zoekveld leegmaken"
                onClick={() => setSearch('')}
              />
            )
          }
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
        />
      )}
      {words.length > 0 ? (
        <>
          <Text size="xs" c="dimmed" role="status">
            {foundCount === 0
              ? 'Geen instelling gevonden. Probeer een ander woord.'
              : foundCount === 1
                ? '1 instelling gevonden'
                : `${foundCount} instellingen gevonden`}
          </Text>
          {found.map(control)}
          {yamlFound && yaml}
        </>
      ) : (
        <>
          {common.map(control)}
          <Accordion
            multiple
            value={open}
            onChange={setOpen}
            variant="contained"
            // Not animated, so a field can be scrolled to at once; 0 would unmount closed groups.
            transitionDuration={1}
          >
            {groups.map(([key, label]) => {
              const fields = inGroup(key);
              if (!fields.length && key !== 'advanced') return null;
              const wrong =
                fields.filter((entry) =>
                  Object.keys(errors).some(
                    (error) => error.split('.')[0] === entry.key,
                  ),
                ).length + (key === 'advanced' && errors.yaml ? 1 : 0);
              return (
                <Accordion.Item value={key} key={key}>
                  <Accordion.Control>
                    <Group gap="xs">
                      <Text size="sm" span>
                        {label}
                      </Text>
                      {wrong > 0 && <SettingProblemMark count={wrong} />}
                    </Group>
                  </Accordion.Control>
                  <Accordion.Panel>
                    <Stack gap="sm">
                      {fields.map(control)}
                      {key === 'advanced' && yaml}
                    </Stack>
                  </Accordion.Panel>
                </Accordion.Item>
              );
            })}
          </Accordion>
        </>
      )}
    </Stack>
  );
}

export function SettingProblemMark({ count }: { count: number }) {
  const label =
    count === 1
      ? '1 instelling klopt niet'
      : `${count} instellingen kloppen niet`;
  return (
    <IconAlertCircle
      size={16}
      role="img"
      aria-label={label}
      color="var(--mantine-color-error)"
      style={{ flexShrink: 0 }}
    />
  );
}

function YamlControl({
  value,
  onChange,
  label,
  description,
  error,
  rawYaml,
  draft,
  onDraft,
}: {
  value: Record<string, unknown>;
  onChange: (value: Record<string, unknown>) => void;
  label: string;
  description?: string;
  error?: string;
  rawYaml?: string;
  draft?: string;
  onDraft: (draft?: string) => void;
}) {
  const serialized = YAML.stringify(value);
  const [source, setSource] = useState(draft ?? rawYaml ?? serialized);
  const invalid = draft !== undefined;
  const emitted = useRef<string | null>(null);
  const emittedSource = useRef<string | null>(null);
  // Retain malformed input for repair while other controls are edited.
  useEffect(() => {
    if (invalid) return;
    if (rawYaml !== undefined) {
      // Own edits already live in the textarea. The outer serializer may append
      // a delimiter newline, which must not move the caret while typing.
      if (
        emittedSource.current !== null &&
        [
          emittedSource.current,
          `${emittedSource.current}\n`,
          `${emittedSource.current}\r\n`,
        ].includes(rawYaml)
      )
        return;
      setSource(rawYaml);
    } else if (serialized !== emitted.current) setSource(serialized);
  }, [rawYaml, serialized, invalid]);
  return (
    <Stack gap={2}>
      <Textarea
        label={label}
        description={description}
        size="xs"
        autosize
        minRows={5}
        maxRows={24}
        styles={{ input: { fontFamily: 'monospace' } }}
        value={source}
        error={error}
        onChange={(event) => {
          const text = event.currentTarget.value;
          setSource(text);
          try {
            const parsed = parsePropertyYaml(text);
            emitted.current = YAML.stringify(parsed);
            emittedSource.current = text;
            onDraft(undefined);
            onChange(parsed);
          } catch {
            onDraft(text);
          }
        }}
      />
      {invalid && (
        <Button
          size="compact-xs"
          variant="subtle"
          style={{ alignSelf: 'flex-start' }}
          onClick={() => {
            setSource(rawYaml ?? serialized);
            onDraft(undefined);
          }}
        >
          Terug naar de laatste leesbare versie
        </Button>
      )}
    </Stack>
  );
}
