import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey(),
  plan: text("plan", { enum: ["free", "standard", "pro", "studio"] }).notNull().default("free"),
  billing: text("billing", { enum: ["monthly", "yearly"] }).notNull().default("monthly"),
  // 소셜 로그인만 지원한다. 비밀번호는 저장하지 않는다.
  authProvider: text("auth_provider", { enum: ["google", "apple"] }),
  profilePublic: integer("profile_public").notNull().default(0),
  analyticsOptIn: integer("analytics_opt_in").notNull().default(0),
  examplesSeeded: integer("examples_seeded").notNull().default(0),
  // Pro 7일 무료 체험: 끝나는 시각과, 끝나면 돌아갈 요금제. 체험은 한 번만 쓴다.
  proTrialEndsAt: integer("pro_trial_ends_at", { mode: "timestamp_ms" }),
  planBeforeTrial: text("plan_before_trial", { enum: ["free", "standard"] }),
  proTrialUsed: integer("pro_trial_used").notNull().default(0),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const projects = sqliteTable("projects", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  kind: text("kind").notNull().default("3D 캐릭터"),
  status: text("status", { enum: ["idea", "doing", "done"] }).notNull().default("doing"),
  deadline: text("deadline"),
  note: text("note").notNull().default(""),
  isTeam: integer("is_team").notNull().default(0),
  // 완성 섹션 안에서의 순서. 완성 작품끼리만 이 값으로 정렬한다.
  doneSort: integer("done_sort").notNull().default(0),
  // 카드 썸네일 지정: 보드 이미지 중 하나(thumbnailBoardItemId)를 고르거나
  // 직접 올린 이미지(thumbnailBlobKey)를 쓴다. 둘 다 없으면 보드 첫 이미지가 자동으로 뜬다.
  thumbnailBoardItemId: integer("thumbnail_board_item_id"),
  thumbnailBlobKey: text("thumbnail_blob_key"),
  thumbnailSizeBytes: integer("thumbnail_size_bytes").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 사용자가 등록한 작품 카테고리(해시태그 색 포함). 기본 카테고리는 코드에 있다.
export const categories = sqliteTable("categories", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  color: text("color").notNull().default("#2f7d5c"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const stages = sqliteTable("stages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull(),
  label: text("label").notNull(),
  done: integer("done").notNull().default(0),
  sort: integer("sort").notNull().default(0),
});

export const sessions = sqliteTable("sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull(),
  startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
  endedAt: integer("ended_at", { mode: "timestamp_ms" }),
});

// 초대: scope가 project면 그 작품만, team이면 모든 작품을 함께 본다.
export const invites = sqliteTable("invites", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  scope: text("scope", { enum: ["project", "team"] }).notNull(),
  projectId: integer("project_id"),
  email: text("email").notNull(),
  role: text("role", { enum: ["view", "edit"] }).notNull().default("edit"),
  code: text("code").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const boardItems = sqliteTable("board_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull(),
  // memo는 캔버스 텍스트로도 쓰이고, shape는 text에 rect/arrow(옛 ellipse 포함)를 담는다.
  // drawing은 연필로 그린 레이어 하나로, data에 획 좌표를 JSON으로 담는다.
  kind: text("kind", { enum: ["memo", "image", "shape", "drawing"] }).notNull(),
  text: text("text").notNull().default(""),
  // 화살표 시작·끝점, 연필 획 좌표 같은 도형 세부 데이터(JSON 문자열)
  data: text("data").notNull().default(""),
  // 그림 레이어 껐다 켜기
  visible: integer("visible").notNull().default(1),
  blobKey: text("blob_key"),
  sizeBytes: integer("size_bytes").notNull().default(0),
  pinned: integer("pinned").notNull().default(0),
  // 보드에서의 위치와 크기. 없으면 자동 배치·기본 크기를 쓴다.
  posX: real("pos_x"),
  posY: real("pos_y"),
  width: real("width"),
  height: real("height"),
  color: text("color").notNull().default(""),
  // 그룹 묶기: 같은 groupId를 가진 항목이 한 그룹으로 함께 선택·이동한다.
  groupId: text("group_id"),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 포트폴리오 구성: 사용자가 직접 넣은 썸네일을 순서·크기 바꿔가며 배치해 본다.
// 이미지는 블롭으로 소유하고, span은 가로로 차지하는 칸 수(1 또는 2)다.
export const portfolioItems = sqliteTable("portfolio_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull().default(""),
  blobKey: text("blob_key").notNull(),
  sizeBytes: integer("size_bytes").notNull().default(0),
  span: integer("span").notNull().default(1),
  sort: integer("sort").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 글쓰기 문서: 작품마다 마크다운 원문 하나. 캔버스 보드(이미지·도형)와 분리돼 있어
// 보드에 넣은 이미지는 글쓰기에 나타나지 않는다.
export const projectDocs = sqliteTable("project_docs", {
  projectId: integer("project_id").primaryKey(),
  markdown: text("markdown").notNull().default(""),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 캐릭터 설정표: 부위별 컬러 프리셋. 작품에 연결할 수 있다.
export const characterSheets = sqliteTable("character_sheets", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  preset: text("preset").notNull().default("basic"),
  projectId: integer("project_id"),
  note: text("note").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 시트 안의 색 한 칸. groupName은 피부/머리카락/눈 같은 부위,
// slotKey는 눈 미리보기에 쓰는 자리(eye_main, eye_1 등) 표시다.
export const sheetColors = sqliteTable("sheet_colors", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sheetId: integer("sheet_id").notNull(),
  groupName: text("group_name").notNull(),
  label: text("label").notNull(),
  hex: text("hex").notNull().default("#CCCCCC"),
  note: text("note").notNull().default(""),
  slotKey: text("slot_key"),
  sort: integer("sort").notNull().default(0),
});

// 프로필 링크: 어떤 주소든 개수 제한 없이 계속 추가한다. 순서는 sort.
export const profileLinks = sqliteTable("profile_links", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  url: text("url").notNull(),
  sort: integer("sort").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 문제 신고: 설명·카테고리와, 사용자가 포함하기로 한 진단 데이터(화면 크기·브라우저 정보).
export const bugReports = sqliteTable("bug_reports", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  description: text("description").notNull(),
  category: text("category", {
    enum: ["버그·오류", "기능 요청", "디자인·사용성", "속도·성능", "계정·구독", "기타"],
  }).notNull(),
  diagnostics: text("diagnostics").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 신고에 붙은 스크린샷·동영상. 파일은 블롭으로 소유한다.
export const bugReportAttachments = sqliteTable("bug_report_attachments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  reportId: integer("report_id").notNull(),
  fileName: text("file_name").notNull(),
  mimeType: text("mime_type").notNull(),
  blobKey: text("blob_key").notNull(),
  sizeBytes: integer("size_bytes").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 프로필 (한 줄만 쓴다). handle·채널 주소 칸은 옛 데이터 보관용으로만 남긴다.
export const branding = sqliteTable("branding", {
  id: integer("id").primaryKey(),
  displayName: text("display_name").notNull().default("테스터"),
  handle: text("handle").notNull().default(""),
  // 이름 아래 작게 적는 직책과 좌우명(tagline)
  role: text("role").notNull().default(""),
  tagline: text("tagline").notNull().default(""),
  youtubeUrl: text("youtube_url").notNull().default(""),
  instagramUrl: text("instagram_url").notNull().default(""),
  artstationUrl: text("artstation_url").notNull().default(""),
  xUrl: text("x_url").notNull().default(""),
  colorMint: text("color_mint").notNull().default("#8FEBCB"),
  colorBlack: text("color_black").notNull().default("#020202"),
  colorWhite: text("color_white").notNull().default("#FFFFFF"),
  colorGrey: text("color_grey").notNull().default("#E6E6E6"),
  avatarBlobKey: text("avatar_blob_key"),
  // 포트폴리오 구성판 설정: 열 수와 썸네일 비율
  portfolioColumns: integer("portfolio_columns").notNull().default(3),
  portfolioRatio: text("portfolio_ratio", { enum: ["1:1", "4:5", "16:9"] }).notNull().default("1:1"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
