import { useMemo, useState } from "react";
import { SCANNER_STRATEGY_FACTS } from "@/features/scanner/scannerStrategy";
import type { StrategyScript } from "./strategyScript";
import {
  cloneStrategyScriptForSave,
  deleteSavedStrategyScript,
  importSavedStrategyScript,
  loadStrategyScriptLibrary,
  suggestStrategyScriptId,
  upsertSavedStrategyScript,
} from "./strategyScriptLibrary";

type EditorMode = "CREATE" | "EDIT" | "IMPORT";

const issueLabels: Record<string, string> = {
  INVALID_JSON: "JSON không hợp lệ.",
  SCRIPT_OBJECT_REQUIRED: "Cần một object Strategy Script V1.",
  BUILT_IN_ID_COLLISION: "ID này thuộc mẫu hệ thống và không thể ghi đè.",
  DUPLICATE_SCRIPT_ID: "ID này đã tồn tại trong thư viện.",
  SCRIPT_ID_REQUIRED: "Thiếu ID script.",
  SCRIPT_NAME_REQUIRED: "Thiếu tên script.",
  CONDITION_REQUIRED: "Script cần ít nhất một điều kiện.",
  MIN_SCORE_OUT_OF_RANGE: "minScore phải nằm trong khoảng 0–1.",
  MIN_COVERAGE_OUT_OF_RANGE: "minCoverage phải nằm trong khoảng 0–1.",
};

function describeIssues(issues: readonly string[]): string {
  return issues.map((issue) => issueLabels[issue] ?? issue).join(" · ");
}

function json(script: StrategyScript): string {
  return JSON.stringify(script, null, 2);
}

function newScannerScript(): StrategyScript {
  const name = "Bộ lọc mới";
  return {
    version: 1,
    id: suggestStrategyScriptId(name),
    name,
    description: "Bộ lọc Scanner tự tạo. Sửa các điều kiện rồi lưu.",
    mode: "ALL",
    entrySide: "BOTH",
    timeframePolicy: "PRIMARY",
    conditions: [
      {
        id: "score-min",
        label: "Điểm Trendline tối thiểu",
        fact: SCANNER_STRATEGY_FACTS.score,
        operator: "GTE",
        value: 70,
        required: true,
      },
    ],
  };
}

export default function StrategyScriptManager() {
  const [revision, setRevision] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [editorMode, setEditorMode] = useState<EditorMode>();
  const [previousId, setPreviousId] = useState<string>();
  const [raw, setRaw] = useState("");
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const entries = useMemo(() => loadStrategyScriptLibrary(), [revision]);
  const savedCount = entries.filter((entry) => entry.source === "SAVED").length;

  const refresh = () => setRevision((value) => value + 1);
  const openEditor = (mode: EditorMode, script?: StrategyScript) => {
    setExpanded(true);
    setEditorMode(mode);
    setPreviousId(mode === "EDIT" ? script?.id : undefined);
    setRaw(script ? json(script) : "");
    setError(undefined);
    setNotice(undefined);
  };

  const saveEditor = () => {
    if (editorMode === "IMPORT") {
      const result = importSavedStrategyScript(raw);
      if (!result.ok) {
        setError(describeIssues(result.issues));
        return;
      }
      setNotice(`Đã nhập “${result.script?.name ?? "Strategy Script"}”.`);
      setEditorMode(undefined);
      setRaw("");
      refresh();
      return;
    }

    let parsed: StrategyScript;
    try {
      const candidate = JSON.parse(raw) as unknown;
      if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
        setError(issueLabels.SCRIPT_OBJECT_REQUIRED);
        return;
      }
      parsed = candidate as StrategyScript;
    } catch {
      setError(issueLabels.INVALID_JSON);
      return;
    }

    const result = upsertSavedStrategyScript(parsed, editorMode === "EDIT" ? previousId : undefined);
    if (!result.ok) {
      setError(describeIssues(result.issues));
      return;
    }
    setNotice(`Đã lưu “${result.script?.name ?? "Strategy Script"}”. Scanner sẽ yêu cầu quét lại nếu script đang được chọn thay đổi.`);
    setEditorMode(undefined);
    setPreviousId(undefined);
    setRaw("");
    refresh();
  };

  const clone = (script: StrategyScript) => {
    const result = cloneStrategyScriptForSave(script);
    if (!result.ok) {
      setError(describeIssues(result.issues));
      return;
    }
    setExpanded(true);
    setNotice(`Đã tạo “${result.script?.name ?? "bản sao"}”.`);
    setError(undefined);
    refresh();
  };

  const remove = (script: StrategyScript) => {
    if (!deleteSavedStrategyScript(script.id)) return;
    setNotice(`Đã xóa “${script.name}”.`);
    setError(undefined);
    if (previousId === script.id) {
      setEditorMode(undefined);
      setPreviousId(undefined);
      setRaw("");
    }
    refresh();
  };

  return (
    <div className="mt-3 border-t border-[#2b3139] pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="ui-pressable text-[10px] font-medium text-[#b7bdc6] hover:text-[#eaecef]"
        >
          {expanded ? "Ẩn quản lý script" : `Quản lý script · ${savedCount} đã lưu`}
        </button>
        {expanded && (
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => openEditor("CREATE", newScannerScript())} className="ui-pressable rounded-[3px] border border-[#2b3139] px-2 py-1 text-[9px] text-[#b7bdc6] hover:border-[#848e9c]">Tạo mới</button>
            <button type="button" onClick={() => openEditor("IMPORT")} className="ui-pressable rounded-[3px] border border-[#2b3139] px-2 py-1 text-[9px] text-[#b7bdc6] hover:border-[#848e9c]">Nhập JSON</button>
          </div>
        )}
      </div>

      {expanded && (
        <div className="mt-3 space-y-2">
          {entries.map(({ script, source }) => (
            <div key={script.id} className="flex flex-col gap-2 rounded-[3px] border border-[#2b3139] bg-[#111318] px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="truncate text-[10px] font-medium text-[#eaecef]">{script.name}</strong>
                  <span className="rounded-[3px] bg-[#1e2329] px-1.5 py-0.5 text-[8px] uppercase text-[#848e9c]">{source === "BUILT_IN" ? "mẫu" : "đã lưu"}</span>
                </div>
                <p className="mt-0.5 truncate font-mono text-[8px] text-[#5e6673]">{script.id} · {script.conditions.length} điều kiện · {script.mode} · {script.entrySide}</p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-1.5">
                <button type="button" onClick={() => clone(script)} className="ui-pressable rounded-[3px] border border-[#2b3139] px-2 py-1 text-[9px] text-[#b7bdc6]">Nhân bản</button>
                {source === "SAVED" && (
                  <>
                    <button type="button" onClick={() => openEditor("EDIT", script)} className="ui-pressable rounded-[3px] border border-[#2b3139] px-2 py-1 text-[9px] text-[#b7bdc6]">Sửa</button>
                    <button type="button" onClick={() => remove(script)} className="ui-pressable rounded-[3px] border border-[#522931] px-2 py-1 text-[9px] text-[#f6465d]">Xóa</button>
                  </>
                )}
              </div>
            </div>
          ))}

          {editorMode && (
            <div className="rounded-[3px] border border-[#3b4149] bg-[#181a20] p-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <strong className="text-[10px] font-medium text-[#eaecef]">
                    {editorMode === "CREATE" ? "Tạo Strategy Script V1" : editorMode === "EDIT" ? "Sửa Strategy Script V1" : "Nhập Strategy Script V1"}
                  </strong>
                  <p className="mt-1 text-[9px] text-[#5e6673]">JSON được validate bằng chính schema/evaluator đang dùng trong Scanner. Mẫu hệ thống không thể bị ghi đè.</p>
                </div>
                <button type="button" onClick={() => { setEditorMode(undefined); setRaw(""); setError(undefined); }} className="ui-pressable text-[10px] text-[#848e9c]">Đóng</button>
              </div>
              <textarea
                aria-label="Nội dung Strategy Script JSON"
                value={raw}
                onChange={(event) => { setRaw(event.target.value); setError(undefined); }}
                placeholder={editorMode === "IMPORT" ? "Dán một object Strategy Script V1 vào đây…" : undefined}
                spellCheck={false}
                className="mt-3 min-h-64 w-full resize-y rounded-[3px] border border-[#2b3139] bg-[#0b0e11] p-3 font-mono text-[10px] leading-5 text-[#d1d4dc] outline-none focus:border-[#fcd535]"
              />
              {error && <p role="alert" className="mt-2 text-[9px] text-[#f6465d]">{error}</p>}
              <div className="mt-3 flex items-center justify-between gap-3">
                <p className="text-[8px] text-[#5e6673]">Các fact Scanner hiện có: score, type, price, distancePercent, touches, confirmedReactions, timeframe, symbol.</p>
                <button type="button" onClick={saveEditor} className="ui-pressable shrink-0 rounded-[3px] bg-[#fcd535] px-3 py-1.5 text-[10px] font-medium text-[#181a20]">{editorMode === "IMPORT" ? "Nhập" : "Lưu"}</button>
              </div>
            </div>
          )}

          {notice && !error && <p role="status" className="text-[9px] text-[#0ecb81]">{notice}</p>}
        </div>
      )}
    </div>
  );
}
