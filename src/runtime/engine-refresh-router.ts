import { planRefresh, type RefreshAction, type RefreshPlan } from "@/contracts/non-invasive-contract";

export class EngineRefreshRouter {
  dispatch(action: RefreshAction): RefreshPlan { return planRefresh(action); }
}
