export interface ShareablePayload {
  title: string;
  text: string;
  url?: string;
  arabic?: string;
  author?: string;
  source?: string;
  category?: string;
  imageUrl?: string;
  badge?: string;
  onShared?: () => void;
  onShareToNoor?: (note?: string) => Promise<{ success: boolean; error?: string }>;
}

type ShareListener = (payload: ShareablePayload | null) => void;

export const CANONICAL_PUBLIC_WEB_URL = 'https://muslimhabibi.com';

export function getPublicShareUrl(rawUrl?: string): string {
  const candidate = rawUrl || (typeof window !== 'undefined' ? window.location.href : CANONICAL_PUBLIC_WEB_URL);
  if (!candidate) return CANONICAL_PUBLIC_WEB_URL;
  try {
    const parsed = new URL(candidate, CANONICAL_PUBLIC_WEB_URL);
    const isLocalOrigin =
      parsed.protocol === 'capacitor:' ||
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1';
    if (isLocalOrigin) {
      return `${CANONICAL_PUBLIC_WEB_URL}${parsed.hash || ''}`;
    }
    return parsed.toString();
  } catch {
    return CANONICAL_PUBLIC_WEB_URL;
  }
}

class ShareManager {
  private activePayload: ShareablePayload | null = null;
  private listeners: Set<ShareListener> = new Set();

  subscribe(listener: ShareListener): () => void {
    this.listeners.add(listener);
    listener(this.activePayload);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.listeners.forEach(fn => fn(this.activePayload));
  }

  open(payload: ShareablePayload) {
    const cleanPayload: ShareablePayload = {
      ...payload,
      url: getPublicShareUrl(payload.url)
    };
    this.activePayload = cleanPayload;
    this.notify();
  }

  close() {
    this.activePayload = null;
    this.notify();
  }

  getPayload(): ShareablePayload | null {
    return this.activePayload;
  }

  // Generate platform-specific share URLs
  getWhatsAppUrl(payload: ShareablePayload): string {
    const shareUrl = getPublicShareUrl(payload.url);
    const lines = [
      `*${payload.title}*`,
      payload.arabic ? `\n"${payload.arabic}"\n` : '',
      payload.text,
      payload.source ? `\n— _${payload.source}_` : (payload.author ? `\n— _${payload.author}_` : ''),
      shareUrl ? `\n\n${shareUrl}` : ''
    ].filter(Boolean).join('\n');
    return `https://api.whatsapp.com/send?text=${encodeURIComponent(lines.trim())}`;
  }

  getTelegramUrl(payload: ShareablePayload): string {
    const shareUrl = getPublicShareUrl(payload.url);
    const text = [
      payload.title,
      payload.arabic ? `\n${payload.arabic}\n` : '',
      payload.text,
      payload.source ? `— ${payload.source}` : (payload.author ? `— ${payload.author}` : '')
    ].filter(Boolean).join('\n');
    return `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(text)}`;
  }

  getTwitterUrl(payload: ShareablePayload): string {
    const shareUrl = getPublicShareUrl(payload.url);
    const text = [
      payload.arabic ? `${payload.arabic}\n` : '',
      payload.text.length > 180 ? `${payload.text.slice(0, 175)}...` : payload.text,
      payload.source ? `— ${payload.source}` : ''
    ].filter(Boolean).join(' ');
    return `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(shareUrl)}`;
  }

  getFacebookUrl(payload: ShareablePayload): string {
    const shareUrl = getPublicShareUrl(payload.url);
    return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}&quote=${encodeURIComponent(payload.text)}`;
  }

  getLinkedInUrl(payload: ShareablePayload): string {
    const shareUrl = getPublicShareUrl(payload.url);
    return `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`;
  }

  getEmailUrl(payload: ShareablePayload): string {
    const shareUrl = getPublicShareUrl(payload.url);
    const subject = encodeURIComponent(`Habibi Sanctuary: ${payload.title}`);
    const body = encodeURIComponent(
      `${payload.title}\n\n${payload.arabic ? payload.arabic + '\n\n' : ''}${payload.text}\n\n${payload.source || payload.author || ''}\n\nShared via Habibi Sanctuary:\n${shareUrl}`
    );
    return `mailto:?subject=${subject}&body=${body}`;
  }

  async triggerNativeShare(payload: ShareablePayload): Promise<boolean> {
    const shareUrl = getPublicShareUrl(payload.url);
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: payload.title,
          text: [
            payload.arabic ? `${payload.arabic}\n` : '',
            payload.text,
            payload.source ? `\n— ${payload.source}` : ''
          ].filter(Boolean).join(' '),
          url: shareUrl
        });
        return true;
      } catch (e: any) {
        if (e.name !== 'AbortError') {
          console.warn('Native share error:', e);
        }
        return false;
      }
    }
    return false;
  }
}

export const shareService = new ShareManager();
