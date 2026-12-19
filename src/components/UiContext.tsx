"use client";

import React, { createContext, useContext, useState, useCallback, useEffect } from "react";

export interface AnalysisRequest {
  targetType: "paper" | "repo" | "community";
  targetId: string;
  title: string;
  subtitle?: string;
  externalUrl?: string;
  externalLabel?: string;
  secondaryUrl?: string;
  secondaryLabel?: string;
  mode?: "abstract" | "fulltext" | "repo_deep" | "discussion";
}

interface UiContextValue {
  analysisRequest: AnalysisRequest | null;
  openAnalysis: (req: AnalysisRequest) => void;
  closeAnalysis: () => void;
  settingsOpen: boolean;
  openSettings: () => void;
  closeSettings: () => void;
  llmConfigured: boolean;
  setLlmConfigured: (val: boolean) => void;
  refreshTick: number;
  triggerRefresh: () => void;
  darkMode: boolean;
  toggleDarkMode: () => void;
}

const UiContext = createContext<UiContextValue | null>(null);

export function UiProvider({ children }: { children: React.ReactNode }) {
  const [analysisRequest, setAnalysisRequest] = useState<AnalysisRequest | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [llmConfigured, setLlmConfigured] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("frontier-theme");
      const prefersDark =
        saved === "dark" ||
        (!saved && window.matchMedia("(prefers-color-scheme: dark)").matches);
      setDarkMode(prefersDark);
      document.documentElement.classList.toggle("dark", prefersDark);
    } catch {}

    fetch("/api/settings")
      .then((r) => r.json())
      .then((d) => {
        if (typeof d?.settings?.apiKeySet === "boolean") {
          setLlmConfigured(d.settings.apiKeySet);
        }
      })
      .catch(() => {});
  }, []);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle("dark", next);
      try {
        localStorage.setItem("frontier-theme", next ? "dark" : "light");
      } catch {}
      return next;
    });
  }, []);

  const openAnalysis = useCallback((req: AnalysisRequest) => {
    setAnalysisRequest(req);
  }, []);

  const closeAnalysis = useCallback(() => {
    setAnalysisRequest(null);
  }, []);

  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const triggerRefresh = useCallback(() => setRefreshTick((n) => n + 1), []);

  return (
    <UiContext.Provider
      value={{
        analysisRequest,
        openAnalysis,
        closeAnalysis,
        settingsOpen,
        openSettings,
        closeSettings,
        llmConfigured,
        setLlmConfigured,
        refreshTick,
        triggerRefresh,
        darkMode,
        toggleDarkMode,
      }}
    >
      {children}
    </UiContext.Provider>
  );
}

export function useUi() {
  const ctx = useContext(UiContext);
  if (!ctx) throw new Error("useUi must be used within UiProvider");
  return ctx;
}
