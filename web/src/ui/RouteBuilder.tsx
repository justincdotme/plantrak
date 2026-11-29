import { useCallback, useEffect, useRef } from 'react';

import { useStore, newWaypointId } from '../state/store';
import { UNLOCATED } from '../routing/types';
import type { Place } from '../routing/types';
import { WaypointRow } from './WaypointRow';

interface RouteBuilderProps {
  mapCenter: { lat: number; lon: number };
}

export function RouteBuilder({ mapCenter }: RouteBuilderProps) {
  const waypoints = useStore((s) => s.waypoints);
  const upsertWaypoint = useStore((s) => s.upsertWaypoint);
  const removeWaypoint = useStore((s) => s.removeWaypoint);
  const moveWaypoint = useStore((s) => s.moveWaypoint);
  const swapEnds = useStore((s) => s.swapEnds);
  const setWaypoints = useStore((s) => s.setWaypoints);

  const dragIndexRef = useRef<number | null>(null);

  // A start and a destination box always exist, even before either is filled in. Done in an
  // effect rather than during render, which React rejects as a cross-component setState.
  useEffect(() => {
    if (waypoints.length >= 2) return;
    const next = [...waypoints];
    while (next.length < 2) {
      next.push({ id: newWaypointId(), lat: UNLOCATED, lon: UNLOCATED, label: '', role: 'end' });
    }
    setWaypoints(next);
  }, [waypoints, setWaypoints]);

  const handleSelect = useCallback(
    (waypointId: string, place: Place) => {
      upsertWaypoint({
        id: waypointId,
        lat: place.lat,
        lon: place.lon,
        label: place.primary + (place.secondary ? `, ${place.secondary}` : ''),
        role: 'via',
      });
    },
    [upsertWaypoint],
  );

  const handleRemove = useCallback(
    (id: string) => {
      removeWaypoint(id);
    },
    [removeWaypoint],
  );

  const handleAddStop = useCallback(() => {
    const insertAt = Math.max(waypoints.length - 1, 1);
    const newWp = {
      id: newWaypointId(),
      lat: UNLOCATED,
      lon: UNLOCATED,
      label: '',
      role: 'via' as const,
    };
    const next = [...waypoints];
    next.splice(insertAt, 0, newWp);
    setWaypoints(next);
  }, [waypoints, setWaypoints]);

  const handleDragStart = useCallback((index: number) => {
    dragIndexRef.current = index;
  }, []);

  const handleDragOver = useCallback(
    (index: number) => {
      if (dragIndexRef.current === null || dragIndexRef.current === index) return;
      moveWaypoint(dragIndexRef.current, index);
      dragIndexRef.current = index;
    },
    [moveWaypoint],
  );

  const handleDragEnd = useCallback(() => {
    dragIndexRef.current = null;
  }, []);

  return (
    <div className="route-builder">
      {waypoints.map((wp, i) => (
        <WaypointRow
          key={wp.id}
          waypoint={wp}
          index={i}
          mapCenter={mapCenter}
          onSelect={(place) => handleSelect(wp.id, place)}
          onRemove={waypoints.length > 2 && wp.role === 'via' ? () => handleRemove(wp.id) : null}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
        />
      ))}
      <div className="route-builder-actions">
        <button className="add-stop-btn" onClick={handleAddStop}>
          + Add stop
        </button>
        <button
          className="swap-btn"
          onClick={swapEnds}
          disabled={waypoints.length < 2}
          title="Swap start and destination"
        >
          Swap
        </button>
      </div>
    </div>
  );
}
