export type EngineId = "AUTO_TRENDLINE" | "AUTO_FIB" | "PIVOT" | "ICHIMOKU" | string;
export type TabChartPresentationMode = "HIGHLIGHT" | "MINIMAL" | "TEXT_ONLY";

export interface EngineCalculationSettingEnvelope { engineId: EngineId; configVersion: string; values: Readonly<Record<string, string | number | boolean>>; }
export interface ChartLayerSetting { engineId: EngineId; visible: boolean; userLockedObjectIds: ReadonlySet<string>; userPinnedObjectIds: ReadonlySet<string>; userStyleVersion?: string; }
export interface AnalysisSourceSetting { engineId: EngineId; enabled: boolean; }
export interface TabPresentationSetting { mode: TabChartPresentationMode; temporaryReferenceWhenLayerHidden: boolean; dimUnrelatedAutomaticObjects: boolean; preserveUserPinnedObjects: true; preserveUserLockedObjects: true; }

export type RefreshAction =
  | { type: "TAB_CHANGED" | "VIEWPORT_CHANGED" | "LAYER_VISIBILITY_CHANGED" | "OBJECT_PIN_CHANGED" | "OBJECT_LOCK_CHANGED" | "TAB_PRESENTATION_CHANGED" }
  | { type: "ANALYSIS_SOURCE_CHANGED"; engineId: EngineId }
  | { type: "ENGINE_CONFIG_CHANGED"; engineId: EngineId }
  | { type: "CLOSED_CANDLE" | "DATA_REVISION"; engineIds?: readonly EngineId[] };

export interface RefreshPlan { recomputeCoreEngines: readonly EngineId[]; rebuildFourTabIntegration: boolean; rebuildChartPresentation: boolean; }

export function planRefresh(action: RefreshAction): RefreshPlan {
  switch (action.type) {
    case "TAB_CHANGED": case "VIEWPORT_CHANGED": case "LAYER_VISIBILITY_CHANGED": case "OBJECT_PIN_CHANGED": case "OBJECT_LOCK_CHANGED": case "TAB_PRESENTATION_CHANGED":
      return { recomputeCoreEngines: [], rebuildFourTabIntegration: false, rebuildChartPresentation: true };
    case "ANALYSIS_SOURCE_CHANGED":
      return { recomputeCoreEngines: [], rebuildFourTabIntegration: true, rebuildChartPresentation: true };
    case "ENGINE_CONFIG_CHANGED":
      return { recomputeCoreEngines: [action.engineId], rebuildFourTabIntegration: true, rebuildChartPresentation: true };
    case "CLOSED_CANDLE": case "DATA_REVISION":
      return { recomputeCoreEngines: action.engineIds ?? [], rebuildFourTabIntegration: true, rebuildChartPresentation: true };
  }
}
