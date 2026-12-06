import { useCallback, useEffect, useState } from "react";

export type ServiceWorkerStatus =
  | "registering"
  | "ready"
  | "unsupported"
  | "error";

export function useOfflineStatus() {
  const [browserOnline, setBrowserOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const [swStatus, setSwStatus] = useState<ServiceWorkerStatus>(() =>
    typeof navigator !== "undefined" && "serviceWorker" in navigator
      ? "registering"
      : "unsupported"
  );

  useEffect(() => {
    if (typeof window === "undefined") return;

    const onOnline = () => setBrowserOnline(true);
    const onOffline = () => setBrowserOnline(false);

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js")
        .then((reg) => {
          if (reg.active || reg.installing || reg.waiting) {
            setSwStatus("ready");
          }
          return navigator.serviceWorker.ready;
        })
        .then(() => setSwStatus("ready"))
        .catch(() => setSwStatus("error"));
    }

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const toggleSimulatedOffline = useCallback(() => {
    setSimulatedOffline((prev) => !prev);
  }, []);

  return {
    browserOnline,
    simulatedOffline,
    isOnline: browserOnline && !simulatedOffline,
    swStatus,
    toggleSimulatedOffline,
  };
}
