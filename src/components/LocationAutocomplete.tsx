import React, { useEffect, useRef, useState } from 'react';
import { MapPin, X } from 'lucide-react';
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
    {
      includedPrimaryTypes: ['(regions)'],
    }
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
    if (!placesLib || !suggestion.placePrediction) return;
    setIsFetchingDetails(true);
    try {
      const place = suggestion.placePrediction.toPlace();
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location', 'viewport'],
      });

      const label =
        place.formattedAddress ||
        place.displayName ||
        suggestion.placePrediction.text.text;

      if (place.location) {
        const viewportJson = place.viewport?.toJSON();
        onChangeText(label);
        onSelectLocation({
          label,
          lat: place.location.lat(),
          lng: place.location.lng(),
          viewport: viewportJson,
        });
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
          placeholder={placeholder}
          aria-label="Filter by location"
          className="w-full h-10 pl-9 pr-8 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-colors"
        />
        {value && (
          <button
            type="button"
            onClick={() => {
              onChangeText('');
              onClearLocation();
              resetSession();
              setIsOpen(false);
            }}
            aria-label="Clear location"
            className="absolute right-2 p-1 text-slate-400 hover:text-slate-700 rounded transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {isOpen && (suggestions.length > 0 || isLoading || isFetchingDetails) && (
        <div className="absolute z-40 left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden">
          {(isLoading || isFetchingDetails) && suggestions.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-slate-500">
              Searching locations...
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
              {suggestions.map((suggestion, index) => {
                const text = suggestion.placePrediction?.text.text ?? '';
                return (
                  <li key={`${text}-${index}`}>
                    <button
                      type="button"
                      onClick={() => void handleSelect(suggestion)}
                      className="w-full text-left px-3 py-2.5 text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors"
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
