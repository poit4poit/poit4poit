/**
 * 캔버스에 그린 이미지를 저장용으로 변환한다.
 * 투명한 픽셀이 있으면 투명도를 살리는 WebP(안 되면 PNG)로,
 * 전부 불투명하면 가벼운 JPEG로 저장한다.
 * (전에는 흰 배경을 깔고 JPEG로 눌러 투명 배경이 흰 상자가 됐다)
 */
export async function encodeCanvasImage(
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
  jpegQuality: number,
): Promise<{ blob: Blob; mimeType: string; transparent: boolean }> {
  let transparent = false;
  try {
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i]! < 255) {
        transparent = true;
        break;
      }
    }
  } catch {
    // 픽셀을 읽지 못하면 불투명한 것으로 보고 JPEG로 둔다
  }
  if (transparent) {
    const webp = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", 0.92),
    );
    if (webp && webp.type === "image/webp") {
      return { blob: webp, mimeType: "image/webp", transparent };
    }
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (png) return { blob: png, mimeType: "image/png", transparent };
    throw new Error("이미지를 변환하지 못했습니다.");
  }
  const jpeg = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", jpegQuality),
  );
  if (!jpeg) throw new Error("이미지를 변환하지 못했습니다.");
  return { blob: jpeg, mimeType: "image/jpeg", transparent };
}
