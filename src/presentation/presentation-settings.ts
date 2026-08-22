import type { TabChartPresentationMode } from "@/contracts/non-invasive-contract";
export interface PresentationSettings { mode: TabChartPresentationMode; temporaryReferenceWhenLayerHidden: boolean; dimUnrelatedAutomaticObjects: boolean; preserveUserPinnedObjects: true; preserveUserLockedObjects: true; }
export const DEFAULT_PRESENTATION_SETTINGS: PresentationSettings = { mode: "HIGHLIGHT", temporaryReferenceWhenLayerHidden: true, dimUnrelatedAutomaticObjects: false, preserveUserPinnedObjects: true, preserveUserLockedObjects: true };
