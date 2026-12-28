import {
  Alert,
  Button,
  Group,
  Modal,
  Select,
  Stack,
  Text,
  TextInput,
  Divider,
} from '@mantine/core';
import { useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  calloutTypes,
  parseLesson,
  replaceRange,
  updateContainer,
  type LessonBlock,
} from '../../lib/authoring/document';
import {
  componentModel,
  insertComponent,
  updateComponent,
} from '../../lib/authoring/components';
import {
  findImageProblems,
  persistentImage,
  type AssetContext,
  type ImageProblem,
} from '../../lib/authoring/assets';
import {
  imageAlt as altOf,
  markdownImage,
  replaceImage,
} from '../../lib/authoring/imageRepair';
import { escapeText } from '../../lib/authoring/syntax';
import {
  applySplice,
  insertAt,
  pointForCut,
  shiftPoint,
  type InsertionPoint,
} from '../../lib/authoring/insertion';
import { BlockMenu, type BlockKind } from './BlockMenu';
import {
  IMAGE_ACTION,
  IMAGE_PROBLEM_CLASS,
  type ImageAction,
} from './imageNotice';
import { InsertTargetContext, type InsertTarget } from './insertTarget';
import { SiteLinkContext } from './SiteLinkPicker';
import { WysiwygEditor, type MarkdownHandle } from './WysiwygEditor';
import { RawEditor } from './RawEditor';
import { BlockSuggestions } from '../suggestions/BlockSuggestions';
import { ComponentFields } from './ComponentFields';
import { CodeFields, HeadingFields } from './ContentFields';
import { TabsFields } from './TabsFields';
import { insertTabs, tabsModel } from '../../lib/authoring/content';
import './LessonEditor.css';
const calloutLabels: Record<string, string> = {
  tip: 'Tip',
  info: 'Informatie',
  note: 'Notitie',
  warning: 'Waarschuwing',
  caution: 'Let op',
  danger: 'Belangrijk',
};
const blockLabels: Partial<Record<LessonBlock['kind'], string>> = {
  code: 'Codevoorbeeld',
  heading: 'Kop',
};
/**
 * A page without text still needs a place to type; imports alone are not visible.
 * As a block, because the first letter would replace an editor of its own.
 */
function withTextBlock(blocks: LessonBlock[], end: number): LessonBlock[] {
  return blocks.some((block) => block.kind !== 'imports')
    ? blocks
    : [
        ...blocks,
        { kind: 'markdown', node: { type: 'root' }, from: end, to: end },
      ];
}

export function LessonEditor({
  value,
  site,
  onChange,
  inheritedImports = {},
  nested = false,
  onInsertComponent,
  onInsertTabs,
  assetContext = {},
  onUploadImage,
  menu = 'inline',
  offset,
}: {
  value: string;
  site: string;
  onChange: (value: string) => void;
  inheritedImports?: Record<string, string>;
  nested?: boolean;
  onInsertComponent?: (name: string, point: InsertionPoint) => void;
  onInsertTabs?: (point: InsertionPoint) => void;
  assetContext?: AssetContext;
  onUploadImage?: (file: File) => Promise<string>;
  /** 'none': het menu 'Blok toevoegen' staat in de werkbalk van de pagina. */
  menu?: 'inline' | 'none';
  /** Where `value` starts in the full file, to put suggestions in the text. */
  offset?: number;
}) {
  const inFile = (at: number) =>
    offset === undefined ? undefined : offset + at;
  const doc = useMemo(() => parseLesson(value, site), [value, site]);
  const imports = { ...inheritedImports, ...doc.imports };
  const active = useRef<number | null>(null);
  const editors = useRef(new Map<number, MarkdownHandle>());
  const [sourceIndex, setSourceIndex] = useState<number | null>(null);
  const [imageOpen, setImageOpen] = useState(false);
  const [imageUrl, setImageUrl] = useState('');
  const [imageAlt, setImageAlt] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const [imageError, setImageError] = useState('');
  const imageInputId = useId();
  const [failure, setFailure] = useState('');
  const latest = useRef(value);
  latest.current = value;
  const [replacing, setReplacing] = useState<string | null>(null);
  const blocks = withTextBlock(doc.blocks, value.length);
  function edit(block: LessonBlock, text: string) {
    if (block.from === block.to) {
      if (text) onChange(value.trim() ? `${value.trimEnd()}\n\n${text}` : text);
      return;
    }
    onChange(replaceRange(value, block, text));
  }
  /**
   * Puts `next` in place and makes the new block the active one, so a second
   * insert lands after it. A new import moves every index, so the block is found
   * by what follows it: that text did not change.
   */
  function commitInsert(next: string, point: InsertionPoint) {
    const following = applySplice(value, point).length - point.at;
    const upToInserted = parseLesson(next, site).blocks.filter(
      (block) => block.from < next.length - following,
    ).length;
    active.current = upToInserted ? upToInserted - 1 : null;
    onChange(next);
  }
  /** Op de cursor in het laatst gebruikte tekstblok, anders na het actieve blok. */
  function insertionPoint(): InsertionPoint {
    const index = active.current;
    const block = index === null ? undefined : doc.blocks[index];
    if (index === null || !block) return { at: value.length };
    if (block.kind !== 'markdown') return { at: block.to };
    return pointForCut(
      block,
      editors.current.get(index)?.cutAtCursor() ?? null,
    );
  }
  function insertText(text: string, inline = false) {
    const editor =
      active.current === null ? undefined : editors.current.get(active.current);
    if (inline && editor) editor.insert(text);
    else {
      const point = insertionPoint();
      commitInsert(insertAt(value, point, text), point);
    }
  }
  function attempt(action: () => void) {
    try {
      action();
      setFailure('');
    } catch (err) {
      setFailure(String(err));
    }
  }
  function insertBlock(kind: BlockKind) {
    if (typeof kind === 'object') {
      const name = kind.component;
      return attempt(() => insertComponentAt(name, insertionPoint()));
    }
    switch (kind) {
      case 'text':
        return insertText('Nieuwe tekst', true);
      case 'heading':
        return insertText('## Nieuwe kop', true);
      case 'heading-id':
        return insertText('## Nieuwe kop {#nieuwe-kop}');
      case 'code':
        return insertText('```python\nprint("Hallo!")\n```');
      case 'table':
        return insertText(
          '| Kolom 1 | Kolom 2 |\n| --- | --- |\n| Inhoud | Inhoud |',
          true,
        );
      case 'tip':
        return insertText(':::tip\nSchrijf hier je tip.\n:::');
      case 'info':
        return insertText(':::info\nSchrijf hier je uitleg.\n:::');
      case 'details-tip':
        return insertText(
          '<details>\n<summary>Klik hier voor een tip</summary>\n\nSchrijf hier je tip.\n\n</details>',
        );
      case 'details-solution':
        return insertText(
          '<details>\n<summary>Klik hier voor de oplossing</summary>\n\n```python\n# Oplossing\n```\n\n</details>',
        );
      case 'tabs':
        return attempt(() => insertTabsAt(insertionPoint()));
      case 'image':
        openImageDialog();
    }
  }
  function insertComponentAt(name: string, point: InsertionPoint) {
    if (onInsertComponent) onInsertComponent(name, point);
    else
      commitInsert(
        insertComponent(applySplice(value, point), site, name, point.at),
        point,
      );
  }
  function insertTabsAt(point: InsertionPoint) {
    if (onInsertTabs) onInsertTabs(point);
    else commitInsert(insertTabs(applySplice(value, point), point.at), point);
  }
  function openImageDialog(problem?: ImageProblem) {
    setReplacing(problem?.url ?? null);
    setImageAlt(problem ? altOf(value, problem) : '');
    setImageUrl('');
    setImageFile(null);
    setImageError('');
    setImageOpen(true);
  }
  function handleImage({ url, action }: ImageAction) {
    const problem = findImageProblems(value).find((p) => p.url === url);
    if (!problem) return;
    if (action === 'remove') onChange(replaceRange(value, problem, ''));
    else openImageDialog(problem);
  }
  const root = useRef<HTMLDivElement>(null);
  const onImage = useRef(handleImage);
  onImage.current = handleImage;
  useEffect(() => {
    const element = root.current;
    function listen(event: Event) {
      // The innermost editor holds the image; the ones around it stay out.
      event.stopPropagation();
      onImage.current((event as CustomEvent<ImageAction>).detail);
    }
    element?.addEventListener(IMAGE_ACTION, listen);
    return () => element?.removeEventListener(IMAGE_ACTION, listen);
  }, []);
  /** Geeft een invoegplek uit een geneste editor door naar de documentbron. */
  function nestedInserts(offset: number) {
    return {
      onInsertComponent: (name: string, inner: InsertionPoint) =>
        insertComponentAt(name, shiftPoint(inner, offset)),
      onInsertTabs: (inner: InsertionPoint) =>
        insertTabsAt(shiftPoint(inner, offset)),
    };
  }
  const requestSiteLink = useContext(SiteLinkContext) ?? undefined;
  const targets = useContext(InsertTargetContext);
  const target = useRef<InsertTarget>({ insertBlock });
  target.current = { insertBlock };
  useEffect(() => {
    if (!targets) return;
    if (!nested) targets.setDefault(target);
    return () => targets.clear(target);
  }, [targets, nested]);
  const sourceBlock =
    sourceIndex === null ? undefined : doc.blocks[sourceIndex];
  return (
    <Stack
      ref={root}
      gap={nested ? 'xs' : 'sm'}
      className={
        nested ? 'lesson-editor lesson-editor-nested' : 'lesson-editor'
      }
      // Capture loopt van buiten naar binnen: de binnenste editor wint.
      onFocusCapture={() => targets?.focus(target)}
    >
      {doc.error ? (
        <Alert
          color="gray"
          title="Dit stuk kan alleen in de broncode worden bewerkt"
        >
          <Text size="sm">
            Je tekst blijft bewaard. Verbeter de broncode om hier weer gewoon
            verder te typen.
          </Text>
          <Text size="xs" c="dimmed" mt={4}>
            Technische melding: {doc.error}
          </Text>
        </Alert>
      ) : (
        <>
          {menu === 'inline' && !nested && (
            <Group justify="space-between">
              <BlockMenu site={site} onPick={insertBlock} />
              <Text size="xs" c="dimmed">
                Selecteer tekst voor opmaak · / voor tekstblokken
              </Text>
            </Group>
          )}
          {failure && <Alert color="red">{failure}</Alert>}
          {blocks.map((block, index) => {
            // Course components stay linked in the source; only Broncode shows how.
            if (block.kind === 'imports') return null;
            // Counting visible blocks keeps every editor mounted when an insert adds an import.
            const position = blocks
              .slice(0, index)
              .filter((other) => other.kind !== 'imports').length;
            const raw = value.slice(block.from, block.to);
            const model = componentModel(block.node, site, imports);
            const code = block.kind === 'code';
            const heading = block.kind === 'heading';
            // block.kind does not know the imports of the page around a nested editor.
            const tabs = tabsModel(block.node, value, imports);
            const c = block.container;
            const label =
              model?.label ??
              (tabs ? 'Tabbladen' : blockLabels[block.kind]) ??
              (c
                ? c.type === 'details'
                  ? 'Uitklapbaar blok'
                  : calloutLabels[c.type]
                : (block.node.name ?? 'Speciaal onderdeel'));
            return (
              <div
                key={`${position}:${block.kind}:${block.node.name ?? ''}`}
                onFocusCapture={() => {
                  active.current = index;
                }}
              >
                {block.kind === 'markdown' ? (
                  <WysiwygEditor
                    assetContext={assetContext}
                    onSiteLink={requestSiteLink}
                    ref={(editor) => {
                      if (editor) editors.current.set(index, editor);
                      else editors.current.delete(index);
                    }}
                    value={raw}
                    offset={inFile(block.from)}
                    onChange={(text) => edit(block, text)}
                  />
                ) : (
                  <div
                    className={`lesson-block lesson-block-${c ? c.type : model ? 'component' : block.kind}`}
                    role="group"
                    aria-label={label}
                  >
                    <div className="lesson-block-bar">
                      <Text size="xs" c="dimmed" aria-hidden>
                        {label}
                      </Text>
                      <Button
                        size="compact-xs"
                        variant="subtle"
                        aria-label={`Bron bewerken: ${label}`}
                        onClick={() => setSourceIndex(index)}
                      >
                        Bron bewerken
                      </Button>
                    </div>
                    {code ? (
                      <CodeFields
                        source={value}
                        node={block.node}
                        onChange={onChange}
                      />
                    ) : heading ? (
                      <HeadingFields
                        source={value}
                        node={block.node}
                        onChange={onChange}
                      />
                    ) : tabs ? (
                      <TabsFields
                        source={value}
                        model={tabs}
                        onChange={onChange}
                        renderBody={(item) => (
                          <LessonEditor
                            nested
                            site={site}
                            value={value.slice(item.body!.from, item.body!.to)}
                            offset={inFile(item.body!.from)}
                            inheritedImports={imports}
                            assetContext={assetContext}
                            onUploadImage={onUploadImage}
                            onChange={(body) =>
                              onChange(replaceRange(value, item.body!, body))
                            }
                            {...nestedInserts(item.body!.from)}
                          />
                        )}
                      />
                    ) : model ? (
                      <ComponentFields
                        model={model}
                        onChange={(name, next) =>
                          onChange(
                            updateComponent(
                              value,
                              block.node,
                              model,
                              name,
                              next,
                            ),
                          )
                        }
                      />
                    ) : c ? (
                      <Stack gap="xs">
                        <div className="lesson-block-title">
                          {c.header && (
                            <Select
                              aria-label="Soort blok"
                              size="xs"
                              w={140}
                              allowDeselect={false}
                              value={c.type}
                              data={calloutTypes.map((type) => ({
                                value: type,
                                label: calloutLabels[type],
                              }))}
                              onChange={(type) => {
                                if (type)
                                  onChange(
                                    replaceRange(
                                      value,
                                      c.header!,
                                      `${value.slice(c.header!.from, c.header!.to).match(/^:+/)?.[0] ?? ':::'}${type}${c.title ? `[${escapeText(c.title)}]` : ''}`,
                                    ),
                                  );
                              }}
                            />
                          )}
                          <TextInput
                            size="xs"
                            aria-label={
                              c.type === 'details'
                                ? 'Uitklaptitel'
                                : 'Titel (optioneel)'
                            }
                            placeholder={
                              c.type === 'details'
                                ? 'Tekst om op te klikken'
                                : 'Titel (optioneel)'
                            }
                            value={c.title}
                            onChange={(e) => {
                              const title = escapeText(e.currentTarget.value);
                              onChange(
                                c.titleRange
                                  ? replaceRange(value, c.titleRange, title)
                                  : replaceRange(
                                      value,
                                      c.header!,
                                      `${value.slice(c.header!.from, c.header!.to).match(/^:+/)?.[0] ?? ':::'}${c.type}${title ? `[${title}]` : ''}`,
                                    ),
                              );
                            }}
                          />
                        </div>
                        <LessonEditor
                          nested
                          {...nestedInserts(c.body.from)}
                          onUploadImage={onUploadImage}
                          assetContext={assetContext}
                          site={site}
                          value={value.slice(c.body.from, c.body.to)}
                          offset={inFile(c.body.from)}
                          inheritedImports={imports}
                          onChange={(text) => {
                            onChange(updateContainer(value, block, text));
                          }}
                        />
                      </Stack>
                    ) : (
                      <Stack gap={4}>
                        <Text size="sm" c="dimmed">
                          <b>{label}</b> kun je alleen in de broncode aanpassen;
                          de tekst eromheen bewerk je gewoon hier.
                        </Text>
                        <ImageProblems source={raw} onAction={handleImage} />
                      </Stack>
                    )}
                    <BlockSuggestions
                      offset={offset}
                      block={block}
                      inner={
                        c
                          ? [c.body]
                          : tabs?.items.flatMap((item) => item.body ?? [])
                      }
                      imagesShown={!code && !heading && !tabs && !model && !c}
                    />
                  </div>
                )}
              </div>
            );
          })}
          {menu === 'inline' && nested && (
            <div className="lesson-add">
              <BlockMenu compact site={site} onPick={insertBlock} />
            </div>
          )}
        </>
      )}
      <Modal
        opened={sourceBlock !== undefined}
        onClose={() => setSourceIndex(null)}
        title="Bron van dit blok"
        size="xl"
      >
        {sourceBlock && (
          <SourceBlock
            key={`${sourceIndex}:${sourceBlock.from}`}
            source={value.slice(sourceBlock.from, sourceBlock.to)}
            onApply={(text) => {
              edit(sourceBlock, text);
              setSourceIndex(null);
            }}
          />
        )}
      </Modal>
      <Modal
        opened={imageOpen}
        onClose={() => !imageBusy && setImageOpen(false)}
        closeOnEscape={!imageBusy}
        closeOnClickOutside={!imageBusy}
        withCloseButton={!imageBusy}
        title={
          replacing === null ? 'Afbeelding toevoegen' : 'Afbeelding vervangen'
        }
      >
        <Stack>
          <Text size="sm">
            Upload een afbeelding of gebruik een bestaande afbeeldings-URL.
          </Text>
          {onUploadImage && (
            <>
              <Text component="label" size="sm" htmlFor={imageInputId}>
                Afbeeldingsbestand
              </Text>
              <input
                id={imageInputId}
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp"
                disabled={imageBusy}
                onChange={(e) => {
                  setImageFile(e.currentTarget.files?.[0] ?? null);
                  setImageError('');
                }}
              />
              <Text size="xs" c="dimmed">
                PNG, JPEG, GIF of WebP, maximaal 5 MB. Uploaden bewaart de
                afbeelding meteen in je conceptversie. Sla daarna de les op om
                de verwijzing te bewaren.
              </Text>
            </>
          )}
          {!imageFile && (
            <>
              <Divider label="Of via URL" />
              <TextInput
                label="Afbeeldings-URL"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.currentTarget.value)}
                placeholder="/img/voorbeeld.png"
              />
            </>
          )}
          <TextInput
            label="Alternatieve tekst"
            value={imageAlt}
            disabled={imageBusy}
            onChange={(e) => setImageAlt(e.currentTarget.value)}
          />
          {imageError && <Alert color="red">{imageError}</Alert>}
          <Button
            loading={imageBusy}
            disabled={
              (!imageFile && !persistentImage(imageUrl)) || !imageAlt.trim()
            }
            onClick={async () => {
              if (imageBusy) return;
              setImageError('');
              if (
                imageFile &&
                (imageFile.size > 5 * 1024 * 1024 ||
                  imageFile.size === 0 ||
                  !/\.(png|jpe?g|gif|webp)$/i.test(imageFile.name))
              ) {
                setImageError(
                  'Kies een PNG-, JPEG-, GIF- of WebP-afbeelding van maximaal 5 MB.',
                );
                return;
              }
              setImageBusy(true);
              try {
                const url = imageFile
                  ? await onUploadImage!(imageFile)
                  : imageUrl.trim();
                const problem = findImageProblems(latest.current).find(
                  (p) => p.url === replacing,
                );
                if (problem)
                  onChange(
                    replaceImage(latest.current, problem, url, imageAlt),
                  );
                else insertText(markdownImage(url, imageAlt), true);
                setImageOpen(false);
                setImageFile(null);
                setImageUrl('');
                setImageAlt('');
              } catch (error) {
                setImageError(String(error));
              } finally {
                setImageBusy(false);
              }
            }}
          >
            {replacing !== null
              ? 'Vervangen'
              : imageFile
                ? 'Uploaden en invoegen'
                : 'Afbeelding invoegen'}
          </Button>
        </Stack>
      </Modal>
    </Stack>
  );
}
function ImageProblems({
  source,
  onAction,
}: {
  source: string;
  onAction: (action: ImageAction) => void;
}) {
  return findImageProblems(source).map((problem, index) => {
    const { url } = problem;
    const alt = altOf(source, problem);
    return (
      <Group
        key={index}
        gap="xs"
        className={IMAGE_PROBLEM_CLASS}
        data-url={url}
      >
        <Text size="sm">
          {alt ? `Afbeelding ‘${alt}’` : 'Een afbeelding'} staat alleen op jouw
          computer of heeft een ongeldig adres. Vervang of verwijder hem om te
          kunnen opslaan.
        </Text>
        <Button
          size="compact-xs"
          variant="light"
          onClick={() => onAction({ url, action: 'replace' })}
        >
          Afbeelding vervangen
        </Button>
        <Button
          size="compact-xs"
          variant="subtle"
          onClick={() => onAction({ url, action: 'remove' })}
        >
          Afbeelding verwijderen
        </Button>
      </Group>
    );
  });
}
function SourceBlock({
  source,
  onApply,
}: {
  source: string;
  onApply: (value: string) => void;
}) {
  const [draft, setDraft] = useState(source);
  return (
    <Stack>
      <RawEditor value={draft} onChange={setDraft} />
      <Button onClick={() => onApply(draft)}>Wijzigingen toepassen</Button>
    </Stack>
  );
}
