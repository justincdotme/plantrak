import { useCallback, useEffect, useId, useRef, useState } from 'react';

import type { Place, Waypoint, WaypointRole } from '../routing/types';
import { createDebouncedSearch } from '../routing/geocoder';

interface WaypointRowProps {
  waypoint: Waypoint;
  index: number;
  mapCenter: { lat: number; lon: number };
  onSelect: (place: Place) => void;
  onRemove: (() => void) | null;
  onDragStart: (index: number) => void;
  onDragOver: (index: number) => void;
  onDragEnd: () => void;
}

const ROLE_LABELS: Record<WaypointRole, string> = {
  start: 'Start',
  via: 'Stop',
  end: 'Destination',
};

/** No suggestion is keyboard-active. */
const NONE_ACTIVE = -1;

/** Arrow key movement through the options, wrapping at both ends. */
export function nextActiveIndex(current: number, delta: number, count: number): number {
  if (count === 0) return NONE_ACTIVE;
  if (current < 0) return delta > 0 ? 0 : count - 1;
  return (current + delta + count) % count;
}

export function WaypointRow({
  waypoint,
  index,
  mapCenter,
  onSelect,
  onRemove,
  onDragStart,
  onDragOver,
  onDragEnd,
}: WaypointRowProps) {
  const [query, setQuery] = useState(waypoint.label);
  const [suggestions, setSuggestions] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);
  const [noResults, setNoResults] = useState(false);
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(NONE_ACTIVE);

  const searchRef = useRef(createDebouncedSearch());
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const latestQueryRef = useRef(waypoint.label);
  const baseId = useId();
  const listboxId = `${baseId}-listbox`;

  // Sync the displayed text when the waypoint label changes externally
  // (e.g. reverse geocode after drag, or swap).
  useEffect(() => {
    setQuery(waypoint.label);
  }, [waypoint.label]);

  useEffect(() => {
    setActiveIndex(NONE_ACTIVE);
  }, [suggestions]);

  useEffect(() => {
    if (activeIndex < 0) return;
    document.getElementById(`${baseId}-opt-${activeIndex}`)?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, baseId]);

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = e.target.value;
      latestQueryRef.current = value;
      setQuery(value);
      // Typing reopens a list that Escape closed.
      setFocused(true);
      setNoResults(false);

      if (value.length < 3) {
        setSuggestions([]);
        setSearching(false);
        return;
      }

      setSearching(true);
      searchRef.current(value, mapCenter).then((places) => {
        // A superseded search resolves empty when its fetch aborts, which would
        // otherwise report no results while the newer search is still running.
        if (latestQueryRef.current !== value) return;
        setSuggestions(places);
        setSearching(false);
        setNoResults(places.length === 0);
      });
    },
    [mapCenter],
  );

  const handleSelect = useCallback(
    (place: Place) => {
      const label = place.primary + (place.secondary ? `, ${place.secondary}` : '');
      latestQueryRef.current = label;
      setQuery(label);
      setSuggestions([]);
      setNoResults(false);
      setFocused(false);
      onSelect(place);
    },
    [onSelect],
  );

  const handleBlur = useCallback(() => {
    // Delay so click on a suggestion fires before blur hides the list.
    setTimeout(() => setFocused(false), 200);
  }, []);

  const handleDragStart = useCallback(
    (e: React.DragEvent) => {
      e.dataTransfer.effectAllowed = 'move';
      onDragStart(index);
    },
    [index, onDragStart],
  );

  const handleDragOver = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      onDragOver(index);
    },
    [index, onDragOver],
  );

  const showSuggestions = focused && (suggestions.length > 0 || searching || noResults);

  // The sidebar scrolls, so it clips anything painted below its padding box.
  // Nudge it the minimum needed to bring an open list into view.
  useEffect(() => {
    if (!showSuggestions) return;
    listRef.current?.scrollIntoView({ block: 'nearest' });
  }, [showSuggestions, suggestions]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (!showSuggestions) {
        // Escape leaves the input focused, so arrowing down is the only way back
        // to a list that is still populated.
        if (e.key === 'ArrowDown' && suggestions.length > 0) {
          e.preventDefault();
          setFocused(true);
          setActiveIndex(0);
        }
        return;
      }

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        setActiveIndex((current) => nextActiveIndex(current, delta, suggestions.length));
        return;
      }

      if (e.key === 'Enter') {
        const place = suggestions[activeIndex];
        if (place) {
          e.preventDefault();
          handleSelect(place);
        }
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        setActiveIndex(NONE_ACTIVE);
        setFocused(false);
      }
    },
    [activeIndex, handleSelect, showSuggestions, suggestions],
  );

  return (
    <div
      className="waypoint-row"
      draggable
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDrop={(e) => e.preventDefault()}
      onDragEnd={onDragEnd}
    >
      <span className="waypoint-role">{ROLE_LABELS[waypoint.role]}</span>
      <div className="waypoint-input-wrap">
        <input
          ref={inputRef}
          type="text"
          className="waypoint-input"
          placeholder={ROLE_LABELS[waypoint.role]}
          value={query}
          onChange={handleChange}
          onFocus={() => setFocused(true)}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          role="combobox"
          autoComplete="off"
          aria-expanded={showSuggestions}
          aria-controls={listboxId}
          aria-activedescendant={
            showSuggestions && activeIndex >= 0 ? `${baseId}-opt-${activeIndex}` : undefined
          }
        />
        {showSuggestions && (
          <ul className="suggestion-list" id={listboxId} role="listbox" ref={listRef}>
            {searching && <li className="suggestion-status">Searching...</li>}
            {noResults && <li className="suggestion-status">No results</li>}
            {suggestions.map((place, i) => (
              <li
                key={i}
                id={`${baseId}-opt-${i}`}
                className={i === activeIndex ? 'suggestion-item active' : 'suggestion-item'}
                role="option"
                aria-selected={i === activeIndex}
                onMouseDown={() => handleSelect(place)}
              >
                <span className="suggestion-primary">{place.primary}</span>
                {place.secondary && (
                  <span className="suggestion-secondary">{place.secondary}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {onRemove && (
        <button className="waypoint-remove" onClick={onRemove} title="Remove stop">
          &times;
        </button>
      )}
    </div>
  );
}
