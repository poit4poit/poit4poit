import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { bytesToBase64 } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import { ChevronRight, Paperclip, Trash2, X } from "lucide-react";
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

const CATEGORIES = ["버그·오류", "기능 요청", "디자인·사용성", "속도·성능", "계정·구독", "기타"] as const;
type Category = (typeof CATEGORIES)[number];

const ALLOWED_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/webm",
  "video/quicktime",
];
const MAX_FILES = 5;
const MAX_TOTAL_BYTES = 15 * 1024 * 1024;

type Report = ApiResponse<typeof api, "listBugReports">["reports"][number];

interface PendingFile {
  id: number;
  file: File;
  previewUrl: string | null;
}

function fmtBytes(bytes: number) {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

function fmtDate(iso: string) {
  const date = new Date(iso);
  return `${date.getMonth() + 1}월 ${date.getDate()}일 ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** 사용자가 포함하기로 했을 때만 붙는 진단 데이터. 개인정보는 넣지 않는다. */
function diagnosticsText(testMode: boolean) {
  const lines = [
    `화면: 계정 탭에서 신고`,
    `테스터 모드: ${testMode ? "켜짐" : "꺼짐"}`,
    `창 크기: ${window.innerWidth}×${window.innerHeight} (픽셀 비율 ${window.devicePixelRatio})`,
    `언어: ${navigator.language}`,
    `시간대: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`,
    `브라우저: ${navigator.userAgent}`,
    `제출 시각: ${new Date().toISOString()}`,
  ];
  return lines.join("\n");
}

function BugReportModal({
  testMode,
  onClose,
  onSubmitted,
}: {
  testMode: boolean;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<Category | "">("");
  const [includeDiagnostics, setIncludeDiagnostics] = useState(false);
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const nextFileId = useRef(1);
  const filesRef = useRef<PendingFile[]>([]);
  filesRef.current = files;

  // 창을 닫을 때 미리보기 주소를 정리한다.
  useEffect(
    () => () => {
      for (const pending of filesRef.current) {
        if (pending.previewUrl) URL.revokeObjectURL(pending.previewUrl);
      }
    },
    [],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const submit = useMutation({
    mutationFn: async () => {
      const attachments = [];
      for (const pending of files) {
        const buffer = new Uint8Array(await pending.file.arrayBuffer());
        attachments.push({
          fileName: pending.file.name,
          mimeType: pending.file.type,
          dataBase64: bytesToBase64(buffer),
        });
      }
      return api.submitBugReport({
        description: description.trim(),
        // 제출 전에 카테고리 선택을 검사하므로 비어 있지 않다.
        category: category as Category,
        diagnostics: includeDiagnostics ? diagnosticsText(testMode) : "",
        attachments,
      });
    },
    onSuccess: () => {
      onSubmitted();
      onClose();
    },
    onError: (mutationError) => {
      setError(
        mutationError instanceof Error
          ? mutationError.message
          : "신고를 제출하지 못했습니다. 다시 시도해 주세요.",
      );
    },
  });

  const addFiles = (incoming: File[]) => {
    setError(null);
    const accepted: PendingFile[] = [];
    for (const file of incoming) {
      if (!ALLOWED_TYPES.includes(file.type)) {
        setError("PNG·JPG·WebP·GIF 이미지와 MP4·WebM·MOV 동영상만 첨부할 수 있습니다.");
        continue;
      }
      accepted.push({
        id: nextFileId.current++,
        file,
        previewUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : null,
      });
    }
    if (!accepted.length) return;
    setFiles((prev) => {
      const next = [...prev, ...accepted];
      if (next.length > MAX_FILES) {
        setError(`첨부 파일은 ${MAX_FILES}개까지 넣을 수 있습니다.`);
        for (const extra of next.slice(MAX_FILES)) {
          if (extra.previewUrl) URL.revokeObjectURL(extra.previewUrl);
        }
        return next.slice(0, MAX_FILES);
      }
      const total = next.reduce((sum, pending) => sum + pending.file.size, 0);
      if (total > MAX_TOTAL_BYTES) {
        setError("첨부 파일은 모두 합쳐 15MB까지 보낼 수 있습니다.");
        for (const pending of accepted) {
          if (pending.previewUrl) URL.revokeObjectURL(pending.previewUrl);
        }
        return prev;
      }
      return next;
    });
  };

  const removeFile = (id: number) => {
    setFiles((prev) => {
      const target = prev.find((pending) => pending.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((pending) => pending.id !== id);
    });
  };

  const onSubmit = () => {
    if (!description.trim()) {
      setError("문제 설명을 입력해 주세요.");
      return;
    }
    if (!category) {
      setError("카테고리를 선택해 주세요.");
      return;
    }
    setError(null);
    submit.mutate();
  };

  return (
    <div
      className="motion-fade fixed inset-0 z-[80] flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="문제 신고"
    >
      <button
        type="button"
        aria-label="문제 신고 닫기"
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <div className="motion-pop relative max-h-[92dvh] w-full max-w-[560px] overflow-y-auto rounded-t-[28px] bg-[var(--surface-solid)] p-5 pb-safe-offset-5 shadow-[0_16px_48px_rgb(0_0_0/0.25)] sm:rounded-[28px] sm:p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-[20px] font-bold">문제 신고</h2>
          <button
            type="button"
            aria-label="닫기"
            onClick={onClose}
            className="flex h-9 w-9 min-h-0 items-center justify-center rounded-full bg-[var(--surface-alt)] text-[var(--text)]"
          >
            <X size={17} aria-hidden />
          </button>
        </div>

        <label className="sr-only" htmlFor="bug-report-description">
          문제 설명
        </label>
        <textarea
          id="bug-report-description"
          {...FIELDS.submitBugReport.description}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="발생한 문제 또는 작동하지 않는 기능에 대해 설명해주세요..."
          rows={7}
          className="mt-4 w-full resize-none rounded-2xl bg-[var(--surface-alt)] px-4 py-3.5 text-[15px] leading-relaxed text-[var(--text)] shadow-none outline-none placeholder:text-[var(--dim)]"
        />

        <label className="mt-3 flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[var(--surface-alt)] px-3 py-3 text-[14.5px] font-medium text-[var(--text)]">
          <Paperclip size={17} aria-hidden className="shrink-0" />
          <span className="truncate">파일 추가</span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
            multiple
            aria-label="파일 추가"
            className="sr-only"
            onChange={(event) => {
              addFiles(Array.from(event.target.files ?? []));
              event.target.value = "";
            }}
          />
        </label>

        {files.length > 0 && (
          <ul className="mt-3 space-y-2">
            {files.map((pending) => (
              <li
                key={pending.id}
                className="flex items-center gap-3 rounded-xl bg-[var(--surface-alt)] px-3 py-2"
              >
                {pending.previewUrl ? (
                  <img
                    src={pending.previewUrl}
                    alt=""
                    className="h-10 w-10 shrink-0 rounded-lg object-cover"
                  />
                ) : (
                  <span
                    aria-hidden
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-solid)] text-[11px] font-semibold text-[var(--dim)]"
                  >
                    동영상
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{pending.file.name}</span>
                  <span className="block text-xs text-[var(--dim)]">{fmtBytes(pending.file.size)}</span>
                </span>
                <button
                  type="button"
                  aria-label={`${pending.file.name} 첨부 빼기`}
                  onClick={() => removeFile(pending.id)}
                  className="flex h-8 w-8 min-h-0 shrink-0 items-center justify-center rounded-full text-[var(--dim)] hover:text-[var(--text)]"
                >
                  <X size={15} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}

        <label htmlFor="bug-report-category" className="mt-5 block text-[15px] font-semibold">
          카테고리
        </label>
        <select
          id="bug-report-category"
          aria-label="카테고리 선택"
          value={category}
          onChange={(event) => setCategory(event.target.value as Category | "")}
          className="mt-2 w-full appearance-none rounded-full bg-[var(--surface-alt)] px-4 py-3 text-[15px] text-[var(--text)] shadow-none outline-none"
        >
          <option value="" disabled>
            카테고리 선택
          </option>
          {CATEGORIES.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>

        <label className="mt-4 flex cursor-pointer items-start gap-2.5 text-[14.5px]">
          <input
            type="checkbox"
            aria-label="신고에 진단 데이터 포함하기"
            checked={includeDiagnostics}
            onChange={(event) => setIncludeDiagnostics(event.target.checked)}
            className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-[var(--accent-mark)]"
          />
          <span>
            신고에 진단 데이터 포함하기
            <span className="block text-[13px] text-[var(--dim)]">
              화면 크기와 브라우저 정보만 함께 보냅니다.
            </span>
          </span>
        </label>

        {testMode && (
          <p className="mt-4 rounded-xl bg-[var(--surface-alt)] px-3.5 py-2.5 text-[13px] leading-relaxed text-[var(--dim)]">
            테스터 모드에서는 신고가 이 브라우저에 저장되고, 데이터 내보내기 파일에 포함됩니다.
            내보낸 파일을 담당자에게 보내 주세요.
          </p>
        )}

        {error && (
          <p role="alert" className="mt-4 text-[13.5px] font-medium text-[var(--danger)]">
            {error}
          </p>
        )}

        <button
          type="button"
          disabled={submit.isPending}
          onClick={onSubmit}
          className="glass-main mt-5 w-full rounded-full py-3.5 text-[15.5px] font-semibold disabled:opacity-50"
        >
          {submit.isPending ? "제출 중..." : "제출"}
        </button>
      </div>
    </div>
  );
}

function ReportRow({ report, onDelete }: { report: Report; onDelete: () => void }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <li className="border-t border-black/[0.06] py-3.5 first:border-t-0">
      <div className="flex items-center gap-2">
        <span className="glass-chip rounded-full px-2 py-0.5 text-[11.5px] font-semibold">
          {report.category}
        </span>
        <span className="text-xs text-[var(--dim)]">{fmtDate(report.createdAt)}</span>
        {confirming ? (
          <span className="ml-auto flex items-center gap-1.5 text-[13px]">
            <span className="text-[var(--dim)]">삭제할까요?</span>
            <button
              type="button"
              onClick={onDelete}
              className="min-h-0 rounded-md px-1.5 py-0.5 font-semibold text-[var(--danger)]"
            >
              삭제
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="min-h-0 rounded-md px-1.5 py-0.5 font-medium text-[var(--dim)]"
            >
              취소
            </button>
          </span>
        ) : (
          <button
            type="button"
            aria-label="신고 삭제"
            onClick={() => setConfirming(true)}
            className="ml-auto flex h-8 w-8 min-h-0 items-center justify-center rounded-full text-[var(--dim)] hover:text-[var(--danger)]"
          >
            <Trash2 size={15} aria-hidden />
          </button>
        )}
      </div>
      <p className="mt-1.5 whitespace-pre-wrap break-words text-[14.5px] leading-relaxed">
        {report.description}
      </p>
      {report.attachments.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {report.attachments.map((attachment) =>
            attachment.mimeType.startsWith("image/") ? (
              <a
                key={attachment.id}
                href={attachment.url}
                target="_blank"
                rel="noreferrer"
                aria-label={`${attachment.fileName} 크게 보기`}
                className="block"
              >
                <img
                  src={attachment.url}
                  alt={attachment.fileName}
                  className="h-16 w-16 rounded-lg object-cover"
                />
              </a>
            ) : (
              <video
                key={attachment.id}
                src={attachment.url}
                controls
                preload="metadata"
                aria-label={attachment.fileName}
                className="h-16 w-28 rounded-lg bg-black object-cover"
              />
            ),
          )}
        </div>
      )}
      {report.diagnostics && (
        <details className="mt-2">
          <summary className="cursor-pointer text-[13px] font-medium text-[var(--dim)]">
            진단 데이터
          </summary>
          <pre className="mt-1.5 whitespace-pre-wrap break-words rounded-lg bg-[var(--surface-alt)] px-3 py-2 text-[12px] leading-relaxed text-[var(--dim)]">
            {report.diagnostics}
          </pre>
        </details>
      )}
    </li>
  );
}

/** 계정 탭 문제 신고 섹션: 신고 창 열기 + 제출된 신고 목록. */
export function BugReportSection({
  testMode,
  onNotice,
}: {
  testMode: boolean;
  onNotice: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const reportsQuery = useQuery({
    queryKey: ["bug-reports"],
    queryFn: () => api.listBugReports({}),
  });
  const deleteReport = useMutation({
    mutationFn: (id: number) => api.deleteBugReport({ id }),
    onSuccess: () => onNotice("신고를 삭제했습니다."),
    onError: () => onNotice("신고를 삭제하지 못했습니다."),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["bug-reports"] }),
  });
  const reports = reportsQuery.data?.reports ?? [];

  return (
    <>
      <div className="rounded-xl bg-[var(--today-card)] px-5 shadow-[var(--card-shadow)]">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex w-full items-center gap-3 py-3.5 text-left font-medium"
        >
          <span className="flex-1">
            문제 신고하기
            <span className="mt-0.5 block text-sm font-normal text-[var(--dim)]">
              설명과 파일을 함께 보낼 수 있습니다.
            </span>
          </span>
          <ChevronRight size={17} aria-hidden className="shrink-0 text-[var(--dim)]" />
        </button>
        {reports.length > 0 && (
          <ul>
            {reports.map((report) => (
              <ReportRow
                key={report.id}
                report={report}
                onDelete={() => deleteReport.mutate(report.id)}
              />
            ))}
          </ul>
        )}
      </div>
      {open && (
        <BugReportModal
          testMode={testMode}
          onClose={() => setOpen(false)}
          onSubmitted={() => {
            void queryClient.invalidateQueries({ queryKey: ["bug-reports"] });
            onNotice(
              testMode
                ? "신고가 저장됐습니다. 데이터 내보내기 파일에 포함됩니다."
                : "문제 신고를 제출했습니다.",
            );
          }}
        />
      )}
    </>
  );
}
