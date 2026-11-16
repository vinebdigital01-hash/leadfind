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

      // 2. High-reliability fallback: Backend Places API proxy (powered by GOOGLE_PLACES_API_KEY)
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
