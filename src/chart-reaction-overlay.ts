type ReactionSnapshot = {
  timeframe: string;
  short?: string;
  long?: string;
};

const TIMEFRAME_NAV_SELECTOR = '[aria-label="Chọn khung thời gian"]';
const CHART_FRAME_SELECTOR = '.ui-chart-frame';
const OVERLAY_CLASS = 'ptkt-reaction-chart-overlay';

function reactionSnapshot(): ReactionSnapshot | null {
  const nav = document.querySelector<HTMLElement>(TIMEFRAME_NAV_SELECTOR);
  if (!nav) return null;

  const selected = nav.querySelector<HTMLElement>('[aria-pressed="true"]');
  const label = selected?.getAttribute('aria-label') ?? '';
  if (!label) return null;

  const timeframe = label.match(/Khung thời gian (.+?)\./)?.[1]?.trim();
  const values = label.match(/Mốc Short (.+?)\. Mốc Long (.+?)\.$/);
  if (!timeframe || !values) return null;

  const normalize = (value: string) => {
    const trimmed = value.trim();
    return trimmed === '—' ? undefined : trimmed;
  };

  return {
    timeframe,
    short: normalize(values[1]),
    long: normalize(values[2]),
  };
}

function ensureOverlay(frame: HTMLElement): HTMLElement {
  const existing = frame.querySelector<HTMLElement>(`:scope > .${OVERLAY_CLASS}`);
  if (existing) return existing;

  const overlay = document.createElement('div');
  overlay.className = OVERLAY_CLASS;
  overlay.setAttribute('aria-live', 'polite');
  overlay.setAttribute('aria-label', 'Mốc Long Short của khung thời gian đang chọn');
  frame.appendChild(overlay);
  return overlay;
}

function renderOverlay() {
  const frame = document.querySelector<HTMLElement>(CHART_FRAME_SELECTOR);
  if (!frame) return;

  const snapshot = reactionSnapshot();
  const overlay = ensureOverlay(frame);
  if (!snapshot || (!snapshot.short && !snapshot.long)) {
    overlay.hidden = true;
    overlay.replaceChildren();
    return;
  }

  overlay.hidden = false;
  const signature = `${snapshot.timeframe}|${snapshot.short ?? ''}|${snapshot.long ?? ''}`;
  if (overlay.dataset.signature === signature) return;
  overlay.dataset.signature = signature;

  const items: Array<{ side: 'short' | 'long'; label: string; value?: string }> = [
    { side: 'short', label: `Short ${snapshot.timeframe}`, value: snapshot.short },
    { side: 'long', label: `Long ${snapshot.timeframe}`, value: snapshot.long },
  ];

  overlay.replaceChildren(...items.flatMap((item) => {
    if (!item.value) return [];
    const badge = document.createElement('div');
    badge.className = `ptkt-reaction-chart-badge ptkt-reaction-chart-badge--${item.side}`;

    const name = document.createElement('span');
    name.className = 'ptkt-reaction-chart-badge__name';
    name.textContent = item.label;

    const value = document.createElement('strong');
    value.className = 'ptkt-reaction-chart-badge__value';
    value.textContent = item.value;

    badge.append(name, value);
    return [badge];
  }));
}

export function installTimeframeReactionChartOverlay() {
  const root = document.getElementById('root');
  if (!root || root.dataset.reactionOverlayInstalled === 'true') return;
  root.dataset.reactionOverlayInstalled = 'true';

  let animationFrame = 0;
  const scheduleRender = () => {
    if (animationFrame) cancelAnimationFrame(animationFrame);
    animationFrame = requestAnimationFrame(() => {
      animationFrame = 0;
      renderOverlay();
    });
  };

  const observer = new MutationObserver(scheduleRender);
  observer.observe(root, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['aria-pressed', 'aria-label'],
  });

  scheduleRender();
}
