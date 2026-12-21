import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { and, asc, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import * as schema from "./schema";

// 요금제 한도 (클라이언트 표시와 동일하게 유지)
// 이미지 장수 제한은 두지 않고 저장공간으로만 제한한다.
export const PLAN_LIMITS = {
  free: { projects: 3, storageBytes: 300 * 1024 * 1024, images: Infinity },
  standard: { projects: 10, storageBytes: 5 * 1024 * 1024 * 1024, images: Infinity },
  pro: { projects: Infinity, storageBytes: 50 * 1024 * 1024 * 1024, images: Infinity },
  studio: { projects: Infinity, storageBytes: 200 * 1024 * 1024 * 1024, images: Infinity },
} as const;

// 기본 카테고리. 사용자가 등록한 카테고리는 categories 테이블에 쌓인다.
const DEFAULT_CATEGORIES = ["3D 캐릭터", "일러스트", "게임 프로젝트", "기타"];

const STAGE_TEMPLATES: Record<string, string[]> = {
  "3D 캐릭터": ["콘셉트·레퍼런스", "스컬핑", "리토폴로지·UV", "텍스처", "리깅·포즈", "렌더·게시"],
  "일러스트": ["러프 스케치", "선화", "채색", "후보정", "게시"],
  "게임 프로젝트": ["기획", "프로토타입", "아트 제작", "구현", "테스트", "출시 준비"],
  "기타": ["기획", "제작", "마감", "게시"],
};

// 배포 테스트본은 빈 상태로 시작한다. 기존 작업물은 넣지 않는다.
const EXAMPLE_WORKS: Array<{
  title: string;
  kind: string;
  status: "idea" | "doing" | "done";
  deadline: string | null;
  note: string;
  doneStages: number | "all";
}> = [];

// 캐릭터 설정표 프리셋: 부위(group)별로 정해둘 색 칸들.
// slotKey가 있는 칸은 눈 미리보기에 그 자리 색으로 들어간다.
type SheetSlot = { group: string; label: string; hex: string; slotKey?: string };
const EYE_SLOTS: SheetSlot[] = [
  { group: "눈", label: "메인컬러", hex: "#2E7D6B", slotKey: "eye_main" },
  { group: "눈", label: "눈동자 1 · 위쪽", hex: "#1F5C4D", slotKey: "eye_1" },
  { group: "눈", label: "눈동자 2 · 가운데", hex: "#3FA98C", slotKey: "eye_2" },
  { group: "눈", label: "눈동자 3 · 아래쪽", hex: "#A8E6CF", slotKey: "eye_3" },
  { group: "눈", label: "동공", hex: "#14201C", slotKey: "pupil" },
  { group: "눈", label: "하이라이트 1 · 큰 점", hex: "#FFFFFF", slotKey: "highlight_1" },
  { group: "눈", label: "하이라이트 2 · 작은 점", hex: "#D8FFF2", slotKey: "highlight_2" },
  { group: "눈", label: "속눈썹 · 눈매", hex: "#232323", slotKey: "lash" },
  { group: "눈", label: "흰자", hex: "#FFFFFF", slotKey: "sclera" },
  { group: "눈", label: "흰자 그림자", hex: "#D9DEE2", slotKey: "sclera_shadow" },
];
const SHEET_PRESETS: Record<string, SheetSlot[]> = {
  basic: [
    { group: "피부", label: "베이스", hex: "#F6D7C3", slotKey: "skin" },
    { group: "피부", label: "그림자", hex: "#E3AE93" },
    { group: "피부", label: "하이라이트", hex: "#FFE9DA" },
    { group: "피부", label: "홍조", hex: "#F2A49B", slotKey: "blush" },
    { group: "피부", label: "입술", hex: "#D97B72" },
    { group: "머리카락", label: "메인", hex: "#3A2E2A", slotKey: "hair" },
    { group: "머리카락", label: "그림자", hex: "#241B18" },
    { group: "머리카락", label: "하이라이트", hex: "#6B554B" },
    { group: "머리카락", label: "포인트 · 투톤", hex: "#8FEBCB" },
    { group: "머리카락", label: "눈썹", hex: "#2E2421", slotKey: "brow" },
    ...EYE_SLOTS,
    { group: "의상", label: "상의 메인", hex: "#2B2B30" },
    { group: "의상", label: "상의 서브", hex: "#E6E6E6" },
    { group: "의상", label: "하의", hex: "#4A5568" },
    { group: "의상", label: "포인트", hex: "#8FEBCB" },
    { group: "의상", label: "그림자", hex: "#1B1B1F" },
    { group: "신발 · 소품", label: "신발", hex: "#FFFFFF" },
    { group: "신발 · 소품", label: "액세서리", hex: "#C9A86A" },
    { group: "신발 · 소품", label: "무기 · 소품", hex: "#9AA7B1" },
    { group: "신발 · 소품", label: "금속", hex: "#D7DCE1" },
    { group: "기타", label: "아웃라인", hex: "#1A1A1A" },
    { group: "기타", label: "배경 포인트", hex: "#EAF6F1" },
  ],
  anime: [
    { group: "피부", label: "베이스", hex: "#FFE3D3", slotKey: "skin" },
    { group: "피부", label: "그림자 1", hex: "#F5C3AC" },
    { group: "피부", label: "그림자 2 · 진한", hex: "#E8A58C" },
    { group: "피부", label: "홍조", hex: "#FFAD9E", slotKey: "blush" },
    { group: "피부", label: "입술", hex: "#F08A80" },
    { group: "머리카락", label: "메인", hex: "#5B4A8A", slotKey: "hair" },
    { group: "머리카락", label: "그림자 1", hex: "#443763" },
    { group: "머리카락", label: "그림자 2 · 진한", hex: "#2F2749" },
    { group: "머리카락", label: "하이라이트", hex: "#9B8BD4" },
    { group: "머리카락", label: "포인트 · 투톤", hex: "#FFC7E3" },
    { group: "머리카락", label: "눈썹", hex: "#443763", slotKey: "brow" },
    ...EYE_SLOTS.map((s) =>
      s.slotKey === "eye_main" ? { ...s, hex: "#7A5FD0" }
      : s.slotKey === "eye_1" ? { ...s, hex: "#4B3485" }
      : s.slotKey === "eye_2" ? { ...s, hex: "#8B6FE8" }
      : s.slotKey === "eye_3" ? { ...s, hex: "#FFB7E0" }
      : s,
    ),
    { group: "의상", label: "상의 메인", hex: "#FFFFFF" },
    { group: "의상", label: "상의 그림자", hex: "#D9D4EC" },
    { group: "의상", label: "하의", hex: "#3E4A7A" },
    { group: "의상", label: "포인트 · 리본", hex: "#FF8FB5" },
    { group: "신발 · 소품", label: "신발", hex: "#5B4A8A" },
    { group: "신발 · 소품", label: "액세서리", hex: "#FFD166" },
    { group: "기타", label: "아웃라인", hex: "#33284F" },
  ],
  realistic: [
    { group: "피부", label: "베이스", hex: "#E8BFA5", slotKey: "skin" },
    { group: "피부", label: "그림자", hex: "#C68F6E" },
    { group: "피부", label: "하이라이트", hex: "#F7DCC8" },
    { group: "피부", label: "붉은기 · 코 · 귀", hex: "#D99A82", slotKey: "blush" },
    { group: "피부", label: "입술", hex: "#B96A5E" },
    { group: "머리카락", label: "메인", hex: "#2A211C", slotKey: "hair" },
    { group: "머리카락", label: "그림자", hex: "#171210" },
    { group: "머리카락", label: "하이라이트", hex: "#57453A" },
    { group: "머리카락", label: "눈썹", hex: "#241B16", slotKey: "brow" },
    ...EYE_SLOTS.map((s) =>
      s.slotKey === "eye_main" ? { ...s, hex: "#5A4030" }
      : s.slotKey === "eye_1" ? { ...s, hex: "#3B2A1E" }
      : s.slotKey === "eye_2" ? { ...s, hex: "#7A5A3E" }
      : s.slotKey === "eye_3" ? { ...s, hex: "#B08D5F" }
      : s.slotKey === "highlight_2" ? { ...s, hex: "#FFF4E0" }
      : s,
    ),
    { group: "의상", label: "상의 메인", hex: "#3C4148" },
    { group: "의상", label: "하의", hex: "#26292E" },
    { group: "의상", label: "포인트", hex: "#8A6D4F" },
    { group: "신발 · 소품", label: "신발", hex: "#1E1E22" },
    { group: "신발 · 소품", label: "금속 · 무기", hex: "#A8B0B8" },
    { group: "신발 · 소품", label: "가죽", hex: "#6E4F35" },
  ],
  sd: [
    { group: "피부", label: "베이스", hex: "#FFE7D6", slotKey: "skin" },
    { group: "피부", label: "그림자", hex: "#F7C9AE" },
    { group: "피부", label: "홍조", hex: "#FFB3A7", slotKey: "blush" },
    { group: "머리카락", label: "메인", hex: "#F2A65A", slotKey: "hair" },
    { group: "머리카락", label: "그림자", hex: "#D9822B" },
    { group: "머리카락", label: "하이라이트", hex: "#FFD29B" },
    { group: "머리카락", label: "눈썹", hex: "#B96A2B", slotKey: "brow" },
    ...EYE_SLOTS,
    { group: "의상", label: "상의 메인", hex: "#7FC8E8" },
    { group: "의상", label: "하의", hex: "#FFF3D6" },
    { group: "의상", label: "포인트", hex: "#FF8FB5" },
    { group: "신발 · 소품", label: "신발", hex: "#E86A7A" },
    { group: "신발 · 소품", label: "소품", hex: "#FFD166" },
    { group: "기타", label: "아웃라인", hex: "#4A3428" },
  ],
  blank: [...EYE_SLOTS],
};

async function getSettings(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.settings).where(eq(schema.settings.id, 1));
  if (rows[0]) {
    const setting = rows[0];
    // Pro 무료 체험이 끝났으면 체험 전 요금제로 되돌린다. 데이터는 지우지 않는다.
    if (setting.proTrialEndsAt && setting.proTrialEndsAt.getTime() <= Date.now()) {
      const [reverted] = await db
        .update(schema.settings)
        .set({
          plan: setting.planBeforeTrial ?? "free",
          proTrialEndsAt: null,
          planBeforeTrial: null,
          updatedAt: new Date(),
        })
        .where(eq(schema.settings.id, 1))
        .returning();
      if (reverted) return reverted;
    }
    return setting;
  }
  const [created] = await db
    .insert(schema.settings)
    .values({ id: 1, plan: "free", billing: "monthly" })
    .returning();
  if (!created) throw new Error("설정을 만들지 못했습니다.");
  return created;
}

async function getBranding(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.branding).where(eq(schema.branding.id, 1));
  if (rows[0]) return rows[0];
  const [created] = await db.insert(schema.branding).values({ id: 1 }).returning();
  if (!created) throw new Error("브랜딩 정보를 만들지 못했습니다.");
  return created;
}

async function usage(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const projectRows = await db.select().from(schema.projects);
  const items = await db.select().from(schema.boardItems);
  const images = items.filter((i) => i.kind === "image");
  const portfolio = await db.select().from(schema.portfolioItems);
  // 직접 올린 썸네일만 따로 센다. 보드에서 고른 썸네일은 보드 이미지가 이미 센다.
  const uploadedThumbnails = projectRows.filter((p) => p.thumbnailBlobKey);
  return {
    projectCount: projectRows.length,
    imageCount: images.length + portfolio.length + uploadedThumbnails.length,
    storageBytes:
      images.reduce((sum, i) => sum + i.sizeBytes, 0) +
      portfolio.reduce((sum, i) => sum + i.sizeBytes, 0) +
      uploadedThumbnails.reduce((sum, p) => sum + p.thumbnailSizeBytes, 0),
  };
}

async function nextSortOrder(ctx: Ctx, projectId: number) {
  const db = ctx.db<typeof schema>();
  const siblings = await db
    .select({ sortOrder: schema.boardItems.sortOrder })
    .from(schema.boardItems)
    .where(eq(schema.boardItems.projectId, projectId));
  return siblings.length ? Math.min(...siblings.map((i) => i.sortOrder)) - 1 : 0;
}

// 새로 완성된 작품은 완성 섹션 맨 뒤에 붙는다.
async function nextDoneSort(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const done = await db
    .select({ doneSort: schema.projects.doneSort })
    .from(schema.projects)
    .where(eq(schema.projects.status, "done"));
  return done.length ? Math.max(...done.map((p) => p.doneSort)) + 1 : 0;
}

const projectShape = z.object({
  id: z.number(),
  title: z.string(),
  kind: z.string(),
  status: z.enum(["idea", "doing", "done"]),
  deadline: z.string().nullable(),
  note: z.string(),
  isTeam: z.boolean(),
  // 완성 섹션 안에서의 순서
  doneSort: z.number(),
  // 지정한 썸네일. thumbnailUrl이 없으면 클라이언트가 보드 첫 이미지를 자동으로 쓴다.
  thumbnailUrl: z.string().nullable(),
  thumbnailBoardItemId: z.number().nullable(),
  createdAt: z.string(),
  // 작품별 작업 시간 합계(분). 돌고 있는 타이머는 지금 이 순간까지 센다.
  totalMinutes: z.number(),
  stages: z.array(z.object({ id: z.number(), label: z.string(), done: z.boolean() })),
});

// 링크 카드 제목 가져오기: 내부 주소로는 나가지 않는다.
function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (
    host.includes(":") &&
    (host === "::1" ||
      host.startsWith("::ffff:") ||
      host.startsWith("fe80:") ||
      host.startsWith("fc") ||
      host.startsWith("fd"))
  )
    return true;
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!v4) return false;
  const [a = 0, b = 0] = [Number(v4[1]), Number(v4[2])];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 192 && b === 0) ||
    a >= 224
  );
}

/** 호스트 이름이 공인 주소로만 풀리는지 본다 (내부 주소로 가는 우회 차단).
 *  액션 코드는 호스트 모듈을 쓸 수 없어 공개 DNS-over-HTTPS로 묻는다.
 *  확인이 안 되면 가져오지 않는다(카드에는 서비스 이름이 대신 뜬다). */
async function resolvesToPublic(hostname: string): Promise<boolean> {
  if (isPrivateHost(hostname)) return false;
  // IP 주소 그대로면 위 검사가 전부다.
  if (/^[\d.]+$/.test(hostname) || hostname.includes(":")) return true;
  const query = async (type: "A" | "AAAA"): Promise<string[]> => {
    const resolvers = [
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=${type}`,
      `https://dns.google/resolve?name=${encodeURIComponent(hostname)}&type=${type}`,
    ];
    for (const resolver of resolvers) {
      try {
        const response = await fetch(resolver, {
          signal: AbortSignal.timeout(4000),
          headers: { accept: "application/dns-json" },
        });
        if (!response.ok) continue;
        const data = (await response.json()) as {
          Answer?: Array<{ type?: number; data?: string }>;
        };
        const wanted = type === "A" ? 1 : 28;
        return (data.Answer ?? [])
          .filter((answer) => answer.type === wanted && answer.data)
          .map((answer) => answer.data!);
      } catch {
        // 다음 해석기로 넘어간다.
      }
    }
    throw new Error("dns lookup failed");
  };
  try {
    const [a, aaaa] = await Promise.all([query("A"), query("AAAA")]);
    const addresses = [...a, ...aaaa];
    return addresses.length > 0 && addresses.every((address) => !isPrivateHost(address));
  } catch {
    return false;
  }
}

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num: string) => String.fromCodePoint(Number(num)))
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&");
}

function cleanMetaText(text: string, max: number): string {
  return decodeEntities(text).replace(/\s+/g, " ").trim().slice(0, max);
}

/** <meta property="og:title" content="..."> 같은 값을 속성 순서와 무관하게 찾는다. */
function metaContent(html: string, keys: string[]): string {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const key of keys) {
    for (const tag of tags) {
      const name = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1];
      if (name?.toLowerCase() !== key) continue;
      const content = tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1];
      if (content?.trim()) return content;
    }
  }
  return "";
}

export const Actions = {
  getState: defineAction({
    description: "현재 요금제, 작품 목록과 단계, 작업 세션, 메모, 사용량을 한 번에 가져옵니다.",
    request: z.object({}),
    response: z.object({
      plan: z.enum(["free", "standard", "pro", "studio"]),
      billing: z.enum(["monthly", "yearly"]),
      proTrialEndsAt: z.string().nullable(),
      proTrialUsed: z.boolean(),
      account: z.object({
        provider: z.enum(["google", "apple"]).nullable(),
      }),
      projects: z.array(projectShape),
      categories: z.array(
        z.object({ id: z.number(), name: z.string(), color: z.string() }),
      ),
      portfolioItems: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          imageUrl: z.string(),
          span: z.number(),
        }),
      ),
      sessions: z.array(
        z.object({
          id: z.number(),
          projectId: z.number(),
          startedAt: z.string(),
          endedAt: z.string().nullable(),
        }),
      ),
      boardItems: z.array(
        z.object({
          id: z.number(),
          projectId: z.number(),
          kind: z.enum(["memo", "image", "shape", "drawing"]),
          text: z.string(),
          imageUrl: z.string().nullable(),
          sizeBytes: z.number(),
          pinned: z.boolean(),
          sortOrder: z.number(),
          posX: z.number().nullable(),
          posY: z.number().nullable(),
          width: z.number().nullable(),
          height: z.number().nullable(),
          color: z.string(),
          data: z.string(),
          visible: z.boolean(),
          groupId: z.string().nullable(),
          createdAt: z.string(),
        }),
      ),
      invites: z.array(
        z.object({
          id: z.number(),
          scope: z.enum(["project", "team"]),
          projectId: z.number().nullable(),
          email: z.string(),
          role: z.enum(["view", "edit"]),
          code: z.string(),
          createdAt: z.string(),
        }),
      ),
      branding: z.object({
        displayName: z.string(),
        role: z.string(),
        tagline: z.string(),
        links: z.array(z.object({ id: z.number(), url: z.string() })),
        colorMint: z.string(),
        colorBlack: z.string(),
        colorWhite: z.string(),
        colorGrey: z.string(),
        avatarUrl: z.string().nullable(),
        portfolioColumns: z.number(),
        portfolioRatio: z.enum(["1:1", "4:5", "16:9"]),
      }),
      characterSheets: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          preset: z.string(),
          projectId: z.number().nullable(),
          note: z.string(),
          colors: z.array(
            z.object({
              id: z.number(),
              groupName: z.string(),
              label: z.string(),
              hex: z.string(),
              note: z.string(),
              slotKey: z.string().nullable(),
            }),
          ),
        }),
      ),
      usage: z.object({
        projectCount: z.number(),
        imageCount: z.number(),
        storageBytes: z.number(),
      }),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const setting = await getSettings(ctx);
      const brand = await getBranding(ctx);
      const projectRows = await db
        .select()
        .from(schema.projects)
        .orderBy(desc(schema.projects.updatedAt));
      const categoryRows = await db
        .select()
        .from(schema.categories)
        .orderBy(asc(schema.categories.id));
      const stageRows = await db.select().from(schema.stages).orderBy(asc(schema.stages.sort), asc(schema.stages.id));
      const sessionRows = await db
        .select()
        .from(schema.sessions)
        .orderBy(desc(schema.sessions.startedAt))
        .limit(300);
      // 작품별 합계는 최근 300개로 자르지 않고 전부 센다.
      const allSessions = await db
        .select({
          projectId: schema.sessions.projectId,
          startedAt: schema.sessions.startedAt,
          endedAt: schema.sessions.endedAt,
        })
        .from(schema.sessions);
      const totalMinutesByProject = new Map<number, number>();
      const nowMs = Date.now();
      for (const s of allSessions) {
        const minutes = Math.max(
          0,
          ((s.endedAt ? s.endedAt.getTime() : nowMs) - s.startedAt.getTime()) / 60000,
        );
        totalMinutesByProject.set(
          s.projectId,
          (totalMinutesByProject.get(s.projectId) ?? 0) + minutes,
        );
      }
      const itemRows = await db
        .select()
        .from(schema.boardItems)
        .orderBy(desc(schema.boardItems.createdAt));
      const inviteRows = await db
        .select()
        .from(schema.invites)
        .orderBy(desc(schema.invites.createdAt));
      const sheetRows = await db
        .select()
        .from(schema.characterSheets)
        .orderBy(desc(schema.characterSheets.updatedAt));
      const sheetColorRows = await db
        .select()
        .from(schema.sheetColors)
        .orderBy(asc(schema.sheetColors.sort), asc(schema.sheetColors.id));
      const linkRows = await db
        .select()
        .from(schema.profileLinks)
        .orderBy(asc(schema.profileLinks.sort), asc(schema.profileLinks.id));
      const portfolioRows = await db
        .select()
        .from(schema.portfolioItems)
        .orderBy(asc(schema.portfolioItems.sort), asc(schema.portfolioItems.id));
      const portfolioItems = await Promise.all(
        portfolioRows.map(async (item) => ({
          id: item.id,
          title: item.title,
          imageUrl: await ctx.blobs.getUrl(item.blobKey),
          span: item.span,
        })),
      );
      const boardItems = await Promise.all(
        itemRows.map(async (item) => ({
          id: item.id,
          projectId: item.projectId,
          kind: item.kind,
          text: item.text,
          imageUrl: item.blobKey ? await ctx.blobs.getUrl(item.blobKey) : null,
          sizeBytes: item.sizeBytes,
          pinned: item.pinned === 1,
          sortOrder: item.sortOrder,
          posX: item.posX,
          posY: item.posY,
          width: item.width,
          height: item.height,
          color: item.color,
          data: item.data,
          visible: item.visible === 1,
          groupId: item.groupId,
          createdAt: item.createdAt.toISOString(),
        })),
      );
      const projects = await Promise.all(
        projectRows.map(async (p) => {
          // 지정한 썸네일: 직접 올린 파일이 우선, 없으면 보드에서 고른 이미지.
          let thumbnailUrl: string | null = null;
          if (p.thumbnailBlobKey) {
            thumbnailUrl = await ctx.blobs.getUrl(p.thumbnailBlobKey);
          } else if (p.thumbnailBoardItemId) {
            const picked = itemRows.find(
              (item) =>
                item.id === p.thumbnailBoardItemId &&
                item.projectId === p.id &&
                item.kind === "image" &&
                item.blobKey,
            );
            if (picked?.blobKey) thumbnailUrl = await ctx.blobs.getUrl(picked.blobKey);
          }
          return {
            id: p.id,
            title: p.title,
            kind: p.kind,
            status: p.status,
            deadline: p.deadline,
            note: p.note,
            isTeam: p.isTeam === 1,
            doneSort: p.doneSort,
            thumbnailUrl,
            thumbnailBoardItemId:
              !p.thumbnailBlobKey && thumbnailUrl ? p.thumbnailBoardItemId : null,
            createdAt: p.createdAt.toISOString(),
            totalMinutes: totalMinutesByProject.get(p.id) ?? 0,
            stages: stageRows
              .filter((s) => s.projectId === p.id)
              .map((s) => ({ id: s.id, label: s.label, done: s.done === 1 })),
          };
        }),
      );
      return {
        plan: setting.plan,
        billing: setting.billing,
        proTrialEndsAt: setting.proTrialEndsAt ? setting.proTrialEndsAt.toISOString() : null,
        proTrialUsed: setting.proTrialUsed === 1,
        account: {
          provider: setting.authProvider,
        },
        projects,
        categories: categoryRows.map((c) => ({ id: c.id, name: c.name, color: c.color })),
        portfolioItems,
        sessions: sessionRows.map((s) => ({
          id: s.id,
          projectId: s.projectId,
          startedAt: s.startedAt.toISOString(),
          endedAt: s.endedAt ? s.endedAt.toISOString() : null,
        })),
        boardItems,
        invites: inviteRows.map((i) => ({
          id: i.id,
          scope: i.scope,
          projectId: i.projectId,
          email: i.email,
          role: i.role,
          code: i.code,
          createdAt: i.createdAt.toISOString(),
        })),
        branding: {
          displayName: brand.displayName,
          role: brand.role,
          tagline: brand.tagline,
          links: linkRows.map((l) => ({ id: l.id, url: l.url })),
          colorMint: brand.colorMint,
          colorBlack: brand.colorBlack,
          colorWhite: brand.colorWhite,
          colorGrey: brand.colorGrey,
          avatarUrl: brand.avatarBlobKey ? await ctx.blobs.getUrl(brand.avatarBlobKey) : null,
          portfolioColumns: brand.portfolioColumns,
          portfolioRatio: brand.portfolioRatio,
        },
        characterSheets: sheetRows.map((sheet) => ({
          id: sheet.id,
          name: sheet.name,
          preset: sheet.preset,
          projectId: sheet.projectId,
          note: sheet.note,
          colors: sheetColorRows
            .filter((c) => c.sheetId === sheet.id)
            .map((c) => ({
              id: c.id,
              groupName: c.groupName,
              label: c.label,
              hex: c.hex,
              note: c.note,
              slotKey: c.slotKey,
            })),
        })),
        usage: await usage(ctx),
      };
    },
  }),

  createProject: defineAction({
    description: "새 작품을 만들고 종류에 맞는 기본 단계를 함께 만듭니다. 요금제 작품 수를 넘어도 잠그지 않고 만듭니다.",
    request: z.object({
      title: z.string().trim().min(1, "제목을 입력해 주세요.").max(80),
      kind: z.string().trim().min(1).max(30),
      status: z.enum(["idea", "doing", "done"]).default("doing"),
      deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
      note: z.string().max(500).default(""),
      isTeam: z.boolean().default(false),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      // 요금제 작품 수를 넘어도 잠그지 않는다. 대신 클라이언트가 작품을
      // 열거나 만들 때마다 요금제 변경 팝업을 띄운다.
      const db = ctx.db<typeof schema>();
      const [created] = await db
        .insert(schema.projects)
        .values({
          title: args.title,
          kind: args.kind,
          status: args.status,
          deadline: args.deadline,
          note: args.note,
          isTeam: args.isTeam ? 1 : 0,
          doneSort: args.status === "done" ? await nextDoneSort(ctx) : 0,
        })
        .returning();
      if (!created) throw new Error("작품을 만들지 못했습니다.");
      const labels = STAGE_TEMPLATES[args.kind] ?? STAGE_TEMPLATES["기타"] ?? [];
      for (const [index, label] of labels.entries()) {
        await db.insert(schema.stages).values({ projectId: created.id, label, sort: index });
      }
      ctx.invalidateQueries();
      return { id: created.id };
    },
  }),

  updateProject: defineAction({
    description: "작품의 제목, 종류, 상태, 마감일, 메모를 수정합니다.",
    request: z.object({
      id: z.number().int().positive(),
      title: z.string().trim().min(1, "제목을 입력해 주세요.").max(80),
      kind: z.string().trim().min(1).max(30),
      status: z.enum(["idea", "doing", "done"]),
      deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
      note: z.string().max(500),
      isTeam: z.boolean(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [existing] = await db
        .select({ status: schema.projects.status })
        .from(schema.projects)
        .where(eq(schema.projects.id, args.id));
      // 새로 완성되면 완성 섹션 맨 뒤로 보낸다. 이미 완성이면 순서는 그대로 둔다.
      const doneSort =
        args.status === "done" && existing?.status !== "done"
          ? await nextDoneSort(ctx)
          : undefined;
      await db
        .update(schema.projects)
        .set({
          title: args.title,
          kind: args.kind,
          status: args.status,
          deadline: args.deadline,
          note: args.note,
          isTeam: args.isTeam ? 1 : 0,
          ...(doneSort !== undefined ? { doneSort } : {}),
          updatedAt: new Date(),
        })
        .where(eq(schema.projects.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  renameProject: defineAction({
    description: "작품 제목만 바꿉니다. 카드 제목을 눌러 바로 고칠 때 씁니다.",
    request: z.object({
      id: z.number().int().positive(),
      title: z.string().trim().min(1, "제목을 입력해 주세요.").max(80),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.projects)
        .set({ title: args.title, updatedAt: new Date() })
        .where(eq(schema.projects.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  reorderDoneProjects: defineAction({
    description: "완성 섹션 안 작품 순서를 저장합니다. ids 순서대로 배치됩니다.",
    request: z.object({ ids: z.array(z.number().int().positive()).max(500) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      for (const [index, id] of args.ids.entries()) {
        await db
          .update(schema.projects)
          .set({ doneSort: index })
          .where(and(eq(schema.projects.id, id), eq(schema.projects.status, "done")));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setProjectThumbnailFromBoard: defineAction({
    description:
      "작품 카드 썸네일을 그 작품 보드의 이미지 중 하나로 지정합니다. boardItemId가 null이면 지정을 풀어 보드 첫 이미지가 자동으로 뜨게 합니다.",
    request: z.object({
      projectId: z.number().int().positive(),
      boardItemId: z.number().int().positive().nullable(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [project] = await db
        .select()
        .from(schema.projects)
        .where(eq(schema.projects.id, args.projectId));
      if (!project) throw new Error("작품을 찾지 못했습니다.");
      if (args.boardItemId !== null) {
        const [item] = await db
          .select()
          .from(schema.boardItems)
          .where(eq(schema.boardItems.id, args.boardItemId));
        if (!item || item.projectId !== args.projectId || item.kind !== "image" || !item.blobKey) {
          throw new Error("이 작품 보드의 이미지만 썸네일로 지정할 수 있습니다.");
        }
      }
      // 직접 올려둔 썸네일이 있으면 파일까지 비운다.
      if (project.thumbnailBlobKey) {
        await ctx.blobs.delete(project.thumbnailBlobKey).catch(() => undefined);
      }
      await db
        .update(schema.projects)
        .set({
          thumbnailBoardItemId: args.boardItemId,
          thumbnailBlobKey: null,
          thumbnailSizeBytes: 0,
          updatedAt: new Date(),
        })
        .where(eq(schema.projects.id, args.projectId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  uploadProjectThumbnail: defineAction({
    description:
      "작품 카드 썸네일 이미지를 직접 올려 지정합니다. 보드에 넣지 않고 썸네일로만 쓰며, 요금제 저장공간 한도를 검사합니다.",
    request: z.object({
      projectId: z.number().int().positive(),
      dataBase64: z.string().min(1).max(8_000_000),
      mimeType: z.string().max(50),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      if (!["image/jpeg", "image/png", "image/webp"].includes(args.mimeType)) {
        throw new Error("JPEG, PNG, WebP 이미지만 올릴 수 있습니다.");
      }
      const db = ctx.db<typeof schema>();
      const [project] = await db
        .select()
        .from(schema.projects)
        .where(eq(schema.projects.id, args.projectId));
      if (!project) throw new Error("작품을 찾지 못했습니다.");
      const setting = await getSettings(ctx);
      const current = await usage(ctx);
      const binary = atob(args.dataBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      // 바꾸는 경우 기존 썸네일이 차지하던 만큼은 빼고 센다.
      const replacedBytes = project.thumbnailBlobKey ? project.thumbnailSizeBytes : 0;
      if (
        current.storageBytes - replacedBytes + bytes.length >
        PLAN_LIMITS[setting.plan].storageBytes
      ) {
        throw new Error("저장공간 한도를 넘습니다. 이미지를 지우거나 요금제를 올려보세요.");
      }
      const key = `thumbnail/${args.projectId}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      await ctx.blobs.put(key, bytes, { contentType: args.mimeType });
      if (project.thumbnailBlobKey) {
        await ctx.blobs.delete(project.thumbnailBlobKey).catch(() => undefined);
      }
      await db
        .update(schema.projects)
        .set({
          thumbnailBoardItemId: null,
          thumbnailBlobKey: key,
          thumbnailSizeBytes: bytes.length,
          updatedAt: new Date(),
        })
        .where(eq(schema.projects.id, args.projectId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  createCategory: defineAction({
    description: "작품 카테고리를 해시태그 색과 함께 등록합니다. 기본 카테고리와 같은 이름은 거절합니다.",
    request: z.object({
      name: z.string().trim().min(1, "카테고리 이름을 입력해 주세요.").max(30),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "색을 골라 주세요."),
    }),
    response: z.object({ id: z.number(), name: z.string(), color: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const name = args.name.replace(/^#+/, "").replace(/\s+/g, " ").trim();
      if (!name) throw new Error("카테고리 이름을 입력해 주세요.");
      const existing = await db.select().from(schema.categories);
      const taken = [...DEFAULT_CATEGORIES, ...existing.map((c) => c.name)].some(
        (c) => c.toLowerCase() === name.toLowerCase(),
      );
      if (taken) throw new Error(`“${name}” 카테고리는 이미 있습니다.`);
      const [created] = await db
        .insert(schema.categories)
        .values({ name, color: args.color.toLowerCase() })
        .returning();
      if (!created) throw new Error("카테고리를 등록하지 못했습니다.");
      ctx.invalidateQueries();
      return { id: created.id, name: created.name, color: created.color };
    },
  }),

  deleteCategory: defineAction({
    description: "등록한 카테고리를 삭제합니다. 그 카테고리를 쓰는 작품이 있으면 거절합니다.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [category] = await db
        .select()
        .from(schema.categories)
        .where(eq(schema.categories.id, args.id));
      if (!category) throw new Error("카테고리를 찾지 못했습니다.");
      const used = await db
        .select({ id: schema.projects.id })
        .from(schema.projects)
        .where(eq(schema.projects.kind, category.name));
      if (used.length) {
        throw new Error(`“${category.name}”을(를) 쓰는 작품이 ${used.length}개 있어 삭제할 수 없습니다.`);
      }
      await db.delete(schema.categories).where(eq(schema.categories.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addPortfolioItem: defineAction({
    description: "포트폴리오 구성판에 썸네일 이미지를 맨 뒤에 추가합니다. 요금제 저장공간 한도를 검사합니다.",
    request: z.object({
      title: z.string().trim().max(80).default(""),
      dataBase64: z.string().min(1).max(8_000_000),
      mimeType: z.string().max(50),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      if (!["image/jpeg", "image/png", "image/webp"].includes(args.mimeType)) {
        throw new Error("JPEG, PNG, WebP 이미지만 올릴 수 있습니다.");
      }
      const db = ctx.db<typeof schema>();
      const setting = await getSettings(ctx);
      const current = await usage(ctx);
      const binary = atob(args.dataBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      if (current.storageBytes + bytes.length > PLAN_LIMITS[setting.plan].storageBytes) {
        throw new Error("저장공간 한도를 넘습니다. 이미지를 지우거나 요금제를 올려보세요.");
      }
      const siblings = await db
        .select({ sort: schema.portfolioItems.sort })
        .from(schema.portfolioItems);
      const key = `portfolio/${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      await ctx.blobs.put(key, bytes, { contentType: args.mimeType });
      const [created] = await db
        .insert(schema.portfolioItems)
        .values({
          title: args.title,
          blobKey: key,
          sizeBytes: bytes.length,
          sort: siblings.length ? Math.max(...siblings.map((s) => s.sort)) + 1 : 0,
        })
        .returning();
      if (!created) throw new Error("썸네일을 저장하지 못했습니다.");
      ctx.invalidateQueries();
      return { id: created.id };
    },
  }),

  updatePortfolioItem: defineAction({
    description: "포트폴리오 썸네일의 제목과 가로 칸 수(크게 보기)를 바꿉니다.",
    request: z.object({
      id: z.number().int().positive(),
      title: z.string().trim().max(80),
      span: z.number().int().min(1).max(2),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.portfolioItems)
        .set({ title: args.title, span: args.span })
        .where(eq(schema.portfolioItems.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deletePortfolioItem: defineAction({
    description: "포트폴리오 구성판에서 썸네일 하나를 이미지까지 지웁니다.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.portfolioItems)
        .where(eq(schema.portfolioItems.id, args.id));
      if (row) await ctx.blobs.delete(row.blobKey).catch(() => undefined);
      await db.delete(schema.portfolioItems).where(eq(schema.portfolioItems.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  reorderPortfolioItems: defineAction({
    description: "포트폴리오 썸네일 순서를 저장합니다. ids 순서대로 배치됩니다.",
    request: z.object({ ids: z.array(z.number().int().positive()).max(500) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      for (const [index, id] of args.ids.entries()) {
        await db
          .update(schema.portfolioItems)
          .set({ sort: index })
          .where(eq(schema.portfolioItems.id, id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  updatePortfolioLayout: defineAction({
    description: "포트폴리오 구성판의 열 수와 썸네일 비율을 저장합니다.",
    request: z.object({
      columns: z.number().int().min(2).max(4),
      ratio: z.enum(["1:1", "4:5", "16:9"]),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await getBranding(ctx);
      await db
        .update(schema.branding)
        .set({ portfolioColumns: args.columns, portfolioRatio: args.ratio, updatedAt: new Date() })
        .where(eq(schema.branding.id, 1));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteProject: defineAction({
    description: "작품과 그 단계, 작업 기록, 메모(이미지 포함)를 모두 삭제합니다.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [project] = await db
        .select()
        .from(schema.projects)
        .where(eq(schema.projects.id, args.id));
      if (project?.thumbnailBlobKey) {
        await ctx.blobs.delete(project.thumbnailBlobKey).catch(() => undefined);
      }
      const items = await db
        .select()
        .from(schema.boardItems)
        .where(eq(schema.boardItems.projectId, args.id));
      for (const item of items) {
        if (item.blobKey) await ctx.blobs.delete(item.blobKey).catch(() => undefined);
      }
      await db.delete(schema.invites).where(eq(schema.invites.projectId, args.id));
      // 캐릭터 설정표는 지우지 않고 작품 연결만 푼다.
      await db
        .update(schema.characterSheets)
        .set({ projectId: null })
        .where(eq(schema.characterSheets.projectId, args.id));
      await db.delete(schema.boardItems).where(eq(schema.boardItems.projectId, args.id));
      await db.delete(schema.projectDocs).where(eq(schema.projectDocs.projectId, args.id));
      await db.delete(schema.stages).where(eq(schema.stages.projectId, args.id));
      await db.delete(schema.sessions).where(eq(schema.sessions.projectId, args.id));
      await db.delete(schema.projects).where(eq(schema.projects.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  toggleStage: defineAction({
    description: "작품 단계의 완료 여부를 바꿉니다. 모든 단계가 끝나면 작품을 완성으로 표시합니다.",
    request: z.object({ id: z.number().int().positive(), done: z.boolean() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [stage] = await db.select().from(schema.stages).where(eq(schema.stages.id, args.id));
      if (!stage) throw new Error("단계를 찾지 못했습니다.");
      await db.update(schema.stages).set({ done: args.done ? 1 : 0 }).where(eq(schema.stages.id, args.id));
      const siblings = await db
        .select()
        .from(schema.stages)
        .where(eq(schema.stages.projectId, stage.projectId));
      const allDone = siblings.length > 0 && siblings.every((s) => (s.id === args.id ? args.done : s.done === 1));
      await db
        .update(schema.projects)
        .set({ status: allDone ? "done" : "doing", updatedAt: new Date() })
        .where(eq(schema.projects.id, stage.projectId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addStage: defineAction({
    description: "작품에 단계를 추가합니다.",
    request: z.object({
      projectId: z.number().int().positive(),
      label: z.string().trim().min(1, "단계 이름을 입력해 주세요.").max(40),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const siblings = await db.select().from(schema.stages).where(eq(schema.stages.projectId, args.projectId));
      const [created] = await db
        .insert(schema.stages)
        .values({ projectId: args.projectId, label: args.label, sort: siblings.length })
        .returning();
      if (!created) throw new Error("단계를 추가하지 못했습니다.");
      ctx.invalidateQueries();
      return { id: created.id };
    },
  }),

  deleteStage: defineAction({
    description: "작품 단계를 삭제합니다.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.stages).where(eq(schema.stages.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  startTimer: defineAction({
    description: "작품 작업 타이머를 시작합니다. 다른 작품 타이머가 돌고 있으면 먼저 종료합니다.",
    request: z.object({ projectId: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      await db
        .update(schema.sessions)
        .set({ endedAt: now })
        .where(isNull(schema.sessions.endedAt));
      await db.insert(schema.sessions).values({ projectId: args.projectId, startedAt: now });
      await db
        .update(schema.projects)
        .set({ status: "doing", updatedAt: now })
        .where(eq(schema.projects.id, args.projectId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  stopTimer: defineAction({
    description: "돌고 있는 작업 타이머를 종료하고 시간을 기록합니다.",
    request: z.object({}),
    response: z.object({ minutes: z.number() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const [active] = await db
        .select()
        .from(schema.sessions)
        .where(isNull(schema.sessions.endedAt))
        .orderBy(desc(schema.sessions.startedAt));
      if (!active) return { minutes: 0 };
      const now = new Date();
      await db.update(schema.sessions).set({ endedAt: now }).where(eq(schema.sessions.id, active.id));
      ctx.invalidateQueries();
      return { minutes: Math.max(0, Math.round((now.getTime() - active.startedAt.getTime()) / 60000)) };
    },
  }),

  addMemo: defineAction({
    description: "작품 메모에 메모 카드를 추가합니다. 보드 위치를 주면 그 자리에 붙습니다.",
    request: z.object({
      projectId: z.number().int().positive(),
      text: z.string().trim().min(1, "메모를 입력해 주세요.").max(1000),
      posX: z.number().nullable().default(null),
      posY: z.number().nullable().default(null),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [created] = await db
        .insert(schema.boardItems)
        .values({
          projectId: args.projectId,
          kind: "memo",
          text: args.text,
          posX: args.posX,
          posY: args.posY,
          sortOrder: await nextSortOrder(ctx, args.projectId),
        })
        .returning();
      if (!created) throw new Error("메모를 추가하지 못했습니다.");
      ctx.invalidateQueries();
      return { id: created.id };
    },
  }),

  getProjectDoc: defineAction({
    description:
      "작품 글쓰기 문서의 마크다운 원문을 가져옵니다. 보드 이미지·도형은 포함되지 않으며, 처음 열 때는 기존 텍스트 메모를 문서로 한 번 옮겨 옵니다.",
    request: z.object({ projectId: z.number().int().positive() }),
    response: z.object({ markdown: z.string(), updatedAt: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [project] = await db
        .select({ id: schema.projects.id })
        .from(schema.projects)
        .where(eq(schema.projects.id, args.projectId));
      if (!project) throw new Error("작품을 찾지 못했습니다.");
      const [existing] = await db
        .select()
        .from(schema.projectDocs)
        .where(eq(schema.projectDocs.projectId, args.projectId));
      if (existing) {
        return { markdown: existing.markdown, updatedAt: existing.updatedAt.toISOString() };
      }
      // 분리 전 글쓰기에 보이던 텍스트 메모만 문서로 옮긴다 (이미지·도형·그림 제외).
      // 옛 문서 순서는 sortOrder 내림차순이었다.
      const memos = await db
        .select()
        .from(schema.boardItems)
        .where(
          and(eq(schema.boardItems.projectId, args.projectId), eq(schema.boardItems.kind, "memo")),
        )
        .orderBy(desc(schema.boardItems.sortOrder), desc(schema.boardItems.id));
      const markdown = memos
        .map((memo) => memo.text.trim())
        .filter(Boolean)
        .join("\n\n");
      const now = new Date();
      await db
        .insert(schema.projectDocs)
        .values({ projectId: args.projectId, markdown, updatedAt: now });
      return { markdown, updatedAt: now.toISOString() };
    },
  }),

  updateProjectDoc: defineAction({
    description: "작품 글쓰기 문서의 마크다운 원문을 저장합니다. 캔버스 보드와는 분리된 문서입니다.",
    request: z.object({
      projectId: z.number().int().positive(),
      markdown: z.string().max(200_000),
    }),
    response: z.object({ ok: z.boolean(), updatedAt: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [project] = await db
        .select({ id: schema.projects.id })
        .from(schema.projects)
        .where(eq(schema.projects.id, args.projectId));
      if (!project) throw new Error("작품을 찾지 못했습니다.");
      const now = new Date();
      await db
        .insert(schema.projectDocs)
        .values({ projectId: args.projectId, markdown: args.markdown, updatedAt: now })
        .onConflictDoUpdate({
          target: schema.projectDocs.projectId,
          set: { markdown: args.markdown, updatedAt: now },
        });
      return { ok: true, updatedAt: now.toISOString() };
    },
  }),

  getLinkPreview: defineAction({
    description:
      "주소의 페이지 제목·설명·사이트 이름을 가져와 링크 카드에 보여줍니다. 가져오지 못하면 빈 값을 돌려줍니다.",
    request: z.object({ url: z.string().trim().min(1).max(2048) }),
    response: z.object({
      title: z.string(),
      description: z.string(),
      siteName: z.string(),
    }),
    async handler(_ctx, args) {
      const empty = { title: "", description: "", siteName: "" };
      let target: URL;
      try {
        target = new URL(args.url);
      } catch {
        return empty;
      }
      if (target.protocol !== "http:" && target.protocol !== "https:") return empty;
      if (target.username || target.password) return empty;
      try {
        // 리다이렉트는 자동으로 따라가지 않고, 넘어갈 주소마다
        // 공인 주소로 풀리는지 검사한 뒤에만 요청한다.
        let current = target;
        let response: Response | null = null;
        for (let hop = 0; hop <= 5; hop += 1) {
          if (!(await resolvesToPublic(current.hostname))) return empty;
          response = await fetch(current, {
            redirect: "manual",
            signal: AbortSignal.timeout(6000),
            headers: {
              accept: "text/html,application/xhtml+xml",
              "user-agent":
                "Mozilla/5.0 (compatible; POIT link preview)",
            },
          });
          if (response.status < 300 || response.status >= 400) break;
          const location = response.headers.get("location");
          if (!location || hop === 5) return empty;
          const next = new URL(location, current);
          if (next.protocol !== "http:" && next.protocol !== "https:") return empty;
          if (next.username || next.password) return empty;
          current = next;
          response = null;
        }
        if (!response?.ok) return empty;
        const contentType = response.headers.get("content-type") ?? "";
        if (!/text\/html|application\/xhtml/i.test(contentType)) return empty;
        // 제목은 문서 앞부분에 있으니 300KB까지만 읽는다.
        const reader = response.body?.getReader();
        if (!reader) return empty;
        const chunks: Uint8Array[] = [];
        let total = 0;
        while (total < 300_000) {
          const { done, value } = await reader.read();
          if (done || !value) break;
          chunks.push(value);
          total += value.length;
        }
        await reader.cancel().catch(() => undefined);
        const bytes = new Uint8Array(total);
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk.subarray(0, Math.min(chunk.length, total - offset)), offset);
          offset += chunk.length;
          if (offset >= total) break;
        }
        const html = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
        const title =
          metaContent(html, ["og:title", "twitter:title"]) ||
          html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ||
          "";
        return {
          title: cleanMetaText(title.replace(/<[^>]+>/g, " "), 200),
          description: cleanMetaText(
            metaContent(html, ["og:description", "twitter:description", "description"]),
            300,
          ),
          siteName: cleanMetaText(metaContent(html, ["og:site_name"]), 80),
        };
      } catch {
        return empty;
      }
    },
  }),

  updateBoardItemText: defineAction({
    description: "보드 항목의 글자(캔버스 텍스트·이미지 설명)를 고칩니다.",
    request: z.object({
      id: z.number().int().positive(),
      text: z.string().max(1000),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.boardItems)
        .set({ text: args.text })
        .where(eq(schema.boardItems.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addImage: defineAction({
    description: "압축된 레퍼런스 이미지를 메모에 저장합니다. 요금제 저장공간과 이미지 수 한도를 검사합니다.",
    request: z.object({
      projectId: z.number().int().positive(),
      dataBase64: z.string().min(1).max(8_000_000),
      mimeType: z.string().max(50),
      caption: z.string().max(200).default(""),
      posX: z.number().nullable().default(null),
      posY: z.number().nullable().default(null),
    }),
    response: z.object({ id: z.number(), sizeBytes: z.number() }),
    async handler(ctx, args) {
      if (!["image/jpeg", "image/png", "image/webp"].includes(args.mimeType)) {
        throw new Error("JPEG, PNG, WebP 이미지만 올릴 수 있습니다.");
      }
      const db = ctx.db<typeof schema>();
      const setting = await getSettings(ctx);
      const current = await usage(ctx);
      const limits = PLAN_LIMITS[setting.plan];
      const binary = atob(args.dataBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      if (current.storageBytes + bytes.length > limits.storageBytes) {
        throw new Error("저장공간 한도를 넘습니다. 이미지를 지우거나 요금제를 올려보세요.");
      }
      const key = `board/${args.projectId}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      await ctx.blobs.put(key, bytes, { contentType: args.mimeType });
      const [created] = await db
        .insert(schema.boardItems)
        .values({
          projectId: args.projectId,
          kind: "image",
          text: args.caption,
          blobKey: key,
          sizeBytes: bytes.length,
          posX: args.posX,
          posY: args.posY,
          sortOrder: await nextSortOrder(ctx, args.projectId),
        })
        .returning();
      if (!created) throw new Error("이미지를 저장하지 못했습니다.");
      ctx.invalidateQueries();
      return { id: created.id, sizeBytes: bytes.length };
    },
  }),

  togglePinBoardItem: defineAction({
    description: "메모나 이미지를 위에 고정하거나 고정을 풉니다.",
    request: z.object({ id: z.number().int().positive(), pinned: z.boolean() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.boardItems)
        .set({ pinned: args.pinned ? 1 : 0 })
        .where(eq(schema.boardItems.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  reorderBoardItems: defineAction({
    description: "작품 메모의 자유 배치 순서를 저장합니다. ids 순서대로 배치됩니다.",
    request: z.object({
      projectId: z.number().int().positive(),
      ids: z.array(z.number().int().positive()).max(500),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const siblings = await db
        .select({ id: schema.boardItems.id })
        .from(schema.boardItems)
        .where(eq(schema.boardItems.projectId, args.projectId));
      const valid = new Set(siblings.map((i) => i.id));
      const ordered = args.ids.filter((id) => valid.has(id));
      for (const [index, id] of ordered.entries()) {
        await db.update(schema.boardItems).set({ sortOrder: index }).where(eq(schema.boardItems.id, id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  moveBoardItem: defineAction({
    description: "레퍼런스 보드에서 항목의 위치, 겹침 순서와 크기를 저장합니다.",
    request: z.object({
      id: z.number().int().positive(),
      posX: z.number(),
      posY: z.number(),
      sortOrder: z.number().int(),
      width: z.number().positive().max(10000).nullable().default(null),
      height: z.number().positive().max(10000).nullable().default(null),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.boardItems)
        .set({
          posX: args.posX,
          posY: args.posY,
          sortOrder: args.sortOrder,
          ...(args.width !== null ? { width: args.width } : {}),
          ...(args.height !== null ? { height: args.height } : {}),
        })
        .where(eq(schema.boardItems.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addShape: defineAction({
    description: "레퍼런스 보드에 사각형이나 화살표를 추가합니다. 화살표는 data에 시작·끝점을 담습니다.",
    request: z.object({
      projectId: z.number().int().positive(),
      shape: z.enum(["rect", "arrow"]),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      posX: z.number(),
      posY: z.number(),
      width: z.number().positive().max(10000),
      height: z.number().positive().max(10000),
      data: z.string().max(20000).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const siblings = await db
        .select({ sortOrder: schema.boardItems.sortOrder })
        .from(schema.boardItems)
        .where(eq(schema.boardItems.projectId, args.projectId));
      const [created] = await db
        .insert(schema.boardItems)
        .values({
          projectId: args.projectId,
          kind: "shape",
          text: args.shape,
          data: args.data,
          color: args.color,
          posX: args.posX,
          posY: args.posY,
          width: args.width,
          height: args.height,
          sortOrder: siblings.length ? Math.max(...siblings.map((i) => i.sortOrder)) + 1 : 0,
        })
        .returning();
      if (!created) throw new Error("도형을 추가하지 못했습니다.");
      ctx.invalidateQueries();
      return { id: created.id };
    },
  }),

  addDrawing: defineAction({
    description: "연필로 그린 획을 그림 레이어 하나로 보드에 추가합니다. data에 획 좌표와 굵기를 JSON으로 담고, 레이어 패널에서 껐다 켤 수 있습니다.",
    request: z.object({
      projectId: z.number().int().positive(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      posX: z.number(),
      posY: z.number(),
      width: z.number().positive().max(10000),
      height: z.number().positive().max(10000),
      data: z.string().min(2).max(200000),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const siblings = await db
        .select({ sortOrder: schema.boardItems.sortOrder })
        .from(schema.boardItems)
        .where(eq(schema.boardItems.projectId, args.projectId));
      const [created] = await db
        .insert(schema.boardItems)
        .values({
          projectId: args.projectId,
          kind: "drawing",
          color: args.color,
          data: args.data,
          posX: args.posX,
          posY: args.posY,
          width: args.width,
          height: args.height,
          sortOrder: siblings.length ? Math.max(...siblings.map((i) => i.sortOrder)) + 1 : 0,
        })
        .returning();
      if (!created) throw new Error("그림 레이어를 추가하지 못했습니다.");
      ctx.invalidateQueries();
      return { id: created.id };
    },
  }),

  setBoardItemVisible: defineAction({
    description: "그림 레이어를 보이거나 숨깁니다.",
    request: z.object({
      id: z.number().int().positive(),
      visible: z.boolean(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.boardItems)
        .set({ visible: args.visible ? 1 : 0 })
        .where(eq(schema.boardItems.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setBoardItemColor: defineAction({
    description: "보드에 놓인 도형의 채우기 색을 바꿉니다.",
    request: z.object({
      id: z.number().int().positive(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.boardItems)
        .set({ color: args.color })
        .where(eq(schema.boardItems.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setBoardItemsGroup: defineAction({
    description: "보드 항목들을 한 그룹으로 묶거나(groupId 지정) 그룹을 풉니다(groupId가 null). 같은 작품의 항목만 함께 묶을 수 있습니다.",
    request: z.object({
      ids: z.array(z.number().int().positive()).min(1).max(500),
      groupId: z.string().trim().min(1).max(64).nullable(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select({ id: schema.boardItems.id, projectId: schema.boardItems.projectId })
        .from(schema.boardItems)
        .where(inArray(schema.boardItems.id, args.ids));
      if (rows.length !== new Set(args.ids).size) throw new Error("항목을 찾지 못했습니다.");
      if (new Set(rows.map((r) => r.projectId)).size > 1) {
        throw new Error("다른 작품의 항목은 함께 묶을 수 없습니다.");
      }
      if (args.groupId !== null && rows.length < 2) {
        throw new Error("그룹은 항목 2개 이상부터 묶을 수 있습니다.");
      }
      await db
        .update(schema.boardItems)
        .set({ groupId: args.groupId })
        .where(inArray(schema.boardItems.id, args.ids));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  duplicateBoardItem: defineAction({
    description: "보드 항목을 살짝 옮긴 자리에 복제합니다. posX·posY를 주면 그 자리에 붙여넣습니다. groupId를 주면 복제본이 그 그룹에 들어갑니다. 이미지는 같은 파일을 함께 씁니다.",
    request: z.object({
      id: z.number().int().positive(),
      offsetX: z.number().default(24),
      offsetY: z.number().default(24),
      posX: z.number().nullable().default(null),
      posY: z.number().nullable().default(null),
      groupId: z.string().trim().min(1).max(64).nullable().default(null),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [item] = await db.select().from(schema.boardItems).where(eq(schema.boardItems.id, args.id));
      if (!item) throw new Error("항목을 찾지 못했습니다.");
      const siblings = await db
        .select({ sortOrder: schema.boardItems.sortOrder })
        .from(schema.boardItems)
        .where(eq(schema.boardItems.projectId, item.projectId));
      const [created] = await db
        .insert(schema.boardItems)
        .values({
          projectId: item.projectId,
          kind: item.kind,
          text: item.text,
          blobKey: item.blobKey,
          sizeBytes: item.sizeBytes,
          color: item.color,
          data: item.data,
          visible: item.visible,
          groupId: args.groupId,
          width: item.width,
          height: item.height,
          posX: args.posX ?? (item.posX ?? 24) + args.offsetX,
          posY: args.posY ?? (item.posY ?? 24) + args.offsetY,
          sortOrder: siblings.length ? Math.max(...siblings.map((i) => i.sortOrder)) + 1 : 0,
        })
        .returning();
      if (!created) throw new Error("복제하지 못했습니다.");
      ctx.invalidateQueries();
      return { id: created.id };
    },
  }),

  deleteBoardItem: defineAction({
    description: "메모나 이미지를 삭제합니다. 이미지는 저장공간도 함께 비웁니다.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [item] = await db.select().from(schema.boardItems).where(eq(schema.boardItems.id, args.id));
      if (item?.blobKey) {
        const others = await db
          .select({ id: schema.boardItems.id })
          .from(schema.boardItems)
          .where(and(eq(schema.boardItems.blobKey, item.blobKey), ne(schema.boardItems.id, args.id)));
        if (others.length === 0) await ctx.blobs.delete(item.blobKey).catch(() => undefined);
      }
      await db.delete(schema.boardItems).where(eq(schema.boardItems.id, args.id));
      // 썸네일로 지정해둔 이미지를 지웠으면 지정을 풀어 자동 썸네일로 돌아간다.
      await db
        .update(schema.projects)
        .set({ thumbnailBoardItemId: null })
        .where(eq(schema.projects.thumbnailBoardItemId, args.id));
      // 그룹에 하나만 남으면 그룹이 아니다.
      if (item?.groupId) {
        const rest = await db
          .select({ id: schema.boardItems.id })
          .from(schema.boardItems)
          .where(eq(schema.boardItems.groupId, item.groupId));
        if (rest.length === 1) {
          await db
            .update(schema.boardItems)
            .set({ groupId: null })
            .where(eq(schema.boardItems.id, rest[0]!.id));
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setPlan: defineAction({
    description: "요금제를 바꿉니다. 실제 결제 없이 한도 적용을 미리 보는 용도이며, 다운그레이드해도 데이터는 지우지 않고 한도를 넘는 동안 새 작품·이미지만 막습니다.",
    request: z.object({
      plan: z.enum(["free", "standard", "pro", "studio"]),
      billing: z.enum(["monthly", "yearly"]),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await getSettings(ctx);
      // 다운그레이드해도 데이터는 그대로 둔다. 한도를 넘는 동안에는
      // createProject·addImage가 새 추가만 막고, 기존 작품은 계속 볼 수 있다.
      await db
        .update(schema.settings)
        .set({
          plan: args.plan,
          billing: args.billing,
          // 직접 요금제를 고르면 진행 중인 무료 체험 표시는 끝낸다.
          proTrialEndsAt: null,
          planBeforeTrial: null,
          updatedAt: new Date(),
        })
        .where(eq(schema.settings.id, 1));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  startProTrial: defineAction({
    description: "Pro 요금제를 7일 무료로 체험합니다. 끝나면 체험 전 요금제로 돌아가고, 체험은 한 번만 쓸 수 있습니다.",
    request: z.object({}),
    response: z.object({ ok: z.boolean(), endsAt: z.string() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const setting = await getSettings(ctx);
      if (setting.plan === "pro" || setting.plan === "studio") {
        throw new Error("이미 Pro 이상 요금제를 쓰고 있습니다.");
      }
      if (setting.proTrialUsed === 1) {
        throw new Error("Pro 무료 체험은 이미 사용했습니다.");
      }
      const endsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      await db
        .update(schema.settings)
        .set({
          plan: "pro",
          planBeforeTrial: setting.plan,
          proTrialEndsAt: endsAt,
          proTrialUsed: 1,
          updatedAt: new Date(),
        })
        .where(eq(schema.settings.id, 1));
      ctx.invalidateQueries();
      return { ok: true, endsAt: endsAt.toISOString() };
    },
  }),
  setAuthProvider: defineAction({
    description: "소셜 로그인 제공자(Google 또는 Apple) 연결을 저장하거나 해제합니다. 비밀번호는 받지 않습니다.",
    request: z.object({ provider: z.enum(["google", "apple"]).nullable() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await getSettings(ctx);
      await db
        .update(schema.settings)
        .set({ authProvider: args.provider, updatedAt: new Date() })
        .where(eq(schema.settings.id, 1));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteAllData: defineAction({
    description: "작품, 단계, 작업 기록, 메모 이미지와 계정 연결을 모두 삭제하고 무료 요금제로 되돌립니다.",
    request: z.object({}),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const items = await db.select().from(schema.boardItems);
      for (const item of items) {
        if (item.blobKey) await ctx.blobs.delete(item.blobKey).catch(() => undefined);
      }
      const projectRows = await db.select().from(schema.projects);
      for (const project of projectRows) {
        if (project.thumbnailBlobKey) {
          await ctx.blobs.delete(project.thumbnailBlobKey).catch(() => undefined);
        }
      }
      const brand = await getBranding(ctx);
      if (brand.avatarBlobKey) await ctx.blobs.delete(brand.avatarBlobKey).catch(() => undefined);
      await db.delete(schema.profileLinks);
      await db.delete(schema.branding);
      await db.delete(schema.sheetColors);
      await db.delete(schema.characterSheets);
      await db.delete(schema.invites);
      await db.delete(schema.projectDocs);
      await db.delete(schema.boardItems);
      await db.delete(schema.stages);
      await db.delete(schema.sessions);
      await db.delete(schema.projects);
      await db.delete(schema.categories);
      const portfolioRows = await db.select().from(schema.portfolioItems);
      for (const row of portfolioRows) {
        await ctx.blobs.delete(row.blobKey).catch(() => undefined);
      }
      await db.delete(schema.portfolioItems);
      const bugAttachmentRows = await db.select().from(schema.bugReportAttachments);
      for (const row of bugAttachmentRows) {
        await ctx.blobs.delete(row.blobKey).catch(() => undefined);
      }
      await db.delete(schema.bugReportAttachments);
      await db.delete(schema.bugReports);
      await getSettings(ctx);
      await db
        .update(schema.settings)
        .set({ plan: "free", billing: "monthly", authProvider: null, profilePublic: 0, analyticsOptIn: 0, proTrialEndsAt: null, planBeforeTrial: null, proTrialUsed: 0, updatedAt: new Date() })
        .where(eq(schema.settings.id, 1));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
  seedExampleWorks: defineAction({
    description: "예시 작품을 넣는 자리입니다. 배포 테스트본에서는 빈 상태로 시작해 아무것도 넣지 않습니다.",
    request: z.object({}),
    response: z.object({ added: z.number() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const setting = await getSettings(ctx);
      if (setting.examplesSeeded === 1) return { added: 0 };
      const existing = await db.select({ title: schema.projects.title }).from(schema.projects);
      const titles = new Set(existing.map((p) => p.title));
      let added = 0;
      for (const [index, work] of EXAMPLE_WORKS.entries()) {
        if (titles.has(work.title)) continue;
        const [created] = await db
          .insert(schema.projects)
          .values({
            title: work.title,
            kind: work.kind,
            status: work.status,
            deadline: work.deadline,
            note: work.note,
            // 목록에서 작업 중 작품이 먼저 보이도록 순서를 고정한다.
            createdAt: new Date(Date.now() - index * 1000),
            updatedAt: new Date(Date.now() - index * 1000),
          })
          .returning();
        if (!created) continue;
        const labels = STAGE_TEMPLATES[work.kind] ?? STAGE_TEMPLATES["기타"] ?? [];
        const doneCount = work.doneStages === "all" ? labels.length : work.doneStages;
        for (const [index, label] of labels.entries()) {
          await db.insert(schema.stages).values({
            projectId: created.id,
            label,
            sort: index,
            done: index < doneCount ? 1 : 0,
          });
        }
        added += 1;
      }
      await db
        .update(schema.settings)
        .set({ examplesSeeded: 1, updatedAt: new Date() })
        .where(eq(schema.settings.id, 1));
      ctx.invalidateQueries();
      return { added };
    },
  }),

  createInvite: defineAction({
    description: "친구를 작품에 초대합니다. 작품 공유는 Pro부터 가능합니다.",
    request: z.object({
      scope: z.enum(["project", "team"]),
      projectId: z.number().int().positive().nullable(),
      email: z.string().trim().toLowerCase().email("이메일 형식을 확인해 주세요.").max(120),
      role: z.enum(["view", "edit"]).default("edit"),
    }),
    response: z.object({ id: z.number(), code: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const setting = await getSettings(ctx);
      if (args.scope === "project") {
        if (!args.projectId) throw new Error("초대할 작품을 골라 주세요.");
        if (setting.plan === "free" || setting.plan === "standard") {
          throw new Error("프로젝트 초대는 Pro부터 가능합니다. 계정 탭 구독 관리에서 바꿔보세요.");
        }
        const existing = await db
          .select()
          .from(schema.invites)
          .where(eq(schema.invites.projectId, args.projectId));
        if (existing.some((i) => i.email === args.email)) {
          throw new Error("이미 이 작품에 초대된 이메일입니다.");
        }
        if (setting.plan === "pro" && existing.length >= 3) {
          throw new Error("Pro는 작품마다 게스트 3명까지 초대할 수 있습니다.");
        }
      } else {
        throw new Error("팀 초대는 지원하지 않습니다. 작품별로 공유해 주세요.");
      }
      const code = Math.random().toString(36).slice(2, 8).toUpperCase();
      const [created] = await db
        .insert(schema.invites)
        .values({
          scope: args.scope,
          projectId: args.scope === "project" ? args.projectId : null,
          email: args.email,
          role: args.role,
          code,
        })
        .returning();
      if (!created) throw new Error("초대를 만들지 못했습니다.");
      ctx.invalidateQueries();
      return { id: created.id, code };
    },
  }),


  updateBranding: defineAction({
    description: "프로필 이름·직책·좌우명과 링크 목록을 저장합니다. 링크는 어떤 주소든 개수 제한 없이 넣을 수 있습니다.",
    request: z.object({
      displayName: z.string().trim().min(1, "이름을 입력해 주세요.").max(40),
      role: z.string().trim().max(40).default(""),
      tagline: z.string().trim().max(80),
      links: z
        .array(z.object({ url: z.string().trim().max(500) }))
        .max(100)
        .default([]),
      colorMint: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      colorBlack: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      colorWhite: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      colorGrey: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await getBranding(ctx);
      const { links, ...profile } = args;
      await db
        .update(schema.branding)
        .set({ ...profile, updatedAt: new Date() })
        .where(eq(schema.branding.id, 1));
      const urls = links.map((l) => l.url).filter(Boolean);
      await db.delete(schema.profileLinks);
      for (const [sort, url] of urls.entries()) {
        await db.insert(schema.profileLinks).values({ url, sort });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setBrandingAvatar: defineAction({
    description: "브랜딩 프로필 사진을 저장하거나 지웁니다. dataBase64가 비어 있으면 기본 원으로 되돌립니다.",
    request: z.object({
      dataBase64: z.string().max(8_000_000).default(""),
      mimeType: z.string().max(50).default("image/jpeg"),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const brand = await getBranding(ctx);
      if (brand.avatarBlobKey) await ctx.blobs.delete(brand.avatarBlobKey).catch(() => undefined);
      let key: string | null = null;
      if (args.dataBase64) {
        if (!["image/jpeg", "image/png", "image/webp"].includes(args.mimeType)) {
          throw new Error("JPEG, PNG, WebP 이미지만 올릴 수 있습니다.");
        }
        const binary = atob(args.dataBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        key = `branding/avatar-${Date.now()}`;
        await ctx.blobs.put(key, bytes, { contentType: args.mimeType });
      }
      await db
        .update(schema.branding)
        .set({ avatarBlobKey: key, updatedAt: new Date() })
        .where(eq(schema.branding.id, 1));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteInvite: defineAction({
    description: "보낸 초대를 취소합니다.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.invites).where(eq(schema.invites.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  createCharacterSheet: defineAction({
    description: "프리셋(기본·애니메이션풍·실사풍·SD·빈 설정표)으로 캐릭터 설정표를 만듭니다. 피부·머리카락·눈(메인컬러, 눈동자 1~3, 하이라이트 등)·의상 칸이 부위별로 들어갑니다.",
    request: z.object({
      preset: z.enum(["basic", "anime", "realistic", "sd", "blank"]).default("basic"),
      name: z.string().trim().min(1, "설정표 이름을 입력해 주세요.").max(60).default("새 캐릭터 설정표"),
      projectId: z.number().int().positive().nullable().default(null),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [created] = await db
        .insert(schema.characterSheets)
        .values({ name: args.name, preset: args.preset, projectId: args.projectId })
        .returning();
      if (!created) throw new Error("설정표를 만들지 못했습니다.");
      const slots = SHEET_PRESETS[args.preset] ?? [];
      for (const [index, slot] of slots.entries()) {
        await db.insert(schema.sheetColors).values({
          sheetId: created.id,
          groupName: slot.group,
          label: slot.label,
          hex: slot.hex,
          slotKey: slot.slotKey ?? null,
          sort: index,
        });
      }
      ctx.invalidateQueries();
      return { id: created.id };
    },
  }),

  updateCharacterSheet: defineAction({
    description: "캐릭터 설정표의 이름, 연결 작품, 메모를 수정합니다.",
    request: z.object({
      id: z.number().int().positive(),
      name: z.string().trim().min(1, "설정표 이름을 입력해 주세요.").max(60),
      projectId: z.number().int().positive().nullable(),
      note: z.string().max(300),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.characterSheets)
        .set({ name: args.name, projectId: args.projectId, note: args.note, updatedAt: new Date() })
        .where(eq(schema.characterSheets.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  duplicateCharacterSheet: defineAction({
    description: "캐릭터 설정표와 색 칸을 그대로 복제합니다.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [sheet] = await db
        .select()
        .from(schema.characterSheets)
        .where(eq(schema.characterSheets.id, args.id));
      if (!sheet) throw new Error("설정표를 찾지 못했습니다.");
      const [created] = await db
        .insert(schema.characterSheets)
        .values({
          name: `${sheet.name} 복사본`.slice(0, 60),
          preset: sheet.preset,
          projectId: sheet.projectId,
          note: sheet.note,
        })
        .returning();
      if (!created) throw new Error("복제하지 못했습니다.");
      const colors = await db
        .select()
        .from(schema.sheetColors)
        .where(eq(schema.sheetColors.sheetId, args.id))
        .orderBy(asc(schema.sheetColors.sort), asc(schema.sheetColors.id));
      for (const color of colors) {
        await db.insert(schema.sheetColors).values({
          sheetId: created.id,
          groupName: color.groupName,
          label: color.label,
          hex: color.hex,
          note: color.note,
          slotKey: color.slotKey,
          sort: color.sort,
        });
      }
      ctx.invalidateQueries();
      return { id: created.id };
    },
  }),

  deleteCharacterSheet: defineAction({
    description: "캐릭터 설정표와 그 색 칸을 모두 삭제합니다.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.sheetColors).where(eq(schema.sheetColors.sheetId, args.id));
      await db.delete(schema.characterSheets).where(eq(schema.characterSheets.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addSheetColor: defineAction({
    description: "캐릭터 설정표 부위(그룹)에 색 칸을 추가합니다. 새 부위 이름으로 새 그룹도 만들 수 있습니다.",
    request: z.object({
      sheetId: z.number().int().positive(),
      groupName: z.string().trim().min(1, "부위 이름을 입력해 주세요.").max(30),
      label: z.string().trim().min(1, "색 이름을 입력해 주세요.").max(40).default("새 색"),
      hex: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#CCCCCC"),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const siblings = await db
        .select({ sort: schema.sheetColors.sort })
        .from(schema.sheetColors)
        .where(eq(schema.sheetColors.sheetId, args.sheetId));
      const [created] = await db
        .insert(schema.sheetColors)
        .values({
          sheetId: args.sheetId,
          groupName: args.groupName,
          label: args.label,
          hex: args.hex.toUpperCase(),
          sort: siblings.length ? Math.max(...siblings.map((c) => c.sort)) + 1 : 0,
        })
        .returning();
      if (!created) throw new Error("색 칸을 추가하지 못했습니다.");
      await db
        .update(schema.characterSheets)
        .set({ updatedAt: new Date() })
        .where(eq(schema.characterSheets.id, args.sheetId));
      ctx.invalidateQueries();
      return { id: created.id };
    },
  }),

  updateSheetColor: defineAction({
    description: "캐릭터 설정표 색 칸의 이름, 색(HEX), 메모를 수정합니다.",
    request: z.object({
      id: z.number().int().positive(),
      label: z.string().trim().min(1, "색 이름을 입력해 주세요.").max(40),
      hex: z.string().regex(/^#[0-9a-fA-F]{6}$/, "HEX 색을 #RRGGBB로 입력해 주세요."),
      note: z.string().max(120),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [color] = await db
        .select()
        .from(schema.sheetColors)
        .where(eq(schema.sheetColors.id, args.id));
      if (!color) throw new Error("색 칸을 찾지 못했습니다.");
      await db
        .update(schema.sheetColors)
        .set({ label: args.label, hex: args.hex.toUpperCase(), note: args.note })
        .where(eq(schema.sheetColors.id, args.id));
      await db
        .update(schema.characterSheets)
        .set({ updatedAt: new Date() })
        .where(eq(schema.characterSheets.id, color.sheetId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteSheetColor: defineAction({
    description: "캐릭터 설정표에서 색 칸 하나를 삭제합니다.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.sheetColors).where(eq(schema.sheetColors.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  submitBugReport: defineAction({
    description: "문제 신고를 저장합니다. 설명·카테고리와 스크린샷·동영상 첨부, 선택한 진단 데이터를 함께 받습니다.",
    request: z.object({
      description: z.string().trim().min(1, "문제 설명을 입력해 주세요.").max(4000),
      category: z.enum(["버그·오류", "기능 요청", "디자인·사용성", "속도·성능", "계정·구독", "기타"]),
      diagnostics: z.string().max(2000).default(""),
      attachments: z
        .array(
          z.object({
            fileName: z.string().trim().min(1).max(200),
            mimeType: z.string().max(100),
            dataBase64: z.string().min(1).max(14_000_000),
          }),
        )
        .max(5)
        .default([]),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const allowed = [
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/gif",
        "video/mp4",
        "video/webm",
        "video/quicktime",
      ];
      const decoded = args.attachments.map((attachment) => {
        if (!allowed.includes(attachment.mimeType)) {
          throw new Error("PNG·JPG·WebP·GIF 이미지와 MP4·WebM·MOV 동영상만 첨부할 수 있습니다.");
        }
        const binary = atob(attachment.dataBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        return { ...attachment, bytes };
      });
      const totalBytes = decoded.reduce((sum, attachment) => sum + attachment.bytes.length, 0);
      if (totalBytes > 15 * 1024 * 1024) {
        throw new Error("첨부 파일은 모두 합쳐 15MB까지 보낼 수 있습니다.");
      }
      const db = ctx.db<typeof schema>();
      const [report] = await db
        .insert(schema.bugReports)
        .values({
          description: args.description,
          category: args.category,
          diagnostics: args.diagnostics,
        })
        .returning();
      if (!report) throw new Error("신고를 저장하지 못했습니다.");
      for (const attachment of decoded) {
        const key = `bug-reports/${report.id}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        await ctx.blobs.put(key, attachment.bytes, { contentType: attachment.mimeType });
        await db.insert(schema.bugReportAttachments).values({
          reportId: report.id,
          fileName: attachment.fileName,
          mimeType: attachment.mimeType,
          blobKey: key,
          sizeBytes: attachment.bytes.length,
        });
      }
      ctx.invalidateQueries();
      return { id: report.id };
    },
  }),

  listBugReports: defineAction({
    description: "저장된 문제 신고를 최신순으로 가져옵니다. 첨부 파일 주소도 함께 줍니다.",
    request: z.object({}),
    response: z.object({
      reports: z.array(
        z.object({
          id: z.number(),
          description: z.string(),
          category: z.string(),
          diagnostics: z.string(),
          createdAt: z.string(),
          attachments: z.array(
            z.object({
              id: z.number(),
              fileName: z.string(),
              mimeType: z.string(),
              sizeBytes: z.number(),
              url: z.string(),
            }),
          ),
        }),
      ),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const reportRows = await db
        .select()
        .from(schema.bugReports)
        .orderBy(desc(schema.bugReports.createdAt), desc(schema.bugReports.id))
        .limit(50);
      const attachmentRows = reportRows.length
        ? await db
            .select()
            .from(schema.bugReportAttachments)
            .where(
              inArray(
                schema.bugReportAttachments.reportId,
                reportRows.map((report) => report.id),
              ),
            )
            .orderBy(asc(schema.bugReportAttachments.id))
        : [];
      const reports = [];
      for (const report of reportRows) {
        const attachments = [];
        for (const attachment of attachmentRows.filter((row) => row.reportId === report.id)) {
          attachments.push({
            id: attachment.id,
            fileName: attachment.fileName,
            mimeType: attachment.mimeType,
            sizeBytes: attachment.sizeBytes,
            url: await ctx.blobs.getUrl(attachment.blobKey),
          });
        }
        reports.push({
          id: report.id,
          description: report.description,
          category: report.category,
          diagnostics: report.diagnostics,
          createdAt: report.createdAt.toISOString(),
          attachments,
        });
      }
      return { reports };
    },
  }),

  deleteBugReport: defineAction({
    description: "문제 신고 하나와 그 첨부 파일을 삭제합니다.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const attachmentRows = await db
        .select()
        .from(schema.bugReportAttachments)
        .where(eq(schema.bugReportAttachments.reportId, args.id));
      for (const attachment of attachmentRows) {
        await ctx.blobs.delete(attachment.blobKey).catch(() => undefined);
      }
      await db
        .delete(schema.bugReportAttachments)
        .where(eq(schema.bugReportAttachments.reportId, args.id));
      await db.delete(schema.bugReports).where(eq(schema.bugReports.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
