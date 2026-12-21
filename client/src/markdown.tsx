import { useState, type ReactNode } from "react";
import { AlertTriangle, Check, Copy, Info, Lightbulb } from "lucide-react";
import { LinkCard, soleMarkdownLink, soleUrl } from "./LinkCard";

/**
 * 글쓰기 문서의 마크다운 처리.
 * 문서는 마크다운 원문 하나로 저장하고, 화면에서는 줄 단위 블록으로 나눠
 * 블록마다 나눠 편집한다. 이미지는 글쓰기에 표시하지 않는다
 * (보드 전용이라, 이미지 마크다운은 링크 글자로만 보인다).
 */

export type BlockKind =
  | "empty"
  | "heading"
  | "paragraph"
  | "bullet"
  | "numbered"
  | "todo"
  | "quote"
  | "callout"
  | "code"
  | "divider"
  | "table";

export interface BlockInfo {
  kind: BlockKind;
  /** 접두사(#, -, > 등)를 뗀 본문 */
  content: string;
  level: number;
  indent: number;
  checked: boolean;
  lang: string;
  callout: string;
}

const FENCE_RE = /^\s*```/;
const TABLE_SEP_RE = /^\s*\|?[\s:|-]+\|[\s:|-]*$/;

function isTableStart(lines: string[], index: number): boolean {
  const line = lines[index] ?? "";
  const next = lines[index + 1] ?? "";
  return line.trim().startsWith("|") && TABLE_SEP_RE.test(next) && next.includes("-");
}

/** 마크다운 원문을 블록(줄) 목록으로 나눈다. 코드·표는 여러 줄이 한 블록이다. */
export function parseMarkdown(markdown: string): string[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: string[] = [];
  let blanks = 0;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.trim()) {
      blanks += 1;
      i += 1;
      continue;
    }
    if (blanks > 0) {
      // 빈 줄 하나는 블록 구분, 그 이상은 빈 블록으로 남긴다.
      const empties = blocks.length === 0 ? blanks : blanks - 1;
      for (let n = 0; n < empties; n += 1) blocks.push("");
      blanks = 0;
    }
    if (FENCE_RE.test(line)) {
      const collected = [line];
      i += 1;
      while (i < lines.length) {
        collected.push(lines[i] ?? "");
        const closing = FENCE_RE.test(lines[i] ?? "");
        i += 1;
        if (closing) break;
      }
      blocks.push(collected.join("\n"));
      continue;
    }
    if (isTableStart(lines, i)) {
      const collected: string[] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith("|")) {
        collected.push((lines[i] ?? "").trimEnd());
        i += 1;
      }
      blocks.push(collected.join("\n"));
      continue;
    }
    blocks.push(line.trimEnd());
    i += 1;
  }
  return blocks;
}

function isListLike(text: string): boolean {
  const kind = detectBlock(text).kind;
  return kind === "bullet" || kind === "numbered" || kind === "todo";
}

/** 블록 목록을 마크다운 원문으로 되돌린다. parseMarkdown과 왕복이 맞는다.
 *  번호 목록은 화면 표시와 같게 순서대로 다시 매긴다. */
export function serializeBlocks(blocks: string[]): string {
  let out = "";
  let counter = 0;
  let lastIndent = -1;
  blocks.forEach((raw, index) => {
    const info = detectBlock(raw);
    let text = raw;
    if (info.kind === "numbered") {
      counter = info.indent === lastIndent ? counter + 1 : 1;
      lastIndent = info.indent;
      text = `${"  ".repeat(info.indent)}${counter}. ${info.content}`;
    } else {
      counter = 0;
      lastIndent = -1;
    }
    if (index === 0) {
      out = text;
      return;
    }
    const prev = blocks[index - 1] ?? "";
    const sep =
      isListLike(prev) && isListLike(text)
        ? "\n"
        : prev === ""
          ? "\n"
          : text === ""
            ? "\n\n"
            : "\n\n";
    out += sep + text;
  });
  return out;
}

export function detectBlock(text: string): BlockInfo {
  const base: BlockInfo = {
    kind: "paragraph",
    content: text,
    level: 0,
    indent: 0,
    checked: false,
    lang: "",
    callout: "",
  };
  if (!text.trim()) return { ...base, kind: "empty", content: "" };
  const code = text.match(/^```(\S*)[^\n]*\n?([\s\S]*?)(?:\n```)?$/);
  if (text.startsWith("```") && code) {
    return { ...base, kind: "code", lang: code[1] ?? "", content: code[2] ?? "" };
  }
  if (text.includes("\n") && isTableStart(text.split("\n"), 0)) {
    return { ...base, kind: "table" };
  }
  if (/^\s{0,3}(-{3,}|\*{3,}|_{3,})\s*$/.test(text)) return { ...base, kind: "divider", content: "" };
  const heading = text.match(/^(#{1,6})\s+(.*)$/);
  if (heading) {
    return { ...base, kind: "heading", level: (heading[1] ?? "#").length, content: heading[2] ?? "" };
  }
  const todo = text.match(/^(\s*)[-*+]\s+\[( |x|X)\]\s?(.*)$/);
  if (todo) {
    return {
      ...base,
      kind: "todo",
      indent: Math.floor((todo[1] ?? "").length / 2),
      checked: (todo[2] ?? " ").toLowerCase() === "x",
      content: todo[3] ?? "",
    };
  }
  const bullet = text.match(/^(\s*)[-*+]\s+(.*)$/);
  if (bullet) {
    return {
      ...base,
      kind: "bullet",
      indent: Math.floor((bullet[1] ?? "").length / 2),
      content: bullet[2] ?? "",
    };
  }
  const numbered = text.match(/^(\s*)(\d+)[.)]\s+(.*)$/);
  if (numbered) {
    return {
      ...base,
      kind: "numbered",
      indent: Math.floor((numbered[1] ?? "").length / 2),
      level: Number(numbered[2] ?? "1"),
      content: numbered[3] ?? "",
    };
  }
  const quote = text.match(/^>\s?(.*)$/);
  if (quote) {
    const inner = quote[1] ?? "";
    const callout = inner.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i);
    if (callout) {
      return {
        ...base,
        kind: "callout",
        callout: (callout[1] ?? "NOTE").toUpperCase(),
        content: callout[2] ?? "",
      };
    }
    return { ...base, kind: "quote", content: inner };
  }
  return base;
}

/** Enter를 눌렀을 때 다음 블록에 이어 붙일 접두사. 목록·인용만 이어진다. */
export function continuationPrefix(text: string): string {
  const info = detectBlock(text);
  const indent = "  ".repeat(info.indent);
  if (info.kind === "bullet") return `${indent}- `;
  if (info.kind === "todo") return `${indent}- [ ] `;
  if (info.kind === "numbered") return `${indent}${info.level + 1}. `;
  if (info.kind === "quote") return "> ";
  return "";
}

/** 접두사를 떼고 일반 문단으로 되돌린 글자. */
export function stripPrefix(text: string): string {
  const info = detectBlock(text);
  if (info.kind === "heading" || info.kind === "quote" || info.kind === "callout") return info.content;
  if (info.kind === "bullet" || info.kind === "numbered" || info.kind === "todo") {
    return "  ".repeat(info.indent) + info.content;
  }
  return text;
}

/** 블록 접두사(#, -, - [ ], > 등). 편집 칸에는 접두사를 숨기고 본문만 보여준다. */
export function prefixOf(text: string): string {
  const info = detectBlock(text);
  const indent = "  ".repeat(info.indent);
  switch (info.kind) {
    case "heading":
      return `${"#".repeat(info.level)} `;
    case "bullet":
      return `${indent}- `;
    case "numbered":
      return `${indent}${info.level}. `;
    case "todo":
      return `${indent}- [${info.checked ? "x" : " "}] `;
    case "quote":
      return "> ";
    case "callout":
      return `> [!${info.callout}] `;
    default:
      return "";
  }
}

/** 편집 칸에 보여줄 본문. 코드 블록은 울타리 안쪽, 표·구분선은 원문 그대로다. */
export function contentOf(text: string): string {
  const info = detectBlock(text);
  if (info.kind === "code") return info.content;
  if (info.kind === "table" || info.kind === "divider") return text;
  if (prefixOf(text)) return info.content;
  return text;
}

/** 본문을 갈아 끼워 블록 원문을 다시 만든다 (접두사·코드 울타리 유지). */
export function withContent(text: string, content: string): string {
  const info = detectBlock(text);
  if (info.kind === "code") {
    const body = content.endsWith("\n") ? content : `${content}\n`;
    return `\`\`\`${info.lang}\n${body}\`\`\``;
  }
  if (info.kind === "table" || info.kind === "divider") return content;
  return prefixOf(text) + content;
}

/** 편집 칸 글꼴이 렌더링 결과와 같아 보이도록 블록 종류별 클래스를 준다. */
export function blockEditClass(text: string): string {
  const info = detectBlock(text);
  if (info.kind === "heading") {
    if (info.level === 1) return "text-[30px] font-bold leading-[1.3]";
    if (info.level === 2) return "text-[24px] font-semibold leading-[1.3]";
    return "text-[20px] font-semibold leading-[1.4]";
  }
  if (info.kind === "code" || info.kind === "table") {
    return "font-mono text-[13.5px] leading-relaxed";
  }
  return "text-[16px] leading-[1.6]";
}

const INLINE_RE =
  /(`[^`\n]+`)|(!\[[^\]]*\]\([^)\s]+\))|(\[[^\]]+\]\([^)\s]+\))|(<u>[^<]+<\/u>)|(\*\*[^*]+\*\*)|(__[^_]+__)|(~~[^~]+~~)|(==[^=]+==)|(\*[^*\n]+\*)|(_[^_\n]+_)|(https?:\/\/[^\s<]+)/g;

function safeUrl(url: string): string | null {
  return /^(https?:\/\/|mailto:)/i.test(url) ? url : null;
}

/** **굵게** *기울임* `코드` ~~취소선~~ ==형광== [링크](주소) 를 안전하게 그린다. */
export function InlineMarkdown({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <>
      {lines.map((line, lineIndex) => (
        <span key={lineIndex}>
          {lineIndex > 0 && <br />}
          {renderInlineLine(line, `l${lineIndex}`)}
        </span>
      ))}
    </>
  );
}

function renderInlineLine(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  INLINE_RE.lastIndex = 0;
  let n = 0;
  while ((match = INLINE_RE.exec(text)) !== null) {
    const token = match[0];
    // snake_case 같은 밑줄은 기울임으로 보지 않는다.
    if (
      token.startsWith("_") &&
      !token.startsWith("__") &&
      ((match.index > 0 && /\w/.test(text[match.index - 1] ?? "")) ||
        /\w/.test(text[match.index + token.length] ?? ""))
    ) {
      continue;
    }
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const key = `${keyPrefix}-${n}`;
    n += 1;
    if (token.startsWith("`")) {
      nodes.push(
        <code
          key={key}
          className="rounded bg-[var(--text)]/12 px-1.5 py-0.5 font-mono text-[0.88em] text-[var(--code-text)]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("![")) {
      // 글쓰기에서는 이미지를 띄우지 않고 설명 글자만 링크로 남긴다.
      const parsed = token.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/);
      const label = parsed?.[1] || "이미지";
      const url = parsed ? safeUrl(parsed[2] ?? "") : null;
      nodes.push(
        url ? (
          <a
            key={key}
            href={url}
            target="_blank"
            rel="noreferrer"
            onClick={(event) => event.stopPropagation()}
            className="text-[var(--text)]/70 underline decoration-[var(--text)]/35 underline-offset-2"
          >
            {label}
          </a>
        ) : (
          <span key={key} className="text-[var(--text)]/70">
            {label}
          </span>
        ),
      );
    } else if (token.startsWith("[")) {
      const parsed = token.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
      const url = parsed ? safeUrl(parsed[2] ?? "") : null;
      nodes.push(
        url ? (
          <a
            key={key}
            href={url}
            target="_blank"
            rel="noreferrer"
            onClick={(event) => event.stopPropagation()}
            className="font-medium text-[var(--text)] underline decoration-[var(--text)]/45 underline-offset-2"
          >
            {renderInlineLine(parsed?.[1] ?? "", key)}
          </a>
        ) : (
          <span key={key}>{parsed?.[1] ?? token}</span>
        ),
      );
    } else if (token.startsWith("<u>")) {
      nodes.push(
        <u key={key} className="underline decoration-[var(--text)]/60 underline-offset-2">
          {renderInlineLine(token.slice(3, -4), key)}
        </u>,
      );
    } else if (/^https?:\/\//.test(token)) {
      // 맨 주소는 링크로 만들되, 문장 끝 구두점은 링크에서 뺀다.
      const trimmed = token.replace(/[.,;:!?)\]}'"]+$/, "");
      nodes.push(
        <a
          key={key}
          href={trimmed}
          target="_blank"
          rel="noreferrer"
          onClick={(event) => event.stopPropagation()}
          className="break-all font-medium text-[var(--text)] underline decoration-[var(--text)]/45 underline-offset-2"
        >
          {trimmed}
        </a>,
      );
      if (trimmed.length < token.length) nodes.push(token.slice(trimmed.length));
    } else if (token.startsWith("**") || token.startsWith("__")) {
      nodes.push(
        <strong key={key} className="font-semibold text-[var(--text)]">
          {renderInlineLine(token.slice(2, -2), key)}
        </strong>,
      );
    } else if (token.startsWith("~~")) {
      nodes.push(
        <s key={key} className="text-[var(--text)]/55">
          {renderInlineLine(token.slice(2, -2), key)}
        </s>,
      );
    } else if (token.startsWith("==")) {
      nodes.push(
        <mark key={key} className="rounded-sm bg-[#f9e2ae]/85 px-0.5 text-[#1c1e21]">
          {renderInlineLine(token.slice(2, -2), key)}
        </mark>,
      );
    } else {
      nodes.push(<em key={key}>{renderInlineLine(token.slice(1, -1), key)}</em>);
    }
    last = match.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

const CALLOUT_LABEL: Record<string, string> = {
  NOTE: "메모",
  TIP: "팁",
  IMPORTANT: "중요",
  WARNING: "주의",
  CAUTION: "주의",
};

export function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function TableView({ text }: { text: string }) {
  const rows = text.split("\n").filter((line) => line.trim().startsWith("|"));
  const header = splitTableRow(rows[0] ?? "");
  const aligns = splitTableRow(rows[1] ?? "").map((cell) =>
    cell.startsWith(":") && cell.endsWith(":")
      ? "text-center"
      : cell.endsWith(":")
        ? "text-right"
        : "text-left",
  );
  const body = rows.slice(2).map(splitTableRow);
  return (
    <div className="overflow-x-auto rounded-lg border border-[var(--text)]/12">
      <table className="w-full border-collapse text-[14.5px] leading-relaxed">
        <thead>
          <tr>
            {header.map((cell, index) => (
              <th
                key={index}
                className={`border-b border-[var(--text)]/12 bg-[var(--text)]/[0.07] px-3 py-2 font-semibold text-[var(--text)] ${aligns[index] ?? "text-left"}`}
              >
                <InlineMarkdown text={cell} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {header.map((_, cellIndex) => (
                <td
                  key={cellIndex}
                  className={`border-t border-[var(--text)]/[0.07] px-3 py-2 text-[var(--text)]/88 ${aligns[cellIndex] ?? "text-left"}`}
                >
                  <InlineMarkdown text={row[cellIndex] ?? ""} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CodeView({ lang, content }: { lang: string; content: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="overflow-hidden rounded-lg border border-[var(--text)]/10 bg-[var(--text)]/[0.06]">
      <div className="flex items-center justify-between border-b border-[var(--text)]/[0.07] px-3.5 py-1">
        <span className="font-mono text-[11.5px] uppercase tracking-wide text-[var(--text)]/45">
          {lang || "코드"}
        </span>
        <button
          type="button"
          aria-label="코드 복사"
          title="코드 복사"
          onClick={(event) => {
            event.stopPropagation();
            void navigator.clipboard
              .writeText(content)
              .then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1600);
              })
              .catch(() => undefined);
          }}
          className="flex min-h-0 items-center gap-1 rounded px-1.5 py-1 text-[11.5px] font-medium text-[var(--text)]/55 hover:bg-[var(--text)]/10 hover:text-[var(--text)]"
        >
          {copied ? <Check size={12} aria-hidden /> : <Copy size={12} aria-hidden />}
          {copied ? "복사됨" : "복사"}
        </button>
      </div>
      <pre className="overflow-x-auto px-3.5 py-3 font-mono text-[13.5px] leading-relaxed text-[var(--text)]/88">
        {content || " "}
      </pre>
    </div>
  );
}

/** 블록 하나를 렌더링한 모습. 편집 중이 아닐 때 보인다. */
export function MarkdownBlockView({
  text,
  displayNumber,
  onToggleTodo,
  onEditLink,
}: {
  text: string;
  displayNumber?: number;
  onToggleTodo?: () => void;
  onEditLink?: () => void;
}) {
  const info = detectBlock(text);
  switch (info.kind) {
    case "empty":
      return <p className="text-[16px] leading-[1.6]">&nbsp;</p>;
    case "heading": {
      const className =
        info.level === 1
          ? "text-[30px] font-bold leading-[1.3] text-[var(--text)]"
          : info.level === 2
            ? "text-[22px] font-semibold leading-snug text-[var(--text)]"
            : "text-[20px] font-semibold leading-[1.4] text-[var(--text)]";
      const inner = <InlineMarkdown text={info.content} />;
      if (info.level === 1) return <h2 className={className}>{inner}</h2>;
      if (info.level === 2) return <h3 className={className}>{inner}</h3>;
      return <h4 className={className}>{inner}</h4>;
    }
    case "divider":
      return <hr className="my-2.5 border-[var(--text)]/15" />;
    case "bullet":
      return (
        <div
          className="flex gap-2.5 text-[16px] leading-[1.6] text-[var(--text)]/90"
          style={{ marginLeft: info.indent * 22 }}
        >
          <span aria-hidden className="mt-[11px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text)]/70" />
          <p className="min-w-0 flex-1 break-words">
            <InlineMarkdown text={info.content} />
          </p>
        </div>
      );
    case "numbered":
      return (
        <div
          className="flex gap-2.5 text-[16px] leading-[1.6] text-[var(--text)]/90"
          style={{ marginLeft: info.indent * 22 }}
        >
          <span aria-hidden className="min-w-5 shrink-0 text-right font-medium text-[var(--text)]/60">
            {displayNumber ?? info.level}.
          </span>
          <p className="min-w-0 flex-1 break-words">
            <InlineMarkdown text={info.content} />
          </p>
        </div>
      );
    case "todo":
      return (
        <div
          className="flex items-start gap-2.5 text-[16px] leading-[1.6]"
          style={{ marginLeft: info.indent * 22 }}
        >
          <button
            type="button"
            role="checkbox"
            aria-checked={info.checked}
            aria-label={info.checked ? "할 일 완료 취소" : "할 일 완료로 표시"}
            onClick={(event) => {
              event.stopPropagation();
              onToggleTodo?.();
            }}
            className={`mt-[3px] flex h-5 min-h-0 w-5 min-w-0 shrink-0 items-center justify-center rounded-[5px] border p-0 transition-colors ${
              info.checked
                ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                : "border-[var(--text)]/45 bg-transparent text-transparent hover:border-[var(--text)]/80"
            }`}
          >
            <Check size={13} strokeWidth={3.5} aria-hidden />
          </button>
          <p
            className={`min-w-0 flex-1 break-words ${
              info.checked ? "text-[var(--text)]/45 line-through" : "text-[var(--text)]/90"
            }`}
          >
            <InlineMarkdown text={info.content} />
          </p>
        </div>
      );
    case "quote":
      return (
        <blockquote className="border-l-[3px] border-[var(--text)]/40 pl-3.5 text-[16px] leading-[1.6] text-[var(--text)]/82">
          <InlineMarkdown text={info.content} />
        </blockquote>
      );
    case "callout": {
      const Icon =
        info.callout === "TIP" ? Lightbulb : info.callout === "NOTE" ? Info : AlertTriangle;
      return (
        <div className="flex gap-2.5 rounded-lg bg-[var(--text)]/[0.07] px-3.5 py-3 text-[15.5px] leading-[1.6] text-[var(--text)]/90">
          <Icon size={18} aria-hidden className="mt-0.5 shrink-0 text-[var(--text)]/75" />
          <p className="min-w-0 flex-1 break-words">
            <span className="mr-2 font-semibold text-[var(--text)]">
              {CALLOUT_LABEL[info.callout] ?? "메모"}
            </span>
            <InlineMarkdown text={info.content} />
          </p>
        </div>
      );
    }
    case "code":
      return <CodeView lang={info.lang} content={info.content} />;
    case "table":
      return <TableView text={text} />;
    default: {
      // 주소만 있는 문단은 제목+주소 카드로 보여준다 (문장 속 주소는 인라인 링크 그대로).
      const url = soleUrl(text);
      if (url) return <LinkCard url={url} variant="doc" onEdit={onEditLink} />;
      const link = soleMarkdownLink(text);
      if (link)
        return <LinkCard url={link.url} givenTitle={link.title} variant="doc" onEdit={onEditLink} />;
      return (
        <p className="break-words text-[16px] leading-[1.6] text-[var(--text)]/90">
          <InlineMarkdown text={text} />
        </p>
      );
    }
  }
}
