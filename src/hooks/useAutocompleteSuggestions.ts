import { useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';

export interface UseAutocompleteSuggestionsReturn {
  suggestions: google.maps.places.AutocompleteSuggestion[];
  isLoading: boolean;
  resetSession: () => void;
}

export function useAutocompleteSuggestions(
  inputString: string,
  requestOptions: Partial<google.maps.places.AutocompleteRequest> = {}
): UseAutocompleteSuggestionsReturn {
  const placesLib = useMapsLibrary('places');
  const sessionTokenRef =
    useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const [suggestions, setSuggestions] = useState<
    google.maps.places.AutocompleteSuggestion[]
  >([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    const trimmed = inputString.trim();
    if (!trimmed || trimmed.length < 2) {
      setSuggestions([]);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    setIsLoading(true);

    const timer = setTimeout(async () => {
      // 1. Try client-side Google Maps SDK if places library is available
      if (placesLib?.AutocompleteSuggestion) {
        try {
          if (!sessionTokenRef.current && placesLib.AutocompleteSessionToken) {
            sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
          }

          const request: google.maps.places.AutocompleteRequest = {
            ...requestOptions,
            input: trimmed,
            sessionToken: sessionTokenRef.current ?? undefined,
          };

          const res = await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions(request);
          if (!cancelled && res.suggestions && res.suggestions.length > 0) {
            setSuggestions(res.suggestions);
            setIsLoading(false);
            return;
          }
        } catch {
          // Fall through to backend proxy
        }
      }

      // 2. High-reliability fallback: Backend Places API proxy (powered by GOOGLE_PLACES_API_KEY + OSM fallback)
      try {
        const resp = await fetch(`/api/places/autocomplete?input=${encodeURIComponent(trimmed)}`);
        if (resp.ok) {
          const data = await resp.json();
          if (!cancelled && Array.isArray(data.suggestions) && data.suggestions.length > 0) {
            setSuggestions(data.suggestions as google.maps.places.AutocompleteSuggestion[]);
            setIsLoading(false);
            return;
          }
        }
      } catch {
        // Fall through to public Photon geocoding fallback
      }

      // 3. Direct Photon OSM fallback so city suggestions still work even if backend proxy is unreachable
      try {
        const photonResp = await fetch(
          `https://photon.komoot.io/api/?q=${encodeURIComponent(trimmed)}&limit=6`
        );
        if (photonResp.ok) {
          const photonData = (await photonResp.json()) as {
            features?: {
              geometry?: { coordinates?: [number, number] };
              properties?: {
                name?: string;
                city?: string;
                state?: string;
                country?: string;
              };
            }[];
          };
          const mapped = (photonData.features ?? [])
            .map((f) => {
              const coords = f.geometry?.coordinates;
              const props = f.properties;
              if (!coords || coords.length < 2 || !props?.name) return null;
              const parts = Array.from(
                new Set(
                  [props.name, props.city, props.state, props.country].filter(
                    (p): p is string => Boolean(p && p.trim())
                  )
                )
              );
              const label = parts.join(', ');
              const [lng, lat] = coords;
              return {
                placePrediction: {
                  placeId: `osm:${lat.toFixed(6)},${lng.toFixed(6)}:${label}`,
                  text: { text: label },
                },
              } as unknown as google.maps.places.AutocompleteSuggestion;
            })
            .filter((x): x is google.maps.places.AutocompleteSuggestion => x !== null);
          if (!cancelled && mapped.length > 0) {
            setSuggestions(mapped);
            setIsLoading(false);
            return;
          }
        }
      } catch {
        // Ignored
      }

      if (!cancelled) {
        setSuggestions([]);
        setIsLoading(false);
      }
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [placesLib, inputString]);

  return {
    suggestions,
    isLoading,
    resetSession: () => {
      sessionTokenRef.current = null;
      setSuggestions([]);
    },
  };
}
