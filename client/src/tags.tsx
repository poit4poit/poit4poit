/** 카테고리는 종류마다 색이 다른 해시태그로 보여준다. 띄어쓰기는 붙여 쓴다. */
const KIND_TAG_COLOR: Record<string, string> = {
  "3D 캐릭터": "var(--tag-3d)",
  일러스트: "var(--tag-illust)",
  "게임 프로젝트": "var(--tag-game)",
  기타: "var(--tag-etc)",
};

export function kindHashtag(kind: string) {
  return `#${kind.replace(/\s+/g, "")}`;
}

export function kindTagColor(kind: string, registeredColor?: string) {
  return registeredColor ?? KIND_TAG_COLOR[kind] ?? "var(--dim)";
}

/** 옅은 배경이 깔린 해시태그 알약. 등록한 카테고리는 등록할 때 고른 색을 쓴다. */
export function CategoryTag({
  kind,
  color: registeredColor,
  large = false,
}: {
  kind: string;
  color?: string;
  // 상세 창처럼 옆 글자(text-sm)와 같은 줄에 설 때는 글자 크기와 줄 높이를 맞춘다.
  large?: boolean;
}) {
  const color = kindTagColor(kind, registeredColor);
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2 font-semibold ${
        large ? "py-0 text-sm leading-5" : "py-0.5 text-[11px] leading-4 sm:text-xs"
      }`}
      style={{ color, backgroundColor: `color-mix(in srgb, ${color} 14%, transparent)` }}
    >
      {kindHashtag(kind)}
    </span>
  );
}
