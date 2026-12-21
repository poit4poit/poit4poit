import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { bytesToBase64 } from "@hatch/space-sdk/client";
import { Check, GripVertical, Link2, Pencil, Plus, X } from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { encodeCanvasImage } from "./image";
// 공식 로고 글리프 (로컬 자산). 아는 사이트만 로고를 쓰고, 나머지는 첫 글자 타일.
import youtubeLogo from "./assets/youtube.svg";
import instagramLogo from "./assets/instagram.svg";
import artstationLogo from "./assets/artstation.svg";
import xLogo from "./assets/x.svg";

const FIELDS = actionFields<typeof Actions>();

type Branding = ApiResponse<typeof api, "getState">["branding"];
type Draft = {
  displayName: string;
  role: string;
  tagline: string;
  links: string[];
};

type Platform = {
  key: string;
  label: string;
  hosts: string[];
  logo: string;
  build: (id: string) => string;
};

// 아는 사이트는 아이디만 입력하면 주소가 자동으로 완성된다.
const PLATFORMS: Platform[] = [
  {
    key: "youtube",
    label: "YouTube",
    hosts: ["youtube.com", "youtu.be"],
    logo: youtubeLogo,
    build: (id) => `https://youtube.com/@${id}`,
  },
  {
    key: "instagram",
    label: "Instagram",
    hosts: ["instagram.com"],
    logo: instagramLogo,
    build: (id) => `https://instagram.com/${id}`,
  },
  {
    key: "artstation",
    label: "ArtStation",
    hosts: ["artstation.com"],
    logo: artstationLogo,
    build: (id) => `https://artstation.com/${id}`,
  },
  {
    key: "x",
    label: "X",
    hosts: ["x.com", "twitter.com"],
    logo: xLogo,
    build: (id) => `https://x.com/${id}`,
  },
];
const RESERVED_SEGMENTS = new Set([
  "p", "reel", "reels", "explore", "stories", "watch", "shorts", "channel",
  "home", "search", "notifications", "messages", "settings", "login",
]);

function hrefOf(url: string) {
  const trimmed = url.trim();
  if (!trimmed) return null;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}
function hostOf(url: string) {
  const href = hrefOf(url);
  if (!href) return "";
  try {
    return new URL(href).hostname.replace(/^www\./, "");
  } catch {
    return url.trim();
  }
}
function displayUrl(url: string) {
  return url.trim().replace(/^https?:\/\//, "").replace(/\/$/, "");
}
function platformOf(url: string) {
  const host = hostOf(url).toLowerCase();
  return PLATFORMS.find((k) => k.hosts.some((h) => host === h || host.endsWith(`.${h}`)));
}
function logoOf(url: string) {
  return platformOf(url)?.logo;
}

/** 프로필 주소면 플랫폼과 아이디로 나눈다. 영상·게시물 주소는 나누지 않는다. */
function parseProfileLink(url: string): { platform: Platform; id: string } | null {
  const platform = platformOf(url);
  const href = hrefOf(url);
  if (!platform || !href) return null;
  let pathname = "";
  try {
    pathname = new URL(href).pathname;
  } catch {
    return null;
  }
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length > 1) return null;
  let id = segments[0] ?? "";
  try {
    id = decodeURIComponent(id);
  } catch {
    /* 그대로 쓴다 */
  }
  if (platform.key === "youtube") {
    if (id && !id.startsWith("@")) return null;
    id = id.slice(1);
  } else if (id.startsWith("@")) {
    id = id.slice(1);
  }
  if (RESERVED_SEGMENTS.has(id.toLowerCase())) return null;
  if (id && !/^[\w.]+$/.test(id)) return null;
  return { platform, id };
}

function cleanId(value: string) {
  return value.trim().replace(/^@+/, "").replace(/\s+/g, "");
}

/** 입력칸에 보여줄 값: 아는 사이트 프로필이면 아이디만, 아니면 주소 전체 */
function linkInputValue(url: string) {
  return parseProfileLink(url)?.id ?? url;
}

/** 아이디만 입력해도 전체 주소로 만든다. 전체 주소를 붙여넣어도 아이디를 뽑아 정리한다. */
function applyLinkInput(currentUrl: string, input: string) {
  const pasted = parseProfileLink(input);
  if (pasted && /[./]/.test(input.trim())) return pasted.platform.build(pasted.id);
  const current = parseProfileLink(currentUrl);
  if (current && !input.includes("/")) return current.platform.build(cleanId(input));
  return input;
}

/** 링크 썸네일: 아는 사이트는 로고, 그 외는 도메인 첫 글자 타일 */
function LinkThumb({ url }: { url: string }) {
  const logo = logoOf(url);
  if (logo) {
    return (
      <img
        src={logo}
        alt=""
        aria-hidden
        className="block h-6 w-6 rounded-md sm:h-[26px] sm:w-[26px] lg:h-7 lg:w-7"
        style={{ boxShadow: "inset 0 0 0 1px rgb(128 128 128 / 0.28)" }}
      />
    );
  }
  const letter = (hostOf(url).charAt(0) || "?").toUpperCase();
  return (
    <span
      aria-hidden
      className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--surface-alt)] text-sm font-bold sm:h-[26px] sm:w-[26px] lg:h-7 lg:w-7"
      style={{ boxShadow: "inset 0 0 0 1px rgb(128 128 128 / 0.28)" }}
    >
      {letter}
    </span>
  );
}

async function compressAvatar(file: File): Promise<{ dataBase64: string; mimeType: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("이미지를 읽지 못했습니다."));
      el.src = url;
    });
    const size = 512;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("이미지를 변환하지 못했습니다.");
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    context.drawImage(
      img,
      (img.naturalWidth - side) / 2,
      (img.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      size,
      size,
    );
    const { blob, mimeType } = await encodeCanvasImage(canvas, context, 0.88);
    return { dataBase64: bytesToBase64(new Uint8Array(await blob.arrayBuffer())), mimeType };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const inputClass = "w-full rounded-lg bg-[var(--surface-alt)] px-3.5 py-2.5 outline-none";

/**
 * 작업 탭 위쪽 개인 프로필: 이름·직책·좌우명과 링크만 한눈에 본다.
 * 링크는 어떤 주소든 개수 제한 없이 계속 추가할 수 있고, 수정도 여기서 바로 한다.
 */
export function ProfileCard({
  branding,
  onNotice,
  headerAside,
  footer,
}: {
  branding: Branding;
  onNotice: (text: string, kind?: "info" | "error") => void;
  // 이름 줄 오른쪽에 넣는 내용 (날짜)
  headerAside?: ReactNode;
  // 카드 아래쪽 구분선 아래, 링크 아이콘 오른쪽에 넣는 내용 (작업 시간)
  footer?: ReactNode;
}) {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [formError, setFormError] = useState("");
  const [focusLink, setFocusLink] = useState<number | null>(null);
  const [draggingLink, setDraggingLink] = useState<number | null>(null);
  const dragRef = useRef<{ index: number; startY: number; rowHeight: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const editing = draft !== null;
  const view: Draft = draft ?? {
    displayName: branding.displayName,
    role: branding.role,
    tagline: branding.tagline,
    links: branding.links.map((l) => l.url),
  };

  const save = useMutation({
    mutationFn: (next: Draft) =>
      api.updateBranding({
        displayName: next.displayName,
        role: next.role,
        tagline: next.tagline,
        links: next.links.map((url) => ({ url })),
        colorMint: branding.colorMint,
        colorBlack: branding.colorBlack,
        colorWhite: branding.colorWhite,
        colorGrey: branding.colorGrey,
      }),
    onSuccess: () => {
      setFocusLink(null);
      setDraft(null);
      setFormError("");
      onNotice("프로필을 저장했습니다.");
    },
    onError: (error) => setFormError(error.message),
    onSettled: invalidate,
  });
  const setAvatar = useMutation({
    mutationFn: (args: { dataBase64: string; mimeType: string }) =>
      api.setBrandingAvatar(args),
    onSuccess: (_r, args) =>
      onNotice(args.dataBase64 ? "프로필 사진을 바꿨습니다." : "기본 프로필 사진으로 되돌렸습니다."),
    onError: (error) => onNotice(error.message, "error"),
    onSettled: invalidate,
  });

  const startEdit = () => {
    setFormError("");
    setDraft({
      displayName: branding.displayName,
      role: branding.role,
      tagline: branding.tagline,
      links: branding.links.map((l) => l.url),
    });
  };
  const patch = (next: Partial<Draft>) =>
    setDraft((prev) => (prev ? { ...prev, ...next } : prev));
  const patchLink = (index: number, input: string) =>
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            links: prev.links.map((l, i) => (i === index ? applyLinkInput(l, input) : l)),
          }
        : prev,
    );
  const removeLink = (index: number) =>
    setDraft((prev) =>
      prev ? { ...prev, links: prev.links.filter((_, i) => i !== index) } : prev,
    );
  const addLink = (url: string) => {
    setFocusLink(view.links.length);
    setDraft((prev) => (prev ? { ...prev, links: [...prev.links, url] } : prev));
  };
  const moveLink = (from: number, to: number) =>
    setDraft((prev) => {
      if (!prev || to < 0 || to >= prev.links.length || from === to) return prev;
      const links = [...prev.links];
      const [moved] = links.splice(from, 1);
      if (moved === undefined) return prev;
      links.splice(to, 0, moved);
      return { ...prev, links };
    });
  // 손잡이를 끌어 순서 변경 (터치·마우스). 키보드 방향키로도 움직인다.
  const onHandlePointerDown = (index: number) => (event: PointerEvent<HTMLButtonElement>) => {
    const row = event.currentTarget.closest("[data-link-row]");
    const rowHeight = (row?.getBoundingClientRect().height ?? 48) + 8;
    dragRef.current = { index, startY: event.clientY, rowHeight };
    setDraggingLink(index);
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onHandlePointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const steps = Math.round((event.clientY - drag.startY) / drag.rowHeight);
    if (!steps) return;
    const target = Math.max(0, Math.min(view.links.length - 1, drag.index + steps));
    if (target === drag.index) return;
    moveLink(drag.index, target);
    drag.startY += (target - drag.index) * drag.rowHeight;
    drag.index = target;
    setDraggingLink(target);
  };
  const endLinkDrag = () => {
    dragRef.current = null;
    setDraggingLink(null);
  };
  const onHandleKeyDown = (index: number) => (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      moveLink(index, index - 1);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      moveLink(index, index + 1);
    }
  };
  const submit = () => {
    if (!draft) return;
    if (!draft.displayName.trim()) {
      setFormError("이름을 입력해 주세요.");
      return;
    }
    save.mutate({
      displayName: draft.displayName.trim(),
      role: draft.role.trim(),
      tagline: draft.tagline.trim(),
      links: draft.links
        .map((l) => l.trim())
        .filter((l) => {
          if (!l) return false;
          const parsed = parseProfileLink(l);
          return !(parsed && !parsed.id);
        }),
    });
  };
  const closeEdit = () => {
    setDraft(null);
    setFormError("");
    setFocusLink(null);
  };
  // 수정 창은 화면 가운데에 뜨는 모달이다. Esc로도 닫힌다.
  useEffect(() => {
    if (!editing) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") closeEdit();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editing]);
  const onPickAvatar = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      setAvatar.mutate(await compressAvatar(file));
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "이미지를 올리지 못했습니다.", "error");
    }
  };

  return (
    <>
    <section
      aria-label="내 프로필"
      className="rounded-xl bg-[var(--today-card)] px-4 py-4 shadow-[var(--card-shadow)] sm:px-5 sm:py-5 lg:px-6"
    >
      <div className="flex min-w-0 items-center gap-3.5 sm:gap-4">
        {branding.avatarUrl ? (
          <img
            src={branding.avatarUrl}
            alt={`${view.displayName} 프로필 사진`}
            className="h-11 w-11 shrink-0 rounded-full object-cover ring-1 ring-[var(--border)]/60 sm:h-12 sm:w-12 lg:h-14 lg:w-14"
          />
        ) : (
          <span
            aria-hidden
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold ring-1 ring-[var(--border)]/60 sm:h-12 sm:w-12 sm:text-base lg:h-14 lg:w-14 lg:text-lg"
            style={{ backgroundColor: branding.colorMint, color: "#050505" }}
          >
            {view.displayName.slice(0, 2)}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1">
            <h2 className="truncate text-[17px] font-bold leading-tight tracking-[-0.01em] sm:text-lg lg:text-xl">
              {view.displayName}
            </h2>
            {!editing && (
              <button
                type="button"
                onClick={startEdit}
                aria-label="프로필 수정"
                className="flex h-7 min-h-0 w-7 shrink-0 items-center justify-center rounded-full p-0 text-[var(--dim)] hover:bg-[var(--surface-alt)] hover:text-[var(--text)]"
              >
                <Pencil size={14} aria-hidden />
              </button>
            )}
          </div>
          {view.role && <p className="mt-0.5 truncate text-[13px] font-medium leading-snug text-[var(--text)]/80 lg:text-sm">{view.role}</p>}
          {view.tagline && <p className="mt-0.5 truncate text-[13px] leading-snug text-[var(--dim)] lg:text-sm">{view.tagline}</p>}
        </div>
        {headerAside && <div className="ml-auto shrink-0 pl-3 text-right">{headerAside}</div>}
      </div>

      {/* 아래 왼쪽은 링크 아이콘, 오른쪽은 작업 시간(footer) */}
      {(footer || view.links.length > 0) && (
        <div className="-mx-4 mt-4 flex flex-nowrap items-center justify-between gap-3 border-t border-[var(--border)] px-4 pt-3.5 sm:-mx-5 sm:px-5 lg:-mx-6 lg:px-6">
          {view.links.length > 0 ? (
            <ul className="flex min-w-0 flex-wrap items-center gap-2" aria-label="링크">
              {view.links.map((url, index) => {
                const href = hrefOf(url);
                if (!href) return null;
                return (
                  <li key={`${url}-${index}`}>
                    <a
                      href={href}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`${displayUrl(url)} 열기`}
                      title={displayUrl(url)}
                      className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-[var(--surface-alt)] transition-colors hover:bg-[var(--border)]/50 sm:h-10 sm:w-10"
                    >
                      <LinkThumb url={url} />
                    </a>
                  </li>
                );
              })}
            </ul>
          ) : (
            <span aria-hidden />
          )}
          {footer}
        </div>
      )}
    </section>

    {editing && (
      <div
        className="motion-fade fixed inset-0 z-40 flex items-center justify-center bg-black/45 px-4 pb-safe-offset-24 pt-safe-offset-4"
        role="dialog"
        aria-modal="true"
        aria-label="프로필 수정"
        onClick={(event) => {
          if (event.target === event.currentTarget) closeEdit();
        }}
      >
        <div className="motion-pop max-h-full w-full max-w-md overflow-y-auto rounded-xl bg-[var(--surface-solid)] p-5 shadow-[0_8px_32px_rgb(0_0_0/0.24)]">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">프로필 수정</h2>
            <button
              type="button"
              aria-label="닫기"
              onClick={closeEdit}
              className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--dim)]"
            >
              <X size={20} aria-hidden />
            </button>
          </div>
        <div className="mt-3 space-y-2.5">
          {formError && <p className="text-sm font-medium text-[var(--danger)]">{formError}</p>}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={setAvatar.isPending}
              className="bg-[var(--surface-alt)] rounded-lg px-3 py-1 text-sm font-medium disabled:opacity-60"
            >
              {setAvatar.isPending ? "올리는 중…" : "프로필 사진 변경"}
            </button>
            {branding.avatarUrl && (
              <button
                type="button"
                onClick={() => setAvatar.mutate({ dataBase64: "", mimeType: "image/jpeg" })}
                className="bg-[var(--surface-alt)] rounded-lg px-3 py-1 text-sm font-medium text-[var(--dim)]"
              >
                기본으로
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              aria-label="프로필 사진 파일 선택"
              className="hidden"
              onChange={onPickAvatar}
            />
          </div>
          <div className="grid gap-2.5">
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-[var(--dim)]">이름</span>
            <input
              aria-label="이름"
              {...FIELDS.updateBranding.displayName}
              value={view.displayName}
              onChange={(e) => patch({ displayName: e.target.value })}
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-[var(--dim)]">직책</span>
            <input
              aria-label="직책"
              {...FIELDS.updateBranding.role}
              value={view.role}
              onChange={(e) => patch({ role: e.target.value })}
              placeholder="예: 3D 캐릭터 아티스트"
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-[var(--dim)]">좌우명</span>
            <input
              aria-label="좌우명"
              {...FIELDS.updateBranding.tagline}
              value={view.tagline}
              onChange={(e) => patch({ tagline: e.target.value })}
              placeholder="좌우명 (선택)"
              className={inputClass}
            />
          </label>
          </div>
          <div>
            <span className="mb-1 flex items-center gap-1 text-sm font-medium text-[var(--dim)]">
              <Link2 size={14} aria-hidden /> 링크
            </span>
            <p className="mb-2 text-xs text-[var(--dim)]">
              링크 주소를 붙여넣으면 됩니다. 왼쪽 손잡이를 끌어 순서를 바꿀 수 있습니다.
            </p>
            <div className="grid gap-2">
              {view.links.map((url, index) => {
                const parsed = parseProfileLink(url);
                return (
                  <div
                    key={index}
                    data-link-row
                    className={`flex items-center gap-1.5 ${
                      draggingLink === index ? "opacity-60" : ""
                    }`}
                  >
                    <button
                      type="button"
                      aria-label={`링크 ${index + 1} 순서 변경`}
                      title="끌어서 순서 변경"
                      onPointerDown={onHandlePointerDown(index)}
                      onPointerMove={onHandlePointerMove}
                      onPointerUp={endLinkDrag}
                      onPointerCancel={endLinkDrag}
                      onKeyDown={onHandleKeyDown(index)}
                      className="flex h-10 w-7 shrink-0 touch-none cursor-grab items-center justify-center rounded-lg text-[var(--dim)] active:cursor-grabbing"
                    >
                      <GripVertical size={16} aria-hidden />
                    </button>
                    <LinkThumb url={url} />
                    <input
                      aria-label={
                        parsed
                          ? `${parsed.platform.label} 아이디`
                          : `링크 ${index + 1} 주소`
                      }
                      {...FIELDS.updateBranding.links.url}
                      autoFocus={index === focusLink}
                      value={linkInputValue(url)}
                      onChange={(e) => patchLink(index, e.target.value)}
                      placeholder={
                        parsed ? `${parsed.platform.label} 아이디만 입력` : "링크 주소 붙여넣기"
                      }
                      className="min-w-0 flex-1 rounded-lg bg-[var(--surface-alt)] px-3 py-2 text-sm outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => removeLink(index)}
                      aria-label={`링크 ${index + 1} 삭제`}
                      className="bg-[var(--surface-alt)] flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[var(--dim)]"
                    >
                      <X size={15} aria-hidden />
                    </button>
                  </div>
                );
              })}
              <button
                type="button"
                onClick={() => addLink("")}
                aria-label="링크 추가하기"
                className="bg-[var(--surface-alt)] flex w-full items-center justify-center gap-1 rounded-lg px-3 py-2 text-sm font-semibold"
              >
                <Plus size={14} aria-hidden /> 추가하기
              </button>
            </div>
          </div>
        </div>
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={submit}
            disabled={save.isPending}
            className="glass-main flex flex-1 items-center justify-center gap-1 rounded-lg px-3 py-2 text-sm font-semibold hover:bg-[var(--accent-hover)] disabled:opacity-60"
          >
            <Check size={14} aria-hidden /> {save.isPending ? "저장 중…" : "저장"}
          </button>
          <button
            type="button"
            onClick={closeEdit}
            className="bg-[var(--surface-alt)] flex-1 rounded-lg px-3 py-2 text-sm font-semibold"
          >
            취소
          </button>
        </div>
        </div>
      </div>
    )}
    </>
  );
}
