import React, { useEffect, useRef } from 'react';
import { useDocumentStore } from '@/store/useDocumentStore';

interface SearchHighlightsLayerProps {
  pageId: string;
}

export const SearchHighlightsLayer: React.FC<SearchHighlightsLayerProps> = ({ pageId }) => {
  const searchOpen = useDocumentStore((s) => s.searchOpen);
  const searchMatches = useDocumentStore((s) => s.searchMatches);
  const activeSearchIndex = useDocumentStore((s) => s.activeSearchIndex);

  const activeBoxRef = useRef<HTMLDivElement | null>(null);
  const activeMatch = searchMatches[activeSearchIndex] ?? null;
  const isActiveOnThisPage = Boolean(
    searchOpen && activeMatch && activeMatch.virtualPageId === pageId
  );

  useEffect(() => {
    if (isActiveOnThisPage && activeBoxRef.current) {
      activeBoxRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
        inline: 'nearest',
      });
    }
  }, [isActiveOnThisPage, activeSearchIndex, activeMatch?.id]);

  if (!searchOpen || searchMatches.length === 0) return null;

  const pageMatches = searchMatches.filter((m) => m.virtualPageId === pageId);
  if (pageMatches.length === 0) return null;

  return (
    <div className="search-highlights-layer" aria-hidden="true">
      {pageMatches.map((match) => {
        const isCurrent = activeMatch?.id === match.id;
        return match.boxes.map((box, bIdx) => (
          <div
            key={`${match.id}_${bIdx}`}
            ref={isCurrent && bIdx === 0 ? activeBoxRef : undefined}
            className={`search-highlight-box ${isCurrent ? 'active' : ''}`}
            style={{
              left: `${Math.max(0, box.x - 0.002) * 100}%`,
              top: `${Math.max(0, box.y - 0.002) * 100}%`,
              width: `${Math.min(1, box.width + 0.004) * 100}%`,
              height: `${Math.min(1, box.height + 0.004) * 100}%`,
            }}
          />
        ));
      })}
    </div>
  );
};
