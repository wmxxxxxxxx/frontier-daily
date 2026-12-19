"use client";

import React, { useEffect, useRef, useState } from "react";
import { ChevronDown, Check } from "lucide-react";

interface ModelComboboxProps {
  value: string;
  onChange: (next: string) => void;
  options: string[];
  placeholder?: string;
  ariaLabel?: string;
}

export function ModelCombobox({
  value,
  onChange,
  options,
  placeholder = "选择或输入模型 ID...",
  ariaLabel = "选择模型",
}: ModelComboboxProps) {
  const [open, setOpen] = useState(false);
  const [filterMode, setFilterMode] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
        setFilterMode(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        setFilterMode(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const uniqueOptions = Array.from(new Set(options.filter(Boolean)));
  const q = value.trim().toLowerCase();
  const visibleOptions =
    filterMode && q
      ? uniqueOptions.filter((m) => m.toLowerCase().includes(q))
      : uniqueOptions;

  const toggleAll = () => {
    if (open && !filterMode) {
      setOpen(false);
    } else {
      // Clicking the chevron ALWAYS shows ALL supported models without filtering by current value
      setFilterMode(false);
      setOpen(true);
      inputRef.current?.focus();
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          type="text"
          value={value}
          aria-label={ariaLabel}
          placeholder={placeholder}
          onChange={(e) => {
            onChange(e.target.value);
            setFilterMode(true);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setFilterMode(false);
              setOpen(true);
            } else if (e.key === "Enter" && open) {
              setOpen(false);
              setFilterMode(false);
            }
          }}
          className="w-full rounded-md border border-border bg-surface py-2 pl-3 pr-9 font-mono text-xs text-ink outline-none transition focus:border-accent"
        />
        <button
          type="button"
          onClick={toggleAll}
          aria-label="展开所有支持的模型"
          title="展开所有支持的模型"
          className="absolute right-1 flex h-7 w-7 items-center justify-center rounded text-ink-subtle transition hover:bg-surface-subtle hover:text-ink"
        >
          <ChevronDown
            className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`}
          />
        </button>
      </div>

      {open && (
        <div className="absolute left-0 right-0 z-30 mt-1 max-h-60 overflow-y-auto rounded-lg border border-border bg-surface py-1 shadow-xl">
          {visibleOptions.length === 0 ? (
            <div className="px-3 py-2 text-xs text-ink-subtle">
              {uniqueOptions.length === 0
                ? "暂无预设模型，可点击「拉取远程模型列表」或直接输入模型 ID"
                : `未匹配到预设，将直接使用自定义模型「${value}」`}
            </div>
          ) : (
            visibleOptions.map((modelId) => {
              const selected = modelId === value;
              return (
                <button
                  key={modelId}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onChange(modelId);
                    setOpen(false);
                    setFilterMode(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left font-mono text-xs transition ${
                    selected
                      ? "bg-accent-soft font-medium text-accent"
                      : "text-ink hover:bg-surface-subtle"
                  }`}
                >
                  <span className="truncate">{modelId}</span>
                  {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                </button>
              );
            })
          )}
          {filterMode && q && visibleOptions.length > 0 && visibleOptions.length < uniqueOptions.length && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                setFilterMode(false);
              }}
              className="w-full border-t border-border px-3 py-1.5 text-left text-[11px] text-accent hover:bg-surface-subtle"
            >
              显示全部 {uniqueOptions.length} 个模型
            </button>
          )}
        </div>
      )}
    </div>
  );
}
