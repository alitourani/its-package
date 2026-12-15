export interface VideoPreset {
  id: string;
  label: string;
  repoPath: string;
}

export const VIDEO_PRESETS: VideoPreset[] = [
  {
    id: 'vid01',
    label: 'Preset 1',
    repoPath: 'videos/vid01.mp4',
  },
  {
    id: 'vid02',
    label: 'Preset 2',
    repoPath: 'videos/vid02.mp4',
  },
  {
    id: 'vid03',
    label: 'Preset 3',
    repoPath: 'videos/vid03.mp4',
  },
];

export function getPresetPlayableUrl(repoPath: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const cleanRel = repoPath.replace(/^\/+/, '');
  return `${normalizedBase}${cleanRel}`;
}

export interface ParsedMp4Link {
  playableUrl: string;
  label: string;
  repoPath?: string;
}

/**
 * Validates and resolves an MP4 HTTP(S) link or repo-relative `videos/*.mp4` path.
 */
export function parseMp4Link(rawInput: string): ParsedMp4Link | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // Allow repo-relative preset paths like "videos/vid01.mp4"
  if (!trimmed.includes('://')) {
    if (!trimmed.toLowerCase().endsWith('.mp4')) return null;
    const cleanRel = trimmed.replace(/^\/+/, '');
    const name = cleanRel.split('/').pop() || cleanRel;
    return {
      playableUrl: getPresetPlayableUrl(cleanRel),
      label: name,
      repoPath: cleanRel,
    };
  }

  try {
    const parsed = new URL(trimmed);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return null;
    }
    if (!parsed.pathname.toLowerCase().endsWith('.mp4')) {
      return null;
    }
    const fileName = parsed.pathname.split('/').filter(Boolean).pop() || 'remote-video.mp4';
    return {
      playableUrl: parsed.toString(),
      label: fileName,
    };
  } catch {
    return null;
  }
}
