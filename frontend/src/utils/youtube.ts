export interface YouTubePreset {
  id: string;
  label: string;
  url: string;
}

export const YOUTUBE_PRESETS: YouTubePreset[] = [
  {
    id: 'eO19UTm93GQ',
    label: 'Preset 1 · Highway Traffic',
    url: 'https://www.youtube.com/watch?v=eO19UTm93GQ',
  },
  {
    id: 'wqctLW0Hb_0',
    label: 'Preset 2 · Roadway Stream',
    url: 'https://youtu.be/wqctLW0Hb_0?si=C-yZ91OyXWHIuQgR',
  },
  {
    id: 'KBsqQez-O4w',
    label: 'Preset 3 · Urban Intersection',
    url: 'https://youtu.be/KBsqQez-O4w?si=gPE1pC2qrK8Z1P12',
  },
  {
    id: 'MNn9qKG2UFI',
    label: 'Preset 4 · Multi-Lane Flow',
    url: 'https://youtu.be/MNn9qKG2UFI?si=88HYfoKv_dTq3kw2',
  },
];

/**
 * Extracts a YouTube 11-character video ID from standard watch, share, embed, or shorts URLs.
 */
export function extractYouTubeId(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = parsed.hostname.replace(/^www\./, '');

    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }

    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      const vParam = parsed.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) {
        return vParam;
      }
      const segments = parsed.pathname.split('/').filter(Boolean);
      const markerIdx = segments.findIndex((seg) =>
        ['embed', 'shorts', 'live', 'v'].includes(seg)
      );
      if (markerIdx !== -1 && segments[markerIdx + 1]) {
        const candidate = segments[markerIdx + 1];
        return /^[a-zA-Z0-9_-]{11}$/.test(candidate) ? candidate : null;
      }
    }
  } catch {
    return null;
  }

  return null;
}

export function buildYouTubeEmbedUrl(videoId: string): string {
  const params = new URLSearchParams({
    rel: '0',
    modestbranding: '1',
    enablejsapi: '1',
  });
  return `https://www.youtube.com/embed/${videoId}?${params.toString()}`;
}
