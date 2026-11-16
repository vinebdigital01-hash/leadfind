import React, { useEffect, useRef, useState } from 'react';
import { MapPin, X, Loader2 } from 'lucide-react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions';
import { isQuotaError } from '../utils/leadAudit';

export interface SelectedLocation {
  label: string;
  lat: number;
  lng: number;
  viewport?: google.maps.LatLngBoundsLiteral;
}

interface LocationAutocompleteProps {
  value: string;
  onChangeText: (text: string) => void;
  onSelectLocation: (loc: SelectedLocation) => void;
  onClearLocation: () => void;
  placeholder?: string;
}

export const LocationAutocomplete: React.FC<LocationAutocompleteProps> = ({
  value,
  onChangeText,
  onSelectLocation,
  onClearLocation,
  placeholder = 'City, neighborhood, or area (e.g. Austin, TX)',
}) => {
  const placesLib = useMapsLibrary('places');
  const [isOpen, setIsOpen] = useState(false);
  const [isFetchingDetails, setIsFetchingDetails] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const { suggestions, isLoading, resetSession } = useAutocompleteSuggestions(
    isOpen ? value : '',
    {}
  );

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelect = async (
    suggestion: google.maps.places.AutocompleteSuggestion
  ) => {
    if (!suggestion.placePrediction) return;
    setIsFetchingDetails(true);
    try {
      const placePrediction = suggestion.placePrediction as any;
      const placeId = placePrediction.placeId || placePrediction.place_id;
      let label = placePrediction.text?.text || value;
      let lat: number | null = null;
      let lng: number | null = null;
      let viewport: google.maps.LatLngBoundsLiteral | undefined = undefined;

      // 1. Try client-side SDK if available
      if (placesLib && typeof placePrediction.toPlace === 'function') {
        try {
          const place = placePrediction.toPlace();
          await place.fetchFields({
            fields: ['displayName', 'formattedAddress', 'location', 'viewport'],
          });
          if (place.formattedAddress) label = place.formattedAddress;
          else if (place.displayName) label = place.displayName;
          if (place.location) {
            lat = place.location.lat();
            lng = place.location.lng();
            viewport = place.viewport?.toJSON();
          }
        } catch {
          // Fall through to backend proxy
        }
      }

      // 1b. Handle synthetic osm: placeId immediately without extra roundtrip
      if (lat === null && typeof placeId === 'string' && placeId.startsWith('osm:')) {
        const rest = placeId.slice(4);
        const firstColon = rest.indexOf(':');
        const coordsPart = firstColon >= 0 ? rest.slice(0, firstColon) : rest;
        const parsedLabel = firstColon >= 0 ? rest.slice(firstColon + 1) : '';
        const [latStr, lngStr] = coordsPart.split(',');
        const parsedLat = Number(latStr);
        const parsedLng = Number(lngStr);
        if (Number.isFinite(parsedLat) && Number.isFinite(parsedLng)) {
          lat = parsedLat;
          lng = parsedLng;
          if (parsedLabel) label = parsedLabel;
          const delta = 0.09;
          viewport = {
            south: parsedLat - delta,
            west: parsedLng - delta,
            north: parsedLat + delta,
            east: parsedLng + delta,
          };
        }
      }

      // 2. High-reliability fallback: Backend details proxy
      if (lat === null && placeId) {
        try {
          const resp = await fetch(`/api/places/details?placeId=${encodeURIComponent(placeId)}`);
          if (resp.ok) {
            const data = await resp.json();
            if (data.formattedAddress) label = data.formattedAddress;
            else if (data.displayName?.text) label = data.displayName.text;
            if (data.location?.latitude != null && data.location?.longitude != null) {
              lat = data.location.latitude;
              lng = data.location.longitude;
            }
            if (data.viewport?.low && data.viewport?.high) {
              viewport = {
                south: data.viewport.low.latitude,
                west: data.viewport.low.longitude,
                north: data.viewport.high.latitude,
                east: data.viewport.high.longitude,
              };
            }
          }
        } catch {
          // Ignore
        }
      }

      if (lat !== null && lng !== null) {
        onChangeText(label);
        onSelectLocation({
          label,
          lat,
          lng,
          viewport,
        });
      } else {
        onChangeText(label);
      }
      setIsOpen(false);
      resetSession();
    } catch (err) {
      if (isQuotaError(err)) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
    } finally {
      setIsFetchingDetails(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      if (suggestions.length > 0) {
        e.preventDefault();
        void handleSelect(suggestions[0]);
      }
    }
  };

  return (
    <div ref={containerRef} className="relative flex-1 min-w-[210px]">
      <div className="relative flex items-center">
        <MapPin
          className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none"
          aria-hidden="true"
        />
        <input
          type="text"
          value={value}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            onChangeText(e.target.value);
            setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-label="Filter by location"
          className="w-full h-10 pl-9 pr-8 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-colors"
        />
        {isFetchingDetails ? (
          <Loader2 className="w-3.5 h-3.5 text-blue-600 animate-spin absolute right-2.5 pointer-events-none" />
        ) : value ? (
          <button
            type="button"
            onClick={() => {
              onChangeText('');
              onClearLocation();
              resetSession();
              setIsOpen(false);
            }}
            aria-label="Clear location"
            className="absolute right-2 p-1 text-slate-400 hover:text-slate-700 rounded transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : null}
      </div>

      {isOpen && (suggestions.length > 0 || isLoading || isFetchingDetails) && (
        <div className="absolute z-40 left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden">
          {(isLoading || isFetchingDetails) && suggestions.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-slate-500 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
              Searching locations...
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
              {suggestions.map((suggestion, index) => {
                const text =
                  (suggestion.placePrediction as any)?.text?.text ??
                  (suggestion.placePrediction as any)?.description ??
                  '';
                return (
                  <li key={`${text}-${index}`}>
                    <button
                      type="button"
                      onClick={() => void handleSelect(suggestion)}
                      className="w-full text-left px-3 py-2.5 text-sm text-slate-700 hover:bg-blue-50/80 hover:text-blue-900 flex items-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{text}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
