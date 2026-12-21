import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim, bytesToBase64 } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import {
AlertCircle,
ArrowLeft,
ArrowRight,
ArrowUpRight,
CalendarDays,
Check,
ChevronLeft,
ChevronRight,
Clock,
Copy,
Download,
Flag,
Flame,
FlaskConical,
GripVertical,
Hash,
Image as ImageIcon,
ImagePlus,
LayoutGrid,
List,
MonitorSmartphone,
Moon,
Pencil,
Play,
Plus, Search,
SearchX,
Settings,
Share2,
WifiOff,
Square,
Sun,
Trash2,
UserRound,
X
} from "lucide-react";
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { exportTestData, importTestData, isTestMode, setTestMode } from "./testMode";
import { RefBoard } from "./RefBoard";
import { BugReportSection } from "./BugReport";
import { ProfileCard } from "./ProfileCard";
import { CategoryTag, kindHashtag } from "./tags";
import { encodeCanvasImage } from "./image";

const FIELDS = actionFields<typeof Actions>();

type State = ApiResponse<typeof api, "getState">;
type Project = State["projects"][number];
type PlanId = State["plan"];
type Billing = State["billing"];
type Tab = "work" | "calendar" | "account";
type ThemeChoice = "light" | "system" | "dark";
type Status = Project["status"];

const KINDS = ["3D 캐릭터", "일러스트", "게임 프로젝트", "기타"];
// 카테고리 등록 때 고르는 해시태그 색
const CATEGORY_COLORS: Array<[string, string]> = [
  ["#2b6cb0", "파랑"],
  ["#0f766e", "청록"],
  ["#2f7d5c", "초록"],
  ["#b7791f", "노랑"],
  ["#c05621", "주황"],
  ["#bf3f74", "분홍"],
  ["#9b2c5c", "자홍"],
  ["#6a4fc4", "보라"],
  ["#4a5568", "회색"],
];
const STATUS_LABEL: Record<Status, string> = { idea: "아이디어", doing: "진행 중", done: "완성" };

const PLANS: Array<{
  id: PlanId;
  name: string;
  monthly: number;
  yearlyPerMonth: number;
  features: string[];
  limits: { projects: number; storageBytes: number; images: number };
}> = [
  {
    id: "free",
    name: "Free",
    monthly: 0,
    yearlyPerMonth: 0,
    features: ["작품 3개", "저장공간 300MB"],
    limits: { projects: 3, storageBytes: 300 * 1024 * 1024, images: Infinity },
  },
  {
    id: "standard",
    name: "Standard",
    monthly: 3900,
    yearlyPerMonth: 3100,
    features: ["작품 10개", "저장공간 5GB", "버전 기록 30일"],
    limits: { projects: 10, storageBytes: 5 * 1024 * 1024 * 1024, images: Infinity },
  },
  {
    id: "pro",
    name: "Pro",
    monthly: 6900,
    yearlyPerMonth: 5500,
    features: ["작품 무제한", "저장공간 50GB", "버전 기록 90일", "게스트 초대 3명"],
    limits: { projects: Infinity, storageBytes: 50 * 1024 * 1024 * 1024, images: Infinity },
  },
  {
    id: "studio",
    name: "Studio",
    monthly: 14900,
    yearlyPerMonth: 11900,
    features: ["작품 무제한", "저장공간 200GB", "버전 기록 1년", "게스트 초대 무제한"],
    limits: { projects: Infinity, storageBytes: 200 * 1024 * 1024 * 1024, images: Infinity },
  },
];

function won(n: number) {
  return `${n.toLocaleString("ko-KR")}원`;
}
function fmtDateKo(iso: string) {
  const d = new Date(iso);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}
function fmtBytes(bytes: number) {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)}KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)}GB`;
}
/** 작업 시간은 숫자만으로 02:30 형식으로 쓴다. 합계가 하루를 넘어도 시간은 그대로 센다. */
function fmtMinutes(min: number) {
  const total = Math.max(0, Math.round(min));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
/** 요약용 작업 시간: 03:10이 아니라 3시간 10분으로 쓴다. */
function fmtDuration(min: number) {
  const total = Math.max(0, Math.round(min));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}분`;
  if (m === 0) return `${h}시간`;
  return `${h}시간 ${m}분`;
}
function fmtClock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}
function dday(deadline: string | null) {
  if (!deadline) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${deadline}T00:00:00`);
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}
// 알림 설정 같은 켜기/끄기 값은 이 기기에 저장한다.
function loadBoolPref(key: string, fallback: boolean) {
  try {
    const saved = window.localStorage.getItem(key);
    return saved === null ? fallback : saved === "1";
  } catch {
    return fallback;
  }
}
function saveBoolPref(key: string, value: boolean) {
  try {
    window.localStorage.setItem(key, value ? "1" : "0");
  } catch {
    // 저장 못 해도 이번 화면에는 적용된다.
  }
}
function progress(p: Project) {
  if (!p.stages.length) return 0;
  return Math.round((p.stages.filter((s) => s.done).length / p.stages.length) * 100);
}

/**
 * 카드·목록 제목: 올리면 박스가 뜨고, 누르면 그 자리에서 바로 고친다.
 * Enter나 바깥을 누르면 저장, Esc는 취소. 빈 제목은 원래대로 되돌린다.
 */
function EditableProjectTitle({
  title,
  className = "",
  onSave,
  onEmpty,
}: {
  title: string;
  className?: string;
  onSave: (title: string) => Promise<unknown>;
  onEmpty: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const [shown, setShown] = useState(title);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelling = useRef(false);

  // 다른 곳(상세 수정 등)에서 바뀐 제목을 따라간다. 고치는 중에는 건드리지 않는다.
  useEffect(() => {
    if (!editing) setShown(title);
  }, [title, editing]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const commit = () => {
    if (cancelling.current) {
      cancelling.current = false;
      setEditing(false);
      setDraft(shown);
      return;
    }
    const next = draft.trim();
    setEditing(false);
    if (!next) {
      setDraft(shown);
      onEmpty();
      return;
    }
    if (next === shown) return;
    const prev = shown;
    setShown(next);
    setDraft(next);
    void onSave(next).catch(() => {
      setShown(prev);
      setDraft(prev);
    });
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      inputRef.current?.blur();
    } else if (e.key === "Escape") {
      cancelling.current = true;
      inputRef.current?.blur();
    }
  };

  if (editing) {
    return (
      <input
        ref={inputRef}
        {...FIELDS.renameProject.title}
        aria-label="작품 제목"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
        onBlur={commit}
        className={`-mx-1.5 min-h-0 min-w-0 flex-1 rounded-md bg-[var(--surface-solid)] px-1.5 py-0.5 shadow-[inset_0_0_0_2px_var(--accent-mark)] ${className}`}
      />
    );
  }
  return (
    <button
      type="button"
      aria-label={`${shown} 이름 변경`}
      title="클릭해서 이름 변경"
      onClick={(e) => {
        e.stopPropagation();
        setDraft(shown);
        setEditing(true);
      }}
      className={`-mx-1.5 min-h-0 min-w-0 flex-1 cursor-text truncate rounded-md px-1.5 py-0.5 text-left transition-colors hover:bg-[var(--surface-alt)]/80 ${className}`}
    >
      {shown}
    </button>
  );
}

/** 진행도 바: 단계마다 칸이 나뉘어, 끝낸 단계만큼 색이 찬다. 완성작은 회색으로 죽인다. */
function ProgressBar({
  project,
  className = "",
}: {
  project: Project;
  className?: string;
}) {
  const finished = project.status === "done";
  return (
    <span aria-hidden className={`flex gap-1 ${className}`}>
      {project.stages.length ? (
        project.stages.map((stage) => (
          <span
            key={stage.id}
            className={`h-1 min-w-0 flex-1 rounded-full transition-colors ${
              stage.done
                ? finished
                  ? "bg-[var(--done)]"
                  : "bg-[var(--accent-mark)]"
                : "bg-[var(--surface-alt)]"
            }`}
          />
        ))
      ) : (
        <span className="h-1 flex-1 rounded-full bg-[var(--surface-alt)]" />
      )}
    </span>
  );
}

/** 피그마 협업식 아바타: 이니셜 원이 겹쳐 보인다. 색은 글라스 회색 음영만 쓴다. */
const AVATAR_SHADES = [
  "bg-white text-[#050505]",
  "bg-[#e4e6eb] text-[#050505]",
  "bg-[#d7dade] text-[#050505]",
  "bg-[#ccd0d5] text-[#050505]",
  "bg-[#f0f2f5] text-[#050505]",
];
function PersonAvatar({ seed, size = "h-7 w-7 text-[11px]" }: { seed: string; size?: string }) {
  const shade = AVATAR_SHADES[[...seed].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % AVATAR_SHADES.length];
  return (
    <span
      aria-hidden
      title={seed}
      className={`flex shrink-0 items-center justify-center rounded-full font-semibold uppercase ring-2 ring-[var(--surface-solid)] ${size} ${shade}`}
    >
      {seed.trim().slice(0, 1) || "?"}
    </span>
  );
}

async function compressImage(
  file: File,
): Promise<{ dataBase64: string; mimeType: string; size: number; transparent: boolean }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("이미지를 읽지 못했습니다."));
      el.src = url;
    });
    const max = 1600;
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("이미지를 변환하지 못했습니다.");
    // 흰 배경을 깔지 않는다. 투명한 이미지는 투명한 채로 저장된다.
    context.drawImage(img, 0, 0, canvas.width, canvas.height);
    const { blob, mimeType, transparent } = await encodeCanvasImage(canvas, context, 0.82);
    const buffer = new Uint8Array(await blob.arrayBuffer());
    return { dataBase64: bytesToBase64(buffer), mimeType, size: blob.size, transparent };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function App() {
  const queryClient = useQueryClient();
  const state = useQuery({ queryKey: ["state"], queryFn: () => api.getState({}) });
  const data = state.data;

  const [tab, setTab] = useState<Tab>("work");
  // 임시 테스터 모드: 데이터가 서버가 아니라 이 브라우저에만 따로 저장된다.
  const testMode = isTestMode();
  const toggleTestMode = () => {
    setTestMode(!testMode);
    window.location.reload();
  };
  // 하단 독은 스크롤·팝업과 상관없이 언제나 떠 있다.
  const [notice, setNoticeState] = useState<{ text: string; kind: "info" | "error" } | null>(null);
  const setNotice = (text: string, kind: "info" | "error" = "info") =>
    setNoticeState(text ? { text, kind } : null);
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);
  const [search, setSearch] = useState("");
  // 완성은 필터가 아니라 하단 섹션으로 따로 모은다.
  // 완성 섹션 순서: 저장 전 임시 순서와 끌고 있는 카드
  const [doneOrderOverride, setDoneOrderOverride] = useState<number[] | null>(null);
  const [dragDoneId, setDragDoneId] = useState<number | null>(null);
  const dragDoneStartOrder = useRef<number[] | null>(null);
  // 기본 정렬은 마감순. 마감일이 없는 작품은 뒤로 간다.
  const [sort, setSort] = useState<"recent" | "deadline" | "progress">("deadline");
  // 보기 방식: 카드가 기본이고, 목록(한 줄씩)으로도 볼 수 있다. 고른 방식은 이 기기에 남는다.
  const [viewMode, setViewMode] = useState<"card" | "list">(() => {
    try {
      return window.localStorage.getItem("poit-view-mode") === "list" ? "list" : "card";
    } catch {
      return "card";
    }
  });
  const toggleViewMode = () => {
    const next = viewMode === "card" ? "list" : "card";
    setViewMode(next);
    try {
      window.localStorage.setItem("poit-view-mode", next);
    } catch {
      // 저장 못 해도 이번 화면에는 적용된다.
    }
  };
  // 카드 더보기: 카드가 커지지 않고 화면 가운데 팝업으로 열린다.
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [stageEditing, setStageEditing] = useState(false);
  // 썸네일 지정 팝업: 보드 이미지 고르기 + 직접 올리기
  const [thumbnailPickerId, setThumbnailPickerId] = useState<number | null>(null);
  const [thumbnailUploading, setThumbnailUploading] = useState(false);
  useEffect(() => {
    if (expandedId === null && thumbnailPickerId === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (thumbnailPickerId !== null) setThumbnailPickerId(null);
      else setExpandedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expandedId, thumbnailPickerId]);
  const [form, setForm] = useState<null | {
    id: number | null;
    title: string;
    kind: string;
    status: Status;
    deadline: string;
    note: string;
  }>(null);
  const [formError, setFormError] = useState("");
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [categoryName, setCategoryName] = useState("");
  const [categoryColor, setCategoryColor] = useState("#2f7d5c");
  const [categoryError, setCategoryError] = useState("");
  const [confirm, setConfirm] = useState<null | { title: string; body: string; label: string; run: () => void }>(null);
  const [planConfirm, setPlanConfirm] = useState<PlanId | null>(null);
  // 요금제 작품 수를 넘었을 때 작품을 열거나 만들 때마다 띄우는 변경 제안 팝업
  const [planNagOpen, setPlanNagOpen] = useState(false);
  const [invite, setInvite] = useState<null | { projectId: number }>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"view" | "edit">("edit");
  const [inviteError, setInviteError] = useState("");
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [refBoardId, setRefBoardId] = useState<number | null>(null);
  const [billingSel, setBillingSel] = useState<Billing | null>(null);
  const [stageDraft, setStageDraft] = useState<Record<number, string>>({});
  const [now, setNow] = useState(Date.now());
  const [theme, setTheme] = useState<ThemeChoice>(() => {
    try {
      const saved = window.localStorage.getItem("poit-theme");
      return saved === "light" || saved === "dark" || saved === "system" ? saved : "system";
    } catch {
      return "system";
    }
  });
  // 테마(라이트·시스템·다크)는 설정에서 고르고, 글쓰기·화이트보드 안 플로팅 버튼으로도 바꾼다.
  // 글쓰기·캔버스도 같은 토큰을 써서 함께 바뀐다.
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem("poit-theme", theme);
    } catch {
      // 저장 못 해도 이번 화면에는 적용된다.
    }
  }, [theme]);
  // 시스템 설정까지 반영한 실제 다크 여부 (플로팅 버튼 아이콘·연필 기본색용)
  const [systemDark, setSystemDark] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  useEffect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  const resolvedDark = theme === "dark" || (theme === "system" && systemDark);

  // 알림 설정: 마감 임박(앱 열 때 하루 한 번)과 타이머 오래 켜짐.
  const [notifyDeadline, setNotifyDeadline] = useState(() => loadBoolPref("poit-notify-deadline", true));
  const [notifyTimer, setNotifyTimer] = useState(() => loadBoolPref("poit-notify-timer", true));
  const changeNotifyDeadline = (value: boolean) => {
    saveBoolPref("poit-notify-deadline", value);
    if (value) {
      // 다시 켜면 오늘 임박한 마감이 바로 보이게 하루 기록을 지운다.
      try {
        window.localStorage.removeItem("poit-deadline-alert-date");
      } catch {
        // 무시
      }
    }
    setNotifyDeadline(value);
  };
  const changeNotifyTimer = (value: boolean) => {
    saveBoolPref("poit-notify-timer", value);
    setNotifyTimer(value);
  };

  const activeSession = data?.sessions.find((s) => !s.endedAt) ?? null;
  // 서버 합계는 받아온 순간까지 센 값이라, 돌고 있는 타이머는 그 뒤 흐른 만큼 더한다.
  const projectTotalMinutes = (p: Project) =>
    p.totalMinutes +
    (activeSession?.projectId === p.id
      ? Math.max(0, (now - state.dataUpdatedAt) / 60000)
      : 0);
  useEffect(() => {
    if (!activeSession) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [activeSession]);

  // 마감 알림: 마감 3일 전부터(지난 것 포함) 앱을 열 때 하루 한 번만 알린다.
  useEffect(() => {
    if (!data || !notifyDeadline) return;
    const today = dateKey(new Date());
    try {
      if (window.localStorage.getItem("poit-deadline-alert-date") === today) return;
    } catch {
      // 저장소를 못 읽으면 그냥 보여준다.
    }
    const soon = data.projects
      .filter((p) => p.status !== "done")
      .map((p) => ({ project: p, left: dday(p.deadline) }))
      .filter((x): x is { project: Project; left: number } => x.left !== null && x.left <= 3)
      .sort((a, b) => a.left - b.left);
    const first = soon[0];
    if (!first) return;
    try {
      window.localStorage.setItem("poit-deadline-alert-date", today);
    } catch {
      // 무시
    }
    const when = first.left < 0 ? `${-first.left}일 지남` : first.left === 0 ? "오늘 마감" : `D-${first.left}`;
    setNotice(
      `마감 임박: ${first.project.title} (${when})${soon.length > 1 ? ` 외 ${soon.length - 1}개` : ""}`,
    );
  }, [data, notifyDeadline]);

  // 타이머 알림: 한 번 켠 타이머가 3시간을 넘기면 한 번만 알린다.
  const timerAlertedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!notifyTimer || !activeSession) return;
    const elapsed = now - new Date(activeSession.startedAt).getTime();
    if (elapsed < 3 * 3600000 || timerAlertedRef.current === activeSession.startedAt) return;
    timerAlertedRef.current = activeSession.startedAt;
    const project = data?.projects.find((p) => p.id === activeSession.projectId);
    setNotice(`「${project?.title ?? "작업"}」 타이머가 3시간 넘게 켜져 있습니다.`);
  }, [now, activeSession, notifyTimer, data]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNoticeState(null), notice.kind === "error" ? 8000 : 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });
  const onError = (error: Error) => setNotice(error.message, "error");

  const saveProject = useMutation({
    mutationFn: async () => {
      if (!form) throw new Error("폼이 닫혀 있습니다.");
      const payload = {
        title: form.title.trim(),
        kind: form.kind,
        status: form.status,
        deadline: form.deadline || null,
        note: form.note.trim(),
        isTeam: false,
      };
      return form.id ? await api.updateProject({ id: form.id, ...payload }) : await api.createProject(payload);
    },
    onSuccess: () => {
      setForm(null);
      setNotice("저장했습니다.");
    },
    onError,
    onSettled: invalidate,
  });
  const renameProject = useMutation({
    mutationFn: (args: { id: number; title: string }) => api.renameProject(args),
    onError,
    onSettled: invalidate,
  });
  const deleteProject = useMutation({
    mutationFn: (id: number) => api.deleteProject({ id }),
    onSuccess: () => setNotice("작품을 삭제했습니다."),
    onError,
    onSettled: invalidate,
  });
  const reorderDone = useMutation({
    mutationFn: (ids: number[]) => api.reorderDoneProjects({ ids }),
    onError: (error) => {
      setDoneOrderOverride(null);
      onError(error);
    },
    onSettled: invalidate,
  });
  const setThumbnailFromBoard = useMutation({
    mutationFn: (args: { projectId: number; boardItemId: number | null }) =>
      api.setProjectThumbnailFromBoard(args),
    onSuccess: (_r, args) =>
      setNotice(args.boardItemId === null ? "썸네일 지정을 풀었습니다." : "썸네일을 지정했습니다."),
    onError,
    onSettled: invalidate,
  });
  const uploadThumbnail = useMutation({
    mutationFn: (args: { projectId: number; dataBase64: string; mimeType: string }) =>
      api.uploadProjectThumbnail(args),
    onSuccess: () => setNotice("썸네일을 지정했습니다."),
    onError,
    onSettled: invalidate,
  });
  const createCategory = useMutation({
    mutationFn: (args: { name: string; color: string }) => api.createCategory(args),
    onSuccess: (created) => {
      setCategoryName("");
      setCategoryError("");
      setCategoryOpen(false);
      if (form) setForm({ ...form, kind: created.name });
      setNotice(`${kindHashtag(created.name)} 카테고리를 등록했습니다.`);
    },
    onError: (error) => setCategoryError(error.message),
    onSettled: invalidate,
  });
  const deleteCategory = useMutation({
    mutationFn: (id: number) => api.deleteCategory({ id }),
    onSuccess: () => {
      setCategoryError("");
      setNotice("카테고리를 삭제했습니다.");
    },
    onError: (error) => setCategoryError(error.message),
    onSettled: invalidate,
  });
  const toggleStage = useMutation({
    mutationFn: (args: { id: number; done: boolean }) => api.toggleStage(args),
    onError,
    onSettled: invalidate,
  });
  const addStage = useMutation({
    mutationFn: (args: { projectId: number; label: string }) => api.addStage(args),
    onSuccess: (_r, args) => setStageDraft((d) => ({ ...d, [args.projectId]: "" })),
    onError,
    onSettled: invalidate,
  });
  const deleteStage = useMutation({
    mutationFn: (id: number) => api.deleteStage({ id }),
    onError,
    onSettled: invalidate,
  });
  const startTimer = useMutation({
    mutationFn: (projectId: number) => api.startTimer({ projectId }),
    onSuccess: () => setNotice("작업 타이머를 시작했습니다."),
    onError,
    onSettled: invalidate,
  });
  const stopTimer = useMutation({
    mutationFn: () => api.stopTimer({}),
    onSuccess: ({ minutes }) => setNotice(`작업 ${fmtMinutes(minutes)} 기록했습니다.`),
    onError,
    onSettled: invalidate,
  });
  const addMemo = useMutation({
    mutationFn: (args: { projectId: number; text: string; posX?: number | null; posY?: number | null }) =>
      api.addMemo({ posX: null, posY: null, ...args }),
    onSuccess: () => setNotice("메모를 추가했습니다."),
    onError,
    onSettled: invalidate,
  });
  const addImage = useMutation({
    mutationFn: (args: {
      projectId: number;
      dataBase64: string;
      mimeType: string;
      caption: string;
      posX?: number | null;
      posY?: number | null;
    }) => api.addImage({ posX: null, posY: null, ...args }),
    onError,
    onSettled: invalidate,
  });
  const moveBoardItem = useMutation({
    mutationFn: (args: {
      id: number;
      posX: number;
      posY: number;
      sortOrder: number;
      width: number | null;
      height: number | null;
    }) => api.moveBoardItem(args),
    onError,
    onSettled: invalidate,
  });
  const addShape = useMutation({
    mutationFn: (args: {
      projectId: number;
      shape: "rect" | "arrow";
      color: string;
      posX: number;
      posY: number;
      width: number;
      height: number;
      data: string;
    }) => api.addShape(args),
    onError,
    onSettled: invalidate,
  });
  const addDrawing = useMutation({
    mutationFn: (args: {
      projectId: number;
      color: string;
      posX: number;
      posY: number;
      width: number;
      height: number;
      data: string;
    }) => api.addDrawing(args),
    onError,
    onSettled: invalidate,
  });
  const setBoardItemVisible = useMutation({
    mutationFn: (args: { id: number; visible: boolean }) => api.setBoardItemVisible(args),
    onError,
    onSettled: invalidate,
  });
  const duplicateBoardItem = useMutation({
    mutationFn: (args: { id: number; posX?: number | null; posY?: number | null; groupId?: string | null }) =>
      api.duplicateBoardItem({ offsetX: 24, offsetY: 24, posX: null, posY: null, groupId: null, ...args }),
    onError,
    onSettled: invalidate,
  });
  const setBoardItemsGroup = useMutation({
    mutationFn: (args: { ids: number[]; groupId: string | null }) => api.setBoardItemsGroup(args),
    onSuccess: (_r, args) => setNotice(args.groupId ? "그룹으로 묶었습니다." : "그룹을 풀었습니다."),
    onError,
    onSettled: invalidate,
  });
  const setBoardItemColor = useMutation({
    mutationFn: (args: { id: number; color: string }) => api.setBoardItemColor(args),
    onError,
    onSettled: invalidate,
  });
  const deleteBoardItem = useMutation({
    mutationFn: (id: number) => api.deleteBoardItem({ id }),
    onSuccess: () => setNotice("지웠습니다."),
    onError,
    onSettled: invalidate,
  });
  const setPlan = useMutation({
    mutationFn: (args: { plan: PlanId; billing: Billing }) => api.setPlan(args),
    onSuccess: (_r, args) => {
      setPlanConfirm(null);
      setNotice(`${PLANS.find((p) => p.id === args.plan)?.name ?? args.plan} 요금제로 바꿨습니다.`);
    },
    onError: (error) => {
      setPlanConfirm(null);
      setNotice(error.message);
    },
    onSettled: invalidate,
  });

  const startProTrial = useMutation({
    mutationFn: () => api.startProTrial({}),
    onSuccess: (r) => {
      setPlanNagOpen(false);
      setPlanConfirm(null);
      setNotice(`Pro 무료 체험을 시작했습니다. ${fmtDateKo(r.endsAt)}까지 쓸 수 있습니다.`);
    },
    onError: (error) => setNotice(error.message),
    onSettled: invalidate,
  });

  const setAuthProvider = useMutation({
    mutationFn: (provider: "google" | "apple" | null) => api.setAuthProvider({ provider }),
    onSuccess: (_r, provider) =>
      setNotice(provider ? `${provider === "google" ? "Google" : "Apple"} 로그인을 선택했습니다.` : "로그인 선택을 해제했습니다."),
    onError,
    onSettled: invalidate,
  });
  const deleteAllData = useMutation({
    mutationFn: () => api.deleteAllData({}),
    onSuccess: () => {
      setTab("work");
      setNotice("모든 데이터와 계정 연결을 삭제했습니다.");
    },
    onError,
    onSettled: invalidate,
  });

  const createInvite = useMutation({
    mutationFn: (args: { projectId: number; email: string; role: "view" | "edit" }) =>
      api.createInvite({ scope: "project", ...args }),
    onSuccess: ({ code }) => {
      setInviteEmail("");
      setInviteError("");
      setNotice(`초대를 만들었습니다. 초대 코드 ${code}를 친구에게 알려주세요.`);
    },
    onError: (error) => setInviteError(error.message),
    onSettled: invalidate,
  });
  const deleteInvite = useMutation({
    mutationFn: (id: number) => api.deleteInvite({ id }),
    onSuccess: () => setNotice("초대를 취소했습니다."),
    onError,
    onSettled: invalidate,
  });

  const stats = useMemo(() => {
    if (!data) return { doing: 0, done: 0, today: 0, week: 0, perProject: new Map<number, number>() };
    const startToday = new Date();
    startToday.setHours(0, 0, 0, 0);
    const startWeek = new Date(startToday);
    startWeek.setDate(startWeek.getDate() - ((startWeek.getDay() + 6) % 7));
    let today = 0;
    let week = 0;
    const perProject = new Map<number, number>();
    for (const s of data.sessions) {
      const start = new Date(s.startedAt).getTime();
      const end = s.endedAt ? new Date(s.endedAt).getTime() : now;
      const minutes = Math.max(0, (end - start) / 60000);
      perProject.set(s.projectId, (perProject.get(s.projectId) ?? 0) + minutes);
      if (start >= startToday.getTime()) today += minutes;
      if (start >= startWeek.getTime()) week += minutes;
    }
    return {
      doing: data.projects.filter((p) => p.status === "doing").length,
      done: data.projects.filter((p) => p.status === "done").length,
      today,
      week,
      perProject,
    };
  }, [data, now]);

  const matchesSearch = (p: Project, q: string) =>
    !q || `${p.title} ${p.kind} ${kindHashtag(p.kind)} ${p.note}`.toLowerCase().includes(q);

  // 위 목록은 제작할 것만. 완성은 아래 섹션으로 따로 모은다.
  const visibleProjects = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    const list = data.projects.filter(
      (p) => p.status !== "done" && matchesSearch(p, q),
    );
    if (sort === "deadline") {
      // 마감일이 같거나 둘 다 없으면 최근순(서버 순서)을 그대로 둔다.
      return [...list].sort((a, b) => {
        const da = a.deadline ?? "9999";
        const db = b.deadline ?? "9999";
        return da < db ? -1 : da > db ? 1 : 0;
      });
    }
    if (sort === "progress") return [...list].sort((a, b) => progress(b) - progress(a));
    return list;
  }, [data, search, sort]);

  // 완성 전체 순서(검색과 무관). 순서 저장은 이 전체 순서로 한다.
  const allDoneIds = useMemo(() => {
    if (!data) return [];
    const done = data.projects.filter((p) => p.status === "done");
    const sorted = [...done].sort((a, b) => a.doneSort - b.doneSort);
    if (!doneOrderOverride) return sorted.map((p) => p.id);
    const rank = new Map(doneOrderOverride.map((id, index) => [id, index]));
    return [...sorted]
      .sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity))
      .map((p) => p.id);
  }, [data, doneOrderOverride]);

  const doneProjects = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    const byId = new Map(data.projects.map((p) => [p.id, p]));
    return allDoneIds
      .map((id) => byId.get(id))
      .filter((p): p is Project => !!p && matchesSearch(p, q));
  }, [data, search, allDoneIds]);

  // 저장된 순서가 임시 순서와 같아지면 임시 순서를 비운다.
  useEffect(() => {
    if (!data || !doneOrderOverride) return;
    const saved = data.projects
      .filter((p) => p.status === "done")
      .sort((a, b) => a.doneSort - b.doneSort)
      .map((p) => p.id);
    if (
      saved.length === doneOrderOverride.length &&
      saved.every((id, index) => doneOrderOverride[index] === id)
    ) {
      setDoneOrderOverride(null);
    }
  }, [data, doneOrderOverride]);

  const applyDoneOrder = (next: number[]) => {
    setDoneOrderOverride(next);
    reorderDone.mutate(next);
  };

  // 완성 카드 앞/뒤 이동. 검색 중이어도 전체 순서에서 자리를 바꾼다.
  const moveDone = (id: number, direction: -1 | 1) => {
    const shown = doneProjects.map((p) => p.id);
    const neighbor = shown[shown.indexOf(id) + direction];
    if (neighbor === undefined) return;
    const next = allDoneIds.filter((item) => item !== id);
    next.splice(next.indexOf(neighbor) + (direction === 1 ? 1 : 0), 0, id);
    applyDoneOrder(next);
  };

  const onDoneGripDown = (event: ReactPointerEvent<HTMLButtonElement>, id: number) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragDoneStartOrder.current = allDoneIds;
    setDoneOrderOverride(allDoneIds);
    setDragDoneId(id);
  };
  const onDoneGripMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (dragDoneId === null) return;
    const target = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>("[data-done-id]");
    const targetId = target ? Number(target.dataset.doneId) : Number.NaN;
    if (!targetId || targetId === dragDoneId) return;
    setDoneOrderOverride((prev) => {
      const ids = prev ?? allDoneIds;
      const from = ids.indexOf(dragDoneId);
      const to = ids.indexOf(targetId);
      if (from < 0 || to < 0 || from === to) return prev;
      const next = [...ids];
      const [moved] = next.splice(from, 1);
      if (moved === undefined) return prev;
      next.splice(to, 0, moved);
      return next;
    });
  };
  const onDoneGripUp = () => {
    if (dragDoneId === null) return;
    setDragDoneId(null);
    const start = dragDoneStartOrder.current;
    dragDoneStartOrder.current = null;
    if (doneOrderOverride && start && doneOrderOverride.some((id, index) => start[index] !== id)) {
      reorderDone.mutate(doneOrderOverride);
    }
  };

  if (state.isPending) {
    return (
      <div className="min-h-dvh w-full text-[var(--text)]" aria-busy="true">
        <SafeAreaTopScrim backgroundColor="var(--bg)" />
        <main className="mx-auto w-full max-w-[1200px] px-5 pt-safe-offset-4 md:px-8 md:pt-8">
          <p role="status" className="sr-only">불러오는 중</p>
          <div aria-hidden className="animate-pulse">
            <div className="h-9 w-40 rounded-lg bg-[var(--surface-alt)]" />
            <div className="mt-6 grid grid-cols-4 gap-4 border-y border-[var(--border)] py-5">
              {[0, 1, 2, 3].map((i) => (
                <div key={i}>
                  <div className="h-3 w-10 rounded bg-[var(--surface-alt)]" />
                  <div className="mt-2 h-6 w-14 rounded bg-[var(--surface-alt)]" />
                </div>
              ))}
            </div>
            <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-4 lg:grid-cols-4">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="rounded-xl bg-[var(--today-card)] shadow-[var(--card-shadow)] p-4">
                  <div className="h-3 w-1/3 rounded bg-[var(--surface-alt)]" />
                  <div className="mt-3 h-5 w-4/5 rounded bg-[var(--surface-alt)]" />
                  <div className="mt-2.5 h-3 w-1/2 rounded bg-[var(--surface-alt)]" />
                  <div className="mt-5 h-1 w-full rounded-full bg-[var(--surface-alt)]" />
                </div>
              ))}
            </div>
          </div>
          <p aria-hidden className="mt-8 flex items-center justify-center gap-1.5">
            <span className="loading-dot" />
            <span className="loading-dot" />
            <span className="loading-dot" />
          </p>
        </main>
      </div>
    );
  }
  if (state.error || !data) {
    return (
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center px-6 text-center">
        <SafeAreaTopScrim backgroundColor="var(--bg)" />
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--surface-alt)] text-[var(--dim)]">
          <WifiOff size={28} aria-hidden />
        </span>
        <h1 className="mt-4 text-xl font-medium">불러오지 못했습니다</h1>
        {state.error?.message && (
          <p className="mt-3 max-w-full truncate text-xs text-[var(--dim)]">{state.error.message}</p>
        )}
        <button
          type="button"
          disabled={state.isFetching}
          onClick={() => state.refetch()}
          className="glass-main mt-5 rounded-lg px-6 py-3 font-semibold hover:bg-[var(--accent-hover)] disabled:opacity-60"
        >
          {state.isFetching ? "다시 불러오는 중…" : "다시 시도"}
        </button>
      </div>
    );
  }

  // 카테고리: 기본 + 등록한 것 + 작품에 이미 쓰인 것 순서로 모은다.
  const categoryColorByName = new Map(data.categories.map((c) => [c.name, c.color]));
  const allCategoryNames = [
    ...new Set([...KINDS, ...data.categories.map((c) => c.name), ...data.projects.map((p) => p.kind)]),
  ];
  const openCategoryDialog = () => {
    setCategoryError("");
    setCategoryOpen(true);
  };
  const billing = billingSel ?? data.billing;
  const headings: Record<Tab, string> = {
    work: "Today",
    calendar: "캘린더",
    account: "계정",
  };

  // 요금제 작품 수를 넘으면 잠그지 않는다. 작품을 열거나 만들 때마다
  // 요금제 변경 팝업을 띄우고, 닫으면 그대로 계속 쓸 수 있다.
  const currentPlan = PLANS.find((p) => p.id === data.plan) ?? PLANS[0]!;
  const projectLimit = currentPlan.limits.projects;
  const overProjectLimit = data.usage.projectCount > projectLimit;
  // 바로 상위 요금제를 건너뛰지 않고, 지금 요금제의 다음 단계만 제안한다.
  const currentPlanIndex = PLANS.findIndex((p) => p.id === currentPlan.id);
  const suggestedPlan = PLANS[currentPlanIndex + 1] ?? currentPlan;
  const openProjectBoard = (id: number) => {
    setRefBoardId(id);
    if (overProjectLimit) setPlanNagOpen(true);
  };

  const openNew = (kind = "3D 캐릭터", deadline = "") => {
    setFormError("");
    setForm({ id: null, title: "", kind, status: "doing", deadline, note: "" });
    // 지금 개수에서 하나 더 만들면 한도를 넘는 경우까지 포함해 제안한다.
    if (data.usage.projectCount >= projectLimit) setPlanNagOpen(true);
  };
  const openEdit = (p: Project) => {
    setFormError("");
    setForm({ id: p.id, title: p.title, kind: p.kind, status: p.status, deadline: p.deadline ?? "", note: p.note });
  };

  const addImagesTo = async (projectId: number, files: File[], pos?: { x: number; y: number }) => {
    for (const [index, file] of files.entries()) {
      try {
        const compressed = await compressImage(file);
        await addImage.mutateAsync({
          projectId,
          dataBase64: compressed.dataBase64,
          mimeType: compressed.mimeType,
          caption: file.name.replace(/\.[^.]+$/, ""),
          posX: pos ? pos.x + index * 28 : null,
          posY: pos ? pos.y + index * 28 : null,
        });
        setNotice(
          compressed.transparent
            ? `투명 배경 그대로 저장했습니다. ${fmtBytes(file.size)} → ${fmtBytes(compressed.size)}`
            : `이미지를 줄여서 저장했습니다. ${fmtBytes(file.size)} → ${fmtBytes(compressed.size)}`,
        );
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "이미지를 올리지 못했습니다.", "error");
        break;
      }
    }
  };

  const uploadThumbnailFile = async (projectId: number, file: File) => {
    setThumbnailUploading(true);
    try {
      const compressed = await compressImage(file);
      await uploadThumbnail.mutateAsync({
        projectId,
        dataBase64: compressed.dataBase64,
        mimeType: compressed.mimeType,
      });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "썸네일을 올리지 못했습니다.", "error");
    } finally {
      setThumbnailUploading(false);
    }
  };

  const activeTab: Tab = tab;
  const tabItems: Array<[Tab, string, typeof LayoutGrid]> = [
    ["work", "작업", LayoutGrid],
    ["calendar", "캘린더", CalendarDays],
    ["account", "계정", Settings],
  ];

  return (
    <div className="min-h-dvh w-full bg-[var(--bg)] text-[var(--text)]">
      {/* Muse식 플로팅 독: 화면 아래에서 떨어져 떠 있는 알약 모양.
          safe-area 위로 띄워 셸 탭 바에 가려지지 않고, 둘레로 콘텐츠가 비친다. */}
      <nav
        aria-label="주요 탭"
        className="pointer-events-none fixed inset-x-0 bottom-safe-offset-4 z-[55] flex justify-center px-4"
      >
        <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface-solid)] p-1.5 shadow-[0_8px_28px_rgb(0_0_0/0.16)]">
          {tabItems.map(([value, label, Icon]) => {
            const selected = activeTab === value;
            return (
              <button
                key={value}
                type="button"
                aria-label={value === "account" ? "계정 설정" : label}
                aria-current={selected ? "page" : undefined}
                onClick={() => {
                  setExpandedId(null);
                  setThumbnailPickerId(null);
                  setStageEditing(false);
                  setForm(null);
                  setCategoryOpen(false);
                  setConfirm(null);
                  setPlanConfirm(null);
                  setInvite(null);
                  setTab(value);
                }}
                title={label}
                className={`flex h-11 w-16 items-center justify-center rounded-full transition-colors duration-150 ${
                  selected
                    ? "glass-main"
                    : "text-[var(--dim)] hover:text-[var(--text)]"
                }`}
              >
                <Icon size={22} aria-hidden strokeWidth={selected ? 2.2 : 1.8} />
              </button>
            );
          })}
        </div>
      </nav>

      {/* 테마 플로팅 버튼: 글쓰기·화이트보드 창 안에서만 하단 오른쪽에 반투명하게 떠 있다.
          하단 도구바와 겹치지 않게 그 위로 올라간다. 누르면 라이트↔다크를 바로 바꾸고,
          시스템 설정은 계정 탭에서 고를 수 있다. */}
      {refBoardId !== null && (
        <button
          type="button"
          aria-label={resolvedDark ? "라이트 테마로 바꾸기" : "다크 테마로 바꾸기"}
          title={resolvedDark ? "라이트 테마로 바꾸기" : "다크 테마로 바꾸기"}
          onClick={() => setTheme(resolvedDark ? "light" : "dark")}
          className="fixed bottom-safe-offset-20 right-4 z-[70] flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)]/70 bg-[var(--surface-solid)]/70 text-[var(--text)] shadow-[0_4px_16px_rgb(0_0_0/0.14)] backdrop-blur-md transition-colors duration-300 hover:bg-[var(--surface-solid)]/90"
        >
          {resolvedDark ? (
            <Moon size={20} aria-hidden />
          ) : (
            <Sun size={20} aria-hidden />
          )}
        </button>
      )}

      {/* 모든 탭 콘텐츠 최대 너비 1200px로 통일 */}
      <main key={activeTab} className="motion-fade mx-auto w-full max-w-[1200px] px-4 pb-24 pt-safe-offset-4 sm:px-5 sm:pt-safe-offset-6 md:px-8 md:pt-10">
        {activeTab === "work" ? null : (
          <div
            className={`mb-6 pt-4 ${
              activeTab === "account" ? "mx-auto w-full max-w-[760px]" : ""
            }`}
          >
            <h1 className="text-[28px] font-bold leading-none tracking-tight">
              {headings[activeTab]}
            </h1>
          </div>
        )}
        {testMode && (
          <div className="mb-4 rounded-xl border border-[var(--border)] bg-[var(--today-card)] px-4 py-3 shadow-[var(--card-shadow)]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="flex items-center gap-1.5 text-sm font-semibold">
                <FlaskConical size={16} aria-hidden /> 임시 테스트 모드
              </span>
              <span className="flex-1" />
              <button
                type="button"
                onClick={() => {
                  exportTestData();
                  setNotice("테스터 데이터 파일을 내려받았습니다. 담당자에게 보내 주세요.");
                }}
                className="glass-main flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-semibold"
              >
                <Download size={15} aria-hidden /> 데이터 내보내기
              </button>
              <button
                type="button"
                onClick={toggleTestMode}
                className="rounded-lg bg-[var(--surface-alt)] px-3.5 py-2 text-sm font-semibold"
              >
                종료
              </button>
            </div>
            <p className="mt-1.5 text-sm text-[var(--dim)]">
              데이터는 이 브라우저에만 저장됩니다. 서버·드라이브 저장은 나중에 붙입니다.
            </p>
          </div>
        )}
        {!online && (
          <p
            role="alert"
            className="mb-4 flex items-center justify-center gap-2 rounded-lg bg-[var(--danger)] px-5 py-2.5 text-center text-sm font-semibold text-white"
          >
            <WifiOff size={16} aria-hidden /> 인터넷 연결이 끊겼습니다
          </p>
        )}
        {online && state.isFetching && (
          <p
            role="status"
            className="mb-4 flex w-fit items-center justify-center gap-2 rounded-full glass px-4 py-2 text-center text-xs font-medium text-[var(--dim)]"
          >
            <span aria-hidden className="flex items-center gap-1">
              <span className="loading-dot" />
              <span className="loading-dot" />
              <span className="loading-dot" />
            </span>
          </p>
        )}
        {notice && (
          <div
            role={notice.kind === "error" ? "alert" : "status"}
            className={`motion-pop fixed inset-x-5 bottom-safe-offset-24 z-40 mx-auto flex max-w-sm items-center gap-2 rounded-xl px-4 py-3 text-sm font-medium ${
              notice.kind === "error"
                ? "bg-[var(--danger)] text-white shadow-lg"
                : "solid-panel text-[var(--text)]"
            }`}
          >
            {notice.kind === "error" && <AlertCircle size={17} aria-hidden className="shrink-0" />}
            <span className="min-w-0 flex-1">{notice.text}</span>
            <button
              type="button"
              aria-label="알림 닫기"
              onClick={() => setNoticeState(null)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full opacity-70"
            >
              <X size={16} aria-hidden />
            </button>
          </div>
        )}

        {activeTab === "work" && (
          <>
            {/* 프로필 카드는 가로 전체 너비로 길게 둔다. 날짜는 카드 위쪽 오른쪽, 링크 아이콘은
                구분선 아래 왼쪽, 작업 시간은 그 오른쪽에 둔다.
                검색 줄은 카드 아래에 그대로 둔다. */}
            <div className="grid gap-3 sm:gap-4">
              <ProfileCard
                branding={data.branding}
                onNotice={setNotice}
                headerAside={
                  <p className="whitespace-nowrap tabular-nums">
                    {(() => {
                      const today = new Date();
                      const month = String(today.getMonth() + 1).padStart(2, "0");
                      const day = String(today.getDate()).padStart(2, "0");
                      return (
                        <>
                          <span className="text-[15px] font-bold tracking-[-0.01em] sm:text-base lg:text-lg">
                            {today.getFullYear()}.{month}.{day}
                          </span>
                          <span className="ml-1.5 text-sm font-medium text-[var(--dim)] sm:text-[15px]">
                            {"일월화수목금토"[today.getDay()]}
                          </span>
                        </>
                      );
                    })()}
                  </p>
                }
                footer={
                  <div className="flex shrink-0 items-stretch gap-4 sm:gap-5">
                    <p className="shrink-0 text-right">
                      <span className="block text-[11px] font-medium tracking-[0.02em] text-[var(--dim)] sm:text-xs">오늘</span>
                      <span className="mt-1 block whitespace-nowrap text-lg font-bold leading-none tabular-nums tracking-[-0.01em] sm:text-xl lg:text-2xl">
                        {fmtDuration(stats.today)}
                      </span>
                    </p>
                    <span aria-hidden className="w-px bg-[var(--border)]" />
                    <p className="shrink-0 text-right">
                      <span className="block text-[11px] font-medium tracking-[0.02em] text-[var(--dim)] sm:text-xs">이번 주</span>
                      <span className="mt-1 block whitespace-nowrap text-lg font-bold leading-none tabular-nums tracking-[-0.01em] sm:text-xl lg:text-2xl">
                        {fmtDuration(stats.week)}
                      </span>
                    </p>
                  </div>
                }
              />
              <div className="flex min-w-0 flex-col justify-end">

                {/* 검색은 둥근 알약 모양으로 절반만 쓰고, 카테고리·정렬·새 작품은 스퀘어 박스로 한 줄에 둔다.
                    상태 필터와 상단 공유 버튼은 없다(공유는 작품별로). */}
                <div className="flex items-center gap-2">
                  <label className="relative min-w-0 flex-1">
                    <span className="sr-only">작품 검색</span>
                    <Search size={18} aria-hidden className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--dim)]" />
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="검색"
                      className="h-11 w-full rounded-full bg-[var(--surface-alt)] py-2.5 pl-10 pr-4 text-base outline-none placeholder:text-[var(--dim)]"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={openCategoryDialog}
                    aria-label="카테고리 추가"
                    title="카테고리 추가"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-alt)]"
                  >
                    <Hash size={18} aria-hidden />
                  </button>
                  <label className="flex shrink-0 items-center text-sm text-[var(--dim)]">
                    <span className="sr-only">정렬</span>
                    <select
                      aria-label="작품 정렬"
                      value={sort}
                      onChange={(e) => setSort(e.target.value as typeof sort)}
                      className="h-11 rounded-lg bg-[var(--surface-alt)] px-1.5 font-medium text-[var(--text)] sm:px-2"
                    >
                      <option value="recent">최근순</option>
                      <option value="deadline">마감순</option>
                      <option value="progress">진행률순</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={toggleViewMode}
                    aria-label={viewMode === "card" ? "목록 보기" : "카드 보기"}
                    title={viewMode === "card" ? "목록 보기" : "카드 보기"}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-alt)]"
                  >
                    {viewMode === "card" ? <List size={18} aria-hidden /> : <LayoutGrid size={18} aria-hidden />}
                  </button>
                  <button
                    type="button"
                    aria-label="새 작품 만들기"
                    title="새 작품 만들기"
                    onClick={() => openNew()}
                    className="glass-main flex h-11 w-11 shrink-0 items-center justify-center rounded-lg transition-transform duration-200 ease-out active:scale-95 motion-reduce:transition-none"
                  >
                    <Plus size={24} strokeWidth={2.4} aria-hidden />
                  </button>
                </div>
              </div>
            </div>

            {data.projects.length === 0 ? (
              <section className="px-5 py-16 text-center">
                <h2 className="text-lg font-semibold">작품 없음</h2>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {KINDS.slice(0, 3).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => openNew(kind)}
                      className="rounded-full bg-[var(--surface-alt)] px-4 py-2 font-semibold"
                    >
                      {kind} 시작
                    </button>
                  ))}
                </div>
              </section>
            ) : visibleProjects.length === 0 && doneProjects.length === 0 ? (
              <section className="px-5 py-16 text-center" aria-label="검색 결과 없음">
                <SearchX size={32} aria-hidden className="mx-auto text-[var(--dim)]" />
                <h2 className="mt-3 text-lg font-semibold">
                  {!search.trim() ? "제작할 작품이 없습니다" : "찾는 작품이 없습니다"}
                </h2>
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="glass-main mt-5 rounded-lg px-5 py-2.5 font-semibold hover:bg-[var(--accent-hover)]"
                >
                  검색 초기화
                </button>
              </section>
            ) : (
              <section
                aria-label="작품 목록"
                className={
                  viewMode === "list"
                    ? "mt-4 flex flex-col gap-2 sm:mt-6"
                    : "mt-4 grid grid-cols-2 items-stretch gap-3 sm:mt-6 sm:grid-cols-3 md:gap-4 lg:grid-cols-4"
                }
              >
                {[...visibleProjects, ...doneProjects].flatMap((p, index) => {
                  const pct = progress(p);
                  const left = dday(p.deadline);
                  const isActive = activeSession?.projectId === p.id;
                  const finished = p.status === "done";
                  // 지정한 썸네일이 있으면 그걸, 없으면 보드 이미지를 자동으로 쓴다.
                  const previewUrl =
                    p.thumbnailUrl ??
                    data.boardItems.find(
                      (item) => item.projectId === p.id && item.kind === "image" && item.imageUrl,
                    )?.imageUrl ??
                    null;
                  // 카드에는 타이머와 마감만 숫자로 남긴다. 상태·카테고리 글자는 상세에서 본다.
                  const meta = isActive && activeSession
                    ? fmtClock(now - new Date(activeSession.startedAt).getTime())
                    : left !== null && !finished
                      ? left < 0
                        ? `${-left}일 지남`
                        : left === 0
                          ? "오늘"
                          : `D-${left}`
                      : "";
                  const doneIndex = index - visibleProjects.length;
                  const metaTone =
                    left !== null && !finished && left < 0
                      ? "font-medium text-[var(--danger)]"
                      : left !== null && !finished && left <= 3
                        ? "font-semibold text-[var(--text)]"
                        : "text-[var(--dim)]";
                  const metaContent = finished ? <Check size={15} aria-label="완성" /> : meta;
                  // 마감 임박 알림 대신 카드가 분홍빛으로 진해진다. 가까울수록 진하다.
                  const deadlineTint =
                    !finished && left !== null && left <= 3
                      ? left <= 0
                        ? "bg-[var(--deadline-0)]"
                        : left === 1
                          ? "bg-[var(--deadline-1)]"
                          : left === 2
                            ? "bg-[var(--deadline-2)]"
                            : "bg-[var(--deadline-3)]"
                      : "bg-[var(--today-card)]";
                  const openBoard = (e: ReactMouseEvent) => {
                    if ((e.target as HTMLElement).closest("button, a, input, select, textarea, label")) return;
                    // 카드를 누르면 기본으로 화이트보드(캔버스)가 열린다. 상세는 연필 버튼으로 본다.
                    openProjectBoard(p.id);
                  };
                  // 목록 보기: 썸네일·제목·상태·마감·진행도를 한 줄로 읽는다.
                  const listRow = (
                    <article
                      key={p.id}
                      data-done-id={finished ? p.id : undefined}
                      onClick={openBoard}
                      className={`min-w-0 cursor-pointer ${dragDoneId === p.id ? "opacity-50" : ""}`}
                    >
                      <div
                        className={`motion-card flex items-center gap-3 rounded-lg border border-[var(--border)]/70 px-3 py-2.5 sm:px-4 ${deadlineTint} ${finished ? "opacity-60" : ""}`}
                      >
                        {finished && (
                          <button
                            type="button"
                            aria-label={`${p.title} 끌어서 순서 바꾸기`}
                            onPointerDown={(event) => onDoneGripDown(event, p.id)}
                            onPointerMove={onDoneGripMove}
                            onPointerUp={onDoneGripUp}
                            onPointerCancel={onDoneGripUp}
                            className="-mr-1 flex h-9 min-h-0 w-6 min-w-0 shrink-0 cursor-grab touch-none items-center justify-center text-[var(--dim)] active:cursor-grabbing"
                          >
                            <GripVertical size={16} aria-hidden />
                          </button>
                        )}
                        {previewUrl ? (
                          <img
                            src={previewUrl}
                            alt={`${p.title} 썸네일`}
                            className={`h-14 w-14 shrink-0 rounded-md object-cover sm:h-16 sm:w-16 ${finished ? "grayscale" : ""}`}
                          />
                        ) : (
                          <span
                            aria-hidden
                            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md bg-[var(--surface-alt)]/60 text-[var(--dim)] sm:h-16 sm:w-16"
                          >
                            <ImageIcon size={20} strokeWidth={1.5} />
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <EditableProjectTitle
                            title={p.title}
                            className="block w-[calc(100%+0.75rem)] text-[15px] font-semibold leading-snug"
                            onSave={(title) => renameProject.mutateAsync({ id: p.id, title })}
                            onEmpty={() => setNotice("제목은 비울 수 없어요.", "error")}
                          />
                          <p className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-[var(--dim)]">
                            <CategoryTag kind={p.kind} color={categoryColorByName.get(p.kind)} />
                            <span className="shrink-0">{STATUS_LABEL[p.status]}</span>
                            {meta && <span className={`shrink-0 tabular-nums ${metaTone}`}>{meta}</span>}
                            {p.stages.length > 0 && (
                              <span className="shrink-0 tabular-nums">{pct}%</span>
                            )}
                          </p>
                          <div
                            role="progressbar"
                            aria-label={`${p.title} 진행률`}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={pct}
                            className="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-[var(--surface-alt)]"
                          >
                            <div
                              className={`h-full transition-[width] duration-300 motion-reduce:transition-none ${
                                finished ? "bg-[var(--done)]" : "bg-[var(--accent-mark)]"
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center">
                          {finished ? (
                            <button
                              type="button"
                              aria-label={`${p.title} 완성 순서 앞으로 이동`}
                              onClick={() => moveDone(p.id, -1)}
                              disabled={doneIndex <= 0}
                              className="flex h-9 min-h-0 w-7 min-w-0 items-center justify-center text-[var(--dim)] disabled:opacity-30 sm:w-9"
                            >
                              <ArrowLeft size={16} aria-hidden />
                            </button>
                          ) : isActive ? (
                            <button
                              type="button"
                              aria-label={`${p.title} 작업 종료`}
                              title="작업 종료"
                              onClick={() => stopTimer.mutate()}
                              disabled={stopTimer.isPending}
                              className="flex h-9 min-h-0 w-7 min-w-0 items-center justify-center text-[var(--accent-strong)] disabled:opacity-60 sm:w-9"
                            >
                              <Square size={14} fill="currentColor" aria-hidden />
                            </button>
                          ) : (
                            <button
                              type="button"
                              aria-label={`${p.title} 작업 시작`}
                              title="작업 시작"
                              onClick={() => startTimer.mutate(p.id)}
                              className="flex h-9 min-h-0 w-7 min-w-0 items-center justify-center text-[var(--accent-strong)] sm:w-9"
                            >
                              <Play size={16} fill="currentColor" aria-hidden />
                            </button>
                          )}
                          <button
                            type="button"
                            aria-haspopup="dialog"
                            aria-label={`${p.title} 상세 보기`}
                            title="상세"
                            onClick={() => setExpandedId(p.id)}
                            className="flex h-9 min-h-0 w-7 min-w-0 items-center justify-center text-[var(--dim)] sm:w-9"
                          >
                            <Pencil size={15} aria-hidden />
                          </button>
                          <button
                            type="button"
                            aria-label={`${p.title} 공유하기`}
                            title="공유"
                            onClick={() => {
                              setInviteError("");
                              setInvite({ projectId: p.id });
                            }}
                            className="flex h-9 min-h-0 w-7 min-w-0 items-center justify-center text-[var(--dim)] sm:w-9"
                          >
                            <Share2 size={16} aria-hidden />
                          </button>
                          {finished && (
                            <button
                              type="button"
                              aria-label={`${p.title} 완성 순서 뒤로 이동`}
                              onClick={() => moveDone(p.id, 1)}
                              disabled={doneIndex >= doneProjects.length - 1}
                              className="flex h-9 min-h-0 w-7 min-w-0 items-center justify-center text-[var(--dim)] disabled:opacity-30 sm:w-9"
                            >
                              <ArrowRight size={16} aria-hidden />
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                  const card = viewMode === "list" ? listRow : (
                    <article
                      key={p.id}
                      data-done-id={finished ? p.id : undefined}
                      onClick={openBoard}
                      className={`min-w-0 cursor-pointer ${dragDoneId === p.id ? "opacity-50" : ""}`}
                    >
                      {/* 미니멀 카드: 이미지, 제목, 아이콘 버튼, 마감 표시만 남긴다.
                          고정 높이를 없애 제목 아래 빈 공간이 생기지 않게 한다. 긴 제목은 한 줄로 자른다. */}
                      <div
                        className={`motion-card relative flex h-full flex-col overflow-hidden rounded-lg border border-[var(--border)]/70 ${deadlineTint} ${finished ? "opacity-60" : ""}`}
                      >
                        {finished && (
                          <button
                            type="button"
                            aria-label={`${p.title} 끌어서 순서 바꾸기`}
                            onPointerDown={(event) => onDoneGripDown(event, p.id)}
                            onPointerMove={onDoneGripMove}
                            onPointerUp={onDoneGripUp}
                            onPointerCancel={onDoneGripUp}
                            className="absolute left-1.5 top-1.5 z-10 flex h-8 min-h-0 min-w-0 w-7 cursor-grab touch-none items-center justify-center rounded-full bg-black/45 text-white active:cursor-grabbing sm:left-2 sm:top-2 sm:h-9 sm:w-9"
                          >
                            <GripVertical size={16} aria-hidden />
                          </button>
                        )}
                        {previewUrl ? (
                          <img
                            src={previewUrl}
                            alt={`${p.title} 썸네일`}
                            className={`aspect-[4/3] w-full shrink-0 object-cover ${finished ? "grayscale" : ""}`}
                          />
                        ) : (
                          <div
                            aria-hidden
                            className="flex aspect-[4/3] w-full shrink-0 items-center justify-center bg-[var(--surface-alt)]/60 text-[var(--dim)]"
                          >
                            <ImageIcon size={22} strokeWidth={1.5} />
                          </div>
                        )}
                        <div className="flex min-h-0 flex-1 flex-col px-3 pb-1.5 pt-2.5 sm:px-4 sm:pb-2 sm:pt-3">
                          <div className="flex items-start gap-1.5">
                            <EditableProjectTitle
                              title={p.title}
                              className="text-sm font-semibold leading-snug sm:text-[15px]"
                              onSave={(title) => renameProject.mutateAsync({ id: p.id, title })}
                              onEmpty={() => setNotice("제목은 비울 수 없어요.", "error")}
                            />
                            {(finished || meta) && (
                              <span className={`shrink-0 pt-0.5 text-xs tabular-nums sm:hidden ${metaTone}`}>
                                {metaContent}
                              </span>
                            )}
                          </div>

                          <div className="mt-1 flex items-center justify-between sm:justify-start sm:gap-0.5">
                            {finished ? (
                              <button
                                type="button"
                                aria-label={`${p.title} 완성 순서 앞으로 이동`}
                                onClick={() => moveDone(p.id, -1)}
                                disabled={doneIndex <= 0}
                                className="-ml-1.5 flex h-9 min-h-0 min-w-0 w-7 items-center justify-center sm:-ml-2 sm:w-9 text-[var(--dim)] disabled:opacity-30"
                              >
                                <ArrowLeft size={16} aria-hidden />
                              </button>
                            ) : isActive ? (
                              <button
                                type="button"
                                aria-label={`${p.title} 작업 종료`}
                                title="작업 종료"
                                onClick={() => stopTimer.mutate()}
                                disabled={stopTimer.isPending}
                                className="-ml-1.5 flex h-9 min-h-0 min-w-0 w-7 items-center justify-center sm:-ml-2 sm:w-9 text-[var(--accent-strong)] disabled:opacity-60"
                              >
                                <Square size={14} fill="currentColor" aria-hidden />
                              </button>
                            ) : (
                              <button
                                type="button"
                                aria-label={`${p.title} 작업 시작`}
                                title="작업 시작"
                                onClick={() => startTimer.mutate(p.id)}
                                className="-ml-1.5 flex h-9 min-h-0 min-w-0 w-7 items-center justify-center sm:-ml-2 sm:w-9 text-[var(--accent-strong)]"
                              >
                                <Play size={16} fill="currentColor" aria-hidden />
                              </button>
                            )}
                            <button
                              type="button"
                              aria-haspopup="dialog"
                              aria-label={`${p.title} 상세 보기`}
                              title="상세"
                              onClick={() => setExpandedId(p.id)}
                              className="flex h-9 min-h-0 min-w-0 w-7 items-center justify-center sm:w-9 text-[var(--dim)]"
                            >
                              <Pencil size={15} aria-hidden />
                            </button>
                            <button
                              type="button"
                              aria-label={`${p.title} 공유하기`}
                              title="공유"
                              onClick={() => {
                                setInviteError("");
                                setInvite({ projectId: p.id });
                              }}
                              className="flex h-9 min-h-0 min-w-0 w-7 items-center justify-center sm:w-9 text-[var(--dim)]"
                            >
                              <Share2 size={16} aria-hidden />
                            </button>
                            {finished && (
                              <button
                                type="button"
                                aria-label={`${p.title} 완성 순서 뒤로 이동`}
                                onClick={() => moveDone(p.id, 1)}
                                disabled={doneIndex >= doneProjects.length - 1}
                                className="flex h-9 min-h-0 min-w-0 w-7 items-center justify-center sm:w-9 text-[var(--dim)] disabled:opacity-30"
                              >
                                <ArrowRight size={16} aria-hidden />
                              </button>
                            )}
                            <span
                              className={`ml-auto hidden shrink-0 text-[13px] tabular-nums sm:block ${metaTone}`}
                            >
                              {metaContent}
                            </span>
                          </div>
                        </div>
                        {/* 진행바는 카드 제일 밑에 얇은 한 줄로만 둔다 */}
                        <div
                          role="progressbar"
                          aria-label={`${p.title} 진행률`}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={pct}
                          className="relative h-[2px] w-full shrink-0 bg-[var(--surface-alt)]"
                        >
                          <div
                            className={`h-full transition-[width] duration-300 motion-reduce:transition-none ${
                              finished ? "bg-[var(--done)]" : "bg-[var(--accent-mark)]"
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    </article>
                  );
                  if (!finished || doneIndex !== 0) return [card];
                  // 완성 섹션 머리말: 위 목록과 떨어뜨려 하단에 모은다.
                  return [
                    ...(visibleProjects.length === 0 && !search.trim()
                      ? [
                          <div
                            key="todo-empty"
                            className="col-span-full rounded-xl bg-[var(--today-card)] px-5 py-10 text-center text-[var(--dim)] shadow-[var(--card-shadow)]"
                          >
                            제작할 작품이 없습니다
                          </div>,
                        ]
                      : []),
                    <div
                      key="done-heading"
                      className="col-span-full flex items-baseline gap-2 px-1 pb-1 pt-5 sm:pt-6"
                    >
                      <h2 className="text-base font-bold sm:text-lg">완성</h2>
                      <span className="text-sm tabular-nums text-[var(--dim)]">{doneProjects.length}개</span>
                    </div>,
                    card,
                  ];
                })}
              </section>
            )}

            {expandedId !== null && (() => {
              const detail = data.projects.find((item) => item.id === expandedId);
              if (!detail) return null;
              // 메모 속 링크는 주소 그대로 보여주지 않고 버튼으로만 둔다.
              const links = detail.note.match(/https?:\/\/[^\s]+/g) ?? [];
              const noteText = detail.note
                .replace(/https?:\/\/[^\s]+/g, "")
                .replace(/\n{2,}/g, "\n")
                .trim();
              const closeDetail = () => {
                setExpandedId(null);
                setStageEditing(false);
              };
              const autoThumbnailUrl =
                data.boardItems.find(
                  (item) => item.projectId === detail.id && item.kind === "image" && item.imageUrl,
                )?.imageUrl ?? null;
              const currentThumbnailUrl = detail.thumbnailUrl ?? autoThumbnailUrl;
              const thumbnailSource = detail.thumbnailUrl
                ? detail.thumbnailBoardItemId
                  ? "보드에서 지정함"
                  : "직접 올린 이미지"
                : autoThumbnailUrl
                  ? "자동"
                  : "없음";
              return (
                <div
                  className="motion-fade fixed inset-0 z-40 flex items-center justify-center p-4 pb-safe-offset-28 pt-safe-offset-4"
                  role="dialog"
                  aria-modal="true"
                  aria-label={`${detail.title} 상세 보기`}
                >
                  <button
                    type="button"
                    aria-label="닫기"
                    onClick={closeDetail}
                    className="absolute inset-0 h-full w-full cursor-default bg-black/45"
                  />
                  <div className="motion-pop relative max-h-full w-full max-w-lg overflow-y-auto rounded-xl bg-[var(--surface-solid)] p-6 shadow-2xl">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="truncate text-xl font-semibold">{detail.title}</h2>
                        <p className="mt-1 flex items-center gap-1.5 text-sm text-[var(--dim)]">
                          <span className="shrink-0">{STATUS_LABEL[detail.status]}</span>
                          <CategoryTag kind={detail.kind} color={categoryColorByName.get(detail.kind)} large />
                          {detail.deadline ? <span className="truncate">{`마감 ${detail.deadline}`}</span> : null}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label="상세 보기 닫기"
                        onClick={closeDetail}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface-alt)]"
                      >
                        <X size={17} aria-hidden />
                      </button>
                    </div>

                    <div className="mt-4 flex items-center gap-3">
                      <ProgressBar project={detail} className="flex-1" />
                      <span className="shrink-0 text-xs tabular-nums text-[var(--dim)]">
                        {detail.stages.filter((stage) => stage.done).length}/{detail.stages.length} · {progress(detail)}%
                      </span>
                    </div>
                    <p className="mt-2 text-sm tabular-nums text-[var(--dim)]">
                      작업 시간 합계 {fmtMinutes(projectTotalMinutes(detail))}
                      {activeSession?.projectId === detail.id ? " · 작업 중" : ""}
                    </p>

                    <div className="mt-4 flex items-center gap-3">
                      {currentThumbnailUrl ? (
                        <img
                          src={currentThumbnailUrl}
                          alt={`${detail.title} 현재 썸네일`}
                          className="aspect-[4/3] w-20 shrink-0 rounded-lg object-cover"
                        />
                      ) : (
                        <span className="flex aspect-[4/3] w-20 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-alt)] text-[var(--dim)]">
                          <ImageIcon size={20} aria-hidden />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">썸네일</p>
                        <p className="text-sm text-[var(--dim)]">{thumbnailSource}</p>
                      </div>
                      <button
                        type="button"
                        aria-haspopup="dialog"
                        aria-label={`${detail.title} 썸네일 ${detail.thumbnailUrl ? "변경" : "지정"}`}
                        onClick={() => setThumbnailPickerId(detail.id)}
                        className="glass-chip shrink-0 rounded-lg px-3.5 py-2 text-sm font-semibold"
                      >
                        {detail.thumbnailUrl ? "변경" : "지정"}
                      </button>
                    </div>

                    {(noteText || links.length > 0) && (
                      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        {noteText && <p className="whitespace-pre-wrap text-sm text-[var(--dim)]">{noteText}</p>}
                        {links.map((url) => (
                          <a
                            key={url}
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 text-sm font-medium text-[var(--accent-strong)]"
                          >
                            {url.includes("artstation.com") ? "ArtStation에서 보기" : "링크 열기"}
                            <ArrowUpRight size={15} aria-hidden />
                          </a>
                        ))}
                      </div>
                    )}

                    <ul className="mt-4 divide-y divide-[var(--border)] border-y border-[var(--border)]">
                      {detail.stages.map((stage) => (
                        <li key={stage.id} className="flex items-center gap-2">
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={stage.done}
                            aria-label={`${detail.title} 단계 ${stage.label} 완료`}
                            onClick={() => toggleStage.mutate({ id: stage.id, done: !stage.done })}
                            className="group flex min-w-0 flex-1 items-center gap-3 rounded-lg py-2.5 text-left"
                          >
                            <span
                              aria-hidden
                              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                                stage.done
                                  ? "border-[var(--accent-mark)] bg-[var(--accent-mark)] text-[var(--on-mark)]"
                                  : "border-[var(--border)] bg-transparent text-transparent group-hover:border-[var(--accent-mark)]"
                              }`}
                            >
                              <Check size={14} strokeWidth={3.5} aria-hidden />
                            </span>
                            <span
                              className={
                                stage.done
                                  ? "min-w-0 text-[var(--dim)] line-through decoration-[var(--done)]"
                                  : "min-w-0 font-medium"
                              }
                            >
                              {stage.label}
                            </span>
                          </button>
                          {stageEditing && (
                            <button
                              type="button"
                              aria-label={`${stage.label} 단계 삭제`}
                              onClick={() => deleteStage.mutate(stage.id)}
                              className="rounded-full p-1.5 text-[var(--dim)]"
                            >
                              <X size={16} aria-hidden />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>

                    {stageEditing && (
                      <form
                        className="mt-3 flex gap-2"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const label = (stageDraft[detail.id] ?? "").trim();
                          if (!label) {
                            setNotice("단계 이름을 입력해 주세요.", "error");
                            return;
                          }
                          addStage.mutate({ projectId: detail.id, label });
                        }}
                      >
                        <input
                          {...FIELDS.addStage.label}
                          autoFocus
                          aria-label={`${detail.title} 새 단계 이름`}
                          value={stageDraft[detail.id] ?? ""}
                          onChange={(e) => setStageDraft((d) => ({ ...d, [detail.id]: e.target.value }))}
                          placeholder="단계 추가"
                          className="min-w-0 flex-1 rounded-lg bg-[var(--surface-alt)] px-3.5 py-2 outline-none"
                        />
                        <button type="submit" className="shrink-0 rounded-lg bg-[var(--surface-alt)] px-4 font-semibold">
                          추가
                        </button>
                      </form>
                    )}

                    <div className="mt-4 flex items-center gap-1 text-sm">
                      <button
                        type="button"
                        aria-pressed={stageEditing}
                        onClick={() => setStageEditing((v) => !v)}
                        className="rounded-lg px-3 py-1.5 font-semibold text-[var(--dim)] hover:bg-[var(--surface-alt)]"
                      >
                        {stageEditing ? "편집 완료" : "단계 편집"}
                      </button>
                      <span className="flex-1" />
                      <button
                        type="button"
                        onClick={() => { closeDetail(); openEdit(detail); }}
                        className="rounded-lg px-3 py-1.5 font-semibold text-[var(--dim)] hover:bg-[var(--surface-alt)]"
                      >
                        수정
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          closeDetail();
                          setConfirm({
                            title: "작품을 삭제할까요?",
                            body: `“${detail.title}”의 단계, 작업 기록, 메모 이미지가 모두 삭제됩니다.`,
                            label: "삭제",
                            run: () => deleteProject.mutate(detail.id),
                          });
                        }}
                        className="rounded-lg px-3 py-1.5 font-semibold text-[var(--danger)] hover:bg-[var(--surface-alt)]"
                      >
                        삭제
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}

            {thumbnailPickerId !== null && (() => {
              const project = data.projects.find((item) => item.id === thumbnailPickerId);
              if (!project) return null;
              const boardImages = data.boardItems.filter(
                (item) => item.projectId === project.id && item.kind === "image" && item.imageUrl,
              );
              const autoId = boardImages[0]?.id ?? null;
              const busy = setThumbnailFromBoard.isPending || thumbnailUploading;
              return (
                <div
                  className="motion-fade fixed inset-0 z-50 flex items-center justify-center p-4 pb-safe-offset-28 pt-safe-offset-4"
                  role="dialog"
                  aria-modal="true"
                  aria-label={`${project.title} 썸네일 지정`}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith("image/"));
                    if (file) void uploadThumbnailFile(project.id, file);
                  }}
                >
                  <button
                    type="button"
                    aria-label="썸네일 지정 취소"
                    onClick={() => setThumbnailPickerId(null)}
                    className="absolute inset-0 h-full w-full cursor-default bg-black/55"
                  />
                  <div className="motion-pop relative max-h-full w-full max-w-lg overflow-y-auto rounded-xl bg-[var(--surface-solid)] p-5 shadow-2xl sm:p-6">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="truncate text-lg font-semibold">썸네일 지정</h2>
                        <p className="mt-0.5 truncate text-sm text-[var(--dim)]">{project.title}</p>
                      </div>
                      <button
                        type="button"
                        aria-label="썸네일 지정 닫기"
                        onClick={() => setThumbnailPickerId(null)}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface-alt)]"
                      >
                        <X size={17} aria-hidden />
                      </button>
                    </div>

                    {project.thumbnailUrl && !project.thumbnailBoardItemId && (
                      <div className="mt-4 flex items-center gap-3">
                        <img
                          src={project.thumbnailUrl}
                          alt={`${project.title} 직접 올린 썸네일`}
                          className="aspect-[4/3] w-20 shrink-0 rounded-lg object-cover ring-2 ring-[var(--accent-mark)]"
                        />
                        <p className="flex items-center gap-1.5 text-sm font-medium">
                          <Check size={15} strokeWidth={3} aria-hidden /> 직접 올린 이미지 사용 중
                        </p>
                      </div>
                    )}

                    <label
                      className={`glass-main mt-4 flex cursor-pointer items-center justify-center gap-2 rounded-lg px-4 py-3 font-semibold hover:bg-[var(--accent-hover)] ${busy ? "pointer-events-none opacity-60" : ""}`}
                    >
                      <ImagePlus size={17} aria-hidden />
                      {thumbnailUploading ? "올리는 중…" : "이미지 직접 올리기"}
                      <input
                        type="file"
                        accept="image/*"
                        aria-label="썸네일 이미지 직접 올리기"
                        disabled={busy}
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (file) void uploadThumbnailFile(project.id, file);
                        }}
                      />
                    </label>

                    <h3 className="mt-5 text-sm font-semibold text-[var(--dim)]">
                      보드 이미지{boardImages.length ? ` ${boardImages.length}장` : ""}
                    </h3>
                    {boardImages.length === 0 ? (
                      <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
                        보드에 이미지가 없습니다. 위에서 직접 올리거나, 보드에 이미지를 먼저 넣어주세요.
                      </p>
                    ) : (
                      <div className="mt-2.5 grid grid-cols-3 gap-2.5">
                        {boardImages.map((item) => {
                          const selected = project.thumbnailBoardItemId === item.id;
                          const isAuto = !project.thumbnailUrl && item.id === autoId;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              aria-pressed={selected}
                              aria-label={`${item.text || "보드 이미지"}${selected ? " (현재 썸네일)" : " 썸네일로 지정"}`}
                              disabled={busy}
                              onClick={() =>
                                setThumbnailFromBoard.mutate({ projectId: project.id, boardItemId: item.id })
                              }
                              className={`relative overflow-hidden rounded-lg disabled:opacity-60 ${
                                selected ? "ring-2 ring-[var(--accent-mark)] ring-offset-2 ring-offset-[var(--surface-solid)]" : ""
                              }`}
                            >
                              <img
                                src={item.imageUrl ?? ""}
                                alt=""
                                className="block aspect-[4/3] w-full object-cover"
                              />
                              {selected && (
                                <span className="glass-main absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full">
                                  <Check size={14} strokeWidth={3.5} aria-hidden />
                                </span>
                              )}
                              {isAuto && (
                                <span className="absolute bottom-1.5 left-1.5 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-medium text-white">
                                  자동
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {project.thumbnailUrl && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setThumbnailFromBoard.mutate({ projectId: project.id, boardItemId: null })
                        }
                        className="mt-5 w-full rounded-lg bg-[var(--surface-alt)] px-4 py-2.5 font-semibold disabled:opacity-60"
                      >
                        지정 해제 (자동으로)
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}
          </>
        )}

        {activeTab === "account" && (
          <div className="mx-auto w-full max-w-[760px]">
          <Account
            data={data}
            billing={billing}
            setBilling={setBillingSel}
            onPickPlan={(plan) => setPlanConfirm(plan)}
            onStartProTrial={() => startProTrial.mutate()}
            trialBusy={startProTrial.isPending}
            busy={setAuthProvider.isPending}
            onProvider={(provider) => setAuthProvider.mutate(provider)}
            onExport={() => {
              if (testMode) {
                exportTestData();
                setNotice("테스터 데이터 파일을 내려받았습니다. 담당자에게 보내 주세요.");
                return;
              }
              const payload = {
                exportedAt: new Date().toISOString(),
                plan: data.plan,
                projects: data.projects,
                sessions: data.sessions,
                boardItems: data.boardItems.map(({ imageUrl: _imageUrl, ...item }) => item),
              };
              const url = URL.createObjectURL(
                new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
              );
              const link = document.createElement("a");
              link.href = url;
              link.download = "poit-export.json";
              link.click();
              URL.revokeObjectURL(url);
              setNotice("내 데이터를 파일로 내려받았습니다.");
            }}
            theme={theme}
            onTheme={setTheme}
            notifyDeadline={notifyDeadline}
            onNotifyDeadline={changeNotifyDeadline}
            notifyTimer={notifyTimer}
            onNotifyTimer={changeNotifyTimer}
            testMode={testMode}
            onToggleTestMode={toggleTestMode}
            onImportTestData={async (file) => {
              try {
                importTestData(await file.text());
                await queryClient.invalidateQueries({ queryKey: ["state"] });
                await queryClient.invalidateQueries({ queryKey: ["bug-reports"] });
                setNotice("테스터 데이터 파일을 불러왔습니다.");
              } catch (error) {
                setNotice(error instanceof Error ? error.message : "파일을 불러오지 못했습니다.", "error");
              }
            }}
            onDeleteAll={() =>
              setConfirm({
                title: "모든 데이터를 삭제할까요?",
                body: "작품, 단계, 작업 기록, 메모 이미지와 계정 연결이 모두 삭제되고 되돌릴 수 없습니다.",
                label: "전부 삭제",
                run: () => deleteAllData.mutate(),
              })
            }
            onNotice={setNotice}
          />
          </div>
        )}

        {activeTab === "calendar" && (
          <div className="w-full">
          <CalendarView
            data={data}
            now={now}
            onNewWithDeadline={(deadline) => openNew("3D 캐릭터", deadline)}
            onOpenProject={(id) => {
              setExpandedId(id);
              setTab("work");
              if (overProjectLimit) setPlanNagOpen(true);
            }}
          />
          </div>
        )}

      </main>


      {refBoardId !== null &&
        (() => {
          const project = data.projects.find((p) => p.id === refBoardId);
          if (!project) return null;
          return (
            <RefBoard
              projectId={project.id}
              title={project.title}
              note={project.note}
              items={data.boardItems.filter((item) => item.projectId === project.id)}
              collaborators={data.invites
                .filter((i) => i.scope === "project" && i.projectId === project.id)
                .map((i) => i.email)}
              addingImage={addImage.isPending}
              onClose={() => setRefBoardId(null)}
              onInvite={() => {
                setRefBoardId(null);
                setInviteError("");
                setInvite({ projectId: project.id });
              }}
              onAddImages={(files, pos) => void addImagesTo(project.id, files, pos)}
              onAddMemo={(text, pos) =>
                addMemo.mutate({ projectId: project.id, text, posX: pos.x, posY: pos.y })
              }
              onAddShape={(shape, color, pos, size, data) =>
                addShape.mutate({
                  projectId: project.id,
                  shape,
                  color,
                  posX: pos.x,
                  posY: pos.y,
                  width: size.w,
                  height: size.h,
                  data,
                })
              }
              onAddDrawing={(drawing) => addDrawing.mutate({ projectId: project.id, ...drawing })}
              onToggleVisible={(id, visible) => setBoardItemVisible.mutate({ id, visible })}
              onMove={(id, pos, sortOrder, size) =>
                moveBoardItem.mutate({
                  id,
                  posX: pos.x,
                  posY: pos.y,
                  sortOrder,
                  width: size.w,
                  height: size.h,
                })
              }
              onDuplicate={async (id, pos, groupId) => {
                const result = await duplicateBoardItem
                  .mutateAsync({ id, posX: pos?.x ?? null, posY: pos?.y ?? null, groupId: groupId ?? null })
                  .catch(() => null);
                return result?.id;
              }}
              onSetGroup={(ids, groupId) => setBoardItemsGroup.mutate({ ids, groupId })}
              onColor={(id, color) => setBoardItemColor.mutate({ id, color })}
              onDelete={(id) => deleteBoardItem.mutate(id)}
              thumbnailItemId={project.thumbnailBoardItemId}
              onSetThumbnail={(id) =>
                setThumbnailFromBoard.mutate({ projectId: project.id, boardItemId: id })
              }
              dark={resolvedDark}
            />
          );
        })()}

      {form && (
        <div className="motion-fade fixed inset-0 z-40 flex items-end bg-black/45 sm:items-center sm:justify-center" role="dialog" aria-modal="true" aria-label={form.id ? "작품 수정" : "새 작품"}>
          <form
            className="motion-rise max-h-[92vh] mx-auto w-full max-w-md overflow-y-auto rounded-t-2xl bg-[var(--surface-solid)] px-5 pt-4 pb-safe-offset-16 sm:pb-5 sm:max-w-md sm:rounded-xl"
            onSubmit={(e) => {
              e.preventDefault();
              if (!form.title.trim()) {
                setFormError("제목을 입력해 주세요.");
                return;
              }
              saveProject.mutate();
            }}
          >
            <div aria-hidden className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--surface-alt)] sm:hidden" />
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-medium">{form.id ? "작품 수정" : "새 작품"}</h2>
              <button type="button" aria-label="닫기" onClick={() => setForm(null)} className="rounded-full p-2">
                <X size={20} aria-hidden />
              </button>
            </div>
            <label className="mt-3 block text-sm font-medium" htmlFor="project-title">제목</label>
            <input
              id="project-title"
              {...FIELDS.createProject.title}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="예: 오리지널 캐릭터 A"
              className="mt-1.5 w-full rounded-xl bg-[var(--surface-alt)] px-3.5 py-2 outline-none"
            />
            {formError && <p className="mt-1.5 text-sm font-medium text-[var(--danger)]">{formError}</p>}
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                {/* 양쪽 라벨 줄 높이를 같게 둔다. 카테고리 등록 버튼(최소 높이 36px)이
                    왼쪽 줄만 키워 종류·상태 열이 어긋나지 않게 한다. */}
                <div className="flex h-9 items-center justify-between gap-2">
                  <label className="block text-sm font-medium" htmlFor="project-kind">종류</label>
                  <button
                    type="button"
                    onClick={openCategoryDialog}
                    className="flex shrink-0 items-center gap-0.5 whitespace-nowrap text-xs font-semibold text-[var(--accent-strong)]"
                  >
                    <Plus size={13} aria-hidden /> 카테고리 등록
                  </button>
                </div>
                <select
                  id="project-kind"
                  value={form.kind}
                  onChange={(e) => setForm({ ...form, kind: e.target.value })}
                  className="mt-1.5 w-full rounded-xl bg-[var(--surface-alt)] px-3 py-2"
                >
                  {[...new Set([...allCategoryNames, form.kind])].map((kind) => (
                    <option key={kind} value={kind}>{kind}</option>
                  ))}
                </select>
              </div>
              <div>
                <div className="flex h-9 items-center">
                  <label className="block text-sm font-medium" htmlFor="project-status">상태</label>
                </div>
                <select
                  id="project-status"
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value as Status })}
                  className="mt-1.5 w-full rounded-xl bg-[var(--surface-alt)] px-3 py-2"
                >
                  <option value="idea">아이디어</option>
                  <option value="doing">진행 중</option>
                  <option value="done">완성</option>
                </select>
              </div>
            </div>
            <label className="mt-3 block text-sm font-medium" htmlFor="project-deadline">마감일 (선택)</label>
            {/* 아이폰 기본 날짜 칸은 빈 값이면 글자가 아예 안 뜨고 너비도
                제멋대로 늘어나 오른쪽으로 잘린다. 그래서 날짜 글자는 직접
                보여주고, 투명한 날짜 칸을 그 위에 덮어 누르면 달력이 뜨게 한다. */}
            <div className="mt-1.5 flex items-stretch gap-2">
              <div className="relative min-w-0 flex-1 rounded-xl bg-[var(--surface-alt)] focus-within:shadow-[inset_0_0_0_2px_var(--accent-mark)]">
                <span
                  aria-hidden
                  className={`pointer-events-none flex items-center gap-2 px-3.5 py-2 ${form.deadline ? "" : "text-[var(--dim)]"}`}
                >
                  <CalendarDays size={18} className="shrink-0" />
                  <span className="truncate">
                    {form.deadline
                      ? (() => {
                          const [y = "", m = "", d = ""] = form.deadline.split("-");
                          return `${y}년 ${Number(m)}월 ${Number(d)}일`;
                        })()
                      : "날짜 선택하기"}
                  </span>
                </span>
                <input
                  id="project-deadline"
                  type="date"
                  aria-label="마감일"
                  value={form.deadline}
                  onChange={(e) => setForm({ ...form, deadline: e.target.value })}
                  onClick={(e) => {
                    try {
                      e.currentTarget.showPicker?.();
                    } catch {
                      // 달력을 못 열어도 기본 날짜 칸 동작으로 열린다.
                    }
                  }}
                  className="absolute inset-0 h-full w-full min-w-0 max-w-full cursor-pointer rounded-xl bg-transparent text-transparent caret-transparent"
                />
              </div>
              {form.deadline && (
                <button
                  type="button"
                  onClick={() => setForm({ ...form, deadline: "" })}
                  className="shrink-0 rounded-xl bg-[var(--surface-alt)] px-3 text-sm font-medium"
                >
                  지우기
                </button>
              )}
            </div>
            <label className="mt-3 block text-sm font-medium" htmlFor="project-note">메모 (선택)</label>
            <textarea
              id="project-note"
              {...FIELDS.createProject.note}
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
              rows={2}
              placeholder="목표, 참고할 점 등"
              className="mt-1.5 w-full rounded-xl bg-[var(--surface-alt)] px-3.5 py-2 outline-none"
            />
            <button
              type="submit"
              disabled={saveProject.isPending}
              className="glass-main mt-4 w-full rounded-lg hover:bg-[var(--accent-hover)] py-3 font-semibold disabled:opacity-60"
            >
              {saveProject.isPending ? "저장 중…" : form.id ? "수정 저장" : "작품 만들기"}
            </button>
          </form>
        </div>
      )}

      {categoryOpen && (
        <div
          className="motion-fade fixed inset-0 z-50 flex items-end bg-black/45 sm:items-center sm:justify-center"
          role="dialog"
          aria-modal="true"
          aria-label="카테고리 등록"
        >
          <form
            className="motion-rise mx-auto max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-[var(--surface-solid)] p-6 pb-safe-offset-28 sm:rounded-xl"
            onSubmit={(e) => {
              e.preventDefault();
              const name = categoryName.trim().replace(/^#+/, "").trim();
              if (!name) {
                setCategoryError("카테고리 이름을 입력해 주세요.");
                return;
              }
              createCategory.mutate({ name, color: categoryColor });
            }}
          >
            <div aria-hidden className="mx-auto mb-4 h-1 w-10 rounded-full bg-[var(--surface-alt)] sm:hidden" />
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-medium">카테고리 등록</h2>
              <button
                type="button"
                aria-label="카테고리 등록 닫기"
                onClick={() => setCategoryOpen(false)}
                className="rounded-full p-2"
              >
                <X size={20} aria-hidden />
              </button>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-1.5" aria-label="등록된 카테고리">
              {KINDS.map((kind) => (
                <CategoryTag key={kind} kind={kind} />
              ))}
              {data.categories.map((category) => (
                <span key={category.id} className="inline-flex items-center gap-0.5">
                  <CategoryTag kind={category.name} color={category.color} />
                  <button
                    type="button"
                    aria-label={`${category.name} 카테고리 삭제`}
                    disabled={deleteCategory.isPending}
                    onClick={() => deleteCategory.mutate(category.id)}
                    className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--dim)] disabled:opacity-60"
                  >
                    <X size={13} aria-hidden />
                  </button>
                </span>
              ))}
            </div>

            <label className="mt-5 block text-sm font-medium" htmlFor="category-name">이름</label>
            <div className="mt-1.5 flex items-center gap-2">
              <input
                id="category-name"
                {...FIELDS.createCategory.name}
                value={categoryName}
                onChange={(e) => setCategoryName(e.target.value)}
                placeholder="예: 배경 아트"
                className="min-w-0 flex-1 rounded-xl bg-[var(--surface-alt)] px-3.5 py-2.5 outline-none"
              />
              <CategoryTag kind={categoryName.trim().replace(/^#+/, "").trim() || "카테고리"} color={categoryColor} />
            </div>
            {categoryError && (
              <p role="alert" className="mt-1.5 text-sm font-medium text-[var(--danger)]">{categoryError}</p>
            )}

            <p className="mt-4 text-sm font-medium" id="category-color-label">색</p>
            <div className="mt-2 flex flex-wrap items-center gap-2" role="group" aria-labelledby="category-color-label">
              {CATEGORY_COLORS.map(([hex, label]) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`카테고리 색상 ${label}`}
                  aria-pressed={categoryColor === hex}
                  onClick={() => setCategoryColor(hex)}
                  className={`h-9 w-9 rounded-full ${
                    categoryColor === hex
                      ? "ring-2 ring-[var(--text)] ring-offset-2 ring-offset-[var(--surface-solid)]"
                      : ""
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
              <input
                type="color"
                aria-label="카테고리 색상 직접 고르기"
                value={categoryColor}
                onChange={(e) => setCategoryColor(e.target.value)}
                className="h-9 w-9 shrink-0 cursor-pointer appearance-none overflow-hidden rounded-full border border-[var(--border)] bg-transparent p-0 [&::-moz-color-swatch]:border-none [&::-webkit-color-swatch]:border-none [&::-webkit-color-swatch-wrapper]:p-0"
              />
            </div>

            <button
              type="submit"
              disabled={createCategory.isPending}
              className="glass-main mt-6 w-full rounded-lg py-3 font-semibold hover:bg-[var(--accent-hover)] disabled:opacity-60"
            >
              {createCategory.isPending ? "등록 중…" : "등록하기"}
            </button>
          </form>
        </div>
      )}

      {confirm && (
        <div className="motion-fade fixed inset-0 z-40 flex items-center justify-center bg-black/45 px-8 pb-safe-offset-28 pt-4" role="dialog" aria-modal="true" aria-label={confirm.title}>
          <div className="motion-pop mx-auto w-full max-w-md rounded-t-2xl bg-[var(--surface-solid)] p-6 pb-safe sm:max-w-sm sm:rounded-xl">
            <h2 className="text-lg font-medium">{confirm.title}</h2>
            <p className="mt-2 leading-relaxed text-[var(--dim)]">{confirm.body}</p>
            <div className="mt-5 flex gap-2">
              <button type="button" onClick={() => setConfirm(null)} className="flex-1 rounded-lg bg-[var(--surface-alt)] py-3 font-semibold">
                취소
              </button>
              <button
                type="button"
                onClick={() => {
                  confirm.run();
                  setConfirm(null);
                }}
                className="flex-1 rounded-lg bg-[var(--danger)] py-3 font-semibold text-[var(--on-danger)]"
              >
                {confirm.label}
              </button>
            </div>
          </div>
        </div>
      )}

      {planConfirm && (
        <div className="motion-fade fixed inset-0 z-[76] flex items-center justify-center bg-black/45 px-8 pb-safe-offset-28 pt-4" role="dialog" aria-modal="true" aria-label="요금제 변경 확인">
          <div className="motion-pop mx-auto w-full max-w-md rounded-t-2xl bg-[var(--surface-solid)] p-6 pb-safe sm:max-w-sm sm:rounded-xl">
            {(() => {
              const plan = PLANS.find((p) => p.id === planConfirm) ?? PLANS[0]!;
              const price = billing === "monthly" ? plan.monthly : plan.yearlyPerMonth;
              return (
                <>
                  <h2 className="text-lg font-medium">{plan.name} 요금제로 바꿀까요?</h2>
                  <p className="mt-2 leading-relaxed text-[var(--dim)]">
                    {price === 0
                      ? "무료 요금제입니다."
                      : `${billing === "monthly" ? "월간" : "연간"} 결제 기준 월 ${won(price)}${billing === "yearly" ? ` (연 ${won(price * 12)})` : ""}입니다.`}
                  </p>
                  <div className="mt-5 flex gap-2">
                    <button type="button" onClick={() => setPlanConfirm(null)} className="flex-1 rounded-lg bg-[var(--surface-alt)] py-3 font-semibold">
                      취소
                    </button>
                    <button
                      type="button"
                      disabled={setPlan.isPending}
                      onClick={() => setPlan.mutate({ plan: plan.id, billing })}
                      className="glass-main flex-1 rounded-lg hover:bg-[var(--accent-hover)] py-3 font-semibold disabled:opacity-60"
                    >
                      {setPlan.isPending ? "변경 중…" : "이 요금제로 변경"}
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}
      {planNagOpen && (
        <div
          className="motion-fade fixed inset-0 z-[75] flex items-center justify-center bg-black/45 px-4 pb-safe-offset-28 pt-4"
          role="dialog"
          aria-modal="true"
          aria-label="요금제 변경 제안"
        >
          <button
            type="button"
            aria-label="요금제 제안 닫기"
            className="absolute inset-0 cursor-default"
            onClick={() => setPlanNagOpen(false)}
          />
          <div className="motion-pop relative mx-auto max-h-full w-full max-w-2xl overflow-y-auto rounded-2xl bg-[var(--surface-solid)] p-4 sm:p-6">
            <h2 className="text-center text-xl font-bold">플랜 업그레이드</h2>
            <p className="mt-2 text-center leading-relaxed text-[var(--dim)] [word-break:keep-all]">
              아티스트를 위한 똑똑한 프로젝트 관리
            </p>

            <div className="mx-auto mt-4 grid max-w-xs grid-cols-2 gap-1 rounded-full bg-[var(--surface-alt)] p-1" role="group" aria-label="결제 주기">
              {(
                [
                  ["monthly", "월간"],
                  ["yearly", "연간"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={billing === value}
                  onClick={() => setBillingSel(value)}
                  className={`rounded-full py-1.5 text-sm font-medium ${
                    billing === value ? "bg-[var(--surface-solid)] font-semibold text-[var(--text)] shadow-sm" : "text-[var(--dim)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* 현재 플랜은 한 줄 알약으로, 나머지 세 요금제는 모두 카드로 보여준다 */}
            <p className="mt-4 text-center">
              <span className="inline-block max-w-full rounded-full bg-[var(--surface-alt)] px-4 py-2 text-sm font-medium leading-snug text-[var(--dim)] [word-break:keep-all]">
                {data.proTrialEndsAt
                  ? `현재 플랜 ${currentPlan.name} 무료 체험 중 · ${fmtDateKo(data.proTrialEndsAt)}까지`
                  : `현재 플랜 ${currentPlan.name} · ${currentPlan.features.join(" · ")}`}
              </span>
            </p>
            <div className="mt-3 grid grid-cols-3 items-stretch gap-2 sm:gap-2.5">
              {PLANS.filter((plan) => plan.id !== currentPlan.id).map((plan) => {
                const price = billing === "monthly" ? plan.monthly : plan.yearlyPerMonth;
                const isRecommended = plan.id === suggestedPlan.id;
                const isUpgrade = PLANS.findIndex((p) => p.id === plan.id) > currentPlanIndex;
                const showTrial =
                  plan.id === "pro" && !data.proTrialUsed && data.plan !== "studio";
                return (
                  <article
                    key={plan.id}
                    aria-label={isRecommended ? `추천 요금제 ${plan.name}` : `${plan.name} 요금제`}
                    className={`flex min-w-0 flex-col rounded-2xl border p-3 sm:p-4 ${
                      isRecommended
                        ? "border-[var(--text)] bg-[var(--accent-soft)]"
                        : "border-[var(--border)]"
                    }`}
                  >
                    <h3 className="text-[15px] font-semibold sm:text-base">{plan.name}</h3>
                    <div className="mt-1.5 flex h-5 items-center">
                      {isRecommended ? (
                        <span className="rounded-full bg-[var(--accent-mark)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--on-mark)] sm:px-2 sm:text-[11px]">
                          추천
                        </span>
                      ) : showTrial ? (
                        <span className="whitespace-nowrap rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold sm:text-[11px]">
                          7일 무료 체험
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-3">
                      {showTrial ? (
                        <>
                          <button
                            type="button"
                            aria-label="Pro 7일 무료 체험 시작하기"
                            disabled={startProTrial.isPending}
                            onClick={() => startProTrial.mutate()}
                            className="glass-main w-full whitespace-nowrap rounded-full px-1 py-2 text-xs font-semibold hover:bg-[var(--accent-hover)] disabled:opacity-60 sm:text-sm"
                          >
                            {startProTrial.isPending ? "시작 중…" : "무료 체험하기"}
                          </button>
                          <button
                            type="button"
                            aria-label="Pro 요금제로 바로 업데이트하기"
                            onClick={() => {
                              setPlanNagOpen(false);
                              setPlanConfirm(plan.id);
                            }}
                            className="mt-1 w-full whitespace-nowrap py-1 text-[11px] font-medium text-[var(--dim)] underline underline-offset-2 sm:text-xs"
                          >
                            바로 업데이트
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          aria-label={`${plan.name} 요금제로 ${isUpgrade ? "업데이트하기" : "바꾸기"}`}
                          onClick={() => {
                            setPlanNagOpen(false);
                            setPlanConfirm(plan.id);
                          }}
                          className={`w-full whitespace-nowrap rounded-full px-1 py-2 text-xs font-semibold sm:text-sm ${
                            isRecommended
                              ? "glass-main hover:bg-[var(--accent-hover)]"
                              : "border border-[var(--border)]"
                          }`}
                        >
                          {isUpgrade ? "업데이트하기" : "바꾸기"}
                        </button>
                      )}
                    </div>
                    <p className="mt-3 whitespace-nowrap">
                      <span className="text-[15px] font-semibold tabular-nums sm:text-xl">
                        {price.toLocaleString("ko-KR")}원
                      </span>
                      <span className="text-[11px] text-[var(--dim)] sm:text-sm"> / 월</span>
                    </p>
                    {/* 연 금액 줄은 월간에서도 자리를 잡아둔다: 토글해도 카드 길이가 안 변한다 */}
                    <p className="mt-0.5 h-4 whitespace-nowrap text-xs leading-4 text-[var(--dim)] sm:h-5 sm:text-sm sm:leading-5">
                      {price === 0 ? "계속 무료" : billing === "yearly" ? `연 ${won(price * 12)}` : "월간 결제"}
                    </p>
                    <ul className="mt-2.5 space-y-1.5 text-xs leading-snug sm:space-y-2 sm:text-sm">
                      {plan.features.map((feature) => (
                        <li key={feature} className="flex gap-1">
                          <Check size={13} aria-hidden className="mt-0.5 shrink-0 text-[var(--accent-strong)]" />
                          <span className="min-w-0 [word-break:keep-all]">{feature}</span>
                        </li>
                      ))}
                    </ul>
                  </article>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setPlanNagOpen(false)}
              className="mt-3 w-full py-2.5 text-sm font-semibold text-[var(--dim)]"
            >
              나중에
            </button>
          </div>
        </div>
      )}
      {previewId !== null && (() => {
        const images = data.boardItems.filter((item) => item.kind === "image" && item.imageUrl);
        const index = images.findIndex((item) => item.id === previewId);
        const item = index >= 0 ? images[index] : null;
        if (!item?.imageUrl) return null;
        const project = data.projects.find((p) => p.id === item.projectId);
        const move = (delta: number) => {
          const next = images[(index + delta + images.length) % images.length];
          if (next) setPreviewId(next.id);
        };
        return (
          <div className="motion-fade fixed inset-0 z-[60] flex flex-col bg-black/92" role="dialog" aria-modal="true" aria-label="이미지 미리보기">
            <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-safe text-white">
              <p className="min-w-0 truncate text-sm font-medium">
                {project?.title ?? ""}{item.text ? ` · ${item.text}` : ""}
              </p>
              <button type="button" aria-label="미리보기 닫기" onClick={() => setPreviewId(null)} className="shrink-0 rounded-full bg-white/15 p-2">
                <X size={20} aria-hidden />
              </button>
            </div>
            <button
              type="button"
              aria-label="미리보기 닫기"
              onClick={() => setPreviewId(null)}
              className="flex min-h-0 flex-1 items-center justify-center px-3"
            >
              <img src={item.imageUrl} alt={item.text || "레퍼런스 이미지 미리보기"} className="max-h-full max-w-full rounded-xl object-contain" />
            </button>
            <div className="flex items-center justify-center gap-3 px-4 py-3 pb-safe text-white">
              <button type="button" aria-label="이전 이미지" onClick={() => move(-1)} className="rounded-full bg-white/15 p-2.5">
                <ChevronLeft size={20} aria-hidden />
              </button>
              <span className="text-sm tabular-nums">{index + 1} / {images.length}</span>
              <button type="button" aria-label="다음 이미지" onClick={() => move(1)} className="rounded-full bg-white/15 p-2.5">
                <ChevronRight size={20} aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreviewId(null);
                  openProjectBoard(item.projectId);
                }}
                className="rounded-full bg-white px-4 py-2 text-sm font-medium text-black"
              >
                보드 열기
              </button>
            </div>
          </div>
        );
      })()}

      {invite && (
        <div className="motion-fade fixed inset-0 z-40 flex items-end bg-black/45 sm:items-center sm:justify-center" role="dialog" aria-modal="true" aria-label="공유">
          <div className="motion-rise max-h-[92vh] mx-auto w-full max-w-md overflow-y-auto rounded-t-2xl bg-[var(--surface-solid)] p-6 pb-safe-offset-28 sm:max-w-md sm:rounded-xl">
            {(() => {
              const project = data.projects.find((item) => item.id === invite.projectId) ?? null;
              const scopedInvites = data.invites.filter(
                (item) => item.scope === "project" && item.projectId === invite.projectId,
              );
              const blocked =
                data.plan === "free" || data.plan === "standard"
                  ? "작품 공유는 Pro부터 가능합니다."
                  : null;
              return (
                <>
                  <div aria-hidden className="mx-auto mb-4 h-1 w-10 rounded-full bg-[var(--surface-alt)] sm:hidden" />
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="min-w-0 text-lg font-medium leading-snug">
                      {project ? `“${project.title}” 공유` : "공유"}
                    </h2>
                    <button type="button" aria-label="공유 닫기" onClick={() => setInvite(null)} className="shrink-0 rounded-full p-2">
                      <X size={20} aria-hidden />
                    </button>
                  </div>

                  {data.projects.length > 1 && (
                    <div className="mt-3 flex items-center gap-2">
                      <label className="shrink-0 text-sm font-medium" htmlFor="invite-project">작품</label>
                      <select
                        id="invite-project"
                        value={invite.projectId ?? ""}
                        onChange={(e) => setInvite({ projectId: Number(e.target.value) })}
                        className="min-w-0 flex-1 rounded-xl bg-[var(--surface-alt)] px-3 py-2"
                      >
                        {data.projects.map((item) => (
                          <option key={item.id} value={item.id}>{item.title}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {blocked ? (
                    <div className="mt-4 rounded-lg bg-[var(--warn-soft)] px-4 py-3">
                      <p className="text-sm font-medium">{blocked}</p>
                      <button
                        type="button"
                        onClick={() => {
                          setInvite(null);
                          setTab("account");
                        }}
                        className="glass-main mt-2 rounded-lg hover:bg-[var(--accent-hover)] px-4 py-2 text-sm font-semibold"
                      >
                        구독 관리에서 바꾸기
                      </button>
                    </div>
                  ) : (
                    <form
                      className="mt-4"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const email = inviteEmail.trim().toLowerCase();
                        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                          setInviteError("이메일 형식을 확인해 주세요.");
                          return;
                        }
                        createInvite.mutate({
                          projectId: invite.projectId,
                          email,
                          role: inviteRole,
                        });
                      }}
                    >
                      <div className="flex gap-2">
                        <label className="sr-only" htmlFor="invite-email">친구 이메일</label>
                        <input
                          id="invite-email"
                          {...FIELDS.createInvite.email}
                          type="email"
                          value={inviteEmail}
                          onChange={(e) => setInviteEmail(e.target.value)}
                          placeholder="이메일로 초대"
                          className="min-w-0 flex-1 rounded-xl bg-[var(--surface-alt)] px-3.5 py-2.5 outline-none"
                        />
                        <label className="sr-only" htmlFor="invite-role">초대 권한</label>
                        <select
                          id="invite-role"
                          value={inviteRole}
                          onChange={(e) => setInviteRole(e.target.value as "view" | "edit")}
                          className="w-[104px] shrink-0 rounded-xl bg-[var(--surface-alt)] px-2 py-2.5 text-sm font-medium"
                        >
                          <option value="edit">편집 가능</option>
                          <option value="view">보기만</option>
                        </select>
                        <button
                          type="submit"
                          disabled={createInvite.isPending}
                          className="glass-main shrink-0 rounded-xl px-4 py-2.5 font-semibold hover:bg-[var(--accent-hover)] disabled:opacity-60"
                        >
                          {createInvite.isPending ? "초대 중…" : "초대"}
                        </button>
                      </div>
                      {inviteError && <p className="mt-2 text-sm font-medium text-[var(--danger)]">{inviteError}</p>}
                      <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
                        초대 코드가 만들어집니다.
                      </p>
                    </form>
                  )}

                  <div className="mt-5 border-t border-[var(--border)] pt-4">
                    <h3 className="text-sm font-medium">접근 권한이 있는 사람</h3>
                    <ul className="mt-2 space-y-1">
                      <li className="flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm">
                        <PersonAvatar seed={data.branding.displayName} size="h-8 w-8 text-xs" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">나 · {data.branding.displayName}</span>
                          {data.branding.role && (
                            <span className="text-xs text-[var(--dim)]">{data.branding.role}</span>
                          )}
                        </span>
                        <span className="shrink-0 text-sm text-[var(--dim)]">소유자</span>
                      </li>
                      {scopedInvites.map((item) => (
                        <li key={item.id} className="flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm">
                          <PersonAvatar seed={item.email} size="h-8 w-8 text-xs" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">{item.email}</span>
                            <span className="text-xs text-[var(--dim)]">코드 {item.code} · 초대 대기 중</span>
                          </span>
                          <span className="shrink-0 text-sm text-[var(--dim)]">
                            {item.role === "edit" ? "편집 가능" : "보기만"}
                          </span>
                          <button
                            type="button"
                            aria-label={`${item.email} 초대 코드 복사`}
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(item.code);
                                setNotice(`초대 코드 ${item.code}를 복사했습니다.`);
                              } catch {
                                setNotice(`초대 코드는 ${item.code}입니다.`);
                              }
                            }}
                            className="shrink-0 rounded-full glass p-2"
                          >
                            <Copy size={15} aria-hidden />
                          </button>
                          <button
                            type="button"
                            aria-label={`${item.email} 초대 취소`}
                            onClick={() => deleteInvite.mutate(item.id)}
                            className="shrink-0 rounded-full p-2 text-[var(--danger)]"
                          >
                            <Trash2 size={15} aria-hidden />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

    </div>
  );
}

function UsageBar({ label, used, limit, format }: { label: string; used: number; limit: number; format: (n: number) => string }) {
  const pct = limit === Infinity ? 0 : Math.min(100, Math.round((used / limit) * 100));
  return (
    <div>
      <div className="flex justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-[var(--dim)]">
          {format(used)} / {limit === Infinity ? "무제한" : format(limit)}
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--surface-alt)]">
        <div
          className={`h-full rounded-full ${pct >= 90 ? "bg-[var(--danger)]" : "bg-[var(--accent-mark)]"}`}
          style={{ width: `${limit === Infinity ? 4 : pct}%` }}
        />
      </div>
    </div>
  );
}

function Pricing({
  data,
  billing,
  setBilling,
  onPick,
  onStartProTrial,
  trialBusy,
}: {
  data: State;
  billing: Billing;
  setBilling: (b: Billing) => void;
  onPick: (plan: PlanId) => void;
  onStartProTrial: () => void;
  trialBusy: boolean;
}) {
  const current = PLANS.find((p) => p.id === data.plan) ?? PLANS[0]!;

  return (
    <>
      {/* 지금 쓰는 요금제와 사용량만 먼저 */}
      <section aria-label="현재 사용량" className="rounded-xl bg-[var(--today-card)] p-6 shadow-[var(--card-shadow)]">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-lg font-bold">지금 {current.name}</h3>
          <span className="shrink-0 text-sm text-[var(--dim)]">
            {data.proTrialEndsAt
              ? `무료 체험 · ${fmtDateKo(data.proTrialEndsAt)}까지`
              : data.billing === "monthly"
                ? "월간 결제"
                : "연간 결제"}
          </span>
        </div>
        <div className="mt-4 space-y-4">
          <UsageBar label="작품" used={data.usage.projectCount} limit={current.limits.projects} format={(n) => `${n}개`} />
          <UsageBar label="저장공간" used={data.usage.storageBytes} limit={current.limits.storageBytes} format={fmtBytes} />
        </div>
        <p className="mt-3 text-sm text-[var(--dim)]">이미지 {data.usage.imageCount.toLocaleString()}장</p>
      </section>

      <div className="mx-auto mt-4 grid max-w-sm grid-cols-2 gap-1 rounded-full bg-[var(--surface-alt)] p-1" role="group" aria-label="결제 주기">
        {(
          [
            ["monthly", "월간"],
            ["yearly", "연간 · 약 20% 할인"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={billing === value}
            onClick={() => setBilling(value)}
            className={`rounded-full py-2 text-sm font-medium ${
              billing === value ? "bg-[var(--surface-solid)] font-semibold text-[var(--text)] shadow-sm" : "text-[var(--dim)]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 폰에서는 한 장씩 세로로 쌓고, 넓은 화면에서만 나란히 비교한다 */}
      <section aria-label="요금제 목록" className="mt-3 grid grid-cols-1 items-stretch gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {PLANS.map((plan) => {
          const price = billing === "monthly" ? plan.monthly : plan.yearlyPerMonth;
          const isCurrent = data.plan === plan.id;
          return (
            <article
              key={plan.id}
              className={`motion-card flex min-w-0 flex-col rounded-xl p-6 shadow-[var(--card-shadow)] sm:p-4 ${
                plan.id === "pro"
                  ? "bg-[var(--today-card)] ring-1 ring-[var(--text)]"
                  : "bg-[var(--today-card)]"
              }`}
            >
              <h3 className="flex flex-wrap items-center gap-1.5 text-lg font-semibold">
                {plan.name}
                {isCurrent && (
                  <span className="rounded-full bg-[var(--accent-mark)] px-2 py-0.5 text-[11px] font-medium text-[var(--on-mark)]">
                    {data.proTrialEndsAt && plan.id === "pro" ? "무료 체험 중" : "사용 중"}
                  </span>
                )}
                {plan.id === "pro" && !isCurrent && !data.proTrialUsed && data.plan !== "studio" && (
                  <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold">
                    7일 무료 체험
                  </span>
                )}
              </h3>
              <p className="mt-1.5">
                <span className="text-2xl font-semibold tabular-nums">
                  {price === 0 ? "무료" : won(price)}
                </span>
                {price > 0 && <span className="text-sm text-[var(--dim)]"> / 월</span>}
              </p>
              {/* 연 금액 줄은 월간에서도 자리를 잡아둔다: 토글해도 카드 길이가 안 변한다 */}
              <p className="mt-0.5 h-5 whitespace-nowrap text-sm leading-5 text-[var(--dim)]">
                {price === 0 ? "계속 무료" : billing === "yearly" ? `연 ${won(price * 12)}` : "월간 결제"}
              </p>
              <ul className="mt-3 space-y-2 text-sm leading-snug sm:space-y-1.5">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex gap-1.5">
                    <Check size={16} aria-hidden className="mt-0.5 shrink-0 text-[var(--accent-strong)]" />
                    <span className="min-w-0">{feature}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-auto pt-4">
                {isCurrent ? (
                  <p className="rounded-lg bg-[var(--surface-alt)] py-3 text-center text-sm font-semibold text-[var(--dim)] sm:py-2.5">
                    사용 중
                  </p>
                ) : plan.id === "pro" && !data.proTrialUsed && data.plan !== "studio" ? (
                  <>
                    <button
                      type="button"
                      aria-label="Pro 7일 무료 체험 시작하기"
                      disabled={trialBusy}
                      onClick={onStartProTrial}
                      className="w-full rounded-lg bg-[var(--accent-mark)] py-3 text-sm font-semibold text-[var(--on-mark)] disabled:opacity-60 sm:py-2.5"
                    >
                      {trialBusy ? "시작 중…" : "7일 무료 체험하기"}
                    </button>
                    <button
                      type="button"
                      aria-label="Pro 요금제로 바로 바꾸기"
                      onClick={() => onPick(plan.id)}
                      className="mt-1 w-full py-1.5 text-xs font-medium text-[var(--dim)] underline underline-offset-2"
                    >
                      바로 바꾸기
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    aria-label={`${plan.name} 요금제로 바꾸기`}
                    onClick={() => onPick(plan.id)}
                    className={`w-full rounded-lg py-3 text-sm font-semibold sm:py-2.5 ${
                      plan.id === "pro"
                        ? "bg-[var(--accent-mark)] font-semibold text-[var(--on-mark)]"
                        : "bg-[var(--surface-alt)]"
                    }`}
                  >
                    바꾸기
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </section>
    </>
  );
}

function AccountSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="mt-10 first:mt-2">
      <h2 className="mb-4 text-[22px] font-bold">{title}</h2>
      {children}
    </section>
  );
}

function SettingToggle({
  label,
  desc,
  checked,
  onChange,
}: {
  label: string;
  desc: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-3 py-3.5">
      <div className="min-w-0 flex-1">
        <p className="font-medium leading-tight">{label}</p>
        <p className="mt-0.5 text-sm text-[var(--dim)]">{desc}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative h-7 min-h-0 w-12 shrink-0 rounded-full transition-colors ${
          checked ? "bg-[var(--accent-mark)]" : "bg-[var(--surface-alt)]"
        }`}
      >
        <span
          aria-hidden
          className={`absolute top-0.5 h-6 w-6 rounded-full border border-black/10 bg-[var(--surface-solid)] shadow transition-all ${
            checked ? "left-[22px]" : "left-0.5"
          }`}
        />
      </button>
    </div>
  );
}

function Account({
  data,
  billing,
  setBilling,
  onPickPlan,
  onStartProTrial,
  trialBusy,
  busy,
  onExport,
  theme,
  onTheme,
  notifyDeadline,
  onNotifyDeadline,
  notifyTimer,
  onNotifyTimer,
  testMode,
  onToggleTestMode,
  onImportTestData,
  onDeleteAll,
  onNotice,
}: {
  data: State;
  billing: Billing;
  setBilling: (b: Billing) => void;
  onPickPlan: (plan: PlanId) => void;
  onStartProTrial: () => void;
  trialBusy: boolean;
  busy: boolean;
  onProvider: (provider: "google" | "apple" | null) => void;
  onExport: () => void;
  theme: ThemeChoice;
  onTheme: (theme: ThemeChoice) => void;
  notifyDeadline: boolean;
  onNotifyDeadline: (value: boolean) => void;
  notifyTimer: boolean;
  onNotifyTimer: (value: boolean) => void;
  testMode: boolean;
  onToggleTestMode: () => void;
  onImportTestData: (file: File) => void;
  onDeleteAll: () => void;
  onNotice: (message: string) => void;
}) {

  return (
    <>
      <AccountSection title="프로필">
        <div>
          <div className="flex items-center gap-3.5 py-2">
            <span
              aria-hidden
              className="glass-chip flex h-12 w-12 shrink-0 items-center justify-center rounded-full"
            >
              <UserRound size={24} />
            </span>
            <div className="min-w-0">
              <p className="font-medium leading-tight">내 프로필</p>
              <p className="mt-0.5 text-sm text-[var(--dim)]">
                테스터 모드 · 로그인 없이 사용
              </p>
            </div>
          </div>

</div>

        <p className="mt-2 px-1 text-sm text-[var(--dim)]">
          배포 테스트본이라 소셜 로그인은 없습니다. 데이터는 이 기기에만 저장됩니다.
        </p>
      </AccountSection>

      <AccountSection title="화면 테마">
        {/* 미리보기 카드 없이 한 줄 버튼으로 고른다 */}
        <div
          className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--surface-alt)] p-1"
          role="group"
          aria-label="화면 테마 선택"
        >
          {(
            [
              ["light", "라이트", Sun],
              ["system", "시스템", MonitorSmartphone],
              ["dark", "다크", Moon],
            ] as const
          ).map(([value, label, Icon]) => (
            <button
              key={value}
              type="button"
              aria-pressed={theme === value}
              aria-label={`화면 테마 ${label}`}
              onClick={() => onTheme(value)}
              className={`flex min-w-0 items-center justify-center gap-1.5 rounded-lg px-2 py-2.5 text-sm ${
                theme === value
                  ? "bg-[var(--surface-solid)] font-semibold text-[var(--text)] shadow-sm"
                  : "font-medium text-[var(--dim)]"
              }`}
            >
              <Icon size={15} aria-hidden className="shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>
        <p className="mt-2 px-1 text-xs text-[var(--dim)]">
          시스템은 기기 설정을 따라갑니다.
        </p>
      </AccountSection>

      <AccountSection title="알림">
        <div className="rounded-xl bg-[var(--today-card)] px-5 shadow-[var(--card-shadow)]">
          <SettingToggle
            label="마감 알림"
            desc="마감 3일 전부터, 앱을 열 때 하루 한 번 알려줍니다."
            checked={notifyDeadline}
            onChange={onNotifyDeadline}
          />
          <div className="border-t border-black/[0.06]">
            <SettingToggle
              label="타이머 알림"
              desc="작업 타이머가 3시간 넘게 켜져 있으면 알려줍니다."
              checked={notifyTimer}
              onChange={onNotifyTimer}
            />
          </div>
        </div>
      </AccountSection>

      <AccountSection title="구독">
        <Pricing data={data} billing={billing} setBilling={setBilling} onPick={onPickPlan} onStartProTrial={onStartProTrial} trialBusy={trialBusy} />
      </AccountSection>


      <AccountSection title="내 데이터">
        <div className="rounded-xl bg-[var(--today-card)] shadow-[var(--card-shadow)] px-5">
          <p className="py-4 text-sm text-[var(--dim)]">
            작품 {data.usage.projectCount}개 · 이미지 {data.usage.imageCount}장 · {fmtBytes(data.usage.storageBytes)}
          </p>
          <button
            type="button"
            onClick={onExport}
            className="flex w-full items-center gap-3 border-t border-black/[0.06] py-3.5 text-left font-medium"
          >
            <Download size={17} aria-hidden className="shrink-0 text-[var(--accent-strong)]" />
            <span className="flex-1">내 데이터 내려받기</span>
            <ChevronRight size={17} aria-hidden className="shrink-0 text-[var(--dim)]" />
          </button>
          <button
            type="button"
            onClick={onToggleTestMode}
            className="flex w-full items-center gap-3 border-t border-black/[0.06] py-3.5 text-left font-medium"
          >
            <FlaskConical size={17} aria-hidden className="shrink-0 text-[var(--accent-strong)]" />
            <span className="flex-1">
              테스터 모드 {testMode ? "끄기" : "켜기"}
              <span className="mt-0.5 block text-sm font-normal text-[var(--dim)]">
                {testMode
                  ? "지금은 이 브라우저에만 저장 중입니다. 끄면 원래 데이터로 돌아갑니다."
                  : "테스터 데이터가 이 브라우저에만 따로 저장됩니다."}
              </span>
            </span>
            <ChevronRight size={17} aria-hidden className="shrink-0 text-[var(--dim)]" />
          </button>
          {testMode && (
            <label className="flex w-full cursor-pointer items-center gap-3 border-t border-black/[0.06] py-3.5 text-left font-medium">
              <Download size={17} aria-hidden className="shrink-0 rotate-180 text-[var(--accent-strong)]" />
              <span className="flex-1">
                테스터 데이터 파일 가져오기
                <span className="mt-0.5 block text-sm font-normal text-[var(--dim)]">
                  테스터가 내보낸 파일을 불러와 그대로 열어봅니다.
                </span>
              </span>
              <ChevronRight size={17} aria-hidden className="shrink-0 text-[var(--dim)]" />
              <input
                type="file"
                accept="application/json,.json"
                aria-label="테스터 데이터 파일 가져오기"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) onImportTestData(file);
                  event.target.value = "";
                }}
              />
            </label>
          )}
          <button
            type="button"
            onClick={onDeleteAll}
            className="flex w-full items-center gap-3 border-t border-black/[0.06] py-3.5 text-left font-medium text-[var(--danger)]"
          >
            <Trash2 size={17} aria-hidden className="shrink-0" />
            <span className="flex-1">계정과 모든 데이터 삭제</span>
          </button>
        </div>
      </AccountSection>

      <AccountSection title="문제 신고">
        <BugReportSection testMode={testMode} onNotice={onNotice} />
      </AccountSection>
    </>
  );
}

function dateKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function fmtHM(min: number) {
  const total = Math.round(min);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function CalendarView({
  data,
  now,
  onNewWithDeadline,
  onOpenProject,
}: {
  data: State;
  now: number;
  onNewWithDeadline: (deadline: string) => void;
  onOpenProject: (id: number) => void;
}) {
  const today = new Date();
  const todayKey = dateKey(today);
  const [cursor, setCursor] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [selected, setSelected] = useState(todayKey);

  // 날짜별 작업 분 / 작품별 분 / 시간대 기록. 자정을 넘긴 세션은 날짜별로 나눈다.
  const { byDay, segmentsByDay } = useMemo(() => {
    const byDay = new Map<string, { minutes: number; perProject: Map<number, number> }>();
    const segmentsByDay = new Map<
      string,
      Array<{ projectId: number; startMs: number; endMs: number; active: boolean }>
    >();
    for (const session of data.sessions) {
      const startMs = new Date(session.startedAt).getTime();
      const endMs = session.endedAt ? new Date(session.endedAt).getTime() : now;
      if (endMs <= startMs) continue;
      let segStart = startMs;
      while (segStart < endMs) {
        const dayStart = new Date(segStart);
        dayStart.setHours(0, 0, 0, 0);
        const nextDayMs = dayStart.getTime() + 86400000;
        const segEnd = Math.min(endMs, nextDayMs);
        const key = dateKey(new Date(segStart));
        const minutes = (segEnd - segStart) / 60000;
        const entry = byDay.get(key) ?? { minutes: 0, perProject: new Map<number, number>() };
        entry.minutes += minutes;
        entry.perProject.set(session.projectId, (entry.perProject.get(session.projectId) ?? 0) + minutes);
        byDay.set(key, entry);
        segmentsByDay.set(key, [
          ...(segmentsByDay.get(key) ?? []),
          { projectId: session.projectId, startMs: segStart, endMs: segEnd, active: !session.endedAt },
        ]);
        segStart = segEnd;
      }
    }
    for (const segments of segmentsByDay.values()) segments.sort((a, b) => a.startMs - b.startMs);
    return { byDay, segmentsByDay };
  }, [data.sessions, now]);

  const deadlinesByDay = useMemo(() => {
    const map = new Map<string, Project[]>();
    for (const project of data.projects) {
      if (!project.deadline) continue;
      map.set(project.deadline, [...(map.get(project.deadline) ?? []), project]);
    }
    return map;
  }, [data.projects]);

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  // 앞뒤 달 날짜까지 채워 6주 그리드를 만든다 (빈칸 없음)
  const gridStart = new Date(year, month, 1 - firstWeekday);
  const cells = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
    return { key: dateKey(d), day: d.getDate(), inMonth: d.getMonth() === month };
  });

  const monthKeys = Array.from({ length: daysInMonth }, (_, i) => dateKey(new Date(year, month, i + 1)));
  const monthMinutes = monthKeys.reduce((sum, key) => sum + (byDay.get(key)?.minutes ?? 0), 0);
  const activeDays = monthKeys.filter((key) => (byDay.get(key)?.minutes ?? 0) > 0).length;
  const bestDay = monthKeys.reduce<{ key: string; minutes: number }>(
    (best, key) => {
      const minutes = byDay.get(key)?.minutes ?? 0;
      return minutes > best.minutes ? { key, minutes } : best;
    },
    { key: "", minutes: 0 },
  );
  const prevMonthDate = new Date(year, month - 1, 1);
  const prevPrefix = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, "0")}-`;
  const prevMonthMinutes = [...byDay.entries()]
    .filter(([key]) => key.startsWith(prevPrefix))
    .reduce((sum, [, entry]) => sum + entry.minutes, 0);
  const monthDelta =
    prevMonthMinutes > 0 ? Math.round(((monthMinutes - prevMonthMinutes) / prevMonthMinutes) * 100) : null;

  // 오늘부터 거꾸로 연속 작업일 (오늘 아직 안 했으면 어제부터)
  let streak = 0;
  const probe = new Date(today);
  if (!(byDay.get(dateKey(probe))?.minutes ?? 0)) probe.setDate(probe.getDate() - 1);
  while ((byDay.get(dateKey(probe))?.minutes ?? 0) > 0) {
    streak += 1;
    probe.setDate(probe.getDate() - 1);
  }

  const selectedDay = byDay.get(selected);
  const selectedSegments = segmentsByDay.get(selected) ?? [];
  const selectedDeadlines = deadlinesByDay.get(selected) ?? [];
  const selectedDate = new Date(`${selected}T00:00:00`);
  const selectedLabel = `${selectedDate.getMonth() + 1}월 ${selectedDate.getDate()}일 ${"일월화수목금토"[selectedDate.getDay()]}요일`;
  // 오늘 기준 상대 위치 (오늘/내일/어제/D-n/n일 전) — 날짜만으로는 감이 안 온다
  const dayDiff = Math.round(
    (selectedDate.getTime() - new Date(`${todayKey}T00:00:00`).getTime()) / 86400000,
  );
  const relativeLabel =
    dayDiff === 0 ? "오늘" : dayDiff === 1 ? "내일" : dayDiff === -1 ? "어제" : dayDiff > 1 ? `D-${dayDiff}` : `${-dayDiff}일 전`;

  const upcoming = data.projects
    .filter((p) => p.deadline && p.deadline >= todayKey && p.status !== "done")
    .sort((a, b) => ((a.deadline ?? "") < (b.deadline ?? "") ? -1 : 1))
    .slice(0, 5);

  const moveMonth = (delta: number) => setCursor(new Date(year, month + delta, 1));
  const pickDay = (key: string) => {
    setSelected(key);
    const d = new Date(`${key}T00:00:00`);
    if (d.getMonth() !== month || d.getFullYear() !== year) {
      setCursor(new Date(d.getFullYear(), d.getMonth(), 1));
    }
  };
  const goToday = () => {
    setCursor(new Date(today.getFullYear(), today.getMonth(), 1));
    setSelected(todayKey);
  };
  const fmtTime = (ms: number) => {
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };

  // 열품타식: 작업 시간에 따라 칸 색이 진해진다
  const heatClass = (minutes: number) => {
    if (minutes <= 0) return "bg-[var(--today-card)]";
    if (minutes < 60) return "bg-[var(--heat-1)]";
    if (minutes < 180) return "bg-[var(--heat-2)]";
    if (minutes < 360) return "bg-[var(--heat-3)] text-white";
    return "bg-[var(--accent-mark)] text-[var(--on-mark)]";
  };

  return (
    <>
      <section aria-label="이번 달 작업 요약" className="rounded-xl bg-[var(--today-card)] p-6 shadow-[var(--card-shadow)]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-[var(--dim)]">
              {year}년 {month + 1}월 작업
            </p>
            <p className="mt-1.5 text-4xl font-bold tabular-nums leading-none tracking-tight">
              {fmtMinutes(monthMinutes)}
            </p>
            {monthDelta !== null && (
              <p className="mt-2 text-xs font-medium text-[var(--dim)]">
                지난달보다 {monthDelta >= 0 ? "+" : ""}
                {monthDelta}%
              </p>
            )}
          </div>
          <p className="glass-chip flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold">
            <Flame size={16} aria-hidden /> {streak}일 연속
          </p>
        </div>
        <div className="mt-6 grid grid-cols-3 divide-x divide-[var(--border)] border-t border-[var(--border)] pt-4">
          {[
            { label: "작업한 날", value: `${activeDays}일` },
            { label: "하루 평균", value: activeDays ? fmtMinutes(monthMinutes / activeDays) : "00:00" },
            {
              label: "가장 많이 한 날",
              value: bestDay.minutes > 0 ? `${Number(bestDay.key.slice(8))}일 · ${fmtHM(bestDay.minutes)}` : "—",
            },
          ].map((item) => (
            <div key={item.label} className="px-1">
              <p className="text-base font-medium tabular-nums leading-tight">{item.value}</p>
              <p className="mt-0.5 text-xs text-[var(--dim)]">{item.label}</p>
            </div>
          ))}
        </div>
      </section>

      {/* PC·아이패드(md 이상): 캘린더와 다가오는 마감은 왼쪽, 선택한 날짜는 오른쪽에 붙인다 */}
      <div className="mt-8 md:grid md:grid-cols-[minmax(0,1fr)_15.5rem] md:items-start md:gap-5 lg:grid-cols-[minmax(0,1fr)_16.5rem] lg:gap-6">
      <div className="min-w-0">
      <section aria-label="월간 캘린더">
        <div className="flex items-center justify-between">
          <h2 className="text-[22px] font-bold">
            {year}년 {month + 1}월
          </h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={goToday}
              className="rounded-full bg-[var(--surface-alt)] px-3 py-1.5 text-sm font-medium"
            >
              오늘
            </button>
            <button
              type="button"
              aria-label="이전 달"
              onClick={() => moveMonth(-1)}
              className="rounded-full bg-[var(--surface-alt)] p-2"
            >
              <ChevronLeft size={18} aria-hidden />
            </button>
            <button
              type="button"
              aria-label="다음 달"
              onClick={() => moveMonth(1)}
              className="rounded-full bg-[var(--surface-alt)] p-2"
            >
              <ChevronRight size={18} aria-hidden />
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-7 gap-1.5 text-center text-xs font-medium text-[var(--dim)]" aria-hidden>
          {["일", "월", "화", "수", "목", "금", "토"].map((day, i) => (
            <span key={day} className={i === 0 ? "text-[var(--danger)]" : i === 6 ? "text-[var(--accent-strong)]" : ""}>
              {day}
            </span>
          ))}
        </div>

        <div className="mt-2 grid grid-cols-7 gap-1.5">
          {cells.map(({ key, day, inMonth }) => {
            const minutes = byDay.get(key)?.minutes ?? 0;
            const dayDeadlines = deadlinesByDay.get(key) ?? [];
            const isToday = key === todayKey;
            const isFuture = key > todayKey;
            const dark = minutes >= 180;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={selected === key}
                aria-label={`${key}${isToday ? " 오늘" : ""}${minutes > 0 ? ` 작업 ${fmtMinutes(minutes)}` : ""}${
                  dayDeadlines.length ? ` 마감 ${dayDeadlines.map((p) => p.title).join(", ")}` : ""
                }`}
                onClick={() => pickDay(key)}
                className={`relative flex h-[68px] flex-col items-center justify-start rounded-xl px-0.5 pt-1.5 sm:h-[78px] md:h-[68px] ${heatClass(
                  minutes,
                )} ${inMonth ? "" : "opacity-40"} ${
                  selected === key ? "shadow-[inset_0_0_0_2px_var(--accent-mark)]" : ""
                }`}
              >
                <span
                  className={`flex h-6 w-6 items-center justify-center rounded-full text-sm leading-none ${
                    isToday
                      ? dark
                        ? "bg-white font-semibold text-[#050505]"
                        : "bg-[var(--accent-mark)] font-semibold text-[var(--on-mark)]"
                      : `font-medium ${isFuture && minutes <= 0 ? "text-[var(--dim)]" : ""}`
                  }`}
                >
                  {day}
                </span>
                <span className="mt-1 text-[11px] font-medium tabular-nums leading-none">
                  {minutes > 0 ? fmtHM(minutes) : ""}
                </span>
                {dayDeadlines.length > 0 && (
                  <>
                    <span
                      aria-hidden
                      className={`absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-0.5 text-[10px] font-semibold leading-none ${
                        dark ? "bg-white text-[var(--danger)]" : "bg-[var(--danger)] text-[var(--on-danger)]"
                      }`}
                    >
                      {dayDeadlines.length}
                    </span>
                    <span
                      aria-hidden
                      className={`mt-auto hidden w-full truncate pb-1 text-center text-[10px] font-medium leading-tight sm:block md:hidden ${
                        dark ? "text-white/90" : "text-[var(--danger)]"
                      }`}
                    >
                      {dayDeadlines[0]?.title}
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--dim)]">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="flex overflow-hidden rounded">
              <span className="h-3 w-3 bg-[var(--heat-1)]" />
              <span className="h-3 w-3 bg-[var(--heat-2)]" />
              <span className="h-3 w-3 bg-[var(--heat-3)]" />
              <span className="h-3 w-3 bg-[var(--accent-mark)]" />
            </span>
            진할수록 오래 작업한 날
          </span>
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="flex h-4 w-4 items-center justify-center rounded-full bg-[var(--danger)] text-[10px] font-semibold text-[var(--on-danger)]"
            >
              1
            </span>
            마감일
          </span>
        </div>
      </section>

      <section aria-label="다가오는 마감" className="mt-10 rounded-xl bg-[var(--today-card)] shadow-[var(--card-shadow)] p-5">
        <div className="flex items-baseline justify-between">
          <h2 className="text-[20px] font-bold">다가오는 마감</h2>
          {upcoming.length > 0 && (
            <p className="text-sm font-medium text-[var(--dim)]">{upcoming.length}개</p>
          )}
        </div>
        {upcoming.length > 0 ? (
          <ul className="mt-2">
            {upcoming.map((project) => {
              const left = dday(project.deadline) ?? 0;
              const deadlineDate = project.deadline ? new Date(`${project.deadline}T00:00:00`) : null;
              return (
                <li key={project.id} className="border-t border-[var(--border)] first:border-t-0">
                  <button
                    type="button"
                    onClick={() => project.deadline && pickDay(project.deadline)}
                    aria-label={`${project.title} ${left === 0 ? "오늘" : `D-${left}`} 마감, 달력에서 보기`}
                    className="flex w-full items-center gap-3 py-3 text-left"
                  >
                    <span
                      aria-hidden
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--danger)] text-[var(--on-danger)]"
                    >
                      <Flag size={15} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{project.title}</span>
                      <span className="text-sm text-[var(--dim)]">
                        {deadlineDate
                          ? `${deadlineDate.getMonth() + 1}월 ${deadlineDate.getDate()}일 ${"일월화수목금토"[deadlineDate.getDay()]}요일 마감`
                          : ""}
                        {" · "}
                        {STATUS_LABEL[project.status]} {progress(project)}%
                      </span>
                      <ProgressBar project={project} className="mt-1.5 max-w-40" />
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
                        left <= 3 ? "bg-[var(--danger)] text-[var(--on-danger)]" : "bg-[var(--surface-alt)]"
                      }`}
                    >
                      {left === 0 ? "오늘" : `D-${left}`}
                    </span>
                    <ChevronRight size={16} aria-hidden className="shrink-0 text-[var(--dim)]" />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-[var(--dim)]">다가오는 마감이 없어요.</p>
        )}
      </section>

      </div>

      <div className="min-w-0">
      <section aria-label="선택한 날짜" className="mt-6 rounded-xl bg-[var(--today-card)] shadow-[var(--card-shadow)] p-5 md:mt-0 md:p-4">
        <div className="flex items-start justify-between gap-3">
          <h2 className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[20px] font-bold leading-tight md:text-[17px]">
            {selectedLabel}
            <span
              className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${
                dayDiff === 0 ? "glass-main" : "glass-chip"
              }`}
            >
              {relativeLabel}
            </span>
          </h2>
          <p className="shrink-0 text-right">
            <span className="block text-[11px] font-medium leading-tight text-[var(--dim)]">작업 시간</span>
            <span className="block whitespace-nowrap text-lg font-bold tabular-nums leading-tight md:text-[16px]">
              {selectedDay ? fmtMinutes(selectedDay.minutes) : "00:00"}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNewWithDeadline(selected)}
          className="glass-main mt-4 flex w-full flex-col items-center justify-center gap-0.5 rounded-xl px-3 py-3"
        >
          <span className="flex items-center gap-1.5 font-semibold">
            <Plus size={17} aria-hidden /> 새 작품 만들기
          </span>
          <span className="text-xs opacity-70">
            {selectedDate.getMonth() + 1}월 {selectedDate.getDate()}일 마감으로
          </span>
        </button>

        <h3 className="mt-5 flex items-center gap-1.5 border-t border-[var(--border)] pt-4 text-sm font-bold">
          <Clock size={15} aria-hidden className="text-[var(--dim)]" />
          작업 기록
          {selectedDay && selectedDay.perProject.size > 0 && (
            <span className="font-medium text-[var(--dim)]">작품 {selectedDay.perProject.size}개</span>
          )}
        </h3>

        {selectedDay && selectedDay.perProject.size > 0 ? (
          <ul className="mt-3 space-y-3">
            {[...selectedDay.perProject.entries()]
              .sort((a, b) => b[1] - a[1])
              .map(([projectId, minutes]) => {
                const project = data.projects.find((p) => p.id === projectId);
                const pct = selectedDay.minutes ? Math.round((minutes / selectedDay.minutes) * 100) : 0;
                return (
                  <li key={projectId}>
                    <button
                      type="button"
                      onClick={() => project && onOpenProject(project.id)}
                      className="w-full text-left"
                      aria-label={`${project?.title ?? "작품"} 작업 탭에서 열기`}
                    >
                      <span className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="min-w-0 truncate font-medium">{project?.title ?? "삭제된 작품"}</span>
                        <span className="shrink-0 tabular-nums text-[var(--dim)]">
                          {fmtHM(minutes)} · {pct}%
                        </span>
                      </span>
                      <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-[var(--surface-alt)]">
                        <span
                          className="block h-full rounded-full bg-[var(--accent-mark)]"
                          style={{ width: `${pct}%` }}
                        />
                      </span>
                    </button>
                  </li>
                );
              })}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-[var(--dim)]">
            {dayDiff > 0
              ? "아직 오지 않은 날짜예요."
              : dayDiff === 0
                ? "아직 기록이 없어요. 작품에서 ▶를 누르면 여기에 쌓여요."
                : "이 날은 작업 기록이 없어요."}
          </p>
        )}

        {selectedSegments.length > 0 && (
          <>
          <p className="mb-2 mt-5 text-xs font-semibold text-[var(--dim)]">시간대별</p>
          <ul className="space-y-0" aria-label="시간대별 작업 기록">
            {selectedSegments.map((segment, i) => {
              const project = data.projects.find((p) => p.id === segment.projectId);
              const minutes = (segment.endMs - segment.startMs) / 60000;
              return (
                <li key={`${segment.startMs}-${i}`} className="flex gap-3">
                  <span className="w-[92px] shrink-0 pt-0.5 text-right text-xs font-medium tabular-nums text-[var(--dim)]">
                    {fmtTime(segment.startMs)}–{segment.active ? "진행 중" : fmtTime(segment.endMs)}
                  </span>
                  <span aria-hidden className="flex flex-col items-center">
                    <span
                      className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${
                        segment.active ? "animate-pulse bg-[var(--danger)]" : "bg-[var(--accent-mark)]"
                      }`}
                    />
                    {i < selectedSegments.length - 1 && <span className="w-0.5 flex-1 bg-[var(--border)]" />}
                  </span>
                  <span className="min-w-0 flex-1 pb-4">
                    <span className="block truncate text-sm font-medium">{project?.title ?? "삭제된 작품"}</span>
                    <span className="text-xs tabular-nums text-[var(--dim)]">{fmtMinutes(minutes)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
          </>
        )}

        <h3 className="mt-5 flex items-center gap-1.5 border-t border-[var(--border)] pt-4 text-sm font-bold">
          <Flag size={15} aria-hidden className="text-[var(--danger)]" />
          마감 작품
          {selectedDeadlines.length > 0 && (
            <span className="font-medium text-[var(--dim)]">{selectedDeadlines.length}개</span>
          )}
        </h3>
        {selectedDeadlines.length > 0 ? (
          <ul className="mt-3 space-y-2">
            {selectedDeadlines.map((project) => (
              <li key={project.id}>
                <button
                  type="button"
                  onClick={() => onOpenProject(project.id)}
                  aria-label={`${project.title} 마감, ${STATUS_LABEL[project.status]} ${progress(project)}%, 작업 탭에서 열기`}
                  className="flex w-full items-center gap-3 rounded-xl bg-[var(--warn-soft)] px-3.5 py-3 text-left"
                >
                  <span
                    aria-hidden
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--danger)] text-[var(--on-danger)]"
                  >
                    <Flag size={15} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{project.title}</span>
                    <span className="text-xs text-[var(--dim)]">
                      {STATUS_LABEL[project.status]} · {progress(project)}%
                    </span>
                    <ProgressBar project={project} className="mt-1.5 max-w-40" />
                  </span>
                  <ChevronRight size={16} aria-hidden className="shrink-0 text-[var(--dim)]" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-[var(--dim)]">이 날 마감인 작품이 없어요.</p>
        )}

      </section>
      </div>
      </div>
    </>
  );
}
