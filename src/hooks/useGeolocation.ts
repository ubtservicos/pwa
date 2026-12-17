import { useState, useEffect, useCallback, useRef } from "react";
import { reverseGeocode } from "@/lib/geoService";

export interface UseGeolocationOptions {
  watch?: boolean;
  skipReverseGeocode?: boolean;
}

interface GeolocationState {
  coords: { lat: number; lng: number } | null;
  accuracy: number | null;
  timestamp: number | null;
  address: string;
  loading: boolean;
  error: string | null;
}

export const useGeolocation = (
  watchOrOptions: boolean | UseGeolocationOptions = false,
  extraOptions?: Omit<UseGeolocationOptions, "watch">,
) => {
  const watch =
    typeof watchOrOptions === "boolean"
      ? watchOrOptions
      : Boolean(watchOrOptions?.watch);
  const skipReverseGeocode =
    typeof watchOrOptions === "boolean"
      ? Boolean(extraOptions?.skipReverseGeocode)
      : Boolean(watchOrOptions?.skipReverseGeocode ?? extraOptions?.skipReverseGeocode);

  const [state, setState] = useState<GeolocationState>({
    coords: null,
    accuracy: null,
    timestamp: null,
    address: "",
    loading: true,
    error: null,
  });

  const watchIdRef = useRef<number | null>(null);
  const lastCoordKeyRef = useRef<string>("");

  const getPosition = useCallback(async () => {
    if (!navigator.geolocation) {
      setState((prev) => ({
        ...prev,
        loading: false,
        error: "Geolocalização não suportada pelo navegador.",
      }));
      return;
    }

    setState((prev) => ({ ...prev, loading: true, error: null }));

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const accuracy = Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null;
        const timestamp = Number.isFinite(pos.timestamp) && pos.timestamp > 0 ? pos.timestamp : Date.now();

        if (skipReverseGeocode) {
          setState((prev) => ({
            ...prev,
            coords: { lat, lng },
            accuracy,
            timestamp,
            loading: false,
            error: null,
          }));
          return;
        }

        try {
          const resolvedAddress = await reverseGeocode(lat, lng);
          setState({
            coords: { lat, lng },
            accuracy,
            timestamp,
            address: resolvedAddress,
            loading: false,
            error: null,
          });
        } catch {
          setState({
            coords: { lat, lng },
            accuracy,
            timestamp,
            address: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
            loading: false,
            error: null,
          });
        }
      },
      () => {
        setState((prev) => ({
          ...prev,
          loading: false,
          error: "Não foi possível obter sua localização. Ative o GPS.",
        }));
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  }, [skipReverseGeocode]);

  useEffect(() => {
    getPosition();

    if (watch && navigator.geolocation) {
      watchIdRef.current = navigator.geolocation.watchPosition(
        async (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          const accuracy = Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null;
          const timestamp = Number.isFinite(pos.timestamp) && pos.timestamp > 0 ? pos.timestamp : Date.now();

          if (skipReverseGeocode) {
            setState((prev) => ({
              ...prev,
              coords: { lat, lng },
              accuracy,
              timestamp,
              loading: false,
              error: null,
            }));
            return;
          }

          const coordKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
          if (lastCoordKeyRef.current === coordKey) {
            setState((prev) => ({
              ...prev,
              coords: { lat, lng },
              accuracy,
              timestamp,
              loading: false,
            }));
            return;
          }
          lastCoordKeyRef.current = coordKey;
          try {
            const resolvedAddress = await reverseGeocode(lat, lng);
            setState((prev) => ({
              ...prev,
              coords: { lat, lng },
              accuracy,
              timestamp,
              address: resolvedAddress,
              loading: false,
            }));
          } catch {
            setState((prev) => ({
              ...prev,
              coords: { lat, lng },
              accuracy,
              timestamp,
              loading: false,
            }));
          }
        },
        (err) => {
          console.warn("Watch position error:", err);
        },
        { enableHighAccuracy: true, maximumAge: 5000 }
      );
    }

    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, [watch, skipReverseGeocode, getPosition]);

  return { ...state, refresh: getPosition };
};
