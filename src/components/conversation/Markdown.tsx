import {
  Children,
  isValidElement,
  memo,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { FileText, WrapText, BookOpen, ChevronDown, ChevronRight } from 'lucide-react';
import Markdown, {
  defaultUrlTransform,
  type Options as MarkdownOptions,
  type UrlTransform,
} from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { type Message } from '../../../shared/types';
import type { LacunaAnnotation } from '../../../shared/lacuna';
import { Lightbox } from '../../lib/lazy-dialogs';
import { tokenizeCode } from '../../lib/code-tokens';
import { parseUserMessage, quoteLabel, type DraftQuote } from '../../lib/message-content';
import { SearchHighlight } from './SearchHighlight';
import type { SessionMatch } from '../../lib/session-search';
import { streamingMarkdown, type MarkdownParts } from '../../lib/streaming-markdown';
import { remarkLacuna } from '../../lib/lacuna-remark';
import { useLacunaAnnotation } from '../../lib/lacuna-store';
import { CopyButton } from '../CopyButton';
import { notice } from '../../lib/notice-store';
import { readableError } from '../../lib/format';
const api = window.desktop;
function codeText(children: ReactNode): string {
  return Children.toArray(children)
    .map((child) =>
      typeof child === 'string' || typeof child === 'number'
        ? String(child)
        : isValidElement<{ children?: ReactNode }>(child)
          ? codeText(child.props.children)
          : '',
    )
    .join('');
}
export function CodeBlock({ children }: { children: ReactNode }) {
  const [wrap, setWrap] = useState(false);
  const code = codeText(children);
  const child = Children.toArray(children)[0];
  const language = isValidElement<{ className?: string }>(child)
    ? (/language-([^\s]+)/.exec(child.props.className ?? '')?.[1] ?? '')
    : '';
  const tokens = useMemo(() => tokenizeCode(code, language), [code, language]);
  const lines = code.replace(/\n$/, '').split('\n').length;
  return (
    <div className={'code-block' + (wrap ? ' code-wrap' : '')}>
      <div className="code-header">
        <span>
          {language || '文本'} · {lines} 行
        </span>
        <div>
          <button aria-label="自动换行" aria-pressed={wrap} onClick={() => setWrap((value) => !value)}>
            <WrapText size={13} />
            换行
          </button>
          <CopyButton className="code-copy" title="复制代码" copy={() => api.invoke('copy', code)}>
            复制
          </CopyButton>
        </div>
      </div>
      <pre>
        <code className={language ? 'language-' + language : undefined}>
          {tokens.map((token, i) =>
            token.kind ? (
              <span className={'syntax-' + token.kind} key={i}>
                {token.text}
              </span>
            ) : (
              token.text
            ),
          )}
        </code>
      </pre>
    </div>
  );
}
function linkTitle(href: string) {
  try {
    return decodeURI(href);
  } catch {
    return href;
  }
}
async function openMessageLink(href: string) {
  try {
    if ((await api.invoke('openMessageLink', href)) === 'revealed') {
      const manager =
        api.platform === 'win32' ? '资源管理器' : api.platform === 'darwin' ? '访达' : '文件管理器';
      notice(`已在${manager}中显示。为安全起见，这类文件不会从对话中直接打开。`, { level: 'info' });
    }
  } catch (error) {
    notice(readableError(error), { level: 'warning' });
  }
}
// Local file links are allowed so replies can point at generated reports; images stay restricted.
const urlTransform: UrlTransform = (url, key) =>
  key === 'href' && /^file:/i.test(url) ? url : defaultUrlTransform(url);
export const markdownComponents = {
  a: ({ href, children }: { href?: string; children?: ReactNode }) => (
    <button
      className="inline-link"
      title={href ? linkTitle(href) : undefined}
      onClick={() => href && void openMessageLink(href)}
    >
      {children}
    </button>
  ),
  pre: ({ children }: { children?: ReactNode }) => <CodeBlock>{children}</CodeBlock>,
  img: ({ src, alt }: { src?: string; alt?: string }) => <MarkdownImage src={src} alt={alt} />,
};
export const remarkPlugins = [remarkGfm];
const MarkdownBlock = memo(function MarkdownBlock({
  text,
  annotation,
}: {
  text: string;
  annotation?: LacunaAnnotation;
}) {
  const plugins = useMemo<NonNullable<MarkdownOptions['remarkPlugins']>>(
    () => (annotation ? [...remarkPlugins, [remarkLacuna, { annotation, source: text }]] : remarkPlugins),
    [annotation, text],
  );
  return (
    <Markdown remarkPlugins={plugins} skipHtml urlTransform={urlTransform} components={markdownComponents}>
      {text}
    </Markdown>
  );
});
/**
 * 给回复标词，保留流式输出时已经渲染的内容。
 * 1. 还在变化的尾段等输出结束再认词。
 * 2. 命中时才给解析器传标记，没命中时复用原段落。
 */
const TermMarkdownBlock = memo(function TermMarkdownBlock({
  text,
  streaming = false,
  literal = false,
}: {
  text: string;
  streaming?: boolean;
  literal?: boolean;
}) {
  // 1. 已完成的块可以立即认词，尾段不随每次追加发请求。
  const annotation = useLacunaAnnotation(text, !streaming);
  // 2. 未返回和没有命中都沿用相同的组件和参数，避免重新解析。
  if (annotation?.matches.length) return <MarkdownBlock text={text} annotation={annotation} />;
  return literal ? <p>{text}</p> : <MarkdownBlock text={text} />;
});
/**
 * 分块显示回复，完成时保持原有的段落分界。
 * 1. 非流式消息直接渲染，流式消息复用已完成的块。
 * 2. 超长尾段先显示原文，普通段落直接续写，其他内容按 Markdown 渲染。
 */
export const RichText = memo(function RichText({
  text,
  streaming = false,
  terms = false,
}: {
  text: string;
  streaming?: boolean;
  /** 标出知溯知识库里问过的词。 */
  terms?: boolean;
}) {
  const previous = useRef<MarkdownParts | undefined>(undefined);
  const Block = terms ? TermMarkdownBlock : MarkdownBlock;
  // 1. 收到完成通知时沿用上一帧的块，保留代码块的换行设置。
  if (!streaming && !previous.current) return <Block text={text} />;
  const parts =
    previous.current?.source === text ? previous.current : streamingMarkdown(text, previous.current);
  previous.current = parts;
  // 2. 尾段中的 Markdown 和普通段落分别认词，避免结束时把两段拼回去重算。
  const tail = (value: string, literal = false) =>
    terms ? (
      <TermMarkdownBlock text={value} streaming={streaming} literal={literal} />
    ) : literal ? (
      <p>{value}</p>
    ) : (
      <MarkdownBlock text={value} />
    );
  return (
    <>
      {parts.blocks.map((block, index) => (
        <Block key={index} text={block} />
      ))}
      {streaming && parts.plain ? (
        <div className="streaming-markdown-text">{parts.tail}</div>
      ) : parts.paragraphStart !== undefined ? (
        <>
          {parts.paragraphStart > parts.offset && (
            <>
              {tail(text.slice(parts.offset, parts.paragraphStart))}
              {'\n'}
            </>
          )}
          {tail(text.slice(parts.paragraphStart), true)}
        </>
      ) : (
        tail(parts.tail)
      )}
    </>
  );
});
export function MarkdownImage({ src, alt }: { src?: string; alt?: string }) {
  const [loaded, setLoaded] = useState(false),
    [open, setOpen] = useState(false);
  if (src && (/^data:image\/(png|jpeg|gif|webp);base64,/.test(src) || (/^https?:\/\//.test(src) && loaded)))
    return (
      <>
        <button className="image-preview" onClick={() => setOpen(true)}>
          <img className="message-image" src={src} alt={alt || '图片'} />
        </button>
        {open && (
          <Suspense fallback={null}>
            <Lightbox images={[{ src, alt: alt || '图片' }]} close={() => setOpen(false)} />
          </Suspense>
        )}
      </>
    );
  if (src && /^https?:\/\//.test(src))
    return <button onClick={() => setLoaded(true)}>加载图片：{alt || src}</button>;
  return <span className="muted">[图片：{alt || '附件'}]</span>;
}
export function MessageImages({ message }: { message: Message }) {
  const [index, setIndex] = useState<number | null>(null);
  const images =
    typeof message.content === 'string'
      ? []
      : message.content
          .filter(
            (b) =>
              b.type === 'image' &&
              typeof b.data === 'string' &&
              ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(String(b.mimeType)),
          )
          .map((b, i) => ({ src: `data:${b.mimeType};base64,${b.data}`, alt: `附件图片 ${i + 1}` }));
  if (!images.length) return null;
  return (
    <div className="message-images">
      {images.map((image, i) => (
        <button key={i} className="image-preview" onClick={() => setIndex(i)}>
          <img className="message-image" {...image} />
        </button>
      ))}
      {index !== null && (
        <Suspense fallback={null}>
          <Lightbox images={images} initialIndex={index} close={() => setIndex(null)} />
        </Suspense>
      )}
    </div>
  );
}
export function UserMessage({
  text,
  match,
  viewId,
  expanded,
  toggle,
  copy,
  quoteSources,
}: {
  text: string;
  match?: SessionMatch;
  viewId: number;
  expanded: string[];
  toggle: (id: string, open: boolean) => void;
  copy: (text: string) => void;
  quoteSources?: Set<string>;
}) {
  const parsed = useMemo(() => parseUserMessage(text), [text]);
  const skill = parsed.skill;
  const body = parsed.text || (skill ? `使用技能 ${skill.name}` : '');
  const lines = useMemo(() => body.split(/\r?\n/).length, [body]);
  const long = lines > 12 || body.length > 1200;
  const skillId = `skill:${viewId}`,
    promptId = `prompt:${viewId}`;
  const skillOpen = expanded.includes(skillId) || match?.section === 'skill';
  const promptOpen = expanded.includes(promptId) || match?.section === 'text';
  return (
    <>
      {skill && (
        <div className="message-attachment message-skill">
          <button
            className="skill-toggle"
            aria-expanded={skillOpen}
            title={skill.location}
            onClick={() => toggle(skillId, !skillOpen)}
          >
            {skillOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <BookOpen size={13} />
            技能 · {skill.name} · {skill.content.split(/\r?\n/).length} 行
          </button>
          {skillOpen && (
            <>
              <CopyButton className="skill-copy" title="复制技能正文" copy={() => copy(skill.content)} />
              <div className="skill-content" data-search-section="skill">
                <RichText text={skill.content} />
              </div>
            </>
          )}
        </div>
      )}
      {parsed.quotes.map((quote, index) => (
        <QuoteCard
          key={quote.id}
          quote={quote}
          available={
            quoteSources?.has(
              quote.toolCallId ? `tool:${quote.toolCallId}` : `${quote.role}:${quote.messageTimestamp}`,
            ) ?? false
          }
          match={match?.section === 'quote' && match.blockIndex === index ? match : undefined}
        />
      ))}
      <div
        className={`user-message-text${long && !promptOpen ? ' collapsed' : ''}`}
        data-search-section="text"
      >
        <RichText text={body} />
      </div>
      {long && (
        <button
          className="user-message-expand"
          aria-expanded={promptOpen}
          onClick={() => toggle(promptId, !promptOpen)}
        >
          {promptOpen ? '收起' : `展开全文（共 ${lines} 行）`}
        </button>
      )}
      {parsed.files.map((file, i) => (
        <details
          className="message-attachment"
          key={i}
          open={match?.section === 'attachment' && match.blockIndex === i ? true : undefined}
        >
          <summary>
            <FileText size={13} />
            {file.path}
            {file.lines && ` (L${file.lines.replace('-', '–L')})`}
            <span>查看引用内容</span>
          </summary>
          <pre>
            <SearchHighlight
              text={file.text}
              query={match?.blockIndex === i ? match.query : undefined}
              activeStart={match ? match.start - file.path.length - 1 : undefined}
            />
          </pre>
        </details>
      ))}
    </>
  );
}

export function QuoteCard({
  quote,
  available,
  match,
}: {
  quote: DraftQuote;
  available: boolean;
  match?: SessionMatch;
}) {
  const [expanded, setExpanded] = useState(false);
  const content = useRef<HTMLPreElement>(null);
  const [long, setLong] = useState(false);
  useEffect(() => {
    const element = content.current;
    if (!element) return;
    const measure = () =>
      setLong(element.scrollHeight > parseFloat(getComputedStyle(element).lineHeight) * 4 + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [quote.text]);
  const open = expanded || Boolean(match);
  return (
    <div className="message-quote" data-search-section="quote">
      <button
        className="quote-origin"
        disabled={!available}
        title={available ? '回到引用原文' : '原文已不在当前会话分支'}
        onClick={() => window.dispatchEvent(new CustomEvent('pi:quote', { detail: quote }))}
      >
        ❝ {quoteLabel(quote)}
        {quote.truncated ? '（已截断）' : ''}
      </button>
      <pre ref={content} className={long && !open ? 'quote-text collapsed' : 'quote-text'}>
        <SearchHighlight text={quote.text} query={match?.query} activeStart={match?.start} />
      </pre>
      {long && (
        <button className="quote-expand" aria-expanded={open} onClick={() => setExpanded(!open)}>
          {open ? '收起引用' : '展开引用'}
        </button>
      )}
    </div>
  );
}
