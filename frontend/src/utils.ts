export function playWicketChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(220, ctx.currentTime + 0.25);
    gain.gain.setValueAtTime(0.11, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.32);
  } catch {
    // Ignore autoplay errors
  }
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  return await Notification.requestPermission();
}

export function showWicketNotification(title: string, body: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    new Notification(title, {
      body,
      icon: '/icon.svg',
      badge: '/icon.svg',
      tag: 'krikbuzz-wicket',
    });
  } catch {
    // Ignore blocked notification
  }
}

/** Apple System Color delivery badges. */
export function badgeClass(badge: string): string {
  const b = badge.toUpperCase();
  if (b === 'W') return 'bg-[#ff3b30] text-white font-semibold';
  if (b === '6') return 'bg-[#af52de] text-white font-semibold';
  if (b === '4') return 'bg-[#007aff] text-white font-semibold';
  if (b.startsWith('WD') || b.startsWith('NB')) return 'bg-[#ff9500]/15 text-[#c93400] font-semibold';
  if (b === '0') return 'bg-[#f2f2f7] text-[#8e8e93] font-medium';
  return 'bg-[#e5e5ea]/80 text-black font-semibold';
}
