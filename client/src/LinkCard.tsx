import { useEffect, useState } from "react";
import {
  ClipboardList,
  ExternalLink,
  Figma,
  FileText,
  FolderOpen,
  Github,
  Globe,
  Instagram,
  Link2,
  Pencil,
  Presentation,
  Sheet,
  Youtube,
} from "lucide-react";
import { api } from "./api";

/**
 * 주소만 있는 글(글쓰기 블록·보드 메모)을 제목+주소 카드로 보여준다.
 * 제목은 서버 액션(getLinkPreview)으로 페이지에서 가져오고,
 * 못 가져오면 서비스 이름(Google 프레젠테이션 등)으로 대신한다.
 * 저장되는 글은 주소 원문 그대로라 마크다운·복사는 바뀌지 않는다.
 */

export interface LinkPreview {
  title: string;
  description: string;
  siteName: string;
}

const EMPTY: LinkPreview = { title: "", description: "", siteName: "" };
const memoryCache = new Map<string, LinkPreview>();
const CACHE_KEY = "poit-link-preview-v1";
const CACHE_TTL = 7 * 24 * 60 * 60 * 1000;

/** 글 전체가 주소 하나뿐이면 그 주소를, 아니면 null을 돌려준다. */
export function soleUrl(text: string): string | null {
  const trimmed = text.trim();
  if (!/^https?:\/\/\S+$/.test(trimmed)) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:" ? trimmed : null;
  } catch {
    return null;
  }
}

/** 글 전체가 [제목](주소) 하나뿐이면 제목과 주소를 돌려준다. */
export function soleMarkdownLink(text: string): { title: string; url: string } | null {
  const match = text.trim().match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
  if (!match) return null;
  return { title: match[1] ?? "", url: match[2] ?? "" };
}

function readStoredCache(url: string): LinkPreview | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const all = JSON.parse(raw) as Record<string, { at: number; preview: LinkPreview }>;
    const hit = all[url];
    if (!hit || Date.now() - hit.at > CACHE_TTL) return null;
    return hit.preview;
  } catch {
    return null;
  }
}

function storeCache(url: string, preview: LinkPreview) {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const all = (raw ? JSON.parse(raw) : {}) as Record<
      string,
      { at: number; preview: LinkPreview }
    >;
    all[url] = { at: Date.now(), preview };
    // 오래된 것부터 버려 200개까지만 남긴다.
    const entries = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 200);
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // 저장 공간이 없으면 메모리 캐시만 쓴다.
  }
}

async function fetchPreview(url: string): Promise<LinkPreview> {
  const cached = memoryCache.get(url) ?? readStoredCache(url);
  if (cached) {
    memoryCache.set(url, cached);
    return cached;
  }
  try {
    const preview = await api.getLinkPreview({ url });
    memoryCache.set(url, preview);
    if (preview.title) storeCache(url, preview);
    return preview;
  } catch {
    memoryCache.set(url, EMPTY);
    return EMPTY;
  }
}

/** 제목을 못 가져왔을 때 쓰는 서비스 이름과 아이콘. */
function fallbackFor(url: URL): { title: string; Icon: typeof Globe } {
  const host = url.hostname.replace(/^www\./, "");
  const path = url.pathname;
  if (host === "docs.google.com") {
    if (path.startsWith("/presentation")) return { title: "Google 프레젠테이션", Icon: Presentation };
    if (path.startsWith("/document")) return { title: "Google 문서", Icon: FileText };
    if (path.startsWith("/spreadsheets")) return { title: "Google 스프레드시트", Icon: Sheet };
    if (path.startsWith("/forms")) return { title: "Google 설문지", Icon: ClipboardList };
    return { title: "Google 문서", Icon: FileText };
  }
  if (host === "drive.google.com") return { title: "Google 드라이브", Icon: FolderOpen };
  if (host === "youtube.com" || host === "youtu.be" || host === "m.youtube.com")
    return { title: "YouTube 영상", Icon: Youtube };
  if (host === "instagram.com") return { title: "Instagram", Icon: Instagram };
  if (host === "github.com") return { title: "GitHub", Icon: Github };
  if (host === "figma.com") return { title: "Figma", Icon: Figma };
  if (host === "artstation.com") return { title: "ArtStation", Icon: Globe };
  if (host === "x.com" || host === "twitter.com") return { title: "X", Icon: Globe };
  if (host.endsWith("notion.site") || host === "notion.so") return { title: "Notion", Icon: FileText };
  // 주소 끝부분이 읽을 수 있는 이름이면 그걸 제목으로 쓴다.
  const last = decodeURIComponent(path.split("/").filter(Boolean).pop() ?? "")
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/[-_]+/g, " ")
    .trim();
  if (last && /[a-zA-Z가-힣]/.test(last) && last.length >= 3 && !/^[0-9a-f ]+$/i.test(last)) {
    return { title: last, Icon: Link2 };
  }
  return { title: host, Icon: Globe };
}

// 가져온 제목이 서비스 이름뿐이거나 로그인 화면이면 폴백이 낫다.
const GENERIC_TITLES = new Set([
  "google slides",
  "google docs",
  "google sheets",
  "google forms",
  "google drive",
  "google 계정",
  "sign in - google accounts",
  "google accounts",
  "youtube",
  "instagram",
  "x",
]);

export function LinkCard({
  url,
  givenTitle,
  variant = "doc",
  onEdit,
}: {
  url: string;
  /** [제목](주소)처럼 제목이 이미 있으면 그 제목을 쓴다. */
  givenTitle?: string;
  /** doc: 누르면 열리고 연필로 편집 · board: 끌 수 있고 아이콘으로 열기 · compact: 목록용(버튼 없음) */
  variant?: "doc" | "board" | "compact";
  onEdit?: () => void;
}) {
  const [preview, setPreview] = useState<LinkPreview>(
    () => memoryCache.get(url) ?? readStoredCache(url) ?? EMPTY,
  );
  useEffect(() => {
    if (givenTitle) return;
    let alive = true;
    void fetchPreview(url).then((next) => {
      if (alive) setPreview(next);
    });
    return () => {
      alive = false;
    };
  }, [url, givenTitle]);

  let parsed: URL | null = null;
  try {
    parsed = new URL(url);
  } catch {
    parsed = null;
  }
  if (!parsed) return <span className="break-all">{url}</span>;

  const fallback = fallbackFor(parsed);
  const fetched =
    preview.title && !GENERIC_TITLES.has(preview.title.trim().toLowerCase())
      ? preview.title
      : "";
  const title = givenTitle || fetched || fallback.title;
  const description =
    preview.description && preview.description !== title ? preview.description : "";
  const address = `${parsed.hostname.replace(/^www\./, "")}${parsed.pathname === "/" ? "" : parsed.pathname}`;
  const Icon = fallback.Icon;

  const inner = (
    <>
      <span
        aria-hidden
        className={`flex shrink-0 items-center justify-center rounded-lg bg-[var(--text)]/[0.06] text-[var(--text)]/70 ${
          variant === "compact" ? "h-9 w-9" : "h-10 w-10"
        }`}
      >
        <Icon size={variant === "compact" ? 17 : 19} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={`block font-medium leading-snug text-[var(--text)] ${
            variant === "compact" ? "line-clamp-2 text-[14.5px]" : "line-clamp-2 text-[15px]"
          }`}
        >
          {title}
        </span>
        {description && variant !== "compact" && (
          <span className="mt-0.5 line-clamp-2 block text-[13px] leading-snug text-[var(--text)]/55">
            {description}
          </span>
        )}
        <span className="mt-1 block truncate text-[12.5px] leading-snug text-[var(--text)]/45">
          {address}
        </span>
      </span>
    </>
  );

  const cardClass =
    "flex items-start gap-3 rounded-xl border border-[var(--text)]/12 bg-[var(--surface-solid)] p-3.5 text-left";

  if (variant === "compact") {
    return <span className={`${cardClass} p-3`}>{inner}</span>;
  }

  if (variant === "board") {
    return (
      <div className={`${cardClass} relative shadow-[0_8px_20px_rgb(0_0_0/0.18)]`}>
        {inner}
        <button
          type="button"
          aria-label="링크 열기"
          title="링크 열기"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            window.open(url, "_blank", "noopener,noreferrer");
          }}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text)]/55 hover:bg-[var(--text)]/10 hover:text-[var(--text)]"
        >
          <ExternalLink size={15} aria-hidden />
        </button>
      </div>
    );
  }

  return (
    <div className="group/link relative">
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        aria-label={`${title} 열기`}
        onClick={(event) => event.stopPropagation()}
        className={`${cardClass} motion-card hover:border-[var(--text)]/30`}
      >
        {inner}
        <ExternalLink
          size={15}
          aria-hidden
          className="mt-1 shrink-0 text-[var(--text)]/40"
        />
      </a>
      {onEdit && (
        <button
          type="button"
          aria-label="주소 편집"
          title="주소 편집"
          onClick={(event) => {
            event.stopPropagation();
            onEdit();
          }}
          className="absolute bottom-2 right-2 flex h-7 min-h-0 w-7 items-center justify-center rounded-md bg-[var(--surface-solid)] text-[var(--text)]/55 opacity-0 shadow-sm ring-1 ring-[var(--text)]/10 transition-opacity hover:text-[var(--text)] focus-visible:opacity-100 group-hover/link:opacity-100 [@media(hover:none)]:opacity-70"
        >
          <Pencil size={13} aria-hidden />
        </button>
      )}
    </div>
  );
}
