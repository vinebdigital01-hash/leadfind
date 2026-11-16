import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  MapCameraChangedEvent,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { type Marker, MarkerClusterer } from '@googlemaps/markerclusterer';
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  CircleDot,
  ExternalLink,
  Globe,
  Layers,
  Lock,
  MessageCircle,
  Phone,
  RefreshCw,
  Send,
} from 'lucide-react';
import { BusinessLead, LeadNotesState, LeadStatus } from '../types/lead';
import { calculateLeadScore } from '../utils/leadAudit';

interface LeadMapPanelProps {
  leads: BusinessLead[];
  notesMap?: Record<string, LeadNotesState>;
  selectedLeadId: string | null;
  onSelectLead: (lead: BusinessLead) => void;
  onClearSelection?: () => void;
  onOpenDrawer: (lead: BusinessLead) => void;
  center: google.maps.LatLngLiteral;
  zoom: number;
  fitBoundsTrigger: number;
  onScanBounds: (bounds: google.maps.LatLngBoundsLiteral) => void;
  isScanning: boolean;
  hasUnlimitedPlan?: boolean;
  canShowDiscoveryFeatures?: boolean;
}

const STATUS_META: Record<
  LeadStatus,
  { label: string; badgeClass: string }
> = {
  new: { label: 'New', badgeClass: 'text-slate-600' },
  shortlisted: { label: 'Shortlisted', badgeClass: 'text-blue-700 font-medium' },
  pitched: { label: 'Pitched', badgeClass: 'text-indigo-700 font-medium' },
  replied: { label: 'Replied', badgeClass: 'text-amber-700 font-medium' },
  booked: { label: 'Converted', badgeClass: 'text-emerald-700 font-semibold' },
};

const renderStatusGlyph = (status: LeadStatus) => {
  switch (status) {
    case 'shortlisted':
      return <Bookmark className="w-3 h-3 text-white fill-white" aria-hidden="true" />;
    case 'pitched':
      return <Send className="w-3 h-3 text-white" aria-hidden="true" />;
    case 'replied':
      return <MessageCircle className="w-3 h-3 text-white" aria-hidden="true" />;
    case 'booked':
      return <Check className="w-3.5 h-3.5 text-white stroke-[2.75]" aria-hidden="true" />;
    case 'new':
    default:
      return <CircleDot className="w-3 h-3 text-white" aria-hidden="true" />;
  }
};

export const MapLegend: React.FC<{ hasUnlimitedPlan?: boolean }> = ({
  hasUnlimitedPlan = true,
}) => {
  const [expandedMobile, setExpandedMobile] = useState(false);

  return (
    <div
      aria-label="Map marker legend"
      className="absolute bottom-3 left-3 z-10 max-w-[calc(100%-1.5rem)] bg-white/95 backdrop-blur-sm border border-slate-200 rounded-lg shadow-sm text-[11px] text-slate-700"
    >
      {/* Mobile Compact Header Toggle */}
      <button
        type="button"
        onClick={() => setExpandedMobile((v) => !v)}
        className="sm:hidden w-full px-2.5 py-1.5 flex items-center justify-between gap-2 font-semibold text-slate-800 cursor-pointer"
        aria-expanded={expandedMobile}
      >
        <span className="inline-flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-slate-500" />
          Map Legend
        </span>
        {expandedMobile ? (
          <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
        ) : (
          <ChevronUp className="w-3.5 h-3.5 text-slate-500" />
        )}
      </button>

      {/* Legend Details (Always visible on sm+, toggleable on mobile) */}
      <div
        className={`${
          expandedMobile ? 'block' : 'hidden'
        } sm:block px-3 py-2 space-y-1.5 border-t border-slate-100 sm:border-t-0`}
      >
        {hasUnlimitedPlan ? (
          <>
            {/* Row 1: Score Levels (Marker Colors) */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                Score:
              </span>
              <span className="inline-flex items-center gap-1 font-medium">
                <span className="w-2.5 h-2.5 rounded-full bg-red-600 inline-block shrink-0" aria-hidden="true" />
                Hot (81–100)
              </span>
              <span className="inline-flex items-center gap-1 font-medium">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-600 inline-block shrink-0" aria-hidden="true" />
                Warm (50–80)
              </span>
              <span className="inline-flex items-center gap-1 font-medium">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block shrink-0" aria-hidden="true" />
                Low (&lt;50)
              </span>
              <span className="inline-flex items-center gap-1 font-medium">
                <span
                  className="w-3.5 h-3.5 rounded-full bg-slate-900 text-white text-[9px] font-mono font-bold inline-flex items-center justify-center shrink-0"
                  aria-hidden="true"
                >
                  #
                </span>
                Cluster
              </span>
            </div>

            {/* Row 2: Lead Status (Marker Icons) */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 border-t border-slate-100">
              <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                Status:
              </span>
              <span className="inline-flex items-center gap-1 font-medium">
                <CircleDot className="w-3 h-3 text-slate-700 shrink-0" aria-hidden="true" />
                New
              </span>
              <span className="inline-flex items-center gap-1 font-medium">
                <Bookmark className="w-3 h-3 text-blue-700 fill-blue-700 shrink-0" aria-hidden="true" />
                Shortlisted
              </span>
              <span className="inline-flex items-center gap-1 font-medium">
                <Send className="w-3 h-3 text-indigo-700 shrink-0" aria-hidden="true" />
                Pitched
              </span>
              <span className="inline-flex items-center gap-1 font-medium">
                <MessageCircle className="w-3 h-3 text-amber-700 shrink-0" aria-hidden="true" />
                Replied
              </span>
              <span className="inline-flex items-center gap-1 font-medium">
                <Check className="w-3 h-3 text-emerald-700 stroke-[2.5] shrink-0" aria-hidden="true" />
                Converted
              </span>
            </div>
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1 font-medium">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-600 inline-block shrink-0" aria-hidden="true" />
              Search Result Pin
            </span>
            <span className="inline-flex items-center gap-1 font-medium text-amber-800">
              <Lock className="w-3 h-3 text-amber-600 shrink-0" aria-hidden="true" />
              Score Heat Colors &amp; Status (Pro)
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

interface MarkerItemProps {
  lead: BusinessLead;
  status: LeadStatus;
  score: number;
  hasUnlimitedPlan: boolean;
  isSelected: boolean;
  onSelect: (lead: BusinessLead) => void;
  setMarkerRef: (marker: Marker | null, key: string) => void;
}

const LeadMarkerItem: React.FC<MarkerItemProps> = ({
  lead,
  status,
  score,
  hasUnlimitedPlan,
  isSelected,
  onSelect,
  setMarkerRef,
}) => {
  const handleClick = useCallback(() => onSelect(lead), [onSelect, lead]);
  const ref = useCallback(
    (marker: google.maps.marker.AdvancedMarkerElement | null) =>
      setMarkerRef(marker, lead.id),
    [setMarkerRef, lead.id]
  );

  if (lead.lat === null || lead.lng === null) {
    return null;
  }

  const pinPalette = !hasUnlimitedPlan
    ? { background: '#2563EB', borderColor: '#1E40AF', glyphColor: '#FFFFFF' }
    : score > 80
      ? { background: '#DC2626', borderColor: '#991B1B', glyphColor: '#FFFFFF' }
      : score >= 50
        ? { background: '#D97706', borderColor: '#92400E', glyphColor: '#FFFFFF' }
        : { background: '#16A34A', borderColor: '#166534', glyphColor: '#FFFFFF' };

  return (
    <AdvancedMarker
      ref={ref}
      position={{ lat: lead.lat, lng: lead.lng }}
      title={
        hasUnlimitedPlan
          ? `${lead.name} · Score ${score}/100 · ${STATUS_META[status].label}`
          : lead.name
      }
      zIndex={isSelected ? 50 : hasUnlimitedPlan && score > 80 ? 25 : 10}
      onClick={handleClick}
    >
      <div
        className={`relative flex items-center justify-center rounded-full shadow-md transition-transform cursor-pointer ${
          isSelected ? 'scale-125 ring-2 ring-slate-900 shadow-xl' : 'hover:scale-110'
        }`}
        style={{
          backgroundColor: pinPalette.background,
          borderColor: isSelected ? '#0F172A' : pinPalette.borderColor,
          borderWidth: '2.5px',
          borderStyle: 'solid',
          width: '32px',
          height: '32px',
          color: '#FFFFFF',
        }}
      >
        {renderStatusGlyph(hasUnlimitedPlan ? status : 'new')}
        <div
          className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-0 h-0"
          style={{
            borderLeft: '4px solid transparent',
            borderRight: '4px solid transparent',
            borderTop: `5px solid ${isSelected ? '#0F172A' : pinPalette.background}`,
          }}
        />
      </div>
    </AdvancedMarker>
  );
};

const ClusteredLeadMarkers: React.FC<{
  leads: BusinessLead[];
  notesMap: Record<string, LeadNotesState>;
  selectedLeadId: string | null;
  onSelectLead: (lead: BusinessLead) => void;
  onClearSelection?: () => void;
  onOpenDrawer: (lead: BusinessLead) => void;
  hasUnlimitedPlan: boolean;
}> = ({
  leads,
  notesMap,
  selectedLeadId,
  onSelectLead,
  onClearSelection,
  onOpenDrawer,
  hasUnlimitedPlan,
}) => {
  const map = useMap();
  const markerLib = useMapsLibrary('marker');
  const [markers, setMarkers] = useState<Record<string, Marker>>({});

  useEffect(() => {
    if (markerLib?.AdvancedMarkerElement) {
      try {
        void (markerLib.AdvancedMarkerElement as any).observedAttributes;
      } catch {}
    }
    if (markerLib?.PinElement) {
      try {
        void (markerLib.PinElement as any).observedAttributes;
      } catch {}
    }
  }, [markerLib]);

  const selectedLead = useMemo(
    () => (selectedLeadId ? leads.find((l) => l.id === selectedLeadId) ?? null : null),
    [leads, selectedLeadId]
  );

  const clusterer = useMemo(() => {
    if (!map || !markerLib) return null;
    return new MarkerClusterer({
      map,
      renderer: {
        render: ({ count, position }, stats) => {
          const isHighDensity = count > Math.max(8, stats.clusters.markers.mean);
          const sizePx = isHighDensity ? 42 : 36;
          const el = document.createElement('div');
          el.style.cssText = [
            'display:flex',
            'align-items:center',
            'justify-content:center',
            `width:${sizePx}px`,
            `height:${sizePx}px`,
            'border-radius:9999px',
            `background:${isHighDensity ? '#DC2626' : '#0F172A'}`,
            'color:#FFFFFF',
            'border:2.5px solid #FFFFFF',
            'box-shadow:0 2px 8px rgba(15,23,42,0.28)',
            'font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace',
            'font-size:12px',
            'font-weight:700',
            'font-variant-numeric:tabular-nums',
            'cursor:pointer',
          ].join(';');
          el.textContent = String(count);
          el.setAttribute('aria-label', `Cluster of ${count} businesses`);

          return new markerLib.AdvancedMarkerElement({
            position,
            content: el,
            zIndex: 1000 + count,
          });
        },
      },
    });
  }, [map, markerLib]);

  const setMarkerRef = useCallback((marker: Marker | null, key: string) => {
    setMarkers((currentMarkers) => {
      if ((marker && currentMarkers[key]) || (!marker && !currentMarkers[key])) {
        return currentMarkers;
      }
      if (marker) {
        return { ...currentMarkers, [key]: marker };
      }
      const { [key]: _removed, ...nextMarkers } = currentMarkers;
      return nextMarkers;
    });
  }, []);

  useEffect(() => {
    if (!clusterer) return;
    clusterer.clearMarkers();
    clusterer.addMarkers(Object.values(markers));
  }, [clusterer, markers]);

  useEffect(() => {
    return () => {
      clusterer?.clearMarkers();
    };
  }, [clusterer]);

  useEffect(() => {
    if (!map || !selectedLeadId) return;
    const selectedMarker = markers[selectedLeadId] as
      | google.maps.marker.AdvancedMarkerElement
      | undefined;
    if (selectedMarker && !selectedMarker.map) {
      const currentZoom = map.getZoom() ?? 12;
      if (currentZoom < 15) {
        map.setZoom(15);
      }
    }
  }, [map, selectedLeadId, markers]);

  const selectedMarker = selectedLeadId ? markers[selectedLeadId] : undefined;
  const selectedScore = selectedLead ? calculateLeadScore(selectedLead).score : 0;
  const selectedStatus: LeadStatus = selectedLead
    ? notesMap[selectedLead.id]?.status ?? 'new'
    : 'new';

  return (
    <>
      {leads.map((lead) => {
        const status: LeadStatus = notesMap[lead.id]?.status ?? 'new';
        const score = calculateLeadScore(lead).score;
        return (
          <LeadMarkerItem
            key={lead.id}
            lead={lead}
            status={status}
            score={score}
            hasUnlimitedPlan={hasUnlimitedPlan}
            isSelected={lead.id === selectedLeadId}
            onSelect={onSelectLead}
            setMarkerRef={setMarkerRef}
          />
        );
      })}

      {selectedLead && selectedMarker && (
        <InfoWindow
          anchor={selectedMarker}
          maxWidth={280}
          onCloseClick={() => {
            if (onClearSelection) {
              onClearSelection();
            } else {
              onSelectLead(selectedLead);
            }
          }}
        >
          <div className="p-1 text-slate-900 font-sans">
            <div className="flex items-start justify-between gap-2">
              <div className="font-semibold text-sm leading-snug">
                {selectedLead.name}
              </div>
              {hasUnlimitedPlan && (
                <span className="font-mono text-xs font-bold tabular-nums text-slate-900 shrink-0">
                  {selectedScore}/100
                </span>
              )}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              {selectedLead.category}
              {hasUnlimitedPlan && (
                <>
                  {' '}·{' '}
                  <span className={STATUS_META[selectedStatus].badgeClass}>
                    {STATUS_META[selectedStatus].label}
                  </span>
                </>
              )}
            </div>
            <div className="text-xs text-slate-600 mt-1.5 leading-relaxed">
              {selectedLead.shortAddress}
            </div>

            <div className="mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
              <span
                className={
                  selectedLead.hasWebsite
                    ? 'text-emerald-700 font-medium inline-flex items-center gap-1'
                    : 'text-red-700 font-semibold inline-flex items-center gap-1'
                }
              >
                <Globe className="w-3 h-3" />
                {selectedLead.hasWebsite ? 'Has Website' : 'No Website'}
              </span>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="text-slate-600 inline-flex items-center gap-1 tabular-nums">
                <Phone className="w-3 h-3" />
                {selectedLead.nationalPhone || 'No Phone'}
              </span>
            </div>

            {hasUnlimitedPlan &&
              (notesMap[selectedLead.id]?.ownerEmail ||
                selectedLead.socialEnrichment?.ownerEmail ||
                notesMap[selectedLead.id]?.customEmail ||
                selectedLead.socialEnrichment?.email) && (
                <div className="mt-1.5 text-[11px] font-mono text-blue-700 truncate">
                  {notesMap[selectedLead.id]?.ownerEmail ||
                    selectedLead.socialEnrichment?.ownerEmail ||
                    notesMap[selectedLead.id]?.customEmail ||
                    selectedLead.socialEnrichment?.email}
                </div>
              )}

            <div className="mt-2.5 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onOpenDrawer(selectedLead)}
                className="px-2.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
              >
                Audit &amp; Pitch
              </button>
              {selectedLead.googleMapsUri && (
                <a
                  href={selectedLead.googleMapsUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-blue-600 hover:underline inline-flex items-center gap-1"
                >
                  Maps <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

const MapViewportController: React.FC<{
  leads: BusinessLead[];
  selectedLeadId: string | null;
  center: google.maps.LatLngLiteral;
  zoom: number;
  fitBoundsTrigger: number;
}> = ({ leads, selectedLeadId, center, zoom, fitBoundsTrigger }) => {
  const map = useMap();

  useEffect(() => {
    if (!map) return;
    map.panTo(center);
    map.setZoom(zoom);
  }, [map, center, zoom]);

  useEffect(() => {
    if (!map || leads.length === 0 || fitBoundsTrigger === 0) return;
    const bounds = new google.maps.LatLngBounds();
    let hasPoint = false;
    leads.forEach((lead) => {
      if (lead.lat !== null && lead.lng !== null) {
        bounds.extend({ lat: lead.lat, lng: lead.lng });
        hasPoint = true;
      }
    });
    if (hasPoint) {
      map.fitBounds(bounds, { top: 48, right: 48, bottom: 48, left: 48 });
    }
  }, [map, fitBoundsTrigger]);

  useEffect(() => {
    if (!map || !selectedLeadId) return;
    const found = leads.find((l) => l.id === selectedLeadId);
    if (found && found.lat !== null && found.lng !== null) {
      map.panTo({ lat: found.lat, lng: found.lng });
    }
  }, [map, selectedLeadId]);

  return null;
};

export const LeadMapPanel: React.FC<LeadMapPanelProps> = ({
  leads,
  notesMap = {},
  selectedLeadId,
  onSelectLead,
  onClearSelection,
  onOpenDrawer,
  center,
  zoom,
  fitBoundsTrigger,
  onScanBounds,
  isScanning,
  hasUnlimitedPlan = true,
  canShowDiscoveryFeatures,
}) => {
  const showDiscovery = canShowDiscoveryFeatures ?? hasUnlimitedPlan;
  const map = useMap();
  const [hasPanned, setHasPanned] = useState(false);

  const handleCameraChanged = useCallback((ev: MapCameraChangedEvent) => {
    if (ev.detail) {
      setHasPanned(true);
    }
  }, []);

  const handleScanVisibleArea = () => {
    if (!map) return;
    const bounds = map.getBounds();
    if (!bounds) return;
    setHasPanned(false);
    onScanBounds(bounds.toJSON());
  };

  return (
    <div className="relative w-full h-[380px] sm:h-[460px] lg:h-full lg:min-h-[540px] bg-slate-100 rounded-xl border border-slate-200 overflow-hidden">
      <GoogleMap
        defaultCenter={center}
        defaultZoom={zoom}
        mapId="DEMO_MAP_ID"
        gestureHandling="greedy"
        mapTypeControl={false}
        streetViewControl={false}
        fullscreenControl={true}
        onCameraChanged={handleCameraChanged}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        style={{ width: '100%', height: '100%' }}
      >
        <MapViewportController
          leads={leads}
          selectedLeadId={selectedLeadId}
          center={center}
          zoom={zoom}
          fitBoundsTrigger={fitBoundsTrigger}
        />

        <ClusteredLeadMarkers
          leads={leads}
          notesMap={notesMap}
          selectedLeadId={selectedLeadId}
          onSelectLead={onSelectLead}
          onClearSelection={onClearSelection}
          onOpenDrawer={onOpenDrawer}
          hasUnlimitedPlan={showDiscovery}
        />
      </GoogleMap>

      {/* Scan current area control */}
      <div className="absolute top-3 left-1/2 -translate-x-1/2 z-10">
        <button
          type="button"
          onClick={handleScanVisibleArea}
          disabled={isScanning}
          className={`px-3.5 py-2 text-xs font-medium rounded-lg border shadow-sm transition-all inline-flex items-center gap-2 whitespace-nowrap cursor-pointer ${
            hasPanned
              ? 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
              : 'bg-white/95 backdrop-blur-sm text-slate-700 border-slate-200 hover:bg-white'
          } disabled:opacity-60`}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`} />
          {isScanning ? 'Scanning area...' : 'Scan Visible Area'}
        </button>
      </div>

      {/* Status + Score Legend */}
      <MapLegend hasUnlimitedPlan={showDiscovery} />
    </div>
  );
};
