import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  BringToFront,
  Check,
  CircleHelp,
  Download,
  Eye,
  EyeOff,
  ExternalLink,
  FileText,
  Group,
  Hand,
  ImagePlus,
  Layers,
  LayoutGrid,
  Loader2,
  Lock,
  LockOpen,
  Maximize2,
  Minus,
  MousePointer2,
  MoveUpRight,
  Pencil,
  Pin,
  Plus,
  Redo2,
  SendToBack,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  Ungroup,
  X,
} from "lucide-react";
import type { ApiResponse } from "./api";
import { api } from "./api";
import { DocEditor } from "./DocEditor";
import { LinkCard, soleUrl } from "./LinkCard";

type State = ApiResponse<typeof api, "getState">;
export type RefBoardItem = State["boardItems"][number];
type Pos = { x: number; y: number };
type Size = { w: number; h: number | null };
type View = { x: number; y: number; scale: number };
type Tool = "move" | "hand" | "text" | "rect" | "arrow" | "pen";
type Rect = { x: number; y: number; w: number; h: number };
type Entry = { id: number; pos: Pos; sortOrder: number; size: Size };

const ITEM_W = 260;
const TEXT_W = 240;
const GAP = 24;
const SHAPE_COLORS = ["#a9cde6", "#8febcb", "#f5c6cb", "#f9e2ae", "#cdb4db", "#ffffff", "#3a3a3c"];
const PEN_COLORS = ["#ffffff", "#1c1e21", "#8febcb", "#a9cde6", "#f5c6cb", "#f9e2ae", "#ff8a80"];
const PEN_WIDTHS = [2, 4, 8];

type StrokeData = { points: Array<[number, number]>; strokeWidth: number };
type ArrowData = { x1: number; y1: number; x2: number; y2: number; strokeWidth: number };

function parseStroke(data: string): StrokeData {
  try {
    const parsed = JSON.parse(data) as Partial<StrokeData>;
    if (Array.isArray(parsed.points)) {
      return {
        points: parsed.points.filter(
          (pt): pt is [number, number] => Array.isArray(pt) && typeof pt[0] === "number" && typeof pt[1] === "number",
        ),
        strokeWidth: typeof parsed.strokeWidth === "number" ? parsed.strokeWidth : 4,
      };
    }
  } catch {
    // 깨진 데이터는 빈 획으로 둔다
  }
  return { points: [], strokeWidth: 4 };
}
function parseArrow(data: string, w: number, h: number): ArrowData {
  try {
    const parsed = JSON.parse(data) as Partial<ArrowData>;
    if ([parsed.x1, parsed.y1, parsed.x2, parsed.y2].every((v) => typeof v === "number")) {
      return {
        x1: parsed.x1!,
        y1: parsed.y1!,
        x2: parsed.x2!,
        y2: parsed.y2!,
        strokeWidth: typeof parsed.strokeWidth === "number" ? parsed.strokeWidth : 4,
      };
    }
  } catch {
    // 아래 기본값 사용
  }
  return { x1: 8, y1: h - 8, x2: w - 8, y2: 8, strokeWidth: 4 };
}

function defaultPos(index: number): Pos {
  return { x: GAP + (index % 3) * (ITEM_W + GAP), y: GAP + Math.floor(index / 3) * 240 };
}
// 손가락이 주 입력인 기기(휴대폰·태블릿)인지. 마우스가 주 입력인 컴퓨터는 false.
function isTouchPrimary() {
  return typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
}
function clampScale(scale: number) {
  return Math.min(4, Math.max(0.1, scale));
}
function intersects(a: Rect, b: Rect) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

// 보드 이미지 일괄 다운로드용 ZIP 만들기. 이미지는 이미 압축돼 있어
// 다시 압축하지 않고 그대로 담는 저장(store) 방식이면 충분하다.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function makeZip(files: Array<{ name: string; data: Uint8Array }>): Blob {
  const encoder = new TextEncoder();
  const now = new Date();
  const dosTime =
    (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
  const dosDate =
    ((Math.max(0, now.getFullYear() - 1980)) << 9) |
    ((now.getMonth() + 1) << 5) |
    now.getDate();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const crc = crc32(file.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // 파일 이름 UTF-8
    local.setUint16(8, 0, true); // 저장(store)
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, file.data.length, true);
    local.setUint32(22, file.data.length, true);
    local.setUint16(26, nameBytes.length, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, file.data);

    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(8, 0x0800, true);
    entry.setUint16(10, 0, true);
    entry.setUint16(12, dosTime, true);
    entry.setUint16(14, dosDate, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, file.data.length, true);
    entry.setUint32(24, file.data.length, true);
    entry.setUint16(28, nameBytes.length, true);
    entry.setUint32(42, offset, true);
    central.push(new Uint8Array(entry.buffer), nameBytes);
    offset += 30 + nameBytes.length + file.data.length;
  }
  const centralSize = central.reduce((sum, chunk) => sum + chunk.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...chunks, ...central, new Uint8Array(end.buffer)] as BlobPart[], {
    type: "application/zip",
  });
}
function safeFileName(name: string, fallback: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim();
  return cleaned || fallback;
}


/**
 * 보드 항목 하나. memo라서 끌고 있는 항목만 다시 그려지고
 * 나머지 사진은 손대지 않는다. (전에는 움직일 때마다 전부 다시 그려서 뻣뻣했다)
 */
const BoardItem = memo(function BoardItem({
  item,
  pos,
  sizeW,
  sizeH,
  selected,
  scale,
  broken,
  shapeColor,
  dragging,
  isThumbnail,
  onMeasure,
  onBroken,
}: {
  item: RefBoardItem;
  pos: Pos;
  sizeW: number;
  sizeH: number | null;
  selected: boolean;
  scale: number;
  broken: boolean;
  shapeColor: string;
  dragging: boolean;
  isThumbnail: boolean;
  onMeasure: (id: number, height: number) => void;
  onBroken: (id: number) => void;
}) {
  const elRef = useRef<HTMLDivElement>(null);
  const measure = useCallback(() => {
    const el = elRef.current;
    if (el && item.kind !== "shape" && item.kind !== "drawing" && el.offsetHeight > 0) onMeasure(item.id, el.offsetHeight);
  }, [item.id, item.kind, onMeasure]);
  // 너비가 바뀌면 높이도 바뀌므로 그때만 다시 잰다.
  useEffect(() => {
    measure();
  }, [measure, sizeW]);
  // 링크 카드처럼 제목을 가져온 뒤 높이가 바뀌는 경우도 따라 잰다.
  useEffect(() => {
    const el = elRef.current;
    if (!el || item.kind === "shape" || item.kind === "drawing") return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure, item.kind]);
  return (
    <div
      ref={elRef}
      data-board-item={item.id}
      className={`absolute left-0 top-0 select-none rounded-md ${item.kind === "drawing" ? "pointer-events-none" : ""}`}
      style={{
        width: sizeW,
        height: item.kind === "shape" || item.kind === "drawing" ? (sizeH ?? 140) : undefined,
        transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
        zIndex: item.sortOrder + 1000,
        boxShadow: selected ? `0 0 0 ${2 / scale}px var(--accent-mark)` : undefined,
        willChange: dragging ? "transform" : undefined,
      }}
    >
      {item.kind === "image" ? (
        item.imageUrl && !broken ? (
          <>
            <img
              src={item.imageUrl}
              alt={item.text || "레퍼런스 이미지"}
              draggable={false}
              onLoad={measure}
              onError={() => onBroken(item.id)}
              // 그림자는 이미지 모양을 따라가게 해서 투명 배경에 네모 그림자가 남지 않는다.
              className="block w-full rounded-md drop-shadow-[0_12px_16px_rgb(0_0_0/0.45)]"
            />
            {item.text && <p className="mt-1 truncate text-xs text-[var(--text)]/60">{item.text}</p>}
          </>
        ) : (
          <div className="flex min-h-28 flex-col items-center justify-center gap-1 rounded-md bg-[var(--surface-solid)] p-3 text-center text-sm text-[var(--text)]/60">
            <ImagePlus size={22} aria-hidden className="text-[var(--text)]/35" />
            <span>이미지를 불러오지 못했습니다</span>
            {item.text && <span className="text-xs text-[var(--text)]/40">{item.text}</span>}
          </div>
        )
      ) : item.kind === "drawing" ? (
        (() => {
          const stroke = parseStroke(item.data);
          const h = sizeH ?? 140;
          return (
            <svg
              aria-label="그림 레이어"
              className="block h-full w-full overflow-visible"
              viewBox={`0 0 ${sizeW} ${h}`}
              preserveAspectRatio="none"
            >
              {stroke.points.length === 1 ? (
                <circle
                  cx={stroke.points[0]![0]}
                  cy={stroke.points[0]![1]}
                  r={stroke.strokeWidth / 2}
                  fill={item.color || "#ffffff"}
                />
              ) : (
                <polyline
                  points={stroke.points.map(([x, y]) => `${x},${y}`).join(" ")}
                  fill="none"
                  stroke={item.color || "#ffffff"}
                  strokeWidth={stroke.strokeWidth}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
            </svg>
          );
        })()
      ) : item.kind === "shape" && item.text === "arrow" ? (
        (() => {
          const h = sizeH ?? 140;
          const arrow = parseArrow(item.data, sizeW, h);
          const color = item.color || shapeColor;
          return (
            <svg
              aria-label="화살표"
              className="block h-full w-full overflow-visible"
              viewBox={`0 0 ${sizeW} ${h}`}
              preserveAspectRatio="none"
            >
              <defs>
                <marker
                  id={`arrowhead-${item.id}`}
                  markerWidth="8"
                  markerHeight="8"
                  refX="6"
                  refY="3"
                  orient="auto"
                  markerUnits="strokeWidth"
                >
                  <path d="M0,0 L7,3 L0,6 Z" fill={color} />
                </marker>
              </defs>
              <line
                x1={arrow.x1}
                y1={arrow.y1}
                x2={arrow.x2}
                y2={arrow.y2}
                stroke={color}
                strokeWidth={arrow.strokeWidth}
                strokeLinecap="round"
                markerEnd={`url(#arrowhead-${item.id})`}
              />
            </svg>
          );
        })()
      ) : item.kind === "shape" ? (
        <div
          aria-label={item.text === "ellipse" ? "원 도형" : "사각형 도형"}
          className={`h-full w-full ${item.text === "ellipse" ? "rounded-full" : "rounded-[2px]"}`}
          style={{ backgroundColor: item.color || shapeColor }}
        />
      ) : soleUrl(item.text) ? (
        // 주소만 있는 메모는 제목+주소 카드로. 끌어서 옮기는 건 그대로 되고,
        // 카드 오른쪽 아이콘으로 연다.
        <LinkCard url={soleUrl(item.text)!} variant="board" />
      ) : (
        <p className="whitespace-pre-wrap break-words px-1 py-0.5 text-base leading-relaxed text-[var(--text)]">
          {item.text}
        </p>
      )}
      {isThumbnail && item.kind === "image" && (
        <span
          className="absolute left-0 top-0 flex origin-top-left items-center gap-1 whitespace-nowrap rounded-full bg-black/65 font-medium text-white"
          style={{
            transform: `scale(${1 / scale}) translate(6px, 6px)`,
            padding: "3px 8px",
            fontSize: 11,
            zIndex: 2,
          }}
        >
          <Check size={11} strokeWidth={3.5} aria-hidden /> 썸네일
        </span>
      )}
      {selected && (
        <span
          aria-hidden
          className="glass-main absolute flex items-center justify-center rounded-full shadow"
          style={{
            width: 22 / scale,
            height: 22 / scale,
            top: -11 / scale,
            right: -11 / scale,
            zIndex: 2,
          }}
        >
          <Check style={{ width: 13 / scale, height: 13 / scale }} strokeWidth={3.5} aria-hidden />
        </span>
      )}
    </div>
  );
});

/**
 * 무드보드: 피그마 기본기만 가져왔다.
 * 하단 도구바(선택 V · 손 H · 텍스트 T · 사각형 R · 화살표 L · 연필 P · 정렬 · 레이어 · 이미지 · 단축키 ?),
 * 영역/다중 선택, 그룹 묶기(⌘G)·풀기(⇧⌘G), 크기 조절 핸들, 복제(⌘D),
 * 복사·붙여넣기(⌘C·⌘V, 밖에서 복사한 이미지·텍스트 포함),
 * 이미지·텍스트 드래그앤드롭, 정렬, 앞뒤 순서,
 * 실행 취소(⌘Z), 확대·화면 맞춤(⇧1), 스마트 가이드.
 * 메모는 캔버스 텍스트와 옆 패널 목록이 같은 항목이라 양쪽에 함께 보인다.
 */
export function RefBoard({
  projectId,
  title,
  note,
  items,
  collaborators,
  addingImage,
  onClose,
  onInvite,
  onAddImages,
  onAddMemo,
  onAddShape,
  onAddDrawing,
  onToggleVisible,
  onMove,
  onDuplicate,
  onSetGroup,
  onColor,
  onDelete,
  thumbnailItemId,
  onSetThumbnail,
  dark,
}: {
  projectId: number;
  title: string;
  note: string;
  items: RefBoardItem[];
  collaborators: string[];
  addingImage: boolean;
  onClose: () => void;
  onInvite: () => void;
  onAddImages: (files: File[], pos: Pos) => void;
  onAddMemo: (text: string, pos: Pos) => void;
  onAddShape: (
    shape: "rect" | "arrow",
    color: string,
    pos: Pos,
    size: { w: number; h: number },
    data: string,
  ) => void;
  onAddDrawing: (drawing: {
    color: string;
    posX: number;
    posY: number;
    width: number;
    height: number;
    data: string;
  }) => void;
  onToggleVisible: (id: number, visible: boolean) => void;
  onMove: (id: number, pos: Pos, sortOrder: number, size: Size) => void;
  onDuplicate: (id: number, pos?: Pos, groupId?: string | null) => Promise<number | void>;
  onSetGroup: (ids: number[], groupId: string | null) => void;
  onColor: (id: number, color: string) => void;
  onDelete: (id: number) => void;
  // 카드 썸네일로 지정된 보드 이미지 id (직접 올린 썸네일이면 null)
  thumbnailItemId: number | null;
  onSetThumbnail: (id: number) => void;
  // 지금 화면이 다크인지. 연필 기본색(흰색↔검정)을 배경에 맞추는 데 쓴다.
  dark: boolean;
}) {
  const allItems = items
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  // 숨긴 그림 레이어는 캔버스에서 빠지고 레이어 패널에만 남는다.
  const canvasItems = allItems.filter((item) => item.visible);
  const drawings = allItems.filter((item) => item.kind === "drawing");
  const memos = items
    .filter((item) => item.kind === "memo")
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  const imageCount = items.filter((i) => i.kind === "image").length;
  const shapeCount = items.filter((i) => i.kind === "shape").length;
  const drawingCount = drawings.length;
  const groupCount = new Set(allItems.map((i) => i.groupId).filter(Boolean)).size;
  // 그룹 항목을 고르면 그룹 전체가 함께 선택된다(숨긴 그림 레이어 포함).
  const expandToGroups = (ids: number[]): number[] => {
    const out = new Set(ids);
    const groupIds = new Set(
      allItems.filter((i) => out.has(i.id) && i.groupId).map((i) => i.groupId),
    );
    if (groupIds.size) {
      allItems.forEach((i) => {
        if (i.groupId && groupIds.has(i.groupId)) out.add(i.id);
      });
    }
    return [...out];
  };

  const containerRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [view, setView] = useState<View>({ x: 16, y: 16, scale: 0.7 });
  const [tool, setTool] = useState<Tool>("move");
  const [positions, setPositions] = useState<Record<number, Pos>>({});
  const [sizes, setSizes] = useState<Record<number, Size>>({});
  const [measuredH, setMeasuredH] = useState<Record<number, number>>({});
  const [selected, setSelected] = useState<number[]>([]);
  const [draggingIds, setDraggingIds] = useState<number[]>([]);
  // 메모는 오른쪽 사이드바: 컴퓨터에서는 처음부터 열어 두고,
  // 모바일에서는 닫힌 채로 시작해 오른쪽 위 메모 아이콘으로 꺼낸다.
  const [memoOpen, setMemoOpen] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches,
  );
  const [memoText, setMemoText] = useState("");
  // 글쓰기(마크다운 문서)와 캔버스(이미지 보드)는 분리돼 있다.
  // 보드에 넣은 이미지는 글쓰기에 나타나지 않는다.
  // 카드를 눌러 열면 기본은 화이트보드(캔버스)다. 글쓰기는 위 전환 버튼으로 간다.
  const [mode, setMode] = useState<"canvas" | "doc">("canvas");
  const switchMode = (next: "canvas" | "doc") => setMode(next);
  const [shapeColor, setShapeColor] = useState(SHAPE_COLORS[0]!);
  const [marquee, setMarquee] = useState<Rect | null>(null);
  const [drawPreview, setDrawPreview] = useState<{ shape: "rect" | "arrow"; start: Pos; current: Pos } | null>(null);
  const [penColor, setPenColor] = useState(dark ? "#ffffff" : "#1c1e21");
  // 테마를 바꾸면 기본 연필색만 배경에 맞게 뒤집는다. 직접 고른 색은 그대로 둔다.
  useEffect(() => {
    setPenColor((prev) =>
      dark && prev === "#1c1e21" ? "#ffffff" : !dark && prev === "#ffffff" ? "#1c1e21" : prev,
    );
  }, [dark]);
  const [penWidth, setPenWidth] = useState(4);
  const [strokePreview, setStrokePreview] = useState<Pos[] | null>(null);
  const [layersOpen, setLayersOpen] = useState(false);
  const [alignOpen, setAlignOpen] = useState(false);
  const [guides, setGuides] = useState<{ x: number | null; y: number | null }>({ x: null, y: null });
  const [textEdit, setTextEdit] = useState<{ pos: Pos; value: string } | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  // 모바일에서는 화면을 밀다 사진이 딸려 움직이지 않게 잠긴 채로 열고,
  // 자물쇠를 풀어야 수정할 수 있다. 컴퓨터에서는 처음부터 바로 수정된다.
  const [touchPrimary, setTouchPrimary] = useState(isTouchPrimary);
  const [locked, setLocked] = useState(isTouchPrimary);
  const [brokenImages, setBrokenImages] = useState<Set<number>>(new Set());
  const [undoStack, setUndoStack] = useState<Entry[][]>([]);
  const [redoStack, setRedoStack] = useState<Entry[][]>([]);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [dropActive, setDropActive] = useState(false);
  const [downloading, setDownloading] = useState(false);
  // 다운로드 버튼을 누르면 바로 받지 않고, 몇 장을 받을지 먼저 물어본다.
  const [downloadConfirmOpen, setDownloadConfirmOpen] = useState(false);
  const [downloadMsg, setDownloadMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!downloadMsg) return;
    const timer = setTimeout(() => setDownloadMsg(null), 4500);
    return () => clearTimeout(timer);
  }, [downloadMsg]);
  // 복사한 보드 항목. 시스템 클립보드에도 이미지·텍스트를 함께 넣어 밖으로 복사할 수 있게 하고,
  // 붙여넣을 때는 그 내용과 같은지 보고 보드 항목 복제인지 밖에서 복사한 것인지 가른다.
  const clipboard = useRef<{
    ids: number[];
    textSig: string | null;
    imageSig: number | null;
    stale: boolean;
    pasteCount: number;
  } | null>(null);
  const lastCopyAt = useRef(0);
  const pasteHandledAt = useRef(0);
  const mouseClient = useRef<Pos | null>(null);
  const dragCounter = useRef(0);

  const pointers = useRef(new Map<number, Pos>());
  // 손을 놓는 순간 마지막 위치를 바로 저장하려고 최신 위치·크기를 ref에도 둔다.
  const positionsRef = useRef<Record<number, Pos>>({});
  const sizesRef = useRef<Record<number, Size>>({});
  // 방금 옮긴 위치는 서버 값이 같은 값으로 돌아올 때까지 로컬 값을 지킨다.
  // (저장 직후 옛 위치가 한 번 돌아오면 사진이 원래 자리로 튀었다가 다시 이동해 보였다)
  const pendingRef = useRef(new Map<number, { pos: Pos; size: Size; expires: number }>());
  const containerRectRef = useRef<DOMRect | null>(null);
  const pendingMove = useRef<{ pointerId: number; clientX: number; clientY: number; shiftKey: boolean } | null>(null);
  const moveRaf = useRef<number | null>(null);
  type Gesture =
    | { type: "pan"; start: Pos; orig: View }
    | { type: "drag"; ids: number[]; start: Pos; orig: Record<number, Pos>; before: Entry[]; moved: boolean }
    | { type: "marquee"; start: Pos; additive: boolean; base: number[] }
    | { type: "resize"; id: number; corner: string; start: Pos; origPos: Pos; origSize: Size; before: Entry[]; moved: boolean }
    | { type: "draw"; shape: "rect" | "arrow"; start: Pos }
    | { type: "pen"; points: Pos[] }
    | { type: "pinch"; startDist: number; startMid: Pos; orig: View };
  const gesture = useRef<Gesture | null>(null);

  useEffect(() => {
    const media = window.matchMedia("(pointer: coarse)");
    const onChange = () => setTouchPrimary(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  const onMeasure = useCallback((id: number, height: number) => {
    setMeasuredH((prev) => (prev[id] === height ? prev : { ...prev, [id]: height }));
  }, []);
  const onBroken = useCallback((id: number) => {
    setBrokenImages((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
  }, []);

  const sizeOf = useCallback(
    (item: RefBoardItem): Size =>
      sizes[item.id] ?? {
        w: item.width ?? (item.kind === "memo" ? TEXT_W : ITEM_W),
        h: item.height,
      },
    [sizes],
  );
  const rectOf = useCallback(
    (item: RefBoardItem): Rect => {
      const pos = positions[item.id] ?? defaultPos(0);
      const size = sizeOf(item);
      const h =
        item.kind === "shape" || item.kind === "drawing"
          ? (size.h ?? 140)
          : (measuredH[item.id] ?? (item.kind === "memo" ? 56 : size.w * 0.75));
      return { x: pos.x, y: pos.y, w: size.w, h };
    },
    [positions, sizeOf, measuredH],
  );
  const entryOf = useCallback(
    (item: RefBoardItem): Entry => ({
      id: item.id,
      pos: positions[item.id] ?? defaultPos(0),
      sortOrder: item.sortOrder,
      size: sizeOf(item),
    }),
    [positions, sizeOf],
  );

  // 서버 위치·크기와 동기화한다. 끌고 있는 항목과 방금 옮겨 저장 중인 항목은
  // 서버 값이 새 위치로 돌아올 때까지 로컬 값을 지킨다.
  useEffect(() => {
    const busy = new Set<number>();
    const g = gesture.current;
    if (g?.type === "drag") g.ids.forEach((id) => busy.add(id));
    if (g?.type === "resize") busy.add(g.id);
    const now = Date.now();
    // 서버가 새 위치를 확인해준 항목은 pending에서 뺀다.
    for (const [id, pending] of pendingRef.current) {
      const item = allItems.find((i) => i.id === id);
      const confirmed =
        item !== undefined &&
        item.posX !== null &&
        item.posY !== null &&
        Math.abs(item.posX - pending.pos.x) < 0.01 &&
        Math.abs(item.posY - pending.pos.y) < 0.01;
      if (confirmed || pending.expires < now || item === undefined) pendingRef.current.delete(id);
    }
    setPositions((prev) => {
      const next: Record<number, Pos> = {};
      allItems.forEach((item, index) => {
        const pending = pendingRef.current.get(item.id);
        const kept = busy.has(item.id) ? prev[item.id] : pending?.pos;
        next[item.id] =
          kept ??
          (item.posX !== null && item.posY !== null
            ? { x: item.posX, y: item.posY }
            : defaultPos(index));
      });
      positionsRef.current = next;
      return next;
    });
    setSizes((prev) => {
      const next: Record<number, Size> = {};
      allItems.forEach((item) => {
        const pending = pendingRef.current.get(item.id);
        const keptSize = busy.has(item.id) ? prev[item.id] : pending?.size;
        if (keptSize) next[item.id] = keptSize;
      });
      sizesRef.current = next;
      return next;
    });
    setSelected((prev) => prev.filter((id) => items.some((i) => i.id === id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  const fitBounds = useCallback(
    (rects: Rect[]) => {
      const el = containerRef.current;
      if (!el) return;
      if (rects.length === 0) {
        setView({ x: 16, y: 16, scale: 0.7 });
        return;
      }
      const minX = Math.min(...rects.map((r) => r.x));
      const minY = Math.min(...rects.map((r) => r.y));
      const maxX = Math.max(...rects.map((r) => r.x + r.w));
      const maxY = Math.max(...rects.map((r) => r.y + r.h));
      const scale = clampScale(
        Math.min((el.clientWidth - 64) / Math.max(1, maxX - minX), (el.clientHeight - 64) / Math.max(1, maxY - minY), 1.5),
      );
      setView({
        scale,
        x: el.clientWidth / 2 - ((minX + maxX) / 2) * scale,
        y: el.clientHeight / 2 - ((minY + maxY) / 2) * scale,
      });
    },
    [],
  );
  const fitAll = useCallback(() => fitBounds(canvasItems.map(rectOf)), [canvasItems, rectOf, fitBounds]);
  const fitSelection = useCallback(() => {
    const rects = canvasItems.filter((i) => selected.includes(i.id)).map(rectOf);
    if (rects.length) fitBounds(rects);
  }, [canvasItems, selected, rectOf, fitBounds]);

  const fittedRef = useRef(false);
  useEffect(() => {
    // 위치가 서버 값으로 채워진 뒤에 한 번만 화면에 맞춘다.
    // 글쓰기 모드로 열었으면 캔버스로 처음 넘어올 때 맞춘다.
    if (fittedRef.current || mode !== "canvas") return;
    if (canvasItems.length > 0 && Object.keys(positions).length < canvasItems.length) return;
    fittedRef.current = true;
    fitAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [positions, mode]);

  const centerPos = (): Pos => {
    const el = containerRef.current;
    const jitter = (items.length % 5) * 28;
    if (!el) return { x: GAP + jitter, y: GAP + jitter };
    return {
      x: (el.clientWidth / 2 - view.x) / view.scale - ITEM_W / 2 + jitter,
      y: (el.clientHeight / 2 - view.y) / view.scale - 110 + jitter,
    };
  };

  /** 보드 이미지 전부 ZIP 하나로 한 번에 내려받는다 (PureRef에서 꺼내듯). */
  const downloadAllImages = async () => {
    const images = allItems.filter((i) => i.kind === "image" && i.imageUrl);
    if (!images.length) {
      setDownloadMsg("내려받을 이미지가 없습니다.");
      return;
    }
    setDownloading(true);
    setDownloadMsg(null);
    try {
      const usedNames = new Set<string>();
      const files: Array<{ name: string; data: Uint8Array }> = [];
      for (const [index, item] of images.entries()) {
        const blob = await (await fetch(item.imageUrl!)).blob();
        const ext =
          blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
        const base = safeFileName(item.text.replace(/\.[^.]+$/, ""), `이미지-${index + 1}`);
        let name = `${base}.${ext}`;
        let suffix = 2;
        while (usedNames.has(name)) {
          name = `${base}-${suffix}.${ext}`;
          suffix += 1;
        }
        usedNames.add(name);
        files.push({ name, data: new Uint8Array(await blob.arrayBuffer()) });
      }
      const zip = makeZip(files);
      const url = URL.createObjectURL(zip);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${safeFileName(title, "보드")} 이미지.zip`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setDownloadMsg(`이미지 ${files.length}장을 ZIP으로 내려받았습니다.`);
    } catch {
      setDownloadMsg("이미지를 내려받지 못했습니다. 다시 시도해 주세요.");
    } finally {
      setDownloading(false);
    }
  };

  /** 붙여넣기·드롭 위치: 마우스가 캔버스 위에 있으면 그 자리, 아니면 화면 가운데. */
  const pasteTarget = (): Pos => {
    const el = containerRef.current;
    if (el && mouseClient.current) {
      const rect = el.getBoundingClientRect();
      const { x, y } = mouseClient.current;
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
        return { x: (x - rect.left - view.x) / view.scale, y: (y - rect.top - view.y) / view.scale };
      }
    }
    if (!el) return { x: GAP, y: GAP };
    return {
      x: (el.clientWidth / 2 - view.x) / view.scale,
      y: (el.clientHeight / 2 - view.y) / view.scale,
    };
  };

  const zoomAt = useCallback((point: Pos, factor: number) => {
    setView((v) => {
      const scale = clampScale(v.scale * factor);
      const wx = (point.x - v.x) / v.scale;
      const wy = (point.y - v.y) / v.scale;
      return { scale, x: point.x - wx * scale, y: point.y - wy * scale };
    });
  }, []);
  const zoomCenter = (factor: number) => {
    const el = containerRef.current;
    if (el) zoomAt({ x: el.clientWidth / 2, y: el.clientHeight / 2 }, factor);
  };

  // 휠: 그냥 굴리면 이동, ⌘/Ctrl+휠(트랙패드 핀치 포함)이면 확대 — 피그마 방식
  // 글쓰기 모드에서는 캔버스가 없으므로 붙이지 않고, 돌아오면 다시 붙인다.
  useEffect(() => {
    if (mode !== "canvas") return;
    const el = containerRef.current;
    if (!el) return;
    // 휠 이벤트가 프레임보다 자주 와도 모아뒀다 한 번만 적용한다.
    let raf: number | null = null;
    let panX = 0;
    let panY = 0;
    let zoomDelta = 0;
    let zoomPoint: Pos | null = null;
    const flush = () => {
      raf = null;
      if (zoomPoint && zoomDelta !== 0) zoomAt(zoomPoint, Math.exp(-zoomDelta * 0.01));
      if (panX !== 0 || panY !== 0) {
        const dx = panX;
        const dy = panY;
        setView((v) => ({ ...v, x: v.x - dx, y: v.y - dy }));
      }
      panX = 0;
      panY = 0;
      zoomDelta = 0;
      zoomPoint = null;
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) {
        const rect = el.getBoundingClientRect();
        zoomPoint = { x: event.clientX - rect.left, y: event.clientY - rect.top };
        zoomDelta += event.deltaY;
      } else {
        panX += event.shiftKey ? event.deltaY : event.deltaX;
        panY += event.shiftKey ? 0 : event.deltaY;
      }
      if (raf === null) raf = requestAnimationFrame(flush);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt, mode]);

  /** 위치·크기·순서 변경을 저장하고 실행 취소 기록에 남긴다. */
  const commit = useCallback(
    (after: Entry[], before: Entry[]) => {
      after.forEach((e) =>
        pendingRef.current.set(e.id, { pos: e.pos, size: e.size, expires: Date.now() + 15000 }),
      );
      after.forEach((e) => onMove(e.id, e.pos, e.sortOrder, e.size));
      setUndoStack((prev) => [...prev.slice(-49), before]);
      setRedoStack([]);
    },
    [onMove],
  );
  const applyEntries = useCallback(
    (entries: Entry[]) => {
      setPositions((prev) => {
        const next = { ...prev };
        entries.forEach((e) => (next[e.id] = e.pos));
        positionsRef.current = next;
        return next;
      });
      setSizes((prev) => {
        const next = { ...prev };
        entries.forEach((e) => (next[e.id] = e.size));
        sizesRef.current = next;
        return next;
      });
      entries.forEach((e) =>
        pendingRef.current.set(e.id, { pos: e.pos, size: e.size, expires: Date.now() + 15000 }),
      );
      entries.forEach((e) => onMove(e.id, e.pos, e.sortOrder, e.size));
    },
    [onMove],
  );
  const undo = useCallback(() => {
    setUndoStack((prev) => {
      const last = prev[prev.length - 1];
      if (!last) return prev;
      const current = last
        .map((e) => canvasItems.find((i) => i.id === e.id))
        .filter((i): i is RefBoardItem => Boolean(i))
        .map(entryOf);
      setRedoStack((r) => [...r, current]);
      applyEntries(last);
      return prev.slice(0, -1);
    });
  }, [canvasItems, entryOf, applyEntries]);
  const redo = useCallback(() => {
    setRedoStack((prev) => {
      const last = prev[prev.length - 1];
      if (!last) return prev;
      const current = last
        .map((e) => canvasItems.find((i) => i.id === e.id))
        .filter((i): i is RefBoardItem => Boolean(i))
        .map(entryOf);
      setUndoStack((u) => [...u, current]);
      applyEntries(last);
      return prev.slice(0, -1);
    });
  }, [canvasItems, entryOf, applyEntries]);

  const selectedItems = canvasItems.filter((i) => selected.includes(i.id));
  const selectedAllItems = allItems.filter((i) => selected.includes(i.id));
  const selectedGroupIds = [
    ...new Set(selectedAllItems.map((i) => i.groupId).filter((g): g is string => Boolean(g))),
  ];
  const isSingleGroup =
    selectedGroupIds.length === 1 &&
    selectedAllItems.length > 1 &&
    selectedAllItems.every((i) => i.groupId === selectedGroupIds[0]);
  const canGroup = selected.length >= 2 && !isSingleGroup;
  const canUngroup = selectedGroupIds.length > 0;

  const newGroupId = () =>
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `g-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const groupSelected = useCallback(() => {
    if (selected.length < 2) return;
    onSetGroup(selected.slice(), newGroupId());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, onSetGroup]);
  const ungroupSelected = useCallback(() => {
    const ids = allItems.filter((i) => selected.includes(i.id) && i.groupId).map((i) => i.id);
    if (ids.length) onSetGroup(ids, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, items, onSetGroup]);

  const duplicateSelected = useCallback(async () => {
    const targets = allItems.filter((i) => selected.includes(i.id));
    // 그룹을 복제하면 복제본끼리 새 그룹으로 묶인다.
    const groupMap = new Map<string, string>();
    const created: number[] = [];
    for (const item of targets) {
      let groupId: string | null = null;
      if (item.groupId) {
        groupId = groupMap.get(item.groupId) ?? newGroupId();
        groupMap.set(item.groupId, groupId);
      }
      const newId = await onDuplicate(item.id, undefined, groupId);
      if (typeof newId === "number") created.push(newId);
    }
    if (created.length) setSelected(created);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, items, onDuplicate]);

  const deleteSelected = useCallback(() => {
    selected.forEach((id) => onDelete(id));
    setSelected([]);
  }, [selected, onDelete]);

  /** 선택 항목 복사: 보드 안 복제용으로 기억하고, 이미지·텍스트는 시스템 클립보드에도 넣는다. */
  const copySelected = useCallback(() => {
    if (!selected.length) return;
    // 키 입력과 copy 이벤트가 겹쳐 두 번 복사하지 않게 한다.
    const now = Date.now();
    if (now - lastCopyAt.current < 400) return;
    lastCopyAt.current = now;
    const copied = allItems.filter((i) => selected.includes(i.id));
    const entry: NonNullable<typeof clipboard.current> = {
      ids: selected.slice(),
      textSig: null,
      imageSig: null,
      stale: false,
      pasteCount: 0,
    };
    clipboard.current = entry;
    const single = copied.length === 1 ? copied[0] : undefined;
    const texts = copied.filter((i) => i.kind === "memo").map((i) => i.text);
    if (single?.kind === "image" && single.imageUrl) {
      // 클립보드는 PNG만 확실히 받아서 변환해 넣는다. 실패해도 보드 안 복제는 된다.
      void (async () => {
        try {
          const blob = await (await fetch(single.imageUrl!)).blob();
          const bitmap = await createImageBitmap(blob);
          const canvas = document.createElement("canvas");
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
          const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
          if (!png) return;
          entry.imageSig = png.size;
          await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
        } catch {
          // 클립보드 권한이 없으면 보드 안 복사만으로 둔다
        }
      })();
    } else if (texts.length && texts.length === copied.length) {
      entry.textSig = texts.join("\n");
      void navigator.clipboard?.writeText(entry.textSig).catch(() => undefined);
    }
  }, [selected, allItems]);

  /** 복사해 둔 보드 항목을 마우스 자리(없으면 화면 가운데)에 붙여넣는다. */
  const pasteInternal = useCallback(async () => {
    const entry = clipboard.current;
    if (!entry?.ids.length) return;
    const copied = allItems.filter((i) => entry.ids.includes(i.id));
    if (!copied.length) return;
    const rects = copied.map(rectOf);
    const minX = Math.min(...rects.map((r) => r.x));
    const minY = Math.min(...rects.map((r) => r.y));
    const maxX = Math.max(...rects.map((r) => r.x + r.w));
    const maxY = Math.max(...rects.map((r) => r.y + r.h));
    const target = pasteTarget();
    // 같은 자리에 거듭 붙여넣으면 조금씩 밀어 겹치지 않게 한다.
    const shift = entry.pasteCount * 24;
    entry.pasteCount += 1;
    const dx = target.x - (minX + maxX) / 2 + shift;
    const dy = target.y - (minY + maxY) / 2 + shift;
    const created: number[] = [];
    const groupMap = new Map<string, string>();
    for (const item of copied) {
      const pos = positions[item.id] ?? defaultPos(0);
      let groupId: string | null = null;
      if (item.groupId) {
        groupId = groupMap.get(item.groupId) ?? newGroupId();
        groupMap.set(item.groupId, groupId);
      }
      const newId = await onDuplicate(item.id, { x: pos.x + dx, y: pos.y + dy }, groupId);
      if (typeof newId === "number") created.push(newId);
    }
    if (created.length) setSelected(created);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allItems, positions, rectOf, onDuplicate, view]);

  const reorder = (toFront: boolean) => {
    if (!selectedItems.length) return;
    const before = selectedItems.map(entryOf);
    const sorts = canvasItems.map((i) => i.sortOrder);
    const base = toFront ? Math.max(0, ...sorts) + 1 : Math.min(0, ...sorts) - selectedItems.length;
    const after = before.map((e, index) => ({ ...e, sortOrder: base + index }));
    commit(after, before);
  };

  const align = (mode: "left" | "centerX" | "right" | "top" | "centerY" | "bottom") => {
    if (selectedItems.length < 2) return;
    const rects = selectedItems.map(rectOf);
    const minX = Math.min(...rects.map((r) => r.x));
    const maxX = Math.max(...rects.map((r) => r.x + r.w));
    const minY = Math.min(...rects.map((r) => r.y));
    const maxY = Math.max(...rects.map((r) => r.y + r.h));
    const before = selectedItems.map(entryOf);
    const after = selectedItems.map((_item, index) => {
      const r = rects[index]!;
      const pos = { ...before[index]!.pos };
      if (mode === "left") pos.x = minX;
      if (mode === "right") pos.x = maxX - r.w;
      if (mode === "centerX") pos.x = (minX + maxX) / 2 - r.w / 2;
      if (mode === "top") pos.y = minY;
      if (mode === "bottom") pos.y = maxY - r.h;
      if (mode === "centerY") pos.y = (minY + maxY) / 2 - r.h / 2;
      return { ...before[index]!, pos };
    });
    setPositions((prev) => {
      const next = { ...prev };
      after.forEach((e) => (next[e.id] = e.pos));
      positionsRef.current = next;
      return next;
    });
    commit(after, before);
  };

  /** 전체 가지런히: 사진·텍스트·사각형을 읽는 순서대로 격자에 다시 놓는다.
   *  그림 레이어와 화살표는 가리키던 자리를 잃지 않게 건드리지 않고,
   *  그룹은 한 덩어리로 옮겨 묶인 모양을 지킨다. */
  const tidyAll = () => {
    const targets = canvasItems.filter(
      (i) => i.kind !== "drawing" && !(i.kind === "shape" && i.text === "arrow"),
    );
    const targetIds = new Set(targets.map((i) => i.id));
    // 그룹 일부만 정렬 대상이면(그림·화살표가 섞인 그룹) 그 그룹은 통째로 둔다.
    const movable = targets.filter(
      (i) =>
        !i.groupId ||
        allItems.filter((m) => m.groupId === i.groupId).every((m) => targetIds.has(m.id)),
    );
    type Unit = { items: RefBoardItem[]; rect: Rect };
    const units: Unit[] = [];
    const seenGroups = new Set<string>();
    for (const item of movable) {
      if (item.groupId) {
        if (seenGroups.has(item.groupId)) continue;
        seenGroups.add(item.groupId);
        const members = movable.filter((m) => m.groupId === item.groupId);
        const rects = members.map(rectOf);
        const minX = Math.min(...rects.map((r) => r.x));
        const minY = Math.min(...rects.map((r) => r.y));
        units.push({
          items: members,
          rect: {
            x: minX,
            y: minY,
            w: Math.max(...rects.map((r) => r.x + r.w)) - minX,
            h: Math.max(...rects.map((r) => r.y + r.h)) - minY,
          },
        });
      } else {
        units.push({ items: [item], rect: rectOf(item) });
      }
    }
    if (units.length < 2) return;
    const originX = Math.min(...units.map((u) => u.rect.x));
    const originY = Math.min(...units.map((u) => u.rect.y));
    const ordered = units
      .slice()
      .sort((a, b) => Math.round(a.rect.y / 120) - Math.round(b.rect.y / 120) || a.rect.x - b.rect.x);
    const columns = Math.ceil(Math.sqrt(ordered.length));
    const before: Entry[] = [];
    const after: Entry[] = [];
    const afterRects: Rect[] = [];
    let cursorX = originX;
    let cursorY = originY;
    let rowHeight = 0;
    ordered.forEach((unit, index) => {
      if (index > 0 && index % columns === 0) {
        cursorX = originX;
        cursorY += rowHeight + GAP;
        rowHeight = 0;
      }
      for (const item of unit.items) {
        const r = rectOf(item);
        const pos = { x: cursorX + (r.x - unit.rect.x), y: cursorY + (r.y - unit.rect.y) };
        before.push(entryOf(item));
        after.push({ ...entryOf(item), pos });
        afterRects.push({ ...r, x: pos.x, y: pos.y });
      }
      cursorX += unit.rect.w + GAP;
      rowHeight = Math.max(rowHeight, unit.rect.h);
    });
    setPositions((prev) => {
      const next = { ...prev };
      after.forEach((e) => (next[e.id] = e.pos));
      positionsRef.current = next;
      return next;
    });
    commit(after, before);
    setAlignOpen(false);
    fitBounds(afterRects);
  };

  const nudge = (dx: number, dy: number) => {
    if (!selectedAllItems.length) return;
    const before = selectedAllItems.map(entryOf);
    const after = before.map((e) => ({ ...e, pos: { x: e.pos.x + dx, y: e.pos.y + dy } }));
    setPositions((prev) => {
      const next = { ...prev };
      after.forEach((e) => (next[e.id] = e.pos));
      positionsRef.current = next;
      return next;
    });
    commit(after, before);
  };

  // 복사·붙여넣기: 보드 항목 복제와, 밖에서 복사한 이미지·텍스트 넣기를 모두 받는다.
  useEffect(() => {
    const isTyping = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return el?.tagName === "INPUT" || el?.tagName === "TEXTAREA" || el?.isContentEditable;
    };
    const onCopy = (event: ClipboardEvent) => {
      // 글쓰기 모드에서는 브라우저 기본 복사·붙여넣기를 그대로 쓴다.
      if (mode === "doc") return;
      if (isTyping(event.target)) {
        // 메모 칸에서 복사했으면 보드 복사본은 버린다. 다음 붙여넣기는 그 텍스트다.
        clipboard.current = null;
        return;
      }
      if (locked || !selected.length) return;
      event.preventDefault();
      copySelected();
    };
    const onPaste = (event: ClipboardEvent) => {
      if (mode === "doc" || locked || isTyping(event.target)) return;
      pasteHandledAt.current = Date.now();
      const data = event.clipboardData;
      const files = Array.from(data?.files ?? []).filter((f) => f.type.startsWith("image/"));
      if (!files.length && data) {
        for (const item of Array.from(data.items)) {
          if (item.kind === "file" && item.type.startsWith("image/")) {
            const file = item.getAsFile();
            if (file) files.push(file);
          }
        }
      }
      const text = data?.getData("text/plain") ?? "";
      const entry = clipboard.current;
      // 보드에서 복사한 뒤 다른 곳에서 다시 복사했는지 가른다:
      // 창을 떠난 적이 없거나(stale 아님), 클립보드 내용이 복사 때와 같으면 보드 항목 복제다.
      const matchesCopy =
        entry !== null &&
        ((entry.textSig !== null && text === entry.textSig) ||
          (entry.imageSig !== null && files.some((f) => f.size === entry.imageSig)) ||
          (entry.textSig === null && entry.imageSig === null && !files.length && !text.trim()));
      if (entry?.ids.length && (!entry.stale || matchesCopy)) {
        event.preventDefault();
        void pasteInternal();
      } else if (files.length) {
        event.preventDefault();
        const target = pasteTarget();
        onAddImages(files, { x: target.x - ITEM_W / 2, y: target.y - 110 });
      } else if (text.trim()) {
        event.preventDefault();
        onAddMemo(text.trim().slice(0, 1000), pasteTarget());
      }
    };
    const onBlur = () => {
      // 다른 앱·탭에서 복사해 올 수 있으니 보드 복사본을 낡은 것으로 표시한다.
      if (clipboard.current) clipboard.current.stale = true;
    };
    window.addEventListener("copy", onCopy);
    window.addEventListener("paste", onPaste);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("copy", onCopy);
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("blur", onBlur);
    };
  });

  // 키보드 단축키 (피그마와 같은 키)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const typing = target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable;
      // 다운로드 확인 창이 떠 있으면 보드 단축키는 멈추고 Esc로 창만 닫는다.
      if (downloadConfirmOpen) {
        if (event.key.toLowerCase() === "escape") setDownloadConfirmOpen(false);
        return;
      }
      // 글쓰기 모드에서는 캔버스 도구 단축키를 쓰지 않는다.
      if (mode === "doc") return;
      if (event.code === "Space" && !typing) {
        setSpaceDown(true);
        event.preventDefault();
        return;
      }
      if (typing) return;
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      if (
        locked &&
        key !== "escape" &&
        !(mod && (key === "=" || key === "+" || key === "-" || key === "0")) &&
        !(event.shiftKey && (event.code === "Digit1" || event.code === "Digit2"))
      ) {
        return;
      }
      if (mod && key === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      } else if (mod && key === "y") {
        event.preventDefault();
        redo();
      } else if (mod && key === "a") {
        event.preventDefault();
        setSelected(allItems.map((i) => i.id));
      } else if (mod && key === "g") {
        event.preventDefault();
        if (event.shiftKey) ungroupSelected();
        else groupSelected();
      } else if (mod && key === "d") {
        event.preventDefault();
        void duplicateSelected();
      } else if (mod && key === "c") {
        if (selected.length) {
          event.preventDefault();
          copySelected();
        }
      } else if (mod && key === "v") {
        // 실제 붙여넣기는 paste 이벤트가 받는다. 클립보드가 비어 paste 이벤트가
        // 오지 않는 경우에만 보드 복사본을 직접 붙인다.
        const pressedAt = Date.now();
        window.setTimeout(() => {
          if (pasteHandledAt.current < pressedAt && clipboard.current?.ids.length) {
            void pasteInternal();
          }
        }, 60);
      } else if (mod && (key === "=" || key === "+")) {
        event.preventDefault();
        zoomCenter(1.25);
      } else if (mod && key === "-") {
        event.preventDefault();
        zoomCenter(0.8);
      } else if (mod && key === "0") {
        event.preventDefault();
        setView((v) => ({ ...v, scale: 1 }));
      } else if (event.shiftKey && event.code === "Digit1") {
        fitAll();
      } else if (event.shiftKey && event.code === "Digit2") {
        fitSelection();
      } else if (key === "delete" || key === "backspace") {
        if (selected.length) {
          event.preventDefault();
          deleteSelected();
        }
      } else if (key === "escape") {
        setSelected([]);
        setTool("move");
        setTextEdit(null);
        setAlignOpen(false);
        setLayersOpen(false);
        setShortcutsOpen(false);
      } else if (key === "v") setTool("move");
      else if (key === "h") setTool("hand");
      else if (key === "t") setTool("text");
      else if (key === "r") setTool("rect");
      else if (key === "l") setTool("arrow");
      else if (key === "p") setTool("pen");
      else if (key === "[") reorder(false);
      else if (key === "]") reorder(true);
      else if (key.startsWith("arrow")) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        nudge(
          key === "arrowleft" ? -step : key === "arrowright" ? step : 0,
          key === "arrowup" ? -step : key === "arrowdown" ? step : 0,
        );
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") setSpaceDown(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  });

  const toWorld = (clientX: number, clientY: number): Pos => {
    const rect = containerRectRef.current ?? containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - view.x) / view.scale,
      y: (clientY - rect.top - view.y) / view.scale,
    };
  };

  // 드래그앤드롭: 파일·웹 이미지·텍스트를 끌어다 놓으면 놓은 자리에 들어간다.
  // 브라우저가 파일을 열어버리지 않게 보드 전체에서 기본 동작을 막는다.
  const onDragEnter = (event: ReactDragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragCounter.current += 1;
    if (mode === "canvas" && !locked && event.dataTransfer.types.length) setDropActive(true);
  };
  const onDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = mode === "canvas" && locked ? "none" : "copy";
  };
  const onDragLeave = (event: ReactDragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragCounter.current = Math.max(0, dragCounter.current - 1);
    if (dragCounter.current === 0) setDropActive(false);
  };
  const onDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragCounter.current = 0;
    setDropActive(false);
    // 글쓰기 모드의 드롭은 DocEditor가 받는다. 이미지는 글쓰기에 넣지 않는다.
    if (mode === "doc") return;
    if (locked) return;
    const el = containerRef.current;
    const rect = el?.getBoundingClientRect();
    const insideCanvas =
      rect &&
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    const target = insideCanvas ? toWorld(event.clientX, event.clientY) : pasteTarget();
    const files = Array.from(event.dataTransfer.files).filter((f) => f.type.startsWith("image/"));
    if (files.length) {
      onAddImages(files, { x: target.x - ITEM_W / 2, y: target.y - 110 });
      return;
    }
    // 웹 페이지에서 끌어온 이미지: 주소로 받아오고, 막히면 주소 텍스트로 남긴다.
    const html = event.dataTransfer.getData("text/html");
    const imgSrc = html.match(/<img[^>]+src=["']([^"']+)["']/i)?.[1];
    const uri = event.dataTransfer.getData("text/uri-list").split("\n").find((line) => line && !line.startsWith("#"));
    const url = imgSrc || uri;
    const text = event.dataTransfer.getData("text/plain").trim();
    if (url && /^https?:\/\//.test(url)) {
      void (async () => {
        try {
          const blob = await (await fetch(url)).blob();
          if (!blob.type.startsWith("image/")) throw new Error("not image");
          const name = url.split("/").pop()?.split("?")[0] || "image";
          onAddImages([new File([blob], name, { type: blob.type })], {
            x: target.x - ITEM_W / 2,
            y: target.y - 110,
          });
        } catch {
          onAddMemo(url.slice(0, 1000), target);
        }
      })();
    } else if (text) {
      onAddMemo(text.slice(0, 1000), target);
    }
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (textEdit) return;
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    containerRectRef.current = containerRef.current?.getBoundingClientRect() ?? null;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      if (a && b) {
        gesture.current = {
          type: "pinch",
          startDist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
          startMid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
          orig: view,
        };
      }
      setMarquee(null);
      setDrawPreview(null);
      setStrokePreview(null);
      setGuides({ x: null, y: null });
      return;
    }
    if (locked) {
      gesture.current = { type: "pan", start: { x: event.clientX, y: event.clientY }, orig: view };
      return;
    }
    const world = toWorld(event.clientX, event.clientY);
    const panning = tool === "hand" || spaceDown || event.button === 1;
    if (panning) {
      gesture.current = { type: "pan", start: { x: event.clientX, y: event.clientY }, orig: view };
      return;
    }
    if (tool === "text") {
      setTextEdit({ pos: world, value: "" });
      return;
    }
    if (tool === "rect" || tool === "arrow") {
      gesture.current = { type: "draw", shape: tool, start: world };
      setDrawPreview({ shape: tool, start: world, current: world });
      return;
    }
    if (tool === "pen") {
      gesture.current = { type: "pen", points: [world] };
      setStrokePreview([world]);
      return;
    }
    // 크기 조절 핸들
    const handleEl = (event.target as HTMLElement).closest<HTMLElement>("[data-resize-handle]");
    if (handleEl && selected.length === 1) {
      const item = canvasItems.find((i) => i.id === selected[0]);
      if (item) {
        setDraggingIds([item.id]);
        gesture.current = {
          type: "resize",
          id: item.id,
          corner: handleEl.dataset.resizeHandle ?? "se",
          start: { x: event.clientX, y: event.clientY },
          origPos: positions[item.id] ?? defaultPos(0),
          origSize: sizeOf(item),
          before: [entryOf(item)],
          moved: false,
        };
        return;
      }
    }
    const itemEl = (event.target as HTMLElement).closest<HTMLElement>("[data-board-item]");
    const id = itemEl ? Number(itemEl.dataset.boardItem) : null;
    if (id !== null && positions[id]) {
      // 그룹 항목을 누르면 그룹 전체가 함께 선택·이동한다.
      const memberIds = expandToGroups([id]);
      let ids: number[];
      if (event.shiftKey) {
        if (memberIds.every((m) => selected.includes(m))) {
          setSelected(selected.filter((s) => !memberIds.includes(s)));
          return;
        }
        ids = expandToGroups([...selected, id]);
      } else if (selected.includes(id)) {
        ids = selected;
      } else {
        ids = memberIds;
      }
      setSelected(ids);
      const orig: Record<number, Pos> = {};
      ids.forEach((itemId) => {
        if (positions[itemId]) orig[itemId] = positions[itemId];
      });
      setDraggingIds(ids);
      gesture.current = {
        type: "drag",
        ids,
        start: { x: event.clientX, y: event.clientY },
        orig,
        before: allItems.filter((i) => ids.includes(i.id)).map(entryOf),
        moved: false,
      };
    } else {
      gesture.current = {
        type: "marquee",
        start: world,
        additive: event.shiftKey,
        base: event.shiftKey ? selected : [],
      };
      if (!event.shiftKey) setSelected([]);
    }
  };

  // 실제 이동 처리. pointermove가 아무리 자주 와도 화면 프레임에 맞춰 한 번만 돈다.
  const processMove = (point: { pointerId: number; clientX: number; clientY: number; shiftKey: boolean }) => {
    if (!pointers.current.has(point.pointerId)) return;
    pointers.current.set(point.pointerId, { x: point.clientX, y: point.clientY });
    const g = gesture.current;
    if (!g) return;
    if (g.type === "pinch") {
      const [a, b] = [...pointers.current.values()];
      if (!a || !b) return;
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const rect = containerRectRef.current ?? containerRef.current?.getBoundingClientRect();
      const midLocal = rect ? { x: mid.x - rect.left, y: mid.y - rect.top } : mid;
      const startLocal = rect ? { x: g.startMid.x - rect.left, y: g.startMid.y - rect.top } : g.startMid;
      const scale = clampScale(g.orig.scale * (dist / g.startDist));
      const wx = (startLocal.x - g.orig.x) / g.orig.scale;
      const wy = (startLocal.y - g.orig.y) / g.orig.scale;
      setView({ scale, x: midLocal.x - wx * scale, y: midLocal.y - wy * scale });
    } else if (g.type === "pan") {
      setView({
        ...g.orig,
        x: g.orig.x + (point.clientX - g.start.x),
        y: g.orig.y + (point.clientY - g.start.y),
      });
    } else if (g.type === "drag") {
      let dx = (point.clientX - g.start.x) / view.scale;
      let dy = (point.clientY - g.start.y) / view.scale;
      if (Math.abs(dx) + Math.abs(dy) > 2) g.moved = true;
      // 스마트 가이드: 한 개만 끌 때 다른 항목의 모서리·가운데에 붙는다
      if (g.ids.length === 1) {
        const item = canvasItems.find((i) => i.id === g.ids[0]);
        if (item) {
          const orig = g.orig[item.id]!;
          const r = rectOf(item);
          const movedRect = { x: orig.x + dx, y: orig.y + dy, w: r.w, h: r.h };
          const threshold = 5 / view.scale;
          let guideX: number | null = null;
          let guideY: number | null = null;
          let bestX = threshold;
          let bestY = threshold;
          let snapDx = 0;
          let snapDy = 0;
          for (const other of canvasItems) {
            if (other.id === item.id) continue;
            const o = rectOf(other);
            for (const target of [o.x, o.x + o.w / 2, o.x + o.w]) {
              for (const edge of [movedRect.x, movedRect.x + movedRect.w / 2, movedRect.x + movedRect.w]) {
                const diff = target - edge;
                if (Math.abs(diff) < bestX) {
                  bestX = Math.abs(diff);
                  snapDx = diff;
                  guideX = target;
                }
              }
            }
            for (const target of [o.y, o.y + o.h / 2, o.y + o.h]) {
              for (const edge of [movedRect.y, movedRect.y + movedRect.h / 2, movedRect.y + movedRect.h]) {
                const diff = target - edge;
                if (Math.abs(diff) < bestY) {
                  bestY = Math.abs(diff);
                  snapDy = diff;
                  guideY = target;
                }
              }
            }
          }
          dx += snapDx;
          dy += snapDy;
          setGuides((prev) => (prev.x === guideX && prev.y === guideY ? prev : { x: guideX, y: guideY }));
        }
      }
      const nextPositions = { ...positionsRef.current };
      g.ids.forEach((id) => {
        const orig = g.orig[id];
        if (orig) nextPositions[id] = { x: orig.x + dx, y: orig.y + dy };
      });
      positionsRef.current = nextPositions;
      setPositions(nextPositions);
    } else if (g.type === "marquee") {
      const world = toWorld(point.clientX, point.clientY);
      const rect: Rect = {
        x: Math.min(g.start.x, world.x),
        y: Math.min(g.start.y, world.y),
        w: Math.abs(world.x - g.start.x),
        h: Math.abs(world.y - g.start.y),
      };
      setMarquee(rect);
      const hit = canvasItems.filter((item) => intersects(rect, rectOf(item))).map((i) => i.id);
      setSelected(expandToGroups([...g.base, ...hit]));
    } else if (g.type === "draw") {
      const world = toWorld(point.clientX, point.clientY);
      setDrawPreview((prev) => (prev ? { ...prev, current: world } : prev));
    } else if (g.type === "pen") {
      const world = toWorld(point.clientX, point.clientY);
      const last = g.points[g.points.length - 1];
      if (!last || Math.hypot(world.x - last.x, world.y - last.y) > 1.5 / view.scale) {
        g.points = [...g.points, world];
        setStrokePreview(g.points);
      }
    } else if (g.type === "resize") {
      const item = canvasItems.find((i) => i.id === g.id);
      if (!item) return;
      const dx = (point.clientX - g.start.x) / view.scale;
      const dy = (point.clientY - g.start.y) / view.scale;
      if (Math.abs(dx) + Math.abs(dy) > 2) g.moved = true;
      const west = g.corner.includes("w");
      const north = g.corner.includes("n");
      let w = Math.max(40, g.origSize.w + (west ? -dx : dx));
      let h: number | null = null;
      if (item.kind === "shape" || item.kind === "drawing") {
        h = Math.max(24, (g.origSize.h ?? 140) + (north ? -dy : dy));
        if (point.shiftKey && g.origSize.h) h = Math.max(24, (w / g.origSize.w) * g.origSize.h);
      } else if (item.kind === "image" && measuredH[item.id]) {
        // 이미지는 비율을 지킨 채 너비만 바꾼다
        const ratio = measuredH[item.id]! / g.origSize.w;
        if (!west && Math.abs(dy) > Math.abs(dx)) w = Math.max(40, g.origSize.w + dy / ratio);
      }
      const pos = {
        x: west ? g.origPos.x + (g.origSize.w - w) : g.origPos.x,
        y:
          north && (item.kind === "shape" || item.kind === "drawing") && h !== null
            ? g.origPos.y + ((g.origSize.h ?? 140) - h)
            : g.origPos.y,
      };
      positionsRef.current = { ...positionsRef.current, [g.id]: pos };
      setPositions(positionsRef.current);
      sizesRef.current = {
        ...sizesRef.current,
        [g.id]: { w, h: item.kind === "shape" || item.kind === "drawing" ? h : null },
      };
      setSizes(sizesRef.current);
    }
  };


  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse") {
      mouseClient.current = { x: event.clientX, y: event.clientY };
    }
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    // 같은 프레임에 여러 번 와도 마지막 위치만 한 번 처리한다.
    pendingMove.current = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      shiftKey: event.shiftKey,
    };
    if (moveRaf.current === null) {
      moveRaf.current = requestAnimationFrame(() => {
        moveRaf.current = null;
        const pending = pendingMove.current;
        pendingMove.current = null;
        if (pending) processMove(pending);
      });
    }
  };

  // 손을 놓기 전에 아직 처리 안 된 마지막 이동을 마저 적용한다.
  const flushPendingMove = () => {
    if (moveRaf.current !== null) {
      cancelAnimationFrame(moveRaf.current);
      moveRaf.current = null;
    }
    const pending = pendingMove.current;
    pendingMove.current = null;
    if (pending) processMove(pending);
  };

  const endPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    flushPendingMove();
    pointers.current.delete(event.pointerId);
    const g = gesture.current;
    if (g?.type === "drag" && g.moved) {
      const after = allItems
        .filter((i) => g.ids.includes(i.id))
        .map((item) => ({
          ...entryOf(item),
          pos: positionsRef.current[item.id] ?? entryOf(item).pos,
        }));
      commit(after, g.before);
    } else if (g?.type === "resize" && g.moved) {
      const item = canvasItems.find((i) => i.id === g.id);
      if (item) {
        commit(
          [
            {
              ...entryOf(item),
              pos: positionsRef.current[item.id] ?? entryOf(item).pos,
              size: sizesRef.current[item.id] ?? entryOf(item).size,
            },
          ],
          g.before,
        );
      }
    } else if (g?.type === "draw" && drawPreview) {
      const { start, current } = drawPreview;
      if (g.shape === "arrow") {
        const end =
          Math.hypot(current.x - start.x, current.y - start.y) < 8
            ? { x: start.x + 200, y: start.y }
            : current;
        const pad = 16;
        const pos = { x: Math.min(start.x, end.x) - pad, y: Math.min(start.y, end.y) - pad };
        const size = {
          w: Math.abs(end.x - start.x) + pad * 2,
          h: Math.abs(end.y - start.y) + pad * 2,
        };
        const data: ArrowData = {
          x1: start.x - pos.x,
          y1: start.y - pos.y,
          x2: end.x - pos.x,
          y2: end.y - pos.y,
          strokeWidth: Math.max(2, 4 / view.scale),
        };
        onAddShape("arrow", shapeColor, pos, size, JSON.stringify(data));
      } else {
        const rect: Rect = {
          x: Math.min(start.x, current.x),
          y: Math.min(start.y, current.y),
          w: Math.abs(current.x - start.x),
          h: Math.abs(current.y - start.y),
        };
        const size =
          rect.w < 8 && rect.h < 8
            ? { w: 200, h: 140 }
            : { w: Math.max(24, rect.w), h: Math.max(24, rect.h) };
        onAddShape("rect", shapeColor, { x: rect.x, y: rect.y }, size, "");
      }
      setTool("move");
    } else if (g?.type === "pen") {
      // 한 획이 그림 레이어 하나가 된다. 연필은 계속 꺼내 둔 채로 이어 그릴 수 있다.
      const points = g.points;
      const strokeWidth = penWidth / view.scale;
      const pad = Math.max(6, strokeWidth);
      const minX = Math.min(...points.map((pt) => pt.x)) - pad;
      const minY = Math.min(...points.map((pt) => pt.y)) - pad;
      const maxX = Math.max(...points.map((pt) => pt.x)) + pad;
      const maxY = Math.max(...points.map((pt) => pt.y)) + pad;
      const data: StrokeData = {
        points: points.map(
          (pt) =>
            [Math.round((pt.x - minX) * 10) / 10, Math.round((pt.y - minY) * 10) / 10] as [number, number],
        ),
        strokeWidth: Math.round(strokeWidth * 10) / 10,
      };
      onAddDrawing({
        color: penColor,
        posX: minX,
        posY: minY,
        width: Math.max(12, maxX - minX),
        height: Math.max(12, maxY - minY),
        data: JSON.stringify(data),
      });
    }
    setMarquee(null);
    setDrawPreview(null);
    setStrokePreview(null);
    setDraggingIds([]);
    setGuides((prev) => (prev.x === null && prev.y === null ? prev : { x: null, y: null }));
    if (pointers.current.size === 0) gesture.current = null;
    else if (g?.type === "pinch") gesture.current = null;
  };

  const saveTextEdit = () => {
    if (!textEdit) return;
    const text = textEdit.value.trim();
    if (text) onAddMemo(text, textEdit.pos);
    setTextEdit(null);
    setTool("move");
  };

  const toggleLock = () => {
    if (!locked) {
      if (textEdit) saveTextEdit();
      setSelected([]);
      setAlignOpen(false);
      setLayersOpen(false);
    }
    setLocked((prev) => !prev);
  };

  const singleSelected = selected.length === 1 ? canvasItems.find((i) => i.id === selected[0]) : undefined;
  // 도트 격자 간격(화면 px): 월드 간격 28을 배율에 맞춰 2배씩 조절해
  // 확대·축소해도 화면 간격이 18–56px 안에 머물게 한다.
  let gridStep = 28;
  while (gridStep * view.scale < 18) gridStep *= 2;
  while (gridStep * view.scale > 56) gridStep /= 2;
  const gridSize = gridStep * view.scale;
  const cursor =
    locked || tool === "hand" || spaceDown
      ? "cursor-grab active:cursor-grabbing"
      : tool === "text"
        ? "cursor-text"
        : tool === "rect" || tool === "arrow" || tool === "pen"
          ? "cursor-crosshair"
          : "cursor-default";

  const tools: Array<{ id: Tool; label: string; Icon: typeof MousePointer2 }> = [
    { id: "move", label: "선택 도구 (V)", Icon: MousePointer2 },
    { id: "hand", label: "손 도구 (H)", Icon: Hand },
    { id: "text", label: "텍스트 (T)", Icon: Type },
    { id: "rect", label: "사각형 (R)", Icon: Square },
    { id: "arrow", label: "화살표 (L)", Icon: MoveUpRight },
    { id: "pen", label: "연필 (P)", Icon: Pencil },
  ];
  const subtitle = [
    imageCount > 0 ? `이미지 ${imageCount}개` : null,
    memos.length > 0 ? `텍스트 ${memos.length}개` : null,
    shapeCount > 0 ? `도형 ${shapeCount}개` : null,
    drawingCount > 0 ? `그림 레이어 ${drawingCount}개` : null,
    groupCount > 0 ? `그룹 ${groupCount}개` : null,
    collaborators.length > 0 ? `친구 ${collaborators.length}명과 협업` : null,
    mode === "canvas" && locked ? "잠김" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${title} 무드보드`}
      className="motion-fade fixed inset-0 z-[60] flex w-full flex-col bg-[var(--bg)] text-[var(--text)]"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <header className="flex w-full items-center gap-1.5 px-2.5 pb-2 pt-[calc(env(safe-area-inset-top)+8px)] sm:gap-2 sm:px-3">
        <button
          type="button"
          aria-label="보드 닫기"
          onClick={onClose}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface-solid)] sm:h-10 sm:w-10"
        >
          <X size={19} aria-hidden />
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-medium leading-tight sm:text-base">{title}</p>
          <p className="truncate text-[11px] text-[var(--text)]/60 sm:text-xs">{subtitle || "아직 비어 있는 보드"}</p>
        </div>
        {collaborators.length > 0 && (
          <span className="hidden shrink-0 -space-x-2 min-[480px]:flex" aria-label={`협업 중인 친구 ${collaborators.length}명`}>
            {collaborators.slice(0, 3).map((email) => (
              <span
                key={email}
                title={email}
                className="glass-main flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold uppercase ring-2 ring-[var(--bg)]"
              >
                {email.slice(0, 1)}
              </span>
            ))}
            {collaborators.length > 3 && (
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--surface-alt)] text-xs font-medium ring-2 ring-[var(--bg)]">
                +{collaborators.length - 3}
              </span>
            )}
          </span>
        )}
        {touchPrimary && mode === "canvas" && (
          <button
            type="button"
            aria-label={locked ? "보드 잠금 해제" : "보드 잠그기"}
            aria-pressed={locked}
            title={locked ? "잠금 해제" : "보드 잠그기"}
            onClick={toggleLock}
            className={`flex h-9 w-9 shrink-0 sm:h-10 sm:w-10 items-center justify-center rounded-full ${
              locked ? "glass-main" : "bg-[var(--surface-solid)]"
            }`}
          >
            {locked ? <Lock size={18} aria-hidden /> : <LockOpen size={18} aria-hidden />}
          </button>
        )}
        {mode === "canvas" && (
        <button
          type="button"
          aria-label={`보드 이미지 ${imageCount}장 일괄 다운로드`}
          title="보드 이미지 일괄 다운로드 (ZIP)"
          disabled={downloading || imageCount === 0}
          onClick={() => setDownloadConfirmOpen(true)}
          className="relative flex h-9 w-9 shrink-0 sm:h-10 sm:w-10 items-center justify-center rounded-full bg-[var(--surface-solid)] disabled:opacity-40"
        >
          {downloading ? (
            <Loader2 size={18} aria-hidden className="animate-spin" />
          ) : (
            <Download size={18} aria-hidden />
          )}
          {imageCount > 0 && (
            <span className="absolute -right-0.5 -top-1 flex h-[18px] min-w-[18px] sm:-right-1 sm:h-5 sm:min-w-5 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-semibold sm:text-[11px] text-[var(--on-accent)]">
              {imageCount}
            </span>
          )}
        </button>
        )}
        <button
          type="button"
          onClick={onInvite}
          className="glass-main h-9 shrink-0 rounded-lg px-3 text-sm font-semibold sm:h-10 sm:px-3.5"
        >
          공유
        </button>
        {mode === "canvas" && (
        <button
          type="button"
          aria-label={`메모 ${memos.length}개 ${memoOpen ? "숨기기" : "보기"}`}
          aria-expanded={memoOpen}
          title="메모"
          onClick={() => setMemoOpen((open) => !open)}
          className={`relative flex h-9 w-9 shrink-0 sm:h-10 sm:w-10 items-center justify-center rounded-full ${
            memoOpen ? "glass-main" : "bg-[var(--surface-solid)]"
          }`}
        >
          <StickyNote size={18} aria-hidden />
          {memos.length > 0 && (
            <span className="absolute -right-0.5 -top-1 flex h-[18px] min-w-[18px] sm:-right-1 sm:h-5 sm:min-w-5 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-semibold sm:text-[11px] text-[var(--on-accent)]">
              {memos.length}
            </span>
          )}
        </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          aria-label="보드에 이미지 추가"
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            if (files.length) onAddImages(files, centerPos());
          }}
        />
      </header>

      {/* 글쓰기(마크다운 문서) ↔ 캔버스(이미지 보드) 전환 */}
      <div className="flex justify-center px-3 pb-2">
        <div
          role="group"
          aria-label="보드 보기 방식"
          className="flex rounded-full bg-[var(--surface-solid)] p-1"
        >
          <button
            type="button"
            aria-label="글쓰기 모드"
            aria-pressed={mode === "doc"}
            onClick={() => switchMode("doc")}
            className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm ${
              mode === "doc" ? "glass-main font-semibold" : "text-[var(--text)]/60"
            }`}
          >
            <FileText size={15} aria-hidden /> 글쓰기
          </button>
          <button
            type="button"
            aria-label="캔버스 모드"
            aria-pressed={mode === "canvas"}
            onClick={() => switchMode("canvas")}
            className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm ${
              mode === "canvas" ? "glass-main font-semibold" : "text-[var(--text)]/60"
            }`}
          >
            <LayoutGrid size={15} aria-hidden /> 캔버스
          </button>
        </div>
      </div>

      {mode === "doc" ? (
        <DocEditor key={projectId} projectId={projectId} title={title} note={note} />
      ) : (
      <div className="relative flex min-h-0 flex-1 overflow-hidden md:flex-row">
        <div className="relative min-h-0 min-w-0 flex-1">
          <div
            ref={containerRef}
            className={`absolute inset-0 touch-none overflow-hidden ${cursor}`}
            style={{
              backgroundColor: "var(--bg)",
              // 옅은 도트 격자: 이동·확대를 따라가고, 배율에 맞춰 간격을 2배씩 조절해
              // 화면 간격이 너무 좁아지거나 넓어지지 않게 한다.
              backgroundImage:
                "radial-gradient(circle, color-mix(in srgb, var(--text) 14%, transparent) 1.2px, transparent 1.3px)",
              backgroundSize: `${gridSize}px ${gridSize}px`,
              backgroundPosition: `${view.x}px ${view.y}px`,
            }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endPointer}
            onPointerCancel={endPointer}
            onPointerLeave={(event) => {
              if (event.pointerType === "mouse" && event.buttons === 0) mouseClient.current = null;
            }}
          >
            <div
              className="absolute left-0 top-0 origin-top-left will-change-transform"
              style={{ transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})` }}
            >
              {canvasItems.map((item) => {
                const size = sizeOf(item);
                return (
                  <BoardItem
                    key={item.id}
                    item={item}
                    pos={positions[item.id] ?? defaultPos(0)}
                    sizeW={size.w}
                    sizeH={size.h}
                    selected={selected.includes(item.id)}
                    scale={view.scale}
                    broken={brokenImages.has(item.id)}
                    shapeColor={shapeColor}
                    dragging={draggingIds.includes(item.id)}
                    isThumbnail={item.id === thumbnailItemId}
                    onMeasure={onMeasure}
                    onBroken={onBroken}
                  />
                );
              })}

              {/* 선택한 그룹의 경계: 점선 상자와 그룹 표시 */}
              {selectedGroupIds.map((groupId) => {
                const members = canvasItems.filter((i) => i.groupId === groupId);
                if (members.length < 2) return null;
                const rects = members.map(rectOf);
                const pad = 12 / view.scale;
                const minX = Math.min(...rects.map((r) => r.x)) - pad;
                const minY = Math.min(...rects.map((r) => r.y)) - pad;
                const w = Math.max(...rects.map((r) => r.x + r.w)) + pad - minX;
                const h = Math.max(...rects.map((r) => r.y + r.h)) + pad - minY;
                return (
                  <div
                    key={groupId}
                    aria-hidden
                    className="pointer-events-none absolute rounded-lg border border-dashed border-[var(--text)]/80"
                    style={{
                      left: minX,
                      top: minY,
                      width: w,
                      height: h,
                      borderWidth: 1.5 / view.scale,
                      zIndex: 99999,
                    }}
                  >
                    <span
                      className="glass-main absolute left-0 flex items-center gap-1 whitespace-nowrap rounded-full font-medium"
                      style={{
                        top: -26 / view.scale,
                        fontSize: 12 / view.scale,
                        lineHeight: 1,
                        padding: `${4 / view.scale}px ${8 / view.scale}px`,
                      }}
                    >
                      그룹 · {allItems.filter((i) => i.groupId === groupId).length}개
                    </span>
                  </div>
                );
              })}

              {/* 선택 핸들 (한 개 선택했을 때) */}
              {singleSelected &&
                !locked &&
                (() => {
                  const r = rectOf(singleSelected);
                  const handle = 11 / view.scale;
                  return (
                    <>
                      {(["nw", "ne", "sw", "se"] as const).map((corner) => (
                        <div
                          key={corner}
                          data-resize-handle={corner}
                          aria-hidden
                          className="absolute rounded-full border-2 border-[var(--text)]/90 bg-[var(--surface-solid)] shadow"
                          style={{
                            width: handle,
                            height: handle,
                            left: (corner.includes("w") ? r.x : r.x + r.w) - handle / 2,
                            top: (corner.includes("n") ? r.y : r.y + r.h) - handle / 2,
                            cursor: corner === "nw" || corner === "se" ? "nwse-resize" : "nesw-resize",
                            zIndex: 100000,
                          }}
                        />
                      ))}
                    </>
                  );
                })()}

              {drawPreview && drawPreview.shape === "rect" && (
                <div
                  aria-hidden
                  className="absolute rounded-[2px] border-2 border-[var(--text)]/90"
                  style={{
                    left: Math.min(drawPreview.start.x, drawPreview.current.x),
                    top: Math.min(drawPreview.start.y, drawPreview.current.y),
                    width: Math.abs(drawPreview.current.x - drawPreview.start.x),
                    height: Math.abs(drawPreview.current.y - drawPreview.start.y),
                    backgroundColor: `${shapeColor}55`,
                    zIndex: 100000,
                  }}
                />
              )}
              {drawPreview && drawPreview.shape === "arrow" && (
                <svg
                  aria-hidden
                  className="pointer-events-none absolute overflow-visible"
                  style={{
                    left: Math.min(drawPreview.start.x, drawPreview.current.x) - 16,
                    top: Math.min(drawPreview.start.y, drawPreview.current.y) - 16,
                    width: Math.abs(drawPreview.current.x - drawPreview.start.x) + 32,
                    height: Math.abs(drawPreview.current.y - drawPreview.start.y) + 32,
                    zIndex: 100000,
                  }}
                  viewBox={`0 0 ${Math.abs(drawPreview.current.x - drawPreview.start.x) + 32} ${Math.abs(drawPreview.current.y - drawPreview.start.y) + 32}`}
                  preserveAspectRatio="none"
                >
                  <defs>
                    <marker id="arrowhead-preview" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto" markerUnits="strokeWidth">
                      <path d="M0,0 L7,3 L0,6 Z" fill={shapeColor} />
                    </marker>
                  </defs>
                  <line
                    x1={drawPreview.start.x - (Math.min(drawPreview.start.x, drawPreview.current.x) - 16)}
                    y1={drawPreview.start.y - (Math.min(drawPreview.start.y, drawPreview.current.y) - 16)}
                    x2={drawPreview.current.x - (Math.min(drawPreview.start.x, drawPreview.current.x) - 16)}
                    y2={drawPreview.current.y - (Math.min(drawPreview.start.y, drawPreview.current.y) - 16)}
                    stroke={shapeColor}
                    strokeWidth={Math.max(2, 4 / view.scale)}
                    strokeLinecap="round"
                    markerEnd="url(#arrowhead-preview)"
                  />
                </svg>
              )}
              {strokePreview && strokePreview.length > 0 && (
                <svg
                  aria-hidden
                  className="pointer-events-none absolute overflow-visible"
                  style={{
                    left: Math.min(...strokePreview.map((pt) => pt.x)) - 8,
                    top: Math.min(...strokePreview.map((pt) => pt.y)) - 8,
                    width: Math.max(...strokePreview.map((pt) => pt.x)) - Math.min(...strokePreview.map((pt) => pt.x)) + 16,
                    height: Math.max(...strokePreview.map((pt) => pt.y)) - Math.min(...strokePreview.map((pt) => pt.y)) + 16,
                    zIndex: 100000,
                  }}
                  viewBox={`0 0 ${Math.max(...strokePreview.map((pt) => pt.x)) - Math.min(...strokePreview.map((pt) => pt.x)) + 16} ${Math.max(...strokePreview.map((pt) => pt.y)) - Math.min(...strokePreview.map((pt) => pt.y)) + 16}`}
                  preserveAspectRatio="none"
                >
                  {strokePreview.length === 1 ? (
                    <circle cx={8} cy={8} r={penWidth / view.scale / 2} fill={penColor} />
                  ) : (
                    <polyline
                      points={strokePreview
                        .map(
                          (pt) =>
                            `${pt.x - (Math.min(...strokePreview.map((q) => q.x)) - 8)},${pt.y - (Math.min(...strokePreview.map((q) => q.y)) - 8)}`,
                        )
                        .join(" ")}
                      fill="none"
                      stroke={penColor}
                      strokeWidth={penWidth / view.scale}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                </svg>
              )}
              {marquee && (
                <div
                  aria-hidden
                  className="absolute border border-[var(--text)]/80 bg-[var(--text)]/15"
                  style={{
                    left: marquee.x,
                    top: marquee.y,
                    width: marquee.w,
                    height: marquee.h,
                    zIndex: 100000,
                  }}
                />
              )}
              {guides.x !== null && (
                <div
                  aria-hidden
                  className="absolute bg-[#e93d82]"
                  style={{ left: guides.x, top: -10000, width: 1 / view.scale, height: 20000, zIndex: 100001 }}
                />
              )}
              {guides.y !== null && (
                <div
                  aria-hidden
                  className="absolute bg-[#e93d82]"
                  style={{ top: guides.y, left: -10000, height: 1 / view.scale, width: 20000, zIndex: 100001 }}
                />
              )}
            </div>

            {canvasItems.length === 0 && !textEdit && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 px-8 text-center">
                <ImagePlus size={40} aria-hidden className="text-[var(--text)]/40" />
                <p className="font-medium">보드 비어 있음</p>
                {!locked && (
                <button
                  type="button"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => fileRef.current?.click()}
                  className="glass-main pointer-events-auto rounded-full px-5 py-2.5 font-medium"
                >
                  이미지 추가
                </button>
                )}
                {!locked && (
                  <p className="text-sm text-[var(--text)]/45">이미지를 끌어다 놓거나 Ctrl·⌘V로 붙여넣어도 됩니다</p>
                )}
              </div>
            )}

            {textEdit && (
              <textarea
                autoFocus
                value={textEdit.value}
                onChange={(event) => setTextEdit({ ...textEdit, value: event.target.value })}
                onBlur={saveTextEdit}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    saveTextEdit();
                  }
                  if (event.key === "Escape") {
                    setTextEdit(null);
                    setTool("move");
                  }
                }}
                placeholder="텍스트 입력"
                aria-label="보드 텍스트 입력"
                maxLength={1000}
                rows={3}
                className="absolute z-20 w-60 resize-none rounded-md bg-[var(--surface-solid)] px-3 py-2 text-base leading-relaxed text-[var(--text)] outline-none ring-2 ring-[var(--text)]/60 placeholder:text-[var(--text)]/35"
                style={{
                  left: Math.max(8, textEdit.pos.x * view.scale + view.x),
                  top: Math.max(8, textEdit.pos.y * view.scale + view.y),
                }}
              />
            )}
          </div>

          {/* 실행 취소 / 다시 실행 */}
          <div className="absolute left-3 top-3 flex gap-1 rounded-full bg-[var(--surface-solid)]/95 p-1 shadow-lg">
            <button
              type="button"
              aria-label="실행 취소 (⌘Z)"
              disabled={locked || undoStack.length === 0}
              onClick={undo}
              className="flex h-9 w-9 items-center justify-center rounded-full disabled:opacity-35"
            >
              <Undo2 size={17} aria-hidden />
            </button>
            <button
              type="button"
              aria-label="다시 실행 (⇧⌘Z)"
              disabled={locked || redoStack.length === 0}
              onClick={redo}
              className="flex h-9 w-9 items-center justify-center rounded-full disabled:opacity-35"
            >
              <Redo2 size={17} aria-hidden />
            </button>
          </div>

          {/* 확대·축소 */}
          <div className="absolute right-3 top-3 flex items-center gap-0.5 rounded-full bg-[var(--surface-solid)]/95 p-1 shadow-lg">
            <button
              type="button"
              aria-label="축소"
              onClick={() => zoomCenter(0.8)}
              className="flex h-9 w-9 items-center justify-center rounded-full"
            >
              <Minus size={17} aria-hidden />
            </button>
            <button
              type="button"
              aria-label="100%로 보기"
              onClick={() => setView((v) => ({ ...v, scale: 1 }))}
              className="min-w-14 rounded-full px-1 text-sm font-medium tabular-nums"
            >
              {Math.round(view.scale * 100)}%
            </button>
            <button
              type="button"
              aria-label="확대"
              onClick={() => zoomCenter(1.25)}
              className="flex h-9 w-9 items-center justify-center rounded-full"
            >
              <Plus size={17} aria-hidden />
            </button>
            <button
              type="button"
              aria-label="화면에 맞춤 (⇧1)"
              onClick={fitAll}
              className="flex h-9 w-9 items-center justify-center rounded-full"
            >
              <Maximize2 size={16} aria-hidden />
            </button>
          </div>

          {/* 그림 레이어 패널: 획마다 레이어 하나, 눈으로 껐다 켠다 */}
          {layersOpen && (
            <section
              aria-label="그림 레이어"
              className="motion-pop absolute bottom-36 right-3 z-20 max-h-[60%] w-64 max-w-[calc(100%-1.5rem)] overflow-y-auto rounded-xl bg-[var(--surface-solid)]/97 p-3 shadow-xl sm:bottom-40"
            >
              <div className="flex items-center gap-2 px-1">
                <Layers size={16} aria-hidden className="text-[var(--text)]/70" />
                <h2 className="flex-1 text-sm font-medium">그림 레이어</h2>
                <span className="text-xs text-[var(--text)]/45">{drawingCount}개</span>
                <button
                  type="button"
                  aria-label="그림 레이어 패널 닫기"
                  onClick={() => setLayersOpen(false)}
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--text)]/10 text-[var(--text)]/70"
                >
                  <X size={14} aria-hidden />
                </button>
              </div>
              {drawings.length === 0 ? (
                <p className="px-1 py-4 text-sm text-[var(--text)]/50">레이어 없음</p>
              ) : (
                <ul className="mt-2 space-y-0.5">
                  {drawings
                    .slice()
                    .reverse()
                    .map((layer) => {
                      const name = `그림 ${drawings.findIndex((d) => d.id === layer.id) + 1}`;
                      return (
                        <li
                          key={layer.id}
                          className={`flex items-center gap-2 rounded-xl px-2 py-1.5 ${
                            selected.includes(layer.id) ? "bg-[var(--text)]/20" : ""
                          } ${layer.visible ? "" : "opacity-45"}`}
                        >
                          <span
                            aria-hidden
                            className="h-3.5 w-3.5 shrink-0 rounded-full border border-[var(--text)]/25"
                            style={{ backgroundColor: layer.color || "#ffffff" }}
                          />
                          <button
                            type="button"
                            aria-label={`${name} 레이어 선택`}
                            disabled={locked}
                            onClick={() => setSelected(expandToGroups([layer.id]))}
                            className="min-w-0 flex-1 truncate text-left text-sm font-medium"
                          >
                            {name}
                          </button>
                          <button
                            type="button"
                            aria-label={`${name} 레이어 ${layer.visible ? "숨기기" : "보이기"}`}
                            aria-pressed={layer.visible}
                            disabled={locked}
                            onClick={() => {
                              if (layer.visible) {
                                setSelected((prev) => prev.filter((id) => id !== layer.id));
                              }
                              onToggleVisible(layer.id, !layer.visible);
                            }}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--text)]/10"
                          >
                            {layer.visible ? <Eye size={16} aria-hidden /> : <EyeOff size={16} aria-hidden />}
                          </button>
                          <button
                            type="button"
                            aria-label={`${name} 레이어 삭제`}
                            disabled={locked}
                            onClick={() => {
                              setSelected((prev) => prev.filter((id) => id !== layer.id));
                              onDelete(layer.id);
                            }}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text)]/50"
                          >
                            <Trash2 size={15} aria-hidden />
                          </button>
                        </li>
                      );
                    })}
                </ul>
              )}
            </section>
          )}

          {/* 하단 도구바: 캔버스 아래 가운데에 떠 있고, 색 팔레트·메뉴는 위로 열린다 */}
          <div className="absolute bottom-safe-offset-4 left-1/2 z-20 flex max-w-[calc(100%-1rem)] -translate-x-1/2 flex-col-reverse items-center gap-2">
            <div
              role="toolbar"
              aria-label="보드 도구"
              className="flex items-center gap-0.5 rounded-xl bg-[var(--surface-solid)]/95 p-1 shadow-xl sm:gap-1 sm:p-1.5"
            >
              {tools.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-label={label}
                  aria-pressed={tool === id}
                  title={label}
                  disabled={locked}
                  onClick={() => setTool(id)}
                  className={`flex h-9 w-8 shrink-0 items-center min-[420px]:w-9 justify-center rounded-xl disabled:opacity-35 sm:h-11 sm:w-11 ${
                    tool === id && !locked ? "glass-main" : "text-[var(--text)]/85"
                  }`}
                >
                  <Icon size={19} aria-hidden />
                </button>
              ))}
              <span aria-hidden className="mx-0.5 h-7 w-px bg-[var(--text)]/15" />
              <button
                type="button"
                aria-label="정렬"
                aria-expanded={alignOpen}
                title="정렬"
                disabled={locked}
                onClick={() => {
                  setAlignOpen((open) => !open);
                  setLayersOpen(false);
                }}
                className={`flex h-9 w-8 shrink-0 items-center min-[420px]:w-9 justify-center rounded-xl disabled:opacity-35 sm:h-11 sm:w-11 ${
                  alignOpen ? "glass-main" : "text-[var(--text)]/85"
                }`}
              >
                <LayoutGrid size={19} aria-hidden />
              </button>
              <button
                type="button"
                aria-label={`그림 레이어 ${drawingCount}개 ${layersOpen ? "닫기" : "보기"}`}
                aria-expanded={layersOpen}
                title="그림 레이어"
                onClick={() => {
                  setLayersOpen((open) => !open);
                  setAlignOpen(false);
                }}
                className={`relative flex h-9 w-8 shrink-0 items-center min-[420px]:w-9 justify-center rounded-xl sm:h-11 sm:w-11 ${
                  layersOpen ? "glass-main" : "text-[var(--text)]/85"
                }`}
              >
                <Layers size={19} aria-hidden />
                {drawingCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[11px] font-semibold text-[var(--on-accent)]">
                    {drawingCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                aria-label="이미지 추가"
                title="이미지 추가"
                disabled={addingImage || locked}
                onClick={() => fileRef.current?.click()}
                className="flex h-9 w-8 shrink-0 items-center justify-center rounded-xl text-[var(--text)]/85 disabled:opacity-50 min-[420px]:w-9 sm:h-11 sm:w-11"
              >
                <ImagePlus size={19} aria-hidden />
              </button>
              <span aria-hidden className="mx-0.5 h-7 w-px bg-[var(--text)]/15" />
              {/* 단축키: 마우스를 올리면(터치에서는 누르면) 위에 뜬다 */}
              <div
                className="relative"
                onMouseEnter={() => setShortcutsOpen(true)}
                onMouseLeave={() => setShortcutsOpen(false)}
              >
                <button
                  type="button"
                  aria-label="단축키 보기"
                  aria-expanded={shortcutsOpen}
                  title="단축키"
                  onClick={() => setShortcutsOpen(true)}
                  onFocus={() => setShortcutsOpen(true)}
                  onBlur={() => setShortcutsOpen(false)}
                  className={`flex h-9 w-8 shrink-0 items-center justify-center rounded-xl min-[420px]:w-9 sm:h-11 sm:w-11 ${
                    shortcutsOpen ? "glass-main" : "text-[var(--text)]/85"
                  }`}
                >
                  <CircleHelp size={19} aria-hidden />
                </button>
                {shortcutsOpen && (
                  <div
                    role="tooltip"
                    aria-label="보드 단축키"
                    className="absolute bottom-full right-0 z-30 mb-3 w-72 max-w-[calc(100vw-1.5rem)] rounded-xl bg-[var(--surface-solid)]/97 p-3.5 shadow-xl"
                  >
                    <p className="text-sm font-medium">단축키</p>
                    <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-[13px] leading-snug">
                      {(
                        [
                          ["선택 / 손 / 텍스트", "V / H / T"],
                          ["사각형 / 화살표 / 연필", "R / L / P"],
                          ["복사 / 붙여넣기", "Ctrl·⌘ C / V"],
                          ["복제", "Ctrl·⌘ D"],
                          ["그룹 묶기 / 풀기", "Ctrl·⌘ G / ⇧G"],
                          ["전체 선택", "Ctrl·⌘ A"],
                          ["실행 취소 / 다시 실행", "Ctrl·⌘ Z / ⇧Z"],
                          ["삭제", "Delete"],
                          ["앞으로 / 뒤로", "] / ["],
                          ["조금씩 이동 (⇧는 10)", "방향키"],
                          ["화면 맞춤 / 선택 맞춤", "⇧1 / ⇧2"],
                          ["확대·축소 / 100%", "Ctrl·⌘ + − 0"],
                          ["선택 해제", "Esc"],
                        ] as const
                      ).map(([label, key]) => (
                        <div key={label} className="contents">
                          <dt className="text-[var(--text)]/65">{label}</dt>
                          <dd>
                            <kbd className="rounded-md bg-[var(--text)]/10 px-1.5 py-0.5 font-sans text-xs font-medium text-[var(--text)]/90">
                              {key}
                            </kbd>
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <p className="mt-2.5 border-t border-[var(--text)]/10 pt-2.5 text-[13px] leading-snug text-[var(--text)]/65">
                      이미지·텍스트는 끌어다 놓거나 붙여넣으면 놓은 자리에 들어갑니다.
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* 연필 색·굵기 / 도형 색 */}
            {(tool === "pen" || tool === "rect" || tool === "arrow") && !alignOpen && !shortcutsOpen && (
              <div className="flex items-center gap-1.5 rounded-full bg-[var(--surface-solid)]/95 px-2.5 py-1.5 shadow-lg">
                {(tool === "pen" ? PEN_COLORS : SHAPE_COLORS).map((color) => {
                  const active = tool === "pen" ? penColor === color : shapeColor === color;
                  return (
                    <button
                      key={color}
                      type="button"
                      aria-label={`${tool === "pen" ? "연필" : "도형"} 색 ${color}`}
                      aria-pressed={active}
                      onClick={() => (tool === "pen" ? setPenColor(color) : setShapeColor(color))}
                      className={`h-6 min-h-0 w-6 shrink-0 rounded-full border ${active ? "border-[var(--text)] ring-2 ring-[var(--text)]/70" : "border-[var(--text)]/25"}`}
                      style={{ backgroundColor: color }}
                    />
                  );
                })}
                {tool === "pen" && (
                  <>
                    <span aria-hidden className="mx-0.5 h-5 w-px bg-[var(--text)]/15" />
                    {PEN_WIDTHS.map((width) => (
                      <button
                        key={width}
                        type="button"
                        aria-label={`연필 굵기 ${width}`}
                        aria-pressed={penWidth === width}
                        onClick={() => setPenWidth(width)}
                        className={`flex h-7 w-7 items-center justify-center rounded-full ${
                          penWidth === width ? "bg-[var(--text)]" : "bg-[var(--text)]/10"
                        }`}
                      >
                        <span
                          aria-hidden
                          className={`rounded-full ${
                            penWidth === width ? "bg-[var(--bg)]" : "bg-[var(--text)]"
                          }`}
                          style={{ width: width + 2, height: width + 2 }}
                        />
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}

            {/* 정렬 메뉴 */}
            {alignOpen && (
              <div
                role="menu"
                aria-label="정렬"
                className="motion-pop absolute bottom-full left-1/2 z-30 mb-2 w-72 max-w-[calc(100vw-1.5rem)] -translate-x-1/2 rounded-xl bg-[var(--surface-solid)]/97 p-3 shadow-xl"
              >
                <p className="px-1 text-xs text-[var(--text)]/50">
                  {selected.length >= 2
                    ? `${selected.length}개 선택됨`
                    : "맞출 항목을 2개 이상 선택하세요"}
                </p>
                <div className="mt-2 grid grid-cols-3 gap-1">
                  {(
                    [
                      ["left", "왼쪽", AlignStartVertical],
                      ["centerX", "가운데", AlignCenterVertical],
                      ["right", "오른쪽", AlignEndVertical],
                      ["top", "위", AlignStartHorizontal],
                      ["centerY", "세로 가운데", AlignCenterHorizontal],
                      ["bottom", "아래", AlignEndHorizontal],
                    ] as const
                  ).map(([mode, label, Icon]) => (
                    <button
                      key={mode}
                      type="button"
                      role="menuitem"
                      aria-label={`${label} 정렬`}
                      disabled={selected.length < 2}
                      onClick={() => {
                        align(mode);
                        setAlignOpen(false);
                      }}
                      className="flex flex-col items-center gap-1 rounded-xl bg-[var(--text)]/5 px-1 py-2 text-xs font-medium disabled:opacity-35"
                    >
                      <Icon size={18} aria-hidden />
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={tidyAll}
                  disabled={canvasItems.length < 2}
                  className="glass-main mt-2 flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-semibold disabled:opacity-40"
                >
                  <LayoutGrid size={16} aria-hidden /> 전체 가지런히 정렬
                </button>
              </div>
            )}
          </div>

          {/* 선택했을 때만 뜨는 편집 바: 하단 도구바(와 색 팔레트) 위에 뜬다 */}
          {selected.length > 0 && !locked && (
            <div
              className="motion-pop absolute bottom-36 left-1/2 z-20 flex max-w-[calc(100%-1rem)] -translate-x-1/2 flex-nowrap items-center gap-0.5 overflow-x-auto rounded-full bg-[var(--surface-solid)]/75 px-1.5 py-1 shadow-lg backdrop-blur-md [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0 [&>*]:whitespace-nowrap sm:bottom-40"
            >
              <span className="px-1.5 text-xs text-[var(--text)]/55">{selected.length}개 선택</span>
              <button type="button" onClick={copySelected} className="rounded-full px-1.5 py-1 text-sm font-medium">
                복사
              </button>
              <button type="button" onClick={() => void duplicateSelected()} className="rounded-full px-1.5 py-1 text-sm font-medium">
                복제
              </button>
              {selectedItems.length === 1 &&
                selectedItems[0]?.kind === "memo" &&
                soleUrl(selectedItems[0].text) && (
                  <button
                    type="button"
                    aria-label="선택한 링크 열기"
                    onClick={() =>
                      window.open(soleUrl(selectedItems[0]!.text)!, "_blank", "noopener,noreferrer")
                    }
                    className="flex items-center gap-1 rounded-full px-1.5 py-1 text-sm font-medium"
                  >
                    <ExternalLink size={14} aria-hidden /> 열기
                  </button>
                )}
              {selectedItems.length === 1 && selectedItems[0]?.kind === "image" && (
                selectedItems[0].id === thumbnailItemId ? (
                  <span className="flex items-center gap-1 rounded-full px-1.5 py-1 text-sm font-medium text-[var(--text)]/55">
                    <Check size={14} strokeWidth={3} aria-hidden /> 썸네일 지정됨
                  </span>
                ) : (
                  <button
                    type="button"
                    aria-label="선택한 이미지를 작품 썸네일로 지정"
                    onClick={() => onSetThumbnail(selectedItems[0]!.id)}
                    className="flex items-center gap-1 rounded-full px-1.5 py-1 text-sm font-medium"
                  >
                    <ImagePlus size={14} aria-hidden /> 썸네일로
                  </button>
                )
              )}
              {canGroup && (
                <button
                  type="button"
                  onClick={groupSelected}
                  className="flex items-center gap-1 rounded-full px-1.5 py-1 text-sm font-medium"
                >
                  <Group size={15} aria-hidden /> 그룹 묶기
                </button>
              )}
              {canUngroup && (
                <button
                  type="button"
                  onClick={ungroupSelected}
                  className="flex items-center gap-1 rounded-full px-1.5 py-1 text-sm font-medium"
                >
                  <Ungroup size={15} aria-hidden /> 그룹 해제
                </button>
              )}
              <button
                type="button"
                aria-label="앞으로 가져오기"
                title="앞으로 가져오기"
                onClick={() => reorder(true)}
                className="flex items-center rounded-full px-1.5 py-1"
              >
                <BringToFront size={17} aria-hidden />
              </button>
              <button
                type="button"
                aria-label="뒤로 보내기"
                title="뒤로 보내기"
                onClick={() => reorder(false)}
                className="flex items-center rounded-full px-1.5 py-1"
              >
                <SendToBack size={17} aria-hidden />
              </button>
              {selectedItems.some((i) => i.kind === "shape" || i.kind === "drawing") && (
                <>
                  <span aria-hidden className="mx-0.5 h-5 w-px bg-[var(--text)]/15" />
                  {SHAPE_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      aria-label={`색 바꾸기 ${color}`}
                      onClick={() => {
                        setShapeColor(color);
                        selectedItems
                          .filter((i) => i.kind === "shape" || i.kind === "drawing")
                          .forEach((i) => onColor(i.id, color));
                      }}
                      className="h-6 min-h-0 w-6 shrink-0 rounded-full border border-[var(--text)]/25"
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </>
              )}
              <button
                type="button"
                aria-label="선택한 항목 삭제"
                title="삭제"
                onClick={deleteSelected}
                className="flex items-center rounded-full px-1.5 py-1 text-[var(--danger)]"
              >
                <Trash2 size={17} aria-hidden />
              </button>
            </div>
          )}

          {downloadMsg && (
            <p
              role="status"
              className="motion-pop absolute bottom-36 left-1/2 z-40 -translate-x-1/2 whitespace-nowrap rounded-full bg-[var(--surface-solid)]/95 px-4 py-2 text-sm font-medium shadow-lg sm:bottom-40"
            >
              {downloadMsg}
            </p>
          )}

          {/* 끌어다 놓는 중 안내 */}
          {dropActive && !locked && (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-3 z-40 flex items-center justify-center rounded-xl border-2 border-dashed border-[var(--text)]/80 bg-black/45"
            >
              <p className="flex items-center gap-2 rounded-full bg-[var(--surface-solid)]/95 px-4 py-2 text-sm font-medium shadow-lg">
                <ImagePlus size={17} aria-hidden className="text-[var(--text)]" />
                놓으면 보드에 추가됩니다
              </p>
            </div>
          )}
        </div>

        {/* 메모 사이드바: 모바일에서는 오른쪽에서 밀려 나오고 다시 들어가며,
            컴퓨터에서는 오른쪽에 붙은 패널로 캔버스 옆에 선다. */}
        <aside
          aria-label="적어둔 메모"
          aria-hidden={!memoOpen}
          inert={!memoOpen}
          className={`absolute inset-y-0 right-0 z-30 flex w-[min(20rem,85vw)] shrink-0 flex-col border-l border-[var(--text)]/10 bg-[var(--bg)] shadow-2xl transition-[transform,visibility] duration-300 ease-out motion-reduce:transition-none md:static md:z-auto md:w-80 md:shadow-none lg:w-96 ${
            memoOpen
              ? "visible translate-x-0"
              : "pointer-events-none invisible translate-x-full md:hidden"
          }`}
        >
            <div className="flex items-center gap-2 px-4 pb-1 pt-3">
              <StickyNote size={17} aria-hidden className="text-[var(--text)]/70" />
              <h2 className="flex-1 text-[17px] font-medium">메모</h2>
              <span className="text-sm text-[var(--text)]/45">{memos.length}개</span>
              <button
                type="button"
                aria-label="메모 패널 숨기기"
                onClick={() => setMemoOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--surface-solid)] text-[var(--text)]/70"
              >
                <X size={15} aria-hidden />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
              {note.trim() && (
                <section aria-label="작품 메모" className="mb-1 border-b border-[var(--text)]/10 py-3.5">
                  <p className="mb-1 text-xs font-medium text-[var(--text)]/45">작품 메모</p>
                  <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-[var(--text)]/95">{note}</p>
                </section>
              )}
              {memos.length === 0 ? (
                <p className="py-6 text-center text-sm text-[var(--text)]/45">메모 없음</p>
              ) : (
                <ul className="space-y-2.5 pb-1">
                  {memos.map((memo) => (
                    <li key={memo.id} className="relative border-b border-[var(--text)]/10 py-3.5 pr-10">
                      {memo.pinned && (
                        <p className="mb-1 flex items-center gap-1 text-xs font-medium text-[var(--text)]/70">
                          <Pin size={12} aria-hidden /> 고정
                        </p>
                      )}
                      <button
                        type="button"
                        aria-label="보드에서 이 메모 선택"
                        disabled={locked}
                        onClick={() => setSelected(expandToGroups([memo.id]))}
                        className="block w-full text-left"
                      >
                        {soleUrl(memo.text) ? (
                          <LinkCard url={soleUrl(memo.text)!} variant="compact" />
                        ) : (
                          <span className="block whitespace-pre-wrap text-[15px] leading-relaxed text-[var(--text)]/95">
                            {memo.text}
                          </span>
                        )}
                        <span className="mt-1.5 block text-xs text-[var(--text)]/40">
                          {new Date(memo.createdAt).toLocaleDateString("ko-KR", {
                            month: "short",
                            day: "numeric",
                          })}
                        </span>
                      </button>
                      {!locked && (
                        <button
                          type="button"
                          aria-label="메모 삭제"
                          onClick={() => onDelete(memo.id)}
                          className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-full text-[var(--text)]/40"
                        >
                          <Trash2 size={15} aria-hidden />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {!locked && (
            <form
              aria-label="메모 적기"
              className="border-t border-[var(--text)]/10 px-4 pb-safe pt-3"
              onSubmit={(event) => {
                event.preventDefault();
                const text = memoText.trim();
                if (!text) return;
                onAddMemo(text, centerPos());
                setMemoText("");
              }}
            >
              <div className="flex items-end gap-2 pb-3">
                <textarea
                  value={memoText}
                  onChange={(event) => setMemoText(event.target.value)}
                  placeholder="메모 적기"
                  aria-label="메모 적기"
                  maxLength={1000}
                  rows={2}
                  className="min-w-0 flex-1 resize-none rounded-xl bg-[var(--surface-solid)] px-3.5 py-2.5 text-[15px] leading-relaxed text-[var(--text)] outline-none placeholder:text-[var(--text)]/35"
                />
                <button
                  type="submit"
                  disabled={!memoText.trim()}
                  className="glass-main shrink-0 rounded-lg px-4 py-2.5 text-sm font-semibold disabled:opacity-40"
                >
                  추가
                </button>
              </div>
            </form>
            )}
        </aside>
      </div>
      )}

      {/* 일괄 다운로드 확인: 누르자마자 받지 않고 한 번 물어본다 */}
      {downloadConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="이미지 일괄 다운로드 확인"
          className="motion-fade absolute inset-0 z-50 flex items-center justify-center bg-black/60 px-6"
          onClick={() => setDownloadConfirmOpen(false)}
        >
          <div
            className="motion-pop w-full max-w-sm rounded-xl bg-[var(--surface-solid)] p-6 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 className="text-lg font-medium">이미지 {imageCount}장을 내려받을까요?</h2>
            <p className="mt-2 leading-relaxed text-[var(--text)]/60">
              보드 안 이미지를 ZIP 파일 하나로 묶어 다운로드합니다.
            </p>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => setDownloadConfirmOpen(false)}
                className="flex-1 rounded-lg bg-[var(--surface-alt)] py-3 font-semibold"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => {
                  setDownloadConfirmOpen(false);
                  void downloadAllImages();
                }}
                className="glass-main flex-1 rounded-lg py-3 font-semibold"
              >
                다운로드
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
