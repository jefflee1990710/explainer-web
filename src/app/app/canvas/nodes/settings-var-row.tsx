"use client";

// Setting values use previews so long variables never capture canvas scrolling.
import { X } from "lucide-react";
import { DIALOG_FIELD } from "@/app/app/canvas/scro-dialog-shell";
import { CanvasTextDialogField } from "@/app/app/canvas/nodes/canvas-text-dialog-field";

const ROW_FIELD = `${DIALOG_FIELD} min-w-0 max-w-full`;

export function SettingsVarRow({ isZh, name, value, invalid, onName, onValue, onRemove }: {
  isZh: boolean;
  name: string;
  value: string;
  invalid: boolean;
  onName: (key: string) => void;
  onValue: (value: string) => void;
  onRemove: () => void;
}) {
  return (
    <div className="grid w-full min-w-0 grid-cols-[6.75rem_minmax(0,1fr)_1.75rem] items-start gap-1">
      <div aria-invalid={invalid} title={invalid ? (isZh ? "只可用英文字母、數字同底線，且不可重複" : "Letters, digits, and _ only; no duplicates") : undefined}>
        <CanvasTextDialogField
          isZh={isZh}
          value={name}
          multiline={false}
          onValue={(key) => onName(key.trim())}
          placeholder="key"
          ariaLabel={isZh ? "變數名稱" : "Variable name"}
          dialogLabel={isZh ? "變數名稱" : "Variable name"}
          className={`${ROW_FIELD} font-mono ${invalid ? "!border-rose-400/70" : ""}`}
        />
      </div>
      <CanvasTextDialogField
        isZh={isZh}
        value={value}
        rows={3}
        onValue={onValue}
        placeholder={isZh ? "值" : "value"}
        ariaLabel={isZh ? "變數值" : "Variable value"}
        dialogLabel={isZh ? "變數值" : "Variable value"}
        className={ROW_FIELD}
      />
      <button type="button" onClick={onRemove} title={isZh ? "刪除" : "Remove"} aria-label={isZh ? "刪除" : "Remove"}
        className="nodrag mt-1 grid h-7 w-7 cursor-pointer place-items-center rounded-md text-white/40 transition hover:bg-white/8 hover:text-rose-400">
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}
