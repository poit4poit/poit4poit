import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Bold,
  Check,
  Code,
  Copy,
  CopyPlus,
  GripVertical,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  Info,
  Italic,
  Lightbulb,
  Link2,
  List,
  ListOrdered,
  ListTodo,
  Loader2,
  Minus,
  Plus,
  Quote,
  Strikethrough,
  Table as TableIcon,
  Trash2,
  Type,
  Underline,
  type LucideIcon,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";

const FIELDS = actionFields<typeof Actions>();
import {
  MarkdownBlockView,
  blockEditClass,
  contentOf,
  continuationPrefix,
  detectBlock,
  parseMarkdown,
  prefixOf,
  serializeBlocks,
  splitTableRow,
  withContent,
  type BlockInfo,
} from "./markdown";

interface Block {
  id: string;
  text: string;
}

type SlashAction =
  | { type: "text" }
  | { type: "prefix"; prefix: string }
  | { type: "divider" }
  | { type: "code" }
  | { type: "table" }
  | { type: "date" };

interface SlashItem {
  key: string;
  label: string;
  desc: string;
  keywords: string;
  group: string;
  icon: LucideIcon;
  action: SlashAction;
}

const SLASH_ITEMS: SlashItem[] = [
  { key: "text", label: "텍스트", desc: "일반 문단으로 적기", keywords: "text paragraph 문단 글", group: "글 모양", icon: Type, action: { type: "text" } },
  { key: "h1", label: "제목 1", desc: "큰 제목", keywords: "h1 heading 제목1", group: "글 모양", icon: Heading1, action: { type: "prefix", prefix: "# " } },
  { key: "h2", label: "제목 2", desc: "중간 제목", keywords: "h2 heading 제목2", group: "글 모양", icon: Heading2, action: { type: "prefix", prefix: "## " } },
  { key: "h3", label: "제목 3", desc: "작은 제목", keywords: "h3 heading 제목3", group: "글 모양", icon: Heading3, action: { type: "prefix", prefix: "### " } },
  { key: "bullet", label: "글머리 목록", desc: "점 목록으로 나열하기", keywords: "bullet list 목록 리스트", group: "글 모양", icon: List, action: { type: "prefix", prefix: "- " } },
  { key: "numbered", label: "번호 목록", desc: "순서대로 나열하기", keywords: "numbered list 번호 목록", group: "글 모양", icon: ListOrdered, action: { type: "prefix", prefix: "1. " } },
  { key: "todo", label: "할 일", desc: "체크박스로 완료 표시", keywords: "todo check 할일 체크", group: "글 모양", icon: ListTodo, action: { type: "prefix", prefix: "- [ ] " } },
  { key: "quote", label: "인용", desc: "인용문으로 강조하기", keywords: "quote 인용", group: "글 모양", icon: Quote, action: { type: "prefix", prefix: "> " } },
  { key: "callout", label: "콜아웃", desc: "메모 상자로 강조하기", keywords: "callout note 콜아웃 메모", group: "강조 · 정리", icon: Info, action: { type: "prefix", prefix: "> [!NOTE] " } },
  { key: "tip", label: "팁", desc: "팁 상자로 강조하기", keywords: "callout tip 팁", group: "강조 · 정리", icon: Lightbulb, action: { type: "prefix", prefix: "> [!TIP] " } },
  { key: "warning", label: "주의", desc: "주의 상자로 강조하기", keywords: "callout warning 주의 경고", group: "강조 · 정리", icon: AlertTriangle, action: { type: "prefix", prefix: "> [!WARNING] " } },
  { key: "code", label: "코드", desc: "코드 블록 넣기", keywords: "code 코드", group: "강조 · 정리", icon: Code, action: { type: "code" } },
  { key: "table", label: "표", desc: "행과 열로 정리하기", keywords: "table 표", group: "강조 · 정리", icon: TableIcon, action: { type: "table" } },
  { key: "divider", label: "구분선", desc: "가로줄로 나누기", keywords: "divider line 구분선", group: "강조 · 정리", icon: Minus, action: { type: "divider" } },
  { key: "date", label: "오늘 날짜", desc: "오늘 날짜 적어 넣기", keywords: "date today 날짜 오늘", group: "강조 · 정리", icon: Type, action: { type: "date" } },
];

const TURN_ITEMS: { key: string; label: string; icon: LucideIcon }[] = [
  { key: "text", label: "텍스트", icon: Type },
  { key: "h1", label: "제목 1", icon: Heading1 },
  { key: "h2", label: "제목 2", icon: Heading2 },
  { key: "h3", label: "제목 3", icon: Heading3 },
  { key: "bullet", label: "글머리 목록", icon: List },
  { key: "numbered", label: "번호 목록", icon: ListOrdered },
  { key: "todo", label: "할 일", icon: ListTodo },
  { key: "quote", label: "인용", icon: Quote },
  { key: "callout", label: "콜아웃", icon: Info },
];

function kindPrefix(key: string, info: BlockInfo): string {
  const indent = "  ".repeat(info.indent);
  switch (key) {
    case "h1": return "# ";
    case "h2": return "## ";
    case "h3": return "### ";
    case "bullet": return `${indent}- `;
    case "numbered": return `${indent}1. `;
    case "todo": return `${indent}- [${info.kind === "todo" && info.checked ? "x" : " "}] `;
    case "quote": return "> ";
    case "callout": return "> [!NOTE] ";
    default: return "";
  }
}

let uidCounter = 0;
function newBlock(text = ""): Block {
  uidCounter += 1;
  return { id: `b${Date.now()}-${uidCounter}`, text };
}

function todayLabel(): string {
  const now = new Date();
  return `${now.getFullYear()}년 ${now.getMonth() + 1}월 ${now.getDate()}일 ${"일월화수목금토"[now.getDay()]}요일`;
}

function placeholderFor(info: BlockInfo, isOnly: boolean): string {
  switch (info.kind) {
    case "heading": return "제목";
    case "bullet":
    case "numbered":
    case "todo": return "항목";
    case "quote": return "인용";
    case "callout": return "메모 내용";
    case "code": return "코드 입력";
    default:
      return isOnly ? "여기에 바로 적기 — / 를 치면 넣을 것을 고를 수 있어요" : "/ 로 넣을 것 고르기";
  }
}

/** textarea 안 커서 위치를 픽셀로 잰다 (선택 도구바 위치용). */
function caretCoords(el: HTMLTextAreaElement, index: number): { left: number; top: number } {
  const style = window.getComputedStyle(el);
  const mirror = document.createElement("div");
  mirror.style.position = "absolute";
  mirror.style.visibility = "hidden";
  mirror.style.whiteSpace = "pre-wrap";
  mirror.style.wordBreak = "break-word";
  mirror.style.width = `${el.clientWidth}px`;
  mirror.style.fontFamily = style.fontFamily;
  mirror.style.fontSize = style.fontSize;
  mirror.style.fontWeight = style.fontWeight;
  mirror.style.lineHeight = style.lineHeight;
  mirror.style.letterSpacing = style.letterSpacing;
  mirror.textContent = el.value.slice(0, index);
  const marker = document.createElement("span");
  marker.textContent = el.value.slice(index, index + 1) || ".";
  mirror.appendChild(marker);
  document.body.appendChild(mirror);
  const coords = { left: marker.offsetLeft, top: marker.offsetTop };
  mirror.remove();
  return coords;
}

/** 마크다운 기호를 치면 블록 종류로 바로 바꾼다. */
function autoformat(
  content: string,
  cursor: number,
): { text: string; cursor: number; thenNewBlock?: boolean } | null {
  if (content === "---" || content === "***" || content === "___") {
    return { text: "---", cursor: 0, thenNewBlock: true };
  }
  if (content === "```") return { text: "```\n\n```", cursor: 0 };
  const patterns: { re: RegExp; make: (match: RegExpMatchArray, rest: string) => string }[] = [
    { re: /^> \[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\] ([\s\S]*)$/i, make: (m, rest) => `> [!${(m[1] ?? "NOTE").toUpperCase()}] ${rest}` },
    { re: /^- \[( |x|X)\] ([\s\S]*)$/, make: (m, rest) => `- [${(m[1] ?? " ").toLowerCase()}] ${rest}` },
    { re: /^\[\] ([\s\S]*)$/, make: (_m, rest) => `- [ ] ${rest}` },
    { re: /^\[ \] ([\s\S]*)$/, make: (_m, rest) => `- [ ] ${rest}` },
    { re: /^(#{1,3}) ([\s\S]*)$/, make: (m, rest) => `${m[1] ?? "#"} ${rest}` },
    { re: /^(\d+)[.)] ([\s\S]*)$/, make: (m, rest) => `${m[1] ?? "1"}. ${rest}` },
    { re: /^[-*+] ([\s\S]*)$/, make: (_m, rest) => `- ${rest}` },
    { re: /^> ([\s\S]*)$/, make: (_m, rest) => `> ${rest}` },
  ];
  for (const { re, make } of patterns) {
    const match = content.match(re);
    if (!match) continue;
    const rest = match[match.length - 1] ?? "";
    if (rest.includes("\n")) return null;
    const patternLength = content.length - rest.length;
    if (cursor < patternLength) return null;
    return { text: make(match, rest), cursor: Math.max(0, cursor - patternLength) };
  }
  return null;
}

function BlockTextarea({
  block,
  placeholder,
  registerRef,
  onChange,
  onKeyDown,
  onPaste,
  onSelect,
  onFocus,
  className = "",
}: {
  block: Block;
  placeholder: string;
  registerRef: (id: string, el: HTMLTextAreaElement | null) => void;
  onChange: (content: string, el: HTMLTextAreaElement, composing: boolean) => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste: (event: ReactClipboardEvent<HTMLTextAreaElement>) => void;
  onSelect: (el: HTMLTextAreaElement) => void;
  onFocus: () => void;
  className?: string;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const content = contentOf(block.text);
  useEffect(() => {
    const el = ref.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [content]);
  return (
    <textarea
      ref={(el) => {
        ref.current = el;
        registerRef(block.id, el);
      }}
      value={content}
      rows={1}
      aria-label="블록 내용"
      placeholder={placeholder}
      onChange={(event) =>
        onChange(
          event.target.value,
          event.currentTarget,
          (event.nativeEvent as InputEvent).isComposing ?? false,
        )
      }
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onSelect={(event) => onSelect(event.currentTarget)}
      onFocus={onFocus}
      className={`w-full resize-none overflow-hidden bg-transparent p-0 text-[var(--text)] shadow-none outline-none placeholder:text-[var(--text)]/30 ${blockEditClass(block.text)} ${className}`}
    />
  );
}

/** 표 블록 편집: 원문 파이프 대신 칸마다 바로 적는다. */
function TableEditor({
  block,
  registerCell,
  onChangeText,
  onFocusCell,
  focusCell,
  onUndo,
  onRedo,
}: {
  block: Block;
  registerCell: (key: string, el: HTMLInputElement | null) => void;
  onChangeText: (text: string) => void;
  onFocusCell: (row: number, col: number) => void;
  focusCell: (row: number, col: number) => void;
  onUndo: () => void;
  onRedo: () => void;
}) {
  const lines = block.text.split("\n").filter((line) => line.trim().startsWith("|"));
  const header = splitTableRow(lines[0] ?? "| 항목 | 내용 |");
  const aligns = splitTableRow(lines[1] ?? "| --- | --- |").map((cell) =>
    cell.startsWith(":") && cell.endsWith(":") ? "center" : cell.endsWith(":") ? "right" : "left",
  );
  const bodyRaw = lines.slice(2).map(splitTableRow);
  const body = bodyRaw.length ? bodyRaw : [header.map(() => "")];
  const cols = Math.max(header.length, 1);

  const serialize = (nextHeader: string[], nextBody: string[][]) => {
    const sep = nextHeader.map((_, i) =>
      aligns[i] === "center" ? ":---:" : aligns[i] === "right" ? "---:" : "---",
    );
    const row = (cells: string[]) =>
      `| ${nextHeader.map((_, i) => cells[i] ?? "").join(" | ")} |`;
    onChangeText([row(nextHeader), `| ${sep.join(" | ")} |`, ...nextBody.map(row)].join("\n"));
  };
  const setCell = (rowIndex: number, col: number, value: string) => {
    const clean = value.replace(/[|\n]/g, "");
    if (rowIndex === 0) {
      serialize(header.map((cell, i) => (i === col ? clean : cell)), body);
    } else {
      serialize(
        header,
        body.map((cells, r) =>
          r === rowIndex - 1 ? header.map((_, i) => (i === col ? clean : cells[i] ?? "")) : cells,
        ),
      );
    }
  };
  const cellClass =
    "w-full min-w-[110px] bg-transparent px-3 py-2 text-[14.5px] leading-relaxed text-[var(--text)] shadow-none outline-none placeholder:text-[var(--text)]/25 focus:bg-[var(--text)]/[0.06]";
  const onCellKeyDown = (rowIndex: number, col: number) => (event: ReactKeyboardEvent<HTMLInputElement>) => {
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) onRedo();
      else onUndo();
      return;
    }
    if (event.key === "Enter" && !(event.nativeEvent as KeyboardEvent).isComposing) {
      event.preventDefault();
      if (rowIndex < body.length) {
        focusCell(rowIndex + 1, col);
      } else {
        serialize(header, [...body, header.map(() => "")]);
        focusCell(rowIndex + 1, col);
      }
    }
  };
  const renderCell = (rowIndex: number, col: number, value: string, isHeader: boolean) => (
    <td
      key={col}
      className={`group/cell relative border-t border-[var(--text)]/[0.07] p-0 ${isHeader ? "border-t-0 bg-[var(--text)]/[0.07]" : ""}`}
    >
      <input
        ref={(el) => registerCell(`${block.id}:${rowIndex}:${col}`, el)}
        value={value}
        aria-label={isHeader ? `표 머리 ${col + 1}열` : `표 ${rowIndex}행 ${col + 1}열`}
        placeholder={isHeader ? "항목" : ""}
        onChange={(event) => setCell(rowIndex, col, event.target.value)}
        onFocus={() => onFocusCell(rowIndex, col)}
        onKeyDown={onCellKeyDown(rowIndex, col)}
        className={`${cellClass} ${isHeader ? "font-semibold" : ""} ${
          aligns[col] === "center" ? "text-center" : aligns[col] === "right" ? "text-right" : ""
        }`}
      />
      {isHeader && cols > 1 && (
        <button
          type="button"
          aria-label={`${col + 1}열 삭제`}
          title="열 삭제"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() =>
            serialize(
              header.filter((_, i) => i !== col),
              body.map((cells) => cells.filter((_, i) => i !== col)),
            )
          }
          className="absolute right-1 top-1 flex h-5 min-h-0 w-5 min-w-0 items-center justify-center rounded p-0 text-[13px] text-[var(--text)]/50 opacity-0 hover:bg-[var(--text)]/10 hover:text-[var(--text)] focus:opacity-100 group-hover/cell:opacity-100 [@media(hover:none)]:opacity-50"
        >
          ×
        </button>
      )}
    </td>
  );

  return (
    <div>
      <div className="overflow-x-auto rounded-lg border border-[var(--text)]/12">
        <table className="w-full border-collapse">
          <thead>
            <tr>{header.map((cell, col) => renderCell(0, col, cell, true))}</tr>
          </thead>
          <tbody>
            {body.map((cells, rowIndex) => (
              <tr key={rowIndex} className="group/row">
                {header.map((_, col) => renderCell(rowIndex + 1, col, cells[col] ?? "", false))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-1.5 flex gap-1.5">
        <button
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            serialize(header, [...body, header.map(() => "")]);
            focusCell(body.length + 1, 0);
          }}
          className="rounded-md px-2 py-1 text-[12.5px] font-medium text-[var(--text)]/55 hover:bg-[var(--text)]/10 hover:text-[var(--text)]"
        >
          + 행 추가
        </button>
        <button
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            serialize([...header, ""], body.map((cells) => [...cells, ""]));
            focusCell(0, cols);
          }}
          className="rounded-md px-2 py-1 text-[12.5px] font-medium text-[var(--text)]/55 hover:bg-[var(--text)]/10 hover:text-[var(--text)]"
        >
          + 열 추가
        </button>
        {body.length > 1 && (
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => serialize(header, body.slice(0, -1))}
            className="rounded-md px-2 py-1 text-[12.5px] font-medium text-[var(--text)]/55 hover:bg-[var(--text)]/10 hover:text-[var(--text)]"
          >
            마지막 행 삭제
          </button>
        )}
      </div>
    </div>
  );
}

interface HistoryEntry {
  blocks: Block[];
  activeId: string | null;
  cursor: number;
}

interface SelectionToolbar {
  blockId: string;
  start: number;
  end: number;
  left: number;
  top: number;
}

/**
 * 글쓰기: 보드와 분리된 마크다운 문서. 블록 단위로 편집한다.
 * 편집 중에도 접두사(#, -, >)는 숨기고 렌더링된 모습 그대로 적는다.
 * 보드에 넣은 이미지는 여기에 나타나지 않는다.
 */
export function DocEditor({
  projectId,
  title,
  note,
}: {
  projectId: number;
  title: string;
  note: string;
}) {
  const queryClient = useQueryClient();
  const docQuery = useQuery({
    queryKey: ["project-doc", projectId],
    queryFn: () => api.getProjectDoc({ projectId }),
  });
  const [blocks, setBlocks] = useState<Block[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashDismissed, setSlashDismissed] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; before: boolean } | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [codeCopiedId, setCodeCopiedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [blockRange, setBlockRange] = useState<{ anchor: string; focus: string } | null>(null);
  const [toolbar, setToolbar] = useState<SelectionToolbar | null>(null);
  const [linkDraft, setLinkDraft] = useState<string | null>(null);
  // 제목도 눌러서 그 자리에서 고친다 (카드 제목과 같은 방식).
  const [titleEditing, setTitleEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(title);
  const [shownTitle, setShownTitle] = useState(title);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const titleCancelling = useRef(false);

  useEffect(() => {
    if (!titleEditing) setShownTitle(title);
  }, [title, titleEditing]);

  useEffect(() => {
    if (titleEditing) {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    }
  }, [titleEditing]);

  const commitTitle = () => {
    if (titleCancelling.current) {
      titleCancelling.current = false;
      setTitleEditing(false);
      setTitleDraft(shownTitle);
      return;
    }
    const next = titleDraft.trim();
    setTitleEditing(false);
    if (!next) {
      setTitleDraft(shownTitle);
      setNotice("제목은 비울 수 없습니다.");
      return;
    }
    if (next === shownTitle) return;
    const prev = shownTitle;
    setShownTitle(next);
    setTitleDraft(next);
    void api
      .renameProject({ id: projectId, title: next })
      .then(() => queryClient.invalidateQueries({ queryKey: ["state"] }))
      .catch(() => {
        setShownTitle(prev);
        setTitleDraft(prev);
        setNotice("제목을 저장하지 못했습니다.");
      });
  };

  const blocksRef = useRef<Block[] | null>(null);
  const activeIdRef = useRef<string | null>(null);
  const textareaRefs = useRef(new Map<string, HTMLTextAreaElement>());
  const cellRefs = useRef(new Map<string, HTMLInputElement>());
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pendingFocus = useRef<{ id: string; start: number; end?: number } | null>(null);
  const pendingCellFocus = useRef<{ id: string; row: number; col: number } | null>(null);
  const selectionRef = useRef<{ id: string; start: number; end: number } | null>(null);
  const linkRangeRef = useRef<{ id: string; start: number; end: number; text: string } | null>(null);
  const saveTimer = useRef<number | null>(null);
  const savedMarkdownRef = useRef<string | null>(null);
  const latestMarkdownRef = useRef("");
  const savingRef = useRef(false);
  const undoRef = useRef<HistoryEntry[]>([]);
  const redoRef = useRef<HistoryEntry[]>([]);
  const coalesceRef = useRef<{ key: string; at: number } | null>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // 처음 열 때만 서버 문서로 채운다. 이후 편집은 이 화면이 주인이다.
  useEffect(() => {
    if (!docQuery.data || blocksRef.current !== null) return;
    const parsed = parseMarkdown(docQuery.data.markdown).map((text) => newBlock(text));
    const initial = parsed.length ? parsed : [newBlock("")];
    blocksRef.current = initial;
    savedMarkdownRef.current = docQuery.data.markdown;
    latestMarkdownRef.current = serializeBlocks(initial.map((b) => b.text));
    setBlocks(initial);
  }, [docQuery.data]);

  const saveNow = useCallback(async () => {
    if (savingRef.current) return;
    const markdown = latestMarkdownRef.current;
    if (markdown === savedMarkdownRef.current) {
      setSaveState((prev) => (prev === "saving" ? "saved" : prev));
      return;
    }
    savingRef.current = true;
    setSaveState("saving");
    try {
      const result = await api.updateProjectDoc({ projectId, markdown });
      savedMarkdownRef.current = markdown;
      queryClient.setQueryData(["project-doc", projectId], {
        markdown,
        updatedAt: result.updatedAt,
      });
      setSaveState("saved");
    } catch {
      setSaveState("error");
    } finally {
      savingRef.current = false;
      if (latestMarkdownRef.current !== savedMarkdownRef.current) void saveNow();
    }
  }, [projectId, queryClient]);

  const scheduleSave = useCallback(() => {
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => void saveNow(), 700);
  }, [saveNow]);

  // 캔버스로 넘어가거나 보드를 닫을 때 남은 편집을 흘리지 않는다.
  useEffect(
    () => () => {
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
      const markdown = latestMarkdownRef.current;
      if (savedMarkdownRef.current !== null && markdown !== savedMarkdownRef.current) {
        void api.updateProjectDoc({ projectId, markdown }).catch(() => undefined);
      }
    },
    [projectId],
  );

  const snapshot = useCallback((): HistoryEntry | null => {
    if (!blocksRef.current) return null;
    return {
      blocks: blocksRef.current,
      activeId: activeIdRef.current,
      cursor: selectionRef.current?.start ?? 0,
    };
  }, []);

  const updateBlocks = useCallback(
    (next: Block[], opts?: { coalesceKey?: string; history?: boolean }) => {
      if (opts?.history !== false) {
        const current = snapshot();
        if (current) {
          const now = Date.now();
          const coalesce = coalesceRef.current;
          const merging =
            opts?.coalesceKey && coalesce && coalesce.key === opts.coalesceKey && now - coalesce.at < 1200;
          if (!merging) {
            undoRef.current.push(current);
            if (undoRef.current.length > 100) undoRef.current.shift();
          }
          redoRef.current = [];
          coalesceRef.current = opts?.coalesceKey ? { key: opts.coalesceKey, at: now } : null;
        }
      }
      blocksRef.current = next;
      setBlocks(next);
      latestMarkdownRef.current = serializeBlocks(next.map((b) => b.text));
      scheduleSave();
    },
    [scheduleSave, snapshot],
  );

  const setActive = useCallback((id: string | null) => {
    activeIdRef.current = id;
    setActiveId(id);
  }, []);

  const focusBlock = useCallback(
    (id: string, start: number, end?: number) => {
      const target = blocksRef.current?.find((b) => b.id === id);
      setBlockRange(null);
      if (target && detectBlock(target.text).kind === "table") {
        pendingCellFocus.current = { id, row: 0, col: 0 };
        pendingFocus.current = null;
      } else {
        pendingFocus.current = { id, start, end };
        pendingCellFocus.current = null;
      }
      setActive(id);
    },
    [setActive],
  );

  const focusCell = useCallback(
    (id: string, row: number, col: number) => {
      pendingCellFocus.current = { id, row, col };
      pendingFocus.current = null;
      setBlockRange(null);
      setActive(id);
    },
    [setActive],
  );

  useEffect(() => {
    const cell = pendingCellFocus.current;
    if (cell && cell.id === activeId) {
      const el = cellRefs.current.get(`${cell.id}:${cell.row}:${cell.col}`);
      if (el) {
        pendingCellFocus.current = null;
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
        return;
      }
    }
    const pending = pendingFocus.current;
    if (!pending || pending.id !== activeId) return;
    const el = textareaRefs.current.get(pending.id);
    if (!el) return;
    pendingFocus.current = null;
    el.focus();
    const start = Math.min(pending.start, el.value.length);
    const end = Math.min(pending.end ?? pending.start, el.value.length);
    el.setSelectionRange(start, end);
    selectionRef.current = { id: pending.id, start, end };
  }, [activeId, blocks]);

  const registerRef = useCallback((id: string, el: HTMLTextAreaElement | null) => {
    if (el) textareaRefs.current.set(id, el);
    else textareaRefs.current.delete(id);
  }, []);
  const registerCell = useCallback((key: string, el: HTMLInputElement | null) => {
    if (el) cellRefs.current.set(key, el);
    else cellRefs.current.delete(key);
  }, []);

  const activeBlock = blocks?.find((b) => b.id === activeId) ?? null;
  const activeContent = activeBlock ? contentOf(activeBlock.text) : "";
  const slashQuery =
    activeBlock &&
    !["code", "table", "divider"].includes(detectBlock(activeBlock.text).kind) &&
    /^\/[^\s/]*$/.test(activeContent) &&
    slashDismissed !== activeContent
      ? activeContent.slice(1).toLowerCase()
      : null;
  const slashItems = useMemo(() => {
    if (slashQuery === null) return [];
    return SLASH_ITEMS.filter(
      (item) =>
        !slashQuery ||
        item.label.toLowerCase().includes(slashQuery) ||
        item.keywords.toLowerCase().includes(slashQuery),
    );
  }, [slashQuery]);
  useEffect(() => {
    setSlashIndex(0);
  }, [slashQuery]);

  const displayNumbers = useMemo(() => {
    const map = new Map<string, number>();
    let counter = 0;
    let lastIndent = -1;
    for (const block of blocks ?? []) {
      const info = detectBlock(block.text);
      if (info.kind === "numbered") {
        counter = info.indent === lastIndent ? counter + 1 : 1;
        lastIndent = info.indent;
        map.set(block.id, counter);
      } else {
        counter = 0;
        lastIndent = -1;
      }
    }
    return map;
  }, [blocks]);

  const selectedIds = useMemo(() => {
    if (!blockRange || !blocks) return new Set<string>();
    const anchor = blocks.findIndex((b) => b.id === blockRange.anchor);
    const focus = blocks.findIndex((b) => b.id === blockRange.focus);
    if (anchor < 0 || focus < 0) return new Set<string>();
    const [from, to] = anchor <= focus ? [anchor, focus] : [focus, anchor];
    return new Set(blocks.slice(from, to + 1).map((b) => b.id));
  }, [blockRange, blocks]);

  if (!blocks) {
    return (
      <div className="mx-auto w-full max-w-[760px] px-4 pt-6 sm:px-8">
        <div className="ml-9 sm:ml-11">
          <h1 className="break-words text-[34px] font-bold leading-[1.2] sm:text-[40px]">{title}</h1>
          {docQuery.isError ? (
            <div className="py-10 text-center">
              <p className="text-sm text-[var(--text)]/60">문서를 불러오지 못했습니다.</p>
              <button
                type="button"
                onClick={() => void docQuery.refetch()}
                className="glass-main mt-3 rounded-lg px-4 py-2 text-sm font-semibold"
              >
                다시 시도
              </button>
            </div>
          ) : (
            <p className="flex items-center gap-2 py-10 text-sm text-[var(--text)]/50">
              <Loader2 size={16} aria-hidden className="animate-spin" /> 문서 불러오는 중
            </p>
          )}
        </div>
      </div>
    );
  }

  const indexOf = (id: string) => blocks.findIndex((b) => b.id === id);

  const setBlockText = (id: string, text: string, coalesceKey?: string) => {
    updateBlocks(
      blocks.map((b) => (b.id === id ? { ...b, text } : b)),
      coalesceKey ? { coalesceKey } : undefined,
    );
  };

  const insertAfter = (id: string, text: string, cursor?: number) => {
    const index = indexOf(id);
    const block = newBlock(text);
    const next = [...blocks];
    next.splice(index + 1, 0, block);
    updateBlocks(next);
    focusBlock(block.id, cursor ?? contentOf(text).length);
    return block;
  };

  const appendBlock = (text: string, cursor?: number) => {
    const last = blocks[blocks.length - 1];
    if (last && last.text === "" && text !== "") {
      setBlockText(last.id, text);
      focusBlock(last.id, cursor ?? contentOf(text).length);
      return;
    }
    const block = newBlock(text);
    updateBlocks([...blocks, block]);
    focusBlock(block.id, cursor ?? contentOf(text).length);
  };

  const deleteBlocks = (ids: Set<string>) => {
    setMenuId(null);
    const firstIndex = blocks.findIndex((b) => ids.has(b.id));
    const next = blocks.filter((b) => !ids.has(b.id));
    if (!next.length) {
      const fresh = newBlock("");
      updateBlocks([fresh]);
      focusBlock(fresh.id, 0);
      return;
    }
    updateBlocks(next);
    const target = next[Math.min(firstIndex, next.length - 1)] ?? next[0];
    if (target) {
      setActive(null);
      setBlockRange({ anchor: target.id, focus: target.id });
      containerRef.current?.focus();
    }
  };

  const duplicateBlocks = (ids: Set<string>) => {
    const copies: Block[] = [];
    const next: Block[] = [];
    for (const block of blocks) {
      next.push(block);
      if (ids.has(block.id)) {
        const copy = newBlock(block.text);
        copies.push(copy);
        next.push(copy);
      }
    }
    if (!copies.length) return;
    updateBlocks(next);
    setMenuId(null);
    const first = copies[0];
    const last = copies[copies.length - 1];
    if (first && last) {
      setActive(null);
      setBlockRange({ anchor: first.id, focus: last.id });
      containerRef.current?.focus();
    }
  };

  const moveBlock = (id: string, dir: -1 | 1) => {
    const index = indexOf(id);
    const target = index + dir;
    if (index < 0 || target < 0 || target >= blocks.length) return;
    const next = [...blocks];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(target, 0, moved);
    updateBlocks(next);
    setMenuId(null);
  };

  const applyHistory = (entry: HistoryEntry, opposite: HistoryEntry[]) => {
    const current = snapshot();
    if (current) opposite.push(current);
    coalesceRef.current = null;
    setMenuId(null);
    setToolbar(null);
    setLinkDraft(null);
    setBlockRange(null);
    updateBlocks(entry.blocks, { history: false });
    const target =
      entry.blocks.find((b) => b.id === entry.activeId) ?? entry.blocks[0];
    if (target) focusBlock(target.id, entry.cursor);
  };
  const undo = () => {
    const entry = undoRef.current.pop();
    if (entry) applyHistory(entry, redoRef.current);
  };
  const redo = () => {
    const entry = redoRef.current.pop();
    if (entry) applyHistory(entry, undoRef.current);
  };

  const selectSlashItem = (item: SlashItem) => {
    if (!activeBlock) return;
    setSlashDismissed(null);
    const id = activeBlock.id;
    switch (item.action.type) {
      case "divider": {
        const fresh = newBlock("");
        const next = blocks.map((b) => (b.id === id ? { ...b, text: "---" } : b));
        next.splice(indexOf(id) + 1, 0, fresh);
        updateBlocks(next);
        focusBlock(fresh.id, 0);
        return;
      }
      case "code":
        setBlockText(id, "```\n\n```");
        focusBlock(id, 0);
        return;
      case "table":
        setBlockText(id, "| 항목 | 내용 |\n| --- | --- |\n|  |  |");
        focusCell(id, 0, 0);
        return;
      case "date": {
        const label = todayLabel();
        setBlockText(id, label);
        focusBlock(id, label.length);
        return;
      }
      case "prefix":
        setBlockText(id, item.action.prefix);
        focusBlock(id, 0);
        return;
      default:
        setBlockText(id, "");
        focusBlock(id, 0);
    }
  };

  const applyKind = (block: Block, key: string) => {
    const info = detectBlock(block.text);
    const content = contentOf(block.text);
    const currentKey =
      info.kind === "heading"
        ? `h${Math.min(info.level, 3)}`
        : info.kind === "empty" || info.kind === "paragraph"
          ? "text"
          : info.kind;
    const nextText = currentKey === key ? content : kindPrefix(key, info) + content;
    setBlockText(block.id, nextText);
    setMenuId(null);
    const cursor =
      selectionRef.current?.id === block.id ? selectionRef.current.start : content.length;
    focusBlock(block.id, cursor);
  };

  /** 선택한 글자를 마크다운 기호로 감싼다 (굵게·기울임·취소선·코드·형광·밑줄). */
  const wrapRange = (
    block: Block,
    start: number,
    end: number,
    before: string,
    after: string,
    placeholder: string,
  ) => {
    const content = contentOf(block.text);
    const selected = content.slice(start, end) || placeholder;
    const nextContent =
      content.slice(0, start) + before + selected + after + content.slice(end);
    setBlockText(block.id, withContent(block.text, nextContent));
    setToolbar(null);
    const innerStart = start + before.length;
    focusBlock(block.id, innerStart, innerStart + selected.length);
  };


  const openLinkEditor = (block: Block, start: number, end: number, left: number, top: number) => {
    const content = contentOf(block.text);
    linkRangeRef.current = {
      id: block.id,
      start,
      end,
      text: content.slice(start, end) || "링크",
    };
    setToolbar({ blockId: block.id, start, end, left, top });
    setLinkDraft("");
  };

  const applyLink = () => {
    const range = linkRangeRef.current;
    const url = (linkDraft ?? "").trim();
    setLinkDraft(null);
    setToolbar(null);
    if (!range) return;
    const block = blocks.find((b) => b.id === range.id);
    if (!block) return;
    if (!url) {
      focusBlock(block.id, range.start, range.end);
      return;
    }
    const href = /^(https?:\/\/|mailto:)/i.test(url) ? url : `https://${url}`;
    const content = contentOf(block.text);
    const inserted = `[${range.text}](${href})`;
    const nextContent = content.slice(0, range.start) + inserted + content.slice(range.end);
    setBlockText(block.id, withContent(block.text, nextContent));
    focusBlock(block.id, range.start + inserted.length);
  };

  const handleContentChange = (
    block: Block,
    content: string,
    el: HTMLTextAreaElement,
    composing: boolean,
  ) => {
    setSlashDismissed(null);
    const info = detectBlock(block.text);
    if ((info.kind === "paragraph" || info.kind === "empty") && !composing) {
      const converted = autoformat(content, el.selectionStart ?? content.length);
      if (converted) {
        if (converted.thenNewBlock) {
          const fresh = newBlock("");
          const next = blocks.map((b) => (b.id === block.id ? { ...b, text: converted.text } : b));
          next.splice(indexOf(block.id) + 1, 0, fresh);
          updateBlocks(next);
          focusBlock(fresh.id, 0);
        } else {
          setBlockText(block.id, converted.text);
          focusBlock(block.id, converted.cursor);
        }
        return;
      }
    }
    setBlockText(block.id, withContent(block.text, content), block.id);
  };

  const onBlockSelect = (block: Block) => (el: HTMLTextAreaElement) => {
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    selectionRef.current = { id: block.id, start, end };
    if (linkDraft !== null) return;
    if (start === end || slashQuery !== null) {
      setToolbar(null);
      return;
    }
    const caret = caretCoords(el, start);
    const parentWidth = el.offsetParent?.clientWidth ?? 600;
    const left = Math.max(110, Math.min(parentWidth - 110, el.offsetLeft + caret.left));
    setToolbar({
      blockId: block.id,
      start,
      end,
      left,
      top: el.offsetTop + caret.top,
    });
  };

  const onBlockKeyDown = (block: Block) => (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    const el = event.currentTarget;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    const content = contentOf(block.text);
    const mod = event.metaKey || event.ctrlKey;
    const composing = (event.nativeEvent as KeyboardEvent).isComposing;
    const info = detectBlock(block.text);
    const index = indexOf(block.id);

    if (slashQuery !== null && slashItems.length > 0) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        const len = slashItems.length;
        setSlashIndex((prev) => {
          if (event.key === "ArrowRight") return (prev + 1) % len;
          if (event.key === "ArrowLeft") return (prev - 1 + len) % len;
          if (event.key === "ArrowDown") return prev + 2 < len ? prev + 2 : prev % 2;
          if (prev - 2 >= 0) return prev - 2;
          const bottom = (len - 1 - prev) % 2 === 0 ? len - 1 : len - 2;
          return Math.max(0, bottom);
        });
        return;
      }
      if ((event.key === "Enter" || event.key === "Tab") && !composing) {
        event.preventDefault();
        const item = slashItems[Math.min(slashIndex, slashItems.length - 1)];
        if (item) selectSlashItem(item);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setSlashDismissed(content);
        return;
      }
    }

    if (mod && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && event.key.toLowerCase() === "y") {
      event.preventDefault();
      redo();
      return;
    }
    if (mod && event.key.toLowerCase() === "b") {
      event.preventDefault();
      wrapRange(block, start, end, "**", "**", "굵게");
      return;
    }
    if (mod && event.key.toLowerCase() === "i") {
      event.preventDefault();
      wrapRange(block, start, end, "*", "*", "기울임");
      return;
    }
    if (mod && event.key.toLowerCase() === "u") {
      event.preventDefault();
      wrapRange(block, start, end, "<u>", "</u>", "밑줄");
      return;
    }
    if (mod && event.key.toLowerCase() === "e") {
      event.preventDefault();
      wrapRange(block, start, end, "`", "`", "코드");
      return;
    }
    if (mod && event.shiftKey && event.key.toLowerCase() === "s") {
      event.preventDefault();
      wrapRange(block, start, end, "~~", "~~", "취소선");
      return;
    }
    if (mod && event.shiftKey && event.key.toLowerCase() === "h") {
      event.preventDefault();
      wrapRange(block, start, end, "==", "==", "형광");
      return;
    }
    if (mod && event.key.toLowerCase() === "k") {
      event.preventDefault();
      const caret = caretCoords(el, start);
      openLinkEditor(block, start, end, el.offsetLeft + caret.left, el.offsetTop + caret.top);
      return;
    }
    if (mod && event.key.toLowerCase() === "d") {
      event.preventDefault();
      duplicateBlocks(new Set([block.id]));
      return;
    }
    if (mod && event.key.toLowerCase() === "a" && start === 0 && end === content.length && blocks.length > 1) {
      event.preventDefault();
      const first = blocks[0];
      const last = blocks[blocks.length - 1];
      if (first && last) {
        setActive(null);
        setToolbar(null);
        setBlockRange({ anchor: first.id, focus: last.id });
        el.blur();
        containerRef.current?.focus();
      }
      return;
    }
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      moveBlock(block.id, event.key === "ArrowUp" ? -1 : 1);
      focusBlock(block.id, start, end);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setActive(null);
      setToolbar(null);
      setBlockRange({ anchor: block.id, focus: block.id });
      el.blur();
      containerRef.current?.focus();
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      if (info.kind === "bullet" || info.kind === "numbered" || info.kind === "todo") {
        const indent = event.shiftKey
          ? Math.max(0, info.indent - 1)
          : Math.min(4, info.indent + 1);
        if (indent !== info.indent) {
          const prefix = prefixOf(block.text).replace(/^\s*/, "  ".repeat(indent));
          setBlockText(block.id, prefix + content);
          focusBlock(block.id, start, end);
        }
      } else if (info.kind === "code") {
        const nextContent = `${content.slice(0, start)}  ${content.slice(end)}`;
        setBlockText(block.id, withContent(block.text, nextContent), block.id);
        focusBlock(block.id, start + 2);
      }
      return;
    }
    if (event.key === "Enter" && !composing) {
      if (info.kind === "code") {
        if (mod) {
          event.preventDefault();
          insertAfter(block.id, "");
        }
        return;
      }
      if (event.shiftKey) return;
      event.preventDefault();
      if (info.kind === "divider") {
        insertAfter(block.id, "");
        return;
      }
      const prefix = continuationPrefix(block.text);
      if (prefix && content.trim() === "") {
        // 빈 목록·인용에서 Enter를 누르면 일반 문단으로 빠져나온다.
        if (info.indent > 0) {
          const outdented = prefixOf(block.text).replace(/^\s*/, "  ".repeat(info.indent - 1));
          setBlockText(block.id, outdented);
        } else {
          setBlockText(block.id, "");
        }
        focusBlock(block.id, 0);
        return;
      }
      const before = content.slice(0, start);
      const after = content.slice(end);
      const fresh = newBlock(prefix + after);
      const next = blocks.map((b) =>
        b.id === block.id ? { ...b, text: withContent(block.text, before) } : b,
      );
      next.splice(index + 1, 0, fresh);
      updateBlocks(next);
      focusBlock(fresh.id, 0);
      return;
    }
    if (event.key === "Backspace" && start === 0 && end === 0 && !composing) {
      if (prefixOf(block.text)) {
        event.preventDefault();
        setBlockText(block.id, content);
        focusBlock(block.id, 0);
        return;
      }
      if (index === 0) return;
      const prev = blocks[index - 1];
      if (!prev) return;
      const prevKind = detectBlock(prev.text).kind;
      event.preventDefault();
      if (prevKind === "divider") {
        updateBlocks(blocks.filter((b) => b.id !== prev.id));
        focusBlock(block.id, 0);
        return;
      }
      if (prevKind === "code" || prevKind === "table") {
        if (content === "") {
          updateBlocks(blocks.filter((b) => b.id !== block.id));
        }
        if (prevKind === "table") {
          const rows = prev.text.split("\n").filter((line) => line.trim().startsWith("|"));
          focusCell(prev.id, Math.max(0, rows.length - 2), 0);
        } else {
          focusBlock(prev.id, contentOf(prev.text).length);
        }
        return;
      }
      const prevContent = contentOf(prev.text);
      const next = blocks
        .filter((b) => b.id !== block.id)
        .map((b) => (b.id === prev.id ? { ...b, text: withContent(prev.text, prevContent + content) } : b));
      updateBlocks(next);
      focusBlock(prev.id, prevContent.length);
      return;
    }
    if (event.key === "Delete" && start === content.length && end === content.length && !composing) {
      const nextBlock = blocks[index + 1];
      if (!nextBlock) return;
      const nextKind = detectBlock(nextBlock.text).kind;
      if (nextKind === "divider" || nextKind === "code" || nextKind === "table") return;
      event.preventDefault();
      const merged = content + contentOf(nextBlock.text);
      const next = blocks
        .filter((b) => b.id !== nextBlock.id)
        .map((b) => (b.id === block.id ? { ...b, text: withContent(block.text, merged) } : b));
      updateBlocks(next);
      focusBlock(block.id, content.length);
      return;
    }
    if (event.key === "ArrowUp" && !mod && !content.slice(0, start).includes("\n") && index > 0) {
      event.preventDefault();
      const prev = blocks[index - 1];
      if (prev) focusBlock(prev.id, contentOf(prev.text).length);
      return;
    }
    if (
      event.key === "ArrowDown" &&
      !mod &&
      !content.slice(end).includes("\n") &&
      index < blocks.length - 1
    ) {
      event.preventDefault();
      const nextBlock = blocks[index + 1];
      if (nextBlock) focusBlock(nextBlock.id, 0);
      return;
    }
    if (event.key === "ArrowLeft" && start === 0 && end === 0 && !mod && !event.shiftKey && index > 0) {
      event.preventDefault();
      const prev = blocks[index - 1];
      if (prev) focusBlock(prev.id, contentOf(prev.text).length);
      return;
    }
    if (
      event.key === "ArrowRight" &&
      start === content.length &&
      end === content.length &&
      !mod &&
      !event.shiftKey &&
      index < blocks.length - 1
    ) {
      event.preventDefault();
      const nextBlock = blocks[index + 1];
      if (nextBlock) focusBlock(nextBlock.id, 0);
    }
  };

  /** 블록 선택 상태(Esc)에서의 키보드 조작. */
  const onContainerKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!blockRange) return;
    const target = event.target as HTMLElement;
    if (target.tagName === "TEXTAREA" || target.tagName === "INPUT") return;
    const mod = event.metaKey || event.ctrlKey;
    const focusIndex = indexOf(blockRange.focus);
    if (mod && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && event.key.toLowerCase() === "d") {
      event.preventDefault();
      duplicateBlocks(selectedIds);
      return;
    }
    if (mod && event.key.toLowerCase() === "a") {
      event.preventDefault();
      const first = blocks[0];
      const last = blocks[blocks.length - 1];
      if (first && last) setBlockRange({ anchor: first.id, focus: last.id });
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setBlockRange(null);
      return;
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const dir = event.key === "ArrowUp" ? -1 : 1;
      const nextIndex = Math.max(0, Math.min(blocks.length - 1, focusIndex + dir));
      const nextBlock = blocks[nextIndex];
      if (!nextBlock) return;
      if (event.shiftKey) {
        setBlockRange({ anchor: blockRange.anchor, focus: nextBlock.id });
      } else {
        setBlockRange({ anchor: nextBlock.id, focus: nextBlock.id });
      }
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const block = blocks[focusIndex];
      if (!block) return;
      if (detectBlock(block.text).kind === "divider") insertAfter(block.id, "");
      else focusBlock(block.id, contentOf(block.text).length);
      return;
    }
    if (event.key === "Backspace" || event.key === "Delete") {
      event.preventDefault();
      deleteBlocks(selectedIds);
    }
  };

  const onBlockPaste = (block: Block) => (event: ReactClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData.files);
    if (files.some((file) => file.type.startsWith("image/"))) {
      event.preventDefault();
      setNotice("이미지는 캔버스에 넣어주세요. 글쓰기에는 글만 보입니다.");
      return;
    }
    const text = event.clipboardData.getData("text/plain");
    const el = event.currentTarget;
    const start = el.selectionStart ?? contentOf(block.text).length;
    const end = el.selectionEnd ?? start;
    // 글자를 선택한 채 주소를 붙여넣으면 링크로 만든다.
    if (/^https?:\/\/\S+$/.test(text.trim()) && end > start) {
      event.preventDefault();
      const content = contentOf(block.text);
      const inserted = `[${content.slice(start, end)}](${text.trim()})`;
      setBlockText(
        block.id,
        withContent(block.text, content.slice(0, start) + inserted + content.slice(end)),
      );
      focusBlock(block.id, start + inserted.length);
      return;
    }
    if (!text.includes("\n")) return;
    const pasted = parseMarkdown(text);
    if (pasted.length <= 1 && !text.includes("\n\n")) return;
    event.preventDefault();
    const content = contentOf(block.text);
    const before = content.slice(0, start);
    const after = content.slice(end);
    const pieces = pasted.length ? pasted : [""];
    const merged = pieces.map((piece, pieceIndex) => {
      const isFirst = pieceIndex === 0;
      const isLast = pieceIndex === pieces.length - 1;
      let result = piece;
      if (isFirst) {
        result =
          before === "" && !prefixOf(block.text)
            ? piece
            : withContent(block.text, before + contentOf(piece));
      }
      if (isLast && after) {
        result = withContent(result, contentOf(result) + after);
      }
      return result;
    });
    const fresh = merged.map((piece) => newBlock(piece));
    const next = [...blocks];
    next.splice(indexOf(block.id), 1, ...fresh);
    updateBlocks(next);
    const lastFresh = fresh[fresh.length - 1];
    if (lastFresh) {
      focusBlock(lastFresh.id, Math.max(0, contentOf(lastFresh.text).length - after.length));
    }
  };

  const onDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const files = Array.from(event.dataTransfer.files);
    if (files.some((file) => file.type.startsWith("image/"))) {
      setNotice("이미지는 캔버스에 넣어주세요. 글쓰기에는 글만 보입니다.");
      return;
    }
    const text = event.dataTransfer.getData("text/plain").trim();
    if (!text) return;
    const pasted = parseMarkdown(text).map((piece) => newBlock(piece));
    if (!pasted.length) return;
    const onlyEmpty = blocks.length === 1 && blocks[0]?.text === "";
    updateBlocks(onlyEmpty ? pasted : [...blocks, ...pasted]);
    const last = pasted[pasted.length - 1];
    if (last) focusBlock(last.id, contentOf(last.text).length);
  };

  const charCount = blocks.reduce((sum, b) => sum + contentOf(b.text).length, 0);
  const saveLabel =
    saveState === "saving"
      ? "저장 중"
      : saveState === "error"
        ? "저장 실패"
        : saveState === "saved"
          ? "저장됨"
          : "";

  const renderActiveBlock = (block: Block, info: BlockInfo) => {
    const textarea = (className = "") => (
      <BlockTextarea
        block={block}
        placeholder={placeholderFor(info, blocks.length === 1)}
        registerRef={registerRef}
        onChange={(content, el, composing) => handleContentChange(block, content, el, composing)}
        onKeyDown={onBlockKeyDown(block)}
        onPaste={onBlockPaste(block)}
        onSelect={onBlockSelect(block)}
        onFocus={() => setActive(block.id)}
        className={className}
      />
    );
    switch (info.kind) {
      case "table":
        return (
          <TableEditor
            block={block}
            registerCell={registerCell}
            onChangeText={(text) => setBlockText(block.id, text, block.id)}
            onFocusCell={() => setActive(block.id)}
            focusCell={(row, col) => focusCell(block.id, row, col)}
            onUndo={undo}
            onRedo={redo}
          />
        );
      case "code":
        return (
          <div className="overflow-hidden rounded-lg border border-[var(--text)]/10 bg-[var(--text)]/[0.06]">
            <div className="flex items-center gap-2 border-b border-[var(--text)]/[0.07] px-3.5 py-1">
              <input
                value={info.lang}
                aria-label="코드 언어"
                placeholder="언어"
                onChange={(event) => {
                  const lang = event.target.value.replace(/\s/g, "");
                  setBlockText(
                    block.id,
                    `\`\`\`${lang}\n${info.content}${info.content.endsWith("\n") ? "" : "\n"}\`\`\``,
                    block.id,
                  );
                }}
                className="w-24 bg-transparent font-mono text-[11.5px] uppercase tracking-wide text-[var(--text)]/70 shadow-none outline-none placeholder:text-[var(--text)]/35"
              />
              <span className="ml-auto text-[11.5px] text-[var(--text)]/35">⌘Enter로 나가기</span>
              <button
                type="button"
                aria-label="코드 복사"
                title="코드 복사"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  void navigator.clipboard
                    .writeText(info.content)
                    .then(() => {
                      setCodeCopiedId(block.id);
                      window.setTimeout(() => setCodeCopiedId(null), 1600);
                    })
                    .catch(() => undefined);
                }}
                className="flex min-h-0 items-center gap-1 rounded px-1.5 py-1 text-[11.5px] font-medium text-[var(--text)]/55 hover:bg-[var(--text)]/10 hover:text-[var(--text)]"
              >
                {codeCopiedId === block.id ? (
                  <Check size={12} aria-hidden />
                ) : (
                  <Copy size={12} aria-hidden />
                )}
                {codeCopiedId === block.id ? "복사됨" : "복사"}
              </button>
            </div>
            <div className="px-3.5 py-3">{textarea()}</div>
          </div>
        );
      case "callout": {
        const Icon =
          info.callout === "TIP" ? Lightbulb : info.callout === "NOTE" ? Info : AlertTriangle;
        const label =
          info.callout === "TIP" ? "팁" : info.callout === "NOTE" ? "메모" : "주의";
        return (
          <div className="flex gap-2.5 rounded-lg bg-[var(--text)]/[0.07] px-3.5 py-3">
            <Icon size={18} aria-hidden className="mt-0.5 shrink-0 text-[var(--text)]/75" />
            <div className="flex min-w-0 flex-1 items-baseline gap-2">
              <span className="shrink-0 text-[15.5px] font-semibold text-[var(--text)]">{label}</span>
              <div className="min-w-0 flex-1">{textarea("text-[15.5px] leading-[1.6]")}</div>
            </div>
          </div>
        );
      }
      case "quote":
        return <div className="border-l-[3px] border-[var(--text)]/40 pl-3.5">{textarea()}</div>;
      case "bullet":
        return (
          <div className="flex gap-2.5" style={{ marginLeft: info.indent * 22 }}>
            <span aria-hidden className="mt-[11px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text)]/70" />
            <div className="min-w-0 flex-1">{textarea()}</div>
          </div>
        );
      case "numbered":
        return (
          <div className="flex gap-2.5" style={{ marginLeft: info.indent * 22 }}>
            <span aria-hidden className="min-w-5 shrink-0 text-right text-[16px] font-medium leading-[1.6] text-[var(--text)]/60">
              {displayNumbers.get(block.id) ?? info.level}.
            </span>
            <div className="min-w-0 flex-1">{textarea()}</div>
          </div>
        );
      case "todo":
        return (
          <div className="flex items-start gap-2.5" style={{ marginLeft: info.indent * 22 }}>
            <button
              type="button"
              role="checkbox"
              aria-checked={info.checked}
              aria-label={info.checked ? "할 일 완료 취소" : "할 일 완료로 표시"}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                const nextText = info.checked
                  ? block.text.replace(/\[(x|X)\]/, "[ ]")
                  : block.text.replace(/\[ \]/, "[x]");
                setBlockText(block.id, nextText);
                const sel = selectionRef.current;
                focusBlock(block.id, sel?.id === block.id ? sel.start : contentOf(block.text).length);
              }}
              className={`mt-[3px] flex h-5 min-h-0 w-5 min-w-0 shrink-0 items-center justify-center rounded-[5px] border p-0 transition-colors ${
                info.checked
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                  : "border-[var(--text)]/45 bg-transparent text-transparent hover:border-[var(--text)]/80"
              }`}
            >
              <Check size={13} strokeWidth={3.5} aria-hidden />
            </button>
            <div className={`min-w-0 flex-1 ${info.checked ? "opacity-55" : ""}`}>{textarea()}</div>
          </div>
        );
      default:
        return textarea();
    }
  };

  const toolbarButton =
    "flex h-7 min-h-0 w-7 min-w-0 items-center justify-center rounded-md p-0 text-[var(--text)]/80 hover:bg-[var(--text)]/12 hover:text-[var(--text)]";

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      className="relative min-h-0 flex-1 overflow-y-auto outline-none"
      onDrop={onDrop}
      onDragOver={(event) => event.preventDefault()}
      onKeyDown={onContainerKeyDown}
    >
      <div className="mx-auto w-full max-w-[760px] px-4 pb-safe-offset-24 pt-3 sm:px-8">
        <div className="ml-9 sm:ml-11">
          <div className="flex items-center justify-end gap-2">
            <span
              aria-live="polite"
              className={`text-[12px] ${saveState === "error" ? "text-[var(--danger)]" : "text-[var(--text)]/40"}`}
            >
              {saveLabel}
              {saveLabel && " · "}
              {charCount}자
            </span>
            {saveState === "error" && (
              <button
                type="button"
                onClick={() => void saveNow()}
                className="rounded-md bg-[var(--text)]/10 px-2 py-1 text-[12px] font-medium text-[var(--text)]"
              >
                다시 저장
              </button>
            )}
          </div>
          {titleEditing ? (
            <input
              ref={titleInputRef}
              {...FIELDS.renameProject.title}
              aria-label="작품 제목"
              value={titleDraft}
              onChange={(event) => setTitleDraft(event.target.value)}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  titleInputRef.current?.blur();
                } else if (event.key === "Escape") {
                  titleCancelling.current = true;
                  titleInputRef.current?.blur();
                }
              }}
              onBlur={commitTitle}
              className="-mx-2 mt-0 min-h-0 w-[calc(100%+1rem)] rounded-lg bg-[var(--surface-solid)] px-2 py-1 text-[34px] font-bold leading-[1.2] shadow-[inset_0_0_0_2px_var(--accent-mark)] sm:text-[40px]"
            />
          ) : (
            <h1 className="mt-1 break-words text-[34px] font-bold leading-[1.2] sm:text-[40px]">
              <button
                type="button"
                aria-label={`${shownTitle} 이름 변경`}
                title="클릭해서 이름 변경"
                onClick={() => {
                  setTitleDraft(shownTitle);
                  setTitleEditing(true);
                }}
                className="-mx-2 -my-1 block min-h-0 w-[calc(100%+1rem)] cursor-text break-words rounded-lg px-2 py-1 text-left transition-colors hover:bg-[var(--text)]/[0.06]"
              >
                {shownTitle}
              </button>
            </h1>
          )}
          {note.trim() && (
            <section aria-label="작품 메모" className="mt-4 border-b border-[var(--text)]/10 pb-4">
              <p className="mb-1 text-xs font-medium text-[var(--text)]/45">작품 메모</p>
              <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-[var(--text)]/80">{note}</p>
            </section>
          )}
          {notice && (
            <p role="status" className="mt-3 rounded-lg bg-[var(--text)]/[0.07] px-3.5 py-2.5 text-[13.5px] text-[var(--text)]/85">
              {notice}
            </p>
          )}
        </div>

        <div className="mt-3">
          {blocks.map((block, index) => {
            const info = detectBlock(block.text);
            const isActive = block.id === activeId;
            const isSelected = selectedIds.has(block.id);
            const headingSpace =
              info.kind === "heading"
                ? info.level === 1
                  ? "pt-6"
                  : info.level === 2
                    ? "pt-5"
                    : "pt-4"
                : "";
            return (
              <div
                key={block.id}
                className={`group relative flex ${headingSpace} ${
                  dropTarget?.id === block.id
                    ? dropTarget.before
                      ? "shadow-[0_-2px_0_0_var(--accent-mark)]"
                      : "shadow-[0_2px_0_0_var(--accent-mark)]"
                    : ""
                } ${dragId === block.id ? "opacity-40" : ""}`}
                onDragOver={(event) => {
                  if (!dragId || dragId === block.id) return;
                  event.preventDefault();
                  const rect = event.currentTarget.getBoundingClientRect();
                  setDropTarget({ id: block.id, before: event.clientY < rect.top + rect.height / 2 });
                }}
                onDrop={(event) => {
                  if (!dragId || dragId === block.id) return;
                  event.preventDefault();
                  event.stopPropagation();
                  const draggedIds = selectedIds.has(dragId) ? selectedIds : new Set([dragId]);
                  const dragged = blocks.filter((b) => draggedIds.has(b.id));
                  const without = blocks.filter((b) => !draggedIds.has(b.id));
                  const targetIndex = without.findIndex((b) => b.id === block.id);
                  if (targetIndex < 0) return;
                  without.splice(dropTarget?.before ? targetIndex : targetIndex + 1, 0, ...dragged);
                  updateBlocks(without);
                  setDragId(null);
                  setDropTarget(null);
                }}
              >
                <div className="flex w-9 shrink-0 items-start justify-end gap-0.5 pr-1 pt-[3px] opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 sm:w-11 [@media(hover:none)]:opacity-45">
                  <button
                    type="button"
                    aria-label="아래에 블록 추가"
                    title="아래에 블록 추가"
                    onClick={() => insertAfter(block.id, "/", 1)}
                    className="flex h-7 min-h-0 w-4 min-w-0 shrink-0 items-center justify-center rounded p-0 text-[var(--text)]/55 hover:bg-[var(--text)]/10 hover:text-[var(--text)] sm:w-5"
                  >
                    <Plus size={15} aria-hidden />
                  </button>
                  <button
                    type="button"
                    aria-label="블록 메뉴"
                    title="끌어서 옮기기 · 눌러서 메뉴"
                    draggable
                    onDragStart={(event) => {
                      setDragId(block.id);
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", block.id);
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setDropTarget(null);
                    }}
                    onClick={() => setMenuId(menuId === block.id ? null : block.id)}
                    className="flex h-7 min-h-0 w-4 min-w-0 shrink-0 cursor-grab items-center justify-center rounded p-0 text-[var(--text)]/55 hover:bg-[var(--text)]/10 hover:text-[var(--text)] active:cursor-grabbing sm:w-5"
                  >
                    <GripVertical size={15} aria-hidden />
                  </button>
                </div>

                <div
                  className={`relative min-w-0 flex-1 rounded-md py-[3px] ${
                    isSelected ? "bg-[var(--text)]/[0.09]" : ""
                  }`}
                >
                  {isActive ? (
                    <div className="-mx-1.5 px-1.5">{renderActiveBlock(block, info)}</div>
                  ) : (
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label="블록 편집"
                      onClick={(event) => {
                        if (info.kind === "divider") {
                          setActive(null);
                          setBlockRange({ anchor: block.id, focus: block.id });
                          containerRef.current?.focus();
                          return;
                        }
                        if (info.kind === "table") {
                          const cell = (event.target as HTMLElement).closest("td, th");
                          const row = cell?.parentElement as HTMLTableRowElement | null;
                          if (cell && row) {
                            const isHeader = row.parentElement?.tagName === "THEAD";
                            focusCell(
                              block.id,
                              isHeader ? 0 : row.rowIndex,
                              (cell as HTMLTableCellElement).cellIndex,
                            );
                            return;
                          }
                          focusCell(block.id, 0, 0);
                          return;
                        }
                        focusBlock(block.id, contentOf(block.text).length);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          if (info.kind === "divider") {
                            setActive(null);
                            setBlockRange({ anchor: block.id, focus: block.id });
                            containerRef.current?.focus();
                          } else {
                            focusBlock(block.id, contentOf(block.text).length);
                          }
                        }
                      }}
                      className="-mx-1.5 cursor-text rounded-md px-1.5 hover:bg-[var(--text)]/[0.03]"
                    >
                      {info.kind === "empty" && blocks.length === 1 ? (
                        <p className="text-[16px] leading-[1.6] text-[var(--text)]/30">
                          여기에 바로 적기 — / 를 치면 넣을 것을 고를 수 있어요
                        </p>
                      ) : (
                        <MarkdownBlockView
                          text={block.text}
                          displayNumber={displayNumbers.get(block.id)}
                          onEditLink={() => focusBlock(block.id, contentOf(block.text).length)}
                          onToggleTodo={() => {
                            const nextText = info.checked
                              ? block.text.replace(/\[(x|X)\]/, "[ ]")
                              : block.text.replace(/\[ \]/, "[x]");
                            setBlockText(block.id, nextText);
                          }}
                        />
                      )}
                    </div>
                  )}

                  {isActive && toolbar && toolbar.blockId === block.id && (
                    <div
                      role="toolbar"
                      aria-label="글자 서식"
                      className="motion-pop absolute z-40 flex -translate-x-1/2 items-center gap-0.5 rounded-lg border border-[var(--text)]/12 bg-[var(--surface-solid)] p-1 shadow-[0_8px_28px_rgb(0_0_0/0.45)]"
                      style={{ left: toolbar.left, top: Math.max(-52, toolbar.top - 46) }}
                    >
                      {linkDraft !== null ? (
                        <>
                          <input
                            autoFocus
                            value={linkDraft}
                            aria-label="링크 주소"
                            placeholder="링크 주소 붙여넣기"
                            onChange={(event) => setLinkDraft(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                applyLink();
                              } else if (event.key === "Escape") {
                                event.preventDefault();
                                setLinkDraft(null);
                                setToolbar(null);
                                const range = linkRangeRef.current;
                                if (range) focusBlock(range.id, range.start, range.end);
                              }
                            }}
                            className="h-7 w-56 rounded-md bg-[var(--text)]/[0.08] px-2.5 text-[13.5px] text-[var(--text)] shadow-none outline-none placeholder:text-[var(--text)]/40"
                          />
                          <button
                            type="button"
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={applyLink}
                            className="h-7 min-h-0 rounded-md bg-[var(--accent)] px-2.5 text-[13px] font-semibold text-[var(--on-accent)]"
                          >
                            적용
                          </button>
                        </>
                      ) : (
                        <>
                          <button type="button" aria-label="굵게" title="굵게 (⌘B)" className={toolbarButton} onMouseDown={(e) => e.preventDefault()} onClick={() => wrapRange(block, toolbar.start, toolbar.end, "**", "**", "굵게")}>
                            <Bold size={15} aria-hidden />
                          </button>
                          <button type="button" aria-label="기울임" title="기울임 (⌘I)" className={toolbarButton} onMouseDown={(e) => e.preventDefault()} onClick={() => wrapRange(block, toolbar.start, toolbar.end, "*", "*", "기울임")}>
                            <Italic size={15} aria-hidden />
                          </button>
                          <button type="button" aria-label="밑줄" title="밑줄 (⌘U)" className={toolbarButton} onMouseDown={(e) => e.preventDefault()} onClick={() => wrapRange(block, toolbar.start, toolbar.end, "<u>", "</u>", "밑줄")}>
                            <Underline size={15} aria-hidden />
                          </button>
                          <button type="button" aria-label="취소선" title="취소선" className={toolbarButton} onMouseDown={(e) => e.preventDefault()} onClick={() => wrapRange(block, toolbar.start, toolbar.end, "~~", "~~", "취소선")}>
                            <Strikethrough size={15} aria-hidden />
                          </button>
                          <button type="button" aria-label="인라인 코드" title="인라인 코드 (⌘E)" className={toolbarButton} onMouseDown={(e) => e.preventDefault()} onClick={() => wrapRange(block, toolbar.start, toolbar.end, "`", "`", "코드")}>
                            <Code size={15} aria-hidden />
                          </button>
                          <button type="button" aria-label="형광펜" title="형광펜" className={toolbarButton} onMouseDown={(e) => e.preventDefault()} onClick={() => wrapRange(block, toolbar.start, toolbar.end, "==", "==", "형광")}>
                            <Highlighter size={15} aria-hidden />
                          </button>
                          <span aria-hidden className="mx-0.5 h-5 w-px bg-[var(--text)]/15" />
                          <button
                            type="button"
                            aria-label="링크"
                            title="링크 (⌘K)"
                            className={toolbarButton}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() =>
                              openLinkEditor(block, toolbar.start, toolbar.end, toolbar.left, toolbar.top)
                            }
                          >
                            <Link2 size={15} aria-hidden />
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  {isActive && slashQuery !== null && slashItems.length > 0 && (
                    /* 넣기 팔레트: 한 줄 목록 대신 두 칸으로 펼쳐 고른다.
                       고른 칸은 POIT 메인 단색(검정/흰색)으로 채운다. */
                    <div
                      role="listbox"
                      aria-label="넣을 것 고르기"
                      className="motion-pop absolute left-0 top-full z-30 mt-1.5 max-h-[70vh] w-[348px] max-w-[calc(100vw-4rem)] overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface-solid)] p-2 shadow-[0_12px_36px_rgb(0_0_0/0.28)]"
                    >
                      <div className="flex items-center justify-between px-2 pb-1 pt-1">
                        <p className="text-[13px] font-bold text-[var(--text)]">넣을 것 고르기</p>
                        <span className="rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-[11px] font-semibold text-[var(--dim)]">
                          /{slashQuery}
                        </span>
                      </div>
                      {["글 모양", "강조 · 정리"].map((group) => {
                        const items = slashItems
                          .map((item, itemIndex) => ({ item, itemIndex }))
                          .filter(({ item }) => item.group === group);
                        if (items.length === 0) return null;
                        return (
                          <div key={group}>
                            <p className="px-2 pb-1 pt-2 text-[11px] font-semibold text-[var(--text)]/40">
                              {group}
                            </p>
                            <div className="grid grid-cols-2 gap-1">
                              {items.map(({ item, itemIndex }) => {
                                const Icon = item.icon;
                                const selected = itemIndex === slashIndex;
                                return (
                                  <button
                                    key={item.key}
                                    type="button"
                                    role="option"
                                    aria-selected={selected}
                                    onMouseDown={(event) => event.preventDefault()}
                                    onClick={() => selectSlashItem(item)}
                                    onMouseEnter={() => setSlashIndex(itemIndex)}
                                    className={`flex min-h-[52px] items-center gap-2 rounded-xl px-2.5 py-2 text-left ${
                                      selected
                                        ? "bg-[var(--accent)] text-[var(--on-accent)]"
                                        : "text-[var(--text)] hover:bg-[var(--text)]/[0.06]"
                                    }`}
                                  >
                                    <Icon size={16} aria-hidden className="shrink-0 opacity-70" />
                                    <span className="min-w-0">
                                      <span className="block text-[13.5px] font-semibold leading-tight [word-break:keep-all]">
                                        {item.label}
                                      </span>
                                      <span className="mt-0.5 block text-[11px] leading-tight opacity-55 [word-break:keep-all]">
                                        {item.desc}
                                      </span>
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {menuId === block.id && (
                    <>
                      {/* 투명 배경막도 버튼이면 기본 회색이 비칠 수 있어 div로 둔다. */}
                      <div
                        aria-hidden="true"
                        className="fixed inset-0 z-20 cursor-default bg-transparent"
                        onClick={() => setMenuId(null)}
                      />
                      <div className="motion-pop absolute left-0 top-full z-30 mt-1 max-h-[70vh] w-56 overflow-y-auto rounded-xl border border-[var(--text)]/12 bg-[var(--surface-solid)] p-1.5 shadow-[0_12px_36px_rgb(0_0_0/0.5)]">
                        <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--text)]/40">
                          모양 바꾸기
                        </p>
                        {TURN_ITEMS.map((item) => {
                          const Icon = item.icon;
                          return (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() => applyKind(block, item.key)}
                              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[14px] text-[var(--text)] hover:bg-[var(--text)]/[0.09]"
                            >
                              <Icon size={15} aria-hidden className="text-[var(--text)]/60" />
                              {item.label}
                            </button>
                          );
                        })}
                        <div aria-hidden className="my-1.5 border-t border-[var(--text)]/[0.08]" />
                        <button
                          type="button"
                          onClick={() => duplicateBlocks(new Set([block.id]))}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[14px] text-[var(--text)] hover:bg-[var(--text)]/[0.09]"
                        >
                          <CopyPlus size={15} aria-hidden className="text-[var(--text)]/60" />
                          복제
                          <span className="ml-auto text-[11.5px] text-[var(--text)]/40">⌘D</span>
                        </button>
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => moveBlock(block.id, -1)}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[14px] text-[var(--text)] hover:bg-[var(--text)]/[0.09] disabled:opacity-35"
                        >
                          <GripVertical size={15} aria-hidden className="text-[var(--text)]/60" />
                          위로 옮기기
                          <span className="ml-auto text-[11.5px] text-[var(--text)]/40">⌥↑</span>
                        </button>
                        <button
                          type="button"
                          disabled={index === blocks.length - 1}
                          onClick={() => moveBlock(block.id, 1)}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[14px] text-[var(--text)] hover:bg-[var(--text)]/[0.09] disabled:opacity-35"
                        >
                          <GripVertical size={15} aria-hidden className="text-[var(--text)]/60" />
                          아래로 옮기기
                          <span className="ml-auto text-[11.5px] text-[var(--text)]/40">⌥↓</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteBlocks(new Set([block.id]))}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[14px] text-[var(--danger)] hover:bg-[var(--text)]/[0.09]"
                        >
                          <Trash2 size={15} aria-hidden />
                          삭제
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* 문서 아래 빈 곳을 누르면 끝에 이어 적는다. 버튼으로 만들면 일부
            브라우저가 기본 회색 배경을 그려 큰 박스로 보이므로 div로 둔다. */}
        <div
          aria-hidden="true"
          onClick={() => {
            const last = blocks[blocks.length - 1];
            if (last && last.text === "") focusBlock(last.id, 0);
            else appendBlock("");
          }}
          className="ml-9 min-h-36 w-[calc(100%-2.25rem)] cursor-text bg-transparent sm:ml-11 sm:w-[calc(100%-2.75rem)]"
        />
      </div>
    </div>
  );
}
