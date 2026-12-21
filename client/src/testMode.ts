// 임시 테스터 모드: 서버·드라이브 저장 대신 이 브라우저(localStorage)에만
// 테스터 데이터를 따로 저장한다. 테스터끼리, 그리고 운영자 데이터와 섞이지 않는다.
// 나중에 실제 서버를 붙이면 이 파일의 저장 부분만 교체하면 된다.
// 테스터는 데이터 파일을 내보내 담당자에게 보낼 수 있고, 운영자는 그 파일을
// 테스트 모드에서 가져와 그대로 열어볼 수 있다.

const MODE_KEY = "poit-test-mode";
const DATA_KEY = "poit-test-data-v1";

type Status = "idea" | "doing" | "done";
type Plan = "free" | "standard" | "pro" | "studio";

interface TestProject {
  id: number;
  title: string;
  kind: string;
  status: Status;
  deadline: string | null;
  note: string;
  isTeam: boolean;
  doneSort: number;
  thumbnailDataUrl: string | null;
  thumbnailBoardItemId: number | null;
  thumbnailSizeBytes: number;
  createdAt: string;
  updatedAt: string;
  stages: Array<{ id: number; label: string; done: boolean }>;
}
interface TestBoardItem {
  id: number;
  projectId: number;
  kind: "memo" | "image" | "shape" | "drawing";
  text: string;
  imageDataUrl: string | null;
  sizeBytes: number;
  pinned: boolean;
  sortOrder: number;
  posX: number | null;
  posY: number | null;
  width: number | null;
  height: number | null;
  color: string;
  data: string;
  visible: boolean;
  groupId: string | null;
  createdAt: string;
}
interface TestStore {
  plan: Plan;
  billing: "monthly" | "yearly";
  proTrialEndsAt?: string | null;
  planBeforeTrial?: Plan | null;
  proTrialUsed?: boolean;
  provider: "google" | "apple" | null;
  projects: TestProject[];
  categories: Array<{ id: number; name: string; color: string }>;
  sessions: Array<{ id: number; projectId: number; startedAt: string; endedAt: string | null }>;
  boardItems: TestBoardItem[];
  invites: Array<{
    id: number;
    scope: "project" | "team";
    projectId: number | null;
    email: string;
    role: "view" | "edit";
    code: string;
    createdAt: string;
  }>;
  docs: Record<string, { markdown: string; updatedAt: string }>;
  bugReports: Array<{
    id: number;
    description: string;
    category: string;
    diagnostics: string;
    createdAt: string;
    attachments: Array<{
      id: number;
      fileName: string;
      mimeType: string;
      sizeBytes: number;
      dataUrl: string;
    }>;
  }>;
  branding: {
    displayName: string;
    role: string;
    tagline: string;
    links: Array<{ id: number; url: string }>;
    colorMint: string;
    colorBlack: string;
    colorWhite: string;
    colorGrey: string;
    avatarDataUrl: string | null;
    portfolioColumns: number;
    portfolioRatio: "1:1" | "4:5" | "16:9";
  };
  nextId: number;
}

const STAGE_TEMPLATES: Record<string, string[]> = {
  "3D 캐릭터": ["콘셉트·레퍼런스", "스컬핑", "리토폴로지·UV", "텍스처", "리깅·포즈", "렌더·게시"],
  "일러스트": ["러프 스케치", "선화", "채색", "후보정", "게시"],
  "게임 프로젝트": ["기획", "프로토타입", "아트 제작", "구현", "테스트", "출시 준비"],
  "기타": ["기획", "제작", "마감", "게시"],
};
const DEFAULT_CATEGORIES = ["3D 캐릭터", "일러스트", "게임 프로젝트", "기타"];

function emptyStore(): TestStore {
  return {
    // 테스트 중 작품 개수 제한에 막히지 않게 Pro로 시작한다. 계정 탭에서 바꿀 수 있다.
    plan: "pro",
    billing: "monthly",
    proTrialEndsAt: null,
    planBeforeTrial: null,
    proTrialUsed: false,
    provider: null,
    projects: [],
    categories: [],
    sessions: [],
    boardItems: [],
    invites: [],
    docs: {},
    bugReports: [],
    branding: {
      displayName: "테스터",
      role: "",
      tagline: "",
      links: [],
      colorMint: "#8FEBCB",
      colorBlack: "#020202",
      colorWhite: "#FFFFFF",
      colorGrey: "#E6E6E6",
      avatarDataUrl: null,
      portfolioColumns: 3,
      portfolioRatio: "1:1",
    },
    nextId: 1,
  };
}

function load(): TestStore {
  try {
    const raw = window.localStorage.getItem(DATA_KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as Partial<TestStore>;
    return { ...emptyStore(), ...parsed, branding: { ...emptyStore().branding, ...(parsed.branding ?? {}) } };
  } catch {
    return emptyStore();
  }
}
function save(store: TestStore) {
  try {
    window.localStorage.setItem(DATA_KEY, JSON.stringify(store));
  } catch {
    throw new Error(
      "이 브라우저 저장공간이 부족합니다. 데이터 파일을 내보낸 뒤 큰 이미지를 지워 주세요.",
    );
  }
}

/** ?test=1 링크로 들어오면 테스트 모드를 켜고 이 브라우저에 기억한다. ?test=0이면 끈다. */
export function isTestMode(): boolean {
  try {
    const param = new URLSearchParams(window.location.search).get("test");
    if (param === "1") window.localStorage.setItem(MODE_KEY, "1");
    if (param === "0") window.localStorage.removeItem(MODE_KEY);
    return window.localStorage.getItem(MODE_KEY) === "1";
  } catch {
    return false;
  }
}
export function setTestMode(on: boolean) {
  try {
    if (on) window.localStorage.setItem(MODE_KEY, "1");
    else window.localStorage.removeItem(MODE_KEY);
  } catch {
    // 저장 못 해도 새로고침 뒤에는 꺼진 상태로 보인다.
  }
}

/** 테스터 데이터 전체를 파일로 내보낸다. 담당자에게 보내면 드라이브에 모아둘 수 있다. */
export function exportTestData() {
  const payload = {
    kind: "poit-test-data",
    version: 1,
    exportedAt: new Date().toISOString(),
    store: load(),
  };
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}-${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}`;
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `poit-test-${stamp}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

/** 내보낸 테스터 데이터 파일을 이 브라우저 테스트 모드로 불러온다. */
export function importTestData(text: string) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("데이터 파일을 읽지 못했습니다. 내보낸 JSON 파일인지 확인해 주세요.");
  }
  const payload = parsed as { kind?: string; store?: Partial<TestStore> };
  if (payload.kind !== "poit-test-data" || !payload.store) {
    throw new Error("POIT 테스터 데이터 파일이 아닙니다.");
  }
  const store: TestStore = {
    ...emptyStore(),
    ...payload.store,
    branding: { ...emptyStore().branding, ...(payload.store.branding ?? {}) },
  };
  // 가져온 파일의 이미지는 data: 주소만 허용한다. 외부 주소가 섞여 있으면 버린다.
  const onlyDataUrl = (value: string | null) =>
    value && /^data:image\/(jpeg|png|webp);base64,/.test(value) ? value : null;
  for (const project of store.projects) {
    project.thumbnailDataUrl = onlyDataUrl(project.thumbnailDataUrl);
  }
  for (const item of store.boardItems) {
    item.imageDataUrl = onlyDataUrl(item.imageDataUrl);
  }
  store.branding.avatarDataUrl = onlyDataUrl(store.branding.avatarDataUrl);
  // 신고 첨부도 data: 주소만 허용한다. 외부 주소가 섞여 있으면 그 첨부만 버린다.
  for (const report of store.bugReports ?? []) {
    report.attachments = (report.attachments ?? []).filter((attachment) =>
      /^data:(image\/(jpeg|png|webp|gif)|video\/(mp4|webm|quicktime));base64,/.test(
        attachment.dataUrl ?? "",
      ),
    );
  }
  save(store);
}

function usageOf(store: TestStore) {
  const images = store.boardItems.filter((i) => i.kind === "image");
  const thumbnails = store.projects.filter((p) => p.thumbnailDataUrl);
  return {
    projectCount: store.projects.length,
    imageCount: images.length + thumbnails.length,
    storageBytes:
      images.reduce((sum, i) => sum + i.sizeBytes, 0) +
      thumbnails.reduce((sum, p) => sum + p.thumbnailSizeBytes, 0),
  };
}
function dataUrlBytes(dataBase64: string) {
  return Math.floor((dataBase64.length * 3) / 4);
}

type Args = Record<string, unknown>;
const num = (v: unknown) => (typeof v === "number" ? v : 0);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const nullableNum = (v: unknown) => (typeof v === "number" ? v : null);

function mutate<T>(fn: (store: TestStore) => T): T {
  const store = load();
  const result = fn(store);
  save(store);
  return result;
}
function findProject(store: TestStore, id: number) {
  const project = store.projects.find((p) => p.id === id);
  if (!project) throw new Error("작품을 찾지 못했습니다.");
  return project;
}
function nextSortOrder(store: TestStore, projectId: number) {
  const siblings = store.boardItems.filter((i) => i.projectId === projectId);
  return siblings.length ? Math.min(...siblings.map((i) => i.sortOrder)) - 1 : 0;
}
function maxSortOrder(store: TestStore, projectId: number) {
  const siblings = store.boardItems.filter((i) => i.projectId === projectId);
  return siblings.length ? Math.max(...siblings.map((i) => i.sortOrder)) + 1 : 0;
}
function addBoardItem(store: TestStore, item: Omit<TestBoardItem, "id" | "createdAt">) {
  const created: TestBoardItem = {
    ...item,
    id: store.nextId++,
    createdAt: new Date().toISOString(),
  };
  store.boardItems.unshift(created);
  return created;
}

// 서버 액션과 같은 이름·같은 응답 모양으로, 저장만 이 브라우저에서 한다.
export const testHandlers: Record<string, (args: Args) => Promise<unknown>> = {
  getState: async () => {
    const store = load();
    if (store.proTrialEndsAt && new Date(store.proTrialEndsAt).getTime() <= Date.now()) {
      store.plan = store.planBeforeTrial ?? "free";
      store.proTrialEndsAt = null;
      store.planBeforeTrial = null;
      save(store);
    }
    const nowMs = Date.now();
    const totalByProject = new Map<number, number>();
    for (const s of store.sessions) {
      const minutes = Math.max(
        0,
        ((s.endedAt ? new Date(s.endedAt).getTime() : nowMs) - new Date(s.startedAt).getTime()) / 60000,
      );
      totalByProject.set(s.projectId, (totalByProject.get(s.projectId) ?? 0) + minutes);
    }
    return {
      plan: store.plan,
      billing: store.billing,
      proTrialEndsAt: store.proTrialEndsAt ?? null,
      proTrialUsed: store.proTrialUsed ?? false,
      account: { provider: store.provider },
      projects: [...store.projects]
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((p) => {
          let thumbnailUrl = p.thumbnailDataUrl;
          if (!thumbnailUrl && p.thumbnailBoardItemId) {
            thumbnailUrl =
              store.boardItems.find(
                (i) => i.id === p.thumbnailBoardItemId && i.projectId === p.id && i.kind === "image",
              )?.imageDataUrl ?? null;
          }
          return {
            id: p.id,
            title: p.title,
            kind: p.kind,
            status: p.status,
            deadline: p.deadline,
            note: p.note,
            isTeam: p.isTeam,
            doneSort: p.doneSort,
            thumbnailUrl,
            thumbnailBoardItemId: !p.thumbnailDataUrl && thumbnailUrl ? p.thumbnailBoardItemId : null,
            createdAt: p.createdAt,
            totalMinutes: totalByProject.get(p.id) ?? 0,
            stages: p.stages,
          };
        }),
      categories: store.categories,
      portfolioItems: [],
      sessions: [...store.sessions]
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
        .slice(0, 300),
      boardItems: store.boardItems.map(({ imageDataUrl, ...item }) => ({
        ...item,
        imageUrl: imageDataUrl,
      })),
      invites: store.invites,
      branding: {
        displayName: store.branding.displayName,
        role: store.branding.role,
        tagline: store.branding.tagline,
        links: store.branding.links,
        colorMint: store.branding.colorMint,
        colorBlack: store.branding.colorBlack,
        colorWhite: store.branding.colorWhite,
        colorGrey: store.branding.colorGrey,
        avatarUrl: store.branding.avatarDataUrl,
        portfolioColumns: store.branding.portfolioColumns,
        portfolioRatio: store.branding.portfolioRatio,
      },
      characterSheets: [],
      usage: usageOf(store),
    };
  },
  createProject: async (args) =>
    mutate((store) => {
      const now = new Date().toISOString();
      const kind = str(args.kind) || "기타";
      const status = (str(args.status) || "doing") as Status;
      const project: TestProject = {
        id: store.nextId++,
        title: str(args.title).trim(),
        kind,
        status,
        deadline: typeof args.deadline === "string" ? args.deadline : null,
        note: str(args.note),
        isTeam: args.isTeam === true,
        doneSort:
          status === "done"
            ? Math.max(0, ...store.projects.filter((p) => p.status === "done").map((p) => p.doneSort + 1))
            : 0,
        thumbnailDataUrl: null,
        thumbnailBoardItemId: null,
        thumbnailSizeBytes: 0,
        createdAt: now,
        updatedAt: now,
        stages: (STAGE_TEMPLATES[kind] ?? STAGE_TEMPLATES["기타"] ?? []).map((label) => ({
          id: store.nextId++,
          label,
          done: false,
        })),
      };
      store.projects.unshift(project);
      return { id: project.id };
    }),
  updateProject: async (args) =>
    mutate((store) => {
      const project = findProject(store, num(args.id));
      const status = str(args.status) as Status;
      if (status === "done" && project.status !== "done") {
        project.doneSort = Math.max(
          0,
          ...store.projects.filter((p) => p.status === "done").map((p) => p.doneSort + 1),
        );
      }
      project.title = str(args.title).trim();
      project.kind = str(args.kind);
      project.status = status;
      project.deadline = typeof args.deadline === "string" ? args.deadline : null;
      project.note = str(args.note);
      project.isTeam = args.isTeam === true;
      project.updatedAt = new Date().toISOString();
      return { ok: true };
    }),
  renameProject: async (args) =>
    mutate((store) => {
      const project = findProject(store, num(args.id));
      project.title = str(args.title).trim();
      project.updatedAt = new Date().toISOString();
      return { ok: true };
    }),
  reorderDoneProjects: async (args) =>
    mutate((store) => {
      const ids = Array.isArray(args.ids) ? args.ids : [];
      ids.forEach((id, index) => {
        const project = store.projects.find((p) => p.id === id && p.status === "done");
        if (project) project.doneSort = index;
      });
      return { ok: true };
    }),
  setProjectThumbnailFromBoard: async (args) =>
    mutate((store) => {
      const project = findProject(store, num(args.projectId));
      project.thumbnailBoardItemId = nullableNum(args.boardItemId);
      project.thumbnailDataUrl = null;
      project.thumbnailSizeBytes = 0;
      project.updatedAt = new Date().toISOString();
      return { ok: true };
    }),
  uploadProjectThumbnail: async (args) =>
    mutate((store) => {
      const project = findProject(store, num(args.projectId));
      const dataBase64 = str(args.dataBase64);
      project.thumbnailDataUrl = `data:${str(args.mimeType) || "image/jpeg"};base64,${dataBase64}`;
      project.thumbnailBoardItemId = null;
      project.thumbnailSizeBytes = dataUrlBytes(dataBase64);
      project.updatedAt = new Date().toISOString();
      return { ok: true };
    }),
  createCategory: async (args) =>
    mutate((store) => {
      const name = str(args.name).replace(/^#+/, "").replace(/\s+/g, " ").trim();
      if (!name) throw new Error("카테고리 이름을 입력해 주세요.");
      const taken = [...DEFAULT_CATEGORIES, ...store.categories.map((c) => c.name)].some(
        (c) => c.toLowerCase() === name.toLowerCase(),
      );
      if (taken) throw new Error(`“${name}” 카테고리는 이미 있습니다.`);
      const created = { id: store.nextId++, name, color: str(args.color).toLowerCase() };
      store.categories.push(created);
      return created;
    }),
  deleteCategory: async (args) =>
    mutate((store) => {
      const category = store.categories.find((c) => c.id === num(args.id));
      if (!category) throw new Error("카테고리를 찾지 못했습니다.");
      const used = store.projects.filter((p) => p.kind === category.name);
      if (used.length) {
        throw new Error(`“${category.name}”을(를) 쓰는 작품이 ${used.length}개 있어 삭제할 수 없습니다.`);
      }
      store.categories = store.categories.filter((c) => c.id !== category.id);
      return { ok: true };
    }),
  deleteProject: async (args) =>
    mutate((store) => {
      const id = num(args.id);
      store.projects = store.projects.filter((p) => p.id !== id);
      store.boardItems = store.boardItems.filter((i) => i.projectId !== id);
      store.sessions = store.sessions.filter((s) => s.projectId !== id);
      store.invites = store.invites.filter((i) => i.projectId !== id);
      delete store.docs[String(id)];
      return { ok: true };
    }),
  toggleStage: async (args) =>
    mutate((store) => {
      for (const project of store.projects) {
        const stage = project.stages.find((s) => s.id === num(args.id));
        if (!stage) continue;
        stage.done = args.done === true;
        const allDone = project.stages.length > 0 && project.stages.every((s) => s.done);
        project.status = allDone ? "done" : "doing";
        project.updatedAt = new Date().toISOString();
        return { ok: true };
      }
      throw new Error("단계를 찾지 못했습니다.");
    }),
  addStage: async (args) =>
    mutate((store) => {
      const project = findProject(store, num(args.projectId));
      const stage = { id: store.nextId++, label: str(args.label).trim(), done: false };
      project.stages.push(stage);
      return { id: stage.id };
    }),
  deleteStage: async (args) =>
    mutate((store) => {
      for (const project of store.projects) {
        project.stages = project.stages.filter((s) => s.id !== num(args.id));
      }
      return { ok: true };
    }),
  startTimer: async (args) =>
    mutate((store) => {
      const now = new Date().toISOString();
      for (const session of store.sessions) {
        if (!session.endedAt) session.endedAt = now;
      }
      store.sessions.unshift({
        id: store.nextId++,
        projectId: num(args.projectId),
        startedAt: now,
        endedAt: null,
      });
      const project = store.projects.find((p) => p.id === num(args.projectId));
      if (project) {
        project.status = "doing";
        project.updatedAt = now;
      }
      return { ok: true };
    }),
  stopTimer: async () =>
    mutate((store) => {
      const active = store.sessions.find((s) => !s.endedAt);
      if (!active) return { minutes: 0 };
      const now = new Date();
      active.endedAt = now.toISOString();
      return {
        minutes: Math.max(0, Math.round((now.getTime() - new Date(active.startedAt).getTime()) / 60000)),
      };
    }),
  addMemo: async (args) =>
    mutate((store) => {
      const projectId = num(args.projectId);
      const created = addBoardItem(store, {
        projectId,
        kind: "memo",
        text: str(args.text).trim(),
        imageDataUrl: null,
        sizeBytes: 0,
        pinned: false,
        sortOrder: nextSortOrder(store, projectId),
        posX: nullableNum(args.posX),
        posY: nullableNum(args.posY),
        width: null,
        height: null,
        color: "",
        data: "",
        visible: true,
        groupId: null,
      });
      return { id: created.id };
    }),
  getProjectDoc: async (args) =>
    mutate((store) => {
      const projectId = num(args.projectId);
      findProject(store, projectId);
      const existing = store.docs[String(projectId)];
      if (existing) return existing;
      const markdown = store.boardItems
        .filter((i) => i.projectId === projectId && i.kind === "memo")
        .sort((a, b) => b.sortOrder - a.sortOrder || b.id - a.id)
        .map((i) => i.text.trim())
        .filter(Boolean)
        .join("\n\n");
      const doc = { markdown, updatedAt: new Date().toISOString() };
      store.docs[String(projectId)] = doc;
      return doc;
    }),
  updateProjectDoc: async (args) =>
    mutate((store) => {
      const projectId = num(args.projectId);
      findProject(store, projectId);
      const updatedAt = new Date().toISOString();
      store.docs[String(projectId)] = { markdown: str(args.markdown), updatedAt };
      return { ok: true, updatedAt };
    }),
  // 테스터 모드는 서버가 없어 제목을 못 가져온다. 카드에는 서비스 이름이 대신 뜬다.
  getLinkPreview: async () => ({ title: "", description: "", siteName: "" }),
  updateBoardItemText: async (args) =>
    mutate((store) => {
      const item = store.boardItems.find((i) => i.id === num(args.id));
      if (item) item.text = str(args.text);
      return { ok: true };
    }),
  addImage: async (args) =>
    mutate((store) => {
      const projectId = num(args.projectId);
      const dataBase64 = str(args.dataBase64);
      const sizeBytes = dataUrlBytes(dataBase64);
      const created = addBoardItem(store, {
        projectId,
        kind: "image",
        text: str(args.caption),
        imageDataUrl: `data:${str(args.mimeType) || "image/jpeg"};base64,${dataBase64}`,
        sizeBytes,
        pinned: false,
        sortOrder: nextSortOrder(store, projectId),
        posX: nullableNum(args.posX),
        posY: nullableNum(args.posY),
        width: null,
        height: null,
        color: "",
        data: "",
        visible: true,
        groupId: null,
      });
      return { id: created.id, sizeBytes };
    }),
  togglePinBoardItem: async (args) =>
    mutate((store) => {
      const item = store.boardItems.find((i) => i.id === num(args.id));
      if (item) item.pinned = args.pinned === true;
      return { ok: true };
    }),
  reorderBoardItems: async (args) =>
    mutate((store) => {
      const ids = Array.isArray(args.ids) ? args.ids : [];
      ids.forEach((id, index) => {
        const item = store.boardItems.find((i) => i.id === id && i.projectId === num(args.projectId));
        if (item) item.sortOrder = index;
      });
      return { ok: true };
    }),
  moveBoardItem: async (args) =>
    mutate((store) => {
      const item = store.boardItems.find((i) => i.id === num(args.id));
      if (item) {
        item.posX = num(args.posX);
        item.posY = num(args.posY);
        item.sortOrder = num(args.sortOrder);
        if (typeof args.width === "number") item.width = args.width;
        if (typeof args.height === "number") item.height = args.height;
      }
      return { ok: true };
    }),
  addShape: async (args) =>
    mutate((store) => {
      const projectId = num(args.projectId);
      const created = addBoardItem(store, {
        projectId,
        kind: "shape",
        text: str(args.shape),
        imageDataUrl: null,
        sizeBytes: 0,
        pinned: false,
        sortOrder: maxSortOrder(store, projectId),
        posX: num(args.posX),
        posY: num(args.posY),
        width: num(args.width),
        height: num(args.height),
        color: str(args.color),
        data: str(args.data),
        visible: true,
        groupId: null,
      });
      return { id: created.id };
    }),
  addDrawing: async (args) =>
    mutate((store) => {
      const projectId = num(args.projectId);
      const created = addBoardItem(store, {
        projectId,
        kind: "drawing",
        text: "",
        imageDataUrl: null,
        sizeBytes: 0,
        pinned: false,
        sortOrder: maxSortOrder(store, projectId),
        posX: num(args.posX),
        posY: num(args.posY),
        width: num(args.width),
        height: num(args.height),
        color: str(args.color),
        data: str(args.data),
        visible: true,
        groupId: null,
      });
      return { id: created.id };
    }),
  setBoardItemVisible: async (args) =>
    mutate((store) => {
      const item = store.boardItems.find((i) => i.id === num(args.id));
      if (item) item.visible = args.visible === true;
      return { ok: true };
    }),
  setBoardItemColor: async (args) =>
    mutate((store) => {
      const item = store.boardItems.find((i) => i.id === num(args.id));
      if (item) item.color = str(args.color);
      return { ok: true };
    }),
  setBoardItemsGroup: async (args) =>
    mutate((store) => {
      const ids = Array.isArray(args.ids) ? args.ids : [];
      const groupId = typeof args.groupId === "string" ? args.groupId : null;
      for (const item of store.boardItems) {
        if (ids.includes(item.id)) item.groupId = groupId;
      }
      return { ok: true };
    }),
  duplicateBoardItem: async (args) =>
    mutate((store) => {
      const item = store.boardItems.find((i) => i.id === num(args.id));
      if (!item) throw new Error("항목을 찾지 못했습니다.");
      const created = addBoardItem(store, {
        ...item,
        sortOrder: maxSortOrder(store, item.projectId),
        posX: nullableNum(args.posX) ?? (item.posX ?? 24) + (typeof args.offsetX === "number" ? args.offsetX : 24),
        posY: nullableNum(args.posY) ?? (item.posY ?? 24) + (typeof args.offsetY === "number" ? args.offsetY : 24),
        groupId: typeof args.groupId === "string" ? args.groupId : null,
      });
      return { id: created.id };
    }),
  deleteBoardItem: async (args) =>
    mutate((store) => {
      const item = store.boardItems.find((i) => i.id === num(args.id));
      store.boardItems = store.boardItems.filter((i) => i.id !== num(args.id));
      for (const project of store.projects) {
        if (project.thumbnailBoardItemId === num(args.id)) project.thumbnailBoardItemId = null;
      }
      if (item?.groupId) {
        const rest = store.boardItems.filter((i) => i.groupId === item.groupId);
        if (rest.length === 1 && rest[0]) rest[0].groupId = null;
      }
      return { ok: true };
    }),
  setPlan: async (args) =>
    mutate((store) => {
      store.plan = str(args.plan) as Plan;
      store.billing = str(args.billing) as TestStore["billing"];
      store.proTrialEndsAt = null;
      store.planBeforeTrial = null;
      return { ok: true };
    }),
  startProTrial: async () =>
    mutate((store) => {
      if (store.plan === "pro" || store.plan === "studio") {
        throw new Error("이미 Pro 이상 요금제를 쓰고 있습니다.");
      }
      if (store.proTrialUsed) throw new Error("Pro 무료 체험은 이미 사용했습니다.");
      const endsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      store.planBeforeTrial = store.plan;
      store.plan = "pro";
      store.proTrialEndsAt = endsAt.toISOString();
      store.proTrialUsed = true;
      return { ok: true, endsAt: endsAt.toISOString() };
    }),
  setAuthProvider: async (args) =>
    mutate((store) => {
      store.provider =
        args.provider === "google" || args.provider === "apple" ? args.provider : null;
      return { ok: true };
    }),
  deleteAllData: async () =>
    mutate((store) => {
      Object.assign(store, emptyStore());
      return { ok: true };
    }),
  createInvite: async (args) =>
    mutate((store) => {
      if (store.plan === "free" || store.plan === "standard") {
        throw new Error("프로젝트 초대는 Pro부터 가능합니다. 계정 탭 구독 관리에서 바꿔보세요.");
      }
      const email = str(args.email).trim().toLowerCase();
      const projectId = nullableNum(args.projectId);
      if (store.invites.some((i) => i.projectId === projectId && i.email === email)) {
        throw new Error("이미 이 작품에 초대된 이메일입니다.");
      }
      const code = Math.random().toString(36).slice(2, 8).toUpperCase();
      const invite = {
        id: store.nextId++,
        scope: "project" as const,
        projectId,
        email,
        role: (str(args.role) === "view" ? "view" : "edit") as "view" | "edit",
        code,
        createdAt: new Date().toISOString(),
      };
      store.invites.unshift(invite);
      return { id: invite.id, code };
    }),
  deleteInvite: async (args) =>
    mutate((store) => {
      store.invites = store.invites.filter((i) => i.id !== num(args.id));
      return { ok: true };
    }),
  updateBranding: async (args) =>
    mutate((store) => {
      store.branding.displayName = str(args.displayName).trim();
      store.branding.role = str(args.role).trim();
      store.branding.tagline = str(args.tagline).trim();
      store.branding.colorMint = str(args.colorMint);
      store.branding.colorBlack = str(args.colorBlack);
      store.branding.colorWhite = str(args.colorWhite);
      store.branding.colorGrey = str(args.colorGrey);
      const links = Array.isArray(args.links) ? args.links : [];
      store.branding.links = links
        .map((link) => str((link as Args).url).trim())
        .filter(Boolean)
        .map((url) => ({ id: store.nextId++, url }));
      return { ok: true };
    }),
  setBrandingAvatar: async (args) =>
    mutate((store) => {
      const dataBase64 = str(args.dataBase64);
      store.branding.avatarDataUrl = dataBase64
        ? `data:${str(args.mimeType) || "image/jpeg"};base64,${dataBase64}`
        : null;
      return { ok: true };
    }),
  // 문제 신고도 이 브라우저에 저장되고, 데이터 내보내기 파일에 함께 들어간다.
  submitBugReport: async (args) =>
    mutate((store) => {
      const attachments = Array.isArray(args.attachments) ? args.attachments : [];
      const report = {
        id: store.nextId++,
        description: str(args.description).trim(),
        category: str(args.category) || "기타",
        diagnostics: str(args.diagnostics),
        createdAt: new Date().toISOString(),
        attachments: attachments.map((raw) => {
          const attachment = raw as Args;
          const mimeType = str(attachment.mimeType);
          const dataBase64 = str(attachment.dataBase64);
          return {
            id: store.nextId++,
            fileName: str(attachment.fileName) || "첨부 파일",
            mimeType,
            sizeBytes: dataUrlBytes(dataBase64),
            dataUrl: `data:${mimeType};base64,${dataBase64}`,
          };
        }),
      };
      store.bugReports.unshift(report);
      return { id: report.id };
    }),
  listBugReports: async () => {
    const store = load();
    return {
      reports: (store.bugReports ?? []).map((report) => ({
        id: report.id,
        description: report.description,
        category: report.category,
        diagnostics: report.diagnostics,
        createdAt: report.createdAt,
        attachments: report.attachments.map((attachment) => ({
          id: attachment.id,
          fileName: attachment.fileName,
          mimeType: attachment.mimeType,
          sizeBytes: attachment.sizeBytes,
          url: attachment.dataUrl,
        })),
      })),
    };
  },
  deleteBugReport: async (args) =>
    mutate((store) => {
      store.bugReports = store.bugReports.filter((report) => report.id !== num(args.id));
      return { ok: true };
    }),
};
