/**
 * @md-studio/markdown-core —— 公开入口。
 * 只从这里导出；内部模块不深导出（`exports` 只有 "."）。
 */
export { parseDocument, parseFragment, parseFragmentWithReferences } from './parse'
export { maskFrontMatter, parseFrontMatter } from './frontmatter'
export type { FrontMatter } from './frontmatter'
export type {
  ParseDocumentOptions,
  ParsedDocument,
  MdNode,
  FragmentDefs,
  FragmentFootnotes,
} from './parse'
export type { BlockAlign, BlockAttrs, BlockInfo, BlockKind } from './blocks'
export { isMathBlockSource, mathBlockTex, scanInlineMath, splitMathSegments } from './math'
export type { InlineMathSpan, MathSegment } from './math'
export { decodeCharacterReference } from './char-ref'
export { imageWidthOf, serializeImage } from './image-width'
export type { ImageWidthAttr } from './image-width'
export { htmlUnclosedTags, isHtmlCommentOnly, maskCodeRegions, scanInlineHtml } from './html'
export type { InlineHtmlSpan } from './html'
export { lines, scanFenceRanges, scanHtmlBlockRegions } from './regions'
export type { FenceRange, LineInfo, SourceRegion } from './regions'
export { buildOutline, headingIds } from './outline'
export type { OutlineNode } from './outline'
export {
  buildLinkReferences,
  buildLinkReferencesFromTree,
  collectLinkDefinitions,
  collectLinkDefinitionsFromTree,
  createLinkReferenceIndex,
  linkReferenceSignature,
  normalizeLinkLabel,
  unescapeMarkdownText,
} from './links'
export type {
  LinkDefinition,
  LinkReference,
  LinkReferenceOptions,
  LinkSyntaxNode,
} from './links'
export {
  buildFootnotes,
  buildFootnotesFromText,
  scanFootnoteRefs,
} from './footnotes'
export type {
  FootnoteDef,
  FootnoteIndex,
  FootnoteOptions,
  FootnoteRef,
  FootnoteWarning,
} from './footnotes'
export {
  isTableDelimiterRow,
  locateTableCell,
  parseTableSource,
  performTableSurgery,
  splitTableRow,
} from './table'
export type {
  ParsedTable,
  TableAlign,
  TableCell,
  TableHit,
  TableHitInput,
  TableRow,
  TableSurgery,
  TableSurgeryResult,
} from './table'
export { collectSearchTargets, compileMatcher, escapeRegExp, searchTargets } from './search'
export type {
  FindOptions,
  SearchHit,
  SearchResult,
  SearchSegment,
  SearchTarget,
  SearchTargetKind,
} from './search'
