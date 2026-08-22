import type { IchimokuComponent } from "../types.js";
import type { ReactionOverlay } from "./render-model.js";

export interface ReactionAnimationOptions {
  color?: string;
  removePathAfter?: boolean;
  markerFadeDelayMs?: number;
  markerFadeDurationMs?: number;
}

export const DEFAULT_REACTION_COLORS: Record<IchimokuComponent, string> = {
  TENKAN: "#6bd8ff",
  KIJUN: "#ffd06e",
  SENKOU_A: "#68f2c1",
  SENKOU_B: "#ff8ba2",
  KUMO_UPPER: "#68f2c1",
  KUMO_LOWER: "#ff8ba2",
  CHIKOU: "#d8a9ff",
};

export function buildReactionPulseKeyframes(
  pulseCount: number,
  activeWidth: number,
  color: string,
): Keyframe[] {
  const safePulses = Math.max(1, Math.round(pulseCount));
  const totalSteps = safePulses * 2;
  const frames: Keyframe[] = [];

  for (let step = 0; step <= totalSteps; step += 1) {
    const active = step % 2 === 1;
    frames.push({
      offset: step / totalSteps,
      opacity: active ? 1 : 0.12,
      strokeWidth: active ? `${activeWidth}px` : "1px",
      filter: active
        ? `drop-shadow(0 0 7px ${color}) drop-shadow(0 0 2px #fff)`
        : "drop-shadow(0 0 0 transparent)",
    });
  }
  return frames;
}

export async function playReactionOverlayAnimation(args: {
  path: SVGPathElement;
  marker?: SVGCircleElement;
  overlay: ReactionOverlay;
  options?: ReactionAnimationOptions;
}): Promise<void> {
  const options = args.options ?? {};
  const color = options.color ?? DEFAULT_REACTION_COLORS[args.overlay.component];
  const removePathAfter = options.removePathAfter ?? true;
  const markerFadeDelayMs = options.markerFadeDelayMs ?? 1200;
  const markerFadeDurationMs = options.markerFadeDurationMs ?? 1800;

  args.path.style.stroke = color;
  args.path.style.strokeWidth = "1px";
  args.path.style.opacity = "0";

  const pathAnimation = args.path.animate(
    buildReactionPulseKeyframes(args.overlay.pulseCount, args.overlay.activeWidth, color),
    {
      duration: args.overlay.durationMs,
      easing: "ease-in-out",
      fill: "forwards",
    },
  );

  if (args.marker) {
    args.marker.style.fill = color;
    args.marker.animate(
      [
        { opacity: 0, transform: "scale(.5)", transformOrigin: "center" },
        { opacity: 1, transform: "scale(1.35)", transformOrigin: "center" },
        { opacity: 0.75, transform: "scale(1)", transformOrigin: "center" },
      ],
      {
        duration: args.overlay.durationMs,
        easing: "ease-out",
        fill: "forwards",
      },
    );
  }

  try {
    await pathAnimation.finished;
  } finally {
    if (removePathAfter) args.path.remove();
    if (args.marker) {
      args.marker.animate(
        [{ opacity: 0.75 }, { opacity: 0 }],
        {
          duration: markerFadeDurationMs,
          delay: markerFadeDelayMs,
          fill: "forwards",
        },
      );
    }
  }
}

/**
 * Chống replay ngoài ý muốn khi UI rerender, nhưng vẫn cho phép replay thủ công.
 * Registry phải sống ở cấp chart instance, không nằm trong snapshot engine.
 */
export class ReactionAnimationRegistry {
  private readonly played = new Set<string>();

  shouldPlay(eventId: string, force = false): boolean {
    return force || !this.played.has(eventId);
  }

  markPlayed(eventId: string): void {
    this.played.add(eventId);
  }

  allowReplay(eventId: string): void {
    this.played.delete(eventId);
  }

  clear(): void {
    this.played.clear();
  }
}
