export interface ContainedVideoRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Compute the exact rendered video rectangle inside a stage container when
 * preserving intrinsic media aspect ratio (`object-fit: contain`).
 */
export function computeContainedVideoRect(
  stageWidth: number,
  stageHeight: number,
  mediaWidth: number,
  mediaHeight: number
): ContainedVideoRect {
  if (stageWidth <= 0 || stageHeight <= 0) {
    return { left: 0, top: 0, width: 0, height: 0 };
  }

  const safeMediaWidth = mediaWidth > 0 ? mediaWidth : 16;
  const safeMediaHeight = mediaHeight > 0 ? mediaHeight : 9;
  const scale = Math.min(stageWidth / safeMediaWidth, stageHeight / safeMediaHeight);
  const width = safeMediaWidth * scale;
  const height = safeMediaHeight * scale;

  return {
    left: (stageWidth - width) / 2,
    top: (stageHeight - height) / 2,
    width,
    height,
  };
}
