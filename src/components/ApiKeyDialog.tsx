import { useEffect, useId, useRef, useState } from "react";
import { Check, Eye, EyeOff, KeyRound, Loader2, ShieldCheck, X } from "lucide-react";
import { DEFAULT_SIDEKICK_MODEL, sidekickModelOption, type SidekickModelId } from "@/sidekick/model-catalog";
import {
  isSidekickConnectionResponse,
  postSidekickApi,
  SidekickApiError,
  SIDEKICK_CONNECTION_PATH,
} from "@/sidekick/api-client";
import { deleteSidekickCredential, saveSidekickCredential } from "@/backend/sidekickCredentialRepository";
import { isValidProviderKey, normalizeProviderKey } from "@/sidekick/provider-key-storage";

interface ApiKeyDialogProps {
  open: boolean;
  sessionKey: string;
  model?: SidekickModelId;
  onClose: () => void;
  onConnected: (key: string) => void;
  onCleared: () => void;
}

export default function ApiKeyDialog({ open, sessionKey, model = DEFAULT_SIDEKICK_MODEL, onClose, onConnected, onCleared }: ApiKeyDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const errorId = useId();
  const connectionResultId = useId();
  const dialogRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const [draftKey, setDraftKey] = useState(sessionKey);
  const [showKey, setShowKey] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [connectionResult, setConnectionResult] = useState<string | null>(null);
  const checkControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    checkControllerRef.current?.abort();
    checkControllerRef.current = null;
    setDraftKey(sessionKey);
    setError(null);
    setConnectionResult(null);
    setChecking(false);
    setShowKey(false);
  }, [open, sessionKey]);

  useEffect(() => {
    if (!open) return;
    checkControllerRef.current?.abort();
    checkControllerRef.current = null;
    setError(null);
    setConnectionResult(null);
    setChecking(false);
  }, [model, open]);

  useEffect(() => {
    if (!open) return;
    const activeElement = document.activeElement;
    restoreFocusRef.current = activeElement instanceof HTMLElement ? activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      ));
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      checkControllerRef.current?.abort();
      checkControllerRef.current = null;
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      const restoreTarget = restoreFocusRef.current;
      restoreFocusRef.current = null;
      if (restoreTarget?.isConnected) restoreTarget.focus();
    };
  }, [open]);

  if (!open) return null;

  const handleSave = () => {
    if (checking) return;
    if (!isValidProviderKey(draftKey)) {
      setError("Key chưa đúng định dạng. Hãy kiểm tra key bắt đầu bằng sk-.");
      window.requestAnimationFrame(() => inputRef.current?.focus());
      return;
    }

    try {
      const normalized = normalizeProviderKey(draftKey);
      onConnected(normalized);
      void saveSidekickCredential(normalized).then((result) => {
        if (result === "SAVED") setConnectionResult("Key đã được mã hóa trong Supabase. Lần sau bạn không cần nhập lại.");
        else if (result === "BACKEND_NOT_READY") setConnectionResult("Key đang dùng được trong tab này. Cần chạy migration Vault để tự nối lại sau khi tải trang.");
        else setConnectionResult("Key đang dùng được trong tab này. Hãy bật Anonymous Auth hoặc đăng nhập để lưu lâu dài.");
      }).catch(() => undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể dùng API key này.");
    }
  };

  const handleConnectionTest = async () => {
    if (!isValidProviderKey(draftKey)) {
      setError("Key chưa đúng định dạng. Hãy kiểm tra key bắt đầu bằng sk-.");
      window.requestAnimationFrame(() => inputRef.current?.focus());
      return;
    }
    const key = normalizeProviderKey(draftKey);
    checkControllerRef.current?.abort();
    const controller = new AbortController();
    checkControllerRef.current = controller;
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 20_000);
    setChecking(true);
    setError(null);
    setConnectionResult(null);
    try {
      const result = await postSidekickApi(SIDEKICK_CONNECTION_PATH, { model }, key, controller.signal);
      if (checkControllerRef.current !== controller) return;
      if (controller.signal.aborted) {
        if (timedOut) setError("VietAPI chưa gửi phản hồi trong 20 giây. Key vẫn chưa được xác minh.");
        return;
      }
      if (!isSidekickConnectionResponse(result, model)) throw new Error("Invalid Sidekick connection response");
      setConnectionResult(result.selectedModelAvailable === false && result.validatedModel
        ? `Key VietAPI hợp lệ qua ${sidekickModelOption(result.validatedModel).label}, nhưng ${sidekickModelOption(model).label} chưa được cấp quyền hoặc quota. Hãy chọn model khác.`
        : `VietAPI phản hồi tốt với ${sidekickModelOption(model).label}.`);
    } catch (cause) {
      if (checkControllerRef.current !== controller) return;
      if (controller.signal.aborted && !timedOut) return;
      if (timedOut) setError("VietAPI chưa gửi phản hồi trong 20 giây. Key vẫn chưa được xác minh.");
      else if (cause instanceof SidekickApiError && cause.code === "INVALID_PROVIDER_KEY") setError("VietAPI từ chối key này. Hãy kiểm tra hoặc tạo key mới.");
      else if (cause instanceof SidekickApiError && cause.code === "SIDEKICK_RATE_LIMITED") setError("VietAPI đang giới hạn lượt gọi hoặc tài khoản đã hết quota.");
      else if (cause instanceof SidekickApiError && cause.code === "SIDEKICK_MODEL_UNAVAILABLE") setError(`Key đã tới được VietAPI nhưng tuyến ${sidekickModelOption(model).label} đang lỗi. Hãy thử model khác.`);
      else setError("Chưa kết nối được VietAPI. Hãy kiểm tra mạng, model và thử lại.");
    } finally {
      window.clearTimeout(timeout);
      if (checkControllerRef.current === controller) {
        checkControllerRef.current = null;
        setChecking(false);
      }
    }
  };

  const handleClear = () => {
    checkControllerRef.current?.abort();
    checkControllerRef.current = null;
    setDraftKey("");
    void deleteSidekickCredential().catch(() => undefined);
    setError(null);
    setConnectionResult(null);
    setChecking(false);
    onCleared();
    window.requestAnimationFrame(() => inputRef.current?.focus());
  };

  return (
    <div
      className="ui-dialog-backdrop fixed inset-0 z-[100] flex items-end justify-center bg-black/75 p-0 sm:items-center sm:p-4"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        aria-busy={checking}
        className="ui-dialog-surface max-h-[100dvh] w-full overflow-y-auto rounded-t-xl border border-[#2b3139] bg-[#1e2329] p-5 shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:max-w-md sm:rounded-[6px] sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-10 w-10 flex-none items-center justify-center rounded-[4px] bg-[#3d3215] text-[#fcd535]">
              <KeyRound className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 id={titleId} className="text-base font-semibold text-[#eaecef]">Kết nối Sidekick</h2>
              <p id={descriptionId} className="mt-1 text-sm leading-5 text-[#848e9c]">
                Chỉ nhập VietAPI key khi máy chủ chưa được cấu hình sẵn.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ API key"
            className="ui-pressable flex h-9 w-9 flex-none items-center justify-center text-[#848e9c] hover:bg-[#2b3139] hover:text-[#eaecef] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#fcd535]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form
          noValidate
            onSubmit={(event) => {
              event.preventDefault();
              handleSave();
          }}
        >
          <label htmlFor="sidekick-provider-key" className="mt-5 block text-xs font-medium text-[#b7bdc6]">
            VietAPI key
          </label>
          <div className="relative mt-2">
            <input
              ref={inputRef}
              id="sidekick-provider-key"
              type={showKey ? "text" : "password"}
              value={draftKey}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? errorId : connectionResult ? connectionResultId : undefined}
              onChange={(event) => {
                checkControllerRef.current?.abort();
                checkControllerRef.current = null;
                setDraftKey(event.target.value);
                setError(null);
                setConnectionResult(null);
                setChecking(false);
              }}
              placeholder="sk-..."
              autoComplete="off"
              spellCheck={false}
              className="h-12 w-full rounded-[3px] border border-[#474d57] bg-[#0b0e11] px-3 pr-12 text-sm text-[#eaecef] outline-none placeholder:text-[#5e6673] focus:border-[#fcd535]"
            />
            <button
              type="button"
              onClick={() => setShowKey((visible) => !visible)}
              aria-label={showKey ? "Ẩn API key" : "Hiện API key"}
              aria-pressed={showKey}
              className="ui-pressable absolute inset-y-0 right-0 flex w-12 items-center justify-center text-[#5e6673] hover:text-[#eaecef]"
            >
              {showKey ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
            </button>
          </div>

          {error && <p id={errorId} role="alert" className="mt-2 text-xs text-[#f6465d]">{error}</p>}
          {connectionResult && (
            <p id={connectionResultId} role="status" className="mt-2 flex items-center gap-1.5 text-xs text-[#0ecb81]">
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              {connectionResult}
            </p>
          )}

        <div className="mt-4 flex items-start gap-2 rounded-[4px] bg-[#163b32]/60 p-3 text-xs leading-5 text-[#b7bdc6]">
          <ShieldCheck className="mt-0.5 h-4 w-4 flex-none text-[#0ecb81]" aria-hidden="true" />
          <p>Khi đã đăng nhập, key được mã hóa trong Supabase Vault và không lưu vào trình duyệt. Nếu chưa đăng nhập, key chỉ dùng trong tab hiện tại.</p>
        </div>

        <button
          type="button"
          onClick={() => void handleConnectionTest()}
          disabled={checking}
          aria-busy={checking}
          className="ui-pressable mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-[3px] border border-[#474d57] bg-[#181a20] px-4 text-xs font-medium text-[#b7bdc6] hover:border-[#fcd535]/60 hover:text-[#fcd535] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#fcd535] disabled:cursor-wait disabled:opacity-60"
        >
          {checking ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ShieldCheck className="h-4 w-4" aria-hidden="true" />}
          {checking ? "Đang gọi thử VietAPI…" : `Kiểm tra kết nối · ${sidekickModelOption(model).label}`}
        </button>

        <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          {sessionKey ? (
            <button
              type="button"
              onClick={handleClear}
              className="ui-pressable h-11 rounded-[3px] px-4 text-sm font-medium text-[#f6465d] hover:bg-[#3b2027] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6465d]"
            >
              Xóa key
            </button>
          ) : <span />}
          <button
            type="submit"
            disabled={checking}
            className="ui-pressable inline-flex h-11 items-center justify-center gap-2 rounded-[3px] bg-[#fcd535] px-5 text-sm font-semibold text-[#181a20] shadow-[0_8px_24px_rgba(252,213,53,0.12)] hover:bg-[#ffe477] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#fcd535] focus-visible:ring-offset-2 focus-visible:ring-offset-[#1e2329]"
          >
            <Check className="h-4 w-4" aria-hidden="true" />
            Dùng cho phiên này
          </button>
        </div>
        </form>
      </section>
    </div>
  );
}
